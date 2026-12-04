/**
 * 证据页的纯函数：分箱、名次交叉、标签避让、插值、校验降级。
 * 只测算错了在图上看不出来的那几处。
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  checkEvidence,
  crossings,
  gapWithinJitter,
  histogram,
  interp,
  overJitter,
  ranks,
  spreadLabels,
} from "./evidence.ts";

test("分箱：右端点闭合，区间外的值不计入", () => {
  // ρ 恰好是 1 的实体属于最后一箱；−1.5 在轴外，不能被塞进第一箱。
  const counts = histogram([-1, -0.5, 0, 0.5, 1, 1, -1.5, 2, Number.NaN], -1, 1, 4);
  assert.deepEqual(counts, [1, 1, 1, 3]);
  assert.equal(counts.reduce((a, b) => a + b, 0), 6);
});

test("名次交叉：只有先后对调的两组才交叉", () => {
  // 0 号和 1 号在右列对调；2 号两边都垫底。
  assert.deepEqual(crossings([0.7, 0.6, 0.5], [0.6, 0.7, 0.4]), [[0, 1]]);
  assert.deepEqual(crossings([0.7, 0.6], [0.8, 0.5]), []);
  // 并列不算交叉
  assert.deepEqual(crossings([0.7, 0.7], [0.6, 0.8]), []);
});

test("名次：值大的名次靠前，并列同名次", () => {
  assert.deepEqual(ranks([0.5, 0.9, 0.5, 0.1]), [2, 1, 2, 4]);
});

test("标签避让：间距够，顺序不变，整体夹在边界里", () => {
  const out = spreadLabels([10, 11, 12, 100], 14, 0, 110);
  for (let i = 1; i < 3; i++) assert.ok(out[i] - out[i - 1] >= 14 - 1e-9);
  assert.ok(out[3] - out[2] >= 14 - 1e-9);
  assert.ok(Math.min(...out) >= 0 && Math.max(...out) <= 110);
  // 输入顺序对应输出顺序
  assert.ok(out[0] < out[1] && out[1] < out[2] && out[2] < out[3]);
});

test("标签避让：贴着下沿的一堆被整体推回边界内", () => {
  const out = spreadLabels([0, 0, 0], 10, 0, 100);
  assert.deepEqual(out, [0, 10, 20]);
  const high = spreadLabels([100, 100], 10, 0, 100);
  assert.deepEqual(high, [90, 100]);
});

test("插值：区间内线性，区间外夹到端点", () => {
  const xs = [0, 0.5, 1];
  const ys = [0, 0.1, 1];
  assert.equal(interp(-1, xs, ys), 0);
  assert.equal(interp(2, xs, ys), 1);
  assert.ok(Math.abs(interp(0.25, xs, ys) - 0.05) < 1e-12);
  assert.ok(Math.abs(interp(0.75, xs, ys) - 0.55) < 1e-12);
});

test("差距÷抖动：抖动为 0 时没有倍数，不是无穷", () => {
  assert.equal(overJitter(-0.04, 0.02), 2);
  assert.equal(overJitter(0.04, 0), null);
});

test("差距是否在抖动之内：取两条线里较小的抖动", () => {
  const p = (gap: number, a: number, b: number) => ({
    fraction: 1,
    gap,
    models: [
      { mean: 0, std: a, n_train: 1 },
      { mean: 0, std: b, n_train: 1 },
    ],
  });
  assert.equal(gapWithinJitter(p(0.02, 0.03, 0.03)), true);
  assert.equal(gapWithinJitter(p(-0.02, 0.03, 0.01)), false);
});

test("校验：坏掉的一节只让那一节落空，其余照常", () => {
  const out = checkEvidence({ space: { rows: 1 }, abstention: "x" });
  assert.equal(out.space, null);
  assert.equal(out.abstention, null);
  assert.equal(checkEvidence(null).curves, null);
});
