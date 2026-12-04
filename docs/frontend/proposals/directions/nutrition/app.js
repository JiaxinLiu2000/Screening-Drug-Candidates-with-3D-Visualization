/* 营养成分表方向：每个分子一张标签。数字一律来自 P（shared/proto.js）。 */
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
  const qs = new URLSearchParams(location.search);
  const html = document.documentElement;

  P.applyPalette("label");
  html.dataset.scheme = /dark/.test(getComputedStyle(html).colorScheme) ? "dark" : "light";

  const el = {
    main: $("#main"), rail: $(".rail"),
    pSubmit: $("#pageSubmit"), pResults: $("#pageResults"),
    wall: $("#wall"), empty: $("#empty"),
    focus: $("#focus"), panel: $("#focusPanel"), body: $("#focusBody"), scroll: $("#focusScroll"),
    toast: $("#toast"),
  };

  const S = {
    sort: qs.get("sort") || "bind",
    only: qs.get("only") === "1",
    meas: qs.get("meas") === "1",
    view: qs.get("view") === "list" ? "list" : "wall",
    revealed: new Set(),
    tab: "2d",
    dock: null,            // { i, t0, raf, done }
    enter: true,           // 下一次结果渲染做一次错落淡入
    dirty: true,
    prot: P.target,
    running: null,
    lastOpen: null,
    cur: null,
    closing: null,
  };

  /* ------------------------------------------------------------ 数据派生 */
  let ROWS = [], ORDER = [], BY = new Map();
  function compute() {
    ROWS = P.rows();
    ORDER = P.ranked(S.sort, ROWS);
    BY = new Map(ROWS.map((r) => [r.i, r]));
  }
  const shown = () => (S.only ? ORDER.filter((r) => r.trusted) : ORDER);

  const SIDE = { tox: "毒性侧", aff: "结合侧" };
  const SHORT = { tox: "毒", aff: "合" };
  const NOTE_ZH = {
    "too small to resemble any training molecule": "太小，不像任何训练分子",
    "a peptide, not a small molecule": "是肽，不是小分子",
    "not a drug-like molecule at all": "根本不是类药分子",
  };
  const pad2 = (n) => String(n).padStart(2, "0");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const fmt = P.fmt;
  const ic = (n, c = "") => `<svg class="ic ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const trustKey = (r) => (r.error ? "err" : r.trusted ? "ok" : r.segment === "control" ? "ctl" : "no");
  const isOut = (r, side) => !!r[side] && !r[side].ok;
  const veiled = (r, side) => isOut(r, side) && !S.revealed.has(r.i + ":" + side);

  const svgCache = new Map();
  function svgOf(r) {
    let s = svgCache.get(r.smiles);
    if (s === undefined) {
      const d = P.detail(r);
      s = d && d.svg
        ? d.svg.replace(/<\?xml[^>]*\?>/, "").replace(/<rect[^>]*>\s*<\/rect>/, "").replace(/width='[\d.]+px'\s+height='[\d.]+px'/, "")
        : "";
      svgCache.set(r.smiles, s);
    }
    return s;
  }

  /* ------------------------------------------------------------ 标签零件 */
  function cell(r, side) {
    const s = r[side], ok = !!s && s.ok;
    const t = s ? `${SIDE[side]} ${fmt(s.sim)} ${ok ? "≥" : "<"} ${fmt(P.threshold)}` : `${SIDE[side]} 没有数据`;
    return `<span class="cell" data-ok="${ok ? 1 : 0}" role="img" aria-label="${t}" title="${t}">${SHORT[side]}</span>`;
  }
  const cells = (r) => `<span class="cells">${cell(r, "tox")}${cell(r, "aff")}</span>`;

  function segTag(r, o = {}) {
    if (o.spec) return `<span class="seg-tag seg-tag--ctl">样张</span>`;
    if (r.segment === "control") return `<span class="seg-tag seg-tag--ctl">对照 · 我们故意加的</span>`;
    if (r.segment === "filler") return `<span class="seg-tag">补足 · 无实测</span>`;
    return `<span class="seg-tag">主体</span>`;
  }

  /** 域外的预测值：虚线框，点开才露。 */
  function gate(r, side, inner, block = false) {
    if (!isOut(r, side)) return inner;
    if (S.revealed.has(r.i + ":" + side)) return `<span class="shown">${inner}<small>域外</small></span>`;
    return `<button type="button" class="veil${block ? " veil--block" : ""}" data-reveal="${r.i}:${side}" aria-label="${SIDE[side]}域外，点开看数字">域外 · 点开</button>`;
  }

  const AX = P.axis;
  const AXQ = { q1: P.bindPos(AX.iqr[0]), q3: P.bindPos(AX.iqr[1]), m: P.bindPos(AX.median) };
  function axis(r) {
    const off = veiled(r, "aff");
    const lab = off ? "域外，位置未显示" : `结合 ${fmt(r.bind)}，参照轴上 ${P.pct(P.bindPos(r.bind))} 处`;
    return `<span class="axis${off ? " axis--off" : ""}" style="--q1:${AXQ.q1};--q3:${AXQ.q3};--m:${AXQ.m};--p:${P.bindPos(r.bind) ?? 0}" role="img" aria-label="${lab}"><i class="iqr"></i><i class="med"></i><i class="pt"></i></span>`;
  }
  const meter = (v) => `<span class="meter" aria-hidden="true"><i style="--v:${Math.min(1, v)}"></i></span>`;

  function dist(r, side) {
    const s = r[side];
    if (!s) return "";
    return `<div class="dist" data-ok="${s.ok ? 1 : 0}"><span class="dist__k">${SIDE[side]}</span><span class="sim" style="--v:${s.sim};--t:${P.threshold}" aria-hidden="true"><i></i><b></b></span><span class="dist__v">${fmt(s.sim)}</span></div>`;
  }

  function alertBox(r) {
    if (r.error) return `<div class="alert alert--err" role="note"><span class="alert__t">没认出来</span><span class="alert__d">这一行保留，不参与排序</span></div>`;
    if (r.trusted) return `<p class="ok-line">两侧都在训练集附近</p>`;
    const note = r.note ? `<span class="alert__d">${esc(NOTE_ZH[r.note] || r.note)}</span>` : "";
    return `<div class="alert" role="note"><span class="alert__t">警示</span><span class="alert__d">${esc(P.why(r))}</span>${note}</div>`;
  }

  function measLine(r) {
    if (r.measured == null) return `<div class="ln"><span class="ln__k">实测</span><span class="ln__v">无实测</span></div>`;
    const diff = veiled(r, "aff") || r.bind == null ? "" : `<span class="ln__s">差 ${fmt(Math.abs(r.bind - r.measured))}</span>`;
    return `<div class="ln"><span class="ln__k">实测</span><span class="ln__v">${fmt(r.measured)}${diff}</span></div>`;
  }

  /* ------------------------------------------------------------ 墙上的标签 */
  function labelHTML(r, o = {}) {
    const tk = trustKey(r), ok = tk === "ok";
    const enter = o.enter != null ? ` enter" style="--d:${o.enter}` : "";
    const aria = `${r.id}，第 ${r.rank} 名，${r.error ? "没认出来" : ok ? "两边都可信" : "有一侧不可信"}，打开单体`;
    const open = o.spec
      ? `<span class="label__open"><span class="rk">${pad2(r.rank)}</span><span>${r.id}</span></span>`
      : `<a class="label__open" href="#molecule/${r.i}" aria-label="${aria}"><span class="rk">${pad2(r.rank)}</span><span>${r.id}</span></a>`;
    const verdict = r.error ? "没认出来" : ok ? "可信" : "不可信";
    let h = `<article class="label${o.spec ? " label--static" : ""}${enter}" data-i="${r.i}" data-trust="${tk}"${o.spec ? "" : ` data-flip="m${r.i}"`}>`;
    h += `<header class="label__head"><div class="label__id">${open}${segTag(r, o)}</div><div class="label__mol mol" aria-hidden="true">${svgOf(r)}</div></header>`;
    h += `<section class="sec"><div class="ln ln--title"><span class="ln__k">可信度</span>${cells(r)}<span class="verdict-w" data-ok="${ok ? 1 : 0}">${verdict}</span></div>`;
    h += `${dist(r, "tox")}${dist(r, "aff")}<p class="dist__cap">与训练集的相似度 · 门限 ${fmt(P.threshold)}</p></section>`;
    if (!r.error) {
      const epHidden = veiled(r, "tox");
      h += `<section class="sec"><div class="ln"><span class="ln__k">结合<span class="ln__s">KIBA 分数</span></span><span class="ln__v">${gate(r, "aff", `<span class="num">${fmt(r.bind)}</span>`)}</span></div>`;
      h += `<div class="ln" style="display:block">${axis(r)}</div>`;
      h += `<div class="ln"><span class="ln__k">最高风险<span class="ln__s">${epHidden ? "域外，不给终点" : esc(r.topEndpointZh || "—")}</span></span><span class="ln__v">${gate(r, "tox", `<span class="num">${P.pct(r.risk)}</span>`)}</span></div>`;
      if (!epHidden && r.risk != null) h += `<div class="ln" style="display:block;padding-top:2px">${meter(r.risk)}</div>`;
      if (S.meas && !o.spec) h += measLine(r);
      h += `</section>`;
    }
    h += `<div class="spacer"></div>${alertBox(r)}</article>`;
    return h;
  }

  /* ------------------------------------------------------------ 紧凑列表 */
  function rowHTML(r, o = {}) {
    const tk = trustKey(r), ok = tk === "ok";
    const enter = o.enter != null ? ` enter" style="--d:${o.enter}` : "";
    const aria = `${r.id}，第 ${r.rank} 名，${r.error ? "没认出来" : ok ? "两边都可信" : "有一侧不可信"}，打开单体`;
    const seg = r.segment === "control" ? "对照" : r.segment === "filler" ? "无实测" : "";
    const epHidden = veiled(r, "tox");
    let h = `<div class="lrow${enter}" role="listitem" data-i="${r.i}" data-trust="${tk}" data-flip="m${r.i}">`;
    h += `<span class="c-rk">${pad2(r.rank)}</span>`;
    h += `<span class="c-id"><a class="label__open" href="#molecule/${r.i}" aria-label="${aria}">${r.id}</a><small>${seg}</small></span>`;
    h += cells(r);
    h += `<span class="c-mol mol" aria-hidden="true">${svgOf(r)}</span>`;
    if (r.error) {
      h += `<span class="c-v c-bind">没认出来</span><span class="c-v c-risk"></span>`;
    } else {
      h += `<span class="c-v c-bind"><small class="c-lab">结合</small>${gate(r, "aff", `<span class="num">${fmt(r.bind)}</span>`)}${axis(r)}</span>`;
      h += `<span class="c-v c-risk"><small class="c-lab">最高风险</small>${gate(r, "tox", `<span class="num">${P.pct(r.risk)}</span>`)}<small>${epHidden ? "域外" : esc(r.topEndpointZh || "")}</small></span>`;
    }
    if (S.meas) {
      h += `<span class="c-v c-meas"><small class="c-lab">实测</small>${r.measured == null ? "<small>无实测</small>" : `<span class="num">${fmt(r.measured)}</span>` + (veiled(r, "aff") || r.bind == null ? "" : `<small>差 ${fmt(Math.abs(r.bind - r.measured))}</small>`)}</span>`;
    }
    h += `<span class="c-why">${r.error ? "没认出这个分子" : ok ? "" : esc(P.why(r))}</span></div>`;
    return h;
  }
  function listHead() {
    return `<div class="lhead" role="presentation" data-flip="lhead"><span>名次</span><span>分子</span><span>可信</span><span class="c-mol"></span><span>结合 · 参照轴</span><span>最高风险</span>${S.meas ? "<span>实测</span>" : ""}<span class="c-why">哪一侧没过</span></div>`;
  }

  function groups(list) {
    const G = [
      { k: "ok", t: "两边都可信", d: "", rows: list.filter((r) => r.trusted) },
      { k: "no", t: "至少一侧不可信", d: "毒 / 合 空心的那一格没过", rows: list.filter((r) => !r.trusted && r.segment !== "control") },
      { k: "ctl", t: "对照 · 我们故意加的", d: "域外分子，永远排最后", rows: list.filter((r) => !r.trusted && r.segment === "control") },
    ];
    return G.filter((g) => g.rows.length);
  }

  function legendHTML() {
    return `<dl class="legend legend--wall" data-flip="legend" aria-label="怎么读">
      <div><dt class="cells"><span class="cell" data-ok="1">毒</span><span class="cell" data-ok="1">合</span></dt><dd>实心：这一侧离训练集够近，分数可以看</dd></div>
      <div><dt class="cells"><span class="cell" data-ok="0">毒</span><span class="cell" data-ok="0">合</span></dt><dd>空心：这一侧离训练集太远，别信</dd></div>
      <div><dt><span class="veil veil--demo">域外 · 点开</span></dt><dd>域外的数字先遮住，点开才看</dd></div></dl>`;
  }

  function wallHTML(list, animateEnter) {
    const asList = S.view === "list";
    let n = 0, h = asList ? listHead() : "";
    for (const g of groups(list)) {
      const d = animateEnter ? ` enter" style="--d:${Math.min(n * 22, 400)}` : "";
      h += `<h2 class="grp${d}" data-flip="g-${g.k}">${g.t}<span class="cnt">${g.rows.length}</span>${g.d ? `<small>${g.d}</small>` : ""}</h2>`;
      for (const r of g.rows) {
        const o = { enter: animateEnter ? Math.min(n * 22, 400) : null };
        h += asList ? rowHTML(r, o) : labelHTML(r, o);
        n++;
      }
      if (g.k === "ok" && !asList) h += legendHTML();
    }
    return h;
  }

  /* ------------------------------------------------------------ 动效 */
  function flip(container, mutate, { animate = true } = {}) {
    const first = new Map();
    if (animate) $$("[data-flip]", container).forEach((e) => first.set(e.dataset.flip, e.getBoundingClientRect()));
    mutate();
    if (P.reduced()) return;
    if (!animate) { container.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: EASE }); return; }
    if (!first.size) return;
    $$("[data-flip]", container).forEach((e) => {
      const f = first.get(e.dataset.flip);
      if (!f) { e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: EASE }); return; }
      const b = e.getBoundingClientRect();
      const dx = f.left - b.left, dy = f.top - b.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      e.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 240, easing: EASE });
    });
  }

  function tween(node, to, dec = 0) {
    if (!node) return;
    const write = (v) => { node.textContent = Number(v).toFixed(dec); };
    cancelAnimationFrame(node._raf);
    const from = parseFloat(node.textContent);
    if (P.reduced() || Number.isNaN(from) || from === to) { write(to); return; }
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / 220);
      write(from + (to - from) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) node._raf = requestAnimationFrame(step);
    };
    node._raf = requestAnimationFrame(step);
  }

  let toastT;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("is-on");
    clearTimeout(toastT);
    toastT = setTimeout(() => el.toast.classList.remove("is-on"), 2600);
  }

  /* ------------------------------------------------------------ 投入页 */
  const egfr = () => S.prot.accession === P.target.accession;

  function renderSubmit() {
    compute();
    const t = S.prot, c = P.sample.counts;
    $("#batchProt").innerHTML = `<b>${esc(t.gene)}</b> <span>${esc(t.name)} · ${esc(t.accession)} · 实测 ${t.measured} 条</span>`;
    $("#batchFacts").innerHTML = [
      ["抽取", `${c.measured} 个 + ${c.control} 个对照`],
      ["来源", `模型没见过的留出集，共 ${P.sample.pool_size} 个`],
      ["打分", "结合（KIBA 分数）· 毒性（12 个终点）"],
      ["可信度", `两侧各查一次，门限 ${fmt(P.threshold)}`],
      ["口袋", egfr() ? "有本地结构 1M17" : "没有本地结构，只给分数"],
    ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
    $("#runBtn").textContent = `抽 ${c.measured} 个来跑 · ${t.gene}`;
    $("#batchNote").textContent = `分子从模型没见过的留出集里抽；最后 ${c.control} 个是故意加的对照。`;
    $("#protChips").innerHTML = P.targets.slice(0, 10).map((x) =>
      `<li><button type="button" data-acc="${x.accession}" aria-pressed="${x.accession === t.accession}">${esc(x.gene)}<small>${x.measured}</small></button></li>`).join("");
    const a = ORDER.find((r) => r.trusted && r.segment !== "control") || ORDER[0];
    const b = ORDER.find((r) => !r.trusted && r.segment !== "control");
    $("#specPair").innerHTML = [a, b].filter(Boolean).map((r) => labelHTML(r, { spec: true })).join("");
  }

  function pickProtein(t) {
    S.prot = t;
    $("#protSearch").value = "";
    hideHits();
    renderSubmit();
  }
  function hideHits() { const h = $("#protHits"); h.hidden = true; h.innerHTML = ""; }
  function searchHits() {
    const q = $("#protSearch").value.trim().toLowerCase();
    const box = $("#protHits");
    if (!q) { hideHits(); return; }
    const m = P.targets.filter((t) => t.gene.toLowerCase().includes(q) || t.name.toLowerCase().includes(q) || t.accession.toLowerCase().includes(q)).slice(0, 8);
    box.hidden = false;
    box.innerHTML = m.length
      ? m.map((t, k) => `<button type="button" role="option" data-acc="${t.accession}" aria-selected="${k === 0}"><span><b>${esc(t.gene)}</b> <small>${esc(t.name)}</small></span><small>${t.measured} 条</small></button>`).join("")
      : `<p>没有匹配的蛋白</p>`;
  }

  function runStart() {
    if (S.running) return;
    const total = ROWS.length || P.rows().length;
    $("#runBtn").hidden = true;
    $("#runProg").hidden = false;
    $("#runCancel").focus();
    const dur = P.reduced() ? 200 : 1100, t0 = performance.now();
    const bar = $("#runBar"), txt = $("#runTxt");
    const run = { raf: 0 };
    S.running = run;
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 2);
      bar.style.transform = `scaleX(${e})`;
      txt.textContent = `已打完 ${Math.round(e * total)} / ${total}`;
      if (p < 1) { run.raf = requestAnimationFrame(tick); return; }
      runReset();
      S.enter = true; S.dirty = true;
      if (!egfr()) { S.prot = P.target; toast("原型只带 EGFR 的真实批次，这里显示 EGFR"); }
      P.go("results");
    };
    run.raf = requestAnimationFrame(tick);
  }
  function runReset() {
    if (S.running) cancelAnimationFrame(S.running.raf);
    S.running = null;
    $("#runBar").style.transform = "scaleX(0)";
    $("#runTxt").textContent = `已打完 0 / ${ROWS.length}`;
    $("#runProg").hidden = true;
    $("#runBtn").hidden = false;
  }

  /* ------------------------------------------------------------ 结果页 */
  function renderHead() {
    const t = P.tally(ROWS), tg = P.target;
    $("#resProt").textContent = `${tg.gene} · ${tg.name} · ${tg.accession} · ${t.n - t.controls} 个留出分子 + ${t.controls} 个对照`;
    if (!$("#verdict").firstElementChild) {
      $("#verdict").innerHTML = `<span class="n" data-t="n"></span> 个里 <span class="n ok" data-t="trusted"></span> 个两边都可信`;
      $("#tally").innerHTML = `
        <li><span class="cells"><span class="cell" data-ok="0" aria-hidden="true">毒</span></span><span>毒性侧不可信 <b data-t="toxOut"></b></span></li>
        <li><span class="cells"><span class="cell" data-ok="0" aria-hidden="true">合</span></span><span>结合侧不可信 <b data-t="affOut"></b></span></li>
        <li><span>没跑成 <b data-t="failed"></b></span></li>`;
      const a = P.abstention;
      $("#abst").innerHTML = `<h2>弃权后的 PR-AUC · 实测</h2><dl>
        <div class="hi"><dt>按离训练集远近弃权</dt><dd>${fmt(a.tanimoto_to_train, 4)}</dd></div>
        <div><dt>随机弃权</dt><dd>${fmt(a.random, 4)}</dd></div>
        <div><dt>按模型自己的把握弃权</dt><dd>${fmt(a.distance_from_half, 4)}</dd></div>
        <div><dt>不弃权</dt><dd>${fmt(a.full_coverage, 4)}</dd></div></dl>`;
    }
    $$("[data-t]", $("#pageResults")).forEach((n) => tween(n, t[n.dataset.t]));
  }

  function syncBar() {
    const thr = P.threshold;
    const rng = $("#thr");
    if (document.activeElement !== rng || Number(rng.value) !== thr) rng.value = thr;
    tween($("#thrVal"), thr, 2);
    $("#thrReset").hidden = thr === 0.4;
    $$("[data-sort]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.sort === S.sort)));
    $$("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === S.view)));
    $("#swOnly").setAttribute("aria-checked", String(S.only));
    $("#swMeas").setAttribute("aria-checked", String(S.meas));
  }

  let lastView = S.view;
  function renderResults() {
    compute();
    renderHead();
    syncBar();
    const list = shown();
    const none = S.only && list.length === 0;
    el.empty.hidden = !none;
    if (none) $("#emptyD").textContent = `门限 ${fmt(P.threshold)}：两侧的相似度都要达到它，现在一个也没有。`;
    const animateEnter = S.enter && !P.reduced();
    const viewChanged = lastView !== S.view;
    lastView = S.view;
    const build = () => {
      el.wall.className = "wall" + (S.view === "list" ? " wall--list" : "") + (S.view === "list" && S.meas ? " has-meas" : "");
      el.wall.setAttribute("role", S.view === "list" ? "list" : "group");
      el.wall.innerHTML = list.length ? wallHTML(list, animateEnter) : "";
    };
    if (animateEnter || !el.wall.firstChild) build();
    else flip(el.wall, build, { animate: !viewChanged });
    S.enter = false;
    $("#navMol").href = `#molecule/${S.lastOpen ?? (ORDER[0] && ORDER[0].i)}`;
  }

  let pend = false;
  function schedule() {
    if (pend) return;
    pend = true;
    requestAnimationFrame(() => {
      pend = false;
      if (!el.pResults.hidden) {
        renderResults();
        if (!el.focus.hidden && S.cur != null && BY.get(S.cur)) renderFocusLabel(BY.get(S.cur));
      } else S.dirty = true;
      if (!el.pSubmit.hidden) renderSpec();
    });
  }
  function renderSpec() { renderSubmit(); }

  function renderOne(i) {
    const r = BY.get(i);
    if (!r) return;
    const node = $(`[data-i="${i}"]`, el.wall);
    if (node) node.outerHTML = S.view === "list" ? rowHTML(r) : labelHTML(r);
    if (!el.focus.hidden && S.cur === i) renderFocusLabel(r);
  }

  function exportCSV() {
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const lines = [["名次", "编号", "SMILES", "结合KIBA", "最高毒性风险", "毒性侧相似度", "结合侧相似度", "两边都可信", "来源"].join(",")];
    ORDER.forEach((r) => lines.push([r.rank, r.id, q(r.smiles), r.bind ?? "", r.risk ?? "", r.tox?.sim ?? "", r.aff?.sim ?? "", r.trusted ? "是" : "否", r.segmentZh].join(",")));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    a.download = `xinggui-${P.target.gene}-t${fmt(P.threshold)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast(`已导出 ${ORDER.length} 行`);
  }

  /* ------------------------------------------------------------ 单体聚焦层 */
  function sideBlock(r, side) {
    const s = r[side];
    if (!s) return "";
    const thr = P.threshold, ok = s.ok;
    const nn = side === "tox" ? P.detail(r)?.nearest_training_neighbour : null;
    const idx = side === "tox" ? nn?.reference_index : r.raw.applicability_affinity?.nn_index;
    const size = nn?.reference_size;
    const near = idx != null ? `<p class="side__d" style="color:var(--ink-2)">${side === "tox" ? `毒性训练集${size ? ` ${size} 个` : ""}里最近的是 #${idx}` : `结合训练集里最近的是 #${idx}`}</p>` : "";
    return `<div class="side" data-ok="${ok ? 1 : 0}">
      <div class="side__top"><b>${cell(r, side)}${SIDE[side]}</b><span class="side__cmp">${fmt(s.sim)} <span>对 门限 ${fmt(thr)}</span></span></div>
      <span class="sim" style="--v:${s.sim};--t:${thr}" aria-hidden="true"><i></i><b></b></span>
      <p class="side__d">${ok ? "够近，这一侧的分数可以看" : `差 ${fmt(thr - s.sim)}：离训练集太远，别信`}</p>${near}</div>`;
  }

  function toxTable(r) {
    const v = veiled(r, "tox"), out = isOut(r, "tox");
    const eps = Object.keys(P.ENDPOINT_ZH);
    const rows = eps.map((k) => {
      const p = r.probs?.[k];
      const top = k === r.topEndpoint;
      return `<div class="tox__r${top && !v ? " top" : ""}"><span>${P.ENDPOINT_ZH[k]}<em>${k}</em></span>${v ? `<span class="meter" aria-hidden="true"></span><b>·</b>` : `${meter(p ?? 0)}<b>${P.pct(p)}</b>`}</div>`;
    }).join("");
    const veil = v ? `<div class="tox__veil"><button type="button" class="veil" data-reveal="${r.i}:tox">域外<small>毒性侧离训练集太远，点开看数字</small></button></div>` : "";
    return `<section class="tox${out && !v ? " tox--shown" : ""}"><div class="sec-h"><h3>12 个毒性终点</h3><small>${out && !v ? "校准后概率 · 域外，仅供参考" : "校准后概率"}</small></div>${veil}<div class="tox__list">${rows}</div></section>`;
  }

  function focusLabelHTML(r) {
    const tk = trustKey(r), ok = tk === "ok", d = r.desc;
    const verdict = r.error ? "没认出来" : ok ? "两边都可信" : "不可信";
    let h = `<section class="label label--big" data-trust="${tk}" aria-label="${r.id} 的标签">
      <header class="label__head"><div class="label__id"><span class="label__open"><span class="rk">${pad2(r.rank)}</span><span id="focusTitle">${r.id}</span></span>${segTag(r)}</div>${cells(r)}</header>
      <div class="smiles"><code title="${esc(r.smiles)}">${esc(r.smiles)}</code><button class="btn btn--bare btn--sq" type="button" data-copy aria-label="复制 SMILES">${ic("copy")}</button></div>
      <div class="sec-h"><h3>可信度</h3><b class="verdict-w" data-ok="${ok ? 1 : 0}">${verdict}</b></div>`;
    if (r.error) {
      h += `<div class="alert alert--err" style="margin-top:var(--s3)" role="note"><span class="alert__t">没认出来</span><span class="alert__d">这一行保留，不参与排序</span></div></section>`;
      return h;
    }
    h += sideBlock(r, "tox") + sideBlock(r, "aff");
    if (!ok) h += alertBox(r).replace('class="alert"', 'class="alert" style="margin-top:var(--s3)"');
    h += `<section class="pred"><div class="sec-h"><h3>预测</h3><button class="sw" type="button" role="switch" aria-checked="${S.meas}" data-meas><i aria-hidden="true">${ic("check", "ic--sm")}</i>揭晓实测值</button></div>
      <div class="pred__row"><div class="pred__top"><b>结合 · KIBA 分数</b>${gate(r, "aff", `<b class="num">${fmt(r.bind)}</b>`)}</div>${axis(r)}
        <p class="pred__cap">轴 ${fmt(AX.p1, 1)}–${fmt(AX.p99, 1)} · 中位 ${fmt(AX.median, 1)} · 浅带 = 四分位 ${fmt(AX.iqr[0], 1)}–${fmt(AX.iqr[1], 1)}</p></div>
      <div class="pred__row"><div class="pred__top"><b>最高毒性风险</b>${gate(r, "tox", `<b class="num">${P.pct(r.risk)}</b>`)}</div>${veiled(r, "tox") ? "" : meter(r.risk ?? 0)}
        <p class="pred__cap">${veiled(r, "tox") ? "域外，不给终点" : `最高的终点：${esc(r.topEndpointZh || "—")}（${esc(r.topEndpoint || "")}）`}</p></div>`;
    if (S.meas) {
      const diff = r.measured != null && r.bind != null && !veiled(r, "aff") ? `预测差 ${fmt(Math.abs(r.bind - r.measured))}` : r.measured == null ? "这个分子没有该靶点的实测" : "预测被遮住，不算差";
      h += `<div class="pred__row"><div class="pred__top"><b>实测</b><b class="num">${r.measured == null ? "无实测" : fmt(r.measured)}</b></div><p class="pred__cap">${diff}</p></div>`;
    }
    h += `</section>`;
    h += `<section class="comp"><div class="sec-h"><h3>计算</h3><small>RDKit 精确值，不是预测</small></div><dl>
      <div><dt>分子量</dt><dd>${fmt(d?.mol_weight, 1)} <small>Da</small></dd></div>
      <div><dt>cLogP</dt><dd>${fmt(d?.clogp, 2)}</dd></div>
      <div><dt>TPSA</dt><dd>${fmt(d?.tpsa, 1)} <small>Å²</small></dd></div></dl></section>`;
    h += toxTable(r) + `</section>`;
    return h;
  }

  function renderFocusLabel(r) {
    const box = $("#focusLabel");
    if (!box) return;
    const keep = el.scroll.scrollTop;
    box.innerHTML = focusLabelHTML(r);
    el.scroll.scrollTop = keep;
  }

  const VIZ_CAP = {
    "2d": "高亮的原子：对毒性预测贡献最大，遮掉它概率降得最多",
    "3d": "RDKit 生成的构象，拖动旋转，滚轮缩放",
    pocket: `${P.target.gene} ${P.D.pocket.pdb_id} 晶体结构，高亮的是共晶配体 ${P.D.pocket.ligand_resname}，不是这个分子`,
  };
  let stageTok = 0;
  async function mountStage(r) {
    const stage = $("#stage"); if (!stage) return;
    const tok = ++stageTok;
    $$("#vizTabs [data-tab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === S.tab)));
    $("#vizCap").textContent = VIZ_CAP[S.tab];
    if (S.tab === "2d") { stage.innerHTML = `<div class="mol" role="img" aria-label="${r.id} 的 2D 结构">${svgOf(r)}</div>`; return; }
    stage.innerHTML = `<div class="stage__note">正在取结构…</div>`;
    const host = document.createElement("div");
    host.className = "v3";
    try {
      stage.appendChild(host);
      const v = S.tab === "3d" ? await P.mount3D(host, r, { style: "stick" }) : await P.mountPocket(host);
      if (tok !== stageTok) return;
      if (!v) { stage.innerHTML = `<div class="stage__note">没有这个分子的 3D 构象</div>`; return; }
      stage.querySelector(".stage__note")?.remove();
    } catch (e) {
      if (tok !== stageTok) return;
      stage.innerHTML = `<div class="stage__note" style="color:var(--danger)">取不到结构，需要用 http 打开 <button class="link" type="button" data-retry>再试一次</button></div>`;
    }
  }

  function renderDock(r) {
    const box = $("#dock"); if (!box) return;
    if (!egfr()) { box.innerHTML = `<p class="dock__d">这个蛋白没有本地结构，只给分数</p>`; return; }
    const d = S.dock;
    if (d && d.i === r.i && !d.done) {
      box.innerHTML = `<div class="dock__row"><b>对接中</b><span id="dockT">0 / 47 秒</span></div><div class="dock__bar"><i id="dockBar"></i></div><div class="dock__row"><span class="dock__d">演示 12 倍速，真实约 47 秒</span><button class="btn" type="button" data-dock-cancel>取消</button></div>`;
    } else if (d && d.i === r.i && d.done) {
      box.innerHTML = `<span class="dock__done">${ic("check")}对接完成</span><p class="dock__d">原型不带位姿；真实后端会在口袋里画出它</p><button class="btn" type="button" data-dock>再对接一次</button>`;
    } else if (d && !d.done) {
      box.innerHTML = `<button class="btn" type="button" disabled>对接这个分子（约 47 秒）</button><p class="dock__d">正在对接 ${BY.get(d.i)?.id}，一次只能对接一个</p>`;
    } else {
      box.innerHTML = `<button class="btn" type="button" data-dock>对接这个分子（约 47 秒）</button>`;
    }
  }
  function dockStart(i) {
    dockStop();
    const t0 = performance.now(), SPEED = 12, TOTAL = 47;
    const d = (S.dock = { i, raf: 0, done: false });
    const tick = (now) => {
      if (S.dock !== d) return;
      const sec = Math.min(TOTAL, ((now - t0) / 1000) * SPEED);
      const bar = $("#dockBar"), t = $("#dockT");
      if (bar) bar.style.transform = `scaleX(${sec / TOTAL})`;
      if (t) t.textContent = `${Math.floor(sec)} / ${TOTAL} 秒`;
      if (sec < TOTAL) { d.raf = requestAnimationFrame(tick); return; }
      d.done = true;
      if (S.cur != null && BY.get(S.cur)) renderDock(BY.get(S.cur));
      toast(`${BY.get(i).id} 对接完成`);
    };
    d.raf = requestAnimationFrame(tick);
    renderDock(BY.get(i));
  }
  function dockStop() { if (S.dock) cancelAnimationFrame(S.dock.raf); S.dock = null; }

  function focusList() { const l = shown(); return l.some((r) => r.i === S.cur) ? l : ORDER; }

  function openFocus(i, dir = 0) {
    const r = BY.get(i);
    if (!r) { P.go("results"); return; }
    clearTimeout(S.closing); S.closing = null;
    const wasOpen = !el.focus.hidden && !el.focus.classList.contains("is-closing");
    const prev = S.cur;
    S.cur = i; S.lastOpen = i;
    el.focus.classList.remove("is-closing");
    if (!wasOpen) {
      el.focus.hidden = false;
      html.classList.add("is-locked");
      el.main.inert = true; el.rail.inert = true;
      S.returnFocus = document.activeElement;
    }
    // 外壳只建一次，换分子只换内容
    if (!$("#focusLabel")) {
      el.body.innerHTML = `<div id="focusLabel"></div><section class="viz"><div class="viz__top"><div class="seg" role="group" aria-label="结构视图" id="vizTabs"><button type="button" data-tab="2d" aria-pressed="true">2D</button><button type="button" data-tab="3d" aria-pressed="false">3D</button><button type="button" data-tab="pocket" aria-pressed="false"${egfr() ? "" : " disabled"}>口袋</button></div></div><div class="stage" id="stage"></div><p class="viz__cap" id="vizCap"></p><div class="dock" id="dock"></div></section>`;
    }
    renderFocusLabel(r);
    el.scroll.scrollTop = 0;
    mountStage(r);
    renderDock(r);
    const list = focusList(), idx = list.findIndex((x) => x.i === i);
    $("#fPos").textContent = `${pad2(idx + 1)} / ${list.length}`;
    $("#fPrev").disabled = idx <= 0;
    $("#fNext").disabled = idx >= list.length - 1;
    if (wasOpen && dir && !P.reduced() && prev !== i) {
      el.body.style.setProperty("--sx", dir > 0 ? "14px" : "-14px");
      el.body.classList.remove("swap"); void el.body.offsetWidth; el.body.classList.add("swap");
    }
    if (!wasOpen) requestAnimationFrame(() => { el.panel.setAttribute("tabindex", "-1"); el.panel.focus({ preventScroll: true }); });
  }

  function finishClose() {
    el.focus.hidden = true;
    el.focus.classList.remove("is-closing");
    html.classList.remove("is-locked");
    el.main.inert = false; el.rail.inert = false;
    stageTok++;
    $("#stage") && ($("#stage").innerHTML = "");
    S.closing = null;
  }
  function closeFocus() {
    if (el.focus.hidden || S.closing) return;
    const i = S.cur;
    el.focus.classList.add("is-closing");
    const done = () => {
      finishClose();
      const t = i != null && $(`[data-i="${i}"] .label__open`, el.wall);
      if (t && !el.pResults.hidden) { t.focus({ preventScroll: true }); t.closest("[data-i]").scrollIntoView({ block: "nearest" }); }
    };
    if (P.reduced()) done(); else S.closing = setTimeout(done, 150);
  }

  function step(dir) {
    const list = focusList(), idx = list.findIndex((x) => x.i === S.cur);
    const next = list[idx + dir];
    if (next) location.replace(`#molecule/${next.i}`);
  }

  /* ------------------------------------------------------------ 路由 */
  let prevPage = null;
  function onRoute({ page, arg }) {
    const p = page === "results" || page === "molecule" ? page : "submit";
    const res = p !== "submit";
    el.pSubmit.hidden = res;
    el.pResults.hidden = !res;
    if (!res) { if (!el.focus.hidden) { clearTimeout(S.closing); finishClose(); } renderSubmit(); }
    else if (S.dirty) { renderResults(); S.dirty = false; }
    if (p === "molecule") openFocus(arg ?? S.lastOpen ?? ORDER[0].i);
    else closeFocus();
    $$("[data-nav]").forEach((a) => (a.dataset.nav === p ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
    if (prevPage && prevPage !== p && p !== "molecule" && prevPage !== "molecule") window.scrollTo(0, 0);
    prevPage = p;
    document.title = ({ submit: "投入", results: "结果", molecule: "单体" })[p] + " · 星轨 · 分子筛选";
  }

  /* ------------------------------------------------------------ 事件 */
  document.addEventListener("click", (e) => {
    const t = e.target.closest("button, a, [data-reveal]");
    if (!t) { if (!e.target.closest(".search")) hideHits(); return; }
    if (t.dataset.reveal) { S.revealed.add(t.dataset.reveal); renderOne(Number(t.dataset.reveal.split(":")[0])); return; }
    if (t.matches("[data-sort]")) { S.sort = t.dataset.sort; renderResults(); return; }
    if (t.matches("[data-view]")) { S.view = t.dataset.view; renderResults(); return; }
    if (t.matches("[data-acc]")) { const x = P.targets.find((y) => y.accession === t.dataset.acc); if (x) pickProtein(x); return; }
    if (t.matches("[data-tab]")) { S.tab = t.dataset.tab; mountStage(BY.get(S.cur)); return; }
    if (t.matches("[data-retry]")) { mountStage(BY.get(S.cur)); return; }
    if (t.matches("[data-dock]")) { dockStart(S.cur); return; }
    if (t.matches("[data-dock-cancel]")) { dockStop(); renderDock(BY.get(S.cur)); toast("已取消对接"); return; }
    if (t.matches("[data-meas]")) { toggleMeas(); return; }
    if (t.matches("[data-copy]")) {
      const s = BY.get(S.cur).smiles;
      (navigator.clipboard ? navigator.clipboard.writeText(s) : Promise.reject()).then(() => toast("已复制 SMILES"), () => toast("复制失败，请手动选中"));
      return;
    }
    switch (t.id) {
      case "runBtn": runStart(); break;
      case "runCancel": runReset(); $("#runBtn").focus(); toast("已取消"); break;
      case "swOnly": S.only = !S.only; renderResults(); break;
      case "swMeas": toggleMeas(); break;
      case "exportBtn": exportCSV(); break;
      case "thrReset": case "emptyBtn": P.setThreshold(0.4); break;
      case "ownBtn": { const b = $("#ownBox"); b.hidden = !b.hidden; t.setAttribute("aria-expanded", String(!b.hidden)); if (!b.hidden) $("#ownText").focus(); break; }
      case "ownRun": toast("原型不接后端，仍用参照批"); break;
      case "fPrev": step(-1); break;
      case "fNext": step(1); break;
      case "fClose": P.go("results"); break;
    }
  });
  el.focus.addEventListener("click", (e) => { if (e.target.id === "focusScrim" || e.target === el.focus) P.go("results"); });

  function toggleMeas() {
    S.meas = !S.meas;
    syncBar();
    renderResults();
    if (!el.focus.hidden && BY.get(S.cur)) renderFocusLabel(BY.get(S.cur));
  }

  $("#thr").addEventListener("input", (e) => P.setThreshold(parseFloat(e.target.value)));
  P.onChange(schedule);
  $("#protSearch").addEventListener("input", searchHits);
  $("#protSearch").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { const f = $("#protHits [data-acc]"); if (f) pickProtein(P.targets.find((y) => y.accession === f.dataset.acc)); }
    if (e.key === "Escape") { e.stopPropagation(); $("#protSearch").value = ""; hideHits(); }
  });
  $("#ownText").addEventListener("input", (e) => { $("#ownRun").disabled = !e.target.value.trim(); });

  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" && e.target.type !== "range" || tag === "textarea") return;
    const open = !el.focus.hidden && !S.closing;
    if (open) {
      if (e.key === "Escape") { e.preventDefault(); P.go("results"); }
      else if (["ArrowLeft", "ArrowUp", "k", "K"].includes(e.key)) { e.preventDefault(); step(-1); }
      else if (["ArrowRight", "ArrowDown", "j", "J"].includes(e.key)) { e.preventDefault(); step(1); }
      else if (e.key === "r" || e.key === "R") toggleMeas();
      return;
    }
    if (!el.pResults.hidden && (e.key === "r" || e.key === "R") && tag !== "range") toggleMeas();
    if (!el.pSubmit.hidden && e.key === "/") { e.preventDefault(); $("#protSearch").focus(); }
  });

  /* ------------------------------------------------------------ 启动 */
  $$("[data-ev]").forEach((a) => { a.href = P.evidenceHref(); });
  compute();
  $("#thr").value = P.threshold;
  $("#thrVal").textContent = fmt(P.threshold, 2);
  runReset();
  P.onRoute(onRoute);
})();
