/**
 * 应用状态。
 *
 * 一个 context，不是 Redux/Zustand：这个应用的状态是"当前批次、选中哪一行、
 * 偏好、提示窗"四件事，上一个库换来的是一层间接和一个依赖。
 *
 * 批次结果只放内存 + sessionStorage 的摘要，不整份落盘：一批 500 个分子的
 * 完整结果是几 MB，而 SMILES 是用户正在研究的结构，不该留在磁盘上。
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ScreenResult } from "./api";
import { trustOf } from "./trust";
import {
  clearAll,
  clearHistory,
  loadHistory,
  loadPrefs,
  pushHistory,
  savePrefs,
  type HistoryEntry,
  type Prefs,
} from "./storage";

export type ToastKind = "ok" | "warn" | "error" | "info";

export interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
  /** 毫秒后自动消失；0 表示要用户自己关。 */
  ttl: number;
}

/** 一次提交的产物，连同它当时的问题一起 —— 结果和它的靶点不能分家。 */
export interface Batch {
  id: string;
  at: number;
  targetId: string | null;
  targetGene: string | null;
  seconds: number | null;
  result: ScreenResult;
  /**
   * 这一批是抽出来的时候，每个分子对这个靶点的实测值，按 SMILES 索引。
   * 手贴的批次没有这个字段。
   *
   * 放在这里而不是掺进 `result`：`result` 是 `/api/screen` 的原样返回，
   * 往里塞一个它没给过的字段，以后就分不清哪些数来自模型、哪些来自答案。
   */
  truth?: { split: string; seed: number; bySmiles: Record<string, number> };
}

/** 「抽一批」抽出来的那批，连同它的实测答案。 */
export interface Drawn {
  targetId: string | null;
  split: string;
  seed: number;
  /**
   * 抽出来时填进输入框的那段文本。
   *
   * 留着是为了判断"框里现在装的还是不是这一批"：下面那句"抽自 … 种子 N，
   * 50 个有实测答案"描述的是**这一批**，一旦用户改了框里的内容或者按了
   * 「放一批示例」，它描述的就是一批已经不在框里的分子了。
   */
  text: string;
  bySmiles: Record<string, number>;
  counts: { measured: number; filler: number; control: number };
  folds: Record<string, number>;
  poolSize: number;
  caveat: string;
  foldCaveat: string;
}

/**
 * 投入页上还没提交的东西。
 *
 * 放在 store 里而不是页面的 useState 里，因为换页会把页面卸载：打完分去结果
 * 页看一眼，再回来改两个分子，输入框却空了，连"这批是从哪儿抽的"也一起没
 * 了。抽一批要跑一次网络请求，把它丢掉等于让用户重抽 —— 而重抽会换种子，
 * 于是回来的根本不是刚才那批。
 *
 * 只活在内存里，不落盘：这是正在编辑的东西，不是偏好。
 */
export interface Draft {
  /** 用户点过的靶点；null 表示还没点，由页面决定默认值。 */
  picked: string | null;
  text: string;
  threshold: number;
  drawn: Drawn | null;
}

export const DRAFT_EMPTY: Draft = {
  picked: null,
  text: "",
  threshold: 0.4,
  drawn: null,
};

/**
 * 打完分之后默认选中哪一个。
 *
 * 以前取的是"第一个打分成功的行"，也就是输入顺序的第一个。实测那一行常常
 * 正好是被判为**不可信**的：结果页刚说完"53 个里只有 3 个两个数都能信"，
 * 右下角那个「看 #1 的结构」就把人领到一个它自己说不要信的分子上。
 *
 * 现在用结果页名单的同一套顺序：不可信的沉底，其余按结合分数从高到低。
 * 选中的于是就是这一页真正在推荐的那一个。排序必须和名单一致，否则"默认
 * 选中的"和"排在第一的"会是两个分子，而页面没有任何地方解释这个差别。
 */
function defaultFocus(rows: ScreenResult["rows"]): number | null {
  const usable = rows.filter((r) => r.error === null);
  if (usable.length === 0) return null;
  const rank = (r: (typeof usable)[number]) => {
    const t = trustOf(r);
    return t.failed || !t.both ? 1 : 0;
  };
  let best = usable[0];
  for (const row of usable.slice(1)) {
    const better =
      rank(row) - rank(best) ||
      -((row.affinity_kiba_score ?? -Infinity) -
        (best.affinity_kiba_score ?? -Infinity));
    if (better < 0) best = row;
  }
  return best.input_index;
}

interface Store {
  prefs: Prefs;
  setPrefs: (patch: Partial<Prefs>) => void;

