"""Read-only accessor over `results/demo_vina_poses/`, the prebuilt Vina poses.

`src/58_prebuild_demo_vina.py` writes `manifest.json` plus one MOL block per
(molecule, pocket) pair; this module only reads them. A live dock costs about
47 s of one core, which is a long silence in front of an audience, so the demo
set is docked ahead of time and `service.dock` answers from here when the pair
is on disk.

Two rules keep the cache from becoming a different claim than the live button:

*The configuration must match.* The manifest records the Vina version,
exhaustiveness and seed the poses came from. If any of them differs from what
this process would run now, the cache is ignored entirely rather than served
under today's caption -- the 52.8% / 78.5% success rates the interface quotes
belong to one configuration.

*The coordinates must match their numbers.* Every MOL block is hashed into the
manifest and re-hashed on read, exactly as `pose_cache` does for DiffDock.

An absent directory is the ordinary state of a fresh clone, so it reads as an
empty cache. A manifest that is present but malformed reads as empty too, and
not as a 503: unlike the DiffDock cache, nothing here is ever served *instead
of* a result -- a miss simply runs Vina. Breaking the dock button over an
unreadable optimisation would be the wrong trade.
"""
from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
from pathlib import Path

LOG = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parents[2]
#: A module attribute rather than a constant read once, so a test can point it
#: at a temporary directory.
DIR = ROOT / "results" / "demo_vina_poses"

_KEY = re.compile(r"^([A-Z]{14}-[A-Z]{10}-[A-Z])_([A-Za-z0-9]{4})$")
_ENTRY_FIELDS = ("slug", "name", "smiles", "pdb_id", "vina_score", "n_poses",
                 "all_scores", "molblock", "sha256")

_LOCK = threading.Lock()
#: (mtime_ns, size) of the manifest the parse below came from.
_STAMP: tuple[int, int] | None = None
_PARSED: dict = {}


def key(inchikey: str, pdb_id: str) -> str:
    """The cache key for one (molecule, pocket) pair.

    Both halves are needed: the same molecule docked into 1M17 and into 4HJO
    are different poses with different scores.
    """
    return f"{inchikey}_{pdb_id}"


def _validate(manifest: object) -> dict:
    """The manifest, or a reason it cannot be trusted."""
    if not isinstance(manifest, dict):
        raise ValueError("top level is not an object")
    poses = manifest.get("poses")
    if not isinstance(poses, dict):
        raise ValueError("'poses' is missing or not an object")
    for name, entry in poses.items():
        match = _KEY.match(name)
        if not match:
            raise ValueError(f"{name!r} is not <InChIKey>_<PDB id>")
        if not isinstance(entry, dict):
            raise ValueError(f"entry {name} is not an object")
        missing = [f for f in _ENTRY_FIELDS if f not in entry]
        if missing:
            raise ValueError(f"entry {name} lacks {', '.join(missing)}")
        # The file name is joined onto DIR; refuse anything that could leave it.
        if entry["molblock"] != f"{name}.mol":
            raise ValueError(f"entry {name} names the file {entry['molblock']!r}")
        if entry["pdb_id"] != match.group(2):
            raise ValueError(f"entry {name} says pdb_id {entry['pdb_id']!r}")
        if not re.fullmatch(r"[0-9a-f]{64}", str(entry["sha256"])):
            raise ValueError(f"entry {name} has no valid sha256")
    return manifest


def _manifest() -> dict:
    """The parsed manifest, re-read only when the file changed on disk."""
    global _STAMP, _PARSED
    path = DIR / "manifest.json"
    try:
        stat = path.stat()
    except OSError:
        with _LOCK:
            _STAMP, _PARSED = None, {}
        return {}
    stamp = (stat.st_mtime_ns, stat.st_size)
    with _LOCK:
        if stamp == _STAMP:
            return _PARSED
        try:
            parsed = _validate(json.loads(path.read_text(encoding="utf-8")))
        except (OSError, ValueError) as exc:
            # Do not remember the stamp: a manifest caught mid-write by the
            # prebuild recovers on the next call without a restart.
            LOG.warning("ignoring %s: %s", path, exc)
            _STAMP, _PARSED = None, {}
            return {}
        _STAMP, _PARSED = stamp, parsed
        return parsed


def entries() -> dict[str, dict]:
    """`<InChIKey>_<PDB id>` -> manifest entry; empty when nothing is prebuilt."""
    return _manifest().get("poses", {})


def meta() -> dict:
    """Run-level fields: the configuration the poses were produced with."""
    manifest = _manifest()
    return {"vina_version": manifest.get("vina_version"),
            "exhaustiveness": manifest.get("exhaustiveness"),
            "seed": manifest.get("seed")}


def lookup(inchikey: str, pdb_id: str, *, vina_version: str,
           exhaustiveness: int, seed: int) -> dict | None:
    """The prebuilt `/api/dock` result for this pair, or None.

    None covers every ordinary miss -- nothing prebuilt, this pair not in the
    demo set, the file edited since, the manifest written by a different Vina
    -- because the caller's answer to all of them is the same: run the dock.
    """
    entry = entries().get(key(inchikey, pdb_id))
    if entry is None:
        return None

    info = meta()
    current = (vina_version, exhaustiveness, seed)
    recorded = (info["vina_version"], info["exhaustiveness"], info["seed"])
    if recorded != current:
        LOG.warning("ignoring the prebuilt Vina cache: it was built with "
                    "%s, this host runs %s", recorded, current)
        return None

    path = DIR / entry["molblock"]
    try:
        data = path.read_bytes()
    except OSError:
        LOG.warning("%s is in manifest.json but not on disk", path.name)
        return None
    if hashlib.sha256(data).hexdigest() != entry["sha256"]:
        LOG.warning("%s does not match its manifest hash, so its score does "
                    "not describe it", path.name)
        return None

    return {
        "pdb_id": entry["pdb_id"],
        "smiles": entry["smiles"],
        "molblock": data.decode("utf-8"),
        "vina_score": entry["vina_score"],
        "n_poses": entry["n_poses"],
        "all_scores": entry["all_scores"],
        "vina_version": vina_version,
        "exhaustiveness": exhaustiveness,
        "seed": seed,
        # The live path says "job". Same Vina, same settings, same pocket --
        # the only difference is when it ran, and the panel may say so.
        "source": "prebuilt",
    }
