window.DIRECTIONS = window.DIRECTIONS || [];
(function () {
  "use strict";
  var M = window.MOCK, P = "dir-folio";
  var Q = '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="2.4 1.6"/><path d="M6.2 6.2a1.9 1.9 0 1 1 2.6 1.8c-.6.3-.8.6-.8 1.3M8 11.3v.9" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';

  function foot(active, l, r) {
    var pages = [["submit", "投入"], ["results", "结果"], ["molecule", "单体"]];
    return '<footer class="foot"><span>' + l + '</span><nav>' + pages.map(function (p, i) {
      return '<a class="' + (p[0] === active ? "on" : "") + '"><b>' + (i + 1) + "</b>" + p[1] + "</a>";
    }).join("") + "</nav><span>" + r + "</span></footer>";
  }

  function line(r) {
    var w = !r.trust;
    return '<li class="' + (w ? "w" : "") + '"><span class="id">' + r.id + (r.control ? "<sup>对照</sup>" : "") + "</span>" +
      '<span class="bind">' + r.bind + "</span>" +
      '<span class="riskblk">' + (w ? '<span class="q" tabindex="0">' + Q + "不可信<span class=\"tip\">离参考集太远（距离 " + r.dist + "）。模型察觉不到，别信。</span></span>" : '<span class="okk">可信</span>') +
      '<span class="v">风险 ' + r.risk + '</span><span class="v">距离 ' + r.dist + "</span></span>" +
      '<span class="props">' + r.mw + " · " + r.clogp + " · " + r.tpsa + "</span></li>";
  }

  var css = `
.dir-folio{container-type:inline-size;height:820px;overflow:hidden;display:grid;grid-template-rows:minmax(0,1fr) auto;background:var(--bg-page);color:var(--fg-default);font-family:"Instrument Sans","Noto Sans SC",var(--font-body);font-size:var(--fs-sm)}
.dir-folio *{box-sizing:border-box}
.dir-folio .ic{width:15px;height:15px;vertical-align:-3px}
.dir-folio .spread{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);min-height:0}
.dir-folio .pg{padding:var(--space-8) var(--space-8) var(--space-6);min-height:0;display:flex;flex-direction:column;gap:var(--space-5)}
.dir-folio .pg.l{border-right:var(--border-w-hair) solid var(--border-strong);box-shadow:inset -18px 0 24px -24px var(--shadow-color)}
.dir-folio .serif{font-family:"Instrument Serif","Noto Serif SC",var(--font-display);font-weight:400}
.dir-folio h1{font-family:"Instrument Serif","Noto Serif SC",var(--font-display);font-weight:400;font-size:var(--fs-4xl);line-height:1;letter-spacing:var(--ls-tight);margin:0}
.dir-folio h1 em{color:var(--accent)}
.dir-folio .dek{font-size:var(--fs-md);color:var(--fg-muted);max-width:30ch;line-height:var(--lh-body);margin:0}
.dir-folio .run{font-size:var(--fs-xs);letter-spacing:var(--ls-caps);text-transform:uppercase;color:var(--fg-muted)}
.dir-folio .foot{display:flex;justify-content:space-between;align-items:center;padding:var(--space-3) var(--space-8);border-top:var(--border-w-hair) solid var(--border-subtle);font-size:var(--fs-xs);color:var(--fg-muted)}
.dir-folio .foot nav{display:flex;gap:var(--space-6)}
.dir-folio .foot a{display:flex;gap:var(--space-2);align-items:baseline}
.dir-folio .foot a b{font-family:"Instrument Serif",var(--font-display);font-size:var(--fs-lg);font-weight:400}
.dir-folio .foot a.on{color:var(--fg-default)}
.dir-folio .foot a.on b{color:var(--accent);border-bottom:var(--border-w-thick) solid var(--accent)}
/* submit */
.dir-folio .tg{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.dir-folio .tg li{display:grid;grid-template-columns:1fr auto auto;gap:var(--space-5);align-items:baseline;padding:var(--space-4) 0}
.dir-folio .tg li+li{border-top:var(--border-w-hair) solid var(--border-subtle)}
.dir-folio .tg .nm{font-family:"Instrument Serif",var(--font-display);font-size:var(--fs-3xl);line-height:1}
.dir-folio .tg .n{font-variant-numeric:tabular-nums;color:var(--fg-muted)}
.dir-folio .tg .n b{font-size:var(--fs-xl);color:var(--fg-default);font-weight:var(--fw-medium)}
.dir-folio .tg li.sel .nm{font-style:italic;color:var(--accent)}
.dir-folio .tg li.sel{position:relative}
.dir-folio .tg li.sel::before{content:"☞";position:absolute;left:-1.6em;color:var(--accent);font-size:var(--fs-lg)}
.dir-folio .dot{width:12px;height:12px;border-radius:50%;border:1.5px solid var(--fg-default);align-self:center}
.dir-folio .dot.full{background:var(--fg-default)}
.dir-folio .more{font-family:"Instrument Serif",var(--font-display);font-style:italic;font-size:var(--fs-lg);color:var(--fg-muted)}
.dir-folio .go{align-self:flex-start;font:inherit;font-size:var(--fs-lg);font-family:"Instrument Serif",var(--font-display);font-style:italic;background:none;border:0;border-bottom:var(--border-w-thick) solid var(--accent);color:var(--accent);padding:0 0 var(--space-1);cursor:pointer}
.dir-folio .spacer{flex:1}
/* results */
.dir-folio .stat{display:flex;align-items:flex-end;gap:var(--space-4)}
.dir-folio .stat .big{font-family:"Instrument Serif",var(--font-display);font-size:calc(var(--fs-4xl) * 1.6);line-height:.8;color:var(--fg-default)}
.dir-folio .stat .big span{color:var(--fg-muted)}
.dir-folio .stat .cap{color:var(--sem-warn);padding-bottom:var(--space-2);line-height:var(--lh-snug)}
.dir-folio .stat .cap b{display:block;font-size:var(--fs-lg);font-weight:var(--fw-medium)}
.dir-folio .bar{display:flex;height:8px;gap:2px}
.dir-folio .bar i{flex:1;background:var(--fg-default)}
.dir-folio .bar u{flex:1;background:repeating-linear-gradient(135deg,var(--sem-warn) 0 2px,transparent 2px 5px);border:var(--border-w-hair) solid var(--sem-warn)}
.dir-folio figure{margin:0;flex:1;min-height:0;display:flex;flex-direction:column}
.dir-folio figure .sc{flex:1;min-height:0;width:100%}
.dir-folio figcaption{font-size:var(--fs-xs);color:var(--fg-muted);line-height:var(--lh-snug)}
.dir-folio .sc-band{fill:var(--accent-soft)}
.dir-folio .sc-band2{fill:none}
.dir-folio .sc-grid{stroke:none}
.dir-folio .sc-axis{stroke:var(--chart-axis)}
.dir-folio .sc-med{stroke:var(--accent);stroke-width:.8}
.dir-folio .sc-tick,.dir-folio .sc-lab{fill:var(--chart-axis);font-size:10px;font-style:italic;font-family:"Instrument Serif",var(--font-display)}
.dir-folio .pt.ok{fill:var(--chart-2)}
.dir-folio .pt.warn{fill:var(--sem-warn-bg);stroke:var(--sem-warn);stroke-width:1.4;stroke-dasharray:2 2}
.dir-folio .pt-lab{fill:var(--fg-muted);font-size:10px}
.dir-folio .toolbar{display:flex;justify-content:space-between;align-items:baseline;gap:var(--space-4)}
.dir-folio .sw{display:flex;gap:var(--space-2);align-items:center;font-family:"Instrument Serif",var(--font-display);font-style:italic;font-size:var(--fs-lg);color:var(--fg-muted)}
.dir-folio .sw i{width:34px;height:18px;border:var(--border-w-hair) solid var(--fg-default);border-radius:var(--radius-pill);position:relative}
.dir-folio .sw i::after{content:"";position:absolute;left:3px;top:3px;width:10px;height:10px;border-radius:50%;background:var(--fg-default)}
.dir-folio .cols{display:grid;grid-template-columns:1fr 1fr;gap:var(--space-2);font-size:var(--fs-xs);color:var(--fg-muted);padding-bottom:var(--space-2);border-bottom:var(--border-w-hair) solid var(--fg-default)}
.dir-folio .cols span:last-child{text-align:left;color:var(--sem-warn)}
.dir-folio h3{font-family:"Instrument Serif",var(--font-display);font-weight:400;font-size:var(--fs-xl);margin:0;display:flex;align-items:baseline;gap:var(--space-3)}
.dir-folio h3 small{font-family:"Instrument Sans",var(--font-body);font-size:var(--fs-xs);color:var(--fg-muted)}
.dir-folio ol{list-style:none;margin:0;padding:0;counter-reset:r}
.dir-folio ol li{display:grid;grid-template-columns:2.2em 8ch 7ch 1fr;grid-template-rows:auto auto;column-gap:var(--space-3);padding:var(--space-2) 0;counter-increment:r;align-items:baseline}
.dir-folio ol li::before{content:counter(r);font-family:"Instrument Serif",var(--font-display);font-size:var(--fs-xl);grid-row:1/3;color:var(--fg-muted)}
.dir-folio ol.ctl li::before{content:"◇"}
.dir-folio li .id{font-family:var(--font-mono);font-size:var(--fs-xs)}
.dir-folio li sup{font-size:9px;color:var(--fg-muted);margin-left:2px}
.dir-folio li .bind{font-family:"Instrument Serif",var(--font-display);font-size:var(--fs-xl);font-variant-numeric:tabular-nums}
.dir-folio li .riskblk{display:flex;gap:var(--space-3);align-items:baseline;padding:2px var(--space-3);font-variant-numeric:tabular-nums}
.dir-folio li.w .riskblk{background:repeating-linear-gradient(135deg,var(--sem-warn-bg) 0 6px,transparent 6px 9px);border-left:var(--border-w-flag) dashed var(--sem-warn)}
.dir-folio li.w .riskblk .v{text-decoration:line-through;text-decoration-color:var(--sem-warn);color:var(--fg-muted)}
.dir-folio li .props{grid-column:2/-1;font-size:10.5px;color:var(--fg-muted);font-family:var(--font-mono)}
.dir-folio .q{color:var(--sem-warn);font-weight:var(--fw-semibold);position:relative;cursor:help;white-space:nowrap}
.dir-folio .okk{color:var(--sem-ok);font-weight:var(--fw-semibold)}
.dir-folio .okk::before{content:"● "}
.dir-folio .tip{display:none;position:absolute;left:0;top:130%;width:26ch;white-space:normal;background:var(--bg-surface);color:var(--fg-default);border:var(--border-w-hair) solid var(--sem-warn);padding:var(--space-2) var(--space-3);font-weight:400;z-index:var(--z-popover);box-shadow:var(--shadow-md)}
.dir-folio .q:hover .tip,.dir-folio .q:focus .tip{display:block}
.dir-folio .elide{font-family:"Instrument Serif",var(--font-display);font-style:italic;color:var(--fg-muted);text-align:center;padding:var(--space-2) 0;border-top:var(--border-w-hair) dotted var(--border-strong);border-bottom:var(--border-w-hair) dotted var(--border-strong)}
/* molecule */
.dir-folio .view{flex:1;min-height:0;border:var(--border-w-hair) solid var(--border-subtle);display:grid;place-items:center;position:relative;background:var(--bg-surface)}
.dir-folio .view .tog{position:absolute;bottom:var(--space-3);left:50%;transform:translateX(-50%);display:flex;gap:var(--space-4);font-family:"Instrument Serif",var(--font-display);font-size:var(--fs-lg)}
.dir-folio .view .tog .on{border-bottom:var(--border-w-thick) solid var(--accent)}
.dir-folio .view .tog span:not(.on){color:var(--fg-muted)}
.dir-folio .ph{color:var(--fg-muted);text-align:center;font-style:italic}
.dir-folio .ph svg{width:220px;height:150px;display:block}
.dir-folio .ph svg *{fill:none;stroke:var(--fg-muted);stroke-width:1.2}
.dir-folio .twin{display:grid;grid-template-columns:1fr 1fr;gap:0}
.dir-folio .twin section{padding:0 var(--space-5)}
.dir-folio .twin section:first-child{padding-left:0}
.dir-folio .twin section+section{border-left:var(--border-w-thick) dashed var(--sem-warn)}
.dir-folio .twin h4{margin:0 0 var(--space-3);font-size:var(--fs-xs);letter-spacing:var(--ls-caps);text-transform:uppercase;font-weight:var(--fw-medium)}
.dir-folio .twin section+section h4{color:var(--sem-warn)}
.dir-folio .twin dl{margin:0;display:grid;gap:var(--space-2)}
.dir-folio .twin dl div{display:flex;justify-content:space-between;align-items:baseline;border-bottom:var(--border-w-hair) solid var(--border-subtle)}
.dir-folio .twin dt{color:var(--fg-muted);font-size:var(--fs-xs)}
.dir-folio .twin dd{margin:0;font-family:"Instrument Serif",var(--font-display);font-size:var(--fs-xl);font-variant-numeric:tabular-nums}
.dir-folio .twin section+section dd{font-style:italic;color:var(--fg-muted)}
.dir-folio .twin section+section dd::before{content:"≈ ";color:var(--sem-warn)}
.dir-folio .eps{display:grid;grid-template-columns:repeat(6,1fr);gap:var(--space-3) var(--space-3);align-items:end;flex:1;min-height:0}
.dir-folio .eps div{display:flex;flex-direction:column;align-items:center;gap:var(--space-1);height:100%;justify-content:flex-end}
.dir-folio .eps i{width:60%;background:none;border:var(--border-w-hair) dashed var(--chart-2);border-bottom:var(--border-w-thick) solid var(--chart-2)}
.dir-folio .eps span{font-size:10px;font-family:var(--font-mono);color:var(--fg-muted);text-align:center;word-break:break-all;line-height:1.15;min-height:2.3em}
.dir-folio .demo{font-family:"Instrument Sans",var(--font-body);font-size:10px;color:var(--fg-muted);border:var(--border-w-hair) dashed var(--border-strong);padding:0 4px;font-style:normal}
@container (max-width:1100px){
 .dir-folio .pg{padding:var(--space-6) var(--space-5) var(--space-5)}
 .dir-folio h1{font-size:var(--fs-3xl)}
 .dir-folio ol li{grid-template-columns:1.8em 8ch 1fr;padding:var(--space-1) 0}
 .dir-folio li .props{display:none}
 .dir-folio li .bind{font-size:var(--fs-lg)}
 .dir-folio li .riskblk{grid-column:2/-1}
 .dir-folio ol li::before{grid-row:1/4}
 .dir-folio .stat .big{font-size:var(--fs-4xl)}
}
@container (max-width:900px){
 .dir-folio .foot{padding:var(--space-3) var(--space-5)}
 .dir-folio .foot>span{display:none}
 .dir-folio .foot nav{margin:auto}
 .dir-folio .tg .nm{font-size:var(--fs-2xl)}
 .dir-folio .spread.r1{grid-template-columns:5fr 7fr}
 .dir-folio .pg.l .dek{display:none}
 .dir-folio ol li{padding:4px 0}
 .dir-folio li .riskblk{gap:var(--space-2);font-size:var(--fs-xs)}
 .dir-folio .twin{grid-template-columns:1fr}
 .dir-folio .twin section+section{border-left:0;border-top:var(--border-w-thick) dashed var(--sem-warn);padding:var(--space-3) 0 0;margin-top:var(--space-3)}
 .dir-folio .twin section{padding:0}
 .dir-folio .eps{grid-template-columns:repeat(4,1fr)}
}
.dir-folio .pt-off{fill:var(--sem-warn);font-size:13px;font-weight:700}
.dir-folio .sc-lab.off{fill:var(--sem-warn);font-size:10px;letter-spacing:0}
.dir-folio .pt.off{stroke-dasharray:2 1.6}
/* The controls list overshot the page by 4px; the segment is three rows and
   must stay whole, so the saving comes from its own spacing. */
.dir-folio ol.ctl{margin-top:var(--space-2)}
.dir-folio ol.ctl li{padding-top:2px;padding-bottom:2px}

`;

  var submit = '<div class="' + P + '"><div class="spread">' +
    '<div class="pg l"><span class="run">第一页 · 投入</span><h1>挑一个<em>蛋白</em>，<br>看哪些分子<br>能结合它。</h1>' +
    '<p class="dek">分子我们来抽，都是真实存在的分子。实心点：够抽满；空心点：实测太少。</p><span class="spacer"></span>' +
    '<button class="go">抽 50 个来跑 →</button></div>' +
    '<div class="pg"><span class="run">' + M.targetTotal + ' 个蛋白 · 按实测条数排</span><ul class="tg">' +
    M.listedTargets(10).rows.map(function (t, i) {
      return '<li class="' + (t.acc === M.batch.targetAcc ? "sel" : "") + '"><span class="nm">' + t.name + '</span><span class="n"><b>' + t.n + '</b> 条</span><i class="dot' + (t.full ? " full" : "") + '"></i></li>';
    }).join("") + '</ul><span class="more t-rest">……还有 ' + M.listedTargets(10).rest + " 个</span></div></div>" +
    foot("submit", "结合 · 排序", "靶点 " + M.batch.target) + "</div>";

  var results = '<div class="' + P + '"><div class="spread r1">' +
    '<div class="pg l"><span class="run">第二页 · ' + M.batch.target + ' · 一批 ' + M.batch.total + ' 行</span>' +
    '<div class="stat"><span class="big">' + M.batch.trusted + "<span>/" + M.batch.total + '</span></span><span class="cap">' + Q + '<b>可信</b>其余的分数别当真</span></div>' +
    '<div class="bar" title="' + M.batch.trusted + " 可信 · " + (M.batch.total - M.batch.trusted) + ' 不可信"><i style="flex:' + M.batch.trusted + '"></i><u style="flex:' + (M.batch.total - M.batch.trusted) + '"></u></div>' +
    '<figure>' + M.scatter({ w: 420, h: 300 }) + '<figcaption>淡色带：四分位 11.2000–11.9000；竖线：中位 11.5000（' + M.scale.within + ' 的实测值落在 ±0.6 内）。虚线圈 = 不可信，菱形 = 对照。</figcaption></figure></div>' +
    '<div class="pg"><div class="toolbar"><h3>名次 <small>按可信度、再按结合分数</small></h3><label class="sw"><i></i>' + M.revealLabel + '</label></div>' +
    '<div class="cols"><span>编号 · 结合分数（结合轴）</span><span>风险 · 距离（风险轴）</span></div>' +
    '<ol>' + M.listed(12).rows.map(line).join("") + "</ol>" +
    '<div class="elide">其余 ' + M.listed(12).rest + " 行按同一规则排在后面</div>" +
    '<h3>对照 <small>这几个是我们故意加的</small></h3><ol class="ctl">' + M.controls.map(line).join("") + "</ol></div></div>" +
    foot("results", "结合 · 排序", "靶点 " + M.batch.target) + "</div>";

  var f = M.focus;
  var molecule = '<div class="' + P + '"><div class="spread">' +
    '<div class="pg l"><span class="run">第三页 · ← 回到名次</span><h1 style="font-family:var(--font-mono);font-size:var(--fs-3xl)">' + f.id + "</h1>" +
    '<div class="view"><div class="ph">' + (window.STRUCT ? window.STRUCT.depiction() : "") + '</div><div class="tog"><span class="on">2D</span><span>3D</span></div></div></div>' +
    '<div class="pg"><div class="twin"><section><h4>算出来的 · 准确</h4><dl><div><dt>分子量</dt><dd>' + f.mw + "</dd></div><div><dt>cLogP</dt><dd>" + f.clogp + "</dd></div><div><dt>TPSA</dt><dd>" + f.tpsa + "</dd></div></dl></section>" +
    "<section><h4>" + Q + " 猜出来的 · 风险轴不可信</h4><dl><div><dt>结合分数</dt><dd>" + f.bind + "</dd></div><div><dt>风险</dt><dd>" + f.risk + "</dd></div><div><dt>距离</dt><dd>" + f.dist + "</dd></div></dl></section></div>" +
    '<h3>十二个风险终点 <span class="demo">柱高为校准后概率</span></h3><div class="eps">' +
    M.endpoints.map(function (e, i) { return '<div><i style="height:' + M.bars[i] * 100 + '%"></i><span>' + e + "</span></div>"; }).join("") +
    "</div></div></div>" + foot("molecule", "结合 · 排序", "靶点 " + M.batch.target) + "</div>";

  window.DIRECTIONS.push({
    id: "folio", name: "对开", blurb: "杂志跨页：左页讲结论，右页列名次；存疑格打斜线。",
    fonts: ["https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600&family=Instrument+Serif:ital@0;1&display=swap"],
    css: css, pages: { submit: submit, results: results, molecule: molecule },
  });
})();
