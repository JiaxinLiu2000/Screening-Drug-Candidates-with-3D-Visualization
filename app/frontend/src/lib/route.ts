/**
 * 路由：hash，无库。
 *
 *   #/                工作台（有当前批次就是结果，没有就是投入）
 *   #/m/<input_index> 工作台 + 单体弹层
 *   #/evidence        证据页；#/evidence/<id> 滚到那一节
 *   #/history         跑过的
 *   #/provenance      数从哪来
 *   #/help            怎么读
 *
 * 为什么是 hash：后端只托管 API，静态文件由任意服务器发，hash 路由不要求服务器
 * 改写 URL；浏览器后退、复制链接、中键新标签都原生可用。
 *
 * 不认识的 hash 一律落到工作台，不抛错 —— 地址栏是用户可写的。
 */

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

/** 证据页九节的 id，顺序即页面顺序。 */
export const EVIDENCE_IDS = [
  "space",
  "splits",
  "curves",
  "abstention",
  "calibration",
  "modality",
  "seeds",
  "external",
  "representation",
] as const;

export type EvidenceId = (typeof EVIDENCE_IDS)[number];

export type Route =
  | { name: "workspace" }
  | { name: "molecule"; index: number }
  | { name: "evidence"; id: EvidenceId | null }
  | { name: "history" }
  | { name: "provenance" }
  | { name: "help" };

export type RouteName = Route["name"];

const isEvidenceId = (s: string): s is EvidenceId =>
  (EVIDENCE_IDS as readonly string[]).includes(s);

