/* 画廊：概览 / 查看 / 配色。状态全在 URL hash：
 *   #overview?p=silica
 *   #view?d=tlc&pg=results&p=silica&w=1440&cmp=0
 *   #palettes?p=silica
 */
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") n.className = v;
      else if (k === "html") n.innerHTML = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (v === true) n.setAttribute(k, "");
      else if (v !== false && v != null) n.setAttribute(k, v);
    }
    for (const k of kids.flat()) if (k != null) n.append(k.nodeType ? k : document.createTextNode(k));
    return n;
  };
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- 数据 ---------- */
  const PALETTES = [
    { id: "silica", dark: false, world: "TLC 板在日光下：冷的硅胶白、铅笔灰、靛蓝点样墨" },
    { id: "ward", dark: false, world: "医院化验报告单：纸白、石板蓝表头带" },
    { id: "label", dark: false, world: "营养成分表：纯白、纯黑发丝线，一个与语义无关的梅红点缀" },
    { id: "sky", dark: false, world: "天气预报应用：淡天空底、钴蓝" },
    { id: "chalk", dark: false, world: "教室挂图：石板灰、墨绿（不是米黄）" },
    { id: "uv254", dark: true, world: "254 nm 紫外灯：紫黑底、荧光黄绿" },
    { id: "nightshift", dark: true, world: "夜班：石墨中性灰、青色" },
  ];
  const PAL_IDS = PALETTES.map((p) => p.id);
  const DIRS = [
    { id: "tlc", name: "层析板", kicker: "抽到的方向", native: "silica", dark: "uv254",
      world: "TLC 层析板：53 个分子是板上 53 条纵道，斑点高度就是结合力。",
      move: "「板」：斑点按锚定轴落点，不可信的变成虚线空圈，拖一条随差距变长的拖尾；板在投入页是空的，跑的时候「展开」。",
      type: "Barlow Semi Condensed + Noto Sans SC，SMILES 用 Spline Sans Mono",
      flow: "结果：判语、门限、板、表；单体：≥1280 并列栏，768–1279 抽屉，手机底部抽屉带上一个/下一个。",
      risk: "手机上板很密，要横向滚；拖尾在多个分子同高时会重叠；不可信行的数字仍可读，只有 12 项真正被遮住。" },
    { id: "labreport", name: "化验单", kicker: "我们最看好", native: "ward", dark: "nightshift",
      world: "医院化验报告单：抬头栏、「适用域核验」章、备注脚注。",
      move: "每个结合力旁边画参考区间 11.2–11.9 的小范围条加 ↑/↓/— 标记；不可信的行不出结果，只给「未出报告 ※」虚线框，点开才看原值。",
      type: "Source Sans 3 + Noto Sans SC；标题用 Noto Serif SC（仅「分子筛选报告」「送检单」）",
      flow: "结果：报告抬头、判语、已出报告 / 未出报告 / 对照三组；单体叫「单项报告」，≥1280 并列，768–1279 盖住右半，手机整屏。",
      risk: "手机上可信行是卡片，一屏只见 3 行；2560 两侧有空带；单体里同一句原因会出现两次。" },
    { id: "nutrition", name: "营养成分表", kicker: null, native: "label", dark: "nightshift",
      world: "食品包装背面的营养成分表：8 / 4 / 1 px 三种粗线，两个字重。",
      move: "每个分子一张「标签」，可信度一行最先；某一侧不过，只遮那一侧的数字（毒不过遮风险，合不过遮结合力）。",
      type: "Libre Franklin 400/800 + Noto Sans SC",
      flow: "结果：标签墙（可切列表），分组两边都可信 / 至少一侧不可信 / 对照；单体：居中的聚焦层，左标签右 2D/3D/口袋，手机底部抽屉。",
      risk: "可信组只有 3 张，宽屏首行偏空；手机工具栏占约 300px；深色下 2D 结构图用滤镜反色，原子颜色会偏。" },
    { id: "forecast", name: "天气预报", kicker: null, native: "sky", dark: "nightshift",
      world: "手机天气应用：每个分子是一个「预报日」。",
      move: "结合力是锚定轴上的范围条，风险是百分比；不可信的行变成「无预报覆盖」，斜线条加虚线「域外」框，点一下才露出幽灵点和数值。",
      type: "Figtree + Noto Sans SC",
      flow: "结果：≥1180 左侧固定「今日」卡与控制，右边分组列表；单体：≥768 居中卡片，手机底部抽屉可拖拽。",
      risk: "47 行斜线很吵；遮盖按行而非按侧；证据链接路径是猜的；提交页在高屏上偏短。" },
    { id: "periodic", name: "元素周期表", kicker: null, native: "chalk", dark: "uv254",
      world: "教室里的元素周期表：每个分子一格。",
      move: "行是 5 档结合力、列是 10 档最高风险，不可信的像 f 区那样拆到表下；门限一变，格子带动画飞过去。",
      type: "Manrope + Noto Sans SC",
      flow: "结果：判语、图例加门限格、格阵、放不准的、对照；单体：1000–1599 底部栏，700–999 抽屉，≥1600 常开右栏，手机整屏。",
      risk: "默认只有 3 格在表里，显得稀；低门限时一格叠很多；底部栏要内部滚动；格内字小。" },
    { id: "canon", name: "行业标准", kicker: "稳妥的参照", native: "nightshift", dark: "nightshift", light: "silica",
      world: "现代科学数据应用的通行做法：侧栏、发丝线面板、密排表。",
      move: "「毒 · 合」双格药丸：过的填色，不过的虚线空框，悬停展开成「毒性侧 0.28 < 0.40」；另有命令面板 Ctrl+K。",
      type: "Geist + Geist Mono，中文回落系统字体",
      flow: "结果：判语、四项数字、表（列随宽度增减）；单体：抽屉分概览 / 结构 / 12 项毒性 / 口袋，≥1280 可拖宽，手机底部抽屉。",
      risk: "1440 下开着抽屉时表只有约 620px；药丸展开时盖住下一列；Geist 离线会回落。" },
  ];
  const PAGES = [
    { id: "submit", zh: "投入", hash: "#submit" },
    { id: "results", zh: "结果", hash: "#results" },
    { id: "molecule", zh: "单体", hash: "#molecule/12" },
  ];
  const WIDTHS = [
    { w: 390, h: 844 }, { w: 768, h: 1024 }, { w: 1024, h: 768 }, { w: 1440, h: 900 }, { w: 2560, h: 1080 },
  ];
  const LOSERS = [
    ["Ikeda 数据墙", "数字一律等宽对齐"],
    ["Emigre 位图字", "没有保留"],
    ["Factory 唱片编号", "选中行的线加粗一倍"],
    ["航班时刻表玻片", "表里只用字重、不用字号分级"],
    ["磁带 J 卡", "没有保留"],
    ["竖屏信息流", "手机上单体一屏一个、上下滑换"],
  ];

  /* ---------- 状态 ---------- */
  const S = { tab: "overview", d: "tlc", pg: "results", p: "silica", w: 1440, cmp: false };
  const exists = {}; // id -> true/false/undefined

  function parseHash() {
    const h = location.hash.slice(1);
    const [tab, qs] = h.split("?");
    const q = new URLSearchParams(qs || "");
    S.tab = ["overview", "view", "palettes"].includes(tab) ? tab : "overview";
    if (DIRS.some((d) => d.id === q.get("d"))) S.d = q.get("d");
    if (PAGES.some((x) => x.id === q.get("pg"))) S.pg = q.get("pg");
    if (PAL_IDS.includes(q.get("p"))) S.p = q.get("p");
    if (WIDTHS.some((x) => x.w === +q.get("w"))) S.w = +q.get("w");
    S.cmp = q.get("cmp") === "1";
  }
  function writeHash() {
    const q = new URLSearchParams({ p: S.p });
    if (S.tab === "view") { q.set("d", S.d); q.set("pg", S.pg); q.set("w", S.w); q.set("cmp", S.cmp ? 1 : 0); }
    history.replaceState(null, "", `#${S.tab}?${q}`);
  }
  function set(patch, { rerender = true } = {}) {
    Object.assign(S, patch);
    writeHash();
    if (rerender) render();
  }

  /* ---------- 小工具 ---------- */
  let toastT;
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("on");
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 1800);
  }
  const ICON = {
    ok: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.3 2.5 2.5 4.5-5"/></svg>',
    no: '<svg viewBox="0 0 24 24"><path d="M12 4 21 19H3Z"/><path d="M12 10v4M12 16.8v.1"/></svg>',
    pass: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    fail: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    ext: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4 10 14M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  };
  const dirUrl = (id, p, pg) => `directions/${id}/index.html?palette=${p}${PAGES.find((x) => x.id === pg).hash}`;

  function seg(name, items, value, onchange, label) {
    const g = el("div", { class: "segs", role: "radiogroup", "aria-label": label });
    for (const it of items) {
      const inp = el("input", { type: "radio", name, value: it.value, checked: String(it.value) === String(value) });
      inp.addEventListener("change", () => onchange(it.value));
      g.append(el("label", { class: "seg" + (it.none ? " none" : "") }, inp, el("span", {}, it.label)));
    }
    return g;
  }

  /* ---------- 顶栏 ---------- */
  function renderChrome() {
    document.documentElement.dataset.palette = S.p;
    for (const b of document.querySelectorAll(".tabs button")) {
      const on = b.dataset.tab === S.tab;
      b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1;
    }
    $("#main").setAttribute("aria-labelledby", `tab-${S.tab}`);
    const box = $("#palette-chips");
    if (!box.children.length) {
      for (const p of PALETTES) {
        const inp = el("input", { type: "radio", name: "pal", value: p.id });
        inp.addEventListener("change", () => set({ p: p.id }));
        const dots = el("span", { class: "dots", "data-palette": p.id, "aria-hidden": "true" },
          ...["--bg", "--surface", "--accent", "--warn"].map((v) => el("i", { style: `background:var(${v})` })));
        box.append(el("label", { class: "chip", title: p.world }, inp, el("span", {}, dots, p.id)));
      }
    }
    for (const inp of box.querySelectorAll("input")) inp.checked = inp.value === S.p;
  }
  document.querySelector(".tabs").addEventListener("keydown", (e) => {
    const order = ["overview", "view", "palettes"];
    const i = order.indexOf(S.tab);
    const n = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : null;
    if (n == null) return;
    e.preventDefault();
    set({ tab: order[(n + 3) % 3] });
    $(`#tab-${S.tab}`).focus();
  });
  for (const b of document.querySelectorAll(".tabs button")) b.addEventListener("click", () => set({ tab: b.dataset.tab }));
  $("#copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(location.href); toast("链接已复制"); } catch { toast("复制失败，请手动复制地址栏"); }
  });

  /* ---------- 缩放装置 + 串行载入（每个 iframe 要拉 2.4 MB 的 data.js） ---------- */
  const scalers = new Set();
  const ro = new ResizeObserver(() => scalers.forEach((f) => f()));
  const Q = { items: [], busy: false, gen: 0, total: 0, done: 0 };
  function clearScalers() { scalers.clear(); ro.disconnect(); Q.gen++; Q.items = []; Q.busy = false; Q.total = 0; Q.done = 0; }
  function track(node, fn) { scalers.add(fn); ro.observe(node); fn(); }
  function pump() {
    if (Q.busy) return;
    const it = Q.items.shift();
    if (!it) return;
    Q.busy = true;
    const gen = Q.gen;
    let finished = false;
    const finish = () => {
      if (finished || gen !== Q.gen) return;
      finished = true; Q.busy = false; Q.done++; pump();
    };
    it.dev.dataset.msg = `载入中 ${Q.done + 1} / ${Q.total}`;
    it.iframe.addEventListener("load", finish, { once: true });
    setTimeout(finish, 20000);
    it.iframe.src = it.url;
  }
  function queueLoad(iframe, dev, url) {
    Q.total++;
    dev.dataset.msg = "排队中";
    Q.items.push({ iframe, dev, url });
    setTimeout(pump, 0);
  }

  function device(id, p, pg, W, H, queued) {
    const iframe = el("iframe", { class: "frame", title: `${id} ${pg}`, width: W, height: H, tabindex: "-1" });
    iframe.style.width = W + "px"; iframe.style.height = H + "px";
    const dev = el("div", { class: "dev loading", "data-msg": "载入中" }, iframe);
    iframe.addEventListener("load", () => dev.classList.remove("loading"));
    const url = dirUrl(id, p, pg);
    if (queued) queueLoad(iframe, dev, url); else iframe.src = url;
    const apply = (s) => { iframe.style.transform = `scale(${s})`; dev.style.width = W * s + "px"; dev.style.height = H * s + "px"; };
    return { dev, apply, iframe };
  }

  /* ---------- 概览 ---------- */
  function renderOverview(root) {
    root.append(
      el("div", { class: "view-head" },
        el("h2", {}, "六个界面方向"),
        el("p", {}, "同一套数据与交互流程（docs/frontend/UX_FLOW.md），六种外观；配色可与任一方向自由组合。先看卡片，再进「查看」按宽度和配色挑，顶栏随时换配色。")),
    );
    const cards = el("div", { class: "cards" });
    DIRS.forEach((d, n) => {
      const ok = exists[d.id] !== false;
      const shot = el("div", { class: "card-shot" + (ok ? "" : " later") });
      if (ok) {
        const dv = device(d.id, S.p, "results", 1440, 900, true);
        dv.iframe.style.pointerEvents = "none";
        dv.dev.style.cssText += ";position:absolute;inset:auto;left:0;top:0;border-radius:0;box-shadow:none";
        shot.append(dv.dev);
        track(shot, () => dv.apply(shot.clientWidth / 1440 || 0.2));
        shot.append(el("button", { class: "shot-link", type: "button", "aria-label": `查看 ${d.name}`, onclick: () => set({ tab: "view", d: d.id, cmp: false }) }));
      } else {
        shot.append(el("div", { class: "empty" }, el("b", {}, "还在做"), el("span", {}, "这个方向还没有可看的页面")));
      }
      const nat = d.light ? `${d.native}（深）· 浅色版 ${d.light}` : `${d.native}（浅）· 深色版 ${d.dark}`;
      cards.append(el("article", { class: "card", style: `--n:${n}` },
        shot,
        el("div", { class: "card-body" },
          d.kicker ? el("div", { class: "kicker" }, d.kicker) : null,
          el("h3", {}, d.name, el("small", { class: "mono" }, d.id)),
          el("dl", { class: "facts" },
            el("dt", {}, "世界"), el("dd", {}, d.world),
            el("dt", {}, "招牌"), el("dd", {}, d.move),
            el("dt", {}, "页面"), el("dd", {}, d.flow),
            el("dt", {}, "字体"), el("dd", {}, d.type),
            el("dt", {}, "原配色"), el("dd", {}, nat),
            el("dt", {}, "风险"), el("dd", { class: "risk" }, d.risk)),
          el("div", { class: "card-actions" },
            el("button", { class: "btn btn-primary", type: "button", disabled: !ok, onclick: () => set({ tab: "view", d: d.id, cmp: false }) }, "查看"),
            el("button", { class: "btn", type: "button", disabled: !ok, onclick: () => set({ tab: "view", d: d.id, cmp: false, p: d.native }) }, "用原配色看")))));
    });
    root.append(cards,
      el("section", { class: "losers", "aria-label": "淘汰的挑战者" },
        el("h3", {}, "淘汰的挑战者"),
        el("ul", {}, ...LOSERS.map(([n, keep]) => el("li", {}, el("b", {}, n), "　落选：外行看不懂、不像工具。保留：", keep)))));
  }

  /* ---------- 查看 ---------- */
  function renderView(root) {
    const bar = el("div", { class: "bar" });
    const grp = (lbl, node) => el("div", { class: "group" }, el("span", { class: "lbl" }, lbl), node);
    bar.append(
      grp("方向", seg("d", DIRS.map((d) => ({ value: d.id, label: d.name, none: exists[d.id] === false })), S.d, (v) => set({ d: v }), "方向")),
      grp("页面", seg("pg", PAGES.map((x) => ({ value: x.id, label: x.zh })), S.pg, (v) => set({ pg: v }), "页面")),
      grp("宽度", seg("w", WIDTHS.map((x) => ({ value: x.w, label: String(x.w) })), S.w, (v) => set({ w: +v }), "宽度")),
      grp("模式", seg("cmp", [{ value: 0, label: "单个" }, { value: 1, label: "并排" }], S.cmp ? 1 : 0, (v) => set({ cmp: +v === 1 }), "模式")));
    root.append(bar);
    const size = WIDTHS.find((x) => x.w === S.w);

    if (!S.cmp) {
      const d = DIRS.find((x) => x.id === S.d);
      const stage = el("div", { class: "stage" });
      root.append(stage);
      const fitH = () => { stage.style.height = Math.max(360, innerHeight - stage.getBoundingClientRect().top - 52) + "px"; };
      if (exists[d.id] === false) {
        stage.append(el("div", { class: "empty" }, el("b", {}, "还在做"), el("span", {}, `${d.name} 还没有可看的页面`)));
        fitH();
      } else {
        const dv = device(d.id, S.p, S.pg, size.w, size.h, false);
        stage.append(dv.dev);
        const fit = () => {
          fitH();
          const s = Math.min(1, (stage.clientWidth - 32) / size.w, (stage.clientHeight - 32) / size.h);
          dv.apply(Math.max(s, 0.05));
          pct.textContent = `缩放 ${Math.round(Math.max(s, 0.05) * 100)}%`;
        };
        var pct = el("span", {});
        track(stage, fit);
        addEventListener("resize", fit, { once: true });
        root.append(el("div", { class: "meta" },
          el("span", { class: "mono" }, `${size.w} × ${size.h}`), pct,
          el("span", {}, `${d.name} · ${PAGES.find((x) => x.id === S.pg).zh} · ${S.p}`),
          el("a", { href: dirUrl(d.id, S.p, S.pg), target: "_blank", rel: "noopener", html: `在新窗口打开${ICON.ext}` })));
      }
    } else {
      const grid = el("div", { class: "grid6" });
      root.append(grid);
      for (const d of DIRS) {
        const ok = exists[d.id] !== false;
        const box = el("div", { class: "cell-box" });
        const cell = el("div", { class: "cell" },
          el("div", { class: "cell-h" },
            el("button", { type: "button", onclick: () => set({ d: d.id, cmp: false }), title: "单个查看" }, d.name),
            el("span", { class: "state" }, ok ? "" : "还在做")),
          box);
        if (ok) {
          const dv = device(d.id, S.p, S.pg, size.w, size.h, true);
          box.append(dv.dev);
          track(box, () => dv.apply(Math.min(1, (box.clientWidth - 24) / size.w, 760 / size.h)));
        } else box.append(el("div", { class: "empty" }, el("b", {}, "还在做")));
        grid.append(cell);
      }
      root.append(el("div", { class: "meta" }, el("span", { class: "mono" }, `${size.w} × ${size.h}`),
        el("span", {}, `${PAGES.find((x) => x.id === S.pg).zh} · ${S.p}`)));
    }
  }

  /* ---------- 配色：对比度 ---------- */
  const probe = el("span", { style: "position:absolute;visibility:hidden;pointer-events:none" });
  function resolve(host, varName) {
    probe.style.color = `var(${varName})`;
    host.append(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    const n = c.match(/[\d.]+/g).map(Number);
    return { r: n[0], g: n[1], b: n[2], a: n[3] ?? 1, css: c };
  }
  const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const hue = (c) => {
    const r = c.r / 255, g = c.g / 255, b = c.b / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (!d) return 0;
    const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  const hex = (c) => "#" + [c.r, c.g, c.b].map((x) => Math.round(x).toString(16).padStart(2, "0")).join("");
  const hueGap = (a, b) => { const d = Math.abs(hue(a) - hue(b)) % 360; return Math.min(d, 360 - d); };

  function evaluate(host) {
    const g = (v) => resolve(host, v);
    const bg = g("--bg"), su = g("--surface");
    const ws = over(g("--warn-soft"), su);
    const T = (label, fg, bgc, min, note) => ({ label, fg, bg: bgc, min, r: ratio(fg, bgc), note });
    const rules = [
      T("主文字 / 页面底", g("--ink"), bg, 4.5), T("主文字 / 面", g("--ink"), su, 4.5),
      T("次要文字 / 页面底", g("--ink-2"), bg, 4.5), T("次要文字 / 面", g("--ink-2"), su, 4.5),
      T("弱文字 / 页面底", g("--ink-3"), bg, 4.5), T("弱文字 / 面", g("--ink-3"), su, 4.5), T("弱文字 / 凹面", g("--ink-3"), g("--sunk"), 4.5),
      T("强调色文字 / 面", g("--accent-ink"), su, 4.5), T("按钮字 / 强调色", g("--on-accent"), g("--accent"), 4.5),
      T("警示文字 / 警示底", g("--warn-ink"), ws, 4.5),
    ];
    const acc = g("--accent"), wr = g("--warn"), dg = g("--danger"), ok = g("--ok");
    const pairs = [["强调", acc], ["警示", wr], ["错误", dg], ["正常", ok]];
    let minGap = 360, who = "";
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
      const d = hueGap(pairs[i][1], pairs[j][1]);
      if (d < minGap) { minGap = d; who = `${pairs[i][0]}·${pairs[j][0]}`; }
    }
    rules.push({ label: "强调/警示/错误/正常 色相两两 ≥ 25°", fg: null, bg: null, min: 25, r: minGap, gap: true, who });
    return { rules, bg, su };
  }

  /* ---------- 配色页 ---------- */
  function renderPalettes(root) {
    root.append(el("div", { class: "view-head" },
      el("h2", {}, "七套配色"),
      el("p", {}, "五浅两深。比值由浏览器解析后的 CSS 值实时计算；半透明色先叠在底上再算。")));
    const specs = el("div", { class: "specs" });
    const results = [];
    PALETTES.forEach((p) => {
      const host = el("section", { class: "spec", "data-palette": p.id, id: `spec-${p.id}`, "aria-label": p.id });
      specs.append(host);
    });
    root.append(el("div", { class: "matrix", id: "matrix" }), specs);
    PALETTES.forEach((p) => {
      const host = $(`#spec-${p.id}`, root);
      const ev = evaluate(host);
      results.push({ p, ev });
      buildSpec(host, p, ev);
    });
    // 汇总
    const cols = results[0].ev.rules;
    const tb = el("table", {},
      el("thead", {}, el("tr", {}, el("th", {}, "配色"), ...cols.map((r) => el("th", {}, r.label.replace("强调/警示/错误/正常 色相两两 ≥ 25°", "语义色相区分").replace(" / ", "\u00a0/\u00a0"))), el("th", {}, "合计"))),
      el("tbody", {}, ...results.map(({ p, ev }) => {
        const pass = ev.rules.filter((r) => r.r >= r.min).length;
        return el("tr", {},
          el("td", {}, el("a", { href: `#spec-${p.id}`, onclick: (e) => { e.preventDefault(); $(`#spec-${p.id}`).scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" }); } }, p.id)),
          ...ev.rules.map((r) => el("td", { html: r.r >= r.min ? `<span class="ok-m">${ICON.pass}</span>` : `<span class="bad-m">${ICON.fail}</span>`, title: `${r.r.toFixed(2)}` })),
          el("td", {}, `${pass}/${ev.rules.length}`));
      })));
    $("#matrix", root).append(tb);
  }

  function buildSpec(host, p, ev) {
    const P_ = window.P;
    const rows = P_ ? P_.ranked("bind") : [];
    const good = rows.find((r) => r.trusted);
    const bad = rows.filter((r) => !r.trusted && r.segment !== "control" && !r.error);
    const sw = (v, label) => { const c = resolve(host, v); return el("div", { class: "sw" }, el("i", { style: `background:var(${v})` }), el("span", {}, el("b", {}, label), c.a < 1 ? `${hex(c)} · ${Math.round(c.a * 100)}%` : hex(c))); };
    const verdict = (ok, txt) => el("span", { class: "verd " + (ok ? "ok" : "no"), html: `${ok ? ICON.ok : ICON.no}<span>${txt}</span>` });
    const row = (r, mode) => {
      if (!r) return null;
      const tox = r.tox ? r.tox.sim.toFixed(2) : "—", aff = r.aff ? r.aff.sim.toFixed(2) : "—";
      const toxOk = !r.tox || r.tox.ok, affOk = !r.aff || r.aff.ok;
      const veil = mode === "veil";
      return el("div", { class: "rw" + (r.trusted ? "" : " bad") },
        el("span", { class: "id mono" }, String(r.i)),
        el("span", { class: "nm" }, r.id, el("small", {}, veil ? "毒性分数在域外，被遮住" : r.trusted ? "两边都可信" : P_.why(r))),
        veil ? el("span", { class: "veil", html: "域外" }) : verdict(toxOk, `毒性 ${tox}`),
        verdict(affOk, `亲和 ${aff}`));
    };
    const stateBtn = (cls, label, attrs = {}) => el("button", { class: `btn ${cls}`, type: "button", tabindex: "-1", ...attrs }, label);
    host.append(
      el("div", { class: "spec-h" },
        el("h3", {}, p.id, el("span", { class: "tag" }, p.dark ? "深色" : "浅色")),
        el("p", { class: "world" }, p.world)),
      el("div", { class: "sp-sec" }, el("h4", {}, "底与面"),
        el("div", { class: "sw-row" }, sw("--bg", "bg"), sw("--surface", "surface"), sw("--surface-2", "surface-2"), sw("--sunk", "sunk"), sw("--line-strong", "line-strong"))),
      el("div", { class: "sp-sec" }, el("h4", {}, "文字"),
        el("div", { class: "panel" },
          el("span", { class: "t1" }, "主文字　这个分子两边都可信"),
          el("span", { class: "t2" }, "次要文字　毒性侧 0.28 低于 0.40"),
          el("span", { class: "t3" }, "弱文字　轴标签、单位"),
          el("span", { class: "ta" }, "强调色文字　怎么测出来的 →"))),
      el("div", { class: "sp-sec" }, el("h4", {}, "强调与语义"),
        el("div", { class: "sem" },
          el("div", { class: "acc" }, el("i", { style: "background:var(--accent)" }), el("b", {}, "accent"), "要紧的那一个"),
          el("div", { class: "wrn" }, el("i", { style: "background:var(--warn)" }), el("b", {}, "warn"), "不可信、域外"),
          el("div", { class: "dng" }, el("i", { style: "background:var(--danger)" }), el("b", {}, "danger"), "后端错误"),
          el("div", { class: "okk" }, el("i", { style: "background:var(--ok)" }), el("b", {}, "ok"), "域内、成功"))),
      el("div", { class: "sp-sec" }, el("h4", {}, "图表系列"),
        el("div", { class: "series", "aria-hidden": "true" }, ...[56, 38, 26, 16].map((h, i) => el("i", { style: `height:${h}px;background:var(--chart-${i + 1})` })))),
      P_ ? el("div", { class: "sp-sec" }, el("h4", {}, "样例行：可信、不可信、被遮住"),
        el("div", { class: "rows" }, row(good), row(bad[0]), row(bad[1] || bad[0], "veil"))) : null,
      el("div", { class: "sp-sec" }, el("h4", {}, "按钮状态"),
        el("div", { class: "btns" },
          stateBtn("btn-primary", "默认"), stateBtn("btn-primary is-hover", "悬停"), stateBtn("btn-primary is-press", "按下"),
          stateBtn("btn-primary is-focus", "焦点"), stateBtn("btn-primary", "禁用", { disabled: true }),
          stateBtn("", "次要"), stateBtn("is-hover", "次要悬停"), stateBtn("", "次要禁用", { disabled: true }))),
      el("div", { class: "sp-sec" }, el("h4", {}, "对比度"),
        el("div", { class: "rt" }, el("table", {},
          el("thead", {}, el("tr", {}, el("th", {}, "规则"), el("th", {}, "前景"), el("th", {}, "背景"), el("th", { class: "num" }, "比值"), el("th", { class: "num" }, "要求"), el("th", {}, "结果"))),
          el("tbody", {}, ...ev.rules.map((r) => {
            const pass = r.r >= r.min;
            const chipc = (c) => el("span", {}, el("span", { class: "cp", style: `background:${hex(c)}` }), hex(c));
            return el("tr", {},
              el("td", {}, r.label),
              el("td", { class: "mono" }, r.gap ? `最近：${r.who}` : chipc(r.fg)),
              el("td", { class: "mono" }, r.gap ? "" : chipc(r.bg)),
              el("td", { class: "num mono" }, r.gap ? `${r.r.toFixed(0)}°` : `${r.r.toFixed(2)}:1`),
              el("td", { class: "num mono" }, r.gap ? `≥ ${r.min}°` : `≥ ${r.min}:1`),
              el("td", { html: `<span class="mk ${pass ? "p" : "f"}">${pass ? ICON.pass + "PASS" : ICON.fail + "FAIL"}</span>` }));
          }))))));
  }

  /* ---------- 渲染 ---------- */
  // 只有「配色」页的样例行要真实数据；2.4 MB 的 data.js 不挡查看/概览的 iframe。
  let protoLoad;
  function loadProto() {
    protoLoad ||= new Promise((ok, no) => {
      const add = (src) => new Promise((res, rej) => { const s = el("script", { src }); s.onload = res; s.onerror = rej; document.head.append(s); });
      add("shared/data.js").then(() => add("shared/proto.js")).then(ok, no);
    });
    return protoLoad;
  }
  let token = 0;
  function render() {
    clearScalers();
    renderChrome();
    const root = $("#main");
    root.replaceChildren();
    const v = el("div", { class: "view" });
    root.append(v);
    const mine = ++token;
    if (S.tab === "palettes") {
      v.append(el("div", { class: "empty" }, el("b", {}, "载入中")));
      loadProto().then(() => { if (mine === token) { v.replaceChildren(); renderPalettes(v); } });
    } else ({ overview: renderOverview, view: renderView })[S.tab](v);
    document.title = `星轨 · 界面方向 · ${{ overview: "概览", view: "查看", palettes: "配色" }[S.tab]}`;
  }

  parseHash();
  addEventListener("hashchange", () => { parseHash(); render(); });
  render();
})();
