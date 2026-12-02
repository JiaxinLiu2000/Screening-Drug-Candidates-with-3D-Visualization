/**
 * 这些数从哪儿来。
 *
 * 一个会给出数字的界面，必须能回答"凭什么"。这一页列出真正在跑的模型、它们
 * 在哪一折上测的、测出多少 —— 全部从 `/api/models` 取，不是写死在前端的。
 * 写死会漂：换了模型而页面还在宣传旧分数，是这类界面最容易犯的错。
 *
 * 两个亲和力模型都列出来，并且说清楚为什么只有一个在服务：
 *   - `affinity_frozen_mlp` 回答基准的问题（已知分子 × 已知蛋白的未测配对），
 *     0.8510 对那个问题是对的。
 *   - `affinity_extra_trees_cold` 回答界面的问题（给模型没见过的分子打分）。
 *     随机划分根本问不出这个问题 —— 2030 个分子全在训练折里。
 */

import type { ModelEntry, ModelsResponse } from "../lib/api";
import { apiBase } from "../lib/api";
import { Icon } from "../ui/Icon";
import { Empty, Hint } from "../ui/bits";
import { SCALE } from "../lib/scale";

/**
 * 这个模型的分数是在哪一折上量的。
 *
 * 注册表把它记在两个不同的位置：`affinity_extra_trees_cold` 放在条目顶层
 * （`split`），`toxicity_gin` 放在 `metrics.split` 里。原来只读后者，于是
 * 四个模型里三个显示「—」，而其中一个的数据明明就在旁边。
 *
 * 读不到就显示「—」，不猜。剩下两个模型的注册表里确实没有记这件事，
 * 要等下一次 `src/38_export_models.py` 重新导出才会有 —— 那会重新训练，
 * 不该为了填一个表格里的格子去跑。
 */
function foldOf(model: ModelEntry): string {
  if (typeof model.split === "string" && model.split) return model.split;
  const m = model.metrics;
  for (const key of ["split", "fold", "evaluated_on"]) {
    const v = m[key];
    if (typeof v === "string" && v) return v;
  }
  return "—";
}

function metric(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value)
    ? value.toFixed(4)
    : "—";
}

const TASK_LABEL: Record<string, string> = {
  affinity: "结合",
  toxicity: "毒性",
  multitask: "多任务",
};

