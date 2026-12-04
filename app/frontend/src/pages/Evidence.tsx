/**
 * 证据：模型凭什么该被这样用。
 *
 * 应用其它页面只展示模型的**输出**。这一页展示九项测量，每项一张图，回答
 * 「我们做了什么测量、测出了什么」。顺序本身是内容：后一节依赖前一节的结论，
 * 所以不要按"哪张图好看"重排。
 *
 * 数据来自构建期烘进来的 `/evidence.json`（见 `evidence-plugin.ts`），不走后端。
 * 每一节独立校验：缺哪一节，只有那一节显示空态，其余照常。
 *
 * 图注里的每一个数字都从数据读，不手写。有两处图注的论断和数据对不上时，
 * 图注按数据改写而不是照抄（5.1 的「几乎没有样本越过 0.40」、5.3 的「始终小于
 * 抖动」）：一张图旁边写着和图相反的话，比没有图注更糟。
 */

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { Decode, Disclosure, LockRing } from "../ui/hud";
import {
  EMPTY_EVIDENCE,
  gapWithinJitter,
  histogram,
  interp,
  crossings,
  loadEvidence,
  median,
  overJitter,
  ranks,
  spreadLabels,
  type AbstentionData,
  type CalibrationData,
  type CurveTask,
  type CurvesData,
  type Evidence,
  type ExternalData,
  type ModalityData,
  type RepresentationData,
  type SeedsData,
  type SpaceData,
  type SplitsData,
} from "../lib/evidence";
import { EVIDENCE } from "../i18n/evidence";
import { useLang, useT } from "../lib/i18n";
import { endpointName } from "../i18n/common";
import { EVIDENCE_IDS, href, useNavigate, useRoute, type EvidenceId } from "../lib/route";
import {
  Chart,
  Figure,
  Legend,
  Scrub,
  f4,
  lin,
  signed,
  ticks,
  useReadout,
} from "../ui/evChart";

/** 序列 1、2 用图表令牌；3 以后的灰在两套配色里对 --surface 都不到 3:1，改用 --ink-3 再靠线型/图案区分。 */
const C = (n: number) => (n >= 3 ? "var(--ink-3)" : `var(--chart-${n})`);

/** 节编号：与各节说明里引用的「5.2」「5.3」对应，顺序即页面顺序。名称在字典里。 */
const NUM: Record<EvidenceId, string> = {
  space: "5.1",
  splits: "5.2",
  curves: "5.3",
  abstention: "5.4",
  calibration: "5.5",
  modality: "5.6",
  seeds: "5.7",
  external: "5.8",
  representation: "5.9",
};

/** 一节：图号 → h2 → 图 → 图注 → 出处行。缺数据时中间换成空态，标题和出处照留。 */
function Sec({
  id,
  title,
  source,
  empty,
  children,
}: {
  id: EvidenceId;
  title: string;
  source: string;
  empty: boolean;
  children: ReactNode;
}) {
  const t = useT(EVIDENCE);
  const ref = useRef<HTMLElement>(null);
  // 进入视口一次：之后标题解码、图描出/长出/落位、扫描线才开始（CSS 靠 data-pending 暂停）。
  // 不用 animation-timeline: view()——它随滚动来回播放，而这里要的是「第一次看到时画一次」。
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return (
    <section ref={ref} className="ev-sec hud" id={id} aria-labelledby={`${id}-h`} data-pending={seen ? undefined : ""}>
      {/* 节号 + 节名：这一页的节是有顺序的，所以编号是真信息；放在标题上方的草绿小标签里 */}
      <span className="eyebrow ev-eyebrow" aria-hidden="true">
        {t.fig(NUM[id])} · {t.rail[id]}
      </span>
      {/* 焦点给标题而不是整张卡：读屏器从标题往下读，不会先把整节读一遍 */}
      <h2 id={`${id}-h`} tabIndex={-1}>
        {seen ? <Decode text={title} /> : <span className="ev-hold">{title}</span>}
      </h2>
      {empty ? <p className="ev-empty">{t.empty}</p> : children}
      <p className="ev-source">
        <span className="label">{t.source}</span>
        <span translate="no">{source}</span>
      </p>
    </section>
  );
}

/** 一行关键数字（模板「Four Numbers That Matter」）：小灰标签 → 大号 DIN 数字 + 草绿单位 → 细线上的粗段 → 一行说明。 */
interface KpiItem {
  label: string;
  value: string;
  unit?: string;
  /** 粗段占细线的比例（0–1），比例尺在 `note` 里写明；null = 这个量在该比例尺上画不出来（如负数），只画轨道，不画粗段 */
  frac: number | null;
  ctx: string;
}
/** 把 v 放到 0–max 的比例尺上；落在区间外（负数、超过满柱）返回 null，不悄悄截成 0 或满。 */
const onScale = (v: number, max = 1) => (v >= 0 && v <= max ? v / max : null);
function Kpis({ items, note }: { items: KpiItem[]; note: string }) {
  return (
    <div className="ev-kpi-set">
      <ul className="ev-kpis">
        {items.map((k, i) => (
          <li key={k.label} className="ev-kpi">
            <span className="label">{k.label}</span>
            <span className="ev-kpi-v">
              {k.value}
              {k.unit && <span className="ev-kpi-u">{k.unit}</span>}
            </span>
            {/* 第一项是领头数字：草绿粗段；其余墨色 */}
            <span className="ev-kpi-bar" data-lead={i === 0 ? "" : undefined} style={{ "--f": k.frac ?? 0, "--i": i } as CSSProperties} aria-hidden="true" />
            <span className="ev-kpi-ctx">{k.ctx}</span>
          </li>
        ))}
      </ul>
      <p className="ev-kpi-note">{note}</p>
    </div>
  );
}

/** 减少动效偏好下滚动直接跳。 */
const REDUCED = "(prefers-reduced-motion: reduce)";

/** 滚到某一节并把焦点交给它的标题。到达页面时直接跳：从顶上平滑滚两千多像素既慢又容易被布局变化打断。 */
function goTo(id: EvidenceId, smooth: boolean) {
  const sec = document.getElementById(id);
  if (!sec) return;
  sec.scrollIntoView({ block: "start", behavior: smooth && !window.matchMedia(REDUCED).matches ? "smooth" : "auto" });
  document.getElementById(`${id}-h`)?.focus({ preventScroll: true });
}

