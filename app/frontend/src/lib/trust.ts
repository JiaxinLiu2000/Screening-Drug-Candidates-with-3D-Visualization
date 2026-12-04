/**
 * 一行的两个"能不能信"，随门限实时重判。
 *
 * **毒性和结合是两个模型，两套训练集，所以是两个独立的判断。** 一个分子可以
 * 很像 Tox21 里的东西（毒性可信）却完全不像 KIBA 里的东西（结合不可信）。
 * 页面要说哪一个就说哪一个，并且说清楚在说谁。
 *
 * 以前把它折叠成一个布尔值，于是页面同时显示"6 / 10 个可以信"和十行里只有一行
 * 标着可信 —— 标题读的是后端的 `n_in_domain`（只数毒性），行上的记号却要求两个
 * 都在域内。现在所有计数（`tallyTrust`）和所有记号（`trustOf`）走同一个判断，
 * 且都用"两边"的定义。
 *
 * **判断规则（门限在界面上可拖，后端的判断是按请求时的门限做的）：**
 *   - `nn_tanimoto` 为 null（解析失败）：恒为不可信，哪个门限都一样。
 *   - 门限等于请求时的门限：用后端的 `in_domain`。后端先拿未取整的相似度比较，
 *     再四舍五入到 4 位返回；前端拿取整后的值重比，在边界上会不一致（比如
 *     0.39996 被后端判为不可信，取整成 0.4000 后本地比较 ≥ 0.4 却成立）。
 *   - 门限变了：`nn_tanimoto >= 门限`，两边各自独立重判。
 */

import type { Applicability, ScreenRow } from "./api.ts";
import { TRUST } from "../i18n/trust.ts";
import { rowErrorText } from "./errorText.ts";
import type { Lang } from "./storage.ts";

export interface RowTrust {
  /** 这一行解析失败，两个数字都不存在。 */
  failed: boolean;
  /** 毒性那组数字能不能信。 */
  toxicity: boolean;
  /** 结合分数能不能信。没选靶点时为 null —— 没算，就谈不上能不能信。 */
  affinity: boolean | null;
  /** 两个都能信（没选靶点时只看毒性）。 */
  both: boolean;
}

/** 门限是不是等于请求时的门限。滑块给的是 0.05 的倍数，容许浮点误差。 */
const sameThreshold = (t: number, req: number) => Math.abs(t - req) < 1e-9;

/**
 * 一侧能不能信。`a` 为 null 表示这一侧没算，返回 null。
 *
 * @param t 当前（界面上的）门限
 * @param req 请求这一批时用的门限，即后端判断 `in_domain` 时用的那个
 */
export function judge(
  a: Applicability | null,
  t: number,
  req: number,
): boolean | null {
  if (a === null) return null;
  if (a.nn_tanimoto === null) return false;
  if (sameThreshold(t, req)) return a.in_domain;
  return a.nn_tanimoto >= t;
}

export function trustOf(row: ScreenRow, t: number, req: number): RowTrust {
  const failed = row.error !== null;
  // 解析失败的行没有相似度，judge 会给 false；这里用 failed 单独标出来，
  // 页面要把"没认出"和"认出了但太远"分开说。
  const toxicity = judge(row.applicability_toxicity, t, req) === true;
  const affinity = judge(row.applicability_affinity, t, req);
  return {
    failed,
    toxicity,
    affinity,
    both: !failed && toxicity && affinity !== false,
  };
}

/**
 * 哪些分数要默认遮住。
 *
 * 毒性分数跟着毒性的判断，结合分数跟着结合的判断，与 `trustOf` 一一对应，不另写
 * 第二套。解析失败的行两个数都不存在，没有东西可遮。结合没算也不遮：
 * `affinity === null` 是"没算"，不是"域外"。
 */
export function veiledOf(
  row: ScreenRow,
  t: number,
  req: number,
): { toxicity: boolean; affinity: boolean } {
  const r = trustOf(row, t, req);
  return {
    toxicity: !r.failed && !r.toxicity,
    affinity: !r.failed && r.affinity === false,
  };
}

export interface BatchTrust {
  total: number;
  failed: number;
  /** 两个数字都能信的行数。页面标题用这个，并写明是"两个都"。 */
  both: number;
  /** 只有毒性能信（结合不能）。 */
  toxicityOnly: number;
  /**
   * 只有结合能信（毒性不能）。少一个桶不是少一个数字，是把一句真话说成了
   * 假话：四种状态必须各有各的桶。
   */
  affinityOnly: number;
  /** 一个都不能信。 */
  neither: number;
  /** 这一批算没算结合分数。没算的话，标题不该提结合。 */
  hasAffinity: boolean;
}

