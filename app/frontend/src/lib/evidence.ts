/**
 * 「证据」页的数据。
 *
 * `/evidence.json` 由 `evidence-plugin.ts` 在构建期从 results/ 和 models/ 裁出来。
 * 构建期已经校验过一遍；这里再校验一遍，是因为这个文件走过网络，而且它的每个
 * 数字都会被画成图 —— 和 `loadCatalogue` 同一个理由。
 *
 * 校验粒度是**小节**：某一节缺字段，只有那一节落到空态，其余八节照常画。
 * 整页因为一个字段崩掉，比一节空着更糟。
 *
 * 下半截是图要用的纯函数（分箱、名次交叉、交叉标签避让、插值）。它们被单独
 * 放出来，是因为这几处最容易算错又最不容易在图上看出来错。
 */

/* ------------------------------------------------------------------ 类型 */

export interface BoxStats {
  n: number;
  min: number;
  p25: number;
  median: number;
  p75: number;
  max: number;
  gt04: number;
  gt06: number;
}

export interface SpaceData {
  rows: { cross_a: BoxStats; cross_b: BoxStats; within_a: BoxStats; within_b: BoxStats };
  exact_overlap: number;
  kiba_verdict: string;
  davis: { median: number; n: number; verdict: string };
}

export interface SplitLevel {
  split: string;
  mean: number;
  std: number;
}

export interface SplitsData {
  modality: SplitLevel[];
  dual: {
    configs: string[];
    cold_drug_mean: number;
    cold_both_mean: number;
    drop: number;
    relative_drop: number;
    shipped: string;
    shipped_cold_both: number;
    seed_std: number;
    spread: number;
    fingerprint_std: number;
    fingerprint_spread: number;
    ranking_reverses: boolean;
  };
}

export interface CurvePoint {
  fraction: number;
  models: { mean: number; std: number; n_train: number }[];
  gap: number;
}

export interface CurveTask {
  name: string;
  metric: string;
  models: string[];
  points: CurvePoint[];
  gap_at_5pct: number;
  gap_at_100pct: number;
}

export interface CurvesData {
  seeds: number[];
  tasks: CurveTask[];
}

export interface AbstentionSignal {
  name: string;
  pr_at_50: number;
  pr_full: number;
  mean_pr: number;
  recall_50: number;
  pos_rate_50: number;
  beats_random: boolean | null;
}

export interface AbstentionData {
  split: string;
  best: string;
  signals: AbstentionSignal[];
}

export interface CalibrationEndpoint {
  name: string;
  x: number[];
  y: number[];
  n_fit: number;
  n_valid: number;
}

export interface CalibrationData {
  method: string;
  endpoints: CalibrationEndpoint[];
  mean_predicted: number;
  observed_rate: number;
  ece_before: number;
  ece_after: number;
}

export interface ModalityData {
  modes: string[];
  splits: {
    split: string;
    modes: { mode: string; share: number; mean: number; std: number }[];
  }[];
}

export interface SeedGroup {
  group: string;
  per_seed: { seed: number; value: number }[];
  mean: number;
  sd: number;
}

export interface SeedsData {
  metric: string;
  n_groups_total: number;
  groups: SeedGroup[];
}

export interface ExternalData {
  n_raw: number;
  n_dropped: number;
  n_scored: number;
  n_disjoint: number;
  min_ligands: number;
  what_this_is: string;
  why_rank_only: string;
  external: { n: number; mean: number; median: number; sd: number };
  internal: { n: number; mean: number; median: number; sd: number; frac_positive: number };
  rho: number[];
}

export interface RepresentationRow {
  comparison: string;
  metric: string;
  a: string;
  b: string;
  diffs: { seed: number; diff: number }[];
  mean_difference: number;
  seed_std: number;
  a_wins: number;
  n_seeds: number;
}

export interface RepresentationData {
  rows: RepresentationRow[];
}

/** 九节，各自可能缺：缺的那一节是 null，页面渲染空态。 */
export interface Evidence {
  space: SpaceData | null;
  splits: SplitsData | null;
  curves: CurvesData | null;
  abstention: AbstentionData | null;
  calibration: CalibrationData | null;
  modality: ModalityData | null;
  seeds: SeedsData | null;
  external: ExternalData | null;
  representation: RepresentationData | null;
}

/* ------------------------------------------------------------ 运行时校验 */

type Obj = Record<string, unknown>;

class Bad extends Error {}

function obj(v: unknown, at: string): Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Bad(`${at} 不是对象`);
  return v as Obj;
}

function num(o: Obj, k: string, at: string): number {
  const v = o[k];
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Bad(`${at}.${k} 不是有限数字`);
  return v;
}

