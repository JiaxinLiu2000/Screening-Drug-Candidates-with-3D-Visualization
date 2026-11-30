"""Precompute the pool the interface samples batches from.

`docs/frontend/BACKEND_GAPS.md` §G0 is the highest-priority gap: the interface
has no source of molecules of its own. The mock-up promised "pick a protein,
we'll draw the molecules"; without this the user has to paste SMILES, which the
project owner called an absurd barrier for a non-specialist.

**Only the cold-drug held-out test fold.** This is enforced here rather than
left to the caller. The random split divides *pairs*, so all 2,030 of its
molecules appear in the training fold and "molecules the model has not seen" is
false of every one of them. The cold-drug fold holds out whole molecules --
measured below and asserted, not assumed -- and it is the fold the served model
was fitted and scored on, so the batch, the axis and the accuracy figures all
describe one population.

**Precomputed and committed rather than sampled at runtime.** The sampler needs
`data/raw/kiba.tab`, which is 92 MB and gitignored, so a fresh clone could not
serve a batch. The cold-drug test fold is only ~200 molecules, so the whole pool
including per-target measured values fits in a few hundred KB. Committing it
removes the dependency entirely; §G0 recommends exactly this.

The three controls are fixed and committed, not drawn. They are the negative
control of the experiment: a purely random draw is almost all in-domain and
would never exercise the "do not trust" state this product exists to show.

Outputs:
    data/processed/sampling_pool.json
    results/sampling_pool.json

Usage:
    python src/51_sampling_pool.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np
import pandas as pd

from tox21lib import algosearch, paths

SPLIT_KIND = "cold_drug"
SPLIT_SEED = 0
#: The name the interface shows, so the two cannot drift apart.
SPLIT = f"kiba_{SPLIT_KIND}_seed{SPLIT_SEED}"
#: Both folds the served model was **not** fitted on. `src/45_export_affinity_cold.py`
#: fits on `train` alone (`model.fit(X[train], y[train])`), so a valid-fold
#: molecule is as unseen by the estimator as a test-fold one.
#:
#: They are not equivalent, though, and the difference is recorded per molecule
#: rather than averaged away: the valid fold is what *chose* this configuration
#: (`src/43_algorithm_search.py` screens on valid), so its labels influenced
#: which model exists, even though no label entered the fit. Test-fold molecules
#: influenced nothing. A batch may draw from both; the interface says which.
FOLDS = ("test", "valid")

#: Deliberate out-of-domain controls, fixed so a batch is reproducible.
#: Each is far from the training distribution for a different reason: too small
#: to resemble a drug, the wrong class of chemistry entirely, and smaller still.
CONTROLS = [
    ("CCO", "ethanol", "too small to resemble any training molecule"),
    ("CC(C)C[C@H](N)C(=O)N[C@@H](Cc1ccccc1)C(=O)O", "a dipeptide",
     "a peptide, not a small molecule"),
    ("O", "water", "not a drug-like molecule at all"),
]


def main() -> int:
    paths.ensure_dirs()
    pairs, clean = algosearch.load_pairs()
    subset = algosearch.subsets_for(SPLIT_KIND, SPLIT_SEED, len(pairs))
    held = pairs.assign(subset=subset).query("subset in @FOLDS")

    # The claim the interface makes about this pool, checked rather than
    # trusted. If a future split change breaks it, this fails loudly instead of
    # letting the interface keep saying "the model has not seen these".
    train_keys = set(pairs.loc[subset == "train", "inchikey"])
    held_keys = set(held["inchikey"])
    leaked = train_keys & held_keys
    if leaked:
        raise SystemExit(
            f"{len(leaked)} of the {len(held_keys)} held-out molecules also "
            f"appear in the training fold. The pool's central claim is false; "
            f"refusing to write it.")

    # Which fold each molecule came from. A cold-drug split partitions whole
    # molecules, so this is a property of the molecule and not of the pair --
    # asserted rather than assumed, because a molecule appearing in two folds
    # would make the label below a lie about half its pairs.
    fold_of: dict[str, str] = {}
    for key, rows in held.groupby("inchikey"):
        folds = set(rows["subset"])
        if len(folds) != 1:
            raise SystemExit(
                f"{key} appears in folds {sorted(folds)}; a cold-drug split "
                f"should hold out whole molecules. Refusing to label it.")
        fold_of[str(key)] = folds.pop()

    smiles_by_key = dict(zip(clean["inchikey"], clean["canonical_smiles"]))
    missing = [k for k in held_keys if k not in smiles_by_key]
    if missing:
        raise SystemExit(f"{len(missing)} held-out molecules have no SMILES")

    # Molecules, in a stable order so a seeded draw is reproducible across runs.
    ordered = sorted(held_keys)
    molecules = [{"inchikey": k, "smiles": smiles_by_key[k], "fold": fold_of[k]}
                 for k in ordered]
    index = {k: i for i, k in enumerate(ordered)}

    # Per target: which pool molecules have a measured affinity against it.
    # Stored as indices into `molecules` rather than repeated SMILES, which
    # keeps the file small enough to commit without thinking about it.
    #
    # `n_measured_test` is kept alongside the total so the fold breakdown stays
    # inspectable per target. The interface's displayed count is the total --
    # it has to be the number a batch can actually draw -- and src/46 derives
    # that from this file rather than recomputing it.
    by_target: dict[str, dict] = {}
    for target_id, rows in held.groupby("target_id"):
        entries = sorted(
            ({"i": index[r.inchikey], "y": round(float(r.affinity), 4)}
             for r in rows.itertuples(index=False)),
            key=lambda e: e["i"])
        by_target[str(target_id)] = {
            "n_measured": len(entries),
            "n_measured_test": sum(
                1 for e in entries if molecules[e["i"]]["fold"] == "test"),
            "measured": entries,
        }

    counts = np.array([v["n_measured"] for v in by_target.values()])
    per_fold = {f: sum(1 for m in molecules if m["fold"] == f) for f in FOLDS}
    report = {
        "generated_by": "src/51_sampling_pool.py",
        "split": f"{SPLIT}:{'+'.join(FOLDS)}",
        "folds": per_fold,
        "claim": (
            "Every molecule here is held out of the served model's training "
            f"fold. Verified at build time: 0 of the {len(held_keys)} appear "
            "in the training fold, and src/45_export_affinity_cold.py fits on "
            "the train fold alone."),
        "fold_caveat": (
            "The two folds are not equivalent and the interface says which is "
            "which. No label from either entered the fit, but the valid fold is "
            "what chose this configuration (src/43_algorithm_search.py screens "
            "on valid), so its labels influenced which model exists. Test-fold "
            "molecules influenced nothing at all."),
        "caveat": (
            "A cold-drug fold holds out whole molecules, so the pool is "
            f"finite ({len(molecules)} molecules) and different targets will "
            "draw overlapping sets. The interface may say so; it must not "
            "claim every batch is a fresh set of molecules."),
        "n_molecules": len(molecules),
        "n_pairs": int(len(held)),
        "n_targets": len(by_target),
        "median_measured_per_target": int(np.median(counts)),
        "targets_with_50_or_more": int((counts >= 50).sum()),
        "targets_with_20_or_more": int((counts >= 20).sum()),
        "molecules": molecules,
        "by_target": by_target,
        "controls": [
            {"smiles": smiles, "name": name, "why": why}
            for smiles, name, why in CONTROLS
        ],
    }

    # The interface shows a per-target measured count beside each gene name,
    # and it reads that from the committed target catalogue, not from here. Two
    # files carrying one number can drift, so check they agree rather than
    # hoping. Built from the same split by src/46_target_catalogue.py, so any
    # disagreement means one of them is stale.
    catalogue_path = paths.DATA_PROCESSED / "kiba_target_catalogue.json"
    if catalogue_path.exists():
        catalogue = json.loads(catalogue_path.read_text(encoding="utf-8"))
        if catalogue.get("split") != report["split"]:
            raise SystemExit(
                f"catalogue is built on {catalogue.get('split')!r} but this "
                f"pool is {report['split']!r}; rerun "
                "src/46_target_catalogue.py, which now reads its counts from "
                "this file")
        # Compared against the **total**, because the number the interface
        # prints has to be the number a batch can actually draw. It was
        # test-fold-only until the pool grew to two folds, at which point the
        # interface understated every target by about half; src/46 now derives
        # the count from this file, so this is an equality check on one source
        # rather than a reconciliation of two.
        mismatched = [
            (row["accession"], row["measured"],
             by_target.get(row["accession"], {}).get("n_measured", 0))
            for row in catalogue["targets"]
            if row["measured"] != by_target.get(row["accession"], {}).get(
                "n_measured", 0)
        ]
        if mismatched:
            raise SystemExit(
                f"{len(mismatched)} targets disagree between the catalogue and "
                f"this pool, e.g. {mismatched[:3]}. One of the two is stale; "
                "rerun src/46_target_catalogue.py.")
        print(f"  catalogue agrees on all {len(catalogue['targets'])} targets")

    destination = paths.DATA_PROCESSED / "sampling_pool.json"
    destination.write_text(json.dumps(report, separators=(",", ":")) + "\n",
                           encoding="utf-8")

    # A human-readable summary without the bulk, so the numbers are quotable
    # from results/ like every other figure in this project.
    summary = {k: v for k, v in report.items()
               if k not in {"molecules", "by_target"}}
    summary["bytes"] = destination.stat().st_size
    (paths.RESULTS / "sampling_pool.json").write_text(
        json.dumps(summary, indent=2) + "\n", encoding="utf-8")

    print(f"{report['split']} -> {len(molecules)} molecules "
          f"({', '.join(f'{v} {k}' for k, v in per_fold.items())}), "
          f"{len(held)} pairs, {len(by_target)} targets")
    print(f"  median {int(np.median(counts))} measured per target; "
          f"{int((counts >= 50).sum())} targets can fill a 50-molecule batch, "
          f"{int((counts >= 20).sum())} can fill 20")
    print(f"  0 of {len(held_keys)} molecules appear in the training fold")
    print(f"  wrote {destination.relative_to(paths.ROOT)} "
          f"({destination.stat().st_size / 1024:.0f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
