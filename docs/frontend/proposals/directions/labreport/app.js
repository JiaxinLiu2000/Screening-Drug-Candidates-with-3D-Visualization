/* 化验单 labreport：只管长相与交互，数字一律来自 window.P（shared/proto.js）。 */
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ico = (n) => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const reduced = () => P.reduced();
  const fmt = P.fmt;

  P.applyPalette("ward");

  const EVIDENCE = P.evidenceHref();
  for (const a of [$("#nav-evidence"), $("#lnk-evidence")]) { a.href = EVIDENCE; a.target = "_blank"; a.rel = "noopener"; }

  const [Q1, Q3] = P.axis.iqr;
  const MED = P.axis.median;
  const REF_TXT = `${fmt(Q1, 1)}–${fmt(Q3, 1)}`;
  const THR_DEFAULT = 0.4;
  const THR_MIN = 0.1, THR_MAX = 0.9;
  const wide = matchMedia("(min-width: 1280px)");
  const root = getComputedStyle(document.documentElement);
  const tokVar = (n) => `var(--${n})`;
  const tokRes = (n) => root.getPropertyValue(`--${n}`).trim();

  const CTL_ZH = {
    "too small to resemble any training molecule": "太小，不像任何训练分子",
    "a peptide, not a small molecule": "多肽，不是小分子",
    "not a drug-like molecule at all": "根本不是类药分子",
  };

  /* ------------------------------------------------------------ 状态 */
  const S = {
    sortKey: "bind", only: false, reveal: false,
    sel: null, open: false, wantDefault: true, routed: false,
    peek: new Set(), order: [], byI: new Map(), els: new Map(), heads: {},
    view: "2d", viewer: null, dock: new Map(), built: false, entered: false,
    shown: {}, restoreFocus: null,
  };

  /* ------------------------------------------------------------ 小工具 */
  let toastT;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("on");
    clearTimeout(toastT);
    toastT = setTimeout(() => el.classList.remove("on"), 2400);
  }

  function tween(el, to, dur = 220) {
    const from = el.dataset.v === undefined ? to : Number(el.dataset.v);
    el.dataset.v = to;
    cancelAnimationFrame(el._r);
    if (reduced() || from === to) { el.textContent = to; return; }
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) el._r = requestAnimationFrame(step); else el.textContent = to;
    };
    el._r = requestAnimationFrame(step);
  }

  /** RDKit 的 SVG 全是写死的颜色：改成单色墨线 + 强调色高亮，白底换成纸色。 */
  function themeSvg(svg, tok) {
    const ACC = "@@ACC@@";
    return svg
      .replace(/<\?xml[^>]*\?>/, "")
      .replace(/(fill|stroke):#F4A828/gi, `$1:${ACC}`)
      .replace(/<ellipse[^>]*>/g, (m) => m.replace(`fill:${ACC}`, `fill-opacity:0.3;fill:${ACC}`))
      .replace(/<path[^>]*stroke:@@ACC@@[^>]*>/g, (m) => m.replace("stroke-opacity:1", "stroke-opacity:0.35"))
      .replace(/fill:#FFFFFF/gi, "fill:@@SURF@@")
      .replace(/(fill|stroke):#[0-9A-Fa-f]{6}/g, `$1:${tok("ink")}`)
      .replace(/fill='#[0-9A-Fa-f]{6}'/g, `style='fill:${tok("ink")}'`)
      .split("@@SURF@@").join(tok("surface"))
      .split(ACC).join(tok("accent"));
  }
  const thumbCache = new Map();
  function thumbURL(r) {
    const d = P.detail(r);
    if (!d || !d.svg) return "";
    if (!thumbCache.has(r.smiles)) {
      thumbCache.set(r.smiles, URL.createObjectURL(new Blob([themeSvg(d.svg, tokRes)], { type: "image/svg+xml" })));
    }
    return thumbCache.get(r.smiles);
  }

  const grpOf = (r) => (r.segment === "control" ? "ctl" : r.trusted ? "ok" : "no");
  const signed = (d) => (d > 0.005 ? "+" : d < -0.005 ? "−" : "±") + Math.abs(d).toFixed(2);
  const thrNow = () => P.threshold;
  const flagOf = (v) => (v > Q3 ? "up" : v < Q1 ? "down" : "mid");
  const FLAG_TXT = { up: "高于参考范围", down: "低于参考范围", mid: "在参考范围内" };
  const flagHTML = (v) => { const k = flagOf(v); return `<span class="flag ${k}" role="img" aria-label="${FLAG_TXT[k]}" title="${FLAG_TXT[k]}">${ico("flag-" + k)}</span>`; };

  function rangeBar(v) {
    const a = P.bindPos(Q1), b = P.bindPos(Q3), m = P.bindPos(MED);
    return `<span class="rbar" role="img" aria-label="参考范围 ${REF_TXT}，中位 ${fmt(MED, 1)}"><i class="rb-iqr" style="--a:${(a * 100).toFixed(2)}%;--b:${((b - a) * 100).toFixed(2)}%"></i><i class="rb-med" style="--x:${(m * 100).toFixed(2)}%"></i>${v == null ? "" : `<i class="rb-dot" style="--x:${(P.bindPos(v) * 100).toFixed(2)}%"></i>`}</span>`;
  }

  function sideGlyphs(r) {
    const g = (side, ch, name) => {
      if (!side) return `<i class="tg na" title="${name} 没有判定" aria-label="${name} 没有判定">${ch}</i>`;
      const t = `${name} ${fmt(side.sim)} ${side.ok ? "≥" : "<"} ${fmt(thrNow())}`;
      return `<i class="tg ${side.ok ? "in" : "out"}" role="img" title="${t}" aria-label="${t}，${side.ok ? "通过" : "不过"}">${ch}</i>`;
    };
    return g(r.tox, "毒", "毒性侧") + g(r.aff, "合", "结合侧");
  }

  const veiled = (r) => !r.trusted && !S.peek.has(r.i);

  /* ------------------------------------------------------------ 结果表的一行 */
  function rowInner(r) {
    const seg = r.segment === "control" ? "对照" : r.segment === "filler" ? "无实测" : "";
    const peeked = !r.trusted && S.peek.has(r.i);
    let h = `<div class="c-rk" role="cell">${r.rank}</div>`;
    h += `<div class="c-it" role="cell"><span class="thumb">${thumbURL(r) ? `<img alt="" loading="lazy" decoding="async" src="${thumbURL(r)}">` : ""}</span><span class="nm"><b>${r.id}</b><small>${seg || "&nbsp;"}</small></span></div>`;
    if (r.trusted) {
      const ep = r.topEndpointZh ? `<span class="ep">${esc(r.topEndpointZh)}</span>` : "";
      h += `<div class="c-rs" role="cell"><span class="val pv">${fmt(r.bind)}</span>${flagHTML(r.bind)}</div>`;
      h += `<div class="c-rf" role="cell"><span class="rtxt">${REF_TXT}</span>${rangeBar(r.bind)}</div>`;
      h += `<div class="c-tx" role="cell"><span class="val pv">${fmt(r.risk)}</span>${ep}</div>`;
    } else {
      const vw = esc(P.why(r));
      const pv = peeked ? `<span class="vp">结合 <s>${fmt(r.bind)}</s> · 毒性风险 <s>${fmt(r.risk)}</s> ${esc(r.topEndpointZh || "")}</span>` : "";
      const btn = r.error
        ? `<div class="veil" role="note"><span class="vt">没认出来</span><span class="vw">${vw}</span></div>`
        : `<button type="button" class="veil" tabindex="-1" data-act="peek" aria-expanded="${peeked}" title="${peeked ? "盖上" : "点开看原值"}"><span class="vt">${peeked ? "原值，不可信 ※" : "未出报告 ※"}</span><span class="vw">${vw}</span>${pv}</button>`;
      h += `<div class="c-vl${r.error ? " err" : ""}" role="cell">${btn}</div>`;
    }
    if (S.reveal) {
      const m = r.measured;
      const showErr = m != null && (r.trusted || S.peek.has(r.i));
      h += `<div class="c-ms rv" role="cell">${m == null ? '<span class="nm0">无实测</span>' : fmt(m)}</div>`;
      h += `<div class="c-er rv" role="cell">${showErr ? signed(r.bind - m) : '<span class="nm0">—</span>'}</div>`;
    }
    h += `<div class="c-tr" role="cell">${sideGlyphs(r)}</div>`;
    return h;
  }

  function fillRow(el, r) {
    const g = grpOf(r);
    el.className = `rw row ${g}` + (el.classList.contains("enter") ? " enter" : "");
    el.dataset.i = r.i;
    el.setAttribute("aria-selected", String(S.open && S.sel === r.i));
    el.setAttribute("aria-label", `${r.id}，第 ${r.rank} 名，${r.trusted ? "已出报告" : "未出报告"}`);
    el.innerHTML = rowInner(r);
  }
  function rowEl(r) {
    let el = S.els.get(r.i);
    if (!el) {
      el = document.createElement("div");
      el.setAttribute("role", "row");
      el.tabIndex = -1;
      S.els.set(r.i, el);
    }
    fillRow(el, r);
    return el;
  }

  const GROUP = {
    ok: { icon: "in", title: "已出报告", hint: "两侧都可信" },
    no: { icon: "out", title: "未出报告", hint: "离训练集太远，不给分数" },
    ctl: { icon: "ctl", title: "对照 · 我们故意加的", hint: "域外分子，用来检验这套判断" },
  };
  function headEl(k, n) {
    let el = S.heads[k];
    if (!el) { el = document.createElement("div"); el.setAttribute("role", "row"); S.heads[k] = el; }
    const g = GROUP[k];
    el.className = `gh gh-${k}`;
    el.innerHTML = `<span class="gi ${g.icon}" aria-hidden="true"></span><span role="rowheader">${g.title}</span><span class="cnt">${n} 项</span><span class="hint">${g.hint}</span>`;
    return el;
  }
  function emptyEl() {
    let el = S.heads.empty;
    if (!el) {
      el = document.createElement("div");
      el.className = "empty";
      el.setAttribute("role", "row");
      el.addEventListener("click", (e) => {
        const a = e.target.closest("[data-act]")?.dataset.act;
        if (a === "reset-thr") P.setThreshold(THR_DEFAULT);
        if (a === "show-all") { $("#only").checked = false; S.only = false; refreshAll(); }
      });
      S.heads.empty = el;
    }
    const t = thrNow();
    el.innerHTML = `<p>门限 ${fmt(t)} 下，没有一行两侧都可信</p><span class="btns">` +
      (Math.abs(t - THR_DEFAULT) > 0.001 ? `<button type="button" class="btn-line" data-act="reset-thr">门限回到 ${fmt(THR_DEFAULT)}</button>` : "") +
      (S.only ? `<button type="button" class="btn-line" data-act="show-all">显示全部</button>` : "") + `</span>`;
    return el;
  }

  /* ------------------------------------------------------------ 列表渲染（含 FLIP） */
  const visibleRows = () => (S.only ? S.order.filter((r) => r.trusted) : S.order);

  function renderList({ enter = false } = {}) {
    S.order = P.ranked(S.sortKey);
    S.byI = new Map(S.order.map((r) => [r.i, r]));
    const vis = visibleRows();
    const body = $("#rt-body");
    const first = new Map();
    if (!reduced()) for (const el of body.children) first.set(el, el.getBoundingClientRect().top);

    const groups = { ok: [], no: [], ctl: [] };
    vis.forEach((r) => groups[grpOf(r)].push(r));
    const nodes = [];
    for (const k of ["ok", "no", "ctl"]) {
      const rs = groups[k];
      if (!rs.length && k !== "ok") continue;
      nodes.push(headEl(k, rs.length));
      if (!rs.length) nodes.push(emptyEl());
      rs.forEach((r) => nodes.push(rowEl(r)));
    }
    // 过滤掉的行也要同步一次内容，下次出现时才是对的
    for (const r of S.order) if (!vis.includes(r) && S.els.has(r.i)) fillRow(S.els.get(r.i), r);

    const keep = new Set(nodes);
    for (const el of [...body.children]) if (!keep.has(el)) el.remove();
    body.append(...nodes);

    const vh = innerHeight;
    let n = 0;
    nodes.forEach((el) => {
      el.classList.remove("fade");
      if (enter && !reduced()) {
        if (n < 22) { el.classList.add("enter"); el.style.setProperty("--n", n); }
        n++;
        el.addEventListener("animationend", () => { el.classList.remove("enter"); el.style.removeProperty("--n"); }, { once: true });
        return;
      }
      if (reduced()) return;
      const b = first.get(el);
      const top = el.getBoundingClientRect().top;
      if (b == null) {
        if (S.built && top < vh + 200 && top > -200) { el.classList.add("fade"); el.addEventListener("animationend", () => el.classList.remove("fade"), { once: true }); }
      } else if (Math.abs(b - top) > 1 && (top < vh + 200 || b < vh + 200)) {
        el.animate([{ transform: `translateY(${b - top}px)` }, { transform: "none" }], { duration: 240, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
      }
    });
    syncSelected();
  }

  function syncSelected() {
    const vis = visibleRows();
    const tabI = S.sel != null && vis.some((r) => r.i === S.sel) ? S.sel : vis[0]?.i;
    for (const [i, el] of S.els) {
      el.setAttribute("aria-selected", String(S.open && S.sel === i));
      el.tabIndex = i === tabI ? 0 : -1;
    }
  }

  /* ------------------------------------------------------------ 抬头、裁决、索引、备注 */
  function setupHead() {
    const tgt = P.target;
    $("#f-target").innerHTML = `${esc(tgt.gene)}<span class="mut">${tgt.accession}</span>`;
    const c = P.sample.counts;
    $("#f-batch").innerHTML = `${D_N()} 个<span class="mut">${c.measured + c.filler} + ${c.control} 对照</span>`;
    $("#f-date").textContent = (P.D._source.match(/\d{4}-\d{2}-\d{2}/) || [""])[0];
    $("#verdict").innerHTML = `${D_N()} 个里 <span class="n" data-k="trusted"></span> 个两边都可信`;
    $("#sides").innerHTML =
      `<span class="sd"><i class="tg out" aria-hidden="true">毒</i>毒性侧 <b data-k="toxOut"></b> 不过</span>` +
      `<span class="sd"><i class="tg out" aria-hidden="true">合</i>结合侧 <b data-k="affOut"></b> 不过</span>` +
      `<span class="sd">没跑成 <b data-k="failed"></b></span>`;
    $("#thr-s").style.setProperty("--def", (THR_DEFAULT - THR_MIN) / (THR_MAX - THR_MIN));
    $("#notes").innerHTML = notesHTML();
    $("#chip-target").innerHTML = `蛋白 <b>${esc(tgt.gene)}</b>`;
  }
  const D_N = () => P.D.screen.n_input;

  function notesHTML() {
    const a = P.abstention;
    const f4 = (v) => v.toFixed(4);
    return `<h3>备注</h3><ol>
      <li><i>↑ ↓ —</i><span>结果是结合分数（KIBA，不是 pKd）。参考范围取冷药分割测试折的四分位 ${REF_TXT}，中位 ${fmt(MED, 1)}：↑ 高于，↓ 低于，— 在范围内</span></li>
      <li><i>毒 合</i><span>两格各管一侧。填实：这一侧最近的训练分子相似度 ≥ 门限；虚线空心：不过</span></li>
      <li><i>※</i><span>未出报告：离训练集太远。模型发现不了自己在这类分子上的错——弃权掉模型最没把握的一半，剩下的 PR-AUC 只有 ${f4(a.distance_from_half)}，比随机弃权（${f4(a.random)}）还低；弃权掉离训练集最远的一半，是 ${f4(a.tanimoto_to_train)}。<a class="lnk" href="${EVIDENCE}" target="_blank" rel="noopener">怎么测出来的 ${ico("arrow")}</a></span></li>
      <li><i>对照</i><span>我们故意加的 ${P.sample.counts.control} 个域外分子，不是随机抽到的</span></li>
    </ol>
    <div class="foot"><span>检验 模型</span><span>审核 适用域</span><span>仅供筛选，不代替实验</span></div>`;
  }

  function renderHead() {
    const t = thrNow();
    const tl = P.tally(S.order.length ? S.order : P.rows());
    for (const k of ["trusted", "toxOut", "affOut", "failed"]) {
      const el = $(`[data-k="${k}"]`);
      tween(el, tl[k]);
      S.shown[k] = tl[k];
    }
    const thr = $("#thr");
    thr.value = t;
    thr.style.setProperty("--p", `${((t - THR_MIN) / (THR_MAX - THR_MIN)) * 100}%`);
    $("#thr-v").textContent = fmt(t);
    $("#stamp-t").textContent = `门限 ${fmt(t)}`;
    $("#chip-thr").innerHTML = `门限 <b class="num">${fmt(t)}</b>`;
  }

  function renderRail() {
    const rail = $("#rail");
    const vis = new Set(visibleRows().map((r) => r.i));
    const groups = { ok: [], no: [], ctl: [] };
    S.order.forEach((r) => groups[grpOf(r)].push(r));
    let h = `<h2>检验项目<span>${S.order.length} 项</span></h2>`;
    for (const k of ["ok", "no", "ctl"]) {
      if (!groups[k].length) continue;
      h += `<div class="rl-g"><div class="rl-gh"><span class="gi ${GROUP[k].icon}" aria-hidden="true"></span>${GROUP[k].title.split(" · ")[0]} ${groups[k].length}</div><div class="rl-grid">` +
        groups[k].map((r) => `<button type="button" class="rl-b ${k}${vis.has(r.i) ? "" : " dim"}" data-i="${r.i}" ${S.open && S.sel === r.i ? 'aria-current="true"' : ""} aria-label="${r.id}，第 ${r.rank} 名，${r.trusted ? "已出报告" : "未出报告"}" title="${r.id} · 第 ${r.rank} 名">${String(r.i + 1).padStart(2, "0")}</button>`).join("") +
        `</div></div>`;
    }
    h += `<div class="rl-key"><span>实线填底：已出报告</span><span>虚线空心：未出报告</span></div>`;
    rail.innerHTML = h;
  }

  function refreshAll({ enter = false } = {}) {
    renderList({ enter });
    renderHead();
    renderRail();
    if (S.open && S.sel != null && S.byI.has(S.sel)) refreshSub();
  }
  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; refreshAll(); });
  }

  /* ------------------------------------------------------------ 单项报告 */
  const sub = $("#sub"), page = $("#page"), scrim = $("#scrim");
  const curRow = () => S.byI.get(S.sel);

  function buildSub() {
    sub.innerHTML = `<div class="sub-h" id="sub-h"></div><div class="sub-body" id="sub-body">
      <section class="blk" id="s-verdict" aria-labelledby="h-verdict"></section>
      <section class="blk" id="s-result" aria-labelledby="h-result"></section>
      <section class="blk" id="s-struct" aria-labelledby="h-struct"></section>
      <section class="blk" id="s-tox" aria-labelledby="h-tox"></section>
    </div>`;
  }

  function fillHead(r) {
    const vis = visibleRows();
    const idx = vis.findIndex((x) => x.i === r.i);
    const seg = r.segment === "control" ? ` · 对照，${esc(CTL_ZH[r.note] || "")}` : r.segment === "filler" ? " · 无实测" : "";
    $("#sub-h").innerHTML = `
      <div class="sub-bar">
        <h2 class="serif">单项报告</h2>
        <button type="button" class="icon-btn" data-act="prev" aria-label="上一个" title="上一个（↑）" ${idx <= 0 ? "disabled" : ""}>${ico("up")}</button>
        <span class="sub-pos num">${idx >= 0 ? idx + 1 : "–"} / ${vis.length}</span>
        <button type="button" class="icon-btn" data-act="next" aria-label="下一个" title="下一个（↓）" ${idx < 0 || idx >= vis.length - 1 ? "disabled" : ""}>${ico("down")}</button>
        <button type="button" class="icon-btn" data-act="close" aria-label="关闭单项报告" title="关闭（Esc）">${ico("x")}</button>
      </div>
      <div class="sub-id"><b>${r.id}</b><span>第 ${r.rank} 名${seg}</span></div>
      <div class="smiles"><code>${esc(r.smiles)}</code><button type="button" class="icon-btn" data-act="copy" aria-label="复制 SMILES" title="复制 SMILES">${ico("copy")}</button></div>`;
  }

  function sideBlock(side, ch, name) {
    if (!side) return `<div class="side"><div class="side-h"><i class="tg na">${ch}</i><span class="sn">${name}</span><span class="sc">没有判定</span></div></div>`;
    const k = side.ok ? "in" : "out";
    return `<div class="side ${k}">
      <div class="side-h"><i class="tg ${k}" aria-hidden="true">${ch}</i><span class="sn">${name}</span><span class="sv num">${fmt(side.sim)}</span><span class="sc">${side.ok ? "≥" : "<"} 门限 ${fmt(thrNow())}</span><span class="sr">${side.ok ? "在训练集附近" : "离训练集太远"}</span></div>
      <div class="dtrack" role="img" aria-label="${name}相似度 ${fmt(side.sim)}，门限 ${fmt(thrNow())}"><i class="fill" style="--w:${(side.sim * 100).toFixed(1)}%"></i><i class="tick" style="--x:${(thrNow() * 100).toFixed(1)}%"></i></div>
    </div>`;
  }
  function fillVerdict(r) {
    const nn = (P.detail(r) || {}).nearest_training_neighbour;
    $("#s-verdict").innerHTML = `
      <div class="blk-h"><h3 id="h-verdict">审核结论</h3><span class="tag c r">两侧各查一次</span></div>
      ${sideBlock(r.tox, "毒", "毒性侧")}${sideBlock(r.aff, "合", "结合侧")}
      <div class="dscale" style="padding-top:8px"><span>0 远</span><span>最近训练分子的相似度（Tanimoto）</span><span>1 近</span></div>
      <p class="sentence ${r.trusted ? "in" : "out"}">${r.trusted ? "两侧都过，报告可出" : esc(P.why(r))}</p>
      ${nn ? `<p class="sub-note">毒性侧的参照集 ${nn.reference_size} 个分子（${esc(nn.reference_split)} 分割），最近一个相似度 ${fmt(nn.tanimoto)}</p>` : ""}`;
  }

  function veilBtn(r, open, label) {
    return `<button type="button" class="veil" data-act="peek" aria-expanded="${open}"><span class="vt">${open ? "原值，不可信 ※" : "未出报告 ※"}</span><span class="vw">${open ? "别拿它排序。点这里盖上" : esc(label || P.why(r))}</span></button>`;
  }
  function fillResult(r) {
    const peeked = !r.trusted && S.peek.has(r.i);
    const showVal = r.trusted || peeked;
    const d = r.desc || {};
    const ep = r.topEndpointZh ? `${esc(r.topEndpointZh)}` : "";
    let h = `<div class="blk-h"><h3 id="h-result">结果</h3><span class="tag p">预测 · 有误差</span></div><div class="rtab">`;
    if (!r.trusted) h += `<div class="rtab-r"><div class="vl" style="grid-column:1/-1">${veilBtn(r, peeked)}</div></div>`;
    if (showVal) {
      h += `<div class="rtab-r head"><span>项目</span><span>结果</span><span>参考范围</span></div>`;
      h += `<div class="rtab-r"><div class="k">结合<small>KIBA 分数</small></div><div class="v"><span class="val pv">${fmt(r.bind)}</span>${flagHTML(r.bind)}</div><div class="ref"><span class="rtxt">${REF_TXT} · 中位 ${fmt(MED, 1)}</span>${rangeBar(r.bind)}</div></div>`;
      h += `<div class="rtab-r"><div class="k">最高毒性风险<small>${ep || "—"}</small></div><div class="v"><span class="val pv">${fmt(r.risk)}</span></div><div class="ref"><span class="rtxt">0–1 校准概率</span><span class="rbar"><i class="rb-dot" style="--x:${((r.risk ?? 0) * 100).toFixed(1)}%"></i></span></div></div>`;
    }
    h += `</div>`;
    if (S.reveal) {
      const m = r.measured;
      h += `<div class="mrow">${m == null ? "<span>实测</span>这一行没有实测值" : `<span>实测</span>${fmt(m)}${showVal ? `<span style="margin-left:14px">误差</span>${signed(r.bind - m)}<span style="margin-left:6px">预测 − 实测</span>` : ""}`}</div>`;
    }
    h += `<div class="blk-h" style="margin-top:18px"><h3>计算值</h3><span class="tag c">RDKit · 精确</span></div>
      <dl class="comp"><div><dt>分子量</dt><dd class="num">${fmt(d.mol_weight, 1)}</dd></div><div><dt>cLogP</dt><dd class="num">${fmt(d.clogp, 2)}</dd></div><div><dt>TPSA</dt><dd class="num">${fmt(d.tpsa, 1)}<small>Å²</small></dd></div></dl>`;
    $("#s-result").innerHTML = h;
  }

  function fillTox(r) {
    const probs = r.probs || {};
    const peeked = !r.trusted && S.peek.has(r.i);
    const v = !r.trusted && !peeked;
    const lab = r.tox && !r.tox.ok ? "域外" : "未出";
    const eps = P.D.screen.endpoints;
    const mx = Math.max(...eps.map((e) => probs[e] ?? -1));
    $("#s-tox").innerHTML = `<div class="blk-h"><h3 id="h-tox">毒性 12 项</h3><span class="tag p">预测 · 校准概率</span></div>
      <div class="eps">${eps.map((e) => {
        const p = probs[e];
        const top = p === mx && !v;
        return `<div class="epr${top ? " top" : ""}${v ? " veiled" : ""}"><span class="en" title="${e}">${esc(P.ENDPOINT_ZH[e] || e)}</span><span class="eb">${v ? '<span class="vb" style="display:block"></span>' : `<i style="--w:${((p ?? 0) * 100).toFixed(1)}%"></i>`}</span><span class="ev num">${v ? lab : fmt(p)}</span></div>`;
      }).join("")}</div>
      <div class="eps-note">${r.trusted ? `<span>条越长，这一项越可能被标出；最长的一项加粗</span>` : veilBtn(r, peeked, `${lab}：${P.why(r)}`)}</div>`;
  }

  /* 结构图格：2D / 3D / 口袋 */
  const VIEWS = [["2d", "2D"], ["3d", "3D"], ["pocket", "口袋"]];
  const isEGFR = () => P.target.accession === "P00533";
  function fillStruct(r) {
    $("#s-struct").innerHTML = `<div class="blk-h"><h3 id="h-struct">结构</h3><div class="seg r" role="group" aria-label="结构视图">${VIEWS.map(([k, t]) => `<button type="button" data-view="${k}" aria-pressed="${S.view === k}">${t}</button>`).join("")}</div></div>
      <div class="frame" id="frame" aria-live="polite"></div>
      <div class="frame-bar"><span class="cap" id="cap"></span></div>
      <div class="dock" id="dock"></div>`;
    mountView(r);
    fillDock(r);
  }
  let mountSeq = 0;
  async function mountView(r) {
    const frame = $("#frame");
    if (!frame) return;
    const seq = ++mountSeq;
    S.viewer = null;
    const cap = $("#cap");
    const d = P.detail(r);
    if (S.view === "2d") {
      frame.innerHTML = d && d.svg ? themeSvg(d.svg, tokVar).replace("<svg", '<svg class="st" role="img" aria-label="2D 结构"') : `<div class="msg">取不到结构</div>`;
      const n = d?.attribution?.highlighted_atoms?.length || 0;
      cap.textContent = n ? "高亮：对毒性预测影响最大的原子（单原子遮盖）" : "2D 结构";
    } else if (S.view === "3d") {
      frame.innerHTML = `<div class="msg">正在取结构…</div>`;
      cap.textContent = "RDKit 生成的 3D 构象，拖动旋转，滚轮缩放";
      try {
        const v = await P.mount3D(frame, r, { style: "stick" });
        if (seq !== mountSeq) return;
        if (!v) frame.innerHTML = `<div class="msg">这个分子没有 3D 构象</div>`;
        else S.viewer = v;
      } catch (e) {
        if (seq === mountSeq) frame.innerHTML = `<div class="msg err"><b>3D 引擎没加载出来</b><button type="button" class="btn-line" data-act="retry-view">再试一次</button></div>`;
      }
    } else {
      if (!isEGFR()) {
        frame.innerHTML = `<div class="msg">这个蛋白没有本地结构，只给分数</div>`;
        cap.textContent = "";
        return;
      }
      frame.innerHTML = `<div class="msg">正在取结构…</div>`;
      cap.textContent = "EGFR · 1M17 口袋。高亮的是晶体里的配体 AQ4，不是这个分子的位姿";
      try {
        const v = await P.mountPocket(frame);
        if (seq !== mountSeq) return;
        S.viewer = v;
      } catch (e) {
        if (seq === mountSeq) frame.innerHTML = `<div class="msg err"><b>结构取不到</b><button type="button" class="btn-line" data-act="retry-view">重试</button></div>`;
      }
    }
  }

  function fillDock(r) {
    const el = $("#dock");
    if (!el) return;
    if (!isEGFR()) { el.innerHTML = `<p>这个蛋白没有本地结构，只给分数</p>`; return; }
    const st = S.dock.get(r.i);
    if (st && st.state === "run") {
      const pct = Math.round(st.p * 100);
      el.innerHTML = `<div class="dk-row"><span>对接中</span><span class="dk-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="--p:${st.p.toFixed(3)}"></i></span><span class="dk-pct num">${pct}%</span><button type="button" class="btn-line" data-act="dock-cancel">取消</button></div><p>排名不会等它，可以先看别的分子</p>`;
    } else if (st && st.state === "done") {
      el.innerHTML = `<div class="dk-row"><span>对接完成</span><button type="button" class="btn-line" data-act="dock">再对接一次</button></div><p>原型里是模拟进度，没有真实的位姿和得分</p>`;
    } else {
      el.innerHTML = `<div class="dk-row"><button type="button" class="btn-line" data-act="dock">对接这个分子（约 47 秒）</button></div><p>在 EGFR 口袋里跑 Vina，不影响排名</p>`;
    }
  }
  function startDock(i) {
    const DUR = 6000, t0 = performance.now();
    const st = { state: "run", p: 0 };
    S.dock.set(i, st);
    if (S.view !== "pocket") { S.view = "pocket"; if (S.sel === i) fillStruct(curRow()); }
    const tick = (t) => {
      if (S.dock.get(i) !== st || st.state !== "run") return;
      st.p = Math.min(1, (t - t0) / DUR);
      if (st.p >= 1) { st.state = "done"; toast(`${S.byI.get(i)?.id || ""} 对接完成`); }
      else st.raf = requestAnimationFrame(tick);
      if (S.sel === i && S.open) fillDock(curRow());
    };
    st.raf = requestAnimationFrame(tick);
    fillDock(S.byI.get(i));
  }
  function cancelDock(i) {
    const st = S.dock.get(i);
    if (st) cancelAnimationFrame(st.raf);
    S.dock.delete(i);
    if (S.sel === i) fillDock(curRow());
    toast("已取消对接");
  }

  function renderSub() {
    const r = curRow();
    if (!r) return;
    if (!$("#sub-h")) buildSub();
    fillHead(r); fillVerdict(r); fillResult(r); fillTox(r); fillStruct(r);
    $("#sub-body").scrollTop = 0;
  }
  function refreshSub() {
    const r = curRow();
    if (!r || !$("#sub-h")) return;
    fillHead(r); fillVerdict(r); fillResult(r); fillTox(r);
  }

  /* 打开 / 关闭 / 换一个 */
  let closeT;
  function applySubState() {
    const open = S.open && S.sel != null && S.byI.has(S.sel);
    const was = sub.classList.contains("open");
    if (open) {
      clearTimeout(closeT);
      sub.classList.remove("closing");
      page.classList.add("has-sub");
      sub.classList.add("open");
      scrim.classList.toggle("on", !wide.matches);
      document.body.classList.toggle("lock", !wide.matches);
    } else if (was) {
      sub.classList.remove("open");
      sub.classList.add("closing");
      scrim.classList.remove("on");
      document.body.classList.remove("lock");
      closeT = setTimeout(() => { sub.classList.remove("closing"); page.classList.remove("has-sub"); }, reduced() ? 0 : 150);
      S.viewer = null; mountSeq++;
    }
    syncSelected();
    renderRail();
  }

  function setHash(h, push) {
    const url = location.pathname + location.search + h;
    if (location.hash === h) return;
    (push ? history.pushState : history.replaceState).call(history, null, "", url);
  }

  function select(i, { push = false, scroll = false, focusSub = false } = {}) {
    if (!S.byI.has(i)) return;
    const wasOpen = S.open;
    const changed = S.sel !== i;
    S.sel = i; S.open = true;
    setHash(`#molecule/${i}`, push && !/^#molecule/.test(location.hash));
    applySubState();
    if (changed || !wasOpen) renderSub();
    if (scroll) S.els.get(i)?.scrollIntoView({ block: "nearest", behavior: "auto" });
    if (focusSub && !wide.matches) sub.focus({ preventScroll: true });
  }
  function closeSub({ restore = true } = {}) {
    if (!S.open) return;
    S.open = false;
    setHash("#results", false);
    applySubState();
    if (restore) { const el = S.els.get(S.sel); if (el && !wide.matches) el.focus({ preventScroll: true }); }
  }
  function step(dir) {
    const vis = visibleRows();
    if (!vis.length) return;
    const idx = vis.findIndex((r) => r.i === S.sel);
    const next = idx < 0 ? vis[dir > 0 ? 0 : vis.length - 1] : vis[idx + dir];
    if (next) select(next.i, { scroll: true });
  }
  function togglePeek(i, from) {
    if (S.peek.has(i)) S.peek.delete(i); else S.peek.add(i);
    const r = S.byI.get(i);
    if (r && S.els.has(i)) fillRow(S.els.get(i), r);
    if (S.sel === i && S.open) {
      const inSub = from && sub.contains(from);
      const y = $("#sub-body").scrollTop;
      refreshSub();
      $("#sub-body").scrollTop = y;
      if (inSub) $("#sub [data-act=peek]")?.focus({ preventScroll: true });
    }
  }

  /* ------------------------------------------------------------ 事件 */
  sub.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act],[data-view]");
    if (!b) return;
    const r = curRow();
    if (b.dataset.view) {
      S.view = b.dataset.view;
      $$("[data-view]", sub).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      mountView(r);
      return;
    }
    switch (b.dataset.act) {
      case "prev": step(-1); break;
      case "next": step(1); break;
      case "close": closeSub(); break;
      case "peek": togglePeek(r.i, b); break;
      case "retry-view": mountView(r); break;
      case "dock": startDock(r.i); break;
      case "dock-cancel": cancelDock(r.i); break;
      case "copy":
        navigator.clipboard?.writeText(r.smiles).then(() => toast("已复制 SMILES"), () => toast("复制没成功，请手动选中"));
        if (!navigator.clipboard) toast("复制没成功，请手动选中");
        break;
    }
  });
  scrim.addEventListener("click", () => closeSub());

  const body = $("#rt-body");
  body.addEventListener("click", (e) => {
    const row = e.target.closest(".row");
    if (!row) return;
    const i = Number(row.dataset.i);
    if (e.target.closest('[data-act="peek"]')) { togglePeek(i, e.target); return; }
    select(i, { push: true, focusSub: true });
  });
  body.addEventListener("keydown", (e) => {
    const row = e.target.closest(".row");
    if (!row || e.target !== row) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(Number(row.dataset.i), { push: true, focusSub: true }); }
    if (e.key.toLowerCase() === "p") { const r = S.byI.get(Number(row.dataset.i)); if (r && !r.trusted) { e.preventDefault(); togglePeek(r.i, row); } }
  });
  $("#rail").addEventListener("click", (e) => {
    const b = e.target.closest(".rl-b");
    if (!b) return;
    const i = Number(b.dataset.i);
    if (S.only && !S.byI.get(i).trusted) { S.only = false; $("#only").checked = false; refreshAll(); }
    select(i, { push: true, scroll: true });
    const el = S.els.get(i);
    if (el) el.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
  });

  /* 工具栏 */
  $$(".seg [data-sort]").forEach((b) => b.addEventListener("click", () => {
    S.sortKey = b.dataset.sort;
    $$(".seg [data-sort]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    refreshAll();
  }));
  $("#only").addEventListener("change", (e) => { S.only = e.target.checked; refreshAll(); });
  function setReveal(on) {
    S.reveal = on;
    $("#rev").checked = on;
    $("#sheet").classList.toggle("rev", on);
    refreshAll();
  }
  $("#rev").addEventListener("change", (e) => setReveal(e.target.checked));
  $("#thr").addEventListener("input", (e) => P.setThreshold(Number(e.target.value)));
  P.onChange(() => schedule());
  $("#chip-thr").addEventListener("click", () => { scrollTo({ top: 0, behavior: reduced() ? "auto" : "smooth" }); $("#thr").focus({ preventScroll: true }); });

  function exportCSV() {
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const lines = [["名次", "编号", "SMILES", "结合KIBA", "最高毒性风险", "最高风险终点", "毒性侧相似度", "结合侧相似度", "门限", "两侧可信"].join(",")];
    for (const r of S.order) {
      lines.push([r.rank, r.id, q(r.smiles), r.bind ?? "", r.risk ?? "", r.topEndpoint ?? "", r.tox?.sim ?? "", r.aff?.sim ?? "", fmt(thrNow()), r.trusted ? "是" : "否"].join(","));
    }
    const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `screen-${P.target.gene}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast(`已导出 ${S.order.length} 行 · CSV`);
  }
  $("#export").addEventListener("click", exportCSV);

  /* 快捷键 */
  const keysEl = $("#keys"), keysBtn = $("#btn-keys");
  function toggleKeys(on) {
    keysEl.hidden = !on;
    keysBtn.setAttribute("aria-expanded", String(on));
  }
  keysBtn.addEventListener("click", () => toggleKeys(keysEl.hidden));
  $("#keys-x").addEventListener("click", () => { toggleKeys(false); keysBtn.focus(); });

  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    const typing = t.matches?.("textarea, input:not([type=range]):not([type=checkbox])");
    const onResults = !$("#v-results").hidden;
    if (e.key === "Escape") {
      if (!keysEl.hidden) { toggleKeys(false); return; }
      if (onResults && S.open) { e.preventDefault(); closeSub(); }
      return;
    }
    if (typing) return;
    const k = e.key;
    if (k === "?") { e.preventDefault(); toggleKeys(keysEl.hidden); return; }
    if (k === "/") {
      e.preventDefault();
      if ($("#v-submit").hidden) { P.go("submit"); setTimeout(() => $("#q").focus(), 30); } else $("#q").focus();
      return;
    }
    if (!onResults) return;
    if (k === "r" || k === "R") { setReveal(!S.reveal); return; }
    const onRow = t.classList?.contains("row");
    const isStep = k === "j" || k === "k" || k === "ArrowDown" || k === "ArrowUp";
    if (isStep && t.matches?.("input[type=range]")) return;
    if (isStep && (S.open || onRow)) {
      const dir = k === "j" || k === "ArrowDown" ? 1 : -1;
      e.preventDefault();
      if (S.open) { step(dir); if (onRow) S.els.get(S.sel)?.focus({ preventScroll: true }); }
      else {
        const vis = visibleRows(); const idx = vis.findIndex((r) => r.i === Number(t.dataset.i));
        const n = vis[idx + dir]; if (n) { const el = S.els.get(n.i); el.focus({ preventScroll: true }); el.scrollIntoView({ block: "nearest" }); syncSelected(); el.tabIndex = 0; }
      }
    }
  });

  wide.addEventListener("change", () => { if (S.open) applySubState(); });
  addEventListener("resize", () => { try { S.viewer?.resize?.(); } catch { /* 视图已销毁 */ } });

  /* ------------------------------------------------------------ 投入页 */
  const T = { sel: P.target, own: false, running: false, raf: 0 };
  const goBtn = $("#go"), goT = $("#go-t"), goCancel = $("#go-cancel"), goNote = $("#go-note");

  function renderPicked() {
    const t = T.sel;
    $("#picked").innerHTML = `<b>${esc(t.gene)}</b><span>${esc(t.name)} · ${t.accession} · 实测 ${t.measured} 条</span>`;
    $$("#chips .chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.acc === t.accession)));
    updateGo();
  }
  function updateGo() {
    if (T.running) return;
    const demo = T.sel.accession === P.target.accession;
    goT.textContent = T.own ? `用自备分子来跑 · ${T.sel.gene}` : `抽 50 个来跑 · ${T.sel.gene}`;
    goBtn.disabled = !demo || T.own;
    goNote.textContent = T.own ? "原型没接后端，自备分子这一路还不能跑" : demo ? "" : `原型只带 ${P.target.gene} 的真实批次，${T.sel.gene} 还没接`;
  }
  $("#chips").innerHTML = P.targets.slice(0, 10).map((t) => `<button type="button" class="chip" data-acc="${t.accession}" aria-pressed="false">${esc(t.gene)}<small>${t.measured}</small></button>`).join("");
  $("#chips").addEventListener("click", (e) => {
    const b = e.target.closest(".chip"); if (!b) return;
    T.sel = P.targets.find((t) => t.accession === b.dataset.acc); renderPicked();
  });
  $("#pool").textContent = P.sample.pool_size;

  const q = $("#q"), ql = $("#q-list");
  let qi = -1, qres = [];
  function runSearch() {
    const s = q.value.trim().toLowerCase();
    if (!s) { ql.hidden = true; q.setAttribute("aria-expanded", "false"); return; }
    qres = P.targets.filter((t) => t.gene.toLowerCase().includes(s) || t.name.toLowerCase().includes(s) || t.accession.toLowerCase().includes(s)).slice(0, 8);
    qi = qres.length ? 0 : -1;
    ql.innerHTML = qres.length
      ? qres.map((t, n) => `<li role="option" id="qo-${n}" data-acc="${t.accession}" aria-selected="${n === qi}"><b>${esc(t.gene)}</b><span>${esc(t.name)}</span><em>${t.measured} 条</em></li>`).join("")
      : `<li class="q-empty" role="option" aria-disabled="true">没有匹配的蛋白</li>`;
    ql.hidden = false;
  }
  function pick(t) { T.sel = t; q.value = ""; ql.hidden = true; renderPicked(); goBtn.focus(); }
  q.addEventListener("input", runSearch);
  q.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (ql.hidden || !qres.length) return;
      e.preventDefault();
      qi = (qi + (e.key === "ArrowDown" ? 1 : -1) + qres.length) % qres.length;
      $$("li", ql).forEach((li, n) => li.setAttribute("aria-selected", String(n === qi)));
      $(`#qo-${qi}`)?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      if (!ql.hidden && qres[qi]) { e.preventDefault(); pick(qres[qi]); }
    } else if (e.key === "Escape") {
      if (!ql.hidden) { ql.hidden = true; e.stopPropagation(); }
    }
  });
  ql.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-acc]"); if (!li) return;
    e.preventDefault(); pick(P.targets.find((t) => t.accession === li.dataset.acc));
  });
  q.addEventListener("blur", () => setTimeout(() => { ql.hidden = true; }, 100));

  $("#src-draw").addEventListener("click", () => setOwn(false));
  $("#src-own").addEventListener("click", () => setOwn(true));
  function setOwn(on) {
    T.own = on;
    $("#src-draw").setAttribute("aria-pressed", String(!on));
    $("#src-own").setAttribute("aria-pressed", String(on));
    $("#src-own").setAttribute("aria-expanded", String(on));
    $("#own-panel").hidden = !on;
    $("#draw-note").hidden = on;
    updateGo();
    if (on) $("#own-ta").focus();
  }

  (function renderSample() {
    const all = P.ranked("bind");
    const picks = [all.find((r) => r.trusted), all.find((r) => !r.trusted && r.segment !== "control"), all.find((r) => r.segment === "control")].filter(Boolean);
    const box = $("#sample");
    box.innerHTML = `<div class="sample-h"><b>报告样张</b><span>取自 ${esc(P.target.gene)} 参考批的三行，不是新跑的</span></div>`;
    picks.forEach((r) => {
      const el = document.createElement("div");
      el.setAttribute("role", "row");
      el.className = `rw row ${grpOf(r)}`;
      el.innerHTML = rowInner(r);
      box.append(el);
    });
  })();

  const skel = $("#skel");
  skel.innerHTML = Array.from({ length: 7 }, (_, n) => `<div class="sk-r"><i style="width:${14 + (n % 3) * 4}px"></i><i style="width:${70 - (n % 4) * 8}%"></i><i style="width:${60 - (n % 3) * 10}%"></i><i style="width:50%"></i></div>`).join("");

  function endRun() {
    T.running = false;
    cancelAnimationFrame(T.raf);
    goBtn.dataset.state = "idle";
    goBtn.style.removeProperty("--p");
    goBtn.removeAttribute("aria-busy");
    goCancel.hidden = true;
    skel.hidden = true;
    updateGo();
  }
  $("#req").addEventListener("submit", (e) => {
    e.preventDefault();
    if (T.running || goBtn.disabled) return;
    T.running = true;
    goBtn.dataset.state = "run";
    goBtn.setAttribute("aria-busy", "true");
    goCancel.hidden = false;
    skel.hidden = false;
    goNote.textContent = "";
    const N = D_N(), DUR = 1000, t0 = performance.now();
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / DUR);
      goT.textContent = `已打完 ${Math.round(p * N)} / ${N}`;
      goBtn.style.setProperty("--p", p.toFixed(3));
      if (p < 1) { T.raf = requestAnimationFrame(tick); return; }
      endRun();
      S.wantDefault = true;
      P.go("results");
    };
    T.raf = requestAnimationFrame(tick);
  });
  goCancel.addEventListener("click", () => { endRun(); toast("已取消"); goBtn.focus(); });

  /* ------------------------------------------------------------ 路由 */
  function showView(name) {
    const toResults = name === "results";
    const was = !$("#v-results").hidden;
    $("#v-submit").hidden = toResults;
    $("#v-results").hidden = !toResults;
    $$(".lh-nav [data-nav]").forEach((a) => (a.dataset.nav === name ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
    $("#chip-thr").hidden = !toResults;
    document.title = (toResults ? "分子筛选报告" : "送检单") + " · 化验单 · 星轨";
    if (was !== toResults) scrollTo(0, 0);
    if (toResults && !S.built) {
      setupHead();
      renderList({ enter: true });
      renderHead(); renderRail();
      S.built = true;
    }
    if (!toResults && S.open) { S.open = false; applySubState(); }
  }

  P.onRoute(({ page: p, arg }) => {
    const name = p === "results" || p === "molecule" ? "results" : "submit";
    showView(name);
    if (name !== "results") { S.routed = true; return; }
    const vis = visibleRows();
    if (p === "molecule" && Number.isInteger(arg) && S.byI.has(arg)) {
      S.sel = arg; S.open = true; S.wantDefault = false;
      applySubState(); renderSub();
      requestAnimationFrame(() => S.els.get(arg)?.scrollIntoView({ block: "center" }));
    } else if (S.wantDefault && wide.matches && vis.length) {
      S.wantDefault = false;
      S.sel = vis[0].i; S.open = true;
      applySubState(); renderSub();
    } else {
      S.wantDefault = false;
      if (S.open) { S.open = false; applySubState(); }
    }
    S.routed = true;
  });
})();
