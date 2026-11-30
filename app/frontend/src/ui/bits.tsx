/**
 * 共用零件。
 *
 * 每一个都解决一个具体问题，不是"组件库"：
 *   - Hint —— 说明折叠成一个问号，悬停或聚焦才出来。少字多图标的做法。
 *   - Empty —— 空状态永远带下一步动作，不只说"没有"。
 *   - Skeleton —— 加载时显示"会出来什么形状"，不是转圈。
 *   - Progress —— 有刻度的进度条；真不知道进度时才扫。
 *   - Mark —— 可信/不可信/对照/出错的记号，全站同一套。
 *   - Num —— 数字按固定小数位渲染，缺值显示破折号而不是 NaN。
 *   - Drawer / Modal —— 带焦点陷阱和 Esc 的浮层。
 */

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  type ReactNode,
} from "react";
import { Icon, type IconName } from "./Icon";
import type { ScreenRow } from "../lib/api";
import { trustOf } from "../lib/trust";

/* ------------------------------------------------------------ 折叠说明 */

export function Hint({ text, label = "这是什么" }: { text: string; label?: string }) {
  return (
    <span className="hint">
      <button type="button" aria-label={label} title={text}>
        ?
      </button>
      <span className="pop" role="tooltip">
        {text}
      </span>
    </span>
  );
}

/* ------------------------------------------------------------ 空与错 */

export function Empty({
  icon = "empty",
  title,
  body,
  action,
  kind,
}: {
  icon?: IconName;
  title: string;
  body?: string;
  action?: ReactNode;
  kind?: "warn" | "error";
}) {
  return (
    <div className="empty" data-k={kind}>
      <Icon name={icon} />
      <b>{title}</b>
      {body ? <p>{body}</p> : null}
      {action}
    </div>
  );
}

/* ------------------------------------------------------------ 加载 */

/** 骨架条。`lines` 是要占几行，宽度递减，看起来像一段真实内容。 */
export function Skeleton({ lines = 3, height = 14 }: { lines?: number; height?: number }) {
  return (
    <div style={{ display: "grid", gap: "var(--space-2)" }} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <div
          key={i}
          className="sk"
          style={{ height, width: `${100 - i * 12}%` }}
        />
      ))}
    </div>
  );
}

export function Progress({
  value,
  label,
}: {
  /** 0–1；给 null 表示进度未知，条会来回扫。 */
  value: number | null;
  label?: string;
}) {
  const pct = value === null ? 0 : Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div
      className="bar"
      data-indeterminate={value === null}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value === null ? undefined : pct}
      aria-label={label}
    >
      <i style={value === null ? undefined : { width: `${pct}%` }} />
    </div>
  );
}

/* ------------------------------------------------------------ 记号 */

export type MarkKind = "ok" | "out" | "ctl" | "err";

/**
 * 一行该打哪个记号。
 *
 * 放在这里而不是放进 `lib/trust.ts`：`MarkKind` 是这一层的东西，把它搬进
 * lib 会让 lib 反过来依赖 ui。这个函数本来在 Results 和 Molecule 里各有一份
 * 一模一样的拷贝 —— 两份同义的判断迟早只会改一份，这个项目已经栽过那个跟头。
 *
 * 失败优先于域外：一行解析失败时两个数字都不存在，谈不上在不在域内。
 */
export function markOf(row: ScreenRow): MarkKind {
  const t = trustOf(row);
  if (t.failed) return "err";
  return t.both ? "ok" : "out";
}

const MARK: Record<MarkKind, { icon: IconName; text: string; why: string }> = {
  ok: {
    icon: "dot",
    text: "可信",
    why: "跟我们见过的分子够像，这个数字可以用。",
  },
  out: {
    icon: "ring-dashed",
    text: "不可信",
    why: "离我们见过的分子太远，模型没见过这类结构，数字只是算出来的。",
  },
  ctl: {
    icon: "diamond",
    text: "对照",
    why: "故意掺进去的已知分子，用来看模型有没有在正常工作。",
  },
  err: { icon: "error", text: "读不懂", why: "这一行的结构没解析成功。" },
};

export function Mark({ kind, withText = true }: { kind: MarkKind; withText?: boolean }) {
  const m = MARK[kind];
  return (
    <span className="mark" data-t={kind} title={m.why}>
      <Icon name={m.icon} title={withText ? undefined : m.text} />
      {withText ? m.text : null}
    </span>
  );
}

export const markWhy = (kind: MarkKind) => MARK[kind].why;

/* ------------------------------------------------------------ 数字 */

/**
 * 数字。
 *
 * 缺值渲染成「—」而不是 0 或空：0 是一个结论，缺值不是。小数位固定，因为
 * 这些数要在表里对齐着读。
 */
export function Num({
  value,
  digits = 4,
  suffix,
}: {
  value: number | null | undefined;
  digits?: number;
  suffix?: string;
}) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span className="num">—</span>;
  }
  return (
    <span className="num">
      {value.toFixed(digits)}
      {suffix}
    </span>
  );
}

/* ------------------------------------------------------------ 浮层 */

/**
 * 焦点陷阱 + Esc 关闭。
 *
 * 一个浮层如果不管焦点，键盘用户会 Tab 到它后面的页面上去，然后对着看不见的
 * 控件操作。这是无障碍问题，也是安全问题 —— 用户以为自己在确认 A，实际按的是 B。
 */
function useTrap(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const previous = document.activeElement as HTMLElement | null;

    const focusables = () =>
      Array.from(
        node.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);

    focusables()[0]?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    node.addEventListener("keydown", onKey);
    return () => {
      node.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [onClose]);

  return ref;
}

export function Drawer({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useTrap(onClose);
  const titleId = useId();
  return (
    <>
      <div className="drawer-scrim" onClick={onClose} aria-hidden="true" />
      <div
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={ref}
      >
        <header>
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="icon-btn x"
            onClick={onClose}
            aria-label="关闭"
          >
            <Icon name="close" />
          </button>
        </header>
        <div className="body scroll">{children}</div>
      </div>
    </>
  );
}

export function Modal({
  title,
  onClose,
  children,
  footer,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useTrap(onClose);
  const titleId = useId();
  return (
    <>
      <div className="drawer-scrim" onClick={onClose} aria-hidden="true" />
      <div className="modal">
        <div
          className="box"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          ref={ref}
        >
          <header>
            <h2 id={titleId}>{title}</h2>
          </header>
          <div className="body">{children}</div>
          <footer>
            {footer ?? (
              <button type="button" className="btn" onClick={onClose}>
                知道了
              </button>
            )}
          </footer>
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------ 复制 */

/** 复制到剪贴板，失败时如实说失败 —— 静默失败会让人以为复制成功了。 */
export function useCopy(onResult: (ok: boolean, what: string) => void) {
  return useCallback(
    async (text: string, what: string) => {
      try {
        await navigator.clipboard.writeText(text);
        onResult(true, what);
      } catch {
        onResult(false, what);
      }
    },
    [onResult],
  );
}
