"""Build the committed catalogue of the 229 targets a user may screen against.

The interface opens by asking "which protein?", so it needs a list. Until now
the list did not exist: the mockup showed three proteins it had the names of
and filled the rest of the grid with grey placeholder tiles. Grey tiles are the
honest consequence of missing data, but they are still a hole in the product,
and they put the question "what are the other 226?" in the reader's mind at the
exact moment we want them choosing one.

Two facts are needed per target and neither is invented here:

  * How many measured pairs the cold-drug test fold holds for it. That comes
    from the split CSV, which is the same file the model was scored on, so the
    count the grid shows and the count the sampler could draw from cannot
    disagree.

  * What the protein is called. UniProt accessions are the identifiers in the
    data, and `O94806` tells a non-specialist nothing. The gene symbol and the
    recommended protein name are fetched once from the UniProt REST API and
    committed, rather than hard-coded from memory: three symbols typed by hand
    were right, and 229 typed by hand would not be.

Run once; the output is a committed artefact. Network is needed only on a
rebuild, and the script refuses to write a partial catalogue.

    python src/46_target_catalogue.py
"""

from __future__ import annotations

import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.tox21lib import paths  # noqa: E402

SPLIT = "kiba_cold_drug_seed0"
# Anchored to the repository, not the working directory.
OUT = paths.DATA_PROCESSED / "kiba_target_catalogue.json"
UNIPROT = "https://rest.uniprot.org/uniprotkb/search"
CHUNK = 60
# A target needs this many measured pairs before a 50-row batch can be filled
# without reusing a molecule.
BATCH = 50


def counts_by_target() -> tuple[pd.Series, str]:
    """Measured pairs per target, taken from the committed sampling pool.

    Read from the pool rather than recomputed from the split CSV, because this
    is the number the interface prints next to each gene name and the pool is
    what `/api/sample` actually draws from. Recomputing it independently is how
    the two came apart once already: the pool grew to hold both held-out folds
    and the catalogue, still counting the test fold alone, understated every
    target by about half and marked 32 targets as unable to fill a batch they
    can in fact fill.

    Falls back to the split CSV when the pool is absent, so a clean rebuild in
    pool-then-catalogue order still works; the fallback counts the test fold
    only and says so in the returned label.
    """
    pool_path = paths.DATA_PROCESSED / "sampling_pool.json"
    if pool_path.exists():
        pool = json.loads(pool_path.read_text(encoding="utf-8"))
        counts = pd.Series(
            {t: entry["n_measured"] for t, entry in pool["by_target"].items()},
            dtype=int)
        if counts.empty:
            raise RuntimeError(f"{pool_path.name} has no targets")
        return counts, pool["split"]

    frame = pd.read_csv(paths.SPLITS / f"{SPLIT}.csv")
    test = frame[frame["subset"] == "test"]
    if test.empty:
        raise RuntimeError(f"{SPLIT}.csv has no test subset")
    print(f"  {pool_path.name} absent; counting the test fold from "
          f"{SPLIT}.csv instead. Rerun after src/51_sampling_pool.py to get "
          f"the count the interface should show.")
    return test["target_id"].value_counts(), f"{SPLIT}:test"


def fetch_names(accessions: list[str]) -> dict[str, dict[str, str]]:
    """Gene symbol and protein name for every accession, from UniProt.

    Queried in chunks because the accession filter is an OR list. The caller
    checks for completeness; a half-filled catalogue is worse than none,
    because the grid would silently fall back to bare accessions for some
    tiles and names for others.
    """
    found: dict[str, dict[str, str]] = {}
    for start in range(0, len(accessions), CHUNK):
        chunk = accessions[start : start + CHUNK]
        query = " OR ".join(f"accession:{a}" for a in chunk)
        url = UNIPROT + "?" + urllib.parse.urlencode(
            {
                "query": query,
                "fields": "accession,gene_primary,protein_name",
                "format": "json",
                "size": 500,
            }
        )
        for attempt in range(3):
            try:
                with urllib.request.urlopen(url, timeout=90) as response:
                    payload = json.load(response)
                break
            except (urllib.error.URLError, TimeoutError) as exc:
                if attempt == 2:
                    raise RuntimeError(f"UniProt unreachable: {exc}") from exc
                time.sleep(2 * (attempt + 1))

        for entry in payload.get("results", []):
            genes = entry.get("genes") or [{}]
            symbol = genes[0].get("geneName", {}).get("value")
            name = (
                entry.get("proteinDescription", {})
                .get("recommendedName", {})
                .get("fullName", {})
                .get("value")
            )
            found[entry["primaryAccession"]] = {"gene": symbol, "name": name}
        print(f"  UniProt: {len(found)}/{len(accessions)}", flush=True)
    return found


def main() -> int:
    counts, split = counts_by_target()
    accessions = sorted(counts.index)
    print(f"{split}: {int(counts.sum())} pairs over {len(accessions)} targets")

    # Names already committed are reused; UniProt is queried only for
    # accessions we have never resolved. A rebuild that only needs to refresh
    # the counts should not depend on a network service being up, and the names
    # of 229 kinases do not change between runs.
    names: dict[str, dict[str, str]] = {}
    if OUT.exists():
        previous = json.loads(OUT.read_text(encoding="utf-8"))
        names = {r["accession"]: {"gene": r["gene"], "name": r["name"]}
                 for r in previous["targets"] if r.get("gene")}
        print(f"  reusing {len(names)} names already in {OUT.name}")
    unresolved = [a for a in accessions if a not in names]
    if unresolved:
        names.update(fetch_names(unresolved))

    missing = [a for a in accessions if a not in names or not names[a]["gene"]]
    if missing:
        raise RuntimeError(
            f"{len(missing)} accession(s) have no gene symbol: {missing[:8]}. "
            "Refusing to write a catalogue the interface would have to paper over."
        )

    rows = [
        {
            "accession": accession,
            "gene": names[accession]["gene"],
            "name": names[accession]["name"],
            "measured": int(counts[accession]),
            "fills_batch": bool(counts[accession] >= BATCH),
        }
        for accession in accessions
    ]
    rows.sort(key=lambda r: (-r["measured"], r["gene"]))

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(
        json.dumps(
            {
                "generated_by": "src/46_target_catalogue.py",
                "split": split,
                "source_names": "UniProt REST (rest.uniprot.org/uniprotkb)",
                "batch_size": BATCH,
                "n_targets": len(rows),
                "n_pairs": int(counts.sum()),
                "median_measured": int(counts.median()),
                "n_fills_batch": sum(r["fills_batch"] for r in rows),
                "targets": rows,
            },
            indent=1,
            ensure_ascii=False,
        )
        + "\n",
        encoding="utf-8",
    )
    print(
        f"wrote {OUT} - {len(rows)} targets, median {int(counts.median())} measured, "
        f"{sum(r['fills_batch'] for r in rows)} can fill a {BATCH}-row batch"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
