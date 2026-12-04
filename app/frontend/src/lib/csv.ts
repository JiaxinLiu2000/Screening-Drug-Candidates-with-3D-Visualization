/**
 * 导出成 CSV。用户要把结果带走 —— 没有导出，这个界面就是个只读的橱窗。
 *
 * 单独一个模块：纯函数好测，也不让工作台页面背着十几行拼接逻辑。
 *
 * 不可信的行**照样导出分数**（用户要全量），但判决写成显式的列：
 * 文件离开界面之后，没有遮罩、没有斜纹，只剩列名能告诉读者这个数不作数
 * （PRODUCT 原则 1）。`in_domain_*` 按界面当前门限重判，不是后端提交时的那个。
 */

import type { ScreenRow } from "./api.ts";
import { trustOf } from "./trust.ts";

/**
 * @param threshold 界面当前门限
 * @param request 这一批提交时的门限（`result.domain_threshold`）
 */
export function toCsv(
  rows: ScreenRow[],
  endpoints: string[],
  threshold: number,
  request: number,
): string {
  const head = [
    "input_index",
    "smiles",
    "error",
    "trusted_both",
    "threshold_used",
    "affinity_kiba_score",
    "toxicity_risk_max",
    "in_domain_toxicity",
    "nn_tanimoto_toxicity",
    "in_domain_affinity",
    "nn_tanimoto_affinity",
    "mol_weight",
    "clogp",
    "tpsa",
    ...endpoints.map((e) => `tox_${e}`),
  ];
  const cell = (v: unknown): string => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    // CSV 注入：以 = + - @ 开头的单元格会被 Excel 当公式执行。前缀一个单引号
    // 是 OWASP 的建议做法 —— 这个文件的内容里有用户自己给的 SMILES。
    const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(guarded) ? `"${guarded.replaceAll('"', '""')}"` : guarded;
  };
  const body = rows.map((r) => {
    const t = trustOf(r, threshold, request);
    return [
      r.input_index,
      r.smiles,
      r.error,
      t.both,
      threshold,
      r.affinity_kiba_score,
      r.toxicity_risk_max,
      r.error === null ? t.toxicity : "",
      r.applicability_toxicity.nn_tanimoto,
      t.affinity ?? "",
      r.applicability_affinity?.nn_tanimoto ?? "",
      r.descriptors.mol_weight,
      r.descriptors.clogp,
      r.descriptors.tpsa,
      ...endpoints.map((e) => r.toxicity_calibrated[e] ?? r.toxicity_raw[e] ?? ""),
    ]
      .map(cell)
      .join(",");
  });
  return [head.join(","), ...body].join("\n");
}

/** 触发浏览器下载。 */
export function downloadCsv(filename: string, csv: string): void {
  // Blob 而不是 data: URI：data: URI 在旧版浏览器里会被当成同源文档打开，
  // 那是一个 XSS 面。文件里还有用户自己给的 SMILES。
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // 立刻 revoke 在部分浏览器里会在下载开始前就让链接失效
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
