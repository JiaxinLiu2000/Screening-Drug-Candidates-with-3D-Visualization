# Screening application

A two-process application: a FastAPI service that loads the committed models,
and a Vite/React interface that talks to it.

## What it does

Given a list of SMILES strings and a target protein, it returns for every
molecule:

- a predicted binding affinity against the chosen protein (KIBA score),
- twelve Tox21 endpoint probabilities, isotonic-calibrated when the raw Tox21
  labels are available locally,
- the nearest-neighbour Tanimoto similarity to the training set, and a verdict
  on whether the prediction should be trusted at all,
- RDKit descriptors, which are computed rather than predicted and are marked as
  such in the payload.

Molecules that fail to parse keep their row with `error` set. The row order of
the response always matches the order of the request, so a caller can line
results up against its own input.

## Why applicability is a first-class column

`results/abstention.json` records that the model's own confidence is useless as
a guide to when it is wrong: abstaining on the molecules whose predicted
probability is closest to 0.5 scored PR-AUC 0.2079, which is *worse* than
abstaining at random (0.3983). Abstaining on the molecules furthest from the
training set scored 0.4904, the best of the four signals tested.

So the interface sorts out-of-domain rows to the bottom under every sort order,
marks them with a dashed ring wherever they appear, and says in the heading how
many of the batch carry a number worth reading. An interface that put this in a
tooltip would eventually present a confidently wrong answer as an ordinary one.

Toxicity and binding are judged separately, because they are different models
with different training sets: a molecule can resemble one and not the other.
`n_in_domain` in the response counts toxicity only (`service.screen()`), so the
interface derives its own tally rather than reusing it — see
`app/frontend/src/lib/trust.ts`.

## Setup

The backend needs the committed models plus the one that is not committed: the
affinity model it serves is a 236 MB forest published as a release asset. From
the repository root:

```bash
python src/38_export_models.py        # writes models/ if it is not there yet
python src/47_fetch_affinity_model.py # the served affinity model, sha256-checked
python -m uvicorn app.backend.main:app --port 18731
```

Without the fetch the service starts and `/api/health` reports the affinity
model as missing, rather than quietly scoring with the other one — the two were
measured on different splits and are not interchangeable.

In a second terminal:

```bash
cd app/frontend
npm install
npm run dev                            # http://localhost:18732
```

**Port 18732 is not optional.** It is the only non-backend origin in
`allow_origins` (`app/backend/main.py:49`), so a frontend served anywhere else
is blocked by CORS. The symptom is the interface reporting "连不上打分服务"
while `curl` to the same API succeeds. `npm run preview` uses 18732 for the same
reason.

`VITE_API_BASE` overrides the API origin; it defaults to
`http://127.0.0.1:18731`. Only `http:` and `https:` are accepted, and anything
else falls back to the default.

The interface has its own notes — the six pages, the layout rules, the chunk
split and the accessibility surface — in
[`app/frontend/README.md`](frontend/README.md), and its security posture in
[`app/frontend/SECURITY.md`](frontend/SECURITY.md).

### What a fresh clone has and does not have

| Needed for | Shipped in the repository? |
|---|---|
| Toxicity, affinity and multi-task predictions | yes — `models/*.pt` |
| Protein embeddings for 229 targets | yes — `models/protein_embeddings.npz` |
| Applicability-domain reference | yes — `models/applicability_reference.npz` |
| 3D co-crystal structures | yes — `receptors/` |
| Isotonic calibration of toxicity scores | yes — `models/toxicity_calibration.json` |

The calibration curves are committed because fitting them needs the raw Tox21
label table, which is 92 MB of redistributed data this repository does not
ship: on a machine that has not run `python src/00_fetch_data.py`, refitting
produces nothing at all and the tool serves uncalibrated scores without the
operator doing anything wrong. The committed file is bound to a `toxicity_gin`
sha256 and is rejected if it does not match the served weights, so it cannot
outlive the model it calibrates. `GET /api/models` reports which source is in
use (`shipped`, `fitted` or `absent`), and the provenance page repeats it.

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | models loaded, reference sizes |
| GET | `/api/targets` | the 229 proteins with embeddings |
| GET | `/api/models` | registry, sha256 per model, calibration status |
| POST | `/api/screen` | submit a batch, returns `job_id` |
| GET | `/api/screen/{job_id}` | poll; `status` is `running`, `done` or `error` |
| GET | `/api/molecule?smiles=&domain_threshold=` | 2D SVG with the attributed atoms marked, 3D conformer, atom attribution, nearest neighbour |
| GET | `/api/structures` | co-crystal structures available for the 3D view |
| GET | `/api/generated-candidates` | the frozen batch sampled from the fine-tuned character GRU |
| GET | `/api/predicted-pose?smiles=&target_id=` | the archived docked pose for that exact pair, or `null` |
| GET | `/api/pose-jobs/availability` | whether this host can run DiffDock, and how long it would take |
| POST | `/api/pose-jobs` | dock one molecule into the prepared EGFR receptor |
| GET | `/api/pose-jobs/{job_id}` | poll a docking job |

