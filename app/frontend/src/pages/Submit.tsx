/**
 * 投入页：挑一个蛋白，按一下。
 *
 * **全页只有一个决定（挑哪个蛋白）和一个动作（抽一批来跑）。**
 * 依据 `docs/frontend/UX_FLOW.md` §4 与设计稿
 * `docs/frontend/mockup/directions/orbit.js` 的 submit 页：空环当底，圆心是标题
 * 加一个按钮，蛋白是环边上的站点。最短路径 = 1 步。
 *
 * 这一版之前的样子，和上面两份文件都不一样：左右两块面板、一个搜索框、一个
 * 大 SMILES 输入框、一个「放一批示例」、一个门限滑杆、外加一个一开始就是灰
 * 的「给 0 个分子打分」。那是把流程摊开给开发者看，不是给第一次打开的人看。
 *
 * **手动贴 SMILES 的入口整个去掉了**，这不是这次新做的决定 ——
 * `UX_FLOW.md` §4 的改版注记写着 2026-11-28 就判过：对外行那是个荒谬的门槛，
 * 分子改由后端从留出折里抽。界面当时没跟上，现在跟上了。
 *
 * 一起去掉的：
 *   - 前端那套 SMILES 粗检（`checkLine`）。抽样器给的分子全部出自已标准化的
 *     数据集，必然能解析；它唯一的用处是替人工输入挡住错字，而人工输入没了。
 *     后端仍然逐行校验，解析失败那条路有后端单元测试盯着。
 *   - 「放一批示例」那组写死的十二个分子。它存在的理由是"让四种可信状态都出
 *     现"，而抽一批本来就带着 3 个故意掺的域外分子，同样能出现。
 *   - 门限滑杆。它挪到了「怎么读」页 —— 那是个高级旋钮，不该挡在第一步上。
 */

import { useCallback, useMemo, useRef, useState } from "react";
import {
  ApiError,
  getGeneratedCandidates,
  getSample,
  getStructures,
  submitScreen,
  waitForJob,
  type GeneratedCandidates,
  type Job,
  type SampleResponse,
  type TargetInfo,
} from "../lib/api";
import { peekDock, startDock, watchFailure } from "../lib/dock";
import { useStore, type Batch } from "../lib/store";
import type { Catalogue } from "../lib/catalogue";
import { defaultFocus, tallyTrust } from "../lib/trust";
import { Hint } from "../ui/bits";
import { Ring } from "../ui/Ring";

/**
 * 一批抽多少个。
 *
 * 后端还会在这个数之外加上固定的几个对照分子，所以实际跑的行数比它多 ——
 * 按钮上写的是"抽 50 个"，提示窗里报的是真实到手的总数。
 */
const DRAW_SIZE = 50;

/** 环边上最多摆几个站点。再多就不是选项而是一面墙。 */
const STATIONS = 11;

/**
 * 一次点击要经过的三步。标题跟着走 —— 三步里只有中间那步叫"打分"，拿一句
 * 「正在打分」盖住 47 秒的对接，读者会以为是打分慢。
 */
const PHASE_TITLE = {
  drawing: "正在抽一批",
  scoring: "正在打分",
  docking: "正在对接",
} as const;

