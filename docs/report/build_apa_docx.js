/*
 * Builds docs/report/report-apa.docx: the final project report typeset to the
 * APA Publication Manual, 7th edition (professional paper format).
 *
 *   cd docs/report && npm install && node build_apa_docx.js
 *
 * The content is the same report as report.html; what differs is everything
 * APA governs: title page, abstract page with keywords, unnumbered heading
 * levels, author-date citations against a hanging-indent reference list,
 * three-rule tables with bold labels and italic titles, figure labels, and
 * statistical notation (no leading zero on bounded statistics, italic symbols,
 * p rounded to three decimals). American spelling per Merriam-Webster, which
 * APA follows; quoted titles keep their published spelling.
 */

const fs = require("fs");
const path = require("path");
const {
  AlignmentType, BorderStyle, Document, Footer, Header, HeadingLevel, ImageRun,
  LevelFormat, PageBreak, PageNumber, Packer, Paragraph, Table, TableCell,
  TableRow, TextRun, WidthType,
} = require("docx");

const ROOT = path.resolve(__dirname, "..", "..");
const FONT = "Times New Roman";
/*
 * Compact typesetting, matching report.pdf and the course's 8-page body cap:
 * 11 pt, single-spaced, 0.75 in margins, 3 pt between paragraphs, tables and
 * notes one point smaller. APA's own 12 pt/double-spaced/1 in manuscript
 * layout is the only rule this file deliberately departs from; every other
 * APA convention (title page, abstract, heading levels, author-date citations,
 * reference list, table and figure anatomy, statistical notation) is kept.
 */
const SIZE = 22;        // 11 pt, in half-points
const SMALL = 18;       // 9 pt, for table cells and table/figure notes
const LINE = 240;       // single spacing, in twentieths of a point
const GAP = 30;         // 1.5 pt between paragraphs
const INDENT = 720;     // 0.5 in, in DXA
const MARGIN = 1080;    // 0.75 in, in DXA
const PAGE_W = 12240 - 2 * MARGIN;   // usable text width, in DXA

/* ---------------------------------------------------------------- inline markup
 * **bold**  *italic*  _{subscript}  ^{superscript}
 */
function typography(text) {
  let t = text;
  // En dash where APA/Chicago wants one: paired proper names, equal-weight
  // noun pairs, and inclusive page ranges. Listed literally so that digits
  // inside DOIs and URLs are never touched.
  const EN_DASH = [
    ["Bemis-Murcko", "Bemis–Murcko"], ["Weisfeiler-Lehman", "Weisfeiler–Lehman"],
    ["drug-target", "drug–target"], ["Drug-Target", "Drug–Target"],
    ["Risk-Coverage", "Risk–Coverage"], ["risk-coverage", "risk–coverage"],
    ["235-242", "235–242"], ["3130-3139", "3130–3139"], ["11547-11555", "11547–11555"],
    ["1123-1130", "1123–1130"], ["i821-i829", "i821–i829"], ["735-743", "735–743"],
    ["455-461", "455–461"], ["475-486", "475–486"], ["513-530", "513–530"],
  ];
  for (const [from, to] of EN_DASH) t = t.split(from).join(to);
  // Typographic apostrophes in contractions and possessives; straight quotes
  // around literal code values (max_features='sqrt') are left alone.
  t = t.replace(/(\w)'(?=\w)/g, "$1’").replace(/s'(?=\s)/g, "s’");
  return t;
}

function runs(text, base = {}) {
  text = typography(text);
  const out = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|_\{[^}]*\}|\^\{[^}]*\})/g;
  let last = 0, m;
  const push = (t, extra) => {
    if (t === "") return;
    out.push(new TextRun({ text: t, font: FONT, size: SIZE, ...base, ...extra }));
  };
  while ((m = re.exec(text)) !== null) {
    push(text.slice(last, m.index), {});
    const tok = m[0];
    if (tok.startsWith("**")) push(tok.slice(2, -2), { bold: true });
    else if (tok.startsWith("_{")) push(tok.slice(2, -1), { subScript: true });
    else if (tok.startsWith("^{")) push(tok.slice(2, -1), { superScript: true });
    else push(tok.slice(1, -1), { italics: true });
    last = m.index + tok.length;
  }
  push(text.slice(last), {});
  return out.length ? out : [new TextRun({ text: "", font: FONT, size: SIZE, ...base })];
}

const para = (text, opts = {}) => {
  const { indent, align, spacing, keepNext, base, ...rest } = opts;
  return new Paragraph({
    children: typeof text === "string" ? runs(text, base) : text,
    alignment: align || AlignmentType.LEFT,
    spacing: { line: LINE, before: 0, after: GAP, ...(spacing || {}) },
    indent,
    keepNext,
    ...rest,
  });
};

/** Body paragraph: first line indented 0.5 in, double-spaced, no extra space. */
const body = (text) => para(text, { indent: { firstLine: INDENT } });
const blank = () => para("");
const h1 = (text) => new Paragraph({
  children: runs(text, { bold: true }), heading: HeadingLevel.HEADING_1,
  alignment: AlignmentType.CENTER, spacing: { line: LINE, before: GAP, after: 0 }, keepNext: true,
});
const h2 = (text) => new Paragraph({
  children: runs(text, { bold: true }), heading: HeadingLevel.HEADING_2,
  alignment: AlignmentType.LEFT, spacing: { line: LINE, before: GAP, after: 0 }, keepNext: true,
});
/** Level 1 heading that also starts a new page (abstract, references, appendices). */
const h1Break = (text) => new Paragraph({
  children: runs(text, { bold: true }), heading: HeadingLevel.HEADING_1,
  alignment: AlignmentType.CENTER, spacing: { line: LINE, before: 0, after: 0 },
  keepNext: true, pageBreakBefore: true,
});

/* ------------------------------------------------------------------ APA tables
 * Three rules only: above the header row, below the header row, below the last
 * row of data. No vertical lines, no shading (APA 7th, 7.8-7.21).
 */
const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const RULE = { style: BorderStyle.SINGLE, size: 6, color: "000000" };

function cell(text, width, { bold = false, align = AlignmentType.LEFT, bottom = false, top = false, keepNext = false } = {}) {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    borders: { top: top ? RULE : NONE, bottom: bottom ? RULE : NONE, left: NONE, right: NONE },
    margins: { top: 30, bottom: 30, left: 80, right: 80 },
    children: [new Paragraph({
      children: runs(text, { bold, size: SMALL }),
      alignment: align,
      keepNext,
      spacing: { line: LINE, before: 0, after: 0 },
    })],
  });
}

/**
 * label/title/note follow APA: bold label line, italic title line, table, then
 * an italic "Note." lead-in. Numeric columns are right-aligned; a table whose
 * columns all hold text passes textCols so nothing is flush right. keepNext on
 * every row but the last stops Word from stranding one row at a page foot.
 */
function apaTable({ number, title, widths, header, rows, note, textCols = false, allowBreak = false }) {
  const aligns = widths.map((_, i) => (textCols || i === 0 ? AlignmentType.LEFT : AlignmentType.RIGHT));
  const out = [
    para(`**Table ${number}**`, { keepNext: true }),
    para(`*${title}*`, { keepNext: true }),
    new Table({
      columnWidths: widths,
      width: { size: PAGE_W, type: WidthType.DXA },
      rows: [
        new TableRow({
          tableHeader: true,
          cantSplit: true,
          children: header.map((t, i) => cell(t, widths[i], { align: aligns[i], top: true, bottom: true, keepNext: !allowBreak })),
        }),
        ...rows.map((r, ri) => new TableRow({
          cantSplit: true,
          children: r.map((t, i) => cell(t, widths[i], {
            align: aligns[i],
            bottom: ri === rows.length - 1,
            keepNext: !allowBreak && ri < rows.length - 1,
          })),
        })),
      ],
    }),
  ];
  if (note) {
    out.push(para(`*Note.* ${note}`, { base: { size: SMALL }, spacing: { before: GAP } }));
  }
  return out;
}

function apaFigure({ number, title, file, width, height, note }) {
  return [
    para(`**Figure ${number}**`, { keepNext: true }),
    para(`*${title}*`, { keepNext: true }),
    new Paragraph({
      children: [new ImageRun({
        type: "png",
        data: fs.readFileSync(path.join(ROOT, file)),
        transformation: { width, height },
      })],
      spacing: { line: LINE, before: 0, after: GAP },
      keepNext: true,
    }),
    para(`*Note.* ${note}`, { base: { size: SMALL } }),
  ];
}

