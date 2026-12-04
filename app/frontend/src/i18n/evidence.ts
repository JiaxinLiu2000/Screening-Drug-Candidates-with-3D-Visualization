/**
 * 证据页（pages/Evidence.tsx、ui/evChart.tsx）的全部可见文字，中英两份。
 *
 * 带数字的文案一律写成函数，数字由调用方从 evidence.json 读出后传进来，
 * 这里只负责格式化和措辞——字典里没有任何手写的测量结果。
 * `zh` 的措辞逐字保留改版前的中文；英文按「方法/结果图注」的口吻写：
 * 句首大写、标题不加句号、范围用 en dash、数字与单位之间留空格。
 */

/* 数字格式：与语言无关，放在字典文件里是为了字典不依赖 ui/evChart（evChart 反过来要读字典）。 */
const f4 = (v: number) => v.toFixed(4);
const pct1 = (v: number) => `${(v * 100).toFixed(1)}%`;
const f2 = (v: number) => v.toFixed(2);
const signed = (v: number, d = 4) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(d)}`;

/** 一条「名称 数值」，图的 aria 摘要用。 */
type Pair = readonly [name: string, value: number];
/** 某个任务上「复杂模型赢没赢」的结局：每个规模都在抖动之内 / 部分在 / 没有一个在。 */
type Outcome = "none" | "partial" | "win";

const en = {
  /* ------------------------------------------------------------ 页面骨架 */
  title: "Evidence",
  eyebrow: "Findings · 9 measurements",
  lede: "One figure per measurement · Hover or Tab to a chart element to read its values",
  source: "Source",
  loading: "Loading measurements…",
  empty: "The result file for this measurement is not in this build",
  indexLabel: "The nine sections on this page",
  fig: (num: string) => `Fig. ${num}`,
  rail: {
    space: "Data space",
    splits: "Split difficulty",
    curves: "Learning curves",
    abstention: "Abstention",
    calibration: "Calibration",
    modality: "Input ablation",
    seeds: "Seed ranking",
    external: "External data",
    representation: "Representation",
  },
  kpi: {
    splits: {
      scale: "Bars: r on 0–1 (the chart's y-axis below); relative loss on 0–100%.",
      random: "Random split",
      randomCtx: "Same model · full input · Pearson r",
      both: "Cold-both split",
      bothCtx: (n: number) => `Tree models, mean of ${n} configurations`,
      loss: "Relative loss",
      lossCtx: (drug: number) => `Tree models, from ${f4(drug)} at cold_drug to cold_both`,
    },
    abstention: {
      scale: "Bars: full bar = 0.6 PR-AUC, the maximum of the chart's y-axis below.",
      best: "Best signal",
      bestCtx: (name: string) => name,
      random: "Random drop",
      randomCtx: "Reference: PR-AUC after keeping half",
      base: "No abstention",
      baseCtx: "PR-AUC with every sample kept",
    },
    calibration: {
      scale: "Bars: the two rates on 0–100%; the error bar is calibrated ÷ pre-calibration error (full bar = before).",
      pred: "Mean prediction",
      predCtx: "Mean of the raw scores",
      obs: "Observed positive rate",
      obsCtx: "Share of positives actually seen",
      ece: "Calibrated error (ECE)",
      eceCtx: (before: number) => `${f4(before)} before calibration`,
    },
    external: {
      scale: "Bars: ρ on 0–1 (full bar = perfect ranking), no bar when negative; the share on 0–100%.",
      ext: "External mean correlation",
      extCtx: (n: number) => `${n} entities, rank correlation each, then the mean`,
      int: "Model's own held-out set",
      intCtx: "Same statistic, as the control",
      neg: "Ranked the wrong way",
      negCtx: "Share of entities with ρ below 0",
    },
  },

  /* ------------------------------------------------------------ 图的公用部分 */
  scrubLabel: (label: string) => `${label}; use the left and right arrow keys to step`,

  /* ------------------------------------------------------------ 5.1 */
  space: {
    title: "The two tasks' data are adjacent, not overlapping",
    rows: {
      cross_a: "Toxicity set → binding set",
      cross_b: "Binding set → toxicity set",
      within_a: "Within toxicity set",
      within_b: "Within binding set",
    },
    thr: "0.40 threshold",
    above: (p: number) => `Above 0.40: ${pct1(p)}`,
    coord: (v: number) => `Similarity ${f2(v)}`,
    label: (c: readonly number[], w: readonly number[]) =>
      `Distribution of nearest-neighbour similarity: cross-dataset medians are ${f4(c[0])} and ${f4(c[1])}, within-dataset medians are ${f4(w[0])} and ${f4(w[1])}; a threshold line is drawn at 0.40`,
    readout: (name: string, b: { min: number; p25: number; p75: number; median: number; max: number; gt04: number; n: number }) =>
      `${name}: min ${f4(b.min)} · IQR ${f4(b.p25)}–${f4(b.p75)} · median ${f4(b.median)} · max ${f4(b.max)} · ${pct1(b.gt04)} above 0.40 (n = ${b.n})`,
    caption: (c: readonly number[], w: readonly number[], gtC: readonly number[], gtW: readonly number[]) =>
      `Median nearest-neighbour similarity across datasets is ${f4(c[0])} (${f4(c[1])} in the reverse direction), against ${f4(w[0])} and ${f4(w[1])} within each dataset. 0.40 is the threshold this app uses to call a prediction trusted: only ${pct1(gtC[0])} and ${pct1(gtC[1])} of samples cross it across datasets, against ${pct1(gtW[0])} and ${pct1(gtW[1])} within them.`,
    note: (
      davis: { n: number; median: number; verdict: string },
      crossBn: number,
      crossAMedian: number,
      kibaVerdict: string,
      exact: number,
    ) =>
      `Compared with Davis alone (${davis.n} molecules), the toxicity set's median is ${f4(davis.median)}, verdict “${davis.verdict}”; against the ${crossBn} molecules here it rises to ${f4(crossAMedian)}, verdict “${kibaVerdict}”. The two sets share ${exact} identical molecules. Boxes are the interquartile range, the bar is the median, whiskers run from minimum to maximum.`,
  },

  /* ------------------------------------------------------------ 5.2 */
  splits: {
    title: "Change the split and the score drops, level by level",
    series: (n: number): [string, string] => ["Same model · full input", `Mean of ${n} tree-model configurations`],
    seriesShort: (n: number): [string, string] => ["Same model · full input", `${n} tree models, mean`],
    noteSeeds: (std: number) => `(±${f4(std)} across seeds)`,
    noteConfigs: (n: number) => `(mean of ${n} configurations)`,
    coord: (v: number) => `r ${f2(v)}`,
    label: (bars: readonly Pair[]) =>
      `Pearson correlation falls as the split gets harder: ${bars.map(([n, v]) => `${n} ${f4(v)}`).join(", ")}`,
    readout: (label: string, v: number, note: string, drop: number | null) =>
      `${label}: Pearson r ${f4(v)} ${note}${drop !== null ? ` · ${signed(drop)} to the next level` : ""}`,
    caption: (both: number, relDropPct: number) =>
      `Same model, same data; only the split rule changes. At the hardest level (neither the item nor the entity seen in training) the score falls to ${f4(both)}, a relative loss of ${relDropPct.toFixed(1)}%.`,
    note: (drug: number, both: number, missing: readonly string[]) =>
      `This loss is for one set of tree models going from ${f4(drug)} at cold_drug to ${f4(both)} at cold_both; the three bars on the left are a different model, so the two groups are not on the same scale and are drawn separately. ${
        missing.length > 0 ? `The result file has no value for ${missing.join(", ")}, so ${missing.length > 1 ? "they are" : "it is"} not drawn. ` : ""
      }The y-axis starts at 0.`,
  },

  /* ------------------------------------------------------------ 5.3 */
  curves: {
    task: (raw: string) => ({ tox21_scaffold: "Toxicity task", kiba_random: "Binding task" })[raw] ?? raw,
    title: (items: readonly { task: string; kind: Outcome }[]) => {
      const verb: Record<Outcome, string> = { none: "does not win", partial: "mostly does not win", win: "wins" };
      if (items.length === 0 || items.every((i) => i.kind === "none")) return "The complex model does not win at any training-set size";
      if (items.every((i) => i.kind === items[0].kind)) return `The complex model ${verb[items[0].kind]} on every task`;
      return `The complex model: ${items.map((i) => `${verb[i.kind]} on the ${i.task.toLowerCase()}`).join("; ")}`;
    },
    sub: (task: string, metric: string) => `${task} · ${metric}`,
    xTitle: "Training-set size (log scale)",
    coord: (metric: string, v: number) => `${metric} ${v.toFixed(3)}`,
    label: (task: string, metric: string, models: readonly string[], gap5: number, gap100: number) =>
      `Learning curve for the ${task.toLowerCase()} (${metric}), ${models.join(" and ")}; x-axis is training-set size on a log scale, bands are ±1 standard deviation; the gap is ${signed(gap5)} at the smallest size and ${signed(gap100)} at full size`,
    readout: (n: number, items: readonly { m: string; mean: number; std: number }[], gap: number, within: boolean) =>
      `${n} training molecules: ${items.map((i) => `${i.m} ${f4(i.mean)} ±${f4(i.std)}`).join(" · ")} · gap ${signed(gap)} (${within ? "below" : "above"} jitter)`,
    head: (sizes: number, seeds: number) => `${sizes} training-set sizes, ${seeds} seeds.`,
    per: (task: string, gap5: number, gap100: number, kind: Outcome, small: number, total: number, worst: number) =>
      `${task}: the gap between the two lines is ${signed(gap5)} at the smallest size and ${signed(gap100)} at full size, ${
        kind === "none"
          ? "always smaller than the seed-to-seed jitter of a single configuration."
          : kind === "win"
            ? `larger than the seed jitter at every size (maximum jitter ${f4(worst)}); the two models do separate on this task.`
            : `below the seed jitter at ${small} of ${total} sizes and above it at the rest.`
      }`,
    note: (seeds: number) =>
      `Bands are ±1 standard deviation (${seeds} seeds). The y-axes do not start at 0; each range is written on its axis, because the error bands are only hundredths wide and would collapse to a line if drawn from 0. The sign of the gap is first model minus second.`,
  },

  /* ------------------------------------------------------------ 5.4 */
  abstention: {
    title: "The model does not know what it does not know",
    signal: {
      tanimoto_to_train: ["Distance to", "training set"],
      random: ["Random", "drop"],
      distance_from_half: ["Confidence:", "from 0.5"],
      forest_agreement: ["Forest", "agreement"],
    } as Record<string, [string, string]>,
    // 柱下标签放不下完整名字；完整名字用于读数和 aria
    full: {
      tanimoto_to_train: "Distance to the training set",
      random: "Random drop",
      distance_from_half: "Model confidence: distance from 0.5",
      forest_agreement: "Model confidence: forest agreement",
    } as Record<string, string>,
    above: "Above random",
    below: "Below random",
    aboveShort: "> random",
    belowShort: "< random",
    coord: (v: number) => `PR-AUC ${v.toFixed(3)}`,
    ref: (v: number) => `Random drop ${f4(v)}`,
    label: (items: readonly Pair[]) =>
      `PR-AUC after keeping the most trusted half of the samples: ${items.map(([n, v]) => `${n} ${f4(v)}`).join(", ")}; random drop is the reference line`,
    readout: (
      label: string,
      name: string,
      s: { pr_at_50: number; pr_full: number; recall_50: number; pos_rate_50: number },
      beats: boolean | null,
    ) =>
      `${label} (${name}): PR-AUC ${f4(s.pr_at_50)} after keeping half, ${f4(s.pr_full)} with no abstention; the kept half recovers ${pct1(s.recall_50)} of positives, positive rate ${pct1(s.pos_rate_50)}${beats === null ? "" : beats ? " · above random" : " · below random"}`,
    caption: (losers: readonly number[], randomV: number | null, bestV: number | null) =>
      `Keeping only the most trusted half of the samples should improve the metric. ${
        losers.length > 0 && randomV !== null
          ? `Selecting by the model's own confidence makes it worse (${losers.map(f4).join(" and ")}, below random drop at ${f4(randomV)}). `
          : ""
      }${bestV !== null ? `Only “distance to the training set” genuinely improves it, to ${f4(bestV)}. ` : ""}This is the entire basis for the Tox · Bind trust marks in the interface, and the origin of the 0.40 threshold.`,
    note: (base: number | null, split: string) =>
      `${base !== null ? `PR-AUC with no abstention (all samples kept) is ${f4(base)}. ` : ""}Split: ${split}. The y-axis starts at 0.`,
  },

  /* ------------------------------------------------------------ 5.5 */
  calibration: {
    title: "Raw scores are not probabilities",
    endpoint: "Endpoint",
    all: (n: number) => `All ${n} (thick line is the mean)`,
    option: (name: string, fit: number, valid: number) => `${name} (fit ${fit}, validation ${valid})`,
    legendMean: "Mean curve",
    legendEach: "Each endpoint",
    legendDiag: "y = x (score equals probability)",
    xTitle: "Raw score",
    yTitle: "Calibrated",
    scrub: "Calibration curve readout",
    coord: (v: number) => `Raw ${f2(v)}`,
    label: (n: number) =>
      `Reliability diagram: calibration curves for ${n} endpoints and their mean; the diagonal is "raw score equals probability", and the curves sit systematically off it`,
    readout: (t: number, n: number, meanV: number, chosen: { name: string; v: number } | null) =>
      `Raw score ${f2(t)} → calibrated: mean of ${n} endpoints ${f4(meanV)}${chosen ? ` · ${chosen.name} ${f4(chosen.v)}` : ""} (diagonal is ${f2(t)})`,
    caption: (ratio: number, pred: number, obs: number, n: number, before: number, after: number) =>
      `If the model output were a probability, the curve would hug the diagonal. Measured, it runs systematically high by about ${ratio.toFixed(1)}× (mean prediction ${f4(pred)}, observed positive rate ${f4(obs)}). These ${n} curves are fitted on the validation fold and cut the expected calibration error from ${f4(before)} to ${f4(after)}; the app shows the calibrated numbers.`,
    note: (method: string) =>
      `Method: ${method}. The two errors are means of per-run fits on scaffold splits. Both axes run from 0 to 1.`,
  },

  /* ------------------------------------------------------------ 5.6 */
  modality: {
    title: "A large component is mostly doing a lookup",
    mode: {
      both: "Full input",
      drug_only: "Drug only",
      protein_only: "Protein only",
      shuffled_protein: "Protein shuffled",
    } as Record<string, string>,
    // 柱顶的单字标记，不靠颜色深浅也能认出是哪一种输入
    mark: { both: "F", shuffled_protein: "S", drug_only: "D", protein_only: "P" } as Record<string, string>,
    coord: (pctV: number) => `Share ${pctV.toFixed(0)}%`,
    label: (items: readonly Pair[]) =>
      `Score as a share of full input for each input combination: ${items.map(([s, v]) => `under ${s}, with the protein shuffled, ${pct1(v)} is retained`).join("; ")}`,
    readout: (split: string, mode: string, share: number, mean: number, std: number) =>
      `${split} · ${mode}: ${pct1(share)} of full input (Pearson r ${f4(mean)} ±${f4(std)})`,
    caption:
      "Shuffle that part of the input and the score barely drops under a random split, which means the model was only using it to recognize which entity this is. Only under splits where the entity was never seen does it contribute information.",
    note: (firstSplit: string, firstShare: number, lastSplit: string, lastShare: number) =>
      `With the protein shuffled, ${pct1(firstShare)} of the score is retained under the ${firstSplit} split and only ${pct1(lastShare)} under the ${lastSplit} split. The dashed line is full input = 1.0; the y-axis starts at 0.`,
  },

  /* ------------------------------------------------------------ 5.7 */
  seeds: {
    title: "One seed says the ranking reverses; five seeds say it does not",
    legendSwap: "Configurations whose rank swaps between the two columns",
    legendSame: "Configurations whose rank is unchanged",
    legendBand: "Right-hand bars: minimum to maximum across seeds",
    headLeft: "Seed 0 only",
    headRight: (n: number) => `Mean of ${n} seeds`,
    coord: (metric: string, v: number) => `${metric} ${v.toFixed(3)}`,
    label: (nGroups: number, metric: string, topFirst: string, seeds: number, topMean: string, nCross: number) =>
      `Rank of ${nGroups} configurations on ${metric}: with seed 0 alone the top one is ${topFirst}, with the mean of ${seeds} seeds it is ${topMean}; ${nCross} pairs of configurations have crossing lines; each configuration's seed spread is drawn in the right column`,
    readout: (
      g: string,
      first: number,
      r0: number,
      seeds: number,
      mean: number,
      r1: number,
      min: number,
      max: number,
      sd: number,
      hot: boolean,
    ) =>
      `${g}: seed 0 gives ${f4(first)} (rank ${r0}) → mean of ${seeds} seeds ${f4(mean)} (rank ${r1}) · seed range ${f4(min)}–${f4(max)} · standard deviation ${f4(sd)}${hot ? " · rank swapped" : ""}`,
    caption: (total: number, seeds: number) =>
      `${total} configurations, ${seeds} fixed seeds. Looking at the first seed alone gives one ranking; the mean over ${seeds} seeds gives another. And the gaps between groups are smaller than the seed-to-seed jitter within a group, so there is no ranking to report.`,
    note: (
      topFirst: string,
      seeds: number,
      topMean: string,
      spread: number,
      sdMin: number,
      sdMax: number,
      omitted: number,
      lo: number,
      hi: number,
    ) =>
      `With seed 0 alone the top configuration is ${topFirst}; with the mean of ${seeds} seeds it is ${topMean}. Group means differ by at most ${f4(spread)} in the chart, while each group's own seed standard deviation is ${f4(sdMin)}–${f4(sdMax)}. ${
        omitted > 0 ? `${omitted} other ${omitted === 1 ? "configuration does" : "configurations do"} not measure this metric and ${omitted === 1 ? "is" : "are"} not shown. ` : ""
      }The y-axis does not start at 0 (${f2(lo)}–${f2(hi)}); otherwise all points would bunch together.`,
  },

  /* ------------------------------------------------------------ 5.8 */
  external: {
    title: "Change the data source and only a weak signal remains",
    bin: (a: number, b: number, count: number) =>
      `ρ from ${a.toFixed(1)} to ${b.toFixed(1)}: ${count} ${count === 1 ? "entity" : "entities"}`,
    internal: (n: number, mean: number, median: number, sd: number, fracPos: number) =>
      `The model's own held-out set (${n} entities): mean ${f4(mean)} · median ${f4(median)} · standard deviation ${f4(sd)} · ${pct1(fracPos)} of entities right of 0`,
    left0: (p: number) => `${pct1(p)} fall left of 0`,
    reversed: "= ranking fully reversed",
    mean: (v: number) => `Mean ${f4(v)}`,
    control: "Control: the model's own held-out set (summary only, no per-entity values)",
    controlShort: "Control: held-out set (summary only)",
    yTitle: "Entities",
    scrub: "Histogram of ρ on the external data",
    coord: (v: number) => `ρ ${f2(v)}`,
    label: (mean: number, negPct: number, intMean: number) =>
      `Histogram of per-entity rank correlation ρ on the external data: mean ${f4(mean)}, ${pct1(negPct)} of entities have ρ below 0; below it, a summary of the same statistic on the model's own held-out set, mean ${f4(intMean)}`,
    caption: (nScored: number, nEntities: number, extMean: number, intMean: number, negPct: number) =>
      `${nScored.toLocaleString("en-US")} external records, with rank correlation computed separately for each of ${nEntities} entities. The external mean is ${f4(extMean)}, against ${f4(intMean)} for the same statistic on the model's own held-out set. ${(negPct * 100).toFixed(1)}% of entities are ranked in the wrong direction.`,
    note: (nRaw: number, dropped: number, scored: number, disjoint: number, minLig: number) =>
      `${nRaw.toLocaleString("en-US")} raw records; ${dropped} were removed by the same size filter used in training, leaving ${scored.toLocaleString("en-US")}, of which ${disjoint.toLocaleString("en-US")} are fully disjoint from the training set. Each entity needs at least ${minLig} records to be computed. The chart above uses 0.1-wide bins; the control below shows mean ± 1 standard deviation (thick line), median (vertical bar) and mean (dot) on the same axis.`,
    fold: "What this external data is, and why only ranking is compared",
    foldLang: undefined as string | undefined,
  },

  /* ------------------------------------------------------------ 5.9 */
  representation: {
    title: "Four representation problems: the first three had no effect, the fourth did",
    earlier: {
      sp1: "5.2 Across the four configurations",
      sp2: "5.2 Counts vs binary",
      curve: (task: string) => `5.3 ${task} (median)`,
    },
    subDiff: (a: string, b: string) => `Paired per-seed difference (${a} − ${b})`,
    legendDiff: "One seed's difference",
    legendBand: "Grey band: seed-to-seed jitter of the same configuration (±1×)",
    subRatio: "Gap as a multiple of seed jitter",
    legendEarlier: "Comparisons from earlier sections",
    legendHere: "Comparisons in this section",
    oneX: "1× = one seed's jitter",
    offAxis: " ▸ off axis",
    coordDiff: (v: number) => `Diff ${signed(v, 3)}`,
    coordRatio: (v: number) => `${f2(v)}×`,
    labelDiff: (items: readonly Pair[], same: number) =>
      `Paired per-seed difference in ${items.length} comparisons: ${items.map(([n, v]) => `${n} mean ${signed(v)}`).join(", ")}; all seed differences are above 0 in ${same} comparisons; grey bands are each comparison's seed jitter`,
    readoutDiff: (
      label: string,
      diffs: readonly { seed: number | string; diff: number }[],
      mean: number,
      std: number,
      wins: number,
      n: number,
      a: string,
    ) =>
      `${label}: ${diffs.map((x) => `seed ${x.seed} ${signed(x.diff)}`).join(", ")} · mean ${signed(mean)} · seed jitter ${f4(std)} · ${a} higher in ${wins}/${n} seeds`,
    labelRatio: (items: readonly Pair[]) =>
      `Gap divided by seed jitter: ${items.map(([n, v]) => `${n} ${f2(v)}×`).join(", ")}; a reference line is drawn at 1×`,
    readoutRatio: (label: string, v: number) => `${label}: gap is ${f2(v)}× the seed jitter`,
    caption: (
      same: number,
      total: number,
      seeds: number,
      head: readonly { metric: string; diff: number }[],
      comparison: string,
      min: number,
      max: number,
      small: { n: number; min: number; max: number } | null,
      big: readonly { label: string; v: number }[],
    ) =>
      `${same === total ? `All ${seeds} seeds agree in sign` : `${same} of ${total} comparisons have all ${seeds} seeds agreeing in sign`}, with a paired difference of ${head.map((r) => `${r.metric} ${signed(r.diff)}`).join(", ")} (${comparison}). That gap is ${f2(min)}–${f2(max)}× the seed jitter${
        small ? `; ${small.n} comparison${small.n === 1 ? "" : "s"} in earlier sections ${small.n === 1 ? "is" : "are"} only a fraction of jitter (${f2(small.min)}–${f2(small.max)}×)` : ""
      }${big.length > 0 ? `, with the exception of ${big.map((b) => `${b.label} (${f2(b.v)}×)`).join(", ")}` : ""}. ${
        big.length === 0 ? "In a body of work that otherwise reports negative results, this is the only positive result that holds up." : ""
      }`,
    note: (a: string, b: string, dlo: number) =>
      `Differences are ${a} − ${b}, with ROC-AUC and PR-AUC on one row each; the x-axis starts at ${f2(dlo)} because left of 0 there is only the grey band. “Multiple” is each comparison's gap divided by its own seed jitter, so metrics in different units can share one axis.`,
  },
};

