/**
 * 三个视图：平面图（FlatView）、分子的三维构象（MoleculeView）、口袋（PocketView /
 * PoseView）。
 *
 * 分子图回答"这是什么"，口袋图回答"为什么会黏住"。这是不同的问题，所以单体弹层
 * 里它们是同一块舞台上的三个视图，由用户切换；三种三维内容绝不混画。
 *
 * **3Dmol 是按需加载的。** 它压缩后约 500 KB，占首屏包的大头，而页面里只有
 * 单体弹层用得上。`import("3dmol")` 把它切成一个独立 chunk，首屏不等它。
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
  CONTACT_KINDS,
  fetchPoseAsset,
  getInteractions,
  getStructures,
  structureUrl,
  type Contact,
  type ContactKind,
  type DockResult,
  type Interactions,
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
import { Button, Progress } from "./bits";
import { MOLECULE } from "../i18n/molecule";
import { pick, useLang, useT } from "../lib/i18n";

/** 在线对接（Vina）在 CPU 上的典型耗时，秒。用来给进度条一个估计，不是承诺。 */
const DOCK_TYPICAL_SECONDS = 47;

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
  /** 连线和残基指示点。都是 GLShape，用 `removeAllShapes` 整层清掉，不留句柄。 */
  addCylinder: (spec: object) => unknown;
  addSphere: (spec: object) => unknown;
  removeAllShapes: () => void;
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
 * 所以这里把配色的 `--v3-bg`（3D 画布底色）解析成具体值再传进去。
 *
 * 读的是 `document.documentElement`，因为主题和配色写在 `<html>` 的 data
 * 属性上；换配色时组件会重挂，于是颜色跟着变。
 */
function surfaceColor(): string {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue("--v3-bg")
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
  const fg = css.getPropertyValue("--ink").trim() || "#303030";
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
 * 二维结构图。它回答「这个分子是什么」，和三维的「长成什么形状」「为什么会黏住」
 * 是三个不同的问题，所以是舞台上的三个视图之一，不叠在别的图上。
 *
 * 深色配色下重新上色靠 molecule.css 里的属性选择器：消毒器把 RDKit 的 `style`
 * 翻成表现属性（优先级低于样式表），页面 CSS 才能把黑线、蓝色氮压成可读的颜色。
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

  return <div className="flat" ref={host} />;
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
  /** 把存下来的任意 JSON 变成合法的 T。旧版本存的形状可能不一样，不给就是在默认值上覆盖。 */
  revive?: (stored: unknown) => T,
): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(`orbit.view.${key}`);
      if (!raw) return fallback;
      const stored: unknown = JSON.parse(raw);
      // 存下来的键可能来自旧版本，所以不是直接采信。
      return revive ? revive(stored) : { ...fallback, ...(stored as object) };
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
  /** 按钮上写的短名。 */
  short: string;
  /** 悬停与读屏的完整说明。 */
  label: string;
}

/** 一组互斥的显示方式：短文字按钮，完整说明进 tooltip。 */
function ViewToggle<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly SkinOption<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <span className="v3-group" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          className="v3-btn txt"
          onClick={() => onChange(o.id)}
          aria-pressed={value === o.id}
          aria-label={o.label}
          title={o.label}
        >
          {o.short}
        </button>
      ))}
    </span>
  );
}

/** 工具条上的图标按钮。名字必填：只有图标的按钮没有别的名字可读。 */
function ToolButton({
  icon,
  label,
  pressed,
  disabled,
  onClick,
}: {
  icon: IconName;
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="v3-btn"
      onClick={onClick}
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      disabled={disabled}
    >
      <Icon name={icon} />
    </button>
  );
}

/**
 * 画布没画好时盖在上面的一层：加载中（骨架 + 扫动进度）、没有这个东西（中性）、
 * 失败（danger 色，带再试一次）。"没有"和"没取到"必须长得不一样。
 */