/* --------------------------------------------------------------- title page */
const TITLE = "Screening Drug Candidates on Binding and Toxicity, With 3D Pose Visualization: What the Benchmark Score Measures";

/*
 * Student title block (APA 7th, 2.3): title, authors, department and
 * institution, and course number and name. No author note. The instructor's
 * name and the due date are the two elements this repository does not record;
 * add them here when the submission date is fixed. At report.pdf's density a
 * title page of its own would be seven-eighths blank, so the abstract follows
 * on the same page and the body still starts on a page of its own.
 */
const titlePage = [
  blank(),
  para(`**${TITLE}**`, { align: AlignmentType.CENTER }),
  para("Jiaxin Liu and Zhenyu Wang", { align: AlignmentType.CENTER }),
  para("Khoury College of Computer Sciences, Northeastern University", { align: AlignmentType.CENTER }),
  para("CS6140: Machine Learning", { align: AlignmentType.CENTER }),
  blank(),
];


/* ------------------------------------------------------------------ abstract */
const abstractPage = [
  h1("Abstract"),
  para(
    "Virtual screening ranks candidate molecules before any are synthesized, and the number used to " +
    "justify such a tool is a benchmark score. This project asks how much that score depends on how " +
    "the test set was built, and what a screening tool should do about it. We train toxicity and " +
    "binding models on Tox21 and KIBA, hold the data, the estimator, and the code fixed, and vary " +
    "only the distance between training and test molecules, reporting every configuration under five " +
    "split protocols and five random seeds. Three findings follow. First, the split matters more " +
    "than the model: Tox21 macro ROC-AUC falls from .8324 to .7611 between a random and a scaffold " +
    "split, the Tox21 Challenge's own folds land within .0024 of our scaffold figure, and neither a " +
    "graph network nor a pretrained embedding removes the gap. Second, abstaining on the molecules a " +
    "classifier is least certain about discards most of the active molecules a screen exists to " +
    "find, retaining 23.7% of them against 48.3% for a random rule, whereas a similarity to the " +
    "training set computed without the model retains 54%. Third, docking accuracy and physical " +
    "validity are different quantities: 15 of 20 top-ranked DiffDock poses for epidermal growth " +
    "factor receptor fall within 2 Å of the crystal pose, but only 5 are also valid. We therefore " +
    "ship a FastAPI and React tool that selects its affinity model on a cold-drug split rather than " +
    "a random one and presents distance to the training set beside every prediction."),
  para(
    "*Keywords*: virtual screening, molecular docking, distribution shift, scaffold split, " +
    "applicability domain", { indent: { firstLine: INDENT } }),
];

