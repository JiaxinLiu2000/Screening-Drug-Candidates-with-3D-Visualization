/**
 * 一行 = 一个预报日：名次 · 缩略图 · 编号与一句话 · 信任两格 · 结合预报条 · 风险。
 *
 * 域外的分数默认遮住（`veiledOf` 决定遮哪一侧），点一下才露出，露出后仍带 warn
 * 色与斜纹 —— 这样一行域外的数字不可能被读成一个普通数字（PRODUCT 原则 1）。
 */

import { memo, type CSSProperties, type Ref } from "react";
import { endpointName } from "../../i18n/common";
import { WORKSPACE } from "../../i18n/workspace";
import { useLang, useT } from "../../lib/i18n";
import { why } from "../../lib/trust";
import { IconButton, RangeBar, TrustCells, Veil, cx } from "../../ui/bits";
import { fmt, pct, type RowVM } from "./model";
import { Thumb } from "./Thumb";

interface RowProps {
  vm: RowVM;
  threshold: number;
  request: number;
  reveal: boolean;
  veilOpen: boolean;
  onVeil: (i: number) => void;
  onOpen: (i: number) => void;
  onCopy: (text: string, what: string) => void;
  /** 图里对应的点正被悬停/聚焦，或这一行正被悬停：两边互相高亮 */
  hot: boolean;
  onHot: (i: number | null) => void;
  /** 入场序号；null = 不做入场动画 */
  enter: number | null;
  flipRef?: Ref<HTMLLIElement>;
}

function BindCell({ vm, reveal, veilOpen, onVeil }: Pick<RowProps, "vm" | "reveal" | "veilOpen" | "onVeil">) {
  const t = useT(WORKSPACE).row;
  const v = vm.row.affinity_kiba_score;
  const measured = reveal ? vm.measured : null;
  if (vm.trust.failed || v === null) {
    return (
      <>
        <RangeBar value={null} state="none" />
        <span className="val">—</span>
      </>
    );
  }
  if (vm.veil.affinity) {
    return (
      <Veil
        open={veilOpen}
        onToggle={() => onVeil(vm.i)}
        label={t.bindScore}
        closed={
          <>
            <RangeBar value={v} state="veiled" measured={measured} />
            <span className="val veiled">{t.ood}</span>
          </>
        }
      >
        <RangeBar value={v} state="out" measured={measured} />
        <span className="val warn">{fmt(v)}</span>
      </Veil>
    );
  }
  return (
    <>
      <RangeBar value={v} state="ok" measured={measured} />
      <span className="val">{fmt(v)}</span>
    </>
  );
}

function RiskCell({ vm, veilOpen, onVeil }: Pick<RowProps, "vm" | "veilOpen" | "onVeil">) {
  const t = useT(WORKSPACE).row;
  const lang = useLang();
  const v = vm.row.toxicity_risk_max;
  if (vm.trust.failed || v === null) return <b className="rv">—</b>;
  const ep = vm.topEndpoint ? (
    <small title={`${endpointName(vm.topEndpoint, lang)} ${vm.topEndpoint}`}>{endpointName(vm.topEndpoint, lang)}</small>
  ) : null;
  if (vm.veil.toxicity) {
    return (
      <Veil open={veilOpen} onToggle={() => onVeil(vm.i)} label={t.toxRisk}>
        <b className="rv warn">{pct(v)}</b>
        {ep}
      </Veil>
    );
  }
  return (
    <>
      <b className="rv">{pct(v)}</b>
      {ep}
    </>
  );
}

export const Row = memo(function Row(props: RowProps) {
  const { vm, threshold, request, reveal, veilOpen, onVeil, onOpen, onCopy, hot, onHot, enter, flipRef } = props;
  const { row } = vm;
  const t = useT(WORKSPACE).row;
  const lang = useLang();
  const text = why(row, threshold, request, lang);
  const bad = !vm.trust.both;
  const toxSim = row.applicability_toxicity.nn_tanimoto;
  const affSim = row.applicability_affinity?.nn_tanimoto ?? null;
  const hasAff = row.applicability_affinity !== null;
  const affVeiled = vm.veil.affinity && !veilOpen;
  const err =
    vm.measured !== null && row.affinity_kiba_score !== null && !affVeiled
      ? row.affinity_kiba_score - vm.measured
      : null;

  return (
    <li
      ref={flipRef}
      className={cx("wl-row", bad && "is-bad", vm.trust.failed && "is-failed", enter !== null && "enter", hot && "is-hot")}
      style={enter !== null ? ({ "--i": Math.min(enter, 14) + 3 } as CSSProperties) : undefined}
      data-i={vm.i}
      onPointerEnter={() => onHot(vm.i)}
      onPointerLeave={() => onHot(null)}
      onFocus={() => onHot(vm.i)}
      onBlur={() => onHot(null)}
    >
      <div className="wl-rank">{vm.rank ?? "—"}</div>
      <div className="wl-thumb" aria-hidden="true">
        {vm.trust.failed ? null : <Thumb smiles={row.smiles} />}
      </div>
      <div className="wl-id">
        <div className="wl-idl">
          <button
            type="button"
            className="wl-open"
            data-open=""
            data-mi={vm.i}
            aria-label={t.open(vm.id, vm.rank, text)}
            onClick={() => onOpen(vm.i)}
          >
            {vm.id}
          </button>
          {vm.origin === "filler" ? <span className="tag">{t.unmeasured}</span> : null}
        </div>
        <div className="wl-sm">
          <code className="wl-smiles" title={row.smiles}>
            {row.smiles}
          </code>
          <IconButton
            icon="copy"
            label={t.copy}
            size="sm"
            plain
            className="wl-copy"
            onClick={() => onCopy(row.smiles, "SMILES")}
          />
        </div>
        <p className={cx("wl-why", bad && "bad")} title={text}>
          {text}
        </p>
      </div>
      <div className="wl-trust">
        <TrustCells row={row} threshold={threshold} request={request} />
      </div>
      <div className="wl-sims">
        {vm.trust.failed ? null : (
          <>
            <div className={vm.trust.toxicity ? "" : "bad"}>{t.tox} {fmt(toxSim)}</div>
            {hasAff ? <div className={vm.trust.affinity ? "" : "bad"}>{t.bind} {fmt(affSim)}</div> : null}
          </>
        )}
      </div>
      <div className="wl-bind">
        <BindCell vm={vm} reveal={reveal} veilOpen={veilOpen} onVeil={onVeil} />
      </div>
      <div className="wl-risk" data-label={t.toxRisk}>
        <RiskCell vm={vm} veilOpen={veilOpen} onVeil={onVeil} />
      </div>
      <div className="wl-meas">
        <span className="wl-m1">
          <em>{t.measured}</em>
          {vm.measured !== null ? fmt(vm.measured) : t.na}
        </span>
        <span className="wl-m2">
          <em>{t.error}</em>
          {err === null ? "—" : `${err >= 0 ? "+" : "−"}${fmt(Math.abs(err))}`}
        </span>
      </div>
    </li>
  );
});
