/* 星海 nebula — the plot is the whole page; everything else is summoned.

   The most extreme reading of "the plot is the ground": there are no panels at
   all. Fifty-three molecules float in a full-bleed field, and the numbers
   arrive only where the reader points. Chrome is a single thin strip of marks.

   What it is good at: a projector. One field of points, no competing frames,
   and the "untrustworthy" state reads from across a room as a dashed ring.
   What it costs: nothing is comparable at a glance -- a reader who wants to
   line up four molecules' TPSA must hover four times. */
(function () {
  "use strict";
  var M = window.MOCK, STRUCT = window.STRUCT, V3 = window.VIEW3D;
  var P = "dir-nebula";

  var css = `
.dir-nebula{
  height:var(--sh-h, 820px); position:relative; overflow:hidden;
  background:
    radial-gradient(circle at 22% 18%, color-mix(in oklab, var(--chart-1) 7%, transparent) 0 38%, transparent 38%),
    radial-gradient(circle at 78% 72%, color-mix(in oklab, var(--chart-5) 6%, transparent) 0 42%, transparent 42%),
    var(--bg-page);
  font-family:"Spectral",var(--font-body); color:var(--fg-default);
  container-type:inline-size;
  display:grid; grid-template-rows:auto 1fr auto;
}

/* ---- the thin strip of chrome ---- */
.dir-nebula .nav{
  display:flex; align-items:center; gap:var(--space-5);
  padding:var(--space-4) var(--space-6); z-index:3;
}
.dir-nebula .nav .mark{
  width:18px; height:18px; border-radius:50%;
  border:var(--border-w-thick) solid var(--fg-default);
  box-shadow:inset 0 0 0 3px var(--bg-page);
}
.dir-nebula .seg{display:flex; gap:var(--space-4); font-size:var(--fs-sm)}
.dir-nebula .seg span{cursor:pointer; color:var(--fg-muted); letter-spacing:var(--ls-normal)}
.dir-nebula .seg span.on{color:var(--fg-default); font-weight:var(--fw-medium)}
.dir-nebula .seg span.on::before{content:"— "; color:var(--fg-muted)}
.dir-nebula .tgt{
  margin-left:auto; font-family:"Work Sans",var(--font-body);
  font-size:var(--fs-xs); letter-spacing:var(--ls-caps); text-transform:uppercase;
  color:var(--fg-muted);
}
.dir-nebula .tgt b{color:var(--fg-default); font-weight:var(--fw-medium)}
.dir-nebula .rev{
  display:inline-flex; align-items:center; gap:var(--space-2); cursor:pointer;
  font-size:var(--fs-xs); color:var(--fg-muted);
}
.dir-nebula .rev i{
  width:26px; height:14px; border-radius:var(--radius-pill);
  background:var(--bg-sunken); border:var(--border-w-hair) solid var(--border-strong);
  position:relative; transition:background var(--dur-fast) var(--ease-out);
}
.dir-nebula .rev i::after{
  content:""; position:absolute; top:1px; left:1px; width:10px; height:10px;
  border-radius:50%; background:var(--fg-muted);
  transition:transform var(--dur-fast) var(--ease-out);
}
.dir-nebula.reveal .rev i{background:var(--fg-default)}
.dir-nebula.reveal .rev i::after{transform:translateX(12px); background:var(--bg-page)}

/* ---- the field ---- */
.dir-nebula .field{position:relative; min-height:0; min-width:0}
.dir-nebula .field .sc{position:absolute; inset:0; width:100%; height:100%}
.dir-nebula .sc-band{fill:color-mix(in oklab, var(--chart-1) 9%, transparent)}
.dir-nebula .sc-band2{fill:color-mix(in oklab, var(--chart-1) 4%, transparent)}
.dir-nebula .sc-grid{stroke:var(--border-subtle); stroke-width:1; stroke-dasharray:1 7}
.dir-nebula .sc-axis{stroke:var(--border-subtle); stroke-width:1}
.dir-nebula .sc-med{stroke:var(--fg-muted); stroke-width:1}
.dir-nebula .sc-tick{fill:var(--fg-muted); font-size:10px; font-family:"Work Sans",var(--font-body)}
.dir-nebula .sc-lab{fill:var(--fg-muted); font-size:11px; letter-spacing:var(--ls-normal)}
.dir-nebula .sc-lab.off{fill:var(--sem-warn)}
.dir-nebula .pt{transition:r var(--dur-fast) var(--ease-out)}
.dir-nebula .pt.ok{fill:var(--chart-1); opacity:.82}
.dir-nebula .pt.warn{
  fill:none; stroke:var(--sem-warn); stroke-width:1.6; stroke-dasharray:3 2.5;
}
.dir-nebula .pt.ctl{fill:var(--fg-muted); stroke:none; opacity:.7}
.dir-nebula .pt.warn.ctl{fill:none; stroke:var(--sem-warn); opacity:1}
.dir-nebula .pt-lab{display:none}
.dir-nebula .pt-off{fill:var(--sem-warn); font-size:13px; font-weight:var(--fw-semibold)}
.dir-nebula .field g:hover .pt{r:9}

/* ---- the card that only exists on hover ---- */
.dir-nebula .peek{
  position:absolute; left:50%; top:var(--space-5); transform:translateX(-50%);
  background:var(--bg-surface); border:var(--border-w-hair) solid var(--border-strong);
  border-radius:var(--radius-md); box-shadow:var(--shadow-md);
  padding:var(--space-3) var(--space-5); z-index:4;
  display:grid; grid-template-columns:auto auto auto auto; gap:2px var(--space-5);
  font-family:"Work Sans",var(--font-body); font-size:var(--fs-xs);
  opacity:0; pointer-events:none; transition:opacity var(--dur-fast) var(--ease-out);
}
.dir-nebula .field:hover .peek{opacity:1}
.dir-nebula .peek dt{color:var(--fg-muted); font-size:var(--fs-xs);
  letter-spacing:var(--ls-caps); text-transform:uppercase; margin:0}
.dir-nebula .peek dd{margin:0; font-variant-numeric:tabular-nums;
  font-size:var(--fs-md)}
.dir-nebula .peek .ms{display:none}
.dir-nebula.reveal .peek .ms{display:block}
.dir-nebula .peek .hint{
  grid-column:1/-1; color:var(--fg-muted); font-size:var(--fs-xs);
  border-top:var(--border-w-hair) solid var(--border-subtle);
  margin-top:var(--space-2); padding-top:var(--space-2);
}

/* ---- toasts: fixed region, coloured by severity ---- */
.dir-nebula .ts{
  position:absolute; right:var(--space-6); bottom:var(--space-6); z-index:5;
  display:grid; gap:var(--space-2); justify-items:end; max-width:34ch;
}
.dir-nebula .ts-i{
  margin:0; display:flex; gap:var(--space-2); align-items:flex-start;
  background:var(--bg-surface); border-radius:var(--radius-sm);
  border:var(--border-w-hair) solid var(--border-subtle);
  border-left-width:var(--border-w-thick);
  padding:var(--space-2) var(--space-3); font-size:var(--fs-xs);
  box-shadow:var(--shadow-sm);
}
.dir-nebula .ts-i i{font-style:normal; line-height:1.3}
.dir-nebula .ts-ok{border-left-color:var(--sem-ok)}
.dir-nebula .ts-ok i{color:var(--sem-ok)}
.dir-nebula .ts-warn{border-left-color:var(--sem-warn); background:var(--sem-warn-bg)}
.dir-nebula .ts-warn i{color:var(--sem-warn)}
.dir-nebula .ts-info{border-left-color:var(--border-strong)}
.dir-nebula .ts-info i{color:var(--fg-muted)}

/* ---- the strip at the foot ---- */
.dir-nebula .foot{
  display:flex; align-items:center; gap:var(--space-5);
  padding:var(--space-3) var(--space-6) var(--space-5);
  font-family:"Work Sans",var(--font-body); font-size:var(--fs-xs);
  color:var(--fg-muted); z-index:3;
}
.dir-nebula .foot .key{display:flex; align-items:center; gap:var(--space-2)}
.dir-nebula .foot .key svg{width:12px; height:12px}
.dir-nebula .foot .sp{margin-left:auto}

/* ---- submit: the field is a sky of proteins ---- */
.dir-nebula .sky{
  position:relative; display:grid; place-items:center; min-height:0;
}
.dir-nebula .sky h1{
  margin:0; font-size:var(--fs-4xl); font-weight:var(--fw-regular);
  letter-spacing:var(--ls-tight); text-align:center;
}
.dir-nebula .sky p{margin:var(--space-3) 0 0; color:var(--fg-muted);
  text-align:center; font-size:var(--fs-md)}
.dir-nebula .mid{display:grid; justify-items:center; z-index:2}
.dir-nebula .tl{
  list-style:none; margin:var(--space-6) 0 0; padding:0;
  display:flex; flex-wrap:wrap; gap:var(--space-2); justify-content:center;
  max-width:56ch;
}
.dir-nebula .tl li{
  display:flex; align-items:baseline; gap:var(--space-2);
  padding:var(--space-2) var(--space-4);
  border:var(--border-w-hair) solid var(--border-subtle);
  border-radius:var(--radius-pill); background:var(--bg-surface);
  font-family:"Work Sans",var(--font-body); font-size:var(--fs-xs);
  cursor:pointer;
}
.dir-nebula .tl li.sel{border-color:var(--fg-default); border-width:var(--border-w-thick)}
.dir-nebula .tl li b{font-weight:var(--fw-medium)}
.dir-nebula .tl li span{color:var(--fg-muted); font-size:var(--fs-xs)}
.dir-nebula .tl .dot{
  width:6px; height:6px; border-radius:50%; border:1px solid var(--fg-muted);
}
.dir-nebula .tl .dot.full{background:var(--fg-muted)}
.dir-nebula .more{
  margin-top:var(--space-4); font-size:var(--fs-xs); color:var(--fg-muted);
  display:flex; gap:var(--space-5);
}
.dir-nebula .go{
  margin-top:var(--space-6); font:inherit; font-size:var(--fs-md);
  padding:var(--space-3) var(--space-8); cursor:pointer;
  background:var(--fg-default); color:var(--bg-page); border:0;
  border-radius:var(--radius-pill);
}
.dir-nebula .stars{position:absolute; inset:0; opacity:.5}

/* ---- molecule: two structures, both live, side by side ---- */
/* Every page body is one element in the middle row, with its own internal
   grid. Letting a page drop six children straight into the page grid handed
   the structures an "auto" row and both 3D views came out zero-high -- the
   captions rendered, the canvases did not, and nothing said so. */
.dir-nebula .body{
  display:grid; grid-template-rows:auto 1fr auto; min-height:0; gap:var(--space-4);
}
.dir-nebula .duo{
  display:grid; grid-template-columns:1fr 1fr; gap:var(--space-4);
  padding:0 var(--space-6); min-height:0;
}
.dir-nebula .duo > figure{position:relative}
.dir-nebula .duo > figure{
  margin:0; display:grid; grid-template-rows:1fr auto; min-height:0;
  border:var(--border-w-hair) solid var(--border-subtle);
  border-radius:var(--radius-md); overflow:hidden; background:var(--bg-surface);
}
.dir-nebula .duo figcaption{
  padding:var(--space-3) var(--space-4);
  border-top:var(--border-w-hair) solid var(--border-subtle);
  font-family:"Work Sans",var(--font-body); font-size:var(--fs-xs);
  color:var(--fg-muted); line-height:var(--lh-snug);
}
.dir-nebula .duo figcaption b{
  display:block; color:var(--fg-default); font-size:var(--fs-xs);
  font-weight:var(--fw-medium); margin-bottom:2px;
}
/* The flat structure is a sibling of the 3D slot, never a child: mounting a
   viewer clears its container, which silently deleted the 2D depiction. */
/* Sized by height, not width. The depiction is a square-ish SVG that keeps
   its aspect ratio, so a width in percent sets a height the figure may not
   have -- anchored to the bottom it then grew upward over the heading. */
.dir-nebula .flat{
  position:absolute; left:var(--space-4); bottom:48px; width:auto; height:42%;
  background:var(--bg-page); border:var(--border-w-hair) solid var(--border-subtle);
  border-radius:var(--radius-sm); padding:var(--space-2); z-index:2;
}
.dir-nebula .flat svg{display:block; height:100%; width:auto}
.dir-nebula .nums{
  display:flex; gap:var(--space-6); padding:var(--space-4) var(--space-6) 0;
  font-family:"Work Sans",var(--font-body);
}
.dir-nebula .nums div{display:grid; gap:2px}
.dir-nebula .nums dt{font-size:var(--fs-xs); color:var(--fg-muted);
  letter-spacing:var(--ls-caps); text-transform:uppercase}
.dir-nebula .nums dd{margin:0; font-size:var(--fs-2xl);
  font-variant-numeric:tabular-nums; line-height:1}
.dir-nebula .nums .ms{display:none}
.dir-nebula.reveal .nums .ms{display:grid}
.dir-nebula .bars{
  padding:0 var(--space-6); display:grid; gap:2px; min-height:0;
}
.dir-nebula .bars .row{
  display:grid; grid-template-columns:repeat(12,1fr); gap:3px; align-items:end;
}
.dir-nebula .bars .row.v{height:40px}
.dir-nebula .bars i{
  display:block; background:var(--chart-1); border-radius:1px;
  height:calc(3px + var(--v) * 37px);
}
.dir-nebula .bars span{
  font-size:9px; color:var(--fg-muted); text-align:center;
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
}

@container (max-width:1100px){
  .dir-nebula .peek{grid-template-columns:auto auto}
  /* Never hidden, only stacked. PRODUCT.md asks for the molecule and its
     pocket at the same time, and dropping the pocket to save width answers
     "what is this" while silently refusing "why does it stick" -- the question
     the 3D view exists for. */
  .dir-nebula .duo{grid-template-columns:1fr; grid-template-rows:1fr 1fr}
  .dir-nebula .nums{flex-wrap:wrap; gap:var(--space-4)}
}
@container (max-width:820px){
  .dir-nebula .sky h1{font-size:var(--fs-3xl)}
  .dir-nebula .ts{left:var(--space-5); right:var(--space-5); max-width:none; justify-items:stretch}
  .dir-nebula .nums dd{font-size:var(--fs-xl)}
}
`;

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
    return '<div class="foot">' +
      '<span class="key"><svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="4" fill="var(--chart-1)"/></svg>可信</span>' +
      '<span class="key"><svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="4" fill="none" stroke="var(--sem-warn)" stroke-dasharray="2 2" stroke-width="1.5"/></svg>不可信</span>' +
      '<span class="key"><svg viewBox="0 0 12 12"><rect x="3" y="3" width="6" height="6" transform="rotate(45 6 6)" fill="var(--fg-muted)"/></svg>对照</span>' +
      '<span class="sp">' + (extra || "") + "</span></div>";
  }

  /* The hover card. One row of the batch is named so the reader sees what the
     card will look like; the field itself has 53 of these, one per point. */
  function peek() {
    var f = M.focus;
    if (!f) return "";
    return '<dl class="peek">' +
      '<div><dt>编号</dt><dd>' + f.id + "</dd></div>" +
      '<div><dt>结合</dt><dd>' + f.bind + "</dd></div>" +
      '<div><dt>风险</dt><dd>' + f.risk + "</dd></div>" +
      '<div><dt>距离</dt><dd>' + f.dist + "</dd></div>" +
      '<div class="ms"><dt>实测</dt><dd>' + (f.measured || "—") + "</dd></div>" +
      '<div class="ms"><dt>差</dt><dd>' + (f.error || "—") + "</dd></div>" +
      '<p class="hint">' + M.why(f) + "</p></dl>";
  }

  var tgt = M.listedTargets(14);
  var submit = '<div class="' + P + '">' + nav("submit") +
    '<div class="sky">' +
    '<div class="stars">' + M.scatter({ w: 1200, h: 620, r: 3 }) + "</div>" +
    '<div class="mid"><h1>挑一个蛋白</h1>' +
    "<p>分子我们来抽，都是真实存在的分子。</p>" +
    '<ul class="tl">' +
    tgt.rows.map(function (t) {
      return '<li class="' + (t.acc === M.batch.targetAcc ? "sel" : "") +
        '" title="' + t.acc + " · " + t.title + '"><b>' + t.name +
        '</b><span>' + t.n + " 条</span><i class=\"dot" +
        (t.full ? " full" : "") + '"></i></li>';
    }).join("") + "</ul>" +
    '<div class="more t-rest"><span>⋯ 还有 ' + tgt.rest + " 个</span>" +
    "<span>● 够抽满 · ○ 实测少</span></div>" +
    '<button class="go">抽 ' + M.main.length + " 个来跑</button></div></div>" +
    M.toastHTML() + foot(M.targetTotal + " 个蛋白 · 中位 " + M.targetMedian + " 条实测") +
    "</div>";

  var results = '<div class="' + P + '">' + nav("results") +
    '<div class="field">' + M.scatter({ w: 1200, h: 560, r: 6 }) + peek() + "</div>" +
    M.toastHTML() +
    foot("色带 四分位 " + M.scale.q1.toFixed(4) + "–" + M.scale.q3.toFixed(4) +
         " · 竖线 中位 " + M.scale.median.toFixed(4) +
         " · 虚框 ±" + M.scale.band + "（" + M.scale.within + "）") +
    "</div>";

  var mc = V3 ? V3.caption("molecule") : { title: "", body: "" };
  var pc = V3 ? V3.caption("pocket") : { title: "", body: "" };
  var f = M.focus;
  var molecule = '<div class="' + P + '">' + nav("molecule") +
    '<main class="body">' + '<div class="nums">' +
    '<div><dt>' + (f ? f.id : "—") + "</dt><dd>" + (f ? f.bind : "—") + "</dd></div>" +
    "<div><dt>风险</dt><dd>" + (f ? f.risk : "—") + "</dd></div>" +
    "<div><dt>距离</dt><dd>" + (f ? f.dist : "—") + "</dd></div>" +
    "<div><dt>分子量</dt><dd>" + (f ? f.mw : "—") + "</dd></div>" +
    '<div class="ms"><dt>实测</dt><dd>' + (f && f.measured || "—") + "</dd></div>" +
    "</div>" +
    '<div class="duo">' +
    '<figure><div class="v3" data-v3="molecule" data-attribution></div>' +
    '<div class="flat">' + (STRUCT ? STRUCT.depiction() : "") + "</div>" +
    "<figcaption><b>" + mc.title + "</b>" + mc.body + "</figcaption></figure>" +
    '<figure><div class="v3" data-v3="pocket"></div>' +
    "<figcaption><b>" + pc.title + "</b>" + pc.body + "</figcaption></figure>" +
    "</div>" +
    '<div class="bars"><div class="row v">' +
    M.bars.map(function (v, i) {
      return '<i style="--v:' + v + '" title="' + M.endpoints[i] + " " +
             v.toFixed(4) + '"></i>';
    }).join("") + '</div><div class="row">' +
    M.endpoints.map(function (e) { return "<span>" + e + "</span>"; }).join("") +
    "</div></div>" +
    "</main>" + M.toastHTML() + foot("12 个终点 · " + M.barsNote) + "</div>";

  window.DIRECTIONS.push({
    id: "nebula", name: "星海",
    blurb: "满幅星空，零面板。数字只在指过去的时候浮出来；不可信是虚线圈。",
    fonts: ["https://fonts.googleapis.com/css2?family=Spectral:wght@300;400;500&family=Work+Sans:wght@400;500&display=swap"],
    css: css, pages: { submit: submit, results: results, molecule: molecule },
  });
})();
