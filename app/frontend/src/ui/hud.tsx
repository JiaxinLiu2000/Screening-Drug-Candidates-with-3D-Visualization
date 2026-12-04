/**
 * HUD 共享零件。样式在 design/hud.css，类名词汇见那里。
 *
 *   Decode / useDecode    文字从 mono 乱码逐字解析成终值（≤ 450 ms）
 *   CountUp / useCountUp  数字计数补间（tabular mono），终值精确
 *   Scan                  扫描线子元素（容器要 .scan）
 *   Disclosure            clip-path 擦开的折叠
 *   Crosshair             十字准星 + 实时坐标读数
 *   LockRing              SVG 锁定环
 *
 * 动画层一律 aria-hidden，真实内容始终在读屏层；减少动效下直接给终值。
 */

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { Icon } from "./Icon";

/** 用户要求减少动效。JS 驱动的动画自己查，CSS 的总开关管不到它们。 */
export const reducedMotion = (): boolean =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const cx = (...p: (string | false | null | undefined)[]) => p.filter(Boolean).join(" ");

/* ================================================================ 解码文字 */

const GLYPHS = "01ACGT·+×";

/** 给定帧号的确定性噪声，空白与换行原样保留（版面不抖）。 */
function noise(text: string, frame: number): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      out += ch;
      continue;
    }
    const h = Math.imul(i + 1, 2654435761) ^ Math.imul(frame + 7, 40503);
    out += GLYPHS[(h >>> 8) % GLYPHS.length];
  }
  return out;
}

export interface Decoded {
  /** 已解出的前缀（终值） */
  head: string;
  /** 还没解出的部分（mono 乱码） */
  tail: string;
  done: boolean;
}

/**
 * 文字出现时左到右逐字解析。`text` 变了就重来。总长默认 420 ms，不随字数拉长。
 * 减少动效、空串：直接是终值。
 */
