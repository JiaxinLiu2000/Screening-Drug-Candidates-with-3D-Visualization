/* 星轨 orbit — the target is the centre and everything orbits it.

   The same premise as 星海 (the plot is the ground) in polar form: the protein
   sits in the middle, a molecule's distance from it is its binding score, and
   its angle is its risk. The reference band the axis is anchored to becomes a
   ring, which is the one shape a reader can judge from across a room without
   reading a single tick.

   What it is good at: a projector, and the question "is this batch any good" --
   a tight bright ring far from the centre is a good batch and needs no legend.
   What it costs: ordering. Two molecules at the same radius are equally good
   and the eye cannot tell which is better, so the ranked list has to come back
   as a second element rather than being the plot itself. */
(function () {
  "use strict";
  var M = window.MOCK, STRUCT = window.STRUCT, V3 = window.VIEW3D;
  var P = "dir-orbit";

  var css = `
.dir-orbit{
  height:var(--sh-h, 820px); position:relative; overflow:hidden;
  background:var(--bg-page); color:var(--fg-default);
  font-family:"Outfit",var(--font-body);
  container-type:inline-size;
  display:grid; grid-template-rows:auto 1fr auto;
}

/* ---- chrome ---- */
.dir-orbit .nav{
  display:flex; align-items:center; gap:var(--space-5);
  padding:var(--space-4) var(--space-6); z-index:3;
}
.dir-orbit .nav .mark{
  width:20px; height:20px; border-radius:50%; flex:none;
  border:var(--border-w-hair) solid var(--border-strong);
  position:relative;
}
.dir-orbit .nav .mark::after{
  content:""; position:absolute; top:-2px; left:50%; width:5px; height:5px;
  border-radius:50%; background:var(--chart-1);
}
.dir-orbit .seg{display:flex; gap:var(--space-1); font-size:var(--fs-sm)}
.dir-orbit .seg span{
  cursor:pointer; color:var(--fg-muted); padding:2px var(--space-3);
  border-radius:var(--radius-pill);
}
.dir-orbit .seg span.on{
  color:var(--fg-on-accent); background:var(--accent);
  font-weight:var(--fw-medium);
}
.dir-orbit .tgt{
  margin-left:auto; font-size:var(--fs-xs); color:var(--fg-muted);
  letter-spacing:var(--ls-caps); text-transform:uppercase;
}
.dir-orbit .tgt b{color:var(--fg-default); font-weight:var(--fw-semibold)}
.dir-orbit .rev{
  display:inline-flex; align-items:center; gap:var(--space-2); cursor:pointer;
  font-size:var(--fs-xs); color:var(--fg-muted);
}
.dir-orbit .rev i{
  width:26px; height:14px; border-radius:var(--radius-pill);
  background:var(--bg-sunken); border:var(--border-w-hair) solid var(--border-strong);
  position:relative; transition:background var(--dur-fast) var(--ease-out);
}
.dir-orbit .rev i::after{
  content:""; position:absolute; top:1px; left:1px; width:10px; height:10px;
  border-radius:50%; background:var(--fg-muted);
  transition:transform var(--dur-fast) var(--ease-out);
}
.dir-orbit.reveal .rev i{background:var(--fg-default)}
.dir-orbit.reveal .rev i::after{transform:translateX(12px); background:var(--bg-page)}

/* ---- the ring ---- */
.dir-orbit .ring{position:relative; min-height:0; min-width:0}
.dir-orbit .ring .po{position:absolute; inset:0; width:100%; height:100%}
.dir-orbit .po-band{
  fill:none; stroke:color-mix(in oklab, var(--chart-1) 16%, transparent);
}
.dir-orbit .po-band2{
  fill:none; stroke:color-mix(in oklab, var(--chart-1) 7%, transparent);
}
.dir-orbit .po-med{fill:none; stroke:var(--fg-muted); stroke-width:1}
/* The track the stations stand on. Without it the only circle the eye finds is
   the quartile band, which is a tenth of the radius, and the station names
   read as floating in space rather than sitting on the outer orbit. */
.dir-orbit .po-rim{fill:none; stroke:var(--border-strong); stroke-width:1}
.dir-orbit .po-grid{fill:none; stroke:var(--border-subtle); stroke-dasharray:1 6}
.dir-orbit .po-spoke{stroke:var(--border-subtle); stroke-dasharray:1 6}
.dir-orbit .po-tick{
  fill:var(--fg-muted); font-size:10px; font-variant-numeric:tabular-nums;
}
.dir-orbit .po-ax{fill:var(--fg-muted); font-size:11px}
.dir-orbit .po-hub{fill:var(--accent)}
.dir-orbit .st-dot{fill:var(--fg-muted)}
.dir-orbit .st-dot.hollow{fill:none; stroke:var(--fg-muted)}
.dir-orbit .st-t{fill:var(--fg-default); font-size:12px}
.dir-orbit .st-n{fill:var(--fg-muted); font-size:11px; font-variant-numeric:tabular-nums}
.dir-orbit .st-sel .st-t{font-weight:var(--fw-semibold); fill:var(--accent)}
.dir-orbit .st-sel .st-dot{fill:var(--accent)}
.dir-orbit .st-rest{fill:var(--fg-muted); font-size:11px}
.dir-orbit .po-hub-t{fill:var(--fg-on-accent); font-size:12px; font-weight:var(--fw-semibold)}
.dir-orbit .pt{transition:r var(--dur-fast) var(--ease-out)}
.dir-orbit .pt.ok{fill:var(--chart-1); opacity:.85}
.dir-orbit .pt.warn{
  fill:none; stroke:var(--sem-warn); stroke-width:1.6; stroke-dasharray:3 2.5;
}
.dir-orbit .pt.ctl{fill:var(--fg-muted); opacity:.7}
.dir-orbit .pt.warn.ctl{fill:none; stroke:var(--sem-warn); opacity:1}
.dir-orbit .ring g:hover .pt{r:9}
.dir-orbit .pt-off{fill:var(--sem-warn); font-size:12px; font-weight:var(--fw-semibold)}

/* The ranked list the ring cannot give: radius answers "how good", this
   answers "which one". Collapsed to marks until hovered. */
.dir-orbit .rank{
  position:absolute; left:var(--space-6); top:var(--space-5); z-index:3;
  display:grid; gap:1px; width:21ch;
  font-size:var(--fs-xs);
}
.dir-orbit .rank h2{
  margin:0 0 var(--space-2); font-size:var(--fs-xs); color:var(--fg-muted);
  letter-spacing:var(--ls-caps); text-transform:uppercase;
  font-weight:var(--fw-regular);
}
.dir-orbit .rank li{
  list-style:none; display:grid; grid-template-columns:1.6ch 1fr auto;
  gap:var(--space-2); align-items:center; padding:1px 0;
  color:var(--fg-muted); cursor:default;
}
.dir-orbit .rank li span{white-space:nowrap}
.dir-orbit .rank li b{
  color:var(--fg-default); font-weight:var(--fw-regular);
  font-variant-numeric:tabular-nums;
}
.dir-orbit .rank li .m{font-style:normal; text-align:center}
.dir-orbit .rank li.no .m{color:var(--sem-warn)}
.dir-orbit .rank li.ct .m{color:var(--fg-muted)}
.dir-orbit .rank li:hover{color:var(--fg-default)}
.dir-orbit .rank .rest{color:var(--fg-muted); padding-top:var(--space-2)}

/* The hover card lands in the hole in the middle, which is the one place on
   this page that never holds a point. */
.dir-orbit .peek{
  position:absolute; left:50%; top:50%; transform:translate(-50%,-50%);
  width:23ch; text-align:center; z-index:4;
  background:var(--bg-surface); border-radius:var(--radius-md);
  border:var(--border-w-hair) solid var(--border-strong);
  box-shadow:var(--shadow-md); padding:var(--space-4);
  opacity:0; pointer-events:none;
  transition:opacity var(--dur-fast) var(--ease-out);
}
.dir-orbit .ring:hover .peek{opacity:1}
.dir-orbit .peek .big{
  font-size:var(--fs-3xl); line-height:1; font-variant-numeric:tabular-nums;
}
.dir-orbit .peek .who{
  font-size:var(--fs-xs); color:var(--fg-muted); letter-spacing:var(--ls-caps);
}
.dir-orbit .peek dl{
  display:grid; grid-template-columns:1fr 1fr; gap:0 var(--space-4);
  margin:var(--space-3) 0 0; font-size:var(--fs-xs); text-align:left;
}
.dir-orbit .peek dt{color:var(--fg-muted); margin:0}
.dir-orbit .peek dd{margin:0; font-variant-numeric:tabular-nums}
.dir-orbit .peek .ms{display:none}
.dir-orbit.reveal .peek .ms{display:block}
.dir-orbit .peek p{
  margin:var(--space-3) 0 0; font-size:var(--fs-xs); color:var(--fg-muted);
  text-align:left; line-height:var(--lh-snug);
  border-top:var(--border-w-hair) solid var(--border-subtle);
  padding-top:var(--space-2);
}

/* ---- submit: the proteins are stations on the ring ---- */
.dir-orbit .launch{
  position:relative; min-height:0; min-width:0; display:grid; place-items:center;
}
.dir-orbit .dish{position:relative; width:100%; height:100%}
.dir-orbit .launch .po{position:absolute; inset:0; width:100%; height:100%}
.dir-orbit .hub{
  position:absolute; left:50%; top:50%; transform:translate(-50%,-50%);
  width:30ch; text-align:center; z-index:3;
}
.dir-orbit .hub h1{
  margin:0; font-size:var(--fs-2xl); font-weight:var(--fw-semibold);
  letter-spacing:var(--ls-tight);
}
.dir-orbit .hub p{margin:var(--space-2) 0 var(--space-4); color:var(--fg-muted);
  font-size:var(--fs-sm)}
.dir-orbit .go{
  font:inherit; font-size:var(--fs-sm); font-weight:var(--fw-medium);
  color:var(--fg-on-accent); background:var(--accent); border:0; cursor:pointer;
  padding:var(--space-3) var(--space-5); border-radius:var(--radius-pill);
}
/* Only the narrow layout, which drops the ring, shows these. On the ring the
   stations are SVG so they cannot drift off the rim. */
.dir-orbit .stations{display:none}
.dir-orbit .chip{
  display:flex; align-items:center; gap:var(--space-2);
  background:var(--bg-surface); border:var(--border-w-hair) solid var(--border-subtle);
  border-radius:var(--radius-pill); padding:2px var(--space-3);
  font-size:var(--fs-xs); white-space:nowrap; cursor:pointer;
  transition:border-color var(--dur-fast) var(--ease-out);
}
.dir-orbit .chip b{font-weight:var(--fw-medium)}
.dir-orbit .chip span{color:var(--fg-muted); font-variant-numeric:tabular-nums}
.dir-orbit .chip i{
  width:6px; height:6px; border-radius:50%; flex:none;
  border:var(--border-w-hair) solid var(--fg-muted);
}
.dir-orbit .chip i.full{background:var(--fg-muted)}
.dir-orbit .chip.sel{
  border-color:var(--accent); border-width:var(--border-w-thick);
  box-shadow:var(--shadow-sm);
}
.dir-orbit .chip:hover{border-color:var(--fg-default)}
.dir-orbit .chip.rest{color:var(--fg-muted); cursor:default}

/* ---- molecule: two round ports on one rail ---- */
.dir-orbit .rail{
  display:grid; grid-template-rows:auto 1fr auto; min-height:0;
  padding:0 var(--space-6); gap:var(--space-4);
}
.dir-orbit .nums{
  display:flex; gap:var(--space-7); align-items:baseline;
  font-variant-numeric:tabular-nums;
}
.dir-orbit .nums div{display:grid}
.dir-orbit .nums dt{
  margin:0; font-size:var(--fs-xs); color:var(--fg-muted);
  letter-spacing:var(--ls-caps); text-transform:uppercase;
}
.dir-orbit .nums dd{margin:0; font-size:var(--fs-2xl); line-height:1.05}
.dir-orbit .nums .ms{display:none}
.dir-orbit.reveal .nums .ms{display:grid}

.dir-orbit .ports{
  position:relative; display:grid; grid-template-columns:1fr 1fr;
  gap:var(--space-6); align-items:center; justify-items:center; min-height:0;
}
/* The rail itself: one line through both ports, so the page says "these two
   things are the same object seen twice" rather than "here are two panels". */
.dir-orbit .ports::before{
  content:""; position:absolute; left:0; right:0; top:50%;
  border-top:var(--border-w-hair) solid var(--border-subtle);
}
.dir-orbit .ports figure{margin:0; position:relative; display:grid;
  justify-items:center; gap:var(--space-3)}
.dir-orbit .orb{
  position:relative; width:min(330px, 42cqw); aspect-ratio:1;
  border-radius:50%; overflow:hidden;
  border:var(--border-w-hair) solid var(--border-strong);
  background:var(--bg-surface);
}
.dir-orbit .orb .v3{position:absolute; inset:0}
.dir-orbit .flat{
  position:absolute; right:0; bottom:0; width:40%; z-index:2;
  background:var(--bg-surface); border:var(--border-w-hair) solid var(--border-subtle);
  border-radius:var(--radius-sm); padding:var(--space-2);
}
.dir-orbit .flat svg{display:block; width:100%; height:auto}
.dir-orbit figcaption{
  font-size:var(--fs-xs); color:var(--fg-muted); max-width:46ch;
  text-align:center; line-height:var(--lh-snug);
}
.dir-orbit figcaption b{
  display:block; color:var(--fg-default); font-weight:var(--fw-medium);
  font-size:var(--fs-sm);
}

/* 12 endpoints as spokes of a small dial: the same shape as the page, read at
   a glance. The value is on the spoke; the name arrives on hover. */
.dir-orbit .dial{display:flex; align-items:center; gap:var(--space-5)}
.dir-orbit .dial svg{height:108px; flex:none}
.dir-orbit .dial .sp{stroke:var(--chart-1); stroke-linecap:round}
.dir-orbit .dial .sp-bg{stroke:var(--border-subtle)}
.dir-orbit .dial .lead{display:grid; gap:1px; font-size:var(--fs-xs)}
.dir-orbit .dial .lead b{font-weight:var(--fw-medium); font-variant-numeric:tabular-nums}
.dir-orbit .dial .lead span{color:var(--fg-muted)}

/* ---- toasts ---- */
.dir-orbit .ts{
  position:absolute; right:var(--space-6); bottom:54px; z-index:5;
  display:grid; gap:var(--space-2); justify-items:end; max-width:34ch;
}
.dir-orbit .ts-i{
  margin:0; display:flex; gap:var(--space-2); align-items:flex-start;
  background:var(--bg-surface); border-radius:var(--radius-pill);
  border:var(--border-w-hair) solid var(--border-subtle);
  padding:var(--space-2) var(--space-4); font-size:var(--fs-xs);
  box-shadow:var(--shadow-sm);
}
.dir-orbit .ts-i i{font-style:normal}
.dir-orbit .ts-ok i{color:var(--sem-ok)}
.dir-orbit .ts-warn i{color:var(--sem-warn)}
.dir-orbit .ts-warn{border-color:var(--sem-warn)}
.dir-orbit .ts-info i{color:var(--fg-muted)}

/* ---- footer legend ---- */
.dir-orbit .foot{
  display:flex; align-items:center; gap:var(--space-5);
  padding:var(--space-3) var(--space-6) var(--space-4);
  font-size:var(--fs-xs); color:var(--fg-muted);
}
.dir-orbit .foot .key{display:inline-flex; align-items:center; gap:var(--space-2)}
.dir-orbit .foot svg{width:12px; height:12px}
.dir-orbit .foot .sp{margin-left:auto; text-align:right}

/* ---- narrow ---- */
@container (max-width: 1100px){
  .dir-orbit .rank{display:none}
}
@container (max-width: 900px){
  .dir-orbit .launch{
    display:grid; grid-template-rows:auto auto; align-content:center;
    gap:var(--space-5); padding:0 var(--space-6);
  }
  .dir-orbit .launch .po{display:none}
  .dir-orbit .dish{height:auto; aspect-ratio:auto; display:grid; gap:var(--space-5)}
  .dir-orbit .hub{position:static; transform:none; width:auto}
  .dir-orbit .stations{
    display:flex; flex-wrap:wrap; gap:var(--space-2); justify-content:center;
  }
  .dir-orbit .ports{grid-template-columns:1fr; gap:var(--space-4)}
  .dir-orbit .ports::before{display:none}
  .dir-orbit .orb{width:min(260px, 60cqw)}
  .dir-orbit .nums{gap:var(--space-5)}
  .dir-orbit .nums dd{font-size:var(--fs-xl)}
}
`;

  /* ---- polar geometry ----
     0 degrees is straight up and the sweep runs clockwise, leaving a 60-degree
     gap at the bottom for the binding axis to be labelled in. Without the gap
     the lowest-risk and highest-risk molecules land on top of each other and
     the plot quietly claims they are the same. */
  var SWEEP = 300, START = -150;
  function ang(risk) { return START + risk * SWEEP; }
  function pt(cx, cy, r, a) {
    var t = (a - 90) * Math.PI / 180;
    return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
  }
  function arc(cx, cy, r, a0, a1) {
    var p0 = pt(cx, cy, r, a0), p1 = pt(cx, cy, r, a1);
    var large = Math.abs(a1 - a0) > 180 ? 1 : 0;
    return "M" + p0[0].toFixed(2) + " " + p0[1].toFixed(2) +
           "A" + r + " " + r + " 0 " + large + " 1 " +
           p1[0].toFixed(2) + " " + p1[1].toFixed(2);
  }

  /* The ring plot. Radius is the binding score on the same fixed scale every
     other direction uses, so a reader who has seen 星海 is looking at the same
     numbers bent into a circle -- not a second, kinder scale. */
  function ringSVG(o) {
    o = o || {};
    var W = o.w || 900, H = o.h || 620, empty = !!o.empty;
    var cx = W / 2, cy = H / 2 + 8;
    var rMin = o.rMin || 92, rMax = Math.min(cx, cy) - 54;
    var s = M.scale;
    function rad(v) {
      var c = Math.min(s.hi, Math.max(s.lo, v));
      return rMin + (c - s.lo) / (s.hi - s.lo) * (rMax - rMin);
    }
    function off(v) { return v < s.lo || v > s.hi; }

    var out = ['<svg class="po" viewBox="0 0 ' + W + " " + H +
               '" role="img" aria-label="结合分数 × 风险，极坐标">'];

    // Quartile band and the +-0.6 band as annuli: a stroke whose width is the
    // band is one element instead of two circles and a hole.
    var r1 = rad(s.q1), r3 = rad(s.q3);
    var b1 = rad(s.median - s.band), b3 = rad(s.median + s.band);
    out.push('<path class="po-band2" d="' + arc(cx, cy, (b1 + b3) / 2, START, START + SWEEP) +
             '" stroke-width="' + (b3 - b1).toFixed(2) + '"/>');
    out.push('<path class="po-band" d="' + arc(cx, cy, (r1 + r3) / 2, START, START + SWEEP) +
             '" stroke-width="' + (r3 - r1).toFixed(2) + '"/>');
    out.push('<path class="po-med" d="' + arc(cx, cy, rad(s.median), START, START + SWEEP) + '"/>');

    // Binding ticks, labelled down the gap at the bottom.
    var span = s.hi - s.lo;
    var step = span / 3;
    for (var v = s.lo; v <= s.hi + 1e-9; v += step) {
      var rr = rad(v);
      out.push('<path class="po-grid" d="' + arc(cx, cy, rr, START, START + SWEEP) + '"/>');
      out.push('<text class="po-tick" x="' + cx + '" y="' + (cy + rr + 13) +
               '" text-anchor="middle">' + v.toFixed(1) + "</text>");
    }

    out.push('<path class="po-rim" d="' + arc(cx, cy, rMax, START, START + SWEEP) + '"/>');

    // Risk spokes. The angle labels ride just outside the hub rather than
    // outside the rim: the rim is where the station names live, and two label
    // rings at the same radius collide at every width.
    //
    // Skipped entirely while the ring is empty. Risk is a per-molecule
    // quantity and no molecule has been submitted yet, so on that page the
    // labels are an axis for data that does not exist -- and they land on top
    // of the headline. The binding ticks stay, because they explain the
    // reference band, which is true of the fold whatever gets submitted.
    (empty ? [] : [0, 0.25, 0.5, 0.75, 1]).forEach(function (q) {
      var a = ang(q), p0 = pt(cx, cy, rMin, a), p1 = pt(cx, cy, rMax, a);
      out.push('<line class="po-spoke" x1="' + p0[0].toFixed(1) + '" y1="' + p0[1].toFixed(1) +
               '" x2="' + p1[0].toFixed(1) + '" y2="' + p1[1].toFixed(1) + '"/>');
      var pl = pt(cx, cy, rMin - 12, a);
      out.push('<text class="po-ax" x="' + pl[0].toFixed(1) + '" y="' + (pl[1] + 4).toFixed(1) +
               '" text-anchor="middle">' + q.toFixed(2) + "</text>");
    });
    out.push('<text class="po-ax" x="' + cx + '" y="' + (cy + rMax + 34) +
             '" text-anchor="middle">结合分数 →</text>');
    if (!empty) {
      var lab = pt(cx, cy, rMin - 30, ang(0.5));
      out.push('<text class="po-ax" x="' + lab[0].toFixed(1) + '" y="' + lab[1].toFixed(1) +
               '" text-anchor="middle">风险 →</text>');
    }

    if (o.stations) {
      var list = o.stations.rows, total = list.length;
      list.forEach(function (t, i) {
        var a = ang(i / total), p = pt(cx, cy, rMax + 10, a);
        var lp = pt(cx, cy, rMax + 24, a);
        // Text that runs off the left of the plot is text nobody reads, so the
        // anchor follows the side of the ring the station sits on.
        var anchor = Math.abs(a) < 25 ? "middle"
                   : (a > 0 ? "start" : "end");
        var dx = anchor === "start" ? 6 : anchor === "end" ? -6 : 0;
        out.push('<g class="st' + (t.acc === M.batch.targetAcc ? " st-sel" : "") +
          '"><title>' + t.acc + " · " + t.title + " · " + t.n + " 条实测</title>" +
          '<circle class="st-dot' + (t.full ? "" : " hollow") + '" cx="' + p[0].toFixed(1) +
          '" cy="' + p[1].toFixed(1) + '" r="3.4"/>' +
          '<text class="st-t" x="' + (lp[0] + dx).toFixed(1) + '" y="' + (lp[1] - 2).toFixed(1) +
          '" text-anchor="' + anchor + '">' + t.name + "</text>" +
          '<text class="st-n" x="' + (lp[0] + dx).toFixed(1) + '" y="' + (lp[1] + 11).toFixed(1) +
          '" text-anchor="' + anchor + '">' + t.n + "</text></g>");
      });
      out.push('<text class="st-rest" x="' + cx + '" y="' + (cy + rMax + 52) +
               '" text-anchor="middle">⋯ 还有 ' + o.stations.rest + " 个</text>");
    }

    if (!empty) {
      M.rows.forEach(function (r) {
        var bind = parseFloat(r.bind), risk = parseFloat(r.risk);
        var a = ang(risk), p = pt(cx, cy, rad(bind), a);
        var cls = "pt " + (r.trust ? "ok" : "warn") + (r.control ? " ctl" : "");
        out.push("<g>" +
          '<circle class="' + cls + '" cx="' + p[0].toFixed(2) + '" cy="' + p[1].toFixed(2) +
          '" r="' + (o.r || 6) + '"><title>' + r.id + " · 结合 " + r.bind +
          " · 风险 " + r.risk + " · 距离 " + r.dist + "</title></circle>" +
          (off(bind)
            ? '<text class="pt-off" x="' + p[0].toFixed(1) + '" y="' + (p[1] - 10).toFixed(1) +
              '" text-anchor="middle">!</text>'
            : "") +
          "</g>");
      });
    }

    // The hub: the protein everything is measured against. Omitted while the
    // ring is empty, where the centre belongs to the call to action and a
    // filled disc behind it only hides the words.
    if (!empty) {
      out.push('<circle class="po-hub" cx="' + cx + '" cy="' + cy + '" r="' + (rMin - 40) + '"/>');
      out.push('<text class="po-hub-t" x="' + cx + '" y="' + (cy + 4) +
               '" text-anchor="middle">' + M.batch.target + "</text>");
    }
    out.push("</svg>");
    return out.join("");
  }

  /* 12 endpoints as spokes. Length is the calibrated probability from
     geometry.js; the three largest are named beside the dial because a reader
     at the back cannot hover. */
  function dial() {
    var S = 92, c = S / 2, r0 = 12, r1 = c - 6, out = [];
    out.push('<svg viewBox="0 0 ' + S + " " + S + '" role="img" aria-label="12 个毒性终点">');
    M.bars.forEach(function (v, i) {
      var a = i * 30, p0 = pt(c, c, r0, a), p1 = pt(c, c, r1, a);
      var pv = pt(c, c, r0 + (r1 - r0) * Math.max(0.02, v), a);
      out.push('<line class="sp-bg" x1="' + p0[0].toFixed(1) + '" y1="' + p0[1].toFixed(1) +
               '" x2="' + p1[0].toFixed(1) + '" y2="' + p1[1].toFixed(1) + '" stroke-width="3"/>');
      out.push('<line class="sp" x1="' + p0[0].toFixed(1) + '" y1="' + p0[1].toFixed(1) +
               '" x2="' + pv[0].toFixed(1) + '" y2="' + pv[1].toFixed(1) +
               '" stroke-width="3"><title>' + M.endpoints[i] + " " + v.toFixed(4) +
               "</title></line>");
    });
    out.push("</svg>");
    var top = M.endpoints.map(function (e, i) { return { e: e, v: M.bars[i] }; })
      .sort(function (a, b) { return b.v - a.v; }).slice(0, 3);
    return '<div class="dial">' + out.join("") + '<div class="lead">' +
      top.map(function (t) {
        return "<div><b>" + t.v.toFixed(4) + "</b> <span>" + t.e + "</span></div>";
      }).join("") + "</div></div>";
  }

  function nav(page) {
    var pages = [["submit", "投入"], ["results", "结果"], ["molecule", "单体"]];
    return '<nav class="nav"><i class="mark"></i><div class="seg">' +
      pages.map(function (p) {
        return '<span class="' + (p[0] === page ? "on" : "") + '">' + p[1] + "</span>";
      }).join("") +
      '</div><span class="tgt">中心 <b>' + M.batch.target + "</b></span>" +
      (page === "results"
        ? '<label class="rev"><i></i>' + M.revealLabel + "</label>"
        : "") + "</nav>";
  }

  function foot(extra) {
    return '<div class="foot">' +
      '<span class="key"><svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="4" fill="var(--chart-1)"/></svg>可信</span>' +
      '<span class="key"><svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="4" fill="none" stroke="var(--sem-warn)" stroke-dasharray="2 2" stroke-width="1.5"/></svg>不可信</span>' +
      '<span class="key"><svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="3.4" fill="var(--fg-muted)" opacity=".7"/></svg>对照</span>' +
      '<span class="sp">' + (extra || "") + "</span></div>";
  }

  function peek() {
    var f = M.focus;
    if (!f) return "";
    return '<div class="peek">' +
      '<div class="who">' + f.id + "</div>" +
      '<div class="big">' + f.bind + "</div>" +
      "<dl>" +
      "<div><dt>风险</dt><dd>" + f.risk + "</dd></div>" +
      "<div><dt>距离</dt><dd>" + f.dist + "</dd></div>" +
      '<div class="ms"><dt>实测</dt><dd>' + (f.measured || "—") + "</dd></div>" +
      '<div class="ms"><dt>差</dt><dd>' + (f.error || "—") + "</dd></div>" +
      "</dl><p>" + M.why(f) + "</p></div>";
  }

  /* The ranked list. Marks only -- a filled dot, a dashed ring, a hollow
     diamond -- with the number beside them, because the ring already carries
     the magnitudes and this element exists to answer "which one". */
  function rank(n) {
    var l = M.listed(n);
    return '<div class="rank"><h2>排名</h2><ul>' +
      l.rows.map(function (r, i) {
        return '<li class="' + (r.trust ? "" : "no") + '" title="' + M.why(r) + '">' +
          '<i class="m">' + (r.trust ? "●" : "○") + "</i>" +
          "<span>" + r.id + "</span><b>" + r.bind + "</b></li>";
      }).join("") +
      M.controls.map(function (r) {
        return '<li class="ct" title="对照：' + r.id + '">' +
          '<i class="m">◇</i><span>' + r.id + "</span><b>" + r.bind + "</b></li>";
      }).join("") +
      '</ul><div class="rest">⋯ 还有 ' + l.rest + " 个</div></div>";
  }

  /* Submit: the ring with nothing on it yet, and the proteins as stations
     around its rim. Drawing last run's points here would be inventing a batch
     that has not been submitted. */
  var tgt = M.listedTargets(12);
  var stations = tgt.rows.map(function (t) {
    return '<button class="chip' + (t.acc === M.batch.targetAcc ? " sel" : "") +
      '" title="' + t.acc + " · " + t.title + '"><b>' + t.name + "</b><span>" + t.n +
      '</span><i class="' + (t.full ? "full" : "") + '"></i></button>';
  }).join("");

  var submit = '<div class="' + P + '">' + nav("submit") +
    '<div class="launch"><div class="dish">' +
    ringSVG({ w: 900, h: 660, empty: true, stations: tgt }) +
    '<div class="stations">' + stations +
    '<span class="chip rest">⋯ 还有 ' + tgt.rest + " 个</span></div>" +
    '<div class="hub"><h1>挑一个蛋白</h1>' +
    "<p>分子我们来抽，都是真实存在的分子。</p>" +
    '<button class="go">抽 ' + M.main.length + " 个来跑</button></div></div></div>" +
    M.toastHTML() +
    foot(M.targetTotal + " 个蛋白 · 中位 " + M.targetMedian + " 条实测 · ● 够抽满 ○ 实测少") +
    "</div>";

  var results = '<div class="' + P + '">' + nav("results") +
    '<div class="ring">' + ringSVG({ w: 900, h: 600, r: 6 }) + rank(9) + peek() + "</div>" +
    M.toastHTML() +
    foot("环带 四分位 " + M.scale.q1.toFixed(4) + "–" + M.scale.q3.toFixed(4) +
         " · 细环 中位 " + M.scale.median.toFixed(4) +
         " · 外圈 ±" + M.scale.band + "（" + M.scale.within + "）") +
    "</div>";

  var mc = V3 ? V3.caption("molecule") : { title: "", body: "" };
  var pc = V3 ? V3.caption("pocket") : { title: "", body: "" };
  var f = M.focus;
  var molecule = '<div class="' + P + '">' + nav("molecule") +
    '<div class="rail">' +
    '<div class="nums">' +
    "<div><dt>" + (f ? f.id : "—") + "</dt><dd>" + (f ? f.bind : "—") + "</dd></div>" +
    "<div><dt>风险</dt><dd>" + (f ? f.risk : "—") + "</dd></div>" +
    "<div><dt>距离</dt><dd>" + (f ? f.dist : "—") + "</dd></div>" +
    "<div><dt>分子量</dt><dd>" + (f ? f.mw : "—") + "</dd></div>" +
    "<div><dt>cLogP</dt><dd>" + (f ? f.clogp : "—") + "</dd></div>" +
    '<div class="ms"><dt>实测</dt><dd>' + (f && f.measured || "—") + "</dd></div>" +
    "</div>" +
    '<div class="ports">' +
    '<figure><div class="orb"><div class="v3" data-v3="molecule" data-attribution></div>' +
    '<div class="flat">' + (STRUCT ? STRUCT.depiction() : "") + "</div></div>" +
    "<figcaption><b>" + mc.title + "</b>" + mc.body + "</figcaption></figure>" +
    '<figure><div class="orb"><div class="v3" data-v3="pocket"></div></div>' +
    "<figcaption><b>" + pc.title + "</b>" + pc.body + "</figcaption></figure>" +
    "</div>" + dial() + "</div>" +
    M.toastHTML() + foot("12 个终点 · " + M.barsNote) + "</div>";

  window.DIRECTIONS.push({
    id: "orbit", name: "星轨",
    blurb: "靶点在正中心，分子绕着它转：离得越远结合越强，转得越偏风险越高。",
    fonts: ["https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600&display=swap"],
    css: css, pages: { submit: submit, results: results, molecule: molecule },
  });
})();
