/**
 * 星轨图。
 *
 * 靶点在正中心，分子绕着它转：**离圆心越远结合越强，转得越偏风险越高**。
 * 这是 docs/frontend/mockup 里定下来的方向，这里是它的上线版。
 *
 * 为什么是极坐标而不是散点：读者要先回答的问题是"这一批行不行"。一圈点离
 * 圆心的远近，隔着一个会议室也能读；一张散点图的横轴要先找到刻度才能读。
 * 代价是排序没了 —— 同半径的两个分子一样好，眼睛分不出谁更好 —— 所以结果页
 * 旁边补了一列排名。
 *
 * 半径用的是**和报告同一把尺子**（M.scale：中位 11.5，四分位 11.2–11.9），
 * 不是按本批次最大最小值拉伸。按批次缩放会让每一批的"远"含义不同，两批之间
 * 就没法比了。
 */

import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import type { ScreenRow } from "../lib/api";
import { SCALE } from "../lib/scale";
import { trustOf } from "../lib/trust";


/** 下方留 60° 缺口给结合分数的刻度；没有缺口，最低风险和最高风险会重叠。 */
const SWEEP = 300;
const START = -150;

const angleFor = (risk: number) => START + risk * SWEEP;

function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const t = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
}

function arcPath(cx: number, cy: number, r: number, a0: number, a1: number): string {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export interface RingPoint {
  index: number;
  label: string;
  bind: number | null;
  risk: number | null;
  dist: number | null;
  trusted: boolean;
  failed: boolean;
  /** 被筛选条件排除：淡出而不是删掉，少了几个点读者不会发现，淡了会。 */
  dimmed: boolean;
}

export function rowsToPoints(
  rows: ScreenRow[],
  isDimmed: (row: ScreenRow) => boolean = () => false,
): RingPoint[] {
  return rows.map((r) => ({
    index: r.input_index,
    label: `#${r.input_index + 1}`,
    bind: r.affinity_kiba_score,
    risk: r.toxicity_risk_max,
    dist: r.applicability_toxicity.nn_tanimoto,
    // 点的位置由两个轴合起来定，所以两个判断里有一个不可信，这个点的
    // 位置就不该读成实心的。
    trusted: trustOf(r).both,
    failed: r.error !== null,
    dimmed: isDimmed(r),
  }));
}

export interface HoverInfo {
  point: RingPoint;
  x: number;
  y: number;
}

export function Ring({
  points,
  hubLabel,
  hubSub,
  selected,
  onSelect,
  onHover,
  showAxes = true,
  busy = null,
}: {
  points: RingPoint[];
  hubLabel: string;
  hubSub?: string;
  selected: number | null;
  onSelect: (index: number) => void;
  onHover: (info: HoverInfo | null) => void;
  /** 批次为空时关掉：给不存在的数据画轴只会压住页面上的话。 */
  showAxes?: boolean;
  /**
   * 正在等什么东西跑完。
   *
   * 画在外圈那条弧上，因为那条弧就是这一页的主体 —— 读者盯着的地方正在动，
   * 而不是角落里另起一根进度条。`fraction` 有值就按比例填（打分会按块回报
   * 完成数），为 null 就扫 —— Vina 在跑完之前什么都不报，填多少都是编的。
   */
  busy?: { fraction: number | null } | null;
}) {
  const W = 760;
  const H = 620;
  const cx = W / 2;
  const cy = H / 2 + 6;
  const rMin = 96;
  const rMax = Math.min(cx, cy) - 46;

  const radiusFor = useCallback(
    (v: number) => {
      const c = Math.min(SCALE.hi, Math.max(SCALE.lo, v));
      return rMin + ((c - SCALE.lo) / (SCALE.hi - SCALE.lo)) * (rMax - rMin);
    },
    [rMax],
  );

  const bands = useMemo(() => {
    const r1 = radiusFor(SCALE.q1);
    const r3 = radiusFor(SCALE.q3);
    const b1 = radiusFor(SCALE.median - SCALE.band);
    const b3 = radiusFor(SCALE.median + SCALE.band);
    return {
      quartile: { r: (r1 + r3) / 2, w: r3 - r1 },
      plusMinus: { r: (b1 + b3) / 2, w: b3 - b1 },
      median: radiusFor(SCALE.median),
    };
  }, [radiusFor]);

  const ticks = useMemo(() => {
    const step = (SCALE.hi - SCALE.lo) / 3;
    const out: { v: number; r: number }[] = [];
    for (let v = SCALE.lo; v <= SCALE.hi + 1e-9; v += step) {
      out.push({ v, r: radiusFor(v) });
    }
    return out;
  }, [radiusFor]);

  const placed = useMemo(
    () =>
      points
        // 结合或风险缺一个就画不出位置。这些行在表里仍然在，带着它们自己的
        // 原因 —— 这里静默跳过，不能编一个坐标出来。
        .filter((p) => p.bind !== null && p.risk !== null)
        .map((p) => {
          const bind = p.bind as number;
          const risk = p.risk as number;
          const [x, y] = polar(cx, cy, radiusFor(bind), angleFor(risk));
          return {
            ...p,
            x,
            y,
            offScale: bind < SCALE.lo || bind > SCALE.hi,
          };
        }),
    [points, cx, cy, radiusFor],
  );

  const svgRef = useRef<SVGSVGElement>(null);
  const [focusIdx, setFocusIdx] = useState(0);

  /** 键盘走点：左右换点、回车选中。没有它，这张图对键盘用户不存在。 */
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (placed.length === 0) return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        setFocusIdx((i) => (i + 1) % placed.length);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        setFocusIdx((i) => (i - 1 + placed.length) % placed.length);
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onSelect(placed[focusIdx].index);
      }
    },
    [placed, focusIdx, onSelect],
  );

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={
        // 投入页用的是空环，那里没有 hubLabel 也没有点。照原来的模板拼出来的
        // 是「：0 个分子，离圆心越远结合越强」—— 开头一个孤零零的冒号，后面
        // 讲的是一批还不存在的分子。
        hubLabel
          ? `${hubLabel}：${placed.length} 个分子，离圆心越远结合越强，转得越偏风险越高`
          : "还没有分子的空环，中间是这一页的标题和按钮"
      }
      tabIndex={placed.length > 0 ? 0 : -1}
      onKeyDown={onKeyDown}
      onBlur={() => onHover(null)}
    >
      {/* ±0.6 带与四分位带：用描边宽度表示带宽，一个元素而不是两个圆加一个洞。

          `pathLength={1}` 把这几条弧的长度归一化成 1，于是 CSS 里可以直接用
          `stroke-dasharray: 1` + `stroke-dashoffset: 1 → 0` 把它们"画"出来，
          不必用 JS 去量 `getTotalLength()`。三条弧半径不同、长度不同，归一化之
          后同一条规则就能管住全部。 */}
      <path
        className="po-band2"
        pathLength={1}
        d={arcPath(cx, cy, bands.plusMinus.r, START, START + SWEEP)}
        strokeWidth={bands.plusMinus.w.toFixed(2)}
      />
      <path
        className="po-band"
        pathLength={1}
        d={arcPath(cx, cy, bands.quartile.r, START, START + SWEEP)}
        strokeWidth={bands.quartile.w.toFixed(2)}
      />
      <path
        className="po-med"
        pathLength={1}
        d={arcPath(cx, cy, bands.median, START, START + SWEEP)}
      />

      {ticks.map((t) => (
        <g key={t.v}>
          <path className="po-grid" d={arcPath(cx, cy, t.r, START, START + SWEEP)} />
          <text className="po-tick" x={cx} y={cy + t.r + 13} textAnchor="middle">
            {t.v.toFixed(1)}
          </text>
        </g>
      ))}

      <path
        className="po-rim"
        pathLength={1}
        d={arcPath(cx, cy, rMax, START, START + SWEEP)}
      />

      {/* 加载弧：压在外圈那条弧上，同一条路径同一个半径，所以它看起来就是外
          圈自己在亮。`pathLength={1}` 让比例可以直接当 dasharray 写。 */}
      {busy ? (
        <path
          className="po-load"
          data-mode={busy.fraction === null ? "sweep" : "fill"}
          pathLength={1}
          d={arcPath(cx, cy, rMax, START, START + SWEEP)}
          style={
            busy.fraction === null
              ? undefined
              : {
                  strokeDasharray: `${Math.max(0.004, Math.min(1, busy.fraction))} 1`,
                }
          }
        />
      ) : null}

      {/* 风险辐条。刻度贴着中心圆走，不贴外圈 —— 外圈是蛋白名字的地盘。 */}
      {showAxes
        ? [0, 0.25, 0.5, 0.75, 1].map((q) => {
            const a = angleFor(q);
            const [x0, y0] = polar(cx, cy, rMin, a);
            const [x1, y1] = polar(cx, cy, rMax, a);
            const [lx, ly] = polar(cx, cy, rMin - 13, a);
            return (
              <g key={q}>
                <line className="po-spoke" x1={x0} y1={y0} x2={x1} y2={y1} />
                <text className="po-tick" x={lx} y={ly + 4} textAnchor="middle">
                  {q.toFixed(2)}
                </text>
              </g>
            );
          })
        : null}

      <text className="po-ax" x={cx} y={cy + rMax + 34} textAnchor="middle">
        结合分数 →
      </text>
      {showAxes ? (
        <text
          className="po-ax"
          x={polar(cx, cy, rMin - 32, angleFor(0.5))[0]}
          y={polar(cx, cy, rMin - 32, angleFor(0.5))[1]}
          textAnchor="middle"
        >
          风险 →
        </text>
      ) : null}

      {/* `i` 只用来认键盘焦点落在第几个上；入场错峰用的是半径，见下。 */}
      {placed.map((p, i) => (
        <g
          key={p.index}
          className="pt-g"
          data-dim={p.dimmed}
          tabIndex={-1}
          // 从圆心飞到自己的位置。前两个变量是"从圆心到这里"的反向位移，动画的
          // 起点就用它 —— 每个点的落点不同，所以位移只能逐点算，没法写死在
          // CSS 里。
          //
          // 错峰按**离圆心的距离**，不按数组下标：下标是当前排序的顺序，而排序
          // 是用户点出来的（结合/风险/距离），按它错峰等于让同一批点在不同排序
          // 下飞出不同的形状，而那个形状不表示任何东西。按距离排，近的先落、远
          // 的后落，看起来才像被甩出去。
          style={
            {
              "--fly-x": `${cx - p.x}px`,
              "--fly-y": `${cy - p.y}px`,
              "--fly-delay": `${Math.round(
                Math.min(Math.hypot(p.x - cx, p.y - cy) / (rMax || 1), 1) * 360,
              )}ms`,
            } as CSSProperties
          }
          onMouseEnter={(e) => onHover({ point: p, x: e.clientX, y: e.clientY })}
          onMouseMove={(e) => onHover({ point: p, x: e.clientX, y: e.clientY })}
          onMouseLeave={() => onHover(null)}
          onClick={() => onSelect(p.index)}
        >
          {/* 命中区。看不见，只管接鼠标。

              没有它的时候，域外的点**几乎点不中**：它们画成 `fill: none` 的虚
              线圈（`.pt.warn`），SVG 里没有填充就没有内部命中区，只有画出来的
              那几段虚线能接到指针。瞄准圈心时命中的是它背后的分位带，于是
              `onMouseEnter` 从不触发、悬浮卡片从不出现 —— 而一批里大多数点都
              是域外的，所以这张图看起来就是"悬浮没反应"。

              半径取 12，比点本身的 6 大一圈：虚线圈的笔画只有 1.6px，按它的实
              际轮廓瞄准是在要求用户精确到一两个像素。 */}
          <circle className="pt-hit" cx={p.x} cy={p.y} r={12} />
          {selected === p.index ? (
            <circle className="pt-sel" cx={p.x} cy={p.y} r={11} />
          ) : null}
          <circle
            className={`pt ${p.failed ? "err" : p.trusted ? "ok" : "warn"}`}
            cx={p.x}
            cy={p.y}
            r={focusIdx === i ? 8 : 6}
          >
            <title>
              {p.label} · 结合 {p.bind?.toFixed(4)} · 风险 {p.risk?.toFixed(4)}
            </title>
          </circle>
          {p.offScale ? (
            <text className="pt-off" x={p.x} y={p.y - 10} textAnchor="middle">
              !
            </text>
          ) : null}
        </g>
      ))}

      {/* 中心：这一批是对着谁打的分。

          `hubLabel` 给空字符串时整块不画 —— 投入页用的就是这个空环，那里圆心
          属于行动按钮，在它背后铺一个实心圆只会把字盖住。设计稿里这条写的是
          「the centre belongs to the call to action」。 */}
      {hubLabel ? (
        <>
          <circle className="po-hub" cx={cx} cy={cy} r={rMin - 42} />
          <text
            className="po-hub-t"
            x={cx}
            y={hubSub ? cy : cy + 4}
            textAnchor="middle"
          >
            {hubLabel}
          </text>
          {hubSub ? (
            <text className="po-hub-s" x={cx} y={cy + 15} textAnchor="middle">
              {hubSub}
            </text>
          ) : null}
        </>
      ) : null}
    </svg>
  );
}
