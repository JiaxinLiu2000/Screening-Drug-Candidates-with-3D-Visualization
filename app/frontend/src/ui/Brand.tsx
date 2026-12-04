/**
 * 品牌与 HUD 装饰件，全部照 RhineLab_Template.pptx 画：
 *
 *   RhineMark   莱茵生命的无限标：两个环在中心交叉，右上那一笔断开；左环里一个 +，右环里一个 −。
 *   Wordmark    顶栏锁定组合：标 + 「RHINE LAB」+ 一行小字（模板页眉的写法）。
 *   Watermark   模板底图上那枚巨大的空心无限标，只放在启动屏、空工作台、连不上。
 *   ScanRing    模板标题页右侧的 HUD 环：刻度圈、两段弧、一个赭色点，慢转。
 *   TickRuler   模板页脚中间的刻度尺：一格一页，当前页那一格加长加粗。
 *
 * 全部 currentColor / 令牌上色，aria-hidden；减少动效下不转、不描。
 */

import type { CSSProperties } from "react";

/** 中心线几何：两环半径 7，圆心距 4·7/√2，斜笔正好 45°，与环相切。 */
const MARK_PATH =
  "M26.85 7.05A7 7 0 1 1 26.85 16.95L16.95 7.05A7 7 0 1 0 16.95 16.95L24.73 9.17";

export function RhineMark({ className, draw = false }: { className?: string; draw?: boolean }) {
  return (
    <svg
      className={className ? `rl-mark ${className}` : "rl-mark"}
      viewBox="3.2 3.2 37.4 17.6"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
      data-draw={draw ? "" : undefined}
    >
      <path className="rl-mark-loop" d={MARK_PATH} strokeWidth="3.4" pathLength={1} />
      <path className="rl-mark-sign" d="M9.7 12h4.6M12 9.7v4.6M29.5 12h4.6" strokeWidth="1.9" />
    </svg>
  );
}

export function Wordmark({ sub }: { sub: string }) {
  return (
    <>
      <RhineMark />
      <span className="rl-word">
        <span className="rl-word-name" translate="no">
          Rhine Lab
        </span>
        <span className="rl-word-sub">{sub}</span>
      </span>
    </>
  );
}

/** 巨型空心标：一条宽带（比底色亮一档）加两道发丝边，和模板底图一样。 */
export function Watermark({ className }: { className?: string }) {
  return (
    <svg
      className={className ? `rl-watermark ${className}` : "rl-watermark"}
      viewBox="1 1 42 22"
      fill="none"
      aria-hidden="true"
      preserveAspectRatio="xMidYMid slice"
    >
      <path className="rl-wm-band" d={MARK_PATH} strokeWidth="2.44" />
      <path className="rl-wm-core" d={MARK_PATH} strokeWidth="2.3" />
    </svg>
  );
}

/** 刻度：120 根，每 10 根一长。 */
const TICKS = Array.from({ length: 120 }, (_, i) => i);

export function ScanRing({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg
      className={className ? `rl-ring ${className}` : "rl-ring"}
      viewBox="0 0 200 200"
      fill="none"
      aria-hidden="true"
      style={style}
    >
      <g className="rl-ring-ticks">
        {TICKS.map((i) => (
          <line
            key={i}
            x1="100"
            y1={i % 10 === 0 ? 3 : 6}
            x2="100"
            y2="10"
            transform={`rotate(${i * 3} 100 100)`}
            strokeWidth={i % 10 === 0 ? 1.2 : 0.6}
          />
        ))}
      </g>
      <g className="rl-ring-slow">
        <circle cx="100" cy="100" r="82" className="rl-ring-dots" strokeWidth="0.8" strokeDasharray="0.8 4" />
        <path className="rl-ring-arc" d="M30.6 56.1A82 82 0 0 1 128 22.9" strokeWidth="2.4" />
        <path className="rl-ring-arc" d="M175.4 132.1A82 82 0 0 1 132.1 175.4" strokeWidth="2.4" />
        <circle className="rl-ring-dot" cx="128" cy="22.9" r="3.2" />
      </g>
      <g className="rl-ring-fast">
        <path className="rl-ring-thin" d="M150 50A70 70 0 0 1 166 125" strokeWidth="0.9" />
        <path className="rl-ring-thin" d="M50 150A70 70 0 0 1 34 75" strokeWidth="0.9" />
      </g>
    </svg>
  );
}

/** 页脚刻度尺。total 格，at 是当前格（0 起）；纯装饰，位置信息另有文字。 */
export function TickRuler({ total, at }: { total: number; at: number }) {
  const per = 4; // 每页之间 4 根细刻度
  const n = total * per + 1;
  return (
    <svg className="rl-ruler" viewBox={`0 0 ${(n - 1) * 6 + 2} 12`} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => {
        const page = i % per === 0;
        const here = page && i / per === at;
        return (
          <line
            key={i}
            x1={i * 6 + 1}
            x2={i * 6 + 1}
            y1={here ? 0 : page ? 3 : 5}
            y2="12"
            data-here={here ? "" : undefined}
            strokeWidth={here ? 2 : 1}
          />
        );
      })}
    </svg>
  );
}
