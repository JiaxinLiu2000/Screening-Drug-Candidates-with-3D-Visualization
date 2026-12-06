"""FastAPI surface for the screening tool.

Deliberately small: five endpoints, an in-process job store, no queue and no
database. The project's own result is that the interesting part of this tool is
which predictions it refuses to stand behind, not how many workers it can span,
so the complexity budget goes to the scoring contract instead of the plumbing.

Jobs exist because a batch of a few hundred molecules takes long enough that a
browser request would look frozen, not because the work is distributed. They
live in a dictionary and are lost on restart, which is stated in the response
rather than hidden.

    python run.py                       # 连前端一起起
    python -m uvicorn app.backend.main:app --port 18731 --reload   # 只起后端
"""

from __future__ import annotations

import json
import sys
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field
from starlette.exceptions import HTTPException as StarletteHTTPException

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from app.backend import (demo_batch, interactions, pose_cache,  # noqa: E402
                         pose_jobs, service)
from app.backend.errors import (ApiError, DANGER_CODES,  # noqa: E402,F401
                                error_body)

#: A batch larger than this is refused outright rather than silently truncated.
MAX_MOLECULES = 2000


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Load the models in the background so the first request is not the one
    that pays for it.

    Loading takes about fifteen seconds (models, protein embeddings, and fitting
    the isotonic calibrators). It used to happen inside whichever request
    arrived first, which meant the "online" indicator itself hung for fifteen
    seconds and looked like a dead backend.

    Failures are swallowed here on purpose: a missing artefact must not stop the
    process from starting, because then `/api/health` could not report *why* it
    is unusable. `service.health()` reads the outcome and the endpoints that
    need the bundle return 503 with `warming_up` or the real error.
    """
    threading.Thread(target=service.warm_up, name="warm-up", daemon=True).start()
    yield


app = FastAPI(
    title="Dual-objective screening",
    version="1.0.0",
    description=(
        "Scores molecules for binding affinity against a chosen protein and for "
        "twelve Tox21 toxicity endpoints, and reports how far each molecule sits "
        "from the training distribution."
    ),
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:18732", "http://127.0.0.1:18732"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)
app.include_router(pose_jobs.router)


@app.exception_handler(StarletteHTTPException)
async def _http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
    """Wrap anything raised as a bare HTTPException, including 404 routes.

    Registered on Starlette's base class, not FastAPI's subclass: an unmatched
    route is raised by the router as the *base* exception, so a handler bound to
    `fastapi.HTTPException` never sees it and the response went out as the old
    `{"detail": "Not Found"}`. Measured, not assumed -- the contract test for
    unknown routes failed until this line changed.
    """
    if isinstance(exc.detail, dict) and "error" in exc.detail:
        return JSONResponse(status_code=exc.status_code, content=exc.detail)
    code = {404: "not_found", 405: "not_found"}.get(exc.status_code, "internal")
    return JSONResponse(status_code=exc.status_code,
                        content=error_body(code, str(exc.detail)))


@app.exception_handler(RequestValidationError)
async def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    """Flatten Pydantic's array of objects into one sentence.

    The array is kept nowhere: the interface needs something to show a person,
    and the field path plus the first message is that. The full list stays in
    the server log, where a developer can read it.
    """
    first = (exc.errors() or [{}])[0]
    where = ".".join(str(p) for p in first.get("loc", ())[1:]) or "request"
    return JSONResponse(
        status_code=422,
        content=error_body("validation",
                           f"{where}: {first.get('msg', 'is not valid')}"))


@app.exception_handler(Exception)
async def _unhandled(_: Request, exc: Exception) -> JSONResponse:
    """Last resort. The class name is included; the traceback is not.

    A stack trace in the response body would leak paths and code structure to
    anything that can reach the port, and the interface cannot act on it either.
    """
    return JSONResponse(
        status_code=500,
        content=error_body("internal", f"{type(exc).__name__}: {exc}"))


_JOBS: dict[str, dict] = {}
_JOBS_LOCK = threading.Lock()
_POOL = ThreadPoolExecutor(max_workers=2)


class ScreenRequest(BaseModel):
    smiles: list[str] = Field(..., min_length=1,
                              description="one SMILES per entry; order is kept")
    target_id: str | None = Field(
        None, description="UniProt accession; omit to score toxicity only")
    domain_threshold: float = Field(
        0.4, ge=0.0, le=1.0,
        description="nearest-neighbour Tanimoto below which a row is flagged "
                    "out of domain")


@app.get("/api/health")
def health() -> dict:
    return service.health()


def _bundle_error(exc: service.ServiceError) -> ApiError:
    """Turn a loader failure into the right code.

    While the warm-up is still running, a 503 means "come back in a moment" and
    the interface shows a loading state; once it has failed, the same status
    means "this will not work until you run something" and the message carries
    the command. Collapsing the two would make a cold start look like a broken
    install.
    """
    if service.load_state() == "loading":
        return ApiError(503, "warming_up",
                        "The models are still loading; this takes about "
                        "fifteen seconds on a cold start.")
    return ApiError(503, "model_missing", str(exc),
                    fix="python src/38_export_models.py")


@app.get("/api/targets")
def targets() -> dict:
    try:
        return service.list_targets()
    except service.ServiceError as exc:
        raise _bundle_error(exc) from exc


#: Far below /api/screen's 2000: a batch is something a person reads, and the
#: pool is a few hundred molecules. Not derived from the pool on purpose -- the
#: cap is a product decision about how much a person will look at, not a
#: consequence of how big the pool happens to be.
MAX_SAMPLE = 200


@app.get("/api/sample")
def sample(target_id: str | None = None, n: int = 50, seed: int = 0) -> dict:
    """Draw a batch of held-out molecules for one target.

    Which folds the pool holds is not a parameter; see `service.sample_batch`.
    """
    if not 1 <= n <= MAX_SAMPLE:
        raise ApiError(422, "validation",
                       f"n must be between 1 and {MAX_SAMPLE}")
    try:
        return service.sample_batch(target_id, n, seed)
    except service.UnknownTarget as exc:
        # Dispatched on the type, not on the message text: these two need
        # opposite advice, and rewording a message must not flip which one the
        # caller gets. A missing pool is the operator's problem and has a
        # command that fixes it; an id the pool does not contain is the
        # caller's, and telling them to rebuild sends them to rerun a job that
        # cannot help.
        raise ApiError(404, "target_unknown", str(exc)) from exc
    except service.ServiceError as exc:
        raise ApiError(503, "pool_missing", str(exc),
                       fix="python src/51_sampling_pool.py") from exc


@app.get("/api/models")
def models() -> dict:
    try:
        return service.list_models()
    except service.ServiceError as exc:
        raise _bundle_error(exc) from exc


#: Rows per call to `service.screen`. A job used to be one call over the whole
#: batch, so there was no point at which progress could be reported and a
#: several-hundred-molecule batch showed a spinner with no number behind it.
#: 100 is small enough to move the counter visibly and large enough that the
#: per-call overhead (one model pass, one applicability pass) stays amortised.
CHUNK = 100


def _merge(parts: list[dict]) -> dict:
    """Join chunk results into the single result the contract promises.

    The aggregates are recomputed from the merged rows rather than summed from
    the chunks: `n_in_domain` counts rows satisfying a condition, and summing
    per-chunk counts would be a second way to compute one number, free to
    disagree with the rows it describes.
    """
    rows = [row for part in parts for row in part["rows"]]
    # `service.screen` numbers rows from 0 within the list it was given, so
    # every chunk restarts at 0 and a merged batch would carry duplicate
    # indices -- the same mis-mapping that dropping blank lines caused, from the
    # other direction. Renumbered here against the caller's batch.
    for position, row in enumerate(rows):
        row["input_index"] = position
    # Checked, not trusted: every row keyed by its position is what the whole
    # "never lose a row" contract rests on, and a wrong index is invisible --
    # the results simply belong to other molecules.
    if [r["input_index"] for r in rows] != list(range(len(rows))):
        raise RuntimeError("merged rows are not numbered 0..n-1")
    merged = dict(parts[0])
    merged["rows"] = rows
    merged["n_input"] = len(rows)
    merged["n_scored"] = sum(1 for r in rows if r["error"] is None)
    merged["n_in_domain"] = sum(
        1 for r in rows
        if r["error"] is None and r["applicability_toxicity"]["in_domain"])
    return merged


def _run_job(job_id: str, request: ScreenRequest) -> None:
    started = time.time()
    try:
        parts: list[dict] = []
        done = 0
        for start in range(0, len(request.smiles), CHUNK):
            chunk = request.smiles[start:start + CHUNK]
            parts.append(service.screen(chunk, request.target_id,
                                        threshold=request.domain_threshold))
            done += len(chunk)
            with _JOBS_LOCK:
                # Updated after each chunk so a polling client sees the count
                # move. `n_done` never exceeds `n_input`, so a client can divide
                # the two without guarding.
                _JOBS[job_id].update(n_done=done,
                                     seconds=round(time.time() - started, 2))
        with _JOBS_LOCK:
            _JOBS[job_id].update(status="done", result=_merge(parts),
                                 n_done=done,
                                 seconds=round(time.time() - started, 2))
    except Exception as exc:
        with _JOBS_LOCK:
            # Same envelope as an HTTP failure: a job that died and a request
            # that was refused are the same thing to the interface, so they
            # should not need two renderers.
            #
            # An unknown target keeps its own code here too. It is the same
            # condition `/api/sample` answers 404 `target_unknown` for, and one
            # cause reported under two codes forces the interface to special-case
            # by route instead of by what went wrong.
            if isinstance(exc, service.UnknownTarget):
                code = "target_unknown"
            elif isinstance(exc, service.ServiceError):
                code = "job_failed"
            else:
                code = "internal"
            _JOBS[job_id].update(
                status="error",
                error=error_body(code, f"{type(exc).__name__}: {exc}")["error"],
                seconds=round(time.time() - started, 2))


@app.post("/api/screen", status_code=202)
def screen(request: ScreenRequest) -> dict:
    # Blank entries are kept, not dropped. Dropping them renumbered every row
    # after the gap, so a caller that sent a blank line got results mapped onto
    # the wrong molecules -- silently, because every row still looked valid
    # (BACKEND_GAPS G8-a). They now travel through as rows that cannot be
    # scored, which is what they are; `_has_atoms` in model_io is what stops
    # them reaching a model.
    cleaned = [s.strip() if s else "" for s in request.smiles]
    if not any(cleaned):
        raise ApiError(422, "validation", "no non-empty SMILES supplied")
    if len(cleaned) > MAX_MOLECULES:
        raise ApiError(
            413, "batch_too_large",
            f"{len(cleaned)} molecules exceeds the {MAX_MOLECULES} limit. "
            "The batch is refused rather than truncated, so you can split it "
            "yourself and keep track of which rows ran.")
    try:
        service.get_bundle()
    except service.ServiceError as exc:
        raise _bundle_error(exc) from exc

    job_id = uuid.uuid4().hex[:12]
    with _JOBS_LOCK:
        _JOBS[job_id] = {"job_id": job_id, "status": "running",
                         "n_input": len(cleaned),
                         "submitted_at": time.time()}
    _POOL.submit(_run_job, job_id,
                 request.model_copy(update={"smiles": cleaned}))
    return {"job_id": job_id, "status": "running", "n_input": len(cleaned)}


@app.get("/api/demo-batch")
def demo_batch_endpoint() -> dict:
    """The prebuilt scores for the 50 demo molecules, if this build can use them.

    `{"batch": null}` is the ordinary answer on a clone that has not run
    `src/59_prebuild_demo_batch.py`, or whose models have moved on since it
    did. It is not an error: the caller's fallback is `POST /api/screen`, the
    same job the button has always run.
    """
    doc = demo_batch.batch()
    if doc is None:
        return {"batch": None}
    return {"batch": {"target_id": doc["target_id"],
                      "domain_threshold": doc["domain_threshold"],
                      "generated_at": doc.get("generated_at"),
                      "seconds": doc.get("seconds"),
                      "smiles": doc["smiles"],
                      "result": doc["result"]}}


@app.get("/api/screen/{job_id}")
def screen_status(job_id: str) -> dict:
    with _JOBS_LOCK:
        job = _JOBS.get(job_id)
    if job is None:
        raise ApiError(
            404, "job_lost",
            f"no job {job_id}. Jobs are held in memory and are lost when the "
            "server restarts.")
    return job


class DockRequest(BaseModel):
    smiles: str
    pdb_id: str


#: Cancel switches for running dock jobs, keyed by job id. Kept beside `_JOBS`
#: rather than inside it because the job dict is serialised to JSON.
_DOCK_CANCEL: dict[str, threading.Event] = {}


def _run_dock(job_id: str, request: DockRequest,
              cancel: threading.Event) -> None:
    started = time.time()
    try:
        result = service.dock(request.smiles, request.pdb_id, cancel=cancel)
        with _JOBS_LOCK:
            _JOBS[job_id].update(status="done", result=result, n_done=1,
                                 seconds=round(time.time() - started, 2))
    except Exception as exc:
        from tox21lib.docking import Cancelled

        code = ("cancelled" if isinstance(exc, Cancelled)
                else "job_failed" if isinstance(exc, service.ServiceError)
                else "internal")
        with _JOBS_LOCK:
            _JOBS[job_id].update(
                status="error",
                error=error_body(code, f"{type(exc).__name__}: {exc}")["error"],
                seconds=round(time.time() - started, 2))
    finally:
        _DOCK_CANCEL.pop(job_id, None)


@app.post("/api/dock", status_code=202)
def dock(request: DockRequest) -> dict:
    """Dock one molecule into one pocket. Takes about 47 seconds.

    A job rather than a request, and polled through the same `/api/screen/{id}`
    endpoint, because it is the same thing to a caller: something slow is
    running and it wants to know whether it finished. A second status endpoint
    would be a second shape for one idea.

    No `n_done` progress: Vina reports nothing until it is finished, so a
    fraction here would be invented. The job carries `n_input: 1` and the
    interface shows elapsed time, which is a real measurement.
    """
    smiles = request.smiles.strip()
    if not smiles:
        raise ApiError(422, "validation", "no SMILES supplied")

    job_id = uuid.uuid4().hex[:12]
    cancel = threading.Event()
    _DOCK_CANCEL[job_id] = cancel
    with _JOBS_LOCK:
        _JOBS[job_id] = {"job_id": job_id, "status": "running", "n_input": 1,
                         "submitted_at": time.time()}
    _POOL.submit(_run_dock, job_id, request.model_copy(
        update={"smiles": smiles}), cancel)
    return {"job_id": job_id, "status": "running", "n_input": 1}


@app.post("/api/dock/{job_id}/cancel")
def dock_cancel(job_id: str) -> dict:
    """Stop a running dock.

    This kills the Vina process; it does not merely stop the caller waiting.
    The interface shows a cancel button during the run, and a button that only
    stopped the browser from polling while a core stayed busy for the full 47 s
    would be a lie told by the UI.

    An unknown or already-finished id is not an error: by the time a cancel
    arrives the job may have finished on its own, which is the outcome the
    caller wanted anyway -- stop spending on it.
    """
    cancel = _DOCK_CANCEL.get(job_id)
    if cancel is not None:
        cancel.set()
    return {"job_id": job_id, "cancelled": cancel is not None}


@app.get("/api/molecule")
def molecule(smiles: str,
             domain_threshold: float = Query(
                 service.applicability.DEFAULT_DOMAIN_THRESHOLD,
                 ge=0.0, le=1.0)) -> dict:
    """Detail for one molecule, judged at the threshold the caller is using.

    The threshold travels with the request because the results table owns it.
    When it did not, a row the table called out of domain could open a detail
    page that called the same molecule in domain, and neither number was wrong
    -- they were answers to different questions.
    """
    try:
        return service.molecule_detail(smiles, threshold=domain_threshold)
    except service.ServiceError as exc:
        raise ApiError(422, "smiles_unparseable", str(exc)) from exc


@app.get("/api/molecule/svg")
def molecule_svg(smiles: str) -> Response:
    try:
        detail = service.molecule_detail(smiles)
    except service.ServiceError as exc:
        raise ApiError(422, "smiles_unparseable", str(exc)) from exc
    return Response(content=detail["svg"], media_type="image/svg+xml")


@app.get("/api/structures")
def structures() -> dict:
    """Co-crystal structures available for the 3D view.

    Reads the receptor directory produced by the docking work; each entry has a
    prepared receptor PDB, the crystal ligand, and a pocket definition.
    """
    receptors = ROOT / "receptors"
    if not receptors.exists():
        return {"n_structures": 0, "structures": []}
    out = []
    for pocket in sorted(receptors.glob("*_pocket.json")):
        pdb_id = pocket.name.split("_")[0]
        receptor = receptors / f"{pdb_id}_receptor.pdb"
        ligand = receptors / f"{pdb_id}_ligand.sdf"
        if receptor.exists() and ligand.exists():
            out.append({"pdb_id": pdb_id,
                        "receptor": f"/api/structures/{pdb_id}/receptor",
                        "ligand": f"/api/structures/{pdb_id}/ligand"})
    return {"n_structures": len(out), "structures": out}


def _structure_file(pdb_id: str, kind: str) -> Path:
    """The requested structure file, or 404 -- never a path the caller composed.

    `pdb_id` arrives from the URL, and Starlette has already percent-decoded
    it, so `..%5C..%5Cfoo` reaches here as a relative path with separators and
    `receptors/{pdb_id}_receptor.pdb` would read outside the repository. The id
    is therefore matched against the set `/api/structures` just advertised
    rather than sanitised, which is the same rule the archived-pose route
    already uses.
    """
    suffix = {"receptor": "_receptor.pdb", "ligand": "_ligand.sdf"}[kind]
    known = {entry["pdb_id"] for entry in structures()["structures"]}
    if pdb_id not in known:
        raise ApiError(404, "structure_none", f"no structure {pdb_id!r}",
                       fix="python src/41_docking_scaleup.py --set all")
    return ROOT / "receptors" / f"{pdb_id}{suffix}"


@app.get("/api/structures/{pdb_id}/receptor")
def structure_receptor(pdb_id: str) -> Response:
    return Response(content=_structure_file(pdb_id, "receptor").read_text(),
                    media_type="chemical/x-pdb")


@app.get("/api/structures/{pdb_id}/ligand")
def structure_ligand(pdb_id: str) -> Response:
    return Response(content=_structure_file(pdb_id, "ligand").read_text(),
                    media_type="chemical/x-mdl-sdfile")


@app.get("/api/generated-candidates")
def generated_candidates() -> dict:
    """The frozen batch sampled from the fine-tuned character GRU.

    Served rather than generated on demand: the batch is the one that was
    validated and written up, so sampling a fresh one here would put molecules
    on screen that no report covers. The funnel counts travel with it because
    7 usable molecules out of 256 sampled sequences is the result, and a list
    of 7 strings on its own reads as a model that produces 7 good molecules.
    """
    path = ROOT / "models" / "smiles_generated_batch.json"
    try:
        batch = json.loads(path.read_text(encoding="utf-8"))
    except OSError as exc:
        raise ApiError(
            503, "generated_batch_missing",
            f"{path.name} is not in models/.",
            fix="python experiments/smiles_generation/verify_and_sample.py") from exc
    except ValueError as exc:
        raise ApiError(503, "generated_batch_unreadable",
                       f"{path.name} is present but is not valid JSON: {exc}") from exc
    return batch


#: Archived predictions, keyed by the pair they were produced for. A pose is
#: shown only for the exact molecule and the exact protein it was docked
#: against -- "a pose for something similar" is the one claim this panel must
#: never make. The InChIKey, not the SMILES string, is the key, so that a
#: differently written form of the same compound still matches.
_ARCHIVED_POSES = {("P00533", "ZYQXEVJIFYIBHZ-UHFFFAOYSA-N"): "3POZ"}
_POSE_DIR = ROOT / "receptors" / "benchmark_v2"
_POSE_FILES = {"receptor": ("_receptor.pdb", "chemical/x-pdb"),
               "ligand": ("_diffdock_rank1.sdf", "chemical/x-mdl-sdfile")}
#: Where the pose's own numbers come from, so none of them is typed in here.
_POSE_EVIDENCE = ROOT / "results" / "egfr_three_complex_archive" / "diffdock_per_pose.csv"


def _archived_pose_record(pdb_id: str) -> dict:
    """The rank-1 row for `pdb_id`, with the shipped SDF checked against it.

    The hash check is the point: the row carries RMSD and PoseBusters counts
    for one specific set of coordinates, and serving different coordinates
    under those numbers would be the quietest possible way for this panel to
    lie.
    """
    import csv
    import hashlib

    try:
        with _POSE_EVIDENCE.open(encoding="utf-8", newline="") as handle:
            row = next((r for r in csv.DictReader(handle)
                        if r["pdb_id"] == pdb_id and r["rank"] == "1"), None)
    except OSError as exc:
        raise ApiError(503, "pose_evidence_missing",
                       f"{_POSE_EVIDENCE.name} is not in "
                       "results/egfr_three_complex_archive/.") from exc
    if row is None:
        raise ApiError(503, "pose_evidence_missing",
                       f"{_POSE_EVIDENCE.name} has no rank-1 row for {pdb_id}.")

    ligand = _POSE_DIR / f"{pdb_id}{_POSE_FILES['ligand'][0]}"
    receptor = _POSE_DIR / f"{pdb_id}{_POSE_FILES['receptor'][0]}"
    if not ligand.is_file() or not receptor.is_file():
        raise ApiError(503, "pose_asset_missing",
                       f"the archived pose files for {pdb_id} are not in "
                       "receptors/benchmark_v2/.")
    digest = hashlib.sha256(ligand.read_bytes()).hexdigest()
    if digest != row["pose_sha256"]:
        raise ApiError(
            503, "pose_asset_modified",
            f"{ligand.name} does not match the hash recorded in "
            f"{_POSE_EVIDENCE.name}, so its RMSD and PoseBusters counts do not "
            "describe it.")
    return {
        "pdb_id": pdb_id,
        "method": "DiffDock",
        "rank": int(row["rank"]),
        "confidence": float(row["confidence"]),
        "rmsd_angstrom": round(float(row["rmsd_A"]), 3),
        "posebusters_valid": row["pb_valid"] == "true",
        "posebusters_checks_passed": int(row["pb_checks_passed"]),
        "posebusters_checks_total": int(row["pb_checks_total"]),
        "search": "blind whole-protein; no pocket supplied",
        "source": "archive",
        "receptor": f"/api/predicted-pose/{pdb_id}/receptor",
        "ligand": f"/api/predicted-pose/{pdb_id}/ligand",
    }


@app.get("/api/predicted-pose")
def predicted_pose(smiles: str, target_id: str) -> dict:
    """The archived docked pose for this exact molecule and protein, if any.

    `{"pose": null}` is the ordinary answer, not an error: 3 EGFR complexes
    were docked and archived, and every other query legitimately has nothing
    to show.
    """
    from rdkit import Chem

    mol = Chem.MolFromSmiles(smiles)
    if mol is None:
        raise ApiError(422, "smiles_unparseable", f"could not parse {smiles!r}")
    inchikey = Chem.MolToInchiKey(mol)
    pdb_id = _ARCHIVED_POSES.get((target_id, inchikey))
    if pdb_id is not None:
        return {"pose": _archived_pose_record(pdb_id)}
    # After the archive, never before: only the archived complexes have a
    # crystal RMSD, so they must keep answering with it.
    entry = pose_cache.lookup(inchikey) if target_id == pose_jobs.TARGET else None
    if entry is None:
        return {"pose": None}
    return {"pose": {
        "pdb_id": "3POZ",
        "method": entry["method"],
        "rank": entry["rank"],
        "confidence": entry["confidence"],
        # No crystal pose exists for these molecules. Null, not zero.
        "rmsd_angstrom": None,
        "posebusters_valid": entry["posebusters_valid"],
        "posebusters_checks_passed": entry["posebusters_checks_passed"],
        "posebusters_checks_total": entry["posebusters_checks_total"],
        "search": entry["search"],
        "source": "prebuilt",
        "receptor": "/api/predicted-pose/3POZ/receptor",
        "ligand": f"/api/predicted-pose/cached/{inchikey}/ligand",
    }}


# The two /cached routes are declared before `/{pdb_id}/{kind}` so that no
# later route can ever shadow them, whatever segment counts change.
@app.get("/api/predicted-pose/cached")
def predicted_pose_cached() -> dict:
    """Which molecules have a prebuilt EGFR pose, for the launch screen."""
    info = pose_cache.meta()
    return {"receptor_pdb": info["receptor"] or "3POZ",
            "target": info["target"] or pose_jobs.TARGET,
            "backend": info["backend"],
            "inchikeys": sorted(pose_cache.entries())}


@app.get("/api/predicted-pose/cached/{inchikey}/ligand")
def predicted_pose_cached_ligand(inchikey: str) -> Response:
    return Response(content=pose_cache.sdf_bytes(inchikey),
                    media_type="chemical/x-mdl-sdfile")


@app.get("/api/predicted-pose/{pdb_id}/{kind}")
def predicted_pose_asset(pdb_id: str, kind: str) -> Response:
    if pdb_id not in set(_ARCHIVED_POSES.values()) or kind not in _POSE_FILES:
        raise ApiError(404, "pose_asset_none",
                       f"no archived {kind!r} asset for {pdb_id!r}.")
    suffix, media_type = _POSE_FILES[kind]
    path = _POSE_DIR / f"{pdb_id}{suffix}"
    if not path.is_file():
        raise ApiError(404, "pose_asset_missing",
                       f"{path.name} is not in receptors/benchmark_v2/.")
    return Response(content=path.read_bytes(), media_type=media_type)


class InteractionsRequest(BaseModel):
    """Which receptor the ligand was drawn against, and the ligand itself.

    The ligand travels as a MOL block rather than as SMILES because the answer
    is about the coordinates on screen: the same molecule in a different pose
    contacts different residues, and a SMILES carries no pose at all.
    """
    pdb_id: str
    #: Which directory the receptor came from, named after the route that
    #: served it. The client sends the one it drew, so the contacts can never
    #: be computed against a receptor the reader is not looking at.
    source: str = Field(pattern="^(structure|pose)$")
    molblock: str


@app.post("/api/interactions")
def interaction_contacts(request: InteractionsRequest) -> dict:
    """Geometric contacts between the drawn ligand and the receptor around it.

    Computed per request rather than cached: the slowest of the 49 prebuilt
    demo poses takes 59 ms, and a cache would answer only for poses that
    existed when it was built, leaving every live docking result without the
    layer the interface has just learned to draw.

    This says nothing about whether the pose is right. Applied to a wrong pose
    it reports a tidy set of hydrogen bonds, which is why the caption beside
    the view states the criteria rather than the conclusion.
    """
    if request.source == "structure":
        receptor = _structure_file(request.pdb_id, "receptor")
    else:
        if request.pdb_id not in set(_ARCHIVED_POSES.values()):
            raise ApiError(404, "pose_asset_none",
                           f"no archived receptor for {request.pdb_id!r}.")
        receptor = _POSE_DIR / f"{request.pdb_id}{_POSE_FILES['receptor'][0]}"
        if not receptor.is_file():
            raise ApiError(404, "pose_asset_missing",
                           f"{receptor.name} is not in receptors/benchmark_v2/.")

    try:
        found = interactions.detect(receptor.read_text(), request.molblock)
    except ValueError as exc:
        raise ApiError(422, "molblock_unparseable", str(exc)) from exc

    return {"pdb_id": request.pdb_id, "source": request.source, **found}
