/**
 * 单体弹层：一个分子「可信吗、预测什么、算出来是什么、长什么样、毒性终点」。
 *
 * 工作台一直挂在下面（见 Workspace），这里只是 `#/m/<input_index>` 打开的那层
 * `Sheet`：≥768 居中卡片，<768 底部抽屉（半开/全开、下拉关闭、左右滑换分子）。
 * 上一个/下一个沿着工作台当前**看得见**的那份顺序走（`listOrder`，排序和筛选
 * 之后），所以读者在列表里怎么排的，这里就怎么翻。
 *
 * 版面按「先回答要不要信，再给数」排：
 *   可信吗   —— 毒性、结合**两边**各一个量表：最近训练分子的相似度 vs 当前门限；
 *   预测     —— 模型猜的（带 ≈ 和「有误差」），域外的默认遮住，点了才看；
 *   计算值   —— RDKit 算的，精确，不是预测。和上面**视觉上分开**，免得读者把
 *              「分子量 342.4」和「结合 12.3」当成同一种东西；
 *   结构     —— 2D / 3D / 口袋 三个视图共用一块舞台；
 *   12 个终点、结构警示、原子归因表（折叠）。
 *
 * 行里有的数据（分数、相似度、描述符）立刻显示；要等 `/api/molecule` 的只有
 * 结构图、三维构象、警示、归因，它们各自带骨架 / 失败 + 重试，不拖住其余部分。
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  ApiError,
  getMolecule,
  getPoseAvailability,
  getPredictedPose,
  submitPoseJob,
  waitForPoseJob,
  type DockResult,
  type MoleculeDetail,
  type PoseAvailability,
  type PredictedPose,
  type ScreenRow,
} from "../lib/api";
import { MOLECULE } from "../i18n/molecule";
import { endpointName } from "../i18n/common";
import { pick, useLang, useT } from "../lib/i18n";
import { usePrewarmDock } from "../lib/dock";
import { useNavigate } from "../lib/route";
import { rowErrorText } from "../lib/errorText";
import { useStore, type Batch } from "../lib/store";
import { judge, trustOf, veiledOf } from "../lib/trust";
import { rowId } from "./workspace/model";
import { CountUp, Decode, Disclosure } from "../ui/hud";
import { EvidenceLink } from "../ui/EvidenceLink";
import { Icon } from "../ui/Icon";
import {
  Button,
  Empty,
  Hint,
  IconButton,
  Num,
  Progress,
  RangeAxis,
  RangeBar,
  Segmented,
  Sheet,
  Skeleton,
  TrustCells,
  Veil,
  cx,
  CopyButton,
  useVeils,
} from "../ui/bits";
import {
  FlatView,
  MoleculeView,
  PocketView,
  PoseView,
  V3Cover,
  type MolShow,
} from "../ui/Viewer3D";
import { useMedia } from "../ui/viz";

/** 在线对接目前只对 EGFR 开放；后端对别的靶点回 422，前端不替它发这个请求。 */
const DOCKABLE_TARGET = "P00533";

/** 没有可高亮原子时共用的空数组。它是 Viewer3D 里 effect 的依赖：每次渲染新建一个
 *  空数组，会让归因失败的分子在父组件每一拍重渲时重建整个 WebGL 视图。 */
const NO_ATOMS: number[] = [];

const vars = (o: Record<string, string | number>) => o as CSSProperties;

type Mode = "2d" | "3d" | "pocket";

/* ------------------------------------------------------------ 详情 */

type DetailState =
  | { state: "loading" }
  | { state: "ready"; detail: MoleculeDetail }
  | { state: "fail"; reason: string };

/**
 * 详情缓存：J/K 来回翻的时候，看过的分子立刻出图，不重新等后端。按 (SMILES, 门限)
 * 存——详情里的域内判定是按这个门限算的，门限变了就不是同一份。
 */
const detailCache = new Map<string, MoleculeDetail>();
const DETAIL_CACHE_MAX = 24;

/** 取 `/api/molecule`。门限变了、重试了都会重取。 */
function useDetail(smiles: string | null, threshold: number, tries: number): DetailState {
  const lang = useLang();
  const [st, setSt] = useState<DetailState>({ state: "loading" });

  useEffect(() => {
    if (smiles === null) return;
    const key = `${threshold}\u0000${smiles}`;
    const hit = detailCache.get(key);
    if (hit) {
      setSt({ state: "ready", detail: hit });
      return;
    }
    const controller = new AbortController();
    setSt({ state: "loading" });
    getMolecule(smiles, threshold, { signal: controller.signal })
      .then((detail) => {
        detailCache.set(key, detail);
        if (detailCache.size > DETAIL_CACHE_MAX) {
          const oldest = detailCache.keys().next().value;
          if (oldest !== undefined) detailCache.delete(oldest);
        }
        setSt({ state: "ready", detail });
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.kind === "aborted") return;
        setSt({
          state: "fail",
          reason: err instanceof ApiError ? err.advice : pick(MOLECULE, lang).detail.failed,
        });
      });
    return () => controller.abort();
  }, [smiles, threshold, tries]);

  return st;
}

/* ------------------------------------------------------------ 位姿 */

type PoseLookup =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready"; pose: PredictedPose | null }
  | { state: "fail"; reason: string };

/** 查有没有这个分子对这个靶点的归档位姿。`null` 是正常答案。 */
function useArchivedPose(smiles: string | null, targetId: string | null): PoseLookup {
  const lang = useLang();
  const [lookup, setLookup] = useState<PoseLookup>({ state: "idle" });

  useEffect(() => {
    if (!smiles || !targetId) {
      setLookup({ state: "idle" });
      return;
    }
    const controller = new AbortController();
    setLookup({ state: "loading" });
    getPredictedPose(smiles, targetId, { signal: controller.signal })
      .then((pose) => setLookup({ state: "ready", pose }))
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.kind === "aborted") return;
        setLookup({
          state: "fail",
          reason: err instanceof ApiError ? err.advice : pick(MOLECULE, lang).detail.poseFailed,
        });
      });
    return () => controller.abort();
  }, [smiles, targetId]);

  return lookup;
}

type DockState =
  | { phase: "idle" }
  | { phase: "submitting" }
  | { phase: "running"; elapsedMs: number }
  | { phase: "done"; pose: PredictedPose }
  | { phase: "failed"; error: string };