export function ProvenancePage({ models }: { models: ModelsResponse | null }) {
  if (!models) {
    return (
      <div className="page">
        <Empty
          icon="warn"
          kind="warn"
          title="读不到模型清单"
          body={`打分服务（${apiBase}）没有回应 /api/models。服务起来之后刷新。`}
        />
      </div>
    );
  }

  const serving = models.models.filter((m) => m.loaded);

  return (
    <div className="page prov-page scroll">
      <header>
        <h1>这些数从哪儿来</h1>
        <span className="sub">
          {serving.length} 个模型在内存里 · 全部从服务现读，不是写死的
        </span>
      </header>

      <section className="panel">
        <h2>
          环图那把尺子
          <Hint label="说明：环图那把尺子" text="轴的参照和报告的准确率必须同源，否则两者描述的不是同一批数据。" />
        </h2>
        <dl className="facts">
          <div>
            <dt>这一折的中位</dt>
            <dd>{SCALE.median.toFixed(4)}</dd>
          </div>
          <div>
            <dt>四分位</dt>
            <dd>
              {SCALE.q1.toFixed(4)}–{SCALE.q3.toFixed(4)}
            </dd>
          </div>
          <div>
            <dt>±{SCALE.band} 内占</dt>
            <dd>{SCALE.withinBand}</dd>
          </div>
          <div>
            <dt>轴的范围</dt>
            <dd>
              {SCALE.lo.toFixed(1)}–{SCALE.hi.toFixed(1)}
            </dd>
          </div>
        </dl>
        <p className="t-caption" style={{ margin: 0 }}>
          取自 kiba_cold_drug_seed0 的 test 折（12,126 对）——
          也就是在服务的那个模型训练与评测所在的那一折。p1 10.1000 / p99 14.4002，
          所以这个范围覆盖约 98%；超出的点夹到边缘并标一个 ! ，不画到框外。
        </p>
      </section>

      <section className="panel">
        <h2>在跑的模型</h2>
        <table className="data">
          <thead>
            <tr>
              <th>名字</th>
              <th>管什么</th>
              <th>在哪儿测的</th>
              <th className="n">Pearson r</th>
              <th className="n">CI</th>
              <th className="n">RMSE</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody>
            {models.models.map((m) => (
              <tr key={m.name} data-out={!m.loaded}>
                <td title={m.description}>{m.name}</td>
                <td>{TASK_LABEL[m.task] ?? m.task}</td>
                <td>{foldOf(m)}</td>
                <td className="n">{metric(m.metrics.pearson_r)}</td>
                <td className="n">{metric(m.metrics.ci)}</td>
                <td className="n">{metric(m.metrics.rmse)}</td>
                <td>
                  {m.loaded ? (
                    <span style={{ color: "var(--sem-ok)" }}>
                      <Icon name="check" /> 在用
                    </span>
                  ) : (
                    <span style={{ color: "var(--fg-muted)" }}>没载入</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <details>
          <summary>为什么有两个结合模型，只用一个</summary>
          <p className="t-caption">
            <code>affinity_frozen_mlp</code> 回答的是基准的问题：一个已知分子和
            一个已知蛋白之间，没测过的那一对是多少。它的 0.8510 对那个问题是对的。
            但这个界面问的是另一件事 —— 给一个模型从没见过的分子打分。
            在随机划分上这个问题根本问不出来，因为 2030 个分子全都出现在训练折里。
            <code>affinity_extra_trees_cold</code> 训练在 cold-drug 划分上，
            测试分子真的不在训练集里，所以它才是界面在用的那个。两个数都报，
            因为它们回答的不是同一个问题。
          </p>
        </details>
      </section>

      <section className="panel">
        <h2>
          校准
          <Hint label="说明：校准" text="没校准的分数只能比大小，不能当概率读。" />
        </h2>
        <p className="t-caption" style={{ margin: 0 }}>
          {models.calibration.source === "shipped"
            ? "来源：随仓库提交的验证折曲线（已按 toxicity_gin 的 sha256 校验）。"
            : models.calibration.source === "fitted"
              ? "来源：本机用原始 Tox21 标签现场拟合。"
              : "来源：没有 —— 仓库里没有提交的曲线，本机也没有原始 Tox21 标签可拟合，分数未校准。"}
        </p>
        {models.calibration.available ? (
          <dl className="facts">
            <div>
              <dt>方法</dt>
              <dd style={{ fontSize: "var(--fs-sm)" }}>
                {models.calibration.method}
              </dd>
            </div>
            <div>
              <dt>校准了几个终点</dt>
              <dd>{models.calibration.n_endpoints_calibrated} / 12</dd>
            </div>
          </dl>
        ) : (
          <Empty
            icon="warn"
            kind="warn"
            title="现在没有校准"
            body={models.calibration.note || "毒性分数是未校准的，只能比大小。"}
          />
        )}
      </section>

      <section className="panel">
        <h2>怎么核对</h2>
        <p className="t-caption" style={{ margin: 0 }}>
          每个模型文件的 sha256 都记在 <code>models/registry.json</code> 里，
          服务端加载时会逐个核对，对不上就报错而不是继续跑。上面这张表里的
          分数就是从那份注册表读出来的。
        </p>
        <ul className="sha-list">
          {serving.map((m) => (
            <li key={m.name}>
              <span>{m.file}</span>
              <code title={m.sha256}>{m.sha256.slice(0, 16)}…</code>
              <span className="t-caption">
                {(m.bytes / 1e6).toFixed(1)} MB
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
