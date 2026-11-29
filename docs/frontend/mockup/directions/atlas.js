window.DIRECTIONS = window.DIRECTIONS || [];
(function () {
  "use strict";
  var M = window.MOCK, P = "dir-atlas";
  var RING = '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5" fill="var(--sem-warn-bg)" stroke="var(--sem-warn)" stroke-width="1.6" stroke-dasharray="2.5 1.8"/></svg>';
  var DOT = '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5" fill="var(--chart-1)"/></svg>';
  var DIA = '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><rect x="4.5" y="4.5" width="7" height="7" transform="rotate(45 8 8)" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';

  function nav(active) {
    var it = [["submit", "投入"], ["results", "结果"], ["molecule", "单体"]];
    return '<nav class="nav fl"><span class="logo">◎</span>' + it.map(function (x) {
      return '<a class="' + (x[0] === active ? "on" : "") + '">' + x[1] + "</a>";
    }).join("") + '<span class="tg">' + M.batch.target + '</span></nav>';
  }

  function li(r) {
    var w = !r.trust;
    return '<tr class="' + (w ? "w" : "") + '"><td class="mk">' + (w ? RING : DOT) + '</td><td class="id">' + r.id + (r.control ? " " + DIA : "") + "</td>" +
      '<td class="b">' + r.bind + '</td><td class="rz">' + r.risk + '</td><td class="rz">' + r.dist + "</td>" +
      '<td class="tz">' + (w ? '<span class="lw" tabindex="0">不可信<span class="tip">离参考集太远（距离 ' + r.dist + "）。模型察觉不到，别信。</span></span>" : '<span class="ok">可信</span>') + "</td>" +
      // Measured value and signed error, hidden until the reader asks. The
      // point of hiding them is that you read the prediction first and judge
      // it, then see how far off it was -- the same order as a real experiment.
      '<td class="ms">' + (r.measured == null ? "—" : r.measured) + '</td>' +
      '<td class="ms">' + (r.measured == null ? "—"
        : (parseFloat(r.bind) - parseFloat(r.measured) >= 0 ? "+" : "") +
          (parseFloat(r.bind) - parseFloat(r.measured)).toFixed(4)) + "</td></tr>";
  }

  var css = `
.dir-atlas{container-type:inline-size;height:820px;overflow:hidden;position:relative;background:var(--bg-page);color:var(--fg-default);font-family:"Work Sans","Noto Sans SC",var(--font-body);font-size:var(--fs-sm);background-image:linear-gradient(var(--chart-grid) 1px,transparent 1px),linear-gradient(90deg,var(--chart-grid) 1px,transparent 1px);background-size:48px 48px;background-position:-1px -1px}
.dir-atlas *{box-sizing:border-box}
.dir-atlas .ic{width:14px;height:14px;vertical-align:-2px}
.dir-atlas .fl{position:absolute;background:color-mix(in srgb,var(--bg-surface) 92%,transparent);backdrop-filter:blur(6px);border:var(--border-w-hair) solid var(--border-subtle);border-radius:var(--radius-md);box-shadow:var(--shadow-lg)}
.dir-atlas .nav{top:var(--space-5);left:var(--space-5);display:flex;align-items:center;gap:var(--space-1);padding:var(--space-1);border-radius:var(--radius-pill);z-index:2}
.dir-atlas .nav .logo{padding:0 var(--space-3);color:var(--accent);font-size:var(--fs-lg)}
.dir-atlas .nav a{padding:var(--space-2) var(--space-4);border-radius:var(--radius-pill);color:var(--fg-muted)}
.dir-atlas .nav a.on{background:var(--accent-soft);color:var(--accent);font-weight:var(--fw-semibold)}
.dir-atlas .nav .tg{margin-left:var(--space-3);padding:var(--space-2) var(--space-4);border-left:var(--border-w-hair) solid var(--border-subtle);font-family:"Spectral",var(--font-display);font-style:italic;font-size:var(--fs-md)}
.dir-atlas .sp{font-family:"Spectral","Noto Serif SC",var(--font-display)}
.dir-atlas h1,.dir-atlas h2{font-family:"Spectral","Noto Serif SC",var(--font-display);font-weight:300;margin:0;line-height:var(--lh-tight);letter-spacing:var(--ls-tight)}
.dir-atlas h1{font-size:var(--fs-4xl)}
.dir-atlas h2{font-size:var(--fs-xl);font-weight:400}
.dir-atlas .lbl{font-size:10px;letter-spacing:var(--ls-caps);text-transform:uppercase;color:var(--fg-muted);font-weight:var(--fw-medium)}
/* submit */
.dir-atlas .center{left:50%;top:50%;transform:translate(-50%,-46%);width:min(560px,calc(100% - 48px));padding:var(--space-7)}
.dir-atlas .center p{color:var(--fg-muted);margin:var(--space-3) 0 var(--space-5)}
.dir-atlas .tl{list-style:none;margin:0 0 var(--space-3);padding:0;border-top:var(--border-w-hair) solid var(--border-subtle)}
.dir-atlas .tl li{display:grid;grid-template-columns:1fr auto 20px;gap:var(--space-4);align-items:center;padding:var(--space-3) var(--space-3);border-bottom:var(--border-w-hair) solid var(--border-subtle)}
.dir-atlas .tl li b{font-family:"Spectral",var(--font-display);font-size:var(--fs-xl);font-weight:500}
.dir-atlas .tl li span{font-variant-numeric:tabular-nums;color:var(--fg-muted)}
.dir-atlas .tl li.sel{background:var(--accent-soft);border-radius:var(--radius-sm)}
.dir-atlas .tl li.sel b{color:var(--accent)}
.dir-atlas .dot{width:12px;height:12px;border-radius:50%;border:1.5px solid var(--fg-default);justify-self:end}
.dir-atlas .dot.full{background:var(--fg-default)}
.dir-atlas .more{font-size:var(--fs-xs);color:var(--fg-muted);display:flex;justify-content:space-between}
.dir-atlas .go{margin-top:var(--space-5);width:100%;font:inherit;font-size:var(--fs-md);font-weight:var(--fw-semibold);background:var(--accent);color:var(--fg-on-accent);border:0;border-radius:var(--radius-pill);padding:var(--space-4);cursor:pointer}
.dir-atlas .orbit{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none}
.dir-atlas .orbit i{position:absolute;border:var(--border-w-hair) dashed var(--border-strong);border-radius:50%}
/* results */
.dir-atlas .stage{position:absolute;top:80px;bottom:56px;left:40%;right:var(--space-5)}
.dir-atlas .stage .sc{width:100%;height:100%}
.dir-atlas .sc-band{fill:var(--accent-soft);opacity:.7}
.dir-atlas .sc-band2{fill:none;stroke:var(--accent);stroke-dasharray:1 4;opacity:.6}
.dir-atlas .sc-grid{stroke:none}
.dir-atlas .sc-axis{stroke:var(--chart-axis)}
.dir-atlas .sc-med{stroke:var(--accent)}
.dir-atlas .sc-tick,.dir-atlas .sc-lab{fill:var(--chart-axis);font-size:11px}
.dir-atlas .pt.ok{fill:var(--chart-1);r:8}
.dir-atlas .pt.warn{fill:var(--sem-warn-bg);stroke:var(--sem-warn);stroke-width:2;stroke-dasharray:4 3;r:11}
.dir-atlas .pt.ctl.ok{fill:var(--chart-1)}
.dir-atlas .pt-lab{fill:var(--fg-default);font-size:11px;font-family:"Spectral",var(--font-display);font-style:italic}
.dir-atlas .panel{top:84px;left:var(--space-5);width:calc(40% - var(--space-7));bottom:var(--space-5);padding:var(--space-5);display:flex;flex-direction:column;gap:var(--space-3)}
.dir-atlas .statc{top:var(--space-5);right:var(--space-5);display:flex;align-items:center;gap:var(--space-4);padding:var(--space-2) var(--space-5);border-color:var(--sem-warn);background:var(--sem-warn-bg)}
.dir-atlas .statc .big{font-family:"Spectral",var(--font-display);font-size:var(--fs-2xl);font-weight:500}
.dir-atlas .statc .big span{color:var(--fg-muted);font-weight:300}
.dir-atlas .statc .w{color:var(--sem-warn);font-weight:var(--fw-semibold);display:flex;align-items:center;gap:var(--space-2)}
.dir-atlas .rev{top:var(--space-5);right:280px;display:flex;align-items:center;gap:var(--space-3);padding:var(--space-3) var(--space-4);border-radius:var(--radius-pill)}
.dir-atlas .rev i{width:30px;height:16px;border-radius:var(--radius-pill);border:var(--border-w-hair) solid var(--border-strong);position:relative}
.dir-atlas .rev i::after{content:"";position:absolute;left:2px;top:2px;width:10px;height:10px;border-radius:50%;background:var(--fg-muted)}
.dir-atlas .key{bottom:var(--space-4);right:var(--space-5);padding:var(--space-2) var(--space-4);display:flex;gap:var(--space-4);font-size:var(--fs-xs);color:var(--fg-muted);align-items:center;max-width:58%}
.dir-atlas table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
.dir-atlas th{font-weight:var(--fw-medium);font-size:10px;text-transform:uppercase;letter-spacing:var(--ls-caps);color:var(--fg-muted);text-align:right;padding:var(--space-1) var(--space-2);white-space:nowrap}
.dir-atlas th.l,.dir-atlas td.id{text-align:left}
.dir-atlas th.rax{color:var(--sem-warn)}
.dir-atlas th .s{color:var(--accent)}
.dir-atlas td{padding:var(--space-2);text-align:right;white-space:nowrap}
.dir-atlas td.mk{width:20px;padding-right:0}
.dir-atlas td.id{font-size:var(--fs-xs);font-family:var(--font-mono)}
.dir-atlas td.b{font-family:"Spectral",var(--font-display);font-size:var(--fs-lg)}
.dir-atlas tr+tr td{border-top:var(--border-w-hair) solid var(--border-subtle)}
.dir-atlas tr.w td.rz,.dir-atlas tr.w td.tz{background:var(--sem-warn-bg)}
.dir-atlas tr.w td.rz{color:var(--fg-muted);text-decoration:line-through;text-decoration-color:var(--sem-warn)}
.dir-atlas tr.w td.rz:first-of-type,.dir-atlas tr.w td:nth-child(4){border-left:var(--border-w-flag) dashed var(--sem-warn)}
.dir-atlas .lw{color:var(--sem-warn);font-weight:var(--fw-semibold);position:relative;cursor:help}
.dir-atlas .ok{color:var(--sem-ok)}
.dir-atlas .tip{display:none;position:absolute;right:0;top:140%;width:24ch;white-space:normal;text-align:left;background:var(--bg-surface);color:var(--fg-default);font-weight:400;border:var(--border-w-hair) solid var(--sem-warn);border-radius:var(--radius-sm);padding:var(--space-2) var(--space-3);box-shadow:var(--shadow-md);z-index:var(--z-popover)}
.dir-atlas .lw:hover .tip,.dir-atlas .lw:focus .tip{display:block}
.dir-atlas .el{text-align:center;color:var(--fg-muted);font-size:var(--fs-xs);font-style:italic;font-family:"Spectral",var(--font-display)}
.dir-atlas .sub2{display:flex;justify-content:space-between;align-items:baseline;margin-top:var(--space-2)}
/* molecule — two panels, because the question has two halves:
   left "what it is" (the backend's 2D depiction), right "why" (real 3D). */
.dir-atlas .mt{top:84px;left:var(--space-5);padding:var(--space-3) var(--space-5);display:flex;align-items:center;gap:var(--space-4);z-index:3}
.dir-atlas .mt h1{margin:0}
.dir-atlas .mt .w{color:var(--sem-warn);font-weight:var(--fw-semibold);display:flex;align-items:center;gap:var(--space-2);padding-left:var(--space-4);border-left:var(--border-w-hair) solid var(--border-subtle)}
.dir-atlas .flat2d{position:absolute;left:var(--space-5);top:148px;bottom:var(--space-5);width:34%;padding:var(--space-4) var(--space-5);display:flex;flex-direction:column;gap:var(--space-3)}
.dir-atlas .why{position:absolute;right:var(--space-5);top:84px;bottom:var(--space-5);left:calc(34% + var(--space-7));padding:var(--space-4) var(--space-5);display:flex;flex-direction:column;gap:var(--space-3)}
/* The 2D panel gets a solid border and the prediction strip a dashed warn one:
   computed and predicted must never read alike. */
.dir-atlas .flat2d{border:var(--border-w-thick) solid var(--fg-default);background:var(--bg-surface)}
.dir-atlas .d2wrap{flex:1;min-height:0;display:grid;place-items:center}
.dir-atlas .st-2d{width:100%;height:100%;max-height:300px}
/* RDKit's inline colours are rewritten in structure.js, not here: an inline
   style beats a stylesheet, so the rules that used to sit at this spot were
   dead. currentColor is what the rewritten skeleton resolves against. */
.dir-atlas .d2wrap{color:var(--fg-default)}
.dir-atlas .mini{display:grid;grid-template-columns:repeat(3,1fr);gap:var(--space-3);margin:0;padding-top:var(--space-3);border-top:var(--border-w-hair) solid var(--border-subtle)}
.dir-atlas dt{font-size:var(--fs-xs);color:var(--fg-muted)}
.dir-atlas dd{margin:0;font-family:"Spectral",var(--font-display);font-size:var(--fs-lg);font-weight:500}
.dir-atlas .foot{margin:0;color:var(--fg-muted);font-size:var(--fs-xs);font-style:italic}
.dir-atlas .seg{display:flex;gap:2px;padding:3px;border:var(--border-w-hair) solid var(--border-subtle);border-radius:var(--radius-pill)}
.dir-atlas .seg span{padding:2px var(--space-4);border-radius:var(--radius-pill);font-size:var(--fs-xs);color:var(--fg-muted);cursor:pointer}
.dir-atlas .seg .on{background:var(--fg-default);color:var(--bg-page)}
.dir-atlas .scene{flex:1;min-height:0;display:flex;flex-direction:column;gap:var(--space-2)}
.dir-atlas .scene[hidden]{display:none}
.dir-atlas .s3d{flex:1;min-height:0;display:grid;place-items:center}
.dir-atlas .st{width:100%;height:100%}
.dir-atlas .st-wall{stroke:var(--fg-muted);stroke-width:1;fill:none}
.dir-atlas .st-bond{stroke:var(--fg-default);stroke-linecap:round;fill:none}
.dir-atlas .st-atom.c,.dir-atlas .st-hot.c{fill:var(--fg-default)}
.dir-atlas .st-pick{fill:none;stroke:var(--chart-2);stroke-width:1.2;stroke-dasharray:3 2.4}
.dir-atlas .st-pick-l{fill:var(--chart-2);font-size:10px;font-family:var(--font-mono);font-weight:600;letter-spacing:0;paint-order:stroke;stroke:var(--bg-surface);stroke-width:2.5px;stroke-linejoin:round}
/* A halo in the page colour, so a residue label stays readable where it sits
   over the wireframe rather than adding another line to it. */
.dir-atlas .st-res{fill:var(--fg-muted);font-size:9px;font-family:var(--font-mono);letter-spacing:0;paint-order:stroke;stroke:var(--bg-surface);stroke-width:2.5px;stroke-linejoin:round}
.dir-atlas .st-missing{color:var(--sem-danger);font-family:var(--font-mono);font-size:var(--fs-xs)}
.dir-atlas .cap{margin:0;color:var(--fg-default);font-family:"Spectral",var(--font-display);font-size:var(--fs-md);line-height:var(--lh-snug)}
.dir-atlas .warncap{margin:0;color:var(--sem-warn);font-size:var(--fs-xs);display:flex;align-items:center;gap:var(--space-2);padding:var(--space-2) var(--space-3);background:color-mix(in srgb,var(--sem-warn-bg) 70%,transparent);border-left:var(--border-w-flag) solid var(--sem-warn);border-radius:0 var(--radius-sm) var(--radius-sm) 0}
.dir-atlas .bars{display:grid;grid-template-columns:auto 1fr auto 1fr;gap:4px var(--space-3);align-items:center;font-size:10px;font-family:var(--font-mono)}
.dir-atlas .bars span{color:var(--fg-muted)}
.dir-atlas .bars i{height:7px;border-radius:var(--radius-pill);background:linear-gradient(90deg,var(--chart-2) calc(var(--v) * 100%),color-mix(in srgb,var(--fg-muted) 15%,transparent) 0);opacity:.6}
.dir-atlas .demo{font-size:10px;border:1px dashed var(--border-strong);border-radius:var(--radius-pill);padding:0 6px;color:var(--fg-muted);text-transform:none;letter-spacing:0}
@container (max-width:1100px){
 .dir-atlas .stage{left:46%}
 .dir-atlas .panel{width:calc(46% - var(--space-7));padding:var(--space-4)}
 .dir-atlas td,.dir-atlas th{padding:var(--space-1) 4px}
 .dir-atlas td.b{font-size:var(--fs-md)}
 .dir-atlas .rev{right:auto;left:420px}
 .dir-atlas .rev span{display:none}
 .dir-atlas .key{display:none}
 .dir-atlas .flat2d{width:38%}
 .dir-atlas .why{left:calc(38% + var(--space-7))}
 .dir-atlas .st-2d{max-height:240px}
}
@container (max-width:900px){
 .dir-atlas h1{font-size:var(--fs-3xl)}
 .dir-atlas .nav a{padding:var(--space-2) var(--space-3)}
 .dir-atlas .stage{left:var(--space-5);right:var(--space-5);top:76px;bottom:auto;height:300px}
 .dir-atlas .panel{top:384px;width:auto;right:var(--space-5);bottom:var(--space-4)}
 .dir-atlas .statc{top:var(--space-5);padding:var(--space-1) var(--space-3)}
 .dir-atlas .statc .big{font-size:var(--fs-xl)}
 .dir-atlas .rev{top:auto;bottom:auto;left:auto;right:var(--space-5);top:70px;padding:var(--space-2) var(--space-3)}
 /* Narrow: stack "what it is" above "why" instead of side by side. The
    molecule page is the one place where the two must both stay on screen, so
    neither collapses to a link.

    Both panels keep absolute positioning and are given explicit top/bottom
    edges, rather than being laid out in flow. Two earlier attempts failed:
    fixed pixel heights overshot the 820px frame by 11px once padding was
    counted, and a flex column never applied at all, because an @container
    query styles the container's descendants and not the container element
    itself -- the rule .dir-atlas:has(.why){display:flex} inside this block
    was dead code. With fixed edges the inner flex chain (.why > .scene >
    .s3d, each
    min-height:0) shrinks the structure to fit instead of pushing the panel
    past the frame. */
 .dir-atlas .flat2d{top:76px;bottom:auto;left:var(--space-5);right:var(--space-5);width:auto;height:212px;padding:var(--space-3) var(--space-4)}
 .dir-atlas .st-2d{max-height:140px}
 .dir-atlas .mini{grid-template-columns:repeat(3,1fr);padding-top:var(--space-2)}
 .dir-atlas .flat2d .foot{display:none}
 .dir-atlas .why{top:300px;bottom:var(--space-5);left:var(--space-5);right:var(--space-5);padding:var(--space-3) var(--space-4)}
 .dir-atlas .st{max-height:none}
 .dir-atlas .mt{top:var(--space-5);left:auto;right:var(--space-5);padding:var(--space-2) var(--space-4);gap:var(--space-3)}
 .dir-atlas .mt .lbl{display:none}
}
.dir-atlas .pt-off{fill:var(--sem-warn);font-size:13px;font-weight:700}
.dir-atlas .sc-lab.off{fill:var(--sem-warn);font-size:10px;letter-spacing:0}
.dir-atlas .pt.off{stroke-dasharray:2 1.6}
.dir-atlas .ms{display:none;text-align:right;font-variant-numeric:tabular-nums}
.dir-atlas.reveal .ms{display:table-cell}
.dir-atlas .rev{cursor:pointer}
.dir-atlas .rev i{transition:background var(--dur-fast) var(--ease-out)}
.dir-atlas.reveal .rev i{background:var(--accent)}
`;

  var rings = "";
  [220, 380, 560, 760, 980].forEach(function (d) { rings += '<i style="width:' + d + "px;height:" + d + 'px"></i>'; });

  var submit = '<div class="' + P + '"><div class="orbit">' + rings + "</div>" + nav("submit") +
    '<div class="fl center"><span class="lbl">' + M.targetTotal + ' 个蛋白</span><h1>挑一个蛋白</h1><p>分子我们来抽，都是真实存在的分子。</p><ul class="tl">' +
    M.listedTargets(9).rows.map(function (t, i) {
      return '<li class="' + (t.acc === M.batch.targetAcc ? "sel" : "") + '"><b>' + t.name + "</b><span>" + t.n + ' 条实测</span><i class="dot' + (t.full ? " full" : "") + '"></i></li>';
    }).join("") + '</ul><div class="more t-rest"><span>⋯ 还有 ' + M.listedTargets(9).rest + " 个</span><span>● 够抽满 · ○ 实测少</span></div>" +
    '<button class="go">抽 50 个来跑</button></div></div>';

  var results = '<div class="' + P + '"><div class="stage">' + M.scatter({ w: 640, h: 520 }) + "</div>" + nav("results") +
    '<div class="fl statc"><span class="big">' + M.batch.trusted + "<span> / " + M.batch.total + '</span></span><span class="w">' + RING + "可信</span></div>" +
    '<label class="fl rev"><i></i><span>' + M.revealLabel + '</span></label>' +
    '<div class="fl panel"><div class="sub2"><h2>名次</h2><span class="lbl">可信度 ↓ · 结合 ↓</span></div>' +
    '<table><thead><tr><th></th><th class="l">编号</th><th>结合 <span class="s">↓</span></th><th class="rax">风险</th><th class="rax">距离</th><th class="rax">可信度</th><th class="ms">实测</th><th class="ms">误差</th></tr></thead><tbody>' +
    M.listed(14).rows.map(li).join("") + '</tbody></table><div class="el">其余 ' + M.listed(14).rest + " 行按同一规则排在后面</div>" +
    '<div class="sub2"><h2>对照</h2><span class="lbl">我们故意加的</span></div><table><tbody>' + M.controls.map(li).join("") + "</tbody></table></div>" +
    '<div class="fl key">' + DOT + "可信 " + RING + "不可信 " + DIA + "对照 · 色带 四分位 11.2000–11.9000 · 竖线 中位 11.5000 · 虚框 ±0.6（" + M.scale.within + "）</div></div>";

  /* ---- molecule: the "why" page ---------------------------------
     Two panels side by side, because the question has two halves and the
     user asked to see them at once:
       left   what the molecule IS      - the backend's own 2D depiction
       right  why it binds / why flagged - real 3D coordinates
     Both are drawn from `geometry.js`, which carries the EGFR pocket and its
     co-crystallised ligand straight out of data/raw/1M17.pdb, an ETKDG
     conformer of the queried molecule, and the backend's per-atom
     attribution. Nothing on this page is sketched. */
  var f = M.focus;
  var G = window.GEOM || null;
  var ST = window.STRUCT || null;

  function tri(label, note) {
    return '<span class="lbl">' + label + (note ? ' <span class="demo">' + note + "</span>" : "") + "</span>";
  }

  var pocketCaption = G
    ? G.pocket.residues.length + " 个残基围成口袋 · 晶体结构 " + G.pocket.pdb_id
    : "";
  var topAtoms = ST ? ST.topAtoms(3) : [];

  // The geometry is generated for one row by a Python constant, and the page
  // names that row with a JavaScript one. Those two drifted apart once
  // already: the figures showed a different molecule from the numbers beside
  // them. They now check each other instead of relying on a comment.
  var mismatch = (G && G.query.row_label && G.query.row_label !== f.id)
    ? G.query.row_label + " ≠ " + f.id : null;

  var molecule = '<div class="' + P + '">' + nav("molecule") +
    '<div class="fl mt"><span class="lbl">← 名次第 1</span>' +
    '<h1 style="font-family:var(--font-mono);font-size:var(--fs-xl)">' + f.id + "</h1>" +
    '<span class="w">' + RING + "风险轴不可信 · 距离 " + f.dist + "</span></div>" +

    // left: what it is
    (mismatch ? '<p class="st-missing">结构与数字不是同一个分子：' + mismatch +
      "。重跑 make_geometry.py。</p>" : "") +
    '<section class="fl flat2d"><div class="sub2"><h2>它长什么样</h2>' +
    tri("2D 结构 · 后端渲染") + "</div>" +
    '<div class="d2wrap">' + (ST ? ST.depiction() : "") + "</div>" +
    '<dl class="mini"><div><dt>分子量</dt><dd>' + f.mw + "</dd></div>" +
    "<div><dt>cLogP</dt><dd>" + f.clogp + "</dd></div>" +
    "<div><dt>TPSA</dt><dd>" + f.tpsa + "</dd></div></dl>" +
    '<p class="foot">这三个是算出来的，不是猜的。</p></section>' +

    // right: why
    '<section class="fl why"><div class="sub2"><h2>为什么</h2>' +
    '<div class="seg"><span class="on">能结合</span><span>有害</span></div></div>' +

    '<div class="scene" data-scene="bind"><div class="s3d">' +
    (ST ? ST.pocket({ w: 600, h: 360 }) : "") + "</div>" +
    '<p class="cap">蛋白上有一个正好容得下它的凹槽。' + pocketCaption + "。</p>" +
    '<p class="warncap">' + RING + "图中分子是晶体里真实结合的那一个。" +
    f.id + " 的姿势没有算过，只能比形状。</p></div>" +

    '<div class="scene" data-scene="tox" hidden><div class="s3d">' +
    (ST ? ST.attribution({ w: 760, h: 360 }) : "") + "</div>" +
    '<p class="cap">颜色越深，模型越依赖这个原子做判断。' +
    (topAtoms.length ? "最重的是第 " + topAtoms.map(function (a) {
      return a.i + 1 + " 号（" + a.element + "）";
    }).join("、") : "") + "。</p>" +
    '<p class="warncap">' + RING + "依赖哪个原子，和它真的有害，是两回事。</p></div>" +

    // Real per-endpoint probabilities out of the fixture, not placeholder
    // lengths. PRODUCT.md forbids inventing numbers to fill a layout, and
    // labelling an invented bar "示意" does not exempt it from that when the
    // measured values are sitting one file away.
    '<div class="bars">' + (G ? G.query.endpoints : M.endpoints)
      .map(function (e) {
        var v = G ? G.query.toxicity_calibrated[e] : null;
        return '<span title="' + e + " " + (v == null ? "" : v) + '">' + e +
          '</span><i style="--v:' + (v == null ? 0 : v) + '"></i>';
      }).join("") + "</div>" +
    tri("12 个终点 · 校准后概率",
        G ? (G.query.toxicity_primary === "calibrated" ? "等渗校准" : "未校准原始值")
          : "geometry 未载入") + "</section></div>";

  window.DIRECTIONS.push({
    id: "atlas", name: "星图", blurb: "图即底板，表格与指标浮在其上；不可信是图上的虚线光环。",
    fonts: ["https://fonts.googleapis.com/css2?family=Spectral:ital,wght@0,300;0,400;0,500;1,300;1,400&family=Work+Sans:wght@400;500;600&display=swap"],
    css: css, pages: { submit: submit, results: results, molecule: molecule },
  });
})();