`domain_threshold` travels with the molecule request because the results table
owns it: without it the detail page judged every molecule at 0.4 and could
contradict the row the reader clicked.

Jobs are held in a dictionary and are lost when the server restarts; the 404
response says so instead of pretending the job never existed. Batches larger
than 2000 molecules are refused rather than truncated, so the caller keeps
track of which rows ran.

## Docking: archived poses and live jobs

Two different things are served, and the interface never merges them.

**Archived.** `GET /api/predicted-pose` returns a pose only when the InChIKey
*and* the target match an entry in `results/egfr_three_complex_archive/`. Its
RMSD and PoseBusters counts describe one specific set of coordinates, so the
endpoint hashes the SDF it is about to serve against the hash recorded beside
those numbers and returns 503 if they disagree. (That is not hypothetical:
`core.autocrlf` rewrote the file's line endings on checkout, which is why
`.gitattributes` now pins its bytes.)

**Live.** `POST /api/pose-jobs` runs the published DiffDock container, pinned
by digest to the same image the archive used. It is enabled automatically when
`docker` is on PATH and that image is present; `SCREENING_DOCKER` overrides the
binary path. Pull it once with:

```bash
docker pull rbgcsail/diffdock@sha256:1b7bb3adb332fdc9648a0ec53dec2f790cfbb816d7478d2bd93f1cdea3b269f0
```

A GPU is used only when the host really has one: Docker Desktop registers an
`nvidia` runtime on machines with no NVIDIA hardware at all, so the service
also queries the driver before promising a GPU run. Measured on this project's
machines, 10 poses per complex:

| Backend | Time | Note |
|---|---|---|
| `docker-cuda` (RTX 3080) | 65 s | `results/egfr_three_complex_archive/evidence_manifest.json` |
| `docker-cpu` (Ryzen AI 9 365, 10 cores) | 485 s | plus a one-time 2.5 GB ESM-2 download on the first run |

`/api/pose-jobs/availability` reports which backend applies and that
expectation, because a button that does not say whether it will take one
minute or ten reads as a frozen page. One job runs at a time — a second
concurrent container would not finish sooner, it would make both slower — and
`SCREENING_DIFFDOCK_TIMEOUT` (default 3600 s) bounds a run. Weights are cached
in `.cache/diffdock/`, overridable with `SCREENING_DIFFDOCK_CACHE`.

Every returned pose is checked before it is shown: the rank-1 SDF must be the
compound that was requested (by InChIKey, not string equality) and PoseBusters
must return a verdict for it. A pose that fails either check is reported as an
error, never drawn.

**The iGPU and the NPU cannot run this.** DiffDock pins `torch 1.13.1+cu117`
and compiled geometric extensions; AMD's ROCm Windows preview supports this
laptop's gfx1150 only through PyTorch 2.9.1, and the XDNA NPU reaches models
through ONNX, which this diffusion model has no export for. CPU is the local
path, and it works — the 485 s figure above is from this laptop.

## Deliberate omissions

- **No queue, no database.** The design sketch had Redis-RQ and PostgreSQL.
  Neither earns its place here: inference is a few seconds for a few hundred
  molecules, and persistence would add operational surface without changing any
  answer the tool gives.
- **No batch docking.** Docking is per molecule and on request, never part of
  a screening run: ten poses take about a minute on a GPU and eight minutes on
  a CPU, so docking a 50-molecule batch would turn a seconds-long screen into
  an afternoon. The 3D panel keeps saying which of the three things it is
  showing — a generated conformer, a reference co-crystal, or a docked pose —
  because letting them blur is the easiest way for it to mislead.
- **Plotly replaced by hand-written SVG.** The only interactions needed are
  hover and rectangle selection, and a dependency-free plot was worth more than
  a configurable one.

## Units

The affinity number is a **KIBA score** (median 11.5000, interquartile range
11.2000–11.9000; 73.6% of measured values lie within ±0.6 of the median),
not a pKd and not a binding constant. Those figures are the
`kiba_cold_drug_seed0` test fold, because that is the fold the served model
was fitted and scored on — the random split's band describes a population it
was never measured against. `service.screen()` composes the same sentence into
`affinity_unit` on every response and the interface repeats it on the axis,
because a reader who assumes pKd will be wrong by orders of magnitude.
