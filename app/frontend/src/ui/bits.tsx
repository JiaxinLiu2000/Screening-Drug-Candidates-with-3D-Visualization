/**
 * 共用零件。样式在 design/ui.css，类名词汇见那里。
 *
 * 每一个都解决一个具体问题，不是"组件库"：API 尽量小、类型尽量窄。
 *
 *   Button / IconButton / Chip / Segmented / Switch / Slider / SearchInput  控件
 *   TrustCells / Veil / RangeBar / RangeAxis                                 信任与预报条
 *   Sheet / Confirm / Menu / Tip / Hint / Toasts                             浮层
 *   Empty / Skeleton / Progress / Num                                        状态与数字
 *   useCopy / useFlip / useTween / useVeils / usePhone / focusSearch         钩子与函数
 *
 * 动效只动 transform / opacity / 颜色；JS 驱动的两个（useFlip、useTween）自己查
 * prefers-reduced-motion，CSS 那条总开关管不到它们。
 */

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Decode } from "./hud";
import { Icon, type IconName } from "./Icon";
import type { ScreenRow } from "../lib/api";
import { SCALE, scalePos } from "../lib/scale";
import { useStore } from "../lib/store";
import { sideText, trustOf } from "../lib/trust";
import { useLang, useT } from "../lib/i18n";
import { SHELL } from "../i18n/shell";

/** 拼 className，丢掉假值。 */
export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

const reduced = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const EASE = "cubic-bezier(0.2, 0.7, 0.2, 1)";

/** 写 CSS 自定义属性（`--p` 之类）而不绕过类型检查三处。 */
const cssVars = (vars: Record<string, string | number>) => vars as CSSProperties;

/* ================================================================ 控件 */

/** 忙碌标记：八格逐格点亮（减少动效下静止，前三格亮）。 */
function Cells() {
  return (
    <span className="cells" aria-hidden="true">
      {Array.from({ length: 8 }, (_, k) => (
        <i key={k} style={cssVars({ "--k": k })} />
      ))}
    </span>
  );
}

export interface ButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> {
  variant?: "secondary" | "primary" | "ghost" | "danger";
  size?: "sm" | "md" | "xl";
  icon?: IconName;
  /** 进行中：显示转圈、忽略点击。要能取消的话旁边放另一个按钮。 */
  busy?: boolean;
  /** 0–1：按钮自己当进度条（填充从左往右）。给了就隐含 busy。 */
  progress?: number;
  className?: string;
}

export function Button({
  variant = "secondary",
  size = "md",
  icon,
  busy = false,
  progress,
  className,
  children,
  onClick,
  type = "button",
  ...rest
}: ButtonProps) {
  const working = busy || progress !== undefined;
  return (
    <button
      {...rest}
      type={type}
      className={cx(
        "btn",
        variant !== "secondary" && variant,
        size !== "md" && size,
        className,
      )}
      aria-busy={working || undefined}
      onClick={working ? undefined : onClick}
    >
      {progress !== undefined ? (
        <i className="fill" style={cssVars({ "--p": Math.min(1, Math.max(0, progress)) })} />
      ) : null}
      <span className="txt">
        {working ? <Cells /> : icon ? <Icon name={icon} /> : null}
        {children}
      </span>
    </button>
  );
}

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children"> {
  icon: IconName;
  /** 必填：只有图标的按钮没有别的名字可读。同时作为 title。 */
  label: string;
  size?: "sm" | "md";
  plain?: boolean;
  className?: string;
}

export function IconButton({
  icon,
  label,
  size = "md",
  plain = false,
  className,
  type = "button",
  ...rest
}: IconButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={cx("iconbtn", size === "sm" && "sm", plain && "plain", className)}
      aria-label={label}
      title={label}
    >
      <Icon name={icon} />
    </button>
  );
}

/**
 * 可选的方块 chip（蛋白、筛选）。`radio` 用在一组互斥的选项里（role=radio +
 * aria-checked，容器自己写 role=radiogroup）；默认是开关式（aria-pressed）。
 */
export function Chip({
  selected,
  radio = false,
  note,
  className,
  children,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> & {
  selected: boolean;
  radio?: boolean;
  /** 名字后面的小字，如实测条数。 */
  note?: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);

  // 单选组只有一个 tab 停靠点：选中的那个；组里没有选中项时（被搜索筛掉了）
  // 退回第一个，免得整组键盘够不着。方向键在组内移动并选中。
  useEffect(() => {
    if (!radio) return;
    const el = ref.current;
    const group = el?.closest<HTMLElement>('[role="radiogroup"]');
    if (!el || !group) return;
    const hasSelected = group.querySelector('[role="radio"][aria-checked="true"]') !== null;
    const first = group.querySelector<HTMLElement>('[role="radio"]');
    el.tabIndex = selected || (!hasSelected && el === first) ? 0 : -1;
  });

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    rest.onKeyDown?.(e);
    if (!radio || e.defaultPrevented) return;
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step === undefined) return;
    const group = e.currentTarget.closest<HTMLElement>('[role="radiogroup"]');
    const items = Array.from(group?.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)') ?? []);
    const at = items.indexOf(e.currentTarget);
    if (at < 0) return;
    e.preventDefault();
    const next = items[(at + step + items.length) % items.length];
    next.focus();
    next.click();
  };

  return (
    <button
      type="button"
      {...rest}
      ref={ref}
      onKeyDown={onKeyDown}
      className={cx("chip", className)}
      {...(radio
        ? { role: "radio", "aria-checked": selected }
        : { "aria-pressed": selected })}
    >
      {children}
      {note !== undefined ? <small>{note}</small> : null}
    </button>
  );
}

