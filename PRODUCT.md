# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React 19 + TypeScript + Vite (existing, confirmed). Backend is FastAPI over the
committed models. 3D rendering stays on **3Dmol.js** (user decision,
2026-12-02; the earlier plan to move to Mol* is withdrawn). Only the two local
EGFR structures (`1M17`, `4HJO`) exist; there is no RCSB fetch in the backend.

The frontend is being redesigned (user decision, 2026-12-02): the incumbent
"orbit" look (ring chart as the base of 投入 and 结果) and the current page split
are evidence, not authority. Product truth, content, function and the
constraints below carry over; page structure may be regrouped.

## Users

**Primary: a course grader and a non-expert audience**, meeting the project for
the first time through a five-minute recorded walkthrough or a link. They know
neither drug discovery nor machine learning. Their job is to understand, in a few
minutes, what the tool does, whether it works, and whether its claims are
trustworthy. They will not read documentation and will not be guided by a
presenter when they open the link themselves.

This is a deliberate narrowing. A computational chemist is a plausible secondary
user, but designing for both at once was offered and declined: where the two
conflict, the non-expert wins.

## Product Purpose

Score candidate molecules on two axes at once — how strongly each is predicted to
bind a chosen protein, and how likely it is to be flagged on twelve laboratory
toxicity assays — and rank them on both. Conventional screening filters on
binding alone, so a molecule that binds well but is toxic survives to a much
more expensive stage.

Success is that a first-time visitor, without instruction, submits molecules,
reads the ranking, and understands which predictions the tool refuses to stand
behind.

## Positioning

The mechanism a neighbouring tool could not truthfully copy is not the
prediction; it is the refusal. This project measured that **the models cannot
detect their own failures**: abstaining on the half of molecules the classifier
is least certain about scores PR-AUC 0.2079, *worse* than abstaining at random
(0.3983), while abstaining on the half furthest from the training set scores
0.4904 (`results/abstention.json`).

Consequently distance-to-training-set is a first-class output, equal in rank to
the prediction itself, and the interface is built so that an out-of-domain row
cannot be read as an ordinary one. Any design that demotes it to a tooltip,
a badge, or a footnote has failed this product's central claim.

## Operating Context

- Opened in a browser, usually once, often while being screen-recorded. Desktop
  and laptop (1280–1920) are the main case; the layout must also work on a
  phone (390), an iPad (768 / 1024), and an ultrawide monitor (2560–3440)
  without dead bands or stretched tables (user requirement, 2026-12-02).
- The molecules normally come from the backend: one click draws a batch of 50
  held-out molecules for the chosen protein (EGFR by default) plus 3 fixed
  out-of-domain controls. Pasting own SMILES (or loading the generated
  candidates) is an optional, secondary path.
- Both services run locally (`127.0.0.1:18731` API, `:18732` interface). There is
  no deployment, no account, and no persistence between sessions beyond
  preferences (localStorage) and a per-tab list of past batches (sessionStorage).
- First request after start costs ~15 s: models load and isotonic calibration is
  fitted. Subsequent batches are ~0.2 s for eleven molecules. Docking one
  molecule into the EGFR pocket with Vina takes ~47 s; it must never block the
  ranking from appearing.

## Capabilities and Constraints

**Confirmed capabilities**

- Toxicity across 12 Tox21 endpoints, isotonic-calibrated when the raw Tox21
  table is present locally; raw scores otherwise, with the interface saying which.
- Binding affinity against any of **229 proteins** that have a committed ESM-2
  embedding.
- Applicability per molecule: nearest-neighbour Tanimoto to the training fold,
  with a user-adjustable threshold.
- RDKit descriptors (QED, molecular weight, cLogP, TPSA, ring counts), computed
  rather than predicted, and marked as such.
- Per-atom attribution on the toxicity model, and a 2D depiction rendered
  server-side as SVG so attribution aligns with atoms.
- Batches up to 2000 molecules; a larger batch is refused, never truncated.
- Docking one molecule into the EGFR pocket (Vina, ~47 s) and, for EGFR only,
  a DiffDock pose (~10 min, when the host supports it); archived poses are
  served when they exist.
