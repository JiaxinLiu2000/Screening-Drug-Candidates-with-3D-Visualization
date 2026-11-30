"""Does any cheap alternative beat the toxicity forest on a scaffold split?

Same protocol as src/43_algorithm_search.py: candidates are screened on the
valid fold, the test fold is spent once on the winner, and the metric is PR-AUC
because these endpoints are imbalanced enough that ROC-AUC hides the
differences.

Outputs results/tox_algorithm_search.csv and results/tox_algorithm_search.json.

`--features clamp` swaps the Morgan fingerprint for the CLAMP embedding
exported by `src/53_clamp_embed.py`, which runs in a separate interpreter.
Everything else is identical, so the two featurisations are comparable by
construction rather than by assertion.

Usage:
    python src/44_tox_algorithm_search.py                  # screen, seed 0
    python src/44_tox_algorithm_search.py --seeds all
    python src/44_tox_algorithm_search.py --score-on test --algorithms <one> --seeds all
    python src/44_tox_algorithm_search.py --features clamp --seeds all
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np
import pandas as pd

from tox21lib import featurize, paths, toxalgosearch


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="scaffold", choices=("scaffold", "random"))
    ap.add_argument("--seeds", default="0")
    ap.add_argument("--algorithms", default=",".join(toxalgosearch.ALGORITHMS))
    ap.add_argument("--score-on", default="valid", choices=("valid", "test"),
                    dest="score_on")
    ap.add_argument("--features", default="ecfp", choices=("ecfp", "clamp"),
                    help="molecule representation; clamp needs "
                         "data/processed/clamp_tox21.npz")
    args = ap.parse_args()

    seeds = (list(paths.SEEDS) if args.seeds == "all"
             else [int(s) for s in args.seeds.split(",")])
    algorithms = args.algorithms.split(",")

    if args.score_on == "test" and len(algorithms) > 1:
        print(f"refusing: --score-on test with {len(algorithms)} algorithms. "
              f"Screen on valid, then confirm one winner.", file=sys.stderr)
        return 2

    paths.ensure_dirs()
    if not paths.CLEAN_PARQUET.exists():
        print(f"FAILED: {paths.CLEAN_PARQUET} missing - run src/02_standardize.py",
              file=sys.stderr)
        return 1

    clean = pd.read_parquet(paths.CLEAN_PARQUET)
    endpoints = [c for c in clean.columns
                 if c not in ("inchikey", "canonical_smiles", "n_heavy_atoms",
                              "drug_ids", "n_source_rows")]
    if args.features == "ecfp":
        X = featurize.featurize_smiles(clean["canonical_smiles"])
    else:
        npz_path = paths.DATA_PROCESSED / "clamp_tox21.npz"
        if not npz_path.exists():
            print(f"FAILED: {npz_path} missing - run "
                  f".venv-clamp/Scripts/python.exe src/53_clamp_embed.py",
                  file=sys.stderr)
            return 1
        with np.load(npz_path, allow_pickle=True) as npz:
            X = npz["embeddings"]
            order = list(npz["inchikeys"])
        # Aligned by InChIKey, not by position. The embedding file is written
        # from the same parquet in the same order, but a reordering upstream
        # would silently attach every molecule's features to another molecule's
        # labels and still produce plausible-looking metrics.
        if order != list(clean["inchikey"]):
            raise SystemExit(
                f"{npz_path.name} is not in the same order as "
                f"{paths.CLEAN_PARQUET.name}; re-export it.")
    print(f"{len(clean)} molecules, {len(endpoints)} endpoints, "
          f"features {X.shape} ({args.features}), split={args.split}, "
          f"seeds={seeds}, scored on the {args.score_on} fold", flush=True)

    skipped = 0
    out_csv = paths.RESULTS / "tox_algorithm_search.csv"
    # `features` joins the key: without it a CLAMP run overwrites the ECFP run
    # for the same endpoint, algorithm and seed, and the comparison destroys
    # one of its own two halves.
    keys = ["dataset", "split", "endpoint", "algorithm", "seed", "scored_on",
            "features"]

    def persist(new: list[dict]) -> pd.DataFrame:
        """Merge `new` into the CSV and return the whole table.

        Flushed after each algorithm rather than once at the end, for the same
        reason as src/43_algorithm_search.py: a run that raises partway through
        must not take its finished results with it. A printed line is not an
        artefact.
        """
        frame = pd.DataFrame(new)
        merged = frame
        if out_csv.exists():
            previous = pd.read_csv(out_csv)
            # Rows written before --features existed are all ECFP; label them
            # so the key is complete and the old run is not silently dropped
            # by drop_duplicates on a NaN key.
            if "features" not in previous.columns:
                previous["features"] = "ecfp"
            else:
                previous["features"] = previous["features"].fillna("ecfp")
            merged = (pd.concat([previous, frame])
                      .drop_duplicates(subset=keys, keep="last")
                      .sort_values(keys))
        merged.to_csv(out_csv, index=False, float_format="%.6f",
                      lineterminator="\n")
        return merged

    merged = pd.read_csv(out_csv) if out_csv.exists() else pd.DataFrame()
    for seed in seeds:
        subset = toxalgosearch.load_split(args.split, seed, clean["inchikey"])
        for algorithm in algorithms:
            batch: list[dict] = []
            for endpoint in endpoints:
                y = clean[endpoint].to_numpy(dtype=float)
                got = toxalgosearch.run_one(X, y, subset, algorithm, seed,
                                            score_on=args.score_on)
                if got is None:
                    skipped += 1
                    continue
                batch.append({"dataset": "Tox21", "split": args.split,
                              "endpoint": endpoint, "features": args.features,
                              **got})
            if batch:
                merged = persist(batch)
                mean_pr = sum(r["pr_auc"] for r in batch) / len(batch)
                mean_roc = sum(r["roc_auc"] for r in batch) / len(batch)
                print(f"  {algorithm:<14} seed{seed} "
                      f"PR-AUC={mean_pr:.4f} ROC-AUC={mean_roc:.4f} "
                      f"over {len(batch)} endpoints", flush=True)

    if skipped:
        print(f"  skipped {skipped} endpoint fits: the held-out fold had a "
              f"single class, where PR-AUC is undefined", flush=True)

    if merged.empty:
        print("no rows produced", file=sys.stderr)
        return 1

    # Average over endpoints within a seed first, then over seeds, so a seed
    # that happens to score more endpoints does not get extra weight.
    # `features` groups too: without it a CLAMP row and an ECFP row for the
    # same algorithm average into one number that describes neither.
    per_seed = (merged.groupby(["split", "scored_on", "features", "algorithm",
                                "seed"])
                [["pr_auc", "roc_auc"]].mean().reset_index())
    summary = (per_seed.groupby(["split", "scored_on", "features", "algorithm"])
               [["pr_auc", "roc_auc"]].agg(["mean", "std", "count"]))
    summary.columns = ["_".join(c) for c in summary.columns]
    summary = summary.reset_index()

    screened = summary[summary["scored_on"] == "valid"]
    best = (screened.sort_values("pr_auc_mean", ascending=False).iloc[0]
            if not screened.empty else None)
    payload = {
        "protocol": {
            "dataset": "Tox21",
            "metric": "PR-AUC, averaged over endpoints within a seed",
            "folds": ("fit on train only; candidates screened on valid; "
                      "test scored once for the winner"),
            "n_estimators": toxalgosearch.N_ESTIMATORS,
            "selection_rule": ("highest mean valid PR-AUC; the test fold is "
                               "never used to choose"),
            "skipped_fits": skipped,
        },
        "per_endpoint": merged.to_dict(orient="records"),
        "summary": summary.to_dict(orient="records"),
        "best_on_valid": (None if best is None else
                          {"algorithm": best["algorithm"],
                           "pr_auc_mean": float(best["pr_auc_mean"]),
                           "pr_auc_std": (None if pd.isna(best["pr_auc_std"])
                                          else float(best["pr_auc_std"])),
                           "n_seeds": int(best["pr_auc_count"])}),
    }
    (paths.RESULTS / "tox_algorithm_search.json").write_text(
        json.dumps(payload, indent=2, sort_keys=True, default=str) + "\n",
        encoding="utf-8")

    print("\n" + summary.to_string(index=False))
    print(f"\nwrote {out_csv} and results/tox_algorithm_search.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
