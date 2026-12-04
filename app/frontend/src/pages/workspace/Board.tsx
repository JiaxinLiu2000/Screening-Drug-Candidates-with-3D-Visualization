/**
 * 工作台的「有结果」：左边一张「今日」（裁决 + 蜂群条）与一张控制卡，右边是唯一的
 * 大图和分组的预报列表。
 *
 * 一句裁决放在最前（「53 个里 3 个两边都可信」），因为「大多数不可信」是这个产品的
 * 正常状态，不是异常：读者第一眼要知道的是该信几个，其次才是谁排第一。
 * 门限在控制卡里，改了立即重判整批：大图里的门限线跟着走，列表重排做位移动画。
 * 图、蜂群、行三处共用一个 `hot`（当前悬停/聚焦的分子），所以指到哪里，另外两处都亮。
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { downloadCsv, toCsv } from "../../lib/csv";
import { SCALE } from "../../lib/scale";
import { useT } from "../../lib/i18n";
import { WORKSPACE } from "../../i18n/workspace";
import { navigate, useRoute } from "../../lib/route";
import { DEFAULT_THRESHOLD, useStore, type Batch } from "../../lib/store";
import { tallyTrust, trustOf } from "../../lib/trust";
import {
  Button,
  Empty,
  IconButton,
  Segmented,
  Slider,
  Switch,
  useCopy,
  useFlip,
  useVeils,
  cx,
} from "../../ui/bits";
import { EvidenceLink } from "../../ui/EvidenceLink";
import { CountUp, Disclosure, Scan } from "../../ui/hud";
import { useMedia } from "../../ui/viz";
import { useAfterTransition } from "../../lib/route";
import { Legend } from "./Legend";
import { MainChart, type ChartView } from "./MainChart";
import { Row } from "./Row";
import { Swarm } from "./Swarm";
import {
  GROUP_ORDER,
  SORT_KEYS,
  arrange,
  bestTrusted,
  buildRows,
  type GroupKey,
  type SortKey,
} from "./model";

/** 入场动画放完之后摘掉 `.enter`（最长一行的延迟 + 时长再留余量）。 */
const ENTER_MS = 900;


/** 大图和今日卡并排放不下的宽度以下，图默认收起，让列表第一行先出现在第一屏。 */
const WIDE = "(min-width: 1180px)";

/** 把含 {total} / {n} 占位符的句子拆开，把计数动画插进 {n} 的位置（语序随语言变，不能在页面里拼） */
function verdictWith(template: string, total: number, count: ReactNode): ReactNode {
  const [before, after = ""] = template.replace("{total}", String(total)).split("{n}");
  return (
    <>
      {before}
      <span className="n">{count}</span>
      {after}
    </>
  );
}

/** 把 {thr} 占位符换成粗体的门限值 */
function withBold(template: string, token: string, value: string): ReactNode {
  const [before, after = ""] = template.split(token);
  return (
    <>
      {before}
      <b>{value}</b>
      {after}
    </>
  );
}

