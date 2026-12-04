/**
 * 数从哪来。
 *
 * 一个会给出数字的界面，必须能回答"凭什么"。这一页列出真正在跑的模型、它们
 * 在哪一折上测的、测出多少 —— 全部从 `/api/models` 取，不是写死在前端的。
 * 写死会漂：换了模型而页面还在宣传旧分数，是这类界面最容易犯的错。
 *
 * 两个亲和力模型都列出来，并且说清楚为什么只有一个在服务：
 *   - `affinity_frozen_mlp` 回答基准的问题（已知分子 × 已知蛋白的未测配对），
 *     0.8510 对那个问题是对的。
 *   - `affinity_extra_trees_cold` 回答界面的问题（给模型没见过的分子打分）。
 *     随机划分根本问不出这个问题 —— 2030 个分子全在训练折里。
 */

import type { ModelEntry } from "../lib/api";
import { apiBase } from "../lib/api";
import { useBootData } from "../lib/bootData";
import { SCALE } from "../lib/scale";
import { Icon } from "../ui/Icon";
import { CopyButton, Empty, Hint } from "../ui/bits";
import { Chart, Figure, lin, ticks, useReadout } from "../ui/evChart";
import { Crosshair, Decode, Disclosure, Scan } from "../ui/hud";
import { useT } from "../lib/i18n";
import { docs } from "../i18n/docs";
import { EvidenceLink } from "../ui/EvidenceLink";

/**
 * 这个模型的分数是在哪一折上量的。
 *
 * 注册表把它记在两个不同的位置：`affinity_extra_trees_cold` 放在条目顶层
 * （`split`），`toxicity_gin` 放在 `metrics.split` 里。原来只读后者，于是
 * 四个模型里三个显示「—」，而其中一个的数据明明就在旁边。
 *
 * 读不到就显示「—」，不猜。剩下两个模型的注册表里确实没有记这件事，
 * 要等下一次 `src/38_export_models.py` 重新导出才会有 —— 那会重新训练，
 * 不该为了填一个表格里的格子去跑。
 */
function foldOf(model: ModelEntry): string {
  if (typeof model.split === "string" && model.split) return model.split;
  const m = model.metrics;
  for (const key of ["split", "fold", "evaluated_on"]) {
    const v = m[key];
    if (typeof v === "string" && v) return v;
  }
  return "—";
}

function metric(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value)
    ? value.toFixed(4)
    : "—";
}

/**
 * 模型表现图：每个有 Pearson r 的模型一根横柱（0–1 轴），CI（一致性指数，
 * 是一个点值不是区间，所以画成柱上的刻记而不是误差须线）画在同一根轴上。
 * 数全部来自 /api/models；在用的模型用 accent，其余是中性色。
 * 没有 Pearson r 的模型不画（不猜），图下一行说明有几个没有。
 */
const ROW_H = 64;
const AXIS_H = 30;

