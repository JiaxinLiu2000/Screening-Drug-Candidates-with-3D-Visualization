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
FOLD = "test"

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
    held = pairs.assign(subset=subset).query("subset == @FOLD")

    # The claim the interface makes about this pool, checked rather than
    # trusted. If a future split change breaks it, this fails loudly instead of
    # letting the interface keep saying "the model has not seen these".
    train_keys = set(pairs.loc[subset == "train", "inchikey"])
    test_keys = set(held["inchikey"])
    leaked = train_keys & test_keys
    if leaked:
        raise SystemExit(
            f"{len(leaked)} of the {len(test_keys)} held-out molecules also "
            f"appear in the training fold. The pool's central claim is false; "
            f"refusing to write it.")

    smiles_by_key = dict(zip(clean["inchikey"], clean["canonical_smiles"]))
    missing = [k for k in test_keys if k not in smiles_by_key]
    if missing:
        raise SystemExit(f"{len(missing)} held-out molecules have no SMILES")

    # Molecules, in a stable order so a seeded draw is reproducible across runs.
    molecules = [{"inchikey": k, "smiles": smiles_by_key[k]}
                 for k in sorted(test_keys)]
    index = {k: i for i, (k) in enumerate(sorted(test_keys))}

    # Per target: which pool molecules have a measured affinity against it.
    # Stored as indices into `molecules` rather than repeated SMILES, which
    # keeps the file small enough to commit without thinking about it.
    by_target: dict[str, dict] = {}
    for target_id, rows in held.groupby("target_id"):
        entries = sorted(
            ({"i": index[r.inchikey], "y": round(float(r.affinity), 4)}
             for r in rows.itertuples(index=False)),
            key=lambda e: e["i"])
        by_target[str(target_id)] = {
            "n_measured": len(entries),
            "measured": entries,
        }

    counts = np.array([v["n_measured"] for v in by_target.values()])
    report = {
        "generated_by": "src/51_sampling_pool.py",
        "split": f"{SPLIT}:{FOLD}",
        "claim": (
            "Every molecule here is held out of the served model's training "
            "fold. Verified at build time: 0 of the "
            f"{len(test_keys)} appear in the training fold."),
        "caveat": (
            "A cold-drug fold holds out whole molecules, so the pool is small "
            f"({len(test_keys)} molecules) and different targets will draw "
            "overlapping sets. The interface may say so; it must not claim "
            "every batch is a fresh set of molecules."),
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
                f"pool is {report['split']!r}; regenerate "
                "src/46_target_catalogue.py first")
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

    print(f"{SPLIT}:{FOLD} -> {len(molecules)} molecules, {len(held)} pairs, "
          f"{len(by_target)} targets")
    print(f"  median {int(np.median(counts))} measured per target; "
          f"{int((counts >= 50).sum())} targets can fill a 50-molecule batch, "
          f"{int((counts >= 20).sum())} can fill 20")
    print(f"  0 of {len(test_keys)} molecules appear in the training fold")
    print(f"  wrote {destination.relative_to(paths.ROOT)} "
          f"({destination.stat().st_size / 1024:.0f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
