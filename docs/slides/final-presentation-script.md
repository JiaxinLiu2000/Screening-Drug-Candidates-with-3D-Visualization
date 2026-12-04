# Presentation script

Deck: `docs/slides/final-presentation-en.pptx` (16 slides, Rhine Lab template).
Target length **5:00**, hard limits 4:00–6:00. Word counts assume ~145 words per minute.

Before recording:
1. Backend on `:18731`, frontend on `:18732`, one warm-up run already done (first request takes ~15 s).
2. Browser open on the launch screen, EGFR selected, **Example molecules** panel closed.
3. Slide 1 auto-advances after about six seconds. Start the recording on slide 2, not slide 1.
4. Never read a slide aloud. Every line below adds something the slide does not say.

---

## Slide 2 · Title (0:00–0:15)

> Finding a drug is a search problem with a brutal budget. About fourteen of every hundred
> candidates that reach a human trial are approved, and the industry spends roughly two and a
> half billion dollars for each one that survives. We built a tool that ranks molecules against a
> protein before any of that money is spent, and spends most of its effort on the harder question:
> when is the ranking not worth believing.

Hold eye contact here. Do not say "today I will talk about".

## Slide 3 · Why screening (0:15–0:50)

> Those two numbers set the economics. The third one is the data we have: a hundred and
> seventeen thousand measured drug–protein pairs, two thousand molecules against two hundred and
> twenty-nine proteins. Only a quarter of that matrix has ever been measured in a laboratory, and
> filling in the rest is exactly what a model is for.
>
> The fourth number is ours, and it is the honest one. When our own tool scores fifty well-known
> drugs, it stands behind six of them. The other forty-four get a prediction with a warning
> attached, and that warning is the part of this project we are most confident in.

## Slide 4 · Related work (0:50–1:20)

> Two papers gave us the yardstick. DeepDTA and GraphDTA both report concordance index on the
> KIBA benchmark, so we recomputed that same metric on our own folds: our tuned random forest
> reaches 0.842, which sits above the classical baselines and below both neural papers. We did not
> reach the state of the art and we do not claim to.
>
> The second is Otter-Knowledge. It freezes a protein language model, pairs it with a plain
> molecular fingerprint, and reports Pearson 0.852. We rebuilt that recipe and measured 0.851, so
> the paper reproduces. Then we asked a question it does not ask, and that became our third result.
>
> The third card is a repository we read and deliberately did not imitate. Its docking function
> falls back to a heuristic score when the real engine fails, and still labels the output
> `vina_score`. Every number our application shows names the method that produced it.

## Slide 5 · Data (1:20–1:45)

> Five sources, one pipeline, one pattern. Each row is the same standardiser, the same
> fingerprint, the same forest; only the data changes. The easy column is a random split, the hard
> column holds something back, and the gap is negative in every row.
>
> Row three is the control that convinced us. The original Tox21 challenge ships its own official
> folds. Run on those, we score 0.764, which is two thousandths from our scaffold split and seven
> hundredths below our random one. The hard number was the honest one all along.

## Slide 6 · Processing (1:45–2:05)

> A molecule arrives as a line of text, so every one of them takes these five steps. Eight strings
> out of seven thousand are not chemistry at all. Two hundred and forty-three compounds appear
> twice under different names and get merged by a majority vote over their labels. Fourteen hundred
> are outside the size and element range we are willing to model.
>
> That last filter matters later: the forest confidently predicts ninety-four percent
> mitochondrial toxicity for cyclohexanol, a molecule with seven heavy atoms that this filter
> removed from training. The model has no idea it is extrapolating. Something else has to know.

## Slide 7 · Split design (2:05–2:30)

> This is the single most useful analysis we ran. One dataset, one model, five definitions of
> "held out", and Pearson correlation moves from 0.82 to 0.49.
>
> The subtlety is in rows two and four. A held-out molecule is not a held-out chemotype: the
> median new drug still has a training neighbour at Tanimoto 0.67, because these benchmarks are
> dense series of analogues. Hold out whole scaffolds and that neighbour drops to 0.47 and the
> score follows. How hard a benchmark is, is a design decision, and it moved our results further
> than any architecture we tried.

## Slide 8 · Method (2:30–2:50)

> Four encoders, one prediction head. The head, the folds, the seeds and the loss are identical
> everywhere, so any difference between these rows is a difference in how the molecule is
> represented.
>
> The forest is the control, and we tuned it before we compared anything to it. The graph network
> learns its own features from the molecular graph. ChemBERTa reads molecules as text. The last one
> never trains the protein side at all. Row five is not an encoder: it is the calibration and the
> distance check that decide whether a number is allowed to be shown.

## Slide 9 · Result 1 (2:50–3:05)

> Comparing two models at one training-set size cannot tell you whether the loser simply ran out
> of data. So we shrank the training fold and kept validation and test fixed. The graph network
> leads by 0.024 at two hundred and forty-six molecules, and trails by 0.003 at five thousand. Both
> curves are still climbing, and the gap never leaves the seed-to-seed noise. A 1.2-million
> parameter network buys nothing over fingerprints at this scale.

