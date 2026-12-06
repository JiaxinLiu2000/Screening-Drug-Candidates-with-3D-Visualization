/**
 * 外壳：顶栏、路由切换、启动屏、连不上、提示窗、全局快捷键。
 *
 * 页面是 hash 路由（lib/route.ts）下的 lazy 分片，每页一个；换页不做过渡动画，
 * 只在分片还没到的那一刻显示骨架（与页面同形，见 ui/skeletons.tsx）。
 *
 * 全局键：`/` 聚焦蛋白搜索框，`?` 去「怎么读」；在输入框里、有弹层时、带修饰键时
 * 不抢。
 */

import { Suspense, lazy, useEffect, useRef, useState, type ComponentType } from "react";
import { BootDataContext } from "./lib/bootData";
import { apiBase, healthProblem } from "./lib/api";
import { href, navigate, setRoutePreload, useRoute, type Route } from "./lib/route";
import { useStore } from "./lib/store";
import { COLD_HINT_MS, useBoot, type Boot } from "./lib/useBoot";
import { Button, CopyButton, Confirm, IconButton, Menu, Progress, Tip, Toasts, focusSearch } from "./ui/bits";
import { Decode } from "./ui/hud";
import { useT } from "./lib/i18n";
import { SHELL } from "./i18n/shell";
import { COMMON } from "./i18n/common";
import { rowId } from "./pages/workspace/model";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { Icon } from "./ui/Icon";
import { RhineMark, ScanRing, TickRuler, Watermark, Wordmark } from "./ui/Brand";
import { DocSkeleton, WorkspaceSkeleton } from "./ui/skeletons";

/* ---------------------------------------------------------------- 页面分片
   每页一块，首屏只付工作台的钱；3Dmol 跟着单体弹层走，不进首屏。 */
/**
 * 分片取到后存进 CHUNKS；lazy 的工厂命中缓存时同步交付。View Transition 要在回调
 * 返回时就拍到「新」画面，而 React.lazy 的工厂哪怕返回已 resolve 的 promise 也要等一个
 * 微任务，flushSync 会先渲染一帧骨架。同步 thenable 让 lazy 看到已 resolved、不挂起。
 */
type PageModule = { default: ComponentType };
const CHUNKS = new Map<string, PageModule>();

/**
 * 一次自愈刷新的闸门。
 *
 * 分片文件名带内容哈希，所以**重新构建会删掉这个标签页正在引用的那个文件**：
 * 开着页面的人下一次换页就撞上 404，看到的是「Workspace failed to render」，
 * 而他什么都没做错。取不到分片时重新加载一次就能拿到新的 index.html。
 *
 * 只准一次，而且记在 `sessionStorage` 里：分片是真的没了（构建坏了、文件没传
 * 上去）时，第二次仍然失败，那就必须把错误显示出来，而不是无休止地刷。
 */
const RELOADED = "orbit.chunk-reloaded";

/** 浏览器取不到分片时抛的那一个；分片自己执行时抛的错不长这样，必须照常显示。 */
const CHUNK_GONE = /dynamically imported module/i;

function chunk(id: string, load: () => Promise<PageModule>) {
  const fetchIt = (): Promise<PageModule> =>
    CHUNKS.has(id)
      ? Promise.resolve(CHUNKS.get(id) as PageModule)
      : load().then(
          (m) => {
            CHUNKS.set(id, m);
            return m;
          },
          (error: unknown) => {
            const gone = error instanceof TypeError && CHUNK_GONE.test(error.message);
            if (gone && sessionStorage.getItem(RELOADED) === null) {
              sessionStorage.setItem(RELOADED, id);
              location.reload();
            }
            throw error;
          },
        );
  const factory = (): Promise<PageModule> => {
    const hit = CHUNKS.get(id);
    if (!hit) return fetchIt();
    return { then: (resolve: (m: PageModule) => void) => resolve(hit) } as unknown as Promise<PageModule>;
  };
  return { fetchIt, Page: lazy(factory) };
}

