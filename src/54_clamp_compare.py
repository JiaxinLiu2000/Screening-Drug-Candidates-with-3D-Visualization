"""Does the CLAMP embedding beat Morgan fingerprints on the scaffold split?

This is the last of the four representation questions, and the only one with a
published effect behind it. A 25-model, 25-dataset benchmark under scaffold
splits found almost no pretrained molecular embedding significantly better than
count-ECFP -- CLAMP was the exception. Our own negative results are the same
observation from the other side: a GIN that matches but never beats a random
forest on Morgan bits, and count-ECFP itself measured here as making no
difference at all.

Both halves come from `src/44_tox_algorithm_search.py`, which is run twice with
`--features ecfp` and `--features clamp` and is otherwise byte-identically the
same code: same split loader, same estimators, same metrics, same CSV. So the
two are comparable by construction rather than by assertion.

The test is paired on seed, via the single `algosearch.paired_compare`
implementation every other comparison in this project uses. A seed is a whole
split here, so the same seed means the same molecules held out, and two
featurisations on seed 3 are two answers to one question.

Both folds are reported. `valid` is where the winner was chosen, so it is the
screening result; the test fold was spent once afterwards on that winner, and it
is the number to quote. Reporting only the test figure would hide that the choice
preceded it; reporting only the valid figure would leave the headline on a fold
used for selection.

Outputs:
    results/clamp_comparison.json

Usage:
    python src/54_clamp_compare.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import pandas as pd

from tox21lib import algosearch, paths

METRICS = ("pr_auc", "roc_auc")


def main() -> int:
    csv = paths.RESULTS / "tox_algorithm_search.csv"
    if not csv.exists():
        print(f"FAILED: {csv} missing - run src/44_tox_algorithm_search.py",
              file=sys.stderr)
        return 1
    table = pd.read_csv(csv)
    if "features" not in table.columns:
        print("FAILED: the search CSV predates --features; rerun "
              "src/44_tox_algorithm_search.py for both featurisations",
              file=sys.stderr)
        return 1
    table["features"] = table["features"].fillna("ecfp")

    comparisons: dict[str, dict] = {}
    seeds_present: dict[str, list[int]] = {}
    # Both folds. The valid fold is where the choice was made, so it is the
    # screening result; the test fold is spent once on a confirmed winner and is
    # the number to quote. Reporting only the second would hide that the winner
    # was picked before the test fold was touched; reporting only the first
    # would leave the headline figure on a fold used for selection.
    for fold in ("valid", "test"):
        rows = table[(table["scored_on"] == fold)
                     & (table["split"] == "scaffold")]
        if rows.empty:
            print(f"  {fold}: no rows; skipping")
            continue
        # One number per (featurisation, algorithm, seed): average over
        # endpoints within a seed first, so a seed that happens to score more
        # endpoints does not carry extra weight. Same order of operations as
        # src/44's own summary.
        per_seed = (rows.groupby(["features", "algorithm", "seed"])[list(METRICS)]
                    .mean().reset_index())
        seeds_present.update({
            f"{fold}/{fe}/{al}": sorted(int(x) for x in g["seed"])
            for (fe, al), g in per_seed.groupby(["features", "algorithm"])
        })
        print(f"  --- scored on {fold} ---")
        for algorithm, group in per_seed.groupby("algorithm"):
            present = sorted(group["features"].unique())
            if len(present) < 2:
                print(f"  {algorithm}: only {present}; skipping")
                continue
            entry = {}
            for metric in METRICS:
                try:
                    entry[metric] = algosearch.paired_compare(
                        group, by="features", metric=metric)
                except ValueError as exc:
                    # paired_compare refuses levels absent on some seed. That is
                    # the right refusal, and the reason belongs in the artefact.
                    entry[metric] = {"refused": str(exc)}
            comparisons[f"{fold}/{algorithm}"] = entry
            head = entry[METRICS[0]]
            if "refused" in head:
                print(f"  {algorithm}: {head['refused']}")
            else:
                pair = head["pairwise"][0]
                print(f"  {algorithm} PR-AUC: {pair['a']} "
                      f"{head['mean'][pair['a']]:.4f} vs {pair['b']} "
                      f"{head['mean'][pair['b']]:.4f}, "
                      f"{pair['a_wins']}/{pair['n_seeds']} seeds, "
                      f"diff {pair['mean_difference']:+.4f}, "
                      f"Wilcoxon p = {pair['wilcoxon_p']}, "
                      f"paired t p = {pair['paired_t_p']}")

    payload = {
        "generated_by": "src/54_clamp_compare.py",
        "question": ("does the CLAMP embedding beat binary Morgan bits on the "
                     "Tox21 scaffold split, the one comparison where a "
                     "published benchmark reports it winning"),
        "protocol": {
            "source": "results/tox_algorithm_search.csv",
            "split": "scaffold",
            "scored_on": ("both: valid is the screening fold where the winner "
                          "was chosen, test was spent once afterwards"),
            "aggregation": ("mean over endpoints within a seed, then paired "
                            "across seeds"),
            "pairing": ("matched on seed: a seed is a whole split, so the same "
                        "seed means the same molecules held out"),
            "clamp_embedding": ("data/processed/clamp_tox21.npz, 768-d, from "
                                "src/53_clamp_embed.py in a separate "
                                "interpreter"),
        },
        "comparisons": comparisons,
        "seeds_present": seeds_present,
    }
    out = paths.RESULTS / "clamp_comparison.json"
    out.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {out.relative_to(paths.ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