- A static 「证据」 page: nine measurements read at build time from `results/`
  and `models/`, each answering "what did we measure, what did it show".

**Hard constraints that shape the design**

- **Affinity is a KIBA score, not pKd.** The axis is anchored to a measured
  distribution rather than auto-scaled to a submitted batch, because
  auto-scaling turns noise-level differences into apparent separation. Which
  distribution depends on which fold the served model was measured on, so both
  are recorded:

  | population | n pairs | median | IQR | within ±0.6 |
  | --- | --- | --- | --- | --- |
  | `kiba_cold_drug_seed0` test — **the axis draws from this** | 12,126 | 11.5000 | 11.2000–11.9000 | **73.6%** |
  | `kiba_random_seed0` test | 11,720 | 11.5000 | 11.2000–11.9539 | 74.7% |
  | all pairs | 117,193 | 11.5559 | 11.2000–11.9500 | 74.4% |

  The cold-drug row is the reference because that is the fold the served
  affinity model is trained and scored on (see the model note below). The axis
  and the reported accuracy have to describe the same population; drawing one
  from a fold the other was not measured on is the mistake this table exists to
  prevent.
- **The served affinity model is extra trees on the cold-drug split**
  (`affinity_extra_trees_cold`, test Pearson r 0.7073 per `models/registry.json`), measured on molecules the
  model has never seen. The random-split `affinity_frozen_mlp` (r 0.8510) stays
  reported but is not served; the two numbers answer different questions.
- **Trust is two independent checks per row:** distance to the toxicity
  training set and distance to the affinity training set (nearest-neighbour
  Tanimoto, threshold 0.4 by default). A row is trustworthy only when both pass;
  the interface must say which side failed. In the reference batch (EGFR, seed
  0) only 3 of 53 rows pass both, so "most rows are untrusted" is the normal
  state the design must read well in, not an edge case.
- **Only EGFR (P00533) has local 3D structures** (`1M17`, `4HJO`). For the
  other 228 proteins the interface shows binding scores without a pocket view
  and says so as a neutral fact, never as an error.
- Row order of a response always matches request order, and a molecule that
  fails to parse keeps its row carrying an error. Dropping failures and
  returning a shorter list lets a user read results against the wrong molecule.
- Jobs are held in memory and lost on restart; the API says so rather than
  reporting the job as never having existed.
- A missing or corrupt model artefact must surface as HTTP 503 with the command
  that fixes it, never a bare 500.

**Undecided**

- Whether a "professional mode" with higher information density is ever added.
  Offered during this interview and declined for now.

**Decided 2026-12-03 (user):** the redesign takes the 「天气预报」 (forecast)
direction from `docs/frontend/proposals/`, with the `chalk` light palette and
the `nightshift` dark palette. The other directions and palettes stay in that
folder as the record of what was considered.

## Brand Commitments

The product name is **Orbit** (星轨); there is no logo beyond the wordmark and
its mark.

**Language (user decision, 2026-12-03):** the interface is in professional
English by default; a button at the far right of the top bar switches the
whole interface to Chinese and the choice is remembered. Every visible string
exists in both languages. English is US spelling, sentence case, plain and
scientific — written for a first-time, non-expert reader, never colloquial.
The shared terminology is the glossary in `app/frontend/src/i18n/common.ts`.

## Evidence on Hand

Everything the interface can claim is already measured and committed. Nothing
may be invented to fill a layout.

