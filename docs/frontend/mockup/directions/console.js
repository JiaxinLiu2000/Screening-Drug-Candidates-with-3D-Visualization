window.DIRECTIONS = window.DIRECTIONS || [];
(function () {
  "use strict";
  var M = window.MOCK, P = "dir-console";
  var TRI = '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2 15 14H1z" fill="currentColor"/><path d="M8 6.5v3.5M8 11.3v1" stroke="var(--bg-page)" stroke-width="1.6"/></svg>';
  var ICONS = {
    submit: '<path d="M4 12h16M14 6l6 6-6 6" />',
    results: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    molecule: '<path d="M7 7l5-3 5 3v6l-5 3-5-3zM12 16v4"/>',
  };

  function rail(active) {
    return '<aside class="rail"><span class="logo">◆</span>' + ["submit", "results", "molecule"].map(function (k) {
      var lab = { submit: "投入", results: "结果", molecule: "单体" }[k];
      return '<a class="' + (k === active ? "on" : "") + '" title="' + lab + '"><svg viewBox="0 0 24 24">' + ICONS[k] + "</svg><span>" + lab + "</span></a>";
    }).join("") + '<span class="grow"></span><span class="tgt">' + M.batch.target + '</span></aside>';
  }
  function bar(head, extra) {
    return '<div class="hd"><span class="path">' + head + "</span>" + (extra || "") + "</div>";
  }
  // binding as a heat cell on the fixed reference scale (10.5–12.5)
  function heat(v) { return Math.max(0, Math.min(1, (parseFloat(v) - M.scale.lo) / (M.scale.hi - M.scale.lo))); }

  function tr(r, i) {
    var w = !r.trust;
    return '<tr class="' + (w ? "w" : "") + (r.control ? " c" : "") + '"><td class="rk">' + (r.control ? "C" : i + 1) + '</td><td class="id">' + r.id + "</td>" +
      '<td class="hb" style="--h:' + heat(r.bind) + '"><span>' + r.bind + "</span></td>" +
      '<td class="ax r">' + r.risk + '</td><td class="ax r">' + r.dist + "</td>" +
      '<td class="ax t">' + (w ? '<span class="lo" tabindex="0">' + TRI + 'LOW 不可信<span class="tip">离参考集太远（距离 ' + r.dist + "）。模型察觉不到，别信。</span></span>" : '<span class="hi">■ 可信</span>') + "</td>" +
      '<td class="p">' + r.mw + '</td><td class="p">' + r.clogp + '</td><td class="p">' + r.tpsa + "</td></tr>";
  }

  var css = `
.dir-console{container-type:inline-size;height:820px;overflow:hidden;display:grid;grid-template-columns:72px minmax(0,1fr);background:var(--bg-sunken);color:var(--fg-default);font-family:"Space Grotesk","Noto Sans SC",var(--font-body);font-size:var(--fs-xs)}
.dir-console *{box-sizing:border-box}
.dir-console .mono,.dir-console td,.dir-console .path{font-family:"JetBrains Mono",var(--font-mono)}
.dir-console .ic{width:12px;height:12px;vertical-align:-1px}
.dir-console .rail{background:var(--fg-default);color:var(--bg-page);display:flex;flex-direction:column;align-items:center;padding:var(--space-4) 0;gap:var(--space-2)}
.dir-console .logo{font-size:var(--fs-lg);margin-bottom:var(--space-4);color:var(--accent-soft)}
.dir-console .rail a{width:56px;display:flex;flex-direction:column;align-items:center;gap:2px;padding:var(--space-2) 0;border-radius:var(--radius-sm);font-size:10px;opacity:.6}
.dir-console .rail a.on{opacity:1;background:var(--accent);color:var(--fg-on-accent)}
.dir-console .rail svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8}
.dir-console .grow{flex:1}
.dir-console .tgt{writing-mode:vertical-rl;font-family:"JetBrains Mono",var(--font-mono);letter-spacing:.2em;font-size:var(--fs-xs)}
.dir-console .main{display:grid;grid-template-rows:auto minmax(0,1fr);min-width:0;min-height:0}
.dir-console .hd{display:flex;gap:var(--space-4);align-items:center;padding:var(--space-2) var(--space-4);background:var(--bg-surface);border-bottom:var(--border-w-hair) solid var(--border-strong);min-height:44px}
.dir-console .path{color:var(--fg-muted)}
.dir-console .path b{color:var(--fg-default);font-weight:var(--fw-medium)}
.dir-console .ws{padding:var(--space-3);display:grid;gap:var(--space-3);min-height:0;min-width:0}
.dir-console .pane{background:var(--bg-page);border:var(--border-w-hair) solid var(--border-subtle);border-radius:var(--radius-sm);min-height:0;min-width:0;display:flex;flex-direction:column}
.dir-console .pane>h4{margin:0;padding:var(--space-2) var(--space-3);font-size:10px;letter-spacing:var(--ls-caps);text-transform:uppercase;color:var(--fg-muted);border-bottom:var(--border-w-hair) solid var(--border-subtle);font-weight:var(--fw-medium);display:flex;gap:var(--space-3);align-items:center}
.dir-console .pane>h4 .r{margin-left:auto}
.dir-console .pane .in{padding:var(--space-3);flex:1;min-height:0}
/* submit */
.dir-console .sub{grid-template-columns:minmax(0,1fr) 300px;grid-template-rows:auto minmax(0,1fr)}
.dir-console .filters{grid-column:1/-1;display:flex;gap:var(--space-2);align-items:center}
.dir-console .chip{border:var(--border-w-hair) solid var(--border-strong);border-radius:var(--radius-pill);padding:2px var(--space-3);background:var(--bg-page)}
.dir-console .chip.on{background:var(--fg-default);color:var(--bg-page);border-color:var(--fg-default)}
/* 229 tiles do not fit a fixed page, so the grid scrolls inside its pane and
   the page itself never moves. The alternative -- showing a handful and
   hiding the rest -- is what left the grey placeholder tiles here before. */
/* The pane must be height-bounded or overflow-y has nothing to scroll within
   and the 229 tiles spill past the page instead. */
.dir-console .ws.sub{min-height:0}
.dir-console .ws.sub>.pane{min-height:0;overflow:hidden}
.dir-console .ws.sub>.pane>.in{min-height:0}
.dir-console .pane>.in.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:var(--space-2);align-content:start;overflow-y:auto;overscroll-behavior:contain}
.dir-console .tile{border:var(--border-w-hair) solid var(--border-subtle);border-radius:var(--radius-sm);padding:var(--space-2) var(--space-3);display:grid;grid-template-columns:1fr auto;row-gap:2px;background:var(--bg-surface)}
.dir-console .tile b{font-family:"JetBrains Mono",var(--font-mono);font-size:var(--fs-sm);font-weight:var(--fw-medium)}
.dir-console .tile .n{grid-column:1/-1;color:var(--fg-muted);font-family:"JetBrains Mono",var(--font-mono)}
.dir-console .tile.sel{outline:var(--border-w-thick) solid var(--accent);outline-offset:-1px;background:var(--accent-soft)}
.dir-console .dot{width:9px;height:9px;border-radius:50%;border:1.5px solid var(--fg-default);align-self:center}
.dir-console .dot.full{background:var(--fg-default)}
.dir-console .run{display:flex;flex-direction:column;gap:var(--space-3)}
.dir-console .run dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:var(--space-2) var(--space-4)}
.dir-console .run dt{color:var(--fg-muted)}
.dir-console .run dd{margin:0;font-family:"JetBrains Mono",var(--font-mono);text-align:right}
.dir-console .go{font:inherit;font-size:var(--fs-md);font-weight:var(--fw-semibold);background:var(--accent);color:var(--fg-on-accent);border:0;border-radius:var(--radius-sm);padding:var(--space-3);cursor:pointer;display:flex;justify-content:space-between}
.dir-console kbd{font-family:"JetBrains Mono",var(--font-mono);font-size:10px;border:var(--border-w-hair) solid currentColor;border-radius:3px;padding:0 4px;opacity:.8}
/* results */
.dir-console .res{grid-template-columns:minmax(0,1fr) 320px;grid-template-rows:minmax(0,1fr) auto}
.dir-console .kpis{display:flex;gap:var(--space-3);align-items:stretch;margin-left:auto}
.dir-console .kpi{display:flex;align-items:center;gap:var(--space-3);padding:2px var(--space-3);border:var(--border-w-hair) solid var(--border-subtle);border-radius:var(--radius-sm);background:var(--bg-page)}
.dir-console .kpi.warn{border-color:var(--sem-warn);background:var(--sem-warn-bg);color:var(--sem-warn)}
.dir-console .kpi big{font-family:"JetBrains Mono",var(--font-mono);font-size:var(--fs-lg);color:var(--fg-default)}
.dir-console .meter{display:grid;grid-template-columns:repeat(53,4px);gap:1px;height:14px}
.dir-console .meter i{background:var(--fg-default)}
.dir-console .meter u{background:repeating-linear-gradient(45deg,var(--sem-warn) 0 1.5px,transparent 1.5px 3px)}
.dir-console .tog{display:flex;align-items:center;gap:var(--space-2)}
.dir-console .tog i{width:26px;height:14px;border-radius:var(--radius-pill);background:var(--border-strong);position:relative}
.dir-console .tog i::after{content:"";position:absolute;left:2px;top:2px;width:10px;height:10px;border-radius:50%;background:var(--bg-page)}
.dir-console table{width:100%;border-collapse:separate;border-spacing:0;font-size:11px}
.dir-console th{position:sticky;top:0;background:var(--bg-surface);text-align:right;font-weight:var(--fw-medium);color:var(--fg-muted);padding:var(--space-1) var(--space-2);border-bottom:var(--border-w-hair) solid var(--border-strong);white-space:nowrap;font-size:10px}
.dir-console th.grp{text-align:center;border-bottom:var(--border-w-thick) solid var(--fg-muted);letter-spacing:var(--ls-caps)}
.dir-console th.grp.ra{border-bottom-color:var(--sem-warn);color:var(--sem-warn)}
.dir-console th:nth-child(-n+2){text-align:left}
.dir-console th .s{color:var(--accent)}
.dir-console td{padding:3px var(--space-2);text-align:right;border-bottom:var(--border-w-hair) solid var(--border-subtle);white-space:nowrap}
.dir-console td.rk{color:var(--fg-muted);text-align:left;width:2.5em}
.dir-console td.id{text-align:left}
.dir-console td.hb{background:color-mix(in srgb,var(--chart-1) calc(var(--h) * 55%),transparent);font-weight:var(--fw-medium)}
.dir-console td.p{color:var(--fg-muted)}
.dir-console tr.w td.ax{background:repeating-linear-gradient(45deg,var(--sem-warn-bg) 0 5px,color-mix(in srgb,var(--sem-warn) 14%,var(--sem-warn-bg)) 5px 7px)}
.dir-console tr.w td.ax.r{text-decoration:line-through;text-decoration-color:var(--sem-warn)}
.dir-console tr.w td.r:nth-child(4){box-shadow:inset var(--border-w-flag) 0 0 var(--sem-warn)}
.dir-console .lo{color:var(--sem-warn);font-weight:var(--fw-semibold);position:relative;cursor:help;font-family:"Space Grotesk",var(--font-body)}
.dir-console .hi{color:var(--sem-ok);font-family:"Space Grotesk",var(--font-body)}
.dir-console .tip{display:none;position:absolute;right:0;top:130%;width:24ch;white-space:normal;text-align:left;background:var(--fg-default);color:var(--bg-page);padding:var(--space-2);border-radius:var(--radius-sm);z-index:var(--z-popover);font-weight:400}
.dir-console .lo:hover .tip,.dir-console .lo:focus .tip{display:block}
.dir-console tr.gap td{text-align:center;color:var(--fg-muted);background:var(--bg-sunken);border-bottom:var(--border-w-hair) dashed var(--border-strong)}
.dir-console tr.sec td{text-align:left;color:var(--fg-muted);font-family:"Space Grotesk",var(--font-body);padding-top:var(--space-3)}
.dir-console .scp .in{display:flex;flex-direction:column;gap:var(--space-2)}
.dir-console .sc{width:100%;height:auto}
.dir-console .sc-band{fill:var(--bg-sunken)}
.dir-console .sc-band2{fill:none;stroke:var(--chart-grid)}
.dir-console .sc-grid{stroke:var(--chart-grid);stroke-dasharray:1 3}
.dir-console .sc-axis{stroke:var(--chart-axis)}
.dir-console .sc-med{stroke:var(--chart-3)}
.dir-console .sc-tick,.dir-console .sc-lab{fill:var(--chart-axis);font-size:9px;font-family:"JetBrains Mono",var(--font-mono)}
.dir-console .pt{stroke-width:1.5}
.dir-console .pt.ok{fill:var(--chart-1)}
.dir-console .pt.warn{fill:none;stroke:var(--sem-warn);stroke-dasharray:2 2}
.dir-console .pt-lab{fill:var(--fg-default);font-size:8.5px;font-family:"JetBrains Mono",var(--font-mono)}
.dir-console .legend{display:grid;grid-template-columns:auto 1fr;gap:2px var(--space-2);color:var(--fg-muted);font-size:10px}
.dir-console .legend svg{width:12px;height:12px}
.dir-console .log{grid-column:1/-1;font-family:"JetBrains Mono",var(--font-mono);color:var(--fg-muted);display:flex;gap:var(--space-5);padding:0 var(--space-2)}
.dir-console .log b{color:var(--fg-default);font-weight:400}
/* molecule */
.dir-console .mol{grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);grid-template-rows:minmax(0,1fr) auto}
.dir-console .view .in{display:grid;place-items:center;position:relative;background:radial-gradient(var(--border-subtle) 1px,transparent 1px) 0 0/14px 14px}
.dir-console .ph{text-align:center;color:var(--fg-muted)}
.dir-console .ph svg{width:200px;height:140px}
.dir-console .ph svg *{fill:none;stroke:var(--fg-default);stroke-width:1.5}
.dir-console .segc{display:flex;border:var(--border-w-hair) solid var(--border-strong);border-radius:var(--radius-sm);overflow:hidden}
.dir-console .segc span{padding:0 var(--space-2);font-size:10px}
.dir-console .segc .on{background:var(--fg-default);color:var(--bg-page)}
.dir-console .ep{display:grid;grid-template-columns:auto 1fr;gap:4px var(--space-2);align-items:center;font-family:"JetBrains Mono",var(--font-mono);font-size:10.5px}
.dir-console .ep span{color:var(--fg-muted)}
.dir-console .ep i{height:12px;background:linear-gradient(90deg,var(--chart-2) calc(var(--v) * 100%),var(--bg-sunken) 0);border-radius:2px;opacity:.55}
.dir-console .props{grid-column:1/-1;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:var(--space-3)}
.dir-console .cell{display:grid;grid-template-columns:repeat(3,1fr);gap:var(--space-2);padding:var(--space-3)}
.dir-console .cell div{display:flex;flex-direction:column}
.dir-console .cell small{color:var(--fg-muted);font-size:10px}
.dir-console .cell b{font-family:"JetBrains Mono",var(--font-mono);font-size:var(--fs-lg);font-weight:var(--fw-medium)}
.dir-console .pane.exact{border-color:var(--fg-default);border-width:var(--border-w-thick)}
.dir-console .pane.exact>h4{color:var(--fg-default)}
.dir-console .pane.guess{background:repeating-linear-gradient(45deg,var(--sem-warn-bg) 0 6px,var(--bg-page) 6px 12px);border:var(--border-w-thick) dashed var(--sem-warn)}
.dir-console .pane.guess>h4{color:var(--sem-warn);border-color:var(--sem-warn)}
.dir-console .pane.guess b::before{content:"~";color:var(--sem-warn)}
.dir-console .demo{border:var(--border-w-hair) dashed var(--border-strong);padding:0 4px;text-transform:none;letter-spacing:0}
@container (max-width:1100px){
 .dir-console .res{grid-template-columns:1fr;grid-template-rows:minmax(0,1fr) 230px auto}
 .dir-console .scp .in{flex-direction:row}
 .dir-console .scp .sc{width:auto;height:100%;min-width:0}
 .dir-console .meter{display:none}
}
@container (max-width:900px){
 .dir-console{grid-template-columns:52px minmax(0,1fr)}
 .dir-console .rail a{width:44px}
 .dir-console .rail a span{display:none}
 .dir-console .sub{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr) auto}
 .dir-console .hd{flex-wrap:wrap}
 .dir-console .kpis .tog span{display:none}
 .dir-console td,.dir-console th{padding:3px 4px}
 .dir-console th.p,.dir-console td.p{display:none}
 .dir-console th.grp.pg{display:none}
 .dir-console .mol{grid-template-columns:1fr;grid-template-rows:minmax(0,1fr) auto auto}
 .dir-console .props{grid-template-columns:1fr}
 .dir-console .ep{grid-template-columns:auto 1fr auto 1fr}
}
.dir-console .pt-off{fill:var(--sem-warn);font-size:13px;font-weight:700}
.dir-console .sc-lab.off{fill:var(--sem-warn);font-size:10px;letter-spacing:0}
.dir-console .pt.off{stroke-dasharray:2 1.6}
`;

  var submit = '<div class="' + P + '">' + rail("submit") + '<div class="main">' +
    bar("<b>投入</b> / 选靶点", '<span class="path" style="margin-left:auto">挑一个蛋白。分子我们来抽，都是真实存在的分子。</span>') +
    '<div class="ws sub"><div class="filters"><span class="chip on">全部 ' + M.targetTotal + '</span><span class="chip">● 够抽满 ' + M.targetsFull + '</span><span class="chip">○ 实测少</span><span class="chip">排序：实测条数 ↓</span></div>' +
    '<div class="pane"><h4>靶点 <span class="r">' + M.targetTotal + ' 个 · 中位 ' + M.targetMedian + ' 条</span></h4><div class="in tiles">' +
    M.targets.map(function (t, i) {
      return '<div class="tile' + (t.acc === M.batch.targetAcc ? " sel" : "") + '" title="' + t.acc + " · " + t.title + '"><b>' + t.name + '</b><i class="dot' + (t.full ? " full" : "") + '"></i><span class="n">' + t.n + " 条</span></div>";
    }).join("") +
    '</div></div><div class="pane run"><h4>运行</h4><div class="in run"><dl><dt>靶点</dt><dd>' + M.batch.target + '</dd><dt>实测</dt><dd>' + M.batch.targetN + ' 条 ●</dd><dt>本批</dt><dd>' + M.main.length + " + " + M.controls.length + ' 对照</dd></dl>' +
    '<button class="go"><span>▶ 抽 50 个来跑</span><kbd>↵</kbd></button></div></div></div></div></div>';

  var meter = "";
  for (var k = 0; k < M.batch.total; k++) meter += k < M.batch.trusted ? "<i></i>" : "<u></u>";

  var results = '<div class="' + P + '">' + rail("results") + '<div class="main">' +
    bar("投入 / <b>结果</b> · " + M.batch.target + " · " + M.batch.total + " 行", '<div class="kpis"><div class="kpi warn">' + TRI + "<big>" + M.batch.trusted + "/" + M.batch.total + '</big>可信<div class="meter" title="每格一行">' + meter + '</div></div><label class="kpi tog"><i></i><span>' + M.revealLabel + '</span></label></div>') +
    '<div class="ws res"><div class="pane"><h4>排名 <span>排序：可信度 ↓ · 结合 ↓</span></h4><div class="in" style="padding:0;overflow:hidden">' +
    '<table><thead><tr><th colspan="2"></th><th class="grp">结合轴</th><th colspan="3" class="grp ra">风险轴</th><th colspan="3" class="grp pg">计算属性</th></tr>' +
    '<tr><th>#</th><th>编号</th><th>结合分数 <span class="s">↓</span></th><th>风险</th><th>距离</th><th>可信度 <span class="s">↓</span></th><th class="p">MW</th><th class="p">cLogP</th><th class="p">TPSA</th></tr></thead><tbody>' +
    M.listed(20).rows.map(tr).join("") + '<tr class="gap"><td colspan="9">··· 其余 ' + M.listed(20).rest + " 行按同一规则排在后面 ···</td></tr>" +
    '<tr class="sec"><td colspan="9">对照 · 这几个是我们故意加的</td></tr>' + M.controls.map(tr).join("") +
    '</tbody></table></div></div><div class="pane scp"><h4>结合 × 风险</h4><div class="in">' + M.scatter({ w: 300, h: 230, r: 5 }) +
    '<div class="legend"><svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="4" fill="var(--chart-1)"/></svg>可信<svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="4" fill="none" stroke="var(--sem-warn)" stroke-dasharray="2 2" stroke-width="1.5"/></svg>不可信<svg viewBox="0 0 12 12"><rect x="3" y="3" width="6" height="6" transform="rotate(45 6 6)" fill="var(--fg-muted)"/></svg>对照' +
    "<span></span><span>阴影 = 四分位 11.2000–11.9000；线 = 中位 11.5000；框 = ±0.6，" + M.scale.within + " 实测落在内</span></div></div></div>" +
    '<div class="log"><span>batch <b>' + M.batch.total + '</b></span><span>trusted <b>' + M.batch.trusted + '</b></span><span>controls <b>' + M.controls.length + "</b></span><span>scale <b>" + M.scale.lo.toFixed(1) + "–" + M.scale.hi.toFixed(1) + "</b></span></div></div></div></div>";

  var f = M.focus;
  var molecule = '<div class="' + P + '">' + rail("molecule") + '<div class="main">' +
    bar("结果 / <b>" + f.id + "</b>", '<span class="kpi warn" style="margin-left:auto">' + TRI + "风险轴 LOW 不可信 · 距离 " + f.dist + "</span>") +
    '<div class="ws mol"><div class="pane view"><h4>结构 <span class="segc r"><span class="on">2D</span><span>3D</span></span></h4><div class="in"><div class="ph">' + (window.STRUCT ? window.STRUCT.depiction() : "") + '</div></div></div>' +
    '<div class="pane"><h4>12 终点 <span class="demo r">校准后概率</span></h4><div class="in ep">' +
    M.endpoints.map(function (e, i) { return "<span>" + e + '</span><i style="--v:' + M.bars[i] + '"></i>'; }).join("") + "</div></div>" +
    '<div class="props"><div class="pane exact"><h4>■ 计算属性 · 精确</h4><div class="cell"><div><small>MW</small><b>' + f.mw + "</b></div><div><small>cLogP</small><b>" + f.clogp + "</b></div><div><small>TPSA</small><b>" + f.tpsa + "</b></div></div></div>" +
    '<div class="pane guess"><h4>' + TRI + ' 模型预测 · 估计</h4><div class="cell"><div><small>结合</small><b>' + f.bind + "</b></div><div><small>风险</small><b>" + f.risk + "</b></div><div><small>距离</small><b>" + f.dist + "</b></div></div></div></div></div></div></div>";

  window.DIRECTIONS.push({
    id: "console", name: "控制台", blurb: "仪表工作台：侧轨导航、致密矩阵，不可信格打警示斜纹。",
    fonts: ["https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500&family=Space+Grotesk:wght@400;500;600&display=swap"],
    css: css, pages: { submit: submit, results: results, molecule: molecule },
  });
})();