function PerfChart({ models }: { models: ModelEntry[] }) {
  const d = useT(docs).prov;
  const ro = useReadout();
  const rows = models.flatMap((m) => {
    const r = m.metrics.pearson_r;
    if (typeof r !== "number" || !Number.isFinite(r)) return [];
    const ci = m.metrics.ci;
    return [{ m, r, ci: typeof ci === "number" && Number.isFinite(ci) ? ci : null }];
  });
  const skipped = models.length - rows.length;
  if (rows.length === 0) {
    return <p className="prose">{d.perfNone}</p>;
  }
  const label = d.perfLabel(
    rows
      .map((x) => d.perfLabelPart(x.m.name, x.r.toFixed(4), x.m.loaded))
      .join(d.perfLabelJoin),
  );
  return (
    <div className="pv-fig">
      <p className="pv-cap">
        {d.perfCaption}
        <Hint label={d.cHintLabel} text={d.cHintText} align="end" />
      </p>
      <div className="pv-plot grid-bg scan" data-scan="once">
        <Scan />
        <Crosshair readout={(fx) => <span className="mono">{fx.toFixed(2)}</span>}>
          <Chart label={label} height={rows.length * ROW_H + AXIS_H}>
            {(w) => {
              const x = lin(0, 1, 0, w);
              const axisY = rows.length * ROW_H;
              return (
                <>
                  {ticks(0, 1, 0.2).map((t) => (
                    <g key={t}>
                      <line className="pv-grid" x1={x(t)} x2={x(t)} y1={0} y2={axisY} />
                      <text
                        className="pv-tick"
                        x={x(t)}
                        y={axisY + 18}
                        textAnchor={t === 0 ? "start" : t >= 0.99 ? "end" : "middle"}
                      >
                        {t.toFixed(1)}
                      </text>
                    </g>
                  ))}
                  {rows.map(({ m, r, ci }, i) => {
                    const y = i * ROW_H;
                    const text = d.perfReadout(
                      m.name,
                      r.toFixed(4),
                      ci === null ? null : ci.toFixed(4),
                      m.loaded,
                    );
                    const on = ro.active === null ? undefined : ro.active === m.name;
                    return (
                      <g key={m.name} data-on={on === undefined ? undefined : String(on)}>
                        <text className="pv-name" x={0} y={y + 18}>
                          {m.name}
                          {m.loaded && w >= 460 ? ` · ${d.perfServing}` : ""}
                        </text>
                        <rect className="pv-track" x={0} y={y + 28} width={w} height={14} />
                        <rect
                          className="pv-bar viz-grow"
                          data-served={m.loaded ? "" : undefined}
                          style={{ "--i": i } as React.CSSProperties}
                          x={0}
                          y={y + 28}
                          width={Math.max(2, x(r))}
                          height={14}
                          rx={0}
                        />
                        {ci !== null ? (
                          <polygon
                            className="pv-ci viz-drop"
                            style={{ "--i": i + 2, "--dx": "0px", "--dy": "-10px" } as React.CSSProperties}
                            points={`${x(ci)},${y + 27} ${x(ci) + 7},${y + 35} ${x(ci)},${y + 43} ${x(ci) - 7},${y + 35}`}
                          />
                        ) : null}
                        <text className="pv-val mono" x={w - 8} y={w < 460 ? y + 58 : y + 18} textAnchor="end">
                          {d.perfShort(r.toFixed(2), ci === null ? null : ci.toFixed(2), m.loaded && w < 460)}
                        </text>
                        <rect
                          {...ro.bind(text, m.name)}
                          className="ev-hit"
                          x={0}
                          y={y}
                          width={w}
                          height={ROW_H}
                          fill="transparent"
                        />
                      </g>
                    );
                  })}
                </>
              );
            }}
          </Chart>
        </Crosshair>
      </div>
      <Figure readout={ro.text} ro={ro}>
        {null}
      </Figure>
      {skipped > 0 ? <p className="note">{d.perfSkipped(skipped)}</p> : null}
    </div>
  );
}

