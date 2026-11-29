"""Pick the shipped affinity model on evidence rather than on habit.

Crosses four scikit-learn algorithms with two protein representations on the
KIBA cold-drug split, where no test molecule appears in any training pair. That
is the split the interface needs: it is the only one where a predicted affinity
is a genuine prediction rather than a lookup of a molecule the model has already
seen paired with other targets.

`--split cold_both` holds out molecule and protein at once (built by
src/48_dual_ood_split.py). The literature reports architecture rankings
reversing there, so running the same grid on it checks whether the shipped
model was chosen on a split that represents the hardest case it will meet.

Outputs results/algorithm_search.csv and results/algorithm_search.json.

Screening runs seed 0 only. Pass --seeds all to re-run the surviving candidates
over all five seeds; a single seed is not enough to separate candidates whose
spread across seeds is 0.03 Pearson r.

Usage:
    python src/43_algorithm_search.py                 # screen, seed 0
    python src/43_algorithm_search.py --seeds all     # confirm, 5 seeds
    python src/43_algorithm_search.py --split random  # context
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np
import pandas as pd

from tox21lib import algosearch, paths


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="cold_drug",
                    choices=("cold_drug", "random", "cold_target", "cold_both"))
    ap.add_argument("--seeds", default="0",
                    help="'0', 'all', or a comma-separated list")
    ap.add_argument("--algorithms", default=",".join(algosearch.ALGORITHMS))
    ap.add_argument("--representations", default=",".join(algosearch.REPRESENTATIONS))
    ap.add_argument("--drug-fp", default="bits", choices=("bits", "counts"),
                    dest="drug_fp",
                    help="molecule featurisation. 'counts' is count-ECFP, what "
                         "the published benchmark used; esm2 only")
    ap.add_argument("--score-on", default="valid", choices=("valid", "test"),
                    dest="score_on",
                    help="valid screens candidates; test confirms the winner "
                         "and must be run once, on one candidate")
    args = ap.parse_args()

    seeds = (list(paths.SEEDS) if args.seeds == "all"
             else [int(s) for s in args.seeds.split(",")])
    algorithms = args.algorithms.split(",")
    representations = args.representations.split(",")

    n_configs = len(algorithms) * len(representations)
    if args.score_on == "test" and n_configs > 1:
        # The whole point of the valid fold is that the test fold is spent once.
        # Scoring several configurations on test and taking the best of them
        # reports a biased maximum, so refuse rather than produce a number that
        # looks like the others but is not comparable with them.
        print(f"refusing: --score-on test with {n_configs} configurations "
              f"({len(algorithms)} algorithms x {len(representations)} "
              f"representations). Screen on valid, then confirm one winner:\n"
              f"  python src/43_algorithm_search.py --score-on test "
              f"--algorithms <one> --representations <one> --seeds all",
              file=sys.stderr)
        return 2

    paths.ensure_dirs()
    pairs, clean = algosearch.load_pairs()
    y = pairs["affinity"].to_numpy(dtype=np.float64)
    print(f"KIBA: {len(pairs)} pairs, split={args.split}, seeds={seeds}, "
          f"scored on the {args.score_on} fold", flush=True)

    out_csv = paths.RESULTS / "algorithm_search.csv"
    # drug_fp is part of the key. Without it a counts run overwrites the bits
    # run for the same algorithm and split, and the table silently reports one
    # featurisation under the other's history.
    keys = ["dataset", "split", "representation", "algorithm", "drug_fp",
            "seed", "scored_on"]

    def persist(rows: list[dict]) -> pd.DataFrame:
        """Merge `rows` into the CSV and return the whole table.

        Called after every fit rather than once at the end. The first screening
        run of this script raised on its last configuration — an out-of-memory
        error inside the gradient booster — and took six already-finished,
        already-printed results down with it, because nothing had been written
        yet. A console line is not an artefact: a number this project reports
        has to be readable back out of results/.
        """
        frame = pd.DataFrame(rows)
        merged = frame
        if out_csv.exists():
            # Screening and confirmation runs are separate invocations; keep
            # both rather than letting the second silently discard the first.
            previous = pd.read_csv(out_csv)
            merged = (pd.concat([previous, frame])
                      .drop_duplicates(subset=keys, keep="last")
                      .sort_values(keys))
        merged.to_csv(out_csv, index=False, float_format="%.6f",
                      lineterminator="\n")
        return merged

    merged = pd.read_csv(out_csv) if out_csv.exists() else pd.DataFrame()
    for representation in representations:
        X = algosearch.features(pairs, clean, representation,
                                drug_counts=args.drug_fp == "counts")
        print(f"\n[{representation} / {args.drug_fp}] feature matrix {X.shape} "
              f"({X.nbytes / 1e9:.2f} GB)", flush=True)
        for seed in seeds:
            subset = algosearch.subsets_for(args.split, seed, len(pairs))
            for algorithm in algorithms:
                row = {"dataset": "KIBA", "split": args.split,
                       "representation": representation,
                       "drug_fp": args.drug_fp,
                       **algosearch.run_one(X, y, subset, algorithm, seed,
                                            score_on=args.score_on)}
                merged = persist([row])
                print(f"  {representation:<8} {algorithm:<14} seed{seed} "
                      f"r={row['pearson_r']:.4f} ci={row['ci']:.4f} "
                      f"rmse={row['rmse']:.4f} ({row['fit_seconds']:.0f}s)",
                      flush=True)
        del X

    if merged.empty:
        print("no rows produced", file=sys.stderr)
        return 1

    # Rows written before --drug-fp existed have no value for it; they were all
    # binary bits, so say so rather than letting them group under NaN and
    # disappear from the summary.
    if "drug_fp" in merged.columns:
        merged["drug_fp"] = merged["drug_fp"].fillna("bits")
    else:
        merged["drug_fp"] = "bits"
    summary = (merged.groupby(["split", "scored_on", "representation",
                               "algorithm", "drug_fp"])["pearson_r"]
               .agg(["mean", "std", "count"]).reset_index())
    # Selection reads the valid fold only. Test rows are recorded but never
    # ranked here, so a confirmation run cannot quietly become a selection.
    screened = summary[summary["scored_on"] == "valid"]
    best = (screened.sort_values("mean", ascending=False).iloc[0]
            if not screened.empty else None)
    payload = {
        "protocol": {
            "dataset": "KIBA",
            "folds": ("fit on train only; candidates screened on valid; "
                      "test scored once for the winner"),
            "n_estimators": algosearch.N_ESTIMATORS,
            "tuning": "none",
            "selection_rule": ("highest mean Pearson r on the valid fold; the "
                               "test fold is never used to choose"),
            "note": ("representations differ only in the protein block: "
                     "aac_dpc is AAC(20)+DPC(400), esm2 is standardised "
                     "mean-pooled ESM-2 650M (1280)"),
        },
        "rows": merged.to_dict(orient="records"),
        "summary": summary.to_dict(orient="records"),
        "best_on_valid": (None if best is None else
                          {k: (float(best[k]) if k in {"mean", "std"} else best[k])
                           for k in ("split", "representation", "algorithm",
                                     "mean", "std", "count")}),
    }
    (paths.RESULTS / "algorithm_search.json").write_text(
        json.dumps(payload, indent=2, sort_keys=True, default=str) + "\n",
        encoding="utf-8")

    print("\n" + summary.sort_values(["scored_on", "mean"],
                                     ascending=[True, False]).to_string(index=False))
    print(f"\nwrote {out_csv} and results/algorithm_search.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
