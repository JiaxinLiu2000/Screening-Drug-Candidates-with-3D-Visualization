"""Extract real 3D coordinates for the mockup's structure panels.

The mockup must not draw an invented molecule. Everything written here comes
from a committed file or from RDKit run locally:

* `pocket`  - EGFR kinase domain from `data/raw/1M17.pdb`, the residues lining
              the ATP site, plus the co-crystallised ligand AQ4 (29 atoms).
              This is an experimentally determined bound pose, so it is the one
              honest answer to "why does a molecule bind here".
* `ligand`  - the AQ4 atoms and bonds, same file, same coordinates.
* `query`   - an RDKit ETKDG conformer of a molecule from the fixture. This is
              a *generated* conformer, NOT a docked pose; the interface has to
              say so. It exists to show the molecule's shape next to the
              pocket's shape, not to claim a binding geometry.
* `attribution` - per-atom toxicity attribution from the running backend,
              indexed to the same atom order as `query`.

Run with the backend live on 127.0.0.1:8000:

    .venv/Scripts/python.exe docs/frontend/mockup/make_geometry.py
"""

from __future__ import annotations

import json
import pathlib
import sys
import urllib.parse
import urllib.request

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "src"))

from rdkit import Chem  # noqa: E402
from rdkit.Chem import AllChem  # noqa: E402

API = "http://127.0.0.1:8000"
PDB = ROOT / "data" / "raw" / "1M17.pdb"
OUT = pathlib.Path(__file__).with_name("geometry.json")
POCKET_RADIUS = 6.0          # angstrom from any ligand atom
LIGAND_RESNAME = "AQ4"

# Covalent radii, enough to infer bonds in a ligand whose PDB record has no
# CONECT lines for every pair. Angstrom.
RADII = {"C": 0.76, "N": 0.71, "O": 0.66, "S": 1.05, "F": 0.57,
         "CL": 1.02, "BR": 1.20, "P": 1.07, "H": 0.31}


def parse_pdb(path: pathlib.Path):
    protein, ligand = [], []
    for line in path.read_text(encoding="utf-8").splitlines():
        tag = line[:6]
        if tag not in ("ATOM  ", "HETATM"):
            continue
        resname = line[17:20].strip()
        if tag == "HETATM" and resname != LIGAND_RESNAME:
            continue           # waters and ions are not the explanation
        atom = {
            "name": line[12:16].strip(),
            "element": (line[76:78].strip() or line[12:16].strip()[:1]).upper(),
            "resname": resname,
            "resseq": int(line[22:26]),
            "xyz": [float(line[30:38]), float(line[38:46]), float(line[46:54])],
        }
        (ligand if tag == "HETATM" else protein).append(atom)
    return protein, ligand


def infer_bonds(atoms, tolerance: float = 0.45):
    """Pairs whose distance is within the sum of covalent radii."""
    xyz = np.array([a["xyz"] for a in atoms])
    radii = np.array([RADII.get(a["element"], 0.77) for a in atoms])
    bonds = []
    for i in range(len(atoms)):
        d = np.linalg.norm(xyz[i + 1:] - xyz[i], axis=1)
        limit = radii[i] + radii[i + 1:] + tolerance
        for offset in np.nonzero(d <= limit)[0]:
            bonds.append([i, int(i + 1 + offset)])
    return bonds


def pocket_near(protein, ligand, radius: float):
    """Residues with any atom within `radius` of any ligand atom.

    Whole residues, not loose atoms: a half-drawn side chain reads as a broken
    structure rather than as a pocket wall.
    """
    lig = np.array([a["xyz"] for a in ligand])
    keep: set[tuple[str, int]] = set()
    for atom in protein:
        d = np.linalg.norm(lig - np.array(atom["xyz"]), axis=1).min()
        if d <= radius:
            keep.add((atom["resname"], atom["resseq"]))
    selected = [a for a in protein if (a["resname"], a["resseq"]) in keep]
    return selected, sorted(keep, key=lambda r: r[1])


def conformer(smiles: str):
    mol = Chem.MolFromSmiles(smiles)
    if mol is None:
        raise SystemExit(f"RDKit cannot parse {smiles!r}")
    mol = Chem.AddHs(mol)
    params = AllChem.ETKDGv3()
    params.randomSeed = 0xF00D          # fixed, so the figure is reproducible
    if AllChem.EmbedMolecule(mol, params) != 0:
        raise SystemExit("ETKDG failed to embed a conformer")
    AllChem.MMFFOptimizeMolecule(mol)
    mol = Chem.RemoveHs(mol)
    pos = mol.GetConformer().GetPositions()
    atoms = [{"element": a.GetSymbol().upper(),
              "aromatic": a.GetIsAromatic(),
              "xyz": [round(float(v), 3) for v in pos[a.GetIdx()]]}
             for a in mol.GetAtoms()]
    bonds = [[b.GetBeginAtomIdx(), b.GetEndAtomIdx(),
              str(b.GetBondType())] for b in mol.GetBonds()]
    return atoms, bonds