/* ---------------------------------------------------------------------- body */
const bodyContent = [
  // The body runs straight on from the abstract, as report.pdf does: a page
  // break here would leave half of page 1 empty at this density, and APA's
  // repeated title would restate a heading 12 lines above it.
  body("Bringing a drug to market means choosing a few molecules out of millions for synthesis and " +
    "laboratory testing. Because each test is slow and expensive, candidates are narrowed " +
    "computationally first, and the conventional filter predicts *binding affinity*: how tightly a " +
    "small molecule attaches to the protein that drives a disease. A molecule that binds tightly but " +
    "is toxic still fails, only later and after far more has been invested in it (Waring et al., " +
    "2015), so this project predicts both properties and ranks on both. The target variables are " +
    "concrete: 12 binary labels per molecule from the Tox21 assay panel (NR-AR, androgen-receptor " +
    "disruption; SR-MMP, loss of mitochondrial membrane potential), where 1 means active; and the " +
    "continuous KIBA score of a (molecule, protein) pair, an integrated measure of kinase inhibition " +
    "in which larger is tighter."),
  body("Three properties of these datasets make the analysis hard and shape everything that follows. " +
    "The labels are *incomplete and imbalanced*: 18.7% of the 73,716 label cells in our cleaned Tox21 " +
    "set were never measured, and endpoint positive rates range from 3.08% to 18.32%, so accuracy is " +
    "uninformative and even ROC-AUC flatters a model that never finds a rare active. The molecules " +
    "are *not independent*: 2,156 Bemis-Murcko scaffolds cover 6,143 molecules and one benzene " +
    "scaffold covers 1,260 of them, so a random split puts near-relatives of training molecules into " +
    "the test set and measures interpolation rather than generalization. And the quantity a user " +
    "needs, which is whether *this* prediction can be trusted, is not the quantity a benchmark " +
    "reports, which is an average over a test set the user does not have."),
  body("Non-technically, our tool takes a list of molecules and a target protein and returns, per " +
    "molecule, a predicted binding score, a predicted probability of being flagged on each of 12 " +
    "toxicity assays, and an explicit statement of whether the molecule is close enough to the " +
    "training data for either number to be worth reading; for human epidermal growth factor receptor " +
    "(EGFR) it also displays a predicted binding pose. We defend the claim that the third output is " +
    "the main result rather than a nicety: on our own data, model confidence is a worse guide to the " +
    "model's errors than a coin flip, whereas a similarity computed without the model is a good one."),
  body("The tool the proposal promised exists — the application section below is it, with the " +
    "docking evaluation underneath it — but what decides whether it is worth using turned out to be " +
    "not its architecture but how far its score falls when the test set is built differently, so " +
    "this report treats that penalty as the main result and the tool as the thing that has to " +
    "survive it."),

  h1("Related Work"),
  h2("Published Literature"),
  body("Benchmark suites defined both the tasks we use and the habit we question. Z. Wu et al. (2018) " +
    "assembled Tox21 with other molecular datasets in MoleculeNet and reported graph-convolutional " +
    "models beating descriptor baselines on most of them; Therapeutics Data Commons repackaged those " +
    "datasets with programmatic loaders, which is how we obtained Tox21, hERG, and the affinity sets " +
    "(Huang et al., 2021). Both ship scaffold splits and both are routinely reported with random " +
    "splits by downstream users, which is precisely the substitution this paper measures."),
  body("On the " +
    "toxicity side, DeepTox won the Tox21 Data Challenge with multi-task deep networks over thousands " +
    "of descriptors and sparse substructure features and reported that sharing across the 12 assays " +
    "helped (Mayr et al., 2016); our multi-task experiment reaches the opposite conclusion in a " +
    "smaller setting. Ebner et al. (2026) rebuilt the challenge as a reproducible leaderboard and " +
    "documented that the Tox21 copies redistributed through later suites were altered during " +
    "integration, with labels imputed or manufactured; we take that warning literally and report the " +
    "*difference between splits* rather than the absolute level."),
  body("On the affinity side, DeepDTA " +
    "introduced the convolutional encoder pair for drug SMILES and protein sequences with the " +
    "concordance index as the ranking metric (Öztürk et al., 2018) and GraphDTA replaced the drug " +
    "encoder with a graph network (Nguyen et al., 2019), but both evaluate under random splits of the " +
    "interaction matrix, where most test pairs contain a molecule and a protein seen elsewhere in " +
    "training."),
  body("Three recent studies supply the controls our negative results need. Praski et al. (2025) " +
    "evaluated 28 pretrained molecular embedding " +
    "models across 25 classification datasets and found that every neural model except one " +
    "(CheMeleon) failed to outperform the classical count-based ECFP fingerprint. Kartic et al. " +
    "(2026) audited Tox21-style benchmarks for leakage and reported scaffold-split penalties across " +
    "four model classes together with calibration and applicability-domain analysis. Chung et al. " +
    "(2026) reported that affinity architecture rankings reverse when both entities shift at once; " +
    "we agree with the first two studies but did not reproduce the third, because under a dual " +
    "hold-out the ranking in our hands dissolved into seed noise. Buttenschoen et al. (2024) showed " +
    "that deep-learning docking often produces chemically impossible poses whose root-mean-square " +
    "deviation (RMSD) looks acceptable, and they supply the check battery we use."),
  h2("Public Implementations of the Same Data"),
  body("Public notebooks on Tox21 are a useful control group, because they show what the default " +
    "protocol produces. A graph-attention notebook builds molecular graphs with RDKit, trains a " +
    "two-layer graph attention network with edge features and a masked multi-label loss, and reports " +
    "a mean ROC-AUC over the 12 endpoints reaching .8126, using a single random train-test split with " +
    "a fixed seed on the raw file with no standardization (Talagala, 2026). A second takes the " +
    "classical route: seven RDKit descriptors (molecular weight, LogP, hydrogen-bond donors and " +
    "acceptors, polar surface area, rotatable bonds, and ring count) feeding logistic regression and " +
    "a random forest on the SR-p53 endpoint for ROC-AUC .7608 and .7707, rising to .817 once the " +
    "descriptors are replaced by 2,048-bit Morgan fingerprints (D. Wu, 2025); it also prints the " +
    "forest's training ROC-AUC, 1.0000 against .7707 on test. A third extends that recipe to all 12 " +
    "endpoints for an average best ROC-AUC of .820, with per-endpoint scores from .713 to .906 " +
    "(Chaubey, 2025)."),
  body("All three are competent and all three share one property: a single random split, a single " +
    "seed, and no measurement of how far the test molecules are from the training molecules. Their " +
    "scores sit around our own random-split forest (.8324) and roughly .05 above our scaffold-split " +
    "forest, which is the margin we attribute to the split rather than the model. Our work is not " +
    "better at their task; it is better at the question of what the number means, because we report " +
    "the same estimator under five split protocols, five seeds, an independent dataset, and the " +
    "benchmark's own folds."),

  h1("Data and Data Analysis"),
  body("Molecules are supplied as SMILES strings, a text encoding of atoms and bonds. All datasets " +
    "are public academic benchmarks (Table 1) and every one passes through a single pipeline: " +
    "parsing, salt stripping, canonicalization, deduplication by InChIKey, and a heavy-atom and " +
    "element filter. On Tox21 that funnel is 7,831 input rows, minus 8 parse failures, minus 243 " +
    "duplicate rows merged by InChIKey, minus 1,437 filtered compounds (1,263 too small, 102 with a " +
    "disallowed element, and 72 too large), leaving **6,143** molecules; we drop stereochemistry, so " +
    "no model here can express stereo-dependent activity. The notebooks reviewed above model the " +
    "7,831 raw rows, so roughly a fifth of their molecules are fragments or salts we remove."),
  ...apaTable({
    number: 1,
    title: "Datasets Used in This Project and the Role Each Plays",
    widths: [3877, 3231, 2972],
    textCols: true,
    allowBreak: true,   // eight rows: a repeated header costs less than a half-empty page
    header: ["Source", "Size", "Role"],
    rows: [
      ["Tox21 (Z. Wu et al., 2018), via Therapeutics Data Commons (Huang et al., 2021)", "7,831 compounds → 6,143 after standardization", "12 toxicity endpoints"],
      ["Tox21 Challenge release (Ebner et al., 2026)", "8,337 after standardization", "The benchmark's own folds"],
      ["hERG (Huang et al., 2021)", "11,052 compounds", "Independent replication of the split effect"],
      ["KIBA (Tang et al., 2014)", "2,030 molecules, 229 proteins, 117,193 measured pairs", "Binding affinity"],
      ["DAVIS (Huang et al., 2021)", "68 molecules × 379 proteins", "Second affinity dataset"],
      ["PDBbind v2020 refined set", "5,311 complexes", "External affinity ranking in a physical unit"],
      ["PoseBusters and Astex Diverse (Buttenschoen et al., 2024)", "428 + 85 complexes", "Pose-accuracy benchmark"],
      ["Protein Data Bank (Berman et al., 2000)", "29 structures", "3D view and EGFR redocking"],
    ],
    note: "In the cleaned Tox21 set, 18.7% of the 73,716 label cells are missing because not every " +
      "compound was assayed on every endpoint, and positive rates range from 3.08% (NR-PPAR-gamma) to " +
      "18.32% (SR-MMP). Source: results/clean_endpoint_stats.csv.",
  }),
  body("For the baseline we represent molecules by a 2,048-bit Morgan fingerprint of radius 2: each " +
    "atom takes an identifier from its element, degree, charge, and hydrogen count; that identifier " +
    "is updated twice by hashing the multiset of its neighbors' identifiers; and every substructure " +
    "identifier is folded into a bit index modulo 2,048, so *x* ∈ {0,1}^{2048} records which " +
    "substructures are present, not how many."),
  body("The same representation defines the distance that " +
    "organizes this paper, the Tanimoto similarity *T*(*a*, *b*) = |*a* ∧ *b*| / |*a* ∨ *b*|, and the " +
    "applicability signal used throughout is each test molecule's maximum similarity to any training " +
    "molecule, *s*(*m*) = max_{t ∈ train} *T*(*m*, *t*). Scaffolds come from the Bemis-Murcko " +
    "procedure, which keeps ring systems and their linkers and deletes the side chains."),
  body("The scaffold distribution is what makes a random split optimistic, and it is severely " +
    "unbalanced (Figure 1): the 6,143 molecules fall into 2,156 Murcko scaffolds, of which 1,658 are singletons, " +
    "862 molecules are acyclic, and the largest group, unsubstituted benzene, holds 1,260 molecules " +
    "(results/scaffold_audit.json), so grouping by scaffold moves large correlated blocks across the " +
    "split. Measured on the committed split index files, a random split puts 140 to 168 scaffold " +
    "groups in both the training and the test fold across five seeds, covering 3,346 to 3,466 " +
    "molecules, so 54% to 56% of the dataset sits in a group that straddles the split, whereas a " +
    "scaffold split gives zero for all five seeds by construction. Counting groups spanning any two " +
    "of training, validation, and test raises the first figure to 243 to 261; we use the train-test " +
    "definition throughout. No label is copied, so this is not leakage in the usual sense, but for " +
    "most test molecules a close relative was available during training."),
  ...apaFigure({
    number: 1,
    title: "The Distribution of Bemis-Murcko Scaffold Group Sizes in the Cleaned Tox21 Set",
    file: "figures/scaffold_distribution.png",
    width: 420, height: 143,
    note: "Computed from splits/scaffolds.csv by src/60_scaffold_distribution.py. Left: group size " +
      "against rank. Right: cumulative share of the dataset. One group holds 21% of the molecules " +
      "and the hundred largest hold 42%, so a draw that is uniform over molecules is not uniform " +
      "over chemotypes.",
  }),
  body("The same gradient appears as a continuous quantity on the affinity side, where it can be " +
    "paired with accuracy. For one untuned random forest on KIBA the median nearest-training-molecule " +
    "similarity of the test set falls from 1.000 under a random split, to .672 when molecules are " +
    "held out (cold-drug), to .471 when the molecule and its scaffold group are both held out, " +
    "whereas Pearson *r* falls from .7841 to .7324 to .6031 (results/binding_followups.csv, " +
    "five-seed means). A similarity of 1.000 means the median test molecule has an exact structural " +
    "twin in training. We therefore treat the *penalty between splits*, not the level of any single " +
    "accuracy, as the quantity this project reports."),

  h1("Method"),
  body("Our method is a Morgan fingerprint fed to a bagged axis-aligned tree ensemble, a random " +
    "forest for toxicity and Extra Trees for affinity, with isotonic calibration fitted on the " +
    "validation fold and an applicability gate computed in the input space, selected on the hardest " +
    "split the use case permits rather than on a random one. We claim it is the better choice *for " +
    "this use case*, not the strongest model available. Of the alternatives we trained, a graph " +
    "isomorphism network never separated from it at any training-set size, and the one configuration " +
    "that beat it on the benchmark, a frozen ESM-2 embedding with a multilayer perceptron head, fell " +
    "below it once the test molecules were unseen. Because the cold-drug setting is closer to how " +
    "the tool is used than a random split is, we selected on that setting."),
  h2("Models"),
  body("The problem the baseline solves is that a reported gain must be measured against a competitor " +
    "that was actually tried. We fit a random forest on the fingerprint: a bootstrap ensemble of CART " +
    "trees whose splits maximize the decrease in Gini impurity *G*(*S*) = 1 − Σ_{k} *p*_{k}^{2} over " +
    "a random subset of candidate bits, predicting the mean of per-tree class frequencies. Two " +
    "properties make it the right baseline rather than a courtesy: a split on one bit asks whether " +
    "this molecule contains this substructure, exactly what the representation encodes, and bagging " +
    "supplies a free disagreement signal that we test below as an abstention rule. Its cost is that " +
    "it cannot express a feature the fingerprint did not encode, and that one hyperparameter, " +
    "max_features, the number of candidate bits per split, matters more than any model choice we " +
    "made."),
  body("To test whether a learned representation beats that fixed one, we train a graph isomorphism " +
    "network (GIN; Xu et al., 2019) from scratch on the molecular graph. GIN updates each atom by " +
    "*h*_{v}^{(k)} = MLP^{(k)}((1 + ε) · *h*_{v}^{(k−1)} + Σ_{u ∈ N(v)} *h*_{u}^{(k−1)}) and " +
    "sum-pools atoms into a molecule vector; the sum aggregator and injective multilayer perceptron " +
    "(MLP) make it as discriminative as the Weisfeiler-Lehman test, which is the theoretical reason " +
    "to expect it to dominate a hashed fingerprint computed by a truncated version of the same " +
    "procedure. The cost is four orders of magnitude more parameters trained on 4,915 molecules. " +
    "Binding prediction also needs a protein representation, for which we mean-pool a frozen " +
    "1,280-dimensional ESM-2 embedding (Lin et al., 2023) and concatenate it with the molecular " +
    "vector: 229 proteins cannot support training a sequence encoder, and the cost of freezing is " +
    "that nothing in that channel adapts to the task."),
  h2("Calibration, Applicability, and Abstention"),
  body("Raw forest scores are not probabilities, which matters because the interface displays a " +
    "percentage. Isotonic regression, the monotone step function minimizing squared error against the " +
    "labels, fitted on a validation fold reduces expected calibration error from .0722 to .0253 on " +
    "the scaffold split and from .0653 to .0252 on the random split (results/tox_calibration.csv, " +
    "five-seed means), at the cost of 12 extra fitted objects and with a benefit confined to " +
    "aggregate reliability: calibration says nothing about which individual prediction is wrong. That " +
    "gap motivates abstention. We compare four rankings of the test set at coverages from 100% down " +
    "to 50%, namely distance of the predicted probability from .5, disagreement among forest trees, a " +
    "random permutation, and *s*(*m*), scoring each by macro PR-AUC on the retained pool, chosen over " +
    "ROC-AUC because abstention changes that pool's positive rate. The served application gates on " +
    "the same signal at *s*(*m*) = .4, fixed before the abstention study; the limitations section " +
    "reports what that choice costs."),
  h2("Docking and Physical Validity"),
  body("Poses come from AutoDock Vina 1.2.7 (Trott & Olson, 2010) with exhaustiveness 8, nine modes, " +
    "and single-threaded execution for determinism and, for the EGFR study, from DiffDock " +
    "(Corso et al., 2023) searching " +
    "the whole receptor rather than a supplied pocket. The ligand conformation is rebuilt by ETKDG " +
    "rather than taken from the crystal, so the answer is not handed to the search, and RMSD is " +
    "RDKit's (Landrum, n.d.) symmetry-corrected in-place CalcRMS rather than GetBestRMS, which " +
    "superimposes the pose first and would hide placement error. Every top-ranked pose also passes " +
    "the PoseBusters battery (Buttenschoen et al., 2024), which covers bond lengths and angles, ring " +
    "flatness, internal energy, and steric clash, and we report accuracy and validity separately."),

  h1("Experimental Setup"),
  body("Every experiment uses the full cleaned dataset and a committed split index file rather than a " +
    "recomputed partition. The splitting script writes, for each of five seeds, a CSV listing every " +
    "InChIKey with its fold under five protocols: random; Bemis-Murcko scaffold; held-out molecules " +
    "(cold-drug); held-out proteins (cold-target); and held-out scaffolds. All later scripts read " +
    "those files, so models trained months apart are evaluated on literally the same molecules and " +
    "the scaffold audit reported above remains recomputable."),
  body("Folds are 80/10/10 for Tox21 and over " +
    "pairs for KIBA; toxicity metrics are macro-averaged over the 12 endpoints within a seed, and " +
    "every ± is the sample standard deviation across seeds rather than across endpoints or bootstrap " +
    "replicates. The distinction matters for every table below: a bootstrap interval would describe " +
    "sampling error within one partition, whereas this spread is across whole partitions."),
  body("Model selection never touches a test fold: we decide hyperparameters, early-stopping epochs, " +
    "and the choice between configurations on the validation fold, and we chose the multi-task loss " +
    "weight, for example, from {0.1, 0.5, 2, 5} by mean best validation objective over five seeds and " +
    "locked it before any test run. Paired comparisons are paired on the seed, because a seed is a " +
    "whole split, and five seeds is the minimum we treat as reportable, because single-seed rankings " +
    "in the multi-task study were overturned when the remaining four were run."),
  body("Reproducibility is checked mechanically. The data audit " +
    "(src/15_data_audit.py) recomputes 75 quantities from the committed artifacts and all 75 pass " +
    "(results/data_audit.json), each recomputed from the artifact it derives from rather than from " +
    "the script that wrote it, and a check that matches nothing fails rather than passing vacuously; " +
    "the reproduction check (src/08_verify_repro.py --with-rf) rebuilds 57 *legacy* artifacts " +
    "byte-identically. That qualifier is necessary and is the honest limit of the claim: re-running " +
    "the five-seed multi-task candidates at " +
    "the locked weight followed different early-stopping trajectories, because the source sets random " +
    "number generator seeds and cuDNN deterministic flags but not global deterministic algorithms. " +
    "The project has no notebooks; the scripts named here are the executable record."),

  h1("Results"),
  h2("The Split Changes the Score More Than the Model Does"),
  body("Varying only the split protocol produces the penalties in Table 2. On Tox21, macro ROC-AUC " +
    "falls .0713 between a random and a scaffold split; combining a test-set bootstrap with the " +
    "spread across the five committed splits gives 95% CI [.0413, .1013], which excludes zero. The " +
    "effect replicates on an independent dataset, where hERG-large loses .0526, and on a different " +
    "task, where one untuned forest on KIBA loses .0517 when molecules are held out and .1810 when " +
    "their scaffold groups go too."),
  ...apaTable({
    number: 2,
    title: "Accuracy Penalty From Varying Only the Train-Test Split Protocol",
    widths: [4200, 2046, 2046, 1788],
    allowBreak: true,
    header: ["Task and protocol", "Easier split", "Harder split", "Penalty"],
    rows: [
      ["Tox21, macro ROC-AUC, random → scaffold", ".8324 ± .0181", ".7611 ± .0227", ".0713"],
      ["hERG-large, ROC-AUC, random → scaffold", ".8946 ± .0120", ".8420 ± .0049", ".0526"],
      ["KIBA, Pearson *r*, random → cold-drug (untuned)", ".7841", ".7324", ".0517"],
      ["KIBA, Pearson *r*, random → scaffold-cold-drug (untuned)", ".7841", ".6031 ± .0160", ".1810"],
      ["KIBA, Pearson *r*, cold-drug → cold-drug and cold-target", ".6926", ".4902", ".2024"],
    ],
    note: "Each row varies only the split. Rows 3 and 4 are the same untuned forest " +
      "(max_features = 'sqrt'); the tuned forest reaches .8219 on random and .7289 on cold-drug and " +
      "was never run on scaffold-cold-drug. Row 5 is the mean of four tree configurations over five " +
      "seeds against their own cold-drug mean. Sources: results/baseline_metrics.csv, " +
      "results/binding_followups.csv, results/dual_ood_comparison.json.",
  }),
  body("Two external checks support the lower number. The Tox21 Challenge release " +
    "carries a cross-validation fold column assigned by the organizers, and running the identical " +
    "pipeline on that release under its own folds gives macro ROC-AUC **.7635 ± .0231**, which is " +
    ".0024 from our scaffold figure and .0689 below our random one, so the benchmark's own " +
    "partitioning behaves like a scaffold split. Second, on PDBbind's refined set, a different curator " +
    "with a physical unit (pK_{d}/pK_{i}), only ordering can be compared, and only " +
    "within a target: per-target Spearman correlation over the 124 external targets with at least " +
    "five ligands averages **.1572** against **.5167** for the identical statistic on our own " +
    "held-out KIBA fold, and the share of targets ordered in the right direction at all falls from " +
    "98% to 62%."),
  h2("Capacity and Pretraining Do Not Remove the Penalty"),
  body("We did not observe a consistent advantage for the graph network over the fingerprint at any " +
    "training-set size we tested. Over five training-set sizes " +
    "on the Tox21 scaffold split, GIN finishes at .7665 ± .0295 against the forest's " +
    ".7697 ± .0271 on the full 4,915-molecule training fold " +
    "(results/learning_curves.json); a separate single-task GIN control reaches .7689. Overlapping " +
    "error bars do not establish equivalence, and we do not claim it, only that the gap we expected " +
    "to find is not visible here. This curve uses three seeds rather than the five we require " +
    "elsewhere, because each point is a separate training run and the full grid is 60 fits; the " +
    "five-seed rule is applied to every claim that ranks one configuration above another. The " +
    "ordering matches what a 28-model benchmark reports under scaffold splits (Praski et al., 2025): " +
    "on 6,143 molecules the representation does not appear to be the bottleneck."),
  body("The configuration that scored highest is one we did not train: a frozen ESM-2 embedding fed to a small " +
    "MLP reaches Pearson *r* = .8510 on KIBA-random. The size of that lead depends on how well the " +
    "baseline is tuned: changing max_features from 'sqrt' to 0.3 moves the forest from " +
    ".7841 to .8219 and cuts the lead from +.0669 to +.0291. The embedding is also fragile where " +
    "it matters: the same " +
    "model scores .5820 on cold-drug, below the forest's .7324, and giving every protein a different " +
    "protein's embedding costs only .0467 Pearson *r* on the random split, so that channel behaves " +
    "as an identity lookup rather than a description of the binding site " +
    "(results/modality_ablation.json). Hence the shipped affinity model is the Extra " +
    "Trees configuration selected on cold-drug (*r* = .7407)."),
  body("Two further experiments bound the conclusion. Sharing a molecular encoder across the two " +
    "tasks does not transfer: over five seeds and six formal groups (30 test runs) single-task " +
    "toxicity leads every shared arm, and the .0869 gap we first measured belonged to training order " +
    "rather than to gradient interference, which the projection method of Yu et al. (2020) repairs " +
    "to no effect (Appendix D). The one " +
    "exception is a pretrained bioactivity embedding: CLAMP (Seidl et al., 2023) beats binary " +
    "Morgan bits on the Tox21 scaffold test fold by +.0835 PR-AUC (.3763 → .4598) and +.0819 " +
    "ROC-AUC, winning 5 of 5 seeds (paired *t* test *p* = .002), two to four times the seed " +
    "spread. It is not a clean representation result: CLAMP is pretrained on ChEMBL assays whose " +
    "overlap with Tox21 we cannot check, and 768 dense dimensions against 2,048 sparse bits " +
    "changes capacity as well."),
  h2("Confidence-Based Abstention Discards the Actives"),
  body("This is the result we find most consequential, and it is a control experiment rather than a " +
    "model. We rank the scaffold test set by four signals and discard the bottom half. Both " +
    "signals that come from the model leave a retained pool *harder* than the full test set: " +
    "distance of the predicted probability from .5 scores .2079 and disagreement among forest trees " +
    ".2024, against a full-coverage baseline of .3806, and both are beaten by discarding half the " +
    "molecules at random (.3983). Only maximum Tanimoto similarity to the training set, computed " +
    "without reference to the model, improves on full coverage (.4904), at every coverage level " +
    "(Figure D1, Table D2)."),
  body("PR-AUC depends on the positive rate of the pool it is computed on, and each rule retains a " +
    "different number of actives, so the PR-AUC column alone cannot carry the conclusion. The " +
    "second column can: the confidence rules keep 23.7% and 23.5% of the actives where a coin flip " +
    "keeps 48.3% and the similarity rule 54%. That is a statement about which molecules each rule " +
    "discards and does not depend on the metric. We did not measure whether these signals rank " +
    "individual *errors*; selective risk, the area under the risk-coverage curve and " +
    "error-detection AUROC would answer that, and we did not compute them."),
  body("The mechanism is class imbalance, and the discussion draws out why it should recur " +
    "elsewhere. Calibration does not repair it, because calibration is a " +
    "statement about a population and abstention a question about an individual. A screening tool " +
    "should not derive its do-not-trust marker from the model it is hedging."),
  h2("Docking: Accuracy and Physical Validity Are Different Numbers"),
  body("Our first docking benchmark was 20 co-crystal structures of one protein, which cannot support " +
    "a claim about docking in general. Replacing it with 513 cross-target complexes, docked by Vina " +
    "into the crystal pocket, gives 52.8% top-pose and 78.5% best-of-nine accuracy within 2 Å over " +
    "the 447 that produced a pose, with 98.4% of top poses physically valid and 52.3% accurate and " +
    "valid at once (results/docking_scaleup.json). We report both defensible denominators: 52.8% " +
    "among the complexes the pipeline processed, and 46.0% end to end over all 513. Of the 66 with " +
    "no pose, 61 were excluded because residues Meeko could not parameterize line the binding site; " +
    "whether that exclusion favors the rate cannot be settled from our data (Appendix D). The " +
    "per-target spread one binding site could never have shown is 62.3% on Astex against 50.8% on " +
    "PoseBusters."),
  body("Blind docking separates the two axes more sharply. On the 20 EGFR co-crystals, DiffDock " +
    "searching the whole receptor places **15 of 20** top-ranked poses within 2 Å, against 8 of 20 " +
    "for the historical Vina runs with the pocket supplied, but only 7 of 20 are PoseBusters-valid " +
    "and only **5 of 20** are both (results/egfr_formal_evaluation/summary.json). The accuracy figure " +
    "alone suggests blind docking solves three quarters of these structures; the pose a user would be " +
    "shown is usable in a quarter of cases."),
  h2("The Application"),
  body("Figure 2 shows the tool, a FastAPI service over the committed models with a React interface, " +
    "on the 50-molecule demonstration set: 24 EGFR or HER2 inhibitors, 16 other kinase drugs and 10 " +
    "non-kinase controls, resolved by name through the PubChem application programming interface " +
    "(Kim et al., 2023). Its behavior follows from the results rather than from " +
    "taste. The verdict is stated first and negatively, as 6 of 50 molecules sit inside both " +
    "applicability domains, and the applicability map plots each molecule's toxicity-side against " +
    "its binding-side similarity with both thresholds drawn as lines; the threshold is a slider " +
    "that rejudges every row live. A molecule outside a domain keeps its row and its rank with the " +
    "score withheld, because dropping rows remaps every later prediction onto the wrong molecule."),
  body("Three protocols are easy to confuse here. **Selection** chose Extra Trees on the cold-drug " +
    "validation folds; its test score on that protocol is Pearson *r* = .7407 over five seeds. " +
    "**Deployment** ships the seed-0 fit, which scores *r* = .7073 on its own cold-drug test fold " +
    "and produces every affinity number the interface shows. **Serving verification** is a separate " +
    "check on the two committed neural paths over the 11,720 pairs of the random-split test fold: " +
    "the frozen ESM-2 MLP reproduces *r* = .8487 and the multi-task GIN *r* = .6834, each matching " +
    "its training-time metric. It caught a predictor feeding raw ESM-2 vectors to a model trained " +
    "on standardized ones, which scored .4832 while producing plausible output. The .7407 and .8487 " +
    "figures describe different models on different splits and are not comparable."),
  body("A " +
    "character-level gated recurrent unit fine-tuned on KIBA strings closes the loop: of its 7 novel " +
    "parsable molecules the tool marks almost all untrustworthy, the expected answer for a generator " +
    "rewarded for novelty (Appendix D)."),
  ...apaFigure({
    number: 2,
    title: "The Screening Interface on the 50-Molecule Demonstration Set",
    file: "docs/report-app-board.png",
    width: 500, height: 213,
    note: "Filled points are trusted by both models; hollow points fall outside at least one " +
      "applicability domain, and the separately outlined hollow points are the ten non-kinase " +
      "controls. The two threshold lines partition the plot into the four regions named " +
      "in its corners.",
  }),

  h1("Discussion"),
  h2("Why These Methods Fit These Data, and Where the Finding Transfers"),
  body("The fingerprint-and-trees pairing is matched to these data rather than a concession. A " +
    "Morgan fingerprint is a sparse binary indicator of local substructures and an axis-aligned " +
    "tree asks exactly the question that representation answers; with 6,143 molecules, 2,156 " +
    "scaffolds, and positive rates near 3%, the effective sample size for a rare endpoint is a few " +
    "hundred actives, one to two orders of magnitude below where a trained graph encoder repays its " +
    "parameters. A practitioner facing data that are small, highly structured and severely " +
    "imbalanced should budget effort for the split and the baseline before the architecture."),
  body("What makes that pairing fit is a property of this dataset rather than of chemistry in " +
    "general, and it is visible in Figure 1: 12 sparse binary labels with 18.7% of the cells never " +
    "measured, positive rates between 3.08% and 18.32%, and 2,156 scaffold groups whose sizes span " +
    "three decades. Data that are small, correlated in blocks and severely imbalanced give a " +
    "high-capacity encoder little to fit that the substructure indicator does not already encode, " +
    "which is why the learning curves show the graph network and the forest converging: at 4,915 " +
    "training molecules the gap is −.0032, inside a seed-to-seed spread of .02 to .03. On this " +
    "dataset the representation does not appear to be what limits accuracy."),
  body("The abstention result rests on a mechanism that is not specific to chemistry, and the " +
    "argument for it does not mention molecules. A classifier fitted at a 3% to 18% positive rate " +
    "places most of its minority class near the decision boundary and most of the majority class far " +
    "from it, so any rule that keeps the confident half keeps mostly predicted negatives: we measure " +
    "23.7% of the actives retained against 48.3% for a coin flip. Nothing in that reasoning depends " +
    "on the input being a molecule, only on the label distribution, so we expect the same inversion " +
    "wherever the positive class is both rare and the reason the model exists."),
  body("Fraud detection, rare-disease triage and defect detection have that shape: each trains on a " +
    "rare positive class that is the point of the model, and each is usually served with a " +
    "confidence score. Our result says that score will abstain on the cases the system exists to " +
    "catch, and that the repair needs no retraining, only a distance or density signal computed in " +
    "the input space and judged against the training set."),
  body("The boundary of that claim is the metric. Chemistry is convenient because its input space " +
    "has a standard one; a domain without it would need a learned density estimate, which " +
    "reintroduces the dependence we removed. The split finding applies wherever rows are grouped by " +
    "a latent entity that is not a column of the table, such as the scaffold here or the patient in " +
    "a clinical table, and the transferable part is the procedure: identify the grouping variable, " +
    "count how many groups straddle the default split (140 to 168 of 2,156 here), and report the " +
    "same model under both protocols."),
  h2("Comparison With Published Systems, and What the Project Taught Us"),
  body("Table D1 places our tuned forest next to four published KIBA results. Our concordance index " +
    "of .8420 passes KronRLS (.782) and SimBoost (.836) and trails DeepDTA (.863) and GraphDTA " +
    "(.891); on mean squared error we trail SimBoost as well, so quoting only the ranking metric " +
    "would be cherry-picking. The comparison is not like-for-like " +
    "because each published figure uses its authors' own split and preprocessing. We do not claim " +
    "state of the art, and all five rows describe a random split that none of them varies."),
  body("Three practices were worth their cost: tuning the baseline before comparing against it, " +
    "which halved a result we would otherwise have overclaimed; committing split index files " +
    "rather than recomputing them, which made experiments from different months comparable; and " +
    "checking the serving path against the training metric, which caught the standardization bug " +
    "described above. Our first docking benchmark also turned out to be too small to contradict " +
    "us: widening the hand-cleaned 20-structure set to 513 complexes exposed a preparation failure " +
    "mode affecting a third of external complexes."),
  h2("Limitations and Future Work"),
  body("Five limitations bound every claim above. First, **this is not state of the art**: we trail " +
    "the neural baselines of Table D1, and an off-the-shelf frozen embedding beat everything we " +
    "trained. Second, **the applicability threshold is a choice**: *s*(*m*) = .4 was fixed before " +
    "the abstention study and is optimal for no particular cost ratio, so it is a live slider. " +
    "Third, **evaluation breadth is limited**: blind docking on one target, toxicity on one dataset " +
    "with one replication, and affinity on two benchmarks with one external set. Fourth, **there is " +
    "no prospective validation**, because PDBbind's measurements predate the model. Finally, **the " +
    "open directions are representational**: CLAMP has not been carried to affinity, and the " +
    "protein channel needs a representation of the binding site rather than of the sequence."),

  h1("Conclusion"),
  body("We set out to measure how far accuracy degrades when test molecules are structurally unlike " +
    "training molecules. The degradation is large (.0713 macro ROC-AUC on Tox21 and .1810 Pearson " +
    "*r* on KIBA under a scaffold-cold-drug hold-out), it belongs to the task rather than to our " +
    "splitting code, because the Tox21 Challenge's own folds agree with our scaffold split to within " +
    ".0024, and no model we tried removes it. Model confidence also ranked worse than a random " +
    "abstention rule, whereas a distance computed without the model ranked best, so a tool " +
    "reporting only its benchmark score inherits that ambiguity silently."),
  body("For a practitioner, we recommend a fingerprint-plus-tree model selected on the hardest split " +
    "the use case permits, paired with an input-space applicability gate, which is what we ship, at " +
    "Pearson *r* = .7407 on cold-drug rather than the .8510 available on a random split. We would " +
    "not use the frozen protein embedding where new molecules are the point (*r* = .5820 on " +
    "cold-drug), and our results suggest that scaffold diversity matters more for generalization " +
    "than adding structurally similar molecules, though we did not run the comparison that would " +
    "establish the trade-off."),
  body("An organization running this at scale should commit the split indices, so results from " +
    "different quarters stay comparable; compute the applicability signal in the same service that " +
    "computes the prediction, so a consumer cannot obtain one without the other; and evaluate the " +
    "serving path against the training metric at deployment time."),
];

