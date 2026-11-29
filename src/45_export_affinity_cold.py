"""Export the cold-drug affinity model that the interface serves.

`src/43_algorithm_search.py` selected extra trees on the standardised ESM-2
representation by screening the valid fold of the KIBA cold-drug split, and
confirmed it once on the test fold. This script writes that model, together
with the applicability reference that belongs to it.

Why a second affinity model instead of replacing the first:

* `models/affinity_frozen_mlp.pt` answers the benchmark's question -- an
  unmeasured pairing of a known molecule with a known protein -- and its
  0.8510 Pearson r is correct for that question. It stays.
* The interface asks a different question: score a molecule the model has never
  seen. On `kiba_random_seed0` that question cannot even be posed, because all
  2030 molecules appear in the training fold. This model is trained on
  `kiba_cold_drug_seed0`, where the test molecules genuinely do not.

**The applicability reference must be rebuilt from the same fold.** Shipping
this model against the existing reference -- built from the random split's
training fold in `src/38_export_models.py` -- would make the interface's
"trustworthy" flag describe a training set the model was never fitted on.

The artefact is ~236 MB compressed, which is too large to commit: it is
published as an asset on the `models-v1` release and fetched by
`src/47_fetch_affinity_model.py`, so a clone gets it in one command without
spending a quarter of the repository's Git LFS allowance per re-export.
Re-running this script writes a new file and a new sha256, so the release asset
and the `sha256` in models/registry.json must be replaced together -- otherwise
the fetch script will keep rejecting a correctly built model.
Reducing the artefact to fit GitHub's 100 MB plain-file limit cost 0.031
Pearson r (min_samples_leaf=5: 46 MB, valid r 0.7033), judged not worth it.

Outputs:
    models/affinity_extra_trees_cold.joblib
    models/applicability_reference_cold.npz
    results/affinity_cold_export.json
and a new `affinity_extra_trees_cold` block in models/registry.json.

Usage:
    python src/45_export_affinity_cold.py
"""

import hashlib
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import joblib
import numpy as np
from scipy.stats import pearsonr, spearmanr
from sklearn.ensemble import ExtraTreesRegressor

from tox21lib import algosearch, applicability, dti, featurize, paths

