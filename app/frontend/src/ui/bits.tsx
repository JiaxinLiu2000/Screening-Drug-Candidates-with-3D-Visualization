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
  useState,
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
 * 把一个数从 0 滚到它自己。
 *
 * **滚动途中显示的是假数字。** 这个项目整体的红线是"不编造数字"，所以这里有
 * 三条约束，少一条都不该加这个动画：
 *
 * 1. **结束时必须回到真值本身。** 返回 `null` 表示"别插值了，直接用传进来的
 *    那个数格式化" —— 而不是让缓动函数算出一个 0.99999 倍的值四舍五入。读者截
 *    图、答辩投影上停住的那一帧，必须和 `results/` 里的产物逐位相同。
 * 2. **很短。** 420 毫秒。再长就不是"数字落定"，而是一段读者得等它读完的动画。
 * 3. **要求减少动态就完全不滚。** 这是 JS 驱动的动画，CSS 那条
 *    `prefers-reduced-motion` 规则管不到它，必须自己查。
 *
 * 值变了就重滚（换一个分子、换一批）；值没变不会因为重渲染而重滚 —— 依赖只有
 * `[target, enabled]`，所以换排序、换配色、悬停都不会让一个没变的数重新滚一遍
 * （那看起来像出了故障）。实测过：切配色之后 120 毫秒，数字仍是 11.9550。
 *
 * **已知局限：** 那次 `matchMedia` 是在 effect 里读一次，没有订阅变化。用户在
 * 会话中途改系统的"减少动态"设置，要等到下一个值变化才生效。没有为此加监听，
 * 是因为代价（一个要清理的订阅）换来的只是一个几乎不会发生的时序，而漏清理的
 * 监听是真会泄漏的。
 */
function useRollingNumber(target: number | null, enabled: boolean): number | null {
  const [shown, setShown] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled || target === null) {
      setShown(null);
      return;
    }
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setShown(null);
      return;
    }

    let raf = 0;
    const start = performance.now();
    const DURATION = 420;
    const tick = (now: number) => {
      const t = Math.min((now - start) / DURATION, 1);
      if (t >= 1) {
        // 落定：交回 null，让 `Num` 去格式化真值，而不是这里的插值结果。
        setShown(null);
        return;
      }
      // easeOutCubic：开头快、收尾慢，看起来像"停下来"而不是"被切断"。
      setShown(target * (1 - Math.pow(1 - t, 3)));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, enabled]);

  return shown;
}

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
  roll = false,
}: {
  value: number | null | undefined;
  digits?: number;
  suffix?: string;
  /** 从 0 滚到这个值。只给大号的几个数用，一屏滚五十个数没人读得下去。 */
  roll?: boolean;
}) {
  const shown = useRollingNumber(
    typeof value === "number" && Number.isFinite(value) ? value : null,
    roll,
  );
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span className="num">—</span>;
  }
  return (
    <span className="num">
      {/* 落定那一刻显示的必须是 `value.toFixed(digits)` 本身，不是插值算出来的
          近似值 —— 见 `useRollingNumber` 的说明。 */}
      {shown === null ? value.toFixed(digits) : shown.toFixed(digits)}
      {suffix}
    </span>
  );
}

/* ------------------------------------------------------------ 域外遮罩 */

/**
 * 一个可能在适用域之外的分数。
 *
 * 域外的分数后端照常算、照常返回（模型总能吐出一个数），前端的责任是别让
 * 它和可信的数字长得一样：默认盖住，点一下才露出真值，露出之后仍带着「域外」
 * 记号 —— 展开是"我知道它不可信，仍要看"，不是"它现在可信了"。
 *
 * 受控组件：开合状态由调用方持有。结果页要一行一个状态外加一个「全部展开」，
 * 单体页要让「风险」和 12 个终点共用一个开关，状态放在组件里两件事都做不了。
 *
 * - `veiled` 为假：不是域外，原样显示数字，没有任何装饰。
 * - `locked`：批量展开时给真，此时单个不能再合上（合上一个而其余全开，
 *   读者分不清是哪个开关在管它），也就不渲染成按钮。
 * - 可访问名里写明"在适用域之外"和下一步动作；展开后的名字里带上真值与
 *   "不可信"，读屏用户不会因为展开而错过这条警告。
 */
export function MaskedScore({
  value,
  digits = 4,
  veiled,
  open,
  onToggle,
  locked = false,
  label,
  roll = false,
}: {
  value: number | null | undefined;
  digits?: number;
  /** 这个分数是否在适用域之外。 */
  veiled: boolean;
  open: boolean;
  onToggle: () => void;
  locked?: boolean;
  /** 读屏用的名字，如「结合分数」「毒性风险」。 */
  label: string;
  /**
   * 透传给 `Num`：露出真值时从 0 滚上去。
   *
   * 只有单体页那两个大号数字用它。滚动是"这个数刚变了"的提示，而遮住的分数
   * 本来就是刚刚才露出来的，所以这里的滚动恰好说的是实话。
   */
  roll?: boolean;
}) {
  if (!veiled) return <Num value={value} digits={digits} roll={roll} />;

  if (!open) {
    return (
      <button
        type="button"
        className="veil"
        aria-expanded={false}
        aria-label={`${label}：此分数在适用域之外，展开查看`}
        title="此分数在适用域之外：模型没见过这类结构，数字只是算出来的。点击展开。"
        onClick={(e) => {
          // 排名里它嵌在可选中的一行里，展开不该顺带选中这一行。
          e.stopPropagation();
          onToggle();
        }}
      >
        <Icon name="eye" />
        <span aria-hidden="true">域外</span>
      </button>
    );
  }

  const shown = (
    <>
      <Num value={value} digits={digits} roll={roll} />
      <span className="veil-tag" aria-hidden="true">
        <Icon name="ring-dashed" />
        域外
      </span>
    </>
  );
  const spoken = `${label} ${
    value === null || value === undefined || !Number.isFinite(value)
      ? "没有数值"
      : value.toFixed(digits)
  }，在适用域之外，不可信`;

  if (locked) {
    return (
      <span className="veil-open" title="此分数在适用域之外，不可信">
        <span className="sr">{spoken}</span>
        {shown}
      </span>
    );
  }
  return (
    <button
      type="button"
      className="veil-open"
      aria-expanded={true}
      aria-label={`${spoken}。点击重新遮住`}
      title="此分数在适用域之外，不可信。点击重新遮住。"
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
    >
      {shown}
    </button>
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
