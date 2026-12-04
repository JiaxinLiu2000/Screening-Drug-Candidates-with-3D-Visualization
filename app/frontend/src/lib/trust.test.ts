/**
 * 信任重判的测试。
 *
 * 全是纯函数。最要紧的是门限边界：后端先比较再四舍五入，所以门限等于请求时的
 * 门限时必须用后端给的 `in_domain`，而不是拿取整后的相似度本地重比。
 */
import test from "node:test";
import assert from "node:assert/strict";

import type { Applicability, ScreenRow } from "./api.ts";
import { defaultFocus, judge, tallyTrust, trustOf, veiledOf, why } from "./trust.ts";

const app = (nn: number | null, inDomain: boolean): Applicability => ({
  nn_tanimoto: nn,
  nn_index: nn === null ? null : 0,
  in_domain: inDomain,
  advice: "",
});

const row = (
  i: number,
  tox: Applicability,
  aff: Applicability | null,
  patch: Partial<ScreenRow> = {},
): ScreenRow =>
  ({
    input_index: i,
    smiles: "C",
    error: null,
    affinity_kiba_score: 11,
    applicability_toxicity: tox,
    applicability_affinity: aff,
    ...patch,
  }) as ScreenRow;

test("门限等于请求时的门限：用后端的 in_domain，不本地重比", () => {
  // 后端拿 0.39996 比 0.4 得到「不在域内」，返回时取整成 0.4000。
  // 本地 0.4 >= 0.4 会判成可信 —— 必须以后端为准。
  const edge = app(0.4, false);
  assert.equal(judge(edge, 0.4, 0.4), false);
  // 反过来：后端判在域内，取整后仍应判在域内
  assert.equal(judge(app(0.4, true), 0.4, 0.4), true);
  // 滑块给出的 0.4 与请求的 0.4 可能差一个浮点误差：仍算"同一个门限"
  assert.equal(judge(edge, 0.4 + 1e-12, 0.4), false);
});

test("门限变了：两侧各自按 nn_tanimoto >= 门限独立重判", () => {
  const r = row(0, app(0.5, true), app(0.3, false));
  // 请求时 0.4：毒性过、结合不过
  let t = trustOf(r, 0.4, 0.4);
  assert.deepEqual([t.toxicity, t.affinity, t.both], [true, false, false]);
  // 降到 0.25：结合也过
  t = trustOf(r, 0.25, 0.4);
  assert.deepEqual([t.toxicity, t.affinity, t.both], [true, true, true]);
  // 升到 0.6：毒性也不过；用的是相似度，不是后端旧结论
  t = trustOf(r, 0.6, 0.4);
  assert.deepEqual([t.toxicity, t.affinity, t.both], [false, false, false]);
  // 恰好等于相似度：>= 成立
  assert.equal(judge(app(0.5, false), 0.5, 0.4), true);
});

test("nn_tanimoto 为 null 恒为不可信，哪个门限都一样", () => {
  const bad = app(null, true); // 即便后端字段写着 true 也不信
  assert.equal(judge(bad, 0.4, 0.4), false);
  assert.equal(judge(bad, 0, 0.4), false);
  assert.equal(judge(bad, 1, 0.4), false);
  const r = row(0, bad, null, { error: "解析失败" });
  const t = trustOf(r, 0.4, 0.4);
  assert.equal(t.failed, true);
  assert.equal(t.both, false);
  assert.deepEqual(veiledOf(r, 0.4, 0.4), { toxicity: false, affinity: false });
});

test("没算结合：affinity 为 null，不算域外", () => {
  const r = row(0, app(0.7, true), null);
  const t = trustOf(r, 0.4, 0.4);
  assert.equal(t.affinity, null);
  assert.equal(t.both, true);
  assert.deepEqual(veiledOf(r, 0.4, 0.4), { toxicity: false, affinity: false });
});