const zh: typeof en = {
  title: "证据",
  eyebrow: "结论 · 9 项测量",
  lede: "每项测量一张图 · 悬浮或用 Tab 聚焦图上的元素可读数值",
  source: "出处",
  loading: "读取测量结果…",
  empty: "这项测量的结果文件不在这个构建里",
  indexLabel: "本页的九节",
  fig: (num) => `图 ${num}`,
  rail: {
    space: "数据空间",
    splits: "切分难度",
    curves: "学习曲线",
    abstention: "弃答",
    calibration: "校准",
    modality: "输入消融",
    seeds: "种子排名",
    external: "外部数据",
    representation: "表示问题",
  },
  kpi: {
    splits: {
      scale: "柱：r 按 0–1 画（与下图纵轴一致），相对损失按 0–100%。",
      random: "随机切分",
      randomCtx: "同一个模型 · 完整输入 · Pearson r",
      both: "双冷切分",
      bothCtx: (n) => `树模型，${n} 个配置的均值`,
      loss: "相对损失",
      lossCtx: (drug) => `树模型，从 cold_drug 的 ${f4(drug)} 到 cold_both`,
    },
    abstention: {
      scale: "柱：满柱 = 0.6 PR-AUC，即下图纵轴的上限。",
      best: "最好的信号",
      bestCtx: (name) => name,
      random: "随机丢弃",
      randomCtx: "参考线：保留一半后的 PR-AUC",
      base: "不弃答",
      baseCtx: "全部样本都保留时的 PR-AUC",
    },
    calibration: {
      scale: "柱：两个比率按 0–100% 画；误差柱 = 校准后 ÷ 校准前（满柱 = 校准前）。",
      pred: "平均预测",
      predCtx: "原始分数的均值",
      obs: "实际阳性率",
      obsCtx: "观测到的阳性比例",
      ece: "校准后的期望误差",
      eceCtx: (before) => `校准前 ${f4(before)}`,
    },
    external: {
      scale: "柱：ρ 按 0–1 画（满柱 = 排序完全正确），为负时不画柱；占比按 0–100%。",
      ext: "外部数据的平均相关",
      extCtx: (n) => `${n} 个实体，各自算秩相关后取均值`,
      int: "模型自己留出集",
      intCtx: "同一个统计量，作对照",
      neg: "排序方向反了",
      negCtx: "ρ 小于 0 的实体占比",
    },
  },

  scrubLabel: (label) => `${label}，用左右方向键逐格查看`,

  space: {
    title: "两个任务的数据，是相邻而不是重叠",
    rows: {
      cross_a: "毒性集 → 结合集",
      cross_b: "结合集 → 毒性集",
      within_a: "毒性集内部",
      within_b: "结合集内部",
    },
    thr: "0.40 门限",
    above: (p) => `越过 0.40：${pct1(p)}`,
    coord: (v) => `相似度 ${f2(v)}`,
    label: (c, w) =>
      `最近邻相似度的分布：跨数据集的中位数是 ${f4(c[0])} 和 ${f4(c[1])}，数据集内部是 ${f4(w[0])} 和 ${f4(w[1])}；0.40 处有一条门限线`,
    readout: (name, b) =>
      `${name}：最小 ${f4(b.min)} · 四分位 ${f4(b.p25)}–${f4(b.p75)} · 中位 ${f4(b.median)} · 最大 ${f4(b.max)} · ${pct1(b.gt04)} 越过 0.40（n = ${b.n}）`,
    caption: (c, w, gtC, gtW) =>
      `跨数据集的最近邻相似度中位数 ${f4(c[0])}（反方向 ${f4(c[1])}），而同一数据集内部是 ${f4(w[0])} 和 ${f4(w[1])}。0.40 是这个应用判定「可信」的门限：跨数据集只有 ${pct1(gtC[0])} 和 ${pct1(gtC[1])} 的样本越过它，数据集内部是 ${pct1(gtW[0])} 和 ${pct1(gtW[1])}。`,
    note: (davis, crossBn, crossAMedian, kibaVerdict, exact) =>
      `只和 Davis 的 ${davis.n} 个分子比时，毒性集的中位数是 ${f4(davis.median)}，结论是「${davis.verdict}」；和这里的 ${crossBn} 个分子比，升到 ${f4(crossAMedian)}，结论是「${kibaVerdict}」。两个集合有 ${exact} 个完全相同的分子。框是四分位，竖线是中位，须是最小到最大。`,
  },

  splits: {
    title: "换一种考法，分数就一级一级掉",
    series: (n) => ["同一个模型 · 完整输入", `${n} 个树模型配置的均值`],
    seriesShort: (n) => ["同一模型 · 完整输入", `${n} 个树模型均值`],
    noteSeeds: (std) => `（种子间 ±${f4(std)}）`,
    noteConfigs: (n) => `（${n} 个配置的均值）`,
    coord: (v) => `r ${f2(v)}`,
    label: (bars) => `皮尔逊相关系数随切分难度下降：${bars.map(([n, v]) => `${n} ${f4(v)}`).join("，")}`,
    readout: (label, v, note, drop) => `${label}：皮尔逊 r ${f4(v)}${note}${drop !== null ? ` · 到下一档 ${signed(drop)}` : ""}`,
    caption: (both, relDropPct) =>
      `同一个模型、同一份数据，只改切分规则。最难的那一档（条目和实体都没见过）掉到 ${f4(both)}，相对损失 ${relDropPct.toFixed(1)}%。`,
    note: (drug, both, missing) =>
      `这个损失是同一组树模型从 cold_drug 的 ${f4(drug)} 到 cold_both 的 ${f4(both)}；左边三根条是另一个模型，两组不是同一把尺子，所以分开画。${
        missing.length > 0 ? `结果文件里没有 ${missing.join("、")} 这一档的数，所以不画。` : ""
      }纵轴从 0 起。`,
  },

  curves: {
    task: (raw) => ({ tox21_scaffold: "毒性任务", kiba_random: "结合任务" })[raw] ?? raw,
    title: (items) => {
      const verb: Record<Outcome, string> = { none: "没有赢", partial: "基本没有赢", win: "赢了" };
      if (items.length === 0 || items.every((i) => i.kind === "none")) return "复杂的模型，在每一个数据量上都没有赢";
      if (items.every((i) => i.kind === items[0].kind)) return `复杂的模型，在每个任务上都${verb[items[0].kind]}`;
      return `复杂的模型，${items.map((i) => `在${i.task}上${verb[i.kind]}`).join("，")}`;
    },
    sub: (task, metric) => `${task} · ${metric}`,
    xTitle: "训练集条数（对数轴）",
    coord: (metric, v) => `${metric} ${v.toFixed(3)}`,
    label: (task, metric, models, gap5, gap100) =>
      `${task}的学习曲线（${metric}），${models.join(" 与 ")}，横轴训练集条数取对数，带 ±1 标准差误差带；差距在最小规模 ${signed(gap5)}，全量 ${signed(gap100)}`,
    readout: (n, items, gap, within) =>
      `${n} 条训练：${items.map((i) => `${i.m} ${f4(i.mean)} ±${f4(i.std)}`).join(" · ")} · 差距 ${signed(gap)}（${within ? "小于" : "大于"}抖动）`,
    head: (sizes, seeds) => `${sizes} 个训练集规模、${seeds} 个种子。`,
    per: (task, gap5, gap100, kind, small, total, worst) =>
      `${task}：两条线的差距在最小规模是 ${signed(gap5)}，在全量是 ${signed(gap100)}，${
        kind === "none"
          ? "始终小于同一配置换种子带来的抖动。"
          : kind === "win"
            ? `每个规模都大于同一配置换种子带来的抖动（抖动最大 ${f4(worst)}），这个任务上两个模型确实拉开了。`
            : `${small}/${total} 个规模小于同一配置换种子带来的抖动，其余大于它。`
      }`,
    note: (seeds) =>
      `带状区域是 ±1 个标准差（${seeds} 个种子）。纵轴没有从 0 起，各图的范围写在轴上：误差带只有零点零几宽，从 0 画起会缩成一条线。差距的符号是第一个模型减第二个。`,
  },

  abstention: {
    title: "模型不知道自己不知道",
    signal: {
      tanimoto_to_train: ["离训练集", "的距离"],
      random: ["随机丢弃", ""],
      distance_from_half: ["模型把握度", "离 0.5 多远"],
      forest_agreement: ["模型把握度", "森林是否一致"],
    },
    full: {
      tanimoto_to_train: "离训练集的距离",
      random: "随机丢弃",
      distance_from_half: "模型把握度离 0.5 多远",
      forest_agreement: "模型把握度森林是否一致",
    },
    above: "高于随机",
    below: "低于随机",
    aboveShort: "高于随机",
    belowShort: "低于随机",
    coord: (v) => `PR-AUC ${v.toFixed(3)}`,
    ref: (v) => `随机丢弃 ${f4(v)}`,
    label: (items) => `保留最可信的一半样本后的 PR-AUC：${items.map(([n, v]) => `${n} ${f4(v)}`).join("，")}；随机丢弃是参考线`,
    readout: (label, name, s, beats) =>
      `${label}（${name}）：保留一半后 PR-AUC ${f4(s.pr_at_50)}，不弃答时 ${f4(s.pr_full)}；保留的一半里找回 ${pct1(s.recall_50)} 的阳性，阳性率 ${pct1(s.pos_rate_50)}${beats === null ? "" : beats ? " · 高于随机" : " · 低于随机"}`,
    caption: (losers, randomV, bestV) =>
      `只保留最可信的一半样本，指标应该变好。${
        losers.length > 0 && randomV !== null
          ? `用模型自己的把握度来挑，反而变差（${losers.map(f4).join(" 和 ")}，低于随机丢弃的 ${f4(randomV)}）。`
          : ""
      }${bestV !== null ? `只有「离训练集的距离」真的变好，到 ${f4(bestV)}。` : ""}这就是界面里「毒 · 合」两个信任格的全部依据，也是 0.40 这个门限的来历。`,
    note: (base, split) => `${base !== null ? `不弃答（保留全部）的 PR-AUC 是 ${f4(base)}。` : ""}切分方式：${split}。纵轴从 0 起。`,
  },

  calibration: {
    title: "原始分数不是概率",
    endpoint: "终点",
    all: (n) => `全部 ${n} 个（粗线是均值）`,
    option: (name, fit, valid) => `${name}（拟合 ${fit}，验证 ${valid}）`,
    legendMean: "均值曲线",
    legendEach: "各终点",
    legendDiag: "y = x（分数就是概率）",
    xTitle: "原始分数",
    yTitle: "校准后",
    scrub: "校准曲线读数",
    coord: (v) => `原始 ${f2(v)}`,
    label: (n) => `可靠性图：${n} 个终点的校准曲线和它们的均值，对角线是「原始分数就是概率」；曲线系统性地偏离对角线`,
    readout: (t, n, meanV, chosen) =>
      `原始分数 ${f2(t)} → 校准后：${n} 个终点的均值 ${f4(meanV)}${chosen ? ` · ${chosen.name} ${f4(chosen.v)}` : ""}（对角线是 ${f2(t)}）`,
    caption: (ratio, pred, obs, n, before, after) =>
      `如果模型输出的就是概率，曲线应该贴着对角线。实测它系统性偏高约 ${ratio.toFixed(1)} 倍（平均预测 ${f4(pred)}，实际阳性率 ${f4(obs)}）。这 ${n} 条曲线在验证折上拟合，把期望校准误差从 ${f4(before)} 降到 ${f4(after)}，应用里展示的是校准之后的数。`,
    note: (method) => `方法：${method}。两个误差是 scaffold 切分上逐次拟合的均值。两根轴都从 0 到 1。`,
  },

  modality: {
    title: "一个大组件，大多数时候只是在查表",
    mode: { both: "完整输入", drug_only: "只留药物", protein_only: "只留蛋白", shuffled_protein: "蛋白被打乱" },
    mark: { both: "全", shuffled_protein: "乱", drug_only: "药", protein_only: "蛋" },
    coord: (pctV) => `占比 ${pctV.toFixed(0)}%`,
    label: (items) =>
      `各输入组合相对完整输入的得分占比：${items.map(([s, v]) => `${s} 下蛋白被打乱后保留 ${pct1(v)}`).join("，")}`,
    readout: (split, mode, share, mean, std) => `${split} · ${mode}：占完整输入的 ${pct1(share)}（皮尔逊 r ${f4(mean)} ±${f4(std)}）`,
    caption:
      "把那部分输入整个打乱，随机切分下几乎不掉分——说明模型原本只是靠它认出「这是哪一个」。只有在实体没见过的切分下，它才真的在贡献信息。",
    note: (firstSplit, firstShare, lastSplit, lastShare) =>
      `蛋白被打乱后，${firstSplit} 切分下还保留 ${pct1(firstShare)}，${lastSplit} 切分下只剩 ${pct1(lastShare)}。虚线是完整输入 = 1.0；纵轴从 0 起。`,
  },

  seeds: {
    title: "一个种子说排名会反转，五个种子说不会",
    legendSwap: "名次在两列之间对调的配置",
    legendSame: "名次没变的配置",
    legendBand: "右列竖线：每组种子的最小到最大",
    headLeft: "只看 seed 0",
    headRight: (n) => `${n} 个种子的均值`,
    coord: (metric, v) => `${metric} ${v.toFixed(3)}`,
    label: (nGroups, metric, topFirst, seeds, topMean, nCross) =>
      `${nGroups} 个配置在 ${metric} 上的名次：只看 seed 0 的第一名是 ${topFirst}，${seeds} 个种子均值的第一名是 ${topMean}；${nCross} 对配置的连线交叉；每个配置在右列画出种子的散布范围`,
    readout: (g, first, r0, seeds, mean, r1, min, max, sd, hot) =>
      `${g}：seed 0 为 ${f4(first)}（第 ${r0} 名）→ ${seeds} 个种子均值 ${f4(mean)}（第 ${r1} 名）· 种子范围 ${f4(min)}–${f4(max)} · 标准差 ${f4(sd)}${hot ? " · 名次对调" : ""}`,
    caption: (total, seeds) =>
      `${total} 个配置、${seeds} 个固定种子。只看第一个种子，排名是一种样子；五个种子的均值是另一种样子。而组与组之间的差距，比同一组换种子的抖动还小——所以这里没有可报告的排名。`,
    note: (topFirst, seeds, topMean, spread, sdMin, sdMax, omitted, lo, hi) =>
      `只看 seed 0，第一名是 ${topFirst}；${seeds} 个种子的均值，第一名是 ${topMean}。图上各组均值最多相差 ${f4(spread)}，各组自己的种子标准差在 ${f4(sdMin)}–${f4(sdMax)} 之间。${
        omitted > 0 ? `另外 ${omitted} 个配置不测这项指标，不在图上。` : ""
      }纵轴没有从 0 起（${f2(lo)}–${f2(hi)}），否则所有点会挤成一团。`,
  },

  external: {
    title: "换一个数据来源，只剩很弱的信号",
    bin: (a, b, count) => `ρ 在 ${a.toFixed(1)} 到 ${b.toFixed(1)}：${count} 个实体`,
    internal: (n, mean, median, sd, fracPos) =>
      `模型自己留出集（${n} 个实体）：均值 ${f4(mean)} · 中位 ${f4(median)} · 标准差 ${f4(sd)} · ${pct1(fracPos)} 的实体在 0 右边`,
    left0: (p) => `${pct1(p)} 落在 0 左边`,
    reversed: "= 排序方向整个反了",
    mean: (v) => `均值 ${f4(v)}`,
    control: "对照：模型自己留出集（只存了汇总，没存逐实体的值）",
    controlShort: "对照：模型自己的留出集（仅汇总）",
    yTitle: "实体数",
    scrub: "外部数据的 ρ 直方图",
    coord: (v) => `ρ ${f2(v)}`,
    label: (mean, negPct, intMean) =>
      `外部数据逐实体排序相关性 ρ 的直方图：均值 ${f4(mean)}，${pct1(negPct)} 的实体 ρ 小于 0；下方是模型自己留出集上同一统计量的汇总，均值 ${f4(intMean)}`,
    caption: (nScored, nEntities, extMean, intMean, negPct) =>
      `${nScored.toLocaleString("en-US")} 条外部记录，${nEntities} 个实体各自单独计算排序相关性。外部均值 ${f4(extMean)}，而模型自己留出集上的同一统计量是 ${f4(intMean)}。有 ${(negPct * 100).toFixed(1)}% 的实体排序方向是反的。`,
    note: (nRaw, dropped, scored, disjoint, minLig) =>
      `${nRaw.toLocaleString("en-US")} 条原始记录，${dropped} 条被训练时同一套大小过滤丢掉，剩 ${scored.toLocaleString("en-US")} 条，其中 ${disjoint.toLocaleString("en-US")} 条与训练集完全不相交；每个实体至少 ${minLig} 条才计算。上图按 0.1 宽分箱；下方对照是均值 ± 1 个标准差（粗线）、中位（竖线）和均值（点），横轴同上。`,
    fold: "这批外部数据是什么、为什么只比较排序",
    foldLang: "en",
  },

  representation: {
    title: "四个表示问题，前三个没效果，第四个有",
    earlier: {
      sp1: "5.2 四个配置之间",
      sp2: "5.2 条数 vs 二值",
      curve: (task) => `5.3 ${task}（中位）`,
    },
    subDiff: (a, b) => `每个种子的配对差值（${a} − ${b}）`,
    legendDiff: "一个种子的差值",
    legendBand: "灰带：同一配置换种子的抖动（±1 倍）",
    subRatio: "差距是种子抖动的几倍",
    legendEarlier: "前面几节的比较",
    legendHere: "这一节的比较",
    oneX: "1× = 一个种子抖动",
    offAxis: " ▸ 超出轴，柱已截断",
    coordDiff: (v) => `差值 ${signed(v, 3)}`,
    coordRatio: (v) => `${f2(v)}×`,
    labelDiff: (items, same) =>
      `${items.length} 个对比里每个种子的配对差值：${items.map(([n, v]) => `${n} 均值 ${signed(v)}`).join("，")}；${same} 个对比的所有种子差值都大于 0；灰带是各自的种子抖动`,
    readoutDiff: (label, diffs, mean, std, wins, n, a) =>
      `${label}：${diffs.map((x) => `seed ${x.seed} ${signed(x.diff)}`).join("、")} · 均值 ${signed(mean)} · 种子抖动 ${f4(std)} · ${wins}/${n} 个种子 ${a} 更高`,
    labelRatio: (items) => `差距除以种子抖动：${items.map(([n, v]) => `${n} ${f2(v)} 倍`).join("，")}；1 倍处有一条参考线`,
    readoutRatio: (label, v) => `${label}：差距是种子抖动的 ${f2(v)} 倍`,
    caption: (same, total, seeds, head, comparison, min, max, small, big) =>
      `${same === total ? `${seeds} 个种子全部同向` : `${same}/${total} 个对比里 ${seeds} 个种子全部同向`}，配对差值 ${head.map((r) => `${r.metric} ${signed(r.diff)}`).join("、")}（${comparison}）。这个差距是种子抖动的 ${f2(min)}–${f2(max)} 倍${
        small ? `；前面几节里有 ${small.n} 个比较只是抖动的零头（${f2(small.min)}–${f2(small.max)} 倍）` : ""
      }${big.length > 0 ? `，例外是 ${big.map((b) => `${b.label}（${f2(b.v)} 倍）`).join("、")}` : ""}。${
        big.length === 0 ? "在只报告负面结论的一篇工作里，这是唯一一个站得住的正面结果。" : ""
      }`,
    note: (a, b, dlo) =>
      `差值按 ${a} − ${b} 计算，ROC-AUC 和 PR-AUC 各一行；横轴从 ${f2(dlo)} 起，因为 0 的左边只有灰带。「几倍」是各比较自己的差距除以它自己的种子抖动，所以单位不同的指标也能放在同一根轴上。`,
  },
};

export const EVIDENCE = { en, zh };
