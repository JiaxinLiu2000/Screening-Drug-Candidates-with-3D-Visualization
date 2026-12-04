"""Read-only accessor over `results/demo_poses/`, the prebuilt EGFR poses.

`src/57_prebuild_demo_poses.py` writes `manifest.json` plus one SDF per
molecule; this module only reads them. An absent directory is the ordinary
state of a fresh clone (the prebuild takes hours), so it reads as an empty
cache and not as an error. A manifest that is present but malformed is the
opposite: serving half of a broken file would show poses whose numbers nobody
can vouch for, so it is refused with a 503.
"""
from __future__ import annotations

import hashlib
import json
import re
import threading
from pathlib import Path

from app.backend.errors import ApiError

ROOT = Path(__file__).resolve().parents[2]
#: A module attribute rather than a constant read once, so a test can point it
#: at a temporary directory.
DIR = ROOT / "results" / "demo_poses"

_INCHIKEY = re.compile(r"^[A-Z]{14}-[A-Z]{10}-[A-Z]$")
_ENTRY_FIELDS = ("slug", "name", "smiles", "method", "rank", "confidence",
                 "posebusters_valid", "posebusters_checks_passed",
                 "posebusters_checks_total", "search", "sdf", "sha256")

_LOCK = threading.Lock()
#: (mtime_ns, size) of the manifest the parse below came from.
_STAMP: tuple[int, int] | None = None
_PARSED: dict = {}


def _malformed(why: str) -> ApiError:
    return ApiError(503, "pose_cache_malformed",
                    f"results/demo_poses/manifest.json is present but unusable: {why}",
                    fix="python src/57_prebuild_demo_poses.py --verify")


def _validate(manifest: object) -> dict:
    if not isinstance(manifest, dict):
        raise _malformed("top level is not an object")
    poses = manifest.get("poses")
    if not isinstance(poses, dict):
        raise _malformed("'poses' is missing or not an object")
    for key, entry in poses.items():
        if not _INCHIKEY.match(key):
            raise _malformed(f"{key!r} is not an InChIKey")
        if not isinstance(entry, dict):
            raise _malformed(f"entry {key} is not an object")
        missing = [f for f in _ENTRY_FIELDS if f not in entry]
        if missing:
            raise _malformed(f"entry {key} lacks {', '.join(missing)}")
        # The file name is joined onto DIR; refuse anything that could leave it.
        if entry["sdf"] != f"{key}.sdf":
            raise _malformed(f"entry {key} names the file {entry['sdf']!r}")
        if not re.fullmatch(r"[0-9a-f]{64}", str(entry["sha256"])):
            raise _malformed(f"entry {key} has no valid sha256")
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
            # Do not remember the stamp: the next request retries, so a
            # manifest caught mid-write recovers without a restart.
            _STAMP, _PARSED = None, {}
            raise _malformed(str(exc)) from exc
        except ApiError:
            _STAMP, _PARSED = None, {}
            raise
        _STAMP, _PARSED = stamp, parsed
        return parsed


def entries() -> dict[str, dict]:
    """InChIKey -> manifest entry; empty when nothing is prebuilt."""
    return _manifest().get("poses", {})


def meta() -> dict:
    """Run-level fields: backend, receptor, target, image."""
    manifest = _manifest()
    return {"backend": manifest.get("backend"),
            "receptor": manifest.get("receptor_pdb"),
            "target": manifest.get("target"),
            "image": manifest.get("image")}


def lookup(inchikey: str) -> dict | None:
    return entries().get(inchikey)


def sdf_bytes(inchikey: str) -> bytes:
    """The pose file for `inchikey`, hash-checked against the manifest.

    The entry's confidence and PoseBusters counts describe one specific set of
    coordinates; different coordinates under those numbers would misreport.
    """
    entry = lookup(inchikey)
    if entry is None:
        raise ApiError(404, "pose_asset_none",
                       f"no prebuilt pose for {inchikey!r}.")
    path = DIR / entry["sdf"]
    try:
        data = path.read_bytes()
    except OSError as exc:
        raise ApiError(503, "pose_asset_missing",
                       f"{path.name} is listed in the manifest but is not in "
                       "results/demo_poses/.") from exc
    if hashlib.sha256(data).hexdigest() != entry["sha256"]:
        raise ApiError(
            503, "pose_asset_modified",
            f"{path.name} does not match the hash recorded in manifest.json, "
            "so its confidence and PoseBusters counts do not describe it.")
    return data