/** `#/m/3` → `{name:"molecule", index:3}`。输入是 `location.hash`，可以带或不带 `#`。 */
export function parseHash(hash: string): Route {
  const path = hash.replace(/^#/, "").split("?")[0];
  const parts = path.split("/").filter(Boolean);
  const [head, arg] = parts;

  switch (head) {
    case "m": {
      // 只认非负整数。`#/m/abc`、`#/m/-1`、`#/m/1.5` 都回工作台，
      // 否则下游会拿一个 NaN 去找行。
      if (arg !== undefined && /^\d+$/.test(arg)) {
        return { name: "molecule", index: Number(arg) };
      }
      return { name: "workspace" };
    }
    case "evidence":
      return { name: "evidence", id: arg && isEvidenceId(arg) ? arg : null };
    case "history":
      return { name: "history" };
    case "provenance":
      return { name: "provenance" };
    case "help":
      return { name: "help" };
    default:
      return { name: "workspace" };
  }
}

/** `{name:"molecule", index:3}` → `#/m/3` */
export function href(route: Route): string {
  switch (route.name) {
    case "workspace":
      return "#/";
    case "molecule":
      return `#/m/${route.index}`;
    case "evidence":
      return route.id ? `#/evidence/${route.id}` : "#/evidence";
    case "history":
      return "#/history";
    case "provenance":
      return "#/provenance";
    case "help":
      return "#/help";
  }
}

/**
 * 跳转。默认压一条历史（后退可回）；`replace` 用于"纠正地址"这类不该留痕的跳转，
 * 比如弹层关闭后回到工作台时若想让后退直接离开工作台。
 */
export function navigate(route: Route, opts: { replace?: boolean } = {}): void {
  const target = href(route);
  if (location.hash === target || (target === "#/" && location.hash === "")) return;
  if (opts.replace) {
    // 直接写 location.replace(#…) 会触发 hashchange，订阅者因此更新
    location.replace(target);
  } else {
    location.hash = target;
  }
}

/* ---------------------------------------------------------------- 页面切换（View Transition）
 *
 * 路由状态不直接读 location.hash，而是读模块里的 `shown`：hashchange（含浏览器后退）
 * 到来时，若路由名变了就把「换 shown + 同步渲染」包进 document.startViewTransition，
 * 这样 前进 / 后退 / navigate() / 点链接 走同一条路。同一路由内换参数（单体 ↑/↓、
 * 证据锚点）和减少动效、浏览器不支持时直接切换。
 *
 * <html data-vt="forward|back|layer"> 在过渡期间存在，CSS 用它选方向；
 * 弹层（Sheet）看到它就跳过自己的进出动画，交给 VT 形变。
 */

const ORDER: RouteName[] = ["workspace", "molecule", "history", "provenance", "help", "evidence"];

export type VtKind = "forward" | "back" | "layer";

/** 从 a 到 b 是哪种过渡。工作台 ↔ 单体弹层是 layer，其余按页序定方向。 */
export function vtKind(a: RouteName, b: RouteName): VtKind {
  if ((a === "workspace" && b === "molecule") || (a === "molecule" && b === "workspace")) return "layer";
  return ORDER.indexOf(b) >= ORDER.indexOf(a) ? "forward" : "back";
}

let shown = typeof location === "undefined" ? "" : location.hash;
let pending = false;
const listeners = new Set<() => void>();
let preload: ((route: Route) => Promise<unknown>) | null = null;

/**
 * 等换页的 View Transition 结束再做重活（图表、蜂群的首次挂载），免得和过渡抢主线程。
 * 没有进行中的过渡就立刻执行。返回取消函数。
 */
export function afterTransition(cb: () => void): () => void {
  if (document.documentElement.dataset.vt === undefined) {
    cb();
    return () => undefined;
  }
  let live = true;
  const fire = () => {
    if (live) cb();
  };
  const mo = new MutationObserver(() => {
    if (document.documentElement.dataset.vt === undefined) {
      mo.disconnect();
      requestAnimationFrame(fire);
    }
  });
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-vt"] });
  return () => {
    live = false;
    mo.disconnect();
  };
}

/** 同上，给组件用：过渡期间返回 false，结束后变 true。`useState(false)` 起步，所以首帧不挂重活。 */
export function useAfterTransition(): boolean {
  const [ready, setReady] = useState(() => document.documentElement.dataset.vt === undefined);
  useEffect(() => (ready ? undefined : afterTransition(() => setReady(true))), [ready]);
  return ready;
}

/** App 注册：换页前先把目标页的分片取下来，VT 拍到的新画面才不是骨架屏。 */
export function setRoutePreload(fn: (route: Route) => Promise<unknown>): void {
  preload = fn;
}

const canTransition = () =>
  typeof document.startViewTransition === "function" &&
  !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function apply(): void {
  shown = location.hash;
  listeners.forEach((l) => l());
}

/** 过渡开始后那一道竖直扫描线，从左到右（返回时从右到左）。 */
function sweepLine(kind: VtKind): void {
  if (kind === "layer") return;
  document.querySelectorAll(".vt-scan").forEach((n) => n.remove());
  const line = document.createElement("div");
  line.className = "vt-scan";
  document.body.append(line);
  const w = window.innerWidth;
  const from = kind === "forward" ? 0 : w;
  const to = kind === "forward" ? w : 0;
  const anim = line.animate(
    [{ transform: `translateX(${from}px)`, opacity: 1 }, { transform: `translateX(${to}px)`, opacity: 0.2 }],
    { duration: 420, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "forwards" },
  );
  anim.finished.finally(() => line.remove());
}

function onHashChange(): void {
  if (location.hash === shown || pending) return;
  const from = parseHash(shown);
  const to = parseHash(location.hash);
  if (from.name === to.name || !canTransition()) {
    apply();
    return;
  }
  pending = true;
  void (preload?.(to) ?? Promise.resolve())
    .catch(() => undefined)
    .then(() => {
      pending = false;
      // 等分片的时候地址可能又变了：以现在的为准
      const target = parseHash(location.hash);
      if (target.name === from.name) {
        apply();
        return;
      }
      const kind = vtKind(from.name, target.name);
      const root = document.documentElement;
      root.dataset.vt = kind;
      const t = document.startViewTransition(() => flushSync(apply));
      void t.ready.then(() => sweepLine(kind)).catch(() => undefined);
      void t.finished.finally(() => {
        delete root.dataset.vt;
      });
    });
}

function subscribe(onChange: () => void): () => void {
  if (listeners.size === 0) window.addEventListener("hashchange", onHashChange);
  listeners.add(onChange);
  // 订阅之前发生的 hash 变化（启动屏期间）没人听，补上
  if (shown !== location.hash) queueMicrotask(apply);
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) window.removeEventListener("hashchange", onHashChange);
  };
}

const snapshot = () => shown;
const serverSnapshot = () => "";

/** 当前路由。换页走 View Transition（见上），同一个 hash 返回同一个对象。 */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return useMemo(() => parseHash(hash), [hash]);
}

/** 稳定的 `navigate`，给 effect 依赖用。 */
export function useNavigate(): typeof navigate {
  return useCallback(navigate, []);
}
