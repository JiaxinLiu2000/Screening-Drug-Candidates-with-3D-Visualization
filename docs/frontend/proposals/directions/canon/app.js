/*
 * canon 行业标准：侧栏 + 数据表 + 右侧单体栏。原生 JS，无框架。
 * 数字全部来自 window.P（shared/proto.js），这里只管长相与交互。
 */
(() => {
  "use strict";
  const D = P.D, EGFR = P.target, store = P.store;
  const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";
  const N_BATCH = D.screen.rows.length;
  const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);

  /* ------------------------------------------------------------ 小工具 */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const reduced = () => P.reduced();
  const f2 = (v) => P.fmt(v, 2);
  const signed = (v) => (v == null ? "—" : (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(2));

  const ICONS = {
    work: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    evidence: '<path d="M5 20V11M12 20V4M19 20v-6"/>',
    history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    sources: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
    guide: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    chev: '<path d="m6 9 6 6 6-6"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    up: '<path d="m6 15 6-6 6 6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    sortdown: '<path d="M12 5v14m0 0-5-5m5 5 5-5"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
    download: '<path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
    alert: '<path d="M12 4 3 20h18z"/><path d="M12 10v4M12 17.5v.01"/>',
    minus: '<path d="M6 12h12"/>',
    plus: '<path d="M12 6v12M6 12h12"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    mol: '<circle cx="7" cy="8" r="2.5"/><circle cx="17" cy="8" r="2.5"/><circle cx="12" cy="17" r="2.5"/><path d="M9.3 9.2 10.8 15M14.7 9.2 13.2 15M9.5 8h5"/>',
    prot: '<path d="M4 15c3-9 5 3 8-4s5 3 8-4"/><circle cx="4" cy="15" r="1.2"/><circle cx="20" cy="7" r="1.2"/>',
    keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M7 14h10"/>',
    plusmol: '<path d="M12 5v14M5 12h14"/>',
    orbit: '<ellipse cx="12" cy="12" rx="10" ry="4.5" transform="rotate(-28 12 12)"/><circle cx="12" cy="12" r="2.4"/>',
  };
  const ic = (n, cls = "") => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

  /* ------------------------------------------------------------ 状态 */
  const S = {
    ran: false, running: false, sort: "bind", flip: false, only: false, reveal: false,
    cur: null, dismissed: false, tab: "overview", seg: "2d", hi: true,
    protein: EGFR, unveil: new Set(), dock: new Map(), enter: false, page: "submit",
  };
  let ordered = [], groups = [[], [], []], byId = new Map(), tally = P.tally();

  function compute() {
    const list = P.rows();
    byId = new Map(list.map((r) => [r.i, r]));
    const ord = P.ranked(S.sort, list);
    const g = [[], [], []];
    ord.forEach((r) => g[r.segment === "control" ? 2 : r.trusted ? 0 : 1].push(r));
    if (S.flip) g.forEach((a) => a.reverse());
    groups = g;
    ordered = g.flat();
    ordered.forEach((r, n) => { r.rank = n + 1; });
    tally = P.tally(list);
  }
  const shown = () => (S.only ? groups[0] : ordered);

  /* ------------------------------------------------------------ 调色与外壳 */
  function initialPalette() {
    const s = store.get("canon.palette", null);
    return s || (matchMedia("(prefers-color-scheme: dark)").matches ? "nightshift" : "silica");
  }
  P.applyPalette(initialPalette());
  const isDark = () => /dark/.test(getComputedStyle(document.documentElement).colorScheme);

  const NAV = [
    ["work", "工作台", "#submit", "work"],
    ["evidence", "证据", "#evidence", "evidence"],
    ["history", "跑过的", "#runs", "runs"],
    ["sources", "数从哪来", "#sources", "sources"],
    ["guide", "怎么读", "#guide", "guide"],
  ];
  $("#side").innerHTML = `
    <div class="brand"><span class="brand-mark">${ic("orbit")}</span><span class="brand-t">星轨<small>分子筛选</small></span></div>
    <ul class="nav" role="list">${NAV.map(([i, t, href, k]) =>
      `<li><a href="${href}" data-nav="${k}" title="${t}">${ic(i)}<span class="lab">${t}</span></a></li>`).join("")}</ul>
    <div class="side-foot">
      <button class="btn quiet" data-act="palette" title="搜索与跳转">${ic("search")}<span class="lab">搜索与跳转</span><span class="kbds"><kbd>${IS_MAC ? "⌘" : "Ctrl"}</kbd><kbd>K</kbd></span></button>
      <button class="btn quiet" data-act="theme" id="theme-side"></button>
    </div>`;
  function updateThemeBtn() {
    const d = isDark();
    const html = ic(d ? "sun" : "moon");
    $("#theme-side").innerHTML = html + `<span class="lab">${d ? "浅色" : "深色"}</span>`;
    $("#theme-side").title = d ? "切到浅色" : "切到深色";
    const hb = $("#theme-head"); if (hb) { hb.innerHTML = html; hb.setAttribute("aria-label", d ? "切到浅色" : "切到深色"); }
  }

  $("#head").innerHTML = `
    <ol class="crumb" id="crumb" aria-label="位置"></ol>
    <button class="select protein" data-act="palette-protein" aria-label="换蛋白" id="hp-btn"><span class="k">蛋白</span><b id="hp">EGFR</b>${ic("chev")}</button>
    <div class="thr" id="thr" role="group" aria-label="门限">
      <span class="thr-k">门限</span>
      <button class="thr-step" data-act="thr-" aria-label="门限减 0.05">${ic("minus")}</button>
      <input class="thr-range" id="thr-r" type="range" min="0" max="0.9" step="0.01" aria-label="门限">
      <button class="thr-step" data-act="thr+" aria-label="门限加 0.05">${ic("plus")}</button>
      <output class="thr-v num" id="thr-v" for="thr-r">0.40</output>
      <button class="thr-reset" data-act="thr-reset" id="thr-reset" hidden>回到 0.40</button>
      <a class="thr-ev" href="${P.evidenceHref()}" target="_blank" rel="noopener">怎么测出来的 →</a>
    </div>
    <div class="head-tools">
      <button class="select search-btn" data-act="palette" aria-label="搜索与跳转">${ic("search")}<span class="lab">搜索与跳转</span><kbd>${IS_MAC ? "⌘K" : "Ctrl K"}</kbd></button>
      <button class="icon-btn phone-only" data-act="theme" id="theme-head"></button>
    </div>`;

  /* ------------------------------------------------------------ 路由 */
  const PAGES = ["submit", "results", "molecule", "evidence", "runs", "sources", "guide"];
  function nav(hash, replace) {
    if (replace) { history.replaceState(null, "", hash); handleRoute(); }
    else if (location.hash === hash) handleRoute();
    else location.hash = hash;
  }
  function handleRoute() {
    const rt = P.route();
    const page = PAGES.includes(rt.page) ? rt.page : "submit";
    S.page = page;
    const rawArg = location.hash.split("/")[1];
    if (page === "submit") { S.ran = false; S.sel = null; }
    if (page === "results" || page === "molecule") {
      if (!S.ran) { S.ran = true; S.enter = true; }
      S.sel = page === "molecule" && rt.arg != null && !Number.isNaN(rt.arg) ? rt.arg : null;
      if (page === "molecule") S.dismissed = false;
    }
    if (page === "results" || page === "molecule") showView("results");
    else if (page === "submit") showView("submit");
    else showView("doc", page, rawArg);
    syncNav();
  }
  function showView(name, doc, anchor) {
    for (const v of ["submit", "results", "doc"]) $("#v-" + v).hidden = v !== name;
    $("#mainwrap").dataset.viewName = name;
    if (name === "submit") renderSubmit();
    if (name === "results") { renderResults(); }
    else { S.cur = null; syncDrawer(); }
    if (name === "doc") renderDoc(doc, anchor);
    $("#center").scrollTo?.({ top: 0 });
    window.scrollTo(0, 0);
  }
  function syncNav() {
    const key = ["submit", "results", "molecule"].includes(S.page) ? "work" : S.page;
    $$(".nav a").forEach((a) => {
      if (a.dataset.nav === key) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
      if (a.dataset.nav === "work") a.setAttribute("href", S.ran ? "#results" : "#submit");
    });
    const crumb = [];
    const home = S.ran ? "#results" : "#submit";
    const docNames = { evidence: "证据", runs: "跑过的", sources: "数从哪来", guide: "怎么读" };
    if (docNames[S.page]) crumb.push(["资料", "#guide"], [docNames[S.page]]);
    else if (S.page === "submit") crumb.push(["工作台", "#submit"], ["新一批"]);
    else {
      crumb.push(["工作台", "#submit"], [S.protein.gene]);
      if (S.cur != null) crumb.push(["结果", "#results"], [byId.get(S.cur)?.id || ""]); else crumb.push(["结果"]);
    }
    $("#crumb").innerHTML = crumb.map(([t, href], i) => {
      const last = i === crumb.length - 1;
      return `<li>${last ? `<span aria-current="page">${esc(t)}</span>` : `<a href="${href || home}">${esc(t)}</a>`}</li>`;
    }).join("");
    $("#hp").textContent = S.protein.gene;
  }

  /* ------------------------------------------------------------ 动效 */
  function tween(node, to, d = 0, dur = 220) {
    const from = node._v ?? to;
    node._v = to;
    cancelAnimationFrame(node._raf);
    if (reduced() || from === to) { node.textContent = to.toFixed(d); return; }
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      node.textContent = (from + (to - from) * e).toFixed(d);
      if (k < 1) node._raf = requestAnimationFrame(step);
    };
    node._raf = requestAnimationFrame(step);
  }
  const inView = (r) => r.bottom > -120 && r.top < innerHeight + 120;

  /* ------------------------------------------------------------ 投入 */
  const top10 = P.targets.slice(0, 10);
  function renderSubmit() {
    const t = S.protein;
    const host = $("#v-submit");
    const runs = JSON.parse(sessionStorage.getItem("canon.runs") || "[]").slice(0, 3);
    host.innerHTML = `
      <div class="qs-wrap">
        <div class="qs panel">
          <h1>给一个蛋白，我们抽 50 个分子来排</h1>
          <p class="lede">按结合与毒性排名，并标出哪些不能信。</p>
          <div class="field">
            <span class="field-l" id="f-prot">蛋白</span>
            <button class="select" data-act="palette-protein" aria-labelledby="f-prot" id="sel-prot">
              <span class="gene">${esc(t.gene)}</span><span class="pname">${esc(t.name)}</span><span class="k">${t.measured} 条实测</span>${ic("chev")}
            </button>
          </div>
          <div class="chips" role="group" aria-label="常用蛋白，按实测条数排序">
            ${top10.map((x) => `<button class="chip" data-act="protein" data-acc="${x.accession}" aria-pressed="${x.accession === t.accession}">${esc(x.gene)}</button>`).join("")}
          </div>
          <div class="actions">
            <button class="btn primary lg" id="run" data-act="run"><span class="fill"></span><span id="run-t">抽 50 个来跑 · ${esc(t.gene)}</span></button>
            <button class="btn lg" data-act="own" id="own-btn">自备分子</button>
          </div>
          <p class="note">分子从模型没见过的留出集（池子 ${P.sample.pool_size} 个）里抽；最后 3 个是故意加的对照。</p>
        </div>
        <div class="skel" id="skel" hidden aria-hidden="true">${"<i></i>".repeat(8)}</div>
        ${runs.length ? `<div class="recent"><h2>跑过的</h2>${runs.map((r) => `<a href="#results">${ic("history")}<span>${esc(r.gene)} · ${r.trusted} / ${r.n} 可信</span><span class="t num">门限 ${f2(r.thr)}</span></a>`).join("")}</div>` : ""}
      </div>`;
    if (S.running) paintRun();
  }
  let runRaf = 0, runT0 = 0;
  function startRun() {
    if (S.running) return;
    S.running = true;
    const dur = reduced() ? 250 : 1000;
    runT0 = performance.now();
    paintRun(0);
    const step = (t) => {
      const p = Math.min(1, (t - runT0) / dur);
      paintRun(p);
      if (p < 1) runRaf = requestAnimationFrame(step); else finishRun();
    };
    runRaf = requestAnimationFrame(step);
  }
  function paintRun(p = 0) {
    const b = $("#run"); if (!b) return;
    if (!S.running) return;
    b.setAttribute("aria-busy", "true");
    b.disabled = false;
    $("#run-t").textContent = `已打完 ${Math.round(p * N_BATCH)} / ${N_BATCH}`;
    $(".fill", b).style.transform = `scaleX(${p})`;
    const own = $("#own-btn");
    if (own && own.dataset.act !== "cancel") { own.dataset.act = "cancel"; own.textContent = "取消"; }
    $$(".chip, #sel-prot").forEach((c) => { c.disabled = true; });
    const sk = $("#skel"); if (sk) sk.hidden = false;
  }
  function cancelRun() {
    cancelAnimationFrame(runRaf); S.running = false;
    renderSubmit(); toast("已取消");
  }
  function finishRun() {
    S.running = false;
    const runs = JSON.parse(sessionStorage.getItem("canon.runs") || "[]");
    compute();
    runs.unshift({ gene: EGFR.gene, n: tally.n, trusted: tally.trusted, thr: P.threshold, t: Date.now() });
    sessionStorage.setItem("canon.runs", JSON.stringify(runs.slice(0, 10)));
    if (S.protein.accession !== EGFR.accession) {
      toast(`原型只带 EGFR 一份快照，${S.protein.gene} 在正式版里会重跑`, "alert");
      S.protein = EGFR;
    }
    S.ran = true; S.enter = true; S.sel = null; S.dismissed = false;
    nav("#results");
  }
  function chooseProtein(t) {
    const prev = S.protein;
    S.protein = t;
    if (S.page === "submit") { renderSubmit(); if (!S.running) $("#sel-prot")?.focus({ preventScroll: true }); return; }
    // 换蛋白 = 立即重跑
    S.ran = false; S.cur = null;
    nav("#submit");
    startRun();
  }

  /* ------------------------------------------------------------ 结果：骨架 */
  let built = false;
  const rowNodes = new Map();
  const grpNodes = [];
  const GRP = [
    { k: "两边都可信", h: "" },
    { k: "不可信", h: "沉在下面，没有隐藏" },
    { k: "对照 · 我们故意加的", h: "域外分子，应该全部不可信" },
  ];
  const SORTS = [["bind", "结合"], ["risk", "风险"], ["dist", "距离"], ["input", "原顺序"]];

  function buildResults() {
    built = true;
    const sh = (k) => `<button class="th-btn" data-act="sort" data-sort="${k}">`;
    $("#v-results").innerHTML = `
      <div class="verdict" style="display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap">
        <div>
          <h1 id="vd-h"><span id="vd-n"></span> 个里 <span class="big num" id="vd-t">0</span> 个两边都可信</h1>
          <p id="vd-p"></p>
        </div>
        <button class="btn sm" data-act="again">${ic("plusmol")}新一批</button>
      </div>
      <div class="kpis" id="kpis">
        <div class="kpi"><div class="kpi-l"><span class="glyph ok"></span>可信</div><div class="kpi-v"><b class="num" id="k-t">0</b><span id="k-tn"></span></div><div class="kpi-c" id="k-tc"></div></div>
        <div class="kpi"><div class="kpi-l"><span class="glyph no"></span>毒性侧不过</div><div class="kpi-v"><b class="num" id="k-x">0</b><span id="k-xn"></span></div><div class="kpi-c" id="k-xc"></div></div>
        <div class="kpi"><div class="kpi-l"><span class="glyph no"></span>结合侧不过</div><div class="kpi-v"><b class="num" id="k-a">0</b><span id="k-an"></span></div><div class="kpi-c" id="k-ac"></div></div>
        <div class="kpi"><div class="kpi-l"><span class="glyph ctl"></span>对照</div><div class="kpi-v"><b class="num" id="k-c">0</b><span id="k-cn"></span></div><div class="kpi-c" id="k-cc"></div></div>
      </div>
      <div class="tpane" id="tpane" role="table" aria-label="排名，可信的在上">
        <div class="sticky-block">
          <div class="tools">
            <div class="tools-l">
              <span id="sort-l">排序</span>
              <div class="seg" role="radiogroup" aria-labelledby="sort-l">${SORTS.map(([k, t]) => `<button role="radio" data-act="sort-seg" data-sort="${k}" aria-checked="false">${t}</button>`).join("")}</div>
            </div>
            <div class="tools-r">
              <span class="count num" id="count"></span>
              <label class="sw"><input type="checkbox" role="switch" id="sw-only"><span class="sw-t"></span>只看可信</label>
              <label class="sw"><input type="checkbox" role="switch" id="sw-reveal"><span class="sw-t"></span>揭晓实测值</label>
              <button class="btn sm" data-act="export">${ic("download")}导出 CSV</button>
            </div>
          </div>
          <div class="thead" role="row">
            <div class="c c-trust" role="columnheader">${sh("dist")}信任<span class="th-sub">毒 · 合</span>${ic("sortdown")}</button></div>
            <div class="c c-rank" role="columnheader">名次</div>
            <div class="c c-mol" role="columnheader">${sh("input")}分子${ic("sortdown")}</button></div>
            <div class="c c-thumb" role="columnheader">结构</div>
            <div class="c c-bind" role="columnheader">${sh("bind")}结合<span class="th-sub">预测</span>${ic("sortdown")}</button></div>
            <div class="c c-risk" role="columnheader">${sh("risk")}<span class="hl">最高毒性风险</span><span class="hs">风险</span>${ic("sortdown")}</button></div>
            <div class="c c-dtox" role="columnheader">毒性距离</div>
            <div class="c c-daff" role="columnheader">结合距离</div>
            <div class="c c-mw c-comp-first th-comp" role="columnheader" title="分子量，计算值">MW</div>
            <div class="c c-lp th-comp" role="columnheader" title="cLogP，计算值">cLogP</div>
            <div class="c c-tpsa th-comp" role="columnheader" title="TPSA，计算值">TPSA</div>
            <div class="c c-meas" role="columnheader">实测</div>
            <div class="c c-err" role="columnheader" title="预测减实测">误差</div>
          </div>
        </div>
        <div id="rows" role="rowgroup"></div>
      </div>`;
    const g0 = (i) => el(`<div class="grp" role="row"><span class="gl"></span><span class="n num"></span><span class="h">${esc(GRP[i].h)}</span></div>`);
    GRP.forEach((_, i) => grpNodes.push(g0(i)));
    tpObs.observe($("#tpane"));
    D.screen.rows.forEach((r) => rowNodes.set(r.input_index, buildRow(r.input_index)));
    const thr = $("#thr-r");
    thr.addEventListener("input", () => P.setThreshold(Number(thr.value)));
    $("#sw-only").addEventListener("change", (e) => { S.only = e.target.checked; renderResults({ keepSel: true }); });
    $("#sw-reveal").addEventListener("change", (e) => setReveal(e.target.checked));
    $("#rows").addEventListener("click", (e) => { const r = e.target.closest(".row"); if (r) openMol(Number(r.dataset.i)); });
    $("#rows").addEventListener("keydown", (e) => {
      const r = e.target.closest(".row");
      if (r && e.target === r && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openMol(Number(r.dataset.i)); }
    });
  }

  const pc = (cls, lb) => `<span class="pc ${cls}"><span class="lb">${lb}</span><span class="say" aria-hidden="true"><span class="lb">${lb}</span><span class="tx"></span></span></span>`;
  function buildRow(i) {
    const n = el(`<div class="row" role="row" tabindex="-1" data-i="${i}">
      <div class="c c-trust" role="cell"><span class="pill" role="img">${pc("pc-t", "毒")}${pc("pc-a", "合")}</span></div>
      <div class="c c-rank num" role="cell"></div>
      <div class="c c-mol" role="cell"><span class="id"></span><span class="sub"><span class="rk num"></span><span class="tg"></span></span></div>
      <div class="c c-thumb" role="cell"><span class="thumb"></span></div>
      <div class="c c-bind" role="cell"><span class="bind-n num"></span><span class="bar"><i class="iqr"></i><i class="med"></i><i class="mk"></i></span></div>
      <div class="c c-risk" role="cell"><span class="risk-n num"></span><span class="risk-ep"></span></div>
      <div class="c c-dtox num" role="cell"></div><div class="c c-daff num" role="cell"></div>
      <div class="c c-mw c-comp-first num" role="cell"></div><div class="c c-lp num" role="cell"></div><div class="c c-tpsa num" role="cell"></div>
      <div class="c c-meas num" role="cell"></div><div class="c c-err num" role="cell"></div>
    </div>`);
    const iq = P.axis.iqr;
    const bar = $(".bar", n);
    $(".iqr", bar).style.cssText = `left:${P.bindPos(iq[0]) * 100}%;width:${(P.bindPos(iq[1]) - P.bindPos(iq[0])) * 100}%`;
    $(".med", bar).style.left = P.bindPos(P.axis.median) * 100 + "%";
    return n;
  }
  const SIDE_NAME = { t: "毒性侧", a: "结合侧" };
  function pillState(cell, j, key, thr, err) {
    const tx = $(".tx", cell);
    cell.classList.remove("ok", "fail", "na", "first-fail");
    if (err || !j) { cell.classList.add("na"); tx.textContent = err ? "没认出" : "没有这一侧"; return null; }
    cell.classList.add(j.ok ? "ok" : "fail");
    tx.textContent = `${SIDE_NAME[key]} ${f2(j.sim)} ${j.ok ? "≥" : "<"} ${f2(thr)}`;
    return `${SIDE_NAME[key]}${j.ok ? "可信" : "不可信"}，${f2(j.sim)} ${j.ok ? "不低于" : "低于"}门限 ${f2(thr)}`;
  }
  function patchRow(n, r) {
    const thr = P.threshold;
    n.className = "row say-focus" + (r.trusted ? "" : " untrusted") + (r.tox && !r.tox.ok ? " tox-out" : "") + (r.aff && !r.aff.ok ? " aff-out" : "") + (r.segment === "control" ? " is-ctl" : "") + (r.error ? " err" : "") + (S.cur === r.i ? " is-sel" : "");
    n.tabIndex = S.cur === r.i ? 0 : -1;
    const ct = $(".pc-t", n), ca = $(".pc-a", n);
    const a1 = pillState(ct, r.tox, "t", thr, r.error), a2 = pillState(ca, r.aff, "a", thr, r.error);
    (ct.classList.contains("fail") ? ct : ca.classList.contains("fail") ? ca : null)?.classList.add("first-fail");
    $(".pill", n).setAttribute("aria-label", [a1, a2].filter(Boolean).join("；") || "没认出这个分子");
    $(".c-rank", n).textContent = "#" + r.rank;
    $(".id", n).textContent = r.id;
    $(".rk", n).textContent = "#" + r.rank + (r.segment !== "measured" || r.error ? " · " : "");
    $(".tg", n).textContent = r.error ? "没认出" : r.segment === "control" ? "对照" : r.segment === "filler" ? "无实测" : "";
    const bn = $(".bind-n", n);
    bn.textContent = f2(r.bind);
    $(".mk", n).style.left = (P.bindPos(r.bind) ?? 0) * 100 + "%";
    const rn = $(".risk-n", n);
    rn.innerHTML = r.tox && !r.tox.ok ? `<span class="oo">${f2(r.risk)}</span>` : f2(r.risk);
    $(".risk-ep", n).textContent = r.topEndpointZh || "";
    const dist = (node, j) => { node.textContent = j ? f2(j.sim) : "—"; node.classList.toggle("warn-n", !!j && !j.ok); };
    dist($(".c-dtox", n), r.tox); dist($(".c-daff", n), r.aff);
    const d = r.desc || {};
    $(".c-mw", n).textContent = P.fmt(d.mol_weight, 0);
    $(".c-lp", n).textContent = f2(d.clogp);
    $(".c-tpsa", n).textContent = P.fmt(d.tpsa, 0);
    $(".c-meas", n).textContent = r.measured == null ? "—" : f2(r.measured);
    $(".c-err", n).textContent = r.measured == null ? "—" : signed(r.bind - r.measured);
  }
  let thumbsOn = false;
  function ensureThumbs() {
    if (thumbsOn) return;
    const w = $("#tpane")?.getBoundingClientRect().width || 0;
    if (w < 620) return;
    thumbsOn = true;
    rowNodes.forEach((n, i) => { const r = byId.get(i); $(".thumb", n).innerHTML = cleanSvg(r.smiles, { thumb: true }); });
  }

  /* ------------------------------------------------------------ 2D 图 */
  const svgCache = new Map();
  function cleanSvg(smiles, { hi = false, thumb = false } = {}) {
    const key = smiles + (hi ? "|h" : "") + (thumb ? "|t" : "");
    if (svgCache.has(key)) return svgCache.get(key);
    const raw = D.molecules[smiles]?.svg;
    if (!raw) return "";
    let s = raw.replace(/<\?xml[\s\S]*?\?>\s*/, "").replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<rect[^>]*fill:#FFFFFF[^>]*>\s*<\/rect>/i, "")
      .replace(/(<svg[\s\S]*?)width='\d+px'\s+height='\d+px'/, "$1width='100%' height='100%'")
      .replace(/#000000/gi, "currentColor").replace(/#0000FF/gi, "var(--chart-1)").replace(/#FF0000/gi, "var(--ink)")
      .replace(/#(33CCCC|CCCC00|7F4C19|00CC00|A01EEF)/gi, "var(--ink-2)");
    s = hi
      ? s.replace(/fill:#F4A828;/g, "fill:var(--accent);fill-opacity:0.3;").replace(/stroke:#F4A828/g, "stroke:var(--accent)")
      : s.replace(/<ellipse[^>]*#F4A828[^>]*\/>/g, "");
    if (thumb) s = s.replace(/stroke-width:2\.0px/g, "stroke-width:6px");
    svgCache.set(key, s);
    return s;
  }

  /* ------------------------------------------------------------ 结果：渲染 */
  function groupNode(i, count) {
    const g = grpNodes[i];
    $(".gl", g).textContent = GRP[i].k;
    $(".n", g).textContent = count;
    return g;
  }
  function emptyNode() {
    const thr = P.threshold;
    const e = el(`<div class="empty" role="row">${ic("alert")}
      <h3>没有两边都可信的分子</h3>
      <p>门限 ${f2(thr)} 下，${N_BATCH} 个里 0 个两侧都过。</p>
      <div class="row-actions">
        ${thr > 0.4 ? `<button class="btn sm" data-act="thr-reset">放回 0.40</button>` : ""}
        <button class="btn sm" data-act="unonly">看全部 ${N_BATCH} 个</button>
      </div></div>`);
    return e;
  }
  let emptyN = null;

  function renderRows({ enter = false, animate = true } = {}) {
    const host = $("#rows");
    const prev = [...host.children];
    const first = new Map();
    if (animate && !enter && prev.length) prev.forEach((n) => { first.set(n, n.getBoundingClientRect()); n.getAnimations().forEach((a) => a.cancel()); });
    const seq = [];
    (S.only ? [0] : [0, 1, 2]).forEach((gi) => {
      const arr = groups[gi];
      if (!arr.length) return;
      seq.push(groupNode(gi, arr.length));
      arr.forEach((r) => { const n = rowNodes.get(r.i); patchRow(n, r); seq.push(n); });
    });
    if (!seq.length) { emptyN = emptyNode(); seq.push(emptyN); }
    prev.forEach((n) => { if (!seq.includes(n)) n.remove(); });
    seq.forEach((n, k) => { if (host.children[k] !== n) host.insertBefore(n, host.children[k] || null); });
    // 没选中任何行时，第一行可聚焦
    if (!seq.some((n) => n.tabIndex === 0)) { const f = seq.find((n) => n.classList.contains("row")); if (f) f.tabIndex = 0; }
    ensureThumbs();
    if (reduced() || !animate) return;
    if (enter) {
      seq.slice(0, 16).forEach((n, k) => n.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 240, delay: k * 18, easing: EASE, fill: "backwards" }));
    } else if (prev.length) {
      seq.forEach((n) => {
        const f = first.get(n); const l = n.getBoundingClientRect();
        if (!f) { if (inView(l)) n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: EASE }); return; }
        const dy = f.top - l.top;
        if (Math.abs(dy) < 1 || (!inView(f) && !inView(l))) return;
        n.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 220, easing: EASE });
      });
    }
  }

  function renderVerdict() {
    const t = tally;
    $("#vd-n").textContent = t.n;
    tween($("#vd-t"), t.trusted);
    $("#vd-p").textContent = `门限 ${f2(P.threshold)} 下重判 · 主体 ${t.n - t.controls} 个 + 对照 ${t.controls} 个${t.failed ? ` · 没认出 ${t.failed} 个` : ""}`;
    const pct = (v) => Math.round((v / t.n) * 100);
    const thr = f2(P.threshold);
    tween($("#k-t"), t.trusted); $("#k-tn").textContent = `/ ${t.n}`; $("#k-tc").textContent = `两侧都 ≥ ${thr}，占 ${pct(t.trusted)}%`;
    tween($("#k-x"), t.toxOut); $("#k-xn").textContent = `/ ${t.n}`; $("#k-xc").textContent = `毒性侧最近的训练分子 < ${thr}，占 ${pct(t.toxOut)}%`;
    tween($("#k-a"), t.affOut); $("#k-an").textContent = `/ ${t.n}`; $("#k-ac").textContent = `结合侧最近的训练分子 < ${thr}，占 ${pct(t.affOut)}%`;
    const ctl = ordered.filter((r) => r.segment === "control");
    const blocked = ctl.filter((r) => !r.trusted).length;
    tween($("#k-c"), t.controls); $("#k-cn").textContent = `个`; $("#k-cc").textContent = `故意加的域外分子，拦下 ${blocked} / ${ctl.length}`;
    const thrR = $("#thr-r");
    thrR.value = P.threshold;
    thrR.style.setProperty("--p", (P.threshold / 0.9) * 100 + "%");
    tween($("#thr-v"), P.threshold, 2);
    $("#thr-reset").hidden = Math.abs(P.threshold - 0.4) < 0.005;
    $("#count").textContent = `${shown().length} / ${t.n}`;
    $$(".seg [data-sort]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.sort === S.sort)));
    $$(".th-btn[data-sort]").forEach((b) => {
      const on = b.dataset.sort === S.sort;
      if (on) b.dataset.on = ""; else delete b.dataset.on;
      if (on && S.flip) b.dataset.flip = ""; else delete b.dataset.flip;
    });
    const tp = $("#tpane");
    if (S.reveal) tp.dataset.reveal = ""; else delete tp.dataset.reveal;
    $("#sw-only").checked = S.only; $("#sw-reveal").checked = S.reveal;
  }

  function wantSel() {
    if (S.page !== "results" && S.page !== "molecule") return null;
    if (S.sel != null && byId.has(S.sel)) return S.sel;
    if (drawerMode() === "dock" && !S.dismissed) return shown()[0]?.i ?? null;
    return null;
  }
  function renderResults({ keepSel = false } = {}) {
    if (!built) buildResults();
    compute();
    S.cur = wantSel();
    const enter = S.enter; S.enter = false;
    renderVerdict();
    renderRows({ enter });
    syncDrawer();
    syncNav();
    updateStick();
    requestAnimationFrame(ensureThumbs);
    if (S.page === "molecule" && enter) requestAnimationFrame(() => rowNodes.get(S.cur)?.scrollIntoView({ block: "center" }));
  }
  function onThreshold() {
    if (!built || !["results", "molecule"].includes(S.page)) { return; }
    compute();
    S.cur = wantSel();
    renderVerdict();
    renderRows();
    if (S.cur != null) { drawHead(); if (S.tab !== "structure") drawPanel(); }
    syncNav();
  }
  let thrRaf = 0;
  P.onChange(() => { cancelAnimationFrame(thrRaf); thrRaf = requestAnimationFrame(onThreshold); });

  function setReveal(v) {
    S.reveal = v;
    if (built) { renderVerdict(); if (S.cur != null && S.tab === "overview") drawPanel(); }
  }

  /* ------------------------------------------------------------ 单体栏 */
  const drawerMode = () => (innerWidth >= 1280 ? "dock" : innerWidth >= 768 ? "overlay" : "sheet");
  let drawn = null, closeTimer = 0, lastTrigger = null;
  function syncDrawer() {
    const dr = $("#drawer"), wrap = $("#mainwrap"), mode = drawerMode();
    dr.dataset.mode = mode;
    const want = S.cur;
    const isOpen = dr.classList.contains("open");
    if (want == null) {
      drawn = null;
      if (isOpen || !dr.hidden) {
        dr.classList.remove("open"); $("#scrim").classList.remove("on");
        setInert(false); wrap.classList.remove("has-dock");
        clearTimeout(closeTimer);
        closeTimer = setTimeout(() => { if (S.cur == null) dr.hidden = true; }, mode === "dock" ? 0 : 160);
        if (lastTrigger) { const row = rowNodes.get(lastTrigger); if (row && document.activeElement === document.body) row.focus({ preventScroll: true }); lastTrigger = null; }
      }
      return;
    }
    clearTimeout(closeTimer);
    wrap.classList.toggle("has-dock", mode === "dock");
    if (mode === "dock") applyDW();
    if (dr.hidden) { dr.hidden = false; void dr.offsetWidth; }
    if (!isOpen) dr.classList.add("open");
    $("#scrim").classList.toggle("on", mode !== "dock");
    setInert(mode !== "dock");
    if (drawn !== want) {
      const first = drawn == null;
      drawn = want;
      buildDrawer(byId.get(want));
      if (first && mode !== "dock") requestAnimationFrame(() => $(".dr-title h2")?.focus({ preventScroll: true }));
    }
  }
  function setInert(on) {
    ["#center", "#side"].forEach((s) => { const n = $(s); if (on) n.setAttribute("inert", ""); else n.removeAttribute("inert"); });
  }
  function openMol(i) {
    lastTrigger = i;
    nav("#molecule/" + i, S.page === "molecule");
  }
  function closeMol() {
    if (S.cur == null) return;
    S.dismissed = true;
    if (S.page === "molecule") nav("#results", true); else { S.cur = null; renderRowsSel(); syncDrawer(); syncNav(); }
  }
  function renderRowsSel() {
    rowNodes.forEach((n, i) => { n.classList.toggle("is-sel", S.cur === i); n.tabIndex = S.cur === i ? 0 : -1; });
  }
  function step(d) {
    const list = shown(); if (!list.length) return;
    let k = list.findIndex((r) => r.i === S.cur);
    k = k < 0 ? (d > 0 ? 0 : list.length - 1) : Math.min(list.length - 1, Math.max(0, k + d));
    const i = list[k].i;
    if (i === S.cur) return;
    const rowFocused = document.activeElement?.classList?.contains("row") || document.activeElement === document.body;
    nav("#molecule/" + i, S.page === "molecule");
    const row = rowNodes.get(i);
    if (row) { row.scrollIntoView({ block: "nearest", behavior: reduced() ? "auto" : "smooth" }); if (rowFocused && drawerMode() === "dock") row.focus({ preventScroll: true }); }
  }

  const FOLD = { test: "测试集", valid: "验证集" };
  function buildDrawer(r) {
    const dr = $("#drawer");
    const list = shown();
    const k = list.findIndex((x) => x.i === r.i);
    dr.innerHTML = `<div class="dr-inner">
      <div class="dr-top">
        <button class="btn quiet sm nav-lbl" data-act="prev" aria-label="上一个分子" ${k <= 0 ? "disabled" : ""}>${ic("up")}<span class="lab">上一个</span></button>
        <button class="btn quiet sm nav-lbl" data-act="next" aria-label="下一个分子" ${k >= list.length - 1 ? "disabled" : ""}>${ic("down")}<span class="lab">下一个</span></button>
        <span class="pos num">${k >= 0 ? `${k + 1} / ${list.length}` : "不在当前列表"}</span>
        <span class="sp"></span>
        <button class="icon-btn" data-act="close" aria-label="关闭单体栏">${ic("x")}</button>
      </div>
      <div class="dr-head" id="dr-head"></div>
      <div class="tabs" role="tablist" aria-label="单体内容">
        ${[["overview", "概览"], ["structure", "结构"], ["tox", "12 项毒性"], ["pocket", "口袋"]].map(([k2, t]) => `<button class="tab" role="tab" id="tab-${k2}" aria-controls="dr-panel" data-act="tab" data-tab="${k2}" aria-selected="${S.tab === k2}" tabindex="${S.tab === k2 ? 0 : -1}">${t}</button>`).join("")}
      </div>
      <div id="dr-panel" role="tabpanel" aria-labelledby="tab-${S.tab}" style="display:flex;flex-direction:column;flex:1"></div>
    </div>`;
    dr.scrollTop = 0;
    drawHead();
    drawPanel();
  }
  function curRow() { return byId.get(S.cur); }
  function drawHead() {
    const r = curRow(); if (!r) return;
    const seg = r.segment === "control" ? `<span class="tag">对照 · 我们故意加的</span>` : r.segment === "filler" ? `<span class="tag">无实测</span>` : "";
    let banner;
    if (r.error) banner = `<div class="banner err">${ic("alert")}<span>没认出这个分子</span></div>`;
    else if (r.trusted) banner = `<div class="banner ok">${ic("check")}<span>两边都可信：${esc(P.why(r))}</span></div>`;
    else banner = `<div class="banner no">${ic("alert")}<span>${esc(P.why(r))}</span></div>`;
    $("#dr-head").innerHTML = `
      <div class="dr-title"><h2 tabindex="-1">${r.id}</h2><span class="rank num">第 ${r.rank} 名</span>${seg}</div>
      <div class="smiles"><code>${esc(r.smiles)}</code><button class="icon-btn" data-act="copy" aria-label="复制 SMILES">${ic("copy")}</button></div>
      ${banner}`;
    const top = $(".dr-top");
    const list = shown(), k = list.findIndex((x) => x.i === r.i);
    $(".pos", top).textContent = k >= 0 ? `${k + 1} / ${list.length}` : "不在当前列表";
    $("[data-act=prev]", top).disabled = k <= 0; $("[data-act=next]", top).disabled = k < 0 || k >= list.length - 1;
  }

  let viewer = null, viewerTok = 0;
  function drawPanel() {
    const r = curRow(); if (!r) return;
    const p = $("#dr-panel");
    $$(".tab").forEach((t) => { const on = t.dataset.tab === S.tab; t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1; });
    p.setAttribute("aria-labelledby", "tab-" + S.tab);
    viewerTok++; viewer = null;
    if (S.tab === "overview") p.innerHTML = panelOverview(r);
    else if (S.tab === "structure") { p.innerHTML = panelStructure(r); mountViewer(r); }
    else if (S.tab === "tox") p.innerHTML = panelTox(r);
    else { p.innerHTML = panelPocket(r); paintDock(r); }
    $(".panelx", p)?.animate?.(reduced() ? [] : [{ opacity: 0.4 }, { opacity: 1 }], { duration: 160, easing: EASE });
  }

  const AX = 0.8;
  function sideRow(label, j, glyph) {
    if (!j) return `<div class="side-row"><div class="top"><span class="nm"><span class="glyph ${glyph}"></span>${label}</span><span class="val">无</span></div></div>`;
    const thr = P.threshold, ok = j.ok, gap = Math.abs(j.sim - thr);
    const pos = Math.min(1, j.sim / AX) * 100, tp = Math.min(1, thr / AX) * 100;
    return `<div class="side-row">
      <div class="top"><span class="nm"><span class="glyph ${ok ? "ok" : "no"}"></span>${label}</span><span class="val num ${ok ? "" : "no"}">${f2(j.sim)} ${ok ? "≥" : "<"} ${f2(thr)}</span></div>
      <div class="dist ${ok ? "ok" : "no"}" style="margin-top:16px"><span class="fillb" style="width:${pos}%"></span><span class="thr-mk${tp > 70 ? " rt" : ""}" style="left:${tp}%"><i>门限 ${f2(thr)}</i></span><span class="mk" style="left:${pos}%"></span></div>
      <div class="dist-ax num"><span>0</span><span>${AX.toFixed(1)}</span></div>
      <div class="say-l">${ok ? `最近的训练分子有 ${f2(j.sim)} 像，高出门限 ${f2(gap)}` : `最近的训练分子只有 ${f2(j.sim)} 像，差 ${f2(gap)}：离训练集太远，别信`}</div>
    </div>`;
  }
  function panelOverview(r) {
    const d = r.desc || {}, ax = P.axis, A = P.axis;
    const pos = (v) => P.bindPos(v) * 100;
    const alerts = Object.keys(D.molecules[r.smiles]?.structural_alerts || {});
    const ALERT = { aromatic_amine: "芳香胺", aromatic_halide: "芳香卤代物", michael_acceptor: "迈克尔受体", nitroaromatic: "硝基芳烃" };
    const affOut = r.aff && !r.aff.ok, toxOut = r.tox && !r.tox.ok;
    const meas = r.measured == null
      ? `<p class="viewer-cap">${r.segment === "control" ? "对照没有实测值" : "这个蛋白没有这个分子的实测值"}</p>`
      : `<div class="meas"><div class="stat"><span class="k">实测</span><span class="v num">${f2(r.measured)}</span><span class="u">来自${FOLD[r.fold] || r.fold || "—"}</span></div>
          <div class="stat"><span class="k">误差</span><span class="v num">${signed(r.bind - r.measured)}</span><span class="u">预测减实测</span></div>
          <div class="stat"><span class="k">预测</span><span class="v num">${f2(r.bind)}</span><span class="u">结合</span></div></div>`;
    return `<div class="panelx two">
      <div class="col">
        <div class="sec">
          <h3>信任 <span class="sub">离训练集多近</span><a class="thr-ev" style="margin-left:auto;font-weight:500" href="${P.evidenceHref()}" target="_blank" rel="noopener">怎么测出来的 →</a></h3>
          ${sideRow("毒性侧", r.tox, "ok")}${sideRow("结合侧", r.aff, "ok")}
        </div>
        ${alerts.length ? `<div class="sec"><h3>结构警示 <span class="sub">从结构直接查出</span></h3><div class="chips-sm">${alerts.map((a) => `<span class="tag">${ALERT[a] || esc(a)}</span>`).join("")}</div></div>` : ""}
      </div>
      <div class="col">
        <div class="preds">
          <h3 style="display:flex;gap:8px;align-items:center"><span class="kind pred">预测</span><span class="sub" style="font-weight:400;color:var(--ink-3);font-size:var(--fs-sm)">模型给的，有误差</span></h3>
          <div class="pred-grid">
            <div class="stat"><span class="k">结合</span><span class="v num${affOut ? " no" : ""}">${f2(r.bind)}</span><span class="u">KIBA 分数，越高越强</span></div>
            <div class="stat"><span class="k">最高毒性风险</span><span class="v num${toxOut ? " no" : ""}">${toxOut ? `<span class="oo">${f2(r.risk)}</span>` : f2(r.risk)}</span><span class="u">${esc(r.topEndpointZh || "—")}</span></div>
          </div>
          <div>
            <div class="bigbar ${affOut ? "no" : ""}" aria-hidden="true"><i class="iqr" style="left:${pos(ax.iqr[0])}%;width:${pos(ax.iqr[1]) - pos(ax.iqr[0])}%"></i><i class="med" style="left:${pos(ax.median)}%"></i><i class="mk" style="left:${pos(r.bind)}%"></i></div>
            <div class="bar-ax num" style="position:relative;height:16px"><span style="position:absolute;left:0">${P.fmt(A.p1, 1)}</span><span style="position:absolute;left:${pos(ax.median)}%;transform:translateX(-50%)">中位 ${P.fmt(ax.median, 1)}</span><span style="position:absolute;right:0">${P.fmt(A.p99, 1)}</span></div>
            <p class="viewer-cap" style="margin-top:4px">在实测分布上的位置${affOut ? "，结合侧不可信，虚线圈" : ""}</p>
          </div>
        </div>
        <div class="comp">
          <h3 style="display:flex;gap:8px;align-items:center"><span class="kind calc">计算</span><span class="sub" style="font-weight:400;color:var(--ink-3);font-size:var(--fs-sm)">从结构直接算出，不是预测</span></h3>
          <dl><div><dt>分子量</dt><dd class="num">${P.fmt(d.mol_weight, 1)}<small>Da</small></dd></div><div><dt>cLogP</dt><dd class="num">${f2(d.clogp)}</dd></div><div><dt>TPSA</dt><dd class="num">${P.fmt(d.tpsa, 1)}<small>Å²</small></dd></div></dl>
        </div>
        <div class="sec">
          <div class="reveal-row"><h3>实测值</h3>
            <label class="sw"><input type="checkbox" role="switch" data-act="reveal-sw" ${S.reveal ? "checked" : ""}><span class="sw-t"></span>揭晓</label></div>
          ${S.reveal ? meas : `<p class="viewer-cap">打开「揭晓」才显示，免得先入为主</p>`}
        </div>
      </div>
    </div>`;
  }

  function panelStructure(r) {
    const pocketOk = S.protein.accession === EGFR.accession;
    return `<div class="panelx">
      <div class="viewer-seg">
        <div class="seg" role="radiogroup" aria-label="结构视图">
          ${[["2d", "2D"], ["3d", "3D"], ["pocket", "口袋"]].map(([k, t]) => `<button role="radio" data-act="seg" data-seg="${k}" aria-checked="${S.seg === k}">${t}</button>`).join("")}
        </div>
        ${S.seg === "2d" ? `<label class="sw"><input type="checkbox" role="switch" data-act="hi-sw" ${S.hi ? "checked" : ""}><span class="sw-t"></span>归因高亮</label>` : ""}
      </div>
      <div class="viewer" id="viewer" data-seg="${S.seg}"><div class="msg">正在取结构…</div></div>
      <p class="viewer-cap" id="viewer-cap"></p>
    </div>`;
  }
  async function mountViewer(r) {
    const tok = viewerTok, box = $("#viewer"), cap = $("#viewer-cap");
    if (!box) return;
    const fail = (msg) => { if (tok !== viewerTok) return; box.innerHTML = `<div class="msg err">${ic("alert")}<span>${msg}</span><button class="btn sm" data-act="retry">再试一次</button></div>`; };
    if (S.seg === "2d") {
      const svg = cleanSvg(r.smiles, { hi: S.hi });
      box.innerHTML = svg ? `<div class="svgbox">${svg}</div>` : `<div class="msg">没有 2D 图</div>`;
      cap.textContent = S.hi ? "高亮：去掉这个原子后，毒性预测下降最多" : "RDKit 画的二维结构";
    } else if (S.seg === "3d") {
      cap.textContent = "RDKit 生成的 3D 构象，不是实验结构";
      try {
        const v = await P.mount3D(box, r, { style: "stick" });
        if (tok !== viewerTok) return;
        if (!v) { box.innerHTML = `<div class="msg">没有 3D 构象</div>`; return; }
        viewer = v;
      } catch { fail("结构取不到"); }
    } else {
      if (S.protein.accession !== EGFR.accession) { box.innerHTML = `<div class="msg">这个蛋白没有本地结构，只给分数</div>`; cap.textContent = ""; return; }
      cap.textContent = `${D.pocket.pdb_id} 晶体结构；高亮的棍是共晶配体 ${D.pocket.ligand_resname}，不是这个分子`;
      try {
        const v = await P.mountPocket(box);
        if (tok !== viewerTok) return;
        viewer = v;
      } catch { fail("结构取不到，确认是用 http 打开的"); }
    }
  }
  new ResizeObserver(() => { try { viewer?.resize(); viewer?.render(); } catch { /* 已销毁 */ } }).observe($("#drawer"));

  function panelTox(r) {
    const out = r.tox && !r.tox.ok;
    const open = !out || S.unveil.has(r.i);
    const eps = Object.keys(P.ENDPOINT_ZH).map((k) => [k, r.probs?.[k]]).filter(([, v]) => v != null).sort((a, b) => b[1] - a[1]);
    return `<div class="panelx">
      ${out ? `<div class="veil-bar"><div class="t">${ic("alert")}<span>${open ? "数字已显示，仍然别信" : "毒性侧不可信，数字先遮住"}<small>${esc(P.why(r).replace(/^结合侧[^，]*，?/, ""))}</small></span></div>
        <button class="btn sm" data-act="unveil" aria-expanded="${open}" aria-controls="ep-list">${ic("eye")}${open ? "重新遮住" : "显示数字"}</button></div>` : ""}
      <div class="sec"><h3>12 个终点 <span class="sub">校准后概率，0 到 1</span></h3>
        <div class="ep ${out ? "out" : ""} ${open ? "open" : ""}" id="ep-list">
          ${eps.map(([k, v], n) => `<div class="ep-row${n === 0 ? " top" : ""}"><div class="ep-n"><b>${esc(P.ENDPOINT_ZH[k])}</b><small>${k}</small></div>
            <div class="ep-track"><div class="ep-fill" style="--w:${Math.min(1, v)}"></div>${out ? `<div class="ep-veil">域外</div>` : ""}</div>
            <div class="ep-v num" data-v="${f2(v)}">${open ? f2(v) : ""}</div></div>`).join("")}
        </div>
      </div>
    </div>`;
  }

  /* 口袋与对接 */
  const DOCK_MS = 8000;
  function panelPocket(r) {
    if (S.protein.accession !== EGFR.accession) return `<div class="panelx"><div class="note-neutral">这个蛋白没有本地结构，只给分数</div></div>`;
    const P0 = D.pocket, bx = P0.box_size;
    return `<div class="panelx two">
      <div class="col">
        <div class="sec"><h3>口袋 <span class="sub">${P0.pdb_id} 晶体结构</span></h3>
          <div class="facts">
            <div class="stat"><span class="k">共晶配体</span><span class="v">${esc(P0.ligand_resname)}</span></div>
            <div class="stat"><span class="k">接触残基</span><span class="v num">${P0.contact_residues.length}</span><span class="u">离配体 ≤ 5 Å</span></div>
            <div class="stat"><span class="k">对接盒子</span><span class="v num">${bx.map((x) => x.toFixed(0)).join(" × ")}</span><span class="u">Å</span></div>
          </div>
        </div>
        <div class="dock" id="dockbox"></div>
      </div>
      <div class="col">
        <div class="sec"><h3>接触残基 <span class="sub">最近距离</span></h3>
          <div class="res-list">${P0.contact_residues.map((c) => `<span class="tag">${c.resname}${c.seqid}<i class="num">${c.min_dist.toFixed(1)} Å</i></span>`).join("")}</div>
        </div>
      </div>
    </div>`;
  }
  function paintDock(r) {
    const box = $("#dockbox"); if (!box) return;
    const d = S.dock.get(r.i);
    if (d?.state === "run") {
      box.innerHTML = `<div class="dock-run"><b>对接中 <span class="num" id="dock-p">${Math.round(d.p * 100)}%</span></b><button class="btn sm" data-act="dock-cancel">取消</button></div><div class="dock-bar"><i id="dock-bar"></i></div><p class="viewer-cap">排名已经可读，不用等</p>`;
      $("#dock-bar").style.transform = `scaleX(${d.p})`;
    } else {
      box.innerHTML = `<b>对接</b><p class="viewer-cap">把这个分子放进口袋，估一个结合姿态。在这个格子里跑，不挡着排名。</p><button class="btn" data-act="dock">对接这个分子（约 47 秒）</button>`;
    }
  }
  let dockRaf = 0;
  function dockLoop() {
    if (dockRaf) return;
    const tick = (t) => {
      let any = false;
      S.dock.forEach((d, i) => {
        if (d.state !== "run") return;
        d.p = Math.min(1, (t - d.t0) / DOCK_MS);
        if (d.p >= 1) { S.dock.delete(i); if (S.cur === i && S.tab === "pocket") paintDock(byId.get(i)); toast(`${byId.get(i).id} 对接结束：原型没有对接数据，正式版在这里画结合姿态`, "alert"); }
        else any = true;
      });
      const d = S.dock.get(S.cur);
      if (d?.state === "run" && S.tab === "pocket") { const b = $("#dock-bar"); if (b) { b.style.transform = `scaleX(${d.p})`; $("#dock-p").textContent = Math.round(d.p * 100) + "%"; } }
      dockRaf = any ? requestAnimationFrame(tick) : 0;
    };
    dockRaf = requestAnimationFrame(tick);
  }

  /* ------------------------------------------------------------ 分栏拖动 */
  const wrap = $("#mainwrap"), rz = $("#resizer");
  function dwBounds() { const w = wrap.clientWidth; return [Math.min(380, w - 420), Math.max(380, Math.min(w - 460, w * 0.62, 1100))]; }
  function defaultDW() { const w = wrap.clientWidth; return Math.round(Math.min(960, Math.max(440, w * 0.45))); }
  let dw = store.get("canon.dw", null);
  function applyDW() {
    const [lo, hi] = dwBounds();
    const v = Math.round(Math.min(hi, Math.max(lo, dw ?? defaultDW())));
    wrap.style.setProperty("--dw", v + "px");
    rz.setAttribute("aria-valuenow", v); rz.setAttribute("aria-valuemin", Math.round(lo)); rz.setAttribute("aria-valuemax", Math.round(hi));
    return v;
  }
  rz.addEventListener("pointerdown", (e) => {
    rz.setPointerCapture(e.pointerId); rz.classList.add("dragging");
    const move = (ev) => { dw = wrap.getBoundingClientRect().right - ev.clientX; applyDW(); };
    const up = () => { rz.classList.remove("dragging"); rz.removeEventListener("pointermove", move); rz.removeEventListener("pointerup", up); store.set("canon.dw", dw); };
    rz.addEventListener("pointermove", move); rz.addEventListener("pointerup", up);
  });
  rz.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault(); dw = applyDW() + (e.key === "ArrowLeft" ? 24 : -24); applyDW(); store.set("canon.dw", dw);
  });
  rz.addEventListener("dblclick", () => { dw = null; store.set("canon.dw", null); applyDW(); });

  /* ------------------------------------------------------------ 资料页 */
  function renderDoc(name, anchor) {
    const host = $("#v-doc");
    const A = P.abstention;
    if (name === "evidence") {
      const rows = [["tanimoto_to_train", "离训练集的相似度", true], ["random", "随机挑"], ["distance_from_half", "预测概率离 0.5 多远"], ["forest_agreement", "森林各棵树的一致度"]];
      const mx = 0.6, ref = A.full_coverage / mx * 100;
      host.innerHTML = `<div class="doc">
        <div><h1>怎么测出来的</h1></div>
        <section><h2>门限判的是什么</h2>
          <p>每个分子找训练集里最像它的那一个，看有多像（Tanimoto 相似度）。低于门限，说明这个分子离模型见过的太远，模型自己的把握帮不上忙，别信它的预测。</p></section>
        <section><h2>为什么用相似度，不用模型的把握</h2>
          <p>只保留四种挑法里“最有把握”的一半预测，再看剩下的准不准（PR-AUC，越高越好）。虚线是不挑、全部保留的水平 ${P.fmt(A.full_coverage, 4)}。</p>
          <div class="ev panel" id="ev">
            ${rows.map(([k, t, best]) => `<div class="ev-row ${best ? "best" : ""}"><span class="nm">${t}</span><div class="ev-track"><i style="width:${A[k] / mx * 100}%"></i><span class="ev-ref" style="left:${ref}%">${k === "tanimoto_to_train" ? `<b>不挑 ${P.fmt(A.full_coverage, 2)}</b>` : ""}</span></div><span class="num">${P.fmt(A[k], 4)}</span></div>`).join("")}
          </div>
          <p>只有按相似度挑的（${P.fmt(A.tanimoto_to_train, 4)}）比随机（${P.fmt(A.random, 4)}）强；另外两种比随机还差。</p>
          <p class="src">来源 ${esc(A.source)}，按骨架切分的留出集。</p></section>
      </div>`;
    } else if (name === "runs") {
      const runs = JSON.parse(sessionStorage.getItem("canon.runs") || "[]");
      host.innerHTML = `<div class="doc"><h1>跑过的</h1>${runs.length
        ? `<div class="runs">${runs.map((r) => `<a class="btn" style="justify-content:flex-start;text-decoration:none" href="#results">${ic("history")}<b>${esc(r.gene)}</b><span>${r.trusted} / ${r.n} 可信</span><span class="num" style="margin-left:auto;color:var(--ink-3)">门限 ${f2(r.thr)} · ${new Date(r.t).toTimeString().slice(0, 5)}</span></a>`).join("")}</div>`
        : `<div class="empty panel" style="padding:36px">${ic("history")}<h3>还没跑过</h3><p>跑过的批次在这个标签页里保留。</p><div class="row-actions"><a class="btn primary" style="text-decoration:none" href="#submit">去跑一批</a></div></div>`}</div>`;
    } else if (name === "sources") {
      const s = P.sample, ax = P.axis;
      host.innerHTML = `<div class="doc"><h1>数从哪来</h1>
        <section><h2>分子</h2><dl class="kv">
          <dt>池子</dt><dd class="num">${s.pool_size} 个留出分子</dd>
          <dt>这一批</dt><dd class="num">主体 ${s.counts.measured} + 补足 ${s.counts.filler} + 对照 ${s.counts.control}，种子 ${s.seed}</dd>
          <dt>来自</dt><dd class="num">测试集 ${s.folds.test}，验证集 ${s.folds.valid}</dd></dl>
          <p>整分子都留在训练之外，所以池子有限；不同蛋白抽到的会有重叠，不是每批都是全新分子。</p></section>
        <section><h2>结合分数</h2><dl class="kv">
          <dt>单位</dt><dd>KIBA 分数，不是 pKd</dd>
          <dt>参照分布</dt><dd class="num">p1 ${P.fmt(ax.p1, 1)} · 中位 ${P.fmt(ax.median, 1)} · p99 ${P.fmt(ax.p99, 1)}</dd>
          <dt>中间一半</dt><dd class="num">${P.fmt(ax.iqr[0], 1)} 到 ${P.fmt(ax.iqr[1], 1)}</dd></dl>
          <p class="src">${esc(ax.source)}</p></section>
        <section><h2>这份快照</h2><p>${esc(D._source)}</p></section></div>`;
    } else {
      const ex = (a, b) => `<span class="pill pill-lg" aria-hidden="true"><span class="pc ${a}"><span class="lb">毒</span></span><span class="pc ${b}"><span class="lb">合</span></span></span>`;
      host.innerHTML = `<div class="doc"><h1>怎么读</h1><div class="legend">
        <div>${ex("ok", "ok")}<p>两边都可信：毒性侧和结合侧，最近的训练分子都够像。</p></div>
        <div>${ex("fail", "ok")}<p>虚线的那一格没过。悬停那一格，看差多少。</p></div>
        <div>${ex("fail", "fail")}<p>两边都没过。排在可信的下面，没有隐藏。</p></div>
        <div><span class="kind pred" style="justify-self:start">预测</span><p>结合、最高毒性风险是模型给的，有误差；分子量、cLogP、TPSA 是从结构直接算的。</p></div>
        <div><span class="bar" style="width:110px"><i class="iqr" style="left:${P.bindPos(P.axis.iqr[0]) * 100}%;width:${(P.bindPos(P.axis.iqr[1]) - P.bindPos(P.axis.iqr[0])) * 100}%"></i><i class="med" style="left:${P.bindPos(P.axis.median) * 100}%"></i><i class="mk" style="left:62%"></i></span><p>结合分数在实测分布上的位置：浅带是中间一半，竖线是中位数 ${P.fmt(P.axis.median, 1)}。</p></div>
        <div><span class="tag" style="justify-self:start">门限 ${f2(P.threshold)}</span><p>最近的训练分子至少这么像才算可信。拖动会立即重判，<a href="${P.evidenceHref()}" target="_blank" rel="noopener">怎么测出来的 →</a></p></div>
        <div><span class="tag" style="justify-self:start">对照</span><p>最后 3 个是我们故意加的域外分子，应该全部不可信。</p></div>
      </div></div>`;
    }
  }

  /* ------------------------------------------------------------ 命令面板 */
  const pal = $("#pal"), palQ = $("#pal-q"), palList = $("#pal-list");
  let palScope = "all", palItemsCur = [], palIdx = 0;
  function openPal(scope) {
    palScope = scope;
    $("#pal-scope").hidden = scope !== "protein";
    palQ.placeholder = scope === "protein" ? "搜基因名、全名或登录号" : "搜蛋白、跳到分子、执行动作";
    $("#pal-hint").textContent = scope === "protein" ? "换蛋白会立即重跑" : "输入 M07 跳到分子";
    palQ.value = ""; palIdx = 0;
    if (!pal.open) pal.showModal();
    drawPal();
    palQ.focus();
  }
  function closeDlg(d) {
    if (!d.open) return;
    if (reduced()) { d.close(); return; }
    d.classList.add("closing");
    setTimeout(() => { d.classList.remove("closing"); d.close(); }, 150);
  }
  function palItems() {
    const q = palQ.value.trim().toLowerCase(), out = [];
    const has = (s) => s.toLowerCase().includes(q);
    if (palScope === "all") {
      const acts = [
        ["plusmol", "新一批", "回到工作台，换蛋白或重抽", "", () => { S.ran = false; nav("#submit"); }],
        ...(S.ran ? [
          ["check", S.only ? "看全部" : "只看可信", "", "", () => { S.only = !S.only; renderResults(); }],
          ["eye", S.reveal ? "收起实测值" : "揭晓实测值", "", "R", () => setReveal(!S.reveal)],
          ["download", "导出 CSV", "", "", exportCSV],
        ] : []),
        [isDark() ? "sun" : "moon", isDark() ? "切到浅色" : "切到深色", "", "", toggleTheme],
        ["keyboard", "快捷键", "", "?", showKeys],
      ].filter((a) => !q || has(a[1]));
      acts.forEach(([i, t, s, k, run]) => out.push({ g: "动作", i, t, s, k, run }));
    }
    const prots = P.targets.filter((t) => !q || has(t.gene) || has(t.name) || has(t.accession)).slice(0, q ? 12 : palScope === "protein" ? 10 : 5);
    prots.forEach((t) => out.push({ g: "蛋白", i: "prot", t: t.gene, s: t.name, k: `${t.measured} 条实测`, run: () => chooseProtein(t) }));
    if (palScope === "all" && S.ran) {
      ordered.filter((r) => !q || has(r.id) || has(r.smiles) || has("#" + r.rank)).slice(0, q ? 12 : 5)
        .forEach((r) => out.push({ g: "分子", i: "mol", t: r.id, s: r.smiles, k: `#${r.rank}`, tr: r, run: () => openMol(r.i) }));
    }
    return out;
  }
  function drawPal() {
    palItemsCur = palItems();
    palIdx = Math.min(palIdx, Math.max(0, palItemsCur.length - 1));
    let g = "", html = "";
    palItemsCur.forEach((it, n) => {
      if (it.g !== g) { g = it.g; html += `<div class="pal-g" role="presentation">${g}</div>`; }
      const mini = it.tr ? `<span class="mini" aria-hidden="true"><i class="${it.tr.tox?.ok ? "" : "f"}"></i><i class="${it.tr.aff?.ok ? "" : "f"}"></i></span>` : ic(it.i);
      html += `<div class="pal-i" role="option" id="po-${n}" data-n="${n}" aria-selected="${n === palIdx}">${mini}<span class="t">${esc(it.t)}</span><span class="s ${it.tr ? "mono" : ""}">${esc(it.s || "")}</span>${it.k ? `<span class="r num">${esc(it.k)}</span>` : ""}</div>`;
    });
    palList.innerHTML = html || `<div class="pal-e">没有匹配的结果</div>`;
    palQ.setAttribute("aria-activedescendant", palItemsCur.length ? "po-" + palIdx : "");
    $(`#po-${palIdx}`)?.scrollIntoView({ block: "nearest" });
  }
  palQ.addEventListener("input", () => { palIdx = 0; drawPal(); });
  palQ.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      palIdx = Math.min(palItemsCur.length - 1, Math.max(0, palIdx + (e.key === "ArrowDown" ? 1 : -1))); drawPal();
    } else if (e.key === "Enter") { e.preventDefault(); runPal(palIdx); }
  });
  palList.addEventListener("click", (e) => { const n = e.target.closest(".pal-i"); if (n) runPal(Number(n.dataset.n)); });
  palList.addEventListener("pointermove", (e) => { const n = e.target.closest(".pal-i"); if (n && Number(n.dataset.n) !== palIdx) { palIdx = Number(n.dataset.n); $$(".pal-i", palList).forEach((x, k) => x.setAttribute("aria-selected", String(k === palIdx))); } });
  function runPal(n) { const it = palItemsCur[n]; if (!it) return; closeDlg(pal); setTimeout(() => it.run(), reduced() ? 0 : 60); }
  [pal, $("#modal")].forEach((d) => {
    d.addEventListener("cancel", (e) => { e.preventDefault(); closeDlg(d); });
    d.addEventListener("click", (e) => { if (e.target === d) closeDlg(d); });
  });

  function showKeys() {
    const k = (...a) => a.map((x) => `<kbd>${x}</kbd>`).join("");
    $("#modal-in").innerHTML = `<h2>快捷键</h2><dl class="keys">
      <dt>${k("↑", "↓")}</dt><dd>上一个、下一个分子（也可用 J、K）</dd>
      <dt>${k("Esc")}</dt><dd>关闭单体栏</dd>
      <dt>${k("R")}</dt><dd>揭晓或收起实测值</dd>
      <dt>${k("/")}</dt><dd>搜蛋白</dd>
      <dt>${k(IS_MAC ? "⌘" : "Ctrl", "K")}</dt><dd>搜索与跳转</dd>
      <dt>${k("?")}</dt><dd>这张表</dd></dl>
      <div class="row-end"><button class="btn" data-act="close-modal">好</button></div>`;
    $("#modal").showModal();
  }
  function showOwn() {
    $("#modal-in").innerHTML = `<h2>自备分子</h2>
      <p style="color:var(--ink-2)">每行一个 SMILES。</p>
      <textarea id="own-t" spellcheck="false" aria-label="SMILES，每行一个" placeholder="CC(=O)Oc1ccccc1C(=O)O"></textarea>
      <div class="row-end"><span class="grow num" id="own-n">已读到 0 个</span><button class="btn" data-act="close-modal">取消</button><button class="btn primary" data-act="own-go">打分</button></div>`;
    $("#modal").showModal();
    const t = $("#own-t");
    t.addEventListener("input", () => { $("#own-n").textContent = `已读到 ${t.value.split(/\n/).filter((x) => x.trim()).length} 个`; });
    t.focus();
  }

  /* ------------------------------------------------------------ 导出、提示、主题 */
  function exportCSV() {
    const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = ["名次", "分子", "SMILES", "两边都可信", "毒性侧相似度", "结合侧相似度", "结合分数", "最高毒性风险", "最高毒性终点", "分组", "门限"];
    const lines = [head.map(q).join(",")];
    ordered.forEach((r) => lines.push([r.rank, r.id, r.smiles, r.trusted ? "是" : "否", f2(r.tox?.sim), f2(r.aff?.sim), f2(r.bind), f2(r.risk), r.topEndpoint, r.segmentZh, f2(P.threshold)].map(q).join(",")));
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" })), download: `星轨-${S.protein.gene}-门限${f2(P.threshold)}.csv` });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(`已导出 CSV，${ordered.length} 行`);
  }
  function toast(msg, icon = "check") {
    const box = $("#toasts");
    while (box.children.length >= 3) box.firstChild.remove();
    const t = el(`<div class="toast">${ic(icon)}<span>${esc(msg)}</span></div>`);
    box.appendChild(t);
    setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 160); }, 3200);
  }
  function toggleTheme() {
    const id = isDark() ? "silica" : "nightshift";
    document.documentElement.dataset.palette = id;
    store.set("canon.palette", id);
    updateThemeBtn();
    if (S.cur != null && S.tab === "structure" && S.seg !== "2d") drawPanel();
  }

  /* ------------------------------------------------------------ 事件 */
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-act]");
    if (!a || a.matches("input")) return;
    const act = a.dataset.act;
    switch (act) {
      case "run": startRun(); break;
      case "cancel": cancelRun(); break;
      case "again": S.ran = false; nav("#submit"); break;
      case "protein": chooseProtein(P.targets.find((t) => t.accession === a.dataset.acc)); break;
      case "palette": openPal("all"); break;
      case "palette-protein": openPal("protein"); break;
      case "own": showOwn(); break;
      case "own-go": closeDlg($("#modal")); toast("原型只带 EGFR 一份快照，自备分子在正式版里打分", "alert"); break;
      case "close-modal": closeDlg($("#modal")); break;
      case "theme": toggleTheme(); break;
      case "export": exportCSV(); break;
      case "sort": case "sort-seg": {
        const k = a.dataset.sort;
        if (act === "sort" && k === S.sort) S.flip = !S.flip; else { S.sort = k; S.flip = false; }
        compute(); S.cur = wantSel(); renderVerdict(); renderRows(); if (S.cur != null) drawHead(); break;
      }
      case "unonly": S.only = false; renderResults(); break;
      case "thr-": P.setThreshold(P.threshold - 0.05); break;
      case "thr+": P.setThreshold(P.threshold + 0.05); break;
      case "thr-reset": P.setThreshold(0.4); break;
      case "prev": step(-1); break;
      case "next": step(1); break;
      case "close": closeMol(); break;
      case "copy": navigator.clipboard?.writeText(curRow().smiles).then(() => toast("已复制 SMILES"), () => toast("复制失败", "alert")); break;
      case "tab": S.tab = a.dataset.tab; drawPanel(); break;
      case "seg": S.seg = a.dataset.seg; drawPanel(); break;
      case "retry": drawPanel(); break;
      case "unveil": { const i = S.cur; S.unveil.has(i) ? S.unveil.delete(i) : S.unveil.add(i); drawPanel(); break; }
      case "dock": S.dock.set(S.cur, { state: "run", p: 0, t0: performance.now() }); paintDock(curRow()); dockLoop(); break;
      case "dock-cancel": S.dock.delete(S.cur); paintDock(curRow()); toast("已取消对接"); break;
    }
  });
  document.addEventListener("change", (e) => {
    const a = e.target.closest("[data-act]"); if (!a) return;
    if (a.dataset.act === "reveal-sw") setReveal(a.checked);
    if (a.dataset.act === "hi-sw") { S.hi = a.checked; drawPanel(); }
  });
  $("#scrim").addEventListener("click", closeMol);
  $("#drawer").addEventListener("keydown", (e) => {
    const tab = e.target.closest?.(".tab");
    if (!tab || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    e.preventDefault();
    const tabs = $$(".tab"), n = (tabs.indexOf(tab) + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    S.tab = tabs[n].dataset.tab; drawPanel(); tabs[n].focus();
  });
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPal("all"); return; }
    if (document.querySelector("dialog[open]")) return;
    const t = e.target;
    if (t.matches?.("input:not([type=checkbox]), textarea, select, [contenteditable]")) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const live = built && (S.page === "results" || S.page === "molecule");
    switch (e.key) {
      case "ArrowDown": case "j": case "J": if (live && !t.closest?.(".tabs, .seg, [role=separator]")) { e.preventDefault(); step(1); } break;
      case "ArrowUp": case "k": case "K": if (live && !t.closest?.(".tabs, .seg, [role=separator]")) { e.preventDefault(); step(-1); } break;
      case "Escape": if (live && S.cur != null) { e.preventDefault(); closeMol(); } break;
      case "r": case "R": if (live && !t.matches?.("button")) setReveal(!S.reveal); break;
      case "/": e.preventDefault(); openPal("protein"); break;
      case "?": showKeys(); break;
    }
  });

  /* ------------------------------------------------------------ 尺寸联动 */
  function updateStick() {
    const sticky = innerWidth >= 768;
    $("#center").style.setProperty("--stick", sticky ? $("#head").offsetHeight + "px" : "0px");
    $("#center").style.setProperty("--head-h", "56px");
  }
  new ResizeObserver(updateStick).observe($("#head"));
  let rzT = 0;
  addEventListener("resize", () => {
    clearTimeout(rzT);
    rzT = setTimeout(() => {
      if (built) { ensureThumbs(); if (!$("#v-results").hidden) { S.cur = wantSel(); renderRowsSel(); syncDrawer(); } }
      applyDW(); updateStick();
    }, 80);
  });
  new ResizeObserver(() => { if (built) ensureThumbs(); }).observe($("#center"));
  const tpObs = new ResizeObserver(() => ensureThumbs());
  addEventListener("hashchange", handleRoute);

  updateThemeBtn();
  handleRoute();
})();
