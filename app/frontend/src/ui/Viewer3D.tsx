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
  fetchPoseAsset,
  getStructures,
  structureUrl,
  type DockResult,
  type PredictedPose,
} from "../lib/api";
import {
  cancelDock,
  clearFailure,
  peekDock,
  peekRunning,
  startDock,
  watchFailure,
} from "../lib/dock";
import { sanitizeSvg } from "../lib/svg";
import { Icon, type IconName } from "./Icon";
import { Empty, Progress } from "./bits";

/** 3Dmol 的接口比它的类型声明窄得多，这里只写我们用到的那几个。 */
interface Viewer {
  addModel: (data: string, format: string) => unknown;
  setStyle: (sel: object, style: object) => void;
  addStyle: (sel: object, style: object) => void;
  addLabel: (text: string, options: object, sel?: object) => unknown;
  removeAllLabels: () => void;
  zoomTo: (sel?: object) => void;
  zoom: (factor: number) => void;
  setBackgroundColor: (color: string) => void;
  render: () => void;
  clear: () => void;
  spin: (axis: string | boolean) => void;
  resize: () => void;
  addSurface: (type: unknown, style: object, sel?: object, allsel?: object) => unknown;
  removeAllSurfaces: () => void;
  selectedAtoms: (sel: object) => Atom[];
}

/** 3Dmol 的原子。只写我们读的那几个字段。 */
interface Atom {
  x: number;
  y: number;
  z: number;
  chain: string;
  resi: number;
  index: number;
}

/** 3Dmol 的模块级开关。 */
interface Mol3DNS {
  /**
   * 画表面时不用 web worker。
   *
   * 默认的并行路径里是 `new Worker($3Dmol.SurfaceWorker)` —— 它要一个全局
   * `$3Dmol`，而我们是 ESM 动态 import，没有那个全局。抛出来的异常落在
   * promise 里被吞掉：表面**静默地画不出来**，画面上只剩配体，没有任何报错。
   * 同步算 2497 个原子不到一秒，"只看口袋附近"时只有几十个。
   */
  setSyncSurface: (on: boolean) => void;
}

type Mol3D = Mol3DNS & {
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

/* ------------------------------------------------------ 显示设定 */

/**
 * 显示设定记在 localStorage 里。
 *
 * 换一个分子就把"刚调好的看法"忘掉，等于每看一个分子都要重调一遍。写进
 * localStorage 而不是 store：这是看图的偏好，不是这批筛选的结果，不该跟着
 * 一批数据一起被清掉。
 */
function useStickyView<T extends object>(
  key: string,
  fallback: T,
): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(`orbit.view.${key}`);
      // 存下来的键可能来自旧版本，所以是"在默认值上覆盖"，不是直接采信。
      return raw ? { ...fallback, ...(JSON.parse(raw) as object) } : fallback;
    } catch {
      return fallback;
    }
  });
  const set = useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(`orbit.view.${key}`, JSON.stringify(next));
      } catch {
        // 隐私模式下写不进去。偏好丢了无所谓，图照常画。
      }
    },
    [key],
  );
  return [value, set];
}

interface SkinOption<T extends string> {
  id: T;
  icon: IconName;
  label: string;
}

/** 一组互斥的显示方式。图标为主，名字进 tooltip —— 角标里放不下文字。 */
function ViewToggle<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly SkinOption<T>[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <span className="seg" role="group">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          aria-pressed={value === o.id}
          aria-label={o.label}
          title={o.label}
        >
          <Icon name={o.icon} />
        </button>
      ))}
    </span>
  );
}

/* ------------------------------------------------------- 投入的分子 */

type MolSkin = "ball" | "stick" | "space";

const MOL_SKINS = [
  { id: "ball", icon: "molecule", label: "球棍：看得清每个原子" },
  { id: "stick", icon: "ring-dashed", label: "棍：只看骨架怎么连" },
  { id: "space", icon: "shield", label: "空间填充：看这个分子多大一团" },
] as const satisfies readonly SkinOption<MolSkin>[];

export interface MolShow {
  skin: MolSkin;
  /** 球的半径按归因缩放。 */
  attribution: boolean;
}

const MOL_DEFAULT: MolShow = { skin: "ball", attribution: true };