export function tallyTrust(rows: ScreenRow[], t: number, req: number): BatchTrust {
  let failed = 0;
  let both = 0;
  let toxicityOnly = 0;
  let affinityOnly = 0;
  let neither = 0;
  let hasAffinity = false;

  for (const row of rows) {
    const r = trustOf(row, t, req);
    if (r.affinity !== null) hasAffinity = true;
    if (r.failed) {
      failed++;
    } else if (r.both) {
      both++;
    } else if (r.toxicity) {
      toxicityOnly++;
    } else if (r.affinity === true) {
      affinityOnly++;
    } else {
      neither++;
    }
  }

  return {
    total: rows.length,
    failed,
    both,
    toxicityOnly,
    affinityOnly,
    neither,
    hasAffinity,
  };
}

/**
 * 打完分之后默认选中哪一个：结果页名单的同一套顺序里排第一的。
 *
 * 不可信的沉底，其余按结合分数从高到低。排序必须和名单一致，否则"默认选中的"
 * 和"排在第一的"会是两个分子，而页面没有任何地方解释这个差别。
 */
export function defaultFocus(
  rows: ScreenRow[],
  t: number,
  req: number,
): number | null {
  const usable = rows.filter((r) => r.error === null);
  if (usable.length === 0) return null;
  const rank = (r: ScreenRow) => (trustOf(r, t, req).both ? 0 : 1);
  let best = usable[0];
  for (const row of usable.slice(1)) {
    const better =
      rank(row) - rank(best) ||
      -((row.affinity_kiba_score ?? -Infinity) -
        (best.affinity_kiba_score ?? -Infinity));
    if (better < 0) best = row;
  }
  return best.input_index;
}

/* ------------------------------------------------------------------ 一句话 */

export type Side = "toxicity" | "affinity";

interface SideFact {
  name: string;
  /** 已按规则取好位数的相似度；没有相似度时为 null。 */
  sim: string | null;
  ok: boolean;
}

/**
 * 一侧的事实。没有这一侧（没选靶点的结合侧）时返回 null。
 *
 * 小数位：相似度和门限一律 2 位，同一句话里位数一致。
 */
function sideFact(
  row: ScreenRow,
  side: Side,
  t: number,
  req: number,
  lang: Lang,
): SideFact | null {
  const a =
    side === "toxicity" ? row.applicability_toxicity : row.applicability_affinity;
  if (a === null) return null;
  const m = TRUST[lang];
  const name = side === "toxicity" ? m.toxicitySide : m.bindingSide;
  if (a.nn_tanimoto === null) return { name, sim: null, ok: false };
  const ok = judge(a, t, req) === true;
  // 相似度恒写两位，和门限同位数；边界上 ≥ / < 本身已说明过没过。
  return { name, sim: a.nn_tanimoto.toFixed(2), ok };
}

/** 一侧的判断写成「Toxicity side 0.28 < 0.40」。没有这一侧时返回 null。 */
export function sideText(
  row: ScreenRow,
  side: Side,
  t: number,
  req: number,
  lang: Lang,
): string | null {
  const f = sideFact(row, side, t, req, lang);
  if (f === null) return null;
  const m = TRUST[lang];
  if (f.sim === null) return m.noSimilarity(f.name);
  return m.compare(f.name, f.sim, f.ok ? "≥" : "<", t.toFixed(2));
}

/**
 * 一行的一句话结论，给行内说明和读屏用。
 *   "Toxicity side 0.28 < 0.40: too far from the training data, not reliable"
 *   "Toxicity side 0.62 and binding side 0.55 both ≥ 0.40: within the training distribution"
 * 解析失败：「没认出这个分子：<后端原因>」。
 */
export function why(row: ScreenRow, t: number, req: number, lang: Lang): string {
  const m = TRUST[lang];
  if (row.error !== null) return m.unparsed(rowErrorText(row.error, lang));

  const facts = (["toxicity", "affinity"] as const)
    .map((s) => sideFact(row, s, t, req, lang))
    .filter((f): f is SideFact => f !== null);
  const bad = facts.filter((f) => !f.ok);
  const verdict = bad.length === 0 ? m.verdictOk : m.verdictBad;
  // 只说该说的那几侧：全过就说全部，否则只说没过的，不拿过了的来稀释警告。
  const shown = bad.length === 0 ? facts : bad;
  const thr = t.toFixed(2);
  const colon = lang === "zh" ? "：" : ": ";

  // 各侧都有相似度、结论一致：合并成一个比较符
  if (shown.length === 2 && shown[0].sim !== null && shown[1].sim !== null) {
    const op = bad.length === 0 ? "≥" : "<";
    return m.both(shown[0].name, shown[0].sim, shown[1].name, shown[1].sim, op, thr) + colon + verdict;
  }
  const text = shown
    .map((f) =>
      f.sim === null ? m.noSimilarity(f.name) : m.compare(f.name, f.sim, f.ok ? "≥" : "<", thr),
    )
    .join(m.sep);
  return text + colon + verdict;
}
