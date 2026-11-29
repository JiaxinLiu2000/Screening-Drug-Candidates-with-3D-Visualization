"""Write the dual out-of-domain split: neither the molecule nor the protein seen.

`DISCUSSION.md` §7 ranks this as the single most informative missing cell, and
it is the only item on that list that can change a conclusion rather than add
one. The existing cold splits hold out one entity: `cold_drug` test pairs use
unseen molecules against proteins the model trained on, `cold_target` the
reverse. Neither answers the question a screening tool is actually asked -- a
new molecule against a protein with no measured data.

The literature reports architecture rankings *reversing* under dual holdout,
and this project's own modality ablation already points that way on cold-target
alone. If the ranking reverses here too, the shipped model was chosen on a split
that does not represent the hardest case it will meet.

**The split is only useful if it is big enough to mean anything**, which is why
this script reports the fold sizes before anything is fitted. Measured on KIBA:
dropping the off-diagonal pairs costs 30-36%, leaving ~1.0-1.6k test pairs over
~73-80k train pairs. That is a real evaluation set. Had it come out at fifty
pairs, the honest move would have been to say so and stop.

Outputs:
    splits/kiba_cold_both_seed{0..4}.csv
    results/dual_ood_split.json

Usage:
    python src/48_dual_ood_split.py
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import pandas as pd

from tox21lib import algosearch, dti, paths


def main() -> int:
    paths.ensure_dirs()
    pairs, _ = algosearch.load_pairs()
    n_drugs = pairs["inchikey"].nunique()
    n_targets = pairs["target_id"].nunique()
    print(f"KIBA: {len(pairs)} pairs, {n_drugs} molecules, {n_targets} proteins",
          flush=True)

    rows = []
    for seed in paths.SEEDS:
        subset = dti.make_split(pairs, "cold_both", seed)
        out = pd.DataFrame({
            "pair_index": pairs["pair_index"],
            "inchikey": pairs["inchikey"],
            "drug_id": pairs["drug_id"],
            "target_id": pairs["target_id"],
            "subset": subset,
        })
        destination = paths.SPLITS / f"kiba_cold_both_seed{seed}.csv"
        out.to_csv(destination, index=False, lineterminator="\n")

        counts = {name: int((subset == name).sum())
                  for name in ("train", "valid", "test", "drop")}
        test = subset == "test"
        row = {
            "seed": seed,
            **{f"n_{k}": v for k, v in counts.items()},
            "dropped_fraction": round(counts["drop"] / len(pairs), 4),
            "n_test_drugs": int(pairs.loc[test, "inchikey"].nunique()),
            "n_test_targets": int(pairs.loc[test, "target_id"].nunique()),
        }
        rows.append(row)
        print(f"  seed{seed}: train {row['n_train']:>6}  valid {row['n_valid']:>5}  "
              f"test {row['n_test']:>5}  dropped {row['n_drop']:>6} "
              f"({100 * row['dropped_fraction']:.0f}%)  "
              f"[{row['n_test_drugs']} molecules x {row['n_test_targets']} proteins]",
              flush=True)

    frame = pd.DataFrame(rows)
    report = {
        "split": "cold_both",
        "description": (
            "Drugs and proteins are partitioned independently 80/10/10; a pair "
            "is kept only when both of its entities landed in the same fold. "
            "Off-diagonal pairs are dropped rather than reassigned: putting "
            "them in train leaks the test molecules, putting them in test "
            "reports two difficulties as one number."),
        "n_pairs": int(len(pairs)),
        "n_molecules": int(n_drugs),
        "n_proteins": int(n_targets),
        "folds": rows,
        "median_test_pairs": int(frame["n_test"].median()),
        "mean_dropped_fraction": round(float(frame["dropped_fraction"].mean()), 4),
    }
    destination = paths.RESULTS / "dual_ood_split.json"
    destination.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"\nwrote {destination.relative_to(paths.ROOT)}; "
          f"median test fold {report['median_test_pairs']} pairs, "
          f"{100 * report['mean_dropped_fraction']:.0f}% of pairs dropped on average")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
