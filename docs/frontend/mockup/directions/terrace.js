/* 星台 terrace — three fixed terraces; nothing ever floats.

   The opposite reading of the same premise. 星海 and 星轨 let data hover over a
   field; this one says a reader should always know where to look, so the page
   is cut into three horizontal terraces that never move: what we were asked,
   what came out, what it rests on. Changing page changes the contents of the
   terraces, never their number, order or height.

   What it is good at: a reader who has to find the same number twice, and a
   presenter who has to point at it. The eye learns three places and keeps them.
   What it costs: drama. Nothing expands, nothing reflows, so a page with little
   to say still occupies three terraces, and the plot can never go full-bleed. */
(function () {
  "use strict";
  var M = window.MOCK, STRUCT = window.STRUCT, V3 = window.VIEW3D;
  var P = "dir-terrace";

  var css = `
.dir-terrace{
  height:var(--sh-h, 820px); position:relative; overflow:hidden;
  background:var(--bg-sunken); color:var(--fg-default);
  font-family:"Instrument Sans",var(--font-body);
  container-type:inline-size;
  display:grid; grid-template-rows:auto 1.05fr 1.55fr 1fr auto;
  gap:var(--border-w-hair);
}

/* ---- chrome ---- */
.dir-terrace .nav{
  display:flex; align-items:center; gap:var(--space-5);
  padding:var(--space-4) var(--space-6); background:var(--bg-surface);
}
.dir-terrace .nav .mark{
  width:22px; height:14px; flex:none; display:grid; gap:2px;
}
.dir-terrace .nav .mark i{display:block; height:2px; background:var(--fg-default)}
.dir-terrace .nav .mark i:nth-child(2){background:var(--accent)}
.dir-terrace .seg{display:flex; font-size:var(--fs-sm);
  border:var(--border-w-hair) solid var(--border-strong)}
.dir-terrace .seg span{
  cursor:pointer; color:var(--fg-muted); padding:3px var(--space-4);
  border-right:var(--border-w-hair) solid var(--border-strong);
}
.dir-terrace .seg span:last-child{border-right:0}
.dir-terrace .seg span.on{background:var(--accent); color:var(--fg-on-accent)}
.dir-terrace .tgt{margin-left:auto; font-size:var(--fs-xs); color:var(--fg-muted)}
.dir-terrace .tgt b{color:var(--fg-default); font-weight:var(--fw-semibold)}
.dir-terrace .rev{
  display:inline-flex; align-items:center; gap:var(--space-2); cursor:pointer;
  font-size:var(--fs-xs); color:var(--fg-muted);
}
.dir-terrace .rev i{
  width:26px; height:14px; background:var(--bg-sunken);
  border:var(--border-w-hair) solid var(--border-strong);
  position:relative; transition:background var(--dur-fast) var(--ease-out);
}
.dir-terrace .rev i::after{
  content:""; position:absolute; top:1px; left:1px; width:10px; height:10px;
  background:var(--fg-muted);
  transition:transform var(--dur-fast) var(--ease-out);
}
.dir-terrace.reveal .rev i{background:var(--accent)}
.dir-terrace.reveal .rev i::after{transform:translateX(12px); background:var(--fg-on-accent)}

/* ---- the terraces ---- */
.dir-terrace .tr{
  background:var(--bg-surface); padding:var(--space-4) var(--space-6);
  display:grid; min-height:0; position:relative;
}
/* The terrace's own name, set small in the corner. Three fixed places only
   work if each says what it is. */
.dir-terrace .tr > h2{
  margin:0 0 var(--space-3); font-size:var(--fs-xs); color:var(--fg-muted);
  letter-spacing:var(--ls-caps); font-weight:var(--fw-regular);
  display:flex; gap:var(--space-3); align-items:baseline;
}
.dir-terrace .tr > h2 span{color:var(--fg-default)}

/* terrace 1: what we were asked ------------------------------------------- */
.dir-terrace .ask{
  grid-template-columns:auto 1fr; gap:0 var(--space-6); align-content:start;
}
.dir-terrace .ask h2{grid-column:1/-1}
.dir-terrace .big{
  font-size:var(--fs-4xl); line-height:1; font-weight:var(--fw-semibold);
  letter-spacing:var(--ls-tight); font-variant-numeric:tabular-nums;
}
.dir-terrace .big small{
  display:block; font-size:var(--fs-xs); color:var(--fg-muted);
  font-weight:var(--fw-regular); letter-spacing:var(--ls-normal);
  margin-top:var(--space-2);
}
.dir-terrace .facts{
  display:flex; flex-wrap:wrap; gap:var(--space-3) var(--space-6);
  align-content:start; align-self:center;
}
.dir-terrace .facts div{display:grid; gap:2px}
.dir-terrace .facts dt{
  margin:0; font-size:var(--fs-xs); color:var(--fg-muted);
  letter-spacing:var(--ls-caps); text-transform:uppercase;
}
.dir-terrace .facts dd{
  margin:0; font-size:var(--fs-lg); font-variant-numeric:tabular-nums;
}
.dir-terrace .facts .ms{display:none}
.dir-terrace.reveal .facts .ms{display:grid}

/* terrace 2: what came out ------------------------------------------------ */
.dir-terrace .out{grid-template-rows:auto 1fr; min-height:0}
.dir-terrace .plot{position:relative; min-height:0; min-width:0}
.dir-terrace .plot .sc{position:absolute; inset:0; width:100%; height:100%}
.dir-terrace .sc-band{fill:color-mix(in oklab, var(--chart-1) 12%, transparent)}
.dir-terrace .sc-band2{fill:color-mix(in oklab, var(--chart-1) 5%, transparent)}
.dir-terrace .sc-grid{stroke:var(--border-subtle); stroke-width:1}
.dir-terrace .sc-axis{stroke:var(--border-strong); stroke-width:1}
.dir-terrace .sc-med{stroke:var(--fg-muted); stroke-width:1; stroke-dasharray:4 3}
.dir-terrace .sc-tick{fill:var(--fg-muted); font-size:10px;
  font-variant-numeric:tabular-nums}
.dir-terrace .sc-lab{fill:var(--fg-muted); font-size:11px}
.dir-terrace .sc-lab.off{fill:var(--sem-warn)}
.dir-terrace .pt{transition:r var(--dur-fast) var(--ease-out)}
.dir-terrace .pt.ok{fill:var(--chart-1); opacity:.85}
.dir-terrace .pt.warn{fill:none; stroke:var(--sem-warn); stroke-width:1.5;
  stroke-dasharray:3 2.5}
.dir-terrace .pt.ctl{fill:var(--fg-muted); opacity:.75}
.dir-terrace .pt.warn.ctl{fill:none; stroke:var(--sem-warn); opacity:1}
.dir-terrace .plot g:hover .pt{r:8}
.dir-terrace .pt-off{fill:var(--sem-warn); font-size:12px;
  font-weight:var(--fw-semibold)}
.dir-terrace .pt-lab{display:none}

/* The table is the same terrace seen as rows. Only one of the two is shown at
   a time on narrow widths; at full width they share the terrace. */
.dir-terrace .out.split{grid-template-columns:1.35fr 1fr; grid-template-rows:auto 1fr;
  gap:0 var(--space-6)}
.dir-terrace .out.split h2{grid-column:1/-1}
.dir-terrace table{
  border-collapse:collapse; width:100%; font-size:var(--fs-xs);
  font-variant-numeric:tabular-nums; align-self:start;
}
.dir-terrace th{
  text-align:left; font-weight:var(--fw-regular); color:var(--fg-muted);
  letter-spacing:var(--ls-caps); text-transform:uppercase;
  padding:0 var(--space-3) var(--space-2) 0; font-size:var(--fs-xs);
  border-bottom:var(--border-w-hair) solid var(--border-strong);
}
.dir-terrace td{
  padding:2px var(--space-3) 2px 0;
  border-bottom:var(--border-w-hair) solid var(--border-subtle);
}
.dir-terrace td.n{text-align:right}
.dir-terrace tr.no td{color:var(--fg-muted)}
.dir-terrace tr.no td.m{color:var(--sem-warn)}
.dir-terrace tbody tr:hover td{background:var(--bg-sunken)}
.dir-terrace .ms{display:none}
.dir-terrace.reveal th.ms, .dir-terrace.reveal td.ms{display:table-cell}
.dir-terrace .rest{
  color:var(--fg-muted); font-size:var(--fs-xs); padding-top:var(--space-2);
}

/* terrace 3: what it rests on --------------------------------------------- */
.dir-terrace .base{grid-template-rows:auto 1fr; min-height:0}
.dir-terrace .duo{
  display:grid; grid-template-columns:1fr 1fr; gap:var(--space-5); min-height:0;
}
.dir-terrace .duo figure{margin:0; display:grid; grid-template-rows:1fr auto;
  min-height:0; gap:var(--space-2); position:relative}
.dir-terrace .duo .v3{
  border:var(--border-w-hair) solid var(--border-subtle); min-height:0;
}
/* Sized by height, not width. The depiction is a square-ish SVG that keeps
   its aspect ratio, so a width in percent sets a height the figure may not
   have -- anchored to the bottom it then grew upward over the heading. */
.dir-terrace .flat{
  position:absolute; left:var(--space-2); bottom:34px; width:auto; height:40%; z-index:2;
  background:var(--bg-surface);
  border:var(--border-w-hair) solid var(--border-subtle); padding:var(--space-2);
}
.dir-terrace .flat svg{display:block; height:100%; width:auto}
.dir-terrace figcaption{font-size:var(--fs-xs); color:var(--fg-muted);
  line-height:var(--lh-snug)}
.dir-terrace figcaption b{
  display:block; color:var(--fg-default); font-weight:var(--fw-medium);
  font-size:var(--fs-sm);
}
/* The twelve endpoints as a fixed grid of rows -- same shape every page, so
   the reader's eye does not have to re-find them. */
.dir-terrace .eps{
  display:grid; grid-template-columns:repeat(3, 1fr); align-content:start;
  gap:2px var(--space-6); font-size:var(--fs-xs);
}
.dir-terrace .eps .ep{
  display:grid; grid-template-columns:8.5ch 1fr 4.5ch; gap:var(--space-2);
  align-items:center;
}
.dir-terrace .eps .ep span{color:var(--fg-muted); overflow:hidden;
  text-overflow:ellipsis; white-space:nowrap}
.dir-terrace .eps .ep i{
  display:block; height:7px; background:var(--chart-1);
  width:calc(3px + var(--v) * 100%);
}
.dir-terrace .eps .ep b{font-weight:var(--fw-regular);
  font-variant-numeric:tabular-nums; text-align:right}
.dir-terrace .eps .bar{background:var(--bg-sunken)}

/* The protein picker, which lives in the same terrace on the submit page. */
.dir-terrace .tiles{
  display:grid; grid-template-columns:repeat(auto-fill, minmax(8.5ch, 1fr));
  gap:var(--space-2); align-content:start; overflow:hidden;
}
.dir-terrace .tile{
  border:var(--border-w-hair) solid var(--border-subtle);
  padding:var(--space-2); display:grid; gap:1px; cursor:pointer;
  font-size:var(--fs-xs); background:var(--bg-surface);
}
.dir-terrace .tile b{font-weight:var(--fw-medium)}
.dir-terrace .tile span{color:var(--fg-muted); font-variant-numeric:tabular-nums}
.dir-terrace .tile.sel{border-color:var(--accent);
  border-width:var(--border-w-thick); background:var(--bg-sunken)}
.dir-terrace .tile:hover{border-color:var(--fg-default)}
.dir-terrace .go{
  font:inherit; font-size:var(--fs-md); font-weight:var(--fw-medium);
  background:var(--accent); color:var(--fg-on-accent); border:0; cursor:pointer;
  padding:var(--space-4) var(--space-6); justify-self:start;
}

/* ---- toasts: a fixed strip, not a floating stack ---- */
.dir-terrace .ts{
  display:flex; gap:var(--space-4); align-items:center; flex-wrap:wrap;
  background:var(--bg-surface); padding:var(--space-3) var(--space-6);
  font-size:var(--fs-xs);
}
.dir-terrace .ts-i{
  margin:0; display:flex; gap:var(--space-2); align-items:center;
  padding-left:var(--space-3);
  border-left:var(--border-w-flag) solid var(--border-subtle);
}
.dir-terrace .ts-i i{font-style:normal}
.dir-terrace .ts-ok{border-left-color:var(--sem-ok)}
.dir-terrace .ts-ok i{color:var(--sem-ok)}
.dir-terrace .ts-warn{border-left-color:var(--sem-warn)}
.dir-terrace .ts-warn i{color:var(--sem-warn)}
.dir-terrace .ts-info{border-left-color:var(--fg-muted)}
.dir-terrace .ts-info i{color:var(--fg-muted)}
.dir-terrace .ts .sp{margin-left:auto; color:var(--fg-muted); text-align:right}

/* ---- narrow ---- */
@container (max-width: 1100px){
  .dir-terrace .duo{grid-template-columns:1fr 1fr}
  .dir-terrace .eps{grid-template-columns:repeat(2, 1fr)}
  .dir-terrace .out.split{grid-template-columns:1fr}
  .dir-terrace .out.split table, .dir-terrace .out.split .rest{display:none}
}
@container (max-width: 820px){
  /* The second terrace carries both 3D views once they stack, so it takes the
     height from the other two rather than the views being cut to 53px. */
  .dir-terrace{grid-template-rows:auto minmax(0,0.9fr) minmax(0,2.3fr) minmax(0,1fr) auto}
  .dir-terrace .big{font-size:var(--fs-3xl)}
  .dir-terrace .facts dd{font-size:var(--fs-md)}
  /* Side by side, not stacked. At 768 the page is still 549px of usable
     width but only ~190px of height for this block: two rows gave each viewer
     67px, two columns give each 265x190. Width is the plentiful axis here --
     stacking is the wide-screen instinct applied to the wrong constraint. */
  .dir-terrace .duo{grid-template-columns:1fr 1fr; grid-template-rows:1fr;
    gap:var(--space-3)}
  /* Captions shrink to their first line (the bold title), which is the part
     that says which structure this is; the explanation stays reachable as the
     figure's own tooltip rather than taking a third of the viewer. */
  .dir-terrace .duo figcaption{font-size:0}
  .dir-terrace .duo figcaption b{font-size:var(--fs-xs)}
  .dir-terrace .flat{height:30%; width:auto}
  .dir-terrace .ts{gap:var(--space-3)}
  .dir-terrace .ts .sp{display:none}
}
`;

  function nav(page) {
    var pages = [["submit", "投入"], ["results", "结果"], ["molecule", "单体"]];
    return '<nav class="nav"><i class="mark"><i></i><i></i><i></i></i><div class="seg">' +
      pages.map(function (p) {
        return '<span class="' + (p[0] === page ? "on" : "") + '">' + p[1] + "</span>";
      }).join("") +
      '</div><span class="tgt">靶点 <b>' + M.batch.target + "</b> · " +
      M.batch.targetN + " 条实测</span>" +
      (page === "results"
        ? '<label class="rev"><i></i>' + M.revealLabel + "</label>"
        : "") + "</nav>";
  }

  /* The toast strip doubles as the footer legend, because a fixed terrace
     layout has no spare corner for a second one. */
  function strip(extra) {
    return '<div class="ts" role="status" aria-live="polite">' +
      M.toasts().map(function (t) {
        return '<p class="ts-i ts-' + t.kind + '"><i>' + t.icon + "</i><span>" +
               t.text + "</span></p>";
      }).join("") +
      '<span class="sp">' + (extra || "") + "</span></div>";
  }

  function terrace(cls, name, note, body) {
    return '<section class="tr ' + cls + '"><h2>' + name +
      (note ? "<span>" + note + "</span>" : "") + "</h2>" + body + "</section>";
  }

  function table(n) {
    var l = M.listed(n);
    var rows = l.rows.concat(M.controls);
    return "<table><thead><tr><th>分子</th><th>标记</th>" +
      '<th class="n">结合</th><th class="n">风险</th><th class="n">距离</th>' +
      '<th class="n ms">实测</th><th class="n ms">差</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr class="' + (r.trust ? "" : "no") + '" title="' + M.why(r) + '">' +
          "<td>" + r.id + "</td>" +
          '<td class="m">' + (r.control ? "◇ 对照" : r.trust ? "●" : "○ 远") + "</td>" +
          '<td class="n">' + r.bind + "</td>" +
          '<td class="n">' + r.risk + "</td>" +
          '<td class="n">' + r.dist + "</td>" +
          '<td class="n ms">' + (r.measured || "—") + "</td>" +
          '<td class="n ms">' + (r.error || "—") + "</td></tr>";
      }).join("") +
      "</tbody></table>" +
      '<div class="rest">⋯ 还有 ' + l.rest + " 个，按可信度与结合分数排好了</div>";
  }

  function endpoints() {
    return '<div class="eps">' +
      M.endpoints.map(function (e, i) {
        var v = M.bars[i];
        return '<div class="ep" title="' + e + " " + v.toFixed(4) + '">' +
          "<span>" + e + '</span><div class="bar"><i style="--v:' + v +
          '"></i></div><b>' + v.toFixed(2) + "</b></div>";
      }).join("") + "</div>";
  }

  /* ---- pages ---------------------------------------------------------- */

  var tgt = M.listedTargets(24);
  var submit =
    '<div class="' + P + '">' + nav("submit") +
    terrace("ask", "一、我们要问什么", "挑一个蛋白，分子我们来抽",
      '<div class="big">' + M.main.length +
      "<small>个分子，都是真实存在的，从同一个测试折里抽</small></div>" +
      '<div class="facts">' +
      "<div><dt>蛋白总数</dt><dd>" + M.targetTotal + "</dd></div>" +
      "<div><dt>够抽满一批</dt><dd>" + M.targetsFull + "</dd></div>" +
      "<div><dt>中位实测条数</dt><dd>" + M.targetMedian + "</dd></div>" +
      "<div><dt>固定对照</dt><dd>" + M.controls.length + "</dd></div>" +
      "</div>") +
    terrace("base", "二、从哪里挑", M.batch.target + " 已选 · 其余 " + tgt.rest + " 个在列表之外",
      '<div class="tiles">' +
      tgt.rows.map(function (t) {
        return '<button class="tile' + (t.acc === M.batch.targetAcc ? " sel" : "") +
          '" title="' + t.acc + " · " + t.title + " · " + t.n + ' 条实测">' +
          "<b>" + t.name + "</b><span>" + t.n + "</span></button>";
      }).join("") + "</div>") +
    terrace("out", "三、按下去会发生什么", "打一次分，三个数字一起出来",
      '<div class="facts" style="align-self:start">' +
      "<div><dt>结合分数</dt><dd>模型算的，不是测的</dd></div>" +
      "<div><dt>毒性风险</dt><dd>12 个终点里最高的那个</dd></div>" +
      "<div><dt>距离</dt><dd>离我们见过的分子有多远</dd></div>" +
      '</div><button class="go">抽 ' + M.main.length + " 个来跑</button>") +
    strip(M.batch.split) + "</div>";

  var f = M.focus;
  var results =
    '<div class="' + P + '">' + nav("results") +
    terrace("ask", "一、这一批是什么", M.batch.split,
      '<div class="big">' + M.batch.trusted + " / " + M.batch.total +
      "<small>个可以信；其余离我们见过的分子太远</small></div>" +
      '<div class="facts">' +
      "<div><dt>靶点</dt><dd>" + M.batch.target + "</dd></div>" +
      "<div><dt>对照</dt><dd>" + M.controls.length + "</dd></div>" +
      "<div><dt>最高结合</dt><dd>" + (M.main[0] ? M.main[0].bind : "—") + "</dd></div>" +
      "<div><dt>距离门限</dt><dd>" +
        (M.batch.threshold == null ? "—" : Number(M.batch.threshold).toFixed(4)) +
      "</dd></div>" +
      "</div>") +
    terrace("out split", "二、出来的是什么", "横轴 结合分数 · 纵轴 毒性风险",
      '<div class="plot">' + M.scatter({ w: 620, h: 300, r: 5 }) + "</div>" +
      table(8)) +
    terrace("base", "三、凭什么这么说",
      "色带 四分位 " + M.scale.q1.toFixed(4) + "–" + M.scale.q3.toFixed(4) +
      " · ±" + M.scale.band + " 内占 " + M.scale.within,
      '<div class="facts">' +
      "<div><dt>这一折的中位</dt><dd>" + M.scale.median.toFixed(4) + "</dd></div>" +
      "<div><dt>轴的范围</dt><dd>" + M.scale.lo.toFixed(1) + "–" +
        M.scale.hi.toFixed(1) + "</dd></div>" +
      "<div><dt>可比的实测对</dt><dd>" + M.batch.targetN + "</dd></div>" +
      "<div><dt>离域外的</dt><dd>" + (M.batch.total - M.batch.trusted) + "</dd></div>" +
      "</div>") +
    strip("◇ 对照 · ○ 离域外 · ● 可信") + "</div>";

  var mc = V3 ? V3.caption("molecule") : { title: "", body: "" };
  var pc = V3 ? V3.caption("pocket") : { title: "", body: "" };
  var molecule =
    '<div class="' + P + '">' + nav("molecule") +
    terrace("ask", "一、这个分子", f ? f.id : "—",
      '<div class="big">' + (f ? f.bind : "—") +
      "<small>结合分数（模型算的，不是测出来的）</small></div>" +
      '<div class="facts">' +
      "<div><dt>风险</dt><dd>" + (f ? f.risk : "—") + "</dd></div>" +
      "<div><dt>距离</dt><dd>" + (f ? f.dist : "—") + "</dd></div>" +
      "<div><dt>分子量</dt><dd>" + (f ? f.mw : "—") + "</dd></div>" +
      "<div><dt>cLogP</dt><dd>" + (f ? f.clogp : "—") + "</dd></div>" +
      "<div><dt>TPSA</dt><dd>" + (f ? f.tpsa : "—") + "</dd></div>" +
      '<div class="ms"><dt>实测</dt><dd>' + (f && f.measured || "—") + "</dd></div>" +
      "</div>") +
    terrace("base", "二、它长什么样，为什么会黏住", "左：投入的分子 · 右：实验解出的口袋",
      '<div class="duo">' +
      '<figure title="' + mc.title + " · " + mc.body + '">' +
      '<div class="v3" data-v3="molecule" data-attribution></div>' +
      '<div class="flat">' + (STRUCT ? STRUCT.depiction() : "") + "</div>" +
      "<figcaption><b>" + mc.title + "</b>" + mc.body + "</figcaption></figure>" +
      '<figure title="' + pc.title + " · " + pc.body + '">' +
      '<div class="v3" data-v3="pocket"></div>' +
      "<figcaption><b>" + pc.title + "</b>" + pc.body + "</figcaption></figure>" +
      "</div>") +
    terrace("out", "三、12 个毒性终点", "风险 = 其中最高的那个 · " + M.barsNote,
      endpoints()) +
    strip("风险 = 12 个终点里最高的那个") + "</div>";

  window.DIRECTIONS.push({
    id: "terrace", name: "星台",
    blurb: "三层固定的台面：要问什么、出来什么、凭什么。换页只换内容，层不会动。",
    fonts: ["https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600&display=swap"],
    css: css, pages: { submit: submit, results: results, molecule: molecule },
  });
})();