/** `useDocking` 交给界面的全部东西。 */
interface Docking {
  /** 这个靶点支持在线对接（目前只有 EGFR）。 */
  dockable: boolean;
  /** `null` 还在查；`"unknown"` 查失败。 */
  availability: PoseAvailability | "unknown" | null;
  dock: DockState;
  start: () => Promise<void>;
  /** 不再等这个任务（前端停轮询，服务端那边自行跑完）。 */
  cancel: () => void;
}

/**
 * 在线位姿预测（DiffDock）：查可用性、发起、轮询、取消。
 *
 * 换分子或离开弹层时必须停止轮询（而不只是忽略结果）：它在 CPU 上要跑很久，
 * 一个没人看的轮询会一直打服务端；更糟的是结果会落到下一个分子的面板上。
 * `smiles` 为 null 时什么也不查——口袋视图没打开过就不打扰后端。
 */
function useDocking(smiles: string | null, targetId: string | null): Docking {
  const lang = useLang();
  const [availability, setAvailability] = useState<PoseAvailability | "unknown" | null>(null);
  const [dock, setDock] = useState<DockState>({ phase: "idle" });
  const abort = useRef<AbortController | null>(null);

  const dockable = smiles !== null && targetId === DOCKABLE_TARGET;

  useEffect(() => {
    setAvailability(null);
    if (!dockable) return;
    const controller = new AbortController();
    getPoseAvailability({ signal: controller.signal })
      .then(setAvailability)
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.kind === "aborted") return;
        setAvailability("unknown");
      });
    return () => controller.abort();
  }, [dockable]);

  // 换分子、换靶点、离开弹层：停掉在途的任务轮询并清空状态。
  useEffect(() => {
    setDock({ phase: "idle" });
    return () => {
      abort.current?.abort();
      abort.current = null;
    };
  }, [smiles, targetId]);

  const start = useCallback(async () => {
    if (!smiles || !targetId) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setDock({ phase: "submitting" });
    try {
      const { job_id } = await submitPoseJob(smiles, targetId, { signal: controller.signal });
      setDock({ phase: "running", elapsedMs: 0 });
      const job = await waitForPoseJob(
        job_id,
        (elapsedMs) => setDock({ phase: "running", elapsedMs }),
        { signal: controller.signal },
      );
      setDock(
        job.status === "done" && job.pose
          ? { phase: "done", pose: job.pose }
          : { phase: "failed", error: job.error ?? pick(MOLECULE, lang).dock.jobDone },
      );
    } catch (err) {
      if (err instanceof ApiError && err.kind === "aborted") return;
      setDock({
        phase: "failed",
        error: err instanceof ApiError ? err.advice : pick(MOLECULE, lang).dock.jobFail,
      });
    }
  }, [smiles, targetId]);

  const cancel = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    setDock({ phase: "idle" });
  }, []);

  return { dockable, availability, dock, start, cancel };
}

/* ------------------------------------------------------------ 小工具 */

/** 概率写成百分数；没校准的原始分数不是概率，写小数。 */
function fmtProb(v: number | null, calibrated: boolean): string {
  if (v === null) return "—";
  return calibrated ? `${Math.round(v * 100)}%` : v.toFixed(2);
}

/** 字典里用 `**…**` 标出要加粗的片段（保持字典是纯字符串）。 */
function rich(s: string): ReactNode[] {
  return s.split("**").map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : part));
}

const isTyping = (el: EventTarget | null): boolean => {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
};

/* ------------------------------------------------------------ 弹层 */

