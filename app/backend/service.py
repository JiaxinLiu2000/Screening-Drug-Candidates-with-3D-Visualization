"""Scoring layer behind the API: load once, predict many.

Everything here is a thin wrapper over `tox21lib`; no model logic lives in the
web layer. Three rules shape the design:

1. **Row order is preserved.** A molecule that will not parse keeps its row with
   ``error`` set, so the caller can line results up with its input. Dropping
   failures and returning a shorter list is how a user silently reads results
   against the wrong molecules.
2. **Applicability is not optional.** `results/abstention.json` showed the
   models are confidently wrong outside their training distribution and that
   their own confidence does not detect it, so every row carries a
   nearest-neighbour distance and a verdict.
3. **Calibrated probabilities where they exist.** The toxicity head emits
   logits; `results/tox_calibration.csv` shows isotonic regression cuts expected
   calibration error from 0.0653 to 0.0252, so the API reports the calibrated
   value as the primary number and keeps the raw one for comparison.
"""

from __future__ import annotations

import json
import random
import re
import shutil
import sys
import tempfile
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src"))

from tox21lib import applicability, model_io, paths, properties  # noqa: E402

MODELS_DIR = ROOT / "models"
REGISTRY_PATH = MODELS_DIR / "registry.json"
REFERENCE_PATH = MODELS_DIR / "applicability_reference.npz"
# The cold-drug affinity model brings its own applicability reference, built
# from the training molecules of the fold it was fitted on. Serving it against
# the random-split reference would make the "trustworthy" flag describe a
# training set the model was never fitted on -- the exact failure this project
# set out to measure.
COLD_REFERENCE_PATH = MODELS_DIR / "applicability_reference_cold.npz"
AFFINITY_MODEL = "affinity_extra_trees_cold"
#: Validation-fold isotonic curves, committed so that calibration does not
#: depend on a 92 MB label table the repository deliberately does not ship.
CALIBRATION_PATH = MODELS_DIR / "toxicity_calibration.json"


class ServiceError(RuntimeError):
    """A request the service refuses, with a reason fit to show a user."""


class UnknownTarget(ServiceError):
    """The caller named a protein this build does not have.

    Its own type, because the route has to answer 404 for it and 503 for every
    other `ServiceError` -- a missing artefact is the operator's problem and
    carries a command that fixes it, an id that does not exist is the caller's
    and no command helps. That used to be decided by `str(exc).startswith(
    "unknown target")`, so rewording the message would have silently turned the
    404 back into a 503.
    """


@dataclass
class Bundle:
    """Everything loaded once at startup."""

    registry: dict
    references: dict[str, applicability.Reference]
    toxicity: Any = None
    affinity: Any = None
    multitask: Any = None
    calibrators: dict[str, Any] = field(default_factory=dict)
    #: "shipped" (committed curves), "fitted" (refitted locally) or "absent".
    #: The interface says which, because a reader who is told scores are
    #: calibrated deserves to know what calibrated them.
    calibration_source: str = "absent"
    endpoints: list[str] = field(default_factory=list)
    targets: list[dict] = field(default_factory=list)

    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)


_BUNDLE: Bundle | None = None


@dataclass(frozen=True)
class ShippedCurve:
    """An isotonic curve read from disk rather than refitted.

    `sklearn`'s fitted `IsotonicRegression` is a linear interpolation between
    its thresholds with clipping outside them, so storing the two threshold
    arrays reproduces it exactly without unpickling an estimator -- which would
    tie the served calibration to one scikit-learn version.
    """

    x: np.ndarray
    y: np.ndarray

    def predict(self, scores) -> np.ndarray:
        return np.interp(scores, self.x, self.y)


