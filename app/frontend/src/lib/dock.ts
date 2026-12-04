/**
 * 对接的调度和缓存。
 *
 * 对接约 47 秒，而界面里有两个地方想要它：单体页打开时要有姿势可看，结果页
 * 在用户还在看环的时候就该提前开跑 —— 那几十秒本来就在流逝。两边各起一次
 * 等于白烧一分钟 CPU，所以调度放在这里，组件只管订阅。
 *
 * 三条规则，都是被后端的形状逼出来的：
 *
 * 1. **同时只跑一个。** 后端 `service.dock` 有一把全局锁（Vina 是 `--cpu 1`，
 *    并发只会互相拖慢）。所以这里起新的就取消旧的 —— 用户连点五个分子，排队
 *    四分钟然后看到的还是第五个，不如直接只跑第五个。
 * 2. **按 (分子, 受体) 缓存。** 回头再看同一个分子要立刻出图，不能重跑。
 * 3. **失败不缓存。** 失败多半是暂时的（后端重启、超时），把它记下来会让这个
 *    分子永远点不动。
 */

import { SHELL } from "../i18n/shell";
import { currentLang } from "./storage";
import { useEffect } from "react";
import {
  ApiError,
  cancelDockJob,
  getStructures,
  submitDock,
  waitForDock,
  type DockResult,
} from "./api";

type Status = "running" | "done";

interface Entry {
  key: string;
  status: Status;
  /** 开跑的时刻。界面据此显示真实秒数 —— 包括提前开跑已经烧掉的那段。 */
  startedAt: number;
  result?: DockResult;
  abort: AbortController;
  /** 后端那个任务的 id。有了它取消才能真的杀掉 Vina。 */
  jobId?: string;
  listeners: Set<(e: Entry) => void>;
}

const cache = new Map<string, Entry>();
/** 正在跑的那一个。同时最多一个，见上面第 1 条。 */
let current: Entry | null = null;

const keyOf = (smiles: string, pdbId: string) => `${pdbId}\u0000${smiles}`;

/** 已经对接好的姿势，没有就返回 undefined。同步，供首次渲染直接用。 */
export function peekDock(smiles: string, pdbId: string): DockResult | undefined {
  return cache.get(keyOf(smiles, pdbId))?.result;
}

/** 这个分子现在是不是正在对接，是的话从什么时候开始。 */
export function peekRunning(smiles: string, pdbId: string): number | null {
  const e = cache.get(keyOf(smiles, pdbId));
  return e && e.status === "running" ? e.startedAt : null;
}

function emit(entry: Entry) {
  for (const fn of entry.listeners) fn(entry);
}

/**
 * 开始（或接手）一次对接。
 *
 * 返回取消订阅的函数。`onDone` 给姿势；被别的对接挤掉、或被主动取消时只调
 * `onGone` —— 那不是一个结果，界面该回到"没有姿势"的样子。失败走
 * `watchFailure`：失败的条目已经从缓存里删掉了，没地方挂监听。
 */
export function startDock(
  smiles: string,
  pdbId: string,
  handlers: {
    onDone?: (pose: DockResult) => void;
    onGone?: () => void;
  } = {},
): () => void {
  const key = keyOf(smiles, pdbId);
  let entry = cache.get(key);

  if (entry?.status === "done" && entry.result) {
    handlers.onDone?.(entry.result);
    return () => {};
  }

  if (!entry) {
    // 挤掉上一个还在跑的：两个 Vina 抢同一台机器，只会都变慢。
    if (current && current.status === "running" && current.key !== key) {
      retire(current);
    }

    entry = {
      key,
      status: "running",
      startedAt: Date.now(),
      abort: new AbortController(),
      listeners: new Set(),
    };
    cache.set(key, entry);
    current = entry;
    void run(entry, smiles, pdbId);
  }

  const self = entry;
  const listener = (e: Entry) => {
    if (e.status === "done" && e.result) handlers.onDone?.(e.result);
    else if (!cache.has(e.key)) handlers.onGone?.();
  };
  self.listeners.add(listener);
  return () => self.listeners.delete(listener);
}

/**
 * 收掉一个还在跑的条目：前端不再等，后端把 Vina 杀掉。
 *
 * 两件事都要做。只 abort 前端，那一核还会烧满 47 秒；只告诉后端，前端还挂在
 * 轮询上。
 */