function str(o: Obj, k: string, at: string): string {
  const v = o[k];
  if (typeof v !== "string") throw new Bad(`${at}.${k} 不是字符串`);
  return v;
}

function arr(o: Obj, k: string, at: string, min = 1): unknown[] {
  const v = o[k];
  if (!Array.isArray(v) || v.length < min) throw new Bad(`${at}.${k} 不是足够长的数组`);
  return v;
}

function nums(o: Obj, k: string, at: string, min = 1): number[] {
  const v = arr(o, k, at, min);
  if (v.some((x) => typeof x !== "number" || !Number.isFinite(x))) throw new Bad(`${at}.${k} 含非数字`);
  return v as number[];
}

function box(v: unknown, at: string): BoxStats {
  const o = obj(v, at);
  return {
    n: num(o, "n", at),
    min: num(o, "min", at),
    p25: num(o, "p25", at),
    median: num(o, "median", at),
    p75: num(o, "p75", at),
    max: num(o, "max", at),
    gt04: num(o, "gt04", at),
    gt06: num(o, "gt06", at),
  };
}

function checkSpace(v: unknown): SpaceData {
  const o = obj(v, "space");
  const r = obj(o.rows, "space.rows");
  const d = obj(o.davis, "space.davis");
  return {
    rows: {
      cross_a: box(r.cross_a, "space.rows.cross_a"),
      cross_b: box(r.cross_b, "space.rows.cross_b"),
      within_a: box(r.within_a, "space.rows.within_a"),
      within_b: box(r.within_b, "space.rows.within_b"),
    },
    exact_overlap: num(o, "exact_overlap", "space"),
    kiba_verdict: str(o, "kiba_verdict", "space"),
    davis: { median: num(d, "median", "space.davis"), n: num(d, "n", "space.davis"), verdict: str(d, "verdict", "space.davis") },
  };
}

function checkSplits(v: unknown): SplitsData {
  const o = obj(v, "splits");
  const d = obj(o.dual, "splits.dual");
  const at = "splits.dual";
  return {
    modality: arr(o, "modality", "splits", 2).map((x, i) => {
      const e = obj(x, `splits.modality[${i}]`);
      return { split: str(e, "split", "splits.modality"), mean: num(e, "mean", "splits.modality"), std: num(e, "std", "splits.modality") };
    }),
    dual: {
      configs: arr(d, "configs", at, 1).map(String),
      cold_drug_mean: num(d, "cold_drug_mean", at),
      cold_both_mean: num(d, "cold_both_mean", at),
      drop: num(d, "drop", at),
      relative_drop: num(d, "relative_drop", at),
      shipped: str(d, "shipped", at),
      shipped_cold_both: num(d, "shipped_cold_both", at),
      seed_std: num(d, "seed_std", at),
      spread: num(d, "spread", at),
      fingerprint_std: num(d, "fingerprint_std", at),
      fingerprint_spread: num(d, "fingerprint_spread", at),
      ranking_reverses: d.ranking_reverses === true,
    },
  };
}

function checkCurves(v: unknown): CurvesData {
  const o = obj(v, "curves");
  return {
    seeds: nums(o, "seeds", "curves"),
    tasks: arr(o, "tasks", "curves", 1).map((x, i) => {
      const at = `curves.tasks[${i}]`;
      const t = obj(x, at);
      const models = arr(t, "models", at, 2).map(String);
      return {
        name: str(t, "name", at),
        metric: str(t, "metric", at),
        models,
        points: arr(t, "points", at, 2).map((p, j) => {
          const pa = `${at}.points[${j}]`;
          const po = obj(p, pa);
          const per = arr(po, "models", pa, models.length).map((m, k) => {
            const mo = obj(m, `${pa}.models[${k}]`);
            return { mean: num(mo, "mean", pa), std: num(mo, "std", pa), n_train: num(mo, "n_train", pa) };
          });
          return { fraction: num(po, "fraction", pa), models: per, gap: num(po, "gap", pa) };
        }),
        gap_at_5pct: num(t, "gap_at_5pct", at),
        gap_at_100pct: num(t, "gap_at_100pct", at),
      };
    }),
  };
}

function checkAbstention(v: unknown): AbstentionData {
  const o = obj(v, "abstention");
  return {
    split: str(o, "split", "abstention"),
    best: str(o, "best", "abstention"),
    signals: arr(o, "signals", "abstention", 2).map((x, i) => {
      const at = `abstention.signals[${i}]`;
      const s = obj(x, at);
      return {
        name: str(s, "name", at),
        pr_at_50: num(s, "pr_at_50", at),
        pr_full: num(s, "pr_full", at),
        mean_pr: num(s, "mean_pr", at),
        recall_50: num(s, "recall_50", at),
        pos_rate_50: num(s, "pos_rate_50", at),
        beats_random: typeof s.beats_random === "boolean" ? s.beats_random : null,
      };
    }),
  };
}

