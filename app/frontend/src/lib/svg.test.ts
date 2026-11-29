/**
 * SVG 消毒器的测试。
 *
 * 这是整个前端唯一一个把远端字符串当标记解析的地方，所以它是唯一一个值得
 * 写测试的地方。测的是"攻击载荷进不来"和"真实结构图画得出来"这两件必须
 * 同时成立的事 —— 只测前者会得到一个把所有东西都洗成空白的消毒器，
 * 只测后者会得到一个放行 onload 的消毒器。
 *
 * 跑：`npm run test`（Node 的内置测试跑器，不装额外依赖）。
 * 需要 DOM，所以用 jsdom；它只在 devDependencies 里，不进产物。
 */

import { strict as assert } from "node:assert";
import { test } from "node:test";
import { JSDOM } from "jsdom";

// 动态 import，不是静态 —— 这是规则允许的例外之一。sanitizeSvg 在模块体里
// 就要用到 DOMParser 和 document，静态导入会被提升到下面这三行赋值之前，
// 于是模块一加载就抛 ReferenceError。
const dom = new JSDOM("<!doctype html><html><body></body></html>");
globalThis.document = dom.window.document;
globalThis.DOMParser = dom.window.DOMParser;
globalThis.Node = dom.window.Node;

const { sanitizeSvg } = await import("./svg.ts");

