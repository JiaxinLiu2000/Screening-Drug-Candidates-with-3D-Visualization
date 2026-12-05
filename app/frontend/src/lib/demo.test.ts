/**
 * 预存演示批次的切片测试。
 *
 * 最要紧的两件事：选中的行必须对上它自己的分子（错位就是把一个分子的分数挂在
 * 另一个名字下），以及只要有一个分子不在预存里就整批作废。
 */
import test from "node:test";
import assert from "node:assert/strict";

import type { DemoBatch, ScreenResult, ScreenRow } from "./api.ts";
import { sliceDemoBatch } from "./demo.ts";

const row = (i: number, smiles: string, inDomain: boolean, error: string | null = null): ScreenRow =>
  ({
    input_index: i,
    smiles,
    error,
    affinity_kiba_score: 11 + i,
    applicability_toxicity: { nn_tanimoto: 0.5, nn_index: 0, in_domain: inDomain, advice: "" },
    applicability_affinity: { nn_tanimoto: 0.5, nn_index: 0, in_domain: inDomain, advice: "" },
  }) as ScreenRow;

const result: ScreenResult = {
  n_input: 3,
  n_scored: 3,
  n_in_domain: 2,
  target_id: "P00533",
  domain_threshold: 0.4,
  affinity_unit: "KIBA",
  toxicity_primary: "calibrated",
  endpoints: ["NR-AR"],
  rows: [row(0, "CCO", true), row(1, "CCC", false), row(2, "CCN", true)],
};

const demo: DemoBatch = {
  target_id: "P00533",
  domain_threshold: 0.4,
  generated_at: "2026-12-04T00:00:00+00:00",
  smiles: ["CCO", "CCC", "CCN"],
  result,
};

test("子集按用户给的顺序重新编号，每一行还是它自己的分子", () => {
  const sliced = sliceDemoBatch(demo, ["CCN", "CCO"]);
  assert.ok(sliced);
  assert.deepEqual(
    sliced.rows.map((r) => [r.input_index, r.smiles]),
    [
      [0, "CCN"],
      [1, "CCO"],
    ],
  );
  // 分数跟着分子走，不跟着位置走。
  assert.equal(sliced.rows[0]?.affinity_kiba_score, 13);
});

test("计数由切出来的行重新数，不沿用整批的", () => {
  const sliced = sliceDemoBatch(demo, ["CCO", "CCC"]);
  assert.ok(sliced);
  assert.equal(sliced.n_input, 2);
  assert.equal(sliced.n_scored, 2);
  assert.equal(sliced.n_in_domain, 1);
});

test("打不了分的行算在 n_input 里，不算在 n_scored 里", () => {
  const withError: DemoBatch = {
    ...demo,
    smiles: ["CCO", "???"],
    result: { ...result, rows: [row(0, "CCO", true), row(1, "???", false, "unparseable")] },
  };
  const sliced = sliceDemoBatch(withError, ["CCO", "???"]);
  assert.ok(sliced);
  assert.equal(sliced.n_input, 2);
  assert.equal(sliced.n_scored, 1);
  assert.equal(sliced.n_in_domain, 1);
});

test("有一个分子不在预存里就整批作废", () => {
  assert.equal(sliceDemoBatch(demo, ["CCO", "c1ccccc1"]), null);
  assert.equal(sliceDemoBatch(demo, []), null);
});