/** 分段控件：几个互斥的视图/排序。选中项 aria-pressed。 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: readonly { value: T; label: ReactNode }[];
  /** 这一组在选什么，读屏用。 */
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  // 滑动指示块：量选中按钮的位置与宽度，写成 --x / --w；容器尺寸变了重量
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const on = el.querySelector<HTMLElement>('button[aria-pressed="true"]');
      if (!on) return;
      el.style.setProperty("--x", `${on.offsetLeft}px`);
      el.style.setProperty("--w", `${on.offsetWidth}px`);
      setReady(true);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, options]);

  return (
    <div className="seg" role="group" aria-label={label} ref={ref} data-ready={ready ? "" : undefined}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 开关。`hint` 是名字下面的一行小字。 */
export function Switch({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="switch"
      onClick={() => onChange(!checked)}
    >
      <span className="st">
        <b>{label}</b>
        {hint ? <small>{hint}</small> : null}
      </span>
      <span className="sw" aria-hidden="true" />
    </button>
  );
}

/**
 * 滑块（门限）。受控。`marks` 是刻度下面标出的几个值，默认两端。
 * 值读出（大号数字）由调用方自己排版，这里只管滑块本身。
 */
export function Slider({
  value,
  onChange,
  label,
  min = 0,
  max = 1,
  step = 0.05,
  marks,
  format = (v) => v.toFixed(2),
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  min?: number;
  max?: number;
  step?: number;
  marks?: readonly number[];
  format?: (v: number) => string;
}) {
  const at = (v: number) => ((v - min) / (max - min)) * 100;
  const ticks = marks ?? [min, max];
  const [drag, setDrag] = useState(false);
  return (
    <div
      className="range"
      data-drag={drag ? "" : undefined}
      style={cssVars({ "--p": `${at(value)}%`, "--f": (value - min) / (max - min) })}
      onPointerDown={() => setDrag(true)}
      onPointerUp={() => setDrag(false)}
      onPointerCancel={() => setDrag(false)}
    >
      <output className="range-bubble" aria-hidden="true">
        {format(value)}
      </output>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        aria-valuetext={format(value)}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <div className="scale" aria-hidden="true">
        {ticks.map((m) => (
          <span key={m} style={{ left: `${at(m)}%` }}>
            {format(m)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** 等 SearchInput 挂载再聚焦：从别的页面跳过来时，输入框还不在 DOM 里。 */
let pendingSearchFocus = false;

/** 聚焦蛋白搜索框（`/` 键、顶栏蛋白 chip 用）。框还没挂载就等它挂载。 */
export function focusSearch(): void {
  const el = document.querySelector<HTMLInputElement>("[data-key-search]");
  if (el) {
    el.focus();
    el.select();
  } else {
    pendingSearchFocus = true;
  }
}

/**
 * 带放大镜的搜索框。带 data-key-search，所以 `/` 键会聚焦它。有内容时右侧出现清除
 * 按钮（浏览器自带的叉已在 CSS 里去掉）：清除走原生 setter + input 事件，受控的
 * onChange 照常触发，调用方不用多接一个 onClear。
 */
export function SearchInput({
  label,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className"> & {
  /** 读屏用的名字（可见的占位符不够当名字）。 */
  label: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const m = useT(SHELL);
  useEffect(() => {
    if (pendingSearchFocus) {
      pendingSearchFocus = false;
      ref.current?.focus();
    }
  }, []);
  const filled = String(rest.value ?? "") !== "" && !rest.disabled;
  const clear = () => {
    const el = ref.current;
    if (!el) return;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    set?.call(el, "");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.focus();
  };
  return (
    <label className="search">
      <span className="vh">{label}</span>
      <Icon name="search" />
      <input
        autoComplete="off"
        spellCheck={false}
        {...rest}
        ref={ref}
        type="search"
        data-key-search=""
      />
      {filled ? (
        <button type="button" className="iconbtn sm plain clear" aria-label={m.clearSearch} title={m.clearSearch} onClick={clear}>
          <Icon name="close" />
        </button>
      ) : null}
    </label>
  );
}

/* ================================================================ 信任与预报条 */

/**
 * 「毒」「合」两格。实心 = 过了门限；虚线空心（warn）= 没过；「?」（danger）= 没认出。
 * 没选靶点时只有「毒」一格。悬停/读屏读到的是那一侧的比较式「毒性侧 0.28 < 0.40」。
 */
export function TrustCells({
  row,
  threshold,
  request,
}: {
  row: ScreenRow;
  /** 当前（界面）门限 */
  threshold: number;
  /** 这一批提交时的门限（`batch.result.domain_threshold`） */
  request: number;
}) {
  const m = useT(SHELL);
  const lang = useLang();
  if (row.error !== null) {
    return (
      <span className="tcs">
        <span className="tc err" role="img" aria-label={m.unparsedCell} title={m.unparsedCell}>
          ?
        </span>
      </span>
    );
  }
  const t = trustOf(row, threshold, request);
  const cell = (side: "toxicity" | "affinity", ok: boolean | null, ch: string) => {
    if (ok === null) return null;
    const text = sideText(row, side, threshold, request, lang) ?? "";
    return (
      <span className={cx("tc", ok ? "ok" : "bad")} role="img" aria-label={text} title={text}>
        {ch}
      </span>
    );
  };
  return (
    <span className="tcs">
      {cell("toxicity", t.toxicity, m.tox)}
      {cell("affinity", t.affinity, m.bind)}
    </span>
  );
}

/**
 * 「域外」遮罩：一个按钮。合上时显示 `closed`（默认虚线盒「域外」），点开显示
 * `children`（真值，调用方要自己带上 warn 色）。展开是"我知道它不可信，仍要看"，
 * 不是"它现在可信了"。受控；一批多个用 `useVeils`。
 *
 * `big`：单体弹层里整块遮住的大数字。
 */
export function Veil({
  open,
  onToggle,
  label,
  closed,
  big = false,
  className,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  /** 被遮的是什么，如「结合分数」「毒性风险」。 */
  label: string;
  closed?: ReactNode;
  big?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const m = useT(SHELL);
  const fallback = big ? (
    <>
      <span>{m.outOfDomain}</span>
      <small>{m.revealHint}</small>
    </>
  ) : (
    <span className="val veiled">{m.outOfDomain}</span>
  );
  return (
    <button
      type="button"
      className={cx("veil", big && "big", className)}
      aria-pressed={open}
      // 名字固定，开合由 aria-pressed 表达；名字随状态变会让读屏念两遍状态
      aria-label={m.veilLabel(label)}
      onClick={onToggle}
    >
      {open ? children : (closed ?? fallback)}
    </button>
  );
}

/** 一批里哪些「域外」被点开了，加一个「全部展开」。key 一般是 input_index。 */
export function useVeils<K extends string | number>() {
  const [open, setOpen] = useState<ReadonlySet<K>>(() => new Set<K>());
  const [all, setAll] = useState(false);
  const isOpen = useCallback((k: K) => all || open.has(k), [all, open]);
  const toggle = useCallback((k: K) => {
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(k)) next.add(k);
      return next;
    });
  }, []);
  const reset = useCallback(() => {
    setOpen(new Set<K>());
    setAll(false);
  }, []);
  return { isOpen, toggle, all, setAll, reset };
}

/**
 * KIBA 预报条。轨道是锚定的坐标轴（lib/scale.ts：p1 10.1 → p99 14.4），浅色段是
 * 四分位范围，圆点是分数，细竖线是实测。
 *
 *   ok      可信：四分位底 + 实心点
 *   out     域外但已点开：斜纹轨道 + 虚线空心点（分数照画，但长得不像可信的）
 *   veiled  域外且合上：斜纹轨道 + 「无预报覆盖」，不画点
 *   none    没有分数（解析失败 / 没选靶点）：斜纹轨道，什么也不说
 *
 * 超出轴的分数夹到边缘，不画到框外。
 */
export function RangeBar({
  value,
  state,
  measured,
  iqr = state === "ok",
  label,
}: {
  value: number | null | undefined;
  state: "ok" | "out" | "veiled" | "none";
  /** 实测值；有就画一条细竖线 */
  measured?: number | null;
  /** 画不画四分位底。默认只在 ok 时画。 */
  iqr?: boolean;
  /** 读屏用的描述；缺省自动生成 */
  label?: string;
}) {
  const m = useT(SHELL);
  const hatch = state !== "ok";
  const v = typeof value === "number" && Number.isFinite(value) ? value : null;
  const spoken =
    label ??
    (state === "veiled"
      ? m.noCoverage
      : v === null
        ? m.noPrediction
        : m.predicted(v.toFixed(2)) +
          (state === "out" ? m.outOfDomainSuffix : "") +
          (typeof measured === "number" ? m.measuredSuffix(measured.toFixed(2)) : ""));
  const iqrL = scalePos(SCALE.q1) * 100;
  const iqrW = scalePos(SCALE.q3) * 100 - iqrL;
  return (
    <span className={cx("rbar", hatch && "hatch")} role="img" aria-label={spoken}>
      <span className="rbar-track">
        {iqr ? <i className="rbar-iqr" style={{ left: `${iqrL}%`, width: `${iqrW}%` }} /> : null}
        {v !== null && (state === "ok" || state === "out") ? (
          <i
            className={cx("rbar-dot", state === "out" && "ghost")}
            style={{ left: `${scalePos(v) * 100}%` }}
          />
        ) : null}
        {typeof measured === "number" && Number.isFinite(measured) ? (
          <i className="rbar-mk" style={{ left: `${scalePos(measured) * 100}%` }} />
        ) : null}
      </span>
      {state === "veiled" ? <span className="rbar-pill">{m.noCoverage}</span> : null}
    </span>
  );
}

/** 预报条下面的两端刻度：10.1 … 14.4。 */
export function RangeAxis() {
  return (
    <span className="rbar-axis" aria-hidden="true">
      <span>{SCALE.p1.toFixed(1)}</span>
      <span>{SCALE.p99.toFixed(1)}</span>
    </span>
  );
}

/* ================================================================ 数字 */

/**
 * 数字从上一个值滚到新值，200 ms。
 *
 * **滚动途中显示的是假数字。** 这个项目的红线是"不编造数字"，所以：
 * 1. 结束时一定回到真值本身（最后一帧直接用 target，不是缓动算出来的近似）；
 * 2. 第一次出现不滚（没有"上一个值"，滚就是从空气里变出来）；
 * 3. 要求减少动态就不滚（JS 动画 CSS 的总开关管不到）。
 * 只给门限变化时会跳的那几个大数用。
 */
export function useTween(target: number | null, ms = 200): number | null {
  const [shown, setShown] = useState(target);
  const current = useRef(target);

  useEffect(() => {
    const from = current.current;
    if (target === null || from === null || from === target || reduced()) {
      current.current = target;
      setShown(target);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      // easeOutCubic；k=1 时直接取 target，不经过浮点插值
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

/**
 * 数字。缺值渲染成「—」而不是 0 或空：0 是一个结论，缺值不是。小数位固定，
 * 因为这些数要在表里对齐着读。`tween`：值变了就滚（见 useTween）。
 */
export function Num({
  value,
  digits = 2,
  suffix,
  tween = false,
}: {
  value: number | null | undefined;
  digits?: number;
  suffix?: string;
  tween?: boolean;
}) {
  const v = typeof value === "number" && Number.isFinite(value) ? value : null;
  const shown = useTween(tween ? v : null);
  if (v === null) return <span className="num">—</span>;
  return (
    <span className="num">
      {(shown ?? v).toFixed(digits)}
      {suffix}
    </span>
  );
}

/* ================================================================ 动效：列表重排 */

/**
 * 列表重排的 FLIP 动画：排序/筛选变了，每一行从旧位置滑到新位置（WAAPI，只用
 * transform，240 ms）。要求减少动态时什么也不做。
 *
 *   const flip = useFlip(order.join());          // order 变了才动
 *   rows.map((r) => <li key={r.id} ref={flip(r.id)} />)
 *
 * 位置用 offsetTop/offsetLeft 量：它们不受 transform 影响，所以动画进行中又重排
 * 也不会量到"画到一半"的位置。新出现的行不动（要入场自己加 `.enter`）。
 */
export function useFlip(trigger: unknown): (key: string | number) => (el: HTMLElement | null) => void {
  const els = useRef(new Map<string | number, HTMLElement>());
  const prev = useRef(new Map<string | number, { x: number; y: number }>());

  useLayoutEffect(() => {
    const next = new Map<string | number, { x: number; y: number }>();
    for (const [key, el] of els.current) next.set(key, { x: el.offsetLeft, y: el.offsetTop });
    if (!reduced()) {
      for (const [key, now] of next) {
        const was = prev.current.get(key);
        const el = els.current.get(key);
        if (!was || !el) continue;
        const dx = was.x - now.x;
        const dy = was.y - now.y;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        el.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
          { duration: 240, easing: EASE },
        );
      }
    }
    prev.current = next;
  }, [trigger]);

  return useCallback(
    (key: string | number) => (el: HTMLElement | null) => {
      if (el) els.current.set(key, el);
      else els.current.delete(key);
    },
    [],
  );
}

/* ================================================================ 浮层 */

/** 窄屏（<768）。底部抽屉与否由它决定，和 CSS 的断点一致。 */
export function usePhone(): boolean {
  const [phone, setPhone] = useState(() => window.matchMedia("(max-width: 767px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const sync = () => setPhone(mq.matches);
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return phone;
}

type PresenceState = "enter" | "open" | "closing";

/**
 * 进出场：`open` 变真先以 "enter" 挂载，两帧后转 "open"（CSS 从初始值过渡到
 * 终值）；变假转 "closing"，等 `exitMs` 后卸载。
 */
function usePresence(open: boolean, exitMs: number): { mounted: boolean; state: PresenceState } {
  const [mounted, setMounted] = useState(false);
  const [state, setState] = useState<PresenceState>("enter");
  const mountedRef = useRef(false);

  // View Transition 进行中：弹层的开关交给 VT 形变，这一帧就要在终态（否则 VT 拍到
  // 的「新」画面是一张还没淡入的空弹层）。render 期间按 props 调整 state。
  const [prevOpen, setPrevOpen] = useState(false);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (document.documentElement.dataset.vt !== undefined) {
      mountedRef.current = open;
      setMounted(open);
      setState(open ? "open" : "enter");
    }
  }

  useEffect(() => {
    if (open) {
      mountedRef.current = true;
      setMounted(true);
      let inner = 0;
      const outer = requestAnimationFrame(() => {
        inner = requestAnimationFrame(() => setState("open"));
      });
      return () => {
        cancelAnimationFrame(outer);
        cancelAnimationFrame(inner);
      };
    }
    if (!mountedRef.current) return;
    setState("closing");
    const timer = window.setTimeout(
      () => {
        mountedRef.current = false;
        setMounted(false);
        setState("enter");
      },
      reduced() ? 0 : exitMs,
    );
    return () => clearTimeout(timer);
  }, [open, exitMs]);

  return { mounted, state };
}

/** 打开着的弹层栈。只有最上面一层响应 Esc / Tab；栈空了才解锁页面。 */
const layerStack: symbol[] = [];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * 弹层的行为：背景 inert、锁滚动、Esc 关闭、Tab 不出弹层、关闭后焦点还给打开它的元素。
 * 背景 inert 是挂在 #root 上的：弹层本身用 portal 渲染到 body，不在 #root 里。
 */
function useLayerBehaviour(
  active: boolean,
  card: React.RefObject<HTMLElement | null>,
  onClose: () => void,
  returnFocus: (() => HTMLElement | null) | undefined,
) {
  const close = useRef(onClose);
  const back = useRef(returnFocus);
  useLayoutEffect(() => {
    close.current = onClose;
    back.current = returnFocus;
  });

  useEffect(() => {
    if (!active) return;
    const id = Symbol("layer");
    layerStack.push(id);
    const root = document.getElementById("root");
    if (root) root.inert = true;
    document.body.dataset.lock = "";
    const opener = document.activeElement as HTMLElement | null;

    const focusables = () =>
      Array.from(card.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
        (n) => n.offsetParent !== null,
      );

    const initial = requestAnimationFrame(() => {
      const el = card.current;
      if (!el) return;
      const target = el.querySelector<HTMLElement>("[data-autofocus]") ?? focusables()[0] ?? el;
      target.focus({ preventScroll: true });
    });

    const onKey = (e: KeyboardEvent) => {
      if (layerStack[layerStack.length - 1] !== id) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key !== "Tab") return;
      const list = focusables();
      if (list.length === 0) {
        e.preventDefault();
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      const inside = card.current?.contains(document.activeElement) ?? false;
      if (!inside || (e.shiftKey && document.activeElement === first)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);

    return () => {
      cancelAnimationFrame(initial);
      document.removeEventListener("keydown", onKey, true);
      layerStack.splice(layerStack.indexOf(id), 1);
      if (layerStack.length === 0) {
        if (root) root.inert = false;
        delete document.body.dataset.lock;
      }
      // 打开它的元素可能已经不在了（菜单项随菜单卸载、直接用地址打开）：
      // 先问调用方（例如抽屉里原地换了分子，焦点该回到当前分子那一行，不是最初点开的那个）；
      // 再退回打开它的元素，最后 <main>，焦点不掉到 body。
      const preferred = back.current?.();
      const target =
        preferred?.isConnected
          ? preferred
          : opener?.isConnected && opener !== document.body
            ? opener
            : document.getElementById("main");
      target?.focus({ preventScroll: true });
    };
  }, [active, card]);
}

/**
 * 把抽屉落到停靠点。`--y` 是整体下移量；`--reach` 是同一个数，只在落定时写
 * （拖动中不写，免得每个指针事件都重排内容），给 .sheet-body 垫底用 ——
 * 半开时卡片仍是满高，不垫的话最后那段内容永远滚不到屏幕里。
 */
function place(el: HTMLElement, snap: "half" | "full", half: number): void {
  const y = snap === "full" ? 0 : half;
  el.style.setProperty("--y", `${y}px`);
  el.style.setProperty("--reach", `${y}px`);
}

/**
 * 横滑换分子要不要响应。只在抽屉头部（.sheet-grab）里，或触点不在任何横向可滚
 * 动的祖先（SMILES 条、表格）里时响应；3D 视图（data-noswipe）永远不响应。
 */
function swipeAllowed(target: HTMLElement): boolean {
  if (target.closest("[data-noswipe]")) return false;
  if (target.closest(".sheet-grab")) return true;
  for (let el: HTMLElement | null = target; el && !el.classList.contains("sheet"); el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) {
      return false;
    }
  }
  return true;
}

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** 弹层的名字（aria-label） */
  label: string;
  /** 固定在顶部的头（标题、上一个/下一个、关闭）。窄屏下它同时是拖动区。 */
  header?: ReactNode;
  children: ReactNode;
  /**
   * `sheet`（默认）：≥768 居中卡片，<768 底部抽屉（拖动把手、半开/全开、下拉关闭）。
   * `dialog`：任何宽度都是小的居中对话框，children 自己排版（用 `.dlg`）。
   */
  kind?: "sheet" | "dialog";
  /** sheet 在 ≥768 的最大宽度，默认 1000。 */
  width?: number;
  /** 窄屏打开时停在哪，默认半开。 */
  initialSnap?: "half" | "full";
  /** 窄屏横向滑动（-1 左滑上一个 / 1 右滑下一个由调用方解释）。 */
  onSwipe?: (dir: 1 | -1) => void;
  /** 关闭后焦点落在哪。打开它的元素不在了（或没有）时用；缺省回 <main>。 */
  returnFocus?: () => HTMLElement | null;
}

/**
 * 弹层 / 底部抽屉。进 200 ms、出 150 ms；打开时背景 inert、页面不滚；Esc 关闭；
 * Tab 不出弹层；关闭后焦点回到打开它的元素。内容里标 `data-autofocus` 的元素
 * 优先拿焦点；标 `data-noswipe` 的区域（3D 视图）不触发横滑。
 */
export function Sheet({
  open,
  onClose,
  label,
  header,
  children,
  kind = "sheet",
  width,
  initialSnap = "half",
  onSwipe,
  returnFocus,
}: SheetProps) {
  const { mounted, state } = usePresence(open, 150);
  const card = useRef<HTMLElement>(null);
  const phone = usePhone();
  const drawer = kind === "sheet" && phone;
  const [snap, setSnap] = useState<"half" | "full">(initialSnap);
  const drag = useRef<{
    id: number;
    y0: number;
    s0: number;
    y: number;
    moved: boolean;
    v: number;
    ly: number;
    lt: number;
  } | null>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);

  useLayerBehaviour(open && mounted, card, onClose, returnFocus);

  const stops = useCallback(() => {
    const H = card.current?.offsetHeight ?? 0;
    return { full: 0, half: Math.round(H * 0.46), H };
  }, []);

  // 抽屉的位置：打开后落到当前停靠点；关闭时去掉 --y，回到 CSS 默认的 100%（滑出屏幕）
  useEffect(() => {
    const el = card.current;
    if (!el || !drawer) return;
    if (state === "open") {
      place(el, snap, stops().half);
    } else if (state === "closing") {
      el.style.removeProperty("--y");
    }
  }, [drawer, state, snap, stops, mounted]);

  // 每次重新打开从 initialSnap 开始
  useEffect(() => {
    if (open) setSnap(initialSnap);
  }, [open, initialSnap]);

  useEffect(() => {
    if (!drawer || state !== "open") return;
    const onResize = () => {
      if (card.current) place(card.current, snap, stops().half);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [drawer, state, snap, stops]);

  if (!mounted) return null;

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawer || (e.target as HTMLElement).closest("button, a, input")) return;
    const s = stops();
    const y0 = snap === "full" ? 0 : s.half;
    drag.current = {
      id: e.pointerId,
      y0: e.clientY,
      s0: y0,
      y: y0,
      moved: false,
      v: 0,
      ly: e.clientY,
      lt: performance.now(),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    card.current?.classList.add("dragging");
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const dy = e.clientY - d.y0;
    if (Math.abs(dy) > 4) d.moved = true;
    d.y = Math.min(stops().H, Math.max(0, d.s0 + dy));
    const now = performance.now();
    d.v = (e.clientY - d.ly) / Math.max(1, now - d.lt);
    d.ly = e.clientY;
    d.lt = now;
    card.current?.style.setProperty("--y", `${d.y}px`);
  };
  const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    card.current?.classList.remove("dragging");
    const s = stops();
    // 没怎么动：当成点击，半开 ↔ 全开
    if (!d.moved) {
      setSnap((p) => (p === "full" ? "half" : "full"));
      return;
    }
    // 带上松手时的速度推一小段再判断去哪：快速下划直接关
    const proj = d.y + d.v * 160;
    if (proj > (s.half + s.H) / 2) {
      onClose();
    } else {
      const next = Math.abs(proj) < Math.abs(proj - s.half) ? "full" : "half";
      setSnap(next);
      // snap 没变时 effect 不会重跑，手动落位
      if (card.current) place(card.current, next, s.half);
    }
  };

  const layer = (
    <div className="layer" data-state={state} data-kind={kind}>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <section
        ref={card}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        data-snap={drawer ? snap : undefined}
        style={width && kind === "sheet" ? cssVars({ "--sheet-w": `${width}px` }) : undefined}
        onTouchStart={(e) => {
          if (e.touches.length === 1) {
            swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
          }
        }}
        onTouchEnd={(e) => {
          const s = swipe.current;
          swipe.current = null;
          if (!s || !drawer || !onSwipe) return;
          if (!swipeAllowed(e.target as HTMLElement)) return;
          const dx = e.changedTouches[0].clientX - s.x;
          const dy = e.changedTouches[0].clientY - s.y;
          if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) onSwipe(dx < 0 ? 1 : -1);
        }}
      >
        {kind === "dialog" ? (
          children
        ) : (
          <>
            <div
              className="sheet-grab"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerEnd}
              onPointerCancel={onPointerEnd}
              // 页面上若已有选中的文字，在这里按下拖动会被浏览器当成拖拽选区而取消指针事件
              onDragStart={(e) => e.preventDefault()}
            >
              <div className="sheet-handle" aria-hidden="true" />
              {header}
            </div>
            <div className="sheet-body">{children}</div>
          </>
        )}
      </section>
    </div>
  );
  return createPortal(layer, document.body);
}

/** 确认对话框（小而居中）。破坏性操作默认把焦点放在「取消」上。 */
export function Confirm({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const m = useT(SHELL);
  return (
    <Sheet kind="dialog" open={open} onClose={onCancel} label={title}>
      <div className="dlg">
        <h2>{title}</h2>
        {body ? <p>{body}</p> : null}
        <div className="acts">
          <Button variant="ghost" onClick={onCancel} data-autofocus="">
            {cancelLabel ?? m.cancelDefault}
          </Button>
          <Button variant={danger ? "danger" : "primary"} onClick={onConfirm}>
            {confirmLabel ?? m.confirmDefault}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

export type MenuItem =
  | {
      kind?: "item";
      label: string;
      icon?: IconName;
      /** 链接项（hash 路由用）；点击后菜单关闭 */
      href?: string;
      onSelect?: () => void;
      tone?: "danger";
      current?: boolean;
    }
  | { kind: "sep" }
  | { kind: "note"; content: ReactNode };

/**
 * 弹出菜单。点触发按钮开合；Esc / 点外面 / Tab 关闭；方向键、Home、End 在项之间
 * 移动。进 120 ms、出 100 ms。`note` 是不可点的一行说明，`sep` 是分隔线。
 */
export function Menu({
  label,
  trigger,
  items,
  align = "end",
  triggerClassName = "iconbtn",
}: {
  /** 触发按钮的名字（aria-label） */
  label: string;
  trigger: ReactNode;
  items: readonly MenuItem[];
  align?: "start" | "end";
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const { mounted, state } = usePresence(open, 100);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  const itemEls = () =>
    Array.from(wrap.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // 打开后焦点进第一项（等它挂载）
  useEffect(() => {
    if (!open || !mounted) return;
    const raf = requestAnimationFrame(() => itemEls()[0]?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(raf);
  }, [open, mounted]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    }
    if (e.key === "Tab") {
      setOpen(false);
      return;
    }
    const list = itemEls();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => {
      e.preventDefault();
      list[(i + list.length) % list.length]?.focus();
    };
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at <= 0 ? -1 : at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(-1);
  };

  return (
    <div className="menu" ref={wrap} onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        className={triggerClassName}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={mounted ? id : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {trigger}
      </button>
      {mounted ? (
        <div className="menu-pop" id={id} role="menu" aria-label={label} data-state={state} data-align={align}>
          {items.map((it, i) => {
            if (it.kind === "sep") return <div key={i} className="menu-sep" role="separator" />;
            if (it.kind === "note") {
              return (
                <div key={i} className="menu-note">
                  {it.content}
                </div>
              );
            }
            const inner = (
              <>
                {it.icon ? <Icon name={it.icon} /> : null}
                {it.label}
              </>
            );
            const common = {
              role: "menuitem",
              className: "menu-item",
              "data-tone": it.tone,
              "aria-current": it.current ? ("page" as const) : undefined,
            };
            return it.href ? (
              <a key={i} {...common} href={it.href} onClick={() => close(false)}>
                {inner}
              </a>
            ) : (
              <button
                key={i}
                type="button"
                {...common}
                onClick={() => {
                  // 焦点先回触发按钮：菜单项马上卸载，之后若弹出对话框，
                  // 关闭时焦点才有地方回
                  close(true);
                  it.onSelect?.();
                }}
              >
                {inner}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/**
 * 提示窗：悬停或聚焦出现。`pin`：点一下钉住（触屏没有悬停；Safari 点按钮也不
 * 聚焦），点外面或 Esc 收起。`id` 给触发元素的 aria-describedby 用。
 */
export function Tip({
  text,
  children,
  side = "bottom",
  align = "center",
  pin = false,
  id,
}: {
  text: string;
  children: ReactNode;
  side?: "top" | "bottom";
  align?: "start" | "center" | "end";
  pin?: boolean;
  id?: string;
}) {
  const [pinned, setPinned] = useState(false);
  // Esc 收起悬停/聚焦出来的提示（WCAG 1.4.13）；指针离开或焦点离开后复位
  const [dismissed, setDismissed] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!engaged) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDismissed(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [engaged]);

  useEffect(() => {
    if (!pinned) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setPinned(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPinned(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [pinned]);

  // 提示窗宽 260px，触发元素靠近视口边缘时会伸出去：不光出现时被裁，连隐藏态也会
  // 撑出横向滚动条。量一次，把越界的部分用 --tip-dx 推回来（translate 也算滚动范围，
  // 所以隐藏态同样不再越界）。挂载、窗口变化、出现之前各量一次。
  const fit = useCallback(() => {
    const pop = ref.current?.querySelector<HTMLElement>(".tip-pop");
    if (!pop) return;
    pop.style.setProperty("--tip-dx", "0px");
    const r = pop.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const gap = 8;
    const dx = r.left < gap ? gap - r.left : r.right > vw - gap ? vw - gap - r.right : 0;
    pop.style.setProperty("--tip-dx", `${Math.round(dx)}px`);
  }, []);
  useLayoutEffect(() => {
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [fit, text, side, align]);

  return (
    <span
      ref={ref}
      className="tip"
      data-side={side}
      data-align={align}
      data-pinned={pinned ? "" : undefined}
      data-dismissed={dismissed && !pinned ? "" : undefined}
      onPointerEnter={() => {
        fit();
        setEngaged(true);
      }}
      onPointerLeave={() => {
        setEngaged(false);
        setDismissed(false);
      }}
      onFocus={() => {
        fit();
        setEngaged(true);
      }}
      onBlur={() => {
        setEngaged(false);
        setDismissed(false);
      }}
      onClick={pin ? () => setPinned((p) => !p) : undefined}
    >
      {children}
      <span className="tip-pop" role="tooltip" id={id}>
        {text}
      </span>
    </span>
  );
}

/** 说明折叠成一个小问号：悬停、聚焦或点一下才出来。 */
export function Hint({
  text,
  label,
  side = "top",
  align = "center",
}: {
  text: string;
  label?: string;
  side?: "top" | "bottom";
  align?: "start" | "center" | "end";
}) {
  const id = useId();
  const m = useT(SHELL);
  const name = label ?? m.hintLabel;
  return (
    <Tip text={text} side={side} align={align} pin id={id}>
      <button type="button" className="hint-btn" aria-label={name} aria-describedby={id}>
        ?
      </button>
    </Tip>
  );
}

/** 提示 toast（读 store）。渲染到 body，所以弹层打开（#root inert）时仍可见可读。 */
export function Toasts() {
  const { toasts, dismiss } = useStore();
  const m = useT(SHELL);
  return createPortal(
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div className="toast" data-k={t.kind} data-leaving={t.leaving ? "" : undefined} key={t.id}>
          <Icon name={t.kind === "ok" ? "check" : t.kind === "error" ? "error" : t.kind === "warn" ? "warn" : "info"} />
          <Decode text={t.text} ms={320} />
          {t.ttl === 0 ? (
            <button type="button" className="x" aria-label={m.dismissToast} onClick={() => dismiss(t.id)}>
              <Icon name="close" />
            </button>
          ) : null}
        </div>
      ))}
    </div>,
    document.body,
  );
}

/** 复制到剪贴板，并用 toast 如实说成功或失败 —— 静默失败会让人以为复制成功了。 */
export function useCopy(): (text: string, what?: string) => Promise<boolean> {
  const { toast } = useStore();
  const m = useT(SHELL);
  return useCallback(
    async (text: string, what = "") => {
      try {
        await navigator.clipboard.writeText(text);
        toast("ok", what ? m.copiedWhat(what) : m.copiedPlain, 2200);
        return true;
      } catch {
        toast("error", m.copyFailed);
        return false;
      }
    },
    [toast, m],
  );
}

/**
 * 复制按钮：点了图标交叉淡化成对勾（scale .25 → 1，blur 4 → 0），1.6 秒后换回。
 * 结果仍由 useCopy 的 toast 如实说成功或失败；失败时不换对勾。
 */
export function CopyButton({
  text,
  what,
  label,
  size = "sm",
  plain = true,
}: {
  text: string;
  what?: string;
  label?: string;
  size?: "sm" | "md";
  plain?: boolean;
}) {
  const copy = useCopy();
  const m = useT(SHELL);
  const name = label ?? m.copyLabel;
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      className={cx("iconbtn", size === "sm" && "sm", plain && "plain")}
      aria-label={name}
      title={name}
      onClick={async () => setDone(await copy(text, what))}
    >
      <span className="copy-ic" data-done={done ? "" : undefined}>
        <Icon name="copy" className="ic-copy" />
        <Icon name="check" className="ic-ok" />
      </span>
    </button>
  );
}

/* ================================================================ 状态 */

/**
 * 空状态永远带下一步动作，不只说"没有"。斜纹圆是「这里没有预报」的记号；
 * `icon` 给了就画在圆里；`kind="error"` 换成 danger 色。
 */
export function Empty({
  icon,
  title,
  body,
  action,
  kind,
}: {
  icon?: IconName;
  title: string;
  body?: string;
  action?: ReactNode;
  /** `warn` 是默认外观，只为旧调用方保留；`error` 换成 danger 色。 */
  kind?: "warn" | "error";
}) {
  return (
    <div className="empty" data-k={kind}>
      <span className="hd">{icon ? <Icon name={icon} /> : null}</span>
      <h2>{title}</h2>
      {body ? <p>{body}</p> : null}
      {action ? <div className="acts">{action}</div> : null}
    </div>
  );
}

/** 骨架条。`lines` 是要占几行，宽度递减，看起来像一段真实内容。 */
export function Skeleton({ lines = 3, height = 14 }: { lines?: number; height?: number }) {
  return (
    <div className="sk-stack" aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="sk" style={{ height, width: `${100 - i * 12}%` }} />
      ))}
    </div>
  );
}

/** 有刻度的进度条；`value` 为 null（真不知道进度）才来回扫。 */
export function Progress({ value, label }: { value: number | null; label?: string }) {
  const pct = value === null ? 0 : Math.min(1, Math.max(0, value));
  return (
    <div
      className="progress"
      data-indeterminate={value === null}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value === null ? undefined : Math.round(pct * 100)}
      aria-label={label}
      style={cssVars({ "--p": pct })}
    >
      <i />
    </div>
  );
}
