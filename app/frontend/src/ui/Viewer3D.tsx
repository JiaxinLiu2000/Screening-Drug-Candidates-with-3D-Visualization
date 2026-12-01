/**
 * 两个三维视图。
 *
 * 分子图回答"这是什么"，口袋图回答"为什么会黏住"。这是两个不同的问题，所以
 * 两个视图**必须同屏**，窄屏也不许砍掉其中一个 —— 砍掉不是变窄了，是变得不
 * 老实。窄屏下它们并排缩小，因为宽度才是那里富余的那根轴。
 *
 * **3Dmol 是按需加载的。** 它压缩后约 500 KB，占首屏包的大头，而三个页面里
 * 只有单体页用得上。`import("3dmol")` 把它切成一个独立 chunk，首屏不等它。
 *
 * **归因画成原子半径，不画成颜色。** 颜色已经被元素占用了，一个通道扛两个
 * 意思读者分不清；半透明光环试过并实测：3Dmol 的透明排序会把光环画在分子
 * 前面，整个分子被一团泡泡糊住。
 *
 * **用的是 `max_per_atom`，不是 `per_atom`。** 后者是 原子 × 终点 的矩阵；
 * 把矩阵当向量用，每个半径都成了 NaN，而 3Dmol 对 NaN 半径是**静默退回默认
 * 值** —— 图看起来完全正常，却不再携带任何归因。图注必须写明这是哪种聚合。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  getStructures,
  structureUrl,
  submitDock,
  waitForDock,
  type DockResult,
} from "../lib/api";
import { sanitizeSvg } from "../lib/svg";
import { Icon } from "./Icon";
import { Empty, Progress } from "./bits";

/** 3Dmol 的接口比它的类型声明窄得多，这里只写我们用到的那几个。 */
interface Viewer {
  addModel: (data: string, format: string) => unknown;
  setStyle: (sel: object, style: object) => void;
  addStyle: (sel: object, style: object) => void;
  zoomTo: (sel?: object) => void;
  zoom: (factor: number) => void;
  setBackgroundColor: (color: string) => void;
  render: () => void;
  clear: () => void;
  spin: (axis: string | boolean) => void;
  resize: () => void;
}

type Mol3D = {
  createViewer: (el: HTMLElement, cfg: object) => Viewer;
};

/**
 * 懒加载 3Dmol，整个应用只加载一次。
 *
 * 缓存的是 promise 而不是模块：两个视图会同时挂载，缓存模块的话两边都会看到
 * 还没填上的 null，于是各加载一次。
 */
let mol3dPromise: Promise<Mol3D> | null = null;
function loadMol3d(): Promise<Mol3D> {
  mol3dPromise ??= import("3dmol").then((m) => m as unknown as Mol3D);
  return mol3dPromise;
}

/**
 * 读当前配色的实际颜色值。
 *
 * 3Dmol 用 WebGL 画，它不认 CSS 变量，也**不认 `rgba(0,0,0,0)`** —— 给它一个
 * 带透明度的字符串，它会画成不透明的黑色（实测：两个视图都是纯黑底）。
 * 所以这里把配色的 `--bg-surface` 解析成具体值再传进去。
 *
 * 读的是 `document.documentElement`，因为主题和配色写在 `<html>` 的 data
 * 属性上；换配色时组件会重挂，于是颜色跟着变。
 */
function surfaceColor(): string {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue("--bg-surface")
    .trim();
  // 取不到就退回白色而不是黑色：浅色配色是默认，猜错成白底比猜错成黑底
  // 的后果小得多（黑底上 RDKit 的黑线完全看不见）。
  return value || "#ffffff";
}

/**
 * 元素色。
 *
 * 碳用当前配色的正文色，其余映射到图表令牌的色相 —— 字面红会和保留的危险色
 * 撞车（读者会以为那个原子"有问题"），而深色配色下写死的深灰碳骨架根本看不见。
 */
function elementColors(): Record<string, string> {
  const css = getComputedStyle(document.documentElement);
  const fg = css.getPropertyValue("--fg-default").trim() || "#303030";
  return { ...ELEMENT_COLORS, C: fg };
}