def _load_calibrators(endpoints: list[str],
                      model_sha256: str) -> dict[str, ShippedCurve]:
    """The committed validation-fold curves, checked against the served model.

    Fitting them here instead needs the raw Tox21 label table, which is 92 MB
    of redistributed data this repository does not commit -- so on every
    machine that has not run `src/00_fetch_data.py`, refitting silently yields
    nothing and the tool serves uncalibrated scores. Measured on this
    project's own demo machine: zero calibrators fitted, `/api/models`
    reporting `available: false`.

    The sha256 gate is what makes trusting a committed file safe: a curve
    fitted against different weights is not a calibration of this model, it is
    a transformation of someone else's scores, so a mismatch is an error
    rather than a fallback.
    """
    data = json.loads(CALIBRATION_PATH.read_text(encoding="utf-8"))
    if data["schema_version"] != 1 or data["out_of_bounds"] != "clip":
        raise ServiceError(f"{CALIBRATION_PATH.name}: unsupported format")
    if data["source_sha256"]["models/toxicity_gin.pt"] != model_sha256:
        raise ServiceError(
            f"{CALIBRATION_PATH.name} was fitted against a different "
            "toxicity_gin.pt than the one this build serves")
    if set(data["endpoints"]) != set(endpoints):
        raise ServiceError(
            f"{CALIBRATION_PATH.name} does not cover the served endpoints")

    curves: dict[str, ShippedCurve] = {}
    for endpoint in endpoints:
        curve = data["endpoints"][endpoint]
        x = np.asarray(curve["X_thresholds_"], dtype=float)
        y = np.asarray(curve["y_thresholds_"], dtype=float)
        # An isotonic curve that is not monotone, or that leaves [0, 1], would
        # still interpolate and would still look like a probability.
        if (x.ndim != 1 or x.size == 0 or x.shape != y.shape
                or not np.isfinite(x).all() or not np.isfinite(y).all()
                or np.any(np.diff(x) <= 0) or np.any(np.diff(y) < 0)
                or np.any((y < 0) | (y > 1))):
            raise ServiceError(f"{CALIBRATION_PATH.name}: invalid curve for {endpoint}")
        curves[endpoint] = ShippedCurve(x=x, y=y)
    return curves


def _fit_calibrators(endpoints: list[str], bundle: "Bundle") -> dict[str, Any]:
    """Isotonic calibrators per endpoint, fitted on the committed validation fold.

    Returns an empty mapping when the raw Tox21 table is absent, which is the
    normal state of a fresh clone: the API then reports uncalibrated scores and
    says so, rather than inventing a calibration.
    """
    if not paths.CLEAN_PARQUET.exists():
        return {}
    try:
        import pandas as pd
        from sklearn.isotonic import IsotonicRegression

        from tox21lib import ablation_data
    except Exception:
        return {}

    clean = pd.read_parquet(paths.CLEAN_PARQUET)
    subsets = ablation_data.tox21_subsets("scaffold", 0)
    mask = subsets == "valid"
    smiles = clean.loc[mask, "canonical_smiles"].tolist()
    if not smiles:
        return {}

    frame = bundle.toxicity.predict_frame(smiles)
    out: dict[str, Any] = {}
    for j, endpoint in enumerate(endpoints):
        labels = clean.loc[mask, endpoint].to_numpy(dtype=float)
        scores = frame[endpoint].to_numpy(dtype=float)
        observed = ~np.isnan(labels) & ~np.isnan(scores)
        if observed.sum() < 20 or len(np.unique(labels[observed])) < 2:
            continue
        iso = IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0)
        iso.fit(scores[observed], labels[observed])
        out[endpoint] = iso
    return out


#: Guards the one-time load. Two concurrent first requests used to each run the
#: whole loader and each fit the isotonic calibrators -- the interface opens by
#: calling health, targets and models at once, so that was the normal case, not
#: a rare race. Documented as inferred from the code in BACKEND_GAPS G2; the
#: contract test now reproduces it.
_LOAD_LOCK = threading.Lock()
#: Set when the background warm-up finished, successfully or not, so that
#: `health()` can answer without touching the loader.
_LOAD_STATE: dict[str, Any] = {"state": "loading", "error": None}


def warm_up() -> None:
    """Load the bundle off the request path; record why if it fails.

    Called from the app's lifespan in a background thread. Exceptions are
    recorded rather than raised: the process must still start, because a started
    process can explain itself through `/api/health` and a dead one cannot.
    """
    try:
        get_bundle()
        _LOAD_STATE.update(state="ready", error=None)
    except Exception as exc:  # noqa: BLE001 - the reason is the payload
        _LOAD_STATE.update(
            state="failed",
            error={"code": "model_missing" if isinstance(exc, ServiceError)
                   else "internal",
                   "message": str(exc)})


def load_state() -> str:
    """`loading` / `ready` / `failed`, without touching the loader."""
    return "ready" if _BUNDLE is not None else _LOAD_STATE["state"]


def get_bundle() -> Bundle:
    """Load models, protein embeddings and the applicability reference once."""
    global _BUNDLE
    if _BUNDLE is not None:
        return _BUNDLE
    with _LOAD_LOCK:
        # Re-checked inside the lock: whoever waited here while another thread
        # loaded must use that result, not start a second load.
        if _BUNDLE is not None:
            return _BUNDLE
        return _load_bundle()


