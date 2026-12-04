/**
 * 空工作台的条带图：229 个蛋白，每个一根条，高度 = 它在抽样池里有多少条实测配对。
 *
 * 回答「挑哪个蛋白数据最多」，同时就是选择器：悬停读数，点击即选中，与搜索框、
 * 下面的芯片同步；搜索时匹配的条保持亮、其余退后。选中的条带锁定环。
 * 数字全部来自目录（`/catalogue`），横线是后端一批抽满所需的 50 条。
 */

import { useCallback, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { useT } from "../../lib/i18n";
import { WORKSPACE } from "../../i18n/workspace";
import { LockRing } from "../../ui/hud";
import { useWidth } from "../../ui/viz";

export interface StripItem {
  accession: string;
  gene: string;
  name: string;
  measured: number | null;
}

const H = 84;
const TOP = 10;
const BOTTOM = 16;

export function ProteinStrip({
  items,
  selected,
  matches,
  full,
  disabled,
  onPick,
}: {
  /** 已按实测条数从多到少排好 */
  items: StripItem[];
  selected: string | null;
  /** 搜索命中的登录号；null = 没在搜索 */
  matches: ReadonlySet<string> | null;
  /** 抽满一批要的条数，画一条横线 */
  full: number;
  disabled?: boolean;
  onPick: (accession: string) => void;
}) {
  const t = useT(WORKSPACE).strip;
  const [ref, w] = useWidth(240);
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const n = items.length;
  const max = useMemo(() => Math.max(1, ...items.map((s) => s.measured ?? 0)), [items]);
  const plotH = H - TOP - BOTTOM;
  const bw = n > 0 ? w / n : 1;
  const y = (v: number) => TOP + plotH - (v / max) * plotH;
  const selIdx = items.findIndex((s) => s.accession === selected);
  const shown = hover ?? (selIdx >= 0 ? selIdx : null);
  const cur = shown === null ? null : items[shown];

  const idxAt = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const r = box.current?.getBoundingClientRect();
      if (!r || n === 0) return null;
      return Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n)));
    },
    [n],
  );

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || n === 0) return;
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : e.key === "Home" ? -n : e.key === "End" ? n : 0;
    if (step === 0) return;
    e.preventDefault();
    const next = Math.min(n - 1, Math.max(0, (selIdx < 0 ? 0 : selIdx) + step));
    onPick(items[next].accession);
  };

  const readout = cur
    ? t.read(cur.gene, String(cur.measured ?? "—"), cur.accession === selected)
    : t.readNone;

  return (
    <div className="ws-strip">
      <div className="ws-strip-head">
        <span className="mono ws-strip-fig">{t.fig(n)}</span>
        <span className="mono ws-strip-read" aria-hidden="true">
          {readout}
        </span>
      </div>
      <div
        ref={(el) => {
          box.current = el;
          ref.current = el;
        }}
        className="ws-strip-plot grid-bg"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={t.aria}
        aria-valuemin={1}
        aria-valuemax={Math.max(1, n)}
        aria-valuenow={selIdx >= 0 ? selIdx + 1 : undefined}
        aria-valuetext={
          selIdx >= 0
            ? t.valueText(items[selIdx].gene, String(items[selIdx].measured ?? t.none), selIdx + 1)
            : t.unselected
        }
        aria-disabled={disabled || undefined}
        onKeyDown={onKey}
        onPointerMove={(e) => setHover(idxAt(e))}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => {
          if (disabled) return;
          const k = idxAt(e as unknown as PointerEvent<HTMLDivElement>);
          if (k !== null) onPick(items[k].accession);
        }}
      >
        <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} aria-hidden="true">
          <line className="st-full" x1={0} x2={w} y1={y(full)} y2={y(full)} />
          <text className="st-tag" x={w - 2} y={y(full) - 4} textAnchor="end">
            {t.full(full)}
          </text>
          {items.map((s, k) => {
            const v = s.measured ?? 0;
            const top = y(v);
            const dim = matches !== null && !matches.has(s.accession);
            const cls = `st-bar viz-grow${s.accession === selected ? " sel" : ""}${dim ? " dim" : ""}${
              k === hover ? " hov" : ""
            }`;
            return (
              <rect
                key={s.accession}
                className={cls}
                x={k * bw}
                y={top}
                width={Math.max(1, bw - (bw > 3 ? 1 : 0))}
                height={Math.max(2, TOP + plotH - top)}
                style={{ "--i": k >> 3 } as CSSProperties}
              />
            );
          })}
          {selIdx >= 0 ? (
            <LockRing cx={selIdx * bw + bw / 2} cy={y(items[selIdx].measured ?? 0)} r={8} key={selected} />
          ) : null}
          <text className="st-tag" x={0} y={H - 3}>
            {items[0]?.gene}
          </text>
          <text className="st-tag" x={w} y={H - 3} textAnchor="end">
            {items[n - 1]?.gene}
          </text>
        </svg>
      </div>
    </div>
  );
}
