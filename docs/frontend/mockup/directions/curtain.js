/* 星幕 curtain — the left half is always the plot; the right half slides.

   The premise again, split down the middle. The plot never leaves and never
   redraws between pages: the same 53 molecules stay where they are, and the
   page change moves only the curtain on the right. Whatever the reader is
   reading, the evidence it came from stays in view beside it.

   What it is good at: the question "where did this number come from", which is
   the one PRODUCT.md says the reader asks most -- here the answer is never more
   than a glance left. The slide also makes the three pages feel like one object
   rather than three screens.
   What it costs: half the width, permanently. The plot gets a tall narrow panel
   it does not need, and the right half has to hold a table, two structures and
   twelve endpoints in the space the other directions give to one of them. */
(function () {
  "use strict";
  var M = window.MOCK, STRUCT = window.STRUCT, V3 = window.VIEW3D;
  var P = "dir-curtain";

  var css = `
.dir-curtain{
  height:var(--sh-h, 820px); position:relative; overflow:hidden;
  background:var(--bg-page); color:var(--fg-default);
  font-family:"Sora",var(--font-body);
  container-type:inline-size;
  display:grid; grid-template-rows:auto 1fr auto auto;
}

/* ---- chrome ---- */
.dir-curtain .nav{
  display:flex; align-items:center; gap:var(--space-5);
  padding:var(--space-4) var(--space-6);
}
.dir-curtain .nav .mark{
  width:20px; height:20px; flex:none; border-radius:var(--radius-sm);
  background:linear-gradient(135deg, var(--accent) 50%, var(--bg-sunken) 50%);
}
.dir-curtain .seg{display:flex; gap:var(--space-5); font-size:var(--fs-sm)}
.dir-curtain .seg span{cursor:pointer; color:var(--fg-muted); position:relative;
  padding-bottom:2px}
.dir-curtain .seg span.on{color:var(--fg-default); font-weight:var(--fw-medium)}
.dir-curtain .seg span.on::after{
  content:""; position:absolute; left:0; right:0; bottom:-2px; height:2px;
  background:var(--accent);
}
.dir-curtain .tgt{margin-left:auto; font-size:var(--fs-xs); color:var(--fg-muted)}
.dir-curtain .tgt b{color:var(--fg-default); font-weight:var(--fw-semibold)}
.dir-curtain .rev{
  display:inline-flex; align-items:center; gap:var(--space-2); cursor:pointer;
  font-size:var(--fs-xs); color:var(--fg-muted);
}
.dir-curtain .rev i{
  width:26px; height:14px; border-radius:var(--radius-pill);
  background:var(--bg-sunken); border:var(--border-w-hair) solid var(--border-strong);
  position:relative; transition:background var(--dur-fast) var(--ease-out);
}
.dir-curtain .rev i::after{
  content:""; position:absolute; top:1px; left:1px; width:10px; height:10px;
  border-radius:50%; background:var(--fg-muted);
  transition:transform var(--dur-fast) var(--ease-out);
}
.dir-curtain.reveal .rev i{background:var(--accent)}
.dir-curtain.reveal .rev i::after{transform:translateX(12px);
  background:var(--fg-on-accent)}

/* ---- the two halves ---- */
.dir-curtain .halves{
  display:grid; grid-template-columns:1fr 1fr; min-height:0;
  gap:0 var(--space-6); padding:0 var(--space-6);
}

/* left: the plot, identical on all three pages ---------------------------- */
.dir-curtain .stage{
  position:relative; min-height:0; min-width:0;
  display:grid; grid-template-rows:1fr auto; gap:var(--space-3);
}
.dir-curtain .plot{position:relative; min-height:0; min-width:0}
.dir-curtain .plot .sc{position:absolute; inset:0; width:100%; height:100%}
.dir-curtain .sc-band{fill:color-mix(in oklab, var(--chart-1) 13%, transparent)}
.dir-curtain .sc-band2{fill:color-mix(in oklab, var(--chart-1) 5%, transparent)}
.dir-curtain .sc-grid{stroke:var(--border-subtle); stroke-dasharray:2 5}
.dir-curtain .sc-axis{stroke:var(--border-strong)}
.dir-curtain .sc-med{stroke:var(--fg-muted); stroke-dasharray:4 3}
.dir-curtain .sc-tick{fill:var(--fg-muted); font-size:10px;
  font-variant-numeric:tabular-nums}
.dir-curtain .sc-lab{fill:var(--fg-muted); font-size:11px}
.dir-curtain .sc-lab.off{fill:var(--sem-warn)}
.dir-curtain .pt{transition:r var(--dur-fast) var(--ease-out)}
.dir-curtain .pt.ok{fill:var(--chart-1); opacity:.85}
.dir-curtain .pt.warn{fill:none; stroke:var(--sem-warn); stroke-width:1.5;
  stroke-dasharray:3 2.5}
.dir-curtain .pt.ctl{fill:var(--fg-muted); opacity:.75}
.dir-curtain .pt.warn.ctl{fill:none; stroke:var(--sem-warn); opacity:1}
.dir-curtain .plot g:hover .pt{r:8}
.dir-curtain .pt-off{fill:var(--sem-warn); font-size:12px;
  font-weight:var(--fw-semibold)}
.dir-curtain .pt-lab{display:none}
/* The one point the right half is talking about, marked on the left so the
   two halves are visibly about the same molecule. */
.dir-curtain .here{
  fill:none; stroke:var(--accent); stroke-width:2;
}
.dir-curtain .legend{
  display:flex; gap:var(--space-4); align-items:center; flex-wrap:wrap;
  font-size:var(--fs-xs); color:var(--fg-muted);
}
.dir-curtain .legend .k{display:inline-flex; align-items:center; gap:var(--space-2)}
.dir-curtain .legend svg{width:12px; height:12px}

/* right: the curtain ------------------------------------------------------ */
.dir-curtain .panel{
  min-height:0; min-width:0; display:flex; flex-direction:column;
  gap:var(--space-4);
  animation:curtain-in var(--dur-view) var(--ease-out);
}
.dir-curtain .panel > *{flex:none}
.dir-curtain .panel > .duo{flex:1 1 auto; min-height:0}
/* The slide. The shell swaps the whole page, so the motion has to live in
   the direction: the left half is identical markup either side of the swap and
   lands in the same place, which reads as "it never moved". */
@keyframes curtain-in{
  from{opacity:0; transform:translateX(26px)}
  to{opacity:1; transform:none}
}
.dir-curtain .panel h1{
  margin:0; font-size:var(--fs-2xl); font-weight:var(--fw-semibold);
  letter-spacing:var(--ls-tight);
}
.dir-curtain .panel .sub{margin:0; color:var(--fg-muted); font-size:var(--fs-sm)}
.dir-curtain .hero{
  display:flex; gap:var(--space-6); align-items:baseline; flex-wrap:wrap;
  font-variant-numeric:tabular-nums;
}
.dir-curtain .hero div{display:grid; gap:2px}
.dir-curtain .hero dt{
  margin:0; font-size:var(--fs-xs); color:var(--fg-muted);
  letter-spacing:var(--ls-caps); text-transform:uppercase;
}
.dir-curtain .hero dd{margin:0; font-size:var(--fs-2xl); line-height:1}
.dir-curtain .hero .ms{display:none}
.dir-curtain.reveal .hero .ms{display:grid}

.dir-curtain table{
  border-collapse:collapse; width:100%; font-size:var(--fs-xs);
  font-variant-numeric:tabular-nums;
}
.dir-curtain th{
  text-align:left; font-weight:var(--fw-regular); color:var(--fg-muted);
  letter-spacing:var(--ls-caps); text-transform:uppercase;
  padding:0 var(--space-3) var(--space-2) 0;
  border-bottom:var(--border-w-hair) solid var(--border-strong);
}
.dir-curtain td{padding:3px var(--space-3) 3px 0;
  border-bottom:var(--border-w-hair) solid var(--border-subtle)}
.dir-curtain td.n{text-align:right}
.dir-curtain tr.no td{color:var(--fg-muted)}
.dir-curtain tr.no td.m{color:var(--sem-warn)}
.dir-curtain tbody tr:hover td{background:var(--bg-sunken)}
.dir-curtain .ms{display:none}
.dir-curtain.reveal th.ms, .dir-curtain.reveal td.ms{display:table-cell}
.dir-curtain .rest{color:var(--fg-muted); font-size:var(--fs-xs)}

/* Two structures stacked, both visible at once: the question "what is it" and
   the question "why does it stick" are different questions and the page is
   not allowed to answer only one. */
.dir-curtain .duo{display:grid; grid-template-rows:1fr 1fr; gap:var(--space-4);
  min-height:0}
.dir-curtain .duo figure{margin:0; position:relative; display:grid;
  grid-template-columns:1fr auto; gap:0 var(--space-4); min-height:0}
.dir-curtain .duo .v3{
  border-radius:var(--radius-md); min-height:0;
  border:var(--border-w-hair) solid var(--border-subtle);
}
/* Sized by height, not width. The depiction is a square-ish SVG that keeps
   its aspect ratio, so a width in percent sets a height the figure may not
   have -- anchored to the bottom it then grew upward over the heading. */
.dir-curtain .flat{
  position:absolute; left:var(--space-3); bottom:var(--space-3); width:auto; height:46%;
  z-index:2; background:var(--bg-surface); border-radius:var(--radius-sm);
  border:var(--border-w-hair) solid var(--border-subtle); padding:var(--space-2);
}
.dir-curtain .flat svg{display:block; height:100%; width:auto}
.dir-curtain figcaption{
  font-size:var(--fs-xs); color:var(--fg-muted); width:21ch;
  line-height:var(--lh-snug); align-self:center;
}
.dir-curtain figcaption b{
  display:block; color:var(--fg-default); font-weight:var(--fw-medium);
  font-size:var(--fs-sm);
}

.dir-curtain .eps{display:grid; grid-template-columns:repeat(2, 1fr);
  gap:1px var(--space-5); font-size:var(--fs-xs)}
.dir-curtain .eps .ep{display:grid; grid-template-columns:8.5ch 1fr 4ch;
  gap:var(--space-2); align-items:center}
.dir-curtain .eps span{color:var(--fg-muted); overflow:hidden;
  text-overflow:ellipsis; white-space:nowrap}
.dir-curtain .eps .bar{background:var(--bg-sunken); border-radius:1px}
.dir-curtain .eps i{display:block; height:6px; border-radius:1px;
  background:var(--chart-1); width:calc(3px + var(--v) * 100%)}
.dir-curtain .eps b{font-weight:var(--fw-regular); text-align:right;
  font-variant-numeric:tabular-nums}

.dir-curtain .tiles{
  display:grid; grid-template-columns:repeat(auto-fill, minmax(9ch, 1fr));
  gap:var(--space-2); overflow:hidden;
}
.dir-curtain .tile{
  border:var(--border-w-hair) solid var(--border-subtle);
  border-radius:var(--radius-sm); padding:var(--space-2);
  display:grid; gap:1px; font-size:var(--fs-xs); cursor:pointer;
  background:var(--bg-surface);
}
.dir-curtain .tile b{font-weight:var(--fw-medium)}
.dir-curtain .tile span{color:var(--fg-muted); font-variant-numeric:tabular-nums}
.dir-curtain .tile.sel{border-color:var(--accent);
  border-width:var(--border-w-thick)}
.dir-curtain .tile:hover{border-color:var(--fg-default)}
.dir-curtain .go{
  font:inherit; font-size:var(--fs-md); font-weight:var(--fw-medium);
  background:var(--accent); color:var(--fg-on-accent); border:0; cursor:pointer;
  padding:var(--space-4) var(--space-6); border-radius:var(--radius-pill);
  justify-self:start;
}

/* ---- toasts ---- */
.dir-curtain .ts{
  display:flex; gap:var(--space-4); align-items:center; flex-wrap:wrap;
  padding:var(--space-3) var(--space-6) 0;
}
.dir-curtain .ts-i{
  margin:0; display:flex; gap:var(--space-2); align-items:center;
  padding-left:var(--space-3); font-size:var(--fs-xs);
  border-left:var(--border-w-flag) solid var(--border-subtle);
}
.dir-curtain .ts-i i{font-style:normal}
.dir-curtain .ts-ok{border-left-color:var(--sem-ok)}
.dir-curtain .ts-ok i{color:var(--sem-ok)}
.dir-curtain .ts-warn{border-left-color:var(--sem-warn)}
.dir-curtain .ts-warn i{color:var(--sem-warn)}
.dir-curtain .ts-info{border-left-color:var(--fg-muted)}
.dir-curtain .ts-info i{color:var(--fg-muted)}

.dir-curtain .foot{
  display:flex; gap:var(--space-5); align-items:center;
  padding:var(--space-3) var(--space-6) var(--space-4);
  font-size:var(--fs-xs); color:var(--fg-muted);
}
.dir-curtain .foot .sp{margin-left:auto; text-align:right}

/* ---- narrow ---- */
@container (max-width: 1000px){
  .dir-curtain .halves{grid-template-columns:1fr 1.15fr}
  .dir-curtain figcaption{width:16ch}
  .dir-curtain .eps{grid-template-columns:1fr}
  .dir-curtain .eps .ep:nth-child(n+7){display:none}
}
@container (max-width: 820px){
  /* Below this the two halves stop being two halves: a 380px plot beside a
     380px table is two unreadable things instead of one readable one. The
     plot keeps the top, the curtain slides under it. */
  .dir-curtain .halves{grid-template-columns:1fr; grid-template-rows:1fr 1.6fr;
    gap:var(--space-4) 0}
  .dir-curtain .legend{display:none}
  /* Never hidden, only stacked. PRODUCT.md asks for the molecule and its
     pocket at the same time, and dropping the pocket to save width answers
     "what is this" while silently refusing "why does it stick" -- the question
     the 3D view exists for. */
  /* Side by side, not stacked. At 768 the page is still 549px of usable
     width but only ~190px of height for this block: two rows gave each viewer
     67px, two columns give each 265x190. Width is the plentiful axis here --
     stacking is the wide-screen instinct applied to the wrong constraint. */
  .dir-curtain .duo{grid-template-columns:1fr 1fr; grid-template-rows:1fr;
    gap:var(--space-3)}
  /* A 46% inset over a 270px viewer covers the molecule it is annotating. */
  .dir-curtain .flat{height:34%; left:var(--space-2); bottom:var(--space-2)}
  /* The caption moves under its viewer rather than beside it: a 15ch column
     next to a 430px viewer costs more width than the words are worth once the
     halves have already stacked. */
  .dir-curtain .duo figure{grid-template-columns:1fr; grid-template-rows:1fr auto}
  .dir-curtain figcaption{width:auto; align-self:start; font-size:0}
  .dir-curtain figcaption b{font-size:var(--fs-xs)}
  .dir-curtain .eps .ep:nth-child(n+5){display:none}
  .dir-curtain .ts{gap:var(--space-3)}
  .dir-curtain .foot .sp{display:none}
}
`;

  /* The left half. Identical on all three pages by construction: one function,
     called three times, with only the ringed point changing. */
  function stage(markId) {
    var f = M.focus, mark = "";
    if (markId && f) {
      // Where the focus row sits, computed the same way the scatter computes
      // it, so the ring cannot drift off its point.
      var s = M.scale, W = 560, H = 440, L = 44, R = 14, T = 14, Bm = 36;
      var c = Math.min(s.hi, Math.max(s.lo, parseFloat(f.bind)));
      var px = L + (c - s.lo) / (s.hi - s.lo) * (W - L - R);
      var py = T + (1 - parseFloat(f.risk)) * (H - T - Bm);
      mark = '<svg class="sc" viewBox="0 0 ' + W + " " + H + '" aria-hidden="true">' +
        '<circle class="here" cx="' + px.toFixed(2) + '" cy="' + py.toFixed(2) +
        '" r="11"/></svg>';
    }
    return '<div class="stage"><div class="plot">' +
      M.scatter({ w: 560, h: 440, r: 5 }) + mark + "</div>" +
      '<div class="legend">' +
      '<span class="k"><svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="4" fill="var(--chart-1)"/></svg>可信</span>' +
      '<span class="k"><svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="4" fill="none" stroke="var(--sem-warn)" stroke-dasharray="2 2" stroke-width="1.5"/></svg>不可信</span>' +
      '<span class="k"><svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="3.4" fill="var(--fg-muted)" opacity=".75"/></svg>对照</span>' +
      "<span>横轴 结合 · 纵轴 风险 · 色带 四分位 " +
      M.scale.q1.toFixed(4) + "–" + M.scale.q3.toFixed(4) + "</span></div></div>";
  }

  function nav(page) {
    var pages = [["submit", "投入"], ["results", "结果"], ["molecule", "单体"]];
    return '<nav class="nav"><i class="mark"></i><div class="seg">' +
      pages.map(function (p) {
        return '<span class="' + (p[0] === page ? "on" : "") + '">' + p[1] + "</span>";
      }).join("") +
      '</div><span class="tgt">靶点 <b>' + M.batch.target + "</b></span>" +
      (page === "results"
        ? '<label class="rev"><i></i>' + M.revealLabel + "</label>"
        : "") + "</nav>";
  }

  function foot(extra) {
    return '<div class="foot"><span>' + M.batch.split + "</span>" +
      '<span class="sp">' + (extra || "") + "</span></div>";
  }

  function table(n) {
    var l = M.listed(n);
    return "<table><thead><tr><th>分子</th><th>标记</th>" +
      '<th class="n">结合</th><th class="n">风险</th><th class="n">距离</th>' +
      '<th class="n ms">实测</th></tr></thead><tbody>' +
      l.rows.concat(M.controls).map(function (r) {
        return '<tr class="' + (r.trust ? "" : "no") + '" title="' + M.why(r) + '">' +
          "<td>" + r.id + "</td>" +
          '<td class="m">' + (r.control ? "◇" : r.trust ? "●" : "○") + "</td>" +
          '<td class="n">' + r.bind + "</td>" +
          '<td class="n">' + r.risk + "</td>" +
          '<td class="n">' + r.dist + "</td>" +
          '<td class="n ms">' + (r.measured || "—") + "</td></tr>";
      }).join("") + "</tbody></table>" +
      '<p class="rest">⋯ 还有 ' + l.rest + " 个，已按可信度与结合分数排好</p>";
  }

  function endpoints() {
    return '<div class="eps">' + M.endpoints.map(function (e, i) {
      var v = M.bars[i];
      return '<div class="ep" title="' + e + " " + v.toFixed(4) + '"><span>' + e +
        '</span><div class="bar"><i style="--v:' + v + '"></i></div><b>' +
        v.toFixed(2) + "</b></div>";
    }).join("") + "</div>";
  }

  /* ---- pages ---------------------------------------------------------- */

  var tgt = M.listedTargets(21);
  var submit = '<div class="' + P + '">' + nav("submit") +
    '<div class="halves">' + stage(false) +
    '<div class="panel"><h1>挑一个蛋白</h1>' +
    '<p class="sub">分子我们来抽，都是真实存在的。左边是上一批打出来的分数，' +
    "尺子不会变。</p>" +
    '<div class="tiles">' + tgt.rows.map(function (t) {
      return '<button class="tile' + (t.acc === M.batch.targetAcc ? " sel" : "") +
        '" title="' + t.acc + " · " + t.title + " · " + t.n + ' 条实测">' +
        "<b>" + t.name + "</b><span>" + t.n + "</span></button>";
    }).join("") + "</div>" +
    '<p class="rest">⋯ 还有 ' + tgt.rest + " 个蛋白；" + M.targetsFull +
    " 个的实测够抽满一批，中位 " + M.targetMedian + " 条</p>" +
    '<button class="go">抽 ' + M.main.length + " 个来跑</button></div></div>" +
    M.toastHTML() + foot(M.targetTotal + " 个蛋白") + "</div>";

  var results = '<div class="' + P + '">' + nav("results") +
    '<div class="halves">' + stage(false) +
    '<div class="panel"><h1>' + M.batch.trusted + " / " + M.batch.total +
    " 个可以信</h1>" +
    '<p class="sub">其余的离我们见过的分子太远，数字只是算出来的。</p>' +
    table(11) + "</div></div>" +
    M.toastHTML() +
    foot("中位 " + M.scale.median.toFixed(4) + " · ±" + M.scale.band + " 内占 " +
         M.scale.within) + "</div>";

  var mc = V3 ? V3.caption("molecule") : { title: "", body: "" };
  var pc = V3 ? V3.caption("pocket") : { title: "", body: "" };
  var f = M.focus;
  var molecule = '<div class="' + P + '">' + nav("molecule") +
    '<div class="halves">' + stage(true) +
    '<div class="panel"><h1>' + (f ? f.id : "—") + "</h1>" +
    '<div class="hero">' +
    "<div><dt>结合</dt><dd>" + (f ? f.bind : "—") + "</dd></div>" +
    "<div><dt>风险</dt><dd>" + (f ? f.risk : "—") + "</dd></div>" +
    "<div><dt>距离</dt><dd>" + (f ? f.dist : "—") + "</dd></div>" +
    "<div><dt>分子量</dt><dd>" + (f ? f.mw : "—") + "</dd></div>" +
    '<div class="ms"><dt>实测</dt><dd>' + (f && f.measured || "—") + "</dd></div>" +
    "</div>" +
    '<div class="duo">' +
    '<figure title="' + mc.title + " · " + mc.body + '">' +
    '<div class="v3" data-v3="molecule" data-attribution></div>' +
    '<div class="flat">' + (STRUCT ? STRUCT.depiction() : "") + "</div>" +
    "<figcaption><b>" + mc.title + "</b>" + mc.body + "</figcaption></figure>" +
    '<figure title="' + pc.title + " · " + pc.body + '">' +
    '<div class="v3" data-v3="pocket"></div>' +
    "<figcaption><b>" + pc.title + "</b>" + pc.body + "</figcaption></figure>" +
    "</div>" + endpoints() + "</div></div>" +
    M.toastHTML() + foot("左图圈出的就是它 · 12 个终点 " + M.barsNote) + "</div>";

  window.DIRECTIONS.push({
    id: "curtain", name: "星幕",
    blurb: "左半边永远是那张图，右半边像幕布一样横着滑过去。数字和它的出处始终同屏。",
    fonts: ["https://fonts.googleapis.com/css2?family=Sora:wght@400;500;600&display=swap"],
    css: css, pages: { submit: submit, results: results, molecule: molecule },
  });
})();
