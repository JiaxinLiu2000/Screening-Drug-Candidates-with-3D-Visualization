"""Toxicity algorithm search, on the same protocol as the affinity search.

The comparison here is against the **committed baseline**, a
RandomForestClassifier on Morgan bits (`src/04_baseline_rf.py`). The shipped
serving head is a GIN trained from scratch and is deliberately **not** in this
comparison: the question asked is whether a cheap alternative beats the cheap
incumbent, which does not require re-running the neural model. Quoting a result
from here against the GIN would be comparing numbers measured on different
things.

Two cheap scikit-learn alternatives have never been tried on this task, so this
module runs them like for like:

    extra_trees   randomised split thresholds; often beats a forest when the
                  features are sparse binary indicators, which Morgan bits are
    hist_gbm      the gradient-boosting entry, and the only family the project
                  has not touched at all

Selection happens on the **valid** fold of `splits/scaffold_split_seed{N}.csv`
(615 molecules), which `src/04_baseline_rf.py` deliberately leaves unused.
Ranking three candidates by their test score and then quoting the winner's test
score reports a biased maximum, so the test fold is reserved for a candidate
that has already won on valid. In the event none did -- extra trees tie the
forest, gradient boosting loses -- so the test fold was never read here.

Scaffold split only. The random split is already known to flatter every model
here by 0.0713 PR-AUC (results/tox_reliability.json), so it cannot separate
candidates on the thing that matters.

Metric is PR-AUC, not ROC-AUC. These endpoints are heavily imbalanced -- the
committed baseline averages ROC-AUC 0.7692 against PR-AUC 0.4231 on the
scaffold split -- so ROC-AUC compresses exactly the differences being measured.
"""

from __future__ import annotations

import time
from typing import Callable

import numpy as np
import pandas as pd
from sklearn.ensemble import (ExtraTreesClassifier, HistGradientBoostingClassifier,
                              RandomForestClassifier)
from sklearn.metrics import average_precision_score, roc_auc_score

from .baseline import N_ESTIMATORS

ALGORITHMS = ("random_forest", "extra_trees", "hist_gbm")


def _build_algorithms() -> dict[str, Callable[[int], object]]:
    return {
        # Reproduces src/04_baseline_rf.py exactly, so the forest row is the
        # committed baseline rather than a second, slightly different one.
        "random_forest": lambda seed: RandomForestClassifier(
            n_estimators=N_ESTIMATORS, class_weight="balanced",
            random_state=seed, n_jobs=-1),
        "extra_trees": lambda seed: ExtraTreesClassifier(
            n_estimators=N_ESTIMATORS, class_weight="balanced",
            random_state=seed, n_jobs=-1),
        # class_weight="balanced" matches the two ensembles above. My first
        # draft left it off on the belief that this estimator has no such
        # parameter; scikit-learn 1.9 does accept it. Without it the
        # comparison would be rigged: NR-AR carries 23 positives in 566 rows,
        # so an unweighted learner optimises the majority class while its two
        # competitors are told not to, and "gradient boosting loses" would be
        # a statement about the weighting, not the algorithm.
        # Defaults otherwise; unlike the affinity case there is no memory
        # obstacle here, because 2048 columns and ~5k rows are small.
        "hist_gbm": lambda seed: HistGradientBoostingClassifier(
            class_weight="balanced", random_state=seed),
    }


def run_one(X: np.ndarray, y: np.ndarray, subset: np.ndarray,
            algorithm: str, seed: int, score_on: str = "valid") -> dict | None:
    """Fit one algorithm on one endpoint; None when the fold cannot be scored.

    Returns None rather than raising when the held-out fold has a single class,
    which happens for the rarest endpoints on a scaffold split. A PR-AUC is
    undefined there, and substituting 0.0 or 0.5 would silently drag the mean.
    """
    if score_on not in {"valid", "test"}:
        raise ValueError(f"score_on must be 'valid' or 'test', got {score_on!r}")
    labeled = ~np.isnan(y)
    train = (subset == "train") & labeled
    held = (subset == score_on) & labeled
    if held.sum() == 0 or len(np.unique(y[held])) < 2:
        return None
    if len(np.unique(y[train])) < 2:
        return None

    model = _build_algorithms()[algorithm](seed)
    started = time.perf_counter()
    model.fit(X[train], y[train].astype(int))
    fit_seconds = time.perf_counter() - started

    if "n_jobs" in model.get_params():
        model.set_params(n_jobs=1)
    prob = model.predict_proba(X[held])[:, 1]

    return {
        "algorithm": algorithm, "seed": seed, "scored_on": score_on,
        "n_train": int(train.sum()), "n_scored": int(held.sum()),
        "n_scored_pos": int(y[held].sum()),
        "fit_seconds": round(fit_seconds, 2),
        "roc_auc": float(roc_auc_score(y[held], prob)),
        "pr_auc": float(average_precision_score(y[held], prob)),
    }


def load_split(kind: str, seed: int, inchikeys: pd.Series) -> np.ndarray:
    """Subset labels aligned to `inchikeys`, read back from the committed file."""
    from . import paths
    frame = pd.read_csv(paths.SPLITS / f"{kind}_split_seed{seed}.csv")
    if len(frame) != len(inchikeys):
        raise RuntimeError(f"{kind}_split_seed{seed}.csv has {len(frame)} rows, "
                           f"expected {len(inchikeys)}")
    by_key = dict(zip(frame["inchikey"], frame["subset"]))
    missing = [k for k in inchikeys if k not in by_key]
    if missing:
        raise RuntimeError(f"{len(missing)} molecules absent from "
                           f"{kind}_split_seed{seed}.csv, first {missing[:3]}")
    return np.array([by_key[k] for k in inchikeys])
