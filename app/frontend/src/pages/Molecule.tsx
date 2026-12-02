/**
 * 单体页：一个分子的三维长相、它为什么会黏住、以及 12 个毒性终点。
 *
 * 三个圆各回答一个问题，**三种三维内容绝不混用**：
 *   1. 平面图 —— 这个分子是什么（带归因高亮）；
 *   2. 自生成构象 —— 这个分子自己长什么形状。RDKit 摆的，不在任何口袋里；
 *   3. 第三个圆，二选一：
 *      - 有位姿时是**预测的结合姿态**（DiffDock，模型猜的，不是实验结构）；
 *      - 没有时是**参考共晶**（晶体里本来就有的那个配体，不是你投入的分子，
 *        也不是对接结果）。
 * 后两种在第三个圆里都是"受体里一根棍子"，长得几乎一样，所以标题与图注把
 * 当前是哪一种写死，换内容时圆的标题跟着换。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  getMolecule,
  getPoseAvailability,
  getPredictedPose,
  submitPoseJob,
  waitForPoseJob,
  type DockResult,
  type MoleculeDetail,
  type PoseAvailability,
  type PredictedPose,
} from "../lib/api";
import { useStore } from "../lib/store";
import { trustOf, veiledOf } from "../lib/trust";
import { Icon } from "../ui/Icon";
import { Empty, Hint, Mark, MaskedScore, Num, Progress, markOf } from "../ui/bits";
import {
  FlatView,
  MoleculeView,
  PocketView,
  PoseView,
  type MolShow,
} from "../ui/Viewer3D";

/** 在线对接目前只对 EGFR 开放；后端对别的靶点回 422，前端不替它发这个请求。 */
const DOCKABLE_TARGET = "P00533";

/** 没有可高亮原子时共用的空数组，见下面 `highlighted` 处的注释。 */
const NO_ATOMS: number[] = [];

/* ------------------------------------------------------------ 位姿 */

type PoseLookup =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready"; pose: PredictedPose | null }
  | { state: "fail"; reason: string };

/** 进入详情页时查有没有这个分子对这个靶点的归档位姿。`null` 是正常答案。 */
function useArchivedPose(smiles: string | null, targetId: string | null): PoseLookup {
  const [lookup, setLookup] = useState<PoseLookup>({ state: "idle" });

  useEffect(() => {
    if (!smiles || !targetId) {
      setLookup({ state: "idle" });
      return;
    }
    const controller = new AbortController();
    setLookup({ state: "loading" });
    getPredictedPose(smiles, targetId, { signal: controller.signal })
      .then((pose) => setLookup({ state: "ready", pose }))
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.kind === "aborted") return;
        setLookup({
          state: "fail",
          reason: err instanceof ApiError ? err.advice : "查不到归档位姿",
        });
      });
    return () => controller.abort();
  }, [smiles, targetId]);

  return lookup;
}

type DockState =
  | { phase: "idle" }
  | { phase: "submitting" }
  | { phase: "running"; elapsedMs: number }
  | { phase: "done"; pose: PredictedPose }
  | { phase: "failed"; error: string };

/** `useDocking` 交给界面的全部东西。 */
interface Docking {
  /** 这个靶点支持在线对接（目前只有 EGFR）。 */
  dockable: boolean;
  /** `null` 还在查；`"unknown"` 查失败。 */
  availability: PoseAvailability | "unknown" | null;
  dock: DockState;
  start: () => Promise<void>;
}

/**
 * 在线对接任务：查可用性、发起、轮询。
 *
 * 换分子或离开页面时必须停止轮询（而不只是忽略结果）：对接在 CPU 上要跑很久，
 * 一个没人看的轮询会一直打服务端；更糟的是它的结果会落到下一个分子的面板上。
 */
