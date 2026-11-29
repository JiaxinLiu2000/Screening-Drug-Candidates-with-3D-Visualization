"""Build the mockup's fixture from real data and the real backend.

The browsable mockup must never show invented numbers. This script samples the
molecules exactly the way the proposed `GET /api/sample` endpoint would
(§G0 of docs/frontend/BACKEND_GAPS.md), sends them through the running backend,
and writes the response to `fixture.json` for the mockup to read.

Run with the backend live on 127.0.0.1:8000:

    .venv/Scripts/python.exe docs/frontend/mockup/make_fixture.py

Reproducible: the sample is drawn with a fixed seed and only from the held-out
test subset of the cold-drug split (see SPLIT). Sampling the training fold would
let the model answer questions it memorised.
"""

from __future__ import annotations

import json
import pathlib
import sys
import time
import urllib.error
import urllib.request

import numpy as np
import pandas as pd

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[3] / "src"))

from tox21lib import datasets, dti, paths  # noqa: E402

API = "http://127.0.0.1:8000"
TARGET = "P00533"          # EGFR; 109 measured pairs in the cold-drug test fold
N_MEASURED = 50
SEED = 0
OUT = pathlib.Path(__file__).with_name("fixture.json")
# Anchored to the repository, not the working directory: this script is as
# likely to be run from docs/frontend/mockup as from the root.
CATALOGUE = paths.DATA_PROCESSED / "kiba_target_catalogue.json"

# The fold to sample from. Cold drug, not random: the random split divides
# *pairs*, so all 2030 of its molecules appear in the training fold and
# "molecules the model has not seen" is false of every one of them. The
# cold-drug fold holds out whole molecules -- measured: 0 of its 203 test
# molecules appear in training -- and it is the fold the served affinity model
# is trained and scored on, so the batch, the axis and the accuracy figures all
# describe one population.
SPLIT = "kiba_cold_drug_seed0"

# Deliberate out-of-domain controls. Fixed and committed so a run is
# reproducible; see §G0 "对照分子清单要固定并提交".
CONTROLS = [
    ("CCO", "ethanol"),
    ("CC(C)C[C@H](N)C(=O)N[C@@H](Cc1ccccc1)C(=O)O", "a dipeptide"),
    ("O", "water"),
]


def post(path: str, payload: dict) -> dict:
    req = urllib.request.Request(
        API + path, data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def get(path: str) -> dict:
    with urllib.request.urlopen(API + path, timeout=120) as r:
        return json.load(r)


def sample() -> tuple[list[str], list[dict]]:
    """Reproduce the proposed /api/sample composition: measured + control."""
    raw = datasets.load_dti("KIBA")
    clean, _ = datasets.unique_molecules(raw)
    pairs, _ = dti.build_pairs(raw, clean)
    # `pairs` carries inchikey, not SMILES; the structure lives in `clean`.
    pairs = pairs.merge(clean[["inchikey", "canonical_smiles"]],
                        on="inchikey", how="left", validate="many_to_one")
    subset = (pd.read_csv(paths.SPLITS / f"{SPLIT}.csv")
              .sort_values("pair_index")["subset"].to_numpy())
    test = pairs.assign(subset=subset).query("subset == 'test'")
    mine = test[test["target_id"] == TARGET]
    if mine.empty:
        raise SystemExit(f"{TARGET} has no held-out test pairs")

    rng = np.random.default_rng(SEED)
    take = min(N_MEASURED, len(mine))
    picked = mine.iloc[rng.choice(len(mine), size=take, replace=False)]

    smiles: list[str] = []
    meta: list[dict] = []
    for _, row in picked.iterrows():
        smiles.append(row["canonical_smiles"])
        meta.append({"origin": "measured",
                     "measured_affinity": float(row["affinity"]),
                     "note": None})
    for smi, note in CONTROLS:
        smiles.append(smi)
        meta.append({"origin": "control", "measured_affinity": None,
                     "note": note})
    print(f"sampled {take} measured + {len(CONTROLS)} controls "
          f"from {len(mine)} available for {TARGET}")
    return smiles, meta


def main() -> None:
    try:
        health = get("/api/health")
    except urllib.error.URLError as exc:
        raise SystemExit(f"backend not reachable at {API}: {exc}") from exc
    print("health:", health)

    smiles, meta = sample()
    job = post("/api/screen", {"smiles": smiles, "target_id": TARGET,
                               "domain_threshold": 0.4})
    job_id = job["job_id"]
    print("job:", job_id)

    deadline = time.time() + 300
    while time.time() < deadline:
        state = get(f"/api/screen/{job_id}")
        if state.get("status") in {"done", "error"}:
            break
        time.sleep(1.0)
    else:
        raise SystemExit("timed out waiting for the job")
    if state["status"] == "error":
        raise SystemExit(f"job failed: {state.get('error')}")

    # Which affinity model the backend actually served. Recorded because the
    # honesty of the predicted-versus-measured comparison depends entirely on
    # it: a model trained on the random pair split has seen every molecule in
    # this batch, so agreement there is recall, not accuracy. Downstream
    # consumers read this field instead of assuming.
    models = get("/api/models")
    served = next(
        (m["name"] for m in (models.get("models") or [])
         if isinstance(m, dict) and m.get("loaded")
         and str(m.get("name", "")).startswith("affinity")),
        None)

    # The target grid is the first thing the reader sees, so it must be a real
    # list rather than three names and a row of grey tiles. The catalogue is
    # built from the same split CSV the model was scored on, so the count a
    # tile shows is the count a sampler could draw from.
    catalogue = json.loads(CATALOGUE.read_text(encoding="utf-8"))
    if catalogue["split"] != f"{SPLIT}:test":
        raise SystemExit(
            f"catalogue covers {catalogue['split']} but the fixture samples "
            f"{SPLIT}:test; rebuild it with src/46_target_catalogue.py"
        )

    fixture = {
        "generated_by": "docs/frontend/mockup/make_fixture.py",
        "api_health": health,
        "served_affinity_model": served,
        "target_id": TARGET,
        "split": f"{SPLIT}:test",
        "seed": SEED,
        "n_requested": N_MEASURED,
        "sample_meta": meta,
        "screen": state,
        "catalogue": catalogue,
    }
    OUT.write_text(json.dumps(fixture, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