  /** 投入页上还没提交的输入。换页不丢。 */
  draft: Draft;
  setDraft: (patch: Partial<Draft>) => void;

  batch: Batch | null;
  setBatch: (batch: Batch) => void;
  clearBatch: () => void;

  /** 选中的输入序号（ScreenRow.input_index）。单体页读它。 */
  focus: number | null;
  setFocus: (index: number | null) => void;

  history: HistoryEntry[];
  forgetHistory: () => void;
  forgetEverything: () => void;

  toasts: Toast[];
  toast: (kind: ToastKind, text: string, ttl?: number) => void;
  dismiss: (id: number) => void;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const [draft, setDraftState] = useState<Draft>(DRAFT_EMPTY);
  const [batch, setBatchState] = useState<Batch | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>(loadHistory);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextToastId = useRef(1);
  // `ReturnType<typeof setTimeout>`：@types/node 在 devDependencies 里，所以
  // setTimeout 可能解析成 Node 的 Timeout 而不是浏览器的 number。写死任一个
  // 都会在另一种解析下报错。
  const timers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  // 配色写到 <html> 上，CSS 自己接管。写 DOM 属性而不是切 class，是为了和
  // 令牌库的 [data-palette] 选择器对齐。深浅也由配色决定：令牌库里
  // [data-theme] 和 [data-palette] 权重相同，而 palettes.css 后加载，所以
  // 再写一个 data-theme 只会得到一个永远被覆盖、看着却像在生效的属性。
  useEffect(() => {
    document.documentElement.dataset.palette = prefs.palette;
  }, [prefs.palette]);

  useEffect(() => {
    // 卸载时清掉所有待触发的定时器，否则热更新会堆出一串幽灵提示。
    const map = timers.current;
    return () => {
      map.forEach(clearTimeout);
      map.clear();
    };
  }, []);

  const setPrefs = useCallback((patch: Partial<Prefs>) => {
    setPrefsState((prev) => {
      const next = { ...prev, ...patch };
      savePrefs(next);
      return next;
    });
  }, []);

  const setDraft = useCallback((patch: Partial<Draft>) => {
    setDraftState((prev) => ({ ...prev, ...patch }));
  }, []);

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (kind: ToastKind, text: string, ttl = kind === "error" ? 0 : 6000) => {
      const id = nextToastId.current++;
      // 最多四条。再多就不是提示而是一面墙，读者会整片忽略。
      setToasts((prev) => [...prev.slice(-3), { id, kind, text, ttl }]);
      if (ttl > 0) {
        timers.current.set(
          id,
          setTimeout(() => dismiss(id), ttl),
        );
      }
      return id;
    },
    [dismiss],
  );

  const setBatch = useCallback((next: Batch) => {
    setBatchState(next);
    // 默认焦点 = 这一页推荐的那一个，不是输入顺序的第一个。见 defaultFocus。
    setFocus(defaultFocus(next.result.rows));
    setHistory(
      pushHistory({
        id: next.id,
        at: next.at,
        targetId: next.targetId,
        targetGene: next.targetGene,
        nInput: next.result.n_input,
        nScored: next.result.n_scored,
        nInDomain: next.result.n_in_domain,
        seconds: next.seconds,
        preview: next.result.rows.slice(0, 3).map((r) => r.smiles),
      }),
    );
  }, []);

  const clearBatch = useCallback(() => {
    setBatchState(null);
    setFocus(null);
  }, []);

  const forgetHistory = useCallback(() => {
    clearHistory();
    setHistory([]);
  }, []);

  const forgetEverything = useCallback(() => {
    clearAll();
    setHistory([]);
    setPrefsState(loadPrefs());
  }, []);

  const value = useMemo<Store>(
    () => ({
      prefs,
      setPrefs,
      draft,
      setDraft,
      batch,
      setBatch,
      clearBatch,
      focus,
      setFocus,
      history,
      forgetHistory,
      forgetEverything,
      toasts,
      toast,
      dismiss,
    }),
    [
      prefs,
      setPrefs,
      draft,
      setDraft,
      batch,
      setBatch,
      clearBatch,
      focus,
      history,
      forgetHistory,
      forgetEverything,
      toasts,
      toast,
      dismiss,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const ctx = useContext(Ctx);
  // 抛错而不是返回兜底值：没有 Provider 是接线错误，返回一个假的 store 会让
  // 界面看起来正常但所有写入都丢掉。
  if (!ctx) throw new Error("useStore 必须在 StoreProvider 里用");
  return ctx;
}