const ELEMENT_COLORS: Record<string, string> = {
  C: "#303030",
  N: "#3b6fb5",
  O: "#9c4f86",
  S: "#7a6a4c",
  F: "#17798f",
  Cl: "#4f8a4f",
  Br: "#8a5a2b",
  I: "#6b4fa0",
  P: "#b5762b",
};

/** "none" 和 "fail" 不是一回事：前者是"这个东西本来就没有"，后者是"该有却
    没取到"。两种混成一个灰框，读者学不到任何东西。 */
type LoadState = "idle" | "loading" | "ready" | "fail" | "none";

/**
 * 当前配色，换了就通知。
 *
 * 上面两个取色函数读的是 `<html>` 上算出来的 CSS 变量，而 React 不知道那个
 * 属性变了 —— 两个绘制 effect 的依赖里只有分子数据。实测：在单体页按下深浅
 * 切换，页面变白，两块画布仍是深蓝底配近白碳骨架，也就是白底白线。
 *
 * 这里用 MutationObserver 盯 `data-palette`，而不是去读 store：`src/ui` 下
 * 没有任何组件依赖 store，为一个全局 DOM 事实破例不值当。而且属性也可能由
 * `public/boot-palette.js` 在 React 启动之前写上，盯属性对两条路都管用。
 */
function usePaletteId(): string {
  const [id, setId] = useState(
    () => document.documentElement.dataset.palette ?? "",
  );
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setId(root.dataset.palette ?? "");
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["data-palette"] });
    sync();
    return () => observer.disconnect();
  }, []);
  return id;
}

/* ----------------------------------------------------------- 平面结构 */

/**
 * 二维结构图，自己一格。
 *
 * 原来它是叠在三维视图那个圆里的一个小方块（设计稿也是这么画的），实测看起来
 * 就是一张图压在另一张图上面，边界还切到圆弧 —— 两张图抢同一块地方，谁也没
 * 看清。它们回答的本来就是两个问题：「这个分子是什么」和「它长成什么形状」。
 */
export function FlatView({ svg }: { svg: string }) {
  const host = useRef<HTMLDivElement>(null);

  // 消毒后用 DOM 接口挂进去，不碰 innerHTML / dangerouslySetInnerHTML。
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    node.replaceChildren();
    const clean = sanitizeSvg(svg);
    if (clean.svg) node.appendChild(clean.svg);
  }, [svg]);

  return <div className="flat-card" ref={host} />;
}

/* ------------------------------------------------------- 投入的分子 */

