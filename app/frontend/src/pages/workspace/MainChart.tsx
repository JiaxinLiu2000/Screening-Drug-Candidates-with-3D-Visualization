/**
 * 结果页唯一的大图，两个视图：
 *
 *   可信度地图   x = 毒性侧离训练集多近，y = 结合侧离训练集多近。两条门限线随滑块
 *               实时移动，右上象限 = 两边都可信。回答「为什么这些不可信、差在哪一侧」。
 *   结合 × 风险  x = 预测结合分数（锚定尺 + 常见范围带），y = 最高毒性风险。右下角是
 *               想要的位置。不可信的点是空心虚线，位置只是参考。
 *
 * 点与列表行双向联动：悬停点 → 行高亮，悬停行 → 点出锁定环；点击开单体弹层。
 * 键盘：整张图是一个 Tab 停靠点，←/→（↑/↓）在点之间走，Enter 打开。
 */

import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useT } from "../../lib/i18n";
import { SCALE, scalePos } from "../../lib/scale";
import { WORKSPACE } from "../../i18n/workspace";
import { Crosshair, LockRing } from "../../ui/hud";
import { nearest, useWidth } from "../../ui/viz";
import { fmt, pct, type RowVM } from "./model";

export type ChartView = "trust" | "bind";

const M = { l: 58, r: 14, t: 14, b: 32 };
const R = 5;