def _load_bundle() -> Bundle:
    global _BUNDLE

    if not REGISTRY_PATH.exists():
        raise ServiceError(
            f"{REGISTRY_PATH.relative_to(ROOT)} missing. Run "
            "`python src/38_export_models.py` to build the shipped models.")
    registry = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))

    # Every artefact failure below is re-raised as ServiceError. The loaders
    # raise ModelContractError and ApplicabilityError, which are siblings of
    # ServiceError rather than subclasses, so without this the endpoints -
    # which catch ServiceError - returned a bare HTTP 500 and threw away the
    # one message that tells the operator what to run. The messages are already
    # actionable; the only thing missing was letting them reach the caller.
    try:
        toxicity = model_io.load_model("toxicity_gin")
        affinity = model_io.load_model(AFFINITY_MODEL)
        multitask = model_io.load_model("multitask_gin")
        references = applicability.load_reference(REFERENCE_PATH)
        # The affinity entry is replaced, not supplemented: a row's affinity
        # applicability must be measured against the training set of the model
        # that produced its score, and only one model produces it.
        cold = applicability.load_reference(COLD_REFERENCE_PATH)
        references["affinity"] = cold["affinity_cold"]
        embeddings = model_io.load_protein_embeddings()
    except (model_io.ModelContractError, applicability.ApplicabilityError) as exc:
        raise ServiceError(f"{type(exc).__name__}: {exc}") from exc
    except FileNotFoundError as exc:
        # The served affinity model is a release asset rather than a committed
        # file, so "not there" is the ordinary state of a fresh clone and the
        # generic advice to re-export is the wrong fix -- re-exporting needs a
        # dataset download this operator may not have. `load_model` already
        # composed the right command from the registry's `fetch` field; naming
        # it a second time here would be a copy to drift from.
        detail = exc.strerror or str(exc)
        raise ServiceError(detail) from exc
    except (OSError, KeyError, ValueError) as exc:
        # A truncated or hand-edited artefact lands here; the file name is the
        # part the operator needs, so it must not be swallowed either.
        raise ServiceError(
            f"could not load the shipped models ({type(exc).__name__}: {exc}). "
            "Re-run `python src/38_export_models.py`.") from exc

    targets = [{"target_id": accession, "dim": int(vec.shape[0])}
               for accession, vec in sorted(embeddings.items())]

    bundle = Bundle(
        registry=registry, references=references, toxicity=toxicity,
        affinity=affinity, multitask=multitask,
        endpoints=list(toxicity.endpoints), targets=targets,
    )
    # The committed curves are preferred and refitting is the fallback, not
    # the other way round: refitting needs data this repository does not ship,
    # so a build without it would serve uncalibrated scores while a calibration
    # for exactly these weights sat unread in models/. Fitting still runs when
    # the file is absent, which is what a machine that rebuilt the model from
    # scratch needs.
    if CALIBRATION_PATH.exists():
        # Raises, and the global stays unset, when the curves do not belong to
        # these weights. Assigning `_BUNDLE` first would turn that refusal into
        # a silent downgrade: health would report a loaded, ready service and
        # `/api/models` would say no calibration exists -- while the file sat
        # in models/, rejected and unmentioned.
        bundle.calibrators = _load_calibrators(
            bundle.endpoints, registry["models"]["toxicity_gin"]["sha256"])
        bundle.calibration_source = "shipped"
    else:
        bundle.calibrators = _fit_calibrators(bundle.endpoints, bundle)
        bundle.calibration_source = "fitted" if bundle.calibrators else "absent"
    _BUNDLE = bundle
    return _BUNDLE


#: The precomputed draw pool, loaded once. Built by src/51_sampling_pool.py.
_POOL: dict | None = None
POOL_PATH = ROOT / "data" / "processed" / "sampling_pool.json"


def get_pool() -> dict:
    """The sampling pool, or a ServiceError naming the script that builds it.

    Loaded lazily and cached: it is 490 KB of JSON that the model endpoints do
    not need, so a deployment that never samples never pays for it.
    """
    global _POOL
    if _POOL is None:
        if not POOL_PATH.exists():
            raise ServiceError(
                f"{POOL_PATH.name} is not in data/processed/. "
                "Run `python src/51_sampling_pool.py` to build it.")
        _POOL = json.loads(POOL_PATH.read_text(encoding="utf-8"))
    return _POOL


def list_targets() -> dict:
    bundle = get_bundle()
    # No measured-pair count here on purpose. The interface needs one, but it
    # already has it from data/processed/kiba_target_catalogue.json, which
    # carries the same number for all 229 targets -- src/51_sampling_pool.py
    # checks that the two agree. Returning it here as well would be a second
    # copy of one number, free to drift.
    return {
        "n_targets": len(bundle.targets),
        "embedding_model": bundle.registry["protein_embeddings"]["model"],
        "targets": bundle.targets,
    }


