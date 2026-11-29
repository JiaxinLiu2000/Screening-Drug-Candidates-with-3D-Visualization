"""Affinity algorithm search on a fixed protocol.

The project has measured two affinity models so far:

* RandomForestRegressor on Morgan 2048 + AAC/DPC 420  (results/binding_baseline.csv)
* a frozen ESM-2 + Morgan MLP                          (results/frozen_baseline.json)

On the cold-drug split, where no test molecule appears in any training pair, the
plain random forest beats the neural model by a wide margin (0.7324 vs 0.5820
mean Pearson r over five seeds). That inversion makes the obvious question
"which algorithm is actually best here?" worth answering properly, because the
two existing numbers differ in *both* the algorithm and the protein
representation, so neither explains the other.

This module therefore crosses the two axes explicitly:

    algorithm   x   protein representation
    ---------       ----------------------
    ridge           aac_dpc   (20 + 400 composition features, 2468-d pair)
    random_forest   esm2      (1280-d mean-pooled ESM-2, standardised, 3328-d pair)
    extra_trees
    hist_gbm

Every candidate sees exactly the same rows: the train fold fits, the test fold
scores, and the valid fold stays unused, matching `src/11_binding_baseline.py`.
No tuning, no early stopping on test. Nothing here is new science; it is a
like-for-like comparison so that the shipped model can be chosen on evidence.

Only scikit-learn estimators are used. `HistGradientBoostingRegressor` is the
gradient-boosting entry and ships with the pinned scikit-learn, so the search
adds no dependency.
"""

from __future__ import annotations

import time
from itertools import combinations
from typing import Callable

import numpy as np
import pandas as pd
from scipy.stats import pearsonr, spearmanr, ttest_rel, wilcoxon
from sklearn.ensemble import (ExtraTreesRegressor, HistGradientBoostingRegressor,
                              RandomForestRegressor)
from sklearn.linear_model import Ridge

from . import datasets, dti, featurize, paths, protein_embed

# Matches src/11_binding_baseline.py so the random-forest row reproduces the
# committed baseline rather than inventing a second one.
N_ESTIMATORS = 100

REPRESENTATIONS = ("aac_dpc", "esm2")


def _build_algorithms() -> dict[str, Callable[[int], object]]:
    """Factories, so each seed gets a fresh estimator with that seed."""
    return {
        # Linear floor. If a candidate cannot beat this, the features carry the
        # signal and the algorithm is doing nothing.
        "ridge": lambda seed: Ridge(alpha=1.0, random_state=None),
        "random_forest": lambda seed: RandomForestRegressor(
            n_estimators=N_ESTIMATORS, max_features="sqrt",
            random_state=seed, n_jobs=-1),
        "extra_trees": lambda seed: ExtraTreesRegressor(
            n_estimators=N_ESTIMATORS, max_features="sqrt",
            random_state=seed, n_jobs=-1),
        # Defaults are unusable here on two counts, both observed rather than
        # assumed. `early_stopping='auto'` switches on for n > 10_000, so it
        # carves an internal validation split out of the training fold and
        # casts it to float64; that allocation failed outright on the
        # 3328-column matrix. It also stops after a few dozen iterations,
        # which with max_leaf_nodes=31 underfits 2468-3328 features badly
        # (valid Pearson r 0.5946 against 0.7279 for the forest).
        # The settings below are chosen a priori as a reasonable
        # high-dimensional tabular configuration, and are identical for every
        # seed, split and representation. Nothing here is tuned on any fold.
        "hist_gbm": lambda seed: HistGradientBoostingRegressor(
            max_iter=300, max_leaf_nodes=63, learning_rate=0.1,
            early_stopping=False, random_state=seed),
    }


ALGORITHMS = tuple(_build_algorithms())


def load_pairs() -> tuple[pd.DataFrame, pd.DataFrame]:
    raw = datasets.load_dti("KIBA")
    clean, _ = datasets.unique_molecules(raw)
    pairs, _ = dti.build_pairs(raw, clean)
    return pairs, clean