export function MoleculeView({
  weights,
  nAtoms,
  molblock,
}: {
  /** `attribution.max_per_atom`。给 null 表示这个分子没有归因。 */
  weights: number[] | null;
  nAtoms: number;
  /**
   * 带三维坐标的 MOL/SDF 文本。
   *
   * **给 null 时这个视图不画三维，而是明说"没有三维构象"。**
   * 3Dmol 不会从 SMILES 算构象 —— 喂给它 `smi` 格式，它建出来的原子坐标
   * 全是 (0,0,0)，渲染成一个看不见的点，看起来就像"加载失败"。
   * 真实的构象要 RDKit 的 ETKDG（`docs/frontend/mockup/make_geometry.py` 里
   * 已经有这段代码），但 `/api/molecule` 目前不返回它。那是一个后端改动，
   * 已写进 docs/frontend/BACKEND_GAPS.md 交给项目方决定。
   */
  molblock: string | null;
}) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [state, setState] = useState<LoadState>("idle");
  const [reason, setReason] = useState<string | null>(null);
  const [spinning, setSpinning] = useState(false);
  const palette = usePaletteId();


  useEffect(() => {
    let cancelled = false;
    const node = host.current;
    if (!node) return;

    // 没有坐标就不要画。喂 SMILES 给 3Dmol 会得到一堆坐标全是 (0,0,0) 的
    // 原子 —— 画面上什么都没有，而读者会以为是加载失败。
    if (!molblock) {
      setState("none");
      setReason(
        "服务端目前只给平面结构。立体形状要另算（RDKit ETKDG），还没接进这条路。左边那张平面图是真的。",
      );
      return;
    }

    setState("loading");
    setReason(null);

    const build = async () => {
      const mol3d = await loadMol3d();
      if (cancelled || !host.current) return;
      const colors = elementColors();
      host.current.replaceChildren();
      const v = mol3d.createViewer(host.current, {
        backgroundColor: surfaceColor(),
        antialias: true,
      });
      viewer.current = v;
      v.addModel(molblock, "sdf");
      v.setStyle(
        {},
        {
          stick: { radius: 0.12, colorscheme: { prop: "elem", map: colors } },
          sphere: { radius: 0.26, colorscheme: { prop: "elem", map: colors } },
        },
      );
      // 归因：半径按权重缩放。权重数和原子数对不上就整个不画 —— 错位的归因
      // 比没有归因坏得多，它会把读者的注意力引到错的原子上。
      if (weights && weights.length === nAtoms) {
        const max = Math.max(...weights, 1e-9);
        weights.forEach((w, i) => {
          const scaled = 0.26 + (w / max) * 0.5;
          v.addStyle(
            { serial: i },
            {
              sphere: {
                radius: scaled,
                colorscheme: { prop: "elem", map: colors },
              },
            },
          );
        });
      }
      v.zoomTo();
      v.render();
      if (!cancelled) setState("ready");
    };

    build().catch((err: unknown) => {
      if (cancelled) return;
      setState("fail");
      setReason(
        err instanceof ApiError ? err.advice : "三维渲染器没载入，平面结构图不受影响。",
      );
    });

    return () => {
      cancelled = true;
      viewer.current?.clear();
      viewer.current = null;
    };
    // `palette` 在依赖里：换配色要重画，否则碳骨架还是上一套配色的颜色。
    // 这里重画不花网络 —— 构象是 prop，3Dmol 也已经加载过了。
  }, [molblock, weights, nAtoms, palette]);

  const toggleSpin = useCallback(() => {
    const v = viewer.current;
    if (!v) return;
    setSpinning((on) => {
      v.spin(on ? false : "y");
      return !on;
    });
  }, []);

  return (
    <div className="orb">
      <div className="host" ref={host} />
      {state !== "ready" ? (
        <div className="v3-cover" data-kind={state}>
          {state === "fail" ? (
            <Empty
              icon="warn"
              kind="warn"
              title="三维图没画出来"
              body={reason ?? undefined}
            />
          ) : state === "none" ? (
            <Empty
              icon="molecule"
              title="这个分子还没有立体形状"
              body={reason ?? undefined}
            />
          ) : (
            <div className="v3-load">
              <Progress value={null} label="正在摆放原子" />
              <span>正在摆放原子…</span>
            </div>
          )}
        </div>
      ) : null}
      <div className="tools" hidden={state !== "ready"}>
        <button
          type="button"
          onClick={toggleSpin}
          aria-pressed={spinning}
          aria-label={spinning ? "停止旋转" : "自动旋转"}
          title={spinning ? "停止旋转" : "自动旋转"}
        >
          <Icon name="refresh" />
        </button>
        <button
          type="button"
          onClick={() => {
            viewer.current?.zoomTo();
            viewer.current?.render();
          }}
          aria-label="回到初始视角"
          title="回到初始视角"
        >
          <Icon name="orbit" />
        </button>
      </div>
    </div>
  );
}

/* --------------------------------------------------------- 口袋 */

/**
 * 口袋：为什么会黏住。
 *
 * 默认画的是**实验解出的共晶结构**：受体加它自己的晶体配体。给了 `smiles`
 * 时多一个按钮，可以把**被查询的那个分子**真的对接进去 —— AutoDock Vina，
 * 实测约 47 秒，所以是按一下才跑的任务，不在打开页面的路径上。
 *
 * 两种配体必须一眼能分清：晶体配体是参照，对接姿势是预测。把前者说成"你投
 * 入的分子"是这个面板最容易撒的谎，所以图注跟着当前显示的东西走。
 */
