"""Build the 50-molecule demo set served by the launch screen.

Why a committed file and not a hard-coded list in the interface: a SMILES
string typed into a TypeScript file is a structure nobody checks. Here every
one of the 50 comes from PubChem by name, is parsed by RDKit, and is written
out with the InChIKey RDKit computes for it -- which is the key the pose cache
(`results/demo_poses/`, built by `src/57_prebuild_demo_poses.py`) and the
backend's archived-pose lookup both use. A name/structure mismatch would show
up during a demo as the wrong molecule in the pocket, with the right label
under it.

The set is 40 kinase inhibitors + 10 non-kinase controls, and the split is the
point of it:

  * `egfr`    -- marketed or clinical EGFR/HER2 inhibitors. This is what the
                 3POZ receptor is for, so these are the ones that get a
                 prebuilt pose.
  * `kinase`  -- inhibitors of other kinases. Same chemotype family, wrong
                 target: useful for showing that the affinity column moves.
  * `control` -- marketed non-kinase drugs. They exist so a demo can show what
                 an out-of-domain molecule looks like, and they deliberately
                 get **no** prebuilt pose: docking aspirin into EGFR produces
                 a perfectly rendered picture of nothing.

Usage:

    python src/56_demo_examples.py            # fetch and write
    python src/56_demo_examples.py --check    # verify the committed file only

Needs network for the fetch (PubChem PUG REST, one request per molecule,
throttled). `--check` is offline.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "processed" / "demo_examples.json"

PUBCHEM = "https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/{}/property/SMILES,InChIKey/JSON"

#: PubChem is polite about 5 requests/second; this is one every 0.25 s.
THROTTLE_S = 0.25

#: name, Chinese name, group, one-line note.
#: The notes are what the demo operator reads out loud, so they say what the
#: molecule is *for*, not what it is made of.
CURATED: list[tuple[str, str, str, str]] = [
    # ---------------------------------------------------- EGFR / HER2 (24)
    ("Gefitinib", "吉非替尼", "egfr", "第一代可逆 EGFR 抑制剂，1M17/4HJO 参照化学型"),
    ("Erlotinib", "厄洛替尼", "egfr", "第一代，1M17 与 4HJO 共晶里的那个配体"),
    ("Afatinib", "阿法替尼", "egfr", "第二代不可逆，共价结合 Cys797"),
    ("Osimertinib", "奥希替尼", "egfr", "第三代，针对 T790M 耐药突变"),
    ("Lapatinib", "拉帕替尼", "egfr", "EGFR/HER2 双靶，结合非活性构象"),
    ("Neratinib", "来那替尼", "egfr", "不可逆泛 HER 抑制剂"),
    ("Dacomitinib", "达可替尼", "egfr", "第二代不可逆泛 HER"),
    ("Icotinib", "埃克替尼", "egfr", "国产第一代 EGFR 抑制剂"),
    ("Vandetanib", "凡德他尼", "egfr", "EGFR/VEGFR2/RET 多靶"),
    ("Brigatinib", "布格替尼", "egfr", "ALK/EGFR 双活性"),
    ("Mobocertinib", "莫博赛替尼", "egfr", "针对 EGFR 20 号外显子插入"),
    ("Rociletinib", "罗西替尼", "egfr", "第三代候选药，临床开发终止"),
    ("Olmutinib", "奥莫替尼", "egfr", "第三代，韩国批准"),
    ("Poziotinib", "波齐替尼", "egfr", "泛 HER 不可逆，20 号外显子插入"),
    ("Pyrotinib", "吡咯替尼", "egfr", "国产不可逆泛 HER"),
    ("Tucatinib", "图卡替尼", "egfr", "HER2 高选择性，几乎不碰 EGFR"),
    ("Canertinib", "卡奈替尼", "egfr", "早期泛 HER 不可逆（CI-1033）"),
    ("Pelitinib", "培利替尼", "egfr", "共价 EGFR 抑制剂（EKB-569）"),
    ("Sapitinib", "萨匹替尼", "egfr", "可逆泛 HER（AZD8931）"),
    ("Tyrphostin AG 1478", "AG-1478", "egfr", "经典 EGFR 工具化合物"),
    ("WZ4002", "WZ4002", "egfr", "首个 T790M 选择性共价探针"),
    ("Naquotinib", "那奎替尼", "egfr", "第三代候选（ASP8273）"),
    ("Varlitinib", "伐利替尼", "egfr", "可逆 EGFR/HER2 双靶"),
    ("Simotinib", "希米替尼", "egfr", "国产 EGFR 抑制剂"),
    # ---------------------------------------------------- 其他激酶 (16)
    ("Imatinib", "伊马替尼", "kinase", "BCR-ABL，激酶药的原型"),
    ("Dasatinib", "达沙替尼", "kinase", "BCR-ABL/SRC，结合活性构象"),
    ("Nilotinib", "尼洛替尼", "kinase", "BCR-ABL，II 型结合"),
    ("Bosutinib", "博舒替尼", "kinase", "BCR-ABL/SRC，喹啉腈骨架"),
    ("Sunitinib", "舒尼替尼", "kinase", "多靶 VEGFR/PDGFR"),
    ("Sorafenib", "索拉非尼", "kinase", "RAF/VEGFR，II 型"),
    ("Pazopanib", "帕唑帕尼", "kinase", "VEGFR/PDGFR/KIT"),
    ("Crizotinib", "克唑替尼", "kinase", "ALK/MET/ROS1"),
    ("Ceritinib", "色瑞替尼", "kinase", "第二代 ALK"),
    ("Alectinib", "阿来替尼", "kinase", "第二代 ALK，骨架与 EGFR 药差异大"),
    ("Ibrutinib", "伊布替尼", "kinase", "BTK 共价抑制剂，与 EGFR 共价药同源化学"),
    ("Ruxolitinib", "芦可替尼", "kinase", "JAK1/2，小分子量"),
    ("Palbociclib", "哌柏西利", "kinase", "CDK4/6"),
    ("Vemurafenib", "维莫非尼", "kinase", "BRAF V600E"),
    ("Axitinib", "阿昔替尼", "kinase", "VEGFR，高选择性"),
    ("Cabozantinib", "卡博替尼", "kinase", "MET/VEGFR2/RET"),
    # ---------------------------------------------------- 非激酶对照 (10)
    ("Aspirin", "阿司匹林", "control", "COX 抑制剂；与激酶化学空间相距很远"),
    ("Ibuprofen", "布洛芬", "control", "非甾体抗炎药"),
    ("Acetaminophen", "对乙酰氨基酚", "control", "解热镇痛药"),
    ("Caffeine", "咖啡因", "control", "黄嘌呤类，小分子对照"),
    ("Metformin", "二甲双胍", "control", "双胍类，极性很高"),
    ("Warfarin", "华法林", "control", "抗凝药，毒性终点上有信号"),
    ("Atorvastatin", "阿托伐他汀", "control", "他汀类，分子量大"),
    ("Omeprazole", "奥美拉唑", "control", "质子泵抑制剂"),
    ("Diphenhydramine", "苯海拉明", "control", "抗组胺药"),
    ("Levofloxacin", "左氧氟沙星", "control", "喹诺酮类抗生素"),
]

#: PubChem does not resolve every development code by its INN. Checked by hand
#: against the PubChem page each time one was added.
SYNONYMS = {
    "Sapitinib": "AZD8931",
    "WZ4002": "WZ 4002",
    "Naquotinib": "ASP8273",
    "Simotinib": "Simotinib hydrochloride",
}

#: Which groups get a prebuilt pose. See the module docstring.
DOCKABLE_GROUPS = {"egfr"}

#: The one target this project ships a prepared receptor for.
TARGET = "P00533"
RECEPTOR_PDB = "3POZ"


def fetch(name: str) -> tuple[str, str]:
    """PubChem's isomeric SMILES and InChIKey for `name`."""
    url = PUBCHEM.format(urllib.parse.quote(name, safe=""))
    request = urllib.request.Request(url, headers={"User-Agent": "screening-demo-set/1.0"})
    with urllib.request.urlopen(request, timeout=30) as response:
        payload = json.load(response)
    rows = payload["PropertyTable"]["Properties"]
    if not rows:
        raise LookupError(f"PubChem has no compound named {name!r}")
    row = rows[0]
    smiles = row.get("SMILES") or row.get("IsomericSMILES") or row.get("CanonicalSMILES")
    if not smiles:
        raise LookupError(f"PubChem returned no SMILES for {name!r}")
    return smiles, row["InChIKey"]