function useDocking(smiles: string | null, targetId: string | null): Docking {
  const [availability, setAvailability] = useState<
    PoseAvailability | "unknown" | null
  >(null);
  const [dock, setDock] = useState<DockState>({ phase: "idle" });
  const abort = useRef<AbortController | null>(null);

  const dockable = smiles !== null && targetId === DOCKABLE_TARGET;

  useEffect(() => {
    setAvailability(null);
    if (!dockable) return;
    const controller = new AbortController();
    getPoseAvailability({ signal: controller.signal })
      .then(setAvailability)
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.kind === "aborted") return;
        setAvailability("unknown");
      });
    return () => controller.abort();
  }, [dockable]);

  // 换分子、换靶点、离开页面：停掉在途的任务轮询并清空状态。
  useEffect(() => {
    setDock({ phase: "idle" });
    return () => {
      abort.current?.abort();
      abort.current = null;
    };
  }, [smiles, targetId]);

  const start = useCallback(async () => {
    if (!smiles || !targetId) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setDock({ phase: "submitting" });
    try {
      const { job_id } = await submitPoseJob(smiles, targetId, {
        signal: controller.signal,
      });
      setDock({ phase: "running", elapsedMs: 0 });
      const job = await waitForPoseJob(
        job_id,
        (elapsedMs) => setDock({ phase: "running", elapsedMs }),
        { signal: controller.signal },
      );
      setDock(
        job.status === "done" && job.pose
          ? { phase: "done", pose: job.pose }
          : { phase: "failed", error: job.error ?? "对接没有返回位姿。" },
      );
    } catch (err) {
      if (err instanceof ApiError && err.kind === "aborted") return;
      setDock({
        phase: "failed",
        error: err instanceof ApiError ? err.advice : "发起对接失败。",
      });
    }
  }, [smiles, targetId]);

  return { dockable, availability, dock, start };
}

/* ------------------------------------------------------------ 页面 */

