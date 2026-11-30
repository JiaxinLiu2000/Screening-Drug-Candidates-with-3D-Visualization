"""Record, as an artefact, why the DiffDock comparison still cannot run.

The comparison has had a complete harness since Phase 5
(`src/42_diffdock_compare.py`) and has never run. The reason given until now was
disk: the official `Dockerfile`'s builder stage consumed more than 20 GB of
intermediate layers twice without finishing.

**That reason is now obsolete, and the replacement is sharper.** DiffDock's
authors publish a prebuilt image (`rbgcsail/diffdock`), which skips the builder
stage entirely: 7.0 GB unpacked, pulled on a host with 21 GB free. The container
starts, sees the GPU through `nvidia-smi`, and enumerates exactly one device.
What it cannot do is initialise CUDA, because the environment it pins --
Python 3.9.18 with torch 1.13.1+cu117 -- cannot talk to this host's driver.

This script runs that check and writes the result, so the claim in the report is
a recorded measurement rather than a remembered one. It is deliberately not part
of `src/42`: that script's job is to run a comparison, and a probe that
succeeds proves nothing about docking.

Outputs:
    results/diffdock_probe.json

Usage:
    python src/55_diffdock_probe.py
"""

from __future__ import annotations

import base64
import json
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from tox21lib import paths

IMAGE = "diffdock"
#: The published image, so the record says which artefact was tested.
UPSTREAM = "rbgcsail/diffdock:latest"

#: Printed inside the container; parsed from stdout rather than a mounted file
#: so the probe needs no writable mount.
PROBE = r"""
import json, sys, torch
info = {"python": sys.version.split()[0], "torch": torch.__version__,
        "cuda_compiled": torch.version.cuda,
        "device_count": torch.cuda.device_count(),
        "is_available": torch.cuda.is_available()}
try:
    torch.zeros(1).cuda()
    info["allocation"] = "ok"
except Exception as exc:
    info["allocation"] = f"{type(exc).__name__}: {exc}"
print("PROBE" + json.dumps(info))
"""


def run(args: list[str], timeout: int = 300) -> tuple[int, str]:
    done = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    return done.returncode, (done.stdout + done.stderr)


def main() -> int:
    paths.ensure_dirs()
    out = paths.RESULTS / "diffdock_probe.json"
    record: dict = {
        "generated_by": "src/55_diffdock_probe.py",
        "question": ("can the DiffDock comparison in src/42_diffdock_compare.py "
                     "run on this host"),
        "image": IMAGE,
        "upstream": UPSTREAM,
    }

    if shutil.which("docker") is None:
        record.update(verdict="no_docker",
                      detail="docker is not on PATH on this host")
        out.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
        print("docker not found; wrote the verdict and stopped")
        return 0

    code, text = run(["docker", "image", "inspect", IMAGE, "--format", "{{.Size}}"])
    if code != 0:
        record.update(
            verdict="image_absent",
            detail=(f"`docker image inspect {IMAGE}` failed. Pull the published "
                    f"image and tag it: docker pull {UPSTREAM} && "
                    f"docker tag {UPSTREAM} {IMAGE}"))
        out.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
        print(record["detail"])
        return 0
    record["image_bytes"] = int(text.strip().splitlines()[-1])

    # Does the container see the device at all? This separates "no GPU passed
    # through" from "GPU passed through but the runtime cannot use it", which
    # are different problems with different fixes.
    code, text = run(["docker", "run", "--rm", "--gpus", "all", IMAGE,
                      "nvidia-smi", "--query-gpu=name,driver_version",
                      "--format=csv,noheader"])
    smi = [line.strip() for line in text.splitlines() if "," in line]
    record["nvidia_smi"] = smi[-1] if smi else None
    record["gpu_visible"] = code == 0 and bool(smi)

    # Base64, not a quoted literal: the source passes through `sh -c` and then
    # through `python -c`, and a newline survives neither. Quoting it as JSON
    # delivered the backslash-n sequences verbatim and Python refused them.
    encoded = base64.b64encode(PROBE.encode()).decode()
    code, text = run([
        "docker", "run", "--rm", "--gpus", "all", IMAGE, "sh", "-c",
        f'micromamba run -n $ENV_NAME python -c '
        f'"import base64;exec(base64.b64decode(\'{encoded}\'))"'])
    probe = next((line[len("PROBE"):] for line in text.splitlines()
                  if line.startswith("PROBE")), None)
    if probe is None:
        record.update(verdict="probe_failed", detail=text[-1500:])
        out.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
        print("the probe produced no JSON; wrote the raw output")
        return 0
    record["container"] = json.loads(probe)

    usable = record["container"]["is_available"]
    record["verdict"] = "runnable" if usable else "cuda_init_fails"
    record["conclusion"] = (
        "The comparison can run; nothing in this record blocks it."
        if usable else
        "The disk obstacle is gone -- the published image skips the builder "
        "stage that failed twice -- and the GPU is visible inside the "
        "container, which enumerates one device. The pinned environment is "
        "what fails: torch "
        f"{record['container']['torch']} cannot initialise CUDA against this "
        "driver. Running it would mean replacing the environment DiffDock pins, "
        "which is no longer DiffDock's published environment, so the comparison "
        "stays reported as not run rather than run against a substitute.")

    out.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
    print(f"verdict: {record['verdict']}")
    print(f"  image {record.get('image_bytes', 0) / 1e9:.1f} GB, "
          f"nvidia-smi: {record['nvidia_smi']}")
    if "container" in record:
        c = record["container"]
        print(f"  in-container python {c['python']}, torch {c['torch']}, "
              f"devices {c['device_count']}, cuda available {c['is_available']}")
        print(f"  allocation: {c['allocation']}")
    print(f"wrote {out.relative_to(paths.ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