const wrap = (inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${inner}</svg>`;

test("放行真实结构图的图元", () => {
  const result = sanitizeSvg(
    wrap('<path d="M10 10 L90 90" stroke="#000" fill="none"/><text x="5" y="5">Cl</text>'),
  );
  assert.ok(result.svg, "应该得到一棵树");
  assert.equal(result.svg?.querySelectorAll("path").length, 1);
  assert.equal(result.svg?.querySelectorAll("text").length, 1);
  assert.equal(result.svg?.querySelector("path")?.getAttribute("d"), "M10 10 L90 90");
});

test("删掉 script 元素", () => {
  const result = sanitizeSvg(wrap('<script>alert(1)</script><path d="M0 0"/>'));
  assert.equal(result.svg?.querySelectorAll("script").length, 0);
  assert.ok(result.removed > 0, "应该记下删了东西");
});

test("删掉事件处理属性", () => {
  const result = sanitizeSvg(
    wrap('<path d="M0 0" onload="alert(1)" onclick="alert(2)" onmouseover="alert(3)"/>'),
  );
  const path = result.svg?.querySelector("path");
  assert.equal(path?.hasAttribute("onload"), false);
  assert.equal(path?.hasAttribute("onclick"), false);
  assert.equal(path?.hasAttribute("onmouseover"), false);
  assert.equal(path?.getAttribute("d"), "M0 0", "正常属性要留着");
});

test("删掉 href 与 xlink:href", () => {
  // <a> 和 <use> 都不在白名单里，所以整个元素会被删掉；这里直接把 href 挂在
  // 放行的元素上，测的是属性层的过滤。
  //
  // xmlns:xlink 必须声明。少了它这段就不是合法 XML（前缀未绑定），解析器会
  // 整篇报错 —— 第一版测试正是这么写的，于是它量到的是"解析失败"而不是
  // "属性被过滤"。真实的 RDKit SVG 带这条声明。
  const result = sanitizeSvg(
    '<svg xmlns="http://www.w3.org/2000/svg" ' +
      'xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100">' +
      '<path d="M0 0" href="javascript:alert(1)" xlink:href="#x"/></svg>',
  );
  const path = result.svg?.querySelector("path");
  assert.ok(path, "合法 XML 应该解析得出来");
  assert.equal(path?.hasAttribute("href"), false);
  assert.equal(path?.hasAttribute("xlink:href"), false);
  assert.equal(path?.getAttribute("d"), "M0 0", "正常属性要留着");
});

test("非法 XML 整篇拒绝，不猜", () => {
  // 未绑定的命名空间前缀。宁可什么都不显示，也不要显示一棵猜出来的树。
  const result = sanitizeSvg(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      '<path xlink:href="#x" d="M0 0"/></svg>',
  );
  assert.equal(result.svg, null);
  assert.ok(result.reason, "要说明为什么");
});

test("删掉 <use> 与 <image>：都能取外部资源", () => {
  const result = sanitizeSvg(
    wrap('<use href="#a"/><image href="http://evil.test/x.png"/><path d="M0 0"/>'),
  );
  assert.equal(result.svg?.querySelectorAll("use, image").length, 0);
  assert.equal(result.svg?.querySelectorAll("path").length, 1);
});

test("style 里安全的声明搬成属性，其余丢掉", () => {
  // RDKit 把描边写在 style 里。整条丢掉的后果是所有化学键变成不可见的路径，
  // 图上只剩几个原子标签飘着 —— 这正是这条测试盯住的回归。
  const result = sanitizeSvg(
    wrap(
      '<path d="M0 0" style="fill:none;stroke:#FF0000;stroke-width:2px;' +
        'background-image:url(http://evil.test/p);position:fixed"/>',
    ),
  );
  const path = result.svg?.querySelector("path");
  assert.equal(path?.getAttribute("stroke"), "#FF0000", "描边要搬过来");
  assert.equal(path?.getAttribute("stroke-width"), "2px");
  assert.equal(path?.getAttribute("fill"), "none");
  assert.equal(path?.hasAttribute("style"), false, "style 本身必须删掉");
  assert.equal(path?.hasAttribute("background-image"), false);
  assert.equal(path?.hasAttribute("position"), false);
});

test("style 里的 url() 不放行", () => {
  const result = sanitizeSvg(
    wrap('<path d="M0 0" style="fill:url(http://evil.test/p)"/>'),
  );
  assert.equal(result.svg?.querySelector("path")?.hasAttribute("fill"), false);
});

test("属性值里的 url() 只放行 url(#id)", () => {
  const ok = sanitizeSvg(wrap('<path d="M0 0" fill="url(#grad)"/>'));
  assert.equal(ok.svg?.querySelector("path")?.getAttribute("fill"), "url(#grad)");

  const bad = sanitizeSvg(wrap('<path d="M0 0" fill="url(http://evil.test/p)"/>'));
  assert.equal(bad.svg?.querySelector("path")?.hasAttribute("fill"), false);
});

test("裁剪一律去掉：悬空的 clip-path 会把元素裁成空白", () => {
  // id 不放行，所以任何 clip-path 都只能是悬空引用，而悬空引用在 SVG 里
  // 等于"全部裁掉"。留着这条规则只可能让图消失。
  const result = sanitizeSvg(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
      '<defs><clipPath id="c"><rect width="10" height="10"/></clipPath></defs>' +
      '<path d="M0 0 L90 90" clip-path="url(#c)" stroke="#000"/></svg>',
  );
  const path = result.svg?.querySelector("path");
  assert.ok(path, "路径本身要留下");
  assert.equal(path?.hasAttribute("clip-path"), false, "裁剪引用必须去掉");
  assert.equal(path?.getAttribute("stroke"), "#000", "描边要留着");
  assert.equal(result.svg?.querySelectorAll("clipPath").length, 0);
});

test("去掉覆盖整个画面的背景矩形", () => {
  // RDKit 在最底层画一个白底。深色配色下那是一块白补丁。
  const result = sanitizeSvg(
    wrap('<rect width="100" height="100" fill="#FFFFFF"/><rect width="10" height="10"/>'),
  );
  assert.equal(result.svg?.querySelectorAll("rect").length, 1, "只删满幅的那个");
  assert.equal(result.svg?.querySelector("rect")?.getAttribute("width"), "10");
});

test("去掉写死的 width/height，保留 viewBox", () => {
  const result = sanitizeSvg(
    '<svg xmlns="http://www.w3.org/2000/svg" width="380" height="280" viewBox="0 0 380 280"><path d="M0 0"/></svg>',
  );
  assert.equal(result.svg?.hasAttribute("width"), false);
  assert.equal(result.svg?.hasAttribute("height"), false);
  assert.equal(result.svg?.getAttribute("viewBox"), "0 0 380 280");
});

test("空输入与坏输入返回理由，不抛异常", () => {
  assert.equal(sanitizeSvg("").svg, null);
  assert.ok(sanitizeSvg("").reason);
  assert.equal(sanitizeSvg("<p>这不是 SVG</p>").svg, null);
  assert.ok(sanitizeSvg("<not-closed").reason);
});

test("超大输入直接拒绝", () => {
  const huge = wrap('<path d="M0 0"/>') + " ".repeat(600_000);
  const result = sanitizeSvg(huge);
  assert.equal(result.svg, null);
  assert.match(result.reason ?? "", /太大/);
});

test("命名空间声明要留着，否则换个文档就不是 SVG 了", () => {
  const result = sanitizeSvg(wrap('<path d="M0 0"/>'));
  assert.equal(
    result.svg?.getAttribute("xmlns"),
    "http://www.w3.org/2000/svg",
  );
});
