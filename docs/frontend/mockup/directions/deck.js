window.DIRECTIONS = window.DIRECTIONS || [];
(function () {
  "use strict";
  var M = window.MOCK, P = "dir-deck";
  var EYE = '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M2.5 13.5l11-11" stroke="currentColor" stroke-width="1.5"/></svg>';

  function dock(active) {
    var it = [["submit", "①", "投入"], ["results", "②", "结果"], ["molecule", "③", "单体"]];
    return '<nav class="dock">' + it.map(function (x) {
      return '<a class="' + (x[0] === active ? "on" : "") + '"><b>' + x[1] + "</b>" + x[2] + "</a>";
    }).join('<span class="arr">›</span>') + '<span class="div"></span><a class="tg">' + M.batch.target + ' ▾</a></nav>';
  }

  function card(r, i) {
    var w = !r.trust;
    return '<article class="mc' + (w ? " w" : "") + '"><header><span class="rank">' + (r.control ? "对照" : "#" + (i + 1)) + '</span><span class="id">' + r.id + "</span></header>" +
      '<div class="bind"><small>结合分数</small><b>' + r.bind + "</b></div>" +
      '<div class="risk">' + (w ? '<span class="stamp" tabindex="0">' + EYE + '不可信<span class="tip">离参考集太远（距离 ' + r.dist + "）。模型察觉不到，别信。</span></span>" : '<span class="okb">● 可信</span>') +
      '<span class="kv"><small>风险</small>' + r.risk + '</span><span class="kv"><small>距离</small>' + r.dist + "</span></div>" +
      '<footer>' + r.mw + " · " + r.clogp + " · " + r.tpsa + "</footer></article>";
  }

  var css = `
.dir-deck{container-type:inline-size;height:820px;overflow:hidden;position:relative;background:var(--bg-sunken);color:var(--fg-default);font-family:"Manrope","Noto Sans SC",var(--font-body);font-size:var(--fs-sm);padding:var(--space-6) var(--space-6) 92px}
.dir-deck{box-sizing:border-box}
.dir-deck *{box-sizing:border-box}
.dir-deck .ic{width:15px;height:15px;vertical-align:-3px}
.dir-deck .fr{font-family:"Fraunces","Noto Serif SC",var(--font-display);font-optical-sizing:auto}
.dir-deck .dock{position:absolute;left:50%;bottom:var(--space-5);transform:translateX(-50%);display:flex;align-items:center;gap:var(--space-2);background:var(--bg-surface);border-radius:var(--radius-pill);box-shadow:var(--shadow-lg);padding:var(--space-2);white-space:nowrap}
.dir-deck .dock a{display:flex;gap:var(--space-2);align-items:center;padding:var(--space-2) var(--space-4);border-radius:var(--radius-pill);color:var(--fg-muted)}
.dir-deck .dock a b{font-weight:400}
.dir-deck .dock a.on{background:var(--fg-default);color:var(--bg-page)}
.dir-deck .dock .arr{color:var(--border-strong)}
.dir-deck .dock .div{width:1px;height:20px;background:var(--border-subtle);margin:0 var(--space-2)}
.dir-deck .dock .tg{color:var(--fg-default);font-weight:var(--fw-semibold)}
.dir-deck .card{background:var(--bg-surface);border-radius:var(--radius-lg);box-shadow:var(--shadow-md);padding:var(--space-5);min-height:0;min-width:0}
.dir-deck h1,.dir-deck h2{font-family:"Fraunces","Noto Serif SC",var(--font-display);font-weight:500;margin:0;letter-spacing:var(--ls-tight);line-height:var(--lh-tight)}
.dir-deck h1{font-size:var(--fs-4xl)}
.dir-deck h2{font-size:var(--fs-xl)}
.dir-deck .muted{color:var(--fg-muted)}
/* submit */
.dir-deck .sub{height:100%;display:grid;grid-template-rows:auto minmax(0,1fr);gap:var(--space-6)}
.dir-deck .sub .hero{display:flex;justify-content:space-between;align-items:flex-end;gap:var(--space-5);padding:var(--space-5) var(--space-3) 0}
.dir-deck .sub .hero p{margin:var(--space-3) 0 0;font-size:var(--fs-md)}
.dir-deck .go{font:inherit;font-size:var(--fs-lg);font-weight:var(--fw-semibold);background:var(--accent);color:var(--fg-on-accent);border:0;border-radius:var(--radius-pill);padding:var(--space-4) var(--space-7);box-shadow:var(--shadow-md);cursor:pointer;white-space:nowrap}
.dir-deck .fan{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--space-5);align-items:stretch}
.dir-deck .tc{display:flex;flex-direction:column;justify-content:space-between;position:relative;transition:transform var(--dur-base) var(--ease-out)}
.dir-deck .tc .nm{font-family:"Fraunces",var(--font-display);font-size:calc(var(--fs-4xl) * 1.1);font-weight:600;line-height:1}
.dir-deck .tc .n{font-size:var(--fs-3xl);font-family:"Fraunces",var(--font-display);font-weight:300}
.dir-deck .tc .n small{font-family:"Manrope",var(--font-body);font-size:var(--fs-sm);color:var(--fg-muted);margin-left:var(--space-1)}
.dir-deck .tc .dot{position:absolute;top:var(--space-5);right:var(--space-5);width:18px;height:18px;border-radius:50%;border:2px solid var(--fg-default)}
.dir-deck .tc .dot.full{background:var(--fg-default)}
.dir-deck .tc.sel{outline:var(--border-w-thick) solid var(--accent);transform:translateY(-8px);box-shadow:var(--shadow-lg)}
.dir-deck .tc.sel::after{content:"已选";position:absolute;bottom:var(--space-5);right:var(--space-5);background:var(--accent);color:var(--fg-on-accent);border-radius:var(--radius-pill);padding:2px var(--space-3);font-size:var(--fs-xs)}
.dir-deck .tc.rest{background:transparent;box-shadow:none;border:2px dashed var(--border-strong);color:var(--fg-muted);justify-content:center;align-items:center;text-align:center}
.dir-deck .tc.rest b{font-family:"Fraunces",var(--font-display);font-size:var(--fs-3xl);font-weight:300;color:var(--fg-default);display:block}
/* results */
.dir-deck .res{height:100%;display:grid;grid-template-columns:300px minmax(0,1fr);gap:var(--space-5)}
.dir-deck .lcol{display:grid;grid-template-rows:auto auto minmax(0,1fr);gap:var(--space-4);min-height:0}
.dir-deck .stat{background:var(--sem-warn-bg);box-shadow:inset 0 0 0 var(--border-w-thick) var(--sem-warn)}
.dir-deck .stat .big{font-family:"Fraunces",var(--font-display);font-size:var(--fs-4xl);font-weight:600;line-height:1}
.dir-deck .stat .big span{font-weight:300;color:var(--fg-muted)}
.dir-deck .stat .lb{color:var(--sem-warn);font-weight:var(--fw-semibold);display:flex;gap:var(--space-2);align-items:center;margin-top:var(--space-2)}
.dir-deck .rev{display:flex;align-items:center;justify-content:space-between;font-weight:var(--fw-semibold);padding:var(--space-4) var(--space-5)}
.dir-deck .rev i{width:44px;height:24px;border-radius:var(--radius-pill);background:var(--bg-sunken);box-shadow:inset 0 0 0 1px var(--border-strong);position:relative}
.dir-deck .rev i::after{content:"";position:absolute;left:3px;top:3px;width:18px;height:18px;border-radius:50%;background:var(--bg-surface);box-shadow:var(--shadow-sm)}
.dir-deck .scc{display:flex;flex-direction:column;gap:var(--space-2)}
.dir-deck .scc .sc{flex:1;min-height:0;width:100%}
.dir-deck .scc p{margin:0;font-size:var(--fs-xs);color:var(--fg-muted);line-height:var(--lh-snug)}
.dir-deck .sc-band{fill:var(--accent-soft);rx:6}
.dir-deck .sc-band2{fill:none}
.dir-deck .sc-grid{stroke:var(--chart-grid)}
.dir-deck .sc-axis{stroke:none}
.dir-deck .sc-med{stroke:var(--accent);stroke-width:1.2}
.dir-deck .sc-tick,.dir-deck .sc-lab{fill:var(--chart-axis);font-size:10px}
.dir-deck .pt.ok{fill:var(--chart-4)}
.dir-deck .pt.warn{fill:none;stroke:var(--sem-warn);stroke-width:2;stroke-dasharray:3 2}
.dir-deck .pt-lab{fill:var(--fg-default);font-size:9px;font-weight:600}
.dir-deck .rcol{display:grid;grid-template-rows:auto minmax(0,1fr) auto auto;gap:var(--space-3);min-height:0}
.dir-deck .rcol .ttl{display:flex;justify-content:space-between;align-items:baseline;padding:0 var(--space-2)}
.dir-deck .cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--space-4);align-content:start}
.dir-deck .cards.ctl{grid-template-columns:repeat(3,minmax(0,1fr))}
.dir-deck .mc{background:var(--bg-surface);border-radius:var(--radius-lg);box-shadow:var(--shadow-sm);display:grid;grid-template-columns:1fr 1fr;grid-template-rows:auto auto auto;overflow:hidden}
.dir-deck .mc header{grid-column:1/-1;display:flex;justify-content:space-between;padding:var(--space-3) var(--space-4) 0;font-size:var(--fs-xs)}
.dir-deck .mc .rank{font-weight:var(--fw-semibold)}
.dir-deck .mc .id{font-family:var(--font-mono);color:var(--fg-muted)}
.dir-deck .mc .bind{padding:var(--space-2) var(--space-4) var(--space-3)}
.dir-deck .mc small{display:block;font-size:10px;color:var(--fg-muted);font-weight:var(--fw-medium)}
.dir-deck .mc .bind b{font-family:"Fraunces",var(--font-display);font-size:var(--fs-2xl);font-weight:500;font-variant-numeric:tabular-nums}
.dir-deck .mc .risk{margin:var(--space-2) var(--space-3) var(--space-3) 0;padding:var(--space-2) var(--space-3);border-radius:var(--radius-md);background:var(--bg-sunken);display:grid;grid-template-columns:1fr 1fr;gap:2px var(--space-2);font-variant-numeric:tabular-nums;position:relative;align-content:start}
.dir-deck .mc .risk .stamp,.dir-deck .mc .risk .okb{grid-column:1/-1;font-size:var(--fs-xs);font-weight:700}
.dir-deck .mc .okb{color:var(--sem-ok)}
.dir-deck .mc.w .risk{background:var(--sem-warn-bg);outline:var(--border-w-thick) dashed var(--sem-warn);outline-offset:-2px}
.dir-deck .mc.w .risk .kv{text-decoration:line-through;text-decoration-color:var(--sem-warn);color:var(--fg-muted)}
.dir-deck .mc.w .risk .kv small{text-decoration:none}
.dir-deck .stamp{color:var(--sem-warn);display:flex;align-items:center;gap:4px;position:relative;cursor:help}
.dir-deck .tip{display:none;position:absolute;left:0;top:130%;width:22ch;background:var(--fg-default);color:var(--bg-page);font-weight:400;padding:var(--space-2) var(--space-3);border-radius:var(--radius-md);z-index:var(--z-popover)}
.dir-deck .stamp:hover .tip,.dir-deck .stamp:focus .tip{display:block}
.dir-deck .mc footer{grid-column:1/-1;font-size:10px;color:var(--fg-muted);padding:var(--space-2) var(--space-4);border-top:var(--border-w-hair) solid var(--border-subtle);font-family:var(--font-mono)}
.dir-deck .mc.more{background:transparent;box-shadow:none;border:2px dashed var(--border-strong);display:grid;place-items:center;color:var(--fg-muted);text-align:center}
.dir-deck .mc.more b{font-family:"Fraunces",var(--font-display);font-size:var(--fs-2xl);font-weight:300;color:var(--fg-default);display:block}
/* molecule */
.dir-deck .mol{height:100%;display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);gap:var(--space-5)}
.dir-deck .mol .ttl{grid-column:1/-1;display:flex;align-items:center;gap:var(--space-4);padding:0 var(--space-2)}
.dir-deck .pill{display:inline-flex;align-items:center;gap:var(--space-2);border-radius:var(--radius-pill);padding:var(--space-1) var(--space-3);font-weight:var(--fw-semibold);font-size:var(--fs-xs)}
.dir-deck .pill.w{background:var(--sem-warn-bg);color:var(--sem-warn);box-shadow:inset 0 0 0 1px var(--sem-warn)}
.dir-deck .view{position:relative;display:grid;place-items:center}
.dir-deck .view .tog{position:absolute;top:var(--space-4);right:var(--space-4);display:flex;background:var(--bg-sunken);border-radius:var(--radius-pill);padding:3px}
.dir-deck .view .tog span{padding:var(--space-1) var(--space-4);border-radius:var(--radius-pill);font-weight:var(--fw-semibold)}
.dir-deck .view .tog .on{background:var(--bg-surface);box-shadow:var(--shadow-sm)}
.dir-deck .ph{text-align:center;color:var(--fg-muted)}
.dir-deck .ph svg{width:260px;height:180px;display:block}
.dir-deck .ph svg *{fill:none;stroke:var(--fg-default);stroke-width:2;stroke-linecap:round}
.dir-deck .stack{display:grid;grid-template-rows:auto minmax(0,1fr);gap:var(--space-4);min-height:0}
.dir-deck .facts{display:grid;grid-template-columns:repeat(3,1fr);gap:var(--space-3)}
.dir-deck .facts h3,.dir-deck .guess h3{grid-column:1/-1;margin:0;font-size:var(--fs-xs);font-weight:700;letter-spacing:var(--ls-caps);text-transform:uppercase;display:flex;gap:var(--space-2);align-items:center}
.dir-deck .facts div small,.dir-deck .guess .kv small{display:block;font-size:var(--fs-xs);color:var(--fg-muted)}
.dir-deck .facts div b{font-family:"Fraunces",var(--font-display);font-size:var(--fs-xl);font-weight:600}
.dir-deck .guess{background:transparent;box-shadow:none;border:var(--border-w-thick) dashed var(--sem-warn);display:grid;grid-template-rows:auto auto minmax(0,1fr);gap:var(--space-3)}
.dir-deck .guess h3{color:var(--sem-warn)}
.dir-deck .guess .kvs{display:grid;grid-template-columns:repeat(3,1fr);gap:var(--space-3)}
.dir-deck .guess .kv b{font-family:"Fraunces",var(--font-display);font-size:var(--fs-xl);font-weight:300;font-style:italic}
.dir-deck .eps{display:grid;grid-template-columns:repeat(2,1fr);gap:var(--space-2) var(--space-4);align-content:start;font-size:var(--fs-xs)}
.dir-deck .eps div{display:grid;grid-template-columns:9em 1fr;align-items:center;gap:var(--space-2)}
.dir-deck .eps span{font-family:var(--font-mono);font-size:10.5px;color:var(--fg-muted)}
.dir-deck .eps i{height:10px;border-radius:var(--radius-pill);background:linear-gradient(90deg,var(--chart-5) calc(var(--v) * 100%),var(--bg-sunken) 0);opacity:.6}
.dir-deck .demo{font-size:10px;font-weight:400;text-transform:none;letter-spacing:0;color:var(--fg-muted);border:1px dashed var(--border-strong);border-radius:var(--radius-pill);padding:0 6px}
@container (max-width:1100px){
 .dir-deck{padding:var(--space-5) var(--space-5) 88px}
 .dir-deck .res{grid-template-columns:240px minmax(0,1fr)}
 .dir-deck .cards,.dir-deck .cards.ctl{grid-template-columns:repeat(2,minmax(0,1fr))}
 .dir-deck .cards .mc footer{display:none}
 .dir-deck .fan{grid-template-columns:repeat(2,minmax(0,1fr))}
 .dir-deck .mc .bind b{font-size:var(--fs-xl)}
 .dir-deck .mc .risk{padding:var(--space-1) var(--space-2)}
 .dir-deck .mc header{padding-top:var(--space-2)}
 .dir-deck .eps{grid-template-columns:1fr}
 .dir-deck .stat .big{font-size:var(--fs-3xl)}
}
@container (max-width:900px){
 .dir-deck{padding:var(--space-4) var(--space-4) 80px}
 .dir-deck h1{font-size:var(--fs-2xl)}
 .dir-deck .sub .hero{flex-direction:column;align-items:flex-start}
 .dir-deck .tc .nm{font-size:var(--fs-3xl)}
 .dir-deck .res{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr)}
 .dir-deck .lcol{grid-template-columns:1fr auto;grid-template-rows:auto}
 .dir-deck .lcol .scc{display:none}
 .dir-deck .stat{display:flex;align-items:center;gap:var(--space-4);padding:var(--space-3) var(--space-4)}
 .dir-deck .stat .lb{margin:0}
 .dir-deck .cards,.dir-deck .cards.ctl{grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--space-2)}
 .dir-deck .mc{grid-template-columns:1fr}
 .dir-deck .mc .risk{margin:0 var(--space-2) var(--space-2)}
 .dir-deck .mc .bind{padding:var(--space-1) var(--space-3)}
 .dir-deck .mol{grid-template-columns:1fr;grid-template-rows:auto 150px minmax(0,1fr);gap:var(--space-3)}
 .dir-deck .stack{gap:var(--space-3)}
 .dir-deck .card{padding:var(--space-3) var(--space-4)}
 .dir-deck .guess{gap:var(--space-2)}
 .dir-deck .eps{grid-template-columns:1fr 1fr;gap:3px var(--space-3)}
 .dir-deck .eps div{grid-template-columns:8.5em 1fr}
 .dir-deck .ph svg{width:160px;height:110px}
 .dir-deck .dock a{padding:var(--space-2) var(--space-3)}
}
.dir-deck .pt-off{fill:var(--sem-warn);font-size:13px;font-weight:700}
.dir-deck .sc-lab.off{fill:var(--sem-warn);font-size:10px;letter-spacing:0}
.dir-deck .pt.off{stroke-dasharray:2 1.6}
`;

  var submit = '<div class="' + P + '"><div class="sub"><div class="hero"><div><h1>挑一个蛋白</h1><p class="muted">分子我们来抽，都是真实存在的分子。</p></div>' +
    '<button class="go">抽 50 个来跑 →</button></div><div class="fan">' +
    M.listedTargets(7).rows.map(function (t, i) {
      return '<div class="card tc' + (t.acc === M.batch.targetAcc ? " sel" : "") + '"><i class="dot' + (t.full ? " full" : "") + '"></i><span class="nm">' + t.name + '</span><span class="n">' + t.n + "<small>条实测</small></span></div>";
    }).join("") + '<div class="card tc rest t-rest"><div><b>+' + M.listedTargets(7).rest + "</b>翻看其余靶点<br>● 够抽满　○ 实测少</div></div></div></div>" + dock("submit") + "</div>";

  var results = '<div class="' + P + '"><div class="res"><div class="lcol">' +
    '<div class="card stat"><div class="big">' + M.batch.trusted + "<span> / " + M.batch.total + '</span></div><div class="lb">' + EYE + "可信，其余遮住别看</div></div>" +
    '<label class="card rev">' + M.revealLabel + ' <i></i></label>' +
    '<div class="card scc"><h2>结合 × 风险</h2>' + M.scatter({ w: 300, h: 300, r: 6 }) + "<p>蓝带：四分位 11.2000–11.9000；线：中位 11.5000（" + M.scale.within + " 实测在 ±0.6 内）。虚线圈 = 不可信。</p></div></div>" +
    '<div class="rcol"><div class="ttl"><h2>按结合分数排</h2><span class="muted">不可信的沉底 · ' + M.batch.target + '</span></div>' +
    '<div class="cards">' + M.listed(8).rows.map(card).join("") + '<div class="mc more"><div><b>+' + M.listed(8).rest + "</b>同样排好了</div></div></div>" +
    '<div class="ttl"><h2>对照</h2><span class="muted">这几个是我们故意加的</span></div><div class="cards ctl">' + M.controls.map(card).join("") + "</div></div></div>" + dock("results") + "</div>";

  var f = M.focus;
  var molecule = '<div class="' + P + '"><div class="mol"><div class="ttl"><h1 style="font-family:var(--font-mono);font-size:var(--fs-2xl)">' + f.id + '</h1><span class="pill w">' + EYE + "风险轴不可信 · 距离 " + f.dist + '</span><span class="muted" style="margin-left:auto">← 回结果</span></div>' +
    '<div class="card view"><div class="tog"><span class="on">2D</span><span>3D</span></div><div class="ph">' + (window.STRUCT ? window.STRUCT.depiction() : "") + '</div></div>' +
    '<div class="stack"><div class="card facts"><h3>✓ 量得准的 · 计算属性</h3><div><small>分子量</small><b>' + f.mw + "</b></div><div><small>cLogP</small><b>" + f.clogp + "</b></div><div><small>TPSA</small><b>" + f.tpsa + "</b></div></div>" +
    '<div class="card guess"><h3>' + EYE + ' 猜的 · 模型预测</h3><div class="kvs"><div class="kv"><small>结合分数</small><b>' + f.bind + '</b></div><div class="kv"><small>风险</small><b>' + f.risk + '</b></div><div class="kv"><small>距离</small><b>' + f.dist + "</b></div></div>" +
    '<div class="eps">' + M.endpoints.map(function (e, i) { return "<div><span>" + e + '</span><i style="--v:' + M.bars[i] + '"></i></div>'; }).join("") +
    '<span class="demo" style="grid-column:1/-1;justify-self:start">12 个终点 · 校准后概率</span></div></div></div></div>' + dock("molecule") + "</div>";

  window.DIRECTIONS.push({
    id: "deck", name: "牌桌", blurb: "一行一张牌，底部悬浮坞导航；不可信的那半张牌被虚线框住。",
    fonts: ["https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,300;9..144,500;9..144,600&family=Manrope:wght@400;500;600;700&display=swap"],
    css: css, pages: { submit: submit, results: results, molecule: molecule },
  });
})();