function checkCalibration(v: unknown): CalibrationData {
  const o = obj(v, "calibration");
  return {
    method: str(o, "method", "calibration"),
    endpoints: arr(o, "endpoints", "calibration", 1).map((x, i) => {
      const at = `calibration.endpoints[${i}]`;
      const e = obj(x, at);
      const xs = nums(e, "x", at, 2);
      const ys = nums(e, "y", at, 2);
      if (xs.length !== ys.length) throw new Bad(`${at} 的 x、y 不等长`);
      return { name: str(e, "name", at), x: xs, y: ys, n_fit: num(e, "n_fit", at), n_valid: num(e, "n_valid", at) };
    }),
    mean_predicted: num(o, "mean_predicted", "calibration"),
    observed_rate: num(o, "observed_rate", "calibration"),
    ece_before: num(o, "ece_before", "calibration"),
    ece_after: num(o, "ece_after", "calibration"),
  };
}

function checkModality(v: unknown): ModalityData {
  const o = obj(v, "modality");
  return {
    modes: arr(o, "modes", "modality", 2).map(String),
    splits: arr(o, "splits", "modality", 1).map((x, i) => {
      const at = `modality.splits[${i}]`;
      const s = obj(x, at);
      return {
        split: str(s, "split", at),
        modes: arr(s, "modes", at, 2).map((m, j) => {
          const mo = obj(m, `${at}.modes[${j}]`);
          return { mode: str(mo, "mode", at), share: num(mo, "share", at), mean: num(mo, "mean", at), std: num(mo, "std", at) };
        }),
      };
    }),
  };
}

function checkSeeds(v: unknown): SeedsData {
  const o = obj(v, "seeds");
  return {
    metric: str(o, "metric", "seeds"),
    n_groups_total: num(o, "n_groups_total", "seeds"),
    groups: arr(o, "groups", "seeds", 2).map((x, i) => {
      const at = `seeds.groups[${i}]`;
      const g = obj(x, at);
      return {
        group: str(g, "group", at),
        per_seed: arr(g, "per_seed", at, 2).map((p, j) => {
          const po = obj(p, `${at}.per_seed[${j}]`);
          return { seed: num(po, "seed", at), value: num(po, "value", at) };
        }),
        mean: num(g, "mean", at),
        sd: num(g, "sd", at),
      };
    }),
  };
}

function checkExternal(v: unknown): ExternalData {
  const o = obj(v, "external");
  const e = obj(o.external, "external.external");
  const n = obj(o.internal, "external.internal");
  return {
    n_raw: num(o, "n_raw", "external"),
    n_dropped: num(o, "n_dropped", "external"),
    n_scored: num(o, "n_scored", "external"),
    n_disjoint: num(o, "n_disjoint", "external"),
    min_ligands: num(o, "min_ligands", "external"),
    what_this_is: str(o, "what_this_is", "external"),
    why_rank_only: str(o, "why_rank_only", "external"),
    external: { n: num(e, "n", "external.external"), mean: num(e, "mean", "external.external"), median: num(e, "median", "external.external"), sd: num(e, "sd", "external.external") },
    internal: {
      n: num(n, "n", "external.internal"),
      mean: num(n, "mean", "external.internal"),
      median: num(n, "median", "external.internal"),
      sd: num(n, "sd", "external.internal"),
      frac_positive: num(n, "frac_positive", "external.internal"),
    },
    rho: nums(o, "rho", "external"),
  };
}

function checkRepresentation(v: unknown): RepresentationData {
  const o = obj(v, "representation");
  return {
    rows: arr(o, "rows", "representation", 1).map((x, i) => {
      const at = `representation.rows[${i}]`;
      const r = obj(x, at);
      return {
        comparison: str(r, "comparison", at),
        metric: str(r, "metric", at),
        a: str(r, "a", at),
        b: str(r, "b", at),
        diffs: arr(r, "diffs", at, 2).map((d, j) => {
          const dd = obj(d, `${at}.diffs[${j}]`);
          return { seed: num(dd, "seed", at), diff: num(dd, "diff", at) };
        }),
        mean_difference: num(r, "mean_difference", at),
        seed_std: num(r, "seed_std", at),
        a_wins: num(r, "a_wins", at),
        n_seeds: num(r, "n_seeds", at),
      };
    }),
  };
}

/** 单节校验：形状不对返回 null，由页面渲染那一节的空态。 */
function section<T>(raw: unknown, key: string, check: (v: unknown) => T): T | null {
  const o = typeof raw === "object" && raw !== null ? (raw as Obj) : {};
  try {
    return check(o[key]);
  } catch (e) {
    if (e instanceof Bad) return null;
    throw e;
  }
}

