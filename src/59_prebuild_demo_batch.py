"""Prebuild the screening result for the 50 demo molecules, offline.

The launch screen's button runs a real job: scoring the 50 examples takes
1.6 s once the models are in memory, but 43.2 s on a server that has just
started, because the first request pays for loading them (measured on this
laptop). In front of an audience that is the wrong moment to discover it, so
the batch is screened ahead of time into `results/demo_batch.json` and
`GET /api/demo-batch` hands it back.

The scoring is `app.backend.service.screen` and the merge is
`app.backend.main._merge`, the same two functions the live job calls. Nothing
is re-implemented here, so the prebuilt board is the board the button would
have produced.

Three fingerprints go into the file and are re-checked on every read
(`app/backend/demo_batch.py`): the demo molecules, `models/registry.json`, and
the row schema. Anything that would change the numbers makes the cache
invisible, and the interface silently runs the real job instead.

    python src/59_prebuild_demo_batch.py            # build it
    python src/59_prebuild_demo_batch.py --check    # verify, no scoring
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "src"))

SELF = "src/59_prebuild_demo_batch.py"
#: The reference target: the one the demo set, the receptors and the prebuilt
#: poses are all about.
TARGET = "P00533"

def verdict(result: dict) -> dict:
    """The counts the launch board shows, under the interface's definition.

    `service.screen` returns `n_in_domain`, which counts the toxicity domain
    only, so the headline the interface states -- how many molecules are inside
    *both* domains -- existed nowhere but in the browser
    (`app/frontend/src/lib/trust.ts`). The report quotes that headline, so it is
    recorded here, next to the rows it is computed from, and re-derived by
    `src/15_data_audit.py`.

    The threshold is the one the batch was screened at, so `in_domain` as the
    backend decided it is authoritative; the frontend only recomputes when the
    reader moves the slider.
    """
    def inside(domain: object) -> bool:
        return isinstance(domain, dict) and domain.get("in_domain") is True

    rows = result["rows"]
    tox = [inside(r.get("applicability_toxicity")) for r in rows]
    aff = [inside(r.get("applicability_affinity")) for r in rows]
    return {
        "trusted_both": sum(1 for t, a in zip(tox, aff) if t and a),
        "in_domain_toxicity": sum(tox),
        "in_domain_affinity": sum(aff),
        "definition": "trusted_both counts molecules inside the toxicity and "
                      "the affinity applicability domain at domain_threshold; "
                      "result.n_in_domain counts the toxicity domain alone",
    }


def build(threshold: float) -> int:
    from app.backend import demo_batch, main, service

    examples = json.loads(demo_batch.EXAMPLES.read_text(encoding="utf-8"))["examples"]
    smiles = [e["smiles"] for e in examples]
    print(f"screening {len(smiles)} demo molecules against {TARGET} "
          f"at threshold {threshold}...")

    started = time.monotonic()
    parts = [service.screen(smiles[i:i + main.CHUNK], TARGET, threshold=threshold)
             for i in range(0, len(smiles), main.CHUNK)]
    result = main._merge(parts)
    seconds = time.monotonic() - started

    failed = [r["smiles"] for r in result["rows"] if r["error"] is not None]
    if failed:
        print(f"refusing to write: {len(failed)} molecule(s) could not be "
              f"scored, starting with {failed[0]}", file=sys.stderr)
        return 1

    counts = verdict(result)
    doc = {
        "generated_by": SELF,
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "seconds": round(seconds, 2),
        "target_id": TARGET,
        "domain_threshold": threshold,
        "verdict": counts,
        "smiles": smiles,
        # Not decoration: the reader refuses the file when either has moved on.
        "examples_sha256": demo_batch.digest(demo_batch.EXAMPLES),
        "registry_sha256": demo_batch.digest(demo_batch.REGISTRY),
        "result": result,
    }
    demo_batch.PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = demo_batch.PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n",
                   encoding="utf-8")
    os.replace(tmp, demo_batch.PATH)

    size_kb = demo_batch.PATH.stat().st_size / 1024
    print(f"wrote {demo_batch.PATH.relative_to(ROOT)} "
          f"({size_kb:.0f} KB, {result['n_scored']}/{result['n_input']} scored, "
          f"{counts['trusted_both']} trusted by both models, "
          f"{counts['in_domain_toxicity']} in the toxicity domain, "
          f"{counts['in_domain_affinity']} in the affinity domain) "
          f"in {seconds:.1f} s.")
    return 0


def check() -> int:
    """Re-read the committed file exactly as the backend does."""
    from app.backend import demo_batch

    if not demo_batch.PATH.is_file():
        print(f"{demo_batch.PATH.relative_to(ROOT)} is not there; "
              f"run `python {SELF}`.", file=sys.stderr)
        return 1
    doc = demo_batch.batch()
    if doc is None:
        print("the file is present but this build will not serve it; the "
              "reason is on the warning line above.", file=sys.stderr)
        return 1
    rows = doc["result"]["rows"]
    recorded = doc.get("verdict")
    derived = verdict(doc["result"])
    if recorded is None:
        print("the file predates the verdict block; rebuild it with "
              f"`python {SELF}`.", file=sys.stderr)
        return 1
    disagree = {k: (recorded.get(k), v) for k, v in derived.items()
                if k != "definition" and recorded.get(k) != v}
    if disagree:
        print("the recorded verdict does not describe the rows: "
              + "; ".join(f"{k} says {a}, rows give {b}"
                          for k, (a, b) in disagree.items()), file=sys.stderr)
        return 1
    print(f"ok: {len(rows)} rows for {doc['target_id']} at threshold "
          f"{doc['domain_threshold']}, built {doc.get('generated_at', '?')}; "
          f"{derived['trusted_both']} trusted by both models "
          f"({derived['in_domain_toxicity']} toxicity, "
          f"{derived['in_domain_affinity']} affinity).")


def main_() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--check", action="store_true",
                        help="verify the committed file; no scoring")
    parser.add_argument("--threshold", type=float, default=None,
                        help="domain threshold to bake in; defaults to the "
                             "interface's own default")
    args = parser.parse_args()
    if args.check:
        return check()

    from tox21lib import applicability

    return build(args.threshold if args.threshold is not None
                 else applicability.DEFAULT_DOMAIN_THRESHOLD)


if __name__ == "__main__":
    sys.exit(main_())
