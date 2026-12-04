/**
 * 证据页图表的公用零件。
 *
 * 没有图表库：几何（比例尺、条、折线）写在各节里，这里只放每张图都要的四样：
 *
 *   - `Chart`：量容器宽度，按**真实像素**画。固定 viewBox 再等比缩放的话，手机上
 *     12px 的字会缩成 6px；这里让几何跟着宽度重算，字永远是 11–12px。
 *   - `useReadout`：悬浮和键盘聚焦共用的「读数」。图上的数不直接堆满标签，
 *     而是聚焦/悬浮哪个元素，图下面那一行就写出它的全部数值（提示语只在页头
 *     写一次）。触屏和读屏（`aria-live`）也走这一条，不依赖 hover。
 *   - `Scrub`：给连续轴（校准曲线、直方图）一个键盘可达的游标 —— 一条曲线
 *     没法给每个点都放一个 Tab 停靠点。
 *   - `lin` / `ticks`：比例尺与刻度。
 */

import { EVIDENCE } from "../i18n/evidence";
import { useT } from "../lib/i18n";
import { Crosshair, Scan } from "./hud";
import {
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

/** 线性比例尺：定义域 [d0,d1] → 值域 [r0,r1]。 */
export function lin(d0: number, d1: number, r0: number, r1: number) {
  const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
  return (v: number) => r0 + (v - d0) * k;
}

/** 从 lo 到 hi、步长 step 的刻度；用整数步数乘出来，免得 0.1 累加出浮点尾巴。 */
export function ticks(lo: number, hi: number, step: number): number[] {
  const out: number[] = [];
  const n = Math.round((hi - lo) / step);
  for (let i = 0; i <= n; i++) out.push(Math.round((lo + i * step) / step) * step);
  return out;
}

export const f4 = (v: number) => v.toFixed(4);
export const pct1 = (v: number) => `${(v * 100).toFixed(1)}%`;
/** 带符号的差值；用真正的减号，和数字等宽。 */
export const signed = (v: number, d = 4) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(d)}`;

/**
 * 量容器宽度。首帧用同步测量（`useLayoutEffect`），避免先按默认宽度画一帧再跳。
 * `ResizeObserver` 之后跟随窗口、侧栏、字号变化。
 */
function useWidth(min: number): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(640);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setW(Math.max(min, Math.floor(el.clientWidth)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [min]);
  return [ref, w];
}

/**
 * 一张图：容器 + `<svg role="group">`。`label` 是对这张图说明了什么的一句话。
 * 不用 role="img"：img 的子元素对读屏是装饰性的，里面可聚焦的命中元素就读不到了。
 */
export function Chart({
  label,
  height,
  coord,
  minWidth = 240,
  children,
}: {
  label: string;
  /** 数字，或按宽度算高度的函数（方形的图要用后者）。 */
  height: number | ((w: number) => number);
  /** 绘图宽度下限：默认 240（320 宽手机上图框内宽 ~254，刚好不横滚）；标签密的图自己给更大的值，窄屏上在图框内横滚。 */
  minWidth?: number;
  /** 给了就启用十字准星：把图内像素坐标换算成坐标读数文字；返回 null 不显示读数。 */
  coord?: (x: number, y: number, w: number) => string | null;
  children: (w: number) => ReactNode;
}) {
  const [ref, w] = useWidth(minWidth);
  const h = typeof height === "function" ? height(w) : height;
  // 外层是 HUD 容器（信息网格底 + 进场扫描线 + 可选准星），内层只负责量宽
  const body = (
    <>
      <div ref={ref} className="ev-chart-in">
        <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="group" aria-label={label}>
          {children(w)}
        </svg>
      </div>
      <Scan />
    </>
  );
  return coord ? (
    <Crosshair className="ev-chart scan scroller-x grid-bg" readout={(fx, fy) => coord(fx * w, fy * h, w)}>
      {body}
    </Crosshair>
  ) : (
    <div className="ev-chart scan scroller-x grid-bg">{body}</div>
  );
}

/**
 * 读数：悬浮或聚焦的那个元素把一句话写进来，图下面那一行显示它。
 * `bind(text, key)` 返回要铺到可交互元素上的属性；`key` 供图里高亮「当前是哪个」。
 * 渲染时顺手按 key 登记每个元素的文字（同 key 去重，StrictMode 双渲染也安全），
 * `Figure` 把它们列成一份读屏可读的文字替代。
 */
export interface Readout {
  text: string | null;
  active: string | null;
  bind: (text: string, key?: string) => HTMLAttributes<SVGElement> & { tabIndex: 0; role: "graphics-symbol" };
  set: (v: { text: string; key: string } | null) => void;
  texts: Map<string, string>;
}

export function useReadout(): Readout {
  const [state, setState] = useState<{ text: string; key: string } | null>(null);
  const texts = useRef(new Map<string, string>());
  const bind = (text: string, key = text) => {
    texts.current.set(key, text);
    return {
      tabIndex: 0 as const,
      role: "graphics-symbol" as const,
      "aria-label": text,
      className: "ev-hit",
      onFocus: () => setState({ text, key }),
      onBlur: () => setState(null),
      onMouseEnter: () => setState({ text, key }),
      onMouseLeave: () => setState(null),
    };
  };
  return { text: state?.text ?? null, active: state?.key ?? null, bind, set: setState, texts: texts.current };
}

/** 图 + 读数行。读数行永远占一行高度，所以悬浮时下面的文字不会被顶下去；
 *  「悬浮或 Tab 读数」的提示只在页头写一次，不在每张图下重复。 */
export function Figure({
  readout,
  ro,
  children,
}: {
  readout: string | null;
  /** 传入则把图里每个元素的完整数值列成视觉隐藏的文字替代。 */
  ro?: Readout;
  children: ReactNode;
}) {
  return (
    <figure className="ev-fig">
      {children}
      {/* 兄弟节点在 children 之后渲染，此时 ro.texts 已被图里的 bind 填满 */}
      {ro && <Alt texts={ro.texts} />}
      {/* 外层占位、内层才是预报式气泡：悬浮时只换内层，下面的文字不会被顶动 */}
      <p className="ev-readout" aria-live="polite" data-idle={readout === null}>
        <span>{readout ?? ""}</span>
      </p>
    </figure>
  );
}

function Alt({ texts }: { texts: Map<string, string> }) {
  return (
    <ul className="vh">
      {[...texts.values()].map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  );
}
/**
 * 连续轴上的游标。透明矩形盖在绘图区上：指针移动按横坐标换算成第几格；
 * 键盘聚焦后左右方向键逐格走，Home/End 跳端点。
 * 矩形必须 `fill: transparent`，没有填充的 SVG 形状不接收指针事件。
 */
export function Scrub({
  x,
  y,
  width,
  height,
  count,
  index,
  onIndex,
  label,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
  count: number;
  index: number | null;
  onIndex: (i: number | null) => void;
  label: string;
}) {
  const t = useT(EVIDENCE);
  const onPointer = (e: PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const f = (e.clientX - r.left) / r.width;
    onIndex(Math.max(0, Math.min(count - 1, Math.floor(f * count))));
  };
  const onKey = (e: KeyboardEvent<SVGRectElement>) => {
    const at = index ?? 0;
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") next = Math.min(count - 1, at + 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = Math.max(0, at - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = count - 1;
    if (next !== null) {
      e.preventDefault();
      onIndex(next);
    }
  };
  return (
    <rect
      className="ev-hit ev-scrub"
      x={x}
      y={y}
      width={width}
      height={height}
      tabIndex={0}
      role="group"
      aria-label={t.scrubLabel(label)}
      onPointerMove={onPointer}
      onPointerLeave={() => onIndex(null)}
      onFocus={() => onIndex(index ?? 0)}
      onBlur={() => onIndex(null)}
      onKeyDown={onKey}
    />
  );
}

/**
 * 图例：色块 + 文字。放在 HTML 里而不是 SVG 里，窄屏上会自己换行。
 * `pattern` 让不靠颜色深浅也能分辨：hatch 斜纹、dots 点阵、dash 虚线（线型用）。
 */
export function Legend({
  items,
}: {
  items: { label: string; color: string; kind?: "box" | "line" | "band"; pattern?: "hatch" | "dots" | "dash" }[];
}) {
  return (
    <ul className="ev-legend">
      {items.map((it) => (
        <li key={it.label}>
          <i data-kind={it.kind ?? "box"} data-pattern={it.pattern} style={{ color: it.color }} aria-hidden="true" />
          {it.label}
        </li>
      ))}
    </ul>
  );
}