/* ---------------------------------------------------------------- references */
const REFERENCES = [
  "Berman, H. M., Westbrook, J., Feng, Z., Gilliland, G., Bhat, T. N., Weissig, H., Shindyalov, I. N., & Bourne, P. E. (2000). The Protein Data Bank. *Nucleic Acids Research*, *28*(1), 235-242. https://doi.org/10.1093/nar/28.1.235",
  "Buttenschoen, M., Morris, G. M., & Deane, C. M. (2024). PoseBusters: AI-based docking methods fail to generate physically valid poses or generalise to novel sequences. *Chemical Science*, *15*(9), 3130-3139. https://doi.org/10.1039/D3SC04185A",
  "Chaubey, G. (2025). *Molecular toxicity prediction using ML* [Notebook]. Kaggle. https://www.kaggle.com/code/gyanendrachaubey/molecular-toxicity-prediction-using-ml",
  "Chung, M., Li, C., Muthukumaran, M. P., Wang, S., Iyer, A. R., Tan, S. Q. Y., Sathu, H., Nnamdi, M. C., Tamo, J. B., Marteau, B. L., & Wang, M. D. (2026). *Beyond random splits: Evaluating drug-target affinity models under chemically and biologically motivated distribution shifts*. arXiv. https://arxiv.org/abs/2610.03456",
  "Corso, G., Stärk, H., Jing, B., Barzilay, R., & Jaakkola, T. (2023). *DiffDock: Diffusion steps, twists, and turns for molecular docking*. In *International Conference on Learning Representations*. https://arxiv.org/abs/2210.01776",
  "Ebner, A., Bartmann, C., Topf, S., Luukkonen, S., Schimunek, J., & Klambauer, G. (2026). Measuring AI progress in drug discovery: A reproducible leaderboard for the Tox21 challenge. *Journal of Chemical Information and Modeling*, *66*(18), 11547-11555. https://doi.org/10.1021/acs.jcim.6c01148",
  "Huang, K., Fu, T., Gao, W., Zhao, Y., Roohani, Y., Leskovec, J., Coley, C. W., Xiao, C., Sun, J., & Zitnik, M. (2021). Therapeutics Data Commons: Machine learning datasets and tasks for drug discovery and development. In *Proceedings of the Neural Information Processing Systems Track on Datasets and Benchmarks* (Vol. 1). https://arxiv.org/abs/2102.09548",
  "Kartic, Seo, Y., Yi, S., & Park, T.-S. (2026). ToxBench: A leakage-audited multi-task benchmark for predictive toxicology with calibration, uncertainty, and applicability domain analysis. *BMC Bioinformatics*, *27*(1), Article 301. https://doi.org/10.1186/s12859-026-06621-x",
  "Kim, S., Chen, J., Cheng, T., Gindulyte, A., He, J., He, S., Li, Q., Shoemaker, B. A., Thiessen, P. A., Yu, B., Zaslavsky, L., Zhang, J., & Bolton, E. E. (2023). PubChem 2023 update. *Nucleic Acids Research*, *51*(D1), D1373-D1380. https://doi.org/10.1093/nar/gkac956",
  "Landrum, G. (n.d.). *RDKit: Open-source cheminformatics* [Computer software]. https://www.rdkit.org",
  "Lin, Z., Akin, H., Rao, R., Hie, B., Zhu, Z., Lu, W., Smetanin, N., Verkuil, R., Kabeli, O., Shmueli, Y., dos Santos Costa, A., Fazel-Zarandi, M., Sercu, T., Candido, S., & Rives, A. (2023). Evolutionary-scale prediction of atomic-level protein structure with a language model. *Science*, *379*(6637), 1123-1130. https://doi.org/10.1126/science.ade2574",
  "Mayr, A., Klambauer, G., Unterthiner, T., & Hochreiter, S. (2016). DeepTox: Toxicity prediction using deep learning. *Frontiers in Environmental Science*, *3*, Article 80. https://doi.org/10.3389/fenvs.2015.00080",
  "Nguyen, T., Le, H., Quinn, T. P., Nguyen, T., Le, T. D., & Venkatesh, S. (2019). *GraphDTA: Predicting drug-target binding affinity with graph neural networks*. bioRxiv. https://doi.org/10.1101/684662",
  "Öztürk, H., Özgür, A., & Ozkirimli, E. (2018). DeepDTA: Deep drug-target binding affinity prediction. *Bioinformatics*, *34*(17), i821-i829. https://doi.org/10.1093/bioinformatics/bty593",
  "Praski, M., Adamczyk, J., & Czech, W. (2025). *Benchmarking pretrained molecular embedding models for molecular representation learning*. arXiv. https://arxiv.org/abs/2508.06199",
  "Seidl, P., Vall, A., Hochreiter, S., & Klambauer, G. (2023). Enhancing activity prediction models in drug discovery with the ability to understand human language. In *Proceedings of the 40th International Conference on Machine Learning*. https://arxiv.org/abs/2303.03363",
  "Talagala, S. (2026). *Molecular toxicity prediction project* [Notebook]. Kaggle. https://www.kaggle.com/code/samadhitalagala/molecular-toxicity-prediction-project",
  "Tang, J., Szwajda, A., Shakyawar, S., Xu, T., Hintsanen, P., Wennerberg, K., & Aittokallio, T. (2014). Making sense of large-scale kinase inhibitor bioactivity data sets: A comparative and integrative analysis. *Journal of Chemical Information and Modeling*, *54*(3), 735-743. https://doi.org/10.1021/ci400709d",
  "Trott, O., & Olson, A. J. (2010). AutoDock Vina: Improving the speed and accuracy of docking with a new scoring function, efficient optimization, and multithreading. *Journal of Computational Chemistry*, *31*(2), 455-461. https://doi.org/10.1002/jcc.21334",
  "Waring, M. J., Arrowsmith, J., Leach, A. R., Leeson, P. D., Mandrell, S., Owen, R. M., Pairaudeau, G., Pennie, W. D., Pickett, S. D., Wang, J., Wallace, O., & Weir, A. (2015). An analysis of the attrition of drug candidates from four major pharmaceutical companies. *Nature Reviews Drug Discovery*, *14*(7), 475-486. https://doi.org/10.1038/nrd4609",
  "Wu, D. (2025). *QSAR_Tox21* [Notebook]. Kaggle. https://www.kaggle.com/code/dingfengwu/qsar-tox21",
  "Wu, Z., Ramsundar, B., Feinberg, E. N., Gomes, J., Geniesse, C., Pappu, A. S., Leswing, K., & Pande, V. (2018). MoleculeNet: A benchmark for molecular machine learning. *Chemical Science*, *9*(2), 513-530. https://doi.org/10.1039/C7SC02664A",
  "Xu, K., Hu, W., Leskovec, J., & Jegelka, S. (2019). How powerful are graph neural networks? In *International Conference on Learning Representations*. https://arxiv.org/abs/1810.00826",
  "Yu, T., Kumar, S., Gupta, A., Levine, S., Hausman, K., & Finn, C. (2020). Gradient surgery for multi-task learning. In *Advances in Neural Information Processing Systems* (Vol. 33). https://arxiv.org/abs/2001.06782",
];

