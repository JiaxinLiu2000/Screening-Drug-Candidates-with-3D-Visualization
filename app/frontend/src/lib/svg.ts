/**
 * SVG 消毒。
 *
 * `/api/molecule` 返回一段 RDKit 画的 SVG 字符串。要把它显示出来，就必须当成
 * 标记解析 —— 这是整个前端唯一一个真正的 XSS 汇点，所以它单独一个文件，带
 * 一份说明和一套测试。
 *
 * **为什么不直接信后端。** 后端是自己人，但"自己人"不是安全边界：
 *   - SVG 里嵌着用户给的 SMILES（RDKit 会把它写进 `<title>`、`<desc>`、
 *     以及图例文字）。用户控制的字符串经过服务端再回到 DOM，是储存型 XSS
 *     最经典的形状。
 *   - `VITE_API_BASE` 可以在构建时指到任何地方；反代配错或缓存串台也会让
 *     这里收到别人的响应。
 *   - RDKit 是个大型 C++ 库，它的 SVG 作者不以"输出不可被当作脚本"为目标。
 * 一句"我们的后端不会这么干"保护不了任何人，而一个白名单可以。
 *
 * **为什么不用 DOMPurify。** 它是对的选择，但这里只需要放行十来种 SVG 图元
 * 和十来个属性，自己写的白名单是 80 行可以读完的代码，而 DOMPurify 是 45 KB
 * 的依赖加一个需要长期跟进的供应链面。白名单是"默认拒绝"，加一个元素要显式
 * 改这里；DOMPurify 是"默认允许 SVG"，更新一次就可能放宽一次。
 *
 * **为什么不用 `<img src="data:image/svg+xml,...">`。** 那样确实安全（data: URI
 * 里的 SVG 不能跑脚本，也不能发请求），但图就不能跟着配色走了 —— SVG 里的
 * `currentColor` 和 CSS 变量在 <img> 里拿不到外面的样式，深色配色下会是一张
 * 白底黑线的方块贴在深色页面上。内联 + 消毒换来的是"图属于这一页"。
 */

/** 放行的元素。RDKit 的 2D 结构图只会用到这些。 */
const ALLOWED_ELEMENTS: Record<string, true> = {
  svg: true,
  g: true,
  path: true,
  line: true,
  polyline: true,
  polygon: true,
  rect: true,
  circle: true,
  ellipse: true,
  text: true,
  tspan: true,
  defs: true,
  marker: true,
  title: true,
  desc: true,
};

/**
 * 放行的属性。
 *
 * 刻意没有的几个，每个都有原因：
 *   - `on*` 全系（onload / onclick / onmouseover…）—— 脚本入口。
 *   - `href` / `xlink:href` —— `<a>`、`<use>`、`<image>` 都能借它取外部资源，
 *     `javascript:` 在某些上下文里还能执行。结构图不需要任何外链。
 *   - `style` —— 可以塞 `background-image: url(...)` 外发请求，也可以用
 *     `position: fixed` 盖住整页做点击劫持。**但不能直接丢掉**：RDKit 把
 *     描边写在 `style` 里，整条丢掉的结果是所有化学键都变成不可见的路径，
 *     图上只剩几个原子标签飘着（实测过一次）。所以下面把它里面安全的那几个
 *     声明翻译成同名的表现属性，其余照样丢。
 *   - `class` / `id` —— 外来的 id 会和页面自己的选择器、以及 aria 引用撞车，
 *     外来的 class 会蹭到应用的样式。一个也不留。
 *   - `clip-path` / `clipPath` —— 跟着 id 一起走。裁剪必须靠 `url(#id)` 指向
 *     一个带 id 的元素，而 id 不放行；留着 `clip-path` 的结果是一个悬空引用，
 *     **而 SVG 里悬空的 clip-path 会把元素裁成空白** —— 这条规则只可能让图
 *     消失，不可能让图正确。实测 RDKit 的 2D 输出里 clipPath 出现 0 次。
 *   - `filter` / `mask` —— 都指向文档里的其它节点，等于一个受限的 href。
 */
