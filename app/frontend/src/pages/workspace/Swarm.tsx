/**
 * 今日卡里的蜂群条：这一批所有结合分数，落在同一把锚定的尺子上。
 *
 * 回答「这 53 个分数大概落在哪、可信的是哪几个」：实心 = 两边都可信，空心虚线 =
 * 不可信，菱形 = 对照。尺子和行里的预报条是同一把（lib/scale.ts），所以这里的
 * 位置可以直接和下面每一行比。
 */

import { useMemo, type CSSProperties } from "react";
import { useT } from "../../lib/i18n";
import { SCALE, scalePos } from "../../lib/scale";
import { WORKSPACE } from "../../i18n/workspace";
import { LockRing } from "../../ui/hud";
import { nearest, swarm, useWidth } from "../../ui/viz";
import type { RowVM } from "./model";

const R = 3.5;
const H = 72;
const PAD = 8;

export function Swarm({
  rows,
  hot,
  onHot,
  onOpen,
}: {
  rows: RowVM[];
  hot: number | null;
  onHot: (i: number | null) => void;
  onOpen: (i: number) => void;
}) {
  const t = useT(WORKSPACE).board;
  const [ref, w] = useWidth();
  const pts = useMemo(
    () => rows.filter((vm) => vm.row.affinity_kiba_score !== null),
    [rows],
  );
  const x = (v: number) => PAD + scalePos(v) * (w - 2 * PAD);
  const xs = useMemo(() => pts.map((vm) => x(vm.row.affinity_kiba_score ?? 0)), [pts, w]); // eslint-disable-line
  const dy = useMemo(() => swarm(xs, R), [xs]);
  const mid = (H - 16) / 2;
  const cys = useMemo(() => dy.map((d) => Math.max(R + 2, Math.min(H - 14 - R - 2, mid + d))), [dy, mid]);
  const hitPts = useMemo(() => xs.map((px, k) => ({ x: px, y: cys[k] })), [xs, cys]);
  const pick = (e: { clientX: number; clientY: number }, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return nearest(hitPts, e.clientX - r.left, e.clientY - r.top, 12);
  };
  const trusted = pts.filter((p) => p.trust.both).length;
  const iqrL = x(SCALE.q1);
  const iqrR = x(SCALE.q3);

  return (
    <div
      ref={ref}
      className="ws-swarm"
      onPointerMove={(e) => {
        const k = pick(e, e.currentTarget);
        onHot(k >= 0 ? pts[k].i : null);
        e.currentTarget.style.cursor = k >= 0 ? "pointer" : "";
      }}
      onPointerLeave={() => onHot(null)}
      onClick={(e) => {
        const k = pick(e, e.currentTarget);
        if (k >= 0) onOpen(pts[k].i);
      }}
    >
      <svg
        width={w}
        height={H}
        viewBox={`0 0 ${w} ${H}`}
        role="img"
        aria-label={t.swarmAria(pts.length, trusted)}
      >
        <rect className="sw-iqr" x={iqrL} y={4} width={iqrR - iqrL} height={H - 22} rx={4} />
        <line className="sw-axis" x1={PAD} x2={w - PAD} y1={H - 14} y2={H - 14} />
        <text className="sw-tick" x={PAD} y={H - 2}>
          {SCALE.p1.toFixed(1)}
        </text>
        <text className="sw-tick" x={w - PAD} y={H - 2} textAnchor="end">
          {SCALE.p99.toFixed(1)}
        </text>
        {pts.map((vm, k) => {
          const cx = xs[k];
          const cy = cys[k];
          const cls = vm.trust.both ? "pt ok" : "pt out";
          const dxo = PAD - cx;
          return (
            <g key={vm.i} className="sw-pt">
              {vm.origin === "control" ? (
                <path
                  className={`${cls} viz-drop`}
                  d={`M${cx} ${cy - R * 1.4}L${cx + R * 1.4} ${cy}L${cx} ${cy + R * 1.4}L${cx - R * 1.4} ${cy}Z`}
                  style={{ "--i": k >> 2, "--dx": `${dxo}px`, "--dy": "0px" } as CSSProperties}
                />
              ) : (
                <circle
                  className={`${cls} viz-drop`}
                  cx={cx}
                  cy={cy}
                  r={R}
                  style={{ "--i": k >> 2, "--dx": `${dxo}px`, "--dy": "0px" } as CSSProperties}
                />
              )}
              {hot === vm.i ? <LockRing cx={cx} cy={cy} r={R + 5} /> : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
