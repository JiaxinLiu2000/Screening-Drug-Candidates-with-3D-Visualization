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

So the interface sorts out-of-domain rows below the trusted ones under every sort
order, marks the failing side with a dashed hollow cell and a hatched bar, veils
the affected number until it is clicked, and says in the heading how many of the
batch carry a number worth reading. An interface that put this in a
tooltip would eventually present a confidently wrong answer as an ordinary one.

Toxicity and binding are judged separately, because they are different models
with different training sets: a molecule can resemble one and not the other.
`n_in_domain` in the response counts toxicity only (`service.screen()`), so the
interface derives its own tally rather than reusing it — see
`app/frontend/src/lib/trust.ts`. That tally is the figure the report quotes
(6 of the 50 demo molecules at threshold 0.4), and a number formed in the
browser traces to nothing, so `src/59_prebuild_demo_batch.py` records it in
`results/demo_batch.json` under `verdict` and `src/15_data_audit.py`
("Demo verdict") recomputes it from the rows and compares it with every written
copy: the report, the APA build and the defence script.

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

The interface has its own notes — the routes, the layout rules, the chunk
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
| GET | `/api/predicted-pose?smiles=&target_id=` | the archived co-crystal pose, else a prebuilt demo pose, else `null` |
| GET | `/api/predicted-pose/cached` | which molecules have a prebuilt pose on this host |
| GET | `/api/pose-jobs/availability` | whether this host can run DiffDock, and how long it would take |
| POST | `/api/pose-jobs` | dock one molecule into the prepared EGFR receptor |
| GET | `/api/pose-jobs/{job_id}` | poll a docking job |
| POST | `/api/interactions` | non-covalent contacts between a drawn ligand and the receptor around it |

`domain_threshold` travels with the molecule request because the results table
owns it: without it the detail page judged every molecule at 0.4 and could
contradict the row the reader clicked.

Jobs are held in a dictionary and are lost when the server restarts; the 404
response says so instead of pretending the job never existed. Batches larger
than 2000 molecules are refused rather than truncated, so the caller keeps
track of which rows ran.

## Docking: archived, prebuilt and live poses

Three different things are served, and the interface never merges them: each
pose says which of the three it is, in the panel and in the caption.

**Archived.** `GET /api/predicted-pose` returns a pose only when the InChIKey
*and* the target match an entry in `results/egfr_three_complex_archive/`. Its
RMSD and PoseBusters counts describe one specific set of coordinates, so the
endpoint hashes the SDF it is about to serve against the hash recorded beside
those numbers and returns 503 if they disagree. (That is not hypothetical:
`core.autocrlf` rewrote the file's line endings on checkout, which is why
`.gitattributes` now pins its bytes.)

**Prebuilt.** A demo cannot wait eight minutes per molecule, so
`src/57_prebuild_demo_poses.py` docks the demo set (see below) through the
same container and the same validation the live button uses, and writes the
poses to `results/demo_poses/` with one sha256 each. By default it docks the
24 EGFR inhibitors; `--all-groups` docks all 50, which is a demo decision and
not a scientific one — a control's rank-1 pose in EGFR is rendered with the
same confidence as gefitinib's, so say what it means out loud.
`GET /api/predicted-pose` answers from that cache when the archive has nothing,
marking the pose `source: "prebuilt"` and `rmsd_angstrom: null` — there is no
crystal structure of these complexes to measure against, and only the three
archived complexes have one. `POST /api/pose-jobs`, the "predict binding pose"
button, consults the same cache before it consults docker: a cached molecule
comes back as an already-finished job in milliseconds, so the button cannot
spend ten CPU-minutes re-deriving the pose the panel beside it is already
showing, and it works on a host with no docker at all. The manifest is re-read
when its mtime changes, so a prebuild run that finishes while the server is up
needs no restart.