def protein_standardiser() -> dict:
    """The standardised ESM-2 matrix and the statistics that produced it.

    Column-wise over all 229 proteins, matching `src/27_frozen_baseline.py`:
    ESM-2 features are not zero-centred, and an un-normalised 1280-d block
    otherwise dominates 2048 binary bits.

    The statistics are returned, not just applied, so a model exported from
    these features can carry `mean` and `std` with it. Serving a tree ensemble
    against raw ESM-2 values when it was fitted on standardised ones yields
    plausible-looking numbers that are wrong, and nothing in the output would
    reveal it. Training and serving both read them from here.

    The epsilon guards constant columns and is part of the fitted transform,
    so it is applied identically at serving time.
    """
    matrix, rows, model_name = protein_embed.load_cache(
        protein_embed.cache_path(paths.DATA_PROCESSED))
    raw = matrix.astype(np.float32)
    mean = raw.mean(axis=0)
    std = raw.std(axis=0) + 1e-6
    return {"matrix": (raw - mean) / std, "mean": mean, "std": std,
            "rows": rows, "protein_model": model_name}


def features(pairs: pd.DataFrame, clean: pd.DataFrame,
             representation: str, *, drug_counts: bool = False) -> np.ndarray:
    """Pair matrix for one protein representation.

    `aac_dpc` reuses `dti.feature_matrix` verbatim so the random-forest row is
    comparable with the committed baseline. `esm2` standardises the embedding
    exactly as `src/27_frozen_baseline.py` does, because an un-normalised
    1280-d block otherwise dominates 2048 binary bits.

    `drug_counts` switches the molecule side from binary Morgan bits to
    occurrence counts. It is only available on the `esm2` path: `aac_dpc` goes
    through `dti.feature_matrix`, whose output is what the committed baseline
    was fitted on, and changing that silently would make the baseline row
    incomparable with the table it already appears in.
    """
    if representation == "aac_dpc":
        if drug_counts:
            raise ValueError(
                "drug_counts is not available on aac_dpc: that path reproduces "
                "the committed baseline's feature matrix exactly. Use esm2.")
        smiles_by_key = dict(zip(clean["inchikey"], clean["canonical_smiles"]))
        return dti.feature_matrix(pairs, smiles_by_key)

    if representation != "esm2":
        raise ValueError(f"unknown representation {representation!r}")

    stats = protein_standardiser()
    prot, protein_rows = stats["matrix"], stats["rows"]

    smiles_by_key = dict(zip(clean["inchikey"], clean["canonical_smiles"]))
    drug_keys = sorted(pairs["inchikey"].unique())
    drug_fp = featurize.featurize_smiles(
        [smiles_by_key[k] for k in drug_keys],
        counts=drug_counts).astype(np.float32)
    drug_row = {k: i for i, k in enumerate(drug_keys)}

    X = np.empty((len(pairs), drug_fp.shape[1] + prot.shape[1]),
                 dtype=np.float32)
    X[:, : drug_fp.shape[1]] = drug_fp[pairs["inchikey"].map(drug_row).to_numpy()]
    X[:, drug_fp.shape[1]:] = prot[pairs["target_id"].map(protein_rows).to_numpy()]
    return X


def subsets_for(split: str, seed: int, n_pairs: int) -> np.ndarray:
    frame = pd.read_csv(paths.SPLITS / f"kiba_{split}_seed{seed}.csv")
    if len(frame) != n_pairs:
        raise RuntimeError(f"kiba_{split}_seed{seed}.csv has {len(frame)} rows, "
                           f"expected {n_pairs}")
    return frame.sort_values("pair_index")["subset"].to_numpy()


def load_results() -> pd.DataFrame:
    """The search table, with `drug_fp` backfilled.

    Rows written before `--drug-fp` existed carry no value for it. They were
    all binary bits, so they are labelled as such rather than left as NaN,
    which `groupby` silently drops -- a comparison would then be missing
    exactly the baseline it is measured against.
    """
    table = pd.read_csv(paths.RESULTS / "algorithm_search.csv")
    if "drug_fp" not in table.columns:
        table["drug_fp"] = "bits"
    else:
        table["drug_fp"] = table["drug_fp"].fillna("bits")
    return table


