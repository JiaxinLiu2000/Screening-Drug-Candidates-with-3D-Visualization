/**
 * 通用词：术语表里的词、12 个毒性终点名、通用按钮。两种语言的同一个词必须
 * 在所有页面里写法一致，所以放在这里，页面不各自再翻一遍。
 */

import type { Msgs } from "../lib/msgs.ts";
import type { Lang } from "../lib/storage.ts";

const en = {
  brand: "Orbit",
  brandFull: "Orbit · Molecule screening",
  // 页面名
  workspace: "Workspace",
  evidence: "Evidence",
  history: "History",
  provenance: "Provenance",
  guide: "Guide",
  // 按钮
  cancel: "Cancel",
  close: "Close",
  copy: "Copy",
  copied: "Copied",
  retry: "Retry",
  confirm: "Confirm",
  previous: "Previous",
  next: "Next",
  exportCsv: "Export CSV",
  newBatch: "New batch",
  showAll: "Show all",
  // 术语
  target: "Target",
  targetProtein: "Target protein",
  trusted: "Trusted",
  notTrusted: "Not trusted",
  inDomain: "In domain",
  outOfDomain: "Out of domain",
  ood: "OOD",
  noCoverage: "No coverage",
  threshold: "Threshold",
  similarityThreshold: "Similarity threshold",
  tox: "Tox",
  bind: "Bind",
  toxicity: "Toxicity",
  binding: "Binding",
  trustedOnly: "Trusted only",
  measured: "Measured",
  error: "Error",
  unparsed: "Unparsed",
  failed: "Failed",
  applicability: "Applicability",
  withinDistribution: "Within the training distribution",
  bindingScoreKiba: "Binding score (KIBA)",
  maxToxRisk: "Max toxicity risk",
  riskProbability: "Risk probability",
  calibratedProbability: "Calibrated probability",
  modelPerformance: "Model performance",
  cIndex: "Concordance index (C-index)",
  // 数字与区间
  rank: (n: number, total: number) => `Rank ${n} of ${total}`,
  oneOf: (m: number, n: number) => `${m} of ${n}`,
  hiddenCount: (n: number) => `${n} hidden`,
};

const zh: Msgs<typeof en> = {
  brand: "星轨",
  brandFull: "星轨 · 分子筛选",
  workspace: "工作台",
  evidence: "证据",
  history: "跑过的",
  provenance: "数从哪来",
  guide: "怎么读",
  cancel: "取消",
  close: "关闭",
  copy: "复制",
  copied: "已复制",
  retry: "再试一次",
  confirm: "确定",
  previous: "上一个",
  next: "下一个",
  exportCsv: "导出 CSV",
  newBatch: "新一批",
  showAll: "看全部",
  target: "蛋白",
  targetProtein: "蛋白",
  trusted: "可信",
  notTrusted: "不可信",
  inDomain: "域内",
  outOfDomain: "域外",
  ood: "域外",
  noCoverage: "无预报覆盖",
  threshold: "门限",
  similarityThreshold: "相似度门限",
  tox: "毒",
  bind: "合",
  toxicity: "毒性",
  binding: "结合",
  trustedOnly: "只看可信",
  measured: "实测",
  error: "误差",
  unparsed: "没认出来",
  failed: "没跑成",
  applicability: "可信吗",
  withinDistribution: "在训练集附近",
  bindingScoreKiba: "结合分数（KIBA）",
  maxToxRisk: "最高毒性风险",
  riskProbability: "风险概率",
  calibratedProbability: "校准后的概率",
  modelPerformance: "模型表现",
  cIndex: "一致性指数（C-index）",
  rank: (n, total) => `第 ${n} 名 · 共 ${total} 个`,
  oneOf: (m, n) => `${n} 个里 ${m} 个`,
  hiddenCount: (n) => `已隐藏 ${n} 个`,
};

export const COMMON = { en, zh };

/* ---------------------------------------------------------------- 终点名 */

/** 12 个毒性终点（Tox21）的显示名。id 是后端的契约，不翻。 */
const ENDPOINT_EN: Record<string, string> = {
  "NR-AR": "Androgen receptor",
  "NR-AR-LBD": "Androgen receptor (LBD)",
  "NR-AhR": "Aryl hydrocarbon receptor",
  "NR-Aromatase": "Aromatase",
  "NR-ER": "Estrogen receptor",
  "NR-ER-LBD": "Estrogen receptor (LBD)",
  "NR-PPAR-gamma": "PPAR-γ",
  "SR-ARE": "Oxidative stress (ARE)",
  "SR-ATAD5": "Genotoxicity (ATAD5)",
  "SR-HSE": "Heat shock response (HSE)",
  "SR-MMP": "Mitochondrial membrane potential",
  "SR-p53": "DNA damage (p53)",
};

const ENDPOINT_ZH: Record<string, string> = {
  "NR-AR": "雄激素受体",
  "NR-AR-LBD": "雄激素受体（配体结合域）",
  "NR-AhR": "芳烃受体",
  "NR-Aromatase": "芳香化酶",
  "NR-ER": "雌激素受体",
  "NR-ER-LBD": "雌激素受体（配体结合域）",
  "NR-PPAR-gamma": "PPAR-γ",
  "SR-ARE": "氧化应激",
  "SR-ATAD5": "DNA 损伤（ATAD5）",
  "SR-HSE": "热休克",
  "SR-MMP": "线粒体膜电位",
  "SR-p53": "DNA 损伤（p53）",
};

export const ENDPOINT_NAMES = { en: ENDPOINT_EN, zh: ENDPOINT_ZH };

/** 终点显示名。没收录的原样返回 id，不编一个译名。 */
export function endpointName(id: string, lang: Lang): string {
  const table = lang === "zh" ? ENDPOINT_ZH : ENDPOINT_EN;
  return Object.hasOwn(table, id) ? table[id] : id;
}
