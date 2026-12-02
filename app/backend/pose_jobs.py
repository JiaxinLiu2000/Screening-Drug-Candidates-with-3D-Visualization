"""On-demand DiffDock poses for human EGFR, run on whatever this host has.

Three facts shape this module.

*The engine is not importable here.* DiffDock pins `torch==1.13.1+cu117` and a
set of compiled geometric extensions that conflict with this project's own
environment, so it runs in the published container, pinned by digest to the
same image the archived poses in `results/egfr_three_complex_archive/` came
from. That makes the *search* comparable -- same weights, same receptor, same
sampling budget. It does not make the PoseBusters column comparable: the
archive scored with `config="redock"` against the crystal ligand (27 checks),
and a job here has no crystal ligand to score against, so it uses
`config="dock"` (22 checks). Both numbers are served with their own
denominator for that reason.

*There is no CUDA on every host.* The container falls back to CPU when no GPU
is passed through, which is slow but correct: the archived RTX 3080 run took
about a minute per complex, a ten-core CPU takes about ten. That is a
difference in patience, not in result, so the only thing the interface has to
do is say which one it is about to do. `availability()` reports the backend
and the expected wait rather than letting the browser discover it.

*A pose is a claim about a molecule.* Every returned pose is checked twice
before it leaves: the rank-1 SDF must be the compound that was asked for
(InChIKey, not string equality), and PoseBusters must have something to say
about it. A pose that fails either check is an error, never a picture.
"""
from __future__ import annotations

import csv
import logging
import os
import shutil
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Lock
from uuid import uuid4

from fastapi import APIRouter
from fastapi.responses import Response
from pydantic import BaseModel, Field
from rdkit import Chem

from app.backend.errors import ApiError

router = APIRouter(prefix="/api/pose-jobs")
LOG = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parents[2]
RECEPTOR = ROOT / "receptors" / "benchmark_v2" / "3POZ_receptor.pdb"

#: Pinned by digest, not by tag: `latest` moving would silently change what the
#: word "DiffDock" means in this product's output.
IMAGE = ("rbgcsail/diffdock@sha256:"
         "1b7bb3adb332fdc9648a0ec53dec2f790cfbb816d7478d2bd93f1cdea3b269f0")

#: The container downloads ESM-2 weights (about 2.5 GB) on its first run and
#: reads them from this directory afterwards. It lives outside the repository
#: tree only if the operator says so; the default keeps one copy per clone and
#: is git-ignored.
CACHE = Path(os.environ.get("SCREENING_DIFFDOCK_CACHE", ROOT / ".cache" / "diffdock"))

#: What the interface promises, rounded up from measurements rather than equal
#: to any single one: an RTX 3080 took 65 s for 10 poses
#: (results/egfr_three_complex_archive/evidence_manifest.json); this project's
#: AMD Ryzen AI 9 365 laptop, 10 cores, no GPU passed through, took 485 s of
#: inference and 640 s end to end through this module (the first run also paid
#: a one-time 2.5 GB ESM-2 download). Quoted because a user who is not told
#: will read a ten-minute wait as a hung page; quoted high because an estimate
#: that is beaten is a better one than an estimate that is missed.
TYPICAL_SECONDS = {"docker-cuda": 70, "docker-cpu": 600}

#: Six times the measured CPU run, which also covers a first run paying for
#: the model download on a slow link. Shorter, and an ordinary slow run is
#: reported as a failure the operator cannot tell from a broken install.
TIMEOUT_SECONDS = int(os.environ.get("SCREENING_DIFFDOCK_TIMEOUT", "3600"))

#: EGFR only. The receptor is the one prepared structure this repository ships
#: for docking, and docking a molecule into the wrong protein produces a
#: perfectly plausible picture of nothing.
TARGET = "P00533"

#: One at a time, by construction: the container takes every core it is given,
#: so a second concurrent job does not finish sooner, it makes both finish
#: later while looking identical to a hang.
POOL = ThreadPoolExecutor(max_workers=1, thread_name_prefix="pose-job")
LOCK = Lock()
JOBS: dict[str, dict] = {}
MAX_JOBS = 32


class PoseRequest(BaseModel):
    smiles: str = Field(min_length=1, max_length=512)
    target_id: str


def _docker() -> str | None:
    """The docker binary, or None if this host has none.

    `SCREENING_DOCKER` still overrides, because the fork's deployment set it to
    an absolute path; the difference is that an unset variable now means "look
    for it" rather than "the feature is off".
    """
    override = os.environ.get("SCREENING_DOCKER")
    if override:
        return override if Path(override).exists() or shutil.which(override) else None
    return shutil.which("docker")


def _run_docker(argv: list[str], timeout: int) -> subprocess.CompletedProcess:
    return subprocess.run(argv, capture_output=True, text=True, timeout=timeout)