/** 整个文件拿不到（构建里没有这个资源）时九节全空，页面照样渲染九个空态。 */
export const EMPTY_EVIDENCE: Evidence = {
  space: null,
  splits: null,
  curves: null,
  abstention: null,
  calibration: null,
  modality: null,
  seeds: null,
  external: null,
  representation: null,
};

export function checkEvidence(raw: unknown): Evidence {
  return {
    space: section(raw, "space", checkSpace),
    splits: section(raw, "splits", checkSplits),
    curves: section(raw, "curves", checkCurves),
    abstention: section(raw, "abstention", checkAbstention),
    calibration: section(raw, "calibration", checkCalibration),
    modality: section(raw, "modality", checkModality),
    seeds: section(raw, "seeds", checkSeeds),
    external: section(raw, "external", checkExternal),
    representation: section(raw, "representation", checkRepresentation),
  };
}

export async function loadEvidence(signal?: AbortSignal): Promise<Evidence> {
  const response = await fetch("/evidence.json", {
    signal,
    credentials: "omit",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`evidence.json: HTTP ${response.status}`);
  return checkEvidence(await response.json());
}

/* ------------------------------------------------------------ 图用的纯函数 */

/**
 * 等宽分箱计数。`hi` 这一端闭合：ρ 恰好等于 1 的实体归最后一箱，而不是被丢掉。
 * 区间外的值也不计入 —— 丢进边缘箱会凭空造出一根柱子。
 */
export function histogram(values: number[], lo: number, hi: number, bins: number): number[] {
  const counts = new Array<number>(bins).fill(0);
  const width = (hi - lo) / bins;
  for (const v of values) {
    if (!Number.isFinite(v) || v < lo || v > hi) continue;
    counts[Math.min(bins - 1, Math.floor((v - lo) / width))]++;
  }
  return counts;
}

/**
 * 两列名次之间哪些连线交叉：`a[i]`、`b[i]` 是第 i 个组在左右两列的值。
 * 两组的先后在左右两列相反，它们的连线就在中间交叉。并列（差为 0）不算交叉。
 */
export function crossings(a: number[], b: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < a.length; i++) {
    for (let j = i + 1; j < a.length; j++) {
      if ((a[i] - a[j]) * (b[i] - b[j]) < 0) out.push([i, j]);
    }
  }
  return out;
}

/** 值从大到小的名次，1 起。并列取同一名次。 */
export function ranks(values: number[]): number[] {
  return values.map((v) => 1 + values.filter((w) => w > v).length);
}

/**
 * 标签纵向避让：每个标签想待在 `ys[i]`，但相邻两个至少隔 `gap`。
 * 返回新的 y，顺序与输入一致，整体夹在 [lo, hi] 里。
 * 做法是按位置排序后单向推开，再整体回拉到边界内 —— 对 5 个标签足够，不引入求解器。
 */
export function spreadLabels(ys: number[], gap: number, lo: number, hi: number): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((p, q) => p.y - q.y);
  for (let k = 1; k < order.length; k++) {
    if (order[k].y - order[k - 1].y < gap) order[k].y = order[k - 1].y + gap;
  }
  const over = order.length ? order[order.length - 1].y - hi : 0;
  if (over > 0) for (const o of order) o.y -= over;
  const under = order.length ? lo - order[0].y : 0;
  if (under > 0) for (const o of order) o.y += under;
  const out = new Array<number>(ys.length).fill(0);
  for (const o of order) out[o.i] = o.y;
  return out;
}

/** 分段线性插值，区间外夹到端点 —— 和校准文件里写的 `np.interp` 同义。 */
export function interp(x: number, xs: number[], ys: number[]): number {
  if (x <= xs[0]) return ys[0];
  const last = xs.length - 1;
  if (x >= xs[last]) return ys[last];
  let k = 1;
  while (xs[k] < x) k++;
  const t = (x - xs[k - 1]) / (xs[k] - xs[k - 1]);
  return ys[k - 1] + t * (ys[k] - ys[k - 1]);
}

/**
 * 差距相对种子抖动是几倍。分母为 0 时返回 null，而不是 Infinity：
 * 一根画到无穷远的柱子比没有这根柱子更误导。
 */
export function overJitter(gap: number, jitter: number): number | null {
  return jitter > 0 ? Math.abs(gap) / jitter : null;
}

/** 一个规模上的差距是否小于两条线各自的抖动（取小的那个，从严）。 */
export function gapWithinJitter(p: CurvePoint): boolean {
  return Math.abs(p.gap) < Math.min(...p.models.map((m) => m.std));
}

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