export function MoleculePage({ onBack }: { onBack: () => void }) {
  const { batch, focus } = useStore();
  const row = batch?.result.rows.find((r) => r.input_index === focus) ?? null;
  // 详情页必须用结果页正在用的门限去判，否则同一个分子在两页会得到两种说法。
  const threshold = batch?.result.domain_threshold ?? null;
  const targetId = batch?.targetId ?? null;
  const smiles = row && row.error === null ? row.smiles : null;

  const [detail, setDetail] = useState<MoleculeDetail | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "fail">("idle");
  const [reason, setReason] = useState<string | null>(null);
  /** 三维视图现在的画法。图注据此改口 —— 关了归因还写"球越大"就是撒谎。 */
  const [molMode, setMolMode] = useState<MolShow>({
    skin: "ball",
    attribution: true,
  });
  /** Vina 对接出来的姿势。由 `PocketView` 回报，图注据此改口径。 */
  const [vinaPose, setVinaPose] = useState<DockResult | null>(null);
  /** Vina 对接是不是还在跑。图注据此在"正在对接"和"停下了"之间改口。 */
  const [vinaRunning, setVinaRunning] = useState(false);

  // 域外分数的开合。换分子时全部合上：上一个分子点开过，不代表这一个也想看。
  const [open, setOpen] = useState({ toxicity: false, affinity: false });
  const [revealAll, setRevealAll] = useState(false);

  // 第二条对接路径，和 Vina 并存而不是替代它：Vina 搜的是共晶给出的已知口袋、
  // 约 47 秒；DiffDock 盲搜整个蛋白、CPU 上约十分钟，用的是归档基准同一个镜像，
  // 所以它的结果能和 results/egfr_formal_evaluation/ 直接对照。报告里那张表比的
  // 正是这两者，界面上就并排放两个按钮。
  const archived = useArchivedPose(smiles, targetId);
  const diffdock = useDocking(smiles, targetId);

  useEffect(() => {
    setOpen({ toxicity: false, affinity: false });
  }, [row]);

  useEffect(() => {
    if (!row || row.error !== null || threshold === null) {
      setDetail(null);
      setState("idle");
      return;
    }
    const controller = new AbortController();
    setState("loading");
    setDetail(null);
    setReason(null);
    getMolecule(row.smiles, threshold, { signal: controller.signal })
      .then((d) => {
        setDetail(d);
        setState("ready");
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.kind === "aborted") return;
        setState("fail");
        setReason(err instanceof ApiError ? err.advice : "读不到这个分子的细节");
      });
    return () => controller.abort();
    // 门限变了要重取：详情页里的域内判定是按这个数判的。
  }, [row, threshold]);

  if (!batch) {
    return (
      <div className="page">
        <Empty
          icon="molecule"
          title="还没有分子可看"
          body="先去「投入」打一批分，然后在「结果」里点一个点。"
        />
      </div>
    );
  }

  if (!row) {
    return (
      <div className="page">
        <Empty
          icon="molecule"
          title="还没选中哪一个"
          body="回「结果」点一个点，或者在排名里点一行。"
          action={
            <button type="button" className="btn" onClick={onBack}>
              <Icon name="results" />
              去结果页选
            </button>
          }
        />
      </div>
    );
  }

  if (row.error !== null) {
    return (
      <div className="page">
        <Empty
          icon="error"
          kind="error"
          title="这一行没解析成功"
          body={`${row.error}。换一行看，或者回去把这一行改对。`}
          action={
            <button type="button" className="btn" onClick={onBack}>
              换一个看
            </button>
          }
        />
      </div>
    );
  }

  const endpoints = batch.result.endpoints;
  const trust = trustOf(row);
  const veil = veiledOf(row);
  const toxOpen = revealAll || open.toxicity;
  const affOpen = revealAll || open.affinity;
  // 毒性分数被遮着的时候，12 个终点的数字和"哪个最高"都不能露出来。
  const toxHidden = veil.toxicity && !toxOpen;
  const values = endpoints.map(
    (e) => row.toxicity_calibrated[e] ?? row.toxicity_raw[e] ?? null,
  );
  // 风险就是这 12 个里最高的那个，所以把它标出来，读者不用自己比一遍。
  // 显式给泛型：数组元素是 `number | null`，不给的话累加器会被推成同一个
  // 联合类型，然后拿它当下标。
  const topIndex = values.reduce<number>(
    (best, v, i) => (v !== null && v > (values[best] ?? -1) ? i : best),
    0,
  );

  const attribution = detail?.attribution ?? null;
  const attributed =
    attribution !== null && "max_per_atom" in attribution ? attribution : null;
  const weights = attributed ? attributed.max_per_atom : null;
  // 常量而不是字面量 []：它是 Viewer3D 那个 effect 的依赖，每次渲染新建一个空数组
  // 会让归因失败的分子在父组件每一拍重渲时重建整个 WebGL 视图——在线对接每 1.5 秒
  // 一拍，十分钟就是几百次，浏览器的上下文上限会开始丢弃旧画布。
  const highlighted = attributed ? attributed.highlighted_atoms : NO_ATOMS;
  const veiledTotal = Number(veil.toxicity) + Number(veil.affinity);

  // 第三个圆显示什么：DiffDock 的在线位姿 > DiffDock 归档位姿 > Vina 位姿 >
  // 参考共晶。预测位姿排在共晶前面，因为它说的是"你投入的这个分子"。
  const pose =
    diffdock.dock.phase === "done"
      ? diffdock.dock.pose
      : archived.state === "ready"
        ? archived.pose
        : null;

  return (
    <div className="page molecule-page">
      <header>
        <h1>#{row.input_index + 1}</h1>
        <span className="sub mono-smiles" title={row.smiles}>
          {row.smiles}
        </span>
        <div className="sp" style={{ display: "flex", gap: "var(--space-2)" }}>
          {veiledTotal > 0 ? (
            <button
              type="button"
              className="icon-btn"
              aria-pressed={revealAll}
              data-wide
              onClick={() => setRevealAll(!revealAll)}
              title={
                revealAll
                  ? "重新遮住域外的分数"
                  : "展开这个分子所有域外的分数。它们仍然不可信。"
              }
            >
              <Icon name={revealAll ? "eye-off" : "eye"} />
              <span className="lbl">
                {revealAll ? "遮住域外分数" : "展开全部域外分数"}
              </span>
            </button>
          ) : null}
          <Mark kind={markOf(row)} />
        </div>
      </header>

      <dl className="facts">
        <div>
          <dt>
            结合
            <Hint label="说明：结合分数" text="模型算出来的 KIBA 分数，不是实验测的。越大越可能黏得住。" />
          </dt>
          <dd className="big">
            <MaskedScore
              value={row.affinity_kiba_score}
              veiled={veil.affinity}
              open={affOpen}
              locked={revealAll}
              onToggle={() => setOpen((o) => ({ ...o, affinity: !o.affinity }))}
              label="结合分数"
              roll
            />
          </dd>
          {trust.affinity === false ? (
            <Mark kind="out" />
          ) : trust.affinity === null ? (
            <span className="t-caption">没选靶点，没算</span>
          ) : null}
        </div>
        <div>
          <dt>
            风险
            <Hint label="说明：毒性风险" text="12 个毒性终点里最高的那一个。" />
          </dt>
          <dd className="big">
            <MaskedScore
              value={row.toxicity_risk_max}
              veiled={veil.toxicity}
              open={toxOpen}
              locked={revealAll}
              onToggle={() => setOpen((o) => ({ ...o, toxicity: !o.toxicity }))}
              label="毒性风险"
              roll
            />
          </dd>
          {trust.toxicity ? null : <Mark kind="out" />}
        </div>
        <div>
          <dt>
            距离
            <Hint label="说明：距离" text="跟训练集里最像的那个分子有多像。越小越不可信。" />
          </dt>
          <dd>
            <Num value={row.applicability_toxicity.nn_tanimoto} roll />
          </dd>
        </div>
        <div>
          <dt>分子量</dt>
          <dd>
            <Num value={row.descriptors.mol_weight} digits={3} roll />
          </dd>
        </div>
        <div>
          <dt>cLogP</dt>
          <dd>
            <Num value={row.descriptors.clogp} roll />
          </dd>
        </div>
        <div>
          <dt>TPSA</dt>
          <dd>
            <Num value={row.descriptors.tpsa} digits={2} roll />
          </dd>
        </div>
      </dl>

      <div className="mol-grid">
        {/* `data-port` 给跨页形变定名字（见 orbit.css）。用属性而不是
            `nth-of-type`：那个按位置数，在这三格之间插一个 figure 就会把名字
            整体错位，而且错得静默 —— 形变会悄悄挂到错的圆上。 */}
        <figure className="port flat-port" data-port="flat">
          <div className="orb-slot">
            {detail ? <FlatView svg={detail.svg} /> : null}
          </div>
          <figcaption>
            <b>投入的分子 · 平面</b>
            {attribution === null
              ? "化学家画分子的那种画法，它只说这个分子是什么。"
              : attributed === null
                ? `归因没算出来，所以没有高亮（${"error" in attribution ? attribution.error : ""}）。`
                : highlighted.length > 0
                  ? `琥珀色的是原子 ${highlighted.join("、")}：单独遮住它们，某个毒性终点的概率就下降。图上的小数字是原子序号（从 0 数），右边的归因表和三维图里用的是同一套。`
                  : "没有原子被标出：遮住任何单个原子，12 个毒性终点的概率都没有下降，所以这张图上没有高亮，也没有序号。"}
          </figcaption>
        </figure>

        <figure className="port" data-port="molecule">
          <div className="orb-slot">
            {state === "loading" ? (
              <div className="orb">
                <div className="v3-cover">
                  <div className="v3-load">
                    <Progress value={null} label="正在算三维构象" />
                    <span>正在算三维构象…</span>
                  </div>
                </div>
              </div>
            ) : state === "fail" ? (
              <div className="orb">
                <div className="v3-cover">
                  <Empty
                    icon="warn"
                    kind="warn"
                    title="这个分子的细节没取到"
                    body={reason ?? undefined}
                  />
                </div>
              </div>
            ) : detail ? (
              <MoleculeView
                weights={weights}
                highlighted={highlighted}
                nAtoms={detail.n_atoms}
                molblock={detail.molblock}
                onMode={setMolMode}
              />
            ) : null}
          </div>
          <figcaption>
            <b>投入的分子 · 自生成构象</b>
            {detail ? `${detail.n_atoms} 个原子。` : ""}
            {!detail?.molblock
              ? "立体形状没有算出来。"
              : molMode.skin === "space"
                ? "每个球是原子的范德华半径 —— 这是这个分子占多大一团。不在任何口袋里，不是对接结果。颜色只表示元素。"
                : molMode.skin === "stick"
                  ? "只画骨架怎么连，不画原子大小。不在任何口袋里，不是对接结果。颜色只表示元素。"
                  : molMode.attribution && weights
                    ? highlighted.length > 0
                      ? "这是 RDKit 自己摆出来的单分子形状，不是对接结果。球越大 = 遮住这个原子时，12 个毒性终点里变化最大的那个变得越多；带数字的是平面图上标出的那几个原子。颜色只表示元素。"
                      : "这是 RDKit 自己摆出来的单分子形状，不是对接结果。球越大 = 遮住这个原子时，12 个毒性终点里变化最大的那个变得越多；没有原子需要标序号。颜色只表示元素。"
                    : weights
                      ? "归因关着，球大小统一，只表示元素。不是对接结果。"
                      : "没有归因数据，球大小统一，只表示元素。不是对接结果。"}
          </figcaption>
        </figure>

        <figure className="port" data-port="pocket" data-content={pose ? "pose" : "reference"}>
          <div className="orb-slot">
            {pose ? (
              <PoseView key={`${pose.source}:${pose.pdb_id}:${pose.ligand}`} pose={pose} />
            ) : (
              <PocketView
                smiles={row.smiles}
                onPose={setVinaPose}
                onDocking={setVinaRunning}
              />
            )}
          </div>
          <figcaption>
            {pose ? (
              <>
                <b>
                  预测结合姿态 · {pose.method}
                  {pose.source === "job" ? " · 刚刚在线算的" : " · 归档结果"}
                </b>
                这是<strong>模型预测</strong>的位置，不是实验结构：受体是实验解出的{" "}
                {pose.pdb_id}，里面的小分子是 {pose.method} 盲搜整个蛋白、把
                <strong>你投入的这个分子</strong>放进去的结果。数字见右边「预测位姿」。
              </>
            ) : vinaPose ? (
              <>
                <b>预测结合姿态 · AutoDock Vina · 已知口袋</b>
                这是<strong>你投入的这个分子</strong>被 Vina 对接进去的姿势，分数{" "}
                {vinaPose.vina_score.toFixed(2)} kcal/mol，九个姿势里最好的一个。
                搜索范围是共晶给出的口袋，不是整个蛋白。同一套设置在 447 个复合物上
                实测：最好那个姿势落在 2 Å 以内的占 52.8%，九个里至少一个落在 2 Å
                以内的占 78.5%。
              </>
            ) : vinaRunning ? (
              <>
                <b>口袋 · 参考共晶（不是对接结果）</b>
                正在用 Vina 把<strong>你投入的这个分子</strong>对接进去，要几十秒。
                现在画的还是实验解出的复合物，里面那个小分子是跟着晶体一起解出来的
                配体，<strong>不是</strong>你投入的这个。
              </>
            ) : (
              <>
                <b>口袋 · 参考共晶（不是对接结果）</b>
                实验解出的复合物。里面那个小分子是跟着晶体一起解出来的配体，
                <strong>不是</strong>你投入的这个，也<strong>没有</strong>把它对接进去。
                {archived.state === "loading" ? " 正在查有没有这个分子的归档位姿…" : null}
                {archived.state === "ready" && targetId
                  ? " 这个分子对这个靶点没有归档位姿。"
                  : null}
                {archived.state === "idle" && !targetId
                  ? " 这一批没选靶点，所以没有位姿可查。"
                  : null}
              </>
            )}
            {archived.state === "fail" ? (
              <span className="pose-note" data-k="warn" role="status">
                归档位姿没查到：{archived.reason}
              </span>
            ) : null}
            {pose === null ? <DockControls docking={diffdock} targetId={targetId} /> : null}
          </figcaption>
        </figure>

        <div className="side scroll">
          <div className="panel eps-panel">
            <h2>
              12 个毒性终点
              <Hint label="说明：12 个毒性终点" text="等渗校准后的概率。风险就是其中最高的那个。" />
            </h2>
            {veil.toxicity ? (
              <button
                type="button"
                className="veil wide"
                aria-expanded={toxOpen}
                aria-label={
                  toxOpen
                    ? "12 个毒性终点在适用域之外，不可信。点击重新遮住"
                    : "12 个毒性终点：此分数在适用域之外，展开查看"
                }
                disabled={revealAll}
                onClick={() => setOpen((o) => ({ ...o, toxicity: !o.toxicity }))}
              >
                <Icon name={toxOpen ? "eye-off" : "eye"} />
                {toxOpen
                  ? "域外 · 这 12 个数不可信"
                  : "域外 · 12 个终点已遮住，点击展开"}
              </button>
            ) : null}
            <div className="eps" data-veiled={toxHidden}>
              {endpoints.map((e, i) => (
                <div
                  className="ep"
                  key={e}
                  data-top={!toxHidden && i === topIndex}
                  style={{ "--bar-delay": `${i * 35}ms` } as React.CSSProperties}
                >
                  <span title={e}>{e}</span>
                  <div className="track">
                    <i style={{ "--v": toxHidden ? 0 : (values[i] ?? 0) } as React.CSSProperties} />
                  </div>
                  <b>{toxHidden ? <span aria-hidden="true">••</span> : <Num value={values[i]} digits={2} />}</b>
                </div>
              ))}
            </div>
            {batch.result.toxicity_primary === "raw" ? (
              <p className="t-caption" style={{ margin: 0, color: "var(--sem-warn)" }}>
                这些是未校准的原始分数，只能比大小，不能当概率读。
              </p>
            ) : null}

            {detail && Object.keys(detail.structural_alerts).length > 0 ? (
              <details>
                <summary>
                  结构警示 {Object.keys(detail.structural_alerts).length} 条
                </summary>
                <ul className="alerts">
                  {Object.entries(detail.structural_alerts).map(([name, idx]) => (
                    <li key={name}>
                      {name} <span className="t-caption">{idx.length} 处</span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>

          {detail ? <AttributionPanel detail={detail} /> : null}
          {detail ? <NeighbourPanel detail={detail} /> : null}
          {pose ? <PosePanel pose={pose} /> : null}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ 子面板 */

/**
 * 在线对接的控件，放在第三个圆的图注里。
 *
 * 三种状态必须各说各的话：没配置（按钮禁用并说明为什么）、跑着（进度加预期
 * 时长，CPU 上很慢，没有预期管理用户会以为卡死）、失败（原样显示后端的话）。
 */
function DockControls({
  docking,
  targetId,
}: {
  docking: Docking;
  targetId: string | null;
}) {
  const { dockable, availability, dock, start } = docking;
  if (!targetId) return null;
  if (!dockable) {
    return (
      <span className="pose-note">
        在线对接目前只支持 EGFR（{DOCKABLE_TARGET}），这一批的靶点是 {targetId}。
      </span>
    );
  }
  if (availability === null) {
    return <span className="pose-note">正在确认这台服务器能不能做对接…</span>;
  }
  if (availability === "unknown") {
    return (
      <span className="pose-note" data-k="warn">
        查不到对接服务的状态，所以不提供「预测结合姿态」。
      </span>
    );
  }

  const typical = availability.typical_seconds;
  const busy = dock.phase === "submitting" || dock.phase === "running";
  return (
    <span className="pose-run">
      <button
        type="button"
        className="btn sm"
        disabled={!availability.enabled || busy}
        onClick={() => void start()}
        aria-describedby="pose-run-note"
      >
        <Icon name="molecule" />
        预测结合姿态
      </button>
      <span id="pose-run-note" className="pose-note" data-k={availability.enabled ? undefined : "warn"}>
        {availability.enabled
          ? `用 ${availability.backend || "对接后端"} 把这个分子放进 EGFR${
              typical !== null ? `，通常要 ${Math.round(typical)} 秒` : ""
            }。结果是模型预测，不是实验。`
          : `这台服务器没有开启在线对接。${availability.note}`}
      </span>
      {/* 只有阶段变化才进读屏的播报区；已用秒数每 1.5 秒变一次，放进去会一直念。 */}
      <span className="sr" role="status" aria-live="polite">
        {dock.phase === "submitting"
          ? "正在提交对接任务"
          : dock.phase === "running"
            ? "对接任务运行中"
            : dock.phase === "done"
              ? "对接完成，预测位姿已显示"
              : dock.phase === "failed"
                ? "对接失败"
                : ""}
      </span>
      {busy ? (
        <span className="pose-progress">
          <Progress value={null} label="对接任务运行中" />
          <span className="t-caption">
            {dock.phase === "submitting"
              ? "正在提交…"
              : `对接在 CPU 上跑，已等 ${Math.round(dock.elapsedMs / 1000)} 秒` +
                (typical !== null
                  ? `（通常要 ${Math.round(typical)} 秒${
                      dock.elapsedMs / 1000 > typical * 1.5
                        ? "，这次比通常慢，但还在跑，不是卡死"
                        : ""
                    }）`
                  : "")}
            。换分子或离开这一页会停止等待。
          </span>
        </span>
      ) : null}
      {dock.phase === "failed" ? (
        <span className="pose-note" data-k="danger" role="alert">
          对接没成功：{dock.error}
        </span>
      ) : null}
    </span>
  );
}

/** 原子归因：2D 图上标出的原子，以及它们各自到底有多大影响。 */
function AttributionPanel({ detail }: { detail: MoleculeDetail }) {
  const a = detail.attribution;
  if (!("max_per_atom" in a)) {
    return (
      <div className="panel">
        <h2>原子归因</h2>
        <p className="t-caption" style={{ margin: 0 }}>
          没算出来：{a.error}。所以平面图上没有高亮。
        </p>
      </div>
    );
  }

  // 警示结构覆盖到的原子，表里单独标一列：归因说"哪个原子重要"，警示说
  // "哪个子结构有已知毒性"，两者重合才值得多看一眼。
  const alertAtoms = new Set(Object.values(detail.structural_alerts).flat());
  const maxValue = Math.max(...a.highlighted_atoms.map((i) => a.max_per_atom[i] ?? 0), 1e-9);

  return (
    <div className="panel">
      <h2>
        原子归因
        <Hint
          label="说明：原子归因怎么读"
          text={
            `${a.method}\n\n单个原子的遮蔽会低估一个基团的作用：拿掉环氧的一个原子，剩下的环境几乎一样。只当作线索，不当作解释。`
          }
        />
      </h2>
      {a.highlighted_atoms.length === 0 ? (
        <p className="t-caption" style={{ margin: 0 }}>
          没有原子被标出：遮住任何一个原子，12 个终点的概率都没有下降（最大下降量不大于 0），所以平面图上没有琥珀色，三维图里也不标序号。
        </p>
      ) : (
        <table className="mini">
          <caption className="sr">
            被标在平面图上的原子，按最大下降量从大到小
          </caption>
          <thead>
            <tr>
              <th scope="col">原子</th>
              <th scope="col">最大下降</th>
              <th scope="col">终点</th>
              <th scope="col">警示</th>
            </tr>
          </thead>
          <tbody>
            {a.highlighted_atoms.map((atom) => {
              const value = a.max_per_atom[atom] ?? 0;
              const row = a.per_atom[atom] ?? [];
              // 这个原子对哪个终点的影响最大。行里全是 0 时没有"最大"可言。
              let best = -1;
              row.forEach((v, j) => {
                if (best < 0 || v > row[best]) best = j;
              });
              return (
                <tr key={atom}>
                  <th scope="row">{atom}</th>
                  <td>
                    <span className="num">{value.toFixed(4)}</span>
                    <span
                      className="att-bar"
                      style={{ "--v": Math.abs(value) / maxValue } as React.CSSProperties}
                      aria-hidden="true"
                    />
                  </td>
                  <td title={best >= 0 ? a.endpoints[best] : undefined}>
                    {best >= 0 ? (a.endpoints[best] ?? "—") : "—"}
                  </td>
                  <td>{alertAtoms.has(atom) ? "是" : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** 离训练集多远，以及后端按详情页收到的那个门限给的结论。 */
function NeighbourPanel({ detail }: { detail: MoleculeDetail }) {
  const nn = detail.nearest_training_neighbour;
  return (
    <div className="panel">
      <h2>
        离训练集多远
        <Hint label="说明：最近的训练分子" text={nn.note} />
      </h2>
      <p className="t-caption" style={{ margin: 0 }}>
        {nn.reference_size} 个 {nn.reference_split} 训练分子里，最像的那个 Tanimoto{" "}
        <b>{nn.tanimoto === null ? "—" : nn.tanimoto.toFixed(3)}</b>
        {nn.threshold !== null ? `，门限 ${nn.threshold.toFixed(2)}` : ""}。
      </p>
      <p className="t-caption" style={{ margin: 0 }}>
        <Mark kind={nn.in_domain ? "ok" : "out"} /> · {nn.advice}
      </p>
    </div>
  );
}

/** 预测位姿的数字。每一个都带上它是什么，不让读者把置信度当成结合概率。 */
function PosePanel({ pose }: { pose: PredictedPose }) {
  return (
    <div className="panel">
      <h2>
        预测位姿
        <Hint
          label="说明：预测位姿的数字"
          text={
            "置信度是 DiffDock 自己对候选位姿的排序分，不是结合概率，也不是亲和力。\n\n" +
            "PoseBusters 检查的是化学与几何上合不合理（键长、碰撞、与蛋白的距离等，不含 RMSD）；合理不等于结合得对。"
          }
        />
      </h2>
      <dl className="facts compact">
        <div>
          <dt>方法</dt>
          <dd>
            {pose.method} · 第 {pose.rank} 名
          </dd>
        </div>
        <div>
          <dt>来源</dt>
          <dd>{pose.source === "job" ? "刚刚在线算的" : "归档（离线算好的）"}</dd>
        </div>
        <div>
          <dt>受体</dt>
          <dd>{pose.pdb_id}（实验结构）</dd>
        </div>
        <div>
          <dt>置信度</dt>
          <dd>
            <Num value={pose.confidence} digits={2} />
          </dd>
        </div>
        <div>
          <dt>RMSD</dt>
          <dd>
            {pose.rmsd_angstrom === null ? (
              "没有参考可比"
            ) : (
              <>
                <Num value={pose.rmsd_angstrom} digits={2} suffix=" Å" />
                <span className="t-caption"> 对晶体配体</span>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt>PoseBusters</dt>
          <dd>
            {pose.posebusters_checks_passed} / {pose.posebusters_checks_total} 项通过
            <span className="t-caption">
              {pose.posebusters_valid ? "（有效）" : "（未全部通过）"}
            </span>
          </dd>
        </div>
      </dl>
      <p className="t-caption" style={{ margin: 0 }}>
        搜索方式：{pose.search}。
      </p>
    </div>
  );
}