def _backend(docker: str) -> str:
    """`docker-cuda` when a GPU can actually be passed through, else `docker-cpu`.

    Both halves are needed. Docker Desktop registers an `nvidia` runtime on
    machines that have no NVIDIA hardware at all -- measured on this host, an
    AMD laptop, where `docker info` lists it next to `runc` -- so the runtime
    on its own would promise a one-minute run and then deliver a half-hour one.
    The driver query is what distinguishes a registered runtime from a usable
    GPU.
    """
    try:
        runtimes = _run_docker([docker, "info", "--format", "{{json .Runtimes}}"], 20)
        if "nvidia" not in runtimes.stdout:
            return "docker-cpu"
        driver = subprocess.run(["nvidia-smi", "-L"], capture_output=True,
                                text=True, timeout=20)
    except (OSError, subprocess.SubprocessError):
        return "docker-cpu"
    return "docker-cuda" if driver.returncode == 0 and "GPU" in driver.stdout \
        else "docker-cpu"


def _image_present(docker: str) -> bool:
    try:
        return _run_docker([docker, "image", "inspect", IMAGE], 30).returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def _availability() -> dict:
    docker = _docker()
    if docker is None:
        return {"enabled": False, "backend": None,
                "note": "no docker binary on this host, so DiffDock cannot be run "
                        "here. The archived EGFR pose is still served.",
                "typical_seconds": None}
    if not RECEPTOR.is_file():
        return {"enabled": False, "backend": None,
                "note": f"{RECEPTOR.name} is missing from receptors/benchmark_v2/.",
                "typical_seconds": None}
    if not _image_present(docker):
        return {"enabled": False, "backend": None,
                "note": f"the pinned DiffDock image is not on this host. "
                        f"Pull it with `docker pull {IMAGE}` (about 7 GB).",
                "typical_seconds": None}
    backend = _backend(docker)
    note = ("a GPU is passed through to the container"
            if backend == "docker-cuda" else
            "no GPU is passed through, so DiffDock runs on the CPU. The result "
            "is the same; the wait is tens of minutes instead of about a minute.")
    return {"enabled": True, "backend": backend, "note": note,
            "typical_seconds": TYPICAL_SECONDS[backend]}


def _dock(smiles: str) -> tuple[dict, bytes]:
    """Run the container once and return the validated rank-1 pose."""
    from posebusters import PoseBusters

    docker = _docker()
    if docker is None:
        raise RuntimeError("docker disappeared between submission and execution")
    backend = _backend(docker)
    CACHE.mkdir(parents=True, exist_ok=True)
    workdir, torch_cache = CACHE / "workdir", CACHE / "torch"
    for directory in (workdir, torch_cache):
        directory.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="egfr-dock-") as tmp:
        work = Path(tmp)
        batch, out, inputs = work / "batch", work / "out", work / "inputs"
        for directory in (batch, out, inputs):
            directory.mkdir()
        shutil.copyfile(RECEPTOR, inputs / RECEPTOR.name)
        with (batch / "complexes.csv").open("w", newline="", encoding="utf-8") as handle:
            writer = csv.writer(handle)
            writer.writerow(["complex_name", "protein_path", "ligand_description",
                             "protein_sequence"])
            writer.writerow(["candidate", f"/inputs/{RECEPTOR.name}", smiles, ""])

        name = f"screening-{uuid4().hex}"
        argv = [docker, "run", "--rm", "--pull", "never", "--name", name]
        if backend == "docker-cuda":
            argv += ["--gpus", "all"]
        argv += [
            "--mount", f"type=bind,src={inputs},dst=/inputs,readonly",
            "--mount", f"type=bind,src={batch},dst=/batch,readonly",
            "--mount", f"type=bind,src={out},dst=/out",
            # Writable on purpose: the first run populates both caches, and a
            # read-only mount turns that first run into a permission error.
            "--mount", f"type=bind,src={workdir},dst=/home/appuser/DiffDock/workdir",
            "--mount", f"type=bind,src={torch_cache},dst=/home/appuser/.cache/torch",
            IMAGE, "micromamba", "run", "-n", "diffdock", "python", "-m", "inference",
            "--config", "/home/appuser/DiffDock/default_inference_args.yaml",
            "--protein_ligand_csv", "/batch/complexes.csv", "--out_dir", "/out",
            "--samples_per_complex", "10", "--batch_size", "10"]
        try:
            run = _run_docker(argv, TIMEOUT_SECONDS)
        except subprocess.TimeoutExpired:
            # The container outlives the Python call that started it, so it has
            # to be killed by name or it keeps every core until it finishes.
            _run_docker([docker, "rm", "-f", name], 60)
            raise
        if run.returncode != 0:
            LOG.error("DiffDock exited %s: %s", run.returncode, run.stderr[-2000:])
            raise RuntimeError(f"DiffDock exited with status {run.returncode}")

        # DiffDock writes the top pose twice: `rank1.sdf` and
        # `rank1_confidence-0.18.sdf`. Only the second carries the confidence,
        # and there is no other machine-readable copy of it, so it is the one
        # that is served -- `rank1.sdf` is the fallback for a build that stops
        # writing the named form.
        named = sorted((out / "candidate").glob("rank1_confidence*.sdf"))
        plain = out / "candidate" / "rank1.sdf"
        top = named[0] if named else plain
        if not top.is_file():
            raise RuntimeError("DiffDock produced no rank-1 pose")
        predicted = Chem.MolFromMolFile(str(top))
        if predicted is None:
            raise RuntimeError("the rank-1 pose file could not be read")
        if Chem.MolToInchiKey(predicted) != Chem.MolToInchiKey(Chem.MolFromSmiles(smiles)):
            raise RuntimeError("the rank-1 pose is a different compound")

        report = PoseBusters(config="dock").bust(mol_pred=str(top), mol_cond=str(RECEPTOR),
                                                 full_report=False)
        if len(report) != 1 or report.isna().any().any():
            raise RuntimeError("PoseBusters returned no usable verdict")
        checks = report.iloc[0]
        passed = sum(bool(value) for value in checks)
        return {
            "pdb_id": "3POZ",
            "method": "DiffDock",
            "rank": 1,
            # DiffDock writes its confidence into the file name; there is no
            # other machine-readable copy of it in the output directory.
            "confidence": _confidence(top.name),
            # No crystal pose exists for an arbitrary molecule, so there is
            # nothing to measure an RMSD against. Null, not zero.
            "rmsd_angstrom": None,
            "posebusters_valid": passed == len(checks),
            "posebusters_checks_passed": passed,
            "posebusters_checks_total": len(checks),
            "search": "blind whole-protein; no pocket supplied",
            "source": "job",
        }, top.read_bytes()