const workspace = chunk("workspace", () => import("./pages/Workspace").then((m) => ({ default: m.WorkspacePage })));
const history = chunk("history", () => import("./pages/History").then((m) => ({ default: m.HistoryPage })));
const provenance = chunk("provenance", () => import("./pages/Provenance").then((m) => ({ default: m.ProvenancePage })));
const help = chunk("help", () => import("./pages/Help").then((m) => ({ default: m.HelpPage })));
const evidence = chunk("evidence", () => import("./pages/Evidence").then((m) => ({ default: m.EvidencePage })));

const WorkspacePage = workspace.Page;
const HistoryPage = history.Page;
const ProvenancePage = provenance.Page;
const HelpPage = help.Page;
const EvidencePage = evidence.Page;

/** 换页前把目标页的分片取下来（route.ts 的 View Transition 等它）。 */
function preloadRoute(route: Route): Promise<unknown> {
  switch (route.name) {
    case "workspace":
    case "molecule":
      return workspace.fetchIt();
    case "history":
      return history.fetchIt();
    case "provenance":
      return provenance.fetchIt();
    case "help":
      return help.fetchIt();
    case "evidence":
      return evidence.fetchIt();
  }
}
setRoutePreload(preloadRoute);

export default function App() {
  const boot = useBoot();
  const [seen] = useState<StampMap>(() => new Map());

  // 启动屏有的是空闲时间：趁等后端把模型读进内存，把工作台的分片先取下来，
  // 通过之后第一次渲染不闪骨架。
  useEffect(() => {
    void workspace.fetchIt();
  }, []);

  if (!boot.ready) return <BootScreen boot={boot} seen={seen} />;

  // 服务没起来就不画应用：一个画得出来却什么都算不了的界面，比一句清楚的
  // "连不上，这样做" 更让人困惑。
  if (!boot.data.health?.ok) return <DownScreen boot={boot} seen={seen} />;

  return (
    <BootDataContext.Provider value={boot.data}>
      <Shell boot={boot} />
    </BootDataContext.Provider>
  );
}

/* ---------------------------------------------------------------- 主壳 */

function Shell({ boot }: { boot: Boot }) {
  const route = useRoute();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  const m = useT(SHELL);
  // 工作台和它的单体弹层是同一页：弹层开关不是换页，不回顶、不抢焦点、不重挂载
  const page = route.name === "molecule" ? "workspace" : route.name;

  // 换页：回到顶部、把焦点交给 <main>（菜单里的链接点完会被卸载，不交的话焦点掉到
  // body，读屏用户就迷路了）。证据页内换节也不算换页（page 不变）。
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [page]);

  // 单体弹层的标题带分子编号：历史记录和标签页里才分得清看的是哪一个
  const titleIndex = route.name === "molecule" ? route.index : null;
  useEffect(() => {
    document.title =
      titleIndex === null
        ? route.name === "molecule"
          ? m.titles.workspace
          : m.titles[route.name]
        : m.titles.molecule(rowId(titleIndex));
  }, [route.name, titleIndex, m]);

  useGlobalKeys();

  const skeleton = page === "workspace" ? <WorkspaceSkeleton /> : <DocSkeleton />;

  return (
    <>
      <a className="skip" href="#main" onClick={(e) => {
        // href 是 hash 路由，不能让它改地址：直接聚焦主区域
        e.preventDefault();
        main.current?.focus();
      }}>
        {m.skip}
      </a>
      <TopBar boot={boot} />
      <main className="shell-main" id="main" tabIndex={-1} ref={main}>
        <ErrorBoundary
          key={page}
          where={m.pageNames[route.name]}
          onReset={() => navigate({ name: "workspace" })}
        >
          <Suspense fallback={skeleton}>
            <Routes route={route} />
          </Suspense>
        </ErrorBoundary>
      </main>
      <ShellFoot boot={boot} page={page} />
      <Toasts />
    </>
  );
}

/** 路由到页面。workspace 与 molecule 是同一页：弹层叠在工作台上，背后的列表不卸载。 */
function Routes({ route }: { route: Route }) {
  switch (route.name) {
    case "workspace":
    case "molecule":
      // 工作台自己根据 store 决定显示 空 / 跑中 / 有结果，并在 molecule 路由上叠弹层
      return <WorkspacePage />;
    case "history":
      return <HistoryPage />;
    case "provenance":
      return <ProvenancePage />;
    case "help":
      return <HelpPage />;
    case "evidence":
      return <EvidencePage />;
  }
}