def sample_batch(target_id: str | None, n: int, seed: int) -> dict:
    """Draw a batch for one target from the held-out pool.

    Three segments, each labelled, because they answer different questions and
    a batch that hides which is which cannot be read honestly:

    * `measured` -- has a real affinity against *this* target, so the interface
      can reveal it next to the prediction.
    * `filler`   -- held out too, but never paired with this target, so there
      is nothing to reveal.
    * `control`  -- deliberately out of domain, fixed and committed. This is
      the negative control: a purely random draw is almost all in-domain and
      would never exercise the "do not trust" state the product is built around.

    Which folds the pool holds is fixed in the pool file and is **not** a
    parameter. Letting a caller pick would allow sampling the random split's
    test fold, whose molecules are all in the cold-drug model's training set --
    the model would be examined on what it memorised, which is the one thing
    this endpoint exists to prevent.

    Each drawn molecule carries the fold it came from. Both are held out of the
    fit, but the valid fold is what chose this configuration, so a batch that
    reported them as one thing would overstate what the test fold alone shows.
    """
    pool = get_pool()
    molecules = pool["molecules"]
    rng = random.Random(seed)

    # An unknown target must fail, not quietly become a generic draw.
    #
    # `by_target.get(target_id, {})` returns an empty entry for a name that is
    # not in the pool, so a misspelled or stale id used to produce a perfectly
    # valid-looking batch with zero measured values -- which an interface shows
    # as "this target has no measurements" rather than "there is no such
    # target". `/api/screen` already refuses the same id outright, so the two
    # endpoints disagreed about whether it existed.
    #
    # `None` still means "draw from the whole pool, no target": that is a
    # different request, not an unidentified one.
    if target_id is not None and target_id not in pool["by_target"]:
        raise UnknownTarget(
            f"unknown target {target_id!r}. The draw pool covers "
            f"{len(pool['by_target'])} proteins; a target outside that set has "
            "no held-out molecules to draw and is not substituted by a "
            "similar one.")

    entry = pool["by_target"].get(target_id or "", {})
    measured = list(entry.get("measured", []))
    rng.shuffle(measured)
    measured = measured[:n]

    # Exclude **every** molecule measured against this target, not just the
    # ones drawn. With today's arithmetic the two sets coincide -- a target with
    # more than `n` measurements fills the batch and takes no filler at all --
    # but relying on that leaves one line of arithmetic between correct output
    # and a molecule that has a real value for this target being returned as
    # `filler` with `measured_affinity: null`. That is the one error this
    # endpoint must not make, so the exclusion does not depend on the slice.
    has_measurement = {m["i"] for m in entry.get("measured", [])}

    rest = [i for i in range(len(molecules)) if i not in has_measurement]
    rng.shuffle(rest)
    filler = rest[: max(0, n - len(measured))]

    rows = [
        {"smiles": molecules[m["i"]]["smiles"], "origin": "measured",
         "fold": molecules[m["i"]]["fold"], "measured_affinity": m["y"]}
        for m in measured
    ] + [
        {"smiles": molecules[i]["smiles"], "origin": "filler",
         "fold": molecules[i]["fold"], "measured_affinity": None}
        for i in filler
    ] + [
        {"smiles": c["smiles"], "origin": "control",
         "fold": None, "measured_affinity": None, "note": c["why"]}
        for c in pool["controls"]
    ]

    return {
        "target_id": target_id,
        "split": pool["split"],
        "seed": seed,
        "n_requested": n,
        "counts": {"measured": len(measured), "filler": len(filler),
                   "control": len(pool["controls"])},
        # How the drawn molecules split across the two held-out folds, so the
        # interface can report the mix instead of implying one fold.
        "folds": {
            fold: sum(1 for r in rows if r["fold"] == fold)
            for fold in sorted(pool["folds"])
        },
        "pool_size": len(molecules),
        "caveat": pool["caveat"],
        "fold_caveat": pool["fold_caveat"],
        "molecules": rows,
    }


def _loaded_map(bundle: "Bundle") -> dict[str, bool]:
    """Which registry entries actually hold a model in memory.

    Shared with `health` so the footer's count and the provenance page's list
    cannot disagree: the registry has four entries but one of them is not
    served, and two places counting that independently is how a page ends up
    claiming four models are running when three are.
    """
    return {"toxicity_gin": bundle.toxicity is not None,
            AFFINITY_MODEL: bundle.affinity is not None,
            "multitask_gin": bundle.multitask is not None}


def list_models() -> dict:
    """The registry plus whether each entry actually loaded."""
    bundle = get_bundle()
    loaded = _loaded_map(bundle)
    models = []
    for name, entry in bundle.registry["models"].items():
        models.append({**entry, "name": name, "loaded": loaded.get(name, False)})
    return {
        "format_version": bundle.registry["format_version"],
        "models": models,
        "protein_embeddings": bundle.registry["protein_embeddings"],
        "applicability_reference": bundle.registry.get("applicability_reference"),
        "calibration": {
            "available": bool(bundle.calibrators),
            "source": bundle.calibration_source,
            "method": "isotonic regression on the scaffold validation fold",
            "n_endpoints_calibrated": len(bundle.calibrators),
            "note": ("neither models/toxicity_calibration.json nor the raw "
                     "Tox21 labels are present, so scores are uncalibrated"
                     if not bundle.calibrators else
                     "expected calibration error falls 0.0653 -> 0.0252 "
                     "(results/tox_calibration.csv)"),
        },
    }


