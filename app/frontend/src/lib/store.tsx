/**
 * 应用状态。
 *
 * 一个 context，不是 Redux/Zustand：这个应用的状态是"批次、选中哪一行、门限、
 * 偏好、提示窗"几件事，上一个库换来的是一层间接和一个依赖。
 *
 * 批次：完整结果在内存里，同时存 sessionStorage（最多 8 批，见 storage.ts），
 * 刷新页面恢复最后一批，「跑过的」里一点就能重开。关掉标签页全部消失，是故意的。
 *
 * 门限是实时的：拖滑块，所有计数和记号（lib/trust.ts）立刻按新门限重判。
 * 一批的"请求门限"是它自己的 `result.domain_threshold`，用来在门限没动时沿用
 * 后端的判断。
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
import {
  BATCH_MAX,
  clearAll,
  clearBatches,
  flipPalette,
  isDarkPalette,
  loadBatches,
  loadPrefs,
  loadThreshold,
  savePrefs,
  saveBatches,
  saveThreshold,
  type Batch,
  type Prefs,
} from "./storage";
import { defaultFocus, tallyTrust } from "./trust";

export type { Batch };

export type ToastKind = "ok" | "warn" | "error" | "info";

export interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
  /** 毫秒后自动消失；0 表示要用户自己关。 */
  ttl: number;
  /** 正在退场（150 ms 动画），渲染时加 data-leaving。 */
  leaving?: boolean;
}

/** 「跑过的」的一行，由存下来的批次推出来，不另存一份。 */
export interface HistoryEntry {
  id: string;
  /** 毫秒时间戳 */
  at: number;
  targetId: string | null;
  targetGene: string | null;
  nInput: number;
  nScored: number;
  /**
   * 毒性和结合**两边都**过了门限的行数，按这一批提交时的门限算。
   * 和结果页标题是同一个定义（lib/trust.ts 的 `both`），所以两处数字对得上。
   */
  nBoth: number;
  /** 这一批算没算结合。没算时 nBoth 只看毒性。 */
  hasAffinity: boolean;
  /** 这一批提交时的门限。 */
  threshold: number;
  seconds: number | null;
  /** 只留前几个，够认出是哪一批就行 */
  preview: string[];
}

/**
 * 投入页上还没提交的选择。
 *
 * 放在 store 里而不是页面的 useState 里，因为换页会把页面卸载：去别处看一眼再回
 * 来，选过的蛋白不该变回默认值。只活在内存里，不落盘：这是正在做的选择，不是偏好。
 */
export interface Draft {
  /** 用户点过的靶点登录号；null 表示还没点，由页面决定默认值。 */
  picked: string | null;
}

export const DRAFT_EMPTY: Draft = { picked: null };

/** 后端默认的"相似度够不够近"门限。 */
export const DEFAULT_THRESHOLD = 0.4;

interface Store {
  prefs: Prefs;
  setPrefs: (patch: Partial<Prefs>) => void;
  /** 深浅切换。 */
  togglePalette: () => void;
  /** 英文 ↔ 中文。 */
  toggleLang: () => void;

  /** 判"不可信"的相似度门限，界面上实时可拖。 */
  threshold: number;
  setThreshold: (t: number) => void;

  /** 投入页上还没提交的输入。换页不丢。 */
  draft: Draft;
  setDraft: (patch: Partial<Draft>) => void;

  /** 当前批次；null = 空工作台（新开始，或还没跑过）。 */
  batch: Batch | null;
  /** 存下一批新结果并设为当前批次。 */
  setBatch: (batch: Batch) => void;
  /** 重开一批跑过的；id 不存在返回 false。 */
  openBatch: (id: string) => boolean;
  /** 回到空工作台。已存的批次还在「跑过的」里。 */
  clearBatch: () => void;

  /** 选中的输入序号（ScreenRow.input_index）。单体弹层读它。 */
  focus: number | null;
  setFocus: (index: number | null) => void;

