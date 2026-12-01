/**
 * 外壳：顶栏、页面切换、底栏状态、提示窗。
 *
 * 不用 react-router：这个应用是五个页面加一个线性流程，一个联合类型的 state
 * 就够了，而路由库换来的是 10 KB 和一层间接。代价是没有可分享的链接 ——
 * 这个界面的结果本来就只在内存里，链接分享出去也打不开。
 *
 * 页面是 `lazy()` 的。首屏只需要投入页；结果页带着环图，单体页带着 3Dmol
 * （约 500 KB），把它们塞进首屏包等于让每个用户为还没点开的页面付钱。
 */

import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { useStore } from "./lib/store";
import { flipPalette, isDarkPalette, type Prefs } from "./lib/storage";
import { COLD_HINT_MS, useBoot, type Boot } from "./lib/useBoot";
import { Icon, type IconName } from "./ui/Icon";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { Empty, Progress } from "./ui/bits";
import {
  MoleculeSkeleton,
  PlainSkeleton,
  ResultsSkeleton,
  SubmitSkeleton,
} from "./ui/skeletons";
import { SCALE_NOTE } from "./lib/scale";
import { apiBase } from "./lib/api";

const SubmitPage = lazy(() =>
  import("./pages/Submit").then((m) => ({ default: m.SubmitPage })),
);
const ResultsPage = lazy(() =>
  import("./pages/Results").then((m) => ({ default: m.ResultsPage })),
);
const MoleculePage = lazy(() =>
  import("./pages/Molecule").then((m) => ({ default: m.MoleculePage })),
);
const HistoryPage = lazy(() =>
  import("./pages/History").then((m) => ({ default: m.HistoryPage })),
);
const ProvenancePage = lazy(() =>
  import("./pages/Provenance").then((m) => ({ default: m.ProvenancePage })),
);
const HelpPage = lazy(() =>
  import("./pages/Help").then((m) => ({ default: m.HelpPage })),
);

type PageId = "submit" | "results" | "molecule" | "history" | "models" | "help";

const NAV: { id: PageId; label: string; icon: IconName }[] = [
  { id: "submit", label: "投入", icon: "submit" },
  { id: "results", label: "结果", icon: "results" },
  { id: "molecule", label: "单体", icon: "molecule" },
];

const EXTRA: { id: PageId; label: string; icon: IconName }[] = [
  { id: "history", label: "跑过的", icon: "history" },
  { id: "models", label: "数从哪来", icon: "models" },
  { id: "help", label: "怎么读", icon: "help" },
];

/** 页面在导航里的顺序，用来决定过渡方向。 */
const ORDER: PageId[] = ["submit", "results", "molecule", "history", "models", "help"];

/**
 * 浏览器能不能做视图过渡。
 *
 * 投入页和结果页画的是**同一个环**，只是一个空、一个落满点。靠淡入淡出换页，
 * 读者看到的是"一张图消失、另一张图出现"；而它们本来就是一个东西。视图过渡
 * 给两边同名的元素（见 `view-transition-name: orbit-ring`）做真正的形变：环留
 * 在原地，中心圆长出来，点飞出去。
 *
 * 取不到就退回原来的整屏滑动，不做任何补偿 —— 这是锦上添花，不是功能。
 */
const canViewTransition =
  typeof document !== "undefined" &&
  typeof document.startViewTransition === "function";

