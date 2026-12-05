"""Read-only accessor over `results/demo_batch.json`, the prebuilt demo scores.

`src/59_prebuild_demo_batch.py` screens the 50 molecules of
`data/processed/demo_examples.json` once and writes the result here; the
launch screen serves it instead of running a job, so a demonstration opens the
results board in milliseconds rather than waiting out a cold start (measured on
this laptop: 43.2 s with the models unloaded, 1.6 s once warm).

The file is served only when it still describes what this build would compute.
Three fingerprints are checked, and a mismatch in any of them means the cache
is ignored rather than corrected -- the caller's fallback is to run the real
screen, which is cheap and always right:

* the demo molecules, so an edited `demo_examples.json` cannot be shown under
  yesterday's scores;
* `models/registry.json`, so retrained or swapped weights invalidate it;
* the schema of a result row, so a changed contract does not reach the
  interface as a half-populated board.

An absent file is the ordinary state of a fresh clone. Nothing here is ever
served *instead of* a result, so a malformed file is a warning in the log and
an empty answer, never a 503.
"""
from __future__ import annotations

import hashlib
import json
import logging
import threading
from pathlib import Path

LOG = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parents[2]
#: Module attributes rather than constants read once, so a test can point them
#: at a temporary directory.
PATH = ROOT / "results" / "demo_batch.json"
EXAMPLES = ROOT / "data" / "processed" / "demo_examples.json"
REGISTRY = ROOT / "models" / "registry.json"

_META_FIELDS = ("target_id", "domain_threshold", "smiles", "result",
                "examples_sha256", "registry_sha256")
_ROW_FIELDS = ("input_index", "smiles", "error", "affinity_kiba_score",
               "toxicity_risk_max", "applicability_toxicity")

_LOCK = threading.Lock()
#: What the parse below was made from: the file's (mtime_ns, size) and the
#: digests it is checked against. The digests belong in the stamp because a
#: batch can go stale without its own file changing -- retraining rewrites
#: `models/registry.json`, not `demo_batch.json`.
_STAMP: tuple | None = None
_PARSED: dict | None = None


def digest(path: Path) -> str | None:
    """sha256 of `path`, or None when it is not there."""
    try:
        return hashlib.sha256(path.read_bytes()).hexdigest()
    except OSError:
        return None


def _validate(doc: object) -> dict:
    if not isinstance(doc, dict):
        raise ValueError("top level is not an object")
    missing = [f for f in _META_FIELDS if f not in doc]
    if missing:
        raise ValueError(f"lacks {', '.join(missing)}")
    result = doc["result"]
    if not isinstance(result, dict) or not isinstance(result.get("rows"), list):
        raise ValueError("'result' has no rows")
    if len(result["rows"]) != len(doc["smiles"]):
        raise ValueError(f"{len(result['rows'])} rows for "
                         f"{len(doc['smiles'])} molecules")
    for position, row in enumerate(result["rows"]):
        if not isinstance(row, dict):
            raise ValueError(f"row {position} is not an object")
        absent = [f for f in _ROW_FIELDS if f not in row]
        if absent:
            raise ValueError(f"row {position} lacks {', '.join(absent)}")
        # The interface addresses rows by this index; a wrong one silently
        # shows one molecule's scores under another's name.
        if row["input_index"] != position:
            raise ValueError(f"row {position} is numbered {row['input_index']}")
        if row["smiles"] != doc["smiles"][position]:
            raise ValueError(f"row {position} is not the molecule at that index")

    for field, path in (("examples_sha256", EXAMPLES),
                        ("registry_sha256", REGISTRY)):
        current = digest(path)
        if doc[field] != current:
            raise ValueError(
                f"{path.name} has changed since the batch was built "
                f"({doc[field]} recorded, {current} now)")
    return doc


def batch() -> dict | None:
    """The prebuilt batch, or None when there is none this build can use."""
    global _STAMP, _PARSED
    try:
        stat = PATH.stat()
    except OSError:
        with _LOCK:
            _STAMP, _PARSED = None, None
        return None
    stamp = (stat.st_mtime_ns, stat.st_size, digest(EXAMPLES), digest(REGISTRY))
    with _LOCK:
        if stamp == _STAMP:
            return _PARSED
        try:
            parsed = _validate(json.loads(PATH.read_text(encoding="utf-8")))
        except (OSError, ValueError) as exc:
            # The stamp covers the fingerprint inputs too, so remembering a
            # rejection cannot outlive the thing that caused it, and a stale
            # 300 KB file is not re-parsed on every request.
            LOG.warning("ignoring %s: %s", PATH.name, exc)
            _STAMP, _PARSED = stamp, None
            return None
        _STAMP, _PARSED = stamp, parsed
        return parsed