  /** 工作台当前可见列表的输入序号顺序（排序、筛选之后）。单体弹层按它上一个/下一个。 */
  listOrder: number[];
  setListOrder: (order: number[]) => void;
  /** 揭晓实测值。工作台与单体弹层共用，所以 `R` 在两处都管用。 */
  reveal: boolean;
  setReveal: (on: boolean) => void;

  /** 跑过的，新的在前，由批次推出。 */
  history: HistoryEntry[];
  /** 删掉所有存下来的批次（含当前这一批）。 */
  forgetBatches: () => void;
  /** 清掉这个站存在浏览器里的所有东西并复位。 */
  forgetEverything: () => void;

  toasts: Toast[];
  toast: (kind: ToastKind, text: string, ttl?: number) => number;
  dismiss: (id: number) => void;
}

const Ctx = createContext<Store | null>(null);

const TOAST_EXIT_MS = 150;

function historyOf(batch: Batch): HistoryEntry {
  const req = batch.result.domain_threshold;
  const tally = tallyTrust(batch.result.rows, req, req);
  return {
    id: batch.id,
    at: batch.at,
    targetId: batch.targetId,
    targetGene: batch.targetGene,
    nInput: batch.result.n_input,
    nScored: batch.result.n_scored,
    nBoth: tally.both,
    hasAffinity: tally.hasAffinity,
    threshold: req,
    seconds: batch.seconds,
    preview: batch.result.rows.slice(0, 3).map((r) => r.smiles),
  };
}

