# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React 19 + TypeScript + Vite (existing, confirmed). Backend is FastAPI over the
committed models. 3D rendering moves to Mol* (`molstar/molstar`, MIT) by user
decision; the current 3Dmol.js integration is replaced. Protein coordinates are
fetched on demand from RCSB through a new backend endpoint with a local cache —
also a user decision, taken knowing the trade (network dependency, incomplete
coverage) against the alternative of shipping 3D for exactly one target.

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

- Opened in a desktop browser, usually once, often while being screen-recorded.
- Input arrives pasted as a list of SMILES strings or uploaded as CSV; the user
  rarely types one molecule at a time.
- Both services run locally (`127.0.0.1:18731` API, `:18732` interface). There is
  no deployment, no account, and no persistence between sessions.
- First request after start costs ~15 s: models load and isotonic calibration is
  fitted. Subsequent batches are ~0.2 s for eleven molecules.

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
- **The served affinity model is being changed.** It moves from
  `affinity_frozen_mlp` (random pair split, Pearson r 0.8510) to extra trees on
  the cold-drug split (r 0.7407), because only the latter is measured on
  molecules the model has never seen. Both figures stay reported; they answer
  different questions. Until the new artefact is exported, the running backend
  still serves the random-split model, so a number read off the live API may
  not match the axis above.
- **Only 1 of the 229 targets has a local 3D structure** (EGFR, P00533). The
  rest must be fetched from RCSB, and not every UniProt accession has an
  experimental structure. The interface must show the difference between
  "loading", "no structure exists", and "network unavailable" rather than
  collapsing them into one empty state.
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

## Brand Commitments

None pre-existing. The product has no logo, wordmark, or prior visual identity;
a favicon and an error-page template are to be created. Voice is set below.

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

## Accessibility & Inclusion

- Colour is never the only carrier of meaning. The out-of-domain state must also
  be conveyed by shape, position (sorted last), and text, because it is the one
  signal a reader cannot afford to miss.
- Three semantic colours are reserved and may not be used decoratively anywhere:
  `danger` (backend error, parse failure), `warn` (out of domain / do not
  trust), `ok` (in domain, operation succeeded).
- Body text meets 4.5:1 contrast; focus states are visible for keyboard
  navigation; `prefers-reduced-motion` is honoured by every transition.
- Layouts are checked at 1440, 1024 and 768 px.
