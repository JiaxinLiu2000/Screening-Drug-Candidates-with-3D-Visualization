/**
 * 首屏引导。
 *
 * 第一次打开要等，而且等得不短：后端的第一个请求会把 236 MB 的森林读进内存，
 * 229 个蛋白的嵌入也要载 —— 实测 30 秒以上，之后每次请求 3 毫秒。
 * 一个空白屏加一个转圈，用户只能猜"是不是卡死了"。所以这里把启动拆成有名字
 * 的几步，每一步的成败都显示出来，并且**冷启动的那一步给足超时** ——
 * 第一版给了 6 秒，于是每次冷启动都显示"连不上服务"，而服务其实好好的。
 *
 * 一条原则：**没拿到就不画**。界面宁可显示"模型没载入，点这里看怎么办"，
 * 也不能先画一个空壳再悄悄填数 —— 那样读者会把半截状态当成结果。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  getHealth,
  getModels,
  getTargets,
  healthProblem,
  type HealthResponse,
  type ModelsResponse,
  type TargetInfo,
} from "./api";
import { EMPTY_CATALOGUE, loadCatalogue, type Catalogue } from "./catalogue";

import { SHELL } from "../i18n/shell";
import { currentLang } from "./storage";

/** 启动日志里每步的状态说明，按出错/完成那一刻的语言写。 */
const detail = () => SHELL[currentLang()].stepDetail;

export type StepState = "wait" | "run" | "done" | "fail";

export interface BootStep {
  id: string;
  label: string;
  state: StepState;
  detail: string | null;
}

export interface BootData {
  health: HealthResponse | null;
  models: ModelsResponse | null;
  targets: TargetInfo[];
  /** 基因名与实测条数。取不到时是空目录，界面退回只显示登录号。 */
  catalogue: Catalogue;
}

export interface Boot {
  /** 全部跑完（不论成败）才为 true；为 false 时显示启动屏。 */
  ready: boolean;
  steps: BootStep[];
  /** 0–1。按已完成的步数算，不是编出来的。 */
  progress: number;
  /** 已经等了多少毫秒。超过 COLD_HINT_MS 时启动屏会解释为什么慢。 */
  elapsed: number;
  data: BootData;
  /** 有任何一步失败。界面据此决定是进应用还是进"连不上"页。 */
  failed: boolean;
  retry: () => void;
}

const STEPS: { id: string; label: string }[] = [
  // label 只是占位；显示的名字由 i18n/shell.ts 的 steps[id] 按语言给
  { id: "health", label: "health" },
  { id: "models", label: "models" },
  { id: "targets", label: "targets" },
  { id: "names", label: "names" },
];

/**
 * 冷启动给 90 秒。
 *
 * 实测第一次 `/api/health` 要 30 秒以上 —— 它会触发 `service.get_bundle()`，
 * 把 236 MB 的 joblib 反序列化进内存。之后是 3 毫秒。给 6 秒的后果是每次冷
 * 启动都报"连不上"，而服务正在正常加载。
 */
const COLD_TIMEOUT_MS = 90_000;

/** 等过这个数就开始解释为什么慢，别让用户以为卡死。 */
export const COLD_HINT_MS = 4_000;

