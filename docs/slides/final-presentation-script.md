# Presentation script

Deck: `docs/slides/final-presentation-en.pptx` (16 slides, Rhine Lab template).
Target **5:00**, hard limits 4:00–6:00. Word counts assume ~145 words per minute.

The Word copy handed in with the recording is `Final Presentation Script.docx`;
this file is the same script in the repository. Slides 9 and 11 are hidden in
the slide show and restored only if the first half comes in short.

Before recording:

1. Backend on `:18731`, frontend on `:18732`, one warm-up run already done. The
   first request after a cold start takes about fifteen seconds.
2. Browser open on the launch screen with EGFR selected and the **Example
   molecules** panel closed.
3. Slides 9 and 11 are hidden in the slide show. They are the learning curve and
   the embedding shuffle; restore them only if the recorded first half comes in
   under 2:40.
4. Slide 1 auto-advances after about six seconds. Start recording on slide 2.
5. Never read a slide aloud. Every line below adds something the slide does not
   say.

---

## Slide 2 · Title

> Finding a drug is a search problem with a brutal budget. About fourteen of
> every hundred candidates that reach a human trial are approved, and the
> industry spends roughly two and a half billion dollars for each one that
> survives. We built a tool that ranks molecules against a protein before any of
> that money is spent, and spends most of its effort on the harder question:
> when is the ranking not worth believing.

*Hold eye contact. Do not say "today I will talk about".*

## Slide 3 · Why screening

> Those two numbers set the economics. The third is the data we have: a hundred
> and seventeen thousand measured drug–protein pairs, two thousand molecules
> against two hundred and twenty-nine proteins. Only a quarter of that matrix
> has ever been measured in a laboratory.

> The fourth number is ours. When our tool scores fifty well-known drugs, it
> stands behind six of them. The other forty-four get a prediction with a
> warning attached.

## Slide 4 · Related work

> Two papers gave us the yardstick. DeepDTA and GraphDTA both report concordance
> index on KIBA, so we recomputed that metric on our own folds: our tuned random
> forest reaches 0.842, above the classical baselines and below both neural
> papers. We did not reach the state of the art and we do not claim to.

> The second is Otter-Knowledge. It freezes a protein language model, pairs it
> with a molecular fingerprint, and reports Pearson 0.852. We rebuilt that
> recipe and measured 0.851, so the paper reproduces.

## Slide 5 · Data

> Five sources, one pipeline, one pattern. Each row is the same standardiser,
> the same fingerprint, the same forest; only the data changes. The easy column
> is a random split, the hard column holds something back, and the gap is
> negative in every row.

> Row three is the control that convinced us. The original Tox21 challenge ships
> its own official folds. On those we score 0.764, two thousandths from our
> scaffold split and seven hundredths below our random one.

## Slide 6 · Processing

> A molecule arrives as a line of text, so every one takes these five steps.
> Eight strings out of seven thousand are not chemistry at all, two hundred and
> forty-three compounds appear twice under different names, and fourteen hundred
> fall outside the size and element range we model.

> That last filter matters later. The forest confidently predicts ninety-four
> percent mitochondrial toxicity for cyclohexanol, a molecule this filter
> removed from training. The model has no idea it is extrapolating. Something
> else has to know.

## Slide 7 · Split design

> This is the single most useful analysis we ran. One dataset, one model, five
> definitions of held out, and Pearson correlation moves from 0.82 to 0.49.

> The subtlety is in rows two and four. A held-out molecule is not a held-out
> chemotype: the median new drug still has a training neighbour at Tanimoto
> 0.67. Hold out whole scaffolds and that neighbour drops to 0.47, and the score
> follows.

## Slide 8 · The two models behind the demo

> One detail about that last chart: it combines several forest setups, and its
> last bar averages four of them. For the demo we use a random forest for
> toxicity and Extra Trees for binding. We chose Extra Trees on validation
> folds that held out whole molecules.

## Slide 9 · Learning curve — hidden, restore only if ahead of schedule

> With two hundred and forty-six training molecules the graph network was
> slightly ahead. With the full training set the forest was slightly ahead.
> Across the sizes we tested we did not see a consistent winner.

## Slide 10 · The ranking changed on new molecules

> On random pairs the neural model came out ahead. On new molecules its
> correlation dropped to point five eight, below the tuned forest. That is
> closer to how people would use the app, so we chose the model on validation
> splits that held out entire molecules.

## Slide 11 · Shuffled embeddings — hidden, restore only if ahead of schedule

> We gave every protein another protein's embedding. On random pairs the score
> fell by about five hundredths, which suggests the model could still recognise
> familiar proteins after we shuffled what each vector stood for.

## Slide 12 · Which molecules each rule discards

> We kept half the test set. Filtering by model confidence kept twenty-four
> percent of the active labels. Random selection kept forty-eight. Keeping the
> molecules most similar to the training set did best here, at fifty-four
> percent.

## Slide 13 · Poses

> Fifteen of twenty predicted poses landed within two ångströms of the crystal
> pose. Only five passed both that distance check and the physical-validity
> checks.

## Slide 14 · Demo — switch to the browser

*Say these while clicking. Keep moving; the screen is the evidence.*

| Time | Screen | Say |
| --- | --- | --- |
| 0–7 s | Click **Select all 50**, then **Screen 50 molecules** | "Target is EGFR, the lung-cancer receptor, and these are fifty known drugs." |
| 7–19 s | Point at the threshold, then the applicability map | "At the default threshold, six of the fifty are inside both models' domains. Each dot is one molecule; the axes are its similarity to each model's training set, and dragging the threshold re-judges every row live." |
| 19–32 s | Open a result, then the Pocket tab | "Here is gefitinib: a calibrated toxicity panel, and under the Pocket tab a predicted pose, docked in advance in the same container the live button uses." |

*Do not press **Predict binding pose**. That starts a live DiffDock job, about
ten minutes on CPU. If anything is slow, stop clicking and talk.*

*If asked about the six: that is the default threshold of 0.4 with EGFR as the
target. Twenty-one at 0.3, two at 0.5. It is a property of the gate, not of the
molecules.*

## Slide 15 · What changed in the tool

> The split changed which model we chose. The filtering experiment changed what
> we show next to every prediction.

## Slide 16 · Close

> Thank you.

*Do not read the AI statement aloud; it is on the slide for the record. Hold the
slide a moment, then stop recording.*

---

## Timing

| Slide | Words | At 145 wpm |
| --- | ---: | ---: |
| Slide 2 | 73 | 0:30 |
| Slide 3 | 72 | 0:30 |
| Slide 4 | 87 | 0:36 |
| Slide 5 | 80 | 0:33 |
| Slide 6 | 83 | 0:34 |
| Slide 7 | 72 | 0:30 |
| Slide 8 | 46 | 0:19 |
| Slide 9 (hidden) | 36 | 0:15 |
| Slide 10 | 46 | 0:19 |
| Slide 11 (hidden) | 38 | 0:16 |
| Slide 12 | 40 | 0:17 |
| Slide 13 | 26 | 0:11 |
| Slide 14 | 82 | 0:34 |
| Slide 15 | 19 | 0:08 |
| Slide 16 | 2 | 0:01 |
| **Total, hidden slides excluded** | **730** | **5:02** |

Durations are measured from this script at 145 words per minute and do not
include slide transitions, the switch to the browser, or the pause the app takes
to return results. Record the first half, measure it, then decide about slides 9
and 11: restore them only if slides 2 to 7 came in under 2:40. If the recording
runs long, cut the second paragraph of slides 3, 5 and 6 first, since the slide
already shows those numbers.
