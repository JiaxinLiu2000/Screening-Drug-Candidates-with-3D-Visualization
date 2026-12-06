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

> The fourth number is the one the demo answers: of those fifty, how many does
> the tool actually stand behind?

## Slide 4 · Related work

> So who has done better on this? Two papers gave us the yardstick. DeepDTA and
> GraphDTA both report concordance index on KIBA, so we recomputed that metric
> on our own folds: our tuned random forest reaches 0.842, above the classical
> baselines and below both neural papers. We did not reach the state of the art
> and we do not claim to.

> The second, Otter-Knowledge, pairs a frozen protein language model with a
> fingerprint and reports Pearson 0.852. We measured 0.851, so it reproduces.

## Slide 5 · Data

> Before any of that, the data. Five sources, one pipeline, one pattern. Each
> row is the same standardiser, the same fingerprint, the same forest; only the
> data changes. The easy column is a random split, the hard column holds
> something back, and the gap is negative in every row.

## Slide 6 · Processing

> Those rows arrive as text, not as molecules, so every one takes these five
> steps.
> Eight strings out of seven thousand are not chemistry at all, two hundred and
> forty-three compounds appear twice under different names, and fourteen hundred
> fall outside the size and element range we model.

> That last filter matters later. The forest confidently predicts ninety-four
> percent mitochondrial toxicity for cyclohexanol, a molecule this filter
> removed from training. The model has no idea it is extrapolating. Something
> else has to know.

## Slide 7 · Split design

> The split is what settles what a score means. This is the single most useful
> analysis we ran. One dataset, one model, five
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

> Capacity was the obvious suspect, so we varied the training size. With two
> hundred and forty-six training molecules the graph network was
> slightly ahead. With the full training set the forest was slightly ahead.
> Across the sizes we tested we did not see a consistent winner.

## Slide 10 · The ranking changed on new molecules

> Size was not what decided it; the split was. On random pairs the neural model
> came out ahead. On new molecules its correlation dropped to point five eight,
> below the tuned forest. That is closer to how people use the app, so we chose
> on validation splits that held out whole molecules.

## Slide 11 · Shuffled embeddings — hidden, restore only if ahead of schedule

> If the protein side carries so little, ask what else the model knows. We gave
> every protein another protein's embedding. On random pairs the score
> fell by about five hundredths, which suggests the model could still recognise
> familiar proteins after we shuffled what each vector stood for.

## Slide 12 · Which molecules each rule discards

> The other half is knowing when not to answer. We kept half the test set.
> Filtering by model confidence kept twenty-four
> percent of the active labels. Random selection kept forty-eight. Keeping the
> molecules most similar to the training set did best here, at fifty-four
> percent.

## Slide 13 · Poses

> The 3D half is docking. Fifteen of twenty predicted poses landed within two
> ångströms of the crystal
> pose. Only five passed both that distance check and the physical-validity
> checks.

## Slide 14 · Demo — switch to the browser

*Say these while clicking. Keep moving; the screen is the evidence.*

| Time | Screen | Say |
| --- | --- | --- |
| 0–12 s | The launch screen: target picker, **How to read a row**, the example list | "All of that sits behind it. Target first: 229 proteins, 222 measured pairs for EGFR. The panel on the right is the key to a row — the bar is the measured range with the prediction on it, hatching means out of domain and the score stays hidden, and the two chips are the toxicity side and the binding side. Fifty molecules: 24 EGFR or HER2 drugs, 16 other kinase drugs, 10 controls. Select all fifty, screen." |
| 12–26 s | The verdict, the applicability map, the threshold slider, the table | "Six of fifty are trusted by both models; 34 fail the toxicity domain and 24 the binding one. The map is every molecule on its similarity to the two training sets, the threshold is 0.40, and the slider re-judges all fifty live. The table is those six, with binding on the measured scale and the worst toxicity endpoint beside it." |
| 26–40 s | Open rank 2 (M01), then the **Pocket** tab | "Both sides clear the threshold, 0.41 and 0.68, and binding is 13.57. Under the Pocket tab, the predicted pose: dashed lines to Met793, Thr790 and Lys745. Geometric contacts on the coordinates as drawn — only as right as the pose." |

*Do not press **Predict binding pose**. That starts a live DiffDock job, about
ten minutes on CPU. If anything is slow, stop clicking and talk.*

*If asked about the six: that is the default threshold of 0.4 with EGFR as the
target. Twenty-one at 0.3, two at 0.5. It is a property of the gate, not of the
molecules.*

## Slide 15 · What changed in the tool

> Back to the four things we expected. The split changed which model we chose.
> The filtering experiment changed what we show next to every prediction.

## Slide 16 · Close

> Thank you.

*Do not read the AI statement aloud; it is on the slide for the record. Hold the
slide a moment, then stop recording.*

---

## Timing

| Slide | Words | At 145 wpm |
| --- | ---: | ---: |
| Slide 2 | 74 | 0:31 |
| Slide 3 | 63 | 0:26 |
| Slide 4 | 83 | 0:34 |
| Slide 5 | 49 | 0:20 |
| Slide 6 | 83 | 0:34 |
| Slide 7 | 77 | 0:32 |
| Slide 8 | 46 | 0:19 |
| Slide 9 (hidden) | 46 | 0:19 |
| Slide 10 | 52 | 0:22 |
| Slide 11 (hidden) | 47 | 0:19 |
| Slide 12 | 45 | 0:19 |
| Slide 13 | 29 | 0:12 |
| Slide 14 | 191 | 1:19 |
| Slide 15 | 25 | 0:10 |
| Slide 16 | 2 | 0:01 |
| **Total, hidden slides excluded** | **819** | **5:39** |

Durations are measured from this script at 145 words per minute and do not
include slide transitions, the switch to the browser, or the pause the app takes
to return results. The demo is the longest section on purpose; slides 9 and 11
are hidden and slide 5's Tox21 control was cut to pay for it. Record the first
half, measure it, then decide: restore 9 and 11 only if slides 2 to 7 came in
under 2:40. If the recording runs long, cut the second paragraph of slide 6
first, since the slide already shows those numbers.