/* ---------------------------------------------------------------- 页脚
   模板每页底部那一行：左边服务状态（真实的 health），中间刻度尺标出这是第几页，
   右边「POWERED BY RHINE LAB」。 */

const FOOT_PAGES = ["workspace", "history", "provenance", "help", "evidence"] as const;

function ShellFoot({ boot, page }: { boot: Boot; page: Route["name"] }) {
  const m = useT(SHELL);
  const health = boot.data.health;
  const state = health?.ok ? (boot.failed ? "degraded" : "ok") : "down";
  const at = Math.max(0, FOOT_PAGES.indexOf(page as (typeof FOOT_PAGES)[number]));
  return (
    <footer className="shell-foot">
      <div className="shell-foot-in">
        <span className="foot-state" data-s={state}>
          <i aria-hidden="true" />
          {state === "ok" ? m.footOnline : state === "degraded" ? m.footDegraded : m.healthDown}
        </span>
        <span className="foot-ruler">
          <span className="foot-page">
            {String(at + 1).padStart(2, "0")}
            <span aria-hidden="true"> / </span>
            <span className="vh">{m.footOf}</span>
            {String(FOOT_PAGES.length).padStart(2, "0")}
          </span>
          <TickRuler total={FOOT_PAGES.length - 1} at={at} />
        </span>
        <span className="foot-brand">
          {m.footPowered} <b translate="no">Rhine Lab</b>
          <i aria-hidden="true" />
        </span>
      </div>
    </footer>
  );
}

/* ---------------------------------------------------------------- 全局键 */

function useGlobalKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      // 有弹层时别动（#root 是 inert 的，键盘落在弹层里）
      if (document.body.dataset.lock !== undefined) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest("input, textarea, select, [contenteditable]")) return;

      if (e.key === "/") {
        const input = document.querySelector<HTMLInputElement>("[data-key-search]");
        if (input) {
          e.preventDefault();
          input.focus();
          input.select();
        }
      } else if (e.key === "?") {
        e.preventDefault();
        navigate({ name: "help" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/* ---------------------------------------------------------------- 顶栏 */

function TopBar({ boot }: { boot: Boot }) {
  const route = useRoute();
  const { batch, draft, prefs, togglePalette, clearBatch, forgetEverything, toast } = useStore();
  const [confirming, setConfirming] = useState(false);
  const dark = prefs.palette === "nightshift";
  const m = useT(SHELL);
  const c = useT(COMMON);
  const bar = useRef<HTMLElement>(null);
  const narrow = useNarrow();

  // 滚动后顶栏出现发丝线与不透明底色
  useEffect(() => {
    const onScroll = () => {
      if (window.scrollY > 8) bar.current?.setAttribute("data-scrolled", "");
      else bar.current?.removeAttribute("data-scrolled");
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const gene =
    batch?.targetGene ??
    batch?.targetId ??
    (draft.picked ? (boot.data.catalogue.byAccession[draft.picked]?.gene ?? draft.picked) : null);

  const health = boot.data.health;
  const state = health?.ok ? (boot.failed ? "degraded" : "ok") : "down";
  const healthText =
    state === "ok"
      ? m.healthOk(String(health?.models_loaded ?? health?.models ?? "—"), String(health?.targets ?? "—"))
      : state === "degraded"
        ? m.healthDegraded
        : m.healthDown;

  const is = (name: Route["name"]) => (route.name === name ? "page" : undefined);

  return (
    <header className="topbar" ref={bar}>
     <div className="topbar-in">
      <a className="brand" href={href({ name: "workspace" })} aria-label={m.brandHome}>
        <Wordmark sub={c.brandFull} />
      </a>

      {gene ? (
        <button
          type="button"
          className="tb-chip"
          // 历史页的行内蛋白 chip 带这个名字做形变，两处同名会让 VT 作废
          style={route.name === "history" ? undefined : { viewTransitionName: "vt-protein" }}
          aria-label={m.targetChip(gene)}
          onClick={() => {
            // 回到空工作台并聚焦搜索框。已跑的批次还在「跑过的」里。
            clearBatch();
            navigate({ name: "workspace" });
            focusSearch();
          }}
        >
          <span>{gene}</span>
          <Icon name="chevron-down" />
        </button>
      ) : null}

      <span className="spacer" />

      <a className="toplink toplink-ev" href={href({ name: "evidence", id: null })} aria-current={is("evidence")}>
        {m.evidenceLink}
      </a>

      <Tip text={healthText} align="end">
        <button type="button" className="hdot" data-s={state} aria-label={healthText}>
          <i />
        </button>
      </Tip>

      <IconButton icon={dark ? "sun" : "moon"} label={m.themeToggle} aria-pressed={dark} onClick={togglePalette} />

      <Menu
        label={m.menuLabel}
        trigger={<Icon name="more" />}
        items={[
          // 窄屏顶栏放不下「证据」链接，收进菜单；宽屏不重复
          ...(narrow
            ? [{ label: m.evidenceLink, icon: "evidence" as const, href: href({ name: "evidence", id: null }), current: route.name === "evidence" }]
            : []),
          { label: c.history, icon: "history", href: href({ name: "history" }), current: route.name === "history" },
          { label: c.provenance, icon: "models", href: href({ name: "provenance" }), current: route.name === "provenance" },
          { label: c.guide, icon: "help", href: href({ name: "help" }), current: route.name === "help" },
          { kind: "sep" },
          { label: m.menuClear, icon: "trash", tone: "danger", onSelect: () => setConfirming(true) },
          { kind: "sep" },
          {
            kind: "note",
            content: (
              <>
                <span className="hdot" data-s={state} aria-hidden="true">
                  <i />
                </span>
                {healthText}
              </>
            ),
          },
        ]}
      />

      <Confirm
        open={confirming}
        danger
        title={m.clearTitle}
        body={m.clearBody}
        confirmLabel={m.clearConfirm}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          forgetEverything();
          navigate({ name: "workspace" });
          toast("ok", m.cleared, 2600);
        }}
      />

      <LangToggle />
     </div>
    </header>
  );
}

/** <480px：顶栏收起「证据」链接。和 shell.css 的断点一致。 */
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia("(max-width: 479px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 479px)");
    const sync = () => setNarrow(mq.matches);
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return narrow;
}

/** 语言按钮：英文界面写「中文」，中文界面写「EN」。同一个 DOM 节点，切换后焦点不丢。 */
function LangToggle() {
  const { toggleLang } = useStore();
  const m = useT(SHELL);
  return (
    <button
      type="button"
      className="lang-toggle"
      data-lang-toggle=""
      aria-label={m.langToggleLabel}
      title={m.langToggleLabel}
      onClick={toggleLang}
    >
      {m.langToggleText}
    </button>
  );
}

/* ---------------------------------------------------------------- 启动序列 */

/** mm:ss.t 形式的时间戳。 */
const stamp = (ms: number) => {
  const t = Math.floor(ms / 100) / 10;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${(t % 60).toFixed(1).padStart(4, "0")}`;
};

/**
 * 「系统初始化」日志：真实的四个启动步骤逐行打印，时间戳是该步第一次变成
 * 进行中/完成/失败时距启动的毫秒数（不是编的）。进度是**已完成的步数**，
 * 不是编出来的百分比 —— 一个假的进度条在卡住的时候还在动，那比没有更坏。
 */
/** 每步第一次进入某状态时的启动毫秒数。App 持有，启动屏和连不上两处共用。 */
type StampMap = Map<string, number>;

function BootLog({ boot, seen }: { boot: Boot; seen: StampMap }) {
  const m = useT(SHELL);
  for (const st of boot.steps) {
    const key = `${st.id}:${st.state}`;
    if (st.state !== "wait" && !seen.has(key)) seen.set(key, boot.elapsed);
  }
  return (
    <ol className="boot-log">
      {boot.steps
        .filter((st) => st.state !== "wait" || boot.steps.some((o) => o.state === "run" || o.state === "done" || o.state === "fail"))
        .map((st) => {
          const at = seen.get(`${st.id}:${st.state}`) ?? seen.get(`${st.id}:run`) ?? 0;
          return (
            <li key={st.id + st.state} data-s={st.state}>
              <span className="ts">{stamp(at)}</span>
              <span>
                {m.steps[st.id as keyof typeof m.steps] ?? st.label}
                {st.detail ? (
                  <small>
                    <span className="sep"> · </span>
                    {st.detail}
                  </small>
                ) : null}
              </span>
              <span className="st">{m.stepStatus[st.state]}</span>
            </li>
          );
        })}
    </ol>
  );
}

/**
 * 启动屏：模板第一页的样子 —— 底部草绿渐变、巨型空心标、居中的无限标逐笔描出、
 * 字距撑开的「RHINE · LAB」、两侧细线夹住的进度条。日志是真实的四步。
 */
function BootScreen({ boot, seen }: { boot: Boot; seen: StampMap }) {
  const m = useT(SHELL);
  const seconds = Math.floor(boot.elapsed / 1000);
  // 等过几秒才解释，否则热启动的用户会看到一句他用不上的话一闪而过。
  const slow = boot.elapsed > COLD_HINT_MS;
  return (
    <div className="boot">
      <Watermark />
      <ScanRing className="boot-ring" />
      <div className="boot-card" role="status" aria-live="polite">
        <div className="boot-lockup" aria-hidden="true">
          <RhineMark draw />
          <span className="boot-word" translate="no">
            Rhine · Lab
          </span>
        </div>
        <h1>{slow ? m.bootLoading(seconds) : m.bootConnecting}</h1>
        <div className="boot-progress">
          <Progress value={boot.progress} label={m.bootProgress} />
        </div>
        <BootLog boot={boot} seen={seen} />
        {/* 一直占位，等慢了才显示：出现时卡片不会重新居中而跳一下 */}
        <p className="boot-why" style={{ visibility: slow ? "visible" : "hidden" }} aria-hidden={!slow}>
          {m.bootWhy}
        </p>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- 连不上 */

const START_COMMAND = "python run.py";

function DownScreen({ boot, seen }: { boot: Boot; seen: StampMap }) {
  const m = useT(SHELL);
  const c = useT(COMMON);
  const { prefs, togglePalette } = useStore();
  const dark = prefs.palette === "nightshift";
  const health = boot.data.health;
  // 下线的判断以 health 为准：日志里「连上打分服务」那一行要和标题说同一件事，
  // 不能标题说连不上、日志却是 OK
  const steps = boot.steps.map((s) =>
    s.id === "health" && !health?.ok
      ? { ...s, state: "fail" as const, detail: health ? healthProblem(health) : s.detail }
      : s,
  );
  return (
    <>
      <header className="topbar">
        <div className="topbar-in">
          <a className="brand" href={href({ name: "workspace" })} aria-label={m.brandPlain}>
            <Wordmark sub={c.brandFull} />
          </a>
          <span className="spacer" />
          <IconButton icon={dark ? "sun" : "moon"} label={m.themeToggle} aria-pressed={dark} onClick={togglePalette} />
          <LangToggle />
        </div>
      </header>
      <main className="shell-main" id="main">
        <section className="down card" aria-labelledby="down-title">
          <Watermark />
          <h1 id="down-title">
            <Decode text={m.downTitle} />
          </h1>
          <p>
            {health && health.state !== "unreachable" ? m.downNotReady : m.downNoReply(apiBase)}
          </p>
          <div className="codeline">
            <code>{START_COMMAND}</code>
            <CopyButton text={START_COMMAND} what={m.commandWhat} label={m.copyCommand} />
          </div>
          <BootLog boot={{ ...boot, steps }} seen={seen} />
          <div className="acts">
            <Button variant="primary" icon="refresh" onClick={boot.retry}>
              {c.retry}
            </Button>
          </div>
        </section>
      </main>
      <Toasts />
    </>
  );
}
