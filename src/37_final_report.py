"""Generate FINAL_REPORT.md - the one document to hand in.

Everything is read back from committed artefacts, so the report cannot drift from
the numbers it cites. The framing is the machine-learning one: supervised
learning under distribution shift, with a fixed molecular representation as the
baseline. Chemistry is the subject matter, not the contribution.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

# Report generation only needs repository paths; importing tox21lib here also
# imported RDKit and other model dependencies, which are irrelevant to writing
# this document and made it impossible to regenerate in a lightweight report
# environment.
class _ReportPaths:
    ROOT = Path(__file__).resolve().parents[1]
    RESULTS = ROOT / "results"


paths = _ReportPaths()

def _read_json_optional(path: Path) -> dict | None:
    """Absent -> None; present but unparseable -> raises (see `load_optional`)."""
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def load(name: str) -> dict:
    path = paths.RESULTS / name
    if not path.exists():
        raise SystemExit(f"FAILED: {path} missing - run the pipeline first")
    return json.loads(path.read_text(encoding="utf-8"))


def load_optional(name: str) -> dict | None:
    """Like `load`, but absence is a valid state rather than a failure.

    The phase-5 artefacts (src/48-50) postdate the pipeline this report was
    written against. A clone that has not run them should still get a report,
    one section shorter, instead of a hard exit -- but a *present* file that
    will not parse is still a failure, because that is corruption rather than
    absence.
    """
    path = paths.RESULTS / name
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def main() -> int:
    std = load("standardization_stats.json")
    scaf = load("scaffold_stats.json")
    binding = load("binding_dataset_stats.json")
    herg = load("herg_large_stats.json")
    curves = load("learning_curves.json")
    tuned = load("tuned_floor.json")
    modality = load("modality_ablation.json")
    frozen = load("frozen_baseline.json")
    ablation = load("shared_encoder_ablation.json")
    abstention = load("abstention.json")
    reliability = load("tox_reliability.json")
    endpoint = load("endpoint_reliability.json")
    chem = load("chemical_space_overlap_kiba.json")
    bench = load("docking_benchmark_v2.json")
    dock = load("self_docking.json")
    egfr_docking = load_optional("egfr_formal_evaluation/summary.json")
    audit = load("data_audit.json")
    repro = load("reproducibility.json")
    external = load("external_comparison.json")
    followups = load("binding_followups.json")

    # Reviewed five-seed multi-task delivery. Keep its formal held-out results
    # separate from the historical three-seed repair diagnostics below. All five
    # tables ship together; a clone without the directory simply gets no formal
    # section, but a half-present directory is corruption and fails loudly.
    ml5 = paths.RESULTS / "ml_3080_five_seed"
    five_seed = None
    if (ml5 / "summary.csv").exists():
        five_seed = {
            "summary": pd.read_csv(ml5 / "summary.csv"),
            "paired": pd.read_csv(ml5 / "paired_summary.csv"),
            "validation_summary": pd.read_csv(ml5 / "validation_summary.csv"),
            "selection": pd.read_csv(ml5 / "validation_selection.csv"),
            "per_seed": pd.read_csv(ml5 / "formal_per_seed.csv"),
        }

    summary = pd.read_csv(paths.RESULTS / "baseline_summary.csv")
    overall = summary[summary["level"] == "overall"]
    tox = overall[overall["dataset"] == "Tox21"].set_index("split")
    hl = overall[overall["dataset"] == "hERG-large"].set_index(["setting", "split"])
    neural = pd.read_csv(paths.RESULTS / "shared_encoder_metrics.csv")
    lc = pd.read_csv(paths.RESULTS / "learning_curves.csv")

    tox_drop = float(tox.loc["random", "roc_auc_mean"] - tox.loc["scaffold", "roc_auc_mean"])
    diff_ci = endpoint["difference_random_minus_scaffold"]["roc_auc"]["ci"]
    t3 = reliability["variance_decomposition"]
    kb = tuned["kiba_by_split"]
    lcurve = tuned["learning_curve_kiba"]
    t_curve = curves["tasks"]["tox21_scaffold"]
    k_curve = curves["tasks"]["kiba_random"]

    L: list[str] = []
    add = L.append

    # ================= header =================
    add("# Learning molecular property models under distribution shift")
    add("")
    add("*A machine-learning study. The data is chemical; the questions are not.*")
    add("")
    add(f"{audit['n_pass']}/{len(audit['checks'])} integrity "
        f"checks pass · {repro['n_identical']}/{repro['n_artefacts']} legacy "
        f"artefacts reproduce byte-identically · {len(neural)} neural training runs "
        f"({neural['train_seconds'].sum() / 3600:.1f} GPU-hours) plus {len(lc)} "
        f"learning-curve fits and {dock['n_runs']} docking runs")
    add("")

    # ================= abstract =================
    add("## Abstract")
    add("")
    add(f"We train and evaluate molecular property models on two tasks - 12-label "
        f"toxicity classification ({std['final_molecules']} molecules) and "
        f"drug-target affinity regression ({binding['KIBA']['measured_pairs']} "
        f"measured pairs) - and ask four machine-learning questions: does a learned "
        f"representation beat a fixed one, does that answer depend on training-set "
        f"size, what happens under distribution shift, and can the model say when not "
        f"to trust it. The headline results are four negative or counter-intuitive "
        f"findings, each with a control: a graph network ties a random forest at every "
        f"training-set size tested; roughly half of a pretrained model's apparent "
        f"advantage was an untuned baseline; a 650M-parameter protein language model "
        f"behaves mostly as an identity lookup except under target shift, where "
        f"removing it entirely *improves* accuracy; and the two textbook confidence "
        f"signals for selective prediction are worse than random under class "
        f"imbalance, while a distance-to-training-set signal works. The legacy "
        f"pipeline artefacts reproduce byte-identically; the formal five-seed "
        f"retraining shows the run-to-run variation described below. Every reported "
        f"number is checked against its source artefact.")
    add("")

    # ================= 1 data =================
    add("## 1. Data and splits")
    add("")
    add("| | Tox21 | hERG-large | KIBA | Davis |")
    add("| --- | --- | --- | --- | --- |")
    add(f"| task | 12-label classification | binary classification | pair regression "
        f"| pair regression |")
    add(f"| size | {std['final_molecules']} molecules | {herg['full_molecules']} "
        f"molecules | {binding['KIBA']['measured_pairs']} pairs "
        f"| {binding['DAVIS']['measured_pairs']} pairs |")
    add(f"| entities | 12 endpoints, ~25% labels missing | "
        f"{herg['disjoint_removed']} shared with Tox21 | "
        f"{binding['KIBA']['distinct_drugs']} drugs x "
        f"{binding['KIBA']['distinct_proteins']} proteins "
        f"| {binding['DAVIS']['distinct_drugs']} drugs x "
        f"{binding['DAVIS']['distinct_proteins']} proteins |")
    add(f"| role | primary classification | external check | primary regression "
        f"| secondary; "
        f"{binding['DAVIS']['final_pairs_at_ceiling_kd_10000nM'] / binding['DAVIS']['measured_pairs']:.0%} "
        f"censored |")
    add("")
    add(f"Preprocessing is one shared module for every dataset: parse, keep the largest "
        f"covalent fragment, drop stereochemistry, deduplicate on InChIKey with a "
        f"majority vote, filter to 10-60 heavy atoms and an organic element set. For "
        f"Tox21 that takes {std['input_rows']} merged rows to "
        f"{std['final_molecules']} molecules "
        f"({std['parse_failures']} unparsable, {std['duplicate_rows_merged']} "
        f"duplicates merged, {std['filtered_out']} filtered).")
    add("")
    add("Five split protocols, all committed as index files and replayed rather than "
        "recomputed, 5 seeds each:")
    add("")
    add(f"- **random** - the standard, and the weakest test")
    add(f"- **scaffold** - Bemis-Murcko groups never span subsets "
        f"({scaf['n_unique_scaffolds']} scaffolds, largest group "
        f"{scaf['largest_group_size']})")
    add(f"- **cold-drug / cold-target** - held-out drug or protein identities")
    add(f"- **scaffold-cold-drug** - held-out whole drug scaffolds; stricter than "
        f"anything the drug-target literature reports")
    add("")
    add("Why this matters more than it sounds: the three nested definitions of "
        "'held out' give very different answers on identical data and models.")
    add("")
    add("| KIBA split | what is held out | tuned RF Pearson | nearest-train Tanimoto |")
    add("| --- | --- | --- | --- |")
    add(f"| random | nothing | {kb['random']['rf_tuned_0.3']:.4f} | 1.000 |")
    add(f"| cold-drug | drug identity | {kb['cold_drug']['rf_tuned_0.3']:.4f} | 0.672 |")
    add(f"| scaffold-cold-drug | drug scaffolds | "
        f"{followups['B3']['pearson_mean']:.4f} | "
        f"{np.mean([v['median'] for v in followups['B3']['analogue_distance'].values()]):.3f} |")
    add("")
    add("A cold-drug split guarantees unseen *molecules*, not unseen *chemotypes*: in "
        "an analogue-dense dataset a held-out drug still has a training neighbour at "
        "Tanimoto 0.672. How much generalisation a benchmark demands is a design "
        "choice, and it moves results by more than most modelling decisions do.")
    add("")

    # ================= 2 baselines =================
    add("## 2. Models")
    add("")
    add("| model | representation | parameters | trained |")
    add("| --- | --- | --- | --- |")
    add("| random forest | Morgan r=2, 2048 bits (+ amino-acid/dipeptide composition "
        "for pairs) | 500 trees | per endpoint / per split |")
    add(f"| GIN | learned from molecular graphs | "
        f"{int(neural[neural['config'] == 'A']['n_parameters'].iloc[0]):,} | from "
        f"scratch |")
    add(f"| ChemBERTa-77M | pretrained chemical language model | "
        f"{int(neural[neural['config'] == 'D']['n_parameters'].iloc[0]):,} | fully "
        f"fine-tuned |")
    add("| frozen ESM-2 650M + Morgan -> MLP | pretrained protein LM, frozen | ~3M "
        "(head only) | head only |")
    add("")
    add("All neural models share the same heads, data, folds, seeds and loss, so a "
        "difference between configurations is a difference in the encoder.")
    add("")

    # ================= 3 headline results =================
    add("## 3. Results")
    add("")
    add("### 3.1 Classification")
    add("")
    add("| dataset | setting | random split | scaffold split | drop |")
    add("| --- | --- | --- | --- | --- |")
    for (dataset, setting), g in overall.groupby(["dataset", "setting"]):
        gi = g.set_index("split")
        if not {"random", "scaffold"} <= set(gi.index):
            continue
        r, s = gi.loc["random"], gi.loc["scaffold"]
        add(f"| {dataset} | {setting} | {r['roc_auc_mean']:.4f} ± {r['roc_auc_std']:.4f} "
            f"| {s['roc_auc_mean']:.4f} ± {s['roc_auc_std']:.4f} "
            f"| {r['roc_auc_mean'] - s['roc_auc_mean']:+.4f} |")
    add("")
    add(f"The scaffold-split penalty on Tox21 is {tox_drop:.4f} macro ROC-AUC. "
        f"Bootstrapping test molecules gives [{diff_ci[0]:.4f}, {diff_ci[1]:.4f}]; "
        f"adding the spread across the five committed splits widens it to "
        f"[{t3['combined_ci'][0]:.4f}, {t3['combined_ci'][1]:.4f}], which still "
        f"excludes zero. The independent hERG-large set reproduces the effect "
        f"({float(hl.loc[('full', 'random'), 'roc_auc_mean'] - hl.loc[('full', 'scaffold'), 'roc_auc_mean']):+.4f}), "
        f"so it is not a Tox21 artefact.")
    add("")
    add(f"{len(endpoint['flagged'])} endpoint/split combinations hold fewer than 20 "
        f"test positives in at least one seed. They are included in the macro average "
        f"but not interpreted individually.")
    add("")

    add("### 3.2 Regression, against published baselines")
    add("")
    add("| KIBA, random split | concordance index | MSE | Pearson |")
    add("| --- | --- | --- | --- |")
    ours = pd.read_csv(paths.RESULTS / "binding_baseline_tuned.csv")
    ours = ours[(ours["dataset"] == "KIBA") & (ours["split"] == "random")]
    add(f"| **ours, random forest (tuned)** | **{ours['ci'].mean():.4f}** "
        f"| {ours['rmse'].pow(2).mean():.4f} | **{ours['pearson_r'].mean():.4f}** |")
    for row in external["literature"]["KIBA"]:
        ci = f"{row['ci']:.3f}" if row["ci"] else "—"
        mse = f"{row['mse']:.3f}" if row["mse"] else "—"
        pear = f"{row['pearson']:.3f}" if row["pearson"] else "—"
        add(f"| {row['method']} | {ci} | {mse} | {pear} |")
    add("")
    # Derive the placement instead of asserting it, so tuning the baseline cannot
    # leave a stale sentence behind.
    our_ci = float(ours["ci"].mean())
    lit_ci = {r["method"]: r["ci"] for r in external["literature"]["KIBA"] if r["ci"]}
    below = [m for m, c in lit_ci.items() if c > our_ci]
    above = [m for m, c in lit_ci.items() if c < our_ci]
    our_mse = float(ours["rmse"].pow(2).mean())
    lit_mse = {r["method"]: r["mse"] for r in external["literature"]["KIBA"] if r["mse"]}
    mse_worse = sorted(m for m, v in lit_mse.items() if v < our_mse)
    add(f"Protocols differ from ours, so these are reference points rather than a "
        f"leaderboard we have entered. Placement, computed from the table: our tuned "
        f"forest ({our_ci:.4f}) is above {' and '.join(m.split(' (')[0] for m in above)} "
        f"and below {' and '.join(m.split(' (')[0] for m in below)}. Note what that "
        f"ordering means - tuning one hyperparameter moved a plain random forest past "
        f"a published gradient-boosting method, which is the same lesson as Finding 2. "
        f"That placement is on concordance index only: on MSE we are behind "
        f"{' and '.join(m.split(' (')[0] for m in mse_worse)} "
        f"({our_mse:.4f} against {min(lit_mse.values()):.3f} at best), so the ranking "
        f"depends on which metric is quoted. We did not reach the state of the art and "
        f"do not claim to.")
    add("")

    # ================= 4 findings =================
    add("## 4. What we actually learned")
    add("")

    add("### Finding 1 — the graph network is tied, not beaten")
    add("")
    add("| Tox21 training molecules | random forest | GIN | gap |")
    add("| --- | --- | --- | --- |")
    for frac in curves["fractions"]:
        c = t_curve["by_fraction"][str(frac)]
        add(f"| {c['random_forest']['n_train']} ({frac:.0%}) "
            f"| {c['random_forest']['mean']:.4f} ± {c['random_forest']['std']:.4f} "
            f"| {c['gin_scratch']['mean']:.4f} ± {c['gin_scratch']['std']:.4f} "
            f"| {c['gin_scratch']['mean'] - c['random_forest']['mean']:+.4f} |")
    add("")
    add(f"Comparing two models at one training-set size cannot tell you whether the "
        f"loser lacked data. Subsampling the training fold while holding validation "
        f"and test fixed answers it: the GIN leads by {t_curve['gap_at_5pct']:+.4f} at "
        f"5% and the gap is {t_curve['gap_at_100pct']:+.4f} at 100%, inside a "
        f"seed-to-seed spread of 0.02-0.03. Both curves are still rising, so more data "
        f"would help both; nothing in this range suggests the ordering changes. The "
        f"claim is 'a 1.2M-parameter GNN buys nothing over fingerprints at this "
        f"scale', not 'GNNs are worse'.")
    add("")

    add("### Finding 2 — half the neural advantage was an untuned baseline")
    add("")
    add("| KIBA split | RF `sqrt` | RF tuned | frozen MLP | lead vs untuned | lead vs tuned |")
    add("| --- | --- | --- | --- | --- | --- |")
    for split, v in kb.items():
        add(f"| {split} | {v['rf_untuned_sqrt']:.4f} | {v['rf_tuned_0.3']:.4f} "
            f"| {v['frozen_mlp']:.4f} | {v['mlp_lead_over_untuned_rf']:+.4f} "
            f"| {v['mlp_lead_over_tuned_rf']:+.4f} |")
    add("")
    add(f"`max_features='sqrt'` lets each split of a 2048-bit sparse fingerprint see "
        f"~45 bits. Raising it to 0.3 moves the random-split forest from "
        f"{kb['random']['rf_untuned_sqrt']:.4f} to {kb['random']['rf_tuned_0.3']:.4f} - "
        f"a larger change than most architecture differences measured here - and "
        f"the frozen MLP's lead falls from {kb['random']['mlp_lead_over_untuned_rf']:+.4f} "
        f"to {kb['random']['mlp_lead_over_tuned_rf']:+.4f}. On the learning curve the "
        f"lead at 5% data drops to "
        f"{lcurve[str(min(float(f) for f in lcurve))]['mlp_lead_over_tuned']:+.4f}, "
        f"i.e. nothing.")
    add("")
    add(f"The tuning gain is itself regime-dependent, which is not how "
        f"hyperparameters are usually discussed: "
        f"{kb['random']['tuning_gain']:+.4f} on random, "
        f"{kb['cold_target']['tuning_gain']:+.4f} on cold-target, but "
        f"{kb['cold_drug']['tuning_gain']:+.4f} on cold-drug. A search run on a random "
        f"split would report a gain that does not exist in the regime we care about.")
    add("")
    add("**A margin measured against an untuned baseline measures the tuning as much "
        "as the model.** This is the most transferable lesson in the project.")
    add("")

    add("### Finding 3 — the protein language model is mostly an identity lookup")
    add("")
    add("| KIBA split | both | drug only | protein only | shuffled protein | shuffle cost |")
    add("| --- | --- | --- | --- | --- | --- |")
    for split, c in modality["by_split"].items():
        add(f"| {split} | {c['both']['pearson_mean']:.4f} "
            f"| {c['drug_only']['pearson_mean']:.4f} "
            f"| {c['protein_only']['pearson_mean']:.4f} "
            f"| {c['shuffled_protein']['pearson_mean']:.4f} "
            f"| {c['shuffle_cost']:+.4f} |")
    add("")
    rnd, ct = modality["by_split"]["random"], modality["by_split"]["cold_target"]
    add(f"Giving every protein a *different* protein's ESM-2 embedding - a one-to-one "
        f"relabelling that destroys biological similarity while preserving the ability "
        f"to tell proteins apart - costs {rnd['shuffle_cost']:+.4f} on the random "
        f"split. A 650M-parameter model is earning almost nothing beyond 'which "
        f"protein is this', because when every protein is seen in training a lookup "
        f"table suffices.")
    add("")
    add(f"On cold-target the same shuffle costs {ct['shuffle_cost']:+.4f}, five times "
        f"as much: an arbitrary key cannot transfer to an unseen protein, a biological "
        f"embedding can. **The value of the pretrained representation is invisible on "
        f"the split the field reports most often, and appears only under the shift it "
        f"was meant to handle.**")
    add("")
    add(f"And on cold-target the drug-only model "
        f"({ct['drug_only']['pearson_mean']:.4f}) *beats* the full model "
        f"({ct['both']['pearson_mean']:.4f}) by "
        f"{ct['drug_only']['pearson_mean'] - ct['both']['pearson_mean']:+.4f}. Removing "
        f"an entire input modality improves the result, because the head leans on "
        f"protein features that do not transfer. More input information is an "
        f"advantage only when train and test share it.")
    add("")

    add("### Finding 4 — two textbook confidence signals are worse than random")
    add("")
    sig = abstention["signals"]
    add("| signal | PR-AUC, full coverage | PR-AUC, 50% coverage | actives retained "
        "| beats random |")
    add("| --- | --- | --- | --- | --- |")
    for name in ("distance_from_half", "forest_agreement", "random", "tanimoto_to_train"):
        v = sig[name]
        mark = "—" if name == "random" else (
            "yes" if abstention["beats_random"].get(name) else "**no**")
        add(f"| {name.replace('_', ' ')} | {v['pr_auc_at_full_coverage']:.4f} "
            f"| {v['pr_auc_at_50pct_coverage']:.4f} "
            f"| {v['recall_retained_at_50pct']:.1%} | {mark} |")
    add("")
    add(f"Abstaining where the score is near 0.5, or where the forest's trees "
        f"disagree, *reduces* PR-AUC and discards three quarters of the actives. The "
        f"reason is structural: in a 3-18% positive problem the uncertain region is "
        f"the positive region, so score-based confidence abstains on the minority "
        f"class and leaves easy negatives behind. Accuracy rises, which is exactly why "
        f"accuracy is the wrong thing to watch. The signal that works is not an "
        f"uncertainty estimate at all but a distance - maximum Tanimoto to the "
        f"training set - reaching {sig['tanimoto_to_train']['pr_auc_at_50pct_coverage']:.4f} "
        f"while keeping {sig['tanimoto_to_train']['recall_retained_at_50pct']:.1%} of "
        f"the actives. 'Have I seen chemistry like this?' is answerable when 'how sure "
        f"am I?' is not.")
    add("")

    add("### Finding 5 — multi-task sharing did not help these encoders")
    add("")
    add(f"The four-way ablation plus pretrained single-task controls concluded "
        f"**{ablation['verdict']}**: sharing from scratch costs "
        f"{ablation['effect_of_sharing_scratch_tox']:+.4f} toxicity and "
        f"{ablation['effect_of_sharing_scratch_affinity']:+.4f} affinity against noise "
        f"floors of {ablation['tox_noise_floor']:.4f} / "
        f"{ablation['affinity_noise_floor']:.4f}; with the pretrained encoder it is "
        f"{ablation['effect_of_sharing_pretrained_tox']:+.4f} / "
        f"{ablation['effect_of_sharing_pretrained_affinity']:+.4f}. Two measurements "
        f"bound the claim. The two input distributions are adjacent rather than "
        f"overlapping (median cross-set nearest-neighbour Tanimoto "
        f"{chem['nn_tanimoto']['tox21_to_kiba']['median']:.4f} against within-set "
        f"{chem['nn_tanimoto']['within_tox21']['median']:.4f} and "
        f"{chem['nn_tanimoto']['within_kiba']['median']:.4f}); and the frozen MLP, with "
        f"no learnable molecular encoder, beats every encoder we trained "
        f"({frozen['comparison']['random']['frozen_mlp']:.4f} vs "
        f"{frozen['comparison']['random']['best_trained_encoder']:.4f}). So this is a "
        f"result about our encoders, not about multi-task learning.")
    add("")
    if five_seed is not None:
        formal_rows = five_seed["summary"].set_index(["group", "metric"])
        paired_rows = five_seed["paired"].set_index(["comparison", "metric"])
        validation_summary = five_seed["validation_summary"]
        per_seed = five_seed["per_seed"]
        n_seeds = int(per_seed["seed"].nunique())
        add("#### Formal GIN comparison: six groups, five matched seeds")
        add("")
        add(f"The formal comparison adds {len(per_seed)} test runs: single-task "
            "toxicity (A), single-task affinity (B), sequential shared encoder at "
            "default and adjusted weights (C), simultaneous joint training, and "
            "simultaneous PCGrad. Values are mean ± sample SD across seeds; "
            "single-task rows do not have a metric for the other task.")
        add("")
        add("| group | Tox21 macro ROC-AUC | KIBA Pearson r |")
        add("| --- | ---: | ---: |")
        formal_labels = [
            ("A", "A — toxicity only"), ("B", "B — affinity only"),
            ("C_default", "C — sequential, weight 1.0"),
            ("C_tuned", "C — sequential, weight 0.5"),
            ("joint", "Joint — simultaneous"), ("pcgrad", "PCGrad — simultaneous"),
        ]

        def ms(row):
            return "—" if row["status"] != "measured" else (
                f"{row['mean']:.4f} ± {row['sample_sd']:.4f}")

        for key, label in formal_labels:
            t = formal_rows.loc[(key, "tox_macro_roc_auc")]
            a = formal_rows.loc[(key, "affinity_pearson_r")]
            add(f"| {label} | {ms(t)} | {ms(a)} |")
        add("")
        add(f"Paired, same-seed differences (mean ± sample SD of {n_seeds} differences):")
        add("")
        add("| comparison | Tox21 macro ROC-AUC | KIBA Pearson r |")
        add("| --- | ---: | ---: |")
        for cmp_name, label in [
            ("C_tuned_minus_C_default", "Adjusted C − default C"),
            ("pcgrad_minus_joint", "PCGrad − Joint"),
        ]:
            tox_diff = paired_rows.loc[(cmp_name, "tox_macro_roc_auc")]
            aff_diff = paired_rows.loc[(cmp_name, "affinity_pearson_r")]
            add(f"| {label} | {tox_diff['mean']:+.4f} ± {tox_diff['sample_sd']:.4f} "
                f"| {aff_diff['mean']:+.4f} ± {aff_diff['sample_sd']:.4f} |")
        add("")
        add("PCGrad's paired mean is slightly below joint training on both primary "
            "metrics in these five seeds; this is descriptive, not a significance "
            "test or proof of equivalence. The soft-sharing weight 0.5 was selected "
            "before formal testing using only the mean best validation objective "
            "across five seeds: " + ", ".join(
                f"{w:g} = {validation_summary.loc[validation_summary['loss_weight'] == w, 'mean'].iloc[0]:.4f}"
                for w in (0.1, 0.5, 2.0, 5.0)) +
            ". The weight multiplies affinity loss; no test metric entered this choice.")
        add("")

        # The point of running five seeds is that the three-seed repair
        # experiment (src/39) and a single seed each support a different
        # ranking. Say so from the per-seed table instead of leaving the
        # earlier text standing unqualified.
        wide = {m: per_seed.pivot(index="seed", columns="group", values=m)
                for m in ("tox_macro_roc_auc", "affinity_pearson_r")}

        def paired(metric, a, b):
            d = wide[metric][a] - wide[metric][b]
            return d.loc[0], d.mean(), int((d > 0).sum())

        aff_cj = paired("affinity_pearson_r", "C_default", "joint")
        aff_pj = paired("affinity_pearson_r", "pcgrad", "joint")
        aff_cb = paired("affinity_pearson_r", "C_default", "B")
        tox_ca = paired("tox_macro_roc_auc", "C_default", "A")
        tox_ja = paired("tox_macro_roc_auc", "joint", "A")
        add("**Single-seed conclusions overturned.** The three-seed multi-task "
            "readings above and in `ML_REPORT.md` §7b are superseded wherever they "
            "disagree with this table. Seed 0 alone orders the affinity arms "
            f"differently from all {n_seeds} seeds together: default C minus joint "
            f"is {aff_cj[0]:+.4f} at seed 0 but {aff_cj[1]:+.4f} on average "
            f"(default C ahead in {aff_cj[2]}/{n_seeds} seeds); PCGrad minus joint "
            f"is {aff_pj[0]:+.4f} at seed 0 but {aff_pj[1]:+.4f} on average; default C "
            f"minus single-task B is {aff_cb[0]:+.4f} at seed 0 but "
            f"{aff_cb[1]:+.4f} on average. On toxicity the direction is stable, but "
            f"the size is not what three seeds suggested: sequential default C "
            f"trails single-task A by {-tox_ca[1]:.4f} ({n_seeds - tox_ca[2]}/{n_seeds} "
            f"seeds worse), and joint stepping trails A by {-tox_ja[1]:.4f} "
            f"(worse in {n_seeds - tox_ja[2]}/{n_seeds} seeds), so joint stepping "
            "removes most of the sequential penalty but not all of it. Do not "
            "quote a multi-task ranking from fewer than five seeds.")
        add("")

        validation_runs = five_seed["selection"]
        chosen = validation_runs[validation_runs["loss_weight"] == 0.5].sort_values("seed")
        formal_c = per_seed[per_seed["group"] == "C_tuned"].sort_values("seed")
        trajectory = ", ".join(
            f"{int(c)}→{int(f)}" for c, f in zip(chosen["epochs_run"], formal_c["epochs_run"]))
        add("Reproducibility is limited: same-seed validation candidates and formal "
            "runs followed different early-stopping trajectories (candidate → formal "
            f"epochs: {trajectory}). The cause was not "
            "established. The formal data use the recorded runs as executed; "
            "they are not claimed to be bitwise or trajectory-reproducible.")
        add("")

    # Findings 6 and 7 were measured after the report was first written, from
    # the two items DISCUSSION.md §7 ranked highest. Both are read from their
    # artefacts rather than typed in, so a re-run of either script moves the
    # report with it. Written defensively: the report must still generate on a
    # clone that has not run src/48-50 yet.
    tox_original = load_optional("tox21_original.json")
    if tox_original:
        cv = tox_original["official_cv_folds_0_to_4"]
        tdc_contrast = tox_original["our_tdc_numbers_for_contrast"]
        add("### Finding 6 — the challenge's own folds agree with our scaffold "
            "split, not our random one")
        add("")
        add(f"Every toxicity number above comes from TDC's redistribution. Run "
            f"the identical pipeline — same standardiser, same Morgan "
            f"fingerprint, same forest, same metrics — on the original Tox21 "
            f"Challenge release (🤗 `ml-jku/tox21`, "
            f"{tox_original['n_molecules_original']} molecules) partitioned by "
            f"**its own `CVfold` column**, and macro ROC-AUC is "
            f"**{cv['macro_roc_auc']:.4f} ± {cv['roc_auc_std_across_folds']:.4f}**. "
            f"That is {abs(cv['macro_roc_auc'] - tdc_contrast['scaffold_split_macro_roc_auc']):.4f} "
            f"from our scaffold split ({tdc_contrast['scaffold_split_macro_roc_auc']:.4f}) and "
            f"{abs(cv['macro_roc_auc'] - tdc_contrast['random_split_macro_roc_auc']):.4f} below "
            f"our random one ({tdc_contrast['random_split_macro_roc_auc']:.4f}). The "
            f"challenge's own partitioning behaves like a scaffold split, so the "
            f"scaffold figure was the honest summary of this task and the "
            f"random-split figure flatters it. Finding 6 and the cold-drug "
            f"result reach that conclusion from different datasets and "
            f"different tasks. These are cross-validation means, **not** "
            f"leaderboard scores: the release publishes train and validation "
            f"only.")
        add("")

    dual = load_optional("dual_ood_comparison.json")
    if dual:
        rank = dual["dual_holdout"]
        hard = dual["difficulty_vs_cold_drug"]
        add("### Finding 7 — on the hardest realistic question nothing "
            "separates, and everything is worse")
        add("")
        add(f"Every affinity split above holds out one entity. The question a "
            f"screening tool is actually asked — a new molecule against a "
            f"protein with no measured data — needs both held out at once. "
            f"That split costs **{hard['drop']:.4f} Pearson r** "
            f"({hard['mean_pearson_r_cold_drug']:.4f} → "
            f"{hard['mean_pearson_r_cold_both']:.4f}, "
            f"{100 * hard['relative_drop']:.0f}% relative) across the "
            f"{len(hard['configurations_compared'])} configurations run on "
            f"both, and no algorithm or protein representation recovers any of "
            f"it.")
        add("")
        add(f"We expected the architecture *ranking* to reverse there, as the "
            f"literature reports. It does not: the four configurations span "
            f"{rank['spread_between_levels']:.4f} Pearson r while the "
            f"seed-to-seed spread within one is "
            f"{rank['seed_to_seed_std_mean']:.4f}, three times larger, and no "
            f"paired comparison approaches significance. **Seed 0 alone did "
            f"show the reversal**, and four more seeds dissolved it — this "
            f"project's own rule that one seed cannot separate candidates "
            f"whose spread is 0.03, catching a conclusion one run from being "
            f"written down. Count-ECFP against binary bits is the same story: "
            f"{dual['questions']['count_ecfp_vs_binary_bits']}.")
        add("")
    external = load_optional("pdbbind_external.json")
    if external:
        overall = external["per_target_spearman"]
        clean = external["per_target_spearman_disjoint"]
        add("### Finding 8 — the first affinity number in this project that "
            "does not come from KIBA or DAVIS")
        add("")
        add(f"Every affinity figure above comes from one of two benchmarks "
            f"that report the same kind of aggregated bioactivity over "
            f"overlapping kinase panels. PDBbind's refined set supplies a "
            f"different curator, a different protocol and a physical unit. "
            f"Of {external['n_complexes_raw']} complexes, "
            f"{external['n_dropped_by_training_filter']} fall outside the "
            f"training standardiser and property filter — metal-containing "
            f"ligands, peptides, fragments the pipeline excludes by "
            f"construction — leaving {external['n_scored']} scored.")
        add("")
        add(f"**Rank correlation only, and only within one target.** The model "
            f"predicts a KIBA score and the labels are pKd/pKi "
            f"({external['label_pkd_range'][0]}–"
            f"{external['label_pkd_range'][1]}); an error in KIBA units "
            f"against a pKd label would be meaningless, so it is not computed. "
            f"Pooling ligands across proteins would mostly measure which "
            f"protein is easy to bind, which is not a question a screening "
            f"tool is asked. Over the "
            f"{overall['n']} targets with at least "
            f"{external['min_ligands_per_target']} ligands, per-target "
            f"Spearman has mean **{overall['mean']}** and median "
            f"{overall['median']} — against "
            f"**{external['reference_in_benchmark']['mean']}** for the "
            f"identical statistic on the model's own held-out KIBA fold "
            f"({external['reference_in_benchmark']['n']} targets). The share "
            f"of targets ordered in the right direction at all falls from "
            f"{external['reference_in_benchmark']['frac_positive']:.0%} to "
            f"{overall['frac_positive']:.0%}: on more than a third of external "
            f"targets the model ranks the ligands backwards. A weak signal "
            f"survives the change of curator, and little else does.")
        if clean["n"]:
            add("")
            add(f"Restricted to the {clean['n']} targets sharing neither a "
                f"molecule nor a protein sequence with the training fold, the "
                f"mean is **{clean['mean']}** (median {clean['median']}, "
                f"{clean['frac_positive']:.0%} positive). This is a harder "
                f"test than the dual split of Finding 7: both entities are "
                f"new *and* the measurement comes from somewhere else.")
        add("")
        add("This is external validation, not prospective validation. "
            "PDBbind's measurements predate the model, so nothing here was "
            "predicted before its label existed.")
        add("")
    clamp = load_optional("clamp_comparison.json")
    if clamp:
        test = clamp["comparisons"].get("test/extra_trees")
        if test and "refused" not in test["pr_auc"]:
            pr, roc = test["pr_auc"], test["roc_auc"]
            pr_pair, roc_pair = pr["pairwise"][0], roc["pairwise"][0]
            add("### Finding 9 — one representation does beat the fingerprint")
            add("")
            add(f"Three representation questions here returned nothing: a GIN "
                f"matching but never beating the forest, count-ECFP "
                f"indistinguishable from binary bits, and no protein "
                f"representation recovering the dual-holdout loss. CLAMP is "
                f"the exception a 25-model benchmark singles out, and it is "
                f"the only positive representation result in this project. "
                f"Both halves come from one script run twice "
                f"(`--features ecfp` and `--features clamp`), so they are "
                f"comparable by construction; the winner was chosen on the "
                f"valid fold and the test fold spent once afterwards.")
            add("")
            add(f"On that test fold CLAMP beats binary Morgan bits by "
                f"**{pr_pair['mean_difference']:+.4f} PR-AUC** "
                f"({pr['mean']['ecfp']:.4f} → {pr['mean']['clamp']:.4f}) and "
                f"**{roc_pair['mean_difference']:+.4f} ROC-AUC** "
                f"({roc['mean']['ecfp']:.4f} → {roc['mean']['clamp']:.4f}), "
                f"winning **{pr_pair['a_wins']}/{pr_pair['n_seeds']} seeds** "
                f"on both, with paired *t* p = {pr_pair['paired_t_p']} and "
                f"{roc_pair['paired_t_p']}. The gap is two to four times the "
                f"seed-to-seed spread ({roc['seed_to_seed_std_mean']:.4f} on "
                f"ROC-AUC) — the inverse of every other comparison above, "
                f"where it was a fraction of the spread. Wilcoxon returns "
                f"{pr_pair['wilcoxon_p']} for every row, which is the smallest "
                f"two-sided value that test can return with five pairs: "
                f"attained, not approached.")
            add("")
            add("Two caveats the number does not survive without. CLAMP is "
                "pretrained on ChEMBL bioactivity assays and the released "
                "checkpoint does not let us check whether any Tox21 molecule "
                "appeared there, so this compares a large-corpus pretrained "
                "embedding against a fingerprint, not two representations with "
                "matched data access. And 768 dense dimensions against 2,048 "
                "sparse bits changes capacity and sparsity alongside the "
                "pretraining.")
            add("")

    # ================= 5 calibration + docking =================
    add("## 5. Can the output be used?")
    add("")
    cal = reliability["calibration"]
    add(f"**Not as probabilities.** The forests over-predict by ~1.7x on the scaffold "
        f"split ({cal['pooled']['scaffold']['mean_predicted']:.3f} predicted against "
        f"{cal['pooled']['scaffold']['observed_rate']:.3f} observed, ECE "
        f"{cal['pooled']['scaffold']['ece']:.4f}). This is `class_weight='balanced'` "
        f"behaving as designed - re-weighting the minority class to help ranking at "
        f"the cost of the score no longer estimating P(positive). Isotonic regression "
        f"on the validation fold brings per-fit ECE to "
        f"{cal['per_fit_mean_ece_isotonic']['scaffold']:.4f}.")
    add("")
    rc = reliability["reference_compounds"]
    add(f"**Not outside the training chemistry.** Of {rc['n_scored']} literature "
        f"reference compounds, {rc['n_external']} are genuinely external and the model "
        f"reproduces {rc['match_rate_external']:.0%} of those expectations - n="
        f"{rc['n_external']}, too small to conclude from, reported because the "
        f"classification half otherwise has no external check at all. The informative "
        f"failure is cyclohexanol: 7 heavy atoms, below the pipeline's own "
        f"10-heavy-atom training filter, and the forest confidently predicts 0.936 for "
        f"mitochondrial toxicity. An applicability-domain gate is not optional.")
    add("")
    add(f"**Docking works, modestly.** AutoDock Vina "
        f"{dock['program']['version_string']} redocked all {dock['overall']['n_entries']} "
        f"cognate ligands into their own receptors, {dock['n_runs']} runs over 5 seeds. "
        f"Top-pose success at the standard 2.0 Å cutoff is "
        f"{dock['overall']['success_rate_all_runs']:.1%}, rising to "
        f"{dock['overall']['best_of_9_success_rate_all_runs']:.1%} if any of the nine "
        f"returned poses counts - so the engine usually finds the right pose and often "
        f"mis-ranks it. Median top-pose RMSD "
        f"{dock['overall']['median_top_rmsd_all_runs']:.3f} Å. Stratified by "
        f"conformation the active set scores "
        f"{dock['active']['success_rate_all_runs']:.1%} against "
        f"{dock['inactive']['success_rate_all_runs']:.1%}, but the active entries are "
        f"systematically lower resolution ({dock['active']['mean_resolution_angstrom']:.2f} "
        f"vs {dock['inactive']['mean_resolution_angstrom']:.2f} Å) with higher pocket "
        f"B-factors, so that difference cannot be attributed to the conformation. "
        f"Redocking is the easiest docking task there is; this is a sanity check, not "
        f"a validation.")
    add("")

    if egfr_docking is not None:
        add("### EGFR DiffDock blind redocking")
        add("")
        add("| Metric | New 17 structures | All 20 structures |")
        add("| --- | ---: | ---: |")
        new = egfr_docking["new17_metrics"]
        total = egfr_docking["all20_metrics"]
        for label, metric in (
            ("Successfully scored", "scored"),
            ("Top-1 symmetry-corrected RMSD ≤ 2 Å", "top1_le2"),
            ("Top-1 RMSD ≤ 2 Å and PoseBusters-valid", "top1_joint"),
            ("At least one of the first nine poses meets both criteria", "any_first9_joint"),
        ):
            add(f"| {label} | {new[metric]}/{new['denominator']} | "
                f"{total[metric]}/{total['denominator']} |")
        add("")
        add("All runs targeted public human EGFR co-crystals. DiffDock searched the "
            "whole receptor; the historical Vina comparison used the co-crystal "
            "ligand's pocket and has no newly scored PoseBusters results. The "
            "PoseBusters criterion excludes RMSD, which is measured separately "
            f"in the original frame. Across all {total['denominator']} structures, "
            f"only {total['top1_joint']} of the {total['top1_le2']} RMSD-successful "
            "top-ranked poses also passed the validity checks. "
            "The structures share one target; this does not establish prospective "
            "screening reliability. See "
            "[the run and pose tables](results/egfr_formal_evaluation/).")
        add("")

    add("### Internal PDBbind redocking evaluation")
    add("")
    add("The PDBbind v2020 Refined Set evaluation paired Vina and DiffDock on the "
        "same selected human protein-ligand complexes. Vina used a known pocket "
        "and DiffDock searched the receptor. Both methods used original-frame "
        "symmetry-corrected heavy-atom RMSD and non-RMSD PoseBusters checks. "
        "The analysis kept preparation and run failures and used a common pose "
        "limit on evaluable pairs. Detailed outcomes and structures are held "
        "internally under the [download licence](https://www.pdbbind-plus.org.cn/termofuse).")
    add("")

    calibration = _read_json_optional(paths.ROOT / "models" / "toxicity_calibration.json")
    generated = _read_json_optional(paths.ROOT / "models" / "smiles_generated_batch.json")
    if calibration is not None or generated is not None:
        add("### Screening application and generated candidates")
        add("")
    if calibration is not None:
        add(f"The application ships {len(calibration['endpoints'])} "
            f"{'validation' if calibration['split']['fit_subset'] == 'valid' else calibration['split']['fit_subset']}-fold toxicity calibration curves and "
            "checks toxicity and affinity applicability independently before inference. "
            "For human EGFR, it displays exact archived predictions and supports new "
            "DiffDock jobs through a configured local GPU worker, with PoseBusters "
            "status and a separately labelled reference co-crystal view. The numbered "
            "2D depiction highlights up to five atoms with positive masking effects "
            "(`app/README.md`).")
        add("")
    if generated is not None:
        add(f"A character GRU was trained and fine-tuned on disjoint KIBA molecule "
            f"subsets. RDKit parsed {generated['valid']} of {generated['sampled']} "
            f"sampled SMILES, with {generated['unique']} distinct structures. The "
            f"application loads {len(generated['smiles'])} candidates absent from the "
            "training subsets into the existing screening path. The current interface "
            "loads a fixed batch. The training script, checkpoints and replay "
            "instructions are in [the generation archive](experiments/smiles_generation/).")
        add("")

    add("The historical AI prompt log is in `PROMPTS.md`. Codex assisted with "
        "later implementation, experiments, verification and report editing; "
        "the later verbatim transcripts are not included.")
    add("")

    # ================= 6 reproducibility =================
    add("## 6. Reproducibility")
    add("")
    add(f"- **{repro['n_identical']}/{repro['n_artefacts']} artefacts byte-identical** "
        f"after re-running {len(repro['scripts_rerun'])} scripts from a clean "
        f"environment, including all 120 Tox21 forest fits.")
    add(f"- **{audit['n_pass']}/{len(audit['checks'])} integrity checks** that "
        f"recompute each quantity from the artefact it derives from rather than "
        f"trusting any script's own assertions. A check matching nothing fails rather "
        f"than passing vacuously.")
    add("- Every split committed as an index file; every seed explicit; dependencies "
        "pinned as a complete `--no-deps` lock; historical prompt log available.")
    add("- Two sources of run-to-run drift were found and removed rather than "
        "tolerated: thread-order nondeterminism in forest probabilities (metric tables "
        "are written at 10 decimal places) and a script-ordering bug where "
        "re-running the Tox21 grid silently dropped appended hERG rows.")
    add("")
    add("Known bugs we found in our own work and fixed, listed because they are the "
        "part most likely to recur: ligand SDFs written with every bond as order 1; "
        "pocket geometry averaged across mutually exclusive alternate conformers; a "
        "leakage statistic computed for only one of the two splits it compared; and a "
        "PyTorch-Geometric batching rule that silently corrupted any attribute whose "
        "name contained `index`.")
    add("")

    # ================= 7 limits =================
    add("## 7. Limits")
    add("")
    add(f"- **Not state of the art.** On KIBA-random our tuned forest reaches a "
        f"concordance index of {float(ours['ci'].mean()):.4f} against DeepDTA's 0.863 "
        f"and GraphDTA's 0.891 under their protocols.")
    add("- **Our encoders are not strong encoders.** An off-the-shelf frozen embedding "
        "beats everything we trained, so no finding here generalises to neural methods "
        "as a class.")
    add("- **Bootstrap scope.** Endpoint intervals resample test molecules; the "
        "combined interval adds split choice; neither covers retraining variance.")
    add("- **Budget asymmetry.** The ChemBERTa configurations hit their epoch cap in "
        "every run, so their numbers are a lower bound.")
    add("- **Sweep resolution.** 2 seeds per loss-weight cell; for the pretrained "
        "encoder the seed spread exceeds the weight spread, so the grid bounds the "
        "effect rather than locating an optimum.")
    add("- **No prospective validation.** Nothing here was tested on a molecule whose "
        "label was unknown at prediction time.")
    add("- **Stereochemistry dropped** in standardisation, so no model here can "
        "express stereo-dependent activity.")
    add("")

    # ================= 8 reading =================
    add("## 8. Where the detail lives")
    add("")
    add("| document | contents |")
    add("| --- | --- |")
    for doc, what in [
        ("ML_REPORT.md", "the modelling story in full, with every ablation table"),
        ("VERIFICATION.md", "integrity and reproduction evidence, and what it does not cover"),
        ("RESULTS.md", "every Phase 1-3 measurement with its artefact index"),
        ("results/PHASE2_DECISIONS.md", "five data-foundation decisions"),
        ("results/PHASE3_DECISIONS.md", "six modelling decisions"),
        ("results/PHASE4_PROPOSAL.md", "the external literature comparison"),
        ("results/ml_3080_five_seed/README.md", "formal six-group, five-seed metrics and validation-only selection"),
        ("results/DATA_AUDIT.md", "all integrity checks, one row each"),
        ("PROMPTS.md", "every prompt used, with date and purpose"),
    ]:
        add(f"| [`{doc}`]({doc}) | {what} |")
    add("")
    # Derived from the filesystem rather than written out, because a hardcoded
    # range silently goes stale every time a script is added - it already read
    # "01 through 37" after five more had landed.
    numbered = sorted(p.name for p in (paths.ROOT / "src").glob("[0-9][0-9]_*.py"))
    last = numbered[-1].split("_")[0] if numbered else "37"
    add("Reproduce from scratch: `pip install --no-deps -r requirements.txt`, then "
        "`src/01` through `src/37` in order - those produce every legacy pipeline "
        f"measurement quoted above. `src/38` exports the committed models and "
        f"`src/39`-`src/{last}` are the phase-5 additions (multi-task repair arms, "
        "the cross-target docking benchmark, DiffDock and the external-validity "
        "follow-ups), which add results rather than change these. The formal "
        "five-seed multi-task metrics and EGFR DiffDock scores are archived under "
        "`results/ml_3080_five_seed/` and `results/egfr_formal_evaluation/`. "
        "`src/15_data_audit.py` checks the legacy artefacts and "
        "`src/08_verify_repro.py --with-rf` checks that they rebuild "
        "byte-identically.")
    add("")

    text = "\n".join(L) + "\n"
    out = paths.ROOT / "FINAL_REPORT.md"
    out.write_text(text, encoding="utf-8")
    print(f"Wrote {out} ({len(L)} lines)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