const referencePage = [
  h1Break("References"),
  ...REFERENCES.map((r) => para(r, { indent: { left: INDENT, hanging: INDENT } })),
];

/*
 * The contributions statement follows the reference list, where report.html
 * also keeps it: with no author note on a student title page it has to live
 * somewhere, and the course excludes it from the 8-page body cap.
 */
const contributions = [
  h1Break("Statement of Contributions"),
  body("Jiaxin Liu led the molecular side of the work, which covers standardization, splits, the " +
    "Tox21 and hERG baselines, the graph and language-model encoders, calibration, the abstention " +
    "study, atom attribution, and the application's frontend. Zhenyu Wang led the protein and " +
    "structural side, which covers the ESM-2 embedding pipeline, the KIBA and DAVIS affinity models, " +
    "docking and the PoseBusters integration, the structural benchmarks, and the backend service. " +
    "The multi-task experiments, the external validation, the reproducibility harness, and this " +
    "report were joint work. We have no conflicts of interest to disclose. The code, committed split " +
    "indices, trained models, and result artifacts are openly available in the repository given in " +
    "Appendix A, and Appendix C states how generative artificial intelligence was used."),
];

/* ---------------------------------------------------------------- appendices */
const appendixA = [
  h1Break("Appendix A"),
  h1("Code, Data, and Setup"),
  body("The public repository is https://github.com/JiaxinLiu2000/Screening-Drug-Candidates-with-3D-Visualization. " +
    "Predicting from a fresh clone requires no dataset download and no GPU, because the trained " +
    "models and the 229 protein embeddings are committed. The setup is four commands: install the " +
    "pinned dependencies with pip install --no-deps -r requirements.txt; fetch the raw data with " +
    "python src/00_fetch_data.py, which is needed only to reproduce training; start the service with " +
    "python -m uvicorn app.backend.main:app --port 18731; and start the interface with npm install " +
    "and npm run dev inside app/frontend."),
  body("Scripts src/01 through src/37 produce every measurement quoted above, in order; src/38 " +
    "exports the committed models; and src/39 through src/59 are later additions, including the " +
    "external validation (src/52), the CLAMP comparison (src/53 and src/54), and the offline pose and " +
    "score caches used for demonstrations (src/57 through src/59). The script src/15_data_audit.py " +
    "recomputes 75 quantities from the committed artifacts, one row each in results/DATA_AUDIT.md, " +
    "and src/08_verify_repro.py --with-rf checks that the legacy artifacts rebuild byte-identically. " +
    "The file app/backend/test_api.py is the contract test for the application programming interface " +
    "(python -m unittest discover -s app/backend -t .). Fuller treatments live in ML_REPORT.md (every " +
    "ablation table), FINAL_REPORT.md (every number traced to an artifact), VERIFICATION.md " +
    "(reproduction evidence and its limits), results/ml_3080_five_seed/ (the six formal multi-task " +
    "groups), and results/egfr_formal_evaluation/ (EGFR pose tables)."),
];

