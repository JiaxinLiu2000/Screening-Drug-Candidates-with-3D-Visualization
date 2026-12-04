/**
 * 字典的测试：英文界面里不允许出现汉字（唯一例外是语言按钮上的「中文」）。
 * zh 与 en 键、签名一致由 TS 的 `Msgs<typeof en>` 保证，这里只查 en 分支的内容。
 */
import test from "node:test";
import assert from "node:assert/strict";

import { API } from "../i18n/api.ts";
import { COMMON, ENDPOINT_NAMES, endpointName } from "../i18n/common.ts";
import { SHELL } from "../i18n/shell.ts";
import { ERROR_CODES, TRUST } from "../i18n/trust.ts";
import { codeText, rowErrorText } from "./errorText.ts";

const CJK = /[\u3400-\u9fff\uff00-\uffef\u3000-\u303f]/;

/** 把字典摊平成字符串：函数用样例参数调用（字符串参数给英文占位、数字给 3）。 */
function flatten(node: unknown, path: string, out: [string, string][]): void {
  if (typeof node === "string") out.push([path, node]);
  else if (typeof node === "function") {
    const fn = node as (...a: unknown[]) => unknown;
    // 先用字符串样例，再用数字样例；第一组能跑出字符串的就是这个函数的签名
    for (const sample of [["EGFR", "0.28", "<", "0.40", "x", "y"], [3, 53, 2, 1, 4, 5]]) {
      try {
        const r = fn(...sample);
        if (typeof r === "string") {
          out.push([`${path}()`, r]);
          return;
        }
      } catch {
        /* 参数类型不对的那组样例，换另一组 */
      }
    }
  } else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) flatten(v, `${path}.${k}`, out);
  }
}

const DICTS = { API, COMMON, SHELL, TRUST, ENDPOINT_NAMES, ERROR_CODES };

test("英文分支没有汉字（语言按钮除外）", () => {
  const bad: string[] = [];
  for (const [name, d] of Object.entries(DICTS)) {
    const flat: [string, string][] = [];
    flatten(d.en, name, flat);
    assert.ok(flat.length > 0, `${name} 没摊出任何字符串`);
    for (const [path, text] of flat) {
      if (path === "SHELL.langToggleText") continue; // 语言按钮上的「中文」
      if (CJK.test(text)) bad.push(`${path}: ${text}`);
    }
  }
  assert.deepEqual(bad, []);
});

test("中文分支至少有汉字（防止把英文原样抄进 zh）", () => {
  const same: string[] = [];
  for (const [name, d] of Object.entries(DICTS)) {
    const en: [string, string][] = [];
    const zh: [string, string][] = [];
    flatten(d.en, name, en);
    flatten(d.zh, name, zh);
    assert.deepEqual(
      zh.map(([p]) => p),
      en.map(([p]) => p),
      `${name}：两边键不一致`,
    );
    zh.forEach(([path, text], i) => {
      // 纯符号/数字/缩写（OK、FAIL、EGFR…）在两边相同是正常的
      if (text === en[i][1] && /[a-z]{3,}/i.test(text) && !CJK.test(text)) same.push(path);
    });
  }
  // 这些是两边本来就一样的品牌/缩写，其余不应出现
  const allowed = new Set(["COMMON.zh.cIndex", "SHELL.stepStatus.fail", "TRUST.compare()"]);
  assert.deepEqual(same.filter((p) => !allowed.has(p.replace(/^(\w+)\./, "$1.")) && !p.startsWith("ENDPOINT_NAMES")), []);
});

test("终点名：12 个都有两种语言，没收录的原样返回 id", () => {
  assert.equal(Object.keys(ENDPOINT_NAMES.en).length, 12);
  assert.deepEqual(Object.keys(ENDPOINT_NAMES.en), Object.keys(ENDPOINT_NAMES.zh));
  assert.equal(endpointName("SR-p53", "en"), "DNA damage (p53)");
  assert.equal(endpointName("SR-p53", "zh"), "DNA 损伤（p53）");
  assert.equal(endpointName("XX-unknown", "en"), "XX-unknown");
  assert.equal(endpointName("toString", "en"), "toString");
});

test("后端错误译文：码与行级错误串", () => {
  assert.equal(codeText("target_unknown", "en"), "Unknown target");
  assert.equal(codeText("target_unknown", "zh"), "没有这个蛋白");
  assert.equal(codeText("nope", "en"), null);
  assert.equal(codeText("toString", "en"), null);
  assert.equal(rowErrorText("could not be parsed as a molecule", "en"), "not a valid SMILES");
  assert.equal(rowErrorText("something else", "en"), "something else");
});
