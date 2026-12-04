/** 一行的一句话结论（lib/trust.ts）和后端错误的译文（lib/errorText.ts）。 */

import type { Msgs } from "../lib/msgs.ts";

const en = {
  toxicitySide: "Toxicity side",
  bindingSide: "Binding side",
  toxicityShort: "Toxicity",
  bindingShort: "Binding",
  noSimilarity: (name: string) => `${name}: no similarity`,
  /** `Toxicity side 0.28 < 0.40` */
  compare: (name: string, sim: string, op: string, thr: string) => `${name} ${sim} ${op} ${thr}`,
  /** `Toxicity 0.62 and binding 0.55 both ≥ 0.40` */
  both: (a: string, simA: string, b: string, simB: string, op: string, thr: string) =>
    `${a} ${simA} and ${b.toLowerCase()} ${simB} both ${op} ${thr}`,
  sep: "; ",
  verdictOk: "within the training distribution",
  verdictBad: "too far from the training data, not reliable",
  unparsed: (reason: string) => `Could not parse this molecule: ${reason}`,
  invalidSmiles: "not a valid SMILES",
};

const zh: Msgs<typeof en> = {
  toxicitySide: "毒性侧",
  bindingSide: "结合侧",
  toxicityShort: "毒性侧",
  bindingShort: "结合侧",
  noSimilarity: (name) => `${name}没有相似度`,
  compare: (name, sim, op, thr) => `${name} ${sim} ${op} ${thr}`,
  both: (a, simA, b, simB, op, thr) => `${a} ${simA}、${b} ${simB} 都 ${op} ${thr}`,
  sep: "；",
  verdictOk: "可以参考",
  verdictBad: "离训练集太远，别信",
  unparsed: (reason) => `没认出这个分子：${reason}`,
  invalidSmiles: "不是合法的 SMILES",
};

export const TRUST = { en, zh };

/** `{error:{code}}` → 一句话（API 错误码）。没有收录的码走后端自己的 message。 */
const codesEn = {
  smiles_unparseable: "Could not parse this molecule",
  target_unknown: "Unknown target",
  warming_up: "The service is still loading models. Try again shortly",
  model_missing: "Model file not found",
  job_lost: "This job was lost. Submit it again",
  pool_missing: "Sampling pool not found",
  structure_none: "No structure available for this target",
  pose_target_unsupported: "Docking currently supports EGFR only",
  pose_molecule_too_large: "Molecule too large to dock",
  pose_worker_busy: "The docking service is busy. Try again shortly",
  pose_worker_absent: "The docking service is not running",
  validation: "The submitted input is malformed",
};
const codesZh: Record<keyof typeof codesEn, string> = {
  smiles_unparseable: "没认出这个分子",
  target_unknown: "没有这个蛋白",
  warming_up: "服务还在载入模型，稍等再试",
  model_missing: "模型文件没找到",
  job_lost: "这个任务丢了，重新提交一次",
  pool_missing: "抽样池没找到",
  structure_none: "这个蛋白没有可用的结构",
  pose_target_unsupported: "对接目前只支持 EGFR",
  pose_molecule_too_large: "分子太大，对接不了",
  pose_worker_busy: "对接服务忙，稍后再试",
  pose_worker_absent: "对接服务没开",
  validation: "提交的内容格式不对",
};
export const ERROR_CODES: { en: Record<string, string>; zh: Record<string, string> } = {
  en: codesEn,
  zh: codesZh,
};