export function EvidencePage() {
  const [ev, setEv] = useState<Evidence | null>(null);
  const t = useT(EVIDENCE);
  const navigate = useNavigate();
  const route = useRoute();
  const anchor = route.name === "evidence" ? route.id : null;
  const [current, setCurrent] = useState<EvidenceId>(EVIDENCE_IDS[0]);
  const navRef = useRef<HTMLElement | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  // 点索引后的一小段时间里，滚动监听不改高亮，免得平滑滚动途中高亮一路闪过中间几节。
  const lockUntil = useRef(0);
  // 数据到了以后是否已经落过一次锚：第一次（到达）瞬移，之后（点索引）才平滑
  const landed = useRef(false);

  useEffect(() => {
    const ctl = new AbortController();
    loadEvidence(ctl.signal)
      .then(setEv)
      // 整个文件取不到：九节都落空态，而不是一个空白页。
      .catch((e: unknown) => {
        if (!(e instanceof DOMException && e.name === "AbortError")) setEv(EMPTY_EVIDENCE);
      });
    return () => ctl.abort();
  }, []);

  // 路由 #/evidence/<id> 指到哪一节就滚到哪一节，数据画出来之后才有锚点。
  useEffect(() => {
    if (!ev || anchor === null || !EVIDENCE_IDS.includes(anchor)) return;
    lockUntil.current = performance.now() + 900;
    setCurrent(anchor);
    const arriving = !landed.current;
    landed.current = true;
    goTo(anchor, !arriving);
    if (!arriving) return;
    // 到达时图表还会按量到的宽度重排一两次、字体也可能晚到，节首会漂走：
    // 在 1 秒内几次校正，用户一动手（滚轮/触摸/按键）就停。
    let moved = false;
    const stop = () => {
      moved = true;
    };
    const evts = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
    for (const t of evts) window.addEventListener(t, stop, { passive: true, once: true });
    const timers = [80, 250, 600, 1000].map((ms) =>
      window.setTimeout(() => {
        const el = document.getElementById(anchor);
        if (!moved && el) el.scrollIntoView({ block: "start", behavior: "auto" });
      }, ms),
    );
    return () => {
      timers.forEach(window.clearTimeout);
      for (const t of evts) window.removeEventListener(t, stop);
    };
  }, [ev, anchor]);

  // 滚动监听：高亮「顶边已越过阅读线的最后一节」，并把阅读进度写给左栏（直接写 CSS 变量，不触发渲染）。
  useEffect(() => {
    if (!ev) return;
    let raf = 0;
    const tick = () => {
      raf = 0;
      // 阅读线要落在节首锚点之下，否则窄屏上点进去的那一节会被判成上一节。
      // 锚点位置 = html 的 scroll-padding-top + 节自己的 scroll-margin-top，两者是相加的
      const first = document.getElementById(EVIDENCE_IDS[0]);
      const sm = (first ? parseFloat(getComputedStyle(first).scrollMarginTop) || 0 : 0) + (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0);
      const line = Math.max(sm + 24, Math.min(160, window.innerHeight * 0.3));
      let at = 0;
      const rects = EVIDENCE_IDS.map((id) => document.getElementById(id)?.getBoundingClientRect() ?? null);
      rects.forEach((r, i) => {
        if (r && r.top <= line) at = i;
      });
      // 滚到底时最后一节再短也要亮：它的顶边可能永远到不了阅读线
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) at = EVIDENCE_IDS.length - 1;
      const r = rects[at];
      const frac = r ? Math.min(1, Math.max(0, (line - r.top) / Math.max(1, r.height))) : 0;
      railRef.current?.style.setProperty("--p", ((at + frac) / EVIDENCE_IDS.length).toFixed(4));
      if (performance.now() < lockUntil.current) return;
      setCurrent(EVIDENCE_IDS[at]);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    tick();
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [ev]);

  // 滑动指示块：量当前芯片的位置，写成 CSS 变量，由 CSS 过渡滑过去
  useLayoutEffect(() => {
    const rail = railRef.current;
    const chip = navRef.current?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!rail || !chip) return;
    const put = () => {
      rail.style.setProperty("--ind-x", `${chip.offsetLeft}px`);
      rail.style.setProperty("--ind-y", `${chip.offsetTop}px`);
      rail.style.setProperty("--ind-w", `${chip.offsetWidth}px`);
      rail.style.setProperty("--ind-h", `${chip.offsetHeight}px`);
    };
    put();
    window.addEventListener("resize", put);
    return () => window.removeEventListener("resize", put);
  }, [ev, current]);

  // 手机上索引是横向滚动的一行：高亮项要自己滚进视野。只动这一行，不能用
  // scrollIntoView（它会连页面一起滚）。
  useEffect(() => {
    const nav = navRef.current;
    const chip = nav?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!nav || !chip || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollTo({
      left: chip.offsetLeft - (nav.clientWidth - chip.offsetWidth) / 2,
      behavior: window.matchMedia(REDUCED).matches ? "auto" : "smooth",
    });
  }, [current]);

  const onPick = useCallback(
    (id: EvidenceId) => (e: MouseEvent<HTMLAnchorElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      // 同一节再点一次：地址没变、副作用不会重跑，这里直接滚。
      if (anchor === id) {
        lockUntil.current = performance.now() + 900;
        setCurrent(id);
        goTo(id, true);
      } else navigate({ name: "evidence", id }, { replace: true });
    },
    [anchor, navigate],
  );

  return (
    <div className="ev-page">
      <header className="ev-head">
        <span className="eyebrow">{t.eyebrow}</span>
        <h1>
          <Decode text={t.title} />
        </h1>
        <p className="ev-lede">{t.lede}</p>
      </header>
      {ev === null ? (
        <p className="ev-empty ev-loading" role="status">
          {t.loading}
        </p>
      ) : (
        <div className="ev-layout">
          <div className="ev-rail" ref={railRef}>
            <nav className="ev-index scroller-x" aria-label={t.indexLabel} ref={navRef}>
              <i className="ev-ind" aria-hidden="true" />
              {EVIDENCE_IDS.map((id) => (
                <a
                  key={id}
                  className="ev-chip"
                  href={href({ name: "evidence", id })}
                  aria-current={current === id ? "location" : undefined}
                  onClick={onPick(id)}
                >
                  <b>{NUM[id]}</b>
                  {t.rail[id]}
                </a>
              ))}
            </nav>
            <span className="ev-prog" aria-hidden="true" />
          </div>
          <div className="ev-list">
            <Sections ev={ev} />
          </div>
        </div>
      )}
    </div>
  );
}

/** 证据数据不变，滚动高亮引起的页面重渲染不该重画九张图 */
const Sections = memo(function Sections({ ev }: { ev: Evidence }) {
  return (
    <>
      <SpaceSection d={ev.space} />
      <SplitsSection d={ev.splits} />
      <CurvesSection d={ev.curves} />
      <AbstentionSection d={ev.abstention} />
      <CalibrationSection d={ev.calibration} />
      <ModalitySection d={ev.modality} />
      <SeedsSection d={ev.seeds} />
      <ExternalSection d={ev.external} />
      <RepresentationSection d={ev.representation} prior={{ splits: ev.splits, curves: ev.curves }} />
    </>
  );
});



/* ------------------------------------------------------------------ 5.1 */

function SpaceSection({ d }: { d: SpaceData | null }) {
  const tx = useT(EVIDENCE);
  const title = tx.space.title;
  const source = "results/chemical_space_overlap_kiba.json · results/chemical_space_overlap.json";
  return (
    <Sec id="space" title={title} source={source} empty={d === null}>
      {d && <SpaceBody d={d} />}
    </Sec>
  );
}

function SpaceBody({ d }: { d: SpaceData }) {
  const tx = useT(EVIDENCE).space;
  const ro = useReadout();
  const rows = [
    { key: "cross_a", name: tx.rows.cross_a, b: d.rows.cross_a, color: C(1) },
    { key: "cross_b", name: tx.rows.cross_b, b: d.rows.cross_b, color: C(1) },
    { key: "within_a", name: tx.rows.within_a, b: d.rows.within_a, color: C(3) },
    { key: "within_b", name: tx.rows.within_b, b: d.rows.within_b, color: C(3) },
  ];
  const ROW = 58;
  const TOP = 24;
  const M = 12;
  const height = TOP + rows.length * ROW + 30;
  const cross = [d.rows.cross_a, d.rows.cross_b];
  const within = [d.rows.within_a, d.rows.within_b];
  return (
    <>
      <Figure readout={ro.text} ro={ro}>
        <Chart
          minWidth={320}
          height={height}
          coord={(px, _py, w) => tx.coord(Math.min(1, Math.max(0, lin(M, w - M, 0, 1)(px))))}
          label={tx.label(cross.map((b) => b.median), within.map((b) => b.median))}
        >
          {(w) => {
            const x = lin(0, 1, M, w - M);
            return (
              <g>
                {ticks(0, 1, 0.2).map((t) => (
                  <g key={t}>
                    <line className="ev-grid" x1={x(t)} x2={x(t)} y1={TOP} y2={TOP + rows.length * ROW} />
                    <text className="ev-t" x={x(t)} y={height - 10} textAnchor={t === 0 ? "start" : t === 1 ? "end" : "middle"}>
                      {t.toFixed(1)}
                    </text>
                  </g>
                ))}
                <line className="ev-ref" x1={x(0.4)} x2={x(0.4)} y1={TOP - 4} y2={TOP + rows.length * ROW} />
                <text className="ev-t ev-t-strong" x={x(0.4)} y={TOP - 9} textAnchor="middle">
                  <tspan className="ev-mono">THR </tspan>
                  {tx.thr}
                </text>
                {rows.map((r, i) => {
                  const y0 = TOP + i * ROW;
                  const cy = y0 + 38;
                  const text = tx.readout(r.name, r.b);
                  return (
                    <g key={r.key} data-on={ro.active === r.key}>
                      <text className="ev-t" x={M} y={y0 + 14}>
                        {r.name}
                      </text>
                      <text className="ev-t" x={w - M} y={y0 + 14} textAnchor="end">
                        {tx.above(r.b.gt04)}
                      </text>
                      <line className="viz-draw" pathLength="1" style={{ stroke: r.color, "--i": i } as CSSProperties} x1={x(r.b.min)} x2={x(r.b.max)} y1={cy} y2={cy} strokeWidth="1.5" />
                      <line x1={x(r.b.min)} x2={x(r.b.min)} y1={cy - 5} y2={cy + 5} style={{ stroke: r.color }} strokeWidth="1.5" />
                      <line x1={x(r.b.max)} x2={x(r.b.max)} y1={cy - 5} y2={cy + 5} style={{ stroke: r.color }} strokeWidth="1.5" />
                      <rect
                        className="viz-grow"
                        style={{ fill: r.color, fillOpacity: 0.28, stroke: r.color, "--i": i + 1 } as CSSProperties}
                        x={x(r.b.p25)}
                        y={cy - 8}
                        width={Math.max(1.5, x(r.b.p75) - x(r.b.p25))}
                        height="16"
                        strokeWidth="1.5"
                      />
                      <line className="ev-median viz-drop" style={{ "--dx": "0px", "--dy": "-8px", "--i": i + 2 } as CSSProperties} x1={x(r.b.median)} x2={x(r.b.median)} y1={cy - 11} y2={cy + 11} />
                      {ro.active === r.key && <LockRing cx={x(r.b.median)} cy={cy} r={14} />}
                      <rect
                        x="0"
                        y={y0}
                        width={w}
                        height={ROW}
                        style={{ fill: "transparent" }}
                        {...ro.bind(text, r.key)}
                      />
                    </g>
                  );
                })}
              </g>
            );
          }}
        </Chart>
      </Figure>
      <p className="ev-caption">
        {tx.caption(cross.map((b) => b.median), within.map((b) => b.median), cross.map((b) => b.gt04), within.map((b) => b.gt04))}
      </p>
      <p className="ev-note">
        {tx.note(d.davis, d.rows.cross_b.n, d.rows.cross_a.median, d.kiba_verdict, d.exact_overlap)}
      </p>
    </>
  );
}