/** 初始状态：恢复最后一批（刷新页面不丢）。 */
function restore() {
  const batches = loadBatches();
  const threshold = loadThreshold() ?? DEFAULT_THRESHOLD;
  const current = batches[0] ?? null;
  return {
    batches,
    currentId: current?.id ?? null,
    threshold,
    focus: current
      ? defaultFocus(current.result.rows, threshold, current.result.domain_threshold)
      : null,
  };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const [init] = useState(restore);
  const [batches, setBatches] = useState<Batch[]>(init.batches);
  const [currentId, setCurrentId] = useState<string | null>(init.currentId);
  const [threshold, setThresholdState] = useState(init.threshold);
  const [draft, setDraftState] = useState<Draft>(DRAFT_EMPTY);
  const [focus, setFocus] = useState<number | null>(init.focus);
  const [listOrder, setListOrder] = useState<number[]>([]);
  const [reveal, setReveal] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextToastId = useRef(1);
  // 用 window.setTimeout：@types/node 在 devDependencies 里，裸 setTimeout 可能
  // 解析成 Node 的 Timeout；window 上的版本固定返回浏览器的 number。
  const timers = useRef<Map<number, number>>(new Map());

  const batch = useMemo(
    () => batches.find((b) => b.id === currentId) ?? null,
    [batches, currentId],
  );
  const history = useMemo(() => batches.map(historyOf), [batches]);

  // 配色写到 <html> 上，CSS 自己接管。`data-scheme` 给 CSS 里"深色下要反相 2D
  // 结构图"这类不能靠变量表达的差异用。浏览器顶栏颜色（theme-color）从算出来的
  // --bg 读，不在 TS 里再抄一份十六进制。
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.palette = prefs.palette;
    root.dataset.scheme = isDarkPalette(prefs.palette) ? "dark" : "light";
    const bg = getComputedStyle(root).getPropertyValue("--bg").trim();
    if (bg) {
      document
        .querySelector<HTMLMetaElement>('meta[name="theme-color"]')
        ?.setAttribute("content", bg);
    }
  }, [prefs.palette]);

  // <html lang> 跟着语言走：读屏选发音、CSS 的 :lang() 选字体都靠它
  useEffect(() => {
    document.documentElement.lang = prefs.lang === "zh" ? "zh-CN" : "en";
  }, [prefs.lang]);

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

  const toggleLang = useCallback(() => {
    setPrefsState((prev) => {
      const next: Prefs = { ...prev, lang: prev.lang === "en" ? "zh" : "en" };
      savePrefs(next);
      return next;
    });
  }, []);

  const togglePalette = useCallback(() => {
    setPrefsState((prev) => {
      const next = { ...prev, palette: flipPalette(prev.palette) };
      savePrefs(next);
      return next;
    });
  }, []);

  const setThreshold = useCallback((t: number) => {
    // 取整到两位：滑块步长 0.05，累加会出 0.39999999999999997 这种数，
    // 它会在"是否等于请求门限"的比较里和 0.4 对不上。
    const next = Math.min(1, Math.max(0, Math.round(t * 100) / 100));
    setThresholdState(next);
    saveThreshold(next);
  }, []);

  const setDraft = useCallback((patch: Partial<Draft>) => {
    setDraftState((prev) => ({ ...prev, ...patch }));
  }, []);

  const dismiss = useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    // 先标记退场、等动画走完再摘掉；重复调用只会重置这个定时器。
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    timers.current.set(
      id,
      window.setTimeout(() => {
        timers.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, TOAST_EXIT_MS),
    );
  }, []);

  const toast = useCallback(
    (kind: ToastKind, text: string, ttl = kind === "error" ? 0 : 3600) => {
      const id = nextToastId.current++;
      // 最多四条。再多就不是提示而是一面墙，读者会整片忽略。
      setToasts((prev) => [...prev.slice(-3), { id, kind, text, ttl }]);
      if (ttl > 0) {
        timers.current.set(
          id,
          window.setTimeout(() => dismiss(id), ttl),
        );
      }
      return id;
    },
    [dismiss],
  );

  const setBatch = useCallback(
    (next: Batch) => {
      setBatches((prev) => {
        const list = [next, ...prev.filter((b) => b.id !== next.id)].slice(0, BATCH_MAX);
        saveBatches(list);
        return list;
      });
      setCurrentId(next.id);
      // 默认焦点 = 这一页推荐的那一个，不是输入顺序的第一个。见 defaultFocus。
      setFocus(defaultFocus(next.result.rows, threshold, next.result.domain_threshold));
    },
    [threshold],
  );

  const openBatch = useCallback(
    (id: string) => {
      const found = batches.find((b) => b.id === id);
      if (!found) return false;
      setCurrentId(id);
      setFocus(defaultFocus(found.result.rows, threshold, found.result.domain_threshold));
      return true;
    },
    [batches, threshold],
  );

  const clearBatch = useCallback(() => {
    setCurrentId(null);
    setFocus(null);
  }, []);

  const forgetBatches = useCallback(() => {
    clearBatches();
    setBatches([]);
    setCurrentId(null);
    setFocus(null);
  }, []);

  const forgetEverything = useCallback(() => {
    clearAll();
    setBatches([]);
    setCurrentId(null);
    setFocus(null);
    setThresholdState(DEFAULT_THRESHOLD);
    setDraftState(DRAFT_EMPTY);
    setPrefsState(loadPrefs());
  }, []);

  const value = useMemo<Store>(
    () => ({
      prefs,
      setPrefs,
      togglePalette,
      toggleLang,
      threshold,
      setThreshold,
      draft,
      setDraft,
      batch,
      setBatch,
      openBatch,
      clearBatch,
      focus,
      setFocus,
      listOrder,
      setListOrder,
      reveal,
      setReveal,
      history,
      forgetBatches,
      forgetEverything,
      toasts,
      toast,
      dismiss,
    }),
    [
      prefs,
      setPrefs,
      togglePalette,
      toggleLang,
      threshold,
      setThreshold,
      draft,
      setDraft,
      batch,
      setBatch,
      openBatch,
      clearBatch,
      focus,
      listOrder,
      reveal,
      history,
      forgetBatches,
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
