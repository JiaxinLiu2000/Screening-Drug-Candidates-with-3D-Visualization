/**
 * 从预存的演示批次里切出用户实际选中的那几行。
 *
 * 启动页上「全选 50 个」和「只要 49 个有位姿的」是两个并排的按钮，两边都该是
 * 即时的。预存的是 50 行，每一行只描述它自己那一个分子（打分不看批次里还有谁），
 * 所以取子集是合法的：挑出来、按用户给的顺序重新编号就行。
 *
 * 只要有一个分子不在预存里，就整批作废（返回 null），调用方照常跑真任务 ——
 * 半缓存半现算的批次会让同一张表里的行来自两套计算。
 */

import type { DemoBatch, ScreenResult, ScreenRow } from "./api.ts";

/**
 * @param smiles 用户框里的分子，顺序就是结果表的输入顺序
 * @returns 可以直接当批次用的结果；`null` = 这批不能用缓存
 */
export function sliceDemoBatch(demo: DemoBatch, smiles: string[]): ScreenResult | null {
  if (smiles.length === 0) return null;

  const rowBySmiles = new Map(demo.result.rows.map((row: ScreenRow) => [row.smiles, row]));
  const rows: ScreenRow[] = [];
  for (const [index, s] of smiles.entries()) {
    const row = rowBySmiles.get(s);
    if (row === undefined) return null;
    // input_index 是界面寻址每一行的键（单体弹层、排序、CSV 都用它），所以按
    // 用户给的顺序重编，而不是沿用预存批次里的位置。
    rows.push({ ...row, input_index: index });
  }

  // 这三个数由行重新数出来，不从预存的整批抄：抄下来的 50 会出现在一张 49 行的
  // 表旁边，而「跑过的」列表正是拿它当条数显示的。
  return {
    ...demo.result,
    rows,
    n_input: rows.length,
    n_scored: rows.filter((r) => r.error === null).length,
    n_in_domain: rows.filter((r) => r.error === null && r.applicability_toxicity.in_domain)
      .length,
  };
}