const appendixB = [
  h1Break("Appendix B"),
  h1("Artificial Intelligence Prompts Used"),
  body("Every prompt given to the assistant is logged verbatim, with its date and purpose, in " +
    "PROMPTS.md in the repository (40 prompts, 1,485 lines, including the full text of every design " +
    "document referenced by a prompt). The log is reproduced there rather than here only because of " +
    "its length; it is part of the submission. Prompts 14 through 40 were recovered from the session " +
    "transcripts after the log fell behind during the interface rebuild; the log says so and marks " +
    "nothing as reconstructed, because every message in it is the exact recorded text."),
  body("In summary, prompts 1 through 5 set up the repository and ran the baseline, the " +
    "data-foundation validation, and the shared-encoder ablation; prompt 6 ran the external " +
    "comparison, calibration, abstention, and retuned baselines; prompt 7 drafted résumé text; " +
    "prompts 8 and 9 packaged the repository and moved it to GitHub; prompt 10 surveyed literature " +
    "released since development stopped and drafted the application's functional design; prompt 11 " +
    "addressed the instructor's comments and built the application; prompt 12 produced the " +
    "presentation deck; prompt 13 produced the progress report; prompts 14 through 27 specified and " +
    "built the interface, ending with a security audit of it; and prompts 28 through 40 asked what " +
    "remained worth doing and chose the costlier option each time, which produced the multi-task " +
    "five-seed study, the external validation, and the CLAMP comparison. We asked the assistant for " +
    "outcomes rather than for code, and the constraints that mattered most were on honesty rather " +
    "than implementation: pin every dependency, commit the split index files, never fabricate or " +
    "estimate a number, report negative results plainly, and never let a failing tool degrade into a " +
    "heuristic that keeps the authoritative name."),
];