export function ProvenancePage() {
  const { models } = useBootData();
  const d = useT(docs);
  const t = d.prov;
  const h = d.help;

  if (!models) {
    return (
      <div className="doc">
        <header className="doc-head">
          <div>
            <span className="eyebrow">{t.eyebrow}</span>
            <h1 className="doc-title">
              <Decode text={t.title} />
            </h1>
          </div>
        </header>
        <Empty icon="warn" kind="error" title={t.errorTitle} body={t.errorBody(apiBase)} />
      </div>
    );
  }

  const serving = models.models.filter((m) => m.loaded);

  return (
    <div className="doc">
      <header className="doc-head">
        <div>
          <span className="eyebrow">{t.eyebrow}</span>
          <h1 className="doc-title">
            <Decode text={t.title} />
          </h1>
          <p className="doc-sub">{t.sub(serving.length)}</p>
        </div>
      </header>

      <section className="card doc-card" aria-labelledby="p-perf">
        <h2 id="p-perf">{t.perfTitle}</h2>
        <PerfChart models={models.models} />
      </section>

      <section className="card doc-card" aria-labelledby="p-models">
        <h2 id="p-models">{t.modelsTitle}</h2>
        <div className="tbl scroller" tabIndex={0} role="region" aria-label={t.tableLabel}>
          <table className="data">
            <thead>
              <tr>
                <th scope="col">{t.cols.name}</th>
                <th scope="col">{t.cols.task}</th>
                <th scope="col">{t.cols.fold}</th>
                <th scope="col" className="n">{t.cols.r}</th>
                <th scope="col" className="n">{t.cols.c}</th>
                <th scope="col" className="n">{t.cols.rmse}</th>
                <th scope="col">{t.cols.status}</th>
              </tr>
            </thead>
            <tbody>
              {models.models.map((m) => (
                <tr key={m.name} data-off={!m.loaded}>
                  <th scope="row">
                    <code>{m.name}</code>
                    <span className="desc">{m.description}</span>
                  </th>
                  <td data-label={t.cols.task}>{(t.task as Record<string, string>)[m.task] ?? m.task}</td>
                  <td data-label={t.cols.fold}>{foldOf(m)}</td>
                  <td className="n" data-label={t.cols.r}>{metric(m.metrics.pearson_r)}</td>
                  <td className="n" data-label={t.cols.c}>{metric(m.metrics.ci)}</td>
                  <td className="n" data-label={t.cols.rmse}>{metric(m.metrics.rmse)}</td>
                  <td data-label={t.cols.status}>
                    {m.loaded ? (
                      <span className="doc-st ok">
                        <i className="sq" aria-hidden="true" />
                        {t.serving}
                      </span>
                    ) : (
                      <span className="doc-st">
                        <i className="sq" aria-hidden="true" />
                        {t.notLoaded}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Disclosure summary={t.discSummary} className="doc-disc">
          <p>
            <code>affinity_frozen_mlp</code>
            {t.discP1}
          </p>
          <p>
            <code>affinity_extra_trees_cold</code>
            {t.discP2}
          </p>
          <p>
            <EvidenceLink to="splits">{t.evidence}</EvidenceLink>
          </p>
        </Disclosure>
      </section>

      <section className="card doc-card" aria-labelledby="p-scale">
        <h2 id="p-scale">
          {t.scaleTitle}
          <Hint label={t.scaleHintLabel} text={t.scaleHintText} align="end" />
        </h2>
        <dl className="facts">
          <div>
            <dt>{t.fMedian}</dt>
            <dd>{SCALE.median.toFixed(1)}</dd>
          </div>
          <div>
            <dt>{t.fQuartiles}</dt>
            <dd>
              {SCALE.q1.toFixed(1)}–{SCALE.q3.toFixed(1)}
            </dd>
          </div>
          <div>
            <dt>{t.fWithin(SCALE.band)}</dt>
            <dd>{SCALE.withinBand}</dd>
          </div>
          <div>
            <dt>{t.fRange}</dt>
            <dd>
              {SCALE.p1.toFixed(1)}–{SCALE.p99.toFixed(1)}
            </dd>
          </div>
        </dl>
        <p className="prose">{t.scaleNote}</p>
      </section>

      <section className="card doc-card" aria-labelledby="p-cal">
        <h2 id="p-cal">
          {t.calTitle}
          <Hint label={t.calHintLabel} text={t.calHintText} align="start" />
        </h2>
        <p className="prose">
          {models.calibration.source === "shipped"
            ? t.calShipped
            : models.calibration.source === "fitted"
              ? t.calFitted
              : t.calAbsent}
        </p>
        {models.calibration.available ? (
          <>
            <dl className="facts">
              <div>
                <dt>{t.calMethod}</dt>
                <dd className="sm">{models.calibration.method}</dd>
              </div>
              <div>
                <dt>{t.calEndpoints}</dt>
                <dd>{models.calibration.n_endpoints_calibrated} / 12</dd>
              </div>
            </dl>
            <p>
              <EvidenceLink to="calibration">{t.evidence}</EvidenceLink>
            </p>
          </>
        ) : (
          <p className="callout warn">
            <Icon name="warn" />
            <span>
              <b>{t.calNoneTitle}</b>
              {models.calibration.note || t.calNoneBody}
            </span>
          </p>
        )}
      </section>

      <section className="card doc-card" aria-labelledby="p-sha">
        <h2 id="p-sha">{t.shaTitle}</h2>
        <p className="prose">
          <code>models/registry.json</code>
          {t.shaBody}
        </p>
        <ul className="sha-list">
          {serving.map((m) => (
            <li key={m.name}>
              <span className="sha-name">
                {m.file}
                <span className="note">{(m.bytes / 1e6).toFixed(1)} MB</span>
              </span>
              <div className="sha-row">
                <code className="sha" translate="no">{m.sha256}</code>
                <CopyButton text={m.sha256} what="sha256" label={`${h.copyHash} · ${m.file}`} />
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
