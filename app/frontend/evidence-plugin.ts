import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";

/**
 * 把「证据」页要用的测量结果烘进构建产物。
 *
 * 为什么放在构建期，而不是新增 API 端点：这些文件是静态产物，不随请求变化；
 * 走构建期意味着这一页在后端没启动时也能打开，也不必为只读数据再加九个端点。
 * 先例是 `catalogue-plugin.ts`：同样是读仓库里的文件、校验、吐成一个静态 JSON。
 *
 * 源文件有的几千行（逐种子、逐实体的明细），页面只用其中几十个数，所以这里
 * **裁剪**：每个小节一个 key，只留图要画的字段。裁剪时顺便做形状校验——缺哪个
 * 文件的哪个字段，就让构建失败并指名道姓。静默产出半个页面，比构建失败更糟：
 * 一页写着「五个种子」的图，实际只画了三个点，没有人会发现。
 *
 * 前端对同一份 JSON 还有一遍运行时校验（`src/lib/evidence.ts`）：构建期校验
 * 管「源文件对不对」，运行时校验管「这个静态文件在网络上走了一遭之后还对不对」。
 */

const ROOT = resolve(import.meta.dirname, "../..");
const route = "/evidence.json";

type Obj = Record<string, unknown>;

/** 读一个源文件并解析；路径写进每一条错误里。 */
function readText(rel: string): string {
  try {
    return readFileSync(resolve(ROOT, rel), "utf8");
  } catch {
    throw new Error(`证据页：缺少源文件 ${rel}`);
  }
}

function readJson(rel: string): Obj {
  const text = readText(rel);
  let parsed: unknown;
  try {
    // 源文件里有 NaN（Python json 默认写出来的），标准 JSON 不认。
    // 只在值的位置替换，字符串里的 NaN 字样不会被碰到。
    parsed = JSON.parse(text.replace(/(?<=[:,[]\s*)NaN(?=\s*[,\]}])/g, "null"));
  } catch (e) {
    throw new Error(`证据页：${rel} 不是合法的 JSON（${(e as Error).message}）`);
  }
  return obj(parsed, rel, "<根>");
}

function fail(file: string, field: string, want: string): never {
  throw new Error(`证据页：${file} 的字段 ${field} 缺失或形状不对（期望 ${want}）`);
}

function obj(v: unknown, file: string, field: string): Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) fail(file, field, "对象");
  return v as Obj;
}

function get(o: Obj, key: string, file: string, path: string): unknown {
  if (!(key in o)) fail(file, `${path}.${key}`, "存在");
  return o[key];
}

function sub(o: Obj, key: string, file: string, path: string): Obj {
  return obj(get(o, key, file, path), file, `${path}.${key}`);
}

function num(o: Obj, key: string, file: string, path: string): number {
  const v = get(o, key, file, path);
  if (typeof v !== "number" || !Number.isFinite(v)) fail(file, `${path}.${key}`, "有限数字");
  return v;
}

function str(o: Obj, key: string, file: string, path: string): string {
  const v = get(o, key, file, path);
  if (typeof v !== "string" || v === "") fail(file, `${path}.${key}`, "非空字符串");
  return v;
}

function bool(o: Obj, key: string, file: string, path: string): boolean {
  const v = get(o, key, file, path);
  if (typeof v !== "boolean") fail(file, `${path}.${key}`, "布尔值");
  return v;
}

function numArr(o: Obj, key: string, file: string, path: string, minLen = 1): number[] {
  const v = get(o, key, file, path);
  if (!Array.isArray(v) || v.length < minLen || v.some((x) => typeof x !== "number" || !Number.isFinite(x))) {
    fail(file, `${path}.${key}`, `至少 ${minLen} 个有限数字的数组`);
  }
  return v as number[];
}

function strArr(o: Obj, key: string, file: string, path: string, minLen = 1): string[] {
  const v = get(o, key, file, path);
  if (!Array.isArray(v) || v.length < minLen || v.some((x) => typeof x !== "string")) {
    fail(file, `${path}.${key}`, `至少 ${minLen} 个字符串的数组`);
  }
  return v as string[];
}