def screen(smiles: list[str], target_id: str | None,
           threshold: float = applicability.DEFAULT_DOMAIN_THRESHOLD) -> dict:
    """Score a batch of molecules; one output row per input row, in order."""
    bundle = get_bundle()
    if not smiles:
        raise ServiceError("no molecules supplied")
    known = {t["target_id"] for t in bundle.targets}
    if target_id is not None and target_id not in known:
        raise UnknownTarget(
            f"unknown target {target_id!r}. This build ships embeddings for "
            f"{len(known)} proteins; a target outside that set cannot be scored "
            "and is not approximated by a similar one.")

    with bundle._lock:
        tox_frame = bundle.toxicity.predict_frame(smiles)
        affinity = (bundle.affinity.predict(smiles, [target_id] * len(smiles))
                    if target_id else None)

    tox_domain = applicability.assess(smiles, bundle.references["toxicity"],
                                      threshold=threshold)
    aff_domain = applicability.assess(smiles, bundle.references["affinity"],
                                      threshold=threshold)
    descriptors = _descriptors(smiles)

    rows = []
    for i, smi in enumerate(smiles):
        raw = {ep: _finite(tox_frame.iloc[i][ep]) for ep in bundle.endpoints}
        parsed = any(v is not None for v in raw.values())
        calibrated = {
            ep: (round(float(bundle.calibrators[ep].predict([raw[ep]])[0]), 4)
                 if ep in bundle.calibrators and raw[ep] is not None else None)
            for ep in bundle.endpoints
        }
        primary = calibrated if bundle.calibrators else raw
        risk = [v for v in primary.values() if v is not None]
        rows.append({
            "input_index": i,
            "smiles": smi,
            "error": None if parsed else "could not be parsed as a molecule",
            "toxicity_raw": raw,
            "toxicity_calibrated": calibrated,
            "toxicity_risk_max": round(max(risk), 4) if risk else None,
            "affinity_kiba_score": (_finite(affinity[i]) if affinity is not None
                                    else None),
            "applicability_toxicity": tox_domain[i],
            "applicability_affinity": aff_domain[i] if target_id else None,
            "descriptors": descriptors[i],
        })

    in_domain = sum(1 for r in rows if r["applicability_toxicity"]["in_domain"])
    return {
        "n_input": len(smiles),
        "n_scored": sum(1 for r in rows if r["error"] is None),
        "n_in_domain": in_domain,
        "target_id": target_id,
        "domain_threshold": threshold,
        # Quoting only the 0.0-17.2 range misleads: most real KIBA labels sit
        # within +-0.6 of the median and the interquartile range is under 0.8,
        # so predictions that all look "the same" are in fact tracking the
        # data. The spread is the number a reader needs, not the extremes.
        # These figures are the cold-drug test fold, because that is the fold
        # the served model was fitted and scored on; the random split's band
        # (11.2000-11.9539, 74.7%) describes a different population.
        "affinity_unit": ("KIBA score; NOT pKd. Over the kiba_cold_drug_seed0 "
                          "test fold the median is 11.5000, the interquartile "
                          "range 11.2000-11.9000, and 73.6% of measured values "
                          "lie within +-0.6 of the median, so a difference of "
                          "~0.5 is large for this target variable"
                          if target_id else None),
        "toxicity_primary": "calibrated" if bundle.calibrators else "raw",
        "endpoints": bundle.endpoints,
        "rows": rows,
    }


def _finite(value) -> float | None:
    try:
        out = float(value)
    except (TypeError, ValueError):
        return None
    return None if not np.isfinite(out) else round(out, 4)


#: Descriptor columns the interface shows. `properties.PROPERTIES` is the
#: project's single definition of each one; QED and the heavy-atom count are
#: added here because only the interface needs them (point size and a sanity
#: column), and `descriptor_table` cannot be reused directly because it raises
#: on an unparseable SMILES while this layer must keep the row.
_EXTRA_DESCRIPTORS = ("qed", "heavy_atoms")


def descriptor_columns() -> list[str]:
    return list(properties.PROPERTIES) + list(_EXTRA_DESCRIPTORS)


