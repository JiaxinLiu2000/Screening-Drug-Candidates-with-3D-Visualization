/**
 * 图标集。
 *
 * 内联 SVG 而不是字体或雪碧图：这套界面一共用十几个图标，为它们再开一个
 * 网络请求不值得，而图标字体会把图形塞进文字节点，读屏软件会把它念成乱码。
 *
 * 每个图标都是 `currentColor`，所以颜色由使用处的 CSS 决定 —— 三个保留语义
 * 色因此永远由调用方负责，图标自己不会偷偷用上它们。
 *
 * 默认 `aria-hidden`：图标旁边几乎总有文字，再让读屏念一遍图标名是噪音。
 * 图标单独承载意义时（只有图标的按钮），由按钮自己写 `aria-label`。
 */

export type IconName =
  | "orbit"
  | "submit"
  | "results"
  | "molecule"
  | "history"
  | "models"
  | "help"
  | "check"
  | "warn"
  | "error"
  | "info"
  | "close"
  | "chevron-right"
  | "chevron-down"
  | "sun"
  | "moon"
  | "download"
  | "copy"
  | "trash"
  | "refresh"
  | "spin"
  | "play"
  | "search"
  | "filter"
  | "dot"
  | "ring-dashed"
  | "diamond"
  | "empty"
  | "shield"
  | "clock"
  | "shuffle"
  | "eye"
  | "eye-off"
  | "arrow-up"
  | "arrow-down"
  | "external"
  | "evidence"
  | "more"
  | "chevron-left"
  | "arrow-right";

