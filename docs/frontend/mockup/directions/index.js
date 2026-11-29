/* Loader for the five direction files + the data they all draw.
   Opened over file://, so plain document.write of <script> tags (no fetch, no modules).
   Every number below is copied verbatim from the brief; nothing is computed or invented. */
(function () {
  "use strict";
  var M = (window.MOCK = {});
  /* The registry lives here, not repeated as a `|| []` guard at the top of
     every direction file: load order is this file's decision, so the array it
     depends on is this file's to create. */
  window.DIRECTIONS = window.DIRECTIONS || [];

  /* The whole batch, straight out of geometry.js, which copies it from the
     fixture the running backend produced.

     This used to be six rows hand-copied from a brief, which left every
     direction printing "另 47 行,样稿未列" -- the page announcing to its
     reader that it was an unfinished draft. All 53 are available, so the table
     is a real ranking and a direction that shows fewer is making a layout
     decision, not apologising. `M.listed(n)` is how it says so. */
  var B = (window.GEOM && window.GEOM.batch) || null;

  function fixed(v, n) {
    return v == null ? "—" : Number(v).toFixed(n == null ? 4 : n);
  }

  M.rows = B
    ? B.rows.map(function (r) {
        return {
          id: r.id,
          bind: fixed(r.bind), risk: fixed(r.risk), dist: fixed(r.dist),
          trust: r.trust,
          mw: fixed(r.mw, 3), clogp: fixed(r.clogp, 4), tpsa: fixed(r.tpsa, 2),
          control: r.origin === "control",
          measured: r.measured == null ? null : fixed(r.measured),
          error: r.error || null,
        };
      })
    : [];

  M.batch = {
    total: B ? B.n_input : M.rows.length,
    trusted: B ? B.n_in_domain : 0,
    target: B ? B.target_id : "—",
    split: B ? B.split : "—",
    threshold: B ? B.domain_threshold : null,
  };

  // Untrusted rows sink to the bottom under every sort order; controls are
  // their own segment, listed after the real candidates.
  function byBind(a, b) { return parseFloat(b.bind) - parseFloat(a.bind); }
  function byTrustThenBind(a, b) {
    return (Number(b.trust) - Number(a.trust)) || byBind(a, b);
  }
  M.main = M.rows.filter(function (r) { return !r.control; }).sort(byTrustThenBind);
  M.controls = M.rows.filter(function (r) { return r.control; }).sort(byTrustThenBind);

  /* The first `n` of the ranking, plus how many follow. Each direction picks
     an `n` its layout can hold; the remainder is a real count of rows that
     exist and are ranked, not of rows that were never drawn. */
  /* The "reveal measured" control, and whether it has anything honest to
     show. geometry.js withholds measured values while the predictions beside
     them came from a model that was trained on these molecules; a toggle that
     revealed recall and called it accuracy would mislead the exact audience
     this interface is for. Directions read M.revealLabel rather than hardcoding
     the string, so the wording follows the data. */
  M.revealable = !!(B && B.rows.some(function (r) { return r.measured != null; }));
  M.revealLabel = M.revealable ? "揭晓实测值" : "实测值待模型更换后开放";

  M.listed = function (n) {
    return { rows: M.main.slice(0, n), rest: Math.max(0, M.main.length - n) };
  };

  /* The protein list. It was three names typed from memory plus a row of grey
     placeholder tiles, which is where "what are the other 226?" comes from.

     Now the whole catalogue: 229 targets with their measured-pair counts from
     kiba_cold_drug_seed0's test fold -- the same fold the served model is
     trained and scored on, so a tile's count is a count the sampler could
     actually draw from -- and gene symbols fetched once from UniProt, because
     `O94806` tells the reader nothing and 229 symbols cannot be typed by hand.
     Built by src/46_target_catalogue.py. */
  var cat = (window.GEOM && window.GEOM.catalogue) || null;
  if (!cat) throw new Error("geometry.js carries no target catalogue; re-run make_geometry.py");
  M.targets = cat.targets.map(function (t) {
    return { name: t.gene, acc: t.accession, full: t.fills_batch,
             n: t.measured, title: t.name };
  });
  M.targetTotal = cat.n_targets;
  M.targetsFull = cat.n_fills_batch;
  M.targetMedian = cat.median_measured;

  /* Each direction shows as many targets as its layout holds; the count of
     what is left over is derived here so it cannot be written down wrong.
     Before the catalogue existed the directions hard-coded "还有 226 个" next
     to three tiles.

     The batch's own target is always in the slice. Sorted by measured count,
     EGFR sits tenth, so a nine-tile slice showed the header naming EGFR above
     a list highlighting KDR. The protein the batch was run against is the one
     the reader is looking for. */
  M.listedTargets = function (n) {
    var rows = M.targets.slice(0, n);
    var present = false;
    for (var i = 0; i < rows.length; i++)
      if (rows[i].acc === M.batch.targetAcc) { present = true; break; }
    if (!present && n > 0) {
      for (var j = 0; j < M.targets.length; j++)
        if (M.targets[j].acc === M.batch.targetAcc) { rows[n - 1] = M.targets[j]; break; }
    }
    return { rows: rows, rest: Math.max(0, M.targets.length - rows.length) };
  };

  /* The batch names its target by accession, because that is the key the API
     speaks. The reader is not expected to know that P00533 is EGFR, so the
     accession is kept for provenance and the gene symbol is what gets shown.
     Resolved from the catalogue rather than written beside it, so the grid and
     the header cannot name two different proteins. */
  M.batch.targetAcc = M.batch.target;
  var hit = null;
  for (var ti = 0; ti < M.targets.length; ti++)
    if (M.targets[ti].acc === M.batch.targetAcc) { hit = M.targets[ti]; break; }
  if (!hit) throw new Error("batch target " + M.batch.targetAcc + " is not in the catalogue");
  M.batch.target = hit.name;
  M.batch.targetN = hit.n;
  M.batch.targetFull = hit.full;

  /* The plotted range covers the fold's real spread, not just its middle.

     It was 10.5-12.5, chosen when the mockup carried six hand-copied rows
     that all sat near the median. The real batch spans 10.3311-13.7878, so
     seven of its points were drawn outside the axes and over the panel edge --
     a value rendered silently in the wrong place is worse than one left out.

     Measured over the 12,126 cold-drug test pairs: p1 10.1000, p99 14.4002,
     min 7.1000, max 17.2002. The range below runs from p1 to just past p99,
     so it holds ~98% of real values at a readable scale; anything beyond is
     clamped to the edge and marked off-scale rather than escaping the plot.
     The quartile band and median remain the reference the axis is anchored
     to. */
  M.scale = { median: 11.5, q1: 11.2, q3: 11.9, within: "73.6%", band: 0.6,
              lo: 10.0, hi: 14.5 };

  M.endpoints = ["NR-AR", "NR-AR-LBD", "NR-AhR", "NR-Aromatase", "NR-ER", "NR-ER-LBD",
    "NR-PPAR-gamma", "SR-ARE", "SR-ATAD5", "SR-HSE", "SR-MMP", "SR-p53"];

  /* The focus row's measured, isotonic-calibrated probability per endpoint.

     These were placeholder lengths at first, labelled "示意" in all five
     directions. That label does not make them acceptable: PRODUCT.md forbids
     inventing numbers to fill a layout, and the real ones were sitting in
     fixture.json the whole time. They now come from geometry.js, which copies
     them out of the fixture for the same row the focus names.
     `M.bars` keeps the old array shape so each direction reads it unchanged.
     If geometry.js is missing, the bars are zero rather than invented, and
     `M.barsReal` is false so a direction can say so. */
  M.barsReal = !!(window.GEOM && window.GEOM.query &&
                  window.GEOM.query.toxicity_calibrated);
  M.bars = M.endpoints.map(function (e) {
    return M.barsReal ? (window.GEOM.query.toxicity_calibrated[e] || 0) : 0;
  });
  M.barsNote = M.barsReal ? "校准后概率" : "geometry.js 未载入";

  M.focus = M.rows.filter(function (r) { return r.id === "MOL-003"; })[0];

  /* The fixed toast region. UX_FLOW.md puts one in every view, coloured by
     severity, and it is the only place besides the trust columns where the
     three reserved colours are allowed to appear.

     Derived from the batch rather than written out, so a batch with nothing
     untrustworthy in it does not get a warning toast anyway. */
  M.toasts = function () {
    var out = [];
    var untrusted = M.batch.total - M.batch.trusted;
    out.push({ kind: "ok", icon: "✓",
               text: M.batch.trusted + " 个可以信，已排在前面。" });
    if (untrusted > 0) {
      out.push({ kind: "warn", icon: "⚠",
                 text: untrusted + " 个离我们见过的分子太远，数字不要当真。" });
    }
    if (M.controls.length) {
      out.push({ kind: "info", icon: "◇",
                 text: M.controls.length + " 个是我们故意掺进去的对照。" });
    }
    return out;
  };

  /* Rendered toast markup. Directions style `.ts`/`.ts-<kind>` themselves but
     never choose which toasts exist or what they say. */
  M.toastHTML = function () {
    return '<div class="ts" role="status" aria-live="polite">' +
      M.toasts().map(function (t) {
        return '<p class="ts-i ts-' + t.kind + '"><i>' + t.icon + "</i><span>" +
               t.text + "</span></p>";
      }).join("") + "</div>";
  };

  /* What a row reveals on hover. "少字多图标" means the table shows marks and
     the explanation arrives only when asked for, so the wording lives here
     once instead of in four directions. */
  M.why = function (r) {
    if (!r) return "";
    return r.trust
      ? "跟我们见过的分子够像（距离 " + r.dist + "），所以这个数字可以用。"
      : "离我们见过的分子太远（距离 " + r.dist + "），模型没见过这类结构，" +
        "数字只是算出来的，不是测出来的。";
  };
  /* Scatter: x = binding on the FIXED reference scale, y = risk 0..1.
     Returns SVG markup with neutral class hooks; each direction styles them. */
  M.scatter = function (o) {
    o = o || {};
    var W = o.w || 420, H = o.h || 280, L = 44, R = 14, T = 14, B = 36;
    var s = M.scale;
    // Clamp, and report whether the value had to be clamped. A point drawn
    // past the axis lands over the panel edge and reads as data where there is
    // none; off-scale is a thing the plot has to say, not hide.
    function x(v) {
      var c = Math.min(s.hi, Math.max(s.lo, v));
      return L + (c - s.lo) / (s.hi - s.lo) * (W - L - R);
    }
    function offScale(v) { return v < s.lo || v > s.hi; }
    function y(v) { return T + (1 - v) * (H - T - B); }
    var out = ['<svg class="sc" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="结合分数 × 风险">'];
    out.push('<rect class="sc-band2" x="' + x(s.median - s.band) + '" y="' + T + '" width="' + (x(s.median + s.band) - x(s.median - s.band)) + '" height="' + (H - T - B) + '"/>');
    out.push('<rect class="sc-band" x="' + x(s.q1) + '" y="' + T + '" width="' + (x(s.q3) - x(s.q1)) + '" height="' + (H - T - B) + '"/>');
    [0, 0.25, 0.5, 0.75, 1].forEach(function (v) {
      out.push('<line class="sc-grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/>');
      out.push('<text class="sc-tick" x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v.toFixed(2) + "</text>");
    });
    // Ticks derived from the range, so widening it cannot leave labels behind.
    // Step chosen from the span and the panel width: a fixed 0.5 produced ten
    // overlapping labels once the range grew to 4.5 units.
    var span = s.hi - s.lo;
    var step = span / Math.max(2, Math.min(6, Math.floor((W - L - R) / 56)));
    step = step <= 0.5 ? 0.5 : (step <= 1 ? 1 : Math.ceil(step * 2) / 2);
    for (var tv = Math.ceil(s.lo / step) * step; tv <= s.hi + 1e-9; tv += step) {
      out.push('<text class="sc-tick" x="' + x(tv) + '" y="' + (H - B + 16) +
        '" text-anchor="middle">' +
        (Math.abs(tv % 1) < 1e-9 ? tv.toFixed(0) : tv.toFixed(1)) + "</text>");
    }
    out.push('<line class="sc-med" x1="' + x(s.median) + '" x2="' + x(s.median) + '" y1="' + T + '" y2="' + (H - B) + '"/>');
    out.push('<line class="sc-axis" x1="' + L + '" x2="' + (W - R) + '" y1="' + (H - B) + '" y2="' + (H - B) + '"/>');
    out.push('<line class="sc-axis" x1="' + L + '" x2="' + L + '" y1="' + T + '" y2="' + (H - B) + '"/>');
    out.push('<text class="sc-lab" x="' + (W - R) + '" y="' + (H - 4) + '" text-anchor="end">结合 →</text>');
    out.push('<text class="sc-lab" x="' + (L + 4) + '" y="' + (T + 10) + '">↑ 风险</text>');
    var escaped = 0;
    M.rows.forEach(function (r) {
      var bind = parseFloat(r.bind);
      var cx = x(bind), cy = y(parseFloat(r.risk));
      var out_ = offScale(bind);
      if (out_) escaped++;
      var cls = "pt " + (r.trust ? "ok" : "warn") + (r.control ? " ctl" : "") +
                (out_ ? " off" : "");
      var shape = r.control
        ? '<rect class="' + cls + '" x="' + (cx - 5) + '" y="' + (cy - 5) + '" width="10" height="10" transform="rotate(45 ' + cx + " " + cy + ')"/>'
        : '<circle class="' + cls + '" cx="' + cx + '" cy="' + cy + '" r="' + (o.r || 6) + '"/>';
      // An off-scale point is pinned to the edge with an arrow, and its title
      // carries the true value. Dropping it would hide a row; letting it run
      // past the axis would put a number where the axis says something else.
      var flag = out_
        ? '<text class="pt-off" x="' + (cx + (bind > s.hi ? 7 : -7)) + '" y="' +
          (cy + 4) + '" text-anchor="' + (bind > s.hi ? "start" : "end") + '">' +
          (bind > s.hi ? "\u203A" : "\u2039") + "</text>"
        : '<text class="pt-lab" x="' + (cx + 9) + '" y="' + (cy + 4) + '">' +
          r.id.slice(4) + "</text>";
      out.push("<g><title>" + r.id + " · 结合 " + r.bind + " · 风险 " + r.risk +
        (r.trust ? "" : " · 不可信") + (out_ ? " · 超出刻度，已贴边" : "") +
        "</title>" + shape + flag + "</g>");
    });
    if (escaped) {
      // Top centre: the corners hold "↑ 风险" and "结合 →", and the bottom
      // edge holds the tick labels.
      out.push('<text class="sc-lab off" x="' + ((L + W - R) / 2) + '" y="' +
        (T + 10) + '" text-anchor="middle">' + escaped +
        " 个超出刻度，已贴边</text>");
    }
    out.push("</svg>");
    return out.join("");
  };

  /* structure.js must come before the directions: they read window.STRUCT
     while their own module bodies run, not at render time, so loading it
     afterwards leaves the 2D panels silently empty. geometry.js is
     deliberately NOT in this list -- index.html loads it ahead of this file,
     because the bar values above read window.GEOM at module evaluation time
     and a document.write here would land too late.

     The five earlier directions were style sketches: they showed what a look
     felt like and stopped there. These four share the premise the sketches
     settled on -- the plot is the ground and the data floats on it -- carried
     through to a whole product: real 3D for both the molecule and the pocket,
     a fixed toast region, hover-to-explain, and three distinct empty states. */
  ["structure", "nebula", "orbit", "terrace", "curtain"]
    .forEach(function (id) {
      document.write('<script src="directions/' + id + '.js"><\/script>');
    });
})();
