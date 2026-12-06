"""Non-covalent contacts between a drawn ligand and the receptor around it.

The pocket view draws a receptor and a ligand but says nothing about why the
two stay together. This module answers that with geometry, and with geometry
only: every contact below is a distance and, where the criterion has one, an
angle. None of it is measured, fitted or predicted, and none of it says the
pose is right -- applied to a wrong pose it will happily report a tidy set of
hydrogen bonds. The caption on the view carries that warning; this module
carries the numbers.

Why not a dependency. PLIP and ProLIF do this well, but both pull a protonation
stack (OpenBabel or PDBFixer plus OpenMM) that this project does not otherwise
need and that does not install cleanly on the machine the demo runs on. The
criteria here are the published ones those tools use, with the cutoffs stated
as constants, and the protein side is handled with residue templates rather
than a general protonation engine.

What the hydrogens are. The prepared receptors carry heavy atoms only, so a
donor's hydrogen has to be placed before any angle can be computed:

  * Determinate donors -- the backbone amide and the planar side-chain
    nitrogens -- have exactly one position per hydrogen given the heavy atoms
    around them, and those are built here.
  * Rotatable donors -- the hydroxyls of serine, threonine and tyrosine, and
    the lysine ammonium -- do not. Their hydrogen could be anywhere on a circle,
    so no angle is honest and the contact is reported as ``polar`` rather than
    ``hbond``, with a note saying why.
  * The ligand's hydrogens come from RDKit, placed on the pose's own
    coordinates, so ligand-donor angles are real.

Histidine is reported under both tautomers, because the crystal does not say
which one it is. That is stated in the contact's note rather than silently
chosen.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Iterable, Sequence

Vec = tuple[float, float, float]

# --------------------------------------------------------------- cutoffs
# The published criteria, in one place so a reader can check them against the
# literature rather than hunting through the code. Distances in angstrom,
# angles in degrees.

#: Donor-acceptor distance for a hydrogen bond, and the minimum D-H...A angle.
HBOND_DIST = 3.5
HBOND_ANGLE = 130.0
#: A complementary N/O/S pair close enough to matter but without a usable
#: angle: a rotatable donor, or an acceptor-acceptor pair bridged by something
#: not in the model. Reported as a polar contact, never as a hydrogen bond.
POLAR_DIST = 3.9
#: Apolar carbon to apolar carbon.
HYDROPHOBIC_DIST = 4.0
#: Ring-centroid separation, and the offset of one centroid from the other
#: ring's normal axis. Parallel and T-shaped stacking have different angles.
PISTACK_DIST = 5.5
PISTACK_OFFSET = 2.0
PISTACK_PARALLEL = 30.0
PISTACK_TSHAPE = 50.0
#: Charge centre to ring centroid.
PICATION_DIST = 6.0
PICATION_OFFSET = 2.0
#: Charge centre to charge centre.
SALTBRIDGE_DIST = 4.5
#: Halogen to acceptor, and the minimum C-X...A angle.
HALOGEN_DIST = 4.0
HALOGEN_ANGLE = 140.0
#: Receptor atoms further than this from every ligand atom cannot contribute to
#: any of the above, and are dropped before the pairwise work starts.
NEIGHBOURHOOD = 8.0

#: At most this many contacts of one kind for one residue. Without a cap a
#: single leucine packed against a ring contributes a dozen identical-looking
#: hydrophobic lines and the picture turns into a hairball.
PER_RESIDUE_CAP = {"hbond": 2, "polar": 2, "hydrophobic": 1, "pi_stack": 2,
                   "pi_cation": 1, "salt_bridge": 1, "halogen": 1}

# ------------------------------------------------------- residue templates

#: Side-chain hydrogen-bond donors whose hydrogen has one determinate position,
#: as (donor, roots): the hydrogen sits away from the mean direction of the
#: roots. Two roots means a bisector (sp2 ring NH, secondary amine), one root
#: means a planar amine whose two hydrogens are built in the plane of the root
#: and its own substituent.
DETERMINATE_DONORS: dict[str, tuple[tuple[str, tuple[str, ...]], ...]] = {
    "TRP": (("NE1", ("CD1", "CE2")),),
    "ASN": (("ND2", ("CG",)),),
    "GLN": (("NE2", ("CD",)),),
    "ARG": (("NE", ("CD", "CZ")), ("NH1", ("CZ",)), ("NH2", ("CZ",))),
    "HIS": (("ND1", ("CG", "CE1")), ("NE2", ("CD2", "CE1"))),
}

#: Donors whose hydrogen is free to rotate. Distance still means something,
#: the angle does not.
ROTATABLE_DONORS: dict[str, tuple[tuple[str, str], ...]] = {
    "SER": (("OG", "CB"),),
    "THR": (("OG1", "CB"),),
    "TYR": (("OH", "CZ"),),
    "LYS": (("NZ", "CE"),),
    "CYS": (("SG", "CB"),),
}

#: Side-chain acceptors. The backbone carbonyl is added for every residue.
SIDECHAIN_ACCEPTORS: dict[str, tuple[str, ...]] = {
    "ASP": ("OD1", "OD2"),
    "GLU": ("OE1", "OE2"),
    "ASN": ("OD1",),
    "GLN": ("OE1",),
    "SER": ("OG",),
    "THR": ("OG1",),
    "TYR": ("OH",),
    "HIS": ("ND1", "NE2"),
    "MET": ("SD",),
    "CYS": ("SG",),
}

#: Carbons (and the thioether sulfur) with no polar neighbour, which is what
#: makes a contact hydrophobic rather than merely close.
APOLAR: dict[str, tuple[str, ...]] = {
    "ALA": ("CB",),
    "ARG": ("CB", "CG"),
    "ASN": ("CB",),
    "ASP": ("CB",),
    "CYS": ("CB",),
    "GLN": ("CB", "CG"),
    "GLU": ("CB", "CG"),
    "HIS": ("CB",),
    "ILE": ("CB", "CG1", "CG2", "CD1"),
    "LEU": ("CB", "CG", "CD1", "CD2"),
    "LYS": ("CB", "CG", "CD"),
    "MET": ("CB", "CG", "SD", "CE"),
    "PHE": ("CB", "CG", "CD1", "CD2", "CE1", "CE2", "CZ"),
    "PRO": ("CB", "CG", "CD"),
    "THR": ("CG2",),
    "TRP": ("CB", "CG", "CD2", "CE3", "CZ2", "CZ3", "CH2"),
    "TYR": ("CB", "CG", "CD1", "CD2", "CE1", "CE2"),
    "VAL": ("CB", "CG1", "CG2"),
}

#: Aromatic rings, by residue. Tryptophan has two.
RINGS: dict[str, tuple[tuple[str, ...], ...]] = {
    "PHE": (("CG", "CD1", "CD2", "CE1", "CE2", "CZ"),),
    "TYR": (("CG", "CD1", "CD2", "CE1", "CE2", "CZ"),),
    "HIS": (("CG", "ND1", "CD2", "CE1", "NE2"),),
    "TRP": (("CG", "CD1", "NE1", "CE2", "CD2"),
            ("CD2", "CE2", "CE3", "CZ2", "CZ3", "CH2")),
}

#: Formally charged side-chain groups at physiological pH, as (atoms, sign).
CHARGED: dict[str, tuple[tuple[tuple[str, ...], int], ...]] = {
    "ARG": ((("NE", "CZ", "NH1", "NH2"), +1),),
    "LYS": ((("NZ",), +1),),
    "ASP": ((("OD1", "OD2"), -1),),
    "GLU": ((("OE1", "OE2"), -1),),
}

THREE_TO_TITLE = {
    "ALA": "Ala", "ARG": "Arg", "ASN": "Asn", "ASP": "Asp", "CYS": "Cys",
    "GLN": "Gln", "GLU": "Glu", "GLY": "Gly", "HIS": "His", "ILE": "Ile",
    "LEU": "Leu", "LYS": "Lys", "MET": "Met", "PHE": "Phe", "PRO": "Pro",
    "SER": "Ser", "THR": "Thr", "TRP": "Trp", "TYR": "Tyr", "VAL": "Val",
}

# --------------------------------------------------------------- geometry


def _sub(a: Vec, b: Vec) -> Vec:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _add(a: Vec, b: Vec) -> Vec:
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def _scale(a: Vec, k: float) -> Vec:
    return (a[0] * k, a[1] * k, a[2] * k)


def _dot(a: Vec, b: Vec) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(a: Vec, b: Vec) -> Vec:
    return (a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0])


def _norm(a: Vec) -> float:
    return math.sqrt(_dot(a, a))


def _unit(a: Vec) -> Vec | None:
    n = _norm(a)
    return None if n < 1e-6 else _scale(a, 1.0 / n)


def _dist(a: Vec, b: Vec) -> float:
    return _norm(_sub(a, b))


def _centroid(points: Sequence[Vec]) -> Vec:
    n = float(len(points))
    return (sum(p[0] for p in points) / n,
            sum(p[1] for p in points) / n,
            sum(p[2] for p in points) / n)


def _angle(a: Vec, vertex: Vec, c: Vec) -> float | None:
    """The a-vertex-c angle in degrees, or None if either arm has no length."""
    u, v = _unit(_sub(a, vertex)), _unit(_sub(c, vertex))
    if u is None or v is None:
        return None
    return math.degrees(math.acos(max(-1.0, min(1.0, _dot(u, v)))))


def _plane_normal(points: Sequence[Vec]) -> Vec | None:
    """A unit normal of the best plane through a ring.

    Taken from two in-plane vectors of the widest spread rather than from the
    first three atoms: three nearly collinear ring atoms give a cross product
    that is all rounding error.
    """
    c = _centroid(points)
    best: tuple[float, Vec] | None = None
    for i in range(len(points)):
        for j in range(i + 1, len(points)):
            n = _cross(_sub(points[i], c), _sub(points[j], c))
            size = _norm(n)
            if best is None or size > best[0]:
                best = (size, n)
    return None if best is None else _unit(best[1])


def _ring_offset(centre: Vec, other: Vec, normal: Vec) -> float:
    """How far `other` sits from the axis through `centre` along `normal`.

    Two rings can be 4 A apart and not stacked at all if one is off to the
    side; this is the quantity that tells those apart.
    """
    d = _sub(other, centre)
    along = _dot(d, normal)
    return math.sqrt(max(0.0, _dot(d, d) - along * along))


def _interplanar(n1: Vec, n2: Vec) -> float:
    """Angle between two ring planes, folded into 0-90 degrees."""
    a = math.degrees(math.acos(max(-1.0, min(1.0, abs(_dot(n1, n2))))))
    return a


# ------------------------------------------------------------ the protein


@dataclass(frozen=True)
class Residue:
    chain: str
    resi: int
    icode: str
    resn: str
    atoms: dict[str, Vec]

    @property
    def label(self) -> str:
        return f"{THREE_TO_TITLE.get(self.resn, self.resn.title())}{self.resi}{self.icode.strip()}"

    def get(self, *names: str) -> Vec | None:
        for name in names:
            if name in self.atoms:
                return self.atoms[name]
        return None

    def ring_points(self, names: Sequence[str]) -> list[Vec] | None:
        points = [self.atoms[n] for n in names if n in self.atoms]
        return points if len(points) == len(names) else None


def parse_receptor(pdb_text: str) -> list[Residue]:
    """Standard residues from a prepared receptor, in file order.

    HETATM is skipped on purpose: the crystal ligand, the waters and the ions
    are not what the pocket view calls the protein, and a crystal ligand left
    in would be reported as contacting the ligand drawn on top of it.
    Alternate locations other than the first are dropped.
    """
    residues: dict[tuple[str, int, str], dict[str, Vec]] = {}
    names: dict[tuple[str, int, str], str] = {}
    order: list[tuple[str, int, str]] = []

    for line in pdb_text.splitlines():
        if not line.startswith("ATOM"):
            continue
        altloc = line[16]
        if altloc not in (" ", "A"):
            continue
        name = line[12:16].strip()
        resn = line[17:20].strip()
        chain = line[21].strip() or "A"
        try:
            resi = int(line[22:26])
            xyz = (float(line[30:38]), float(line[38:46]), float(line[46:54]))
        except ValueError:
            continue
        key = (chain, resi, line[26])
        if key not in residues:
            residues[key] = {}
            names[key] = resn
            order.append(key)
        residues[key].setdefault(name, xyz)

    return [Residue(chain=k[0], resi=k[1], icode=k[2], resn=names[k], atoms=residues[k])
            for k in order]


def _backbone_amide_h(prev: Residue | None, res: Residue) -> Vec | None:
    """The one position the backbone N-H can occupy.

    The amide is planar, so the hydrogen lies opposite the mean of the two
    bonds the nitrogen already has: to its own CA and to the previous
    residue's carbonyl carbon. Proline has no amide hydrogen, and the first
    residue of a chain has no previous carbon to place one from.
    """
    if res.resn == "PRO" or prev is None:
        return None
    n, ca, c_prev = res.get("N"), res.get("CA"), prev.get("C")
    if n is None or ca is None or c_prev is None:
        return None
    if _dist(n, c_prev) > 2.0:  # a chain break, not a peptide bond
        return None
    a, b = _unit(_sub(n, ca)), _unit(_sub(n, c_prev))
    if a is None or b is None:
        return None
    d = _unit(_add(a, b))
    return None if d is None else _add(n, _scale(d, 1.0))


def _planar_amine_h(donor: Vec, root: Vec, root_partner: Vec | None) -> list[Vec]:
    """The two hydrogens of a planar NH2, in the plane of its substituents.

    `root` is the carbon the nitrogen hangs off; `root_partner` is any other
    atom bonded to that carbon, which fixes the plane. Without a partner the
    plane is undefined and nothing is placed -- better no angle than an angle
    computed from an arbitrary plane.
    """
    if root_partner is None:
        return []
    out_dir = _unit(_sub(donor, root))
    normal = _unit(_cross(_sub(donor, root), _sub(root_partner, root)))
    if out_dir is None or normal is None:
        return []
    side = _unit(_cross(normal, out_dir))
    if side is None:
        return []
    # +-60 degrees off the N-C axis, in plane: the sp2 geometry.
    half = math.radians(60.0)
    return [
        _add(donor, _scale(_add(_scale(out_dir, math.cos(half)),
                                _scale(side, math.sin(half))), 1.0)),
        _add(donor, _scale(_add(_scale(out_dir, math.cos(half)),
                                _scale(side, -math.sin(half))), 1.0)),
    ]


def _bisector_h(donor: Vec, roots: Sequence[Vec]) -> Vec | None:
    """The hydrogen of a secondary amine: opposite the mean of its two bonds."""
    dirs = [_unit(_sub(donor, r)) for r in roots]
    if any(d is None for d in dirs):
        return None
    total = (0.0, 0.0, 0.0)
    for d in dirs:
        total = _add(total, d)  # type: ignore[arg-type]
    u = _unit(total)
    return None if u is None else _add(donor, _scale(u, 1.0))


@dataclass
class ProteinDonor:
    res: Residue
    atom: str
    pos: Vec
    #: Built hydrogen positions. Empty means the hydrogen is free to rotate and
    #: no angle may be claimed.
    hydrogens: list[Vec]
    note: str | None


def protein_donors(residues: Sequence[Residue]) -> list[ProteinDonor]:
    """Every hydrogen-bond donor of the chain, with hydrogens where they exist."""
    out: list[ProteinDonor] = []
    for i, res in enumerate(residues):
        prev = residues[i - 1] if i > 0 and residues[i - 1].chain == res.chain else None
        n = res.get("N")
        if n is not None:
            h = _backbone_amide_h(prev, res)
            if h is not None:
                out.append(ProteinDonor(res, "N", n, [h], "backbone amide"))

        for atom, roots in DETERMINATE_DONORS.get(res.resn, ()):
            pos = res.get(atom)
            if pos is None:
                continue
            if len(roots) == 2:
                root_pos = [res.get(r) for r in roots]
                if any(p is None for p in root_pos):
                    continue
                h = _bisector_h(pos, root_pos)  # type: ignore[arg-type]
                hs = [h] if h is not None else []
            else:
                root = res.get(roots[0])
                partner = {"ASN": "OD1", "GLN": "OE1", "ARG": "NE"}.get(res.resn)
                hs = _planar_amine_h(pos, root, res.get(partner) if partner else None) \
                    if root is not None else []
            note = "tautomer assumed" if res.resn == "HIS" else None
            out.append(ProteinDonor(res, atom, pos, hs, note))

        for atom, root in ROTATABLE_DONORS.get(res.resn, ()):
            pos = res.get(atom)
            if pos is not None and res.get(root) is not None:
                out.append(ProteinDonor(res, atom, pos, [], "rotatable donor"))

    return out


def protein_acceptors(residues: Sequence[Residue]) -> list[tuple[Residue, str, Vec]]:
    out: list[tuple[Residue, str, Vec]] = []
    for res in residues:
        o = res.get("O", "OXT")
        if o is not None:
            out.append((res, "O", o))
        for atom in SIDECHAIN_ACCEPTORS.get(res.resn, ()):
            pos = res.get(atom)
            if pos is not None:
                out.append((res, atom, pos))
    return out


# ------------------------------------------------------------- the ligand


@dataclass
class Ligand:
    """The drawn ligand, typed by RDKit on its own coordinates.

    Indices are positions in the molblock's atom block, which is also the order
    3Dmol parses them in, so the viewer can map them back without a lookup
    table. Hydrogens added here are appended after the heavy atoms and never
    renumber them.
    """
    #: Heavy-atom count. Positions past this index are the hydrogens RDKit
    #: added, which exist for the angles and are never drawn or reported.
    n_heavy: int
    positions: list[Vec]
    donors: list[tuple[int, list[Vec]]]
    acceptors: list[int]
    apolar: list[int]
    halogens: list[tuple[int, int]]
    rings: list[list[int]]
    cations: list[list[int]]
    anions: list[list[int]]

    def point(self, idx: Iterable[int]) -> Vec:
        return _centroid([self.positions[i] for i in idx])


def parse_ligand(molblock: str) -> Ligand:
    """Type the ligand. Raises ValueError when the block is not chemistry."""
    from rdkit import Chem

    mol = Chem.MolFromMolBlock(molblock, removeHs=True)
    if mol is None:
        raise ValueError("could not parse the MOL block")
    if mol.GetNumConformers() == 0:
        raise ValueError("the MOL block carries no 3D coordinates")

    n_heavy = mol.GetNumAtoms()
    with_h = Chem.AddHs(mol, addCoords=True)
    conf = with_h.GetConformer()
    positions: list[Vec] = []
    for i in range(with_h.GetNumAtoms()):
        p = conf.GetAtomPosition(i)
        positions.append((p.x, p.y, p.z))

    donors: list[tuple[int, list[Vec]]] = []
    acceptors: list[int] = []
    apolar: list[int] = []
    halogens: list[tuple[int, int]] = []

    for atom in with_h.GetAtoms():
        idx = atom.GetIdx()
        if idx >= n_heavy:
            continue
        sym = atom.GetSymbol()
        neighbours = list(atom.GetNeighbors())
        if sym in ("N", "O", "S"):
            hs = [positions[n.GetIdx()] for n in neighbours if n.GetSymbol() == "H"]
            if hs:
                donors.append((idx, hs))
            # An sp3 or aromatic nitrogen with a full valence and a positive
            # charge has no lone pair to offer; everything else does.
            if not (sym == "N" and atom.GetFormalCharge() > 0 and not hs):
                acceptors.append(idx)
        elif sym in ("C",):
            if all(n.GetSymbol() not in ("N", "O") for n in neighbours):
                apolar.append(idx)
        elif sym in ("F", "Cl", "Br", "I"):
            carbons = [n.GetIdx() for n in neighbours if n.GetSymbol() == "C"]
            if carbons and sym != "F":  # fluorine makes no useful halogen bond
                halogens.append((idx, carbons[0]))
            apolar.append(idx)

    rings = [list(ring) for ring in with_h.GetRingInfo().AtomRings()
             if all(with_h.GetAtomWithIdx(i).GetIsAromatic() for i in ring)]

    cations: list[list[int]] = []
    anions: list[list[int]] = []
    # Formal charges first; then the groups that carry one at physiological pH
    # whatever the drawing says, which is where most ligand salt bridges live.
    for atom in with_h.GetAtoms():
        if atom.GetIdx() >= n_heavy:
            continue
        if atom.GetFormalCharge() > 0:
            cations.append([atom.GetIdx()])
        elif atom.GetFormalCharge() < 0:
            anions.append([atom.GetIdx()])
    for smarts, bucket in (("[NX3;H2,H1,H0;!$(N=*);!$(N-[!#6;!#1])][CX4]", cations),
                           ("[CX3](=O)[OX2H1,OX1-]", anions),
                           ("[$([SX4](=O)(=O)[OX2H1,OX1-])]", anions)):
        patt = Chem.MolFromSmarts(smarts)
        if patt is None:
            continue
        for match in with_h.GetSubstructMatches(patt):
            group = [i for i in match if i < n_heavy]
            if group and group not in bucket:
                bucket.append(group)

    return Ligand(n_heavy=n_heavy, positions=positions, donors=donors,
                  acceptors=acceptors, apolar=apolar, halogens=halogens,
                  rings=rings, cations=cations, anions=anions)


# ------------------------------------------------------------- detection


@dataclass
class Contact:
    kind: str
    res: Residue
    distance: float
    angle: float | None
    protein: Vec
    ligand: Vec
    protein_atom: str | None
    ligand_atoms: list[int]
    note: str | None

    def to_json(self) -> dict:
        return {
            "kind": self.kind,
            "chain": self.res.chain,
            "resi": self.res.resi,
            "resn": self.res.resn,
            "label": self.res.label,
            "distance": round(self.distance, 2),
            "angle": None if self.angle is None else round(self.angle, 1),
            "protein": [round(c, 3) for c in self.protein],
            "ligand": [round(c, 3) for c in self.ligand],
            "protein_atom": self.protein_atom,
            "ligand_atoms": self.ligand_atoms,
            "note": self.note,
        }


def _near_residues(residues: Sequence[Residue], ligand: Ligand) -> list[Residue]:
    """Residues with an atom within NEIGHBOURHOOD of any ligand heavy atom."""
    points = ligand.positions[:ligand.n_heavy]
    lo = [min(p[i] for p in points) - NEIGHBOURHOOD for i in range(3)]
    hi = [max(p[i] for p in points) + NEIGHBOURHOOD for i in range(3)]
    limit = NEIGHBOURHOOD * NEIGHBOURHOOD
    out = []
    for res in residues:
        for pos in res.atoms.values():
            if not all(lo[i] <= pos[i] <= hi[i] for i in range(3)):
                continue
            if any(_dot(_sub(pos, p), _sub(pos, p)) <= limit for p in points):
                out.append(res)
                break
    return out


def _best_hydrogen_angle(donor: Vec, hydrogens: Sequence[Vec],
                         acceptor: Vec) -> float | None:
    """The most favourable D-H...A angle over the hydrogens offered."""
    angles = [a for a in (_angle(donor, h, acceptor) for h in hydrogens) if a is not None]
    return max(angles) if angles else None


def detect(receptor_pdb: str, molblock: str) -> dict:
    """Every contact between the ligand in `molblock` and the chain around it."""
    ligand = parse_ligand(molblock)
    residues = _near_residues(parse_receptor(receptor_pdb), ligand)
    found: list[Contact] = []

    donors = protein_donors(residues)
    acceptors = protein_acceptors(residues)

    # --- hydrogen bonds and polar contacts, protein donor -> ligand acceptor
    for d in donors:
        for idx in ligand.acceptors:
            pos = ligand.positions[idx]
            dist = _dist(d.pos, pos)
            if dist > POLAR_DIST:
                continue
            angle = _best_hydrogen_angle(d.pos, d.hydrogens, pos)
            if angle is not None and dist <= HBOND_DIST and angle >= HBOND_ANGLE:
                found.append(Contact("hbond", d.res, dist, angle, d.pos, pos,
                                     d.atom, [idx], d.note))
            elif not d.hydrogens:
                found.append(Contact("polar", d.res, dist, None, d.pos, pos,
                                     d.atom, [idx], d.note))

    # --- hydrogen bonds and polar contacts, ligand donor -> protein acceptor
    for idx, hs in ligand.donors:
        pos = ligand.positions[idx]
        for res, atom, apos in acceptors:
            dist = _dist(pos, apos)
            if dist > POLAR_DIST:
                continue
            angle = _best_hydrogen_angle(pos, hs, apos)
            if angle is not None and dist <= HBOND_DIST and angle >= HBOND_ANGLE:
                found.append(Contact("hbond", res, dist, angle, apos, pos,
                                     atom, [idx], "ligand donor"))

    # --- hydrophobic
    for res in residues:
        for atom in APOLAR.get(res.resn, ()):
            apos = res.get(atom)
            if apos is None:
                continue
            for idx in ligand.apolar:
                dist = _dist(apos, ligand.positions[idx])
                if dist <= HYDROPHOBIC_DIST:
                    found.append(Contact("hydrophobic", res, dist, None, apos,
                                         ligand.positions[idx], atom, [idx], None))

    # --- pi stacking and pi-cation
    for res in residues:
        for names in RINGS.get(res.resn, ()):
            points = res.ring_points(names)
            if points is None:
                continue
            centre = _centroid(points)
            normal = _plane_normal(points)
            if normal is None:
                continue
            for ring in ligand.rings:
                lig_points = [ligand.positions[i] for i in ring]
                lig_centre = _centroid(lig_points)
                lig_normal = _plane_normal(lig_points)
                if lig_normal is None:
                    continue
                dist = _dist(centre, lig_centre)
                if dist > PISTACK_DIST:
                    continue
                offset = min(_ring_offset(centre, lig_centre, normal),
                             _ring_offset(lig_centre, centre, lig_normal))
                if offset > PISTACK_OFFSET:
                    continue
                angle = _interplanar(normal, lig_normal)
                if angle <= PISTACK_PARALLEL:
                    note = "parallel"
                elif angle >= PISTACK_TSHAPE:
                    note = "T-shaped"
                else:
                    continue
                found.append(Contact("pi_stack", res, dist, angle, centre,
                                     lig_centre, None, list(ring), note))
            for group in ligand.cations:
                lig_centre = ligand.point(group)
                dist = _dist(centre, lig_centre)
                if dist <= PICATION_DIST and \
                        _ring_offset(centre, lig_centre, normal) <= PICATION_OFFSET:
                    found.append(Contact("pi_cation", res, dist, None, centre,
                                         lig_centre, None, list(group),
                                         "ligand cation over a protein ring"))

        for atoms, sign in CHARGED.get(res.resn, ()):
            group = res.ring_points(atoms)
            if group is None:
                continue
            centre = _centroid(group)
            for ring in ligand.rings:
                if sign <= 0:
                    continue
                lig_points = [ligand.positions[i] for i in ring]
                lig_centre = _centroid(lig_points)
                lig_normal = _plane_normal(lig_points)
                if lig_normal is None:
                    continue
                dist = _dist(centre, lig_centre)
                if dist <= PICATION_DIST and \
                        _ring_offset(lig_centre, centre, lig_normal) <= PICATION_OFFSET:
                    found.append(Contact("pi_cation", res, dist, None, centre,
                                         lig_centre, atoms[0], list(ring),
                                         "charged side chain over a ligand ring"))
            for lig_group in (ligand.anions if sign > 0 else ligand.cations):
                lig_centre = ligand.point(lig_group)
                dist = _dist(centre, lig_centre)
                if dist <= SALTBRIDGE_DIST:
                    found.append(Contact("salt_bridge", res, dist, None, centre,
                                         lig_centre, atoms[0], list(lig_group),
                                         "opposite formal charges"))

    # --- halogen bonds
    for idx, carbon in ligand.halogens:
        pos = ligand.positions[idx]
        for res, atom, apos in acceptors:
            dist = _dist(pos, apos)
            if dist > HALOGEN_DIST:
                continue
            angle = _angle(ligand.positions[carbon], pos, apos)
            if angle is not None and angle >= HALOGEN_ANGLE:
                found.append(Contact("halogen", res, dist, angle, apos, pos,
                                     atom, [idx], None))

    contacts = _trim(found)
    return {
        "n_contacts": len(contacts),
        "contacts": [c.to_json() for c in contacts],
        "residues": _residue_summary(contacts),
    }


def _trim(found: Sequence[Contact]) -> list[Contact]:
    """Keep the shortest few contacts of each kind per residue.

    A hydrogen bond that is also within the polar cutoff is one contact, not
    two, so the weaker label is dropped wherever the stronger one already
    covers the same pair of atoms.
    """
    strong = {(c.res.chain, c.res.resi, c.protein_atom, tuple(c.ligand_atoms))
              for c in found if c.kind == "hbond"}
    kept: dict[tuple[str, int, str], list[Contact]] = {}
    for c in sorted(found, key=lambda c: c.distance):
        if c.kind == "polar" and \
                (c.res.chain, c.res.resi, c.protein_atom, tuple(c.ligand_atoms)) in strong:
            continue
        bucket = kept.setdefault((c.res.chain, c.res.resi, c.kind), [])
        if len(bucket) < PER_RESIDUE_CAP.get(c.kind, 1):
            bucket.append(c)
    out = [c for bucket in kept.values() for c in bucket]
    out.sort(key=lambda c: (c.res.chain, c.res.resi, c.kind, c.distance))
    return out


def _residue_summary(contacts: Sequence[Contact]) -> list[dict]:
    seen: dict[tuple[str, int], dict] = {}
    for c in contacts:
        entry = seen.setdefault((c.res.chain, c.res.resi), {
            "chain": c.res.chain, "resi": c.res.resi, "resn": c.res.resn,
            "label": c.res.label, "kinds": [],
        })
        if c.kind not in entry["kinds"]:
            entry["kinds"].append(c.kind)
    return [seen[k] for k in sorted(seen)]
