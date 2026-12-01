/**
 * 单体页：一个分子的三维长相、它为什么会黏住、以及 12 个毒性终点。
 *
 * 两个三维视图**同屏**。分子图回答"这是什么"，口袋图回答"为什么会黏住" ——
 * 两个不同的问题，少一个这一页就只答了一半。
 *
 * 口袋里那个小分子**不是**你投入的分子，是晶体里本来就有的配体。这句话写死
 * 在图注里：把参照配体说成"你投入的分子"是这个面板最容易撒的谎。
 */

import { useEffect, useState } from "react";
import {
  ApiError,
  getMolecule,
  type DockResult,
  type MoleculeDetail,
} from "../lib/api";
import { useStore } from "../lib/store";
import { trustOf } from "../lib/trust";
import { Icon } from "../ui/Icon";
import { Empty, Hint, Mark, Num, Progress, markOf } from "../ui/bits";
import {
  FlatView,
  MoleculeView,
  PocketView,
  type MolShow,
} from "../ui/Viewer3D";

export function MoleculePage({ onBack }: { onBack: () => void }) {
  const { batch, focus } = useStore();
  const row = batch?.result.rows.find((r) => r.input_index === focus) ?? null;

  const [detail, setDetail] = useState<MoleculeDetail | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "fail">("idle");
  const [reason, setReason] = useState<string | null>(null);
  /** 三维视图现在的画法。图注据此改口 —— 关了归因还写"球越大"就是撒谎。 */
  const [molMode, setMolMode] = useState<MolShow>({
    skin: "ball",
    attribution: true,
  });
  /** 对接出来的姿势。由 `PocketView` 回报，图注据此改口径。 */
  const [pose, setPose] = useState<DockResult | null>(null);
  /** 对接是不是还在跑。图注据此在"正在对接"和"停下了"之间改口。 */
  const [docking, setDocking] = useState(false);

  useEffect(() => {
    if (!row || row.error !== null) {
      setDetail(null);
      setState("idle");
      return;
    }
    const controller = new AbortController();
    setState("loading");
    setDetail(null);
    setReason(null);
    getMolecule(row.smiles, { signal: controller.signal })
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
  }, [row]);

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

  const weights =
    detail && "max_per_atom" in detail.attribution
      ? detail.attribution.max_per_atom
      : null;

  return (
    <div className="page molecule-page">
      <header>
        <h1>#{row.input_index + 1}</h1>
        <span className="sub mono-smiles" title={row.smiles}>
          {row.smiles}
        </span>
        <div className="sp">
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
            <Num value={row.affinity_kiba_score} roll />
          </dd>
          {trustOf(row).affinity === false ? (
            <Mark kind="out" />
          ) : trustOf(row).affinity === null ? (
            <span className="t-caption">没选靶点，没算</span>
          ) : null}
        </div>
        <div>
          <dt>
            风险
            <Hint label="说明：毒性风险" text="12 个毒性终点里最高的那一个。" />
          </dt>
          <dd className="big">
            <Num value={row.toxicity_risk_max} roll />
          </dd>
          {trustOf(row).toxicity ? null : <Mark kind="out" />}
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
            化学家画分子的那种画法。它只说这个分子<strong>是什么</strong>，
            形状看右边那个。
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
                nAtoms={detail.n_atoms}
                molblock={detail.molblock}
                onMode={setMolMode}
              />
            ) : null}
          </div>
          <figcaption>
            <b>投入的分子 · 三维</b>
            {detail ? `${detail.n_atoms} 个原子。` : ""}
            {!detail?.molblock
              ? "立体形状还没接进来。"
              : molMode.skin === "space"
                ? "每个球是原子的范德华半径 —— 这是这个分子占多大一团。颜色只表示元素。"
                : molMode.skin === "stick"
                  ? "只画骨架怎么连，不画原子大小。颜色只表示元素。"
                  : molMode.attribution && weights
                    ? "球越大 = 遮住这个原子时，12 个毒性终点里变化最大的那个变得越多；颜色只表示元素。"
                    : weights
                      ? "归因关着，球大小统一，只表示元素。"
                      : "没有归因数据，球大小统一，只表示元素。"}
          </figcaption>
        </figure>

        <figure className="port" data-port="pocket">
          <div className="orb-slot">
            <PocketView
              smiles={row.smiles}
              onPose={setPose}
              onDocking={setDocking}
            />
          </div>
          <figcaption>
            <b>口袋 · 为什么会黏住</b>
            {pose ? (
              <>
                这是<strong>你投入的这个分子</strong>被 AutoDock Vina 对接进去的
                姿势，分数 {pose.vina_score.toFixed(2)} kcal/mol，九个姿势里最好的
                一个。同一套设置在 447 个复合物上实测：最好那个姿势落在 2 Å 以内
                的占 52.8%，九个里至少一个落在 2 Å 以内的占 78.5%。
              </>
            ) : docking ? (
              <>
                正在把<strong>你投入的这个分子</strong>对接进去，要几十秒。现在
                画的还是实验解出的复合物，里面那个小分子是跟着晶体一起解出来的
                配体，<strong>不是</strong>你投入的这个。
              </>
            ) : (
              <>
                对接停下了。现在画的是实验解出的复合物，里面那个小分子是跟着晶
                体一起解出来的配体，<strong>不是</strong>你投入的这个。
              </>
            )}
          </figcaption>
        </figure>

        <div className="panel eps-panel">
          <h2>
            12 个毒性终点
            <Hint label="说明：12 个毒性终点" text="等渗校准后的概率。风险就是其中最高的那个。" />
          </h2>
          <div className="eps">
            {endpoints.map((e, i) => (
              <div
                className="ep"
                key={e}
                data-top={i === topIndex}
                style={{ "--bar-delay": `${i * 35}ms` } as React.CSSProperties}
              >
                <span title={e}>{e}</span>
                <div className="track">
                  <i style={{ "--v": values[i] ?? 0 } as React.CSSProperties} />
                </div>
                <b>
                  <Num value={values[i]} digits={2} />
                </b>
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
      </div>
    </div>
  );
}

