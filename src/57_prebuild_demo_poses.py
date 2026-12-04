"""Prebuild the EGFR docked poses for the demo examples, offline.

A live DiffDock run costs 65 s on an RTX 3080
(`results/egfr_three_complex_archive/evidence_manifest.json`, 65.4 s for 3POZ)
and 485 s of inference on a 10-core CPU with no GPU passed through
(`app/backend/pose_jobs.py`, `TYPICAL_SECONDS`; 640 s end to end). Neither is
acceptable in front of an audience, so the poses are docked the night before
and the backend serves them from `results/demo_poses/`.

Only the `egfr` group of `data/processed/demo_examples.json` is docked (24 of
50). Its `dockable_note` gives the reason: "The prepared receptor is EGFR;
docking the controls into it would render a precise picture of a binding event
nobody claims happens."

Docking itself is `app.backend.pose_jobs._dock`, the function behind the live
button: same container, same pinned image digest, same PoseBusters validation.
Nothing is re-implemented here.

The run is resumable. Entries whose SDF still hashes to the manifest are
skipped, and the manifest is rewritten after every molecule, so an interrupted
run keeps everything it finished.

    python src/57_prebuild_demo_poses.py --list      # what would run; no docker
    python src/57_prebuild_demo_poses.py --verify    # re-hash the cache; no docker
    python src/57_prebuild_demo_poses.py             # dock everything missing
    python src/57_prebuild_demo_poses.py --only gefitinib,erlotinib --force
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

EXAMPLES = ROOT / "data" / "processed" / "demo_examples.json"
OUT = ROOT / "results" / "demo_poses"
MANIFEST = OUT / "manifest.json"
SELF = "src/57_prebuild_demo_poses.py"


def load_examples(all_groups: bool = False) -> tuple[dict, list[dict]]:
    """The demo file and the molecules this run may dock.

    The `dockable` flag marks the EGFR group, which is what the 3POZ receptor
    is for. `--all-groups` ignores it and docks all 50, which is a demo
    decision, not a scientific one: a kinase inhibitor for another target or a
    non-kinase control still produces a rank-1 pose in EGFR, and the panel
    renders it with the same confidence it renders gefitinib. Use it when the
    demo needs every example to open instantly; say out loud what a control's
    pose means.
    """
    doc = json.loads(EXAMPLES.read_text(encoding="utf-8"))
    if all_groups:
        return doc, list(doc["examples"])
    return doc, [e for e in doc["examples"] if e["dockable"]]


def load_manifest() -> dict:
    if not MANIFEST.is_file():
        return {"poses": {}}
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    if not isinstance(manifest.get("poses"), dict):
        raise SystemExit(f"{MANIFEST} has no 'poses' object; fix or delete it.")
    return manifest


def save_manifest(manifest: dict) -> None:
    # Temp file then replace, so a kill mid-write cannot leave a truncated
    # manifest that the backend would refuse.
    OUT.mkdir(parents=True, exist_ok=True)
    tmp = MANIFEST.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
                   encoding="utf-8")
    os.replace(tmp, MANIFEST)


def is_valid(manifest: dict, key: str) -> bool:
    """True when the manifest has `key` and its SDF still hashes to the record."""
    entry = manifest["poses"].get(key)
    if entry is None:
        return False
    path = OUT / entry["sdf"]
    return (path.is_file()
            and hashlib.sha256(path.read_bytes()).hexdigest() == entry["sha256"])


def fmt(seconds: float) -> str:
    seconds = int(round(seconds))
    h, rem = divmod(seconds, 3600)
    m, s = divmod(rem, 60)
    return f"{h}h{m:02d}m{s:02d}s" if h else f"{m}m{s:02d}s"


def select(dockable: list[dict], args: argparse.Namespace) -> list[dict]:
    if args.only:
        wanted = [s.strip() for s in args.only.split(",") if s.strip()]
        known = {e["slug"] for e in dockable}
        unknown = [s for s in wanted if s not in known]
        if unknown:
            raise SystemExit(f"not a dockable slug: {', '.join(unknown)}. "
                             f"Dockable: {', '.join(sorted(known))}")
        dockable = [e for e in dockable if e["slug"] in wanted]
    return dockable


def cmd_list(todo_pool: list[dict], manifest: dict, args: argparse.Namespace) -> int:
    cached = [e for e in todo_pool if is_valid(manifest, e["inchikey"])]
    pending = [e for e in todo_pool if args.force or e not in cached]
    scope = "all groups" if args.all_groups else "group 'egfr'"
    print(f"{len(todo_pool)} molecules ({scope}), {len(cached)} cached and "
          f"hash-valid, {len(pending)} would run"
          f"{' (--force)' if args.force else ''}.")
    if not manifest["poses"]:
        print(f"cache: empty ({MANIFEST.relative_to(ROOT)} absent or has no poses)")
    for e in todo_pool:
        state = ("cached" if is_valid(manifest, e["inchikey"]) else "todo  ")
        print(f"  {state}  {e['slug']:<16} {e['inchikey']}  {e['name']}")
    return 0


def cmd_verify(manifest: dict) -> int:
    poses = manifest["poses"]
    if not poses:
        print("cache is empty; nothing to verify.")
        return 0
    bad = 0
    for key, entry in sorted(poses.items()):
        path = OUT / entry["sdf"]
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


def cmd_dock(todo_pool: list[dict], manifest: dict, args: argparse.Namespace) -> int:
    from app.backend import pose_jobs
    from rdkit import Chem

    status = pose_jobs._availability()
    if not status["enabled"]:
        print(f"refusing to start: docking is unavailable on this host. {status['note']}",
              file=sys.stderr)
        return 2
    backend = status["backend"]

    if manifest["poses"]:
        previous = (manifest.get("backend"), manifest.get("image"))
        if previous != (backend, pose_jobs.IMAGE) and not args.force:
            print("refusing to mix runs: the manifest was built with "
                  f"backend={previous[0]!r}, image={previous[1]!r}; this host is "
                  f"backend={backend!r}, image={pose_jobs.IMAGE!r}. The manifest "
                  "records one of each. Re-run with --force to re-dock the "
                  "selected molecules and overwrite the record.", file=sys.stderr)
            return 2

    pending = [e for e in todo_pool
               if args.force or not is_valid(manifest, e["inchikey"])]
    if args.limit is not None:
        pending = pending[:args.limit]
    if not pending:
        print("nothing to dock: every selected molecule is cached and hash-valid.")
        return 0

    manifest.update({"generated_by": SELF, "image": pose_jobs.IMAGE,
                     "backend": backend, "target": "P00533", "receptor_pdb": "3POZ"})
    print(f"docking {len(pending)} molecule(s) on {backend}; typical "
          f"{status['typical_seconds']} s each (rounded up from measurements).")

    durations: list[float] = []
    failed: list[tuple[str, str]] = []
    for i, e in enumerate(pending, 1):
        key = e["inchikey"]
        mol = Chem.MolFromSmiles(e["smiles"])
        if mol is None or Chem.MolToInchiKey(mol) != key:
            print(f"  {e['slug']}: the SMILES does not reproduce its InChIKey; "
                  "rebuild data/processed/demo_examples.json.", file=sys.stderr)
            return 1
        start = time.monotonic()
        try:
            pose, sdf = pose_jobs._dock(e["smiles"])
        except Exception as exc:  # noqa: BLE001 - keep what finished, say why
            print(f"  [{i}/{len(pending)}] {e['slug']}: FAILED "
                  f"{type(exc).__name__}: {exc}", file=sys.stderr)
            failed.append((e["slug"], f"{type(exc).__name__}: {exc}"))
            if not args.keep_going:
                print("stopping; finished molecules are already saved. "
                      "Re-run with --keep-going to dock the rest and collect "
                      "every failure at the end.", file=sys.stderr)
                return 1
            continue
        seconds = time.monotonic() - start
        durations.append(seconds)

        (OUT / f"{key}.sdf").parent.mkdir(parents=True, exist_ok=True)
        (OUT / f"{key}.sdf").write_bytes(sdf)
        manifest["poses"][key] = {
            "slug": e["slug"], "name": e["name"], "smiles": e["smiles"],
            # The pipeline's own label, not one typed here: the panel must say
            # exactly what the live "predict pose" button says.
            "method": pose["method"], "rank": pose["rank"],
            "confidence": pose["confidence"],
            "posebusters_valid": pose["posebusters_valid"],
            "posebusters_checks_passed": pose["posebusters_checks_passed"],
            "posebusters_checks_total": pose["posebusters_checks_total"],
            "search": pose["search"], "sdf": f"{key}.sdf",
            "sha256": hashlib.sha256(sdf).hexdigest(),
            "seconds": round(seconds, 2),
            "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        }
        save_manifest(manifest)

        mean = sum(durations) / len(durations)
        left = len(pending) - i
        print(f"  [{i}/{len(pending)}] {e['slug']}: {fmt(seconds)} "
              f"(PoseBusters {pose['posebusters_checks_passed']}/"
              f"{pose['posebusters_checks_total']}, confidence {pose['confidence']}); "
              f"mean {fmt(mean)}, about {fmt(mean * left)} remaining for {left}.")
    print(f"done: {len(manifest['poses'])} poses in {MANIFEST.relative_to(ROOT)}.")
    if failed:
        print(f"{len(failed)} molecule(s) produced no pose:", file=sys.stderr)
        for slug, why in failed:
            print(f"  {slug}: {why}", file=sys.stderr)
        return 1
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--only", help="comma-separated slugs")
    parser.add_argument("--limit", type=int, help="dock at most N molecules")
    parser.add_argument("--force", action="store_true",
                        help="re-dock even if cached and hash-valid")
    parser.add_argument("--list", action="store_true",
                        help="show what would run and what is cached; no docking")
    parser.add_argument("--verify", action="store_true",
                        help="re-hash every cached SDF; no docker, no network")
    parser.add_argument("--all-groups", action="store_true",
                        help="dock all 50 examples, not only the EGFR group")
    parser.add_argument("--keep-going", action="store_true",
                        help="dock the rest after a molecule fails, and list "
                             "every failure at the end")
    args = parser.parse_args()

    _, dockable = load_examples(args.all_groups)
    manifest = load_manifest()
    if args.verify:
        return cmd_verify(manifest)
    pool = select(dockable, args)
    if args.list:
        return cmd_list(pool, manifest, args)
    return cmd_dock(pool, manifest, args)


if __name__ == "__main__":
    sys.exit(main())