export function SubmitPage({
  targets,
  catalogue,
  onDone,
}: {
  targets: TargetInfo[];
  /** 基因名与实测条数。空目录时退回只显示登录号。 */
  catalogue: Catalogue;
  /** 打完分跳到结果页。 */
  onDone: () => void;
}) {
  const { toast, setBatch, draft, setDraft } = useStore();
  const [query, setQuery] = useState("");
  const { picked, threshold } = draft;
  const [job, setJob] = useState<Job | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const [drawing, setDrawing] = useState(false);
  /** 第三阶段：把要看的那个分子对接进口袋。约 47 秒。 */
  const [docking, setDocking] = useState(false);
  /** 按下「先看结果」时放行用的。 */
  const skipDock = useRef<(() => void) | null>(null);
  // 自备分子：框里的文本，以及"这段文本是从生成候选载入的"这条说明。
  // 说明只描述载入那一刻框里的内容，用户一改字它就不再成立，所以
  // 手改时把 `funnel` 清掉（见 textarea 的 onChange）。
  const [text, setText] = useState("");
  const [funnel, setFunnel] = useState<GeneratedCandidates | null>(null);
  const [ownOpen, setOwnOpen] = useState(false);
  const [loadingGenerated, setLoadingGenerated] = useState(false);
  const running = job?.status === "running";
  const busy = running || drawing || docking || loadingGenerated;
  // 一个来源，不是三个布尔各管一句话 —— 三个布尔迟早会同时为真。
  const phase: keyof typeof PHASE_TITLE = drawing
    ? "drawing"
    : docking
      ? "docking"
      : "scoring";

  // 默认选 EGFR：它是整个项目的参照靶点，报告里的数字都是对着它的。
  const targetId =
    picked ??
    (targets.length > 0
      ? (targets.find((t) => t.target_id === "P00533") ?? targets[0]).target_id
      : null);

  /**
   * 可选靶点，按实测条数从多到少排。
   *
   * 排序用目录里的实测条数，不是 API 的返回顺序：读者要找的是"哪个蛋白的
   * 数据最多"，而 API 按登录号字母序返回，那个顺序对任何人都没有意义。
   */
  const rows = useMemo(() => {
    const merged = targets.map((t) => {
      const meta = catalogue.byAccession[t.target_id];
      return {
        accession: t.target_id,
        gene: meta?.gene ?? t.target_id,
        name: meta?.name ?? "",
        measured: meta?.measured ?? null,
        fillsBatch: meta?.fillsBatch ?? false,
      };
    });
    merged.sort((a, b) => (b.measured ?? -1) - (a.measured ?? -1));
    return merged;
  }, [targets, catalogue]);

  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!q) return rows;
    // 登录号、基因名、全称都能搜：没人记得住 P00533，但很多人记得 EGFR。
    return rows.filter(
      (r) =>
        r.accession.toUpperCase().includes(q) ||
        r.gene.toUpperCase().includes(q) ||
        r.name.toUpperCase().includes(q),
    );
  }, [rows, query]);

  /**
   * 选中的那个蛋白一定在站点里。
   *
   * 站点只摆前 11 个，而默认的 EGFR 排第 6、用户搜出来点的那个可能排第 80。
   * 不把它顶进来，按钮上写着"抽 50 个来跑"，却没有任何一处显示跑的是谁。
   */
  const stations = useMemo(() => {
    const head = filtered.slice(0, STATIONS);
    if (!targetId || head.some((t) => t.accession === targetId)) return head;
    const chosen = rows.find((t) => t.accession === targetId);
    return chosen ? [chosen, ...head.slice(0, STATIONS - 1)] : head;
  }, [filtered, rows, targetId]);

  /** 抽一批留出分子。抽到的那批直接返回，让调用方接着跑。 */
  const draw = useCallback(async (): Promise<SampleResponse | null> => {
    setDrawing(true);
    try {
      const batch = await getSample(targetId, DRAW_SIZE, 0);
      toast(
        "ok",
        `抽了 ${batch.molecules.length} 个：${batch.counts.measured} 个有实测答案，` +
          `${batch.counts.filler} 个没跟这个蛋白配过，` +
          `${batch.counts.control} 个是我们故意掺的域外分子。`,
      );
      return batch;
    } catch (err) {
      toast(
        "error",
        err instanceof ApiError
          ? `抽不出来：${err.message}`
          : "抽不出来，打分服务没响应。",
      );
      return null;
    } finally {
      setDrawing(false);
    }
  }, [targetId, toast]);

  /**
   * 把要看的那个分子对接进口袋，就在这一页等。
   *
   * 约 47 秒，所以给一个「先看结果」的出口，而且按下去不是放弃：对接在后台
   * 接着跑，姿势按 (分子, 受体) 缓存，他翻到单体页时要么已经好了，要么正好
   * 接上还在跑的那一个。等与不等都不浪费。
   *
   * 没有受体文件就直接跳过，不报错 —— 打分和这一步无关，它照常成立。
   */
  const dockFocus = useCallback(
    async (smiles: string, signal: AbortSignal) => {
      const list = await getStructures({ retries: 1 }).catch(() => null);
      const pdbId = list?.structures[0]?.pdb_id;
      if (!pdbId || signal.aborted) return;
      if (peekDock(smiles, pdbId)) return;

      setDocking(true);
      setElapsed(0);
      const startedAt = Date.now();
      const tick = setInterval(() => setElapsed(Date.now() - startedAt), 1000);
      let stop: (() => void) | undefined;
      let unwatch: (() => void) | undefined;
      try {
        await new Promise<void>((resolve) => {
          skipDock.current = resolve;
          signal.addEventListener("abort", () => resolve(), { once: true });
          stop = startDock(smiles, pdbId, {
            onDone: () => resolve(),
            onGone: () => resolve(),
          });
          // 失败也要放人走：一条读者看不懂的 Vina 报错不该把他锁在投入页。
          // 单体页会把同一件事再说一遍，那里才是它该出现的地方。
          unwatch = watchFailure(smiles, pdbId, () => resolve());
        });
      } finally {
        clearInterval(tick);
        stop?.();
        unwatch?.();
        skipDock.current = null;
        setDocking(false);
      }
    },
    [],
  );

  const submit = useCallback(
    async (smiles: string[], truth: Batch["truth"]) => {
      if (smiles.length === 0) return;

      const controller = new AbortController();
      abort.current = controller;
      setElapsed(0);

      try {
        const started = await submitScreen(smiles, targetId, threshold, {
          signal: controller.signal,
        });
        setJob(started);

        const finished = await waitForJob(
          started.job_id,
          (j, ms) => {
            setJob(j);
            setElapsed(ms);
          },
          { signal: controller.signal },
        );

        if (finished.status === "error" || !finished.result) {
          toast("error", finished.error ?? "打分失败，没有结果。");
          setJob(finished);
          return;
        }

        setBatch({
          id: finished.job_id,
          at: Date.now(),
          targetId,
          // 基因名从目录里解析。中心圆上写 P00533 等于要求读者背登录号；
          // 目录就是为这件事提交进仓库的。
          targetGene: targetId
            ? (catalogue.byAccession[targetId]?.gene ?? targetId)
            : null,
          seconds: finished.seconds ?? null,
          result: finished.result,
          // 答案和这一批一起传过去：实测值是「这个分子对**这个**蛋白」的值，
          // 所以它必须跟着产生它的那次抽样走，不能靠别处的状态去凑。
          truth,
        });
        // 口径和结果页一致：两个数字都能信才算"能信"。用后端的 n_in_domain
        // 会和页面上的记号对不上，因为那个只数毒性。
        const t = tallyTrust(finished.result.rows);
        const shaky = t.total - t.both;
        toast(
          shaky > 0 ? "warn" : "ok",
          shaky > 0
            ? `${t.both} 个两个数都能信，${shaky} 个要留神。`
            : `${t.both} 个全部可信。`,
        );
        // 顺手把要看的那个分子对接进口袋。这一步接在打分后面而不是让用户到了
        // 单体页再等：那几十秒反正要花，花在这里的时候他正看着环，花在那里
        // 的时候他正看着一个空口袋。
        //
        // 对接的是 `defaultFocus` 选中的那一个 —— 必须和结果页推荐的、以及
        // 「看 #N 的结构」会打开的是同一个分子，否则就是替一个他不会看的分子
        // 烧掉一分钟。
        const focusIndex = defaultFocus(finished.result.rows);
        const focusRow = finished.result.rows.find(
          (r) => r.input_index === focusIndex,
        );
        if (focusRow) {
          await dockFocus(focusRow.smiles, controller.signal);
        }

        setJob(null);
        onDone();
      } catch (err) {
        if (err instanceof ApiError && err.kind === "aborted") {
          toast("info", "已取消，没有扣任何东西。");
        } else {
          toast("error", err instanceof ApiError ? err.advice : "提交失败。");
        }
        setJob(null);
      } finally {
        abort.current = null;
      }
    },
    [targetId, threshold, toast, setBatch, onDone, catalogue, dockFocus],
  );

  const cancel = useCallback(() => {
    abort.current?.abort();
  }, []);

  /** 抽一批，然后直接跑。这是这一页唯一的动作。 */
  const drawAndRun = useCallback(async () => {
    const batch = await draw();
    if (!batch) return;
    // 答案和这一批一起传过去：实测值是「这个分子对**这个**蛋白」的值，
    // 所以它必须跟着产生它的那次抽样走，不能靠别处的状态去凑。
    const bySmiles: Record<string, number> = {};
    for (const m of batch.molecules) {
      if (m.measured_affinity !== null) bySmiles[m.smiles] = m.measured_affinity;
    }
    await submit(
      batch.molecules.map((m) => m.smiles),
      { split: batch.split, seed: batch.seed, bySmiles },
    );
  }, [draw, submit]);

  /** 框里的分子，一行一个；每行只取第一个词（SMILES 里没有空格，后面是名字）。 */
  const typed = useMemo(
    () =>
      text
        .split(/\r?\n/)
        .map((line) => line.trim().split(/\s+/)[0] ?? "")
        .filter((s) => s !== ""),
    [text],
  );

  /**
   * 载入生成候选。
   *
   * 漏斗数字一律从响应读：256 → 8 → 8 → 7 本身就是结论（一个字符级模型采 256
   * 条，只有 8 条能被 RDKit 读懂），只显示最后的 7 会把这件事藏起来。
   */
  const loadGenerated = useCallback(async () => {
    setLoadingGenerated(true);
    try {
      const batch = await getGeneratedCandidates();
      if (batch.smiles.length === 0) {
        toast("warn", "后端的生成批次里没有可用的分子。");
        return;
      }
      setText(batch.smiles.join("\n"));
      setFunnel(batch);
      setOwnOpen(true);
    } catch (err) {
      toast(
        "error",
        err instanceof ApiError ? `载入不了生成候选：${err.advice}` : "载入不了生成候选。",
      );
    } finally {
      setLoadingGenerated(false);
    }
  }, [toast]);

  /** 跑框里的分子。没有抽样，所以没有实测答案可比（`truth` 为 undefined）。 */
  const runTyped = useCallback(
    () => submit(typed, undefined),
    [submit, typed],
  );

  const chosen = targetId
    ? (catalogue.byAccession[targetId]?.gene ?? targetId)
    : null;

  return (
    <div className="page launch-page">
      <div className="launch">
        <div className="dish">
          {/* 空环当底：圆心留给按钮，所以不给 hubLabel，也不画轴。

              跑起来之后进度画在这条外圈上 —— 读者本来就在看这个圆。 */}
          <Ring
            points={[]}
            hubLabel=""
            selected={null}
            onSelect={() => {}}
            onHover={() => {}}
            showAxes={false}
            busy={
              busy
                ? {
                    // 只有打分知道自己跑到哪了（按块回报完成数）。抽一批和对接
                    // 都没有可报的进度，所以是扫，不是填出来的假比例。
                    fraction:
                      running && job?.n_done != null && job.n_input > 0
                        ? job.n_done / job.n_input
                        : null,
                  }
                : null
            }
          />

          <div className="hub">
            <h1>{busy ? PHASE_TITLE[phase] : "挑一个蛋白"}</h1>
            <p>分子我们来抽，都是真实存在、模型没拟合过的。</p>
            {busy ? (
              <div className="hub-run">
                <span className="t-caption">
                  {phase === "drawing"
                    ? "从留出分子里抽，这几个模型一个都没见过。"
                    : phase === "scoring"
                      ? job?.n_done != null
                        ? `已打完 ${job.n_done} / ${job.n_input} 个 · ${Math.round(elapsed / 1000)} 秒`
                        : `正在打分 · ${Math.round(elapsed / 1000)} 秒`
                      : `AutoDock Vina · ${Math.round(elapsed / 1000)} 秒 / 约 47 秒`}
                </span>
                {running ? (
                  <button type="button" className="btn sm" onClick={cancel}>
                    取消
                  </button>
                ) : phase === "docking" ? (
                  // 不等也行：对接在后台接着跑，姿势存着，翻到单体页时接得上。
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => skipDock.current?.()}
                  >
                    先看结果
                  </button>
                ) : null}
              </div>
            ) : (
              <button
                type="button"
                className="go"
                onClick={() => void (typed.length > 0 ? runTyped() : drawAndRun())}
                disabled={!targetId}
              >
                {typed.length > 0
                  ? `跑框里这 ${typed.length} 个`
                  : `抽 ${DRAW_SIZE} 个来跑`}
                {chosen ? <em>对着 {chosen}</em> : null}
              </button>
            )}
          </div>
        </div>

        <div className="stations">
            <input
              type="text"
              className="station-find"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`搜蛋白，共 ${rows.length} 个`}
              aria-label="搜索蛋白"
              spellCheck={false}
              autoComplete="off"
              disabled={busy}
            />
            {stations.map((t) => (
              <button
                key={t.accession}
                type="button"
                className={`chip${t.accession === targetId ? " sel" : ""}`}
                onClick={() => setDraft({ picked: t.accession })}
                disabled={busy}
                aria-pressed={t.accession === targetId}
                title={`${t.accession}${t.name ? ` · ${t.name}` : ""}${
                  t.measured === null ? "" : ` · ${t.measured} 条实测`
                }`}
              >
                <b>{t.gene}</b>
                <span>{t.measured ?? "—"}</span>
                <i className={t.fillsBatch ? "full" : ""} />
              </button>
            ))}
            {filtered.length > stations.length ? (
              <span className="chip rest">
                ⋯ 还有 {filtered.length - stations.length} 个
              </span>
            ) : null}
            {filtered.length === 0 ? (
              <span className="chip rest">没有匹配的蛋白</span>
            ) : null}
        </div>

        <details
          className="own"
          open={ownOpen}
          onToggle={(e) => setOwnOpen(e.currentTarget.open)}
        >
          <summary>
            自备分子（可选）{typed.length > 0 ? ` · 框里有 ${typed.length} 个` : ""}
          </summary>
          <div className="own-body">
            <textarea
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setFunnel(null);
              }}
              placeholder="每行一个 SMILES。留空就用上面的「抽一批」。"
              aria-label="SMILES，每行一个"
              rows={4}
              spellCheck={false}
              autoComplete="off"
              disabled={busy}
            />
            <div className="own-actions">
              <button
                type="button"
                className="btn sm"
                onClick={() => void loadGenerated()}
                disabled={busy}
              >
                {loadingGenerated ? "正在载入…" : "载入生成候选"}
              </button>
              {text !== "" ? (
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => {
                    setText("");
                    setFunnel(null);
                  }}
                  disabled={busy}
                >
                  清空
                </button>
              ) : null}
            </div>
            {funnel ? <GeneratedFunnel funnel={funnel} /> : null}
          </div>
        </details>
      </div>
    </div>
  );
}

