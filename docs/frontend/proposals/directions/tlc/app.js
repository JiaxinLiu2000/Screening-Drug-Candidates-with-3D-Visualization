/* 层析板 · 星轨 —— 原型逻辑
   一个工作台：空 → 跑中 → 有结果；单体是第二栏（≥1280）/ 抽屉（<1280）/ 底部抽屉（<768）。
   所有数字来自 window.P / window.DATA，这里不造数。 */
(() => {
  "use strict";
  const P = window.P, D = P.D;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const NS = "http://www.w3.org/2000/svg";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const f2 = (v) => P.fmt(v, 2);

  const PALS = ["silica", "ward", "label", "sky", "chalk", "uv254", "nightshift"];
  const DARK = ["uv254", "nightshift"];
  const palette = P.applyPalette("silica");

  const IC = {
    chev: '<path d="m6 9 6 6 6-6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
    check: '<path d="m5 12 5 5 9-10"/>',
  };
  const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>`;

  /* ------------------------------------------------------------ 状态 */
  const S = {
    phase: "idle",            // idle | running | done
    sort: "bind", only: false, reveal: false,
    sel: null, open: false,
    mode: "2d",               // 2d | 3d | pocket
    protein: P.target,
    entered: false,
    unveiled: new Set(),
    dock: new Map(),
    list: [], vis: [], byId: new Map(),
    hot: null, prev: null, run: null,
  };
  const hasStructure = () => S.protein.accession === "P00533";
  const wide = () => matchMedia("(min-width: 1280px) and (min-height: 640px)").matches;
  const phone = () => matchMedia("(max-width: 767px)").matches;
  const grp = (r) => (r.segment === "control" ? 2 : r.trusted ? 0 : 1);
  const NOTE_ZH = {
    "too small to resemble any training molecule": "太小，不像任何训练分子",
    "a peptide, not a small molecule": "是肽，不是小分子",
    "not a drug-like molecule at all": "根本不像药",
  };
  const noteZh = (r) => NOTE_ZH[r.note] || r.note || "";

  /* ------------------------------------------------------------ 小工具 */
  let toastT;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("in");
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove("in"), 2200);
  }

  function tween(el, to, { dur = 220, fmt = (v) => String(Math.round(v)) } = {}) {
    const from = el._v ?? to;
    cancelAnimationFrame(el._raf);
    el._v = to;
    if (P.reduced() || from === to) { el.textContent = fmt(to); return; }
    const t0 = performance.now();
    const step = (now) => {
      const k = clamp((now - t0) / dur, 0, 1), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (k < 1) el._raf = requestAnimationFrame(step);
    };
    el._raf = requestAnimationFrame(step);
  }

  function svgEl(tag, attrs = {}, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  /* ------------------------------------------------------------ 弹层 */
  let popAnchor = null, popTimer;
  function closePop(restoreFocus = true) {
    const pop = $("#pop");
    if (pop.hidden) return;
    pop.classList.remove("in");
    clearTimeout(popTimer);
    popTimer = setTimeout(() => { pop.hidden = true; pop.innerHTML = ""; }, P.reduced() ? 0 : 120);
    if (popAnchor) {
      popAnchor.setAttribute("aria-expanded", "false");
      if (restoreFocus) popAnchor.focus({ preventScroll: true });
    }
    popAnchor = null;
  }
  function openPop(anchor, label, build) {
    if (popAnchor === anchor) { closePop(); return; }
    closePop(false);
    const pop = $("#pop");
    clearTimeout(popTimer);
    pop.innerHTML = "";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", label);
    pop.tabIndex = -1;
    build(pop);
    pop.hidden = false;
    const r = anchor.getBoundingClientRect(), w = pop.offsetWidth;
    let left = r.left;
    if (left + w > innerWidth - 8) left = r.right - w;
    pop.style.left = clamp(left, 8, Math.max(8, innerWidth - w - 8)) + "px";
    pop.style.top = r.bottom + 6 + "px";
    requestAnimationFrame(() => pop.classList.add("in"));
    anchor.setAttribute("aria-expanded", "true");
    popAnchor = anchor;
    const f = $("input, button", pop);
    (f || pop).focus({ preventScroll: true });
  }
  document.addEventListener("pointerdown", (e) => {
    if (!popAnchor) return;
    if ($("#pop").contains(e.target) || popAnchor.contains(e.target)) return;
    closePop(false);
  });

  /* ------------------------------------------------------------ 蛋白选择 */
  function fillChips(box, q, onPick) {
    const k = q.trim().toLowerCase();
    const hit = (k ? P.targets.filter((t) => `${t.gene} ${t.name} ${t.accession}`.toLowerCase().includes(k)) : P.targets).slice(0, 10);
    box.innerHTML = hit.length
      ? hit.map((t) => `<button type="button" class="pchip" role="option" data-acc="${t.accession}" aria-selected="${t.accession === S.protein.accession}" title="${esc(t.name)} · ${t.accession}">${esc(t.gene)}<small>${t.measured}</small></button>`).join("")
      : '<span class="none">没有这个蛋白</span>';
    $$(".pchip", box).forEach((b) => b.addEventListener("click", () => onPick(P.targets.find((t) => t.accession === b.dataset.acc))));
  }
  function pickProtein(t) {
    S.protein = t;
    renderProtein();
    fillChips($("#protChips"), $("#protQ").value, pickProtein);
    if (!popAnchor || popAnchor.id !== "proteinChip") return;
    closePop();
    if (S.phase === "done") toast(t.accession === "P00533" ? "EGFR" : "原型只存了 EGFR 的真实批次");
  }
  function renderProtein() {
    const g = S.protein.gene;
    $("#proteinChip").innerHTML = `<small>蛋白</small>${esc(g)}${icon("chev")}`;
    $("#runBtn").innerHTML = S.phase === "running" ? $("#runBtn").innerHTML : `<span>抽 50 个来跑 · ${esc(g)}</span>`;
  }

  /* ------------------------------------------------------------ 跑一批 */
  function startRun() {
    if (S.phase === "running") return;
    if (!hasStructure()) { toast("原型只存了 EGFR 的真实批次，这次仍跑 EGFR"); S.protein = P.target; renderProtein(); }
    S.phase = "running";
    document.body.dataset.phase = "running";
    const btn = $("#runBtn");
    btn.disabled = true;
    btn.innerHTML = `<i class="fill"></i><span>已打完 0 / ${D.screen.n_input}</span>`;
    $("#cancelBtn").hidden = false;
    $("#rankSec").hidden = false;
    $("#toolbar").hidden = true;
    renderSkeleton();
    renderPlate();
    const dur = P.reduced() ? 350 : 1000, t0 = performance.now(), n = D.screen.n_input;
    const step = (now) => {
      if (S.phase !== "running") return;
      const k = clamp((now - t0) / dur, 0, 1), e = 1 - Math.pow(1 - k, 2);
      btn.querySelector("span").textContent = `已打完 ${Math.round(n * e)} / ${n}`;
      if (!P.reduced()) {
        btn.querySelector(".fill").style.transform = `scaleX(${e})`;
        const w = $(".wet");
        if (w) w.style.transform = `scaleY(${e})`;
      }
      if (k < 1) S.run = requestAnimationFrame(step);
      else finishRun();
    };
    S.run = requestAnimationFrame(step);
    $("#runNote").textContent = "第一次要热身，之后很快";
  }
  function finishRun() {
    S.phase = "done";
    S.entered = false;
    P.go("results");
  }
  function cancelRun(silent) {
    if (S.phase !== "running") return;
    cancelAnimationFrame(S.run);
    S.phase = "idle";
    resetRunUI();
    if (!silent) toast("已取消");
  }
  function resetRunUI() {
    document.body.dataset.phase = "idle";
    const btn = $("#runBtn");
    btn.disabled = false;
    $("#cancelBtn").hidden = true;
    renderProtein();
    $("#runNote").textContent = "分子从模型没见过的留出集里抽；最后 3 个是故意加的对照。";
    $("#toolbar").hidden = false;
  }

  function renderSkeleton() {
    const tb = $("#tbody");
    tb.innerHTML = "";
    $("#thead").innerHTML = "";
    tb.dataset.sk = "1";
    for (let i = 0; i < 12; i++) {
      const r = document.createElement("div");
      r.className = "row sk";
      r.setAttribute("aria-hidden", "true");
      r.innerHTML = `<div class="tk"></div><div class="c-sk" style="width:60%"></div><div class="c-sk" style="width:80%"></div><div class="c-sk" style="width:90%"></div><div class="c-sk" style="width:${50 + (i * 17) % 40}%"></div><div class="c-sk" style="width:60%"></div><div class="c-dx"><div class="c-sk" style="width:80%;flex:1"></div></div><div class="c-dx"><div class="c-sk" style="width:80%;flex:1"></div></div><div class="c-sk" style="width:${30 + (i * 23) % 55}%"></div>`;
      tb.appendChild(r);
    }
    S.rowEls = new Map(); S.grpEls = null;
  }

  /* ------------------------------------------------------------ 视图与路由 */
  function setView(v) {
    document.body.dataset.view = v;
    const res = v === "results";
    $("#verdict").hidden = !res;
    $("#rankSec").hidden = !res && S.phase !== "running";
    $("#toolbar").hidden = !res;
    $("#detail").hidden = !res;
    $("#thrChip").hidden = !res;
    $("#plate").classList.toggle("ghost", !res);
    $("#plateEmpty").hidden = res;
  }

  function onRoute({ page, arg }) {
    if (page === "results" || page === "molecule") {
      if (S.phase === "running") { cancelAnimationFrame(S.run); resetRunUI(); }
      const first = S.phase !== "done" || document.body.dataset.view !== "results";
      if (S.phase !== "done") { S.phase = "done"; S.entered = false; }
      if (page === "molecule" && Number.isFinite(arg) && D.screen.rows[arg]) { S.sel = arg; S.open = true; }
      else S.open = false;
      if (first) { document.body.dataset.phase = "done"; setView("results"); build(true); }
      applySelection({ fromRoute: true });
    } else {
      cancelRun(true);
      S.phase = "idle"; S.open = false;
      document.body.dataset.phase = "idle";
      $("#tbody").dataset.sk = "";
      resetRunUI();
      $("#rankSec").hidden = true;
      setView("submit");
      renderPlate();
      closeDrawerUI();
    }
    window.scrollTo(0, 0);
  }

  /* ------------------------------------------------------------ 结果态：总装 */
  function build(initial) {
    S.byId = new Map();
    S.rowEls = new Map(); S.grpEls = null;
    $("#tbody").innerHTML = ""; $("#tbody").dataset.sk = "";
    $("#toolbar").hidden = false;
    $("#thr").value = P.threshold;
    S.prev = null;
    update({ flip: false, initial });
  }

  function update({ flip = true, initial = false } = {}) {
    const list = P.ranked(S.sort);
    S.list = list;
    S.byId = new Map(list.map((r) => [r.i, r]));
    S.vis = S.only ? list.filter((r) => r.trusted) : list;
    if (!S.vis.some((r) => r.i === S.sel)) S.sel = S.vis[0]?.i ?? null;
    renderVerdict();
    renderPlate(initial);
    renderTable(flip && !initial, initial);
    if (!initial) renderDetailTrust();
  }

  P.onChange(() => {
    if (S.phase !== "done") return;
    $("#thr").value = P.threshold;
    update();
  });

  function renderVerdict() {
    const t = P.tally(S.list);
    const h = $("#vH");
    h.innerHTML = t.trusted === 0
      ? `${t.n} 个里<span class="n">没有</span>一个两边都可信`
      : `${t.n} 个里 <span class="n" id="vN"></span> 个两边都可信`;
    const vn = $("#vN");
    if (vn) { vn._v = S.prev?.trusted; tween(vn, t.trusted); }
    $("#vS").innerHTML = `不可信：毒性侧 <b id="sT"></b> · 结合侧 <b id="sA"></b> · 没跑成 <b>${t.failed}</b>`;
    const sT = $("#sT"), sA = $("#sA");
    sT._v = S.prev?.toxOut; sA._v = S.prev?.affOut;
    tween(sT, t.toxOut); tween(sA, t.affOut);
    S.prev = t;
    const tv = f2(P.threshold);
    $("#thrVal").textContent = tv;
    $("#thrChip").innerHTML = `门限 <b>${tv}</b>${icon("chev")}`;
  }

  /* ------------------------------------------------------------ 层析板 */
  const PL = { lanes: new Map(), pos: new Map(), built: false, W: 0, H: 0, top: 32, base: 0, axisW: 58 };

  function plateStatic() {
    if (PL.built) return;
    PL.built = true;
    const svg = $("#lanesSvg");
    svg.innerHTML = "";
    const defs = svgEl("defs", {}, svg);
    const lg = svgEl("linearGradient", { id: "tailGrad", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    svgEl("stop", { offset: 0, "stop-opacity": 0.5 }, lg);
    svgEl("stop", { offset: 1, "stop-opacity": 0 }, lg);
    PL.bg = svgEl("g", {}, svg);
    PL.iqr = svgEl("rect", { class: "iqr" }, PL.bg);
    PL.wet = svgEl("rect", { class: "wet", opacity: 0 }, PL.bg);
    PL.front = svgEl("line", { class: "ln-front" }, PL.bg);
    PL.baseL = svgEl("line", { class: "ln-base" }, PL.bg);
    PL.med = svgEl("line", { class: "ln-med" }, PL.bg);
    PL.gG = svgEl("g", {}, svg);
    PL.gls = [0, 1, 2].map(() => {
      const g = svgEl("g", { class: "gl-g", style: "transition:transform 240ms var(--ease),opacity 160ms var(--ease)" }, PL.gG);
      svgEl("text", { class: "gl", y: 20, x: 2 }, g);
      return g;
    });
    PL.pen = svgEl("line", { class: "pen", style: "transition:transform 240ms var(--ease),opacity 160ms var(--ease)" }, PL.gG);
    PL.laneG = svgEl("g", {}, svg);
    PL.axis = $("#axisSvg");
  }

  function mkLane(i) {
    const g = svgEl("g", { class: "lane", "data-i": i });
    svgEl("rect", { class: "hl", y: 0 }, g);
    svgEl("line", { class: "guide" }, g);
    svgEl("circle", { class: "org", r: 1.7 }, g);
    const sp = svgEl("g", { class: "spot" }, g);
    svgEl("rect", { class: "s-tail", rx: 2 }, sp);
    svgEl("circle", { class: "s-ok" }, sp);
    svgEl("circle", { class: "s-bad" }, sp);
    svgEl("circle", { class: "s-sel" }, sp);
    svgEl("path", { class: "err", d: "M-4 -4l8 8m0 -8l-8 8", opacity: 0 }, sp);
    const tcs = svgEl("g", { class: "tcs" }, g);
    svgEl("rect", { class: "t-t", rx: 1.5, height: 8 }, tcs);
    svgEl("rect", { class: "t-a", rx: 1.5, height: 8 }, tcs);
    svgEl("text", { class: "rk" }, g);
    svgEl("rect", { class: "hit", fill: "transparent", y: 0 }, g);
    g.addEventListener("pointerenter", (e) => { if (e.pointerType !== "touch") setHot(i, true); });
    g.addEventListener("pointerleave", () => setHot(null));
    g.addEventListener("click", () => select(i, "click"));
    PL.laneG.appendChild(g);
    return g;
  }

  function renderPlate(initial = false) {
    plateStatic();
    const results = S.phase === "done" && document.body.dataset.view === "results";
    const plate = $("#plate"), sc = $("#plateScroll");
    const phoneNow = phone();
    PL.axisW = phoneNow ? 48 : 58;
    const avail = sc.clientWidth || 600;
    const H = plate.clientHeight || 230;
    PL.H = H; PL.top = 34; PL.base = H - 50;
    plate.classList.toggle("ghost", !results);

    const rows = results ? S.vis : P.rows();
    const groups = [[], [], []];
    rows.forEach((r) => groups[results ? grp(r) : 1].push(r));
    const present = results ? [true, groups[1].length > 0, groups[2].length > 0] : [false, true, false];
    const padL = 14, padR = 14, gap01 = 14, gap12 = 30, minW = [50, 66, 46];
    const gaps = (present[0] && present[1] ? gap01 : 0) + ((present[1] || present[0]) && present[2] ? gap12 : 0);
    const minPitch = phoneNow ? 22 : 12, maxPitch = 40;
    const n = Math.max(rows.length, 1);
    let pitch = (avail - padL - padR - gaps) / n;
    for (let k = 0; k < 3; k++) {
      const extra = [0, 1, 2].reduce((s, g) => s + (present[g] ? Math.max(0, minW[g] - groups[g].length * pitch) : 0), 0);
      pitch = (avail - padL - padR - gaps - extra) / n;
    }
    pitch = clamp(pitch, minPitch, maxPitch);
    const gx = [0, 0, 0], gw = [0, 0, 0];
    let x = padL;
    [0, 1, 2].forEach((g) => {
      if (!present[g]) return;
      if (g === 1 && present[0]) x += gap01;
      if (g === 2 && (present[0] || present[1])) x += gap12;
      gx[g] = x;
      gw[g] = Math.max(minW[g], groups[g].length * pitch);
      x += gw[g];
    });
    const W = Math.max(x + padR, avail);
    PL.W = W;
    const svg = $("#lanesSvg");
    svg.setAttribute("width", W); svg.setAttribute("height", H);
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    $("#plateInner").style.width = W + "px";

    // 静态线：前沿 / 基线 / 中位 / IQR
    const { top, base } = PL;
    const yv = (v) => base - P.bindPos(v) * (base - top);
    PL.front.setAttribute("x1", 0); PL.front.setAttribute("x2", W); PL.front.setAttribute("y1", top); PL.front.setAttribute("y2", top);
    PL.baseL.setAttribute("x1", 0); PL.baseL.setAttribute("x2", W); PL.baseL.setAttribute("y1", base); PL.baseL.setAttribute("y2", base);
    const ym = yv(P.axis.median);
    PL.med.setAttribute("x1", 0); PL.med.setAttribute("x2", W); PL.med.setAttribute("y1", ym); PL.med.setAttribute("y2", ym);
    PL.iqr.setAttribute("x", 0); PL.iqr.setAttribute("width", W);
    PL.iqr.setAttribute("y", yv(P.axis.iqr[1])); PL.iqr.setAttribute("height", yv(P.axis.iqr[0]) - yv(P.axis.iqr[1]));
    PL.wet.setAttribute("x", 0); PL.wet.setAttribute("width", W);
    PL.wet.setAttribute("y", top); PL.wet.setAttribute("height", base - top);
    PL.wet.style.setProperty("--base", base - top + "px");
    PL.wet.setAttribute("opacity", S.phase === "running" ? 1 : 0);
    if (S.phase !== "running") PL.wet.style.transform = "scaleY(0)";

    // 左侧坐标
    const a = PL.axis, aw = PL.axisW;
    a.setAttribute("width", aw); a.setAttribute("height", H); a.setAttribute("viewBox", `0 0 ${aw} ${H}`);
    a.innerHTML = "";
    const tx = (txt, y, cls = "") => { const t = svgEl("text", { x: aw - 6, y, class: "ax-t " + cls, "text-anchor": "end" }, a); t.textContent = txt; };
    tx("KIBA", 16);
    tx(`前沿 ${P.fmt(D.axis.p99, 1)}`, top + 4, "k");
    tx(`中位 ${P.fmt(P.axis.median, 1)}`, ym + 4);
    tx(`基线 ${P.fmt(D.axis.p1, 1)}`, base + 4, "k");
    tx("毒", base + 17); tx("合", base + 28);

    // 空板提示
    const pe = $("#plateEmpty");
    if (!results) {
      pe.hidden = false;
      pe.innerHTML = S.phase === "running" ? "<b>展开中</b>" : "<b>一块空板</b><span>抽完，每个分子会在这里走到自己的高度</span>";
    } else if (!S.vis.length) {
      pe.hidden = false;
      pe.innerHTML = `<b>门限 ${f2(P.threshold)} 下，没有分子两边都可信</b><span>板上不画不可信的分子，把门限调低或关掉「只看可信」</span>`;
    } else pe.hidden = true;

    // 组标签与笔线
    const lab = [`可信 ${groups[0].length}`, `不可信 ${groups[1].length}`, `对照 ${groups[2].length}`];
    PL.gls.forEach((g, k) => {
      const show = results && present[k];
      g.style.transform = `translate(${gx[k]}px,0)`;
      g.style.opacity = show ? 1 : 0;
      g.querySelector("text").textContent = lab[k];
    });
    PL.pen.setAttribute("y1", 8); PL.pen.setAttribute("y2", base + 34);
    PL.pen.setAttribute("x1", 0); PL.pen.setAttribute("x2", 0);
    const penX = present[2] ? gx[2] - gap12 / 2 : 0;
    PL.pen.style.transform = `translate(${penX}px,0)`;
    PL.pen.style.opacity = results && present[2] && (present[0] || present[1]) ? 1 : 0;

    // 泳道
    const shown = new Set();
    const rMax = clamp(pitch * 0.46, 5, 13);
    let nIdx = 0;
    PL.pos.clear();
    [0, 1, 2].forEach((g) => {
      groups[g].forEach((r, k) => {
        shown.add(r.i);
        let ln = PL.lanes.get(r.i);
        if (!ln) { ln = mkLane(r.i); PL.lanes.set(r.i, ln); }
        const lx = gx[g] + k * pitch, cx = pitch / 2;
        ln.style.transform = `translate(${lx}px,0)`;
        ln.classList.remove("off");
        const hl = ln.querySelector(".hl"), hit = ln.querySelector(".hit");
        hl.setAttribute("x", 1); hl.setAttribute("width", pitch - 2); hl.setAttribute("height", H);
        hit.setAttribute("x", 0); hit.setAttribute("width", pitch); hit.setAttribute("height", H);
        const gd = ln.querySelector(".guide");
        gd.setAttribute("x1", cx); gd.setAttribute("x2", cx); gd.setAttribute("y1", top); gd.setAttribute("y2", base);
        const org = ln.querySelector(".org");
        org.setAttribute("cx", cx); org.setAttribute("cy", base);
        const risk = r.risk ?? 0;
        const rr = 3 + risk * (rMax - 3);
        const y = r.bind == null ? base : yv(r.bind);
        PL.pos.set(r.i, { cx: lx + cx, y });
        const sp = ln.querySelector(".spot");
        sp.style.setProperty("--dy", base - y + "px");
        sp.style.setProperty("--n", nIdx++);
        const ok = ln.querySelector(".s-ok"), bad = ln.querySelector(".s-bad"), sel = ln.querySelector(".s-sel"), tail = ln.querySelector(".s-tail"), er = ln.querySelector(".err");
        [ok, bad, sel].forEach((c) => { c.setAttribute("cx", cx); c.setAttribute("cy", y); });
        ok.setAttribute("r", rr); bad.setAttribute("r", rr + 1); sel.setAttribute("r", rr + 5);
        ok.setAttribute("fill-opacity", (0.3 + 0.7 * risk).toFixed(2));
        const fails = [r.tox, r.aff].filter((s) => s && !s.ok).map((s) => s.sim);
        const short = fails.length ? clamp((P.threshold - Math.min(...fails)) / Math.max(P.threshold, 0.01), 0, 1) : 0;
        const len = fails.length ? clamp(Math.max(10, short * (base - y)), 0, base - y - rr * 0.5) : 0;
        tail.setAttribute("x", cx - rr * 0.4); tail.setAttribute("width", rr * 0.8);
        tail.setAttribute("y", y + rr * 0.4); tail.setAttribute("height", Math.max(0, len));
        er.setAttribute("transform", `translate(${cx},${base - 14})`);
        er.setAttribute("opacity", r.error ? 1 : 0);
        ln.classList.toggle("bad", !r.trusted && !r.error);
        ln.classList.toggle("sel", r.i === S.sel);
        const s = Math.min(8, Math.max(4, pitch - 6));
        const tt = ln.querySelector(".t-t"), ta = ln.querySelector(".t-a");
        [[tt, r.tox, base + 9], [ta, r.aff, base + 20]].forEach(([el, side, yy]) => {
          el.setAttribute("x", cx - s / 2); el.setAttribute("width", s); el.setAttribute("y", yy);
          el.setAttribute("class", (el === tt ? "t-t " : "t-a ") + (!side ? "tc-no" : side.ok ? "tc-ok" : "tc-no"));
        });
        const rk = ln.querySelector(".rk");
        rk.setAttribute("x", cx); rk.setAttribute("y", base + 42);
        const showRank = results && (pitch >= 19 || r.rank === 1 || r.rank % 5 === 0) && pitch >= 12;
        rk.textContent = showRank ? r.rank : "";
        ln.setAttribute("aria-label", `${r.id}`);
      });
    });
    PL.lanes.forEach((ln, i) => { if (!shown.has(i)) ln.classList.add("off"); });

    // 吸附点（手机横向滚动）
    const sn = $("#snaps");
    sn.innerHTML = "";
    if (phoneNow) for (let k = 0; k < W; k += pitch * 6) { const b = document.createElement("i"); b.style.left = k + "px"; sn.appendChild(b); }

    if (initial && results && !P.reduced()) {
      plate.classList.add("nt", "dev");
      requestAnimationFrame(() => requestAnimationFrame(() => plate.classList.remove("nt")));
      setTimeout(() => plate.classList.remove("dev"), 1700);
    }
  }
  // 板上泳道的位移过渡在第一帧不要
  const st = document.createElement("style");
  st.textContent = ".plate.nt .lane,.plate.nt .gl-g,.plate.nt .pen{transition:none!important}";
  document.head.appendChild(st);

  function setHot(i, fromLane = false) {
    if (S.hot === i) return;
    if (S.hot != null) {
      PL.lanes.get(S.hot)?.classList.remove("hot");
      S.rowEls?.get(S.hot)?.classList.remove("hot");
    }
    S.hot = i;
    const ro = $("#readout");
    if (i == null) { ro.hidden = true; return; }
    PL.lanes.get(i)?.classList.add("hot");
    S.rowEls?.get(i)?.classList.add("hot");
    showReadout(S.byId.get(i));
  }
  function showReadout(r) {
    const ro = $("#readout"), pos = PL.pos.get(r?.i), sc = $("#plateScroll"), plate = $("#plate");
    if (!r || !pos || S.phase !== "done") { ro.hidden = true; return; }
    const x = pos.cx - sc.scrollLeft + PL.axisW;
    if (x < PL.axisW || x > plate.clientWidth) { ro.hidden = true; return; }
    const bindDz = r.aff && !r.aff.ok, riskDz = r.tox && !r.tox.ok;
    ro.innerHTML = `<div class="h">${r.id}<span>第 ${r.rank} 名${r.segment === "control" ? " · 对照" : ""}</span></div>
      <div class="r"><span>结合 KIBA</span><b>${f2(r.bind)}${bindDz ? " · 域外" : ""}</b></div>
      <div class="r"><span>最高毒性风险</span><b>${f2(r.risk)}${riskDz ? " · 域外" : ""}</b></div>
      <div class="w ${r.trusted ? "ok" : ""}">${esc(P.why(r))}</div>`;
    ro.hidden = false;
    const w = ro.offsetWidth, h = ro.offsetHeight;
    let left = x + 14;
    if (left + w > plate.clientWidth - 6) left = x - w - 14;
    left = clamp(left, PL.axisW + 4, plate.clientWidth - w - 6);
    const top = clamp(pos.y - h / 2, 6, plate.clientHeight - h - 6);
    ro.style.left = left + "px"; ro.style.top = top + "px";
  }
  $("#plateScroll").addEventListener("scroll", () => { if (S.hot != null) showReadout(S.byId.get(S.hot)); }, { passive: true });
  new ResizeObserver(() => { if (document.body.dataset.view) { renderPlate(); S.v3?.resize?.(); S.vp?.resize?.(); } }).observe($("#plateScroll"));

  // 板上 ←/→ 换分子
  $("#plate").addEventListener("keydown", (e) => {
    if (S.phase !== "done") return;
    if (e.key === "ArrowRight") { step(1); e.preventDefault(); }
    if (e.key === "ArrowLeft") { step(-1); e.preventDefault(); }
  });

  /* ------------------------------------------------------------ 排名表 */
  const TH = ["", "#", "分子", "信任", "结合 KIBA", "毒性风险", "毒性侧距离", "结合侧距离", "为什么", "实测", "预测 − 实测"];
  function renderHead() {
    const cls = ["tk", "c-rk", "c-id", "c-tr", "c-bd", "c-rs", "c-dx", "c-dx", "c-why", "c-ms", "c-er"];
    $("#thead").innerHTML = TH.map((t, k) => `<div class="${cls[k]}" role="columnheader">${t}</div>`).join("");
  }

  function sideCell(letter, side, name) {
    if (!side) return `<span class="tc na" title="${name}没算" aria-label="${name}没算">${letter}</span>`;
    const txt = `${name} ${f2(side.sim)} ${side.ok ? "≥" : "<"} ${f2(P.threshold)}`;
    return `<span class="tc ${side.ok ? "ok" : "no"}" title="${txt}" aria-label="${txt}">${letter}</span>`;
  }
  function meter(side) {
    if (!side) return '<span class="n">—</span>';
    return `<span class="dm ${side.ok ? "" : "bad"}"><i style="width:${(side.sim * 100).toFixed(1)}%"></i><s style="left:${(P.threshold * 100).toFixed(1)}%"></s></span><span class="n">${f2(side.sim)}</span>`;
  }
  function miniAxis(r) {
    const q1 = P.bindPos(P.axis.iqr[0]) * 100, q2 = P.bindPos(P.axis.iqr[1]) * 100, md = P.bindPos(P.axis.median) * 100;
    const p = r.bind == null ? null : P.bindPos(r.bind) * 100;
    return `<span class="ax ${r.aff && !r.aff.ok ? "bad" : ""}"><span class="iq" style="left:${q1}%;width:${q2 - q1}%"></span><span class="md" style="left:${md}%"></span>${p == null ? "" : `<span class="sp" style="left:${p}%"></span>`}</span>`;
  }

  function fillRow(el, r) {
    el.className = "row" + (r.trusted ? "" : " bad") + (r.i === S.sel ? " sel" : "") + (S.hot === r.i ? " hot" : "");
    const bindDz = r.aff && !r.aff.ok, riskDz = r.tox && !r.tox.ok;
    const tag = r.segment === "control" ? '<span class="tag">对照</span>' : r.segment === "filler" ? '<span class="tag">无实测</span>' : "";
    const why = (r.segment === "control" ? `${noteZh(r)}；` : "") + (r.trusted ? "两侧都在训练集附近" : P.why(r));
    const ms = r.measured == null ? '<span class="c-ms none">无实测</span>' : "";
    el.innerHTML = `<div class="tk"></div>
      <div class="c-rk" role="cell">${r.rank}</div>
      <div class="c-id" role="cell"><span>${r.id}</span>${tag}</div>
      <div class="c-tr" role="cell">${sideCell("毒", r.tox, "毒性侧")}${sideCell("合", r.aff, "结合侧")}</div>
      <div class="c-bd" role="cell"><span class="v ${bindDz ? "dz" : ""}" data-l="结合">${f2(r.bind)}</span>${miniAxis(r)}</div>
      <div class="c-rs" role="cell"><span class="v ${riskDz ? "dz" : ""}" data-l="毒">${f2(r.risk)}</span><span class="ep">${esc(r.topEndpointZh || "")}</span></div>
      <div class="c-dx" role="cell">${meter(r.tox)}</div>
      <div class="c-dx" role="cell">${meter(r.aff)}</div>
      <div class="c-why" role="cell" title="${esc(why)}">${esc(why)}</div>
      <div class="c-ms ${r.measured == null ? "none" : ""}" role="cell">${r.measured == null ? "无实测" : f2(r.measured)}</div>
      <div class="c-er" role="cell">${r.measured == null || r.bind == null ? "—" : (r.bind - r.measured >= 0 ? "+" : "−") + Math.abs(r.bind - r.measured).toFixed(2)}</div>`;
    el.setAttribute("aria-selected", r.i === S.sel);
    el.setAttribute("aria-label", `${r.id}，第 ${r.rank} 名，${r.trusted ? "两边可信" : P.why(r)}`);
  }

  function mkRow(r) {
    const el = document.createElement("div");
    el.setAttribute("role", "row");
    el.tabIndex = 0;
    el.dataset.i = r.i;
    el.addEventListener("click", () => select(r.i, "click"));
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(r.i, "click"); } });
    el.addEventListener("pointerenter", (e) => { if (e.pointerType !== "touch") setHot(r.i); });
    el.addEventListener("pointerleave", () => setHot(null));
    el.addEventListener("focus", () => setHot(r.i));
    el.addEventListener("blur", () => setHot(null));
    return el;
  }

  function grpEl(k) {
    const el = document.createElement("div");
    el.className = "grp" + (k === 2 ? " ctl" : "");
    el.setAttribute("role", "row");
    return el;
  }

  function renderTable(doFlip, initial) {
    const tb = $("#tbody");
    if (!$("#thead").firstChild || tb.dataset.sk) renderHead();
    if (tb.dataset.sk) { tb.innerHTML = ""; tb.dataset.sk = ""; S.rowEls = new Map(); }
    S.rowEls ??= new Map();
    if (!S.grpEls) S.grpEls = [grpEl(0), grpEl(1), grpEl(2)];
    $("#table").classList.toggle("rv", S.reveal);
    const t = P.tally(S.list);
    const cnt = [S.list.filter((r) => grp(r) === 0).length, S.list.filter((r) => grp(r) === 1).length, S.list.filter((r) => grp(r) === 2).length];
    S.grpEls[0].innerHTML = `<b>两边可信</b><span>${cnt[0]}</span>`;
    S.grpEls[1].innerHTML = `<b>不可信</b><span>${cnt[1]}</span><span class="tagc">沉在可信下面，没有隐藏</span>`;
    S.grpEls[2].innerHTML = `<b>对照</b><span>${cnt[2]}</span><span class="tagc">我们故意加的，用来看模型怎么拒绝</span>`;

    // 目标节点顺序
    const order = [];
    const seen = [false, false, false];
    const emptyEl = S.only && !S.vis.length ? emptyNode() : null;
    if (emptyEl) { order.push(S.grpEls[0], emptyEl); }
    S.vis.forEach((r) => {
      const g = grp(r);
      if (!seen[g]) { seen[g] = true; order.push(S.grpEls[g]); }
      let el = S.rowEls.get(r.i);
      if (!el) { el = mkRow(r); S.rowEls.set(r.i, el); }
      fillRow(el, r);
      order.push(el);
    });
    if (!emptyEl && !seen[0]) order.unshift(S.grpEls[0]);

    const cur = [...tb.children];
    const apply = () => {
      order.forEach((n, k) => { if (tb.children[k] !== n) tb.insertBefore(n, tb.children[k] || null); });
      while (tb.children.length > order.length) tb.lastChild.remove();
    };
    if (doFlip && !P.reduced()) {
      const first = new Map(cur.map((n) => [n, n.getBoundingClientRect().top]));
      cur.forEach((n) => n.getAnimations().forEach((a) => a.cancel()));
      apply();
      const vh = innerHeight;
      order.forEach((n) => {
        if (!first.has(n)) return;
        const dy = first.get(n) - n.getBoundingClientRect().top;
        if (Math.abs(dy) < 1 || (first.get(n) < -300 && n.getBoundingClientRect().top < -300) || (first.get(n) > vh + 300 && n.getBoundingClientRect().top > vh + 300)) return;
        n.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 220, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
      });
    } else apply();

    if (initial && !S.entered && !P.reduced()) {
      $$(".row", tb).slice(0, 16).forEach((el, k) => {
        el.style.setProperty("--n", k);
        el.classList.add("entering");
        el.addEventListener("animationend", () => el.classList.remove("entering"), { once: true });
      });
    }
    if (initial) S.entered = true;
  }

  function emptyNode() {
    const el = document.createElement("div");
    el.className = "empty";
    el.innerHTML = `<b>门限 ${f2(P.threshold)} 下，没有分子两边都可信</b>
      <span>只看可信会得到空表。这是门限的结果，不是出错。</span>
      <div class="acts"><button class="btn" type="button" data-a="thr">门限回到 0.40</button><button class="btn" type="button" data-a="all">关掉「只看可信」</button></div>`;
    el.querySelector('[data-a="thr"]').addEventListener("click", () => P.setThreshold(0.4));
    el.querySelector('[data-a="all"]').addEventListener("click", () => { $("#onlyTrusted").checked = false; S.only = false; update(); });
    return el;
  }

  /* ------------------------------------------------------------ 选择与换分子 */
  function select(i, how) {
    if (how === "click") {
      if (location.hash === `#molecule/${i}`) { S.open = true; applySelection(); } else P.go("molecule", i);
    } else {
      S.sel = i;
      history.replaceState(null, "", `#molecule/${i}`);
      S.open = !wide() ? true : S.open;
      applySelection();
    }
  }
  function step(d) {
    const idx = S.vis.findIndex((r) => r.i === S.sel);
    const nxt = S.vis[clamp(idx + d, 0, S.vis.length - 1)];
    if (!nxt || nxt.i === S.sel) return;
    const shouldOpen = S.open || wide();
    select(nxt.i, "step");
    if (!shouldOpen) { S.open = false; applySelection(); }
  }

  function applySelection({ fromRoute = false } = {}) {
    if (S.phase !== "done") return;
    if (S.sel == null || !S.byId.has(S.sel)) S.sel = S.vis[0]?.i ?? null;
    PL.lanes.forEach((ln, i) => ln.classList.toggle("sel", i === S.sel));
    S.rowEls?.forEach((el, i) => { el.classList.toggle("sel", i === S.sel); el.setAttribute("aria-selected", i === S.sel); });
    const rowEl = S.rowEls?.get(S.sel);
    if (rowEl) {
      const wrap = $("#tableWrap");
      const head = $("#thead").offsetHeight;
      const rr = rowEl.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
      if (wide() && wrap.scrollHeight > wrap.clientHeight && (rr.top < wr.top + head || rr.bottom > wr.bottom)) {
        wrap.scrollTo({ top: wrap.scrollTop + (rr.top < wr.top + head ? rr.top - wr.top - head - 4 : rr.bottom - wr.bottom + 4), behavior: P.reduced() ? "auto" : "smooth" });
      }
    }
    const pos = PL.pos.get(S.sel), sc = $("#plateScroll");
    if (pos && (pos.cx < sc.scrollLeft + 10 || pos.cx > sc.scrollLeft + sc.clientWidth - 10)) {
      sc.scrollTo({ left: Math.max(0, pos.cx - sc.clientWidth / 2), behavior: P.reduced() ? "auto" : "smooth" });
    }
    renderDetail();
    syncDrawer(fromRoute);
  }

  /* ------------------------------------------------------------ 抽屉 */
  function syncDrawer(fromRoute) {
    const d = $("#detail"), sc = $("#scrim");
    const open = S.open && !wide();
    d.dataset.open = wide() ? "true" : String(open);
    if (open) {
      sc.hidden = false;
      requestAnimationFrame(() => sc.classList.add("in"));
      if (fromRoute || !d.contains(document.activeElement)) d.focus({ preventScroll: true });
      document.body.style.overflow = "hidden";
      showMode();
    } else closeDrawerUI(true);
  }
  function closeDrawerUI(keepFocus) {
    const d = $("#detail"), sc = $("#scrim");
    d.dataset.open = wide() && document.body.dataset.view === "results" ? "true" : "false";
    sc.classList.remove("in");
    setTimeout(() => { if (!sc.classList.contains("in")) sc.hidden = true; }, P.reduced() ? 0 : 160);
    document.body.style.overflow = "";
    if (d.contains(document.activeElement)) {
      const row = S.rowEls?.get(S.sel);
      (row || document.body).focus?.({ preventScroll: true });
    }
  }
  $("#scrim").addEventListener("click", () => P.go("results"));
  $("#detail").tabIndex = -1;
  matchMedia("(min-width: 1280px) and (min-height: 640px)").addEventListener("change", () => { if (S.phase === "done") { applySelection(); renderPlate(); } });

  /* ------------------------------------------------------------ 单体栏 */
  const dEl = {};
  function detailFrame() {
    if (dEl.root) return;
    const root = $("#detailIn");
    root.innerHTML = `
      <div class="d-head" id="dHead"></div>
      <div class="smiles" id="dSmiles"></div>
      <div id="dVerdict"></div>
      <div class="nums" id="dNums"></div>
      <div id="dMeas"></div>
      <div class="struct-h"><span class="t">结构</span><div class="seg" id="modeSeg" role="radiogroup" aria-label="结构视图">
        <button type="button" role="radio" data-m="2d" aria-checked="true">2D</button>
        <button type="button" role="radio" data-m="3d" aria-checked="false">3D</button>
        <button type="button" role="radio" data-m="pocket" aria-checked="false" id="pocketTab">口袋</button></div></div>
      <div class="stage" id="stage">
        <div class="pane p2d on" id="p2d"></div>
        <div class="pane p3d" id="p3d"></div>
        <div class="pane pp" id="pp"></div>
      </div>
      <p class="cap" id="dCap"></p>
      <div class="sec-h"><span>12 个毒性终点</span><small>预测 · 校准后概率</small></div>
      <div id="dEps"></div>
      <div id="dDock"></div>`;
    Object.assign(dEl, { root, head: $("#dHead"), smiles: $("#dSmiles"), verdict: $("#dVerdict"), nums: $("#dNums"), meas: $("#dMeas"), stage: $("#stage"), p2d: $("#p2d"), p3d: $("#p3d"), pp: $("#pp"), cap: $("#dCap"), eps: $("#dEps"), dock: $("#dDock") });
    $$("#modeSeg button").forEach((b) => b.addEventListener("click", () => { S.mode = b.dataset.m; showMode(); }));
  }

  function svg2d(raw) {
    return raw
      .replace(/<\?xml[^>]*\?>\s*/, "")
      .replace(/fill:#FFFFFF/gi, "fill:none")
      .replace(/#000000/gi, "currentColor")
      .replace(/fill:#F4A828/gi, "fill:var(--accent);fill-opacity:0.38")
      .replace(/stroke:#F4A828/gi, "stroke:var(--accent)");
  }

  function renderDetail() {
    detailFrame();
    const r = S.byId.get(S.sel);
    if (!r) { dEl.root.innerHTML = '<p class="d-empty">没有可看的分子</p>'; Object.keys(dEl).forEach((k) => delete dEl[k]); return; }
    const idx = S.vis.findIndex((x) => x.i === r.i);
    const tag = r.segment === "control" ? '<span class="tag">对照 · 我们故意加的</span>' : r.segment === "filler" ? '<span class="tag">无实测</span>' : "";
    dEl.head.innerHTML = `<div class="d-rank"><span class="big">${r.rank}</span><span class="of">/ ${S.list.length}</span><h2>${r.id}</h2>${tag}</div>
      <div class="d-nav">
        <button class="btn sm" type="button" id="dPrev" aria-label="上一个" ${idx <= 0 ? "disabled" : ""}>${icon("up")}<span>上一个</span></button>
        <button class="btn sm" type="button" id="dNext" aria-label="下一个" ${idx >= S.vis.length - 1 ? "disabled" : ""}>${icon("down")}<span>下一个</span></button>
        <button class="icon-btn d-close" type="button" id="dClose" aria-label="关闭">${icon("x")}</button>
      </div>`;
    $("#dPrev").onclick = () => step(-1);
    $("#dNext").onclick = () => step(1);
    $("#dClose").onclick = () => P.go("results");
    dEl.smiles.innerHTML = `<code></code><button class="icon-btn" type="button" aria-label="复制 SMILES">${icon("copy")}</button>`;
    dEl.smiles.querySelector("code").textContent = r.smiles;
    dEl.smiles.querySelector("button").onclick = async () => {
      try { await navigator.clipboard.writeText(r.smiles); toast("已复制 SMILES"); } catch { toast("复制不了，手动选中"); }
    };
    const m = P.detail(r);
    dEl.p2d.innerHTML = m?.svg ? svg2d(m.svg) : '<div class="msg">没有 2D 图</div>';
    dEl.p3d.dataset.for = ""; dEl.p3d.dataset.state = "";
    $("#pocketTab").hidden = !hasStructure();
    if (!hasStructure() && S.mode === "pocket") S.mode = "2d";
    renderDetailTrust();
    renderDock(r);
    dEl.root.classList.remove("swap"); void dEl.root.offsetWidth;
    if (!P.reduced()) dEl.root.classList.add("swap");
    showMode();
  }

  function sideRow(name, side) {
    if (!side) return `<div class="side"><span class="lb">${name}</span><span class="sd"></span><span class="tx">没算</span></div>`;
    const s = side.sim * 100, t = P.threshold * 100;
    return `<div class="side"><span class="lb">${name}</span>
      <span class="sd ${side.ok ? "" : "no"}" role="img" aria-label="${name}相似度 ${f2(side.sim)}，门限 ${f2(P.threshold)}"><span class="f" style="width:${s}%"></span><span class="tk2" style="left:${t}%"></span><span class="dot" style="left:${s}%"></span></span>
      <span class="tx ${side.ok ? "" : "no"}">${f2(side.sim)} ${side.ok ? "≥" : "<"} ${f2(P.threshold)}</span></div>`;
  }

  function renderDetailTrust() {
    if (!dEl.root || S.phase !== "done") return;
    const r = S.byId.get(S.sel);
    if (!r) return;
    // 裁决
    const failed = [r.tox && !r.tox.ok ? "毒性侧" : null, r.aff && !r.aff.ok ? "结合侧" : null].filter(Boolean);
    const bad = !r.trusted;
    dEl.verdict.innerHTML = r.error
      ? `<div class="dv bad"><div class="dv-h"><b>没认出来</b><span>这个分子解析失败，不参与排序</span></div></div>`
      : `<div class="dv ${bad ? "bad" : ""}">
        <div class="dv-h"><b>${bad ? "不可信" : "两边可信"}</b><span>${bad ? `${failed.join("、")}离训练集太远，别信` : "两侧都在训练集附近"}</span></div>
        ${sideRow("毒性侧", r.tox)}${sideRow("结合侧", r.aff)}
        <p class="dv-note">${r.segment === "control" ? `对照：${esc(noteZh(r))}。` : ""}数字是离训练集最近分子的相似度（0–1），低于门限 ${f2(P.threshold)} 就不信这一侧。</p>
      </div>`;
    // 三个数：预测 | 计算
    const q1 = P.bindPos(P.axis.iqr[0]) * 100, q2 = P.bindPos(P.axis.iqr[1]) * 100, md = P.bindPos(P.axis.median) * 100;
    const dz = (side) => (side && !side.ok ? "dz" : "");
    const d = r.desc || {};
    dEl.nums.innerHTML = `<div class="pred"><div class="n-h"><b>预测</b><span>带误差，不是测出来的</span></div>
        <div class="kv"><span class="k">结合 · KIBA</span><span class="val ${dz(r.aff)}"><span class="vv"><span class="a">≈</span>${f2(r.bind)}</span></span>
          <span class="ax ${r.aff && !r.aff.ok ? "bad" : ""}"><span class="iq" style="left:${q1}%;width:${q2 - q1}%"></span><span class="md" style="left:${md}%"></span><span class="sp" style="left:${r.bind == null ? 0 : P.bindPos(r.bind) * 100}%"></span></span>
          <span class="axl"><span>${P.fmt(D.axis.p1, 1)}</span><span>中位 ${P.fmt(P.axis.median, 1)}</span><span>${P.fmt(D.axis.p99, 1)}</span></span></div>
        <div class="kv"><span class="k">最高毒性风险</span><span class="val ${dz(r.tox)}"><span class="vv"><span class="a">≈</span>${f2(r.risk)}</span></span>
          <span class="sub">${esc(r.topEndpointZh || "")}${r.topEndpoint ? " · " + r.topEndpoint : ""}</span></div></div>
      <div class="comp"><div class="n-h"><b>计算</b><span>RDKit 算出，精确</span></div>
        <div class="kv"><span class="k">分子量</span><span class="val">${P.fmt(d.mol_weight, 1)}<small>Da</small></span></div>
        <div class="kv"><span class="k">cLogP</span><span class="val">${P.fmt(d.clogp, 2)}</span></div>
        <div class="kv"><span class="k">TPSA</span><span class="val">${P.fmt(d.tpsa, 1)}<small>Å²</small></span></div></div>`;
    dEl.meas.innerHTML = S.reveal
      ? `<div class="meas"><span>实测 <b>${r.measured == null ? "无实测" : f2(r.measured)}</b></span><span>预测 <b>${f2(r.bind)}</b></span>${r.measured == null || r.bind == null ? "" : `<span>预测 − 实测 <b>${(r.bind - r.measured >= 0 ? "+" : "−") + Math.abs(r.bind - r.measured).toFixed(2)}</b></span>`}</div>`
      : "";
    // 12 终点
    const probs = Object.entries(r.probs || {}).sort((a, b) => b[1] - a[1]);
    const veil = r.tox && !r.tox.ok && !S.unveiled.has(r.i);
    const re = r.tox && !r.tox.ok && S.unveiled.has(r.i);
    dEl.eps.innerHTML = `<div class="eps ${veil ? "veiled" : ""}" id="epsBox">
      ${probs.map(([k, v], n) => `<div class="ep-row ${n === 0 ? "top" : ""}"><span class="nm">${esc(P.ENDPOINT_ZH[k] || k)}<small>${k}</small></span><span class="tr"><i data-v="${v}" style="transform:scaleX(${veil ? 0 : v})"></i></span><span class="vl">${f2(v)}</span></div>`).join("")}
      ${veil ? `<button type="button" class="veil" id="veilBtn"><b>域外</b><span>毒性侧 ${f2(r.tox.sim)} &lt; ${f2(P.threshold)}，点开才看数字</span></button>` : ""}
    </div>${re ? `<div class="re-veil"><span>毒性侧不可信，这些数别当真</span><button class="btn sm" type="button" id="reVeil">盖回去</button></div>` : ""}`;
    const box = $("#epsBox");
    if (!veil && !P.reduced()) { $$(".tr i", box).forEach((el) => { el.style.transform = "scaleX(0)"; }); requestAnimationFrame(() => requestAnimationFrame(() => $$(".tr i", box).forEach((el) => { el.style.transform = `scaleX(${el.dataset.v})`; }))); }
    $("#veilBtn")?.addEventListener("click", () => { S.unveiled.add(r.i); renderDetailTrust(); });
    $("#reVeil")?.addEventListener("click", () => { S.unveiled.delete(r.i); renderDetailTrust(); });
  }

  /* 结构：2D / 3D / 口袋 */
  async function showMode() {
    if (!dEl.root) return;
    const r = S.byId.get(S.sel);
    if (!r) return;
    $$("#modeSeg button").forEach((b) => b.setAttribute("aria-checked", b.dataset.m === S.mode));
    dEl.p2d.classList.toggle("on", S.mode === "2d");
    dEl.p3d.classList.toggle("on", S.mode === "3d");
    dEl.pp.classList.toggle("on", S.mode === "pocket");
    dEl.cap.textContent = S.mode === "2d" ? "高亮的原子：摘掉它们，毒性预测会下降" : S.mode === "3d" ? "RDKit 生成的构象，拖动旋转" : "EGFR 1M17 晶体里原有的配体 AQ4，不是这个分子";
    if (dEl.stage.offsetWidth === 0) return;
    if (S.mode === "3d" && dEl.p3d.dataset.for !== String(r.i)) {
      dEl.p3d.dataset.for = String(r.i);
      dEl.p3d.innerHTML = '<div class="msg">正在取结构…</div>';
      const tok = (S.tok3 = (S.tok3 || 0) + 1);
      try {
        const host = document.createElement("div");
        host.style.cssText = "position:absolute;inset:0";
        dEl.p3d.appendChild(host);
        const v = await P.mount3D(host, r, { style: "stick" });
        if (tok !== S.tok3) return;
        S.v3 = v;
        if (!v) dEl.p3d.innerHTML = '<div class="msg">没有 3D 构象</div>';
        else dEl.p3d.querySelector(".msg")?.remove();
      } catch { if (tok === S.tok3) dEl.p3d.innerHTML = '<div class="msg err"><b>3D 取不到</b><span>3Dmol 没加载出来</span></div>'; }
    }
    if (S.mode === "pocket" && !dEl.pp.dataset.state) {
      dEl.pp.dataset.state = "loading";
      dEl.pp.innerHTML = '<div class="msg">正在取结构…</div>';
      const host = document.createElement("div");
      host.style.cssText = "position:absolute;inset:0";
      try {
        dEl.pp.appendChild(host);
        S.vp = await P.mountPocket(host);
        dEl.pp.querySelector(".msg")?.remove();
        dEl.pp.dataset.state = "ready";
      } catch {
        dEl.pp.dataset.state = "";
        dEl.pp.innerHTML = '<div class="msg err"><b>口袋取不到</b><span>需要通过 http 打开，且 data/ 里有 1M17</span><button class="btn sm" type="button" id="retryPocket">重试</button></div>';
        $("#retryPocket").onclick = showMode;
      }
    }
    S.v3?.resize?.(); S.vp?.resize?.();
  }
  function remount3D() {
    if (!dEl.root) return;
    S.v3 = null; S.vp = null;
    dEl.p3d.dataset.for = ""; dEl.p3d.innerHTML = "";
    dEl.pp.dataset.state = ""; dEl.pp.innerHTML = "";
    showMode();
  }

  /* 对接（模拟） */
  const DOCK_MS = 6000;
  function renderDock(r) {
    if (!hasStructure()) { dEl.dock.innerHTML = '<div class="dock none">这个蛋白没有本地结构，只给分数</div>'; return; }
    const st = S.dock.get(r.i);
    if (!st) {
      dEl.dock.innerHTML = `<div class="dock"><div class="row2"><button class="btn" type="button" id="dockGo">对接这个分子（约 47 秒）</button><span class="st">在口袋里放这个分子，Vina 打分</span></div><p class="fine">排名已经算好，对接不挡着它。</p></div>`;
      $("#dockGo").onclick = () => startDock(r.i);
    } else if (st.state === "run") {
      dEl.dock.innerHTML = `<div class="dock"><div class="row2"><span class="st" id="dockSt">对接中 0%</span><button class="btn sm" type="button" id="dockCancel">取消</button></div><div class="bar" role="progressbar" aria-label="对接进度" aria-valuemin="0" aria-valuemax="100" id="dockPb"><i id="dockBar"></i></div><p class="fine">原型：用 ${DOCK_MS / 1000} 秒模拟，不真跑 Vina</p></div>`;
      $("#dockCancel").onclick = () => cancelDock(r.i);
      paintDock(r.i);
    } else {
      dEl.dock.innerHTML = `<div class="dock"><div class="row2"><span class="st">模拟完成。原型不产生对接分数</span><button class="btn sm" type="button" id="dockGo">再对接一次</button></div></div>`;
      $("#dockGo").onclick = () => startDock(r.i);
    }
  }
  function paintDock(i) {
    const st = S.dock.get(i);
    if (!st || S.sel !== i) return;
    const bar = $("#dockBar"), tx = $("#dockSt");
    if (!bar) return;
    bar.style.transform = `scaleX(${st.p})`;
    tx.textContent = `对接中 ${Math.round(st.p * 100)}%`;
    $("#dockPb")?.setAttribute("aria-valuenow", Math.round(st.p * 100));
  }
  function startDock(i) {
    const st = { state: "run", p: 0, t0: performance.now() };
    S.dock.set(i, st);
    const tick = (now) => {
      if (S.dock.get(i) !== st || st.state !== "run") return;
      st.p = clamp((now - st.t0) / (P.reduced() ? 1500 : DOCK_MS), 0, 1);
      if (st.p >= 1) { st.state = "done"; if (S.sel === i) renderDock(S.byId.get(i)); return; }
      paintDock(i);
      st.raf = requestAnimationFrame(tick);
    };
    st.raf = requestAnimationFrame(tick);
    renderDock(S.byId.get(i));
  }
  function cancelDock(i) {
    const st = S.dock.get(i);
    if (st) cancelAnimationFrame(st.raf);
    S.dock.delete(i);
    if (S.sel === i) renderDock(S.byId.get(i));
    toast("已取消对接");
  }

  /* ------------------------------------------------------------ 工具条 */
  $$("#sortSeg button").forEach((b) => b.addEventListener("click", () => {
    S.sort = b.dataset.k;
    $$("#sortSeg button").forEach((x) => x.setAttribute("aria-checked", x === b));
    update();
  }));
  $("#onlyTrusted").addEventListener("change", (e) => { S.only = e.target.checked; update(); });
  function setReveal(v) {
    S.reveal = v; $("#reveal").checked = v;
    $("#table").classList.toggle("rv", v);
    renderDetailTrust();
  }
  $("#reveal").addEventListener("change", (e) => setReveal(e.target.checked));
  $("#exportBtn").addEventListener("click", () => {
    const rows = S.list;
    const head = ["rank", "id", "smiles", "kiba_score", "tox_risk_max", "tox_nn_tanimoto", "aff_nn_tanimoto", "trusted", "threshold"];
    const csv = [head.join(","), ...rows.map((r) => [r.rank, r.id, `"${r.smiles}"`, r.bind ?? "", r.risk ?? "", r.tox?.sim ?? "", r.aff?.sim ?? "", r.trusted ? 1 : 0, P.threshold].join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
    a.download = `xinggui-${S.protein.gene}-${rows.length}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast(`已导出 ${rows.length} 行`);
  });
  $("#thr").addEventListener("input", (e) => P.setThreshold(Number(e.target.value)));

  /* ------------------------------------------------------------ 顶栏弹层 */
  $("#eviBtn").href = $("#eviLink").href = P.evidenceHref();

  $("#proteinChip").addEventListener("click", (e) => openPop(e.currentTarget, "换蛋白", (pop) => {
    pop.innerHTML = `<h3>挑一个蛋白</h3><label class="search" for="popQ"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg><input id="popQ" type="search" placeholder="基因名 / 全名 / 登录号" autocomplete="off" spellcheck="false"></label><div class="chips" id="popChips" role="listbox" aria-label="蛋白"></div>`;
    const q = $("#popQ", pop), box = $("#popChips", pop);
    const pick = (t) => { S.protein = t; renderProtein(); fillChips($("#protChips"), $("#protQ").value, pickProtein); closePop(); if (S.phase === "done") toast(t.accession === "P00533" ? "EGFR" : "原型只存了 EGFR 的真实批次"); };
    fillChips(box, "", pick);
    q.addEventListener("input", () => fillChips(box, q.value, pick));
  }));

  $("#menuBtn").addEventListener("click", (e) => openPop(e.currentTarget, "菜单", (pop) => {
    const items = [
      ["跑过的", () => S.phase === "done" ? `<div class="mi-d">${esc(S.protein.gene)} · ${S.list.length} 个 · 本次<br><button class="btn sm" type="button" data-go="results" style="margin-top:6px">重开</button></div>` : `<div class="mi-d">还没跑过<br><button class="btn sm" type="button" data-go="submit" style="margin-top:6px">去跑一批</button></div>`],
      ["数从哪来", () => `<div class="mi-d">结合是 KIBA 分数，不是 pKd；板的高度取冷启动测试折 12,126 对的 1%–99%。毒性是 Tox21 的 12 个终点（校准后概率）。分子量、cLogP、TPSA 由 RDKit 算出，不是预测。</div>`],
      ["怎么读", () => `<div class="mi-d">每条泳道一个分子，越高结合越强，点越大越深毒性风险越高。虚线圈加拖尾是不可信：离训练集太远，尾越长越远。</div>`],
      ["快捷键", () => `<div class="mi-d">↑ ↓ 或 J K 换分子 · Esc 关栏 · R 揭晓实测 · / 搜蛋白</div>`],
    ];
    pop.innerHTML = items.map(([t], k) => `<button class="mi" type="button" data-k="${k}" aria-expanded="false">${t}${icon("chev")}</button><div data-d="${k}" hidden></div>`).join("")
      + `<div class="mi" style="cursor:default">配色</div><div class="pal">${PALS.map((p) => `<a href="${location.pathname}?palette=${p}${location.hash}" ${p === palette ? 'aria-current="true"' : ""}>${p}</a>`).join("")}</div>
         <button class="mi" type="button" id="wipe">清空本地数据</button>`;
    $$(".mi[data-k]", pop).forEach((b) => b.addEventListener("click", () => {
      const k = +b.dataset.k, box = $(`[data-d="${k}"]`, pop), open = box.hidden;
      box.hidden = !open; b.setAttribute("aria-expanded", open);
      if (open) {
        box.innerHTML = items[k][1]();
        $$("[data-go]", box).forEach((g) => g.addEventListener("click", () => { closePop(false); P.go(g.dataset.go); }));
      }
    }));
    $("#wipe", pop).addEventListener("click", () => {
      Object.keys(localStorage).filter((k) => k.startsWith("proto.")).forEach((k) => localStorage.removeItem(k));
      closePop(); toast("已清空本地数据");
    });
  }));

  function renderTheme() {
    const dark = DARK.includes(document.documentElement.dataset.palette);
    $("#themeBtn").innerHTML = icon(dark ? "sun" : "moon");
    $("#themeBtn").setAttribute("aria-label", dark ? "切到浅色" : "切到深色");
  }
  $("#themeBtn").addEventListener("click", () => {
    const cur = document.documentElement.dataset.palette, next = DARK.includes(cur) ? "silica" : "uv254";
    document.documentElement.dataset.palette = next;
    const u = new URL(location.href); u.searchParams.set("palette", next);
    history.replaceState(null, "", u);
    renderTheme();
    remount3D();
  });
  $("#menuBtn").innerHTML = icon("menu");
  $("#thrChip").addEventListener("click", () => {
    const go = () => { const t = $("#thr"); t.scrollIntoView({ block: "nearest" }); t.focus(); $(".thr").classList.remove("flash"); void $(".thr").offsetWidth; $(".thr").classList.add("flash"); };
    if (S.open && !wide()) { P.go("results"); setTimeout(go, 220); } else go();
  });

  /* ------------------------------------------------------------ 键盘 */
  document.addEventListener("keydown", (e) => {
    const tg = e.target;
    const typing = tg.matches?.("input, textarea, select, [contenteditable]");
    if (e.key === "Escape") {
      if (popAnchor) { closePop(); e.preventDefault(); return; }
      if (S.open && !wide()) { P.go("results"); e.preventDefault(); }
      return;
    }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (S.phase === "done") {
      if (e.key === "ArrowDown" || e.key === "j" || e.key === "J") { step(1); e.preventDefault(); }
      else if (e.key === "ArrowUp" || e.key === "k" || e.key === "K") { step(-1); e.preventDefault(); }
      else if (e.key === "r" || e.key === "R") { setReveal(!S.reveal); toast(S.reveal ? "已揭晓实测值" : "已盖住实测值"); }
    }
    if (e.key === "/") { e.preventDefault(); if (document.body.dataset.view === "submit") $("#protQ").focus(); else $("#proteinChip").click(); }
    if (e.key === "?") { e.preventDefault(); $("#menuBtn").click(); }
  });

  /* ------------------------------------------------------------ 投入页 */
  $("#runBtn").addEventListener("click", startRun);
  $("#cancelBtn").addEventListener("click", () => cancelRun());
  $("#protQ").addEventListener("input", (e) => fillChips($("#protChips"), e.target.value, pickProtein));
  $("#protQ").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { const b = $(".pchip", $("#protChips")); if (b) { b.click(); startRun(); } }
  });
  $("#ownBtn").addEventListener("click", () => {
    const v = $("#ownTa").value.trim();
    $("#ownNote").textContent = v ? "原型不接后端，自备分子这里只演示入口" : "先贴一行 SMILES";
  });

  /* ------------------------------------------------------------ 启动 */
  document.title = "星轨 · 层析板";
  renderTheme();
  renderProtein();
  fillChips($("#protChips"), "", pickProtein);
  P.onRoute(onRoute);
  (document.fonts?.ready || Promise.resolve()).then(() => { if (document.body.dataset.view) renderPlate(); });
})();
