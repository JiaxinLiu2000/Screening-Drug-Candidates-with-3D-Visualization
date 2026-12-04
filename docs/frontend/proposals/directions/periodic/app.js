/*
 * 方向 periodic · 元素周期表 —— 交互与渲染。
 * 所有数字来自 window.P（shared/proto.js）；这里只负责「把分子排进表里」。
 *
 * 坐标：行 = 结合分段（锚定在参照分布上，上强），列 = 最高毒性风险段（左安全）。
 * 两侧都可信的才进主表；放不准的拆到表下（像镧系），对照另起一行。
 * 门限一变，格子在主表与表下之间飞过去（FLIP，只用 transform）。
 */
(() => {
  "use strict";
  const P = window.P;
  P.applyPalette("chalk");
  // 直接打开 #molecule/<i> 时，单体栏第一帧就该在位，不要从屏外滑进来。
  document.documentElement.classList.add("boot");
  requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove("boot")));
  const root = document.documentElement;
  // 深色配色里 RDKit 的 2D 图是黑线白底，需要反相；按 color-scheme 判断，不认配色名。
  if (/dark/.test(getComputedStyle(root).colorScheme)) root.classList.add("is-dark");

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmt = P.fmt;
  const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
  const AST = '<svg class="ic ast" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M5.1 8l13.8 8M18.9 8 5.1 16"/></svg>';
  const CUBE = '<svg class="ic p-s" viewBox="0 0 24 24" role="img" aria-label="有本地结构"><title>有本地结构</title><path d="M12 3 4.5 7.5v9L12 21l7.5-4.5v-9L12 3Zm0 9 7.5-4.5M12 12v9M12 12 4.5 7.5"/></svg>';
  const EP_SHORT = (k) => (k ? k.replace(/^(NR|SR)-/, "").replace("-gamma", "γ") : "");
  const VEIL = '<span class="veil">域外</span>';

  const HAS_STRUCT = P.target.accession === "P00533"; // 只有 EGFR 有本地结构
  const TOTAL = P.rows().length;
  const N_REQ = P.sample.n_requested;
  const N_CTRL = P.sample.counts.control;

  const S = {
    page: null, sort: "bind", only: false, reveal: false, sel: null, hover: null, tab: "2d",
    enter: true, protein: P.target.accession, q: "", run: null,
    cols: 0, mode: "", byId: new Map(), seq: [], place: new Map(), cells: [], rl: [], ch: [],
    vizKey: "", vizToken: 0, viewer: null, dockRun: null, docked: new Set(), legendKey: "", kb: false, restore: null,
  };
  const veilOpen = new Set();
  const tileEls = new Map();
  const mqPhone = matchMedia("(max-width: 699px)");
  const mqWide = matchMedia("(min-width: 1600px)");
  const mqDrawer = matchMedia("(min-width: 700px) and (max-width: 999px)");
  const reduced = P.reduced;

  /* ============================================================ 分段 */
  const AX = P.axis;
  const WITHIN = 0.6; // 参照分布 axis.within_0_6：中位 ±0.6
  const EDGES = [AX.median + WITHIN, AX.iqr[1], AX.median, AX.iqr[0]];
  const f1 = (v) => v.toFixed(1);
  const BINS = [
    { label: `≥ ${f1(EDGES[0])}`, sub: "远高于中位" },
    { label: `${f1(EDGES[1])}–${f1(EDGES[0])}`, sub: "高于常见范围" },
    { label: `${f1(EDGES[2])}–${f1(EDGES[1])}`, sub: "中位以上" },
    { label: `${f1(EDGES[3])}–${f1(EDGES[2])}`, sub: "中位以下" },
    { label: `< ${f1(EDGES[3])}`, sub: "低于常见范围" },
  ];
  const rowBin = (v) => { for (let k = 0; k < EDGES.length; k++) if (v >= EDGES[k]) return k; return EDGES.length; };
  const colBin = (v, cols) => Math.min(cols - 1, Math.max(0, Math.floor(v * cols + 1e-9)));
  const placed = (r) => !r.error && r.trusted && r.segment !== "control";

  /* ============================================================ 小工具 */
  let toastTimer = 0;
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.dataset.show = "true";
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.dataset.show = "false"; }, 2600);
  }
  const setHTML = (el, html) => { if (el._h !== html) { el._h = html; el.innerHTML = html; } };
  const setText = (el, t) => { t = String(t); if (el._t !== t) { el._t = t; el.textContent = t; } };

  const tweens = new WeakMap();
  function tween(el, to, digits = 0) {
    const prev = tweens.get(el);
    if (prev) cancelAnimationFrame(prev.raf);
    const from = prev ? prev.cur : (el.dataset.v == null ? to : Number(el.dataset.v));
    const done = () => { el.textContent = to.toFixed(digits); el.dataset.v = String(to); tweens.delete(el); };
    if (reduced() || from === to) return done();
    const t0 = performance.now(), st = { cur: from, raf: 0 };
    tweens.set(el, st);
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 200);
      st.cur = from + (to - from) * (1 - Math.pow(1 - k, 3));
      el.textContent = st.cur.toFixed(digits); el.dataset.v = String(st.cur);
      if (k < 1) st.raf = requestAnimationFrame(step); else done();
    };
    st.raf = requestAnimationFrame(step);
  }

  /* ============================================================ FLIP */
  function measure() {
    const m = new Map();
    tileEls.forEach((el, i) => { if (el.isConnected && el.getClientRects().length) m.set(i, el.getBoundingClientRect()); });
    tileEls.forEach((el) => el.getAnimations().forEach((a) => a.cancel()));
    return m;
  }
  function play(first) {
    if (!first || reduced() || !first.size) return;
    tileEls.forEach((el, i) => {
      if (!el.isConnected) return;
      const f = first.get(i), l = el.getBoundingClientRect();
      if (!f) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: EASE }); return; }
      const dx = f.left - l.left, dy = f.top - l.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 240, easing: EASE });
    });
  }
  function entrance() {
    if (reduced()) return;
    let n = 0;
    tileEls.forEach((el) => { /* DOM 顺序即阅读顺序，下面再按它排 */ });
    $$(".tile[data-i]", $("#board")).forEach((el) => {
      if (el.classList.contains("lg-demo") || !el.getClientRects().length) return;
      el.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
        { duration: 240, delay: Math.min(n * 12, 360), easing: EASE, fill: "backwards" });
      n++;
    });
  }

  /* ============================================================ 格子 */
  function getTile(i) {
    let el = tileEls.get(i);
    if (!el) {
      el = h("button", "tile", '<span class="t-rank"></span><span class="t-marks"><i class="mk"></i><i class="mk"></i></span><span class="t-id"></span><span class="t-score"></span><span class="t-ep"></span><span class="t-meas"></span>');
      el.type = "button"; el.dataset.i = i;
      const c = el.children;
      el._q = { rank: c[0], m0: c[1].children[0], m1: c[1].children[1], id: c[2], score: c[3], ep: c[4], meas: c[5] };
      tileEls.set(i, el);
    }
    return el;
  }
  function paint(el, r) {
    const q = el._q;
    const tx = !!(r.tox && !r.tox.ok), af = !!(r.aff && !r.aff.ok);
    const cls = `tile seg-${r.segment} ${r.error ? "is-err" : r.trusted ? "is-ok" : "is-no"}`;
    if (el.className !== cls) el.className = cls;
    setText(q.rank, r.rank); setText(q.id, r.id);
    const m0 = r.error ? "mk" : tx ? "mk no" : "mk ok", m1 = r.error ? "mk" : af ? "mk no" : "mk ok";
    if (q.m0.className !== m0) q.m0.className = m0;
    if (q.m1.className !== m1) q.m1.className = m1;
    setHTML(q.score, r.error ? "没认出来" : af ? VEIL : fmt(r.bind, 2));
    setHTML(q.ep, r.error ? "" : tx ? VEIL : EP_SHORT(r.topEndpoint));
    setText(q.meas, S.reveal ? (r.measured != null ? "实测 " + fmt(r.measured, 2) : "无实测") : "");
    el.setAttribute("aria-label", r.error ? `${r.id}，没认出来`
      : `${r.id}，第 ${r.rank} 名，结合 ${af ? "域外" : fmt(r.bind, 2)}，最高风险 ${tx ? "域外" : fmt(r.risk, 2)}，毒性侧${tx ? "不可信" : "可信"}，结合侧${af ? "不可信" : "可信"}`);
  }

  /* ============================================================ 主表骨架 */
  function buildTable(cols) {
    const t = $("#table"); t.replaceChildren();
    S.cells = []; S.rl = []; S.ch = [];
    const f = document.createDocumentFragment();
    f.append(h("div", "corner", `<b>结合分 ↓</b><span>最高毒性风险 →</span>`));
    for (let c = 0; c < cols; c++) {
      const e = h("div", "ch", ((c) / cols).toFixed(cols > 10 ? 2 : 1));
      e.title = `最高毒性风险 ${(c / cols).toFixed(2)} 起`;
      S.ch.push(e); f.append(e);
    }
    for (let r = 0; r < BINS.length; r++) {
      const rl = h("div", "rl", `<b>${BINS[r].label}</b><span>${BINS[r].sub}</span>`);
      S.rl.push(rl); f.append(rl);
      S.cells[r] = [];
      for (let c = 0; c < cols; c++) { const cell = h("div", "cell"); S.cells[r][c] = cell; f.append(cell); }
      if (r === 2) f.append(h("div", "med", `<span>参照中位 ${f1(AX.median)} · 常见范围 ${f1(AX.iqr[0])}–${f1(AX.iqr[1])}</span>`));
    }
    f.append(h("div", "conn", AST));
    t.append(f);
  }

  /* ============================================================ 结果页渲染 */
  const effSel = () => (S.sel != null ? S.sel : (mqWide.matches && S.page === "results" && S.seq[0] ? S.seq[0].i : null));
  const selRow = () => { const i = effSel(); return i == null ? null : S.byId.get(i) || null; };

  function render({ animate = true } = {}) {
    if (S.page !== "results") return;
    const phone = mqPhone.matches;
    const board = $("#board");
    const cols = phone ? 10 : (board.clientWidth >= 1720 ? 20 : 10);
    const mode = phone ? "list" : "table";
    const rebuilt = cols !== S.cols || mode !== S.mode;
    board.style.setProperty("--cols", cols);
    if (cols !== S.cols) { S.cols = cols; buildTable(cols); }
    S.mode = mode;
    const first = animate && !rebuilt && !S.enter ? measure() : (tileEls.forEach((el) => el.getAnimations().forEach((a) => a.cancel())), null);

    const thr = P.threshold;
    const all = P.ranked(S.sort);
    S.byId = new Map(all.map((r) => [r.i, r]));
    const tl = P.tally(all);
    let main = all.filter(placed);
    let loose = all.filter((r) => r.segment !== "control" && !placed(r));
    let ctrl = all.filter((r) => r.segment === "control");
    if (S.only) { loose = []; ctrl = ctrl.filter((r) => r.trusted && !r.error); }
    all.forEach((r) => paint(getTile(r.i), r));
    board.dataset.reveal = S.reveal;

    S.place = new Map();
    main.forEach((r) => S.place.set(r.i, { row: rowBin(r.bind), col: colBin(r.risk, cols) }));
    const order = (a, b) => (S.place.get(a.i).row - S.place.get(b.i).row)
      || (phone ? 0 : S.place.get(a.i).col - S.place.get(b.i).col) || a.rank - b.rank;
    const mainSeq = main.slice().sort(order);
    S.seq = [...mainSeq, ...loose, ...ctrl];

    if (!phone) {
      S.cells.forEach((row) => row.forEach((c) => c.replaceChildren()));
      mainSeq.forEach((r) => { const p = S.place.get(r.i); S.cells[p.row][p.col].append(tileEls.get(r.i)); });
      // 没有格子的行收窄：稀疏时表不至于撑出一屏的空位；有格子的行保持整高。
      BINS.forEach((_, k) => {
        const slim = !mainSeq.some((r) => S.place.get(r.i).row === k);
        S.rl[k].classList.toggle("slim", slim); S.cells[k].forEach((c) => c.classList.toggle("slim", slim));
      });
      $("#flow-loose").replaceChildren(...loose.map((r) => tileEls.get(r.i)));
      $("#flow-ctrl").replaceChildren(...ctrl.map((r) => tileEls.get(r.i)));
      $("#g-loose").hidden = S.only;
      $("#g-ctrl").hidden = !ctrl.length;
      setText($("#gl-n"), loose.length); setText($("#gc-n"), ctrl.length);
      const empty = main.length === 0;
      $("#empty").hidden = !empty;
      if (empty) {
        setText($("#empty-t"), `门限 ${fmt(thr, 2)} 下，没有分子两边都可信`);
        setText($("#empty-s"), S.only ? "只看可信已开，没有可显示的分子" : "放不准的都在表下面");
        $("#empty-reset").hidden = Math.abs(thr - 0.4) < 1e-9; $("#empty-all").hidden = !S.only;
      }
      $("#listview").replaceChildren();
    } else {
      $("#empty").hidden = true;
      buildList(main, loose, ctrl, thr);
    }

    // 裁决头
    tween($("#v-trusted"), tl.trusted);
    setText($("#v-n"), tl.n);
    tween($("#s-tox"), tl.toxOut); tween($("#s-aff"), tl.affOut); tween($("#s-fail"), tl.failed);

    // 门限控件
    const r = $("#thr-r");
    if (Number(r.value) !== thr) r.value = thr;
    tween($("#thr-v"), thr, 2);
    $("#thr-minus").disabled = thr <= 0; $("#thr-plus").disabled = thr >= 0.9;

    // 目标蛋白格
    renderTarget();
    $$("#sort button").forEach((b) => b.setAttribute("aria-checked", b.dataset.sort === S.sort));
    $("#t-only").setAttribute("aria-checked", S.only); $("#t-reveal").setAttribute("aria-checked", S.reveal);

    if (S.enter) { requestAnimationFrame(entrance); S.enter = false; } else play(first);
    selectionChanged({ keepViz: true });
  }

  function buildList(main, loose, ctrl, thr) {
    const lv = $("#listview"); lv.replaceChildren();
    const s1 = h("section", "lv-sec", `<h2>两边都可信 <b style="color:var(--ink)">${main.length}</b></h2>`);
    if (!main.length) {
      s1.append(h("p", "", `门限 ${fmt(thr, 2)} 下，没有分子两边都可信`));
    } else {
      BINS.forEach((b, k) => {
        const items = main.filter((r) => S.place.get(r.i).row === k);
        if (!items.length) return;
        const bin = h("div", "lv-bin", `<h3>${b.label}<span>${b.sub}</span></h3>`);
        const g = h("div", "lv-grid"); g.append(...items.map((r) => tileEls.get(r.i))); bin.append(g); s1.append(bin);
      });
    }
    lv.append(s1);
    if (!S.only) {
      const s2 = h("section", "lv-sec", `<h2>${AST}放不准的 <b>${loose.length}</b></h2><p>排不上位置，别信</p>`);
      const g = h("div", "lv-grid"); g.append(...loose.map((r) => tileEls.get(r.i))); s2.append(g); lv.append(s2);
    }
    if (ctrl.length) {
      const s3 = h("section", "lv-sec", `<h2>对照 <b style="color:var(--ink)">${ctrl.length}</b></h2><p>我们故意加的</p>`);
      const g = h("div", "lv-grid"); g.append(...ctrl.map((r) => tileEls.get(r.i))); s3.append(g); lv.append(s3);
    }
  }

  function renderTarget() {
    const t = P.target, el = $("#target");
    setHTML(el, `<span class="p-n">${t.measured}</span><span class="p-g">${esc(t.gene)}</span><span class="p-name" title="${esc(t.name)} · ${t.accession}">${esc(t.name)}</span>`);
    el.title = `${t.gene} · ${t.accession} · 实测 ${t.measured} 条`;
  }

  /* ============================================================ 图例（墙图右上的那张「说明」） */
  const axisHTML = (v) => {
    const pos = P.bindPos(v), lo = P.bindPos(AX.iqr[0]), hi = P.bindPos(AX.iqr[1]), m = P.bindPos(AX.median);
    return `<span class="mini-axis" role="img" aria-label="在参照分布上的位置"><i class="q" style="left:${lo * 100}%;width:${(hi - lo) * 100}%"></i><i class="m" style="left:${m * 100}%"></i><i class="p" style="left:${pos * 100}%"></i></span>`;
  };
  const trustRows = (r) => {
    const thr = P.threshold;
    const side = (name, s) => !s ? "" : `<div class="row"><i class="mk ${s.ok ? "ok" : "no"}"></i><span class="${s.ok ? "" : "no"}">${name} ${fmt(s.sim, 2)} ${s.ok ? "≥" : "<"} ${fmt(thr, 2)}</span></div>`;
    return side("毒性侧", r.tox) + side("结合侧", r.aff)
      + (r.error ? '<div class="row no">没认出这个分子</div>' : r.trusted ? "" : '<div class="row no">离训练集太远，别信</div>')
      + '<div class="lg-hint go">点一下看详情</div>';
  };
  function renderLegend() {
    const lg = $("#legend");
    const r = S.byId.get(S.hover != null ? S.hover : effSel());
    const key = r ? `${r.i}|${P.threshold}|${S.reveal}|${S.sort}` : "idle";
    if (key === S.legendKey) return;
    S.legendKey = key;
    let html;
    if (!r) {
      html = `<div class="lg-key">
        <div class="tile lg-demo seg-measured is-ok" role="img" aria-label="格子示意">
          <span class="t-rank">名次</span><span class="t-marks"><i class="mk ok"></i><i class="mk no"></i></span>
          <span class="t-id">编号</span><span class="t-score">结合分</span><span class="t-ep">毒性终点</span>
        </div>
        <ul class="lg-rules">
          <li><b>竖向</b>结合分，上面强</li>
          <li><b>横向</b>最高毒性风险，左边安全</li>
          <li><b>右上两格</b>左毒性侧，右结合侧</li>
          <li><b>实心</b>可信 <b>虚线空心</b>不可信</li>
          <li><b>虚线格</b>放不准，排在表下</li>
          <li><b>底色</b><span class="sw m"></span>主体 <span class="sw f"></span>补足 <span class="sw c"></span>对照</li>
        </ul></div>`;
    } else {
      const af = r.aff && !r.aff.ok, tx = r.tox && !r.tox.ok;
      html = `<div class="lg-hit">
        <div class="lg-sym"><span class="r">第 ${r.rank} 名</span><b>${r.id}</b><span class="s">${r.segment === "control" ? "对照 · 我们故意加的" : r.segmentZh}</span></div>
        <dl class="lg-nums">
          <div><dt>结合分</dt><dd>${r.error ? "—" : af ? VEIL : fmt(r.bind, 2)}</dd>${r.error || af ? "" : axisHTML(r.bind)}</div>
          <div><dt>最高风险</dt><dd>${r.error ? "—" : tx ? VEIL : fmt(r.risk, 2)}</dd>${r.error || tx ? "" : `<small>${esc(r.topEndpointZh || "")}</small>`}</div>
          ${S.reveal ? `<div><dt>实测</dt><dd>${r.measured != null ? fmt(r.measured, 2) : "无实测"}</dd></div>` : ""}
        </dl>
        <div class="lg-trust">${trustRows(r)}</div></div>`;
    }
    lg.replaceChildren(h("div", "", html));
  }
  function setHover(i) {
    if (S.hover === i) return;
    S.hover = i;
    $$(".hot", $("#table")).forEach((e) => e.classList.remove("hot"));
    const p = i != null && S.place.get(i);
    if (p) { S.rl[p.row]?.classList.add("hot"); S.ch[p.col]?.classList.add("hot"); S.cells[p.row][p.col].classList.add("hot"); }
    renderLegend();
  }

  /* ============================================================ 单体栏 */
  const veiled = (r, key) => { const s = key === "tox" ? r.tox : r.aff; return !!(s && !s.ok) && !veilOpen.has(r.i + key); };
  const veilBtn = (key, what) => `<button type="button" class="veil-btn" data-veil="${key}">域外<small>${what} · 点开看数</small></button>`;

  function sideHTML(r, key) {
    const s = key === "tox" ? r.tox : r.aff, name = key === "tox" ? "毒性侧" : "结合侧", thr = P.threshold;
    if (!s) return `<div class="side"><div class="side-h">${name}<span class="v">—</span></div></div>`;
    const ok = s.ok, L = `--l:${thr * 100}%`;
    return `<div class="side ${ok ? "ok" : "no"}">
      <div class="side-h"><i class="mk ${ok ? "ok" : "no"}"></i>${name}<span class="v">${fmt(s.sim, 2)} ${ok ? "≥" : "<"} ${fmt(thr, 2)}</span></div>
      <div class="gauge" role="img" aria-label="${name}距离 ${fmt(s.sim, 2)}，门限 ${fmt(thr, 2)}"><i class="f" style="width:${s.sim * 100}%"></i><i class="t" style="left:${thr * 100}%"></i><span class="tl" style="${L}">门限 ${fmt(thr, 2)}</span><i class="p" style="left:${s.sim * 100}%"></i></div>
      <p class="side-t">${ok ? "离训练集够近，可信" : "离训练集太远，别信"}</p></div>`;
  }
  function readHTML(r) {
    if (r.error) return `<div class="side no"><div class="side-h"><i class="mk no"></i>没认出这个分子</div><p class="side-t">这一行保留在原位，不参与排序</p></div>`;
    const d = r.desc || {};
    const bindV = veiled(r, "aff"), riskV = veiled(r, "tox");
    const meas = S.reveal
      ? `<span class="meas">${r.measured != null ? `实测 ${fmt(r.measured, 2)} · 差 ${fmt(Math.abs(r.bind - r.measured), 2)}` : "无实测"}</span>` : "";
    return `${sideHTML(r, "tox")}${sideHTML(r, "aff")}
      <div class="nums">
        <div class="pred"><h3>预测<small>有误差，别当成精确值</small></h3>
          <dl class="pred-grid">
            <div class="pn"><dt>结合分 · KIBA</dt><dd>${bindV ? veilBtn("aff", "结合侧离训练集太远") : `<span class="ap">≈</span>${fmt(r.bind, 2)}`}</dd>${bindV ? "" : axisHTML(r.bind) + "<small>参照分布上的位置</small>"}${meas}</div>
            <div class="pn"><dt>最高毒性风险</dt><dd>${riskV ? veilBtn("tox", "毒性侧离训练集太远") : `<span class="ap">≈</span>${fmt(r.risk, 2)}`}</dd>${riskV ? "" : `<small>${esc(r.topEndpointZh || "")}</small>`}</div>
          </dl></div>
        <div class="comp"><h3>计算<small>精确值，不是预测</small></h3>
          <dl class="comp-grid"><div><dt>分子量</dt><dd>${fmt(d.mol_weight, 1)}</dd></div><div><dt>cLogP</dt><dd>${fmt(d.clogp, 2)}</dd></div><div><dt>TPSA</dt><dd>${fmt(d.tpsa, 1)}</dd></div></dl></div>
      </div>`;
  }
  function toxHTML(r) {
    if (r.error || !r.probs) return "";
    const bad = !!(r.tox && !r.tox.ok), open = veilOpen.has(r.i + "tox");
    const list = Object.entries(r.probs).filter(([, v]) => v != null).sort((a, b) => b[1] - a[1]);
    const banner = !bad ? "" : open
      ? `<button type="button" class="veil-banner is-open" data-veil="tox">已展开<span>这 12 个数别信 · 点一下收起</span></button>`
      : `<button type="button" class="veil-banner" data-veil="tox">域外<span>毒性侧离训练集太远 · 点开看数</span></button>`;
    return `<h3>12 个毒性终点<small>校准后的概率</small></h3>${banner}
      <ul class="eps" data-veil="${!bad ? "none" : open ? "open" : "closed"}">${list.map(([k, v], n) =>
        `<li class="ep${n === 0 ? " top" : ""}" title="${k}"><span class="n">${esc(P.ENDPOINT_ZH[k] || k)}</span><span class="bar2"><i style="transform:scaleX(${Math.max(0, Math.min(1, v))})"></i></span><span class="v">${bad && !open ? "域外" : Math.round(v * 100) + "%"}</span></li>`).join("")}</ul>`;
  }

  function renderDock() {
    const r = selRow(), dock = $("#dock"), open = S.page === "results" && !!r;
    const wasOpen = dock.dataset.open === "true";
    dock.dataset.open = open; dock.inert = !open;
    root.dataset.dock = open ? "open" : "closed";
    $("#scrim").dataset.show = open && mqDrawer.matches;
    if (!open) return;
    setText($("#d-rank"), `第 ${r.rank} 名`);
    setText($("#d-id"), r.id);
    const seg = $("#d-seg"); setText(seg, r.segment === "control" ? "对照 · 我们故意加的" : r.segmentZh); seg.dataset.seg = r.segment;
    setText($("#d-smiles"), r.smiles); $("#d-smiles").title = r.smiles;
    const idx = S.seq.findIndex((x) => x.i === r.i);
    $("#d-prev").disabled = idx <= 0; $("#d-next").disabled = idx === S.seq.length - 1;
    setHTML($("#d-read"), readHTML(r));
    setHTML($("#d-tox"), toxHTML(r));
    mountViz(r);
    renderDockRun(r);
    if (!wasOpen && (mqPhone.matches || mqDrawer.matches) && !S.kb) requestAnimationFrame(() => $("#d-close").focus({ preventScroll: true }));
  }

  function disposeViewer() {
    const v = S.viewer; S.viewer = null;
    if (!v) return;
    try {
      const c = v.getCanvas && v.getCanvas();
      v.clear && v.clear();
      const gl = c && (c.getContext("webgl2") || c.getContext("webgl"));
      gl && gl.getExtension("WEBGL_lose_context") && gl.getExtension("WEBGL_lose_context").loseContext();
    } catch { /* 视图已经被摘掉了 */ }
  }
  async function mountViz(r) {
    const key = `${r.i}|${S.tab}`;
    if (key === S.vizKey) return;
    S.vizKey = key;
    const viz = $("#viz"), cap = $("#viz-cap"), token = ++S.vizToken;
    disposeViewer();
    $$("#d-tabs button").forEach((b) => b.setAttribute("aria-checked", b.dataset.tab === S.tab));
    const note = (t) => { viz.dataset.state = "note"; viz.innerHTML = `<p class="viz-note">${t}</p>`; };
    if (r.error) { cap.textContent = ""; return note("没有结构"); }
    if (S.tab === "2d") {
      const d = P.detail(r);
      viz.dataset.state = "2d";
      if (d && d.svg) viz.innerHTML = d.svg.replace(/<\?xml[^>]*\?>/, ""); else note("没有结构图");
      cap.textContent = "高亮的原子来自毒性模型的归因";
    } else if (S.tab === "3d") {
      cap.textContent = "RDKit 生成的构象，可拖动旋转";
      viz.innerHTML = ""; viz.dataset.state = "loading";
      try {
        const v = await P.mount3D(viz, r, { style: "stick" });
        if (token !== S.vizToken) { S.viewer = v; disposeViewer(); return; }
        S.viewer = v; if (!v) note("没有 3D 构象");
      } catch { if (token === S.vizToken) note("3D 取不到，再试一次"); }
    } else {
      if (!HAS_STRUCT) { cap.textContent = ""; return note("这个蛋白没有本地结构，只给分数"); }
      cap.textContent = "1M17 晶体里的口袋，亮色是它自带的配体 AQ4";
      viz.innerHTML = ""; viz.dataset.state = "loading";
      try {
        const v = await P.mountPocket(viz);
        if (token !== S.vizToken) { S.viewer = v; disposeViewer(); return; }
        S.viewer = v;
      } catch { if (token === S.vizToken) note("口袋取不到，要用 http 打开"); }
    }
  }

  /* 对接：演示进度，可取消（真实约 47 秒，这里 6 秒走完） */
  function renderDockRun(r) {
    const box = $("#dockrun");
    if (!HAS_STRUCT) return setHTML(box, '<p class="dr-n">这个蛋白没有本地结构，只给分数</p>');
    const run = S.dockRun && S.dockRun.i === r.i ? S.dockRun : null;
    if (run) {
      if (box._h !== "run") { box._h = "run"; box.innerHTML = '<div class="dr-row"><div class="dr-bar"><i></i></div><span class="dr-t">对接中 0%</span><button class="btn" type="button" data-act="dock-cancel">取消</button></div><p class="dr-n">演示速度，真实约 47 秒</p>'; }
      return;
    }
    setHTML(box, `<button class="btn" type="button" data-act="dock">${S.docked.has(r.i) ? "再对接一次" : "对接这个分子（约 47 秒）"}</button>${r.segment === "control" ? '<p class="dr-n">对照分子，对接只作演示</p>' : ""}`);
  }
  function startDock() {
    const r = selRow(); if (!r || S.dockRun) return;
    const run = S.dockRun = { i: r.i, raf: 0 };
    const t0 = performance.now();
    renderDockRun(r);
    const step = (now) => {
      if (S.dockRun !== run) return;
      const k = Math.min(1, (now - t0) / 6000), box = $("#dockrun");
      const bar = $(".dr-bar i", box), t = $(".dr-t", box);
      if (bar) bar.style.transform = `scaleX(${k})`;
      if (t) t.textContent = `对接中 ${Math.round(k * 100)}%`;
      if (k < 1) { run.raf = requestAnimationFrame(step); return; }
      S.dockRun = null; S.docked.add(run.i);
      toast(`${S.byId.get(run.i)?.id || ""} 对接完成（演示，没有真实姿势）`);
      const cur = selRow(); if (cur) renderDockRun(cur);
    };
    run.raf = requestAnimationFrame(step);
  }
  function cancelDock(silent) {
    if (!S.dockRun) return;
    cancelAnimationFrame(S.dockRun.raf); S.dockRun = null;
    const r = selRow(); if (r) renderDockRun(r);
    if (!silent) toast("已取消对接");
  }

  /* ============================================================ 选中 */
  function selectionChanged({ keepViz = false } = {}) {
    const cur = effSel();
    if (S.dockRun && S.dockRun.i !== cur) cancelDock(true);
    tileEls.forEach((el, i) => el.setAttribute("aria-pressed", i === cur));
    renderLegend();
    renderDock();
  }
  function goMol(i, kb) { S.kb = !!kb; P.go("molecule", i); }
  function step(d) {
    if (S.page !== "results" || !S.seq.length) return;
    const idx = S.seq.findIndex((r) => r.i === effSel());
    const nx = idx === -1 ? 0 : idx + d;
    if (nx < 0 || nx >= S.seq.length) return;
    goMol(S.seq[nx].i, true);
  }
  function closeDock() {
    if (mqWide.matches || S.sel == null) return;
    S.restore = S.sel; P.go("results");
  }

  /* ============================================================ 投入页 */
  function renderProteins() {
    const q = S.q.trim().toLowerCase();
    const list = q ? P.targets.filter((t) => [t.gene, t.name, t.accession].some((x) => String(x).toLowerCase().includes(q))) : P.targets;
    const shown = list.slice(0, 10);
    $("#ptiles").innerHTML = shown.map((t) =>
      `<button type="button" class="ptile" role="radio" aria-checked="${t.accession === S.protein}" data-acc="${t.accession}" aria-label="${esc(t.gene)}，实测 ${t.measured} 条" title="${esc(t.name)} · ${t.accession}"><span class="p-n">${t.measured}</span><span class="p-g">${esc(t.gene)}</span><span class="p-name">${esc(t.name)}</span>${t.accession === "P00533" ? CUBE : ""}</button>`).join("");
    $("#pick-foot").textContent = q
      ? (list.length ? `${list.length} 个匹配${list.length > 10 ? "，显示前 10 个" : ""}` : "没有匹配")
      : `左上角是实测条数 · 共 ${P.targets.length} 个蛋白，搜索可找其他`;
  }
  const geneOf = () => (P.D.targets.targets.find((t) => t.accession === S.protein) || P.target).gene;
  function setProtein(acc) { S.protein = acc; $$(".ptile").forEach((b) => b.setAttribute("aria-checked", b.dataset.acc === acc)); $("#run-gene").textContent = geneOf(); }

  function buildPreview() {
    const cols = 10, rows = BINS.length;
    const main = $("#pv-main"), flow = $("#pv-flow"), ctrl = $("#pv-ctrl");
    main.replaceChildren(...Array.from({ length: rows * cols }, () => h("div", "pv-cell", '<i class="pv-dot"></i>')));
    flow.replaceChildren(...Array.from({ length: 20 }, () => h("i", "pv-sq")));
    ctrl.replaceChildren(...Array.from({ length: N_CTRL }, () => h("i", "pv-sq")));
    S.pv = null;
  }
  // 开跑时按真实结果摆好示意：打到哪一个，就点亮它在表里（或表下）的位置。
  function armPreview() {
    const rows = P.rows(), cols = 10;
    const cells = $$(".pv-dot", $("#pv-main"));
    const loose = rows.filter((r) => r.segment !== "control" && !placed(r)), ctrl = rows.filter((r) => r.segment === "control");
    $("#pv-flow").replaceChildren(...loose.map(() => h("i", "pv-sq")));
    $("#pv-ctrl").replaceChildren(...ctrl.map(() => h("i", "pv-sq")));
    const lsq = $$(".pv-sq", $("#pv-flow")), csq = $$(".pv-sq", $("#pv-ctrl"));
    cells.forEach((c) => c.classList.remove("on"));
    const items = [];
    rows.forEach((r) => {
      if (placed(r)) items.push({ i: r.i, el: cells[rowBin(r.bind) * cols + colBin(r.risk, cols)] });
    });
    loose.forEach((r, k) => items.push({ i: r.i, el: lsq[k] }));
    ctrl.forEach((r, k) => items.push({ i: r.i, el: csq[k] }));
    items.sort((a, b) => a.i - b.i);
    S.pv = items;
  }
  function startRun() {
    if (S.run) return;
    const btn = $("#run-btn"), label = $("#run-label"), fill = $(".run-fill", btn);
    armPreview();
    const run = S.run = { raf: 0 }, t0 = performance.now();
    btn.dataset.running = "true"; btn.setAttribute("aria-busy", "true");
    $("#run-cancel").hidden = false; $("#own-btn").hidden = true; $("#own-panel").hidden = true;
    $(".pick").inert = true;
    const tick = (now) => {
      if (S.run !== run) return;
      const k = Math.min(1, (now - t0) / 1000), n = Math.round(TOTAL * k);
      label.textContent = `已打完 ${n} / ${TOTAL}`;
      fill.style.transform = `scaleX(${k})`;
      S.pv.forEach((it, idx) => it.el.classList.toggle("on", idx < n));
      if (k < 1) { run.raf = requestAnimationFrame(tick); return; }
      finishRun(true);
    };
    run.raf = requestAnimationFrame(tick);
  }
  function resetRunUI() {
    const btn = $("#run-btn");
    btn.dataset.running = "false"; btn.removeAttribute("aria-busy");
    $("#run-label").innerHTML = `抽 ${N_REQ} 个来跑 · <b id="run-gene">${esc(geneOf())}</b>`;
    $(".run-fill", btn).style.transform = "scaleX(0)";
    $("#run-cancel").hidden = true; $("#own-btn").hidden = false; $(".pick").inert = false;
  }
  function finishRun(ok) {
    cancelAnimationFrame(S.run.raf); S.run = null;
    resetRunUI();
    if (ok) {
      S.enter = true;
      if (S.protein !== P.target.accession) toast(`原型只带了 ${P.target.gene} 的真实批次，这里按 ${P.target.gene} 显示`);
      P.go("results");
    } else { $$(".pv-dot, .pv-sq").forEach((e) => e.classList.remove("on")); toast("已取消"); }
  }

  /* ============================================================ 页面与路由 */
  function showPage(p) {
    $("#pg-submit").hidden = p !== "submit";
    $("#pg-results").hidden = p !== "results";
    root.dataset.page = p;
    document.title = p === "submit" ? "投入 · 星轨" : "结果 · 星轨";
  }
  // 开场内容必须先于路由就位：路由会立刻渲染结果页，要用到下面这些节点。
  $("#chip-gene").textContent = P.target.gene;
  $("#sub-note").textContent = `分子从模型没见过的留出集里抽，最后 ${N_CTRL} 个是故意加的对照`;
  $("#run-label").innerHTML = `抽 ${N_REQ} 个来跑 · <b id="run-gene">${esc(P.target.gene)}</b>`;
  $("#v-sides").innerHTML = '<span class="no">毒性侧 <b id="s-tox">0</b> 个不可信</span><span class="no">结合侧 <b id="s-aff">0</b> 个不可信</span><span>没跑成 <b id="s-fail">0</b></span>';
  renderProteins();
  buildPreview();
  P.onRoute(({ page, arg }) => {
    const was = S.page;
    if (page === "results" || page === "molecule") {
      S.page = "results"; showPage("results");
      const ok = page === "molecule" && arg != null && P.D.screen.rows.some((r) => r.input_index === arg);
      const prev = S.sel; S.sel = ok ? arg : null;
      if (was !== "results") { S.cols = 0; S.legendKey = ""; render({ animate: false }); }
      else if (prev !== S.sel) { selectionChanged(); }
      const sel = effSel();
      if (sel != null && prev !== S.sel) {
        const el = tileEls.get(sel);
        if (el && el.isConnected) {
          if (S.kb) el.focus({ preventScroll: true });
          el.scrollIntoView({ block: "nearest", behavior: reduced() ? "auto" : "smooth" });
        }
      }
      if (S.sel == null && S.restore != null) { const el = tileEls.get(S.restore); el && el.isConnected && el.focus({ preventScroll: true }); }
      S.restore = null; S.kb = false;
    } else {
      S.page = "submit"; showPage("submit"); S.sel = null; cancelDock(true); renderDock();
      if (was && was !== "submit") window.scrollTo(0, 0);
    }
  });

  /* ============================================================ 事件 */
  const board = $("#board");
  board.addEventListener("click", (e) => {
    const t = e.target.closest(".tile[data-i]");
    if (t && !t.classList.contains("lg-demo")) goMol(Number(t.dataset.i), false);
  });
  board.addEventListener("mouseover", (e) => { const t = e.target.closest(".tile[data-i]"); if (t) setHover(Number(t.dataset.i)); });
  board.addEventListener("mouseout", (e) => { if (e.target.closest(".tile[data-i]") && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest(".tile[data-i]"))) setHover(null); });
  board.addEventListener("focusin", (e) => { const t = e.target.closest(".tile[data-i]"); if (t) setHover(Number(t.dataset.i)); });
  board.addEventListener("focusout", (e) => { if (e.target.closest(".tile[data-i]")) setHover(null); });

  let queued = 0;
  const queueRender = () => { if (queued) return; queued = requestAnimationFrame(() => { queued = 0; render(); }); };
  P.onChange(() => { S.legendKey = ""; queueRender(); });
  $("#thr-r").addEventListener("input", (e) => P.setThreshold(Number(e.target.value)));
  $("#thr-minus").addEventListener("click", () => P.setThreshold(P.threshold - 0.01));
  $("#thr-plus").addEventListener("click", () => P.setThreshold(P.threshold + 0.01));
  $("#sort").addEventListener("click", (e) => { const b = e.target.closest("button[data-sort]"); if (b && S.sort !== b.dataset.sort) { S.sort = b.dataset.sort; S.legendKey = ""; render(); } });
  $("#t-only").addEventListener("click", () => { S.only = !S.only; render(); });
  const toggleReveal = () => { S.reveal = !S.reveal; S.legendKey = ""; const f = measure(); render({ animate: false }); play(f); };
  $("#t-reveal").addEventListener("click", toggleReveal);
  $("#empty-reset").addEventListener("click", () => P.setThreshold(0.4));
  $("#empty-all").addEventListener("click", () => { S.only = false; render(); });

  $("#export").addEventListener("click", () => {
    const rows = P.ranked("input");
    const head = ["input_index", "id", "smiles", "segment", "binding_kiba", "toxicity_risk_max", "top_endpoint", "tox_nn_tanimoto", "aff_nn_tanimoto", "threshold", "both_sides_trusted"];
    const csv = [head, ...rows.map((r) => [r.i, r.id, r.smiles, r.segmentZh, r.bind, r.risk, r.topEndpoint, r.tox && r.tox.sim, r.aff && r.aff.sim, P.threshold, r.trusted])]
      .map((l) => l.map((v) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\r\n");
    const a = h("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `xinggui-${P.target.gene}-batch.csv`; document.body.append(a); a.click(); a.remove();
    toast(`已导出 ${rows.length} 行`);
  });
  $$('a[href="#evidence"]').forEach((a) => { a.href = P.evidenceHref(); a.target = "_blank"; a.rel = "noopener"; });

  // 单体栏
  $("#dock").addEventListener("click", (e) => {
    const v = e.target.closest("[data-veil]");
    if (v) { const r = selRow(); const k = r.i + v.dataset.veil; veilOpen.has(k) ? veilOpen.delete(k) : veilOpen.add(k); S.legendKey = ""; render({ animate: false }); return; }
    const a = e.target.closest("[data-act]");
    if (a) a.dataset.act === "dock" ? startDock() : cancelDock();
    const tab = e.target.closest("#d-tabs button");
    if (tab) { S.tab = tab.dataset.tab; const r = selRow(); r && mountViz(r); }
  });
  $("#d-prev").addEventListener("click", () => step(-1));
  $("#d-next").addEventListener("click", () => step(1));
  $("#d-close").addEventListener("click", closeDock);
  $("#scrim").addEventListener("click", closeDock);
  $("#d-copy").addEventListener("click", async () => {
    const r = selRow(); if (!r) return;
    try { await navigator.clipboard.writeText(r.smiles); } catch {
      const t = h("textarea"); t.value = r.smiles; document.body.append(t); t.select(); document.execCommand("copy"); t.remove();
    }
    toast("已复制 SMILES");
  });

  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target.tagName || "").toLowerCase();
    const typing = tag === "input" || tag === "textarea" || tag === "select" || e.target.isContentEditable;
    if (e.key === "Escape") {
      if (S.page === "results" && S.sel != null) { e.preventDefault(); closeDock(); }
      return;
    }
    if (typing) return;
    if (S.page === "results") {
      if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); step(1); }
      else if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); step(-1); }
      else if (e.key === "r" || e.key === "R") toggleReveal();
    } else if (e.key === "/") { e.preventDefault(); $("#q").focus(); }
  });

  // 投入
  $("#run-btn").addEventListener("click", startRun);
  $("#run-cancel").addEventListener("click", () => S.run && finishRun(false));
  $("#own-btn").addEventListener("click", (e) => {
    const p = $("#own-panel"); p.hidden = !p.hidden; e.currentTarget.setAttribute("aria-expanded", !p.hidden);
    if (!p.hidden) $("#own-text").focus();
  });
  $("#own-text").addEventListener("input", (e) => { $("#own-run").disabled = !e.target.value.trim(); });
  $("#own-run").addEventListener("click", () => { toast("原型不连后端，按参照批显示"); startRun(); });
  $("#ptiles").addEventListener("click", (e) => { const b = e.target.closest(".ptile"); if (b) setProtein(b.dataset.acc); });
  $("#q").addEventListener("input", (e) => { S.q = e.target.value; renderProteins(); });
  $("#q").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { const b = $(".ptile"); if (b) { setProtein(b.dataset.acc); $("#run-btn").focus(); } }
  });

  /* ============================================================ 尺寸变化 */
  let rq = 0;
  const relayout = () => { if (rq) return; rq = requestAnimationFrame(() => { rq = 0; if (S.page === "results") { S.legendKey = ""; render({ animate: false }); } else renderDock(); if (S.viewer && S.viewer.resize) try { S.viewer.resize(); } catch {} }); };
  [mqPhone, mqWide, mqDrawer].forEach((m) => m.addEventListener("change", relayout));
  new ResizeObserver(() => {
    if (S.page !== "results") return;
    const cols = mqPhone.matches ? 10 : ($("#board").clientWidth >= 1720 ? 20 : 10);
    if (cols !== S.cols) relayout();
  }).observe($("#board"));
  window.addEventListener("resize", () => { if (S.viewer && S.viewer.resize) try { S.viewer.resize(); } catch {} });
})();