/**
 * 按当前设定画分子。
 *
 * 归因只有球棍模式画得出来 —— 它是用球的半径表达的。棍和空间填充里没有可变
 * 的半径，所以那两种模式下归因是**真的看不到**，图注必须跟着改口，不能继续
 * 写"球越大 = …"。
 */
function paintMolecule(
  v: Viewer,
  show: MolShow,
  weights: number[] | null,
  highlighted: number[],
  nAtoms: number,
) {
  const colors = elementColors();
  const scheme = { colorscheme: { prop: "elem", map: colors } };

  // 每次重画都先清掉上一轮的序号。标签不是样式，setStyle 不会替换它们，
  // 不清就会在换配色、换画法时越叠越厚。
  v.removeAllLabels();
  // 序号：只标 2D 图上同样标了琥珀色的那几个原子，其余不标，免得 3D 里一片
  // 数字。权重数和原子数对不上时序号同样不可信，一并不画。
  if (weights && weights.length === nAtoms) {
    for (const i of highlighted) {
      v.addLabel(
        String(i),
        {
          fontSize: 12,
          fontColor: colors.C,
          backgroundColor: surfaceColor(),
          backgroundOpacity: 0.85,
          borderColor: colors.C,
          borderThickness: 1,
          showBackground: true,
          inFront: true,
          alignment: "center",
        },
        { serial: i },
      );
    }
  }

  if (show.skin === "space") {
    v.setStyle({}, { sphere: { ...scheme } });
    return;
  }
  if (show.skin === "stick") {
    v.setStyle({}, { stick: { radius: 0.14, ...scheme } });
    return;
  }

  v.setStyle(
    {},
    { stick: { radius: 0.12, ...scheme }, sphere: { radius: 0.26, ...scheme } },
  );
  // 归因：半径按权重缩放。权重数和原子数对不上就整个不画 —— 错位的归因比没
  // 有归因坏得多，它会把读者的注意力引到错的原子上。
  if (show.attribution && weights && weights.length === nAtoms) {
    const max = Math.max(...weights, 1e-9);
    weights.forEach((w, i) => {
      v.addStyle(
        { serial: i },
        { sphere: { radius: 0.26 + (w / max) * 0.5, ...scheme } },
      );
    });
  }
}

