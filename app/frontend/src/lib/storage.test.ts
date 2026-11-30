/**
 * 配色偏好的测试。
 *
 * 这里只测纯函数（`flipPalette` / `isDarkPalette`）。`loadPrefs` 要 DOM 的
 * localStorage，node:test 里没有，而给它造一个假的只会测到那个假的。
 */
import test from "node:test";
import assert from "node:assert/strict";

import { PREFS_DEFAULT, flipPalette, isDarkPalette, type Prefs } from "./storage.ts";

const prefs = (patch: Partial<Prefs>): Prefs => ({ ...PREFS_DEFAULT, ...patch });

test("深浅由配色决定", () => {
  assert.equal(isDarkPalette("journal"), false);
  assert.equal(isDarkPalette("vellum"), false);
  assert.equal(isDarkPalette("observatory"), true);
  assert.equal(isDarkPalette("darkroom"), true);
});

test("切一下进深色，再切一下回到原来那套", () => {
  // 这是这个按钮唯一的职责。以前它改的是一个叫 theme 的偏好，而那个偏好被
  // 配色层整个盖住，所以图标会换、页面不动 —— 回归就从这里挡住。
  const start = prefs({ palette: "letterpress", paletteBack: "vellum" });
  const dark = { ...start, ...flipPalette(start) };
  assert.equal(isDarkPalette(dark.palette), true, "第一下要进深色");

  const back = { ...dark, ...flipPalette(dark) };
  assert.equal(
    back.palette,
    "letterpress",
    "回来要回到切走前那一套，而不是粗暴地落到默认的 journal",
  );
});

test("paletteBack 和要去的那一侧不符时，退回该侧默认值", () => {
  // 用户中途在设置里直接挑了另一套浅色，于是 paletteBack 还停在浅色上。
  const p = prefs({ palette: "blueprint", paletteBack: "vellum" });
  assert.equal(flipPalette(p).palette, "observatory");
});

test("不认识的 paletteBack 不会被写回 <html>", () => {
  // paletteBack 来自 localStorage，用户可写。它若原样流回 palette，就等于
  // 把任意字符串交给 CSS 选择器。
  const p = prefs({ palette: "observatory", paletteBack: "__proto__" });
  assert.equal(flipPalette(p).palette, "journal");
});
