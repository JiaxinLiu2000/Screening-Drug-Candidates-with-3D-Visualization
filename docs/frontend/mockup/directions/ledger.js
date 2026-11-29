window.DIRECTIONS = window.DIRECTIONS || [];
(function () {
  "use strict";
  var M = window.MOCK, P = "dir-ledger";
  var WARN = '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8 15 14.2H1z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6.2v3.6M8 11.4v1.2" stroke="currentColor" stroke-width="1.6"/></svg>';
  var OK = '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="m5 8.2 2 2 4-4.4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  var SORT = '<span class="sort" aria-label="降序">↓</span>';

  function top(active) {
    var steps = [["submit", "投入"], ["results", "结果"], ["molecule", "单体"]];
    return '<header class="top"><span class="mark">◆</span><span class="brand">结合 · 排序</span><nav class="crumbs">' +
      steps.map(function (s, i) {
        return (i ? '<span class="sep">—</span>' : "") + '<a class="' + (s[0] === active ? "on" : "") + (s[0] === "molecule" && active !== "molecule" ? " off" : "") + '">' + s[1] + "</a>";
      }).join("") + '</nav><span class="tgt">靶点 <b>' + M.batch.target + '</b> ▾</span></header>';
  }

  function row(r) {
    var w = !r.trust;
    return '<tr class="' + (w ? "w" : "") + '">' +
      '<td class="id">' + r.id + (r.control ? ' <em class="ctl">对照</em>' : "") + "</td>" +
      '<td class="num b">' + r.bind + "</td>" +
      '<td class="num rk' + (w ? " flag" : "") + '">' + r.risk + "</td>" +
      '<td class="num rk' + (w ? " flag" : "") + '">' + r.dist + "</td>" +
      '<td class="trust rk' + (w ? " flag" : "") + '">' + (w
        ? '<span class="t warn" tabindex="0">' + WARN + "不可信<span class=\"tip\">离参考集太远（距离 " + r.dist + "）。模型察觉不到，别信。</span></span>"
        : '<span class="t ok">' + OK + "可信</span>") + "</td>" +
      '<td class="num d">' + r.mw + '</td><td class="num d">' + r.clogp + '</td><td class="num d">' + r.tpsa + "</td></tr>";
  }

  var css = `
.dir-ledger{container-type:inline-size;height:820px;overflow:hidden;display:grid;grid-template-rows:auto 1fr;background:var(--bg-page);color:var(--fg-default);font-family:var(--font-body);font-size:var(--fs-sm)}
.dir-ledger *{box-sizing:border-box}
.dir-ledger .ic{width:14px;height:14px;flex:none;vertical-align:-2px}
.dir-ledger .top{display:flex;align-items:baseline;gap:var(--space-5);padding:var(--space-4) var(--space-7);border-bottom:var(--border-w-thick) solid var(--fg-default)}
.dir-ledger .mark{color:var(--accent)}
.dir-ledger .brand{font-family:var(--font-display);font-size:var(--fs-lg);margin-left:calc(var(--space-3) * -1)}
.dir-ledger .crumbs{display:flex;gap:var(--space-3);align-items:baseline;font-size:var(--fs-sm)}
.dir-ledger .crumbs a{color:var(--fg-muted);padding-bottom:2px}
.dir-ledger .crumbs a.on{color:var(--fg-default);border-bottom:var(--border-w-thick) solid var(--accent)}
.dir-ledger .crumbs a.off{opacity:.45}
.dir-ledger .sep{color:var(--border-strong)}
.dir-ledger .tgt{margin-left:auto;color:var(--fg-muted)}
.dir-ledger .tgt b{color:var(--fg-default);font-weight:var(--fw-semibold)}
.dir-ledger .body{padding:var(--space-6) var(--space-7);min-height:0;display:grid;gap:var(--space-5)}
.dir-ledger h2{font-family:var(--font-display);font-weight:var(--fw-regular);font-size:var(--fs-3xl);line-height:var(--lh-tight);letter-spacing:var(--ls-tight);margin:0}
.dir-ledger .kicker{font-size:var(--fs-xs);text-transform:uppercase;letter-spacing:var(--ls-caps);color:var(--fg-muted)}
/* submit */
.dir-ledger .sub{grid-template-columns:minmax(0,5fr) minmax(0,7fr);align-content:start;column-gap:var(--space-8)}
.dir-ledger .sub .lede{font-family:var(--font-display);font-size:var(--fs-lg);color:var(--fg-muted);margin:var(--space-4) 0 0;line-height:var(--lh-snug)}
.dir-ledger .list{border-top:var(--border-w-hair) solid var(--fg-default)}
.dir-ledger .list .h,.dir-ledger .list .it{display:grid;grid-template-columns:1fr 7ch 2ch;gap:var(--space-4);padding:var(--space-3) 0;border-bottom:var(--border-w-hair) solid var(--border-subtle);align-items:baseline}
.dir-ledger .list .h{font-size:var(--fs-xs);color:var(--fg-muted);text-transform:uppercase;letter-spacing:var(--ls-caps)}
.dir-ledger .list .it .nm{font-family:var(--font-display);font-size:var(--fs-xl)}
.dir-ledger .list .it .n{font-family:var(--font-mono);text-align:right}
.dir-ledger .list .it.sel{background:var(--accent-soft);box-shadow:inset var(--border-w-thick) 0 0 var(--accent);padding-left:var(--space-3)}
.dir-ledger .dot{width:10px;height:10px;border-radius:50%;border:1.5px solid var(--fg-default);justify-self:end;align-self:center}
.dir-ledger .dot.full{background:var(--fg-default)}
.dir-ledger .more{padding:var(--space-3) 0;color:var(--fg-muted);font-size:var(--fs-xs)}
.dir-ledger .go{margin-top:var(--space-6);display:inline-flex;align-items:center;gap:var(--space-3);font:inherit;font-size:var(--fs-md);background:var(--accent);color:var(--fg-on-accent);border:0;padding:var(--space-4) var(--space-6);cursor:pointer}
.dir-ledger .legend{margin-top:var(--space-5);display:flex;gap:var(--space-5);font-size:var(--fs-xs);color:var(--fg-muted);align-items:center}
.dir-ledger .legend .dot{display:inline-block;margin-right:var(--space-2);vertical-align:-1px}
/* results */
.dir-ledger .res{grid-template-rows:auto minmax(0,1fr)}
.dir-ledger .head{display:flex;align-items:flex-end;gap:var(--space-6);flex-wrap:wrap}
.dir-ledger .stat{border:var(--border-w-hair) solid var(--sem-warn);background:var(--sem-warn-bg);padding:var(--space-2) var(--space-4);display:flex;align-items:baseline;gap:var(--space-3)}
.dir-ledger .stat .big{font-family:var(--font-display);font-size:var(--fs-2xl);line-height:1;color:var(--fg-default)}
.dir-ledger .stat .lbl{color:var(--sem-warn);display:flex;gap:var(--space-1);align-items:center}
.dir-ledger .switch{display:flex;align-items:center;gap:var(--space-2);margin-left:auto;color:var(--fg-muted)}
.dir-ledger .switch i{width:30px;height:16px;border-radius:var(--radius-pill);border:var(--border-w-hair) solid var(--border-strong);position:relative;background:var(--bg-sunken)}
.dir-ledger .switch i::after{content:"";position:absolute;left:2px;top:2px;width:10px;height:10px;border-radius:50%;background:var(--fg-muted)}
.dir-ledger .grid2{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:var(--space-6);min-height:0}
.dir-ledger table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
.dir-ledger caption{text-align:left;font-size:var(--fs-xs);color:var(--fg-muted);padding-bottom:var(--space-2)}
.dir-ledger th{font-weight:var(--fw-medium);font-size:var(--fs-xs);color:var(--fg-muted);text-align:right;padding:var(--space-2) var(--space-3);border-top:var(--border-w-thick) solid var(--fg-default);border-bottom:var(--border-w-hair) solid var(--fg-default);white-space:nowrap;vertical-align:bottom}
.dir-ledger th:first-child,.dir-ledger td.id{text-align:left}
.dir-ledger th.axis{border-top-color:var(--sem-warn)}
.dir-ledger th .ax{display:block;font-size:10px;letter-spacing:var(--ls-caps);text-transform:uppercase}
.dir-ledger th .sort{color:var(--accent)}
.dir-ledger td{padding:var(--space-2) var(--space-3);border-bottom:var(--border-w-hair) solid var(--border-subtle);white-space:nowrap}
.dir-ledger td.num{text-align:right;font-family:var(--font-mono);font-size:var(--fs-xs)}
.dir-ledger td.b{font-size:var(--fs-sm);font-weight:var(--fw-medium)}
.dir-ledger td.d{color:var(--fg-muted)}
.dir-ledger td.id{font-family:var(--font-mono);font-size:var(--fs-xs)}
.dir-ledger tr.w td.id{box-shadow:inset var(--border-w-flag) 0 0 var(--sem-warn);background-image:repeating-linear-gradient(to bottom,var(--bg-page) 0 3px,transparent 3px 6px);background-size:var(--border-w-flag) 100%;background-repeat:no-repeat}
.dir-ledger td.flag{background-color:var(--sem-warn-bg)}
.dir-ledger td.flag.num{text-decoration:line-through;text-decoration-color:var(--sem-warn);color:var(--fg-muted)}
.dir-ledger .t{display:inline-flex;gap:var(--space-1);align-items:center;position:relative;cursor:help}
.dir-ledger .t.warn{color:var(--sem-warn);font-weight:var(--fw-semibold)}
.dir-ledger .t.ok{color:var(--sem-ok)}
.dir-ledger .tip{display:none;position:absolute;right:0;top:120%;width:24ch;white-space:normal;background:var(--bg-surface);color:var(--fg-default);border:var(--border-w-hair) solid var(--border-strong);box-shadow:var(--shadow-md);padding:var(--space-2) var(--space-3);font-weight:var(--fw-regular);z-index:var(--z-popover)}
.dir-ledger .t:hover .tip,.dir-ledger .t:focus .tip{display:block}
.dir-ledger em.ctl{font-style:normal;font-family:var(--font-body);font-size:10px;border:var(--border-w-hair) solid var(--border-strong);padding:0 4px;color:var(--fg-muted)}
.dir-ledger tr.gap td{color:var(--fg-muted);font-size:var(--fs-xs);text-align:center;border-bottom-style:dashed}
.dir-ledger tr.seg td{padding-top:var(--space-4);font-size:var(--fs-xs);color:var(--fg-muted);border-bottom:var(--border-w-hair) solid var(--fg-default)}
.dir-ledger figure{margin:0;display:grid;grid-template-rows:auto auto auto;align-content:start;gap:var(--space-2)}
.dir-ledger figcaption{font-family:var(--font-display);font-size:var(--fs-lg)}
.dir-ledger .note{font-size:var(--fs-xs);color:var(--fg-muted);line-height:var(--lh-snug)}
.dir-ledger .sc{width:100%;height:auto;display:block}
.dir-ledger .sc-band{fill:var(--bg-sunken)}
.dir-ledger .sc-band2{fill:none;stroke:var(--chart-grid);stroke-dasharray:2 3}
.dir-ledger .sc-grid{stroke:var(--chart-grid)}
.dir-ledger .sc-axis{stroke:var(--chart-axis)}
.dir-ledger .sc-med{stroke:var(--chart-axis);stroke-dasharray:4 3}
.dir-ledger .sc-tick,.dir-ledger .sc-lab{fill:var(--chart-axis);font-size:10px;font-family:var(--font-mono)}
.dir-ledger .pt.ok{fill:var(--chart-1)}
.dir-ledger .pt.warn{fill:none;stroke:var(--sem-warn);stroke-width:1.6;stroke-dasharray:3 2}
.dir-ledger .pt-lab{fill:var(--fg-muted);font-size:9px;font-family:var(--font-mono)}
/* molecule */
.dir-ledger .mol{grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);column-gap:var(--space-7)}
.dir-ledger .mol .head{grid-column:1/-1}
.dir-ledger .view{border:var(--border-w-hair) solid var(--border-subtle);background:var(--bg-surface);display:grid;place-items:center;position:relative;min-height:0}
.dir-ledger .seg2{position:absolute;top:var(--space-3);left:var(--space-3);display:flex;border:var(--border-w-hair) solid var(--border-strong)}
.dir-ledger .seg2 span{padding:2px var(--space-3);font-size:var(--fs-xs)}
.dir-ledger .seg2 .on{background:var(--fg-default);color:var(--bg-page)}
.dir-ledger .ph{color:var(--fg-muted);font-size:var(--fs-xs);text-align:center}
.dir-ledger .ph svg{width:160px;height:120px;display:block;margin:0 auto var(--space-2)}
.dir-ledger .ph svg *{stroke:var(--fg-muted);fill:none;stroke-width:1.4}
.dir-ledger .side{display:grid;grid-template-rows:auto auto 1fr;gap:var(--space-4);min-height:0}
.dir-ledger .zone h3{margin:0 0 var(--space-2);font-size:var(--fs-xs);text-transform:uppercase;letter-spacing:var(--ls-caps);font-weight:var(--fw-medium);display:flex;gap:var(--space-2);align-items:center}
.dir-ledger .zone.calc{border-top:var(--border-w-thick) solid var(--fg-default);padding-top:var(--space-2)}
.dir-ledger .zone.pred{border-top:var(--border-w-thick) dashed var(--sem-warn);padding-top:var(--space-2)}
.dir-ledger .zone.pred h3{color:var(--sem-warn)}
.dir-ledger dl{display:grid;grid-template-columns:repeat(3,1fr);margin:0;gap:var(--space-4)}
.dir-ledger dt{font-size:var(--fs-xs);color:var(--fg-muted)}
.dir-ledger dd{margin:0;font-family:var(--font-display);font-size:var(--fs-xl)}
.dir-ledger .zone.pred dd{font-style:italic}
.dir-ledger .bars{display:grid;grid-template-columns:auto 1fr;gap:3px var(--space-3);align-items:center;font-size:var(--fs-xs)}
.dir-ledger .bars span{font-family:var(--font-mono);font-size:10.5px;color:var(--fg-muted);text-align:right}
.dir-ledger .bars i{height:9px;background:repeating-linear-gradient(90deg,var(--chart-3) 0 2px,transparent 2px 4px);display:block}
.dir-ledger .demo{font-size:10px;border:var(--border-w-hair) dashed var(--border-strong);padding:0 4px;color:var(--fg-muted);font-weight:var(--fw-regular);text-transform:none;letter-spacing:0}
@container (max-width:1100px){
 .dir-ledger .grid2{grid-template-columns:1fr}
 .dir-ledger figure{grid-template-columns:260px 1fr;align-items:start}
 .dir-ledger figure .sc{grid-row:1/4;grid-column:1}
}
@container (max-width:900px){
 .dir-ledger .top{padding:var(--space-3) var(--space-5);gap:var(--space-3)}
 .dir-ledger .brand{display:none}
 .dir-ledger .body{padding:var(--space-5)}
 .dir-ledger .sub{grid-template-columns:1fr}
 .dir-ledger h2{font-size:var(--fs-2xl)}
 .dir-ledger th,.dir-ledger td{padding:var(--space-2) 6px}
 .dir-ledger th .ax{display:none}
 .dir-ledger .mol{grid-template-columns:1fr;grid-template-rows:auto 220px auto}
 .dir-ledger .side{grid-template-rows:auto auto auto}
 .dir-ledger .bars{grid-template-columns:auto 1fr auto 1fr}
}
.dir-ledger .pt-off{fill:var(--sem-warn);font-size:13px;font-weight:700}
.dir-ledger .sc-lab.off{fill:var(--sem-warn);font-size:10px;letter-spacing:0}
.dir-ledger .pt.off{stroke-dasharray:2 1.6}
/* The scatter had no height cap, so at 1024 it pushed 32px past the frame.
   Constraining the figure rather than the svg keeps the caption inside too. */
.dir-ledger figure{min-height:0;overflow:hidden}
.dir-ledger figure svg{max-height:260px;width:100%;height:auto}
@container (max-width:1100px){
 .dir-ledger figure svg{max-height:200px}
}

`;

  var submit = '<div class="' + P + '">' + top("submit") + '<main class="body sub"><div>' +
    '<p class="kicker">第一步 · 共一步</p><h2>挑一个蛋白，<br>看哪些分子能结合它。</h2>' +
    '<p class="lede">分子我们来抽，都是真实存在的分子。</p>' +
    '<button class="go">▸ 抽 50 个来跑</button>' +
    '<div class="legend"><span><i class="dot full"></i>够抽满 50 个</span><span><i class="dot"></i>实测太少，会补足</span></div></div>' +
    '<div class="list"><div class="h"><span>靶点</span><span style="text-align:right">实测</span><span></span></div>' +
    M.listedTargets(12).rows.map(function (t, i) {
      return '<div class="it' + (t.acc === M.batch.targetAcc ? " sel" : "") + '"><span class="nm">' + t.name + '</span><span class="n">' + t.n + ' 条</span><i class="dot' + (t.full ? " full" : "") + '"></i></div>';
    }).join("") + '<div class="more">⋯ 共 ' + M.targetTotal + " 个，按实测数排序</div></div></main></div>";

  var results = '<div class="' + P + '">' + top("results") + '<main class="body res">' +
    '<div class="head"><div><p class="kicker">' + M.batch.target + ' · 一批 ' + M.batch.total + ' 行</p><h2>谁排前面</h2></div>' +
    '<div class="stat">' + '<span class="big">' + M.batch.trusted + " / " + M.batch.total + '</span><span class="lbl">' + WARN + "可信</span></div>" +
    '<label class="switch"><i></i>' + M.revealLabel + '</label></div>' +
    '<div class="grid2"><table><caption>按 可信度 ↓ 再按 结合分数 ↓ 排序 · 不可信沉底</caption><thead><tr>' +
    "<th>编号</th>" +
    '<th>结合分数 ' + SORT + '<span class="ax">结合轴</span></th>' +
    '<th class="axis">风险<span class="ax">风险轴</span></th><th class="axis">到参考集距离</th><th class="axis">可信度 ' + SORT + "</th>" +
    "<th>分子量</th><th>cLogP</th><th>TPSA</th></tr></thead><tbody>" +
    M.listed(18).rows.map(row).join("") +
    '<tr class="gap"><td colspan="8">⋯ 其余 ' + M.listed(18).rest + " 行按同一规则排在后面 ⋯</td></tr>" +
    '<tr class="seg"><td colspan="8">对照 · 这几个是我们故意加的</td></tr>' +
    M.controls.map(row).join("") + "</tbody></table>" +
    '<figure><figcaption>结合 × 风险</figcaption>' + M.scatter() +
    '<p class="note">灰带：四分位 11.2000–11.9000；虚线：中位 11.5000；虚框：中位 ±0.6，' + M.scale.within + ' 的实测值落在其中。空心虚线圈 = 不可信，菱形 = 对照。</p></figure></div></main></div>';

  var f = M.focus;
  var molecule = '<div class="' + P + '">' + top("molecule") + '<main class="body mol">' +
    '<div class="head"><div><p class="kicker">← 结果 · 第 1 名</p><h2 style="font-family:var(--font-mono);font-size:var(--fs-2xl)">' + f.id + "</h2></div>" +
    '<span class="t warn" style="font-size:var(--fs-md)">' + WARN + "风险轴不可信 · 距离 " + f.dist + "</span></div>" +
    '<div class="view"><div class="seg2"><span class="on">2D</span><span>3D</span></div><div class="ph">' + (window.STRUCT ? window.STRUCT.depiction() : "") + '</div></div>' +
    '<div class="side">' +
    '<section class="zone calc"><h3>' + OK.replace('class="ic"', 'class="ic" style="color:var(--fg-default)"') + "计算属性 · 准确</h3><dl><div><dt>分子量</dt><dd>" + f.mw + "</dd></div><div><dt>cLogP</dt><dd>" + f.clogp + "</dd></div><div><dt>TPSA</dt><dd>" + f.tpsa + "</dd></div></dl></section>" +
    '<section class="zone pred"><h3>' + WARN + "模型预测 · 估计值</h3><dl><div><dt>结合分数</dt><dd>" + f.bind + "</dd></div><div><dt>风险</dt><dd>" + f.risk + "</dd></div><div><dt>距离</dt><dd>" + f.dist + "</dd></div></dl></section>" +
    '<section class="zone pred"><h3>' + WARN + '12 个风险终点 <span class="demo">校准后概率</span></h3><div class="bars">' +
    M.endpoints.map(function (e, i) { return "<span>" + e + '</span><i style="width:' + M.bars[i] * 100 + '%"></i>'; }).join("") +
    "</div></section></div></main></div>";

  window.DIRECTIONS.push({
    id: "ledger", name: "账簿", blurb: "期刊表格：粗细双线、纯排版，不可信用断续竖条+划线。",
    fonts: [], css: css, pages: { submit: submit, results: results, molecule: molecule },
  });
})();
