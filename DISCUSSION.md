# Discussion

Draft of the final report's Discussion section. Everything in `FINAL_REPORT.md`
is generated from a committed artefact; this document is the interpretive layer
and is written by hand, so it is kept separate rather than mixed into generated
output.

---

## 1. Comparison with existing solutions

### 1.1 Where we sit on the binding task

| method | KIBA-random CI | MSE | source |
| --- | --- | --- | --- |
| KronRLS | 0.782 | 0.411 | DeepDTA, *Bioinformatics* 34(17):i821, Table 4 |
| SimBoost (gradient-boosted trees) | 0.836 | 0.222 | same |
| DeepDTA (CNN + CNN) | 0.863 | 0.194 | same |
| GraphDTA (GIN) | 0.891 | 0.139 | GraphDTA, bioRxiv 684662v2 |
| **ours — tuned random forest** | **0.8420** | **0.2297** | `results/binding_baseline_tuned.csv` |

Two honest readings of the same row, which is why both metrics are given. On the
concordance index our tuned forest passes SimBoost (0.8420 against 0.836); on
mean squared error it does not (0.2297 against 0.222). Quoting only the first
would be cherry-picking. Against the neural methods we are behind on both.

The comparison is also not like-for-like: published numbers come from the
authors' own splits and preprocessing, and our standardisation drops
stereochemistry and deduplicates differently. `results/PHASE4_PROPOSAL.md`
records the differences we could identify. We therefore read this table as "the
same order of magnitude as the pre-neural literature", not as a ranking.

### 1.2 Where we sit on the toxicity task

The relevant comparison here turned out not to be a number but a dataset
problem. The Tox21 labels redistributed through MoleculeNet and TDC — the route
we took — were altered during integration, with labels imputed or manufactured
(Ebner et al., arXiv 2511.14744, which hosts a reproducible leaderboard on the
*original* challenge data). Our 0.8324 random-split macro ROC-AUC therefore
cannot be placed directly against published Tox21 numbers. We report it as an
internal reference point and treat the *penalty* between splits, not the
absolute level, as the result.

That same leaderboard reports that DeepTox (the 2015 challenge winner) and
self-normalising networks from 2017 remain among the top methods. That is
consistent with what we measured independently: see §2.

### 1.3 Where our negative results were independently reproduced

Three findings we had treated as possible mistakes of ours have since been
reproduced by others:

- **Scaffold-split penalty.** We measured 0.0713 macro ROC-AUC, 95% interval
  [0.0413, 0.1013]. ToxBench (*BMC Bioinformatics*, 2026) reports 0.057–0.079
  across four model classes on Tox21, mean 0.070 — inside our interval.