def _confidence(filename: str) -> float | None:
    marker = "confidence"
    if marker not in filename:
        return None
    try:
        return float(filename.split(marker, 1)[1].removesuffix(".sdf"))
    except ValueError:
        return None


def _execute(job_id: str, smiles: str) -> None:
    try:
        pose, sdf = _dock(smiles)
        with LOCK:
            JOBS[job_id].update(
                status="done", error=None, sdf=sdf,
                pose={**pose,
                      "receptor": "/api/predicted-pose/3POZ/receptor",
                      "ligand": f"/api/pose-jobs/{job_id}/ligand"})
    except Exception as exc:  # noqa: BLE001 - the reason is the payload
        LOG.exception("docking job %s failed", job_id)
        detail = (f"docking exceeded {TIMEOUT_SECONDS} seconds and was stopped"
                  if isinstance(exc, subprocess.TimeoutExpired) else
                  f"{type(exc).__name__}: {exc}")
        with LOCK:
            JOBS[job_id].update(status="failed", error=detail)


@router.get("/availability")
def availability() -> dict:
    return _availability()


@router.post("", status_code=202)
def submit(request: PoseRequest) -> dict:
    if request.target_id != TARGET:
        raise ApiError(422, "pose_target_unsupported",
                       f"docking runs against the prepared human EGFR receptor "
                       f"({TARGET}); {request.target_id!r} has no receptor in this build.")
    state = _availability()
    if not state["enabled"]:
        raise ApiError(503, "pose_worker_absent", state["note"])

    molecule = Chem.MolFromSmiles(request.smiles)
    if molecule is None or len(Chem.GetMolFrags(molecule)) != 1:
        raise ApiError(422, "smiles_unparseable",
                       "supply one connected molecule as SMILES.")
    if molecule.GetNumHeavyAtoms() > 100:
        # The diffusion model's cost grows with atom count and nothing this
        # product screens is that large; the cap keeps one request from owning
        # the single worker for hours.
        raise ApiError(422, "pose_molecule_too_large",
                       f"{molecule.GetNumHeavyAtoms()} heavy atoms exceeds the "
                       "100-atom limit for interactive docking.")

    smiles = Chem.MolToSmiles(molecule)
    with LOCK:
        if any(job["status"] == "running" for job in JOBS.values()):
            raise ApiError(409, "pose_worker_busy",
                           "the docking worker is running another job. One runs "
                           "at a time because they would otherwise share the "
                           "same cores and both take longer.")
        while len(JOBS) >= MAX_JOBS:
            JOBS.pop(next(iter(JOBS)))
        job_id = uuid4().hex
        JOBS[job_id] = {"job_id": job_id, "status": "running", "error": None}
    POOL.submit(_execute, job_id, smiles)
    return {"job_id": job_id, "status": "running",
            "typical_seconds": state["typical_seconds"]}


@router.get("/{job_id}")
def status(job_id: str) -> dict:
    with LOCK:
        job = JOBS.get(job_id)
        if job is None:
            raise ApiError(404, "job_lost",
                           f"no docking job {job_id}. Jobs are held in memory and "
                           "are lost when the server restarts.")
        # The pose bytes are served by their own route; sending them inside the
        # status payload would re-send the whole SDF on every poll.
        return {key: value for key, value in job.items() if key != "sdf"}


@router.get("/{job_id}/ligand")
def ligand(job_id: str) -> Response:
    with LOCK:
        sdf = JOBS.get(job_id, {}).get("sdf")
    if sdf is None:
        raise ApiError(404, "pose_asset_missing",
                       "this job has no predicted pose to serve.")
    return Response(content=sdf, media_type="chemical/x-mdl-sdfile")