def _descriptors(smiles: list[str]) -> list[dict]:
    """RDKit descriptors, computed rather than predicted.

    Kept separate in the payload so the interface can mark them as exact: a user
    must be able to tell which columns are measurements of the structure and
    which are model output.
    """
    from rdkit import Chem
    from rdkit.Chem import QED

    columns = descriptor_columns()
    out = []
    for smi in smiles:
        mol = Chem.MolFromSmiles(smi) if smi else None
        if mol is None:
            out.append({c: None for c in columns})
            continue
        row = {name: round(float(fn(mol)), 4)
               for name, fn in properties.PROPERTIES.items()}
        row["qed"] = round(float(QED.qed(mol)), 4)
        row["heavy_atoms"] = int(mol.GetNumHeavyAtoms())
        out.append(row)
    return out


def molecule_detail(smiles: str,
                    threshold: float = applicability.DEFAULT_DOMAIN_THRESHOLD) -> dict:
    """2D depiction, per-atom attribution and the nearest training molecules.

    The threshold is a parameter rather than a constant because the results
    table lets the operator move it. A detail page that judged the same
    molecule against a different threshold would contradict the row the reader
    clicked to get here.
    """
    from rdkit import Chem

    bundle = get_bundle()
    mol = Chem.MolFromSmiles(smiles)
    if mol is None:
        raise ServiceError(f"could not parse {smiles!r}")

    detail: dict = {
        "smiles": Chem.MolToSmiles(mol),
        "n_atoms": mol.GetNumAtoms(),
        "svg": _svg(mol),
        "molblock": _conformer(mol),
        "structural_alerts": _alerts(smiles),
    }

    # One `assess` call answers both questions the page asks -- how far the
    # molecule is from the training set, and whether that distance puts it out
    # of domain -- against the same threshold the results table used. The
    # previous `nearest_tanimoto` call computed the distance a second time and
    # had no verdict to compare it against.
    reference = bundle.references["toxicity"]
    verdict = applicability.assess([smiles], reference, threshold=threshold)[0]
    detail["nearest_training_neighbour"] = {
        "tanimoto": verdict["nn_tanimoto"],
        "reference_index": verdict["nn_index"],
        "reference_split": reference.split,
        "reference_size": len(reference),
        "in_domain": verdict["in_domain"],
        "threshold": threshold,
        "advice": verdict["advice"],
        "note": "the reference ships as packed fingerprints, so the neighbour's "
                "structure is not recoverable from it",
    }

    with bundle._lock:
        try:
            from tox21lib import attribution

            result = attribution.attribute(bundle.toxicity.model, smiles,
                                           device=bundle.toxicity.device)
            # `attribute` names this key "attribution": baseline minus masked,
            # shape (n_atoms, n_endpoints).
            drops = np.asarray(result["attribution"], dtype=float)
            maxima = drops.max(axis=1)
            if maxima.shape != (mol.GetNumAtoms(),) or not np.isfinite(maxima).all():
                # The depiction is indexed by the same atom order, so a length
                # mismatch would silently highlight the wrong atoms rather than
                # fail -- the one failure mode this panel must not have.
                raise ValueError("attribution does not match the depicted atoms")
            # Only atoms that *lowered* a prediction when removed are marked.
            # Five is the cap because the drawing is 380x280: beyond that the
            # highlights merge into a blob and stop naming anything.
            highlighted = sorted(
                (i for i, value in enumerate(maxima) if round(float(value), 5) > 0),
                key=lambda i: (-round(float(maxima[i]), 5), i),
            )[:5]
            detail["svg"] = _svg(mol, highlighted)
            detail["attribution"] = {
                "endpoints": bundle.endpoints,
                "highlighted_atoms": highlighted,
                "per_atom": [[round(float(v), 5) for v in row] for row in drops],
                "max_per_atom": [round(float(v), 5) for v in maxima],
                "baseline_probs": [round(float(v), 5)
                                   for v in np.asarray(result["baseline_probs"],
                                                       dtype=float)],
                "method": "single-atom masking; positive means removing the "
                          "atom lowered the predicted probability",
            }
        except Exception as exc:
            detail["attribution"] = {"error": f"{type(exc).__name__}: {exc}"}

    return detail


def _svg(mol, highlighted_atoms: list[int] | None = None) -> str:
    """2D depiction, optionally marking the atoms attribution singled out.

    Atom indices are drawn only when something is highlighted: they are what
    lets a reader match an amber atom in the picture to a row in the
    attribution table, and they are noise when there is nothing to match.
    """
    from rdkit.Chem import rdDepictor
    from rdkit.Chem.Draw import rdMolDraw2D

    rdDepictor.Compute2DCoords(mol)
    drawer = rdMolDraw2D.MolDraw2DSVG(380, 280)
    if highlighted_atoms:
        drawer.drawOptions().addAtomIndices = True
    rdMolDraw2D.PrepareAndDrawMolecule(
        drawer, mol, highlightAtoms=highlighted_atoms or [],
        highlightAtomColors={atom: (0.96, 0.66, 0.16)
                             for atom in (highlighted_atoms or [])},
    )
    drawer.FinishDrawing()
    return drawer.GetDrawingText()


