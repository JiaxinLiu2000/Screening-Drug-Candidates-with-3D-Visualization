/* 方向：天气预报。三页同一个文件：#submit / #results / #molecule/<i>。数字只从 P 取。 */
(function () {
  "use strict";
  const P = window.P;
  P.applyPalette("sky");
  const html = document.documentElement;
  // 2D 结构图是后端画好的黑线白底 SVG；深色配色下整体反相
  if (/dark/.test(getComputedStyle(html).colorScheme)) html.dataset.scheme = "dark";

  const $ = (s, e = document) => e.querySelector(s);
  const $$ = (s, e = document) => [...e.querySelectorAll(s)];
  const h = (s) => { const t = document.createElement("template"); t.innerHTML = s.trim(); return t.content.firstElementChild; };
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const reduced = () => P.reduced();
  const EASE = "cubic-bezier(0.2, 0.7, 0.2, 1)";
  const app = $("#app");

  const IC = {
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    up: '<path d="m6 15 6-6 6 6"/>',
    copy: '<rect x="8" y="8" width="11" height="11" rx="3"/><path d="M5 15V7a2 2 0 0 1 2-2h8"/>',
    dl: '<path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14"/>',
    arrow: '<path d="M5 12h14m0 0-5-5m5 5-5 5"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  };
  const ic = (n) => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n]}</svg>`;

  const S = {
    sort: "bind", only: false, reveal: false, veil: new Set(),
    ran: false, running: null, chosen: P.target.accession, query: "",
    all: [], vis: [], entered: false, pushed: false, dock: new Map(),
  };
  const AX = P.axis;
  const iqrL = P.bindPos(AX.iqr[0]) * 100;
  const iqrW = P.bindPos(AX.iqr[1]) * 100 - iqrL;
  const thr2 = () => P.fmt(P.threshold, 2);

  /* ------------------------------------------------------------ 小工具 */
  function toast(msg) {
    const box = $("#toasts");
    const t = h(`<div class="toast">${esc(msg)}</div>`);
    box.appendChild(t);
    setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 160); }, 2200);
  }

  function tween(node, to, dec = 0) {
    if (!node) return;
    const from = node._v ?? to;
    node._v = to;
    cancelAnimationFrame(node._raf);
    if (reduced() || from === to) { node.textContent = to.toFixed(dec); return; }
    const t0 = performance.now(), d = 200;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - k, 3);
      node.textContent = (from + (to - from) * e).toFixed(dec);
      if (k < 1) node._raf = requestAnimationFrame(step);
    };
    node._raf = requestAnimationFrame(step);
  }

  /* ------------------------------------------------------------ 一行的零件 */
  const veiled = (r) => !r.trusted && !S.veil.has(r.id);
  const sideTxt = (r, side) => {
    const j = r[side], name = side === "tox" ? "毒性侧" : "结合侧";
    return j ? `${name} ${P.fmt(j.sim, 2)} ${j.ok ? "≥" : "<"} ${thr2()}` : "";
  };
  function tcs(r) {
    if (r.error) return `<span class="tcs"><span class="tc bad" role="img" aria-label="没认出这个分子" title="没认出这个分子">?</span></span>`;
    const cell = (side, ch) => {
      const j = r[side]; if (!j) return "";
      const t = sideTxt(r, side);
      return `<span class="tc ${j.ok ? "ok" : "bad"}" role="img" aria-label="${t}" title="${t}">${ch}</span>`;
    };
    return `<span class="tcs">${cell("tox", "毒")}${cell("aff", "合")}</span>`;
  }
  function bindHTML(r) {
    if (r.error || r.bind == null) return `<span class="bar hatch"><span class="track"></span></span><span class="val">—</span>`;
    const v = veiled(r);
    const pos = P.bindPos(r.bind) * 100;
    const mk = S.reveal && r.measured != null ? `<i class="mk" style="left:${P.bindPos(r.measured) * 100}%" title="实测 ${P.fmt(r.measured, 2)}"></i>` : "";
    const track = `<span class="track">${r.trusted ? `<i class="iqr" style="left:${iqrL}%;width:${iqrW}%"></i>` : ""}${v ? "" : `<i class="dot${r.trusted ? "" : " ghost"}" style="left:${pos}%"></i>`}${mk}</span>`;
    if (r.trusted) return `<span class="bar">${track}</span><span class="val">${P.fmt(r.bind, 2)}</span>`;
    return `<button class="veil" type="button" data-veil="${r.id}" aria-pressed="${!v}" aria-label="${v ? "无预报覆盖，点开看分数" : "收起分数"}">` +
      `<span class="bar hatch">${track}${v ? '<span class="pill">无预报覆盖</span>' : ""}</span>` +
      `<span class="val ${v ? "veiled" : "warn"}">${v ? "域外" : P.fmt(r.bind, 2)}</span></button>`;
  }
  function riskHTML(r) {
    if (r.error || r.risk == null) return `<b class="rv">—</b>`;
    const ep = `<small title="${esc(r.topEndpointZh)} ${esc(r.topEndpoint)}">${esc(r.topEndpointZh)}</small>`;
    if (r.trusted) return `<b class="rv">${P.pct(r.risk)}</b>${ep}`;
    const v = veiled(r);
    return `<button class="veil" type="button" data-veil="${r.id}" aria-pressed="${!v}" aria-label="${v ? "无预报覆盖，点开看风险" : "收起风险"}">` +
      (v ? `<span class="val veiled">域外</span>` : `<b class="rv warn">${P.pct(r.risk)}</b>${ep}`) + `</button>`;
  }
  function thumbSvg(r) {
    const d = P.detail(r);
    return d && d.svg ? d.svg.replace(/^[\s\S]*?(<svg)/, "$1") : "";
  }
  function makeRow(r) {
    return h(`<li class="row" data-id="${r.id}"><div class="c-rank"></div><div class="c-thumb" aria-hidden="true">${thumbSvg(r)}</div><div class="c-id"></div><div class="c-trust"></div><div class="c-sims"></div><div class="c-bind"></div><div class="c-risk"></div><div class="meas"><span class="m1"></span><span class="m2"></span></div></li>`);
  }
  function paintRow(li, r) {
    $(".c-rank", li).textContent = r.rank ?? "";
    const label = `${r.id}，第 ${r.rank} 名，${r.trusted ? "两边都可信" : P.why(r)}，打开详情`;
    $(".c-id", li).innerHTML =
      `<div class="idl"><button class="open" type="button" data-open="${r.i}" aria-label="${esc(label)}">${r.id}</button>${r.segment === "filler" ? '<span class="tag">无实测</span>' : ""}</div>` +
      `<p class="why${r.trusted ? "" : " bad"}" title="${esc(P.why(r))}">${esc(P.why(r))}</p>`;
    $(".c-trust", li).innerHTML = tcs(r);
    const sim = (j, ch) => j ? `<div class="${j.ok ? "" : "bad"}">${ch} ${P.fmt(j.sim, 2)}</div>` : "";
    $(".c-sims", li).innerHTML = sim(r.tox, "毒") + sim(r.aff, "合");
    $(".c-bind", li).innerHTML = bindHTML(r);
    $(".c-risk", li).innerHTML = riskHTML(r);
    const m1 = $(".m1", li), m2 = $(".m2", li);
    if (r.measured != null) {
      m1.innerHTML = `<em>实测</em>${P.fmt(r.measured, 2)}`;
      const err = r.bind - r.measured;
      m2.innerHTML = veiled(r) || r.bind == null ? `<em>误差</em>—` : `<em>误差</em>${err >= 0 ? "+" : "−"}${P.fmt(Math.abs(err), 2)}`;
    } else { m1.innerHTML = `<em>实测</em>无实测`; m2.innerHTML = `<em>误差</em>—`; }
    li.classList.toggle("is-bad", !r.trusted);
  }

  const legendHTML = () => `
    <h2>怎么读一行</h2>
    <ul>
      <li>
        <div class="lg"><span class="bar"><span class="track"><i class="iqr" style="left:${iqrL}%;width:${iqrW}%"></i><i class="dot" style="left:${P.bindPos(AX.median) * 100}%"></i></span></span>
        <div class="lg-cap"><span>${P.fmt(AX.p1, 1)}</span><span>${P.fmt(AX.p99, 1)}</span></div></div>
        <p>整条线是实测分布（第 1 到第 99 百分位）；浅色段是常见范围 ${P.fmt(AX.iqr[0], 1)}–${P.fmt(AX.iqr[1], 1)}；圆点是这个分子的预测结合分数，上图画在中位数 ${P.fmt(AX.median, 1)}</p>
      </li>
      <li>
        <div class="lg"><span class="bar hatch"><span class="track"></span><span class="pill">无预报覆盖</span></span></div>
        <p>斜纹表示分子离训练集太远，预测不作数；分数藏起来，点一下才露出</p>
      </li>
      <li>
        <div class="tcs"><span class="tc ok">毒</span><span class="tc bad">合</span></div>
        <p>毒性侧和结合侧各一格，实心是过了门限，虚线空心是没过</p>
      </li>
    </ul>`;

  /* ------------------------------------------------------------ 投入页 */
  const chipsFor = (q) => {
    const list = P.targets;
    if (q) {
      const k = q.trim().toLowerCase();
      return list.filter((t) => t.gene.toLowerCase().includes(k) || t.name.toLowerCase().includes(k) || t.accession.toLowerCase().includes(k)).slice(0, 12);
    }
    const top = list.slice(0, 10);
    return top.some((t) => t.accession === P.target.accession) ? top : [P.target, ...top];
  };
  function chipsHTML() {
    const cs = chipsFor(S.query);
    if (!cs.length) return `<p class="pchip-note">没有这个蛋白</p>`;
    return cs.map((t) => `<button class="pchip" type="button" role="radio" aria-checked="${t.accession === S.chosen}" data-acc="${t.accession}" title="${esc(t.name)} · ${t.accession}">${esc(t.gene)}<small>${t.measured}</small></button>`).join("") +
      `<p class="pchip-note" style="width:100%">${S.query ? "按实测条数排序" : `常用 · 共 ${P.targets.length} 个蛋白，数字是实测条数`}</p>`;
  }
  function showSubmit() {
    document.title = "投入 · 星轨";
    $("#protChip").hidden = false;
    app.innerHTML = `
      <section class="submit" aria-label="投入">
        <div>
          <h1>给一个蛋白，我们抽 50 个分子来排</h1>
          <p class="lede">按结合与毒性排名，并标出哪些预测不能信</p>
          <div class="card pick">
            <label class="search"><span class="vh">搜蛋白</span>${ic("search")}<input id="q" type="search" placeholder="基因名、全名或登录号" autocomplete="off" value="${esc(S.query)}"></label>
            <div class="chips" id="chips" role="radiogroup" aria-label="蛋白">${chipsHTML()}</div>
            <div class="runrow">
              <button class="btn primary xl run" id="run" type="button"><i class="fill"></i><span class="txt">抽 50 个来跑 · ${esc(P.target.gene)}</span></button>
              <button class="btn xl" id="cancel" type="button" hidden>取消</button>
            </div>
            <p class="note">分子从模型没见过的留出集里抽；最后 3 个是故意加的对照</p>
            <div class="own">
              <div><button class="linkbtn" id="ownBtn" type="button" aria-expanded="false" aria-controls="ownBox">自备分子</button></div>
              <div id="ownBox" hidden class="own">
                <label class="vh" for="ownTa">SMILES，每行一个</label>
                <textarea id="ownTa" placeholder="每行一个 SMILES" spellcheck="false"></textarea>
                <div><button class="btn sm" id="ownGo" type="button">用这些来跑</button></div>
              </div>
            </div>
          </div>
        </div>
        <aside class="card legend" aria-label="怎么读一行">${legendHTML()}</aside>
      </section>
      <section class="skel" id="skel" hidden aria-hidden="true"></section>`;
    wireSubmit();
  }
  function wireSubmit() {
    const q = $("#q"), chips = $("#chips"), run = $("#run"), cancel = $("#cancel");
    q.addEventListener("input", () => { S.query = q.value; chips.innerHTML = chipsHTML(); });
    chips.addEventListener("click", (e) => {
      const b = e.target.closest(".pchip"); if (!b) return;
      if (b.dataset.acc !== P.target.accession) { toast("这个原型只带 EGFR 的真实快照"); return; }
      S.chosen = b.dataset.acc; chips.innerHTML = chipsHTML();
    });
    $("#ownBtn").addEventListener("click", (e) => {
      const box = $("#ownBox"), open = box.hidden;
      box.hidden = !open; e.currentTarget.setAttribute("aria-expanded", String(open));
      if (open) $("#ownTa").focus();
    });
    $("#ownGo").addEventListener("click", () => toast("原型里不接后端，自备分子在这里排队"));
    run.addEventListener("click", startRun);
    cancel.addEventListener("click", stopRun);
    if (S.running) paintRun();
  }
  function startRun() {
    if (S.running) return;
    const total = P.tally().n;
    S.running = { n: 0, total, t0: performance.now(), dur: reduced() ? 800 : 1000 };
    paintRun();
    const skel = $("#skel");
    skel.hidden = false;
    skel.innerHTML = `<ul class="panel">${Array.from({ length: 6 }, () => `<li class="row"><i></i><i></i><i></i></li>`).join("")}</ul>`;
    S.running.timer = setInterval(() => {
      const k = Math.min(1, (performance.now() - S.running.t0) / S.running.dur);
      S.running.n = Math.round(k * total);
      paintRun();
      if (k >= 1) { clearInterval(S.running.timer); S.running = null; S.ran = true; P.go("results"); }
    }, 50);
  }
  function stopRun() {
    if (!S.running) return;
    clearInterval(S.running.timer); S.running = null;
    const run = $("#run"); if (!run) return;
    run.removeAttribute("aria-busy"); run.disabled = false;
    run.style.setProperty("--p", 0);
    $(".txt", run).textContent = `抽 50 个来跑 · ${P.target.gene}`;
    $("#cancel").hidden = true; $("#skel").hidden = true;
    toast("已取消");
  }
  function paintRun() {
    const run = $("#run"); if (!run || !S.running) return;
    run.setAttribute("aria-busy", "true"); run.disabled = true;
    run.style.setProperty("--p", S.running.n / S.running.total);
    $(".txt", run).textContent = `已打完 ${S.running.n} / ${S.running.total}`;
    $("#cancel").hidden = false;
  }

  /* ------------------------------------------------------------ 结果页 */
  let R = null; // 结果页的骨架，只建一次
  const rowEls = new Map();

  function buildResults() {
    const el = h(`
      <section class="results" aria-label="结果">
        <div class="side">
          <section class="card today" id="today" aria-label="今日"></section>
          <section class="card controls" id="controls" aria-label="设置">
            <button class="ctl-toggle" id="ctlToggle" type="button" aria-expanded="false" aria-controls="ctlBody"><span>门限 <b id="ctlSum">0.40</b> · 排序、只看可信、导出</span>${ic("down")}</button>
            <div class="ctl-body" id="ctlBody">
            <div class="thr">
              <div class="ctl-h"><b id="thrLab">门限</b><span class="thr-v" id="thrV">0.40</span></div>
              <div class="range"><input id="thr" type="range" min="0" max="0.9" step="0.01" aria-labelledby="thrLab" aria-describedby="thrHint">
                <div class="scale" aria-hidden="true"><span style="left:0">0</span><span style="left:${(0.4 / 0.9) * 100}%">0.40 默认</span><span style="left:100%">0.90</span></div></div>
              <p class="lab" id="thrHint" style="margin-top:2px">离训练集的相似度低于它，就判不可信</p>
              <a class="evlink" id="evlink2" href="${P.evidenceHref()}" target="_blank" rel="noopener">怎么测出来的 ${ic("arrow")}</a>
            </div>
            <div class="sort"><span class="lab" id="sortLab">排序</span>
              <div class="seg" role="group" aria-labelledby="sortLab" id="sort">
                <button type="button" data-k="bind" aria-pressed="true">结合</button><button type="button" data-k="risk" aria-pressed="false">风险</button><button type="button" data-k="dist" aria-pressed="false">距离</button><button type="button" data-k="input" aria-pressed="false">原顺序</button>
              </div></div>
            <div class="toggles">
              <button class="switch" type="button" role="switch" aria-checked="false" id="swOnly"><span class="st"><b>只看可信</b></span><span class="sw"></span></button>
              <button class="switch" type="button" role="switch" aria-checked="false" id="swReveal"><span class="st"><b>揭晓实测值</b><small>多出实测和误差，按 R</small></span><span class="sw"></span></button>
            </div>
            <button class="btn" id="export" type="button">${ic("dl")}导出 CSV</button>
            </div>
          </section>
          <details class="legend-d"><summary>怎么读一行${ic("down")}</summary><div class="legend">${legendHTML()}</div></details>
        </div>
        <div class="list" id="list"><div class="colhead" id="colhead" aria-hidden="true">
            <span class="h-id">分子</span><span class="h-trust">信任</span><span class="h-sims">相似度</span>
            <span class="h-bind"><span>结合 · KIBA<span class="axl"><span>${P.fmt(AX.p1, 1)}</span><span>${P.fmt(AX.p99, 1)}</span></span></span></span>
            <span class="h-risk">风险概率</span><span class="h-m1">实测</span><span class="h-m2">误差</span></div>
          <div id="groups"></div></div>
      </section>`);
    $("#ctlToggle", el).addEventListener("click", (e) => {
      const c = $("#controls", el), o = !c.classList.contains("open");
      c.classList.toggle("open", o); e.currentTarget.setAttribute("aria-expanded", String(o));
    });
    const thr = $("#thr", el);
    thr.value = P.threshold;
    thr.addEventListener("input", () => P.setThreshold(+thr.value));
    P.onChange(() => schedule());
    $("#sort", el).addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      S.sort = b.dataset.k; schedule();
    });
    $("#swOnly", el).addEventListener("click", () => { S.only = !S.only; schedule(); });
    $("#swReveal", el).addEventListener("click", toggleReveal);
    $("#export", el).addEventListener("click", exportCsv);
    el.addEventListener("click", onResultsClick);
    return el;
  }
  function onResultsClick(e) {
    const v = e.target.closest("[data-veil]");
    if (v) { toggleVeil(v.dataset.veil); return; }
    const o = e.target.closest("[data-open]");
    if (o) { openFrom(+o.dataset.open); return; }
    const a = e.target.closest("[data-act]");
    if (a?.dataset.act === "reset-t") { P.setThreshold(0.4); }
    if (a?.dataset.act === "show-all") { S.only = false; schedule(); }
  }
  function openFrom(i) { S.pushed = true; P.go("molecule", i); }
  function toggleVeil(id) {
    S.veil.has(id) ? S.veil.delete(id) : S.veil.add(id);
    schedule({ flip: false });
    if (layerOpen && cur != null) { const r = curRow(); if (r) paintVeilables(r); }
  }
  function toggleReveal() {
    S.reveal = !S.reveal; schedule();
    if (layerOpen && cur != null) { const r = curRow(); if (r) paintPred(r); }
  }
  function exportCsv() {
    const rows = P.ranked(S.sort);
    const head = ["名次", "编号", "SMILES", "结合分数", "最高毒性风险", "最高终点", "毒性侧相似度", "结合侧相似度", "两边都可信"];
    const csv = [head, ...rows.map((r) => [r.rank, r.id, r.smiles, r.bind ?? "", r.risk ?? "", r.topEndpoint ?? "", r.tox?.sim ?? "", r.aff?.sim ?? "", r.trusted ? "是" : "否"])]
      .map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `${P.target.gene}_排名.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast(`已导出 ${rows.length} 行`);
  }

  let pending = null;
  function schedule(opts) {
    pending = { ...(pending || {}), ...(opts || {}) };
    if (schedule.raf) return;
    schedule.raf = requestAnimationFrame(() => {
      schedule.raf = 0; const o = pending; pending = null; update(o);
    });
  }

  function paintSummary(all, t) {
    const today = $("#today");
    const best = all.find((r) => r.trusted && r.segment !== "control");
    if (!today.firstChild) {
      today.innerHTML = `
        <div class="today-top"><span class="daypill">今日</span><span id="tSub"></span></div>
        <h1 class="verdict" id="verdict"></h1>
        <ul class="sides">
          <li><span class="tc bad" aria-hidden="true">毒</span>毒性侧不可信 <b data-n="toxOut">0</b></li>
          <li><span class="tc bad" aria-hidden="true">合</span>结合侧不可信 <b data-n="affOut">0</b></li>
          <li>没跑成 <b data-n="failed">0</b></li>
        </ul>
        <div class="best" id="best"><h3>排第一的可信分子</h3><div id="bestBody"></div></div>`;
    }
    $("#tSub").textContent = `${P.target.gene} · ${t.n} 个分子 · 门限 ${thr2()}`;
    const vd = $("#verdict");
    const mode = t.trusted ? "some" : "none";
    if (vd.dataset.mode !== mode) {
      vd.dataset.mode = mode;
      vd.innerHTML = t.trusted ? `${t.n} 个里 <span class="n" id="vn">0</span> 个两边都可信` : `${t.n} 个里没有一个两边都可信`;
      vd.querySelector("#vn") && (vd.querySelector("#vn")._v = undefined);
    }
    if (t.trusted) tween($("#vn"), t.trusted);
    for (const k of ["toxOut", "affOut", "failed"]) tween($(`[data-n="${k}"]`, today), t[k]);
    const body = $("#bestBody");
    if (best) {
      const li = makeRow(best); paintRow(li, best);
      body.innerHTML = ""; const ul = h(`<ul class="panel"></ul>`); ul.appendChild(li); body.appendChild(ul);
    } else {
      body.innerHTML = `<p class="none">门限 ${thr2()} 下一个也没有，调低一点再看</p>`;
    }
  }

  function update({ flip = true } = {}) {
    if (!R) return;
    const first = !S.entered;
    const all = P.ranked(S.sort);
    S.all = all;
    const t = P.tally(all);
    paintSummary(all, t);

    // 控件
    const thr = $("#thr"); thr.value = P.threshold; thr.style.setProperty("--p", (P.threshold / 0.9) * 100 + "%");
    tween($("#thrV"), P.threshold, 2);
    $("#ctlSum").textContent = thr2();
    $$("#sort button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.k === S.sort)));
    $("#swOnly").setAttribute("aria-checked", String(S.only));
    $("#swReveal").setAttribute("aria-checked", String(S.reveal));
    const list = $("#list");
    if (S.reveal) list.dataset.reveal = ""; else delete list.dataset.reveal;

    // FLIP：先记位置
    const before = new Map();
    if (flip && !first) rowEls.forEach((li, id) => { if (li.isConnected) before.set(id, li.getBoundingClientRect().top); });

    const vis = S.only ? all.filter((r) => r.trusted) : all;
    S.vis = vis;
    const groups = $("#groups");
    const ch = (R._ch ||= $("#colhead"));
    groups.textContent = "";
    ch.remove();
    if (!vis.length) {
      groups.appendChild(h(`<div class="empty"><div class="hd" aria-hidden="true"></div><h2>没有两边都可信的分子</h2><p>门限 ${thr2()} 太严，没有分子离训练集这么近</p><div class="acts"><button class="btn primary" data-act="reset-t" type="button">放回 0.40</button><button class="btn" data-act="show-all" type="button">看全部</button></div></div>`));
      return finish();
    }
    const defs = [
      { rs: vis.filter((r) => r.segment !== "control" && r.trusted), title: "两边都可信", hint: "" },
      { rs: vis.filter((r) => r.segment !== "control" && !r.trusted), title: "无预报覆盖", hint: "毒、合两格，哪格虚线空心，就是哪一侧离训练集太远" },
      { rs: vis.filter((r) => r.segment === "control"), title: "对照 · 我们故意加的", hint: "故意掺入的域外分子，看模型会怎么判" },
    ];
    let idx = 0;
    const order = [];
    for (const g of defs) {
      if (!g.rs.length) continue;
      const sec = h(`<section aria-label="${g.title}"><div class="gh"><h2>${g.title}</h2><span class="n">${g.rs.length} 个</span>${g.hint ? `<p>${g.hint}</p>` : ""}</div><ul class="panel"></ul></section>`);
      const ul = $("ul", sec);
      if (!order.length) sec.insertBefore(ch, ul);
      for (const r of g.rs) {
        let li = rowEls.get(r.id);
        if (!li) { li = makeRow(r); rowEls.set(r.id, li); }
        paintRow(li, r);
        if (first) { li.classList.add("enter"); li.style.setProperty("--i", Math.min(idx, 14) + 3); }
        ul.appendChild(li); order.push([r.id, li]); idx++;
      }
      groups.appendChild(sec);
    }
    // FLIP：再播放
    if (flip && !first && !reduced()) {
      for (const [id, li] of order) {
        const y0 = before.get(id);
        if (y0 == null) { li.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: EASE }); continue; }
        const dy = y0 - li.getBoundingClientRect().top;
        if (Math.abs(dy) > 1) li.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 220, easing: EASE });
      }
    }
    finish();
    function finish() {
      if (layerOpen && cur != null) { const r = curRow(); if (r) { paintAll(r); const rk = $("#mRk", card); if (rk) rk.textContent = `第 ${r.rank} 名 · 共 ${S.all.length} 个`; } }
      if (first) {
        S.entered = true;
        $("#today").classList.add("enter"); $("#controls").classList.add("enter"); $("#controls").style.setProperty("--i", 1);
        setTimeout(() => $$(".enter", R).forEach((n) => { n.classList.remove("enter"); n.style.removeProperty("--i"); }), 900);
      }
    }
  }

  function showResults() {
    document.title = "结果 · 星轨";
    if (!R) R = buildResults();
    if (app.firstElementChild !== R) { app.textContent = ""; app.appendChild(R); }
    update({ flip: false });
  }

  /* ------------------------------------------------------------ 单体：弹层 / 抽屉 */
  const layer = $("#layer"), card = $("#mcard");
  let layerOpen = false, cur = null, mode = "2d", mounted = {}, tok = 0, opener = null;
  const phone = () => matchMedia("(max-width: 767px)").matches;
  function curRow() { return S.all.find((r) => r.i === cur); }

  function openLayer(i) {
    S.ran = true;
    if (!S.all.length) update({ flip: false });
    const r = S.all.find((x) => x.i === i);
    if (!r) { history.replaceState(null, "", "#results"); return; }
    opener = document.activeElement;
    layerOpen = true;
    document.body.dataset.lock = "";
    layer.hidden = false;
    layer.dataset.state = "enter";
    card.style.removeProperty("--y");
    card.dataset.snap = "half";
    buildCard(r);
    if (phone()) { card.style.setProperty("--y", "100%"); }
    void layer.offsetWidth;
    layer.dataset.state = "open";
    if (phone()) setSnap("half");
    $("#topbar").inert = true; app.inert = true;
    requestAnimationFrame(() => $(".close", card)?.focus({ preventScroll: true }));
  }
  function hideLayer() {
    if (!layerOpen) return;
    layerOpen = false;
    layer.dataset.state = "closing";
    if (phone()) card.style.setProperty("--y", "100%");
    $("#topbar").inert = false; app.inert = false;
    const done = () => {
      if (layerOpen) return;
      layer.hidden = true; layer.dataset.state = "closed"; delete document.body.dataset.lock;
      card.innerHTML = ""; mounted = {}; tok++;
    };
    setTimeout(done, reduced() ? 0 : 160);
    const i = cur; cur = null;
    const back = $(`[data-open="${i}"]`, app);
    (back || opener)?.focus?.({ preventScroll: true });
  }
  function closeLayer() {
    if (!layerOpen) return;
    if (S.pushed) { S.pushed = false; history.back(); }
    else { history.replaceState(null, "", "#results"); hideLayer(); }
  }
  function step(d) {
    const list = S.vis.find((r) => r.i === cur) ? S.vis : S.all;
    const k = list.findIndex((r) => r.i === cur);
    const n = list[k + d];
    if (!n) { toast(d > 0 ? "已经是最后一个" : "已经是第一个"); return; }
    history.replaceState(null, "", "#molecule/" + n.i);
    buildCard(n);
    if (phone()) card.scrollTop = 0;
    $(".mbody", card).scrollTop = 0;
  }

  function trustSummary(r) {
    if (r.error) return "没认出这个分子";
    if (r.trusted) return "两边都可信";
    const bad = [];
    if (r.tox && !r.tox.ok) bad.push("毒性侧");
    if (r.aff && !r.aff.ok) bad.push("结合侧");
    return bad.join("、") + "不可信";
  }
  function gauge(r, side, name, ch) {
    const j = r[side]; if (!j) return "";
    return `<div class="gauge ${j.ok ? "ok" : "bad"}">
      <div class="gl"><span class="tc ${j.ok ? "ok" : "bad"}" aria-hidden="true">${ch}</span>${name}<b>${P.fmt(j.sim, 2)}</b><span class="rel">${j.ok ? "≥" : "<"} ${thr2()}</span></div>
      <div class="gt" role="img" aria-label="${name}相似度 ${P.fmt(j.sim, 2)}，门限 ${thr2()}"><i class="gf" style="width:${j.sim * 100}%"></i><i class="gk" style="left:${P.threshold * 100}%"><span>${thr2()}</span></i></div>
      <p>${j.ok ? "在训练集附近" : "离训练集太远，别信"}</p></div>`;
  }

  function buildCard(r) {
    cur = r.i; mode = "2d"; mounted = {}; tok++;
    const list = S.vis.find((x) => x.i === r.i) ? S.vis : S.all;
    const k = list.findIndex((x) => x.i === r.i);
    const det = P.detail(r);
    card.innerHTML = `
      <div class="grab" id="grab"><i class="handle" aria-hidden="true"></i>
        <header class="mhead">
          <div class="mt"><h2 id="mTitle">${r.id}</h2><span class="rk" id="mRk">第 ${r.rank} 名 · 共 ${S.all.length} 个</span><span id="mTcs">${tcs(r)}</span></div>
          <div class="mnav">
            <button class="btn sm" type="button" data-act="prev" aria-label="上一个" title="上一个（↑）" ${k <= 0 ? "disabled" : ""}>${ic("up")}<span class="lbl">上一个</span></button>
            <button class="btn sm" type="button" data-act="next" aria-label="下一个" title="下一个（↓）" ${k >= list.length - 1 ? "disabled" : ""}>${ic("down")}<span class="lbl">下一个</span></button>
            <button class="iconbtn close" type="button" data-act="close" aria-label="关闭" title="关闭（Esc）">${ic("x")}</button>
          </div>
        </header>
        <div class="smiles"><code title="${esc(r.smiles)}">${esc(r.smiles)}</code><button class="iconbtn" type="button" data-act="copy" aria-label="复制 SMILES" title="复制 SMILES">${ic("copy")}</button></div>
      </div>
      <div class="mbody"><div class="mcols">
        <div class="col">
          <section class="sec" data-sec="verdict"></section>
          <section class="sec pred" data-sec="pred"></section>
          <section class="sec calc" data-sec="calc"></section>
        </div>
        <div class="col">
          <section class="sec" data-sec="struct"><div class="sec-h"><h3>结构</h3>
            <div class="seg" role="group" aria-label="视图" id="vseg"><button type="button" data-mode="2d" aria-pressed="true">2D</button><button type="button" data-mode="3d" aria-pressed="false">3D</button><button type="button" data-mode="pocket" aria-pressed="false">口袋</button></div></div>
            <div class="stage-wrap"><div class="stage" id="stage"><div class="s2d" data-pane="2d"></div><div class="s3d" data-pane="3d" hidden></div><div class="spk" data-pane="pocket" hidden></div></div>
            <p class="cap" id="stcap"></p></div></section>
          <section class="sec eps" data-sec="eps"></section>
          <section class="sec" data-sec="dock"></section>
        </div>
      </div></div>`;
    paintAll(r);
    setMode("2d", true);
    if (!det) $(".s2d", card).innerHTML = `<p class="cap">没有结构图</p>`;
  }
  function paintAll(r) {
    paintVerdict(r); paintPred(r); paintCalc(r); paintEps(r); paintDock(r);
    const t = $("#mTcs", card); if (t) t.innerHTML = tcs(r);
  }
  function paintVeilables(r) { paintPred(r); paintEps(r); }
  const sec = (n) => $(`[data-sec="${n}"]`, card);

  function paintVerdict(r) {
    const s = sec("verdict"); if (!s) return;
    s.innerHTML = `<div class="sec-h"><h3>可信吗</h3><small>离训练集最近的分子有多像</small></div>
      <p class="vsum ${r.trusted ? "" : "bad"}">${trustSummary(r)}</p>
      ${r.error ? "" : gauge(r, "tox", "毒性侧", "毒") + gauge(r, "aff", "结合侧", "合")}`;
  }
  function paintPred(r) {
    const s = sec("pred"); if (!s) return;
    const v = veiled(r);
    const head = `<div class="sec-h"><h3>预测</h3><span class="unc" title="模型的预测，不是测量">有不确定</span></div>`;
    if (r.error) { s.innerHTML = head + `<p class="cap">没认出这个分子</p>`; return; }
    if (v) {
      s.innerHTML = head + `<button class="veil bigveil" type="button" data-veil="${r.id}" aria-pressed="false" aria-label="无预报覆盖，点开看预测"><span>无预报覆盖</span><small>结合和毒性都藏着，点开看</small></button>`;
      return;
    }
    const pos = P.bindPos(r.bind) * 100;
    const mk = S.reveal && r.measured != null ? `<i class="mk" style="left:${P.bindPos(r.measured) * 100}%" title="实测 ${P.fmt(r.measured, 2)}"></i>` : "";
    s.innerHTML = head + `
      <div class="pr"><span class="k">结合 · KIBA 分数</span><span class="v ${r.trusted ? "" : "warn"}" style="${r.trusted ? "" : "color:var(--warn-ink)"}">${P.fmt(r.bind, 2)}</span>
        <span class="bar"><span class="track"><i class="iqr" style="left:${iqrL}%;width:${iqrW}%"></i><i class="dot${r.trusted ? "" : " ghost"}" style="left:${pos}%"></i>${mk}</span></span>
        <div class="axl"><span>${P.fmt(AX.p1, 1)}</span><span>浅色段 ${P.fmt(AX.iqr[0], 1)}–${P.fmt(AX.iqr[1], 1)} 是常见范围</span><span>${P.fmt(AX.p99, 1)}</span></div></div>
      <div class="pr"><span class="k">最高毒性风险概率</span><span class="v" style="${r.trusted ? "" : "color:var(--warn-ink)"}">${P.pct(r.risk)}</span><span class="s">${esc(r.topEndpointZh)} · ${esc(r.topEndpoint)}</span></div>
      ${!r.trusted ? `<button class="fold" type="button" data-veil="${r.id}" aria-pressed="true">收起</button>` : ""}
      ${S.reveal ? `<p class="meas-line">${r.measured != null ? `实测 ${P.fmt(r.measured, 2)} · 误差 ${r.bind - r.measured >= 0 ? "+" : "−"}${P.fmt(Math.abs(r.bind - r.measured), 2)}` : "这个分子没有该蛋白的实测值"}</p>` : ""}`;
  }
  function paintCalc(r) {
    const s = sec("calc"); if (!s) return;
    const d = r.desc || {};
    s.innerHTML = `<div class="sec-h"><h3>计算值</h3><small>RDKit 算出来的，不是预测</small></div>
      <dl class="calcs"><div><dt>分子量</dt><dd>${P.fmt(d.mol_weight, 1)}</dd></div><div><dt>cLogP</dt><dd>${P.fmt(d.clogp, 2)}</dd></div><div><dt>TPSA</dt><dd>${P.fmt(d.tpsa, 1)}</dd></div></dl>`;
  }
  function paintEps(r) {
    const s = sec("eps"); if (!s) return;
    const v = veiled(r);
    const probs = r.probs || {};
    const items = Object.entries(probs).filter(([, p]) => p != null).sort((a, b) => b[1] - a[1]);
    s.innerHTML = `<div class="sec-h"><h3>12 个毒性终点</h3><small>校准后的概率</small></div>
      <div class="epwrap" data-veil="${v ? "on" : "off"}">
        <ul>${items.map(([k, p], n) => `<li class="${n === 0 ? "top" : ""}"><span class="en">${esc(P.ENDPOINT_ZH[k] || k)}<small>${esc(k)}</small></span><span class="eb"><i style="width:${(p * 100).toFixed(1)}%"></i></span><span class="ev">${P.pct(p)}</span></li>`).join("")}</ul>
        ${v ? `<button class="epveil" type="button" data-veil="${r.id}" aria-label="域外，点开看 12 个终点"><span>域外</span><small>离训练集太远，点开才看</small></button>` : ""}
      </div>
      ${!v && !r.trusted ? `<button class="fold" type="button" data-veil="${r.id}" aria-pressed="true" style="margin-top:8px">收起</button>` : ""}`;
  }

  /* 结构：2D / 3D / 口袋 */
  function setMode(m, force) {
    if (m === mode && !force) return;
    mode = m;
    $$("#vseg button", card).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === m)));
    $$("[data-pane]", card).forEach((p) => { p.hidden = p.dataset.pane !== m; });
    const r = curRow(); if (!r) return;
    const cap = $("#stcap", card);
    const msgOf = (pane) => $(`[data-pane="${pane}"] .stmsg`, card);
    if (m === "2d") {
      const p = $(".s2d", card);
      if (!mounted["2d"]) { mounted["2d"] = 1; const d = P.detail(r); p.innerHTML = d?.svg ? d.svg.replace(/^[\s\S]*?(<svg)/, "$1") : `<span class="cap">没有结构图</span>`; }
      cap.textContent = "橙色原子是毒性模型最看重的部分";
    } else if (m === "3d") {
      cap.textContent = "拖动旋转，滚轮缩放";
      if (!mounted["3d"]) {
        mounted["3d"] = 1; const my = ++tok; const p = $(".s3d", card);
        p.innerHTML = `<div class="stmsg">正在取结构…</div>`;
        P.mount3D(p, r, { style: "stick" }).then((v) => {
          if (my !== tok || !v) { if (my === tok) p.innerHTML = `<div class="stmsg">没有 3D 结构</div>`; return; }
        }).catch(() => { if (my === tok) p.innerHTML = `<div class="stmsg err"><span><b>取结构失败</b></span><button class="btn sm" type="button" data-act="retry3d">再试一次</button></div>`; mounted["3d"] = 0; });
      }
    } else {
      const p = $(".spk", card);
      if (P.target.accession !== "P00533") { p.innerHTML = `<div class="stmsg">这个蛋白没有本地结构，只给分数</div>`; cap.textContent = ""; return; }
      cap.textContent = "1M17 晶体结构和它的原配体 AQ4，不是这个分子";
      if (!mounted.pocket) {
        mounted.pocket = 1; const my = tok; p.innerHTML = `<div class="stmsg">正在取结构…</div>`;
        P.mountPocket(p).catch(() => { if (my === tok) p.innerHTML = `<div class="stmsg err"><span><b>取结构失败</b></span><button class="btn sm" type="button" data-act="retrypk">再试一次</button></div>`; mounted.pocket = 0; });
      }
    }
  }

  /* 对接（演示：不接 Vina，只演进度与取消） */
  function paintDock(r) {
    const s = sec("dock"); if (!s) return;
    const head = `<div class="sec-h"><h3>口袋与对接</h3></div>`;
    if (P.target.accession !== "P00533") { s.innerHTML = head + `<p class="cap" style="margin:0">这个蛋白没有本地结构，只给分数</p>`; return; }
    const d = S.dock.get(r.id) || { state: "idle", p: 0 };
    if (d.state === "idle") s.innerHTML = head + `<div class="dock"><button class="btn primary" type="button" data-act="dock">对接这个分子（约 47 秒）</button><p>在 EGFR 口袋里算一次，不挡排名</p></div>`;
    else if (d.state === "run") s.innerHTML = head + `<div class="dock"><div class="row2"><div class="prog" style="flex:1" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(d.p * 100)}"><i style="--p:${d.p}"></i></div><span class="pct">${Math.round(d.p * 100)}%</span></div><div><button class="btn sm" type="button" data-act="dockcancel">取消</button></div><p>对接中，可以先看别的分子</p></div>`;
    else s.innerHTML = head + `<div class="dock"><p>演示到这里：真实版会在口袋视图里给出 Vina 能量和对接姿势</p><div><button class="btn sm" type="button" data-act="dock">再对接一次</button></div></div>`;
  }
  function dockStart(r) {
    const id = r.id; const d = { state: "run", p: 0, t0: performance.now() };
    S.dock.set(id, d);
    d.timer = setInterval(() => {
      d.p = Math.min(1, (performance.now() - d.t0) / 7000);
      if (d.p >= 1) { clearInterval(d.timer); d.state = "done"; }
      const rr = curRow(); if (rr && rr.id === id) paintDock(rr);
    }, 120);
    paintDock(r);
  }
  function dockCancel(r) {
    const d = S.dock.get(r.id); if (d?.timer) clearInterval(d.timer);
    S.dock.set(r.id, { state: "idle", p: 0 }); paintDock(r); toast("已取消对接");
  }

  card.addEventListener("click", (e) => {
    const m = e.target.closest("[data-mode]"); if (m) { setMode(m.dataset.mode); return; }
    const v = e.target.closest("[data-veil]"); if (v) { toggleVeil(v.dataset.veil); return; }
    const a = e.target.closest("[data-act]"); if (!a) return;
    const r = curRow();
    switch (a.dataset.act) {
      case "close": closeLayer(); break;
      case "prev": step(-1); break;
      case "next": step(1); break;
      case "copy": navigator.clipboard?.writeText(r.smiles).then(() => toast("已复制 SMILES"), () => toast("复制没成功")); break;
      case "dock": dockStart(r); break;
      case "dockcancel": dockCancel(r); break;
      case "retry3d": mounted["3d"] = 0; setMode("3d", true); break;
      case "retrypk": mounted.pocket = 0; setMode("pocket", true); break;
    }
  });
  $(".scrim", layer).addEventListener("click", closeLayer);

  /* 手机抽屉：拖动、两个停靠点、左右滑切换 */
  function snaps() { const H = card.offsetHeight; return { full: 0, half: Math.round(H * 0.46), H }; }
  function setSnap(name) {
    const s = snaps(); card.dataset.snap = name;
    card.style.setProperty("--y", (name === "full" ? s.full : s.half) + "px");
    card._y = name === "full" ? s.full : s.half;
  }
  let drag = null;
  card.addEventListener("pointerdown", (e) => {
    if (!phone() || !e.target.closest("#grab") || e.target.closest("button")) return;
    drag = { id: e.pointerId, y0: e.clientY, s0: card._y ?? snaps().half, y: card._y ?? 0, moved: false, v: 0, ly: e.clientY, lt: performance.now() };
    card.setPointerCapture(e.pointerId); card.classList.add("dragging");
  });
  card.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const s = snaps(); const dy = e.clientY - drag.y0;
    if (Math.abs(dy) > 4) drag.moved = true;
    drag.y = Math.min(s.H, Math.max(0, drag.s0 + dy));
    const now = performance.now(); drag.v = (e.clientY - drag.ly) / Math.max(1, now - drag.lt); drag.ly = e.clientY; drag.lt = now;
    card.style.setProperty("--y", drag.y + "px");
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const s = snaps(), d = drag; drag = null; card.classList.remove("dragging");
    if (!d.moved) { setSnap(card.dataset.snap === "full" ? "half" : "full"); return; }
    const proj = d.y + d.v * 160;
    if (proj > (s.half + s.H) / 2) closeLayer();
    else setSnap(Math.abs(proj - 0) < Math.abs(proj - s.half) ? "full" : "half");
  };
  card.addEventListener("pointerup", endDrag);
  card.addEventListener("pointercancel", endDrag);
  let sw = null;
  card.addEventListener("touchstart", (e) => { if (e.touches.length === 1) sw = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }, { passive: true });
  card.addEventListener("touchend", (e) => {
    if (!sw || !phone()) return;
    const t = e.changedTouches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y; sw = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy) && !e.target.closest(".stage")) step(dx < 0 ? 1 : -1);
  }, { passive: true });

  /* ------------------------------------------------------------ 键盘 */
  addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const inField = e.target.closest?.("input, textarea, select, [contenteditable]");
    if (layerOpen) {
      if (e.key === "Escape") { e.preventDefault(); closeLayer(); return; }
      if (e.key === "Tab") {
        const f = $$('button:not([disabled]), [href], input, [tabindex]:not([tabindex="-1"])', card).filter((n) => n.offsetParent);
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        return;
      }
    }
    if (inField) return;
    if (layerOpen && (e.key === "ArrowDown" || e.key === "j")) { e.preventDefault(); step(1); }
    else if (layerOpen && (e.key === "ArrowUp" || e.key === "k")) { e.preventDefault(); step(-1); }
    else if ((e.key === "r" || e.key === "R") && (layerOpen || (R && app.contains(R)))) { toggleReveal(); }
    else if (e.key === "/" && $("#q")) { e.preventDefault(); $("#q").focus(); }
  });

  /* ------------------------------------------------------------ 路由 */
  P.onRoute(({ page, arg }) => {
    if (page === "molecule") {
      if (Number.isNaN(arg) || arg == null) { P.go("results"); return; }
      S.ran = true; showResults();
      if (layerOpen && cur === arg) return;
      if (layerOpen) { buildCard(S.all.find((r) => r.i === arg) || S.all[0]); return; }
      openLayer(arg);
    } else {
      if (layerOpen) hideLayer();
      if (page === "results") showResults(); else { S.running && stopRunSilent(); showSubmit(); }
    }
    window.scrollTo(0, 0);
  });
  function stopRunSilent() { clearInterval(S.running.timer); S.running = null; }
  // 浏览器后退到结果页时，抽屉关闭后不应再认为是"我们推进去的"
  addEventListener("hashchange", () => { if (!/^#molecule/.test(location.hash)) S.pushed = false; });
  addEventListener("resize", () => { if (layerOpen && phone()) setSnap(card.dataset.snap); });
})();