test("tallyTrust：四种状态各有各的桶，且随门限变化", () => {
  const rows = [
    row(0, app(0.8, true), app(0.8, true)), // 两个都能信
    row(1, app(0.8, true), app(0.1, false)), // 只有毒性
    row(2, app(0.1, false), app(0.8, true)), // 只有结合
    row(3, app(0.1, false), app(0.1, false)), // 都不能信
    row(4, app(null, false), null, { error: "x" }), // 解析失败
  ];
  const a = tallyTrust(rows, 0.4, 0.4);
  assert.deepEqual(
    [a.total, a.both, a.toxicityOnly, a.affinityOnly, a.neither, a.failed, a.hasAffinity],
    [5, 1, 1, 1, 1, 1, true],
  );
  // 门限降到 0.05：除解析失败外全部变成两个都能信
  const b = tallyTrust(rows, 0.05, 0.4);
  assert.deepEqual([b.both, b.toxicityOnly, b.affinityOnly, b.neither, b.failed], [4, 0, 0, 0, 1]);
  // 桶之和恒等于总数
  assert.equal(b.both + b.toxicityOnly + b.affinityOnly + b.neither + b.failed, b.total);
  // 一批都没选靶点
  assert.equal(tallyTrust([row(0, app(0.8, true), null)], 0.4, 0.4).hasAffinity, false);
});

test("defaultFocus：可信的先，其次结合分数高的；全失败返回 null", () => {
  const rows = [
    row(0, app(0.1, false), app(0.9, true), { affinity_kiba_score: 13 }),
    row(1, app(0.9, true), app(0.9, true), { affinity_kiba_score: 11 }),
    row(2, app(0.9, true), app(0.9, true), { affinity_kiba_score: 12 }),
  ];
  assert.equal(defaultFocus(rows, 0.4, 0.4), 2);
  // 降低门限后第 0 行也可信，分数最高的它排第一
  assert.equal(defaultFocus(rows, 0.05, 0.4), 0);
  assert.equal(defaultFocus([row(0, app(null, false), null, { error: "x" })], 0.4, 0.4), null);
});

test("why：一句话说清楚在说谁、为什么（英文）", () => {
  assert.equal(
    why(row(0, app(0.28, false), app(0.7, true)), 0.4, 0.4, "en"),
    "Toxicity side 0.28 < 0.40: too far from the training data, not reliable",
  );
  assert.equal(
    why(row(0, app(0.62, true), app(0.55, true)), 0.4, 0.4, "en"),
    "Toxicity side 0.62 and binding side 0.55 both ≥ 0.40: within the training distribution",
  );
  assert.equal(
    why(row(0, app(0.2, false), app(0.3, false)), 0.4, 0.4, "en"),
    "Toxicity side 0.20 and binding side 0.30 both < 0.40: too far from the training data, not reliable",
  );
  assert.equal(
    why(row(0, app(0.62, true), null), 0.4, 0.4, "en"),
    "Toxicity side 0.62 ≥ 0.40: within the training distribution",
  );
  assert.equal(
    why(row(0, app(0.5, true), null), 0.6, 0.4, "en"),
    "Toxicity side 0.50 < 0.60: too far from the training data, not reliable",
  );
  // 相似度恒两位，边界上由 < 说明没过
  assert.equal(
    why(row(0, app(0.3996, false), null), 0.4, 0.4, "en"),
    "Toxicity side 0.40 < 0.40: too far from the training data, not reliable",
  );
  assert.equal(
    why(row(0, app(null, false), null, { error: "could not be parsed as a molecule" }), 0.4, 0.4, "en"),
    "Could not parse this molecule: not a valid SMILES",
  );
});

test("why：中文", () => {
  assert.equal(
    why(row(0, app(0.28, false), app(0.7, true)), 0.4, 0.4, "zh"),
    "毒性侧 0.28 < 0.40：离训练集太远，别信",
  );
  assert.equal(
    why(row(0, app(0.62, true), app(0.55, true)), 0.4, 0.4, "zh"),
    "毒性侧 0.62、结合侧 0.55 都 ≥ 0.40：可以参考",
  );
  assert.equal(
    why(row(0, app(0.2, false), app(0.3, false)), 0.4, 0.4, "zh"),
    "毒性侧 0.20、结合侧 0.30 都 < 0.40：离训练集太远，别信",
  );
  assert.equal(
    why(row(0, app(null, false), null, { error: "could not be parsed as a molecule" }), 0.4, 0.4, "zh"),
    "没认出这个分子：不是合法的 SMILES",
  );
});
