/*
 * 方案原型共用的运行时。每个方向只管长相，数字一律从这里拿，
 * 这样六个方向读到的是同一批分子、同一个门限、同一种排序。
 *
 * 依赖 window.DATA（shared/data.js，后端真实快照）。
 * 不依赖任何库；3Dmol 由 P.mount3D 按需注入 vendor/3Dmol-min.js。
 */
(function () {
  // 记下自己的地址：3Dmol 的路径相对它算，方向页放在几层目录下都不用改。
  const SELF = document.currentScript.src;
  const D = window.DATA;
  if (!D) throw new Error("shared/data.js 没有先加载");

  const qs = new URLSearchParams(location.search);
  const store = {
    get(k, d) {
      try { const v = localStorage.getItem("proto." + k); return v === null ? d : JSON.parse(v); }
      catch { return d; }
    },
    set(k, v) { try { localStorage.setItem("proto." + k, JSON.stringify(v)); } catch { /* 隐私模式 */ } },
  };

  /* ------------------------------------------------------------ 配色 */
  // 画廊通过 ?palette= 指定；单独打开时用方向自己声明的默认值。
  function applyPalette(fallback) {
    const id = qs.get("palette") || fallback || "silica";
    document.documentElement.dataset.palette = id;
    return id;
  }

  /* ------------------------------------------------------------ 靶点 */
  const targets = D.targets.targets.slice().sort((a, b) => b.measured - a.measured);
  const target = D.targets.targets.find((t) => t.accession === D.screen.target_id);

  /* ------------------------------------------------------------ 门限与信任 */
  // 不持久化：六个方向同源，存进 localStorage 会让在一个方向里调到 0.9 的门限
  // 跟到另一个方向里，评审时看到一屏空表还以为是那个方向坏了。
  let threshold = Number(qs.get("t") || 0.4);
  const listeners = new Set();

  function setThreshold(t) {
    threshold = Math.round(Math.min(0.9, Math.max(0, t)) * 100) / 100;
    listeners.forEach((f) => f(threshold));
  }
  function onChange(f) { listeners.add(f); return () => listeners.delete(f); }

  // 后端在 0.4 下判过一次 in_domain；门限一变，按同一个 nn_tanimoto 在本地重判，
  // 规则与后端一致：相似度 ≥ 门限即域内。
  function judge(app) {
    if (!app) return null;
    return { sim: app.nn_tanimoto, ok: app.nn_tanimoto >= threshold, advice: app.advice };
  }

  const ENDPOINT_ZH = {
    "NR-AR": "雄激素受体", "NR-AR-LBD": "雄激素受体（配体结合域）", "NR-AhR": "芳烃受体",
    "NR-Aromatase": "芳香化酶", "NR-ER": "雌激素受体", "NR-ER-LBD": "雌激素受体（配体结合域）",
    "NR-PPAR-gamma": "PPAR-γ", "SR-ARE": "氧化应激", "SR-ATAD5": "DNA 损伤（ATAD5）",
    "SR-HSE": "热休克", "SR-MMP": "线粒体膜电位", "SR-p53": "DNA 损伤（p53）",
  };

  const SEGMENT = { measured: "主体", filler: "补足", control: "对照" };

  function rows() {
    return D.screen.rows.map((r) => {
      const tox = judge(r.applicability_toxicity);
      const aff = judge(r.applicability_affinity);
      const probs = r.toxicity_calibrated || r.toxicity_raw;
      let topEp = null;
      for (const [k, v] of Object.entries(probs || {})) {
        if (v != null && (topEp === null || v > probs[topEp])) topEp = k;
      }
      return {
        i: r.input_index,
        id: "M" + String(r.input_index + 1).padStart(2, "0"),
        smiles: r.smiles,
        error: r.error,
        bind: r.affinity_kiba_score,
        risk: r.toxicity_risk_max,
        topEndpoint: topEp,
        topEndpointZh: topEp ? ENDPOINT_ZH[topEp] : null,
        probs,
        tox, aff,
        trusted: !r.error && !!tox && tox.ok && (!aff || aff.ok),
        failedSides: [tox && !tox.ok ? "tox" : null, aff && !aff.ok ? "aff" : null].filter(Boolean),
        segment: r.origin || "measured",
        segmentZh: SEGMENT[r.origin] || "主体",
        note: r.note || null,
        measured: r.measured_affinity,
        fold: r.fold,
        desc: r.descriptors,
        raw: r,
      };
    });
  }

  /** 可信在上；对照永远最后一组；每组内按 key 排。 */
  function ranked(key = "bind", list = rows()) {
    const val = {
      bind: (r) => -(r.bind ?? -Infinity),
      risk: (r) => r.risk ?? Infinity,
      dist: (r) => -(Math.min(r.tox?.sim ?? 0, r.aff?.sim ?? 1)),
      input: (r) => r.i,
    }[key];
    const group = (r) => (r.segment === "control" ? 2 : r.trusted ? 0 : 1);
    const out = list.slice().sort((a, b) => group(a) - group(b) || val(a) - val(b) || a.i - b.i);
    out.forEach((r, n) => { r.rank = n + 1; });
    return out;
  }

  function tally(list = rows()) {
    return {
      n: list.length,
      trusted: list.filter((r) => r.trusted).length,
      toxOut: list.filter((r) => r.tox && !r.tox.ok).length,
      affOut: list.filter((r) => r.aff && !r.aff.ok).length,
      failed: list.filter((r) => r.error).length,
      controls: list.filter((r) => r.segment === "control").length,
    };
  }

  /** 一句话说清这一行哪边不过、差多少。 */
  function why(r) {
    if (r.error) return "没认出这个分子";
    const parts = [];
    if (r.tox && !r.tox.ok) parts.push(`毒性侧 ${fmt(r.tox.sim, 2)} < ${fmt(threshold, 2)}`);
    if (r.aff && !r.aff.ok) parts.push(`结合侧 ${fmt(r.aff.sim, 2)} < ${fmt(threshold, 2)}`);
    return parts.length ? parts.join("，") + "：离训练集太远，别信" : "两侧都在训练集附近";
  }

  function detail(r) { return D.molecules[r.smiles] || null; }

  /* ------------------------------------------------------------ 格式 */
  function fmt(v, d = 2) {
    return v == null || Number.isNaN(v) ? "—" : Number(v).toFixed(d);
  }
  function pct(v, d = 0) { return v == null ? "—" : (v * 100).toFixed(d) + "%"; }

  /** 结合分数在参照分布上的位置（0–1），轴取实测 p1–p99。 */
  function bindPos(v) {
    const { p1, p99 } = D.axis;
    return v == null ? null : Math.min(1, Math.max(0, (v - p1) / (p99 - p1)));
  }

  /* ------------------------------------------------------------ 路由 */
  // 三个页面同一个文件：#submit / #results / #molecule[/<i>]。画廊用 hash 切页。
  function route() {
    const [page = "submit", arg] = location.hash.replace(/^#\/?/, "").split("/");
    return { page, arg: arg == null ? null : Number(arg) };
  }
  function onRoute(f) { window.addEventListener("hashchange", () => f(route())); f(route()); }
  function go(page, arg) { location.hash = arg == null ? page : `${page}/${arg}`; }

  /* ------------------------------------------------------------ 3D */
  let mol3d = null;
  function load3Dmol() {
    if (window.$3Dmol) return Promise.resolve(window.$3Dmol);
    mol3d ??= new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = new URL("../vendor/3Dmol-min.js", SELF).href;
      s.onload = () => res(window.$3Dmol);
      s.onerror = rej;
      document.head.appendChild(s);
    });
    return mol3d;
  }

  /**
   * EGFR 口袋（1M17 晶体结构 + 共晶配体 AQ4）。需要走 http（fetch 读 data/）。
   * 只有 EGFR 有本地结构；方向页对其他蛋白应显示中性说明，不调这个。
   */
  async function mountPocket(el) {
    const $3Dmol = await load3Dmol();
    const base = new URL("../data/", SELF).href;
    const [pdb, sdf] = await Promise.all([
      fetch(base + "1M17_receptor.pdb").then((r) => r.text()),
      fetch(base + "1M17_ligand.sdf").then((r) => r.text()),
    ]);
    const css = getComputedStyle(el);
    const bg = css.getPropertyValue("--v3-bg").trim() || css.getPropertyValue("--surface").trim() || "#ffffff";
    const ink = css.getPropertyValue("--ink-3").trim() || "#888888";
    const accent = css.getPropertyValue("--accent").trim() || "#3355aa";
    el.innerHTML = "";
    const v = $3Dmol.createViewer(el, { backgroundColor: bg, antialias: true });
    const rec = v.addModel(pdb, "pdb");
    rec.setStyle({}, { cartoon: { color: ink, opacity: 0.5 } });
    // 接触残基来自 receptors/1M17_pocket.json（离配体 ≤ 5 Å 的 20 个）。
    const resi = D.pocket.contact_residues.map((c) => c.seqid);
    rec.setStyle({ resi }, { cartoon: { color: ink, opacity: 0.5 }, stick: { radius: 0.12, color: ink } });
    const lig = v.addModel(sdf, "sdf");
    lig.setStyle({}, { stick: { radius: 0.2, color: accent } });
    v.zoomTo({ model: lig }); v.zoom(0.75); v.render();
    el.dataset.state = "ready";
    return v;
  }

  /**
   * 把一个分子的 RDKit 构象画进 el。颜色从 CSS 变量取，换配色会跟着变。
   * style: "stick" | "sphere"；返回 viewer，方向自己决定要不要转。
   */
  async function mount3D(el, r, { style = "stick", spin = false } = {}) {
    const d = detail(r);
    if (!d || !d.molblock) { el.dataset.state = "none"; return null; }
    const $3Dmol = await load3Dmol();
    const css = getComputedStyle(el);
    const bg = css.getPropertyValue("--v3-bg").trim() || css.getPropertyValue("--surface").trim() || "#ffffff";
    el.innerHTML = "";
    const v = $3Dmol.createViewer(el, { backgroundColor: bg, antialias: true });
    v.addModel(d.molblock, "sdf");
    v.setStyle({}, style === "sphere" ? { sphere: { scale: 0.32 }, stick: { radius: 0.12 } } : { stick: { radius: 0.16 } });
    v.zoomTo(); v.render();
    if (spin && !matchMedia("(prefers-reduced-motion: reduce)").matches) v.spin("y", 0.6);
    el.dataset.state = "ready";
    return v;
  }

  window.P = {
    D, store, applyPalette, targets, target,
    get threshold() { return threshold; }, setThreshold, onChange,
    rows, ranked, tally, why, detail, ENDPOINT_ZH,
    fmt, pct, bindPos, axis: D.axis, abstention: D.abstention,
    route, onRoute, go, mount3D, mountPocket, sample: D.sample,
    // 原型里没有证据页；链到正在跑的真应用，新标签页打开。
    evidenceHref: () => "http://127.0.0.1:18732/",
    reduced: () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  };
})();