SPLIT = "cold_drug"
SEED = 0
REPRESENTATION = "esm2"
N_ESTIMATORS = algosearch.N_ESTIMATORS
MODELS = paths.ROOT / "models"


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    models_dir = MODELS
    models_dir.mkdir(exist_ok=True)
    paths.ensure_dirs()

    pairs, clean = algosearch.load_pairs()
    y = pairs["affinity"].to_numpy(dtype=np.float64)
    X = algosearch.features(pairs, clean, REPRESENTATION)
    subset = algosearch.subsets_for(SPLIT, SEED, len(pairs))
    train, test = subset == "train", subset == "test"
    print(f"KIBA {SPLIT} seed{SEED}: {int(train.sum())} train / "
          f"{int(test.sum())} test pairs, features {X.shape}", flush=True)

    model = ExtraTreesRegressor(n_estimators=N_ESTIMATORS, max_features="sqrt",
                                random_state=SEED, n_jobs=-1)
    started = time.perf_counter()
    model.fit(X[train], y[train])
    fit_seconds = time.perf_counter() - started
    # Single-threaded predict: sklearn's threaded forest predict sums tree
    # outputs in thread-completion order, so the metric would not be
    # bit-reproducible otherwise.
    model.set_params(n_jobs=1)
    pred = model.predict(X[test])
    metrics = {
        "pearson_r": float(pearsonr(y[test], pred)[0]),
        "spearman_rho": float(spearmanr(y[test], pred)[0]),
        "rmse": float(np.sqrt(np.mean((pred - y[test]) ** 2))),
        "ci": dti.concordance_index(y[test], pred),
    }
    print(f"  fitted in {fit_seconds:.0f}s; test r={metrics['pearson_r']:.4f} "
          f"ci={metrics['ci']:.4f} rmse={metrics['rmse']:.4f}", flush=True)

    # The estimator alone is not enough to serve. `algosearch.features`
    # standardises the protein block column-wise before fitting, and an
    # estimator shipped without those statistics would be fed raw ESM-2 values
    # at serving time -- a different scale from the one it was fitted on,
    # producing plausible-looking numbers that are simply wrong. The bundle
    # therefore carries the statistics and the feature contract alongside the
    # model, and `ColdDrugAffinityPredictor` reads them back.
    stats = algosearch.protein_standardiser()
    bundle = {
        "estimator": model,
        "protein_mean": stats["mean"],
        "protein_std": stats["std"],
        "n_bits": featurize.MORGAN_N_BITS,
        "radius": featurize.MORGAN_RADIUS,
        "feature_order": "Morgan r=2 2048 bits | standardised ESM-2 1280",
        "n_features": int(X.shape[1]),
        "split": f"kiba_{SPLIT}_seed{SEED}",
    }
    model_path = models_dir / "affinity_extra_trees_cold.joblib"
    joblib.dump(bundle, model_path, compress=3)
    size_mb = model_path.stat().st_size / 1e6
    print(f"  wrote {model_path.name} ({size_mb:.0f} MB, "
          f"{bundle['n_features']} features, stats included)", flush=True)

    # The reference is the distinct drugs of *this* split's training fold.
    # Keyed on inchikey because a molecule appears in many pairs.
    train_keys = sorted(set(pairs.loc[train, "inchikey"]))
    smiles_by_key = dict(zip(clean["inchikey"], clean["canonical_smiles"]))
    train_smiles = [smiles_by_key[k] for k in train_keys]
    test_keys = set(pairs.loc[test, "inchikey"])
    overlap = len(test_keys & set(train_keys))
    if overlap:
        raise SystemExit(
            f"FAILED: {overlap} test molecules also appear in the training "
            f"fold. A cold-drug split must hold out whole molecules; if this "
            f"fires, the split file is not what it claims to be.")
    print(f"  reference: {len(train_smiles)} distinct training molecules, "
          f"{len(test_keys)} held out, 0 shared", flush=True)

    reference = {"affinity_cold": applicability.build_reference(
        train_smiles, task="affinity", split=f"kiba_{SPLIT}", seed=SEED)}
    ref_path = applicability.save_reference(
        models_dir / "applicability_reference_cold.npz", reference)
    print(f"  wrote {Path(ref_path).name}", flush=True)

    registry_path = models_dir / "registry.json"
    registry = json.loads(registry_path.read_text(encoding="utf-8"))
    registry.setdefault("models", {})["affinity_extra_trees_cold"] = {
        "file": model_path.name,
        "task": "affinity",
        "description": (
            "ExtraTreesRegressor on Morgan r=2 2048 bits + standardised "
            "mean-pooled ESM-2 650M (1280); fitted on the kiba_cold_drug_seed0 "
            "training fold. The model the interface serves, because it is the "
            "only one measured on molecules it has never seen."),
        "split": f"kiba_{SPLIT}_seed{SEED}",
        "selection": (
            "chosen on the valid fold by src/43_algorithm_search.py "
            "(4 algorithms x 2 protein representations); the test fold was "
            "read once, afterwards"),
        "metrics": metrics,
        "applicability_reference": ref_path.name if hasattr(ref_path, "name")
                                   else Path(ref_path).name,
        "sha256": sha256_of(model_path),
        "bytes": model_path.stat().st_size,
        "git_lfs": False,
        "fetch": "python src/47_fetch_affinity_model.py",
        # Stated even though this run just produced a *different* file: the
        # asset still on the release is the one a clone will download, and
        # leaving the URL out would make the registry look like the model has
        # no published copy at all. The sha256 above is the new file's, so a
        # re-export is only finished once the asset has been replaced too.
        "release_asset": (
            "https://github.com/JiaxinLiu2000/"
            "Screening-Drug-Candidates-with-3D-Visualization/releases/"
            "download/models-v1/affinity_extra_trees_cold.joblib"),
        "note": (
            "Not a replacement for affinity_frozen_mlp: that model answers the "
            "benchmark's question (an unmeasured pairing of a known molecule "
            "with a known protein, 0.8510) and remains correct for it."),
    }
    registry_path.write_text(json.dumps(registry, indent=2, sort_keys=True)
                             + "\n", encoding="utf-8")
    print(f"  updated {registry_path.name}", flush=True)

    (paths.RESULTS / "affinity_cold_export.json").write_text(
        json.dumps({
            "split": f"kiba_{SPLIT}_seed{SEED}",
            "representation": REPRESENTATION,
            "n_estimators": N_ESTIMATORS,
            "n_train_pairs": int(train.sum()),
            "n_test_pairs": int(test.sum()),
            "n_reference_molecules": len(train_smiles),
            "n_test_molecules": len(test_keys),
            "test_molecules_in_train": overlap,
            "fit_seconds": round(fit_seconds, 1),
            "model_bytes": model_path.stat().st_size,
            "metrics": metrics,
        }, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print("  wrote results/affinity_cold_export.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