export function MainChart({
  view,
  rows,
  threshold,
  hot,
  onHot,
  onOpen,
}: {
  view: ChartView;
  /** 可见顺序的行（没认出来的没有坐标，会被略去） */
  rows: RowVM[];
  threshold: number;
  hot: number | null;
  onHot: (i: number | null) => void;
  onOpen: (i: number) => void;
}) {
  const tt = useT(WORKSPACE).chart;
  const [ref, w] = useWidth(260);
  const h = w < 520 ? 300 : Math.min(400, Math.round(w * 0.46));
  const pw = w - M.l - M.r;
  const ph = h - M.t - M.b;
  const [rov, setRov] = useState(0);
  const root = useRef<HTMLDivElement>(null);

  // 每个点在当前视图下的坐标，值域 0–1（x 向右，y 向上）
  const pts = useMemo(() => {
    const out: { vm: RowVM; fx: number; fy: number }[] = [];
    for (const vm of rows) {
      const r = vm.row;
      if (view === "trust") {
        const a = r.applicability_affinity?.nn_tanimoto ?? null;
        const t = r.applicability_toxicity.nn_tanimoto;
        if (a === null || t === null) continue;
        out.push({ vm, fx: t, fy: a });
      } else {
        const b = r.affinity_kiba_score;
        const k = r.toxicity_risk_max;
        if (b === null || k === null) continue;
        out.push({ vm, fx: scalePos(b), fy: k });
      }
    }
    return out;
  }, [rows, view]);

  const X = (fx: number) => M.l + fx * pw;
  const Y = (fy: number) => M.t + (1 - fy) * ph;
  const hitPts = pts.map(({ fx, fy }) => ({ x: M.l + fx * pw, y: M.t + (1 - fy) * ph }));
  /** 指针（相对 plot）→ 最近的点；半径 16px，点再密也只会命中一个 */
  const pick = (e: { clientX: number; clientY: number }, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return nearest(hitPts, e.clientX - r.left, e.clientY - r.top, 16);
  };
  const trustedN = pts.filter((p) => p.vm.trust.both).length;

  const label =
    view === "trust"
      ? tt.summaryTrust(pts.length, threshold.toFixed(2), trustedN)
      : tt.summaryBind(pts.length, trustedN);

  /** 容器内位置（0–1）→ 坐标文字 */
  const readout = (fx: number, fy: number) => {
    const px = Math.min(1, Math.max(0, (fx * w - M.l) / pw));
    const py = Math.min(1, Math.max(0, 1 - (fy * h - M.t) / ph));
    return view === "trust"
      ? tt.readTrust(px.toFixed(2), py.toFixed(2))
      : tt.readBind((SCALE.p1 + px * (SCALE.p99 - SCALE.p1)).toFixed(2), pct(py));
  };

  const focusAt = (k: number) => {
    const n = pts.length;
    if (n === 0) return;
    const next = (k + n) % n;
    setRov(next);
    root.current?.querySelector<SVGElement>(`[data-k="${next}"]`)?.focus();
  };
  const onKey = (e: KeyboardEvent<SVGGElement>, k: number, i: number) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      focusAt(k + 1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      focusAt(k - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen(i);
    }
  };

  const xTicks = view === "trust" ? [0, 0.2, 0.4, 0.6, 0.8, 1] : [11, 12, 13, 14];
  const xAt = (v: number) => (view === "trust" ? X(v) : X(scalePos(v)));
  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  const t = Math.min(1, Math.max(0, threshold));
  const thr = t.toFixed(2);
  // 象限标注放不下就藏：区域比字窄 / 比字矮时硬挤只会压在线和别的字上
  const zoneL = X(t) - M.l;
  const zoneR = w - M.r - X(t);
  const zoneT = Y(t) - Y(1);
  const zoneB = Y(0) - Y(t);
  const LBL = 112;
  const tagLeft = zoneR < 116;
  const dot = (vm: RowVM, cx: number, cy: number, style: CSSProperties) => {
    const cls = vm.trust.both ? "pt ok viz-drop" : "pt out viz-drop";
    return vm.origin === "control" ? (
      <path
        className={cls}
        d={`M${cx} ${cy - R * 1.4}L${cx + R * 1.4} ${cy}L${cx} ${cy + R * 1.4}L${cx - R * 1.4} ${cy}Z`}
        style={style}
      />
    ) : (
      <circle className={cls} cx={cx} cy={cy} r={R} style={style} />
    );
  };

  return (
    <div className="mc" ref={root}>
      <Crosshair readout={readout} className="mc-xh">
        <div
          ref={ref}
          className="mc-plot grid-bg"
          onPointerMove={(e) => {
            const k = pick(e, e.currentTarget);
            onHot(k >= 0 ? pts[k].vm.i : null);
            e.currentTarget.style.cursor = k >= 0 ? "pointer" : "";
          }}
          onPointerLeave={() => onHot(null)}
          onClick={(e) => {
            const k = pick(e, e.currentTarget);
            if (k >= 0) onOpen(pts[k].vm.i);
          }}
        >
          <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="group" aria-label={label}>
            {yTicks.map((v) => (
              <g key={v}>
                <line className="mc-grid" x1={M.l} x2={w - M.r} y1={Y(v)} y2={Y(v)} />
                <text className="mc-tick" x={M.l - 8} y={Y(v) + 4} textAnchor="end">
                  {view === "trust" ? v.toFixed(2) : `${v * 100}%`}
                </text>
              </g>
            ))}
            {xTicks.map((v) => (
              <text key={v} className="mc-tick" x={xAt(v)} y={h - M.b + 18} textAnchor="middle">
                {view === "trust" ? v.toFixed(1) : v}
              </text>
            ))}
            <line className="mc-axis" x1={M.l} x2={w - M.r} y1={Y(0)} y2={Y(0)} />
            <line className="mc-axis" x1={M.l} x2={M.l} y1={Y(1)} y2={Y(0)} />
            <text className="mc-title" x={M.l + pw / 2} y={h - 2} textAnchor="middle">
              {view === "trust" ? tt.xTrust : tt.xBind}
            </text>
            <text className="mc-title" transform={`translate(12 ${M.t + ph / 2}) rotate(-90)`} textAnchor="middle">
              {view === "trust" ? tt.yTrust : tt.yBind}
            </text>

            {view === "bind" ? (
              <>
                {/* 常见范围带（实测分布四分位） */}
                <rect
                  className="mc-iqr"
                  x={X(scalePos(SCALE.q1))}
                  y={Y(1)}
                  width={X(scalePos(SCALE.q3)) - X(scalePos(SCALE.q1))}
                  height={ph}
                />
                <text className="mc-q" x={X(scalePos(SCALE.q3)) + 6} y={Y(1) + 14}>
                  {tt.typical(SCALE.q1.toFixed(1), SCALE.q3.toFixed(1))}
                </text>
                <text className="mc-q good" x={w - M.r - 6} y={Y(0) - 8} textAnchor="end">
                  {tt.goodCorner}
                </text>
              </>
            ) : (
              <>
                <rect
                  className="mc-zone"
                  x={X(t)}
                  y={Y(1)}
                  width={Math.max(0, w - M.r - X(t))}
                  height={Math.max(0, Y(t) - Y(1))}
                />
                {zoneR > LBL && zoneT > 28 ? (
                  <text className="mc-q good" x={w - M.r - 6} y={Y(1) + 16} textAnchor="end">
                    {tt.qBoth}
                  </text>
                ) : null}
                {zoneL > LBL && zoneT > 28 ? (
                  <text className="mc-q" x={M.l + 6} y={Y(1) + 16}>
                    {tt.qBind}
                  </text>
                ) : null}
                {zoneR > LBL && zoneB > 28 ? (
                  <text className="mc-q" x={w - M.r - 6} y={Y(0) - 8} textAnchor="end">
                    {tt.qTox}
                  </text>
                ) : null}
                {zoneL > LBL && zoneB > 28 ? (
                  <text className="mc-q" x={M.l + 6} y={Y(0) - 8}>
                    {tt.qNeither}
                  </text>
                ) : null}
                {/* 门限线：滑块动，线跟着动（transform 过渡），不重画 */}
                <g className="mc-thr" style={{ transform: `translateX(${X(t)}px)` }}>
                  <line className="viz-draw" pathLength={1} x1={0} x2={0} y1={Y(0)} y2={Y(1)} />
                  <text className="mc-thr-tag" x={tagLeft ? -4 : 4} y={Y(1) + 38} textAnchor={tagLeft ? "end" : "start"}>
                    {tt.thrTag(thr)}
                  </text>
                </g>
                <g className="mc-thr" style={{ transform: `translateY(${Y(t)}px)` }}>
                  <line className="viz-draw" pathLength={1} x1={M.l} x2={w - M.r} y1={0} y2={0} />
                  <text className="mc-thr-tag" x={M.l + 4} y={zoneT < 22 ? 14 : -5}>
                    {tt.thrTag(thr)}
                  </text>
                </g>
              </>
            )}

            {pts.map(({ vm, fx, fy }, k) => {
              const cx = X(fx);
              const cy = Y(fy);
              const text = tt.point(vm.id, readout(cx / w, cy / h), vm.trust.both, vm.origin === "control");
              const style = {
                "--i": k >> 2,
                "--dx": `${X(0) - cx}px`,
                "--dy": `${Y(0) - cy}px`,
              } as CSSProperties;
              return (
                <g
                  key={vm.i}
                  className="mc-pt"
                  data-k={k}
                  tabIndex={k === Math.min(rov, pts.length - 1) ? 0 : -1}
                  role="graphics-symbol"
                  aria-label={text}
                  onFocus={() => {
                    setRov(k);
                    onHot(vm.i);
                  }}
                  onBlur={() => onHot(null)}
                  onKeyDown={(e) => onKey(e, k, vm.i)}
                >
                  {dot(vm, cx, cy, style)}
                </g>
              );
            })}
            {pts.map(({ vm, fx, fy }) =>
              hot === vm.i ? <LockRing key={`l${vm.i}`} cx={X(fx)} cy={Y(fy)} r={R + 6} /> : null,
            )}
          </svg>
        </div>
      </Crosshair>
      <ul className="mc-key" aria-hidden="true">
        <li>
          <svg width="14" height="14">
            <circle className="pt ok" cx="7" cy="7" r="5" />
          </svg>
          {tt.keyTrusted}
        </li>
        <li>
          <svg width="14" height="14">
            <circle className="pt out" cx="7" cy="7" r="5" />
          </svg>
          {tt.keyNot}
        </li>
        <li>
          <svg width="14" height="14">
            <path className="pt out" d="M7 0.5L13.5 7L7 13.5L0.5 7Z" />
          </svg>
          {tt.keyControl}
        </li>
      </ul>
      <ul className="vh">
        {pts.map(({ vm }) => (
          <li key={vm.i}>
            {tt.listItem(vm.id, fmt(vm.row.affinity_kiba_score), pct(vm.row.toxicity_risk_max), vm.trust.both)}
          </li>
        ))}
      </ul>
    </div>
  );
}