export function Board({ batch, onNew }: { batch: Batch; onNew: () => void }) {
  const { prefs, setPrefs, threshold, setThreshold, reveal, setReveal, setListOrder, focus, setFocus, toast } =
    useStore();
  const route = useRoute();
  const t = useT(WORKSPACE);
  const tb = t.board;
  const tc = t.chart;
  const copy = useCopy();
  // 窄于 1180：左右两栏放不下，控制收成一行、图挪到可信组后面，第一行名单才进得了第一屏
  const wide = useMedia(WIDE);
  const settled = useAfterTransition();
  const [sort, setSort] = useState<SortKey>("bind");
  const [ctlOpen, setCtlOpen] = useState(false);
  const [entering, setEntering] = useState(true);
  // null = 跟随断点（宽屏展开、窄屏收起）；用户点过之后以用户为准
  const [chartPref, setChartPref] = useState<boolean | null>(null);
  const chartOpen = chartPref ?? wide;
  // 图第一次展开才挂载：收起时挂载的话，进场动画会在看不见的时候放完
  const [chartSeen, setChartSeen] = useState(false);
  useEffect(() => {
    if (chartOpen) setChartSeen(true);
  }, [chartOpen]);
  const [hot, setHot] = useState<number | null>(null);
  const veils = useVeils<number>();
  const listRef = useRef<HTMLDivElement>(null);

  const { result } = batch;
  const request = result.domain_threshold;
  const hasTruth = batch.truth !== undefined;
  const hasAff = result.rows.some((r) => r.applicability_affinity !== null);
  const [view, setView] = useState<ChartView>(hasAff ? "trust" : "bind");
  const showReveal = reveal && hasTruth;

  const vms = useMemo(() => buildRows(batch, threshold), [batch, threshold]);
  const arranged = useMemo(() => arrange(vms, sort, prefs.trustedOnly), [vms, sort, prefs.trustedOnly]);
  const visible = useMemo(() => arranged.groups.flatMap((g) => g.rows), [arranged.groups]);
  const tally = useMemo(
    () => tallyTrust(result.rows, threshold, request),
    [result.rows, threshold, request],
  );
  const best = useMemo(() => bestTrusted(arranged.all), [arranged.all]);

  // 一批第一次出现：错落淡入一次，之后重排只做位移
  useEffect(() => {
    const id = window.setTimeout(() => setEntering(false), ENTER_MS);
    return () => window.clearTimeout(id);
  }, []);

  // 列表顺序、行间距任何一项变了都要重新量位置，所以都进触发串：揭晓实测会让窄行变高
  const flip = useFlip(`${arranged.order.join()}|${showReveal}|${veils.all}|${prefs.trustedOnly}`);

  // 发布可见顺序给单体弹层（上一个/下一个按它走）
  const orderKey = arranged.order.join();
  useEffect(() => {
    setListOrder(arranged.order);
    return () => setListOrder([]);
    // 依赖 orderKey（order 的值）而不是数组本身：数组每次重算都是新引用，会白发一次
  }, [orderKey, setListOrder]);

  /**
   * 共享元素名 `mol-<i>`：同一时刻只能有一个元素带，重名会让整次过渡作废。
   * 弹层开着时名字在弹层标题上，行上不带；关着时带名字的是最后看过的那一行。
   * 用命令式写、不走 React 的 style：点击那一刻要在 React 重渲染之前就挂上，
   * 浏览器拍「旧画面」用的是这一刻的状态。
   */
  const nameRow = useCallback((i: number | null) => {
    listRef.current?.querySelectorAll<HTMLElement>("[data-mi]").forEach((el) => {
      if (i !== null && Number(el.dataset.mi) === i) el.style.setProperty("view-transition-name", `mol-${i}`);
      else el.style.removeProperty("view-transition-name");
    });
  }, []);
  useLayoutEffect(() => {
    nameRow(route.name === "molecule" ? null : focus);
  }, [route.name, focus, orderKey, nameRow]);

  const open = useCallback(
    (i: number) => {
      nameRow(i);
      setFocus(i);
      navigate({ name: "molecule", index: i });
    },
    [nameRow, setFocus],
  );

  const download = useCallback(() => {
    const gene = batch.targetGene ?? "screen";
    downloadCsv(`${gene}-${batch.id}.csv`, toCsv(result.rows, result.endpoints, threshold, request));
    // 导出的是全部行（含不可信）：toast 说清楚，免得读者以为只有屏幕上那几行
    const untrusted = result.rows.some((r) => !trustOf(r, threshold, request).both);
    toast("ok", tb.exported(result.rows.length, untrusted));
  }, [batch, result, threshold, request, toast, tb]);

  // ↑/↓ 在列表里移动焦点（单体弹层开着时由弹层自己管）
  const onKeyDown = useCallback((e: KeyboardEvent<HTMLDivElement>) => {
    const key = e.key;
    if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Home" && key !== "End") return;
    const target = e.target as HTMLElement;
    if (!target.hasAttribute("data-open")) return;
    const opens = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-open]"));
    const at = opens.indexOf(target);
    const next =
      key === "Home"
        ? opens[0]
        : key === "End"
          ? opens[opens.length - 1]
          : opens[at + (key === "ArrowDown" ? 1 : -1)];
    if (!next) return;
    e.preventDefault();
    next.focus();
  }, []);

  const total = result.rows.length;
  const mode = tally.both > 0 ? "some" : "none";
  const toxOut = tally.affinityOnly + tally.neither;
  const affOut = tally.toxicityOnly + tally.neither;
  const thr = threshold.toFixed(2);
  const gene = batch.targetGene ?? batch.targetId;

  let enterIndex = 0;
  let headDrawn = false;
  const rowsOf = (key: GroupKey) => arranged.groups.find((g) => g.key === key)?.rows ?? [];

  const chartCard = (
    <section className="card ws-chart scan" aria-label={tc.aria}>
      <Scan trigger={`${batch.id}${view}`} />
      <Disclosure
        open={chartOpen}
        onOpenChange={setChartPref}
        headClassName="ws-chart-head"
        summary={
          <span>{hasAff ? tc.title : tc.viewBind}</span>
        }
      >
        <div className="ws-chart-body">
          {hasAff ? (
            <Segmented
              label={tc.viewLabel}
              value={view}
              onChange={setView}
              options={[
                { value: "trust", label: tc.viewTrust },
                { value: "bind", label: tc.viewBind },
              ]}
            />
          ) : null}
          {chartSeen && settled ? (
            <MainChart
              key={view}
              view={view}
              rows={visible}
              threshold={threshold}
              hot={hot}
              onHot={setHot}
              onOpen={open}
            />
          ) : null}
        </div>
      </Disclosure>
    </section>
  );

  const controls = (
    <div className="ws-ctl-body">
      <div className="ws-thr">
        <div className="ws-ctl-h">
          <b>{tb.thresholdLabel}</b>
          <span className="ws-thr-v">
            <CountUp value={threshold} digits={2} ms={200} />
          </span>
        </div>
        <Slider
          label={tb.thresholdLabel}
          value={Math.min(threshold, 0.9)}
          min={0}
          max={0.9}
          step={0.01}
          marks={[0, DEFAULT_THRESHOLD, 0.9]}
          onChange={setThreshold}
        />
        <p className="lab">{tb.thresholdHelp}</p>
        <EvidenceLink to="abstention">{tb.howMeasured}</EvidenceLink>
      </div>
      <div className="ws-sort">
        <span className="label">{tb.sort}</span>
        <Segmented
          label={tb.sort}
          value={sort}
          onChange={setSort}
          options={SORT_KEYS.map((k) => ({
            value: k,
            label: { bind: tb.sortBind, risk: tb.sortRisk, dist: tb.sortDist, input: tb.sortInput }[k],
          }))}
        />
      </div>
      <div className="ws-toggles">
        <Switch
          label={tb.trustedOnly}
          checked={prefs.trustedOnly}
          onChange={(on) => setPrefs({ trustedOnly: on })}
        />
        {hasTruth ? (
          <Switch label={tb.reveal} hint={tb.revealHint} checked={reveal} onChange={setReveal} />
        ) : null}
      </div>
      <div className="ws-acts">
        <Button icon="download" onClick={download}>
          {tb.exportCsv}
        </Button>
        <Button variant="ghost" icon="refresh" onClick={onNew}>
          {tb.newBatch}
        </Button>
      </div>
    </div>
  );

  return (
    <section className={cx("ws-results scan")} aria-label={tb.region}>
      {/* 结果到达：一道扫描线扫过整块 */}
      <Scan trigger={batch.id} />
      <div className="ws-side">
        <section className={cx("card ws-today", entering && "enter")} aria-label={tb.summaryAria}>
          <p className="eyebrow ws-today-top">{tb.top(gene ?? "", total)}</p>
          <h1 className="ws-verdict" data-mode={mode}>
            {mode === "some"
              ? verdictWith(tally.hasAffinity ? tb.verdictBoth : tb.verdictTox, total, <CountUp value={tally.both} />)
              : tally.hasAffinity
                ? tb.verdictNoneBoth(total)
                : tb.verdictNoneTox(total)}
          </h1>
          <ul className="ws-sides">
            <li>
              <span className="tc bad" aria-hidden="true">
                {tb.cellTox}
              </span>
              {tb.outTox}{" "}
              <b>
                <CountUp value={toxOut} />
              </b>
            </li>
            {tally.hasAffinity ? (
              <li>
                <span className="tc bad" aria-hidden="true">
                  {tb.cellBind}
                </span>
                {tb.outBind}{" "}
                <b>
                  <CountUp value={affOut} />
                </b>
              </li>
            ) : null}
            {tally.failed > 0 ? (
              <li>
                {tb.failed}{" "}
                <b>
                  <CountUp value={tally.failed} />
                </b>
              </li>
            ) : null}
          </ul>
          <div className="ws-swarm-wrap">
            <span className="ws-swarm-cap">{tb.swarmCap}</span>
            <Swarm rows={visible} hot={hot} onHot={setHot} onOpen={open} />
          </div>
          {best && arranged.order[0] !== best.i ? (
            <div className="ws-best">
              <h2 className="label">{tb.bestTitle}</h2>
              <ul className="panel wl-list">
                <Row
                  vm={best}
                  threshold={threshold}
                  request={request}
                  reveal={showReveal}
                  veilOpen={veils.isOpen(best.i)}
                  onVeil={veils.toggle}
                  onOpen={open}
                  onCopy={copy}
                  hot={hot === best.i}
                  onHot={setHot}
                  enter={null}
                />
              </ul>
            </div>
          ) : best ? null : (
            <p className="ws-none">{tb.bestNone(thr)}</p>
          )}
        </section>

        <section
          className={cx("card ws-controls", entering && "enter")}
          style={entering ? ({ "--i": 1 } as CSSProperties) : undefined}
          aria-label={tb.controlsAria}
        >
          {!wide ? (
            <>
              <Disclosure
                open={ctlOpen}
                onOpenChange={setCtlOpen}
                headClassName="ws-ctl-toggle"
                summary={withBold(tb.controlsPhone, "{thr}", thr)}
              >
                {controls}
              </Disclosure>
              {/* 控制收在折叠里，「新一批」不能跟着藏起来 */}
              <IconButton icon="refresh" label={tb.newBatch} className="ws-new-phone" onClick={onNew} />
            </>
          ) : (
            controls
          )}
        </section>

        <Disclosure className="card ws-legend-d" headClassName="ws-legend-head" summary={tb.legendSummary}>
          <Legend />
        </Disclosure>
      </div>

      <div className="ws-list" ref={listRef} data-reveal={showReveal ? "" : undefined} onKeyDown={onKeyDown}>
        {wide ? chartCard : null}
        {prefs.trustedOnly && !arranged.groups.some((g) => g.key === "trusted") ? (
          <Empty
            title={tb.emptyTitle}
            body={tb.emptyBody(thr)}
            action={
              <>
                {threshold !== DEFAULT_THRESHOLD ? (
                  <Button variant="primary" onClick={() => setThreshold(DEFAULT_THRESHOLD)}>
                    {tb.resetThreshold(DEFAULT_THRESHOLD.toFixed(2))}
                  </Button>
                ) : null}
                <Button
                  variant={threshold !== DEFAULT_THRESHOLD ? "secondary" : "primary"}
                  onClick={() => setPrefs({ trustedOnly: false })}
                >
                  {tb.showAll}
                </Button>
              </>
            }
          />
        ) : null}
        {arranged.groups.length > 0 ? (
          <div className="wl-groups">
            {GROUP_ORDER.map((key) => {
              const rows = rowsOf(key);
              if (rows.length === 0) return null;
              const first = !headDrawn;
              headDrawn = true;
              const text = tb.groups[key];
              return (
                <section key={key} aria-label={text.title} data-group={key}>
                  <div className="wl-gh">
                    <h2>{text.title}</h2>
                    <span className="n">{tb.count(rows.length)}</span>
                    {key === "untrusted" ? (
                      <button
                        type="button"
                        className="linkbtn wl-fold"
                        aria-pressed={veils.all}
                        onClick={() => veils.setAll(!veils.all)}
                      >
                        {veils.all ? tb.hideAllOod : tb.revealAllOod}
                      </button>
                    ) : null}
                    {text.hint ? <p>{text.hint}</p> : null}
                  </div>
                  {first ? (
                    <div className="wl-colhead" aria-hidden="true">
                      <span className="wl-h-rank">#</span>
                      <span className="wl-h-id">{tb.colMolecule}</span>
                      <span className="wl-h-trust">{tb.colTrust}</span>
                      <span className="wl-h-sims">{tb.colSims}</span>
                      <span className="wl-h-bind">
                        <span className="wl-h-scale">
                          <i>{SCALE.p1.toFixed(1)}</i>
                          <span>{tb.colBind}</span>
                          <i>{SCALE.p99.toFixed(1)}</i>
                        </span>
                      </span>
                      <span className="wl-h-risk">{tb.colRisk}</span>
                      <span className="wl-h-m1">{tb.colMeasured}</span>
                      <span className="wl-h-m2">{tb.colError}</span>
                    </div>
                  ) : null}
                  <ul className="panel wl-list">
                    {rows.map((vm) => (
                      <Row
                        key={vm.i}
                        vm={vm}
                        threshold={threshold}
                        request={request}
                        reveal={showReveal}
                        veilOpen={veils.isOpen(vm.i)}
                        onVeil={veils.toggle}
                        onOpen={open}
                        onCopy={copy}
                        hot={hot === vm.i}
                        onHot={setHot}
                        enter={entering ? enterIndex++ : null}
                        flipRef={flip(vm.i)}
                      />
                    ))}
                  </ul>
                  {!wide && first ? chartCard : null}
                </section>
              );
            })}
          </div>
        ) : null}
        {arranged.hidden > 0 ? (
          <p className="wl-hidden">
            {tb.hidden(arranged.hidden)}{" "}
            <button type="button" className="linkbtn" onClick={() => setPrefs({ trustedOnly: false })}>
              {tb.showAll}
            </button>
          </p>
        ) : null}
      </div>
    </section>
  );
}