def slug(name: str) -> str:
    return "".join(c.lower() if c.isalnum() else "-" for c in name).strip("-").replace("--", "-")


def build() -> dict:
    from rdkit import Chem
    from rdkit import RDLogger
    from rdkit.Chem.MolStandardize import rdMolStandardize

    RDLogger.DisableLog("rdApp.*")
    #: PubChem serves some tool compounds only as their hydrochloride
    #: (AG-1478, simotinib). A two-fragment SMILES is not a thing that can be
    #: docked -- DiffDock would place the chloride too -- and the screening
    #: models were fitted on parent structures, so the counter-ion comes off
    #: here, once, and is recorded.
    chooser = rdMolStandardize.LargestFragmentChooser()

    examples = []
    seen: dict[str, str] = {}
    for name, name_zh, group, note in CURATED:
        query = SYNONYMS.get(name, name)
        smiles, pubchem_key = fetch(query)
        time.sleep(THROTTLE_S)

        mol = Chem.MolFromSmiles(smiles)
        if mol is None:
            raise ValueError(f"{name}: RDKit cannot parse the SMILES PubChem returned: {smiles}")
        # The connectivity layer must agree with PubChem's, before desalting:
        # that is the check that the name resolved to the right compound. The
        # stereo and protonation layers may not -- RDKit and PubChem normalise
        # tautomers differently, and that is not an error.
        if Chem.MolToInchiKey(mol).split("-")[0] != pubchem_key.split("-")[0]:
            raise ValueError(
                f"{name}: RDKit InChIKey {Chem.MolToInchiKey(mol)} and PubChem's "
                f"{pubchem_key} describe different connectivity; the name resolved "
                "to the wrong compound.")

        parent = chooser.choose(mol)
        desalted = parent.GetNumHeavyAtoms() != mol.GetNumHeavyAtoms()
        canonical = Chem.MolToSmiles(parent)
        key = Chem.MolToInchiKey(parent)
        if key in seen:
            raise ValueError(f"{name} and {seen[key]} are the same compound ({key})")
        seen[key] = name

        examples.append({
            "slug": slug(name),
            "name": name,
            "name_zh": name_zh,
            "group": group,
            "note": note,
            "smiles": canonical,
            "inchikey": key,
            "pubchem_inchikey": pubchem_key,
            "desalted": desalted,
            "n_atoms": parent.GetNumHeavyAtoms(),
            "dockable": group in DOCKABLE_GROUPS,
        })
        print(f"  {name:24s} {key}  {'(desalted) ' if desalted else ''}{canonical}", flush=True)

    return {
        "generated_by": "src/56_demo_examples.py",
        "source": "PubChem PUG REST, resolved by compound name",
        "claim": (
            "50 molecules for demonstrations: 40 kinase inhibitors "
            f"({sum(e['group'] == 'egfr' for e in examples)} of them EGFR/HER2) and "
            f"{sum(e['group'] == 'control' for e in examples)} non-kinase controls. "
            "SMILES come from PubChem by name and are re-canonicalised by RDKit; "
            "the InChIKey is RDKit's, and is the key the pose cache uses."),
        "dockable_target": TARGET,
        "dockable_receptor": RECEPTOR_PDB,
        "dockable_note": (
            "Only the EGFR/HER2 inhibitors are docked ahead of a demo. The prepared "
            "receptor is EGFR; docking the controls into it would render a precise "
            "picture of a binding event nobody claims happens."),
        "n": len(examples),
        "n_dockable": sum(e["dockable"] for e in examples),
        "examples": examples,
    }


