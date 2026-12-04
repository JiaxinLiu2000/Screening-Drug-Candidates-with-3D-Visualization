/**
 * 示例分子写进文本框 / 从文本框删除的测试。
 *
 * 要守住的是：取消选择只删示例自己的行，用户手写的行一字不动。
 */
import test from "node:test";
import assert from "node:assert/strict";

import { addExamples, removeExamples, smilesInText, type DemoExample } from "./examples.ts";

const ex = (slug: string, smiles: string): DemoExample => ({
  slug,
  name: slug,
  nameZh: slug,
  group: "egfr",
  note: "",
  smiles,
  inchikey: slug.toUpperCase(),
  dockable: true,
});

const a = ex("a", "CCO");
const b = ex("b", "c1ccccc1");

test("add appends SMILES<TAB>name after hand-typed lines", () => {
  assert.equal(addExamples("CC(=O)O\n", [a]), "CC(=O)O\nCCO\ta");
  assert.equal(addExamples("", [a, b]), "CCO\ta\nc1ccccc1\tb");
});

test("add does not duplicate a molecule already in the box", () => {
  assert.equal(addExamples("CCO", [a]), "CCO");
});

test("remove drops only the example's own line", () => {
  const text = "CC(=O)O\nCCO\ta\nN#N";
  assert.equal(removeExamples(text, [a]), "CC(=O)O\nN#N");
});

test("selection is read back from the text", () => {
  const text = addExamples("CC(=O)O", [a, b]);
  assert.deepEqual([...smilesInText(text)].sort(), ["CC(=O)O", "CCO", "c1ccccc1"].sort());
});
