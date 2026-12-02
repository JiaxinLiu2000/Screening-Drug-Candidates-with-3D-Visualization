/**
 * 一行的两个"能不能信"。
 *
 * **毒性和结合是两个模型，两套训练集，所以是两个独立的判断。** 一个分子可以
 * 很像 Tox21 里的东西（毒性可信）却完全不像 KIBA 里的东西（结合不可信）。
 *
 * 这件事一开始被我折叠成了一个布尔值，于是页面同时显示"6 / 10 个可以信"
 * 和十行里只有一行标着可信 —— 因为标题读的是后端的 `n_in_domain`（**只数
 * 毒性**，见 service.screen()），而行上的记号要求两个都在域内。两个数字量的不是
 * 同一件事，谁对谁错都不重要，重要的是页面不能同时说两种话。
 *
 * 现在不折叠：每一行带两个判断，页面要说哪一个就说哪一个，并且说清楚在说谁。
 */

import type { ScreenRow } from "./api";

export interface RowTrust {
  /** 这一行解析失败，两个数字都不存在。 */
  failed: boolean;
  /** 毒性那组数字能不能信。 */
  toxicity: boolean;
  /** 结合分数能不能信。没选靶点时为 null —— 没算，就谈不上能不能信。 */
  affinity: boolean | null;
  /** 两个都能信。环图上的点要用这个：点的位置是两个轴合起来定的。 */
  both: boolean;
}

export function trustOf(row: ScreenRow): RowTrust {
  const failed = row.error !== null;
  const toxicity = row.applicability_toxicity.in_domain;
  const affinity = row.applicability_affinity
    ? row.applicability_affinity.in_domain
    : null;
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
 * 毒性分数跟着毒性的适用域，结合分数跟着结合的适用域 —— 与上面两个判断一一
 * 对应，不另写第二套。解析失败的行两个数都不存在，没有东西可遮。
 * 结合没算（没选靶点）也不遮：`affinity === null` 是"没算"，不是"域外"。
 */
export function veiledOf(row: ScreenRow): { toxicity: boolean; affinity: boolean } {
  const t = trustOf(row);
  return {
    toxicity: !t.failed && !t.toxicity,
    affinity: !t.failed && t.affinity === false,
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
   * 只有结合能信（毒性不能）。
   *
   * 这一类一开始没有，于是它们被归进了 `neither` —— 页面对着三个结合分数
   * 完全可信的激酶抑制剂说"两个都不能信"。少一个桶不是少一个数字，是把
   * 一句真话说成了假话。四种状态必须各有各的桶。
   */
  affinityOnly: number;
  /** 一个都不能信。 */
  neither: number;
  /** 这一批算没算结合分数。没算的话，标题不该提结合。 */
  hasAffinity: boolean;
}

export function tallyTrust(rows: ScreenRow[]): BatchTrust {
  let failed = 0;
  let both = 0;
  let toxicityOnly = 0;
  let affinityOnly = 0;
  let neither = 0;
  let hasAffinity = false;

  for (const row of rows) {
    const t = trustOf(row);
    if (t.affinity !== null) hasAffinity = true;
    if (t.failed) {
      failed++;
    } else if (t.both) {
      both++;
    } else if (t.toxicity) {
      toxicityOnly++;
    } else if (t.affinity === true) {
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
 * 打完分之后默认选中哪一个。
 *
 * 以前取的是"第一个打分成功的行"，也就是输入顺序的第一个。实测那一行常常
 * 正好是被判为**不可信**的：结果页刚说完"53 个里只有 3 个两个数都能信"，
 * 右下角那个「看 #1 的结构」就把人领到一个它自己说不要信的分子上。
 *
 * 现在用结果页名单的同一套顺序：不可信的沉底，其余按结合分数从高到低。
 * 选中的于是就是这一页真正在推荐的那一个。排序必须和名单一致，否则"默认
 * 选中的"和"排在第一的"会是两个分子，而页面没有任何地方解释这个差别。
 */
export function defaultFocus(rows: ScreenRow[]): number | null {
  const usable = rows.filter((r) => r.error === null);
  if (usable.length === 0) return null;
  const rank = (r: (typeof usable)[number]) => {
    const t = trustOf(r);
    return t.failed || !t.both ? 1 : 0;
  };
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
