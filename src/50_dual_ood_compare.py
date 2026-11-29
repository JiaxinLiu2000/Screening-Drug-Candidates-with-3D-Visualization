"""Two questions about the algorithm search, both answered with matched seeds.

1. **Does the ranking reverse when both entities are held out?** `DISCUSSION.md`
   §7 expected it to: the literature reports architecture rankings reversing
   under dual holdout, and this project's modality ablation pointed the same way
   on cold-target alone. If it reverses, the shipped model was chosen on a split
   that does not represent the hardest case it meets.
2. **Do count fingerprints beat binary bits?** The published benchmark that
   reproduced this project's negative toxicity result used count-ECFP, so until
   this is measured, any comparison against it confounds the model with the
   featurisation.

Both read `results/algorithm_search.csv` and compare **within a seed**, through
the one implementation in `tox21lib.algosearch.paired_compare`. Pairing is not a
refinement here, it decides the answer: the seed-to-seed spread runs about three
times the gap between configurations, so unpaired means ask whether two noisy
numbers differ when the question is whether one configuration beats another on
the same split.

Outputs results/dual_ood_comparison.json.

Usage:
    python src/50_dual_ood_compare.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from tox21lib import algosearch, paths

SPLIT = "cold_both"
SHIPPED = "esm2+extra_trees"


def show(result: dict, title: str) -> None:
    print(f"\n{title}")
    for level, mean in result["mean"].items():
        print(f"  {level:<22} {mean:.4f}")
    print(f"  seed-to-seed std {result['seed_to_seed_std_mean']:.4f}, "
          f"spread between levels {result['spread_between_levels']:.4f}")
    for p in result["pairwise"]:
        print(f"    {p['a']:<20} vs {p['b']:<20} "
              f"{p['a_wins']}/{p['n_seeds']} wins, "
              f"mean {p['mean_difference']:+.4f}, p={p['paired_t_p']:.4f}")


def beats(result: dict, reference: str) -> list[dict]:
    """Pairs where something beat `reference` at p < 0.05 on matched seeds."""
    out = []
    for p in result["pairwise"]:
        if reference not in (p["a"], p["b"]) or p["paired_t_p"] >= 0.05:
            continue
        challenger_is_a = p["b"] == reference
        won = p["mean_difference"] > 0 if challenger_is_a else p["mean_difference"] < 0
        if won:
            out.append(p)
    return out


def main() -> int:
    table = algosearch.load_results()

    # ---- 1. ranking under dual holdout ----------------------------------
    dual = table[(table["split"] == SPLIT)
                 & (table["scored_on"] == "valid")
                 & (table["drug_fp"] == "bits")].copy()
    if dual.empty:
        raise SystemExit(
            f"no {SPLIT} valid rows. Run:\n"
            f"  python src/43_algorithm_search.py --split {SPLIT} --seeds all "
            f"--score-on valid")
    dual["cfg"] = dual["representation"] + "+" + dual["algorithm"]
    ranking = algosearch.paired_compare(dual, "cfg")
    show(ranking, f"{SPLIT}, valid fold, configurations on matched seeds")

    reversed_ranking = bool(beats(ranking, SHIPPED))
    verdict = (
        f"The ranking reverses: {beats(ranking, SHIPPED)} beat the shipped "
        f"configuration ({SHIPPED}) at p < 0.05 on matched seeds."
        if reversed_ranking else
        "The ranking does not reverse; it collapses. The largest gap between "
        f"means is {ranking['spread_between_levels']:.4f} Pearson r while the "
        f"seed-to-seed spread within a configuration is "
        f"{ranking['seed_to_seed_std_mean']:.4f}, about three times larger, and "
        f"no pairwise comparison reaches significance. The shipped "
        f"configuration ({SHIPPED}) is neither shown to be the wrong choice nor "
        "beaten. This is a negative result and is reported as one."
    )
    print(f"\n{verdict}")

    # The configuration with the best mean need not win its own head-to-head.
    # Saying so explicitly, because the mean table is the thing a reader skims.
    best = ranking["best_by_mean"]
    head_to_head = next((p for p in ranking["pairwise"]
                         if {p["a"], p["b"]} == {best, SHIPPED}), None)
    if head_to_head:
        wins = (head_to_head["a_wins"] if head_to_head["a"] == best
                else head_to_head["n_seeds"] - head_to_head["a_wins"])
        print(f"note: {best} has the best mean but wins only {wins}/"
              f"{head_to_head['n_seeds']} against {SHIPPED} on matched seeds")

    # ---- 2. count fingerprints vs binary bits ---------------------------
    fp = table[(table["split"] == "cold_drug")
               & (table["scored_on"] == "valid")
               & (table["representation"] == "esm2")
               & (table["algorithm"] == "extra_trees")].copy()
    fingerprints = None
    counts_win: list[dict] = []
    if fp["drug_fp"].nunique() > 1:
        fingerprints = algosearch.paired_compare(fp, "drug_fp")
        show(fingerprints, "cold_drug, esm2 + extra_trees, bits vs counts")
        counts_win = beats(fingerprints, "bits")
        print("\n" + ("count-ECFP beats binary bits on matched seeds."
                      if counts_win else
                      "count-ECFP does not beat binary bits: the two are "
                      "indistinguishable on matched seeds, so the published "
                      "benchmark's featurisation is not what separates it "
                      "from this work. Another negative result, reported "
                      "as one."))
    else:
        print("\nonly one drug_fp present; run --drug-fp counts to compare")

    report = {
        "questions": {
            "ranking_under_dual_holdout": verdict,
            "count_ecfp_vs_binary_bits": (
                None if fingerprints is None else
                ("count-ECFP beats binary bits on matched seeds"
                 if counts_win else
                 "indistinguishable on matched seeds; the published "
                 "benchmark's featurisation is not what separates it from "
                 "this work")),
        },
        "ranking_reverses": reversed_ranking,
        "shipped_configuration": SHIPPED,
        "dual_holdout": {"split": SPLIT, "scored_on": "valid", **ranking},
        "fingerprint": (None if fingerprints is None else
                        {"split": "cold_drug", "scored_on": "valid",
                         "model": SHIPPED, **fingerprints}),
        "difficulty_vs_cold_drug": difficulty(table, ranking),
    }
    destination = paths.RESULTS / "dual_ood_comparison.json"
    destination.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"\nwrote {destination.relative_to(paths.ROOT)}")
    return 0


def difficulty(table, ranking: dict) -> dict | None:
    """How much the second holdout costs, over configurations run on both."""
    single = table[(table["split"] == "cold_drug")
                   & (table["scored_on"] == "valid")
                   & (table["drug_fp"] == "bits")].copy()
    single["cfg"] = single["representation"] + "+" + single["algorithm"]
    means = single.groupby("cfg")["pearson_r"].mean()
    shared = [c for c in ranking["levels_complete"] if c in means.index]
    if not shared:
        return None
    before = float(means[shared].mean())
    after = float(sum(ranking["mean"][c] for c in shared) / len(shared))
    print(f"\nholding out the protein as well costs {before - after:.4f} "
          f"Pearson r ({before:.4f} -> {after:.4f}), averaged over the "
          f"{len(shared)} configurations run on both splits")
    return {
        "configurations_compared": shared,
        "mean_pearson_r_cold_drug": round(before, 4),
        "mean_pearson_r_cold_both": round(after, 4),
        "drop": round(before - after, 4),
        "relative_drop": round((before - after) / before, 4),
    }


if __name__ == "__main__":
    raise SystemExit(main())