## Slide 10 · Result 2 (3:05–3:25)

> One hyperparameter. The forest's default lets each tree split look at about forty-five of the two
> thousand fingerprint bits. Open that up and Pearson moves from 0.78 to 0.82, which is a bigger
> change than almost any architecture difference we measured, and the pretrained model's lead falls
> from 0.067 to 0.029.
>
> Look at the right-hand group. On a protein the model has never seen, the pretrained network is
> the worst of the three. A margin measured against an untuned baseline measures the tuning as much
> as the model.

## Slide 11 · Result 3 (3:25–3:45)

> Here is the question Otter-Knowledge does not ask. We gave every protein a different protein's
> embedding, one for one: biology destroyed, identity preserved. On the random split that costs
> almost nothing, so a six-hundred-and-fifty-million parameter encoder is mostly answering "which
> protein is this".
>
> On a protein never seen in training the same swap costs five times as much, so the biology is
> real, it is just invisible on the split the field reports most. And the orange bar on the right
> is the embarrassing one: deleting the protein input entirely beats keeping it.

## Slide 12 · Result 4 (3:45–4:05)

> We tested the two confidence signals any machine learning course would suggest, and both are
> worse than abstaining at random. Dropping the least certain half of the molecules takes
> precision-recall from 0.40 to 0.21 and throws away three quarters of the real positives.
>
> The reason is structural. Toxicity positives are three to eighteen percent of each endpoint, so
> the uncertain region is the positive region. Accuracy goes up, which is exactly why accuracy is
> the wrong thing to watch. What works is not an uncertainty at all but a distance: how similar is
> this molecule to anything we trained on. "Have I seen chemistry like this" is answerable when
> "how sure am I" is not, and that became a column in the product.

## Slide 13 · Result 5 (4:05–4:20)

> The 3D half. DiffDock searches the whole protein and puts its top pose within two ångströms of
> the crystal structure in three quarters of twenty EGFR complexes. Vina, given the pocket, gets
> forty-one percent, though a correct pose is among its nine in seventy-six: it finds the answer
> and mis-ranks it. And on PDBbind, a different curator with a different measurement, only sixty-two
> percent of targets are even ranked in the right direction. Redocking is the easiest docking task
> there is; treat all three as sanity checks.

## Slide 14 · Demo (4:20–5:30), switch to the browser

Live, on the fifty built-in molecules. Say these things while clicking:

1. **Launch.** "Target is EGFR, the lung-cancer receptor. Fifty molecules ready to go:
   twenty-four EGFR drugs, sixteen other kinase drugs, ten non-kinase controls like aspirin and
   caffeine that should be out of scope." Click *Select all 50*, then *Screen 50 molecules*.
2. **Verdict.** "Six of fifty trusted by both models. Thirty-four are outside the toxicity
   model's domain, twenty-four outside the binding model's."
3. **Applicability map.** "Each axis is similarity to that model's training set. Only the
   top-right box is trusted. Drag the threshold and the whole table re-judges live."
4. **A hatched row.** Point at it: "This molecule has a score. We refuse to show it until you
   click, because the distance test says we have no business predicting it."
5. **Molecule sheet (M01, gefitinib).** "Predicted binding 13.6, top toxicity endpoint
   oxidative stress at forty-seven percent, and that percentage is isotonic-calibrated, not a raw
   model score. The circled atoms are the ones whose masking changes the prediction most."
6. **Pocket tab.** "This is a DiffDock pose into the experimental EGFR structure, docked in
   advance in the same container the live button uses. The panel says it is a prediction, names the
   receptor, and reports the PoseBusters validity count. Twenty-two of twenty-two here."

If anything is slow, stop clicking and talk. Do **not** press *Predict binding pose*: that runs a
live DiffDock job, about ten minutes on CPU.

## Slide 15 · What we learned (5:30–5:50)

> Four things we expected going in, four things the data said. The useful results here are
> negative ones, and they only exist because every comparison had a control: a tuned baseline, a
> shuffled embedding, a random abstention, an external dataset.
>
> What we would tell anyone starting this: the split you choose moves your headline number by more
> than your architecture does, and a model that cannot say "I don't know" is not finished.

## Slide 16 · Close (5:50–6:00)

> Thank you.

Do not read the AI statement aloud; it is on the slide for the record.

---

## Timing discipline

| Section | Target | Cumulative |
|---|---|---|
| Title + why | 0:50 | 0:50 |
| Related work | 0:30 | 1:20 |
| Data + processing + splits | 1:10 | 2:30 |
| Method | 0:20 | 2:50 |
| Results 1–5 | 1:30 | 4:20 |
| Demo | 1:10 | 5:30 |
| Close | 0:30 | 6:00 |

If you are behind at slide 11, cut the orange-bar sentence on slide 11 and the PDBbind sentence on
slide 13; both are already on the slides. If you are ahead, add the cyclohexanol story on slide 6
and the Tox21-challenge control on slide 5, which are the two strongest pieces of evidence.