const ALLOWED_ATTRS: Record<string, true> = {
  viewbox: true,
  width: true,
  height: true,
  x: true,
  y: true,
  x1: true,
  y1: true,
  x2: true,
  y2: true,
  cx: true,
  cy: true,
  r: true,
  rx: true,
  ry: true,
  d: true,
  points: true,
  transform: true,
  fill: true,
  "fill-opacity": true,
  "fill-rule": true,
  stroke: true,
  "stroke-width": true,
  "stroke-linecap": true,
  "stroke-linejoin": true,
  "stroke-dasharray": true,
  "stroke-opacity": true,
  opacity: true,
  "font-size": true,
  "font-family": true,
  "font-weight": true,
  "font-style": true,
  "text-anchor": true,
  "dominant-baseline": true,
  preserveaspectratio: true,
  "xml:space": true,
};

/** `url(#...)` 之外的 url() 都拒绝：那是往外发请求的口子。 */
const SAFE_URL_REF = /^url\(#[A-Za-z0-9_:.-]+\)$/;

/**
 * `style` 里允许翻译成表现属性的声明。
 *
 * 只有纯画图的那几个，而且值必须是颜色、数字或关键词 —— 任何含 `url(`、
 * `expression(`、`/*` 的值一律丢弃。翻译而不是保留 `style` 本身，是因为
 * 表现属性的优先级低于样式表，所以页面的 CSS 仍然能覆盖它（深色配色下
 * 重新上色就靠这一点）。
 */
const STYLE_TO_ATTR: Record<string, true> = {
  fill: true,
  "fill-opacity": true,
  "fill-rule": true,
  stroke: true,
  "stroke-width": true,
  "stroke-linecap": true,
  "stroke-linejoin": true,
  "stroke-dasharray": true,
  "stroke-opacity": true,
  opacity: true,
  "font-size": true,
  "font-family": true,
  "font-weight": true,
  "font-style": true,
  "text-anchor": true,
};

/** 颜色、数字、长度、以及逗号分隔的字体名。不含函数调用。 */
const SAFE_STYLE_VALUE = /^[#A-Za-z0-9 ,.%()-]*$/;

/**
 * 把 `style` 里安全的声明搬成表现属性，然后把 `style` 本身删掉。
 *
 * 返回丢弃了几条，调用方据此统计"洗掉了多少东西"。
 */
function liftStyle(node: Element): number {
  const raw = node.getAttribute("style");
  if (!raw) return 0;
  node.removeAttribute("style");
  let dropped = 0;
  for (const decl of raw.split(";")) {
    const colon = decl.indexOf(":");
    if (colon < 0) continue;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const value = decl.slice(colon + 1).trim();
    const safe =
      Object.hasOwn(STYLE_TO_ATTR, prop) &&
      SAFE_STYLE_VALUE.test(value) &&
      // `rgb(...)` 之类的函数放行，`url(...)` / `expression(...)` 不放行。
      !/\b(?!rgba?\b|hsla?\b)[a-z-]+\s*\(/i.test(value);
    if (safe) {
      // 已经有同名表现属性的话不覆盖：属性是作者显式写的，style 是兜底。
      if (!node.hasAttribute(prop)) node.setAttribute(prop, value);
    } else {
      dropped++;
    }
  }
  return dropped;
}

export interface SanitizeResult {
  /** 洗干净的 SVG，可以安全地进 DOM；拿不到合法 SVG 时为 null。 */
  svg: SVGSVGElement | null;
  /** 丢掉了几个节点/属性。非零就说明上游给了意料之外的东西，值得显示出来。 */
  removed: number;
  reason: string | null;
}

/**
 * 把一段 SVG 文本洗成一棵只含白名单元素与属性的树。
 *
 * 用 DOMParser 的 `image/svg+xml`，不用 `innerHTML`：
 *   - DOMParser 产出的文档是惰性的 —— 里面的 `<script>` 不会执行，外部资源
 *     也不会去取。`innerHTML` 则会在赋值的那一刻就触发 `<img onerror>`。
 *   - 它会报解析错误，我们因此能区分"坏数据"和"空数据"。
 */
export function sanitizeSvg(source: string): SanitizeResult {
  if (!source || typeof source !== "string") {
    return { svg: null, removed: 0, reason: "没有结构图" };
  }
  // 比任何真实结构图都大一个数量级。防的是一个撑爆 DOM 的响应把页面卡死。
  if (source.length > 512_000) {
    return { svg: null, removed: 0, reason: "结构图太大，已拒绝" };
  }

  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(source, "image/svg+xml");
  } catch {
    return { svg: null, removed: 0, reason: "结构图解析失败" };
  }
  if (doc.querySelector("parsererror")) {
    return { svg: null, removed: 0, reason: "结构图解析失败" };
  }

  const root = doc.documentElement;
  if (!root || root.localName.toLowerCase() !== "svg") {
    return { svg: null, removed: 0, reason: "结构图解析失败" };
  }

  let removed = 0;

  // 自下而上遍历：边走边删子节点会让 childNodes 变化，先收集再处理。
  const walk = (node: Element): void => {
    for (const child of Array.from(node.children)) walk(child);

    const name = node.localName.toLowerCase();
    if (!Object.hasOwn(ALLOWED_ELEMENTS, name)) {
      node.remove();
      removed++;
      return;
    }

    // 先把 style 里能救的搬成属性，再按白名单过一遍所有属性。顺序要紧：
    // 反过来的话搬出来的属性没有经过白名单检查。
    removed += liftStyle(node);

    for (const attr of Array.from(node.attributes)) {
      const attrName = attr.name.toLowerCase();
      const value = attr.value;
      const ok =
        Object.hasOwn(ALLOWED_ATTRS, attrName) &&
        // 属性名过了，值还要过：fill 之类可以写成 url(...) 去取外部资源。
        (!value.toLowerCase().includes("url(") || SAFE_URL_REF.test(value.trim()));
      if (!ok) {
        node.removeAttribute(attr.name);
        removed++;
      }
    }
  };
  // 根节点自己也要洗，但不能被 remove()。
  for (const child of Array.from(root.children)) walk(child);
  removed += liftStyle(root);
  for (const attr of Array.from(root.attributes)) {
    const attrName = attr.name.toLowerCase();
    // 命名空间声明留着，否则这棵树换个文档就不再是 SVG。
    if (attrName === "xmlns" || attrName.startsWith("xmlns:")) continue;
    if (!Object.hasOwn(ALLOWED_ATTRS, attrName)) {
      root.removeAttribute(attr.name);
      removed++;
    }
  }

  // RDKit 在最底层画一个白色背景矩形。它在深色配色下是一块白补丁，所以去掉，
  // 让卡片自己的底色透上来。判据是"覆盖整个 viewBox 的矩形"，不是"白色的
  // 矩形" —— 分子里本来就可能有白色的小方块（比如图例），按颜色判会误伤。
  const viewBox = (root.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  if (viewBox.length === 4) {
    const [, , vw, vh] = viewBox;
    for (const rect of Array.from(root.querySelectorAll("rect"))) {
      const w = Number(rect.getAttribute("width"));
      const h = Number(rect.getAttribute("height"));
      if (w >= vw * 0.98 && h >= vh * 0.98) {
        rect.remove();
        removed++;
      }
    }
  }

  // 尺寸由容器决定：RDKit 写死的 width/height 会让图不跟着面板缩放。
  // viewBox 留着，它才是比例。
  root.removeAttribute("width");
  root.removeAttribute("height");
  if (!root.getAttribute("viewBox")) {
    // 没有 viewBox 又没有尺寸的 SVG 会渲染成 300×150 的默认框。
    root.setAttribute("viewBox", "0 0 300 300");
  }
  root.setAttribute("preserveAspectRatio", "xMidYMid meet");
  // 结构图是插图，旁边的 figcaption 已经说了它是什么。
  root.setAttribute("aria-hidden", "true");
  root.setAttribute("focusable", "false");

  // `importNode` 的返回类型跟着入参走，而 `documentElement` 的静态类型是
  // HTMLElement（DOM 类型不区分文档种类）。上面已经断言过 localName === "svg"，
  // 所以这里是编译器不知道、运行期已验证的事实。
  const imported = document.importNode(root, true) as unknown as SVGSVGElement;
  return { svg: imported, removed, reason: null };
}
