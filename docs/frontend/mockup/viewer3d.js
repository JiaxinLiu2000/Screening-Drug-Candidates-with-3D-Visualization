/* Two real 3D views, driven by the same geometry the rest of the page uses.

   PRODUCT.md asks for the small molecule and the protein pocket to be visible
   at the same time, each answering a different question: "what is this thing"
   and "why does it stick / why is it harmful". Hand-drawn SVG could do the
   first but not the second -- a 26-residue pocket wrapped around a ligand is
   not readable without rotating it.

   Everything is fed from `window.GEOM`, which `make_geometry.py` produced from
   the real 1M17 structure and a real ETKDG conformer. Nothing here fetches a
   structure: the page is opened over file://, where fetch is blocked, and a
   viewer that silently shows an empty box is worse than one that says why.

   Colours come from the token layer, resolved at init so that switching
   palette or theme repaints the structures too. 3Dmol wants hex strings, and
   a custom property's declared text is not a colour until the browser
   resolves it, so each token is round-tripped through a throwaway element.   */
(function () {
  "use strict";

  var V = (window.VIEW3D = {});

  /* ---------- token plumbing ---------- */

  var probe = null;
  function resolve(token, fallback) {
    if (!probe) {
      probe = document.createElement("span");
      probe.style.display = "none";
      document.body.appendChild(probe);
    }
    probe.style.color = "";
    probe.style.color = "var(" + token + ")";
    var got = getComputedStyle(probe).color;
    if (!got || got === "rgba(0, 0, 0, 0)") return fallback;
    var m = got.match(/-?[\d.]+/g);
    if (!m) return fallback;
    return "#" + m.slice(0, 3).map(function (v) {
      var n = Math.max(0, Math.min(255, Math.round(parseFloat(v))));
      return (n < 16 ? "0" : "") + n.toString(16);
    }).join("");
  }

  /* The structures speak the same colour language as the charts: carbon takes
     the page's own foreground so the molecule reads as part of the document,
     heteroatoms take chart slots. Literal CBN blue/red is deliberately not
     used -- it is unreadable on the dark palettes, and a literal red collides
     with the one colour reserved for "do not trust this". */
  function palette() {
    return {
      fg: resolve("--fg-default", "#1a1a1a"),
      muted: resolve("--fg-muted", "#777777"),
      surface: resolve("--bg-surface", "#ffffff"),
      N: resolve("--chart-1", "#2f5d8c"),
      O: resolve("--chart-5", "#8c5a2f"),
      S: resolve("--chart-3", "#6d7a33"),
      Cl: resolve("--chart-4", "#3f7a6d"),
      F: resolve("--chart-4", "#3f7a6d"),
      Br: resolve("--chart-2", "#7a3f5d"),
      P: resolve("--chart-2", "#7a3f5d"),
      warn: resolve("--sem-warn", "#b36b00"),
      ok: resolve("--sem-ok", "#2f7a4f"),
    };
  }

  function elementColours(pal) {
    return { C: pal.fg, H: pal.muted, N: pal.N, O: pal.O, S: pal.S,
             CL: pal.Cl, F: pal.F, BR: pal.Br, P: pal.P };
  }

  /* ---------- PDB assembly ---------- */

  function pad(s, n, left) {
    s = String(s);
    while (s.length < n) s = left ? " " + s : s + " ";
    return s;
  }

  function fixed(v, w, d) { return pad(Number(v).toFixed(d), w, true); }

  /* 3Dmol reads PDB, and the geometry arrives as plain coordinate lists, so
     the records are written here rather than shipping a second copy of the
     structure in another format. */
  function atomRecord(kind, serial, name, resname, chain, resseq, xyz, element) {
    return kind +
      pad(serial, 5, true) + " " +
      pad(name.length < 4 ? " " + name : name, 4) + " " +
      pad(resname, 3, true) + " " + chain +
      pad(resseq, 4, true) + "    " +
      fixed(xyz[0], 8, 3) + fixed(xyz[1], 8, 3) + fixed(xyz[2], 8, 3) +
      "  1.00  0.00          " + pad(element.toUpperCase(), 2, true);
  }

  function moleculePDB(atoms, bonds, resname) {
    var lines = atoms.map(function (a, i) {
      return atomRecord("HETATM", i + 1, (a.name || a.element + (i + 1)).slice(0, 4),
                        resname, "A", 1, a.xyz, a.element);
    });
    // Explicit CONECT records: the conformer carries its own bond table, and
    // letting 3Dmol guess from distances mis-draws aromatic rings.
    (bonds || []).forEach(function (b) {
      var i = (b.begin != null ? b.begin : b[0]) + 1;
      var j = (b.end != null ? b.end : b[1]) + 1;
      lines.push("CONECT" + pad(i, 5, true) + pad(j, 5, true));
    });
    lines.push("END");
    return lines.join("\n");
  }

  function pocketPDB(atoms) {
    return atoms.map(function (a, i) {
      return atomRecord("ATOM  ", i + 1, (a.name || a.element).slice(0, 4),
                        a.resname || "UNK", "A", a.resseq || 1, a.xyz, a.element);
    }).join("\n") + "\nEND";
  }

  /* ---------- empty states ---------- */

  /* Three different ones, because they mean three different things and a
     single "no data" box teaches the reader nothing about which. */
  var STATES = {
    loading: { icon: "◴", title: "正在摆放原子", body: "几何数据在装载。" },
    noconformer: { icon: "⬡", title: "这个分子没算出三维构象",
                   body: "能给出平面结构，但立体形状没有收敛。下面的平面图是真的。" },
    nopocket: { icon: "⌬", title: "这个蛋白没有可用的口袋结构",
                body: "没有实验解出的复合物，所以画不出「为什么会黏上去」。打分照常。" },
    nolib: { icon: "⚠", title: "三维渲染器没载入",
             body: "vendor/3Dmol-min.js 缺失。平面结构与所有数字不受影响。" },
  };

  function renderState(el, which) {
    var s = STATES[which] || STATES.loading;
    el.innerHTML = "";
    var box = document.createElement("div");
    box.className = "v3-state v3-state-" + which;
    box.innerHTML =
      '<i class="v3-ico"></i><b class="v3-ttl"></b><span class="v3-bod"></span>';
    box.querySelector(".v3-ico").textContent = s.icon;
    box.querySelector(".v3-ttl").textContent = s.title;
    box.querySelector(".v3-bod").textContent = s.body;
    el.appendChild(box);
    return null;
  }

  /* ---------- viewers ---------- */

  function make(el, pal) {
    el.innerHTML = "";
    // 3Dmol measures its container, so it needs one with a real size of its
    // own rather than the caller's flex box.
    var host = document.createElement("div");
    host.className = "v3-canvas";
    el.appendChild(host);
    return window.$3Dmol.createViewer(host, { backgroundColor: pal.surface,
                                              antialias: true });
  }

  /** The submitted molecule: ball-and-stick, optionally tinted per atom by the
      model's own attribution so "which part did the score come from" is
      visible in the same object as "what is this". */
  V.molecule = function (el, opts) {
    opts = opts || {};
    if (!window.$3Dmol) return renderState(el, "nolib");
    var G = window.GEOM;
    var q = G && G.query;
    if (!q || !q.atoms || !q.atoms.length) return renderState(el, "noconformer");

    var pal = palette();
    var viewer = make(el, pal);
    viewer.addModel(moleculePDB(q.atoms, q.bonds, "LIG"), "pdb");

    var colours = elementColours(pal);
    viewer.setStyle({}, {
      stick: { radius: 0.14, colorfunc: function (atom) {
        return colours[(atom.elem || "C").toUpperCase()] || pal.fg; } },
      sphere: { radius: 0.32, colorfunc: function (atom) {
        return colours[(atom.elem || "C").toUpperCase()] || pal.fg; } },
    });

    /* Attribution is drawn as atom size, not as a tint and not as a halo.

       Recolouring would make one channel carry two meanings: the element
       colours are the legend for *what* an atom is, and reusing them for *how
       much it mattered* leaves neither readable. The first attempt drew a
       translucent sphere around each important atom instead -- 3Dmol sorts
       transparency poorly, and measured: the halos rendered in front and
       washed the molecule out completely, leaving a page of faint bubbles
       with no structure visible inside them.

       Size is free: nothing else here uses it. Magnitude only; the signed
       direction is carried by the 2D depiction beside it. */
    /* `per_atom` is an atom x endpoint matrix, not a vector: masking an atom
       moves all twelve endpoint probabilities. Reducing it here would pick a
       summary the rest of the page does not use, so the flat `max_per_atom`
       that make_geometry.py already writes is the source. Measured: treating
       the matrix as a vector made every radius NaN and 3Dmol silently fell
       back to a uniform default, so the figure looked plausible and carried
       no attribution at all. */
    var weights = q.attribution && (q.attribution.max_per_atom ||
      (q.attribution.per_atom && q.attribution.per_atom.map(function (row) {
        return Array.isArray(row)
          ? Math.max.apply(null, row.map(Math.abs)) : Math.abs(row);
      })));
    if (opts.attribution && weights && weights.length === q.atoms.length) {
      var top = Math.max.apply(null, weights.map(Math.abs)) || 1;
      weights.forEach(function (v, i) {
        var s = Math.abs(v) / top;
        if (!isFinite(s)) return;
        viewer.setStyle({ serial: i + 1 }, {
          stick: { radius: 0.14, colorfunc: function (atom) {
            return colours[(atom.elem || "C").toUpperCase()] || pal.fg; } },
          sphere: { radius: 0.24 + 0.48 * s, colorfunc: function (atom) {
            return colours[(atom.elem || "C").toUpperCase()] || pal.fg; } },
        });
      });
    }

    viewer.zoomTo();
    viewer.render();
    if (opts.spin !== false) viewer.spin("y", 0.35);
    return viewer;
  };

  /** The pocket with its co-crystallised ligand: the protein as a cartoon plus
      the lining residues as sticks, so the ligand is seen sitting inside
      something rather than floating. */
  V.pocket = function (el, opts) {
    opts = opts || {};
    if (!window.$3Dmol) return renderState(el, "nolib");
    var G = window.GEOM;
    var p = G && G.pocket;
    if (!p || !p.atoms || !p.atoms.length) return renderState(el, "nopocket");

    var pal = palette();
    var viewer = make(el, pal);

    viewer.addModel(pocketPDB(p.atoms), "pdb");
    viewer.setStyle({}, { stick: { radius: 0.1, color: pal.muted },
                          cartoon: { color: pal.muted, opacity: 0.55 } });

    var lig = G.ligand;
    if (lig && lig.atoms && lig.atoms.length) {
      viewer.addModel(moleculePDB(lig.atoms, lig.bonds, "AQ4"), "pdb");
      var colours = elementColours(pal);
      viewer.setStyle({ model: 1 }, {
        stick: { radius: 0.16, colorfunc: function (atom) {
          return colours[(atom.elem || "C").toUpperCase()] || pal.fg; } },
        sphere: { radius: 0.3, colorfunc: function (atom) {
          return colours[(atom.elem || "C").toUpperCase()] || pal.fg; } },
      });
    }

    viewer.zoomTo();
    viewer.render();
    if (opts.spin !== false) viewer.spin("y", 0.3);
    return viewer;
  };

  /* Directions emit HTML strings, so they cannot call a viewer directly. They
     mark a slot instead -- `<div class="v3" data-v3="molecule">` -- and the
     shell calls this once the page is in the document. Keeps every direction
     declarative and the mounting logic in one place. */
  V.mountAll = function (root) {
    var slots = (root || document).querySelectorAll("[data-v3]");
    var made = [];
    for (var i = 0; i < slots.length; i++) {
      var el = slots[i];
      var kind = el.getAttribute("data-v3");
      var opts = { attribution: el.hasAttribute("data-attribution"),
                   spin: el.getAttribute("data-spin") !== "off" };
      if (kind === "molecule") made.push(V.molecule(el, opts));
      else if (kind === "pocket") made.push(V.pocket(el, opts));
      else made.push(renderState(el, kind));   // an empty state asked for by name
    }
    return made;
  };

  /* Captions, written once here because all four directions show the same two
     structures and each must say where they came from.

     The molecule caption names its aggregation. `max_per_atom` is the largest
     absolute shift across the twelve endpoints when that atom is masked --
     not a sum, not one chosen endpoint -- and a figure that says only
     "attribution" leaves the reader to assume whichever they expected. */
  V.caption = function (which) {
    var G = window.GEOM || {};
    if (which === "molecule") {
      var n = ((G.query || {}).atoms || []).length;
      return {
        title: "投入的分子 · 三维",
        body: n + " 个原子，RDKit ETKDG 算出来的构象。球越大 = 遮住这个原子时，" +
              "12 个毒性终点里变化最大的那个变得越多；颜色只表示元素。",
      };
    }
    var p = G.pocket || {}, l = G.ligand || {};
    return {
      title: "口袋 · 为什么会黏住",
      body: (p.pdb_id || "—") + " 的实验结构，" + ((p.residues || []).length) +
            " 个残基。里面那个小分子是跟着晶体一起解出来的 " + (l.resname || "—") +
            "，不是我们投入的那个。",
    };
  };

  /* Shared styling for both views and all four empty states. Injected once so
     every direction gets the same structure chrome without copying it. */
  V.css = `
.v3 { position: relative; min-height: 0; min-width: 0; overflow: hidden;
      background: var(--bg-surface); }
.v3-canvas { position: absolute; inset: 0; }
.v3-canvas canvas { display: block; }
.v3-state { position: absolute; inset: 0; display: grid; align-content: center;
            justify-items: center; gap: var(--space-2); padding: var(--space-5);
            text-align: center; color: var(--fg-muted); }
.v3-ico { font-style: normal; font-size: var(--fs-2xl); line-height: 1; }
.v3-ttl { font-size: var(--fs-sm); color: var(--fg-default);
          font-weight: var(--fw-medium); }
.v3-bod { font-size: var(--fs-xs); max-width: 34ch; line-height: var(--lh-snug); }
/* The pocket's own absence is the one that changes what the page can claim,
   so it is the only state that borrows the reserved warning colour. */
.v3-state-nopocket .v3-ico, .v3-state-nolib .v3-ico { color: var(--sem-warn); }
.v3-cap { display: flex; gap: var(--space-2); align-items: baseline;
          font-size: var(--fs-2xs); color: var(--fg-muted); }
.v3-cap b { color: var(--fg-default); font-weight: var(--fw-medium); }
`;

  V.injectCSS = function () {
    if (document.getElementById("v3-css")) return;
    var style = document.createElement("style");
    style.id = "v3-css";
    style.textContent = V.css;
    document.head.appendChild(style);
  };
})();