- **Pretrained molecular embeddings do not beat fingerprints.** A 25-model,
  25-dataset benchmark under scaffold splits (arXiv 2508.06199v4) finds almost
  no neural embedding significantly better than count-ECFP, with GIN ranking
  20th of 23 (mean AUROC 75.14% against ECFP's 79.89%). Our GIN matching, never
  beating, the random forest is the same observation at smaller scale.
- **Architecture ranking depends on the shift.** "Beyond Random Splits" (arXiv
  2610.03456, 718,800 pairs) finds rank correlation between chemical and protein
  shifts falling to τ = 0.39, and *reversing* to −0.55 under dual OOD. Our
  modality ablation is an instance: on the cold-target split the drug-only model
  beats the two-modality model by +0.0927 Pearson.

This matters for how the project should be read. The headline is not "our models
were weak"; it is that the weakness is a property of the problem setup that
several independent groups measured at the same time.

---

## 2. What worked

**Borrowing a pretrained protein model.** The strongest affinity result —
Pearson 0.8510 ± 0.0043 over five seeds — came from frozen ESM-2 embeddings fed
to a small MLP. Nothing we trained from scratch came close. The useful lesson is
about allocation: the win came from choosing what *not* to train.

**Treating the baseline as a real competitor.** Retuning the random forest
(`max_features=0.3`) cut the neural network's apparent lead from +0.0669 to
+0.0291, and on a 5%-data subset to +0.0058. Had we not retuned, we would have
reported a three-fold larger effect and believed it.

**Replaying splits instead of recomputing them.** Split index files are
committed, so every model in every phase is evaluated on literally the same
molecules. This is why the Phase 3 ablation and the Phase 1 forest can be
compared at all, and why `src/08_verify_repro.py` can check artefacts rebuild
byte-identically.

**Checking the serving path against the training metric.** Three defects were
found this way and none would have been caught by "does the model load": a
mis-parsed embedding cache, a duplicated model class whose state-dict keys had
drifted, and — the serious one — a predictor feeding raw ESM-2 vectors to a model
trained on standardised ones, scoring 0.4832 instead of 0.8487 while producing
entirely plausible-looking output.

---

## 3. What was hard

**Negative results are harder to report than to obtain.** The temptation at
every step was to find a configuration where the neural model won. The
discipline that prevented it was mechanical: regenerate every reported number
from a committed artefact, and let the script write the report.

**A benchmark that cannot support its own claim.** Our docking set was 20
co-crystals of a single protein (EGFR, P00533) selected from 271 RCSB hits.
`results/PHASE2_DECISIONS.md` recorded at the time that no claim about docking
methods could rest on it, and the instructor independently made the same point.
Fixing it meant adopting PoseBusters (428 complexes) and Astex Diverse (85),
which exposed a further problem: those receptors retain cofactors and modified
residues that Meeko cannot parameterise, so roughly a third of complexes failed
preparation. Our own EGFR receptors had been pre-cleaned, which is why this was
invisible until the benchmark was widened.

Once the preparation step retried those receptors — and refused any complex
whose unparameterisable residues line the binding site — the widened benchmark
gave 52.8% top-pose and 78.5% best-of-9 accuracy over the 447 complexes that
produced a pose, against 41.0% and 76.0% on the 20 single-target structures it
replaces. Reading that rate requires its denominator: of the 66 complexes with
no pose, 61 were deliberately excluded on the binding-site rule and only 5 were
genuine preparation failures. The exclusions are not docking misses, and
whether they bias the rate is testable rather than a caveat — their ligands
average 23.3 heavy atoms against 25.3 among those scored, while within the
scored set larger ligands are measurably harder (24.2 for hits against 26.5 for
misses, p = 0.024). The excluded complexes are therefore if anything slightly
easier, so the exclusion pushes the rate down rather than up.

The per-target spread is the part the 20-structure set could never have shown:
Astex Diverse reaches 62.3% top-pose against PoseBusters' 50.8%, on the same
protocol. A single number from one binding site would have hidden that entirely.

**A "scientific" result that was an engineering artefact.** Configuration C (GIN
shared between both tasks) scored 0.6820 macro ROC-AUC against 0.7689 for the
single-task control — a 0.0869 penalty we initially read as task interference.
Reading the training loop showed the two task losses were never summed: the
toxicity loader ran, then the affinity loader, each batch taking its own
optimiser step, with affinity last and contributing ~18× more batches. The
shared encoder therefore ended every epoch updated almost entirely by affinity,
and was then validated on toxicity. The same sharing costs ChemBERTa nothing
(0.7603 → 0.7619), which the mechanism predicts: it is pretrained and runs at a
50× lower encoder learning rate, so it barely moves. Gradient conflict, the
explanation we and the instructor both assumed, was not applicable — the two
gradients never coexisted.

On three seeds, the seven-arm experiment that followed confirmed the mechanism and, more
usefully, bounded the repairs. Swapping only the task order recovers +0.1036
macro ROC-AUC (Welch p = 0.014) and summing the two gradients into one step
recovers +0.1110 (p = 0.011) — neither touches the architecture. All three
techniques the instructor named then add nothing measurable on top of joint
stepping: PCGrad −0.0242 (p = 0.34), soft sharing +0.0104 (p = 0.67),
task-specific adapters −0.0118 (p = 0.62), every one inside the seed spread.

Gradient conflict turns out to be real *and* beside the point. The mean cosine
between the two task gradients is +0.0246 — near-orthogonal, marginally
aligned rather than opposed — yet on 39.0% of individual steps the two do
conflict. PCGrad projects exactly those steps and the result does not improve.
Per-step conflict exists; removing it is not what repairs the penalty.

The arms also have to be read on both axes or they mislead. Reordering restores
toxicity to 0.7569 but drops affinity to 0.5563 from 0.7094: it moves the damage
to the other task rather than removing it, which is what the mechanism predicts,
since whichever task runs last owns the shared encoder. Only joint stepping
holds both on three seeds (0.7643 and 0.6780). Had we judged on toxicity alone, we would have
reported reordering as the fix.

**Then five seeds overturned parts of it.** Everything in the last three
paragraphs was measured on three seeds. The formal rerun
(`results/ml_3080_five_seed/`: six groups, seeds 0–4, same GIN, batch 256,
validation-only weight selection) kept the mechanism and the large effects and
overturned the finer readings. Sequential default sharing costs toxicity 0.1044
against the single-task control (0.7666 ± 0.0214), worse in 5 of 5 seeds, and
joint stepping recovers 0.0819 of it — but still trails the control by 0.0225,
worse in 4 of 5 seeds, so "removes almost all of the penalty" (−0.0045 on three
seeds) does not hold. PCGrad against joint stepping is −0.0069 ± 0.0190 on
toxicity and −0.0045 ± 0.0231 on affinity: still no measurable gain, which is
the one repair conclusion that survived.

The sharper lesson is about seeds. At seed 0 alone, default sequential sharing
trails joint stepping on affinity by 0.0617 Pearson r and trails single-task
affinity by 0.1098, and PCGrad beats joint stepping by 0.0113. Over five seeds
default sharing is *ahead* of joint stepping by 0.0262 (4 of 5 seeds), level with
single-task affinity (+0.0013), and PCGrad is behind joint stepping by 0.0045.
A single-seed conclusion about architecture ranking was overturned by five
seeds, and we are keeping the earlier three-seed numbers in this document
precisely so that this is visible: seed-to-seed spread on affinity (SD
0.013–0.060) is larger than most of the differences we were ranking. We also
could not reproduce the weight-selection candidates' early-stopping
trajectories on same-seed retraining (e.g. 60 → 34 and 40 → 60 epochs) and did
not establish why, so these five-seed figures are not claimed to be
trajectory-reproducible. Every number in this paragraph is computed from the
csv files in that directory.

**Infrastructure failures that destroyed work.** A full disk killed one
multi-hour experiment outright and truncated another at 253 of 513 complexes.
The docking script now resumes from existing poses, with a settings stamp so
coordinates produced under different search parameters are discarded rather than
pooled.

---

## 4. What we learned

**Calibration and abstention are separate problems, and confidence solves
neither.** Isotonic regression cut expected calibration error from 0.0653 to
0.0252, so the probabilities became trustworthy *in aggregate*. It did nothing
for knowing which individual prediction is wrong. Abstaining on the molecules
whose predicted probability sat closest to 0.5 scored PR-AUC 0.2079 at 50%
coverage — worse than abstaining at random (0.3983). Distance to the training
set scored 0.4904. A well-calibrated model can still be confidently wrong on the
samples that matter.

**Build the evaluation before the model.** Phase 2 existed only to validate the
data foundation, and it is the reason the later results are interpretable. The
scaffold audit, the chemical-space overlap measurement, and the split-index
commitment all predate any model worth reporting.

**Distribution shift is not one axis.** Random → scaffold → cold-drug →
cold-target is not a single difficulty ladder. On cold-target the protein branch
actively hurts, which no amount of "more training data" addresses.

---

## 5. How the application reflects the findings

The interface was designed around §4's first point rather than around the
predictions. Applicability is a column beside the prediction, not a tooltip;
out-of-domain rows are struck through and sorted last under every sort order;
unparseable molecules keep their row with an error rather than vanishing, so a
user cannot read results against the wrong input. The affinity axis is anchored
to a measured KIBA distribution instead of auto-scaling to the batch, because a
batch stretched across the full plot width reads as a separation that is not
there. The axis draws its band from the **cold-drug test fold** — median
11.5000, interquartile range 11.2000–11.9000, 73.6% of values within ±0.6 of
the median over 12,126 pairs — because §5a moves the served model to that
fold, and the axis has to describe the same population the accuracy figures
were measured on. On the random pair split the corresponding figures are
11.2000–11.9539 and 74.7%; the band shifts by 0.05, but quoting the fold
matters more than the size of the shift.

---

## 5a. Why the frozen MLP is not the model the interface serves

Up to this point the affinity number quoted everywhere in this project came
from the frozen-embedding MLP, on the strength of its random-split score of
**0.8510 ± 0.0043** Pearson r over five seeds (`results/frozen_baseline.json`).
Building the interface forced a question the metric had hidden, and the answer
changed which model ships.

**The random split does not hold out molecules.** `kiba_random_seed0` divides
*pairs*, not drugs. Recomputed directly from the committed split: all 2030
distinct KIBA molecules appear in the training fold, and **1816 of 1816**
molecules in the test fold also appear in training, paired with other targets.
Not one test molecule is unseen. The 0.8510 is therefore a fair estimate of a
narrow thing — predicting an unmeasured pairing of a known molecule with a
known protein — and no estimate at all of the thing a screening interface
implies, which is scoring a molecule the model has never met.

**On a split that does hold out molecules, the MLP collapses and the plain
forest does not.** From `results/frozen_baseline.json`, over five seeds:

| split | frozen MLP | random forest |
| --- | --- | --- |
| random pairs | **0.8510 ± 0.0043** | 0.7841 |
| cold drug | **0.5820 ± 0.0483** | **0.7324 ± 0.0305** |
| cold target | 0.5001 ± 0.0532 | 0.5917 |

The ordering inverts. A published external reference lands in the same place
on the same benchmark — Otter reports 0.576 for KIBA/cold_drug
(`results/external_comparison.json`) — so 0.5820 is a normal score for this
architecture on this task, not a defect in our training. The MLP is simply the
worst of the three models available here at the only job the interface asks of
it.

**The protein representation is not what separates them.** `src/43_algorithm_search.py`
crosses four scikit-learn algorithms with two protein representations on the
cold-drug split, screening on the valid fold that `src/11_binding_baseline.py`
leaves unused. Seed 0, valid Pearson r:

| protein representation | ridge | random forest | extra trees | hist GBM |
| --- | --- | --- | --- | --- |
| AAC+DPC (420-d) | 0.2038 | 0.7279 | 0.7284 | 0.6568 |
| ESM-2 650M (1280-d) | 0.2518 | 0.7260 | **0.7342** | 0.6459 |

Swapping a 1280-dimensional protein language-model embedding for 420 features
of amino-acid composition moves the forest by 0.0019. The expensive
representation buys nothing here. What does move the result is the algorithm:
0.20 for a linear model, 0.65 for gradient boosting, 0.73 for either tree
ensemble. The MLP's weakness on unseen molecules is a property of the
architecture, not of its features.

**Gradient boosting was tried and lost.** It is the one model family this
project had never touched. Its scikit-learn defaults are unusable on this
matrix: `early_stopping='auto'` activates above 10,000 rows, carves an internal
validation split, casts it to float64, and the allocation failed outright on
the 3328-column matrix; it also stops early enough to underfit badly (valid r
0.5946). Given 300 iterations and 63 leaves it reaches 0.6568, still a clear
0.07 below either tree ensemble. Reported as measured.

**Extra trees beat the forest, and it is not noise.** Seed 0 cannot separate
candidates whose spread across seeds is 0.026, so the two tree ensembles were
rerun on all five seeds. Over the ten matched pairs (5 seeds × 2
representations) extra trees win **every one**: mean difference +0.0095,
paired t-test p < 0.0001, Wilcoxon p = 0.0020. Mean valid Pearson r is
0.7345 ± 0.0259 for extra trees against 0.7242 ± 0.0261 for the forest. The
two protein representations, by contrast, are indistinguishable: +0.0013,
p = 0.38.

**The choice is extra trees on the ESM-2 representation, confirmed once on the
test fold: Pearson r 0.7407 ± 0.0302, CI 0.8080 ± 0.0096, RMSE 0.5607 ± 0.0453
over five seeds.** Test is close to valid (0.7345), so nothing was overfitted
to the selection fold. ESM-2 is chosen over the cheaper composition features
not for accuracy — there is none to gain — but because the 229 ESM-2 vectors
are already committed and keyed by accession, whereas AAC/DPC needs the protein
sequences, which exist only in the 92 MB `kiba.tab` that is gitignored and
absent from a fresh clone.

**What this costs.** The interface's headline correlation drops from 0.8510 to
0.7407. That is the honest number for the question the interface actually
poses, and the 0.8510 remains correct for the question the benchmark poses.
Both are reported; neither is retired.

**The same search on the toxicity task found nothing, and the toxicity model is
therefore unchanged.** `src/44_tox_algorithm_search.py` applies the identical
protocol — screen on the valid fold of the scaffold split, PR-AUC averaged over
the twelve endpoints, because at ROC-AUC 0.7655 against PR-AUC 0.3968 the
ROC figure compresses exactly the differences being compared. Five seeds:

| algorithm | valid PR-AUC | valid ROC-AUC |
| --- | --- | --- |
| random forest, reproducing `src/04_baseline_rf.py` | 0.3968 ± 0.0185 | 0.7655 ± 0.0092 |
| extra trees | 0.3959 ± 0.0166 | 0.7599 ± 0.0107 |
| hist GBM (one seed) | 0.3330 | 0.7253 |

Extra trees and the forest are indistinguishable here: over sixty matched pairs
(12 endpoints × 5 seeds) the mean difference is −0.0009, extra trees win 35 of
60, paired t-test p = 0.72. The advantage extra trees hold on the affinity task
does not transfer. Gradient boosting again loses clearly, and this time with
`class_weight="balanced"` matching its competitors — an earlier run left it
unweighted, which on an endpoint carrying 23 positives in 566 rows would have
measured the weighting rather than the algorithm, so it was discarded and rerun.

No sklearn ensemble displaced the random-forest baseline, so no change was
made. Note the comparison is against that **baseline**, not against the shipped
`models/toxicity_gin.pt`: the GIN was not re-benchmarked on this valid fold,
because the question asked here was whether a cheap alternative beats the cheap
incumbent, and answering it did not require re-running the neural model. The
GIN's own figures remain the ones in `results/baseline_metrics.csv` and
`results/tox_reliability.json`, measured on the test folds. Reported because a
search that finds nothing is still a result.

---

## 6. What we promised and did not build

Stated plainly, because the proposal committed to each of these.

| promised | status | why |
| --- | --- | --- |
| Generative SMILES model for candidate molecules | **not built** | Abandoned deliberately. It is weakly coupled to the question the project actually answers (reliability under distribution shift), and evaluating generated molecules credibly needs a validation route we do not have. The time went to the application instead. |
| DiffDock vs Vina comparison | **harness built, not run** | The harness is complete and checked: `src/42_diffdock_compare.py` pairs DiffDock against Vina on exactly the complexes Vina scored, uses this project's symmetry-corrected in-place RMSD rather than DiffDock's own confidence score, and refuses to run without the container rather than substituting another method. **The blocker has changed, and the old one is gone.** It was disk: DiffDock cannot share this environment (it pins Python 3.9.18 / torch 1.13.1+cu117 against our 3.11.17 / 2.14.1+cu126), so it needs its official container, whose builder stage is a CUDA 11.7 devel base plus a full conda environment plus an openfold compile, and two attempts each consumed more than 20 GB of intermediate layers without finishing. That route was never necessary: DiffDock's authors publish a prebuilt image (`rbgcsail/diffdock`), which skips the builder entirely — 7.0 GB unpacked, pulled with 21 GB free. Finding that out is the correction; reporting "blocked on disk" for as long as we did was a failure to look for the published artefact. What blocks it now is the pinned environment itself, and that is recorded rather than recalled (`src/55_diffdock_probe.py` → `results/diffdock_probe.json`): inside the container `nvidia-smi` reports the RTX 3070 Ti on driver 610.88 and torch enumerates one device, but `torch.cuda.is_available()` is false and a single-element allocation raises *Error 500: named symbol not found* — the CUDA 11.7 runtime cannot initialise against a driver this new. Fixing that means replacing the torch DiffDock pins, at which point the comparison is no longer against DiffDock's published environment, so it stays reported as not run. |
| PoseBusters physical-validity checks | **done** | Integrated into `src/41_docking_scaleup.py` and run over all 513 complexes: 28 checks, reported separately from RMSD. 98.4% of top-ranked poses pass everything; 0.4% are within 2 Å yet fail a check — a pose roughly in the right place that a chemist would reject. |
| PDBbind as a large structural database | **partly** | The refined-set affinity table (5,311 complexes, pKd/pKi) is mirrored, inventoried and now **used**: `src/52_pdbbind_external.py` scores 5,026 of them as this project's only external affinity validation (§7, item 4). It is also its only binding data with a physical unit. The official structure archive requires registration, so coordinates for any docked subset come from RCSB. |
| FastAPI + Redis-RQ + PostgreSQL + React stack | **simplified** | FastAPI and React were built. The queue and database were dropped: inference takes 0.16 s for eleven molecules, so neither changes any answer the tool gives, and the course grades functionality rather than architecture. |
| Atom attribution in the 3D view | **2D only** | Per-atom attribution is computed and shown on the 2D depiction. The 3D panel shows the reference co-crystal, not a docked pose of the queried molecule, because docking takes tens of seconds per molecule and runs offline. The interface states this on screen. |

---

## 7. Future work

Ordered by expected value, not by effort. Items 1 to 4 were taken off this list
after the report was first written; what they found is recorded here rather than
left as a promise. Three of the four found no effect where one was expected; the
fourth found one, and it is unflattering.

1. ~~**Rebuild the toxicity results on the original Tox21 challenge data**~~
   — **done**, `src/49_tox21_original.py`. The identical pipeline on 🤗
   `ml-jku/tox21` with the release's own `CVfold` column scores macro ROC-AUC
   **0.7635 ± 0.0231** over 8,337 molecules. That is **0.0024** from our scaffold
   split (0.7611) and **0.0689** below our random split (0.8324): the challenge's
   own partitioning behaves like a scaffold split, so the scaffold number was the
   honest summary of this task all along and the random-split number flatters it.
   The affinity side reached the same conclusion independently via the cold-drug
   split, which is the strongest thing either result says — two different datasets,
   two different tasks, the same failure of random partitioning.
   Caveat that the number does not survive without: the release publishes train
   and validation only, so these are cross-validation means and **not** comparable
   with a published leaderboard figure. Full table in `RESULTS.md` §1.
2. ~~**A dual-OOD split** (cold-drug ∧ cold-target)~~ — **done**,
   `src/48_dual_ood_split.py` and `src/50_dual_ood_compare.py`. We expected the
   architecture ranking to reverse. **It does not reverse; it collapses.** Over
   five seeds the four surviving configurations span 0.0163 Pearson r while the
   seed-to-seed spread within a configuration is 0.0503 — three times larger.
   No pairwise comparison reaches significance (best p = 0.236), and the shipped
   `esm2 + extra_trees` is neither shown to be wrong nor beaten. Seed 0 alone
   *did* show the predicted reversal, with `hist_gbm` on top and the shipped
   configuration fifth of seven; four more seeds dissolved it. That is the
   clearest vindication in this project of its own rule that one seed cannot
   separate candidates whose spread is 0.03 — we nearly published the reversal.

   What the split does establish is how much harder the question is: averaged
   over the four configurations run on both, holding out the protein as well as
   the molecule costs **0.2024 Pearson r** (0.6926 → 0.4902), a 29% relative
   drop. The honest reading is that on the hardest realistic question — a new
   molecule against a protein with no measured data — every model we have is
   substantially worse than the headline figure suggests, and no choice of
   algorithm or protein representation recovers any of it. Full table in
   `RESULTS.md` §1.
3. ~~**Count-based fingerprints**~~ — **done**, `--drug-fp counts` and
   `src/50_dual_ood_compare.py`. Count-ECFP against binary Morgan bits on the
   shipped configuration and the shipped split: mean difference **−0.0009**
   Pearson r, 2/5 matched seeds, p = 0.4599. Indistinguishable. So the
   featurisation is **not** what separates the published benchmark from this
   work — which removes the most obvious explanation for our negative toxicity
   result and leaves that result standing. Third clean negative in this
   project; the mean difference happens to equal the −0.0009 the toxicity
   search returned, which is a coincidence of rounding, not a finding.

   **The CLAMP embedding is still untried**, and it was the half of this item
   with a published effect behind it. It needs a model download and an encoder
   this project does not have. Doing the cheap half and calling the item closed
   would be the wrong summary, so it stays open below.
4. ~~**External affinity validation on PDBbind**~~ — **done**,
   `src/52_pdbbind_external.py`. Every other affinity number in this project
   comes from KIBA or DAVIS, which report the same kind of aggregated
   bioactivity over overlapping kinase panels. PDBbind's refined set is a
   different curator, a different protocol, and this project's first physical
   unit (pKd/pKi, 2.00–11.92). Of 5,311 complexes, 285 fall outside the
   training standardiser and property filter — metal-containing ligands,
   peptides and fragments the pipeline excludes by construction — leaving
   **5,026 scored**, of which **5,014** share neither a molecule nor a protein
   sequence with the training fold. Only 11 complexes share a molecule and 1
   shares a protein, so this is very nearly a clean external set by accident of
   what KIBA covers.

   **Only the ordering can be compared, and only within one target.** The model
   predicts a KIBA score and the labels are pKd/pKi; an error in KIBA units
   against a pKd label would be meaningless, so it is not computed. Pooling
   ligands across proteins would mostly measure which protein is easy to bind,
   which is not a question a screening tool is asked.

   **Result: per-target Spearman 0.1572 mean (0.1824 median) over the 124
   external targets with ≥5 ligands, against 0.5167 for the identical statistic
   on the model's own held-out KIBA fold (192 targets).** The share of targets
   ordered in the right direction at all falls from **98% to 62%** — on more
   than a third of external targets the model ranks the ligands *backwards*.
   Restricting to the 123 fully disjoint targets changes nothing (0.1634).

   The honest reading: a weak signal survives the change of curator and little
   else does. This is the strongest statement this project can make about
   whether its affinity model generalises, and it is a negative one. It also
   bounds where the next effort belongs — a frozen per-sequence ESM-2 mean
   concatenated to a fingerprint ranks ligands within an unseen target barely
   above chance once the curator changes, and nothing in the algorithm search
   closed that gap, so the next step is a representation of the binding *site*
   rather than of the whole chain. Not another estimator.

   It remains **external** validation, not **prospective** validation:
   PDBbind's measurements predate the model, so nothing here was predicted
   before its label existed. The last item is still open and still unreachable
   without a laboratory.
5. **A STORM-style ensemble for affinity** (arXiv 2611.23777): many small
   fusions of diverse protein and molecule representations, reported to match
   Boltz-2 at a fraction of the cost. It is the same architectural family as our
   winning frozen-embedding model and reuses the features we already cache.
6. **Prospective validation.** Nothing here was tested on a molecule whose label
   was unknown at prediction time. Unlike the five items above, this one is not
   a matter of effort: it needs a laboratory to measure a molecule after the
   prediction is made, which this project does not have. The PDBbind result
   above is the closest reachable substitute and is explicitly not a
   replacement. Until a wet measurement follows a prediction, every number here
   describes retrospective behaviour on curated benchmarks.

---

## 8. A note on the supply chain

`requirements.txt` pins `fair-esm==2.0.0`, whose upstream repository is now
archived (last commit 2024-02-07) and redirects to `Biohub/esm-archive`. This
does not affect anyone cloning the repository — the 229 embeddings are committed
— but regenerating them depends on an archived library and a third-party CDN.
Migrating the embedding step to `transformers`, which is already pinned, would
remove that dependency.