export function V3Cover({
  state,
  title,
  reason,
  loading,
  onRetry,
}: {
  state: "loading" | "fail" | "none";
  title: string;
  reason: string | null;
  loading: string;
  onRetry?: () => void;
}) {
  const t = useT(MOLECULE);
  if (state === "loading") {
    return (
      <div className="v3-cover grid-bg scan" data-scan="loop" role="status">
        <div className="v3-load">
          <Progress value={null} label={loading} />
          <span>{loading}…</span>
        </div>
      </div>
    );
  }
  return (
    <div className="v3-cover" data-k={state === "fail" ? "err" : "none"}>
      <div className="v3-msg" role={state === "fail" ? "alert" : undefined}>
        <Icon name={state === "fail" ? "error" : "molecule"} />
        <b>{title}</b>
        {reason ? <span>{reason}</span> : null}
        {state === "fail" && onRetry ? (
          <Button size="sm" icon="refresh" onClick={onRetry}>
            {t.viewer.retry}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------- 投入的分子 */

type MolSkin = "ball" | "stick" | "space";

const MOL_IDS = ["ball", "stick", "space"] as const satisfies readonly MolSkin[];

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
  /** 加载失败后的「再试一次」。 */
  const [tries, setTries] = useState(0);
  const [show, setShow] = useStickyView("mol", MOL_DEFAULT);
  const palette = usePaletteId();
  const t = useT(MOLECULE);
  const lang = useLang();
  const molOptions = MOL_IDS.map((id) => ({ id, ...t.viewer.skins[id] }));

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
      setReason(pick(MOLECULE, lang).viewer.noShapeReason);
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
      // 重建出来的 viewer 没在转；不清掉的话按钮会一直写着"停止旋转"。
      setSpinning(false);
      if (!cancelled) setState("ready");
    };

    build().catch((err: unknown) => {
      if (cancelled) return;
      setState("fail");
      setReason(
        err instanceof ApiError ? err.advice : pick(MOLECULE, lang).viewer.rendererFail,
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
  }, [molblock, weights, highlighted, nAtoms, palette, tries]);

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

  const attributable = weights !== null && weights.length === nAtoms;
  return (
    <div className="hud v3" data-noswipe="">
      <div className="v3-host" ref={host} />
      {state !== "ready" ? (
        <V3Cover
          state={state === "fail" ? "fail" : state === "none" ? "none" : "loading"}
          title={state === "none" ? t.viewer.noShapeTitle : t.viewer.molFail}
          reason={reason}
          loading={t.viewer.molLoading}
          onRetry={() => setTries((n) => n + 1)}
        />
      ) : null}
      <div className="v3-tools" hidden={state !== "ready"}>
        <ViewToggle
          label={t.viewer.molView}
          options={molOptions}
          value={show.skin}
          onChange={(skin) => setShow({ ...show, skin })}
        />
        <span className="v3-group">
          <ToolButton
            icon={show.attribution ? "eye" : "eye-off"}
            pressed={show.attribution}
            disabled={!attributable}
            label={
              !attributable
                ? t.viewer.noAttr
                : show.attribution
                  ? t.viewer.attrOff
                  : t.viewer.attrOn
            }
            onClick={() => setShow({ ...show, attribution: !show.attribution })}
          />
          <ToolButton
            icon="refresh"
            pressed={spinning}
            label={spinning ? t.viewer.spinOff : t.viewer.spinOn}
            onClick={toggleSpin}
          />
          <ToolButton
            icon="orbit"
            label={t.viewer.reset}
            onClick={() => {
              viewer.current?.zoomTo();
              viewer.current?.render();
            }}
          />
        </span>
      </div>
      {/* 读数框：只放真实数据，原子总数和 2D 图上被标出的原子数 */}
      {state === "ready" ? (
        <div className="v3-read" aria-hidden="true">
          <div>
            <span>{t.viewer.readAtoms}</span> {nAtoms}
          </div>
          {attributable ? (
            <div>
              <span>{t.viewer.readMarked}</span> {highlighted.length}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* --------------------------------------------------------- 口袋 */

type PocketSkin = "line" | "cartoon" | "surface";

const POCKET_IDS = ["line", "cartoon", "surface"] as const satisfies readonly PocketSkin[];

/** 蛋白画多少：整条链 / 配体 5 Å 内的口袋 / 只画和配体有接触的残基。 */
type PocketDetail = "chain" | "pocket" | "contacts";

const DETAIL_IDS = ["chain", "pocket", "contacts"] as const satisfies readonly PocketDetail[];

/** 相互作用连线画哪些：不画 / 只画氢键和极性接触 / 全部。 */
type ContactLayer = "off" | "polar" | "all";

const LAYER_IDS = ["off", "polar", "all"] as const satisfies readonly ContactLayer[];

interface PocketShow {
  skin: PocketSkin;
  /** 整条链画出来是一团面条，口袋反而看不见，所以可以收窄。 */
  detail: PocketDetail;
  layer: ContactLayer;
  labels: boolean;
}

// 默认落在口袋上，而不是整条链：整条链里配体只占几十个原子，连线和残基都看不清，
// 而这一页要回答的就是「配体和哪些氨基酸有关系」。标签同样默认打开 —— 没有名字的
// 绿色棍子说明不了任何事。
const POCKET_DEFAULT: PocketShow = { skin: "line", detail: "pocket", layer: "all", labels: true };

function oneOf<T extends string>(ids: readonly T[], v: unknown, fallback: T): T {
  return ids.find((id) => id === v) ?? fallback;
}

/**
 * 读存下来的口袋设定。逐项校验，不合法的项退回默认值。
 *
 * 旧版本存的是 `{skin, nearOnly}`：没有 `detail` 时按 `nearOnly` 还原成同样的
 * 画面（口袋 / 整条链），而不是悄悄变成默认值。
 */
function revivePocket(stored: unknown): PocketShow {
  const o = typeof stored === "object" && stored !== null ? (stored as Record<string, unknown>) : {};
  return {
    skin: oneOf(POCKET_IDS, o.skin, POCKET_DEFAULT.skin),
    detail: oneOf(DETAIL_IDS, o.detail, o.nearOnly === true ? "pocket" : POCKET_DEFAULT.detail),
    layer: oneOf(LAYER_IDS, o.layer, POCKET_DEFAULT.layer),
    labels: typeof o.labels === "boolean" ? o.labels : POCKET_DEFAULT.labels,
  };
}

const residueKey = (chain: string, resi: number) => `${chain}\u0000${resi}`;

/** 「只看接触残基」需要有接触可看；没有就如实退回口袋，而不是画一张空图。 */
function effectiveDetail(show: PocketShow, data: Interactions | null): PocketDetail {
  return show.detail === "contacts" && !(data && data.residues.length > 0) ? "pocket" : show.detail;
}

const POLAR_KINDS: readonly ContactKind[] = ["hbond", "polar"];

/** 当前开关下要画的接触。 */
function visibleContacts(data: Interactions | null, layer: ContactLayer): Contact[] {
  if (!data || layer === "off") return [];
  return layer === "all" ? data.contacts : data.contacts.filter((c) => POLAR_KINDS.includes(c.kind));
}

/**
 * 每种接触一个颜色。
 *
 * 不借元素色：元素色是为了让读者认出原子而调得克制的，拿来画连线就是七根
 * 灰扑扑的虚线挤在一起，橄榄绿的疏水接触在浅色底上几乎看不见。这一层正好
 * 相反 —— 它要抢眼，所以是一组自己的、互相分得开的色相，和 `ELEMENT_COLORS`
 * 一样是写死的字面值，并且在浅色底 (#f6f5f2) 和深色底 (#0b1012) 上都测过。
 */
const CONTACT_COLORS: Record<ContactKind, string> = {
  hbond: "#2f7ae5",
  polar: "#00a3a3",
  hydrophobic: "#e08a1e",
  pi_stack: "#9b5de5",
  pi_cation: "#e5489b",
  salt_bridge: "#e4453a",
  halogen: "#39b54a",
};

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
    const key = residueKey(a.chain, a.resi);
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

  return receptor.filter((a) => near.has(residueKey(a.chain, a.resi))).map((a) => a.index);
}

/** 受体里属于 `keys` 这些残基的全部原子序号。 */
function residueIndices(v: Viewer, keys: Set<string>): number[] {
  return v
    .selectedAtoms({ model: 0 })
    .filter((a) => keys.has(residueKey(a.chain, a.resi)))
    .map((a) => a.index);
}

/**
 * 画相互作用层：连线、接触残基的指示点、残基标签、配体上参与的原子。
 *
 * **接触残基不画化学键。** 侧链棍子和配体棍子是同一种画法，一眼分不出哪根是
 * 蛋白哪根是配体，而这一层要说的不是残基长什么样，是「配体和谁有关系」。所以
 * 残基收成一个中性的半透明圆点，名字写在旁边，颜色全部让给连线 —— 眼睛跟着
 * 亮的走，亮的那根才是答案。
 *
 * 连线画两根：一根粗的半透明做辉光，一根细的实色虚线压在上面。单画细虚线在
 * 线框受体里会被背景的线淹掉。
 *
 * 连线和指示点都是形状（shape），每次重画前 `removeAllShapes()` 整层清掉 ——
 * 3Dmol 没有批量按组删的接口，而这两个视图里形状只有这一层。标签同理。
 */
function paintContacts(v: Viewer, show: PocketShow, contacts: Contact[],
                       colors: Record<string, string>) {
  if (contacts.length === 0) return;

  // 配体上参与的原子：一个原子只取第一个提到它的接触的颜色。
  // `ligand_atoms` 是 molblock 原子块里的位置，对应 model 1 的选中序列，不是全局 index。
  const ligand = v.selectedAtoms({ model: 1 });
  const seen = new Set<number>();
  const byColor = new Map<string, number[]>();
  for (const c of contacts) {
    for (const i of c.ligand_atoms) {
      const a = ligand[i];
      if (!a || seen.has(i)) continue;
      seen.add(i);
      const list = byColor.get(CONTACT_COLORS[c.kind]) ?? [];
      list.push(a.index);
      byColor.set(CONTACT_COLORS[c.kind], list);
    }
  }
  for (const [color, index] of byColor) {
    v.addStyle({ model: 1, index }, { sphere: { radius: 0.32, color, opacity: 0.85 } });
  }

  // 残基指示点：落在连线的蛋白端，所以线正好停在点上，而点的位置仍是真实原子
  // （或环、电荷基团的质心）的坐标，不是为了好看挪过的。
  const marked = new Set<string>();
  for (const c of contacts) {
    const at = { x: c.protein[0], y: c.protein[1], z: c.protein[2] };
    const key = `${at.x},${at.y},${at.z}`;
    if (marked.has(key)) continue;
    marked.add(key);
    v.addSphere({ center: at, radius: 0.5, color: colors.C, opacity: 0.22 });
  }

  for (const c of contacts) {
    const start = { x: c.protein[0], y: c.protein[1], z: c.protein[2] };
    const end = { x: c.ligand[0], y: c.ligand[1], z: c.ligand[2] };
    const color = CONTACT_COLORS[c.kind];
    v.addCylinder({ start, end, radius: 0.2, color, opacity: 0.3, fromCap: 1, toCap: 1 });
    v.addCylinder({ start, end, radius: 0.08, color, dashed: true, fromCap: 1, toCap: 1 });
  }

  if (!show.labels) return;
  // 标签沿「配体 → 残基」方向再往外推一截。贴在指示点上时它们盖住点、盖住
  // 配体，而且挤成一团（实测：Met793 和 Thr790 的框叠在一起，后者只剩半个
  // 字）。往外推是因为接触残基本来就环绕着配体，外推等于把一圈标签摊开。
  const centre = contacts
    .reduce((sum, c) => [sum[0] + c.ligand[0], sum[1] + c.ligand[1], sum[2] + c.ligand[2]], [0, 0, 0])
    .map((n) => n / contacts.length);
  const labelled = new Set<string>();
  for (const c of contacts) {
    const key = residueKey(c.chain, c.resi);
    if (labelled.has(key)) continue;
    labelled.add(key);
    const away = [0, 1, 2].map((i) => c.protein[i] - centre[i]);
    const len = Math.hypot(away[0], away[1], away[2]) || 1;
    const at = [0, 1, 2].map((i) => c.protein[i] + (away[i] / len) * 1.8);
    v.addLabel(c.label, {
      position: { x: at[0], y: at[1], z: at[2] },
      fontSize: 10,
      fontColor: colors.C,
      showBackground: true,
      backgroundColor: surfaceColor(),
      backgroundOpacity: 0.6,
      borderThickness: 0,
      inFront: true,
    });
  }
}

/**
 * 按当前设定给口袋上色。
 *
 * 单独拎出来是因为有两个调用点（建场景、换设定），而这两处以前各写一份样式，
 * 两份要手动保持一致。
 *
 * 模型序号：0 受体，1 配体。
 */
function paintPocket(v: Viewer, mol3d: Mol3D, show: PocketShow, data: Interactions | null) {
  const colors = elementColors();
  const detail = effectiveDetail(show, data);
  const whole = detail === "chain";
  // 收窄范围：自己算，不用 3Dmol 的 `within`。它的子选择是**模型内**
  // 的（GLModel.ts：`this.selectedAtoms(sel.within.sel, this.atoms)`），所以在
  // 受体模型里写 `{model: 1}` 一个原子都匹配不到 —— 整条链会无声无息地消失。
  const receptor = whole
    ? { model: 0 }
    : {
        model: 0,
        index:
          detail === "pocket"
            ? pocketResidues(v, 5)
            : residueIndices(v, new Set((data?.residues ?? []).map((r) => residueKey(r.chain, r.resi)))),
      };

  v.removeAllSurfaces();
  v.removeAllShapes();
  v.removeAllLabels();
  v.setStyle({ model: 0 }, {});

  // 受体整体压暗：它是背景，接触的连线才是前景。调到比这更亮，线框的横竖线
  // 和虚线在同一个灰度上，谁也看不清谁。
  if (show.skin === "line") {
    // 线框用正文色，不用 whiteCarbon —— 浅色配色下那是白线画在白底上。
    v.setStyle(receptor, { line: { color: colors.C, opacity: 0.22 } });
    if (whole) {
      v.addStyle({ model: 0 }, { cartoon: { color: "spectrum", opacity: 0.12 } });
    }
  } else if (show.skin === "cartoon") {
    v.setStyle({ model: 0 }, { cartoon: { color: "spectrum", opacity: 0.45 } });
    if (!whole) {
      v.addStyle(receptor, { line: { color: colors.C, opacity: 0.3 } });
    }
  } else {
    v.setStyle({ model: 0 }, { cartoon: { color: "spectrum", opacity: 0.15 } });
    mol3d.setSyncSurface(true);
    v.addSurface("VDW", { opacity: 0.4, color: colors.C }, receptor);
  }

  // 配体永远是实心棍子，压在任何受体样式之上：它才是这张图要说的东西。
  v.setStyle(
    { model: 1 },
    { stick: { radius: 0.17, colorscheme: { prop: "elem", map: colors } } },
  );

  paintContacts(v, show, visibleContacts(data, show.layer), colors);
}

/**
 * 某个配体在受体里的接触。配体换了（晶体配体 → 对接姿势）就重取；旧的先清掉，
 * 免得新配体身上画着旧配体的线。
 *
 * 失败**不**挡路：结构照画，只是少这一层；原因留给图例处的一行小字。
 */
function useInteractions(
  pdbId: string,
  source: "structure" | "pose",
  molblock: string | null,
): { data: Interactions | null; failure: string | null } {
  const [data, setData] = useState<Interactions | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setFailure(null);
    if (!pdbId || !molblock) return;
    const controller = new AbortController();
    getInteractions({ pdbId, source, molblock }, { signal: controller.signal })
      .then(setData)
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setFailure(err instanceof ApiError ? err.advice : "");
      });
    return () => controller.abort();
  }, [pdbId, source, molblock]);

  return { data, failure };
}

/**
 * 蛋白范围、连线、标签三组开关；口袋和预测位姿两个视图共用。
 *
 * 标签是一个图标按钮而不是第三个分段控件：画布只有 290 px 高，三行分段控件会
 * 盖掉三分之一个口袋 —— 开关是用来看结构的，不是用来挡结构的。
 */
function ContactSwitches({
  show,
  detail,
  onChange,
}: {
  show: PocketShow;
  /** 实际生效的范围（没有接触时「接触」会退回口袋）。 */
  detail: PocketDetail;
  onChange: (next: PocketShow) => void;
}) {
  const t = useT(MOLECULE);
  const detailOptions = DETAIL_IDS.map((id) => ({ id, ...t.viewer.detail[id] }));
  const layerOptions = LAYER_IDS.map((id) => ({ id, ...t.viewer.layer[id] }));
  return (
    <>
      <ViewToggle
        label={t.viewer.detailLabel}
        options={detailOptions}
        value={detail}
        onChange={(d) => onChange({ ...show, detail: d })}
      />
      <ViewToggle
        label={t.viewer.layerLabel}
        options={layerOptions}
        value={show.layer}
        onChange={(layer) => onChange({ ...show, layer })}
      />
      <span className="v3-group">
        <ToolButton
          icon={show.labels ? "eye" : "eye-off"}
          pressed={show.labels}
          label={show.labels ? t.viewer.labels.off.label : t.viewer.labels.on.label}
          onClick={() => onChange({ ...show, labels: !show.labels })}
        />
      </span>
    </>
  );
}

/**
 * 图例：只列当前画面里真有的种类。取不到接触时改成一行小字说明，不挡画布。
 * 颜色用和画布同一个解析值，所以换配色要重渲染（`usePaletteId`）。
 */
function InteractionLegend({
  contacts,
  failure,
  dock,
}: {
  contacts: Contact[];
  failure: string | null;
  /** 底部有对接条时抬高一点，免得压住它。 */
  dock: boolean;
}) {
  const t = useT(MOLECULE);
  usePaletteId();
  if (failure !== null) {
    return (
      <div
        className="v3-legend"
        data-k="fail"
        data-dock={dock ? "" : undefined}
        title={t.viewer.interactionsFailTitle(failure)}
      >
        {t.viewer.interactionsFail}
      </div>
    );
  }
  const present = CONTACT_KINDS.filter((k) => contacts.some((c) => c.kind === k));
  if (present.length === 0) return null;
  return (
    <div
      className="v3-legend"
      role="group"
      aria-label={t.viewer.legendLabel}
      title={t.viewer.legendNote}
      data-dock={dock ? "" : undefined}
    >
      {present.map((k) => (
        <span key={k} className="v3-legend-i">
          <span className="v3-legend-sw" style={{ color: CONTACT_COLORS[k] }} aria-hidden="true" />
          {t.viewer.contactKinds[k]}
        </span>
      ))}
    </div>
  );
}

/**
 * 口袋：为什么会黏住。
 *
 * 把**被查询的那个分子**对接进这个口袋 —— AutoDock Vina，实测约 47 秒。
 * 对接不挡路：打开口袋不会自己开跑，由用户点「对接这个分子」，或者弹层里停留
 * 够久后由 `usePrewarmDock` 预热；这里只接手在跑 / 跑完的那一个，并给取消。
 * 调度和缓存在 `lib/dock.ts`。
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
  const t = useT(MOLECULE);
  const lang = useLang();
  const pocketOptions = POCKET_IDS.map((id) => ({ id, ...t.viewer.pocketSkins[id] }));
  /** 对接出来的姿势。null = 还没对接好，显示晶体配体。 */
  const [pose, setPose] = useState<DockResult | null>(null);
  const [dockError, setDockError] = useState<string | null>(null);
  /** 对接开跑的时刻。null = 没在跑。 */
  const [dockStartedAt, setDockStartedAt] = useState<number | null>(null);
  // 一处派生，不在十个写入点各通知一次 —— 那种写法迟早漏掉一个。
  useEffect(() => onDocking?.(dockStartedAt !== null), [dockStartedAt, onDocking]);
  const [now, setNow] = useState(() => Date.now());
  const [show, setShow] = useStickyView("pocket", POCKET_DEFAULT, revivePocket);
  /** 晶体配体的文本，连同它属于哪个结构：换结构时旧的不能当新的用。 */
  const [crystal, setCrystal] = useState<{ pdb: string; text: string } | null>(null);
  // 现在画着的配体：有对接姿势画姿势，否则画晶体配体 —— 接触也按它算。
  const drawnLigand = pose ? pose.molblock : crystal?.pdb === chosen ? crystal.text : null;
  const { data: interactions, failure } = useInteractions(chosen, "structure", drawnLigand);
  const interactionsRef = useRef<Interactions | null>(null);
  useEffect(() => {
    interactionsRef.current = interactions;
  });
  const [spinning, setSpinning] = useState(false);
  /** 加载失败后的「再试一次」：加一，两个加载 effect 就重跑。 */
  const [tries, setTries] = useState(0);
  // `onPose` 每次渲染都是新函数；放进 ref，订阅里读最新的，不触发重订阅。
  const onPoseRef = useRef(onPose);
  useEffect(() => {
    onPoseRef.current = onPose;
  });

  useEffect(() => {
    const controller = new AbortController();
    setState("loading");
    getStructures({ signal: controller.signal })
      .then((r) => {
        setList(r.structures);
        if (r.structures.length === 0) {
          setState("fail");
          setReason(pick(MOLECULE, lang).viewer.noStructures);
        } else {
          setChosen(r.structures[0].pdb_id);
        }
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.kind === "aborted") return;
        setState("fail");
        setReason(err instanceof ApiError ? err.advice : pick(MOLECULE, lang).viewer.structuresFail);
      });
    return () => controller.abort();
  }, [tries]);

  /**
   * 订阅这个分子的对接：接手在跑的，或者新开一个。
   *
   * 调度在 `lib/dock.ts` 里，缓存按 (分子, 受体) 存，回头再看同一个分子立刻出图。
   * 订阅的退订函数存在 ref 里：换分子、重新点击、卸载时都要先退订上一个，否则
   * 旧监听会把别的分子的结果写到这一格。
   */
  const unsub = useRef<(() => void) | null>(null);
  const attach = useCallback((s: string, pdb: string) => {
    unsub.current?.();
    const stop = startDock(s, pdb, {
      onDone: (p) => {
        setPose(p);
        onPoseRef.current?.(p);
        setDockStartedAt(null);
      },
      onGone: () => setDockStartedAt(null),
    });
    const unwatch = watchFailure(s, pdb, (m) => {
      setDockError(m);
      setDockStartedAt(null);
    });
    unsub.current = () => {
      stop();
      unwatch();
    };
    setDockStartedAt(peekRunning(s, pdb));
  }, []);

  /**
   * 打开口袋时**不**自动开跑对接 —— 对接只由用户点（或停留够久的预热，见
   * `usePrewarmDock`）触发。这里只接手已经在跑 / 已经跑完的那一个。
   */
  const adopt = useCallback(() => {
    if (!smiles || !chosen) return false;
    const cached = peekDock(smiles, chosen);
    if (cached) {
      setPose(cached);
      onPoseRef.current?.(cached);
      setDockStartedAt(null);
      return true;
    }
    if (peekRunning(smiles, chosen) !== null) {
      attach(smiles, chosen);
      return true;
    }
    return false;
  }, [smiles, chosen, attach]);

  useEffect(() => {
    if (!smiles || !chosen) return;
    setPose(null);
    onPoseRef.current?.(null);
    setDockError(null);
    setDockStartedAt(null);
    clearFailure(smiles, chosen);
    adopt();
    return () => {
      unsub.current?.();
      unsub.current = null;
    };
  }, [smiles, chosen, adopt]);

  // 空闲时每秒看一眼：预热可能在口袋打开之后才开跑，那时要能接上。
  const idle = pose === null && dockStartedAt === null && dockError === null;
  useEffect(() => {
    if (!idle) return;
    const id = setInterval(adopt, 1000);
    return () => clearInterval(id);
  }, [idle, adopt]);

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
          if (!r.ok) throw new ApiError("server", pick(MOLECULE, lang).viewer.receptorFile(r.status));
          return r.text();
        }),
        fetch(structureUrl(chosen, "ligand"), {
          signal: controller.signal,
          credentials: "omit",
        }).then((r) => {
          if (!r.ok) throw new ApiError("server", pick(MOLECULE, lang).viewer.ligandFile(r.status));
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
      paintPocket(v, mol3d, show, interactionsRef.current);
      setCrystal({ pdb: chosen, text: ligand });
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
      setReason(err instanceof ApiError ? err.advice : pick(MOLECULE, lang).viewer.pocketFail);
    });

    return () => {
      cancelled = true;
      controller.abort();
      viewer.current?.clear();
      viewer.current = null;
    };
    // `pose` 在依赖里：对接完要重画。`show` 不在：换显示方式只重刷样式，不
    // 该重新下载两个结构文件。
  }, [chosen, pose, tries]);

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
    paintPocket(v, mol3d, show, interactions);
    v.render();
  }, [palette, state, show, interactions]);

  const toggleSpin = useCallback(() => {
    const v = viewer.current;
    if (!v) return;
    setSpinning((on) => {
      v.spin(on ? false : "y");
      return !on;
    });
  }, []);

  /** 用户点「对接这个分子」（或失败后重试）。 */
  const retry = useCallback(() => {
    if (!smiles || !chosen) return;
    setDockError(null);
    clearFailure(smiles, chosen);
    attach(smiles, chosen);
  }, [smiles, chosen, attach]);

  const elapsed =
    dockStartedAt === null
      ? 0
      : Math.max(0, Math.round((now - dockStartedAt) / 1000));

  return (
    <div className="hud v3" data-noswipe="">
      <div className="v3-host" ref={host} />
      {state !== "ready" ? (
        <V3Cover
          state={state === "fail" ? "fail" : "loading"}
          title={t.viewer.pocketCoverFail}
          reason={reason}
          loading={t.viewer.pocketLoading}
          onRetry={() => setTries((n) => n + 1)}
        />
      ) : null}
      <div className="v3-tools" hidden={state !== "ready"}>
        {list.length > 1 ? (
          <select
            className="v3-select"
            value={chosen}
            onChange={(e) => setChosen(e.target.value)}
            aria-label={t.viewer.pickStructure}
          >
            {list.map((s) => (
              <option key={s.pdb_id} value={s.pdb_id}>
                {s.pdb_id}
              </option>
            ))}
          </select>
        ) : null}
        <ViewToggle
          label={t.viewer.pocketView}
          options={pocketOptions}
          value={show.skin}
          onChange={(skin) => setShow({ ...show, skin })}
        />
        <ContactSwitches
          show={show}
          detail={effectiveDetail(show, interactions)}
          onChange={setShow}
        />
        <span className="v3-group">
          <ToolButton
            icon="refresh"
            pressed={spinning}
            label={spinning ? t.viewer.spinOff : t.viewer.spinOn}
            onClick={toggleSpin}
          />
          <ToolButton
            icon="orbit"
            label={t.viewer.reset}
            onClick={() => {
              viewer.current?.zoomTo({ model: 1 });
              viewer.current?.zoom(0.75);
              viewer.current?.render();
            }}
          />
        </span>
      </div>
      {state === "ready" ? (
        <InteractionLegend
          contacts={visibleContacts(interactions, show.layer)}
          failure={failure}
          dock={Boolean(smiles)}
        />
      ) : null}
      {smiles && state === "ready" ? (
        dockError ? (
          <div className="v3-dock" data-k="err" role="alert">
            <span className="v3-dock-t">{t.viewer.dockError(dockError)}</span>
            <Button size="sm" onClick={retry}>
              {t.viewer.retryDock}
            </Button>
          </div>
        ) : dockStartedAt !== null ? (
          <div className="v3-dock" role="status">
            <div className="v3-dock-p scan" data-scan="loop">
              <Progress
                value={Math.min(elapsed / DOCK_TYPICAL_SECONDS, 0.95)}
                label={t.viewer.dockProgress}
              />
              <span className="v3-dock-t">
                {t.viewer.dockRunning(elapsed, DOCK_TYPICAL_SECONDS)}
              </span>
            </div>
            <Button
              size="sm"
              onClick={() => {
                cancelDock(smiles, chosen);
                setDockStartedAt(null);
              }}
            >
              {t.viewer.cancel}
            </Button>
          </div>
        ) : pose ? (
          <div className="v3-dock">
            <span
              className="v3-dock-t"
              title={t.viewer.vinaTitle(pose.vina_version, pose.exhaustiveness, pose.seed, pose.n_poses)}
            >
              {t.viewer.dockScore} <b>{pose.vina_score.toFixed(2)}</b> kcal/mol · AutoDock Vina
            </span>
          </div>
        ) : (
          // 没有在跑、也没有结果：从没开始过，或者取消过。给一个入口，
          // 否则这个分子就再也对接不了了。
          <div className="v3-dock">
            <Button variant="primary" size="sm" onClick={retry}>
              {t.viewer.dockStart(DOCK_TYPICAL_SECONDS)}
            </Button>
          </div>
        )
      ) : null}
    </div>
  );
}