export function MoleculeView({
  weights,
  highlighted,
  nAtoms,
  molblock,
  onMode,
}: {
  /** `attribution.max_per_atom`。给 null 表示这个分子没有归因。 */
  weights: number[] | null;
  /**
   * 2D 图上被标成琥珀色的原子序号（`attribution.highlighted_atoms`）。
   * 这里在同样的原子旁边写上同一个序号，读者才能把两张图对起来。
   */
  highlighted: number[];
  nAtoms: number;
  /**
   * RDKit 自己摆出来的构象（带三维坐标的 MOL/SDF 文本）。
   *
   * **给 null 时这个视图不画三维，而是明说"没有三维构象"。**
   * 3Dmol 不会从 SMILES 算构象 —— 喂给它 `smi` 格式，它建出来的原子坐标
   * 全是 (0,0,0)，渲染成一个看不见的点，看起来就像"加载失败"。
   */
  molblock: string | null;
  /** 显示设定变了就告诉调用方，好让图注跟着改口。 */
  onMode?: (mode: MolShow) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [state, setState] = useState<LoadState>("idle");
  const [reason, setReason] = useState<string | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [show, setShow] = useStickyView("mol", MOL_DEFAULT);
  const palette = usePaletteId();

  // 图注要跟着画法走：关了归因还写"球越大 = …"就是在撒谎。
  useEffect(() => onMode?.(show), [show, onMode]);

  useEffect(() => {
    let cancelled = false;
    const node = host.current;
    if (!node) return;

    // 没有坐标就不要画。喂 SMILES 给 3Dmol 会得到一堆坐标全是 (0,0,0) 的
    // 原子 —— 画面上什么都没有，而读者会以为是加载失败。
    if (!molblock) {
      setState("none");
      setReason("后端没能为这个分子算出三维构象。左边那张平面图是真的。");
      return;
    }

    setState("loading");
    setReason(null);

    const build = async () => {
      const mol3d = await loadMol3d();
      if (cancelled || !host.current) return;
      host.current.replaceChildren();
      const v = mol3d.createViewer(host.current, {
        backgroundColor: surfaceColor(),
        antialias: true,
      });
      viewer.current = v;
      v.addModel(molblock, "sdf");
      paintMolecule(v, show, weights, highlighted, nAtoms);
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
    // `palette` 在依赖里：换配色要重画。这里重画不花网络 —— 构象是 prop，
    // 3Dmol 也已经加载过了。`show` **不**在：换画法要是把 viewer 拆了重建，
    // 用户转到的角度和缩放会被扔掉，而 `spinning` 还停在 true —— 按钮写着
    // "停止旋转"，新的 viewer 却根本没在转。只重刷样式。
  }, [molblock, weights, highlighted, nAtoms, palette]);

  useEffect(() => {
    const v = viewer.current;
    if (!v || state !== "ready") return;
    paintMolecule(v, show, weights, highlighted, nAtoms);
    v.render();
  }, [show, state, weights, highlighted, nAtoms]);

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
        <ViewToggle
          options={MOL_SKINS}
          value={show.skin}
          onChange={(skin) => setShow({ ...show, skin })}
        />
        <button
          type="button"
          onClick={() => setShow({ ...show, attribution: !show.attribution })}
          aria-pressed={show.attribution}
          aria-label={show.attribution ? "关掉归因大小" : "用大小表示归因"}
          title={
            weights && weights.length === nAtoms
              ? show.attribution
                ? "关掉归因：所有原子一样大"
                : "打开归因：球越大，遮住它预测变得越多"
              : "这个分子没有归因"
          }
          disabled={!weights || weights.length !== nAtoms}
        >
          <Icon name={show.attribution ? "eye" : "eye-off"} />
        </button>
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

type PocketSkin = "line" | "cartoon" | "surface";

const POCKET_SKINS = [
  { id: "line", icon: "ring-dashed", label: "线框：看得见每根侧链" },
  { id: "cartoon", icon: "orbit", label: "卡通：看二级结构" },
  { id: "surface", icon: "shield", label: "表面：看口袋的形状" },
] as const satisfies readonly SkinOption<PocketSkin>[];

interface PocketShow {
  skin: PocketSkin;
  /** 只画配体 5 Å 以内的残基。整条链画出来是一团面条，口袋反而看不见。 */
  nearOnly: boolean;
}

const POCKET_DEFAULT: PocketShow = { skin: "line", nearOnly: false };

/**
 * 配体 `distance` Å 以内那些残基的全部原子序号。
 *
 * 按**整个残基**收，不是按单个原子：只留落在球里的那几个原子，侧链会被从中
 * 间切断，画出来是一堆断棍，比整条链还难读。
 *
 * 一个残基最多比一次 —— 第一个够近的原子就定下整个残基。
 */
function pocketResidues(v: Viewer, distance: number): number[] {
  const ligand = v.selectedAtoms({ model: 1 });
  const receptor = v.selectedAtoms({ model: 0 });
  const limit = distance * distance;
  const near = new Set<string>();

  for (const a of receptor) {
    const key = `${a.chain}\u0000${a.resi}`;
    if (near.has(key)) continue;
    for (const b of ligand) {
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const dz = a.z - b.z;
      if (dx * dx + dy * dy + dz * dz <= limit) {
        near.add(key);
        break;
      }
    }
  }

  return receptor
    .filter((a) => near.has(`${a.chain}\u0000${a.resi}`))
    .map((a) => a.index);
}

/**
 * 按当前设定给口袋上色。
 *
 * 单独拎出来是因为有两个调用点（建场景、换设定），而这两处以前各写一份样式，
 * 两份要手动保持一致。
 *
 * 模型序号：0 受体，1 配体。
 */
function paintPocket(v: Viewer, mol3d: Mol3D, show: PocketShow) {
  const colors = elementColors();
  // 只看口袋附近：自己算距离，不用 3Dmol 的 `within`。它的子选择是**模型内**
  // 的（GLModel.ts：`this.selectedAtoms(sel.within.sel, this.atoms)`），所以在
  // 受体模型里写 `{model: 1}` 一个原子都匹配不到 —— 整条链会无声无息地消失。
  const receptor = show.nearOnly
    ? { model: 0, index: pocketResidues(v, 5) }
    : { model: 0 };

  v.removeAllSurfaces();
  v.setStyle({ model: 0 }, {});

  if (show.skin === "line") {
    // 线框用正文色，不用 whiteCarbon —— 浅色配色下那是白线画在白底上。
    v.setStyle(receptor, { line: { color: colors.C, opacity: 0.45 } });
    if (!show.nearOnly) {
      v.addStyle({ model: 0 }, { cartoon: { color: "spectrum", opacity: 0.22 } });
    }
  } else if (show.skin === "cartoon") {
    v.setStyle({ model: 0 }, { cartoon: { color: "spectrum", opacity: 0.9 } });
    if (show.nearOnly) {
      v.addStyle(receptor, {
        stick: { radius: 0.1, colorscheme: { prop: "elem", map: colors } },
      });
    }
  } else {
    v.setStyle({ model: 0 }, { cartoon: { color: "spectrum", opacity: 0.25 } });
    mol3d.setSyncSurface(true);
    v.addSurface("VDW", { opacity: 0.72, color: colors.C }, receptor);
  }

  // 配体永远是实心棍子，压在任何受体样式之上：它才是这张图要说的东西。
  v.setStyle(
    { model: 1 },
    { stick: { radius: 0.17, colorscheme: { prop: "elem", map: colors } } },
  );
}

/**
 * 口袋：为什么会黏住。
 *
 * 打开就开始把**被查询的那个分子**对接进这个口袋 —— AutoDock Vina，实测约
 * 47 秒。不用再点一次：第一步那一下已经表达了意图，调度和缓存在
 * `lib/dock.ts`，结果页在用户还看着环的时候就替这个分子开跑了。
 *
 * 对接好之前画的是**实验解出的共晶结构**：受体加它自己的晶体配体。两种配体
 * 必须一眼能分清：晶体配体是参照，对接姿势是预测。把前者说成"你投入的分子"
 * 是这个面板最容易撒的谎，所以图注跟着当前显示的东西走。
 */
export function PocketView({
  smiles,
  onPose,
  onDocking,
}: {
  smiles?: string;
  /** 对接出姿势（或换分子清掉）时告诉调用方，好让图注跟着变。 */
  onPose?: (pose: DockResult | null) => void;
  /** 是否正在对接。取消之后图注不能还写着"正在对接"。 */
  onDocking?: (running: boolean) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const mol3dRef = useRef<Mol3D | null>(null);
  const [state, setState] = useState<LoadState>("idle");
  const [reason, setReason] = useState<string | null>(null);
  const [list, setList] = useState<{ pdb_id: string }[]>([]);
  const [chosen, setChosen] = useState<string>("");
  const palette = usePaletteId();
  /** 对接出来的姿势。null = 还没对接好，显示晶体配体。 */
  const [pose, setPose] = useState<DockResult | null>(null);
  const [dockError, setDockError] = useState<string | null>(null);
  /** 对接开跑的时刻。null = 没在跑。 */
  const [dockStartedAt, setDockStartedAt] = useState<number | null>(null);
  // 一处派生，不在十个写入点各通知一次 —— 那种写法迟早漏掉一个。
  useEffect(() => onDocking?.(dockStartedAt !== null), [dockStartedAt, onDocking]);
  const [now, setNow] = useState(() => Date.now());
  const [show, setShow] = useStickyView("pocket", POCKET_DEFAULT);
  const [spinning, setSpinning] = useState(false);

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

  /**
   * 对接：自动开始，不用再点一次。
   *
   * 调度在 `lib/dock.ts` 里。结果页在用户还看着环的时候就已经替这个分子开跑
   * 了，所以这里多半是接手一个跑了一半的任务，而不是从零起。缓存按
   * (分子, 受体) 存，回头再看同一个分子立刻出图。
   */
  useEffect(() => {
    if (!smiles || !chosen) return;
    const cached = peekDock(smiles, chosen);
    setPose(cached ?? null);
    onPose?.(cached ?? null);
    setDockError(null);
    clearFailure(smiles, chosen);
    if (cached) {
      setDockStartedAt(null);
      return;
    }

    const stop = startDock(smiles, chosen, {
      onDone: (p) => {
        setPose(p);
        onPose?.(p);
        setDockStartedAt(null);
      },
      onGone: () => setDockStartedAt(null),
    });
    const unwatch = watchFailure(smiles, chosen, (m) => {
      setDockError(m);
      setDockStartedAt(null);
    });
    setDockStartedAt(peekRunning(smiles, chosen));
    return () => {
      stop();
      unwatch();
    };
    // `onPose` 不在依赖里：父组件每次渲染都给一个新函数，放进去会让对接每渲
    // 染一次就重订阅一次。
  }, [smiles, chosen]);

  // 秒表。只在跑的时候走，停了就不再每秒唤醒 React。
  useEffect(() => {
    if (dockStartedAt === null) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [dockStartedAt]);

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
      mol3dRef.current = mol3d;
      host.current.replaceChildren();
      const v = mol3d.createViewer(host.current, {
        backgroundColor: surfaceColor(),
        antialias: true,
      });
      viewer.current = v;
      v.addModel(receptor, "pdb");
      // 配体：有对接姿势就画它，没有就画晶体配体。两者只会出现一个 —— 同时
      // 画两根棍子，读者分不出哪根是预测、哪根是参照。
      v.addModel(pose ? pose.molblock : ligand, "sdf");
      paintPocket(v, mol3d, show);
      v.zoomTo({ model: 1 });
      v.zoom(0.75);
      v.render();
      // 对接完会把 viewer 整个重建，新的那个没在转。不跟着清掉的话，按钮会
      // 一直写着"停止旋转"而画面纹丝不动。
      setSpinning(false);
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
    // `pose` 在依赖里：对接完要重画。`show` 不在：换显示方式只重刷样式，不
    // 该重新下载两个结构文件。
  }, [chosen, pose]);

  /**
   * 换配色或换显示方式时只重刷样式，不重新下载。
   *
   * 模型序号是约定好的：0 是受体，1 是配体，和上面添加的顺序一致。
   */
  useEffect(() => {
    const v = viewer.current;
    const mol3d = mol3dRef.current;
    if (!v || !mol3d || state !== "ready") return;
    v.setBackgroundColor(surfaceColor());
    paintPocket(v, mol3d, show);
    v.render();
  }, [palette, state, show]);

  const toggleSpin = useCallback(() => {
    const v = viewer.current;
    if (!v) return;
    setSpinning((on) => {
      v.spin(on ? false : "y");
      return !on;
    });
  }, []);

  const retry = useCallback(() => {
    if (!smiles || !chosen) return;
    setDockError(null);
    clearFailure(smiles, chosen);
    startDock(smiles, chosen, {
      onDone: (p) => {
        setPose(p);
        onPose?.(p);
        setDockStartedAt(null);
      },
      onGone: () => setDockStartedAt(null),
    });
    setDockStartedAt(peekRunning(smiles, chosen));
  }, [smiles, chosen]);

  const elapsed =
    dockStartedAt === null
      ? 0
      : Math.max(0, Math.round((now - dockStartedAt) / 1000));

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
      <div className="tools" hidden={state !== "ready"}>
        {list.length > 1 ? (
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
        ) : null}
        <ViewToggle
          options={POCKET_SKINS}
          value={show.skin}
          onChange={(skin) => setShow({ ...show, skin })}
        />
        <button
          type="button"
          onClick={() => setShow({ ...show, nearOnly: !show.nearOnly })}
          aria-pressed={show.nearOnly}
          aria-label={show.nearOnly ? "显示整条链" : "只看口袋附近 5 Å"}
          title={show.nearOnly ? "显示整条链" : "只看口袋附近 5 Å"}
        >
          <Icon name="filter" />
        </button>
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
            viewer.current?.zoomTo({ model: 1 });
            viewer.current?.zoom(0.75);
            viewer.current?.render();
          }}
          aria-label="回到初始视角"
          title="回到初始视角"
        >
          <Icon name="orbit" />
        </button>
      </div>
      {smiles && state === "ready" ? (
        dockError ? (
          <div className="dock-bar err">
            <span>{dockError}</span>
            <button type="button" onClick={retry}>
              重试
            </button>
          </div>
        ) : dockStartedAt !== null ? (
          <div className="dock-bar">
            <span>对接中 · {elapsed} 秒</span>
            <button
              type="button"
              onClick={() => {
                cancelDock(smiles, chosen);
                setDockStartedAt(null);
              }}
            >
              取消
            </button>
          </div>
        ) : pose ? (
          <div className="dock-bar">
            <span
              title={`AutoDock Vina ${pose.vina_version}，穷举度 ${pose.exhaustiveness}，种子 ${pose.seed}，${pose.n_poses} 个姿势里最好的那个`}
            >
              对接分数 <b>{pose.vina_score.toFixed(2)}</b> kcal/mol
            </span>
          </div>
        ) : (
          // 取消过。不给入口的话这个分子就再也对接不了了，而图注还会一直写着
          // "正在对接"。
          <div className="dock-bar">
            <button type="button" onClick={retry}>
              对接这个分子（约 47 秒）
            </button>
          </div>
        )
      ) : null}
    </div>
  );
}

