# Trained models

Committed so that a fresh clone can predict without training anything and
without downloading any model weights. Build or rebuild this directory with:

```bash
python src/38_export_models.py
```

| name | task | input | output |
| --- | --- | --- | --- |
| `toxicity_gin` | 12-endpoint toxicity | SMILES | 12 probabilities |
| `multitask_gin` | shared encoder, both heads | SMILES (+ protein) | 12 probabilities, KIBA score |
| `affinity_frozen_mlp` | drug–target affinity | SMILES + UniProt accession | KIBA score |

The affinity output is a **KIBA score, not pKd**, for both of the above: both
were trained on the KIBA random split, whose target variable TDC distributes as
a KIBA score with no log conversion applied. An earlier version of this table
said "pKd", which would have been read as a binding constant on a familiar
scale.

The distribution to compare a score against is the one for **that model's own
fold**, so quoting a single band here would mislead as soon as a second model
ships:

| fold | model fitted on it | n test pairs | median | IQR | within ±0.6 |
| --- | --- | --- | --- | --- | --- |
| `kiba_random_seed0` | `affinity_frozen_mlp`, `multitask_gin` | 11,720 | 11.5000 | 11.2000–11.9539 | 74.7% |
| `kiba_cold_drug_seed0` | `affinity_extra_trees_cold` † | 12,126 | 11.5000 | 11.2000–11.9000 | 73.6% |

The interface anchors its axis to the second row, because that is the model it
serves. Reading a cold-drug prediction against the random-split band, or the
reverse, compares a number to a population it was not measured on.

† **Not in this directory until you fetch it.** `affinity_extra_trees_cold` is
published as an asset on the `models-v1` release rather than committed:

```
python src/47_fetch_affinity_model.py
```

which downloads it, checks the length and sha256 from `registry.json`, and
refuses to leave a mismatched file in place. It was tracked with Git LFS until
the first push, and the arithmetic is why it no longer is: the artefact is
236 MB, a free account's LFS allowance is 1 GB, every re-export spends that
allowance again, and pushed LFS objects are not reclaimed by rewriting the
history that referenced them. A release asset is free and capped at 2 GB.

Re-fitting it instead of downloading takes about 73 seconds
(`python src/45_export_affinity_cold.py`), but needs `data/processed/`, which
is also not committed — so from a fresh clone the download is the short path
and the re-fit is the honest one. The script also writes
`applicability_reference_cold.npz` from the same fold's training molecules.

The uncompressed forest is ~953 MB resident, from 13.2 M nodes over 100 trees.
Pruning it to fit GitHub's 100 MB plain-file limit cost 0.031 Pearson r
(`min_samples_leaf=5`: 46 MB, valid r 0.7033), which was judged not worth it.
Selection and the measured figures are in `results/algorithm_search.csv` and
§5a of `DISCUSSION.md`.

`protein_embeddings.npz` holds mean-pooled ESM-2 650M vectors for the 229 KIBA
proteins. It is 1.1 MB but needs a 2.5 GB model download to regenerate, which is
why it ships here rather than being fetched.

`registry.json` records each file's sha256, architecture and measured metrics.
`load_model` verifies the hash, so a corrupted download fails loudly.

## Using them

```python
from tox21lib.model_io import load_model

tox = load_model("toxicity_gin")
print(tox.predict_frame(["CCO", "O=[N+]([O-])c1ccccc1"]))   # 12 columns, named

aff = load_model("affinity_frozen_mlp")
print(aff.predict(["CC(=O)Oc1ccccc1C(=O)O"], ["P00533"]))    # EGFR
print(len(aff.known_proteins))                                # 229
```

Unparsable SMILES return a row of `NaN` rather than being dropped, so output
rows always align with input rows. Asking for a protein with no committed
embedding raises instead of substituting a zero vector — a zero vector is a
valid-looking input that yields a plausible-looking wrong answer.

## Replacing a model

Nothing in the calling code names a file. Either pass a path:

```python
model = load_model("path/to/your_model.pt")
```

or add an entry to `registry.json` and keep calling it by name. A replacement
must carry the same self-describing envelope:

```python
torch.save({
    "format_version": 1,
    "task": "toxicity",              # or "affinity" / "multitask"
    "architecture": {...},           # whatever your loader needs
    "state_dict": model.state_dict(),
    "endpoints": [...],              # toxicity only: the output column order
    "metadata": {"metrics": {...}, "input_contract": "..."},
}, "your_model.pt")
```

Loading checks `format_version`, the presence of `task` / `architecture` /
`state_dict`, that the endpoint names match the number of outputs, and that the
protein embedding width matches what the model expects. A replacement that gets
the endpoint order wrong is rejected at load time rather than silently writing
probabilities into the wrong columns.

To register a custom architecture, add a `_build_*` function in
`src/tox21lib/model_io.py` and dispatch on your `task` string.

## What is *not* here

The six ablation checkpoints (`config{A–F}_seed0.pt`, 74 MB) stay under
`data/processed/checkpoints/` and are gitignored. Four of them exist only to
support ablation tables and are regenerable with
`src/20_shared_encoder_ablation.py`.

The random-forest baselines are not shipped either: they refit in about ten
seconds (`src/04_baseline_rf.py`) and a pickled forest is both larger than its
training script and tied to one scikit-learn version.

## Honest scope

These models were measured under distribution shift and the numbers are in
`FINAL_REPORT.md`. Three limits matter before using them for anything:

- **Raw scores are not calibrated probabilities.** They over-predict ~1.7× on
  scaffold splits (ECE 0.0645). `toxicity_calibration.json` carries the
  isotonic curves fitted on the scaffold validation fold, which bring ECE to
  0.0252, and the application serves calibrated scores from it. The file
  records the `toxicity_gin.pt` sha256 it was fitted against: a mismatch
  fails the whole load and `/api/health` reports it, rather than quietly
  falling back to raw scores, because a curve fitted against other weights is
  not a calibration of this model. Anything reading `toxicity_gin.pt`
  directly gets raw scores and should rank with them, not quote a risk.
- **They fail outside their training chemistry.** The toxicity model confidently
  predicts 0.936 for cyclohexanol, a 7-heavy-atom molecule below the pipeline's
  own 10-atom training filter.
- **`affinity_frozen_mlp` is strong on seen proteins and weak on unseen ones**
  (Pearson 0.851 random vs 0.500 cold-target). On an unseen target it is beaten
  by a model that ignores the protein entirely.
