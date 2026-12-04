/**
 * 工作台图表的通用零件（证据页的 `ui/evChart.tsx` 之外的那几样）。
 *
 * 和 evChart 一样不用图表库：几何按**真实像素**算，字永远是 11–12px。
 */

import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/** 量容器宽度：首帧同步量，之后跟着窗口、侧栏变化。 */
export function useWidth(min = 200): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(min);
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
 * 蜂群布局：一维位置 xs 不动，给每个点算一个垂直偏移，让相邻点不叠在一起。
 * 按 x 从小到大逐个落位，每个点取离中线最近的、与已落位点都不相撞的偏移。
 * 返回与 xs 同序的偏移（px，正数向下）。
 */
export function swarm(xs: number[], r: number, gap = 1): number[] {
  const d = 2 * r + gap;
  const order = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b]);
  const placed: { x: number; y: number }[] = [];
  const out = new Array<number>(xs.length).fill(0);
  for (const i of order) {
    const x = xs[i];
    let y = 0;
    for (let k = 0; ; k++) {
      // 0, +d/2, -d/2, +d, -d …
      y = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (d / 2);
      if (placed.every((p) => (p.x - x) ** 2 + (p.y - y) ** 2 >= d * d)) break;
      if (k > 80) break;
    }
    placed.push({ x, y });
    out[i] = y;
  }
  return out;
}

/**
 * 最近点命中：一个监听器代替每个点一个命中圆。
 * 53 个点挤在窄图里时，每点各带 12px 半径的命中圆会互相盖住，点到谁看运气；
 * 这里按指针到各点的距离取最近的，`maxD` 以外算没点中。返回下标或 -1。
 */
export function nearest(pts: readonly { x: number; y: number }[], x: number, y: number, maxD: number): number {
  let best = -1;
  let bd = maxD * maxD;
  for (let k = 0; k < pts.length; k++) {
    const d = (pts[k].x - x) ** 2 + (pts[k].y - y) ** 2;
    if (d <= bd) {
      bd = d;
      best = k;
    }
  }
  return best;
}

/** 窄/宽断点随媒体查询变化（不是只在挂载时读一次）。 */
export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useLayoutEffect(() => {
    const mq = window.matchMedia(query);
    const sync = () => setOn(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [query]);
  return on;
}