/* ------------------------------------------------------------------ 5.2 */

function SplitsSection({ d }: { d: SplitsData | null }) {
  const tx = useT(EVIDENCE);
  return (
    <Sec
      id="splits"
      title={tx.splits.title}
      source="results/dual_ood_comparison.json · results/modality_ablation.json"
      empty={d === null}
    >
      {d && <SplitsBody d={d} />}
    </Sec>
  );
}

const SPLIT_ORDER = ["random", "scaffold", "cold_drug", "cold_target", "cold_both"];

function SplitsBody({ d }: { d: SplitsData }) {
  const tx = useT(EVIDENCE).splits;
  const kp = useT(EVIDENCE).kpi.splits;
  const ro = useReadout();
  const bars = [
    ...d.modality.map((m) => ({
      key: `a-${m.split}`,
      label: m.split,
      v: m.mean,
      series: 0,
      note: tx.noteSeeds(m.std),
    })),
    {
      key: "b-cold_drug",
      label: "cold_drug",
      v: d.dual.cold_drug_mean,
      series: 1,
      note: tx.noteConfigs(d.dual.configs.length),
    },
    {
      key: "b-cold_both",
      label: "cold_both",
      v: d.dual.cold_both_mean,
      series: 1,
      note: tx.noteConfigs(d.dual.configs.length),
    },
  ];
  const present = new Set(bars.map((b) => b.label));
  const missing = SPLIT_ORDER.filter((s) => ["random", "scaffold", "cold_drug", "cold_both"].includes(s) && !present.has(s));
  const seriesName = tx.series(d.dual.configs.length);
  const seriesShort = tx.seriesShort(d.dual.configs.length);
  const T = 16;
  const PB = 208;
  // 窄屏：标签拆成两行（cold_ / drug），底部整体让出一行
  const narrowAt = 440;
  const rnd = bars.find((b) => b.label === "random");
  return (
    <>
      <Kpis
        items={[
          ...(rnd ? [{ label: kp.random, value: f4(rnd.v), unit: "r", frac: onScale(rnd.v), ctx: kp.randomCtx }] : []),
          { label: kp.both, value: f4(d.dual.cold_both_mean), unit: "r", frac: onScale(d.dual.cold_both_mean), ctx: kp.bothCtx(d.dual.configs.length) },
          { label: kp.loss, value: (d.dual.relative_drop * 100).toFixed(1), unit: "%", frac: onScale(d.dual.relative_drop), ctx: kp.lossCtx(d.dual.cold_drug_mean) },
        ]}
        note={kp.scale}
      />
      <Figure readout={ro.text} ro={ro}>
        <Chart
          height={(w) => (w < narrowAt ? 284 : 270)}
          coord={(_px, py) => tx.coord(Math.min(1, Math.max(0, lin(PB, T, 0, 1)(py))))}
          label={tx.label(bars.map((b) => [b.label, b.v] as const))}
        >
          {(w) => {
            const narrow = w < narrowAt;
            const extra = narrow ? 14 : 0;
            const L = 36;
            const R = 8;
            const gapSeries = 22;
            const slot = (w - L - R - gapSeries) / bars.length;
            const bw = Math.min(54, slot * 0.62);
            const y = lin(0, 1, PB, T);
            const cx = (i: number) => L + slot * (i + 0.5) + (bars[i].series === 1 ? gapSeries : 0);
            return (
              <g>
                {ticks(0, 1, 0.2).map((t) => (
                  <g key={t}>
                    <line className="ev-grid" x1={L} x2={w - R} y1={y(t)} y2={y(t)} />
                    <text className="ev-t" x={L - 6} y={y(t) + 4} textAnchor="end">
                      {t.toFixed(1)}
                    </text>
                  </g>
                ))}
                <line className="ev-axis" x1={L} x2={w - R} y1={PB} y2={PB} />
                {bars.map((b, i) => {
                  const next = bars[i + 1];
                  const drop = next && next.series === b.series ? next.v - b.v : null;
                  const text = tx.readout(b.label, b.v, b.note, drop);
                  return (
                    <g key={b.key}>
                      <rect
                        className="viz-grow"
                        x={cx(i) - bw / 2}
                        y={y(b.v)}
                        width={bw}
                        height={PB - y(b.v)}
                        style={{ fill: C(b.series === 0 ? 1 : 2), "--i": i } as CSSProperties}
                      />
                      {ro.active === b.key && <LockRing cx={cx(i)} cy={y(b.v)} r={12} />}
                      {/* 命中区独立于柱子：整根柱高，矮柱也点得到 */}
                      <rect
                        x={cx(i) - bw / 2}
                        y={T}
                        width={bw}
                        height={PB - T}
                        style={{ fill: "transparent" }}
                        {...ro.bind(text, b.key)}
                      />
                      {(narrow ? b.label.split(/_(.*)/s, 2) : [b.label]).map((part, k) => (
                        <text key={k} className="ev-t" x={cx(i)} y={PB + 15 + k * 12} textAnchor="middle">
                          {k === 0 && narrow && b.label.includes("_") ? `${part}_` : part}
                        </text>
                      ))}
                      <text className="ev-t ev-t-strong" x={cx(i)} y={PB + 29 + extra} textAnchor="middle">
                        {f4(b.v)}
                      </text>
                      {drop !== null && next && (
                        <g>
                          <line className="ev-ref" x1={cx(i) + bw / 2} x2={cx(i + 1) + bw / 2} y1={y(b.v)} y2={y(b.v)} />
                          <line className="ev-ref" x1={cx(i + 1)} x2={cx(i + 1)} y1={y(b.v)} y2={y(next.v)} />
                          <text
                            className="ev-t ev-t-strong"
                            x={cx(i + 1) + 40 > w ? cx(i + 1) - 4 : cx(i + 1) + 4}
                            textAnchor={cx(i + 1) + 40 > w ? "end" : "start"}
                            y={(y(b.v) + y(next.v)) / 2 + 4}
                          >
                            {signed(drop, 2)}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}
                {[0, 1].map((s) => {
                  const idx = bars.map((b, i) => (b.series === s ? i : -1)).filter((i) => i >= 0);
                  const x1 = cx(idx[0]) - slot / 2 + 4;
                  const x2 = cx(idx[idx.length - 1]) + slot / 2 - 4;
                  return (
                    <g key={s}>
                      <line className="ev-axis" x1={x1} x2={x2} y1={PB + 40 + extra} y2={PB + 40 + extra} />
                      <text className="ev-t" x={(x1 + x2) / 2} y={PB + 55 + extra} textAnchor="middle">
                        {(narrow ? seriesShort : seriesName)[s]}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          }}
        </Chart>
      </Figure>
      <p className="ev-caption">
        {tx.caption(d.dual.cold_both_mean, d.dual.relative_drop * 100)}
      </p>
      <p className="ev-note">
        {tx.note(d.dual.cold_drug_mean, d.dual.cold_both_mean, missing)}
      </p>
    </>
  );
}

/* ------------------------------------------------------------------ 5.3 */

/** 一个任务上「复杂模型赢没赢」：每个规模都在抖动之内 / 只有部分 / 没有一个在。 */
function outcome(t: CurveTask): "none" | "partial" | "win" {
  const within = t.points.filter(gapWithinJitter).length;
  return within === t.points.length ? "none" : within === 0 ? "win" : "partial";
}

function CurvesSection({ d }: { d: CurvesData | null }) {
  const tx = useT(EVIDENCE).curves;
  // 标题和图注按数据说话：不是每个任务上复杂模型都没赢，就不能写「每一个」（措辞在字典里）。
  const title = tx.title((d?.tasks ?? []).map((t) => ({ task: tx.task(t.name), kind: outcome(t) })));
  return (
    <Sec id="curves" title={title} source="results/learning_curves.json" empty={d === null}>
      {d && <CurvesBody d={d} />}
    </Sec>
  );
}

function CurvesBody({ d }: { d: CurvesData }) {
  const tx = useT(EVIDENCE).curves;
  return (
    <>
      <div className="ev-pair">
        {d.tasks.map((t) => (
          <CurvePlot key={t.name} task={t} />
        ))}
      </div>
      <p className="ev-caption">
        {tx.head(d.tasks[0].points.length, d.seeds.length)}
        {d.tasks.map((t) => {
          const small = t.points.filter(gapWithinJitter).length;
          const worst = Math.max(...t.points.map((p) => Math.min(...p.models.map((m) => m.std))));
          return (
            <span key={t.name}>
              {" "}
              {tx.per(tx.task(t.name), t.gap_at_5pct, t.gap_at_100pct, outcome(t), small, t.points.length, worst)}
            </span>
          );
        })}
      </p>
      <p className="ev-note">
        {tx.note(d.seeds.length)}
      </p>
    </>
  );
}

function CurvePlot({ task }: { task: CurveTask }) {
  const tx = useT(EVIDENCE).curves;
  const ro = useReadout();
  const H = 250;
  const T = 12;
  const PB = H - 46;
  const lo0 = Math.min(...task.points.flatMap((p) => p.models.map((m) => m.mean - m.std)));
  const hi0 = Math.max(...task.points.flatMap((p) => p.models.map((m) => m.mean + m.std)));
  const step = hi0 - lo0 > 0.35 ? 0.1 : 0.05;
  const lo = Math.floor(lo0 / step) * step;
  const hi = Math.ceil(hi0 / step) * step;
  const colors = [C(1), C(2)];
  return (
    <div className="ev-sub">
      <h3 className="ev-sub-h">
        {tx.sub(tx.task(task.name), task.metric)}
      </h3>
      <Legend items={task.models.map((m, i) => ({ label: m, color: colors[i % 2], kind: "line", pattern: i % 2 ? "dash" : undefined }))} />
      <Figure readout={ro.text} ro={ro}>
        <Chart
          height={H}
          coord={(_px, py) => tx.coord(task.metric, lin(PB, T, lo, hi)(Math.min(PB, Math.max(T, py))))}
          label={tx.label(tx.task(task.name), task.metric, task.models, task.gap_at_5pct, task.gap_at_100pct)}
        >
          {(w) => {
            const L = 46;
            const R = 14;
            const logs = task.points.map((p) => Math.log10(p.models[0].n_train));
            const x = lin(logs[0] - 0.08, logs[logs.length - 1] + 0.08, L, w - R);
            const y = lin(lo, hi, PB, T);
            const px = logs.map(x);
            const edges = px.map((v, i) => [i === 0 ? L : (px[i - 1] + v) / 2, i === px.length - 1 ? w - R : (v + px[i + 1]) / 2]);
            return (
              <g>
                {ticks(lo, hi, step).map((t) => (
                  <g key={t}>
                    <line className="ev-grid" x1={L} x2={w - R} y1={y(t)} y2={y(t)} />
                    <text className="ev-t" x={L - 6} y={y(t) + 4} textAnchor="end">
                      {t.toFixed(2)}
                    </text>
                  </g>
                ))}
                <line className="ev-axis" x1={L} x2={w - R} y1={PB} y2={PB} />
                {task.points.map((p, i) => (
                  <text key={p.fraction} className="ev-t" x={px[i]} y={PB + 15} textAnchor="middle">
                    {p.models[0].n_train.toLocaleString("en-US")}
                  </text>
                ))}
                <text className="ev-t" x={(L + w - R) / 2} y={PB + 33} textAnchor="middle">
                  {tx.xTitle}
                </text>
                {task.models.map((m, k) => {
                  const up = task.points.map((p, i) => `${px[i]},${y(p.models[k].mean + p.models[k].std)}`);
                  const down = task.points.map((p, i) => `${px[i]},${y(p.models[k].mean - p.models[k].std)}`).reverse();
                  return (
                    <g key={m}>
                      <polygon className="ev-fade" points={[...up, ...down].join(" ")} style={{ fill: colors[k % 2], fillOpacity: 0.16 }} />
                      <polyline
                        className={k % 2 ? "ev-fade" : "viz-draw"}
                        pathLength="1"
                        points={task.points.map((p, i) => `${px[i]},${y(p.models[k].mean)}`).join(" ")}
                        fill="none"
                        style={{ stroke: colors[k % 2] }}
                        strokeWidth="2"
                        strokeDasharray={k % 2 ? "6 4" : undefined}
                      />
                      {task.points.map((p, i) =>
                        k % 2 ? (
                          <rect key={p.fraction} className="viz-drop" style={{ fill: colors[k % 2], "--dx": "0px", "--dy": "-14px", "--i": i + 3 } as CSSProperties} x={px[i] - 3.5} y={y(p.models[k].mean) - 3.5} width="7" height="7" />
                        ) : (
                          <circle key={p.fraction} className="viz-drop" style={{ fill: colors[k % 2], "--dx": "0px", "--dy": "-14px", "--i": i + 3 } as CSSProperties} cx={px[i]} cy={y(p.models[k].mean)} r="3.5" />
                        ),
                      )}
                    </g>
                  );
                })}
                {task.points.map((p, i) => {
                  const text = tx.readout(
                    p.models[0].n_train,
                    task.models.map((m, k) => ({ m, mean: p.models[k].mean, std: p.models[k].std })),
                    p.gap,
                    gapWithinJitter(p),
                  );
                  const key = `${task.name}-${i}`;
                  return (
                    <g key={key}>
                      {ro.active === key && <line className="ev-ref" x1={px[i]} x2={px[i]} y1={T} y2={PB} />}
                      {ro.active === key && task.models.map((m, k) => <LockRing key={m} cx={px[i]} cy={y(p.models[k].mean)} r={10} />)}
                      <rect
                        x={edges[i][0]}
                        y={T}
                        width={edges[i][1] - edges[i][0]}
                        height={PB - T}
                        style={{ fill: "transparent" }}
                        {...ro.bind(text, key)}
                      />
                    </g>
                  );
                })}
              </g>
            );
          }}
        </Chart>
      </Figure>
    </div>
  );
}

/* ------------------------------------------------------------------ 5.4 */

function AbstentionSection({ d }: { d: AbstentionData | null }) {
  const tx = useT(EVIDENCE);
  return (
    <Sec id="abstention" title={tx.abstention.title} source="results/abstention.json" empty={d === null}>
      {d && <AbstentionBody d={d} />}
    </Sec>
  );
}

function AbstentionBody({ d }: { d: AbstentionData }) {
  const tx = useT(EVIDENCE).abstention;
  const kp = useT(EVIDENCE).kpi.abstention;
  const ro = useReadout();
  const random = d.signals.find((s) => s.name === "random");
  // random 紧跟最好的那根，参考线的标签落在右边较矮的两根上方，不压字。
  const order = [d.best, "random", ...d.signals.map((s) => s.name).filter((n) => n !== d.best && n !== "random")];
  const sigs = order.map((n) => d.signals.find((s) => s.name === n)).filter((s) => s !== undefined);
  const losers = sigs.filter((s) => s.beats_random === false);
  const best = sigs.find((s) => s.name === d.best);
  const base = sigs[0]?.pr_full;
  const H = 280;
  const T = 24;
  const PB = H - 74;
  return (
    <>
      <Kpis
        items={[
          ...(best ? [{ label: kp.best, value: f4(best.pr_at_50), unit: "PR", frac: onScale(best.pr_at_50, 0.6), ctx: kp.bestCtx(tx.full[best.name] ?? best.name) }] : []),
          ...(random ? [{ label: kp.random, value: f4(random.pr_at_50), unit: "PR", frac: onScale(random.pr_at_50, 0.6), ctx: kp.randomCtx }] : []),
          ...(base !== undefined ? [{ label: kp.base, value: f4(base), unit: "PR", frac: onScale(base, 0.6), ctx: kp.baseCtx }] : []),
        ]}
        note={kp.scale}
      />
      <Figure readout={ro.text} ro={ro}>
        <Chart
          minWidth={340}
          height={H}
          coord={(_px, py) => tx.coord(Math.min(0.6, Math.max(0, lin(PB, T, 0, 0.6)(py))))}
          label={tx.label(sigs.map((s) => [tx.full[s.name] ?? s.name, s.pr_at_50] as const))}
        >
          {(w) => {
            const L = 36;
            const R = 8;
            const slot = (w - L - R) / sigs.length;
            const bw = Math.min(64, slot * 0.6);
            const y = lin(0, 0.6, PB, T);
            const cx = (i: number) => L + slot * (i + 0.5);
            return (
              <g>
                {ticks(0, 0.6, 0.1).map((t) => (
                  <g key={t}>
                    <line className="ev-grid" x1={L} x2={w - R} y1={y(t)} y2={y(t)} />
                    <text className="ev-t" x={L - 6} y={y(t) + 4} textAnchor="end">
                      {t.toFixed(1)}
                    </text>
                  </g>
                ))}
                <line className="ev-axis" x1={L} x2={w - R} y1={PB} y2={PB} />
                {sigs.map((s, i) => {
                  const isBest = s.name === d.best;
                  const isRandom = s.name === "random";
                  const lab = tx.signal[s.name] ?? [s.name, ""];
                  const text = tx.readout(tx.full[s.name] ?? s.name, s.name, s, s.beats_random);
                  return (
                    <g key={s.name}>
                      <rect
                        className="viz-grow"
                        x={cx(i) - bw / 2}
                        y={y(s.pr_at_50)}
                        width={bw}
                        height={PB - y(s.pr_at_50)}
                        style={{
                          fill: isBest ? C(1) : isRandom ? "var(--ink-3)" : s.beats_random === false ? "var(--warn)" : C(3),
                          fillOpacity: isBest || isRandom || s.beats_random === false ? 1 : 0.55,
                          "--i": i,
                        } as CSSProperties}
                      />
                      {ro.active === s.name && <LockRing cx={cx(i)} cy={y(s.pr_at_50)} r={13} />}
                      <rect x={cx(i) - bw / 2} y={T} width={bw} height={PB - T} style={{ fill: "transparent" }} {...ro.bind(text, s.name)} />
                      <text className="ev-t ev-t-strong" x={cx(i)} y={y(s.pr_at_50) - 6} textAnchor="middle">
                        {f4(s.pr_at_50)}
                      </text>
                      <text className="ev-t" x={cx(i)} y={PB + 15} textAnchor="middle">
                        {lab[0]}
                      </text>
                      <text className="ev-t" x={cx(i)} y={PB + 28} textAnchor="middle">
                        {lab[1]}
                      </text>
                      {s.beats_random !== null && (
                        <text className={`ev-t ev-t-strong${s.beats_random ? "" : " ev-t-warn"}`} x={cx(i)} y={PB + 45} textAnchor="middle">
                          {s.beats_random ? (w < 520 ? tx.aboveShort : tx.above) : w < 520 ? tx.belowShort : tx.below}
                        </text>
                      )}
                    </g>
                  );
                })}
                {random && (
                  <g>
                    <line className="ev-ref ev-fade" x1={L} x2={w - R} y1={y(random.pr_at_50)} y2={y(random.pr_at_50)} />
                    <text className="ev-t ev-t-strong" x={w - R} y={y(random.pr_at_50) - 6} textAnchor="end">
                      {w >= 520 && <tspan className="ev-mono">REF </tspan>}
                      {tx.ref(random.pr_at_50)}
                    </text>
                  </g>
                )}
              </g>
            );
          }}
        </Chart>
      </Figure>
      <p className="ev-caption">
        {tx.caption(
          losers.map((s) => s.pr_at_50),
          random ? random.pr_at_50 : null,
          best ? best.pr_at_50 : null,
        )}
      </p>
      <p className="ev-note">
        {tx.note(base ?? null, d.split)}
      </p>
    </>
  );
}

/* ------------------------------------------------------------------ 5.5 */

function CalibrationSection({ d }: { d: CalibrationData | null }) {
  const tx = useT(EVIDENCE);
  return (
    <Sec id="calibration" title={tx.calibration.title} source="models/toxicity_calibration.json · results/tox_reliability.json" empty={d === null}>
      {d && <CalibrationBody d={d} />}
    </Sec>
  );
}

function CalibrationBody({ d }: { d: CalibrationData }) {
  const tx = useT(EVIDENCE).calibration;
  const kp = useT(EVIDENCE).kpi.calibration;
  const lang = useLang();
  const [sel, setSel] = useState("all");
  const [idx, setIdx] = useState<number | null>(null);
  const N = 100;
  const mean = useMemo(
    () => Array.from({ length: N + 1 }, (_, i) => d.endpoints.reduce((a, e) => a + interp(i / N, e.x, e.y), 0) / d.endpoints.length),
    [d],
  );
  const chosen = d.endpoints.find((e) => e.name === sel) ?? null;
  const t = idx === null ? null : idx / N;
  const readout =
    t === null
      ? null
      : tx.readout(t, d.endpoints.length, mean[idx ?? 0], chosen ? { name: endpointName(chosen.name, lang), v: interp(t, chosen.x, chosen.y) } : null);
  const ratio = d.mean_predicted / d.observed_rate;
  return (
    <>
      <Kpis
        items={[
          { label: kp.pred, value: (d.mean_predicted * 100).toFixed(1), unit: "%", frac: onScale(d.mean_predicted), ctx: kp.predCtx },
          { label: kp.obs, value: (d.observed_rate * 100).toFixed(1), unit: "%", frac: onScale(d.observed_rate), ctx: kp.obsCtx },
          { label: kp.ece, value: f4(d.ece_after), unit: "ECE", frac: onScale(d.ece_after, d.ece_before), ctx: kp.eceCtx(d.ece_before) },
        ]}
        note={kp.scale}
      />
      <div className="ev-controls">
        <label className="ev-select">
          <span className="label">{tx.endpoint}</span>
          <select value={sel} onChange={(e) => setSel(e.target.value)} name="endpoint" autoComplete="off">
            <option value="all">{tx.all(d.endpoints.length)}</option>
            {d.endpoints.map((e) => (
              <option key={e.name} value={e.name}>
                {tx.option(endpointName(e.name, lang), e.n_fit, e.n_valid)}
              </option>
            ))}
          </select>
        </label>
        <Legend
          items={[
            { label: tx.legendMean, color: C(1), kind: "line" },
            { label: chosen ? endpointName(chosen.name, lang) : tx.legendEach, color: chosen ? C(2) : C(3), kind: "line" },
            { label: tx.legendDiag, color: "var(--ink-3)", kind: "line" },
          ]}
        />
      </div>
      <Figure readout={readout}>
        <Chart
          height={(w) => Math.min(w - 68, 400) + 54}
          coord={(px, _py, w) => {
            const size = Math.min(w - 68, 400);
            const L = Math.max(56, (w - size) / 2);
            return tx.coord(Math.min(1, Math.max(0, lin(L, L + size, 0, 1)(px))));
          }}
          label={tx.label(d.endpoints.length)}
        >
          {(w) => {
            const size = Math.min(w - 68, 400);
            // 方图居中；左侧至少 56（刻度字 + 竖轴标题），右侧至少 12，文字不贴边
            const L = Math.max(56, (w - size) / 2);
            const T = 10;
            const x = lin(0, 1, L, L + size);
            const y = lin(0, 1, T + size, T);
            const path = (xs: number[], ys: number[]) => {
              const pts = [[0, ys[0]], ...xs.map((v, i) => [v, ys[i]]), [1, ys[ys.length - 1]]];
              return pts.map(([a, b], i) => `${i ? "L" : "M"}${x(a)},${y(b)}`).join("");
            };
            return (
              <g>
                {ticks(0, 1, 0.2).map((v) => (
                  <g key={v}>
                    <line className="ev-grid" x1={L} x2={L + size} y1={y(v)} y2={y(v)} />
                    <line className="ev-grid" x1={x(v)} x2={x(v)} y1={T} y2={T + size} />
                    <text className="ev-t" x={L - 6} y={y(v) + 4} textAnchor="end">
                      {v.toFixed(1)}
                    </text>
                    <text className="ev-t" x={x(v)} y={T + size + 16} textAnchor="middle">
                      {v.toFixed(1)}
                    </text>
                  </g>
                ))}
                <text className="ev-t" x={L + size / 2} y={T + size + 34} textAnchor="middle">
                  {tx.xTitle}
                </text>
                <text className="ev-t" transform={`translate(${L - 42} ${T + size / 2}) rotate(-90)`} textAnchor="middle">
                  {tx.yTitle}
                </text>
                <line className="ev-ref ev-fade" x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} />
                {d.endpoints.map((e) => (
                  <path
                    className="ev-fade"
                    key={e.name}
                    d={path(e.x, e.y)}
                    fill="none"
                    style={{ stroke: chosen?.name === e.name ? C(2) : C(3) }}
                    strokeWidth={chosen?.name === e.name ? 2.5 : 1}
                    opacity={chosen ? (chosen.name === e.name ? 1 : 0.25) : 0.4}
                  />
                ))}
                <path
                  className="viz-draw"
                  pathLength="1"
                  d={mean.map((v, i) => `${i ? "L" : "M"}${x(i / N)},${y(v)}`).join("")}
                  fill="none"
                  style={{ stroke: C(1) }}
                  strokeWidth="3"
                />
                {idx !== null && t !== null && (
                  <g>
                    <line className="ev-ref" x1={x(t)} x2={x(t)} y1={T} y2={T + size} />
                    <circle cx={x(t)} cy={y(mean[idx])} r="4.5" style={{ fill: C(1) }} />
                    <LockRing cx={x(t)} cy={y(mean[idx])} r={11} />
                    {chosen && <circle cx={x(t)} cy={y(interp(t, chosen.x, chosen.y))} r="4.5" style={{ fill: C(2) }} />}
                  </g>
                )}
                <Scrub x={L} y={T} width={size} height={size} count={N + 1} index={idx} onIndex={setIdx} label={tx.scrub} />
              </g>
            );
          }}
        </Chart>
      </Figure>
      <p className="ev-caption">
        {tx.caption(ratio, d.mean_predicted, d.observed_rate, d.endpoints.length, d.ece_before, d.ece_after)}
      </p>
      <p className="ev-note">{tx.note(d.method)}</p>
    </>
  );
}

/* ------------------------------------------------------------------ 5.6 */

function ModalitySection({ d }: { d: ModalityData | null }) {
  const tx = useT(EVIDENCE);
  return (
    <Sec id="modality" title={tx.modality.title} source="results/modality_ablation.json" empty={d === null}>
      {d && <ModalityBody d={d} />}
    </Sec>
  );
}

function ModalityBody({ d }: { d: ModalityData }) {
  const tx = useT(EVIDENCE).modality;
  const ro = useReadout();
  // 四种输入不靠灰度深浅分：实心 / 实心深灰 / 斜纹 / 点阵，再在每根柱顶标一个字
  const FILL: Record<string, string> = {
    both: C(1),
    shuffled_protein: "var(--ink-2)",
    drug_only: "url(#ev-hatch)",
    protein_only: "url(#ev-dots)",
  };
  const MARK = tx.mark;
  const PATTERN: Record<string, "hatch" | "dots" | undefined> = { drug_only: "hatch", protein_only: "dots" };
  const SWATCH: Record<string, string> = { both: C(1), shuffled_protein: "var(--ink-2)", drug_only: "var(--ink-2)", protein_only: "var(--ink-2)" };
  const max = Math.max(1.2, ...d.splits.flatMap((s) => s.modes.map((m) => m.share)));
  const top = Math.ceil(max * 5) / 5;
  const H = 280;
  const T = 16;
  const PB = H - 40;
  const first = d.splits[0];
  const last = d.splits[d.splits.length - 1];
  const shuf = (s: ModalityData["splits"][number]) => s.modes.find((m) => m.mode === "shuffled_protein");
  return (
    <>
      <Legend
        items={d.modes.map((m) => ({
          label: `${MARK[m] ?? ""} ${tx.mode[m] ?? m}`.trim(),
          color: SWATCH[m] ?? "var(--ink-2)",
          pattern: PATTERN[m],
        }))}
      />
      <Figure readout={ro.text} ro={ro}>
        <Chart
          height={H}
          coord={(_px, py) => tx.coord(Math.min(top, Math.max(0, lin(PB, T, 0, top)(py))) * 100)}
          label={tx.label(d.splits.map((s) => [s.split, shuf(s)?.share ?? 0] as const))}
        >
          {(w) => {
            const L = w < 440 ? 26 : 36;
            const R = 4;
            const gw = (w - L - R) / d.splits.length;
            const bw = Math.min(30, (gw - 2) / d.modes.length);
            const y = lin(0, top, PB, T);
            return (
              <g>
                <defs>
                  <pattern id="ev-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <rect width="6" height="6" style={{ fill: "var(--surface)" }} />
                    <line x1="0" y1="0" x2="0" y2="6" style={{ stroke: "var(--ink-2)" }} strokeWidth="2.5" />
                  </pattern>
                  <pattern id="ev-dots" width="6" height="6" patternUnits="userSpaceOnUse">
                    <rect width="6" height="6" style={{ fill: "var(--surface)" }} />
                    <circle cx="3" cy="3" r="1.5" style={{ fill: "var(--ink-2)" }} />
                  </pattern>
                </defs>
                {ticks(0, top, 0.2).map((t) => (
                  <g key={t}>
                    <line className="ev-grid" x1={L} x2={w - R} y1={y(t)} y2={y(t)} />
                    <text className="ev-t" x={L - 6} y={y(t) + 4} textAnchor="end">
                      {t.toFixed(1)}
                    </text>
                  </g>
                ))}
                <line className="ev-axis" x1={L} x2={w - R} y1={PB} y2={PB} />
                <line className="ev-ref ev-fade" x1={L} x2={w - R} y1={y(1)} y2={y(1)} />
                {d.splits.map((s, gi) => {
                  const gx = L + gi * gw + gw / 2;
                  return (
                    <g key={s.split}>
                      <text className="ev-t" x={gx} y={PB + 18} textAnchor="middle">
                        {s.split}
                      </text>
                      {s.modes.map((m, mi) => {
                        const bx = gx + (mi - (s.modes.length - 1) / 2) * bw;
                        const text = tx.readout(s.split, tx.mode[m.mode] ?? m.mode, m.share, m.mean, m.std);
                        return (
                          <g key={m.mode}>
                            <rect
                              className="viz-grow"
                              data-bar=""
                              x={bx - bw / 2 + 1}
                              y={y(m.share)}
                              width={bw - 2}
                              height={PB - y(m.share)}
                              style={{ fill: FILL[m.mode] ?? "var(--ink-2)", stroke: "var(--ink-2)", "--i": gi * 4 + mi } as CSSProperties}
                              strokeWidth={m.mode === "both" ? 0 : 1.25}
                            />
                            {ro.active === `${s.split}-${m.mode}` && <LockRing cx={bx} cy={y(m.share)} r={12} />}
                            <text className="ev-t" x={bx} y={y(m.share) - 6} textAnchor="middle">
                              {MARK[m.mode]}
                            </text>
                            {m.mode === "shuffled_protein" && (
                              <text className="ev-t ev-t-strong" x={bx} y={y(m.share) - 20} textAnchor="middle">
                                {(m.share * 100).toFixed(0)}%
                              </text>
                            )}
                            {/* 命中区独立于柱子：整根柱高、至少 bw 宽，矮柱也点得到 */}
                            <rect
                              x={bx - bw / 2}
                              y={T}
                              width={bw}
                              height={PB - T}
                              style={{ fill: "transparent" }}
                              {...ro.bind(text, `${s.split}-${m.mode}`)}
                            />
                          </g>
                        );
                      })}
                    </g>
                  );
                })}
              </g>
            );
          }}
        </Chart>
      </Figure>
      <p className="ev-caption">
        {tx.caption}
      </p>
      <p className="ev-note">
        {tx.note(first.split, shuf(first)?.share ?? 0, last.split, shuf(last)?.share ?? 0)}
      </p>
    </>
  );
}

/* ------------------------------------------------------------------ 5.7 */

function SeedsSection({ d }: { d: SeedsData | null }) {
  const tx = useT(EVIDENCE);
  return (
    <Sec id="seeds" title={tx.seeds.title} source="results/ml_3080_five_seed/" empty={d === null}>
      {d && <SeedsBody d={d} />}
    </Sec>
  );
}

function SeedsBody({ d }: { d: SeedsData }) {
  const tx = useT(EVIDENCE).seeds;
  const ro = useReadout();
  const gs = d.groups;
  const first = gs.map((g) => g.per_seed.find((s) => s.seed === 0)?.value ?? g.per_seed[0].value);
  const means = gs.map((g) => g.mean);
  const r0 = ranks(first);
  const r1 = ranks(means);
  const cross = crossings(first, means);
  const crossed = new Set(cross.flat());
  const all = gs.flatMap((g) => g.per_seed.map((s) => s.value));
  const step = 0.05;
  const lo = Math.floor((Math.min(...all) - 0.005) / step) * step;
  const hi = Math.ceil((Math.max(...all) + 0.005) / step) * step;
  const sds = gs.map((g) => g.sd);
  const H = 330;
  const T = 38;
  const PB = H - 14;
  const seedCount = gs[0].per_seed.length;
  const topFirst = gs[first.indexOf(Math.max(...first))].group;
  const topMean = gs[means.indexOf(Math.max(...means))].group;
  return (
    <>
      <Legend
        items={[
          ...(crossed.size > 0 ? [{ label: tx.legendSwap, color: C(1), kind: "line" as const }] : []),
          ...(crossed.size < gs.length ? [{ label: tx.legendSame, color: C(3), kind: "line" as const, pattern: "dash" as const }] : []),
          { label: tx.legendBand, color: "var(--ink-3)", kind: "band" as const },
        ]}
      />
      <Figure readout={ro.text} ro={ro}>
        <Chart
          minWidth={340}
          height={H}
          coord={(_px, py) => tx.coord(d.metric, lin(PB, T, lo, hi)(Math.min(PB, Math.max(T, py))))}
          label={tx.label(gs.length, d.metric, topFirst, seedCount, topMean, cross.length)}
        >
          {(w) => {
            const L = w < 520 ? 84 : 112;
            const R = w < 520 ? 118 : 140;
            const xL = L;
            const xR = w - R;
            const y = lin(lo, hi, PB, T);
            // 标签间距 24：每个标签同时是 ≥24px 高的命中区，互不重叠
            const left = spreadLabels(first.map(y), 24, T, PB);
            const right = spreadLabels(means.map(y), 24, T, PB);
            const rx = xR + gs.length * 4 + 8;
            return (
              <g>
                {ticks(lo, hi, step).map((t) => (
                  <g key={t}>
                    <line className="ev-grid" x1={0} x2={w} y1={y(t)} y2={y(t)} />
                    <text className="ev-t ev-tick" x={2} y={y(t) - 3}>
                      {t.toFixed(2)}
                    </text>
                  </g>
                ))}
                <text className="ev-t ev-t-strong" x={xL} y={14} textAnchor="middle">
                  {tx.headLeft}
                </text>
                <text className="ev-t ev-t-strong" x={xR} y={14} textAnchor="middle">
                  {tx.headRight(seedCount)}
                </text>
                <text className="ev-t" x={xL} y={28} textAnchor="middle">
                  {d.metric}
                </text>
                {gs.map((g, i) => {
                  const hot = crossed.has(i);
                  const vals = g.per_seed.map((s) => s.value);
                  const color = hot ? C(1) : C(3);
                  // 每组的种子散布各占一条竖线，并排在右列：叠在同一根线上就看不出
                  // 哪一组抖得多。
                  const xi = xR + (i - (gs.length - 1) / 2) * 8;
                  const text = tx.readout(g.group, first[i], r0[i], seedCount, g.mean, r1[i], Math.min(...vals), Math.max(...vals), g.sd, hot);
                  return (
                    <g key={g.group} data-on={ro.active === g.group}>
                      <line className="viz-draw" pathLength="1" style={{ stroke: "var(--ink-3)", "--i": i } as CSSProperties} x1={xi} x2={xi} y1={y(Math.min(...vals))} y2={y(Math.max(...vals))} strokeWidth="1.5" />
                      {vals.map((v, k) => (
                        <circle key={k} className="viz-drop" style={{ fill: "var(--ink-3)", "--dx": "0px", "--dy": "-8px", "--i": i + 2 } as CSSProperties} cx={xi} cy={y(v)} r="2" />
                      ))}
                      <line className={hot ? "viz-draw" : "ev-fade"} pathLength="1" style={{ stroke: color, "--i": i + 1 } as CSSProperties} x1={xL} y1={y(first[i])} x2={xi} y2={y(g.mean)} strokeWidth={hot ? 2.5 : 1.5} strokeDasharray={hot ? undefined : "5 3"} />
                      <circle className="viz-drop" style={{ fill: color, "--dx": "0px", "--dy": "-10px", "--i": i + 3 } as CSSProperties} cx={xL} cy={y(first[i])} r="4.5" />
                      <circle className="viz-drop" style={{ fill: color, "--dx": "0px", "--dy": "-10px", "--i": i + 3 } as CSSProperties} cx={xi} cy={y(g.mean)} r="4.5" />
                      {ro.active === g.group && (
                        <>
                          <LockRing cx={xL} cy={y(first[i])} r={11} />
                          <LockRing cx={xi} cy={y(g.mean)} r={11} />
                        </>
                      )}
                      {/* 引线：标签 ↔ 圆点，名次挨得近时也对得上 */}
                      <line className="ev-lead" x1={xL - 7} y1={left[i]} x2={xL - 3} y2={y(first[i])} />
                      <line className="ev-lead" x1={rx - 2} y1={right[i]} x2={xi + 3} y2={y(g.mean)} />
                      <text className="ev-t ev-t-strong" x={xL - 10} y={left[i] + 4} textAnchor="end">
                        {g.group} #{r0[i]}
                      </text>
                      <text className="ev-t ev-t-strong" x={rx + 4} y={right[i] + 4}>
                        #{r1[i]} {g.group}
                      </text>
                      {/* 每个组每一列各一个命中区（标签处），不再用盖满整幅的粗线 */}
                      <rect x={2} y={left[i] - 12} width={Math.max(24, xL - 8 - 2)} height={24} style={{ fill: "transparent" }} {...ro.bind(text, g.group)} />
                      <rect x={rx} y={right[i] - 12} width={Math.max(24, w - rx - 2)} height={24} style={{ fill: "transparent" }} {...ro.bind(text, g.group)} />
                    </g>
                  );
                })}
              </g>
            );
          }}
        </Chart>
      </Figure>
      <p className="ev-caption">
        {tx.caption(d.n_groups_total, seedCount)}
      </p>
      <p className="ev-note">
        {tx.note(topFirst, seedCount, topMean, Math.max(...means) - Math.min(...means), Math.min(...sds), Math.max(...sds), d.n_groups_total - gs.length, lo, hi)}
      </p>
    </>
  );
}

/* ------------------------------------------------------------------ 5.8 */

function ExternalSection({ d }: { d: ExternalData | null }) {
  const tx = useT(EVIDENCE);
  return (
    <Sec id="external" title={tx.external.title} source="results/pdbbind_external.json · results/pdbbind_external_per_target.csv" empty={d === null}>
      {d && <ExternalBody d={d} />}
    </Sec>
  );
}

function ExternalBody({ d }: { d: ExternalData }) {
  const tx = useT(EVIDENCE).external;
  const kp = useT(EVIDENCE).kpi.external;
  const [idx, setIdx] = useState<number | null>(null);
  const ro = useReadout();
  const BINS = 20;
  const counts = useMemo(() => histogram(d.rho, -1, 1, BINS), [d.rho]);
  const peak = Math.max(...counts);
  const top = Math.max(5, Math.ceil(peak / 5) * 5);
  const neg = d.rho.filter((v) => v < 0).length / d.rho.length;
  const H = 268;
  const T = 12;
  const PB = 168;
  const SY = 214;
  const bin = (i: number) => {
    const a = -1 + (2 * i) / BINS;
    return tx.bin(a, a + 2 / BINS, counts[i]);
  };
  const int = d.internal;
  const readout = idx !== null ? bin(idx) : ro.text;
  return (
    <>
      <Kpis
        items={[
          { label: kp.ext, value: f4(d.external.mean), unit: "ρ", frac: onScale(d.external.mean), ctx: kp.extCtx(d.external.n) },
          { label: kp.int, value: f4(int.mean), unit: "ρ", frac: onScale(int.mean), ctx: kp.intCtx },
          { label: kp.neg, value: (neg * 100).toFixed(1), unit: "%", frac: onScale(neg), ctx: kp.negCtx },
        ]}
        note={kp.scale}
      />
      <Figure readout={readout} ro={ro}>
        <Chart
          minWidth={320}
          height={H}
          coord={(px, _py, w) => tx.coord(Math.min(1, Math.max(-1, lin(48, w - 12, -1, 1)(px))))}
          label={tx.label(d.external.mean, neg, int.mean)}
        >
          {(w) => {
            const L = 48;
            const R = 12;
            const x = lin(-1, 1, L, w - R);
            const y = lin(0, top, PB, T);
            const bw = (w - R - L) / BINS;
            const lo = Math.max(-1, int.mean - int.sd);
            const hi = Math.min(1, int.mean + int.sd);
            const itext = tx.internal(int.n, int.mean, int.median, int.sd, int.frac_positive);
            return (
              <g>
                {ticks(-1, 1, 0.5).map((t) => (
                  <g key={t}>
                    <line className="ev-grid" x1={x(t)} x2={x(t)} y1={T} y2={SY + 24} />
                    <text className="ev-t" x={x(t)} y={SY + 42} textAnchor={t === -1 ? "start" : t === 1 ? "end" : "middle"}>
                      {t.toFixed(1)}
                    </text>
                  </g>
                ))}
                {ticks(0, top, top / 5).map((t) => (
                  <text key={t} className="ev-t" x={L - 6} y={y(t) + 4} textAnchor="end">
                    {t}
                  </text>
                ))}
                <text className="ev-t" transform={`translate(16 ${(T + PB) / 2}) rotate(-90)`} textAnchor="middle">
                  {tx.yTitle}
                </text>
                <line className="ev-axis" x1={L} x2={w - R} y1={PB} y2={PB} />
                {counts.map((c, i) => {
                  const mid = -1 + (2 * (i + 0.5)) / BINS;
                  return (
                    <rect
                      key={i}
                      className="viz-grow"
                      x={L + i * bw + 1}
                      y={y(c)}
                      width={Math.max(1, bw - 2)}
                      height={PB - y(c)}
                      style={{ fill: mid < 0 ? "var(--warn)" : C(1), fillOpacity: idx === i ? 1 : 0.8, "--i": i } as CSSProperties}
                    />
                  );
                })}
                <line className="ev-zero" x1={x(0)} x2={x(0)} y1={T} y2={SY + 24} />
                <text className="ev-t ev-t-strong ev-t-warn" x={x(0) - 6} y={T + 12} textAnchor="end">
                  {tx.left0(neg)}
                </text>
                <text className="ev-t" x={x(0) - 6} y={T + 26} textAnchor="end">
                  {tx.reversed}
                </text>
                <text className="ev-t ev-t-strong" x={x(0) + 6} y={T + 12}>
                  {tx.mean(d.external.mean)}
                </text>
                <text className="ev-t" x={L} y={SY - 14}>
                  {w < 520 ? tx.controlShort : tx.control}
                </text>
                <g>
                  <line x1={x(lo)} x2={x(hi)} y1={SY} y2={SY} style={{ stroke: C(1) }} strokeWidth="6" strokeLinecap="round" opacity="0.35" />
                  <line className="ev-median" x1={x(int.median)} x2={x(int.median)} y1={SY - 10} y2={SY + 10} />
                  <circle cx={x(int.mean)} cy={SY} r="5" style={{ fill: C(1) }} />
                  {ro.active === "internal" && <LockRing cx={x(int.mean)} cy={SY} r={13} />}
                  <rect x={L} y={SY - 14} width={w - R - L} height="28" style={{ fill: "transparent" }} {...ro.bind(itext, "internal")} />
                </g>
                {idx !== null && <LockRing cx={L + idx * bw + bw / 2} cy={y(counts[idx])} r={Math.max(8, bw * 0.7)} />}
                <Scrub x={L} y={T} width={w - R - L} height={PB - T} count={BINS} index={idx} onIndex={setIdx} label={tx.scrub} />
              </g>
            );
          }}
        </Chart>
      </Figure>
      <p className="ev-caption">
        {tx.caption(d.n_scored, d.external.n, d.external.mean, int.mean, neg)}
      </p>
      <p className="ev-note">
        {tx.note(d.n_raw, d.n_dropped, d.n_scored, d.n_disjoint, d.min_ligands)}
      </p>
      <Disclosure summary={tx.fold} className="ev-details">
        <p lang={tx.foldLang}>{d.what_this_is}</p>
        <p lang={tx.foldLang}>{d.why_rank_only}</p>
      </Disclosure>
    </>
  );
}

/* ------------------------------------------------------------------ 5.9 */

const METRIC_LABEL: Record<string, string> = { roc_auc: "ROC-AUC", pr_auc: "PR-AUC" };

function RepresentationSection({
  d,
  prior,
}: {
  d: RepresentationData | null;
  prior: { splits: SplitsData | null; curves: CurvesData | null };
}) {
  const tx = useT(EVIDENCE);
  return (
    <Sec id="representation" title={tx.representation.title} source="results/clamp_comparison.json" empty={d === null}>
      {d && <RepresentationBody d={d} prior={prior} />}
    </Sec>
  );
}

function RepresentationBody({
  d,
  prior,
}: {
  d: RepresentationData;
  prior: { splits: SplitsData | null; curves: CurvesData | null };
}) {
  const tx = useT(EVIDENCE).representation;
  const taskTx = useT(EVIDENCE).curves;
  const dots = useReadout();
  const bars = useReadout();
  const rows = d.rows;
  const label = (r: (typeof rows)[number]) => `${r.comparison} · ${METRIC_LABEL[r.metric] ?? r.metric}`;

  // 对照：前面几节里每个比较的「差距 ÷ 种子抖动」。分母来自各自的文件，
  // 缺那一节就少一行，而不是编一个数。
  const earlier: { key: string; label: string; v: number }[] = [];
  const push = (key: string, name: string, v: number | null) => {
    if (v !== null) earlier.push({ key, label: name, v });
  };
  if (prior.splits) {
    push("sp1", tx.earlier.sp1, overJitter(prior.splits.dual.spread, prior.splits.dual.seed_std));
    push("sp2", tx.earlier.sp2, overJitter(prior.splits.dual.fingerprint_spread, prior.splits.dual.fingerprint_std));
  }
  for (const t of prior.curves?.tasks ?? []) {
    const vs = t.points
      .map((p) => overJitter(p.gap, p.models.reduce((a, m) => a + m.std, 0) / p.models.length))
      .filter((v): v is number => v !== null);
    if (vs.length) push(`cv-${t.name}`, tx.earlier.curve(taskTx.task(t.name)), median(vs));
  }
  const ratios = rows.map((r) => ({ key: `${r.comparison}-${r.metric}`, label: label(r), v: overJitter(r.mean_difference, r.seed_std) ?? 0 }));
  const all = [...earlier.map((e) => ({ ...e, own: false })), ...ratios.map((e) => ({ ...e, own: true }))];
  const small = earlier.filter((e) => e.v < 1);
  const big = earlier.filter((e) => e.v >= 1);
  const same = rows.filter((r) => r.diffs.every((x) => x.diff > 0)).length;
  const head = rows.filter((r) => r.comparison === rows[0].comparison);
  const nSeeds = rows[0].diffs.length;
  const fmtR = (v: number) => v.toFixed(2);

  const xmax = Math.max(...rows.map((r) => Math.max(...r.diffs.map((x) => x.diff), r.seed_std)));
  const xmin = Math.min(0, ...rows.flatMap((r) => r.diffs.map((x) => x.diff)), ...rows.map((r) => -r.seed_std));
  const dstep = 0.02;
  const dlo = Math.floor((xmin - 0.003) / dstep) * dstep;
  const dhi = Math.ceil((xmax + 0.003) / dstep) * dstep;
  // 轴按「这一节自己的比较」定：前面某个比较（5.3 的结合任务）远大于其余，
  // 让它决定轴会把别的柱子压成一条线。超出的那根截到轴端，并明写「超出轴」和真实倍数。
  const rmax = Math.max(2, Math.ceil(Math.max(...ratios.map((a) => a.v))) + 1);

  const ROW = 38;
  const HA = 22 + rows.length * ROW + 28;
  const BROW = 32;
  const HB = 22 + all.length * BROW + 30;
  return (
    <>
      <h3 className="ev-sub-h">{tx.subDiff(rows[0].a, rows[0].b)}</h3>
      <Legend
        items={[
          { label: tx.legendDiff, color: C(1), kind: "box" },
          { label: tx.legendBand, color: "var(--ink-3)", kind: "band" },
        ]}
      />
      <Figure readout={dots.text} ro={dots}>
        <Chart
          height={HA}
          coord={(px, _py, w) => tx.coordDiff(lin(12, w - 12, dlo, dhi)(px))}
          label={tx.labelDiff(rows.map((r) => [label(r), r.mean_difference] as const), same)}
        >
          {(w) => {
            const L = 12;
            const R = 12;
            const x = lin(dlo, dhi, L, w - R);
            return (
              <g>
                {ticks(dlo, dhi, dstep).map((t, ti, all) => (
                  <g key={t}>
                    <line className="ev-grid" x1={x(t)} x2={x(t)} y1={18} y2={18 + rows.length * ROW} />
                    {/* 窄屏隔一个标一个，两端的字贴边对齐以免被裁 */}
                    {(w >= 520 || ti % 2 === 0) && (
                      <text
                        className="ev-t"
                        x={x(t)}
                        y={HA - 8}
                        textAnchor={ti === 0 ? "start" : ti === all.length - 1 ? "end" : "middle"}
                      >
                        {t.toFixed(2)}
                      </text>
                    )}
                  </g>
                ))}
                <line className="ev-zero" x1={x(0)} x2={x(0)} y1={14} y2={18 + rows.length * ROW} />
                {rows.map((r, i) => {
                  const y0 = 18 + i * ROW;
                  const cy = y0 + 24;
                  const key = `${r.comparison}-${r.metric}`;
                  const text = tx.readoutDiff(label(r), r.diffs, r.mean_difference, r.seed_std, r.a_wins, r.n_seeds, r.a);
                  return (
                    <g key={key}>
                      <text className="ev-t" x={L} y={y0 + 11}>
                        {label(r)}
                      </text>
                      <rect className="ev-growx" x={x(-r.seed_std)} y={cy - 9} width={x(r.seed_std) - x(-r.seed_std)} height="18" style={{ fill: "var(--ink-3)", fillOpacity: 0.22, "--i": i, "--ox": "50%" } as CSSProperties} />
                      {r.diffs.map((p, k) => (
                        <circle key={p.seed} className="viz-drop" style={{ fill: C(1), "--dx": "0px", "--dy": "-10px", "--i": i + k + 1 } as CSSProperties} cx={x(p.diff)} cy={cy} r="4.5" />
                      ))}
                      {dots.active === key && <LockRing cx={x(r.mean_difference)} cy={cy} r={12} />}
                      <rect x="0" y={y0} width={w} height={ROW} style={{ fill: "transparent" }} {...dots.bind(text, key)} />
                    </g>
                  );
                })}
              </g>
            );
          }}
        </Chart>
      </Figure>
      <h3 className="ev-sub-h">{tx.subRatio}</h3>
      <Legend
        items={[
          { label: tx.legendEarlier, color: C(3), kind: "box" },
          { label: tx.legendHere, color: C(1), kind: "box" },
        ]}
      />
      <Figure readout={bars.text} ro={bars}>
        <Chart
          height={HB}
          coord={(px, _py, w) => tx.coordRatio(Math.max(0, lin(12, w - 56, 0, rmax)(px)))}
          label={tx.labelRatio(all.map((a) => [a.label, a.v] as const))}
        >
          {(w) => {
            const L = 12;
            const R = 56;
            const x = lin(0, rmax, L, w - R);
            return (
              <g>
                {ticks(0, rmax, 1).map((t) => (
                  <g key={t}>
                    <line className="ev-grid" x1={x(t)} x2={x(t)} y1={18} y2={18 + all.length * BROW} />
                    <text className="ev-t" x={x(t)} y={HB - 8} textAnchor="middle">
                      {t}×
                    </text>
                  </g>
                ))}
                <line className="ev-ref ev-fade" x1={x(1)} x2={x(1)} y1={12} y2={18 + all.length * BROW} />
                <text className="ev-t ev-t-strong" x={x(1) + 4} y={11}>
                  {tx.oneX}
                </text>
                {all.map((a, i) => {
                  const y0 = 18 + i * BROW;
                  const text = tx.readoutRatio(a.label, a.v);
                  return (
                    <g key={a.key}>
                      <text className="ev-t" x={L} y={y0 + 12}>
                        {a.label}
                      </text>
                      <rect className="ev-growx" x={x(0)} y={y0 + 17} width={Math.max(1, x(Math.min(a.v, rmax)) - x(0))} height="9" style={{ fill: a.own ? C(1) : C(3), "--i": i } as CSSProperties} />
                      {bars.active === a.key && <LockRing cx={x(Math.min(a.v, rmax))} cy={y0 + 21.5} r={11} />}
                      <text
                        className="ev-t ev-t-strong"
                        x={a.v > rmax ? w - 4 : x(a.v) + 6}
                        y={a.v > rmax ? y0 + 12 : y0 + 26}
                        textAnchor={a.v > rmax ? "end" : "start"}
                      >
                        {fmtR(a.v)}×{a.v > rmax ? tx.offAxis : ""}
                      </text>
                      <rect x="0" y={y0} width={w} height={BROW} style={{ fill: "transparent" }} {...bars.bind(text, a.key)} />
                    </g>
                  );
                })}
              </g>
            );
          }}
        </Chart>
      </Figure>
      <p className="ev-caption">
        {tx.caption(
          same,
          rows.length,
          nSeeds,
          head.map((r) => ({ metric: METRIC_LABEL[r.metric] ?? r.metric, diff: r.mean_difference })),
          head[0].comparison,
          Math.min(...ratios.map((r) => r.v)),
          Math.max(...ratios.map((r) => r.v)),
          small.length > 0 ? { n: small.length, min: Math.min(...small.map((s) => s.v)), max: Math.max(...small.map((s) => s.v)) } : null,
          big,
        )}
      </p>
      <p className="ev-note">
        {tx.note(rows[0].a, rows[0].b, dlo)}
      </p>
    </>
  );
}