def _conformer(mol) -> str | None:
    """A 3D conformer of the queried molecule, as an SDF block.

    The interface shows the submitted molecule and the reference pocket side by
    side, because "what is this" and "why does it stick" are different
    questions. Without coordinates the first panel cannot be drawn: 3Dmol does
    not generate conformers, so a SMILES string handed to it yields atoms all
    sitting at the origin -- a blank panel that reads as a failed load.

    This is a *generated* conformer, not a docked pose. It says what shape the
    molecule takes on its own, not how it sits in the pocket; docking runs
    offline and takes tens of seconds per molecule. The caption in the
    interface says so, because a 3D molecule drawn next to a 3D pocket is the
    easiest place in this product to imply a docking result that does not
    exist.

    Returns None rather than raising when embedding fails. ETKDG does not
    converge for every input -- macrocycles and heavily constrained cages are
    the usual failures -- and a molecule whose shape cannot be computed still
    has valid scores, a valid 2D depiction and valid attribution. The interface
    shows a named empty state for exactly this case.

    The seed is fixed so two requests for the same molecule return the same
    shape; a conformer that silently changed between page loads would make the
    reader doubt the numbers printed next to it.
    """
    from rdkit import Chem
    from rdkit.Chem import AllChem

    # Hydrogens are added for the embedding (ETKDG needs them to place heavy
    # atoms correctly) and removed afterwards, because the interface draws
    # heavy atoms only -- 35 heavy atoms plus 40 hydrogens is a hairball at
    # the size this panel gets.
    target = Chem.AddHs(Chem.Mol(mol))
    params = AllChem.ETKDGv3()
    params.randomSeed = 0xF00D
    if AllChem.EmbedMolecule(target, params) != 0:
        return None
    try:
        # Best-effort relaxation: a converged force field makes bond lengths
        # look right. Failing to converge is not a reason to withhold the
        # shape, so the result is used either way.
        AllChem.MMFFOptimizeMolecule(target, maxIters=400)
    except Exception:
        pass
    return Chem.MolToMolBlock(Chem.RemoveHs(target))


def _alerts(smiles: str) -> dict:
    try:
        from tox21lib import attribution

        return {k: v for k, v in attribution.alert_atoms(smiles).items() if v}
    except Exception:
        return {}


def health() -> dict:
    """Answer immediately, without ever triggering a load.

    This endpoint drives the online/offline indicator, so it is the one request
    that must never be the one paying the fifteen-second load. It reports the
    warm-up's outcome instead of causing it; the counts appear only once there
    is a bundle to count.
    """
    state = _LOAD_STATE["state"] if _BUNDLE is None else "ready"
    out: dict[str, Any] = {
        "state": state,
        # `ok` is kept because the shipped interface reads it. It means "usable
        # right now", which is what the indicator shows; `state` distinguishes
        # "still loading" from "will never load".
        "ok": state == "ready",
        "ready": state == "ready",
        "error": _LOAD_STATE["error"],
    }
    if _BUNDLE is None:
        out["calibration"] = "pending" if state == "loading" else "absent"
        return out

    bundle = _BUNDLE
    out.update(
        calibration=bundle.calibration_source,
        models=len(bundle.registry["models"]),
        # The registry lists every model this build knows about; one of them is
        # deliberately not served. The indicator sits next to "service running",
        # so it has to show the number that is running, not the number on file.
        models_loaded=sum(_loaded_map(bundle).get(name, False)
                          for name in bundle.registry["models"]),
        targets=len(bundle.targets),
        endpoints=len(bundle.endpoints),
        calibrated_endpoints=len(bundle.calibrators),
        applicability_reference_sizes={
            name: len(ref) for name, ref in bundle.references.items()},
    )
    return out


# ------------------------------------------------------------------ 对接

#: Vina's `--seed 0` means "pick a random seed". This project's own self-docking
#: notes record that seed-0 runs were not reproducible across two runs, so
#: project seed s is passed as `--seed s+1`. Seed 1 here = project seed 0, the
#: same seed the benchmark's first run used. Verified: two separate runs of the
#: same molecule both scored -7.875.
DOCK_VINA_SEED = 1

#: Prepared receptors, keyed by PDB id. Preparation costs about 3 s and the
#: result depends only on the file on disk, so it is done once per process.
_RECEPTORS: dict[str, Path] = {}
_DOCK_LOCK = threading.Lock()