def fetch_molecule(smiles: str) -> dict:
    url = f"{API}/api/molecule?smiles={urllib.parse.quote(smiles)}"
    with urllib.request.urlopen(url, timeout=120) as r:
        return json.load(r)


def fetch_svg(smiles: str) -> str:
    url = f"{API}/api/molecule/svg?smiles={urllib.parse.quote(smiles)}"
    with urllib.request.urlopen(url, timeout=120) as r:
        return r.read().decode("utf-8")


def main() -> None:
    fixture = json.loads((OUT.with_name("fixture.json")).read_text(encoding="utf-8"))
    rows = fixture["screen"]["result"]["rows"]
    # Must be the row the molecule page actually names. The directions'
    # shared data (`directions/index.js`) labels its focus row MOL-003, which
    # is `input_index` 2. Picking "the highest affinity in the batch" here
    # instead drew row 28's structure under row 3's numbers -- the one failure
    # mode this whole project is built to avoid, a reader matching a result to
    # the wrong molecule.
    FOCUS_INDEX = 2
    row = next((r for r in rows if r["input_index"] == FOCUS_INDEX), None)
    if row is None:
        raise SystemExit(f"fixture has no row with input_index {FOCUS_INDEX}")
    if row.get("affinity_kiba_score") is None:
        raise SystemExit(f"row {FOCUS_INDEX} has no affinity score")
    smiles = row["smiles"]
    print(f"query molecule: MOL-{FOCUS_INDEX + 1:03d} "
          f"(input_index {FOCUS_INDEX}), affinity {row['affinity_kiba_score']}")

    protein, ligand = parse_pdb(PDB)
    print(f"1M17: {len(protein)} protein atoms, {len(ligand)} {LIGAND_RESNAME} atoms")
    pocket_atoms, residues = pocket_near(protein, ligand, POCKET_RADIUS)
    print(f"pocket within {POCKET_RADIUS} A: {len(pocket_atoms)} atoms in "
          f"{len(residues)} residues")

    q_atoms, q_bonds = conformer(smiles)
    print(f"ETKDG conformer: {len(q_atoms)} heavy atoms, {len(q_bonds)} bonds")

    detail = fetch_molecule(smiles)
    svg = fetch_svg(smiles)
    print(f"backend: {len(svg)} bytes of SVG, "
          f"attribution keys {list(detail.get('attribution', {}))[:4]}")

    # Whether the affinity numbers in the fixture came from a model that had
    # not seen these molecules. Derived from the fixture rather than set by
    # hand: `make_fixture.py` records which model the backend served, and a
    # constant maintained here would go stale the moment the backend changed.
    served = (fixture.get("served_affinity_model")
              or fixture.get("api_health", {}).get("affinity_model"))
    PREDICTIONS_ARE_COLD_DRUG = served == "affinity_extra_trees_cold"
    if not PREDICTIONS_ARE_COLD_DRUG:
        print(f"affinity predictions came from {served or 'an unrecorded model'}"
              f"; measured values withheld (see the comment in batch_rows)")

    # The whole batch, not just the focus row. The mockup used to carry six
    # rows hand-copied from a brief, which forced every direction to print
    # "另 47 行,样稿未列" -- the page telling the reader it was an unfinished
    # draft. All 53 rows are right here in the fixture, so there is nothing to
    # apologise for.
    meta_by_index = {i: m for i, m in enumerate(fixture["sample_meta"])}
    batch_rows = []
    for r in rows:
        i = r["input_index"]
        m = meta_by_index.get(i, {})
        d = r.get("descriptors") or {}
        tox = r.get("applicability_toxicity") or {}
        batch_rows.append({
            "id": f"MOL-{i + 1:03d}",
            "index": i,
            "error": r.get("error"),
            "bind": r.get("affinity_kiba_score"),
            "risk": r.get("toxicity_risk_max"),
            "dist": tox.get("nn_tanimoto"),
            "trust": bool(tox.get("in_domain")),
            "mw": d.get("mol_weight"),
            "clogp": d.get("clogp"),
            "tpsa": d.get("tpsa"),
            "origin": m.get("origin"),
            # Measured affinity is withheld unless the prediction beside it
            # came from a model that has not seen the molecule.
            #
            # `fixture.json` is scored by whatever the backend currently
            # serves. While that is `affinity_frozen_mlp` -- trained on the
            # random *pair* split, which contains every one of these molecules
            # -- predicted and measured agree to ~0.01, and the "揭晓实测值"
            # toggle would show near-perfect accuracy to a reader who has just
            # been told the molecules are unseen. That is recall, not skill,
            # and showing it would be the single most misleading thing this
            # prototype could do. The field returns once the cold-drug model is
            # the one producing the predictions.
            "measured": (m.get("measured_affinity")
                         if PREDICTIONS_ARE_COLD_DRUG else None),
            "measured_withheld": not PREDICTIONS_ARE_COLD_DRUG,
        })
    n_control = sum(1 for r in batch_rows if r["origin"] == "control")
    print(f"batch: {len(batch_rows)} rows "
          f"({sum(r['trust'] for r in batch_rows)} trusted, "
          f"{n_control} controls)")

    payload = {
        "generated_by": "docs/frontend/mockup/make_geometry.py",
        "provenance": {
            "pocket": f"data/raw/1M17.pdb, residues within {POCKET_RADIUS} A "
                      f"of {LIGAND_RESNAME}; experimental coordinates",
            "ligand": f"{LIGAND_RESNAME} from the same crystal structure; this "
                      f"IS a bound pose",
            "query": "RDKit ETKDGv3 conformer, seed 0xF00D, MMFF-optimised. "
                     "NOT a docked pose. Shown for shape, not geometry.",
            "attribution": "GET /api/molecule, same atom order as `query`",
        },
        "batch": {
            "target_id": fixture["target_id"],
            "split": fixture["split"],
            "seed": fixture["seed"],
            "n_input": fixture["screen"]["result"]["n_input"],
            "n_in_domain": fixture["screen"]["result"]["n_in_domain"],
            "n_control": n_control,
            "domain_threshold": fixture["screen"]["result"]["domain_threshold"],
            "rows": batch_rows,
        },
        "query": {
            "smiles": smiles,
            "input_index": row["input_index"],
            # The label the mockup prints for this row. Carried so the figure
            # and the caption cannot describe different molecules; the
            # renderer refuses to draw if it disagrees with the page.
            "row_label": f"MOL-{FOCUS_INDEX + 1:03d}",
            "affinity_kiba_score": row["affinity_kiba_score"],
            "toxicity_risk_max": row["toxicity_risk_max"],
            # Per-endpoint probabilities, so the 12 bars show the real values
            # instead of placeholder lengths. `toxicity_primary` says which of
            # the two the interface should read.
            "toxicity_primary": fixture["screen"]["result"]["toxicity_primary"],
            "toxicity_calibrated": row["toxicity_calibrated"],
            "toxicity_raw": row["toxicity_raw"],
            "endpoints": fixture["screen"]["result"]["endpoints"],
            "applicability": {
                "toxicity": row["applicability_toxicity"],
                "affinity": row["applicability_affinity"],
            },
            "descriptors": row["descriptors"],
            "atoms": q_atoms,
            "bonds": q_bonds,
            "svg": svg,
            "attribution": detail.get("attribution"),
        },
        "pocket": {
            "pdb_id": "1M17",
            "uniprot": "P00533",
            "residues": [{"resname": r, "resseq": n} for r, n in residues],
            "atoms": [{"name": a["name"], "element": a["element"],
                       "resname": a["resname"], "resseq": a["resseq"],
                       "xyz": [round(v, 3) for v in a["xyz"]]}
                      for a in pocket_atoms],
        },
        "ligand": {
            "resname": LIGAND_RESNAME,
            "atoms": [{"name": a["name"], "element": a["element"],
                       "xyz": [round(v, 3) for v in a["xyz"]]}
                      for a in ligand],
            "bonds": infer_bonds(ligand),
        },
        # The target grid needs the protein list, and file:// forbids fetching
        # fixture.json, so it rides along in the one script the page loads.
        "catalogue": fixture["catalogue"],
    }
    blob = json.dumps(payload, indent=1)
    OUT.write_text(blob, encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size / 1000:.0f} KB)")

    # The mockup is opened over file://, where fetch() is blocked as
    # cross-origin, so the same payload also ships as a script that assigns a
    # global. The JSON stays as the readable artefact.
    js = OUT.with_suffix(".js")
    js.write_text("window.GEOM = " + blob + ";\n", encoding="utf-8")
    print(f"wrote {js} ({js.stat().st_size / 1000:.0f} KB)")


if __name__ == "__main__":
    main()