export function useDecode(text: string, ms = 420, delay = 0): Decoded {
  const [n, setN] = useState(text.length);
  const [frame, setFrame] = useState(0);

  // layout effect：第一帧在绘制前就换成乱码，终值不会先闪一下
  useLayoutEffect(() => {
    if (reducedMotion() || text.length === 0) {
      setN(text.length);
      return;
    }
    setN(0);
    setFrame(0);
    const t0 = performance.now() + delay;
    let raf = 0;
    let lastN = -1;
    let lastFrame = -1;
    const tick = (now: number) => {
      const k = Math.max(0, Math.min(1, (now - t0) / ms));
      const nn = k >= 1 ? text.length : Math.floor(k * text.length);
      const f = Math.floor(now / 45);
      if (nn !== lastN) {
        lastN = nn;
        setN(nn);
      }
      if (f !== lastFrame) {
        lastFrame = f;
        setFrame(f);
      }
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text, ms, delay]);

  const cut = Math.min(n, text.length);
  return {
    head: text.slice(0, cut),
    tail: cut >= text.length ? "" : noise(text.slice(cut), frame),
    done: cut >= text.length,
  };
}

/**
 * 解码文字。真实文字在 .vh（读屏）里，ghost 层占住版面，动画层 aria-hidden。
 * `as="span"` 是行内；块级标题用 `as="div"` 并给 className。
 */
export function Decode({
  text,
  className,
  ms,
  delay,
}: {
  text: string;
  className?: string;
  ms?: number;
  delay?: number;
}) {
  const d = useDecode(text, ms, delay);
  // 解完就只留一个真实文字节点：复制、查找、innerText 只看到一份
  if (d.done) return <span className={cx("decode", className)}>{text}</span>;
  return (
    <span className={cx("decode", className)}>
      <span className="vh">{text}</span>
      <span className="decode-ghost" aria-hidden="true">
        {text}
      </span>
      <span className="decode-live" aria-hidden="true">
        {d.head}
        {d.tail ? <span className="decode-noise">{d.tail}</span> : null}
      </span>
    </span>
  );
}

/* ================================================================ 计数 */

/**
 * 数字从 0（或上一个值）计数到目标。最后一帧直接取 target，不经过插值，
 * 所以停下来的数和数据逐位相同。`null` 原样返回。
 */
export function useCountUp(target: number | null, ms = 450): number | null {
  const [shown, setShown] = useState<number | null>(() => (reducedMotion() ? target : target === null ? null : 0));
  const current = useRef<number>(0);

  useEffect(() => {
    if (target === null || reducedMotion()) {
      current.current = target ?? 0;
      setShown(target);
      return;
    }
    const from = current.current;
    if (from === target) {
      setShown(target);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      const v = k >= 1 ? target : from + (target - from) * (1 - Math.pow(1 - k, 3));
      current.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);

  return shown;
}

/** 计数数字：tabular mono。缺值是「—」。 */
export function CountUp({
  value,
  digits = 0,
  suffix,
  className,
  ms,
}: {
  value: number | null | undefined;
  digits?: number;
  suffix?: string;
  className?: string;
  ms?: number;
}) {
  const v = typeof value === "number" && Number.isFinite(value) ? value : null;
  const shown = useCountUp(v, ms);
  if (v === null) return <span className={cx("num", className)}>—</span>;
  // 落定后只剩一个文本节点
  if (shown === null || shown === v) {
    return (
      <span className={cx("num mono", className)}>
        {v.toFixed(digits)}
        {suffix}
      </span>
    );
  }
  return (
    <span className={cx("num mono", className)}>
      <span className="vh">
        {v.toFixed(digits)}
        {suffix}
      </span>
      <span aria-hidden="true">
        {(shown ?? v).toFixed(digits)}
        {suffix}
      </span>
    </span>
  );
}

/* ================================================================ 扫描线 */

/**
 * 扫描线子元素：放在 `.scan` 容器里。`trigger` 变了重扫一次；`loop` 循环
 * （只给真实的加载态，加载结束就不再渲染它）。
 */
export function Scan({ trigger, loop = false }: { trigger?: string | number; loop?: boolean }) {
  return <span key={trigger} className="scan-beam" data-loop={loop ? "" : undefined} aria-hidden="true" />;
}

/* ================================================================ 折叠 */

export interface DisclosureProps {
  /** 标题行内容（按钮里，右边自带箭头） */
  summary: ReactNode;
  children: ReactNode;
  /** 受控；不给就自己管 */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  headClassName?: string;
  /** 标题行的可访问名；summary 不是纯文字时给 */
  label?: string;
}

/**
 * 折叠。内容 clip-path 纵向擦开，边缘跟一条扫描线，blur 4→0 + 淡入；收起比展开快。
 * 收起时内容 inert + visibility:hidden，键盘够不着。
 */
export function Disclosure({
  summary,
  children,
  open,
  defaultOpen = false,
  onOpenChange,
  className,
  headClassName,
  label,
}: DisclosureProps) {
  const [inner, setInner] = useState(defaultOpen);
  const isOpen = open ?? inner;
  const [flash, setFlash] = useState(0);
  const first = useRef(true);
  const id = useId();

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setFlash((n) => n + 1);
  }, [isOpen]);

  const toggle = useCallback(() => {
    const next = !isOpen;
    if (open === undefined) setInner(next);
    onOpenChange?.(next);
  }, [isOpen, open, onOpenChange]);

  return (
    <div className={cx("disc", className)} data-open={isOpen ? "" : undefined}>
      <button
        type="button"
        className={cx("disc-head", headClassName)}
        aria-expanded={isOpen}
        aria-controls={id}
        aria-label={label}
        onClick={toggle}
      >
        <span>{summary}</span>
        <Icon name="chevron-down" className="disc-caret" />
      </button>
      <div className="disc-body" id={id} role="region" aria-label={label}>
        <div className="disc-inner" inert={!isOpen}>
          {children}
        </div>
        {flash > 0 ? <i key={flash} className="disc-edge" aria-hidden="true" /> : null}
      </div>
    </div>
  );
}

/* ================================================================ 十字准星 */

/**
 * 十字准星 + 读数：指针在容器里时跟随，读数由 `readout(fx, fy)` 给（fx、fy 是 0–1
 * 的容器内位置，调用方负责换算成坐标值）；返回 null 不显示读数。
 * 容器内放 SVG/画布。准星只在精确指针（鼠标/笔）上出现。
 */
export function Crosshair({
  readout,
  className,
  children,
  ...rest
}: Omit<HTMLAttributes<HTMLDivElement>, "onPointerMove" | "onPointerLeave"> & {
  readout: (fx: number, fy: number) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [text, setText] = useState<ReactNode>(null);

  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || e.pointerType === "touch") return;
    const r = el.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const fx = Math.min(1, Math.max(0, x / r.width));
    const fy = Math.min(1, Math.max(0, y / r.height));
    el.style.setProperty("--cx", String(x));
    el.style.setProperty("--cy", String(y));
    el.dataset.on = "";
    if (fx > 0.65) el.dataset.right = "";
    else delete el.dataset.right;
    if (fy < 0.2) el.dataset.low = "";
    else delete el.dataset.low;
    setText(readout(fx, fy));
  };

  const style: CSSProperties | undefined = rest.style;
  return (
    <div
      {...rest}
      ref={ref}
      style={style}
      className={cx("xhair", className)}
      onPointerMove={move}
      onPointerLeave={() => {
        delete ref.current?.dataset.on;
      }}
    >
      {children}
      <span className="xhair-line xhair-v" aria-hidden="true" />
      <span className="xhair-line xhair-h" aria-hidden="true" />
      <span className="xhair-read" aria-hidden="true">
        {text}
      </span>
    </div>
  );
}

/* ================================================================ 锁定环 */

/** SVG 里的锁定环：两圈细环收缩到 (cx, cy)。放在 <svg> 里，和点同一坐标系。 */
export function LockRing({ cx, cy, r = 9 }: { cx: number; cy: number; r?: number }) {
  return (
    <g aria-hidden="true">
      <circle className="lock-ring" cx={cx} cy={cy} r={r} />
      <circle className="lock-ring inner" cx={cx} cy={cy} r={Math.max(2, r - 4)} />
    </g>
  );
}