const PATHS: Record<IconName, React.ReactNode> = {
  // 品牌标：一条倾斜的轨道加中心的点。
  orbit: (
    <>
      <ellipse cx="12" cy="12" rx="9.5" ry="4.2" transform="rotate(-24 12 12)" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
    </>
  ),
  submit: (
    <>
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M4 19h16" />
    </>
  ),
  results: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none" />
      <circle cx="17.5" cy="7" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  molecule: (
    <>
      <circle cx="6" cy="17" r="2.4" />
      <circle cx="18" cy="16" r="2.4" />
      <circle cx="12" cy="6" r="2.4" />
      <path d="m7.6 15.1 3-6.8M13.4 7.6l3.4 6.3M8.4 17.3h7.2" />
    </>
  ),
  history: (
    <>
      <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" />
      <path d="M3 4v4h4" />
      <path d="M12 7.5V12l3 1.8" />
    </>
  ),
  models: (
    <>
      <rect x="3.5" y="4" width="17" height="5" rx="1.5" />
      <rect x="3.5" y="11" width="17" height="5" rx="1.5" />
      <path d="M7 6.5h.01M7 13.5h.01" />
      <path d="M6 18.5h12" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.6 9.3a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.6v.4" />
      <path d="M12 17h.01" />
    </>
  ),
  check: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.5 12.2 2.4 2.4 4.6-5" />
    </>
  ),
  warn: (
    <>
      <path d="M12 4.2 2.8 19.5h18.4z" />
      <path d="M12 10v4" />
      <path d="M12 17h.01" />
    </>
  ),
  error: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m9.3 9.3 5.4 5.4M14.7 9.3l-5.4 5.4" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.2" />
      <path d="M12 7.8h.01" />
    </>
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  "chevron-right": <path d="m9 5 7 7-7 7" />,
  "chevron-down": <path d="m5 9 7 7 7-7" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4l-1.4 1.4" />
    </>
  ),
  moon: <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5" />,
  download: (
    <>
      <path d="M12 3.5v11" />
      <path d="m7.5 10 4.5 4.5 4.5-4.5" />
      <path d="M4.5 19.5h15" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="1.6" />
      <path d="M5.5 15.5h-.5a1.5 1.5 0 0 1-1.5-1.5V5a1.5 1.5 0 0 1 1.5-1.5h9A1.5 1.5 0 0 1 15.5 5v.5" />
    </>
  ),
  trash: (
    <>
      <path d="M4.5 6.5h15" />
      <path d="M9 6.5V4.8c0-.7.6-1.3 1.3-1.3h3.4c.7 0 1.3.6 1.3 1.3v1.7" />
      <path d="M6.5 6.5 7.4 19a1.5 1.5 0 0 0 1.5 1.4h6.2a1.5 1.5 0 0 0 1.5-1.4l.9-12.5" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 12a8 8 0 1 1-2.3-5.6" />
      <path d="M20.5 3.5V8h-4.5" />
    </>
  ),
  spin: <path d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5" />,
  play: <path d="M8 5.5 18 12 8 18.5z" fill="currentColor" stroke="none" />,
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="6.3" />
      <path d="m15.4 15.4 4.6 4.6" />
    </>
  ),
  filter: <path d="M3.5 5.5h17l-6.5 7.4v6.2l-4 1.4v-7.6z" />,
  dot: <circle cx="12" cy="12" r="5" fill="currentColor" stroke="none" />,
  "ring-dashed": (
    <circle cx="12" cy="12" r="5" fill="none" strokeDasharray="2.6 2.2" />
  ),
  diamond: (
    <rect
      x="7.8"
      y="7.8"
      width="8.4"
      height="8.4"
      transform="rotate(45 12 12)"
      fill="currentColor"
      stroke="none"
    />
  ),
  empty: (
    <>
      <path d="M4 8.5 12 4l8 4.5v7L12 20l-8-4.5z" />
      <path d="M4 8.5 12 13l8-4.5M12 13v7" opacity=".4" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3.5 5 6v6c0 4.2 2.9 7.3 7 8.5 4.1-1.2 7-4.3 7-8.5V6z" />
      <path d="m9.2 12 2 2 3.6-3.8" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.3V12l3 1.8" />
    </>
  ),
  shuffle: (
    <>
      <path d="M4 7h3.2l9.6 10H20" />
      <path d="M4 17h3.2l3-3.2" />
      <path d="m13.8 10.2 3-3.2H20" />
      <path d="m17.6 4.5 2.4 2.5-2.4 2.5" />
      <path d="m17.6 14.5 2.4 2.5-2.4 2.5" />
    </>
  ),
  eye: (
    <>
      <path d="M2.8 12S6.5 6.2 12 6.2 21.2 12 21.2 12 17.5 17.8 12 17.8 2.8 12 2.8 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  "eye-off": (
    <>
      <path d="M9.6 6.7A8.9 8.9 0 0 1 12 6.2c5.5 0 9.2 5.8 9.2 5.8a18 18 0 0 1-2.7 3.2" />
      <path d="M6.2 8A18 18 0 0 0 2.8 12S6.5 17.8 12 17.8a9 9 0 0 0 3.6-.8" />
      <path d="m4.5 4.5 15 15" />
    </>
  ),
  "arrow-up": <path d="M12 19V5m0 0-5 5m5-5 5 5" />,
  "arrow-down": <path d="M12 5v14m0 0 5-5m-5 5-5-5" />,
  external: (
    <>
      <path d="M14 4.5h5.5V10" />
      <path d="M19.5 4.5 12 12" />
      <path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" />
    </>
  ),
  // 坐标轴加一条折线：「测量」的最小图形，和 models/help 同样的线宽与留白
  evidence: (
    <>
      <path d="M4 4v16h16" />
      <path d="m8 15 3.5-4.5 3 2.5L19 7.5" />
      <circle cx="19" cy="7.5" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  "chevron-left": <path d="m15 5-7 7 7 7" />,
  "arrow-right": <path d="M5 12h14m0 0-5-5m5 5-5 5" />,
};

export function Icon({
  name,
  title,
  className,
}: {
  name: IconName;
  /** 只在图标单独表意时给；给了就不再是 aria-hidden。 */
  title?: string;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ? `ic ${className}` : "ic"}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      {PATHS[name]}
    </svg>
  );
}