const appendixC = [
  h1Break("Appendix C"),
  h1("Artificial Intelligence Usage Statement"),
  body("We used Anthropic's Claude (through the Claude Code command-line interface) and OpenAI's " +
    "Codex throughout this project. Their use covered implementation of the experiment scripts, the " +
    "backend service, and the web interface; debugging; literature and tooling search; and drafting " +
    "and editing of this report. We specified all experimental designs, split protocols, acceptance " +
    "criteria, and claims, and the committed scripts produced every number in this report, which we " +
    "reread from the artifacts in results/ rather than generating it with a language model. We " +
    "verified the content and take responsibility for it."),
];

/*
 * Appendix D carries the detail the body states a conclusion from: the course
 * caps the body at 8 pages and excludes appendices, so numbers a reader may
 * want to audit live here rather than being cut.
 */
const appendixD = [
  h1Break("Appendix D"),
  h1("Additional Results Detail"),
  ...apaTable({
    number: "D1",
    title: "Published KIBA Results Under Random Splits Compared With the Tuned Forest",
    widths: [5815, 2262, 2003],
    header: ["Method (KIBA, random split)", "CI", "MSE"],
    rows: [
      ["KronRLS (Öztürk et al., 2018)", ".782", "0.411"],
      ["SimBoost, gradient-boosted trees (Öztürk et al., 2018)", ".836", "0.222"],
      ["DeepDTA, CNN + CNN (Öztürk et al., 2018)", ".863", "0.194"],
      ["GraphDTA, GIN (Nguyen et al., 2019)", ".891", "0.139"],
      ["This work, tuned random forest", ".8420", "0.2297"],
    ],
    note: "CI = concordance index; MSE = mean squared error. Published figures use the authors' own " +
      "splits and preprocessing, so this is not a like-for-like comparison. Our row is the five-seed " +
      "mean of the tuned forest (max_features = 0.3); the untuned forest of Table 2 scores CI .8241. " +
      "Source: results/binding_followups.csv.",
  }),
  ...apaTable({
    number: "D2",
    title: "Macro PR-AUC After Discarding Half the Test Molecules, by Abstention Signal",
    widths: [5815, 2262, 2003],
    header: ["Abstention signal (Tox21 scaffold split, 50% coverage)", "PR-AUC", "Actives retained"],
    rows: [
      ["Distance of the predicted probability from .5", ".2079", "23.7%"],
      ["Disagreement among forest trees", ".2024", "23.5%"],
      ["Discarding half the molecules at random", ".3983", "48.3%"],
      ["Maximum Tanimoto similarity to the training set", ".4904", "53.8%"],
    ],
    note: "Macro PR-AUC on the retained pool; the full-coverage baseline is .3806. The mechanism is " +
      "in the last column: at a 3% to 18% positive rate, confidence-based abstention preferentially " +
      "discards actives. Source: results/abstention.json.",
  }),
  ...apaFigure({
    number: "D1",
    title: "Performance-Coverage Curves for Four Abstention Signals on the Tox21 Scaffold Split",
    file: "figures/abstention_risk_coverage.png",
    width: 488, height: 195,
    note: "The vertical axis on the left is macro PR-AUC on the retained pool, not a risk, so these " +
      "are not risk-coverage curves in the selective-prediction sense. The right panel shows what " +
      "each rule throws away. The two model-derived signals sit below random at every coverage below " +
      "1.0. Source: results/abstention.json.",
  }),
  body("**Multi-task arms.** Over five seeds and six formal groups (30 test runs) on Tox21 macro " +
    "ROC-AUC: single-task toxicity .7666 ± .0214, joint training .7441 ± .0216, PCGrad gradient " +
    "surgery (Yu et al., 2020) .7373 ± .0355, and sequential training at the default loss weight " +
    ".6622 ± .0222, recovering to .6923 ± .0209 once that weight is tuned on validation data. The " +
    "paired PCGrad-minus-joint difference is −.0069 ± .0190, so the projection method repairs " +
    "nothing here (results/ml_3080_five_seed/)."),
  body("**PDBbind denominators.** Of the refined set's 5,311 complexes, 5,026 survive our " +
    "standardizer and property filter and 5,014 share neither a molecule nor a protein sequence with " +
    "the training fold; the 124 targets quoted in the text are those with at least five scored " +
    "ligands (results/pdbbind_external.json)."),
  body("**Docking exclusions.** The 61 complexes excluded because Meeko could not parameterize " +
    "residues lining the binding site carry slightly smaller ligands than the scored ones (23.3 " +
    "against 25.3 heavy atoms), a difference that is not significant (*p* = .178), while within the " +
    "scored set larger ligands are measurably harder " +
    "(24.2 heavy atoms for hits against 26.5 for misses, *p* = .024). Ligand size therefore gives " +
    "no evidence that the exclusions removed difficult cases, but size is one factor among several " +
    "and the residues that defeated parameterization may themselves correlate with docking " +
    "difficulty, so the direction of the effect on the 52.8% rate cannot be determined from these " +
    "data. The end-to-end rate over all 513 complexes is 46.0% " +
    "(results/docking_scaleup.json)."),
  body("**Generated molecules.** The character-level gated recurrent unit sampled 256 SMILES " +
    "strings, of which 8 parsed in RDKit (3.125%), all 8 distinct and 7 absent from its training " +
    "subsets. Of those 7, one falls inside the toxicity applicability domain and none inside the " +
    "affinity domain (experiments/smiles_generation/)."),
];

