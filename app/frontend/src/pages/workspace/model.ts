/**
 * 工作台列表的数据层：把一批结果 + 当前门限变成「分好组、排好序」的行。
 *
 * 纯函数，不碰 React：排序、分组、名次是这一页最容易写错的部分（一行掉进
 * 哪一组，决定读者会不会把一个域外分数当成正常分数读），单独放着才看得清。
 */

import type { ScreenRow } from "../../lib/api";
import type { Batch } from "../../lib/storage";
import { trustOf, veiledOf, type RowTrust } from "../../lib/trust";

export type SortKey = "bind" | "risk" | "dist" | "input";

export const SORT_KEYS = ["bind", "risk", "dist", "input"] as const satisfies readonly SortKey[];

/** 一行的出身。`own` = 用户自己贴的，没有抽样信息。 */
export type Origin = "measured" | "filler" | "control" | "own";

/**
 * 四组，顺序即页面顺序：可信的在上；不可信的沉底但不隐藏；没认出来的单独一组
 * （没有分数，不参与排序）；对照最后，因为它们是我们故意掺的，不是读者的分子。
 */
export type GroupKey = "trusted" | "untrusted" | "failed" | "control";
export const GROUP_ORDER: readonly GroupKey[] = ["trusted", "untrusted", "failed", "control"];

export interface RowVM {
  row: ScreenRow;
  /** ScreenRow.input_index，也是路由里的 `#/m/<i>` */
  i: number;
  /** 「M12」，第 i+1 个 */
  id: string;
  origin: Origin;
  trust: RowTrust;
  veil: { toxicity: boolean; affinity: boolean };
  /** 实测值（只有抽样批次里 measured 段有）；不管揭没揭晓都在这里，由展示层决定露不露 */
  measured: number | null;
  /** 毒性概率最高的终点 id */
  topEndpoint: string | null;
  group: GroupKey;
  /** 在整张（未筛选）名单里的名次，从 1 起；没认出来的行为 null */
  rank: number | null;
}

export const rowId = (i: number): string => `M${String(i + 1).padStart(2, "0")}`;

/** 概率最高的终点。用批次声明的主口径（校准/原始），主口径为空才退到另一个。 */
function topEndpointOf(row: ScreenRow, primary: "calibrated" | "raw"): string | null {
  const first = primary === "calibrated" ? row.toxicity_calibrated : row.toxicity_raw;
  const second = primary === "calibrated" ? row.toxicity_raw : row.toxicity_calibrated;
  const probs = Object.keys(first).length > 0 ? first : second;
  let best: string | null = null;
  for (const [k, v] of Object.entries(probs)) {
    if (v !== null && (best === null || v > (probs[best] ?? -Infinity))) best = k;
  }
  return best;
}

export function buildRows(batch: Batch, threshold: number): RowVM[] {
  const { result } = batch;
  const req = result.domain_threshold;
  return result.rows.map((row) => {
    const trust = trustOf(row, threshold, req);
    const fromSample = Array.isArray(batch.origins) ? batch.origins[row.input_index] : undefined;
    const origin: Origin = fromSample ?? "own";
    const group: GroupKey = trust.failed
      ? "failed"
      : origin === "control"
        ? "control"
        : trust.both
          ? "trusted"
          : "untrusted";
    return {
      row,
      i: row.input_index,
      id: rowId(row.input_index),
      origin,
      trust,
      veil: veiledOf(row, threshold, req),
      measured: batch.truth?.bySmiles[row.smiles] ?? null,
      topEndpoint: topEndpointOf(row, result.toxicity_primary),
      group,
      rank: null,
    };
  });
}

/** 离训练集有多近：两侧里更远的那一侧。越大越近。 */
function nearness(r: ScreenRow): number {
  const tox = r.applicability_toxicity.nn_tanimoto ?? -1;
  const aff = r.applicability_affinity === null ? Infinity : (r.applicability_affinity.nn_tanimoto ?? -1);
  return Math.min(tox, aff);
}

const KEY: Record<SortKey, (r: ScreenRow) => number> = {
  bind: (r) => -(r.affinity_kiba_score ?? -Infinity),
  risk: (r) => r.toxicity_risk_max ?? Infinity,
  dist: (r) => -nearness(r),
  input: (r) => r.input_index,
};

export interface Arranged {
  /** 筛选之后要画的组（空组不出现） */
  groups: { key: GroupKey; rows: RowVM[] }[];
  /** 筛选之后可见行的 input_index，页面顺序。单体弹层按它上一个/下一个。 */
  order: number[];
  /** 筛选之前、带名次的全部行（「今日」卡取最佳可信行用） */
  all: RowVM[];
  /** 被「只看可信」藏起来的行数 */
  hidden: number;
}

export function arrange(vms: RowVM[], sort: SortKey, trustedOnly: boolean): Arranged {
  const key = KEY[sort];
  const byGroup = new Map<GroupKey, RowVM[]>(GROUP_ORDER.map((g) => [g, []]));
  for (const vm of vms) byGroup.get(vm.group)?.push(vm);

  const all: RowVM[] = [];
  let rank = 0;
  for (const g of GROUP_ORDER) {
    const rows = byGroup.get(g) ?? [];
    // 没认出来的行没有分数可排：按输入序原位放着
    const sorted =
      g === "failed"
        ? rows.slice().sort((a, b) => a.i - b.i)
        : rows.slice().sort((a, b) => key(a.row) - key(b.row) || a.i - b.i);
    for (const vm of sorted) {
      all.push({ ...vm, rank: vm.group === "failed" ? null : ++rank });
    }
  }

  // 没认出来的行永远不藏（PRODUCT 原则 4：never lose a row）
  const visible = trustedOnly ? all.filter((vm) => vm.group === "trusted" || vm.group === "failed") : all;
  const groups = GROUP_ORDER.map((g) => ({
    key: g,
    rows: visible.filter((vm) => vm.group === g),
  })).filter((g) => g.rows.length > 0);

  return { groups, order: groups.flatMap((g) => g.rows.map((vm) => vm.i)), all, hidden: all.length - visible.length };
}

/** 结合分最高的可信分子（不看对照，不看当前排序）。 */
export function bestTrusted(all: RowVM[]): RowVM | null {
  let best: RowVM | null = null;
  for (const vm of all) {
    if (vm.group !== "trusted") continue;
    const s = vm.row.affinity_kiba_score ?? -Infinity;
    if (best === null || s > (best.row.affinity_kiba_score ?? -Infinity)) best = vm;
  }
  return best;
}

export const fmt = (v: number | null | undefined, d = 2): string =>
  v === null || v === undefined || Number.isNaN(v) ? "—" : v.toFixed(d);

export const pct = (v: number | null | undefined): string =>
  v === null || v === undefined ? "—" : `${(v * 100).toFixed(0)}%`;