**Prebuilt, the other one.** The pocket view's `POST /api/dock` is AutoDock
Vina, not DiffDock, and costs about 47 s of one core per (molecule, pocket)
pair — 95 s measured on this laptop. `src/58_prebuild_demo_vina.py` runs
`service.dock` itself for all 50 examples against every prepared pocket under
`receptors/` (1M17 and 4HJO: 100 pairs) and writes
`results/demo_vina_poses/` — one MOL block per pair plus a sha256.
`service.dock` consults that cache first and returns in milliseconds
(measured: 0.07 s end to end through the job endpoint) with
`source: "prebuilt"`; a miss runs Vina exactly as before and reports
`source: "job"`.

The cache is refused rather than adapted when it would change what a number
means: the manifest records the Vina version, exhaustiveness and seed, and a
mismatch with what this process would run makes the whole cache invisible. A
MOL block that no longer hashes to its manifest entry is ignored for the same
reason. Both are logged and fall through to a live dock, because unlike the
DiffDock cache nothing here is served *instead of* a result.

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

## What holds the ligand in the pocket

The pocket view draws dashed lines to the residues the ligand touches, from
`POST /api/interactions` (`app/backend/interactions.py`). Seven kinds are
reported: hydrogen bonds, polar contacts, hydrophobic contacts, π stacking,
π–cation, salt bridges and halogen bonds. Every one is a distance and, where
the criterion has one, an angle; the cutoffs are module constants so a reader
can check them against the literature. Computed per request rather than
cached — the slowest of the 49 prebuilt demo poses takes 59 ms, and a cache
would leave every live docking result without the layer.

**This is not evidence that the pose is right.** Applied to a wrong pose it
reports a tidy set of hydrogen bonds, which is why the caption states the
criteria instead of a conclusion, and says so again when the ligand on screen
is a prediction rather than a crystal ligand.

PLIP and ProLIF do this well and are not used: both pull a protonation stack
(OpenBabel, or PDBFixer with OpenMM) that nothing else here needs and that
does not install cleanly on the machine the demo runs on. The protein side is
handled with residue templates instead.

Hydrogens decide what may be called a hydrogen bond. The prepared receptors
carry heavy atoms only, so the backbone amide and the planar side-chain
nitrogens get their one determinate hydrogen built here, and the ligand's come
from RDKit on the pose's own coordinates. The hydroxyls of serine, threonine
and tyrosine and the lysine ammonium are free to rotate, so no angle about
them is honest: those are reported as `polar`, never as `hbond`, with a note
saying why. Histidine is reported under both tautomers because the crystal
does not say which one it is.

The known answer the tests pin: both archived co-crystals must reproduce the
quinazoline hinge hydrogen bond to the backbone amide (Met769 in 1M17 and
4HJO, Met793 in 3POZ). A cutoff change that loses it is a regression even if
the endpoint still answers 200.

## The demo set

The launch screen carries 50 ready-made molecules, so a demonstration does not
start with someone pasting SMILES. They are in
`data/processed/demo_examples.json`, built by `src/56_demo_examples.py`:
every structure is resolved from PubChem by name, re-canonicalised and
desalted by RDKit, and checked to have the connectivity PubChem reports for
that name. `python src/56_demo_examples.py --check` re-verifies the committed
file offline.

| Group | n | What it is for |
|---|---|---|
| `egfr` | 24 | marketed and clinical EGFR/HER2 inhibitors — the reference target, and the default scope of the DiffDock prebuild |
| `kinase` | 16 | inhibitors of other kinases: the same chemotype against the wrong target |
| `control` | 10 | marketed non-kinase drugs, the out-of-domain counter-examples |

Prebuilding the poses, the night before. DiffDock (`results/demo_poses/`):

```bash
python src/57_prebuild_demo_poses.py --list      # what would run, what is cached
python src/57_prebuild_demo_poses.py             # the 24 EGFR ones, resumable
python src/57_prebuild_demo_poses.py --all-groups  # all 50, for a demo that clicks anything
python src/57_prebuild_demo_poses.py --verify    # re-hash every cached pose
```

By default the run stops at the first molecule that produces no usable pose;
`--keep-going` docks the rest and lists every failure at the end, still exiting
non-zero.

A returned pose is accepted as "the molecule that was submitted" by InChIKey,
in two halves. A different first block — different connectivity — is always
refused. A different stereo block is refused only when the submitted SMILES
specified stereochemistry: a SMILES with no stereocentre denotes every
stereoisomer, and DiffDock must build a 3D conformer, which necessarily picks
one, so refusing that would reject every racemic drug in the set (ibuprofen,
warfarin, omeprazole).