/** 够用的 CSV 解析：支持引号与引号内的逗号。这几份 CSV 都是 pandas 写的。 */
function readCsv(rel: string): Record<string, string>[] {
  const text = readText(rel).replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const [head, ...body] = rows;
  if (!head) fail(rel, "<表头>", "至少一行");
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

function csvNum(r: Record<string, string>, col: string, file: string, line: number): number {
  const v = Number(r[col]);
  if (r[col] === undefined || r[col] === "" || !Number.isFinite(v)) {
    fail(file, `第 ${line + 2} 行的列 ${col}`, "有限数字");
  }
  return v;
}

/* ------------------------------------------------------------ 九个小节 */

function box(o: Obj, file: string, path: string) {
  return {
    n: num(o, "n", file, path),
    min: num(o, "min", file, path),
    p25: num(o, "p25", file, path),
    median: num(o, "median", file, path),
    p75: num(o, "p75", file, path),
    max: num(o, "max", file, path),
    gt04: num(o, "frac_gt_0.4", file, path),
    gt06: num(o, "frac_gt_0.6", file, path),
  };
}

function buildSpace() {
  // 页面要拿「跨数据集」对比「数据集内部」，而内部的中位数只存在 KIBA 那份里；
  // Davis 那份（68 个药物）只留一个中位数和结论，用来说明换成 2030 个后结论变了。
  const kiba = "results/chemical_space_overlap_kiba.json";
  const davis = "results/chemical_space_overlap.json";
  const k = readJson(kiba);
  const nn = sub(k, "nn_tanimoto", kiba, "");
  const dv = readJson(davis);
  const dnn = sub(dv, "nn_tanimoto", davis, "");
  return {
    rows: {
      cross_a: box(sub(nn, "tox21_to_kiba", kiba, "nn_tanimoto"), kiba, "nn_tanimoto.tox21_to_kiba"),
      cross_b: box(sub(nn, "kiba_to_tox21", kiba, "nn_tanimoto"), kiba, "nn_tanimoto.kiba_to_tox21"),
      within_a: box(sub(nn, "within_tox21", kiba, "nn_tanimoto"), kiba, "nn_tanimoto.within_tox21"),
      within_b: box(sub(nn, "within_kiba", kiba, "nn_tanimoto"), kiba, "nn_tanimoto.within_kiba"),
    },
    exact_overlap: num(sub(k, "exact_inchikey_overlap", kiba, ""), "count", kiba, "exact_inchikey_overlap"),
    kiba_verdict: str(k, "verdict", kiba, ""),
    davis: {
      median: num(sub(dnn, "tox21_to_davis", davis, "nn_tanimoto"), "median", davis, "nn_tanimoto.tox21_to_davis"),
      n: num(sub(dnn, "davis_to_tox21", davis, "nn_tanimoto"), "n", davis, "nn_tanimoto.davis_to_tox21"),
      verdict: str(dv, "verdict", davis, ""),
    },
  };
}

function buildSplits() {
  const dual = "results/dual_ood_comparison.json";
  const mod = "results/modality_ablation.json";
  const d = readJson(dual);
  const hold = sub(d, "dual_holdout", dual, "");
  const diff = sub(d, "difficulty_vs_cold_drug", dual, "");
  const fp = sub(d, "fingerprint", dual, "");
  const m = readJson(mod);
  const bySplit = sub(m, "by_split", mod, "");
  const level = (split: string) => {
    const both = sub(sub(bySplit, split, mod, "by_split"), "both", mod, `by_split.${split}`);
    return {
      split,
      mean: num(both, "pearson_mean", mod, `by_split.${split}.both`),
      std: num(both, "pearson_std", mod, `by_split.${split}.both`),
    };
  };
  const shipped = str(d, "shipped_configuration", dual, "");
  const means = sub(hold, "mean", dual, "dual_holdout");
  return {
    // 同一个模型（消融里的完整输入）在三种切分下的分数
    modality: ["random", "cold_drug", "cold_target"].map(level),
    // 另一组模型（四个树模型配置）的两档
    dual: {
      configs: strArr(hold, "levels_complete", dual, "dual_holdout", 2),
      cold_drug_mean: num(diff, "mean_pearson_r_cold_drug", dual, "difficulty_vs_cold_drug"),
      cold_both_mean: num(diff, "mean_pearson_r_cold_both", dual, "difficulty_vs_cold_drug"),
      drop: num(diff, "drop", dual, "difficulty_vs_cold_drug"),
      relative_drop: num(diff, "relative_drop", dual, "difficulty_vs_cold_drug"),
      shipped,
      shipped_cold_both: num(means, shipped, dual, "dual_holdout.mean"),
      seed_std: num(hold, "seed_to_seed_std_mean", dual, "dual_holdout"),
      spread: num(hold, "spread_between_levels", dual, "dual_holdout"),
      fingerprint_std: num(fp, "seed_to_seed_std_mean", dual, "fingerprint"),
      fingerprint_spread: num(fp, "spread_between_levels", dual, "fingerprint"),
      ranking_reverses: bool(d, "ranking_reverses", dual, ""),
    },
  };
}

function buildCurves() {
  const f = "results/learning_curves.json";
  const d = readJson(f);
  const fractions = numArr(d, "fractions", f, "", 2);
  const seeds = numArr(d, "seeds", f, "");
  const tasks = sub(d, "tasks", f, "");
  const one = (name: string) => {
    const p = `tasks.${name}`;
    const t = sub(tasks, name, f, "tasks");
    const models = strArr(t, "models", f, p, 2);
    const byF = sub(t, "by_fraction", f, p);
    const gaps = sub(t, "gap_first_minus_second", f, p);
    return {
      name,
      metric: str(t, "metric", f, p),
      models,
      points: fractions.map((fr) => {
        // JSON 的键是 "1.0" 而不是 "1"：JS 的 String(1) 会丢掉小数点。
        const key = Number.isInteger(fr) ? fr.toFixed(1) : String(fr);
        const row = sub(byF, key, f, `${p}.by_fraction`);
        const per = models.map((m) => {
          const e = sub(row, m, f, `${p}.by_fraction.${key}`);
          const ep = `${p}.by_fraction.${key}.${m}`;
          return { mean: num(e, "mean", f, ep), std: num(e, "std", f, ep), n_train: num(e, "n_train", f, ep) };
        });
        return { fraction: fr, models: per, gap: num(gaps, key, f, `${p}.gap_first_minus_second`) };
      }),
      gap_at_5pct: num(t, "gap_at_5pct", f, p),
      gap_at_100pct: num(t, "gap_at_100pct", f, p),
    };
  };
  return { seeds, tasks: [one("tox21_scaffold"), one("kiba_random")] };
}

function buildAbstention() {
  const f = "results/abstention.json";
  const d = readJson(f);
  const signals = sub(d, "signals", f, "");
  const order = ["tanimoto_to_train", "distance_from_half", "forest_agreement", "random"];
  const out = order.map((name) => {
    const s = sub(signals, name, f, "signals");
    const p = `signals.${name}`;
    return {
      name,
      pr_at_50: num(s, "pr_auc_at_50pct_coverage", f, p),
      pr_full: num(s, "pr_auc_at_full_coverage", f, p),
      mean_pr: num(s, "mean_pr_auc_over_coverages", f, p),
      recall_50: num(s, "recall_retained_at_50pct", f, p),
      pos_rate_50: num(s, "positive_rate_kept_at_50pct", f, p),
    };
  });
  const beats = sub(d, "beats_random", f, "");
  return {
    split: str(d, "split", f, ""),
    best: str(d, "best_signal_by_mean_pr_auc", f, ""),
    signals: out.map((s) => ({
      ...s,
      beats_random: s.name === "random" ? null : bool(beats, s.name, f, "beats_random"),
    })),
  };
}

function buildCalibration() {
  const f = "models/toxicity_calibration.json";
  const rel = "results/tox_reliability.json";
  const d = readJson(f);
  const eps = sub(d, "endpoints", f, "");
  const names = Object.keys(eps);
  if (names.length === 0) fail(f, "endpoints", "至少一个终点");
  const r = readJson(rel);
  const cal = sub(r, "calibration", rel, "");
  const pooled = sub(sub(cal, "pooled", rel, "calibration"), "scaffold", rel, "calibration.pooled");
  const pp = "calibration.pooled.scaffold";
  const fit = sub(cal, "per_fit_mean_ece", rel, "calibration");
  const fitIso = sub(cal, "per_fit_mean_ece_isotonic", rel, "calibration");
  return {
    method: str(d, "method", f, ""),
    endpoints: names.map((name) => {
      const e = sub(eps, name, f, "endpoints");
      const p = `endpoints.${name}`;
      const x = numArr(e, "X_thresholds_", f, p, 2);
      const y = numArr(e, "y_thresholds_", f, p, 2);
      if (x.length !== y.length) fail(f, `${p}.y_thresholds_`, "和 X_thresholds_ 等长");
      return {
        name,
        x,
        y,
        n_fit: num(e, "n_fit_samples", f, p),
        n_valid: num(e, "n_validation_predictions", f, p),
      };
    }),
    // 重新读一遍 tox_reliability：「系统性偏高多少倍」和「ECE 降了多少」的出处
    mean_predicted: num(pooled, "mean_predicted", rel, pp),
    observed_rate: num(pooled, "observed_rate", rel, pp),
    ece_before: num(fit, "scaffold", rel, "calibration.per_fit_mean_ece"),
    ece_after: num(fitIso, "scaffold", rel, "calibration.per_fit_mean_ece_isotonic"),
  };
}

function buildModality() {
  const f = "results/modality_ablation.json";
  const d = readJson(f);
  const modes = strArr(d, "modes", f, "", 2);
  const splits = strArr(d, "splits", f, "", 1);
  const by = sub(d, "by_split", f, "");
  return {
    modes,
    splits: splits.map((s) => {
      const row = sub(by, s, f, "by_split");
      return {
        split: s,
        modes: modes.map((m) => {
          const e = sub(row, m, f, `by_split.${s}`);
          const p = `by_split.${s}.${m}`;
          return {
            mode: m,
            share: num(e, "share_of_full_model", f, p),
            mean: num(e, "pearson_mean", f, p),
            std: num(e, "pearson_std", f, p),
          };
        }),
      };
    }),
  };
}

function buildSeeds() {
  const dir = "results/ml_3080_five_seed";
  const perSeed = `${dir}/formal_per_seed.csv`;
  const summary = `${dir}/summary.csv`;
  const metric = "affinity_pearson_r";
  const rows = readCsv(perSeed);
  const sum = readCsv(summary);
  const groups = [...new Set(rows.map((r) => r.group))];
  const out = [];
  for (const g of groups) {
    const mine = rows.filter((r) => r.group === g);
    // 有的 group 不测这个指标（该列为空、状态 not_applicable）：不画，而不是画 0。
    if (mine.every((r) => r[metric] === "")) continue;
    const bySeed = mine.map((r, i) => ({
      seed: csvNum(r, "seed", perSeed, i),
      value: csvNum(r, metric, perSeed, i),
    }));
    bySeed.sort((a, b) => a.seed - b.seed);
    const s = sum.find((r) => r.group === g && r.metric === metric);
    if (!s) fail(summary, `group=${g}, metric=${metric}`, "存在这一行");
    out.push({
      group: g,
      per_seed: bySeed,
      mean: csvNum(s, "mean", summary, sum.indexOf(s)),
      sd: csvNum(s, "sample_sd", summary, sum.indexOf(s)),
    });
  }
  if (out.length < 2) fail(perSeed, `列 ${metric}`, "至少两个 group 有数值");
  return { metric, n_groups_total: groups.length, groups: out };
}

function buildExternal() {
  const f = "results/pdbbind_external.json";
  const csvFile = "results/pdbbind_external_per_target.csv";
  const d = readJson(f);
  const per = sub(d, "per_target_spearman", f, "");
  const ref = sub(d, "reference_in_benchmark", f, "");
  const rho = readCsv(csvFile).map((r, i) => Math.round(csvNum(r, "spearman_rho", csvFile, i) * 1e4) / 1e4);
  if (rho.length === 0) fail(csvFile, "spearman_rho", "至少一行");
  return {
    n_raw: num(d, "n_complexes_raw", f, ""),
    n_dropped: num(d, "n_dropped_by_training_filter", f, ""),
    n_scored: num(d, "n_scored", f, ""),
    n_disjoint: num(d, "n_complexes_fully_disjoint", f, ""),
    min_ligands: num(d, "min_ligands_per_target", f, ""),
    what_this_is: str(d, "what_this_is", f, ""),
    why_rank_only: str(d, "why_rank_only", f, ""),
    external: {
      n: num(per, "n", f, "per_target_spearman"),
      mean: num(per, "mean", f, "per_target_spearman"),
      median: num(per, "median", f, "per_target_spearman"),
      sd: num(per, "sd", f, "per_target_spearman"),
    },
    internal: {
      n: num(ref, "n", f, "reference_in_benchmark"),
      mean: num(ref, "mean", f, "reference_in_benchmark"),
      median: num(ref, "median", f, "reference_in_benchmark"),
      sd: num(ref, "sd", f, "reference_in_benchmark"),
      frac_positive: num(ref, "frac_positive", f, "reference_in_benchmark"),
    },
    // 逐实体的 ρ：页面现算分箱。内部基准只存了汇总统计，没存逐实体的值。
    rho,
  };
}

function buildRepresentation() {
  const f = "results/clamp_comparison.json";
  const d = readJson(f);
  const comps = sub(d, "comparisons", f, "");
  const keys = Object.keys(comps);
  if (keys.length === 0) fail(f, "comparisons", "至少一个比较");
  const out = [];
  for (const key of keys) {
    for (const metric of ["roc_auc", "pr_auc"]) {
      const e = sub(sub(comps, key, f, "comparisons"), metric, f, `comparisons.${key}`);
      const p = `comparisons.${key}.${metric}`;
      const pair = e.pairwise;
      if (!Array.isArray(pair) || pair.length === 0) fail(f, `${p}.pairwise`, "非空数组");
      const first = obj(pair[0], f, `${p}.pairwise[0]`);
      const a = str(first, "a", f, `${p}.pairwise[0]`);
      const b = str(first, "b", f, `${p}.pairwise[0]`);
      const perSeed = sub(e, "per_seed", f, p);
      const sa = sub(perSeed, a, f, `${p}.per_seed`);
      const sb = sub(perSeed, b, f, `${p}.per_seed`);
      const seeds = numArr(e, "seeds", f, p, 2);
      out.push({
        comparison: key,
        metric,
        a,
        b,
        diffs: seeds.map((s) => ({
          seed: s,
          // 源文件只存四位小数；减法会带出浮点尾巴，按同样的精度收回来。
          diff: Math.round((num(sa, String(s), f, `${p}.per_seed.${a}`) - num(sb, String(s), f, `${p}.per_seed.${b}`)) * 1e4) / 1e4,
        })),
        mean_difference: num(first, "mean_difference", f, `${p}.pairwise[0]`),
        seed_std: num(e, "seed_to_seed_std_mean", f, p),
        a_wins: num(first, "a_wins", f, `${p}.pairwise[0]`),
        n_seeds: num(first, "n_seeds", f, `${p}.pairwise[0]`),
      });
    }
  }
  return { rows: out };
}

/** 九个 key，顺序即页面顺序。 */
function build() {
  return {
    space: buildSpace(),
    splits: buildSplits(),
    curves: buildCurves(),
    abstention: buildAbstention(),
    calibration: buildCalibration(),
    modality: buildModality(),
    seeds: buildSeeds(),
    external: buildExternal(),
    representation: buildRepresentation(),
  };
}

export function evidence(): Plugin {
  let body = "";

  const load = () => {
    const data = build();
    body = JSON.stringify(data);
    return Object.keys(data).length;
  };

  return {
    name: "orbit:evidence",

    buildStart() {
      const n = load();
      this.info(
        `evidence: ${n} sections, ${(body.length / 1024).toFixed(1)} KB from results/ + models/ (sha256 ${createHash("sha256").update(body).digest("hex").slice(0, 12)})`,
      );
    },

    // 只在 dev 服务：理由同 catalogue —— preview 服务 dist/，不跑 buildStart，
    // 这里挂中间件会用空 body 盖住真正的资源。
    configureServer(server) {
      server.middlewares.use(route, (_req, res) => {
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.end(body);
      });
    },

    generateBundle() {
      // `fileName` 而非 `name`：前端按字面路径 `/evidence.json` 取，不能带内容哈希。
      this.emitFile({ type: "asset", fileName: "evidence.json", source: body });
    },
  };
}
