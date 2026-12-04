"""Prebuild the Vina pocket poses for the demo examples, offline.

The 3D panel's "docked into the co-crystal pocket" view runs AutoDock Vina
live, about 47 s of one core per molecule and pocket (`app/backend/service.py`,
`dock`). That is a long silence in front of an audience, so every molecule of
`data/processed/demo_examples.json` is docked into every prepared pocket under
`receptors/` the night before and `app/backend/vina_cache.py` serves the result
in milliseconds.

All 50 are docked, not just the EGFR group. The live button already docks
whatever the operator submits into whichever pocket is selected, so a prebuilt
aspirin-in-EGFR pose makes no claim the product does not already make on
demand; it only makes it instantly. (The DiffDock cache is the one that is
restricted by group -- see `src/57_prebuild_demo_poses.py`.)

Docking itself is `app.backend.service.dock`, the function behind the live
button: same Vina binary, same exhaustiveness, same seed, same pocket box.
Nothing is re-implemented here, and the manifest records that configuration so
the backend can refuse a cache built with a different one.

The run is resumable. Pairs whose MOL block still hashes to the manifest are
skipped, and the manifest is rewritten after every dock, so an interrupted run
keeps everything it finished.

    python src/58_prebuild_demo_vina.py --list       # what would run
    python src/58_prebuild_demo_vina.py --verify     # re-hash the cache
    python src/58_prebuild_demo_vina.py              # dock everything missing
    python src/58_prebuild_demo_vina.py --pdb 1M17 --only gefitinib --force
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "src"))

EXAMPLES = ROOT / "data" / "processed" / "demo_examples.json"
RECEPTORS = ROOT / "receptors"
OUT = ROOT / "results" / "demo_vina_poses"
MANIFEST = OUT / "manifest.json"
SELF = "src/58_prebuild_demo_vina.py"


def load_examples() -> list[dict]:
    doc = json.loads(EXAMPLES.read_text(encoding="utf-8"))
    return doc["examples"]


def pockets() -> list[str]:
    """Every PDB id with a prepared pocket, receptor and crystal ligand.

    The same triple `/api/structures` advertises, so the cache covers exactly
    what the interface can ask for.
    """
    ids = []
    for pocket in sorted(RECEPTORS.glob("*_pocket.json")):
        pdb_id = pocket.name.split("_")[0]
        if ((RECEPTORS / f"{pdb_id}_receptor.pdb").is_file()
                and (RECEPTORS / f"{pdb_id}_ligand.sdf").is_file()):
            ids.append(pdb_id)
    return ids


def load_manifest() -> dict:
    if not MANIFEST.is_file():
        return {"poses": {}}
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    manifest.setdefault("poses", {})
    return manifest


def save_manifest(manifest: dict) -> None:
    # Temp file then replace, so a kill mid-write cannot leave a truncated
    # manifest. The backend ignores an unparseable one, which would silently
    # cost every prebuilt pose.
    OUT.mkdir(parents=True, exist_ok=True)
    tmp = MANIFEST.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
                   encoding="utf-8")
    os.replace(tmp, MANIFEST)


def is_valid(manifest: dict, key: str) -> bool:
    """True when the manifest has `key` and its MOL block still hashes to it."""
    entry = manifest["poses"].get(key)
    if entry is None:
        return False
    path = OUT / entry["molblock"]
    return (path.is_file()
            and hashlib.sha256(path.read_bytes()).hexdigest() == entry["sha256"])


def fmt(seconds: float) -> str:
    seconds = int(round(seconds))
    h, rest = divmod(seconds, 3600)
    m, s = divmod(rest, 60)
    return f"{h}h{m:02d}m{s:02d}s" if h else f"{m}m{s:02d}s"


def inchikey_of(smiles: str) -> str:
    from rdkit import Chem

    mol = Chem.MolFromSmiles(smiles)
    if mol is None:
        raise SystemExit(f"RDKit could not parse {smiles!r}; "
                         "rebuild data/processed/demo_examples.json.")
    return Chem.MolToInchiKey(mol)


def plan(args: argparse.Namespace) -> list[tuple[dict, str]]:
    """Every (example, pdb_id) pair the run covers, in a stable order."""
    examples = load_examples()
    available = pockets()
    if not available:
        raise SystemExit(f"no prepared pocket under {RECEPTORS}; "
                         "run python src/41_docking_scaleup.py --set all first.")

    ids = available
    if args.pdb:
        wanted = [s.strip() for s in args.pdb.split(",") if s.strip()]
        unknown = [s for s in wanted if s not in available]
        if unknown:
            raise SystemExit(f"no prepared pocket for: {', '.join(unknown)}. "
                             f"Available: {', '.join(available)}")
        ids = wanted

    if args.only:
        slugs = [s.strip() for s in args.only.split(",") if s.strip()]
        known = {e["slug"] for e in examples}
        unknown = [s for s in slugs if s not in known]
        if unknown:
            raise SystemExit(f"not a demo slug: {', '.join(unknown)}")
        examples = [e for e in examples if e["slug"] in slugs]

    return [(e, pdb_id) for e in examples for pdb_id in ids]


def cmd_list(pairs: list[tuple[dict, str]], manifest: dict,
             args: argparse.Namespace) -> int:
    from app.backend import vina_cache

    cached = 0
    lines = []
    for example, pdb_id in pairs:
        key = vina_cache.key(example["inchikey"], pdb_id)
        ok = is_valid(manifest, key)
        cached += ok
        lines.append(f"  {'cached' if ok else 'todo  '}  "
                     f"{example['slug']:<16} {pdb_id}  {example['name']}")
    pending = len(pairs) if args.force else len(pairs) - cached
    print(f"{len(pairs)} (molecule, pocket) pair(s) in scope, {cached} cached "
          f"and hash-valid, {pending} would run{' (--force)' if args.force else ''}.")
    print("\n".join(lines))
    return 0


def cmd_verify(manifest: dict) -> int:
    poses = manifest["poses"]
    if not poses:
        print("cache is empty; nothing to verify.")
        return 0
    bad = 0
    for key, entry in sorted(poses.items()):
        path = OUT / entry["molblock"]
        if not path.is_file():
            status = "MISSING"
        elif hashlib.sha256(path.read_bytes()).hexdigest() != entry["sha256"]:
            status = "HASH MISMATCH"
        else:
            status = "ok"
        if status != "ok":
            bad += 1
        print(f"  {status:<13} {entry.get('slug', '?'):<16} {key}")
    print(f"{len(poses) - bad}/{len(poses)} cached poses verified.")
    return 1 if bad else 0


def cmd_dock(pairs: list[tuple[dict, str]], manifest: dict,
             args: argparse.Namespace) -> int:
    from app.backend import service, vina_cache

    from tox21lib import docking as dk

    if not dk.VINA_EXE.exists():
        print(f"refusing to start: AutoDock Vina is not at {dk.VINA_EXE}. "
              "Run python src/29_self_docking.py once.", file=sys.stderr)
        return 2

    config = {"vina_version": dk.VINA_VERSION,
              "exhaustiveness": dk.EXHAUSTIVENESS,
              "seed": service.DOCK_VINA_SEED}
    if manifest["poses"]:
        recorded = {k: manifest.get(k) for k in config}
        if recorded != config and not args.force:
            print(f"refusing to mix runs: the manifest was built with "
                  f"{recorded}, this host runs {config}. The backend serves a "
                  "cache only when the two agree. Re-run with --force to "
                  "re-dock and overwrite the record.", file=sys.stderr)
            return 2

    pending = [(e, pdb) for e, pdb in pairs
               if args.force
               or not is_valid(manifest, vina_cache.key(e["inchikey"], pdb))]
    if args.limit is not None:
        pending = pending[:args.limit]
    if not pending:
        print("nothing to dock: every selected pair is cached and hash-valid.")
        return 0

    manifest.update({"generated_by": SELF, **config})
    print(f"docking {len(pending)} pair(s) with Vina {dk.VINA_VERSION}, "
          f"exhaustiveness {dk.EXHAUSTIVENESS}; about 47 s each.")

    durations: list[float] = []
    for i, (example, pdb_id) in enumerate(pending, 1):
        key = vina_cache.key(example["inchikey"], pdb_id)
        # The file name is the key; the backend refuses anything else, and the
        # InChIKey in the JSON is re-derived here rather than trusted.
        if inchikey_of(example["smiles"]) != example["inchikey"]:
            print(f"  {example['slug']}: the SMILES does not reproduce its "
                  "InChIKey; rebuild data/processed/demo_examples.json.",
                  file=sys.stderr)
            return 1

        start = time.monotonic()
        try:
            result = service.dock(example["smiles"], pdb_id)
        except Exception as exc:  # noqa: BLE001 - keep what finished, say why
            print(f"  [{i}/{len(pending)}] {example['slug']} {pdb_id}: FAILED "
                  f"{type(exc).__name__}: {exc}", file=sys.stderr)
            print("stopping; finished pairs are already saved.", file=sys.stderr)
            return 1
        seconds = time.monotonic() - start
        durations.append(seconds)

        molblock = result["molblock"].encode("utf-8")
        OUT.mkdir(parents=True, exist_ok=True)
        (OUT / f"{key}.mol").write_bytes(molblock)
        manifest["poses"][key] = {
            "slug": example["slug"], "name": example["name"],
            "smiles": example["smiles"], "pdb_id": pdb_id,
            # The pipeline's own numbers, not ones typed here: the panel must
            # say exactly what the live button says.
            "vina_score": result["vina_score"], "n_poses": result["n_poses"],
            "all_scores": result["all_scores"],
            "molblock": f"{key}.mol",
            "sha256": hashlib.sha256(molblock).hexdigest(),
            "seconds": round(seconds, 2),
            "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        }
        save_manifest(manifest)

        mean = sum(durations) / len(durations)
        left = len(pending) - i
        print(f"  [{i}/{len(pending)}] {example['slug']} {pdb_id}: "
              f"{fmt(seconds)} (score {result['vina_score']} kcal/mol); "
              f"mean {fmt(mean)}, about {fmt(mean * left)} remaining for {left}.",
              flush=True)
    print(f"done: {len(manifest['poses'])} poses in {MANIFEST.relative_to(ROOT)}.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--only", help="comma-separated demo slugs")
    parser.add_argument("--pdb", help="comma-separated PDB ids; default every "
                                      "prepared pocket")
    parser.add_argument("--limit", type=int, help="dock at most N pairs")
    parser.add_argument("--force", action="store_true",
                        help="re-dock even if cached and hash-valid")
    parser.add_argument("--list", action="store_true",
                        help="show what would run and what is cached")
    parser.add_argument("--verify", action="store_true",
                        help="re-hash every cached MOL block; no docking")
    args = parser.parse_args()

    manifest = load_manifest()
    if args.verify:
        return cmd_verify(manifest)
    pairs = plan(args)
    if args.list:
        return cmd_list(pairs, manifest, args)
    return cmd_dock(pairs, manifest, args)


if __name__ == "__main__":
    sys.exit(main())