def check() -> int:
    """Re-verify the committed file without touching the network."""
    from rdkit import Chem
    from rdkit import RDLogger

    RDLogger.DisableLog("rdApp.*")

    data = json.loads(OUT.read_text(encoding="utf-8"))
    examples = data["examples"]
    problems = []
    if len(examples) != data["n"] or len(examples) != 50:
        problems.append(f"expected 50 examples, found {len(examples)} (n={data['n']})")
    keys, slugs = set(), set()
    for entry in examples:
        mol = Chem.MolFromSmiles(entry["smiles"])
        if mol is None:
            problems.append(f"{entry['name']}: SMILES does not parse")
            continue
        key = Chem.MolToInchiKey(mol)
        if key != entry["inchikey"]:
            problems.append(f"{entry['name']}: InChIKey {entry['inchikey']} != {key}")
        if key in keys:
            problems.append(f"{entry['name']}: duplicate InChIKey {key}")
        if entry["slug"] in slugs:
            problems.append(f"{entry['name']}: duplicate slug {entry['slug']}")
        keys.add(key)
        slugs.add(entry["slug"])
    for problem in problems:
        print(f"FAIL {problem}")
    print(f"{len(examples) - len(problems)}/{len(examples)} examples verified")
    return 1 if problems else 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="verify the committed file, no network")
    args = parser.parse_args()
    if args.check:
        return check()

    print(f"Resolving {len(CURATED)} compounds through PubChem…", flush=True)
    try:
        data = build()
    except urllib.error.URLError as exc:
        print(f"PubChem is unreachable: {exc}", file=sys.stderr)
        return 2
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"\nwrote {OUT.relative_to(ROOT)}  ({data['n']} examples, "
          f"{data['n_dockable']} dockable)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
