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
`n_in_domain` in the response counts toxicity only (`service.py:255`), so the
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
| Isotonic calibration of toxicity scores | **no** — needs the raw Tox21 table |

Without the raw Tox21 table the API reports uncalibrated scores and says so in
`GET /api/models` and in the interface's status bar, rather than presenting raw
scores as if they were calibrated probabilities. Run
`python src/00_fetch_data.py` to download the data and enable calibration.

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | models loaded, reference sizes |
| GET | `/api/targets` | the 229 proteins with embeddings |
| GET | `/api/models` | registry, sha256 per model, calibration status |
| POST | `/api/screen` | submit a batch, returns `job_id` |
| GET | `/api/screen/{job_id}` | poll; `status` is `running`, `done` or `error` |
| GET | `/api/molecule?smiles=` | 2D SVG, 3D conformer, atom attribution, nearest neighbour |
| GET | `/api/structures` | co-crystal structures available for the 3D view |

Jobs are held in a dictionary and are lost when the server restarts; the 404
response says so instead of pretending the job never existed. Batches larger
than 2000 molecules are refused rather than truncated, so the caller keeps
track of which rows ran.

## Deliberate omissions

- **No queue, no database.** The design sketch had Redis-RQ and PostgreSQL.
  Neither earns its place here: inference is a few seconds for a few hundred
  molecules, and persistence would add operational surface without changing any
  answer the tool gives.
- **No live docking.** The 3D panel shows a reference co-crystal — receptor
  plus its own crystal ligand — not a docked pose of the queried molecule.
  Docking takes tens of seconds per molecule, so it runs offline through
  `src/41_docking_scaleup.py`. The panel says this on screen; implying the
  displayed pose belongs to the query would be the easiest way for it to
  mislead.
- **Plotly replaced by hand-written SVG.** The only interactions needed are
  hover and rectangle selection, and a dependency-free plot was worth more than
  a configurable one.

## Units

The affinity number is a **KIBA score** (median 11.50, interquartile range
11.20–11.95; 75% of measured values lie within ±0.6 of the median),
not a pKd and not a binding constant. The API labels it on every response and
the interface repeats the label on the axis, because a reader who assumes pKd
will be wrong by orders of magnitude.