export default function App() {
  const boot = useBoot();
  const { prefs, setPrefs, batch, focus, toasts, dismiss } = useStore();
  const [page, setPage] = useState<PageId>("submit");
  const [back, setBack] = useState(false);

  const go = useCallback(
    (next: PageId) => {
      if (next === page) return;
      const swap = () => {
        setBack(ORDER.indexOf(next) < ORDER.indexOf(page));
        setPage(next);
      };
      if (!canViewTransition) {
        swap();
        return;
      }
      // `flushSync` 让 React 在这个回调里同步把新页面渲染出来 —— 视图过渡要在
      // 回调返回时就能量到"后"的那一帧。异步 setState 会让它量到旧画面，于是
      // 整个过渡退化成什么都不动。
      document.startViewTransition(() => {
        flushSync(swap);
      });
    },
    [page],
  );

  // 键盘快捷键：1/2/3 跳三步，? 到帮助。投影时不用找鼠标。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      // 在输入框里打字时不抢键。
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "1") go("submit");
      else if (e.key === "2") go("results");
      else if (e.key === "3") go("molecule");
      else if (e.key === "?") go("help");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  if (!boot.ready) return <BootScreen boot={boot} />;

  // 服务没起来就不画应用：一个画得出来却什么都算不了的界面，比一句清楚的
  // "连不上，这样做" 更让人困惑。
  if (!boot.data.health?.ok) {
    return (
      <div className="shell">
        <TopBar
          page={page}
          go={go}
          prefs={prefs}
          setPrefs={setPrefs}
          hasBatch={false}
          hasFocus={false}
        />
        <main className="main" id="main">
          <div className="page">
            <Empty
              icon="error"
              kind="error"
              title="连不上打分服务"
              body={`${apiBase} 没有回应。先把后端跑起来：python run.py，或者 python -m uvicorn app.backend.main:app --port 18731`}
              action={
                <button type="button" className="btn primary" onClick={boot.retry}>
                  <Icon name="refresh" />
                  再试一次
                </button>
              }
            />
          </div>
        </main>
        <StatusBar boot={boot} page={page} />
      </div>
    );
  }

  const skeleton =
    page === "submit" ? (
      <SubmitSkeleton />
    ) : page === "results" ? (
      <ResultsSkeleton />
    ) : page === "molecule" ? (
      <MoleculeSkeleton />
    ) : (
      <PlainSkeleton />
    );

  return (
    <div className="shell">
      <a className="skip" href="#main">
        跳到主内容
      </a>
      <TopBar
        page={page}
        go={go}
        prefs={prefs}
        setPrefs={setPrefs}
        hasBatch={batch !== null}
        hasFocus={focus !== null}
      />

      <main className="main" id="main">
        {/* `data-vt` 关掉整屏滑动：视图过渡已经在做跨页的动作，两套动画叠在
            一起会让环先滑一段再形变回来。不支持视图过渡的浏览器保留滑动。 */}
        <div
          className="view"
          data-back={back}
          data-vt={canViewTransition}
          key={page}
        >
          <ErrorBoundary where={labelOf(page)} onReset={() => go("submit")}>
            <Suspense fallback={skeleton}>
              {page === "submit" ? (
                <SubmitPage
                  targets={boot.data.targets}
                  catalogue={boot.data.catalogue}
                  onDone={() => go("results")}
                />
              ) : page === "results" ? (
                <ResultsPage onOpenMolecule={() => go("molecule")} />
              ) : page === "molecule" ? (
                <MoleculePage onBack={() => go("results")} />
              ) : page === "history" ? (
                <HistoryPage
                  catalogue={boot.data.catalogue}
                  onGoSubmit={() => go("submit")}
                />
              ) : page === "models" ? (
                <ProvenancePage models={boot.data.models} />
              ) : (
                <HelpPage />
              )}
            </Suspense>
          </ErrorBoundary>
        </div>
      </main>

      <StatusBar boot={boot} page={page} />

      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div className="toast" data-k={t.kind} key={t.id}>
            <Icon
              name={
                t.kind === "ok"
                  ? "check"
                  : t.kind === "warn"
                    ? "warn"
                    : t.kind === "error"
                      ? "error"
                      : "info"
              }
            />
            <span>{t.text}</span>
            <button
              type="button"
              className="x"
              onClick={() => dismiss(t.id)}
              aria-label="关掉这条提示"
            >
              <Icon name="close" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function labelOf(page: PageId): string {
  return (
    [...NAV, ...EXTRA].find((n) => n.id === page)?.label ?? "这一页"
  );
}

/* ---------------------------------------------------------------- 顶栏 */

function TopBar({
  page,
  go,
  prefs,
  setPrefs,
  hasBatch,
  hasFocus,
}: {
  page: PageId;
  go: (p: PageId) => void;
  prefs: Prefs;
  setPrefs: (patch: Partial<Prefs>) => void;
  hasBatch: boolean;
  hasFocus: boolean;
}) {
  const dark = isDarkPalette(prefs.palette);
  return (
    <header className="topbar">
      <a className="brand" href="#main">
        <Icon name="orbit" />
        <b>星轨</b>
        <span>分子筛选</span>
      </a>

      <nav className="steps" aria-label="主要步骤">
        {NAV.map((n) => {
          // 这一步还没有数据可看就标灰：点了只会看到空状态，先说清楚。
          const locked =
            (n.id === "results" && !hasBatch) ||
            (n.id === "molecule" && (!hasBatch || !hasFocus));
          return (
            <a
              key={n.id}
              href="#main"
              aria-current={page === n.id ? "page" : undefined}
              data-locked={locked}
              title={locked ? "先跑一批分子" : undefined}
              onClick={(e) => {
                e.preventDefault();
                go(n.id);
              }}
            >
              <Icon name={n.icon} />
              <span>{n.label}</span>
            </a>
          );
        })}
      </nav>

      <div className="right">
        {EXTRA.map((n) => (
          <button
            key={n.id}
            type="button"
            className="icon-btn"
            aria-pressed={page === n.id}
            onClick={() => go(n.id)}
            title={n.label}
          >
            <Icon name={n.icon} />
            <span className="lbl">{n.label}</span>
          </button>
        ))}
        <button
          type="button"
          className="icon-btn"
          onClick={() => setPrefs(flipPalette(prefs))}
          title={dark ? "切到浅色" : "切到深色"}
          aria-label={dark ? "切到浅色" : "切到深色"}
          aria-pressed={dark}
        >
          <Icon name={dark ? "sun" : "moon"} />
        </button>
      </div>
    </header>
  );
}

/* ---------------------------------------------------------------- 底栏 */

function StatusBar({
  boot,
  page,
}: {
  boot: Boot;
  page: PageId;
}) {
  const health = boot.data.health;
  const state = health?.ok ? (boot.failed ? "warn" : "ok") : "down";
  return (
    <footer className="statusbar">
      <span className="key" title={health?.ok ? "打分服务在跑" : "连不上打分服务"}>
        <i className="dot" data-s={state} />
        {health?.ok ? "服务在跑" : "连不上服务"}
      </span>
      {health?.ok ? (
        <>
          <span className="key">
            {String(health.models_loaded ?? health.models ?? "—")} 个模型
          </span>
          <span className="key">{String(health.targets ?? "—")} 个蛋白</span>
        </>
      ) : null}
      <span className="sp">
        {page === "results" ? SCALE_NOTE : "按 1 / 2 / 3 换页，? 看说明"}
      </span>
    </footer>
  );
}

/* ------------------------------------------------------------ 首屏加载 */

/**
 * 启动屏。
 *
 * 进度是**已完成的步数**，不是编出来的百分比 —— 一个假的进度条在卡住的时候
 * 还在动，那比没有更坏。每一步都有名字，所以出错能看出是哪一步。
 */
function BootScreen({ boot }: { boot: Boot }) {
  const R = 38;
  const C = 2 * Math.PI * R;
  const seconds = Math.floor(boot.elapsed / 1000);
  // 等过几秒才解释，否则热启动的用户会看到一句他用不上的话一闪而过。
  const slow = boot.elapsed > COLD_HINT_MS;
  return (
    <div className="boot">
      <svg className="ring" viewBox="0 0 84 84" role="img" aria-label="正在启动">
        <circle className="track" cx="42" cy="42" r={R} />
        <circle
          className="fill"
          cx="42"
          cy="42"
          r={R}
          strokeDasharray={C}
          strokeDashoffset={C * (1 - boot.progress)}
        />
      </svg>
      <div className="lbl">
        {slow ? `正在载入模型，已经 ${seconds} 秒` : "正在连上打分服务…"}
      </div>
      <div className="steps-list">
        {boot.steps.map((s) => (
          <div key={s.id} data-s={s.state}>
            <i>
              {s.state === "done"
                ? "✓"
                : s.state === "fail"
                  ? "!"
                  : s.state === "run"
                    ? "·"
                    : "○"}
            </i>
            {s.label}
            {s.detail ? ` — ${s.detail}` : ""}
          </div>
        ))}
      </div>
      <div style={{ width: 240 }}>
        <Progress value={boot.progress} label="启动进度" />
      </div>
      {slow ? (
        <p className="boot-why">
          第一次打开要把 236 MB 的模型读进内存，大约半分钟。
          之后每次打分都是几秒。
        </p>
      ) : null}
    </div>
  );
}