export function MoleculeSheet({ index }: { index: number }) {
  const { batch, threshold, listOrder, reveal, setReveal, setFocus, toast } = useStore();
  const t = useT(MOLECULE);
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("2d");
  const top = useRef<HTMLDivElement>(null);

  const rows = batch?.result.rows;
  const row = useMemo(() => rows?.find((r) => r.input_index === index) ?? null, [rows, index]);
  const order = useMemo(
    () =>
      listOrder.includes(index) || !batch ? listOrder : batch.result.rows.map((r) => r.input_index),
    [listOrder, batch, index],
  );
  const pos = order.indexOf(index);
  const prev = pos > 0 ? order[pos - 1] : null;
  const next = pos >= 0 && pos < order.length - 1 ? order[pos + 1] : null;

  const close = useCallback(() => navigate({ name: "workspace" }), [navigate]);

  // 不认识的序号（手输了 #/m/999，或批次换了）：直接关，不留一个空壳弹层。
  useEffect(() => {
    if (!row) navigate({ name: "workspace" }, { replace: true });
  }, [row, navigate]);

  const step = useCallback(
    (d: 1 | -1) => {
      const target = d > 0 ? next : prev;
      if (target === null) {
        toast("info", d > 0 ? t.head.last : t.head.first, 1800);
        return;
      }
      setFocus(target);
      // replace：翻十个分子不该在历史里压十层，后退一次就回到列表。
      navigate({ name: "molecule", index: target }, { replace: true });
    },
    [next, prev, toast, setFocus, navigate, t],
  );

  const hasTruth = Boolean(batch?.truth);
  // 键盘：↑/↓ J/K 翻页，R 揭晓。Esc 由 Sheet 自己管。输入框、下拉里的方向键归它们。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      // ↑/↓ 只在焦点在头部、按钮或弹层本身时翻页；在正文里是滚动，不能抢。
      const t = e.target as HTMLElement | null;
      const arrowOk =
        !t ||
        t === document.body ||
        t.classList.contains("sheet") ||
        Boolean(t.closest(".sheet-grab"));
      if (k === "j" || k === "]" || (k === "ArrowDown" && arrowOk)) {
        e.preventDefault();
        step(1);
      } else if (k === "k" || k === "[" || (k === "ArrowUp" && arrowOk)) {
        e.preventDefault();
        step(-1);
      } else if (k === "r" && hasTruth) {
        e.preventDefault();
        setReveal(!reveal);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [step, hasTruth, reveal, setReveal]);

  // 翻到下一个分子：回到顶部。
  useEffect(() => {
    top.current?.closest<HTMLElement>(".sheet-body")?.scrollTo({ top: 0 });
  }, [index]);

  // 翻页方向：往后翻内容从右边滑进来，往前翻从左边。上一次的位置存在 ref 里。
  const lastPos = useRef(pos);
  const dir = pos >= lastPos.current ? "next" : "prev";
  useEffect(() => {
    lastPos.current = pos;
  }, [pos]);

  // 对接预热：只在弹层开着、停在这个分子上满 1.5 秒、而且靶点是 EGFR 时。
  const smiles = row && row.error === null ? row.smiles : null;
  usePrewarmDock(batch?.targetId === DOCKABLE_TARGET && smiles ? smiles : undefined);

  if (!row || !batch) return null;

  const req = batch.result.domain_threshold;
  const n = pos >= 0 ? pos + 1 : null;

  const header = (
    <div className="ms-head">
      <div className="ms-title">
        <h2 style={{ viewTransitionName: `mol-${row.input_index}` }}>
          <Decode key={row.input_index} text={rowId(row.input_index)} ms={360} />
        </h2>
        <span className="ms-rank">
          {row.error !== null
            ? t.head.unparsed
            : n !== null
              ? t.head.rank(n, order.length)
              : t.head.count(order.length)}
        </span>
        <TrustCells row={row} threshold={threshold} request={req} />
      </div>
      <div className="ms-nav">
        <Button
          size="sm"
          icon="arrow-up"
          disabled={prev === null}
          onClick={() => step(-1)}
          title={t.head.prevTitle}
          aria-label={t.head.prev}
        >
          <span className="ms-lbl">{t.head.prev}</span>
        </Button>
        <Button
          size="sm"
          icon="arrow-down"
          disabled={next === null}
          onClick={() => step(1)}
          title={t.head.nextTitle}
          aria-label={t.head.next}
        >
          <span className="ms-lbl">{t.head.next}</span>
        </Button>
        <IconButton icon="close" label={t.head.close} data-autofocus="" onClick={close} />
      </div>
      <div className="codeline ms-smiles">
        <code
          className="scroller"
          tabIndex={0}
          role="region"
          aria-label={t.head.smilesRegion}
          data-noswipe=""
          title={row.smiles}
        >
          {row.smiles}
        </code>
        <CopyButton text={row.smiles} what={t.head.smilesName} label={t.head.copySmiles} />
      </div>
    </div>
  );

  return (
    <Sheet
      open
      onClose={close}
      label={t.head.sheet(rowId(row.input_index))}
      header={header}
      width={1040}
      onSwipe={step}
      returnFocus={() =>
        document.querySelector<HTMLElement>(`[data-open][data-mi="${row.input_index}"]`)
      }
    >
      <div ref={top} className="ms-body">
        <PositionStrip
          order={order}
          rows={batch.result.rows}
          current={row.input_index}
          threshold={threshold}
          request={req}
          onPick={(i) => {
            setFocus(i);
            navigate({ name: "molecule", index: i }, { replace: true });
          }}
        />
        {/* key：换分子就整块重来，上一个分子点开过的域外分数、对接状态都不带过来。 */}
        <div className="ms-slide" key={row.input_index} data-dir={dir}>
          <Body
            row={row}
            batch={batch}
            threshold={threshold}
            reveal={reveal}
            mode={mode}
            setMode={setMode}
            onClose={close}
          />
        </div>
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------ 位置条 */

/**
 * 「这一个在这批里」：当前列表（排序、筛选之后）里每个分子一个点，按列表顺序排开，
 * 实心 = 两边可信，虚线空心 = 不可信，danger 空心 = 没认出；当前这个被锁定环套住。
 * 点任意一个点直接跳过去。它回答「我在哪、旁边还有多少可看」，比「第 4 名」更直观。
 */
function PositionStrip({
  order,
  rows,
  current,
  threshold,
  request,
  onPick,
}: {
  order: number[];
  rows: ScreenRow[];
  current: number;
  threshold: number;
  request: number;
  onPick: (index: number) => void;
}) {
  const byIndex = useMemo(() => new Map(rows.map((r) => [r.input_index, r])), [rows]);
  const t = useT(MOLECULE);
  const scroller = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  const cur = order.indexOf(current);

  // 两端渐隐只在那一侧还有内容时出现：告诉人这一行能横滑，又不在放得下时凭空虚掉点。
  const syncFade = useCallback(() => {
    const box = scroller.current;
    if (!box) return;
    const max = box.scrollWidth - box.clientWidth;
    box.dataset.fadeStart = String(box.scrollLeft > 1);
    box.dataset.fadeEnd = String(max > 1 && box.scrollLeft < max - 1);
  }, []);

  // 当前那个滚到中间。第一次直接到位，之后翻页才平滑滑过去（减少动效时也直接到位）。
  useEffect(() => {
    const box = scroller.current;
    const el = box?.querySelector<HTMLElement>('[data-cur="true"]');
    if (!box || !el) return;
    const left = el.offsetLeft - box.clientWidth / 2 + el.offsetWidth / 2;
    const calm = !placed.current || matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ left, behavior: calm ? "instant" : "smooth" });
    placed.current = true;
    syncFade();
  }, [current, order.length, syncFade]);

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const ro = new ResizeObserver(syncFade);
    ro.observe(box);
    return () => ro.disconnect();
  }, [syncFade]);

  if (order.length < 2) return null;

  // 方向键只挪焦点（不跳分子）；回车 / 空格才是选中。只有当前那个在 Tab 序里，
  // 不然 53 个点要按 53 次 Tab 才能出这一条。
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const dots = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>(".ms-pos-dot"));
    const at = dots.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const to =
      e.key === "ArrowRight"
        ? at + 1
        : e.key === "ArrowLeft"
          ? at - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? dots.length - 1
              : null;
    if (to === null) return;
    e.preventDefault();
    e.stopPropagation();
    dots[Math.min(dots.length - 1, Math.max(0, to))]?.focus();
  };

  return (
    <div className="hud ms-pos" role="group" aria-label={t.strip.group(order.length)}>
      <span className="ms-pos-tag mono" aria-hidden="true">
        {String(cur + 1).padStart(2, "0")}/{String(order.length).padStart(2, "0")}
      </span>
      <div
        className="ms-pos-dots"
        ref={scroller}
        data-noswipe=""
        onScroll={syncFade}
        onKeyDown={onKeyDown}
      >
        {order.map((i, k) => {
          const r = byIndex.get(i);
          const tr = r ? trustOf(r, threshold, request) : null;
          const kind = !r || tr?.failed ? "err" : tr?.both ? "ok" : "bad";
          return (
            <button
              key={i}
              type="button"
              className="ms-pos-dot"
              data-k={kind}
              data-cur={i === current}
              style={vars({ "--i": k })}
              tabIndex={i === current ? 0 : -1}
              aria-label={t.strip.dot(rowId(i), k + 1)}
              aria-current={i === current ? "true" : undefined}
              onClick={() => onPick(i)}
            />
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ 正文 */

function Body({
  row,
  batch,
  threshold,
  reveal,
  mode,
  setMode,
  onClose,
}: {
  row: ScreenRow;
  batch: Batch;
  threshold: number;
  reveal: boolean;
  mode: Mode;
  setMode: (m: Mode) => void;
  onClose: () => void;
}) {
  const req = batch.result.domain_threshold;
  const t = useT(MOLECULE);
  const lang = useLang();
  const failed = row.error !== null;
  const [tries, setTries] = useState(0);
  const detail = useDetail(failed ? null : row.smiles, threshold, tries);
  // 窄于 880 只有一栏：按左栏、右栏的顺序排，结构图要翻过计算值、警示、归因三张卡才看得到。
  // 改的是 DOM 顺序而不是 CSS order，读屏与 Tab 的顺序才和看到的一致（工作台挪图表同理）。
  const twoCols = useMedia("(min-width: 880px)");

  if (failed) {
    return (
      <div title={row.error ?? undefined}>
        <Empty
          icon="error"
          kind="error"
          title={t.failed.title}
          body={t.failed.body(rowErrorText(row.error ?? "", lang))}
          action={<Button onClick={onClose}>{t.failed.back}</Button>}
        />
      </div>
    );
  }

  const struct = (
    <StructSection
      row={row}
      targetId={batch.targetId}
      detail={detail}
      mode={mode}
      setMode={setMode}
      retry={() => setTries((n) => n + 1)}
    />
  );
  const trust = (
    <>
      <TrustSection row={row} threshold={threshold} req={req} detail={detail} />
      <PredSection row={row} batch={batch} threshold={threshold} reveal={reveal} />
    </>
  );
  const eps = <EndpointSection row={row} batch={batch} threshold={threshold} />;
  const more = (
    <>
      <CalcSection row={row} />
      <AlertsSection detail={detail} retry={() => setTries((n) => n + 1)} />
      {detail.state === "ready" ? <AttributionSection detail={detail.detail} /> : null}
    </>
  );

  if (!twoCols) {
    return (
      <div className="ms-cols">
        <div className="ms-col">
          {trust}
          {struct}
          {eps}
          {more}
        </div>
      </div>
    );
  }

  return (
    <div className="ms-cols">
      <div className="ms-col">
        {trust}
        {more}
      </div>
      <div className="ms-col">
        {struct}
        {eps}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ 可信吗 */

function TrustSection({
  row,
  threshold,
  req,
  detail,
}: {
  row: ScreenRow;
  threshold: number;
  req: number;
  detail: DetailState;
}) {
  const t = useT(MOLECULE);
  const tr = trustOf(row, threshold, req);
  const verdict = tr.both
    ? tr.affinity === null
      ? t.trust.toxOnly
      : t.trust.both
    : !tr.toxicity && tr.affinity === false
      ? t.trust.outBoth
      : !tr.toxicity
        ? t.trust.outTox
        : t.trust.outAff;

  return (
    <section className="hud ms-sec" aria-labelledby="ms-h-trust">
      <div className="ms-sh">
        <h3 id="ms-h-trust">{t.trust.title}</h3>
        <span className="ms-sub">{t.trust.sub}</span>
      </div>
      <p className="ms-verdict" data-bad={!tr.both}>
        {verdict}
      </p>
      <Gauge
        row={row}
        side="toxicity"
        threshold={threshold}
        req={req}
        extra={
          detail.state === "ready" ? (
            <p className="ms-cap">
              {t.trust.reference(
                detail.detail.nearest_training_neighbour.reference_size,
                detail.detail.nearest_training_neighbour.reference_split,
              )}
              <Hint label={t.trust.referenceHintLabel} text={t.trust.referenceHint} />
            </p>
          ) : detail.state === "loading" ? (
            <div className="sk ms-sk-line" aria-hidden="true" />
          ) : null
        }
      />
      {row.applicability_affinity !== null ? (
        <Gauge row={row} side="affinity" threshold={threshold} req={req} />
      ) : (
        <p className="ms-cap">{t.trust.noTarget}</p>
      )}
      <p className="ms-cap ms-why">
        {t.trust.threshold(threshold.toFixed(2))}{" "}
        <EvidenceLink to="abstention">{t.trust.why}</EvidenceLink>
      </p>
    </section>
  );
}

/** 一侧的量表：最近训练分子的相似度，对着当前门限那根竖线。 */
function Gauge({
  row,
  side,
  threshold,
  req,
  extra,
}: {
  row: ScreenRow;
  side: "toxicity" | "affinity";
  threshold: number;
  req: number;
  extra?: React.ReactNode;
}) {
  const t = useT(MOLECULE);
  const a = side === "toxicity" ? row.applicability_toxicity : row.applicability_affinity;
  if (a === null) return null;
  const ok = judge(a, threshold, req) === true;
  const sim = a.nn_tanimoto;
  const name = side === "toxicity" ? t.gauge.tox : t.gauge.aff;
  const spoken =
    sim === null
      ? `${name}: ${t.gauge.noSim}`
      : `${name} ${sim.toFixed(2)} ${ok ? "≥" : "<"} ${threshold.toFixed(2)}`;
  return (
    <div className="ms-gauge" data-ok={ok}>
      <div className="ms-gl" aria-hidden="true">
        <span className={cx("tc", ok ? "ok" : "bad")}>
          {side === "toxicity" ? t.gauge.toxCell : t.gauge.affCell}
        </span>
        <span>{name}</span>
        <b>
          <Num value={sim} />
        </b>
        {sim !== null ? (
          <span className="ms-rel">
            {ok ? "≥" : "<"} {threshold.toFixed(2)}
          </span>
        ) : null}
      </div>
      <span className="vh">{spoken}</span>
      <div className="ms-gt" aria-hidden="true">
        <i className="ms-gf" style={vars({ "--v": Math.min(1, Math.max(0, sim ?? 0)) })} />
        <i className="ms-gk" style={{ left: `${threshold * 100}%` }}>
          <span>{threshold.toFixed(2)}</span>
        </i>
      </div>
      <p className="ms-gadv">{ok ? t.gauge.within : sim === null ? t.gauge.noSim : t.gauge.far}</p>
      {extra}
    </div>
  );
}

/* ------------------------------------------------------------ 预测 / 计算值 */

function PredSection({
  row,
  batch,
  threshold,
  reveal,
}: {
  row: ScreenRow;
  batch: Batch;
  threshold: number;
  reveal: boolean;
}) {
  const req = batch.result.domain_threshold;
  const t = useT(MOLECULE);
  const lang = useLang();
  const tr = trustOf(row, threshold, req);
  const veil = veiledOf(row, threshold, req);
  const veils = useVeils<"aff" | "tox">();
  const calibrated = batch.result.toxicity_primary === "calibrated";

  const endpoints = batch.result.endpoints;
  // 风险最高的那个终点：风险数字旁边要说清是哪一个。
  let topEp: string | null = null;
  let topV = -1;
  for (const e of endpoints) {
    const v = row.toxicity_calibrated[e] ?? row.toxicity_raw[e] ?? null;
    if (v !== null && v > topV) {
      topV = v;
      topEp = e;
    }
  }

  const affOpen = veils.isOpen("aff");
  const toxOpen = veils.isOpen("tox");
  const hasAff = row.applicability_affinity !== null && row.affinity_kiba_score !== null;
  const measured = batch.truth ? batch.truth.bySmiles[row.smiles] : undefined;
  const showMeasured = reveal && Boolean(batch.truth) && hasAff && !(veil.affinity && !affOpen);

  return (
    <section className="hud ms-sec ms-pred" aria-labelledby="ms-h-pred">
      <div className="ms-sh">
        <h3 id="ms-h-pred">{t.pred.title}</h3>
        <span className="ms-unc" title={t.pred.uncTitle}>
          {t.pred.unc}
        </span>
      </div>

      <div className="ms-pr">
        <span className="ms-k">{t.pred.bindK}</span>
        {!hasAff ? (
          <p className="ms-cap">{t.pred.noBind}</p>
        ) : veil.affinity && !affOpen ? (
          <Veil
            big
            open={false}
            onToggle={() => veils.toggle("aff")}
            label={t.pred.bindLabel}
            closed={
              <>
                <span>{t.pred.noCoverage}</span>
                <small>{t.pred.bindVeil}</small>
              </>
            }
          >
            {null}
          </Veil>
        ) : (
          <>
            <span className={cx("ms-v", !tr.affinity && "warn")}>
              ≈ <Num value={row.affinity_kiba_score} />
            </span>
            <div className="on-soft">
              <RangeBar
                value={row.affinity_kiba_score}
                state={tr.affinity ? "ok" : "out"}
                measured={showMeasured ? measured : undefined}
              />
              <RangeAxis />
            </div>
            {veil.affinity ? (
              <button type="button" className="ms-fold" onClick={() => veils.toggle("aff")}>
                {t.pred.fold}
              </button>
            ) : null}
          </>
        )}
      </div>

      <div className="ms-pr">
        <span className="ms-k">{t.pred.riskK}</span>
        {veil.toxicity && !toxOpen ? (
          <Veil
            big
            open={false}
            onToggle={() => veils.toggle("tox")}
            label={t.pred.riskLabel}
            closed={
              <>
                <span>{t.pred.noCoverage}</span>
                <small>{t.pred.toxVeil}</small>
              </>
            }
          >
            {null}
          </Veil>
        ) : (
          <>
            <span className={cx("ms-v", !tr.toxicity && "warn")}>
              ≈{" "}
              {calibrated && row.toxicity_risk_max !== null ? (
                <CountUp value={row.toxicity_risk_max * 100} suffix="%" />
              ) : (
                fmtProb(row.toxicity_risk_max, calibrated)
              )}
            </span>
            {topEp ? (
              <span className="ms-s">
                {endpointName(topEp, lang)} · {topEp}
              </span>
            ) : null}
            {veil.toxicity ? (
              <button type="button" className="ms-fold" onClick={() => veils.toggle("tox")}>
                {t.pred.fold}
              </button>
            ) : null}
          </>
        )}
      </div>

      {showMeasured ? (
        <p className="ms-meas">
          {measured !== undefined && row.affinity_kiba_score !== null ? (
            <>
              {t.pred.measured} <Num value={measured} /> · {t.pred.error}{" "}
              {row.affinity_kiba_score - measured >= 0 ? "+" : "−"}
              <Num value={Math.abs(row.affinity_kiba_score - measured)} />
              <span className="ms-cap ms-inl">
                {" "}
                {t.pred.notFitted(batch.truth?.split ?? "", batch.truth?.seed ?? 0)}
              </span>
            </>
          ) : (
            t.pred.noMeasured
          )}
        </p>
      ) : null}
    </section>
  );
}

function CalcSection({ row }: { row: ScreenRow }) {
  const t = useT(MOLECULE);
  const d = row.descriptors;
  const items: { k: string; v: number | null; digits: number; hint?: string }[] = [
    { k: t.calc.mw, v: d.mol_weight, digits: 1 },
    { k: t.calc.clogp, v: d.clogp, digits: 2, hint: t.calc.clogpHint },
    { k: t.calc.tpsa, v: d.tpsa, digits: 1, hint: t.calc.tpsaHint },
    { k: t.calc.qed, v: d.qed, digits: 2, hint: t.calc.qedHint },
    { k: t.calc.heavy, v: d.heavy_atoms, digits: 0 },
    { k: t.calc.rings, v: d.ring_count, digits: 0 },
    { k: t.calc.rot, v: d.rotatable_bonds, digits: 0 },
    { k: t.calc.fsp3, v: d.fraction_csp3, digits: 2, hint: t.calc.fsp3Hint },
  ];
  return (
    <section className="hud ms-sec ms-calc" aria-labelledby="ms-h-calc">
      <div className="ms-sh">
        <h3 id="ms-h-calc">{t.calc.title}</h3>
        <span className="ms-sub">{t.calc.sub}</span>
      </div>
      <dl className="ms-calcs">
        {items.map((it) => (
          <div key={it.k} title={it.hint}>
            <dt>{it.k}</dt>
            <dd>
              <Num value={it.v} digits={it.digits} />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/* ------------------------------------------------------------ 结构舞台 */

function StructSection({
  row,
  targetId,
  detail,
  mode,
  setMode,
  retry,
}: {
  row: ScreenRow;
  targetId: string | null;
  detail: DetailState;
  mode: Mode;
  setMode: (m: Mode) => void;
  retry: () => void;
}) {
  const t = useT(MOLECULE);
  const [molMode, setMolMode] = useState<MolShow>({ skin: "ball", attribution: true });
  /** Vina 在已知口袋里对接出的姿势，由 PocketView 回报，图注据此改口径。 */
  const [vinaPose, setVinaPose] = useState<DockResult | null>(null);
  const [vinaRunning, setVinaRunning] = useState(false);

  const egfr = targetId === DOCKABLE_TARGET;
  // 口袋没打开过就不查归档位姿、不问对接服务：不打扰后端。打开过一次就一直记着，
  // 切回 2D 不该把已经取到的位姿扔掉。渲染期间按条件 setState 是 React 认可的
  // 「由上一次输入推导状态」写法，比在渲染里写 ref 可靠（ref 变了不会触发重渲染）。
  const [pocketSeen, setPocketSeen] = useState(mode === "pocket");
  if (mode === "pocket" && !pocketSeen) setPocketSeen(true);
  const pocketSmiles = egfr && pocketSeen ? row.smiles : null;
  const archived = useArchivedPose(pocketSmiles, targetId);
  const diffdock = useDocking(pocketSmiles, targetId);

  const ready = detail.state === "ready" ? detail.detail : null;
  const attribution = ready?.attribution ?? null;
  const attributed =
    attribution !== null && "max_per_atom" in attribution ? attribution : null;
  const weights = attributed ? attributed.max_per_atom : null;
  const highlighted = attributed ? attributed.highlighted_atoms : NO_ATOMS;

  // 第三个视图显示什么：DiffDock 在线位姿 > 归档位姿 > 参考共晶（Vina 的结果在 PocketView 里画）。
  const pose =
    diffdock.dock.phase === "done"
      ? diffdock.dock.pose
      : archived.state === "ready"
        ? archived.pose
        : null;

  const cover = (what: string) =>
    detail.state === "fail" ? (
      <V3Cover
        state="fail"
        title={t.struct.coverFail(what)}
        reason={detail.reason}
        loading=""
        onRetry={retry}
      />
    ) : (
      <V3Cover state="loading" title="" reason={null} loading={t.struct.coverLoading(what)} />
    );

  return (
    <section className="hud ms-sec" aria-labelledby="ms-h-struct">
      <div className="ms-sh">
        <h3 id="ms-h-struct">{t.struct.title}</h3>
        <Segmented<Mode>
          label={t.struct.viewLabel}
          value={mode}
          onChange={setMode}
          options={[
            { value: "2d", label: "2D" },
            { value: "3d", label: "3D" },
            { value: "pocket", label: t.struct.pocket },
          ]}
        />
      </div>

      <div className="ms-stage" data-mode={mode} key={mode}>
        {mode === "2d" ? (
          ready ? (
            <FlatView svg={ready.svg} />
          ) : (
            cover(t.struct.whatFlat)
          )
        ) : mode === "3d" ? (
          ready ? (
            <MoleculeView
              weights={weights}
              highlighted={highlighted}
              nAtoms={ready.n_atoms}
              molblock={ready.molblock}
              onMode={setMolMode}
            />
          ) : (
            cover(t.struct.whatConf)
          )
        ) : !targetId ? (
          <V3Cover
            state="none"
            title={t.struct.noTargetTitle}
            reason={t.struct.noTargetReason}
            loading=""
          />
        ) : !egfr ? (
          <V3Cover
            state="none"
            title={t.struct.noStructTitle}
            reason={t.struct.noStructReason}
            loading=""
          />
        ) : pose ? (
          <PoseView key={`${pose.source}:${pose.pdb_id}:${pose.ligand}`} pose={pose} />
        ) : (
          <PocketView smiles={row.smiles} onPose={setVinaPose} onDocking={setVinaRunning} />
        )}
      </div>

      <p className="ms-cap ms-stcap">
        {mode === "2d" ? (
          <FlatCaption attribution={attribution} attributed={attributed !== null} highlighted={highlighted} />
        ) : mode === "3d" ? (
          <MolCaption
            show={molMode}
            hasModel={Boolean(ready?.molblock)}
            attributable={weights !== null}
            highlighted={highlighted}
            nAtoms={ready?.n_atoms ?? null}
          />
        ) : egfr ? (
          <PocketCaption
            pose={pose}
            vinaPose={vinaPose}
            vinaRunning={vinaRunning}
            archived={archived}
          />
        ) : null}
      </p>

      {mode === "pocket" && egfr ? (
        <div className="ms-dockc">
          <DockControls docking={diffdock} />
          {pose ? <PosePanel pose={pose} /> : null}
        </div>
      ) : null}
    </section>
  );
}

function FlatCaption({
  attribution,
  attributed,
  highlighted,
}: {
  attribution: MoleculeDetail["attribution"] | null;
  attributed: boolean;
  highlighted: number[];
}) {
  const t = useT(MOLECULE);
  if (attribution === null) return <>{t.struct.flatPlain}</>;
  if (!attributed) {
    return <>{t.struct.flatAttrFail("error" in attribution ? attribution.error : "")}</>;
  }
  return highlighted.length > 0 ? (
    <>{t.struct.flatHighlight(highlighted.join(", "))}</>
  ) : (
    <>{t.struct.flatNone}</>
  );
}

function MolCaption({
  show,
  hasModel,
  attributable,
  highlighted,
  nAtoms,
}: {
  show: MolShow;
  hasModel: boolean;
  attributable: boolean;
  highlighted: number[];
  nAtoms: number | null;
}) {
  const t = useT(MOLECULE);
  const head = nAtoms !== null ? t.struct.atoms(nAtoms) : "";
  if (!hasModel) return <>{head}{t.struct.noShape}</>;
  if (show.skin === "space") return <>{head}{t.struct.space}</>;
  if (show.skin === "stick") return <>{head}{t.struct.stick}</>;
  if (show.attribution && attributable) {
    return (
      <>
        {head}
        {t.struct.attribution}
        {highlighted.length > 0 ? t.struct.attributionMarked : ""}
        {t.struct.colorsElement}
      </>
    );
  }
  return (
    <>
      {head}
      {attributable ? t.struct.plainOff : t.struct.plainNone}
      {t.struct.plainTail}
    </>
  );
}

function PocketCaption({
  pose,
  vinaPose,
  vinaRunning,
  archived,
}: {
  pose: PredictedPose | null;
  vinaPose: DockResult | null;
  vinaRunning: boolean;
  archived: PoseLookup;
}) {
  const t = useT(MOLECULE);
  if (pose) {
    return (
      <>
        {rich(t.pocketCap.pose(pose.method, pose.source, pose.pdb_id))}
        {rich(t.pocketCap.contacts)}
        {rich(t.pocketCap.contactsPose)}
      </>
    );
  }
  if (vinaPose) {
    return (
      <>
        {rich(t.pocketCap.vina(vinaPose.vina_score.toFixed(2)))}
        {rich(t.pocketCap.contacts)}
        {rich(t.pocketCap.contactsPose)}
      </>
    );
  }
  return (
    <>
      {vinaRunning ? t.pocketCap.running : ""}
      {rich(t.pocketCap.crystal)}
      {rich(t.pocketCap.contacts)}
      {archived.state === "loading" ? t.pocketCap.lookup : ""}
      {archived.state === "fail" ? t.pocketCap.lookupFail(archived.reason) : ""}
    </>
  );
}

/**
 * 在线位姿预测（DiffDock）的控件，放在口袋视图下面。
 *
 * 三种状态各说各的话：没配置（按钮禁用并说明为什么）、跑着（进度加预期时长，
 * CPU 上很慢，没有预期管理用户会以为卡死，并且能取消）、失败（原样显示后端的话）。
 */
function DockControls({ docking }: { docking: Docking }) {
  const t = useT(MOLECULE);
  const { availability, dock, start, cancel } = docking;
  if (availability === null) {
    return <p className="ms-cap">{t.dock.checking}</p>;
  }
  if (availability === "unknown") {
    return <p className="ms-cap">{t.dock.unknown}</p>;
  }

  const typical = availability.typical_seconds;
  const busy = dock.phase === "submitting" || dock.phase === "running";
  const elapsed = dock.phase === "running" ? Math.round(dock.elapsedMs / 1000) : 0;
  return (
    <div className="ms-dock">
      <div className="ms-dock-row">
        <Button
          size="sm"
          icon="molecule"
          disabled={!availability.enabled || busy}
          onClick={() => void start()}
          aria-describedby="ms-dock-note"
        >
          {t.dock.button}
        </Button>
        {busy ? (
          <Button size="sm" variant="ghost" onClick={cancel}>
            {t.dock.cancel}
          </Button>
        ) : null}
      </div>
      <p id="ms-dock-note" className="ms-cap" title={availability.enabled ? undefined : availability.note}>
        {availability.enabled ? t.dock.note(typical) : t.dock.disabled}
      </p>
      {/* 只有阶段变化才进读屏的播报区；已用秒数每 1.5 秒变一次，放进去会一直念。 */}
      <span className="vh" role="status" aria-live="polite">
        {dock.phase === "submitting"
          ? t.dock.submitting
          : dock.phase === "running"
            ? t.dock.running
            : dock.phase === "done"
              ? t.dock.done
              : dock.phase === "failed"
                ? t.dock.failed
                : ""}
      </span>
      {busy ? (
        <div className="ms-dock-run scan" data-scan="loop">
          <Progress value={null} label={t.dock.progressLabel} />
          <p className="ms-cap">
            {dock.phase === "submitting"
              ? t.dock.submittingShort
              : `${t.dock.elapsed(elapsed, typical !== null && elapsed > typical * 1.5)}${t.dock.stops}`}
          </p>
        </div>
      ) : null}
      {dock.phase === "failed" ? (
        <p className="ms-err" role="alert">
          <Icon name="error" />
          {t.dock.error(dock.error)}
        </p>
      ) : null}
    </div>
  );
}

/** 预测位姿的数字。每一个都带上它是什么，不让读者把置信度当成结合概率。 */
function PosePanel({ pose }: { pose: PredictedPose }) {
  const t = useT(MOLECULE);
  const facts: { k: string; v: React.ReactNode }[] = [
    { k: t.pose.method, v: t.pose.methodValue(pose.method, pose.rank) },
    {
      k: t.pose.source,
      v: { job: t.pose.sourceJob, archive: t.pose.sourceArchive, prebuilt: t.pose.sourcePrebuilt }[pose.source],
    },
    { k: t.pose.receptor, v: t.pose.receptorValue(pose.pdb_id) },
    { k: t.pose.confidence, v: <Num value={pose.confidence} /> },
    {
      k: t.pose.rmsd,
      v:
        pose.rmsd_angstrom === null ? (
          t.pose.rmsdNone
        ) : (
          <>
            <Num value={pose.rmsd_angstrom} suffix=" Å" /> {t.pose.rmsdVs}
          </>
        ),
    },
    {
      k: t.pose.pb,
      v: t.pose.pbValue(
        pose.posebusters_checks_passed,
        pose.posebusters_checks_total,
        pose.posebusters_valid,
      ),
    },
  ];
  return (
    <div className="ms-pose">
      <h4>
        {t.pose.title}
        <Hint label={t.pose.hintLabel} text={t.pose.hint} />
      </h4>
      <dl className="ms-facts">
        {facts.map((f) => (
          <div key={f.k}>
            <dt>{f.k}</dt>
            <dd>{f.v}</dd>
          </div>
        ))}
      </dl>
      <p className="ms-cap">{t.pose.search(pose.search)}</p>
    </div>
  );
}

/* ------------------------------------------------------------ 12 个终点 */

function EndpointSection({
  row,
  batch,
  threshold,
}: {
  row: ScreenRow;
  batch: Batch;
  threshold: number;
}) {
  const req = batch.result.domain_threshold;
  const t = useT(MOLECULE);
  const lang = useLang();
  const veil = veiledOf(row, threshold, req);
  const veils = useVeils<"tox">();
  const open = veils.isOpen("tox");
  const hidden = veil.toxicity && !open;
  const calibrated = batch.result.toxicity_primary === "calibrated";

  const items = useMemo(
    () =>
      batch.result.endpoints
        .map((e) => ({ id: e, v: row.toxicity_calibrated[e] ?? row.toxicity_raw[e] ?? null }))
        .filter((x): x is { id: string; v: number } => x.v !== null)
        .sort((a, b) => b.v - a.v),
    [batch.result.endpoints, row],
  );

  return (
    <section className="hud ms-sec" aria-labelledby="ms-h-eps">
      <div className="ms-sh">
        <h3 id="ms-h-eps">{t.eps.title}</h3>
        <span className="ms-sub">
          {calibrated ? t.eps.calibrated : t.eps.raw}
          <Hint label={t.eps.hintLabel} align="end" text={t.eps.hint} />
        </span>
      </div>
      {!calibrated ? (
        <p className="ms-note">
          <Icon name="info" />
          {t.eps.rawNote}
        </p>
      ) : null}
      <div className="ms-epwrap" data-hidden={hidden}>
        <ul className="ms-eps" data-bad={veil.toxicity} aria-hidden={hidden}>
          {items.map((it, i) => (
            <li key={it.id} data-top={i === 0} style={vars({ "--i": i })}>
              <span className="ms-en">
                {endpointName(it.id, lang)}
                <small>{it.id}</small>
              </span>
              <span className="ms-eb">
                <i style={vars({ "--v": Math.min(1, Math.max(0, it.v)) })} />
              </span>
              <span className="ms-ev">
                {calibrated ? <CountUp value={it.v * 100} suffix="%" /> : fmtProb(it.v, false)}
              </span>
            </li>
          ))}
        </ul>
        {hidden ? (
          <Veil
            big
            className="ms-epveil"
            open={false}
            onToggle={() => veils.toggle("tox")}
            label={t.eps.veilLabel}
            closed={
              <>
                <span>{t.eps.veilTitle}</span>
                <small>{t.eps.veilSub}</small>
              </>
            }
          >
            {null}
          </Veil>
        ) : null}
      </div>
      {veil.toxicity && open ? (
        <button type="button" className="ms-fold" onClick={() => veils.toggle("tox")}>
          {t.eps.fold}
        </button>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------ 警示与归因 */

function AlertsSection({ detail, retry }: { detail: DetailState; retry: () => void }) {
  const t = useT(MOLECULE);
  const alerts = detail.state === "ready" ? Object.entries(detail.detail.structural_alerts) : [];
  return (
    <section className="hud ms-sec" aria-labelledby="ms-h-alerts">
      <div className="ms-sh">
        <h3 id="ms-h-alerts">{t.alerts.title}</h3>
        {detail.state === "ready" ? <span className="ms-sub">{t.alerts.n(alerts.length)}</span> : null}
      </div>
      {detail.state === "loading" ? (
        <Skeleton lines={2} />
      ) : detail.state === "fail" ? (
        <p className="ms-cap">
          {t.alerts.failed(detail.reason)}{" "}
          <button type="button" className="linkbtn" onClick={retry}>
            {t.alerts.retry}
          </button>
        </p>
      ) : alerts.length > 0 ? (
        <ul className="ms-alerts">
          {alerts.map(([name, atoms]) => (
            <li key={name} className="tag" title={t.alerts.atoms(atoms.join(", "))}>
              {name} · {t.alerts.hits(atoms.length)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="ms-cap">{t.alerts.none}</p>
      )}
    </section>
  );
}

/** 原子归因表，默认折叠：它是线索，不是结论。 */
function AttributionSection({ detail }: { detail: MoleculeDetail }) {
  const t = useT(MOLECULE);
  const lang = useLang();
  const a = detail.attribution;
  if (!("max_per_atom" in a)) {
    return (
      <section className="hud ms-sec">
        <div className="ms-sh">
          <h3>{t.attr.title}</h3>
        </div>
        <p className="ms-cap">{t.attr.failed(a.error)}</p>
      </section>
    );
  }

  // 警示结构覆盖到的原子单独标一列：归因说「哪个原子重要」，警示说「哪个子结构有
  // 已知毒性」，两者重合才值得多看一眼。
  const alertAtoms = new Set(Object.values(detail.structural_alerts).flat());
  const maxValue = Math.max(...a.highlighted_atoms.map((i) => a.max_per_atom[i] ?? 0), 1e-9);

  return (
    <section className="hud ms-sec ms-attr">
      <Disclosure
        summary={
          <>
            <h3>{t.attr.tableTitle}</h3>
            <span className="ms-sub">{t.attr.atoms(a.highlighted_atoms.length)}</span>
          </>
        }
        label={t.attr.tableTitle}
      >
        <p className="ms-cap">{t.attr.note(a.method)}</p>
        {a.highlighted_atoms.length === 0 ? (
          <p className="ms-cap">{t.attr.none}</p>
        ) : (
          <div
            className="ms-tablewrap scroller"
            tabIndex={0}
            role="region"
            aria-label={t.attr.region}
            data-noswipe=""
          >
            <table className="ms-table">
              <caption className="vh">{t.attr.caption}</caption>
              <thead>
                <tr>
                  <th scope="col">{t.attr.atom}</th>
                  <th scope="col">{t.attr.drop}</th>
                  <th scope="col">{t.attr.endpoint}</th>
                  <th scope="col">{t.attr.alert}</th>
                </tr>
              </thead>
              <tbody>
                {a.highlighted_atoms.map((atom) => {
                  const value = a.max_per_atom[atom] ?? 0;
                  const perEp = a.per_atom[atom] ?? [];
                  // 这个原子对哪个终点的影响最大。行里全是 0 时没有「最大」可言。
                  let best = -1;
                  perEp.forEach((v, j) => {
                    if (best < 0 || v > perEp[best]) best = j;
                  });
                  const ep = best >= 0 ? a.endpoints[best] : undefined;
                  return (
                    <tr key={atom}>
                      <th scope="row">{atom}</th>
                      <td>
                        <span className="num">{value.toFixed(4)}</span>
                        <span
                          className="ms-attbar"
                          style={vars({ "--v": Math.abs(value) / maxValue })}
                          aria-hidden="true"
                        />
                      </td>
                      <td title={ep}>{ep ? endpointName(ep, lang) : "—"}</td>
                      <td>{alertAtoms.has(atom) ? t.attr.yes : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Disclosure>
    </section>
  );
}