/* Appendix E answers "how was this trained", which the body has no room for. */
const appendixE = [
  h1Break("Appendix E"),
  h1("Model Configurations"),
  body("Every value below is the one the committed code uses; the source file is named so a reader " +
    "can check it rather than take our word for it."),
  ...apaTable({
    number: "E1",
    title: "Model and Training Configuration, With the File That Defines Each Value",
    widths: [2400, 5280, 2400],
    textCols: true,
    allowBreak: true,
    header: ["Component", "Configuration", "Source"],
    rows: [
      ["Toxicity random forest",
       "RandomForestClassifier, 500 trees, class_weight='balanced', max_features='sqrt', one fit per endpoint; the tuned variant sets max_features = 0.3",
       "tox21lib/baseline.py; src/35_tuned_floor.py"],
      ["Affinity Extra Trees (shipped)",
       "ExtraTreesRegressor, 100 trees, max_features='sqrt', no tuning; Morgan r=2 2,048 bits plus the standardized mean-pooled ESM-2 vector; fitted on the kiba_cold_drug_seed0 training fold",
       "tox21lib/algosearch.py; models/registry.json"],
      ["GIN encoder",
       "4 GINEConv layers with bond features, hidden and output width 256, dropout 0.1, batch normalization, readout concatenating mean and max pooling",
       "tox21lib/models.py"],
      ["Neural training",
       "AdamW, learning rate 1e-3, weight decay 1e-5, batch size 256, at most 30 epochs, early stopping on the validation objective with patience 5",
       "tox21lib/train.py"],
      ["Losses",
       "Masked binary cross-entropy over the label cells that were measured; mean squared error for affinity; the multi-task objective adds them with the affinity weight drawn from {0.1, 0.5, 2, 5}",
       "tox21lib/models.py; tox21lib/train.py"],
      ["Protein representation",
       "esm2_t33_650M_UR50D, frozen, mean-pooled over residues with the attention mask, standardized before use",
       "tox21lib/protein_embed.py"],
      ["Calibration",
       "Isotonic regression fitted per endpoint on the validation fold",
       "src/28_tox_reliability.py"],
      ["Seeds",
       "Seeds 0-4 for every reported comparison; seeds 0-2 for the learning curves",
       "splits/; results/learning_curves.json"],
    ],
  }),
];

/* ------------------------------------------------------------------ document */
const doc = new Document({
  creator: "Jiaxin Liu and Zhenyu Wang",
  title: TITLE,
  description: "CS 6140 Machine Learning final project report, APA 7th edition format",
  styles: {
    default: {
      document: { run: { font: FONT, size: SIZE }, paragraph: { spacing: { line: LINE, before: 0, after: GAP } } },
      heading1: {
        run: { font: FONT, size: SIZE, bold: true, color: "000000" },
        paragraph: { spacing: { line: LINE, before: GAP, after: 0 }, alignment: AlignmentType.CENTER, keepNext: true },
      },
      heading2: {
        run: { font: FONT, size: SIZE, bold: true, color: "000000" },
        paragraph: { spacing: { line: LINE, before: GAP, after: 0 }, alignment: AlignmentType.LEFT, keepNext: true },
      },
      heading3: {
        run: { font: FONT, size: SIZE, bold: true, italics: true, color: "000000" },
        paragraph: { spacing: { line: LINE, before: GAP, after: 0 }, alignment: AlignmentType.LEFT, keepNext: true },
      },
    },
  },
  sections: [{
    properties: {
      page: {
        size: { width: 12240, height: 15840 },            // US Letter
        margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN },
      },
    },
    headers: {
      default: new Header({
        children: [new Paragraph({
          alignment: AlignmentType.RIGHT,
          spacing: { line: LINE, before: 0, after: 0 },
          children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: SIZE })],
        })],
      }),
    },
    children: [
      ...titlePage,
      ...abstractPage,
      ...bodyContent,
      ...referencePage,
      ...contributions,
      ...appendixA,
      ...appendixB,
      ...appendixC,
      ...appendixD,
      ...appendixE,
    ],
  }],
});

const out = path.join(__dirname, "report-apa.docx");
Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(out, buf);
  console.log(`wrote ${out} (${(buf.length / 1024).toFixed(1)} KB)`);
});