export function PocketView({
  smiles,
  onPose,
}: {
  smiles?: string;
  /** 对接出姿势（或换分子清掉）时告诉调用方，好让图注跟着变。 */
  onPose?: (pose: DockResult | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [state, setState] = useState<LoadState>("idle");
  const [reason, setReason] = useState<string | null>(null);
  const [list, setList] = useState<{ pdb_id: string }[]>([]);
  const [chosen, setChosen] = useState<string>("");
  const palette = usePaletteId();
  /** 对接出来的姿势。null = 还没对接，显示晶体配体。 */
  const [pose, setPose] = useState<DockResult | null>(null);
  const [docking, setDocking] = useState(false);
  const [dockSeconds, setDockSeconds] = useState(0);
  const [dockError, setDockError] = useState<string | null>(null);
  const dockAbort = useRef<AbortController | null>(null);

  // 换分子就把上一个分子的姿势丢掉。留着它等于把 A 的对接结果贴在 B 的口袋
  // 里 —— 和"实测值跟错分子"是同一类错误。
  useEffect(() => {
    setPose(null);
    onPose?.(null);
    setDockError(null);
  }, [smiles]);

  useEffect(() => {
    const controller = new AbortController();
    setState("loading");
    getStructures({ signal: controller.signal })
      .then((r) => {
        setList(r.structures);
        if (r.structures.length === 0) {
          setState("fail");
          setReason("没有准备好的受体结构，所以画不出「为什么会黏住」。打分照常。");
        } else {
          setChosen(r.structures[0].pdb_id);
        }
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.kind === "aborted") return;
        setState("fail");
        setReason(err instanceof ApiError ? err.advice : "读不到结构清单");
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!chosen) return;
    const controller = new AbortController();
    let cancelled = false;
    setState("loading");

    const build = async () => {
      const [mol3d, receptor, ligand] = await Promise.all([
        loadMol3d(),
        fetch(structureUrl(chosen, "receptor"), {
          signal: controller.signal,
          credentials: "omit",
        }).then((r) => {
          if (!r.ok) throw new ApiError("server", `受体文件读不到：HTTP ${r.status}`);
          return r.text();
        }),
        fetch(structureUrl(chosen, "ligand"), {
          signal: controller.signal,
          credentials: "omit",
        }).then((r) => {
          if (!r.ok) throw new ApiError("server", `配体文件读不到：HTTP ${r.status}`);
          return r.text();
        }),
      ]);
      if (cancelled || !host.current) return;
      const colors = elementColors();
      host.current.replaceChildren();
      const v = mol3d.createViewer(host.current, {
        backgroundColor: surfaceColor(),
        antialias: true,
      });
      viewer.current = v;
      v.addModel(receptor, "pdb");
      // 线框 + 淡卡通：口袋要看清侧链朝向，卡通带会把侧链整个藏起来。
      // 线框用正文色，不用 whiteCarbon —— 浅色配色下那是白线画在白底上。
      v.setStyle({}, { line: { color: colors.C, opacity: 0.45 } });
      v.addStyle({}, { cartoon: { color: "spectrum", opacity: 0.22 } });
      // 配体：有对接姿势就画它，没有就画晶体配体。两者只会出现一个 —— 同时
      // 画两根棍子，读者分不出哪根是预测、哪根是参照。
      v.addModel(pose ? pose.molblock : ligand, "sdf");
      v.setStyle(
        { model: 1 },
        { stick: { radius: 0.17, colorscheme: { prop: "elem", map: colors } } },
      );
      v.zoomTo({ model: 1 });
      v.zoom(0.75);
      v.render();
      if (!cancelled) setState("ready");
    };

    build().catch((err: unknown) => {
      if (cancelled) return;
      if (err instanceof DOMException && err.name === "AbortError") return;
      setState("fail");
      setReason(err instanceof ApiError ? err.advice : "口袋结构没画出来");
    });

    return () => {
      cancelled = true;
      controller.abort();
      viewer.current?.clear();
      viewer.current = null;
    };
    // `pose` 在依赖里：对接完要重画。重画会重新 fetch 受体，这一次是值得的 ——
    // 整个 3Dmol 场景要换掉一个模型，而它没有"替换第 n 个模型"的接口。
  }, [chosen, pose]);

  /**
   * 换配色时只重新上色，不重新下载。
   *
   * 这个视图的受体和配体是 fetch 来的，把 `palette` 塞进上面那个 effect 的
   * 依赖会让每次切深浅都重拉两个结构文件。模型已经在 viewer 里了，重设底色
   * 和样式就够。
   *
   * 模型序号是约定好的：0 是受体，1 是配体，和上面添加的顺序一致。
   */
  useEffect(() => {
    const v = viewer.current;
    if (!v || state !== "ready") return;
    const colors = elementColors();
    v.setBackgroundColor(surfaceColor());
    v.setStyle({}, { line: { color: colors.C, opacity: 0.45 } });
    v.addStyle({}, { cartoon: { color: "spectrum", opacity: 0.22 } });
    v.setStyle(
      { model: 1 },
      { stick: { radius: 0.17, colorscheme: { prop: "elem", map: colors } } },
    );
    v.render();
  }, [palette, state]);

  /** 真的把这个分子对接进去。约 47 秒，所以带进度和取消。 */
  const runDock = useCallback(async () => {
    if (!smiles || !chosen) return;
    const controller = new AbortController();
    dockAbort.current = controller;
    setDocking(true);
    setDockError(null);
    setDockSeconds(0);
    try {
      const started = await submitDock(smiles, chosen, {
        signal: controller.signal,
      });
      const done = await waitForDock(
        started.job_id,
        (ms) => setDockSeconds(Math.round(ms / 1000)),
        { signal: controller.signal },
      );
      if (done.status === "error" || !done.result) {
        setDockError(done.error ?? "对接失败。");
        return;
      }
      setPose(done.result);
      onPose?.(done.result);
    } catch (err) {
      if (err instanceof ApiError && err.kind === "aborted") return;
      setDockError(err instanceof ApiError ? err.advice : "对接没跑起来。");
    } finally {
      setDocking(false);
      dockAbort.current = null;
    }
  }, [smiles, chosen]);

  // 组件卸载时把还在跑的对接取消掉，否则换页之后后台还占着一分钟 CPU。
  useEffect(() => () => dockAbort.current?.abort(), []);

  return (
    <div className="orb">
      <div className="host" ref={host} />
      {state !== "ready" ? (
        <div className="v3-cover">
          {state === "fail" ? (
            <Empty
              icon="warn"
              kind="warn"
              title="口袋图没画出来"
              body={reason ?? undefined}
            />
          ) : (
            <div className="v3-load">
              <Progress value={null} label="正在取结构" />
              <span>正在取实验结构…</span>
            </div>
          )}
        </div>
      ) : null}
      {list.length > 1 ? (
        <div className="tools">
          <select
            value={chosen}
            onChange={(e) => setChosen(e.target.value)}
            aria-label="换一个结构"
          >
            {list.map((s) => (
              <option key={s.pdb_id} value={s.pdb_id}>
                {s.pdb_id}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {smiles && state === "ready" ? (
        <div className="dock-bar">
          {docking ? (
            <>
              <span>对接中 · {dockSeconds} 秒</span>
              <button type="button" onClick={() => dockAbort.current?.abort()}>
                取消
              </button>
            </>
          ) : pose ? (
            <span
              title={`AutoDock Vina ${pose.vina_version}，穷举度 ${pose.exhaustiveness}，种子 ${pose.seed}，${pose.n_poses} 个姿势里最好的那个`}
            >
              对接分数 <b>{pose.vina_score.toFixed(2)}</b> kcal/mol
            </span>
          ) : (
            <button type="button" onClick={() => void runDock()}>
              把这个分子对接进去（约 47 秒）
            </button>
          )}
        </div>
      ) : null}
      {dockError ? <div className="dock-bar err">{dockError}</div> : null}
    </div>
  );
}