/**
 * 生成候选的漏斗：采样 → 可解析 → 去重 → 进入筛选。
 *
 * 四个数缺一不可：这个漏斗本身就是结论 —— 模型吐出来的字符串绝大多数连分子
 * 都不是。只显示最后那个数，读者会以为生成了 7 个分子，而不是"256 里挑出 7 个"。
 * 数字全部来自响应，这里不写死任何一个。
 */
function GeneratedFunnel({ funnel }: { funnel: GeneratedCandidates }) {
  const entered = funnel.smiles.length;
  const steps = [
    { n: funnel.sampled, label: "采样" },
    { n: funnel.valid, label: "可解析" },
    { n: funnel.unique, label: "去重后" },
    { n: entered, label: "进入筛选" },
  ];
  // 后端报告里的"新颖"数恰好等于进入筛选的数时，才敢说最后一步掉的是什么。
  const dropped = funnel.unique - entered;
  const lastStep =
    dropped > 0 && funnel.novel === entered
      ? `最后一步去掉了 ${dropped} 个与训练集重复的分子。`
      : dropped > 0
        ? `最后一步有 ${dropped} 个没有进入筛选。`
        : null;

  return (
    <div className="funnel" role="group" aria-label="生成候选的筛选漏斗">
      <ol>
        {steps.map((s, i) => (
          <li key={s.label}>
            <b>{s.n}</b>
            <span>{s.label}</span>
            {i < steps.length - 1 ? <i aria-hidden="true">→</i> : null}
          </li>
        ))}
      </ol>
      <p className="t-caption">
        一批冻结的生成结果，不是现场采的：采样 {funnel.sampled} 条，只有 {funnel.valid} 条能被
        RDKit 读成分子。{lastStep}
        {funnel.limitations ? (
          <Hint label="说明：这批生成分子的局限" text={funnel.limitations} />
        ) : null}
      </p>
    </div>
  );
}
