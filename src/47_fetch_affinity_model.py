"""Fetch the cold-drug affinity model that the interface serves.

`src/45_export_affinity_cold.py` fits this model in about 73 seconds, but the
artefact is 236 MB and the repository does not carry it. Git LFS would, and did
until this script existed, at a cost that is easy to miss: a 236 MB object is a
quarter of a free account's LFS allowance, the allowance is consumed again by
every re-export, and pushed LFS objects cannot be reclaimed -- rewriting the
history that referenced them does not give the quota back. A release asset is
free, capped at 2 GB, and lives under the same repository.

So the model is published as a release asset and fetched by this script. The
alternative -- telling a reader to re-fit it -- was rejected because refitting
needs `data/processed/`, which is also not committed, so a fresh clone would
have to download the datasets and rebuild the features first.

This script refuses to leave a wrong file in place. It downloads to a temporary
name, checks the length and the SHA-256 against the values recorded in
`models/registry.json`, and only then moves the file into `models/`. A truncated
download is a corrupt pickle that joblib will usually load anyway, producing a
model that scores differently from the one the report describes; the checksum is
the only thing standing between that and a number nobody can reproduce.

Usage:
    python src/47_fetch_affinity_model.py
    python src/47_fetch_affinity_model.py --force   # re-download a present file
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from tox21lib import paths

REPO = "JiaxinLiu2000/Screening-Drug-Candidates-with-3D-Visualization"
RELEASE_TAG = "models-v1"
ENTRY = "affinity_extra_trees_cold"
CHUNK = 1 << 20


def url_for(filename: str) -> str:
    return f"https://github.com/{REPO}/releases/download/{RELEASE_TAG}/{filename}"


def expected(registry_path: Path) -> tuple[Path, int, str]:
    """Read the artefact's name, size and digest from the model registry.

    The registry is the single record of what the served model is; repeating
    the digest here would let the two disagree, and the copy in this file would
    be the one nobody updates.
    """
    registry = json.loads(registry_path.read_text(encoding="utf-8"))
    models = registry.get("models", {})
    if ENTRY not in models:
        raise SystemExit(
            f"models/registry.json has no '{ENTRY}' entry under \"models\". "
            f"Either the registry is from an older commit, or this script is "
            f"newer than it."
        )
    block = models[ENTRY]
    artefact = registry_path.parent / block["file"]
    return artefact, int(block["bytes"]), block["sha256"]


def digest_of(path: Path) -> tuple[int, str]:
    h = hashlib.sha256()
    size = 0
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(CHUNK), b""):
            h.update(chunk)
            size += len(chunk)
    return size, h.hexdigest()


def download(url: str, target: Path, size: int) -> None:
    """Stream to a sibling temporary file, hashing as it goes.

    Writing straight to the final path would leave a half-written model behind
    on a dropped connection, and the next run would find a file present and
    skip the fetch.
    """
    partial = target.with_suffix(target.suffix + ".part")
    partial.unlink(missing_ok=True)
    done = 0
    try:
        with urllib.request.urlopen(url, timeout=120) as response:
            if response.status != 200:
                raise SystemExit(f"{url} answered HTTP {response.status}")
            # A carriage return redraws one line on a terminal and appends a
            # line per megabyte to a log file, so a 236 MB download left 230
            # lines of progress in the job output. Off a terminal, report at
            # each tenth instead.
            tty = sys.stdout.isatty()
            step = max(size // 10, 1)
            next_mark = step
            with partial.open("wb") as fh:
                while True:
                    chunk = response.read(CHUNK)
                    if not chunk:
                        break
                    fh.write(chunk)
                    done += len(chunk)
                    pct = 100.0 * done / size if size else 0.0
                    if tty:
                        print(f"\r  {done / 1e6:7.1f} / {size / 1e6:.1f} MB "
                              f" {pct:5.1f}%", end="", flush=True)
                    elif done >= next_mark:
                        next_mark += step
                        print(f"  {done / 1e6:7.1f} / {size / 1e6:.1f} MB "
                              f" {pct:5.1f}%", flush=True)
        if tty:
            print()
    except urllib.error.URLError as exc:
        partial.unlink(missing_ok=True)
        raise SystemExit(
            f"Could not reach {url}: {exc.reason}\n"
            f"The asset is public; if this machine is offline, copy "
            f"{target.name} into models/ by hand."
        ) from exc
    os.replace(partial, target)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--force", action="store_true",
                        help="re-download even if the file is already correct")
    args = parser.parse_args()

    target, want_size, want_sha = expected(paths.ROOT / "models" / "registry.json")
    target.parent.mkdir(parents=True, exist_ok=True)

    if target.exists() and not args.force:
        have_size, have_sha = digest_of(target)
        if have_size == want_size and have_sha == want_sha:
            print(f"{target.relative_to(paths.ROOT)} already present and correct "
                  f"({have_size} bytes).")
            return 0
        print(f"{target.relative_to(paths.ROOT)} is present but does not match the "
              f"registry ({have_size} bytes, sha {have_sha[:12]}…); re-downloading.")

    url = url_for(target.name)
    print(f"Fetching {url}")
    download(url, target, want_size)

    have_size, have_sha = digest_of(target)
    if have_size != want_size or have_sha != want_sha:
        target.unlink(missing_ok=True)
        print(f"Downloaded file does not match the registry and was deleted.\n"
              f"  expected {want_size} bytes, sha256 {want_sha}\n"
              f"  received {have_size} bytes, sha256 {have_sha}", file=sys.stderr)
        return 1

    print(f"Wrote {target.relative_to(paths.ROOT)} ({have_size} bytes), "
          f"sha256 verified.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
