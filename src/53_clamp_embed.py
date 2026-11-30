"""Export CLAMP molecule embeddings for the Tox21 molecules.

This is the last open representation question. A 25-model, 25-dataset benchmark
under scaffold splits found almost no pretrained molecular embedding
significantly better than count-ECFP -- with one exception, CLAMP. Our own
negative result (a GIN that matches but never beats a random forest on Morgan
bits) is the same observation, and count-ECFP is already tested here and makes
no difference. CLAMP is the half of that comparison with a published effect
behind it.

**Runs in a separate interpreter.** CLAMP pins a dependency set that conflicts
with this project's (its own `clip`, `mhnreact`, `swifter`, and a torch build of
its own), so it is installed in `.venv-clamp` and this script is executed by
*that* interpreter. It writes a plain `.npz` and nothing else; every model fitted
on these features is fitted by the project interpreter from the committed
artefact. Mixing the two environments in one process is how a dependency
conflict turns into a wrong number.

The checkpoint is fetched manually rather than by the library: CLAMP shells out
to `wget`, which does not exist on Windows, and fails with a missing-file error
that names neither the download nor the reason.

Outputs:
    data/processed/clamp_tox21.npz
    results/clamp_embed.json

Usage:
    .venv-clamp/Scripts/python.exe src/53_clamp_embed.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
MODEL_DIR = ROOT / "data" / "models" / "clamp_clip"
PROCESSED = ROOT / "data" / "processed"
RESULTS = ROOT / "results"

#: Published alongside the paper; see clamp/models/pretrained.py.
CHECKPOINT_URL = "https://cloud.ml.jku.at/s/7nxgpAQrTr69Rp2/download/checkpoint.pt"
HP_URL = "https://cloud.ml.jku.at/s/dRX9TWPrF7WqnHd/download/hp.json"

BATCH = 256


def fetch_checkpoint() -> None:
    """Download the weights if absent.

    CLAMP's own `download_weights_if_not_present` calls `os.system("wget ...")`,
    so on Windows it silently prints "wget is not recognized" and then raises
    FileNotFoundError on hp.json -- an error that names neither the download nor
    the reason. Fetching here keeps the failure legible.
    """
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    import urllib.request

    for url, name in ((CHECKPOINT_URL, "checkpoint.pt"), (HP_URL, "hp.json")):
        path = MODEL_DIR / name
        if path.exists():
            continue
        print(f"  downloading {name} from {url}")
        urllib.request.urlretrieve(url, path)
    print(f"  checkpoint {(MODEL_DIR / 'checkpoint.pt').stat().st_size} bytes")


def embed(model, smiles: list[str], device: str) -> np.ndarray:
    import torch

    out = []
    for start in range(0, len(smiles), BATCH):
        chunk = smiles[start:start + BATCH]
        with torch.no_grad():
            out.append(model.encode_smiles(chunk).cpu().numpy())
        done = min(start + BATCH, len(smiles))
        if done % (BATCH * 8) == 0 or done == len(smiles):
            print(f"    {done}/{len(smiles)}")
    return np.concatenate(out).astype(np.float32)


def main() -> int:
    import torch

    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"device: {device}")
    fetch_checkpoint()

    import clamp

    model = clamp.CLAMP(path_dir=str(MODEL_DIR), device=device)
    model.eval()

    # Sanity check against the figure published in CLAMP's own README. If the
    # checkpoint were truncated or the preprocessing wrong, the embeddings
    # would still have the right shape and every downstream number would be
    # quietly meaningless.
    probe = ["CCOP(=O)(Nc1cccc(Cl)c1)OCC", "O=C(O)c1ccccc1O",
             "NNP(=S)(NN)c1ccccc1", "CC(=O)OC1=CC=CC=C1C(=O)O"]
    with torch.no_grad():
        logits = model.forward_dense(
            probe, ["HIV: Experimentally measured abilities to inhibit HIV "
                    "replication."])
    reproduced = logits.softmax(dim=0).cpu().numpy().ravel().round(3).tolist()
    published = [0.258, 0.235, 0.269, 0.236]
    drift = float(np.abs(np.array(reproduced) - np.array(published)).max())
    print(f"  README probe: {reproduced} against published {published} "
          f"(max drift {drift:.3f})")
    if drift > 0.01:
        raise SystemExit(
            f"CLAMP does not reproduce its own published example (max drift "
            f"{drift:.3f}). The checkpoint or the featurisation is wrong; "
            f"refusing to write embeddings that would look fine and mean "
            f"nothing.")

    # Tox21 only, deliberately. The published claim this script exists to test
    # is specifically about scaffold-split molecular property prediction, which
    # is the toxicity task; and the toxicity task is where this project's own
    # negative representation result lives. Putting CLAMP into the affinity
    # model would also require deciding how a 768-d molecule vector pairs with
    # a 1280-d protein vector, which is a different question from the one the
    # benchmark answers.
    written = {}
    for name, source, column in (
        ("tox21", PROCESSED / "tox21_clean.parquet", "canonical_smiles"),
    ):
        if not source.exists():
            raise SystemExit(
                f"{source} is absent. Run src/02_standardize.py first.")
        frame = pd.read_parquet(source)
        smiles = frame[column].tolist()
        keys = frame["inchikey"].tolist()
        print(f"  {name}: {len(smiles)} molecules")
        matrix = embed(model, smiles, device)
        out = PROCESSED / f"clamp_{name}.npz"
        np.savez_compressed(
            out, embeddings=matrix, inchikeys=np.array(keys, dtype=object),
            model="clamp_clip",
            note="CLAMP compound encoder output, 768-d, mean of nothing -- "
                 "one vector per molecule straight from encode_smiles")
        written[name] = {"n": len(smiles), "dim": int(matrix.shape[1]),
                         "bytes": out.stat().st_size,
                         "file": out.name}
        print(f"    wrote {out.name} {matrix.shape} "
              f"({out.stat().st_size / 1e6:.1f} MB)")

    RESULTS.mkdir(parents=True, exist_ok=True)
    (RESULTS / "clamp_embed.json").write_text(json.dumps({
        "generated_by": "src/53_clamp_embed.py",
        "interpreter": ".venv-clamp (separate from the project environment)",
        "model": "CLAMP clamp_clip checkpoint",
        "checkpoint_url": CHECKPOINT_URL,
        "checkpoint_bytes": (MODEL_DIR / "checkpoint.pt").stat().st_size,
        "readme_probe_reproduced": reproduced,
        "readme_probe_published": published,
        "readme_probe_max_drift": round(drift, 4),
        "embeddings": written,
    }, indent=2) + "\n", encoding="utf-8")
    print("wrote results/clamp_embed.json")
    return 0


if __name__ == "__main__":
    sys.exit(main())
