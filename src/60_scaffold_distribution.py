"""The scaffold distribution behind the split penalty, as a figure.

The report argues that a random split of Tox21 measures interpolation rather
than generalisation, and the reason is a property of the data rather than of
the models: 6,143 molecules fall into 2,156 Bemis-Murcko scaffold groups whose
sizes span three orders of magnitude, so a uniform draw over molecules is not a
uniform draw over chemotypes. That claim is stated numerically in the report
(2,156 groups, largest 1,260, 1,658 singletons) but the shape of the
distribution is what makes it convincing, and the shape needs a plot.

Both panels are computed from `splits/scaffolds.csv`, the committed
scaffold assignment written by `src/03_splits.py`. Nothing is recomputed from
the raw data, so this script runs from a clone with no download.

Left panel: group size against rank, both axes logarithmic. A uniform
chemotype distribution would be a flat line; this one falls across three
decades, and the floor is the 1,658 groups that hold a single molecule.

Right panel: the share of the dataset covered by the k largest groups. It
answers the question the left panel raises -- how much of the data sits in the
head -- and it is the quantity that decides how optimistic a random split is.

    python src/60_scaffold_distribution.py

Writes figures/scaffold_distribution.png and
results/scaffold_distribution.json.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

from tox21lib import paths  # noqa: E402

SCAFFOLDS = paths.ROOT / "splits" / "scaffolds.csv"
FIG = paths.FIGURES / "scaffold_distribution.png"
OUT = paths.RESULTS / "scaffold_distribution.json"


def main() -> int:
    if not SCAFFOLDS.is_file():
        print(f"{SCAFFOLDS} absent; run src/03_splits.py", file=sys.stderr)
        return 1

    frame = pd.read_csv(SCAFFOLDS)
    # Acyclic molecules have no ring system and so no Murcko scaffold; they are
    # one group in the audit's count and are kept as one here, labelled, rather
    # than silently dropped with the empty string.
    scaffold = frame["scaffold_smiles"].fillna("").astype(str)
    sizes = scaffold.value_counts()
    acyclic = int(sizes.get("", 0))
    ringed = sizes.drop(index="", errors="ignore")

    n_molecules = int(len(frame))
    n_groups = int(len(ringed)) + (1 if acyclic else 0)
    ordered = np.sort(ringed.to_numpy())[::-1]
    coverage = np.cumsum(ordered) / n_molecules

    stats = {
        "generated_by": "src/60_scaffold_distribution.py",
        "source": "splits/scaffolds.csv",
        "n_molecules": n_molecules,
        "n_groups": n_groups,
        "n_singleton_groups": int((ringed == 1).sum()),
        "n_acyclic_molecules": acyclic,
        "largest_group_size": int(ordered[0]),
        "largest_group_scaffold": str(ringed.index[0]),
        # The head of the distribution is the number the report leans on: it is
        # what makes a uniform draw over molecules an unrepresentative draw
        # over chemotypes.
        "share_in_largest_group": round(float(ordered[0] / n_molecules), 4),
        "share_in_top_10_groups": round(float(coverage[9]), 4),
        "share_in_top_100_groups": round(float(coverage[99]), 4),
    }

    fig, axes = plt.subplots(1, 2, figsize=(10, 3.4), dpi=160)

    ax = axes[0]
    rank = np.arange(1, len(ordered) + 1)
    ax.loglog(rank, ordered, color="#1f77b4", lw=1.4)
    ax.set_xlabel("scaffold group, ranked by size")
    ax.set_ylabel("molecules in the group")
    ax.set_title("Scaffold group sizes span three decades")
    ax.annotate(f"benzene: {ordered[0]:,}",
                xy=(1, ordered[0]), xytext=(3, ordered[0] * 0.55),
                fontsize=8, color="#b03030",
                arrowprops=dict(arrowstyle="-", color="#b03030", lw=0.8))
    n_single = stats["n_singleton_groups"]
    # Placed low and left: the curve falls from the top-left corner to the
    # bottom-right, so the area under its left half is the only empty space.
    ax.annotate(f"{n_single:,} of the {n_groups:,} groups hold one molecule",
                xy=(len(ordered), 1), xytext=(1.25, 1.07),
                fontsize=8, color="#555")
    ax.grid(True, which="both", lw=0.3, alpha=0.5)

    ax = axes[1]
    ax.semilogx(rank, coverage * 100, color="#d1711f", lw=1.4)
    ax.set_xlabel("k largest scaffold groups")
    ax.set_ylabel("% of the 6,143 molecules")
    ax.set_title("A short head covers much of the dataset")
    ax.set_ylim(0, 100)
    for k, style in ((1, ":"), (10, ":"), (100, ":")):
        ax.axvline(k, color="#999", lw=0.6, ls=style)
        ax.annotate(f"top {k}: {coverage[k - 1] * 100:.0f}%",
                    xy=(k, coverage[k - 1] * 100),
                    xytext=(k * 1.15, coverage[k - 1] * 100 - 9),
                    fontsize=8, color="#555")
    ax.grid(True, which="both", lw=0.3, alpha=0.5)

    fig.tight_layout()
    FIG.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(FIG)
    plt.close(fig)

    OUT.write_text(json.dumps(stats, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {FIG.relative_to(paths.ROOT)} and {OUT.relative_to(paths.ROOT)}")
    for key, value in stats.items():
        if key not in ("generated_by", "source"):
            print(f"  {key}: {value}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