def dock(smiles: str, pdb_id: str, cancel=None) -> dict:
    """Dock one molecule into one co-crystal pocket and return its best pose.

    **This is the real thing, not a stand-in.** The interface used to show the
    crystal's own ligand in the pocket and say so; this docks the molecule the
    user actually asked about.

    Everything about the run matches the configuration whose accuracy this
    project measured -- AutoDock Vina 1.2.7, exhaustiveness 8, 9 modes, one CPU,
    the pocket box from `receptors/<id>_pocket.json`, Meeko for both
    preparations, an ETKDGv3 starting conformer. That matters more than speed:
    a faster setting would produce a pose with no measured success rate behind
    it, and `results/docking_scaleup.json` is what lets the interface say how
    often this configuration puts the top pose within 2 A (52.8%, and 78.5% for
    the best of the nine).

    Cost, measured on this machine: about 47 s, almost all of it Vina. It is a
    job with progress for that reason, never a blocking request, and `cancel`
    (a `threading.Event`) really stops the Vina process rather than only
    stopping the caller from waiting.

    The demo set is docked ahead of time into every prepared pocket
    (`src/58_prebuild_demo_vina.py`), so a molecule that was prebuilt with
    *this* Vina version, exhaustiveness and seed is answered from
    `results/demo_vina_poses/` in milliseconds. A miss runs Vina as before.
    """
    from rdkit import Chem

    from app.backend import vina_cache

    from tox21lib import docking as dk

    receptors = paths.ROOT / "receptors"
    pocket_path = receptors / f"{pdb_id}_pocket.json"
    receptor_pdb = receptors / f"{pdb_id}_receptor.pdb"
    if not pocket_path.exists() or not receptor_pdb.exists():
        raise ServiceError(
            f"no prepared pocket for {pdb_id!r}. The 3D view only offers "
            "structures that exist under receptors/.")
    mol = Chem.MolFromSmiles(smiles)
    if mol is None or mol.GetNumAtoms() == 0:
        raise ServiceError("RDKit could not parse that SMILES, so there is "
                           "nothing to dock.")

    # The InChIKey, not the SMILES string, so a differently written form of
    # the same compound still hits.
    cached = vina_cache.lookup(Chem.MolToInchiKey(mol), pdb_id,
                               vina_version=dk.VINA_VERSION,
                               exhaustiveness=dk.EXHAUSTIVENESS,
                               seed=DOCK_VINA_SEED)
    if cached is not None:
        return cached

    if not dk.VINA_EXE.exists():
        raise ServiceError(
            f"AutoDock Vina is not installed at {dk.VINA_EXE}. "
            "Run python src/29_self_docking.py once to fetch and verify it.")

    pocket = json.loads(pocket_path.read_text(encoding="utf-8"))
    size = [pocket["box_max"][i] - pocket["box_min"][i] for i in range(3)]

    with _DOCK_LOCK:
        prepared = _RECEPTORS.get(pdb_id)
        if prepared is None or not prepared.exists():
            work = Path(tempfile.mkdtemp(prefix=f"orbit-rec-{pdb_id}-"))
            prepared = Path(dk.prepare_receptor(receptor_pdb, work / "rec")["pdbqt"])
            _RECEPTORS[pdb_id] = prepared

    work = Path(tempfile.mkdtemp(prefix="orbit-dock-"))
    try:
        ligand = work / "ligand.pdbqt"
        dk.prepare_ligand(mol, ligand)
        out = work / "poses.pdbqt"
        dk.run_vina(prepared, ligand, pocket["center"], size,
                    DOCK_VINA_SEED, out, cancel=cancel)

        text = out.read_text(encoding="utf-8")
        scores = [float(s) for s in
                  re.findall(r"REMARK VINA RESULT:\s+(-?\d+\.\d+)", text)]
        from meeko import PDBQTMolecule, RDKitMolCreate

        rebuilt = RDKitMolCreate.from_pdbqt_mol(
            PDBQTMolecule(text, is_dlg=False, skip_typing=True))
        if not rebuilt or rebuilt[0] is None:
            raise ServiceError("Vina produced poses that RDKit could not read.")
        docked = Chem.RemoveHs(rebuilt[0])
        if docked.GetNumConformers() != len(scores):
            raise ServiceError(
                f"{docked.GetNumConformers()} poses but {len(scores)} scores; "
                "refusing to pair them up by guesswork.")

        # Only the top pose is returned. The other eight exist and are ranked,
        # but nine overlapping copies of one molecule tell a reader nothing
        # they can act on.
        top = Chem.MolToMolBlock(docked, confId=docked.GetConformer(0).GetId())
        return {
            "pdb_id": pdb_id,
            "smiles": smiles,
            "molblock": top,
            "vina_score": scores[0],
            "n_poses": len(scores),
            "all_scores": scores,
            "vina_version": dk.VINA_VERSION,
            "exhaustiveness": dk.EXHAUSTIVENESS,
            "seed": DOCK_VINA_SEED,
            "source": "job",
        }
    finally:
        shutil.rmtree(work, ignore_errors=True)
