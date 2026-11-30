"""External affinity validation: the shipped model against PDBbind refined.

Every affinity number in this project comes from KIBA or DAVIS, which both
report the same kind of aggregated bioactivity on overlapping kinase panels.
`DISCUSSION.md` lists this as a limitation and the refined set has been
mirrored for it since the data audit; this script is the evaluation.

**This is not prospective validation.** PDBbind's measurements were published
before our model was fitted, so nothing here was predicted ahead of its label.
What it does provide is the two things an in-benchmark split cannot: a
different curator with a different protocol, and a *physical* unit. Every
target and ligand outside KIBA is also a genuine out-of-distribution test of
both encoders at once -- a harder version of the dual split in src/48.

**Rank correlation only, and only within a target.** The model predicts a KIBA
score, not pKd; the two are different quantities on different scales, so an
error in KIBA units against a label in pKd units would be meaningless and is
deliberately not computed. What survives the change of unit is the *order*. And
the order has to be taken one target at a time: pooling ligands across proteins
measures mostly "is this protein easy to bind", which a screening tool is never
asked. One number per target with at least `MIN_LIGANDS` ligands, then the
distribution of those numbers.

Overlap with training is measured, not assumed, and reported both ways: the
whole evaluable set and the subset whose molecule and protein are both absent
from the training fold.

Outputs:
    data/processed/esm2_pdbbind.npz      (cached protein embeddings)
    results/pdbbind_external.json
    results/pdbbind_external_per_target.csv

Usage:
    python src/52_pdbbind_external.py [--device cuda] [--limit N]
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np
import pandas as pd

from tox21lib import algosearch, model_io, paths, protein_embed, standardize

#: Fewer than this and a per-target rank correlation is noise: with 4 ligands
#: there are only 24 possible orderings and one swap moves rho by 0.4.
MIN_LIGANDS = 5

#: The model the application actually serves. Validating a model we do not ship
#: would answer a question nobody asked.
MODEL = "affinity_extra_trees_cold"


def spearman(x: np.ndarray, y: np.ndarray) -> float:
    """Rank correlation, average ranks for ties.

    Written out rather than pulled from scipy: the project already depends on
    scipy, but ranking with ties is four lines and this way the tie handling is
    visible next to the claim it supports -- PDBbind affinities are rounded to
    two decimals and ties are common.
    """
    if len(x) < 2:
        return float("nan")
    rx = pd.Series(x).rank().to_numpy()
    ry = pd.Series(y).rank().to_numpy()
    if rx.std() == 0 or ry.std() == 0:
        return float("nan")
    return float(np.corrcoef(rx, ry)[0, 1])


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--device", default="cuda")
    parser.add_argument("--limit", type=int, default=0,
                        help="only the first N complexes, for a smoke run")
    args = parser.parse_args()

    paths.ensure_dirs()
    raw = pd.read_parquet(paths.DATA_RAW / "pdbbind_refined.parquet")
    if args.limit:
        raw = raw.head(args.limit)
    print(f"PDBbind refined: {len(raw)} complexes, "
          f"{raw['seq'].nunique()} distinct sequences")

    # Same standardiser as training. A model fitted on standardised molecules
    # scored on raw ones is the exact failure src/08 was written to catch.
    # Same standardiser *and* the same property filter as training. The filter
    # matters more here than it did on KIBA: PDBbind refined contains
    # metal-containing ligands, peptides and fragments that the training
    # distribution excludes by construction. Scoring those would measure how
    # the model handles inputs it was never built to accept, and report it as
    # external accuracy.
    std = [standardize.standardize_smiles(s) for s in raw["smiles_can"]]
    kept = [
        r.ok and standardize.passes_property_filter(
            r.canonical_smiles, r.n_heavy_atoms)[0]
        for r in std
    ]
    raw = raw.assign(
        canonical_smiles=[r.canonical_smiles for r in std],
        inchikey=[r.inchikey for r in std],
        usable=kept,
    )
    rejected = pd.Series(
        [r.reason if not r.ok
         else standardize.passes_property_filter(
             r.canonical_smiles, r.n_heavy_atoms)[1]
         for r, k in zip(std, kept) if not k]
    ).value_counts().to_dict()
    frame = raw.loc[raw["usable"]].copy()
    print(f"  {len(raw) - len(frame)} dropped by the training standardiser and "
          f"property filter, {len(frame)} usable")
    for reason, count in list(rejected.items())[:6]:
        print(f"    {count:5d}  {reason}")

    # --- overlap with the training fold, measured ------------------------
    pairs, clean = algosearch.load_pairs()
    subset = algosearch.subsets_for("cold_drug", 0, len(pairs))
    train = pairs.loc[subset == "train"]
    train_keys = set(train["inchikey"])
    # Sequences, not accessions: PDBbind identifies proteins by the construct
    # that was crystallised, which has no accession in the table. Comparing on
    # the sequence is also the stricter check -- two entries can share an
    # accession and differ by a truncation.
    train_seqs = set(train["target_sequence"])

    frame["mol_in_train"] = frame["inchikey"].isin(train_keys)
    frame["prot_in_train"] = frame["seq"].isin(train_seqs)
    print(f"  overlap with the cold-drug training fold: "
          f"{int(frame['mol_in_train'].sum())} complexes share a molecule, "
          f"{int(frame['prot_in_train'].sum())} share a protein sequence")

    # --- protein embeddings ----------------------------------------------
    sequences = {f"pdbbind_{i}": s
                 for i, s in enumerate(sorted(frame["seq"].unique()))}
    seq_to_id = {s: i for i, s in sequences.items()}
    cache = paths.DATA_PROCESSED / "esm2_pdbbind.npz"
    if cache.exists():
        matrix, index, model_name = protein_embed.load_cache(cache)
        if set(index) != set(sequences):
            print(f"  cache covers {len(index)} sequences, need "
                  f"{len(sequences)}; recomputing")
            cache.unlink()
    if not cache.exists():
        print(f"  embedding {len(sequences)} sequences with ESM-2 "
              f"on {args.device} (cached afterwards)")
        matrix, ids, _ = protein_embed.embed_sequences(
            sequences, device=args.device)
        protein_embed.save_cache(cache, matrix, ids, protein_embed.DEFAULT_MODEL)
        matrix, index, model_name = protein_embed.load_cache(cache)
    print(f"  protein embeddings: {matrix.shape} from {model_name}")

    # --- predict ----------------------------------------------------------
    predictor = model_io.load_model(MODEL, device="cpu")
    # Swap the protein table for ours. The standardisation statistics stay the
    # training ones -- recomputing them on PDBbind would let the external set
    # quietly recalibrate the model it is supposed to be testing.
    predictor.protein_table = {k: matrix[i] for k, i in index.items()}
    protein_ids = [seq_to_id[s] for s in frame["seq"]]
    predicted = predictor.predict(list(frame["canonical_smiles"]), protein_ids)
    frame["predicted_kiba"] = predicted
    frame = frame.dropna(subset=["predicted_kiba"])
    print(f"  scored {len(frame)} complexes")

    # --- per-target rank correlation --------------------------------------
    rows = []
    for seq, group in frame.groupby("seq"):
        if len(group) < MIN_LIGANDS:
            continue
        rows.append({
            "protein_id": seq_to_id[seq],
            "n_ligands": len(group),
            "spearman_rho": spearman(group["predicted_kiba"].to_numpy(),
                                     group["neg_log10_affinity_M"].to_numpy()),
            "molecules_in_train": int(group["mol_in_train"].sum()),
            "protein_in_train": bool(group["prot_in_train"].iloc[0]),
            "label_range": round(float(group["neg_log10_affinity_M"].max()
                                       - group["neg_log10_affinity_M"].min()), 3),
        })
    # An empty frame has no columns, so dropna(subset=...) raises instead of
    # returning nothing. This happens on --limit smoke runs, where no target
    # reaches MIN_LIGANDS.
    per_target = (pd.DataFrame(rows).dropna(subset=["spearman_rho"]) if rows
                  else pd.DataFrame(columns=["protein_id", "n_ligands",
                                             "spearman_rho",
                                             "molecules_in_train",
                                             "protein_in_train",
                                             "label_range"]))
    per_target.to_csv(paths.RESULTS / "pdbbind_external_per_target.csv",
                      index=False)

    # The same statistic on the model's own held-out KIBA fold. Without it
    # "mean per-target Spearman 0.16" has no scale: the reader cannot tell a
    # weak-but-real signal from noise. Computed here, with the same minimum
    # ligand count and the same tie handling, so the two numbers are
    # comparable by construction rather than by assertion.
    held = pairs.assign(subset=subset).query("subset == 'test'")
    smiles_by_key = dict(zip(clean["inchikey"], clean["canonical_smiles"]))
    kiba_pred = model_io.load_model(MODEL, device="cpu").predict(
        [smiles_by_key[k] for k in held["inchikey"]],
        list(held["target_id"]))
    held = held.assign(predicted=kiba_pred).dropna(subset=["predicted"])
    bench_rho = [
        spearman(g["predicted"].to_numpy(), g["affinity"].to_numpy())
        for _, g in held.groupby("target_id") if len(g) >= MIN_LIGANDS
    ]
    bench_rho = np.array([r for r in bench_rho if not np.isnan(r)])
    print(f"  in-benchmark reference: {len(bench_rho)} KIBA targets, "
          f"mean per-target Spearman {bench_rho.mean():.4f}")

    disjoint = frame.loc[~frame["mol_in_train"] & ~frame["prot_in_train"]]
    disjoint_targets = per_target.loc[
        ~per_target["protein_in_train"] & (per_target["molecules_in_train"] == 0)]

    def describe(values: np.ndarray) -> dict:
        if len(values) == 0:
            return {"n": 0}
        return {
            "n": int(len(values)),
            "mean": round(float(values.mean()), 4),
            "median": round(float(np.median(values)), 4),
            "sd": round(float(values.std(ddof=1)), 4) if len(values) > 1 else None,
            "frac_positive": round(float((values > 0).mean()), 4),
            "frac_above_0.3": round(float((values > 0.3).mean()), 4),
        }

    in_benchmark = {
        "note": ("the same statistic on the model's own held-out KIBA fold "
                 "(kiba_cold_drug_seed0:test), so the external number has a "
                 "scale to be read against"),
        **describe(bench_rho),
    }
    report = {
        "generated_by": "src/52_pdbbind_external.py",
        "model": MODEL,
        "what_this_is": (
            "Retrospective external validation, not prospective: PDBbind's "
            "measurements predate the model. It supplies a different curator, "
            "a different protocol and a physical unit (pKd/pKi), which an "
            "in-benchmark split cannot."),
        "why_rank_only": (
            "The model predicts a KIBA score and the labels are pKd/pKi. These "
            "are different quantities on different scales, so an error in KIBA "
            "units against a pKd label would be meaningless. Only the ordering "
            "survives the change of unit, and only within one target: pooling "
            "across proteins measures how easy each protein is to bind, which "
            "is not a question a screening tool is asked."),
        "n_complexes_raw": int(len(raw)),
        "n_dropped_by_training_filter": int(len(raw) - len(frame)),
        "drop_reasons": rejected,
        "n_scored": int(len(frame)),
        "n_molecules_shared_with_training": int(frame["mol_in_train"].sum()),
        "n_proteins_shared_with_training": int(frame["prot_in_train"].sum()),
        "n_complexes_fully_disjoint": int(len(disjoint)),
        "min_ligands_per_target": MIN_LIGANDS,
        "per_target_spearman": describe(per_target["spearman_rho"].to_numpy()),
        "per_target_spearman_disjoint": describe(
            disjoint_targets["spearman_rho"].to_numpy()),
        "label_pkd_range": [round(float(frame["neg_log10_affinity_M"].min()), 2),
                            round(float(frame["neg_log10_affinity_M"].max()), 2)],
        "reference_in_benchmark": in_benchmark,
    }
    out = paths.RESULTS / "pdbbind_external.json"
    out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    print()
    print(f"per-target Spearman over {len(per_target)} targets with "
          f">={MIN_LIGANDS} ligands:")
    stats = report["per_target_spearman"]
    if stats["n"]:
        print(f"  mean {stats['mean']}, median {stats['median']}, "
              f"{stats['frac_positive']:.0%} positive, "
              f"{stats['frac_above_0.3']:.0%} above 0.3")
    else:
        print("  none -- no target reached the ligand minimum "
              "(expected on a --limit run)")
    stats = report["per_target_spearman_disjoint"]
    if stats["n"]:
        print(f"on the {stats['n']} targets with no training overlap at all: "
              f"mean {stats['mean']}, median {stats['median']}, "
              f"{stats['frac_positive']:.0%} positive")
    print(f"in-benchmark reference on {in_benchmark['n']} KIBA targets: "
          f"mean {in_benchmark['mean']}, median {in_benchmark['median']}, "
          f"{in_benchmark['frac_positive']:.0%} positive")
    print(f"wrote {out.relative_to(paths.ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