| Claim | Artefact |
| --- | --- |
| Scaffold-split penalty 0.0713, 95% CI [0.0413, 0.1013] | `results/tox_reliability.json` |
| Abstention: 0.2079 / 0.2024 / 0.3983 / 0.4904 | `results/abstention.json` |
| Calibration ECE 0.0653 → 0.0252 | `results/tox_calibration.csv` |
| Affinity 0.8510 ± 0.0043 (5 seeds) | `results/frozen_baseline.json` |
| Serving path reproduces training exactly (0.8487) | `models/registry.json` |
| Docking 52.8% top-pose over 447 complexes | `results/docking_scaleup.json` |
| Multi-task penalty was an ordering artefact | `results/multitask_fix.json` |
| 70 integrity checks pass | `results/data_audit.json` |
| Nine evidence measurements (chemical space, splits, learning curves, abstention, calibration, modality ablation, five seeds, PDBbind external, CLAMP) | `dist/evidence.json`, built by `app/frontend/evidence-plugin.ts` |
| A real batch snapshot for design work (EGFR, 53 rows, two molecule details) | `docs/frontend/proposals/data/` |

There are **no** users, testimonials, benchmarks against competitors on equal
footing, pricing, or deployment history. None may be fabricated.

## Product Principles

1. **An untrustworthy prediction must look untrustworthy.** Applicability ranks
   with the prediction, never below it. This outranks visual tidiness.
2. **Show the distribution, not just the value.** A number without the spread it
   came from misleads, as the KIBA axis demonstrated.
3. **Distinguish computed from predicted.** Descriptors are exact; scores are
   not. The interface must never let them read alike.
4. **Never lose a row.** Order is preserved and failures stay visible in place.
5. **Say the smallest true thing.** Explain in the fewest words, to someone
   meeting the field for the first time; prefer an icon with a hover detail over
   a paragraph, and never pad a layout with prose.
6. **Fewest actions, answer first.** The ranking and the trust verdict appear
   after one click, without waiting for docking; every deeper look (one
   molecule, why it is untrusted, the evidence behind the threshold) is one
   action from where the reader already is, never a trip back through the steps.

## Use Cases

Ordered by how often the primary user does them. "Actions" counts clicks or
key presses from the stated starting point; the redesign must meet these.

| # | Who / when | Job | Must see | Actions |
| --- | --- | --- | --- | --- |
| U1 | Grader, first open | "What does this do?" | What goes in (a protein, molecules the tool draws), what comes out (a ranking on two axes), one primary action | 0 to understand, 1 to start |
| U2 | Grader, after the run | "Which molecules come out on top, and which can't be trusted?" | The ranking and the trust verdict together, the count trusted vs not, which side (toxicity / binding) failed | 0 after U1 |
| U3 | Grader, curious | "Why is this one not trusted?" | Distance to the training set vs the 0.4 threshold, in one plain sentence, for both sides | 1 from the ranking |
| U4 | Grader, curious | "What does this molecule look like and where does it bind?" | 2D structure with attribution, 3D conformer, EGFR pocket with a pose; 12 toxicity endpoints | 1 from the ranking; stepping to the next molecule is 1 more |
| U5 | Sceptic | "Is the model any good? Where does 0.4 come from?" | Measured answers on the 「证据」 page, reached from the claim it backs | 1 from the claim |
| U6 | Grader | "Was the prediction right?" | Measured value revealed next to the prediction, on demand | 1 |
| U7 | Returning user | Another protein, or own molecules | Protein search; paste SMILES / generated candidates | 2–3 |
| U8 | Anyone | Export, earlier batches, how numbers are sourced, preferences | CSV, session history, 数从哪来, 怎么读, palette / dark mode | 1–2, out of the main path |

States every surface must design for: first boot (models cold, ~15 s), backend
down (with the command that fixes it), drawing / scoring in progress (with
cancel), docking in progress (ranking already readable), all-but-three
untrusted, a row that failed to parse, a protein with no structure, and an
empty history.

## Accessibility & Inclusion

- Colour is never the only carrier of meaning. The out-of-domain state must also
  be conveyed by shape, position (sorted last), and text, because it is the one
  signal a reader cannot afford to miss.
- Three semantic colours are reserved and may not be used decoratively anywhere:
  `danger` (backend error, parse failure), `warn` (out of domain / do not
  trust), `ok` (in domain, operation succeeded).
- Body text meets 4.5:1 contrast; focus states are visible for keyboard
  navigation; `prefers-reduced-motion` is honoured by every transition.
- Layouts are checked at 390, 768, 1024, 1440 and 2560 px, light and dark.
