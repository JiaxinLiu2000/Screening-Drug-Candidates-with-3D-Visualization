/**
 * 配色偏好的测试。
 *
 * 这里只测纯函数（`flipPalette` / `isDarkPalette` / `migratePalette`）。
 * `loadPrefs` 要 DOM 的 localStorage，node:test 里没有，而给它造一个假的只会测到
 * 那个假的。
 */
import test from "node:test";
import assert from "node:assert/strict";

import { PREFS_DEFAULT, flipPalette, isDarkPalette, migrateLang, migratePalette } from "./storage.ts";

test("默认配色是 chalk", () => {
  assert.equal(PREFS_DEFAULT.palette, "chalk");
});

test("深浅由配色决定", () => {
  assert.equal(isDarkPalette("chalk"), false);
  assert.equal(isDarkPalette("nightshift"), true);
});

test("切一下进深色，再切一下回到浅色", () => {
  // 这是这个按钮唯一的职责。只有两套配色，所以切换就是在两套之间换。
  const dark = flipPalette("chalk");
  assert.equal(dark, "nightshift");
  assert.equal(flipPalette(dark), "chalk");
});

test("旧版配色 id 按深浅迁移", () => {
  // 老用户 localStorage 里存的是六套之一：浅色归 chalk，深色归 nightshift
  for (const id of ["vellum", "journal", "blueprint", "letterpress"]) {
    assert.equal(migratePalette(id), "chalk", id);
  }
  for (const id of ["darkroom", "observatory"]) {
    assert.equal(migratePalette(id), "nightshift", id);
  }
  // 新 id 原样保留
  assert.equal(migratePalette("chalk"), "chalk");
  assert.equal(migratePalette("nightshift"), "nightshift");
});

test("不认识的配色 id 回默认，不会被写回 <html>", () => {
  // 值来自 localStorage，用户可写。它若原样流进 data-palette，就等于把任意
  // 字符串交给 CSS 选择器；原型链上的名字（toString）也不能被当成合法 id。
  for (const bad of ["__proto__", "toString", "constructor", "<img onerror=x>", "", 3, null, undefined]) {
    assert.equal(migratePalette(bad), "chalk", String(bad));
  }
});

test("默认英文；旧偏好（没有 lang）与坏值都落到英文，只有 zh 保留", () => {
  assert.equal(PREFS_DEFAULT.lang, "en");
  assert.equal(migrateLang(undefined), "en");
  assert.equal(migrateLang("zh"), "zh");
  for (const bad of ["zh-CN", "ZH", "", 1, null, "__proto__"]) assert.equal(migrateLang(bad), "en", String(bad));
});