/* --------------------------------------------------------- 预测位姿 */

/**
 * 受体 + 配体的线框/卡通/棒状样式。模型序号是约定好的：0 是受体，1 是配体。
 * 线框 + 淡卡通：要看清侧链朝向，卡通带会把侧链整个藏起来。
 * 线框用正文色，不用 whiteCarbon —— 浅色配色下那是白线画在白底上。
 */
function styleComplex(v: Viewer) {
  const colors = elementColors();
  v.setStyle({}, { line: { color: colors.C, opacity: 0.45 } });
  v.addStyle({}, { cartoon: { color: "spectrum", opacity: 0.22 } });
  v.setStyle(
    { model: 1 },
    { stick: { radius: 0.17, colorscheme: { prop: "elem", map: colors } } },
  );
}

/**
 * 预测的结合姿态：实验受体 + **模型预测**出来的配体位置。
 *
 * 和 `PocketView` 的区别是整个面板存在的理由：那里的配体是晶体里本来就有的，
 * 这里的配体是对接软件猜出来的、落在这个分子身上的位置。两者长得一样（都是
 * 受体里一根棍子），所以文字必须由调用方分开写清楚；这个组件只管画。
 */
export function PoseView({ pose }: { pose: PredictedPose }) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [state, setState] = useState<LoadState>("idle");
  const [reason, setReason] = useState<string | null>(null);
  const palette = usePaletteId();

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setState("loading");
    setReason(null);

    const build = async () => {
      const [mol3d, receptor, ligand] = await Promise.all([
        loadMol3d(),
        fetchPoseAsset(pose.receptor, controller.signal),
        fetchPoseAsset(pose.ligand, controller.signal),
      ]);
      if (cancelled || !host.current) return;
      host.current.replaceChildren();
      const v = mol3d.createViewer(host.current, {
        backgroundColor: surfaceColor(),
        antialias: true,
      });
      viewer.current = v;
      v.addModel(receptor, "pdb");
      v.addModel(ligand, "sdf");
      styleComplex(v);
      v.zoomTo({ model: 1 });
      v.zoom(0.75);
      v.render();
      if (!cancelled) setState("ready");
    };

    build().catch((err: unknown) => {
      if (cancelled) return;
      if (err instanceof ApiError && err.kind === "aborted") return;
      setState("fail");
      setReason(err instanceof ApiError ? err.advice : "预测位姿没画出来");
    });

    return () => {
      cancelled = true;
      controller.abort();
      viewer.current?.clear();
      viewer.current = null;
    };
  }, [pose.receptor, pose.ligand]);

  // 换配色只重新上色，不重新下载，理由同 `PocketView`。
  useEffect(() => {
    const v = viewer.current;
    if (!v || state !== "ready") return;
    v.setBackgroundColor(surfaceColor());
    styleComplex(v);
    v.render();
  }, [palette, state]);

  return (
    <div className="orb">
      <div className="host" ref={host} />
      {state !== "ready" ? (
        <div className="v3-cover">
          {state === "fail" ? (
            <Empty
              icon="warn"
              kind="warn"
              title="预测位姿没画出来"
              body={reason ?? undefined}
            />
          ) : (
            <div className="v3-load">
              <Progress value={null} label="正在取预测位姿" />
              <span>正在取预测位姿…</span>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