def paired_compare(table: pd.DataFrame, by: str,
                   metric: str = "pearson_r") -> dict:
    """Compare the values of one column against each other, matched on seed.

    Every comparison in this project is paired, because a seed is a whole
    split: the same seed means the same molecules held out, so two
    configurations on seed 3 are two answers to one question. Comparing
    unpaired means instead asks whether two noisy numbers differ, which on
    this data is a much weaker question -- the seed-to-seed spread runs about
    three times the gap between configurations on the dual split.

    Only levels present for every seed are compared. A level screened on one
    seed cannot be matched against one screened on five, and quietly averaging
    them is the mistake this helper exists to prevent.
    """
    seeds = sorted(table["seed"].unique())
    complete = sorted(level for level, rows in table.groupby(by)
                      if sorted(rows["seed"].unique()) == seeds)
    dropped = sorted(set(table[by].unique()) - set(complete))
    if len(complete) < 2:
        raise ValueError(
            f"need two levels of {by!r} present on all {len(seeds)} seeds; "
            f"have {complete} (incomplete: {dropped})")

    wide = (table[table[by].isin(complete)]
            .pivot(index="seed", columns=by, values=metric).sort_index())
    means = wide.mean().sort_values(ascending=False)

    pairs = []
    for a, b in combinations(complete, 2):
        diff = wide[a] - wide[b]
        try:
            w_p = float(wilcoxon(wide[a], wide[b]).pvalue)
        except ValueError:
            # Wilcoxon refuses when every difference is zero. That is a result,
            # not an error: the two are identical.
            w_p = None
        pairs.append({
            "a": a, "b": b,
            "a_wins": int((diff > 0).sum()),
            "n_seeds": int(len(diff)),
            "mean_difference": round(float(diff.mean()), 4),
            "paired_t_p": round(float(ttest_rel(wide[a], wide[b]).pvalue), 4),
            "wilcoxon_p": None if w_p is None else round(w_p, 4),
        })

    return {
        "compared": by,
        "metric": metric,
        "seeds": [int(s) for s in seeds],
        "levels_complete": complete,
        "levels_incomplete": dropped,
        "per_seed": {c: {int(s): round(float(v), 4) for s, v in wide[c].items()}
                     for c in complete},
        "mean": {k: round(float(v), 4) for k, v in means.items()},
        "best_by_mean": str(means.index[0]),
        "seed_to_seed_std_mean": round(float(wide.std().mean()), 4),
        "spread_between_levels": round(float(means.max() - means.min()), 4),
        "pairwise": pairs,
    }


def score(y_true: np.ndarray, pred: np.ndarray) -> dict:
    return {
        "rmse": float(np.sqrt(np.mean((pred - y_true) ** 2))),
        "pearson_r": float(pearsonr(y_true, pred)[0]),
        "spearman_rho": float(spearmanr(y_true, pred)[0]),
        "ci": dti.concordance_index(y_true, pred),
    }


def run_one(X: np.ndarray, y: np.ndarray, subset: np.ndarray,
            algorithm: str, seed: int, score_on: str = "valid") -> dict:
    """Fit one algorithm on the train fold and score one held-out fold.

    `score_on` is explicit and defaults to `valid` on purpose. Screening eight
    configurations on the test fold and then reporting the winner's test score
    is selection bias: the maximum of eight noisy estimates is biased upward,
    and the bias is roughly the spread between candidates, which here is the
    same size as the differences being measured. The split CSVs already carry a
    valid fold that `src/11_binding_baseline.py` deliberately leaves unused, so
    selection happens there and the test fold is spent once, on the winner.
    """
    if score_on not in {"valid", "test"}:
        raise ValueError(f"score_on must be 'valid' or 'test', got {score_on!r}")
    factory = _build_algorithms()[algorithm]
    train, held = subset == "train", subset == score_on
    if not held.any():
        raise RuntimeError(f"no rows in the {score_on!r} fold")
    model = factory(seed)

    started = time.perf_counter()
    model.fit(X[train], y[train])
    fit_seconds = time.perf_counter() - started

    # sklearn's threaded forest predict sums tree outputs in thread-completion
    # order, so the same model can return bitwise-different values run to run.
    # Single-threaded predict keeps the reported metric reproducible, exactly as
    # src/11_binding_baseline.py does.
    if hasattr(model, "set_params") and "n_jobs" in model.get_params():
        model.set_params(n_jobs=1)
    pred = model.predict(X[held])

    return {"algorithm": algorithm, "seed": seed, "scored_on": score_on,
            "n_train": int(train.sum()), "n_scored": int(held.sum()),
            "fit_seconds": round(fit_seconds, 2), **score(y[held], pred)}