function retire(entry: Entry) {
  entry.abort.abort();
  if (entry.jobId) void cancelDockJob(entry.jobId);
  cache.delete(entry.key);
  if (current === entry) current = null;
  emit(entry);
  entry.listeners.clear();
}

/** 主动取消。只取消这一个分子的，别的不动。 */
export function cancelDock(smiles: string, pdbId: string) {
  const entry = cache.get(keyOf(smiles, pdbId));
  if (entry && entry.status === "running") retire(entry);
}

async function run(entry: Entry, smiles: string, pdbId: string) {
  const fail = (message: string) => {
    // 失败不留在缓存里，否则这个分子就再也点不动了。
    cache.delete(entry.key);
    if (current === entry) current = null;
    for (const fn of entry.listeners) fn(entry);
    entry.listeners.clear();
    failures.set(entry.key, message);
    for (const fn of failWatchers) fn(entry.key, message);
  };

  try {
    const started = await submitDock(smiles, pdbId, { signal: entry.abort.signal });
    entry.jobId = started.job_id;
    const done = await waitForDock(started.job_id, () => {}, {
      signal: entry.abort.signal,
    });
    if (entry.abort.signal.aborted) return;
    if (done.status === "error" || !done.result) {
      fail(done.error ?? SHELL[currentLang()].dockFailed);
      return;
    }
    entry.status = "done";
    entry.result = done.result;
    if (current === entry) current = null;
    emit(entry);
  } catch (err) {
    if (entry.abort.signal.aborted) return;
    if (err instanceof ApiError && err.kind === "aborted") return;
    fail(err instanceof ApiError ? err.advice : SHELL[currentLang()].dockNotStarted);
  }
}

/* 失败消息单独走一条路：失败的条目已经从缓存里删掉了，没地方挂。 */
const failures = new Map<string, string>();
const failWatchers = new Set<(key: string, message: string) => void>();

export function watchFailure(
  smiles: string,
  pdbId: string,
  onFail: (message: string) => void,
): () => void {
  const key = keyOf(smiles, pdbId);
  const pending = failures.get(key);
  if (pending) onFail(pending);
  const fn = (k: string, m: string) => {
    if (k === key) onFail(m);
  };
  failWatchers.add(fn);
  return () => failWatchers.delete(fn);
}

/** 清掉某个分子的失败记录，好让它能被重新点一次。 */
export function clearFailure(smiles: string, pdbId: string) {
  failures.delete(keyOf(smiles, pdbId));
}

/**
 * 在结果页就替选中的分子开跑对接。
 *
 * 用户点一次"抽 N 个来跑"之后会在环这边停留一会儿，这几十秒本来就在流逝；
 * 等他点进单体页再开跑，就是白白多等一次。受体取清单里的第一个 —— 和
 * `PocketView` 的默认选择一致，所以预热的那次正好是他会看到的那次。
 *
 * 预热失败不报：用户没要求过这件事，弹一条他看不懂的错没有意义。真进了单体
 * 页，那边会自己再起一次并把失败显示出来。
 *
 * 等焦点稳住 1.5 秒再开跑。用键盘上下扫过十行会把焦点换十次，每换一次就起一
 * 次 Vina 的话，等于替九个他从没打算看的分子烧掉几分钟 CPU —— 而真正要看的
 * 那个还得排在后面。扫过去的那几百毫秒里，这里什么都不做。
 */
export function usePrewarmDock(smiles: string | undefined) {
  useEffect(() => {
    if (!smiles) return;
    let stop: (() => void) | undefined;
    let dropped = false;
    const timer = setTimeout(() => {
      void getStructures({ retries: 1 })
        .then((r) => {
          const first = r.structures[0]?.pdb_id;
          if (dropped || !first || peekDock(smiles, first)) return;
          stop = startDock(smiles, first);
        })
        .catch(() => {
          // 没有结构清单就没得预热。单体页会把这件事说清楚。
        });
    }, 1500);
    return () => {
      dropped = true;
      clearTimeout(timer);
      // 只退订，不取消：用户多半正要点进去看这个分子。真换了别的分子，
      // `startDock` 会把这一个挤掉。
      stop?.();
    };
  }, [smiles]);
}