One molecule of the 50 is refused and stays refused: **pyrotinib**. All ten
sampled poses come back with the acrylamide C=C twisted about 87° out of
plane, which is neither E nor Z, so the rank-1 SDF is a different
stereoisomer of a compound whose E geometry *is* specified
(`SADXACCFNXBCFY-IYNHSRRRSA-N` submitted, `SADXACCFNXBCFY-XMMPIXPASA-N`
returned). That is a bad sample, not a wrong molecule, and the error message
says which. Pyrotinib therefore has no prebuilt DiffDock pose; its Vina
pocket pose is unaffected, so the 3D pocket view still works for it.

Vina pocket poses (`results/demo_vina_poses/`), all 50 molecules × every
prepared pocket:

```bash
python src/58_prebuild_demo_vina.py --list       # the 100 pairs and their state
python src/58_prebuild_demo_vina.py              # dock what is missing, resumable
python src/58_prebuild_demo_vina.py --pdb 1M17   # one pocket only
python src/58_prebuild_demo_vina.py --verify     # re-hash every cached MOL block
```

Both skip what is already cached and hash-valid, rewrite the manifest after
every dock so an interrupted run keeps what it finished, and print the mean so
far with an estimate of the time left. DiffDock on the CPU backend is a
multi-hour run (about 8 minutes per molecule), on a GPU around half an hour;
the Vina pass is about 95 s per pair on this laptop, so roughly 2.5 hours for
all 100.

The panel marks a molecule as pose-ready only when
`/api/predicted-pose/cached` reports its InChIKey — never from the `dockable`
flag in the JSON, which is an intention rather than a file on disk. A clone
that has not prebuilt anything says so in one line and still works: clicking
such a molecule falls back to the live "predict binding pose" button.

The scores themselves are prebuilt too, so a demonstration does not open with
a cold start. Screening these 50 costs 1.6 s with the models in memory and
43.2 s on a server that has just booted (measured on this laptop; the
difference is loading the models). `src/59_prebuild_demo_batch.py` runs
`service.screen` and `main._merge`, the same two functions the live job calls,
and writes `results/demo_batch.json` (95 KB):

```bash
python src/59_prebuild_demo_batch.py            # build it, ~26 s
python src/59_prebuild_demo_batch.py --check    # read it back as the backend does
```

The launch screen fetches it once and, when everything in the box is in that
batch and the target matches, the primary button becomes "Open the N demo
results · instant" and a click renders the board with no job and no network
(measured in a browser: 451 ms for all 50, 476 ms for the 49 pose-ready ones).
Any molecule that is not in the batch — one pasted SMILES is enough — turns
the button back into "Screen N molecules" and runs the real job. A subset is
served by slicing the prebuilt rows and renumbering them
(`app/frontend/src/lib/demo.ts`), because a row describes only its own
molecule.

The batch carries the sha256 of `demo_examples.json` and of
`models/registry.json`, and `GET /api/demo-batch` re-checks both plus the row
schema on every read. Retrained weights or an edited demo set make it
invisible rather than wrong, and the interface falls back to the job it would
have run anyway. Rebuild it after either changes.

## Deliberate omissions

- **No queue, no database.** The design sketch had Redis-RQ and PostgreSQL.
  Neither earns its place here: inference is a few seconds for a few hundred
  molecules, and persistence would add operational surface without changing any
  answer the tool gives.
- **No batch docking in a run.** Docking is per molecule and on request, never
  part of a screening run: ten poses take about a minute on a GPU and eight
  minutes on a CPU, so docking a 50-molecule batch would turn a seconds-long
  screen into an afternoon. Batch docking exists only as the offline prebuild
  above, which an operator starts deliberately and waits out. The 3D panel
  keeps saying which of the things it is showing — a generated conformer, a
  reference co-crystal, or a docked pose, and for a docked pose whether it was
  archived, prebuilt or computed just now — because letting them blur is the
  easiest way for it to mislead.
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