export function useBoot(): Boot {
  const [steps, setSteps] = useState<BootStep[]>(() =>
    STEPS.map((s) => ({ ...s, state: "wait" as StepState, detail: null })),
  );
  const [data, setData] = useState<BootData>({
    health: null,
    models: null,
    targets: [],
    catalogue: EMPTY_CATALOGUE,
  });
  const [ready, setReady] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    abort.current = controller;
    const { signal } = controller;
    let cancelled = false;

    const startedAt = Date.now();
    // 秒表。没有它，一个等 30 秒的页面和一个挂死的页面长得一模一样。
    const ticker = setInterval(() => {
      if (!cancelled) setElapsed(Date.now() - startedAt);
    }, 250);

    const mark = (id: string, state: StepState, detail: string | null = null) => {
      if (cancelled) return;
      setSteps((prev) =>
        prev.map((s) => (s.id === id ? { ...s, state, detail } : s)),
      );
    };

    const run = async () => {
      setReady(false);
      setSteps(STEPS.map((s) => ({ ...s, state: "wait", detail: null })));

      // 串行，不是并行：三步有真实依赖 —— 服务没起来，后两个一定失败，
      // 三条一样的报错比一条有用的少。而且第一个请求本身就是在等模型载入，
      // 并行只会让三个请求一起排在同一把锁后面。
      mark("health", "run");
      let health: HealthResponse | null = null;
      try {
        // 后端现在在后台预热，所以第一次 health 可能回 state:"loading"。
        // 它不是失败，只是还没好；轮询到 ready 或 failed 为止。
        // 不轮询的话，冷启动会被报成"服务说自己没准备好"。
        const deadline = Date.now() + COLD_TIMEOUT_MS;
        for (;;) {
          health = await getHealth({ signal, timeoutMs: COLD_TIMEOUT_MS });
          if (health.state !== "loading" || Date.now() > deadline) break;
          mark("health", "run", detail().loadingModels);
          await new Promise((r) => setTimeout(r, 700));
          if (signal?.aborted) return;
        }
        if (health.ok) {
          mark("health", "done");
        } else {
          mark("health", "fail", healthProblem(health));
        }
      } catch (err) {
        if (err instanceof ApiError && err.kind === "aborted") return;
        mark("health", "fail", err instanceof ApiError ? err.advice : detail().unreachable);
      }

      if (health?.ok) {
        mark("models", "run");
        try {
          const models = await getModels({ signal });
          const loaded = models.models.filter((m) => m.loaded).length;
          if (loaded === 0) {
            mark("models", "fail", detail().noModelLoaded);
          } else {
            mark("models", "done", detail().inMemory(loaded));
          }
          if (!cancelled) setData((d) => ({ ...d, models }));
        } catch (err) {
          if (err instanceof ApiError && err.kind === "aborted") return;
          mark("models", "fail", err instanceof ApiError ? err.advice : detail().unreadable);
        }

        mark("targets", "run");
        try {
          const targets = await getTargets({ signal });
          mark("targets", "done", detail().count(targets.targets.length));
          if (!cancelled) setData((d) => ({ ...d, targets: targets.targets }));
        } catch (err) {
          if (err instanceof ApiError && err.kind === "aborted") return;
          mark("targets", "fail", err instanceof ApiError ? err.advice : detail().unreadable);
        }

        // 名字取不到不拦着进应用：界面会退回显示登录号，并说明白名字没载入。
        // 这一步失败不该让人连分都打不了。
        mark("names", "run");
        try {
          const catalogue = await loadCatalogue(signal);
          mark("names", "done", detail().namesLoaded(catalogue.total));
          if (!cancelled) setData((d) => ({ ...d, catalogue }));
        } catch {
          if (cancelled) return;
          mark("names", "fail", detail().accessionsOnly);
        }
      }

      if (!cancelled) {
        setData((d) => ({ ...d, health }));
        setReady(true);
      }
    };

    void run();
    return () => {
      cancelled = true;
      clearInterval(ticker);
      controller.abort();
    };
  }, [attempt]);

  /**
   * 启动之后继续量健康状态。
   *
   * 引导只跑一次，所以页脚那个"服务在跑"曾经是一句开机时为真、之后再也没
   * 核对过的话：实测把网络断掉，打分请求立刻弹出"连不上"，页脚却还亮着绿
   * 点说服务在跑。这个项目对别处的要求是"没量过就别说"，指示灯不能例外。
   *
   * 二十秒一次。`/api/health` 不再触发装载，实测 30 毫秒，所以这是笔小钱；
   * 而且是真的重新量，服务恢复时指示灯自己会变回来 —— 只在失败时打个标记
   * 做不到这一点。标签页不在前台时不量：那种时候没人看。
   */
  useEffect(() => {
    if (!ready) return;
    let stopped = false;
    const beat = async () => {
      if (document.hidden) return;
      try {
        const health = await getHealth();
        if (!stopped) setData((d) => ({ ...d, health }));
      } catch {
        // 量不到就是连不上，如实写进去，而不是留着上一次的好消息。
        if (!stopped) {
          setData((d) => ({
            ...d,
            health: { ok: false, state: "unreachable", error: null },
          }));
        }
      }
    };
    const timer = setInterval(() => void beat(), 20_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [ready]);

  const retry = useCallback(() => {
    abort.current?.abort();
    setElapsed(0);
    setAttempt((n) => n + 1);
  }, []);

  const done = steps.filter((s) => s.state === "done" || s.state === "fail").length;
  return {
    ready,
    steps,
    progress: done / steps.length,
    elapsed,
    data,
    failed: steps.some((s) => s.state === "fail"),
    retry,
  };
}
