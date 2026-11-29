/* Renders the real coordinates in geometry.js as SVG.

   Not a decoration: every atom drawn here has coordinates from either
   `data/raw/1M17.pdb` (the EGFR pocket and its co-crystallised AQ4 ligand,
   experimentally determined) or an RDKit ETKDG conformer of the queried
   molecule. Nothing is sketched by hand. Depth is conveyed by painter's
   ordering plus radius and opacity falling off with distance, which is enough
   to read a pocket at this size and needs no WebGL.

   Colours come from the semantic/chart token layer only, so the figures follow
   whichever palette is active. `--sem-warn` appears here for exactly one
   reason: a generated conformer is not a binding pose, and the panel has to
   say so.

   The real application renders these with Mol*; this module exists so the
   mockup can show the same framing and composition without pulling in 2-3 MB
   of viewer. */
(function () {
  "use strict";

  var S = (window.STRUCT = {});

  /* ---- geometry -------------------------------------------------- */

  function centroid(points) {
    var c = [0, 0, 0];
    points.forEach(function (p) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; });
    return [c[0] / points.length, c[1] / points.length, c[2] / points.length];
  }

  /* Orientation by principal axes.

     Hand-picked yaw/pitch worked for one molecule and failed for the next:
     the attribution panel happened to look straight down a ring, which
     collapsed it to a line. Diagonalising the coordinate covariance instead
     puts the two widest directions of whatever is being drawn onto the screen
     axes, so every structure is shown near its broadest profile. Fully
     deterministic -- same input, same figure, every reload. */
  function principalAxes(points) {
    var n = points.length, c = centroid(points);
    var cov = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    points.forEach(function (p) {
      var d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
      for (var i = 0; i < 3; i++)
        for (var j = 0; j < 3; j++) cov[i][j] += d[i] * d[j] / n;
    });

    // Jacobi rotations; a 3x3 symmetric matrix converges in a few sweeps.
    var V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    for (var sweep = 0; sweep < 24; sweep++) {
      var p = 0, q = 1, best = Math.abs(cov[0][1]);
      if (Math.abs(cov[0][2]) > best) { p = 0; q = 2; best = Math.abs(cov[0][2]); }
      if (Math.abs(cov[1][2]) > best) { p = 1; q = 2; best = Math.abs(cov[1][2]); }
      if (best < 1e-10) break;
      var theta = 0.5 * Math.atan2(2 * cov[p][q], cov[q][q] - cov[p][p]);
      var ct = Math.cos(theta), st = Math.sin(theta);
      for (var k = 0; k < 3; k++) {
        var akp = cov[k][p], akq = cov[k][q];
        cov[k][p] = ct * akp - st * akq;
        cov[k][q] = st * akp + ct * akq;
      }
      for (k = 0; k < 3; k++) {
        var apk = cov[p][k], aqk = cov[q][k];
        cov[p][k] = ct * apk - st * aqk;
        cov[q][k] = st * apk + ct * aqk;
        var vkp = V[k][p], vkq = V[k][q];
        V[k][p] = ct * vkp - st * vkq;
        V[k][q] = st * vkp + ct * vkq;
      }
    }

    var order = [0, 1, 2].sort(function (a, b) { return cov[b][b] - cov[a][a]; });
    var axes = order.map(function (i) { return [V[0][i], V[1][i], V[2][i]]; });
    // Sign first: an eigenvector is only defined up to sign, so without this
    // the same molecule can come out upside down between runs.
    axes = axes.map(function (v) {
      var lead = v[0] || v[1] || v[2];
      return lead < 0 ? [-v[0], -v[1], -v[2]] : v;
    });
    // Then handedness. Flipping each axis independently can leave a
    // left-handed frame, which mirrors the structure -- and a mirrored
    // molecule is a different stereoisomer. Rebuilding the third axis as the
    // cross product of the first two makes a mirror image impossible.
    axes[2] = [
      axes[0][1] * axes[1][2] - axes[0][2] * axes[1][1],
      axes[0][2] * axes[1][0] - axes[0][0] * axes[1][2],
      axes[0][0] * axes[1][1] - axes[0][1] * axes[1][0],
    ];
    return axes;
  }

  // A small extra tilt on top of the principal frame, so rings read as rings
  // rather than as perfectly flat outlines.
  function rotator(axes, tiltDeg) {
    var t = (tiltDeg || 0) * Math.PI / 180;
    var ct = Math.cos(t), st = Math.sin(t);
    return function (p) {
      var x = p[0] * axes[0][0] + p[1] * axes[0][1] + p[2] * axes[0][2];
      var y = p[0] * axes[1][0] + p[1] * axes[1][1] + p[2] * axes[1][2];
      var z = p[0] * axes[2][0] + p[1] * axes[2][1] + p[2] * axes[2][2];
      return [x, y * ct - z * st, y * st + z * ct];
    };
  }

  /* Orthographic projection into a viewBox.

     `orient` chooses what the principal frame is computed from: usually the
     subject rather than everything on screen, so adding pocket wall atoms
     around a ligand does not swing the view off the ligand. */
  function projector(opts) {
    var rot = rotator(principalAxes(opts.orient || opts.points),
                      opts.tilt == null ? 18 : opts.tilt);
    var origin = opts.origin;
    var rotated = opts.points.map(function (p) {
      return rot([p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]]);
    });
    var spanX = 1e-6, spanY = 1e-6, zlo = Infinity, zhi = -Infinity;
    rotated.forEach(function (p) {
      spanX = Math.max(spanX, Math.abs(p[0]));
      spanY = Math.max(spanY, Math.abs(p[1]));
      zlo = Math.min(zlo, p[2]); zhi = Math.max(zhi, p[2]);
    });
    // Fit each axis against the space that axis actually has. Taking one
    // span (the larger of the two) against `min(w, h)` left a pocket that is
    // wide and flat drawn at about a quarter of the panel, with most of the
    // width empty.
    var pad = opts.pad == null ? 10 : opts.pad;
    var scale = Math.min((opts.w / 2 - pad) / spanX,
                         (opts.h / 2 - pad) / spanY);
    if (opts.scale) scale = opts.scale;
    return {
      scale: scale,
      zlo: zlo, zhi: zhi,
      at: function (p) {
        var r = rot([p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]]);
        return {
          x: opts.w / 2 + r[0] * scale,
          y: opts.h / 2 - r[1] * scale,
          z: r[2],
          // 0 at the back, 1 at the front
          depth: zhi === zlo ? 1 : (r[2] - zlo) / (zhi - zlo),
        };
      },
    };
  }

  /* ---- drawing helpers -------------------------------------------- */

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  // Element -> chart series slot. Chart colours, never semantic ones: an
  // oxygen is not an error.
  var ELEMENT_SLOT = { C: null, N: "var(--chart-1)", O: "var(--chart-5)",
                       S: "var(--chart-6)", F: "var(--chart-4)",
                       CL: "var(--chart-4)", BR: "var(--chart-6)",
                       P: "var(--chart-2)" };

  function bondsOf(atoms, bonds, proj, cls) {
    return bonds.map(function (b) {
      var a = proj.at(atoms[b[0]].xyz), c = proj.at(atoms[b[1]].xyz);
      var d = (a.depth + c.depth) / 2;
      return { z: (a.z + c.z) / 2, svg:
        '<line class="' + cls + '" x1="' + a.x.toFixed(1) + '" y1="' + a.y.toFixed(1) +
        '" x2="' + c.x.toFixed(1) + '" y2="' + c.y.toFixed(1) +
        '" stroke-width="' + (1.1 + d * 1.5).toFixed(2) +
        '" opacity="' + (0.35 + d * 0.65).toFixed(2) + '"/>' };
    });
  }

  function atomsOf(atoms, proj, cls, colourFn, radiusFn) {
    return atoms.map(function (a, i) {
      var p = proj.at(a.xyz);
      var fill = colourFn ? colourFn(a, i) : (ELEMENT_SLOT[a.element] || "");
      var r = (radiusFn ? radiusFn(a, i) : 2.6) * (0.68 + p.depth * 0.46);
      return { z: p.z, svg:
        '<circle class="' + cls + (fill ? "" : " c") + '" cx="' + p.x.toFixed(1) +
        '" cy="' + p.y.toFixed(1) + '" r="' + r.toFixed(2) + '"' +
        (fill ? ' fill="' + fill + '"' : "") +
        ' opacity="' + (0.4 + p.depth * 0.6).toFixed(2) + '"/>' };
    });
  }

  function paint(parts) {
    // Painter's algorithm: far things first, so near atoms occlude.
    return parts.sort(function (a, b) { return a.z - b.z; })
      .map(function (p) { return p.svg; }).join("");
  }

  /* ---- panel 1: why it binds --------------------------------------
     The pocket wall as a wireframe, with the crystallographic ligand inside
     it. This is the only honest answer the project owns to "why does it bind
     here": a cavity of this shape, with these residues facing it, holding a
     molecule of this shape. */
  S.pocket = function (o) {
    o = o || {};
    var G = window.GEOM;
    if (!G) return '<p class="st-missing">geometry.js 未载入</p>';
    var W = o.w || 560, H = o.h || 420;
    var pocket = G.pocket.atoms, lig = G.ligand.atoms;
    var all = pocket.concat(lig).map(function (a) { return a.xyz; });
    var ligPts = lig.map(function (a) { return a.xyz; });
    // Oriented on the ligand, not on the wall: the ligand is the subject, and
    // letting 211 wall atoms vote would swing the view away from it.
    var proj = projector({ points: all, origin: centroid(ligPts),
                           orient: ligPts, w: W, h: H,
                           tilt: o.tilt == null ? 20 : o.tilt, pad: 26 });

    // Pocket bonds within a residue only: cross-residue lines would draw a
    // backbone that is not there at this cut.
    var byRes = {};
    pocket.forEach(function (a, i) {
      var k = a.resname + a.resseq;
      (byRes[k] = byRes[k] || []).push(i);
    });
    var parts = [];
    Object.keys(byRes).forEach(function (k) {
      var idx = byRes[k];
      for (var i = 0; i < idx.length; i++) {
        for (var j = i + 1; j < idx.length; j++) {
          var p = pocket[idx[i]].xyz, q = pocket[idx[j]].xyz;
          var d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
          if (d > 1.75) continue;
          var A = proj.at(p), B = proj.at(q);
          parts.push({ z: (A.z + B.z) / 2 - 100, svg:
            '<line class="st-wall" x1="' + A.x.toFixed(1) + '" y1="' + A.y.toFixed(1) +
            '" x2="' + B.x.toFixed(1) + '" y2="' + B.y.toFixed(1) +
            '" opacity="' + (0.18 + A.depth * 0.42).toFixed(2) + '"/>' });
        }
      }
    });

    // The bound ligand, drawn solid and in front: it is the subject.
    bondsOf(lig, G.ligand.bonds, proj, "st-bond").forEach(function (p) {
      parts.push({ z: p.z + 100, svg: p.svg });
    });
    atomsOf(lig, proj, "st-atom", null, function () { return 3.1; })
      .forEach(function (p) { parts.push({ z: p.z + 101, svg: p.svg }); });

    var labels = (o.labels === false) ? "" : G.pocket.residues.slice(0, 4)
      .map(function (r) {
        var atoms = pocket.filter(function (a) {
          return a.resseq === r.resseq && a.name === "CA";
        });
        if (!atoms.length) return "";
        var p = proj.at(atoms[0].xyz);
        return '<text class="st-res" x="' + (p.x + 5).toFixed(1) + '" y="' +
          (p.y - 4).toFixed(1) + '">' + esc(r.resname + r.resseq) + "</text>";
      }).join("");

    return '<svg class="st" viewBox="0 0 ' + W + " " + H +
      '" role="img" aria-label="EGFR ATP 口袋与共晶配体">' +
      paint(parts) + labels + "</svg>";
  };

  /* ---- panel 2: why it is flagged ---------------------------------
     The queried molecule's own conformer, each atom shaded by how much the
     toxicity model leans on it. Attribution is real (single-atom masking,
     from the backend) and indexed to this exact atom order. */
  S.attribution = function (o) {
    o = o || {};
    var G = window.GEOM;
    if (!G) return '<p class="st-missing">geometry.js 未载入</p>';
    var W = o.w || 560, H = o.h || 420;
    var q = G.query, atoms = q.atoms;
    var per = (q.attribution && q.attribution.max_per_atom) || [];
    var peak = per.reduce(function (m, v) { return Math.max(m, Math.abs(v)); }, 1e-6);
    var pts = atoms.map(function (a) { return a.xyz; });
    var proj = projector({ points: pts, origin: centroid(pts), w: W, h: H,
                           tilt: o.tilt == null ? 22 : o.tilt, pad: 34 });

    var parts = bondsOf(atoms, q.bonds, proj, "st-bond");
    atomsOf(atoms, proj, "st-hot", function (a, i) {
      var v = Math.abs(per[i] || 0) / peak;
      // One hue, varying weight. A diverging scale would need a second
      // reserved colour and the reserved colours are spoken for. The floor is
      // 20%, not 0: an atom the model ignores still has to be visible as an
      // atom, otherwise the structure reads as having holes in it.
      return "color-mix(in oklab, var(--chart-2) " +
        (20 + v * 80).toFixed(0) + "%, var(--bg-surface))";
    }, function (a, i) {
      return 3.2 + 4.4 * (Math.abs(per[i] || 0) / peak);
    }).forEach(function (p) { parts.push(p); });

    // Ring the three the caption names, so "the heaviest is atom 23" can
    // actually be found in the picture rather than just asserted next to it.
    S.topAtoms(3).forEach(function (t, rank) {
      if (!atoms[t.i]) return;
      var p = proj.at(atoms[t.i].xyz);
      parts.push({ z: 1e6 + rank, svg:
        '<circle class="st-pick" cx="' + p.x.toFixed(1) + '" cy="' +
        p.y.toFixed(1) + '" r="10"/>' +
        '<text class="st-pick-l" x="' + (p.x + 12).toFixed(1) + '" y="' +
        (p.y - 8).toFixed(1) + '">' + (t.i + 1) + "</text>" });
    });

    return '<svg class="st" viewBox="0 0 ' + W + " " + H +
      '" role="img" aria-label="逐原子归因">' + paint(parts) + "</svg>";
  };

  /* Top contributing atoms, for the caption under panel 2. */
  S.topAtoms = function (n) {
    var G = window.GEOM;
    if (!G) return [];
    var per = (G.query.attribution && G.query.attribution.max_per_atom) || [];
    return per.map(function (v, i) {
      return { i: i, v: v, element: G.query.atoms[i] ? G.query.atoms[i].element : "?" };
    }).sort(function (a, b) { return Math.abs(b.v) - Math.abs(a.v); })
      .slice(0, n || 3);
  };

  /* The backend's own 2D depiction, adapted to the panel. Taking the real SVG
     rather than redrawing the graph keeps the 2D and the attribution indices
     in step; both describe the same RDKit molecule.

     RDKit writes its colours inline, which beats any stylesheet, so they are
     rewritten here rather than overridden in CSS:
       - the opaque white background rect is dropped, otherwise the figure
         stays a white card on a dark palette
       - the black skeleton becomes currentColor, so it follows the page
       - heteroatoms are mapped onto the same chart tokens the 3D panel uses,
         so an oxygen is the same colour in both figures

     Keeping RDKit's literal blue and red was the first instinct, since
     element colouring is an old reading convention. Two things outweighed it:
     a hard-coded #0000FF is close to unreadable on the dark palettes, and a
     literal red inside the figure reads as the reserved danger colour to an
     audience that was told red means "this broke". The non-expert reader this
     interface is built for does not know the convention anyway. */
  var SVG_ELEMENT_COLOURS = [
    [/#0000FF/g, "var(--chart-1)"],   // N
    [/#FF0000/g, "var(--chart-5)"],   // O
    [/#CCCC00/g, "var(--chart-6)"],   // S
    [/#33CCCC/g, "var(--chart-4)"],   // F
    [/#00CC00/g, "var(--chart-4)"],   // Cl
    [/#FF8000/g, "var(--chart-2)"],   // P, Br
  ];

  S.depiction = function () {
    var G = window.GEOM;
    if (!G || !G.query.svg) return '<p class="st-missing">2D 图未载入</p>';
    var out = G.query.svg
      .replace(/<\?xml[^>]*\?>/, "")
      .replace(/<rect[^>]*fill:#FFFFFF[^>]*>\s*<\/rect>/i, "")
      .replace(/<rect[^>]*fill:#FFFFFF[^>]*\/>/i, "")
      .replace(/stroke:#000000/g, "stroke:currentColor")
      .replace(/fill:#000000/g, "fill:currentColor");
    SVG_ELEMENT_COLOURS.forEach(function (pair) {
      out = out.replace(pair[0], pair[1]);
    });
    return out
      .replace(/<svg /, '<svg class="st-2d" preserveAspectRatio="xMidYMid meet" ')
      .replace(/width='[^']*'/, "").replace(/height='[^']*'/, "")
      .replace(/width="[^"]*"/, "").replace(/height="[^"]*"/, "");
  };
})();