/* --------------------------------------------------------- 预测位姿 */

/* 预测位姿用的是和口袋同一套画法（`paintPocket`）：线框皮肤固定，范围 / 连线 / 标签的开关共用。 */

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
  const t = useT(MOLECULE);
  const lang = useLang();
  const mol3dRef = useRef<Mol3D | null>(null);
  const [stored, setShow] = useStickyView("pocket", POCKET_DEFAULT, revivePocket);
  // 这个视图没有皮肤开关，固定线框；不沿用口袋里选的表面 / 卡通。
  const show: PocketShow = { ...stored, skin: "line" };
  /** 当前画着的配体文本（SDF）。接触按它算；还没取到 / 换位姿时是 null。 */
  const [ligandText, setLigandText] = useState<string | null>(null);
  const { data: interactions, failure } = useInteractions(pose.pdb_id, "pose", ligandText);
  const interactionsRef = useRef<Interactions | null>(null);
  useEffect(() => {
    interactionsRef.current = interactions;
  });

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setState("loading");
    setReason(null);
    setLigandText(null);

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
      mol3dRef.current = mol3d;
      v.addModel(receptor, "pdb");
      v.addModel(ligand, "sdf");
      paintPocket(v, mol3d, show, interactionsRef.current);
      setLigandText(ligand);
      v.zoomTo({ model: 1 });
      v.zoom(0.75);
      v.render();
      if (!cancelled) setState("ready");
    };

    build().catch((err: unknown) => {
      if (cancelled) return;
      if (err instanceof ApiError && err.kind === "aborted") return;
      setState("fail");
      setReason(err instanceof ApiError ? err.advice : pick(MOLECULE, lang).viewer.poseFail);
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
    const mol3d = mol3dRef.current;
    if (!v || !mol3d || state !== "ready") return;
    v.setBackgroundColor(surfaceColor());
    paintPocket(v, mol3d, show, interactions);
    v.render();
    // `show` 每次渲染都是新对象，按它的各字段比较。
  }, [palette, state, stored.detail, stored.layer, stored.labels, interactions]);

  return (
    <div className="hud v3" data-noswipe="">
      <div className="v3-host" ref={host} />
      {state !== "ready" ? (
        <V3Cover
          state={state === "fail" ? "fail" : "loading"}
          title={t.viewer.poseCoverFail}
          reason={reason}
          loading={t.viewer.poseLoading}
        />
      ) : null}
      <div className="v3-tools" hidden={state !== "ready"}>
        <ContactSwitches
          show={stored}
          detail={effectiveDetail(stored, interactions)}
          onChange={setShow}
        />
      </div>
      {state === "ready" ? (
        <InteractionLegend
          contacts={visibleContacts(interactions, stored.layer)}
          failure={failure}
          dock={false}
        />
      ) : null}
    </div>
  );
}
