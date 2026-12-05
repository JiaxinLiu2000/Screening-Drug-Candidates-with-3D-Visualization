/**
 * 一次点击背后的流水线：抽样 → 打分 → 存批次。
 *
 * **没有对接。** 排名一到就显示；对接（约 47 秒）只在单体弹层的口袋格里由用户触发。
 * 以前排名要等对接跑完，那是读者最长的一次空等，而排名其实早就算好了。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  getSample,
  submitScreen,
  waitForJob,
  type DemoBatch,
  type ScreenResult,
} from "../../lib/api";
import type { Catalogue } from "../../lib/catalogue";
import { useLang, useT } from "../../lib/i18n";
import { useStore, type Batch } from "../../lib/store";
import { WORKSPACE } from "../../i18n/workspace";

/**
 * 一批抽多少个。
 *
 * 50 是后端 `/api/sample` 默认的批量，也是 UX_FLOW 写的数字；再加后端固定掺的
 * 3 个对照，一批是 53 行。
 */
export const DRAW_SIZE = 50;

export interface RunState {
  /** drawing = 在抽分子（还不知道总数）；scoring = 在打分 */
  phase: "drawing" | "scoring";
  total: number | null;
  done: number;
  /** 毫秒 */
  elapsed: number;
}

export function useRun(catalogue: Catalogue) {
  const { toast, setBatch, threshold } = useStore();
  const t = useT(WORKSPACE).run;
  const lang = useLang();
  const [run, setRun] = useState<RunState | null>(null);
  const abort = useRef<AbortController | null>(null);
  /** 取消是用户点的才提示；离开页面时的取消不该冒出一条没人要看的提示。 */
  const byUser = useRef(false);

  useEffect(
    () => () => {
      // 离开工作台 = 没人再等这批结果了
      abort.current?.abort();
    },
    [],
  );

  /** `own` 为 null 就抽样；否则跑这些 SMILES（没有答案可比）。 */
  const start = useCallback(
    async (targetId: string | null, own: string[] | null) => {
      if (abort.current) return;
      const controller = new AbortController();
      const { signal } = controller;
      abort.current = controller;
      byUser.current = false;

      const t0 = Date.now();
      setRun({ phase: own ? "scoring" : "drawing", total: own?.length ?? null, done: 0, elapsed: 0 });
      const tick = window.setInterval(
        () => setRun((r) => (r ? { ...r, elapsed: Date.now() - t0 } : r)),
        250,
      );

      try {
        let smiles = own;
        let origins: Batch["origins"];
        let truth: Batch["truth"];
        if (smiles === null) {
          const sample = await getSample(targetId, DRAW_SIZE, 0, { signal });
          smiles = sample.molecules.map((m) => m.smiles);
          if (smiles.length === 0) {
            toast("warn", t.noMolecules);
            return;
          }
          // 来源和答案都跟着产生它们的这次抽样走，不靠别处的状态去凑：
          // 实测值是「这个分子对**这个**蛋白」的值。
          origins = sample.molecules.map((m) => m.origin);
          const bySmiles: Record<string, number> = {};
          for (const m of sample.molecules) {
            if (m.measured_affinity !== null) bySmiles[m.smiles] = m.measured_affinity;
          }
          truth = { split: sample.split, seed: sample.seed, bySmiles };
          setRun((r) => (r ? { ...r, phase: "scoring", total: smiles?.length ?? null } : r));
        }

        const started = await submitScreen(smiles, targetId, threshold, { signal });
        const finished = await waitForJob(
          started.job_id,
          (job) =>
            setRun((r) => (r ? { ...r, done: job.n_done ?? 0, total: job.n_input } : r)),
          { signal },
        );
        if (finished.status === "error" || !finished.result) {
          toast("error", finished.error ?? t.scoreFail);
          return;
        }

        setBatch({
          id: finished.job_id,
          at: Date.now(),
          targetId,
          // 基因名从目录里解析：顶栏和结果头写 P00533 等于要求读者背登录号
          targetGene: targetId ? (catalogue.byAccession[targetId]?.gene ?? targetId) : null,
          seconds: finished.seconds ?? null,
          result: finished.result,
          truth,
          origins,
        });
      } catch (err) {
        if (err instanceof ApiError && err.kind === "aborted") {
          if (byUser.current) toast("info", t.cancelled);
        } else {
          toast("error", err instanceof ApiError ? err.advice : t.submitFail);
        }
      } finally {
        window.clearInterval(tick);
        abort.current = null;
        setRun(null);
      }
    },
    [catalogue, setBatch, threshold, toast, t, lang],
  );

  const cancel = useCallback(() => {
    byUser.current = true;
    abort.current?.abort();
  }, []);

  /**
   * 直接打开预存的演示批次：不起任务、不等打分。
   *
   * 分数是 `src/59_prebuild_demo_batch.py` 用同一个 `service.screen` 提前算好的，
   * 后端在交出来之前已经核过示例文件和模型注册表的指纹 —— 对不上就根本不给，
   * 启动页于是看不到这条捷径，照常跑真的任务。
   *
   * 没有 `truth`：演示的 50 个分子是现成药，不是留出集里抽的，没有"实测值"可比。
   * `origins` 同理。这和用户自己贴 SMILES 跑出来的批次是一回事。
   */
  const openDemo = useCallback(
    (demo: DemoBatch, result: ScreenResult) => {
      setBatch({
        // 行数进 id：全选 50 和只要 49 个有位姿的是两批，"跑过的"列表里要分得开。
        id: `demo-${demo.generated_at ?? "prebuilt"}-${result.rows.length}`,
        at: Date.now(),
        targetId: demo.target_id,
        targetGene: catalogue.byAccession[demo.target_id]?.gene ?? demo.target_id,
        seconds: null,
        result,
      });
    },
    [catalogue, setBatch],
  );

  return { run, start, cancel, openDemo };
}
