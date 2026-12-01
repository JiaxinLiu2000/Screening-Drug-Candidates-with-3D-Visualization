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
  getSample,
  submitScreen,
  waitForJob,
  type Job,
  type SampleResponse,
  type TargetInfo,
} from "../lib/api";
import { useStore } from "../lib/store";
import type { Catalogue } from "../lib/catalogue";
import { tallyTrust } from "../lib/trust";
import { Progress } from "../ui/bits";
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
  const running = job?.status === "running";
  const busy = running || drawing;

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

  const submit = useCallback(
    async (batch: SampleResponse) => {
      const smiles = batch.molecules.map((m) => m.smiles);
      if (smiles.length === 0) return;
      const bySmiles: Record<string, number> = {};
      for (const m of batch.molecules) {
        if (m.measured_affinity !== null) bySmiles[m.smiles] = m.measured_affinity;
      }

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
          truth: { split: batch.split, seed: batch.seed, bySmiles },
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
    [targetId, threshold, toast, setBatch, onDone, catalogue],
  );

  const cancel = useCallback(() => {
    abort.current?.abort();
  }, []);

  /** 抽一批，然后直接跑。这是这一页唯一的动作。 */
  const drawAndRun = useCallback(async () => {
    const batch = await draw();
    if (batch) await submit(batch);
  }, [draw, submit]);

  const chosen = targetId
    ? (catalogue.byAccession[targetId]?.gene ?? targetId)
    : null;

  return (
    <div className="page launch-page">
      <div className="launch">
        <div className="dish">
          {/* 空环当底：圆心留给按钮，所以不给 hubLabel，也不画轴。 */}
          <Ring
            points={[]}
            hubLabel=""
            selected={null}
            onSelect={() => {}}
            onHover={() => {}}
            showAxes={false}
          />

          <div className="hub">
            <h1>挑一个蛋白</h1>
            <p>分子我们来抽，都是真实存在、模型没拟合过的。</p>
            {busy ? (
              <div className="hub-run">
                <Progress
                  value={
                    job?.n_done != null && job.n_input > 0
                      ? job.n_done / job.n_input
                      : null
                  }
                  label={drawing ? "正在抽一批" : "正在打分"}
                />
                <span className="t-caption">
                  {drawing
                    ? "正在抽一批…"
                    : job?.n_done != null
                      ? `已打完 ${job.n_done} / ${job.n_input} 个 · ${Math.round(elapsed / 1000)} 秒`
                      : `正在打分 · ${Math.round(elapsed / 1000)} 秒`}
                </span>
                {running ? (
                  <button type="button" className="btn sm" onClick={cancel}>
                    取消
                  </button>
                ) : null}
              </div>
            ) : (
              <button
                type="button"
                className="go"
                onClick={() => void drawAndRun()}
                disabled={!targetId}
              >
                抽 {DRAW_SIZE} 个来跑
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
      </div>
    </div>
  );
}
