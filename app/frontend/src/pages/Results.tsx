/**
 * 结果页：一圈点，加一列排名。
 *
 * 环图答"这一批行不行"，排名答"哪一个"。两个都要，因为极坐标把顺序这件事
 * 丢掉了：同半径的两个分子一样好，眼睛分不出谁在前。
 *
 * 筛掉的点是**淡出**，不是删掉。少了几个点读者不会发现，淡了会 —— 而"我现在
 * 看的不是全部"这件事必须看得见。
 */

import {
  useCallback,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import type { ScreenRow } from "../lib/api";
import { usePrewarmDock } from "../lib/dock";
import { useStore } from "../lib/store";
import { Icon } from "../ui/Icon";
import { Empty, Hint, Mark, MaskedScore, Num, markOf } from "../ui/bits";
import { Ring, rowsToPoints, type HoverInfo } from "../ui/Ring";
import { tallyTrust, veiledOf } from "../lib/trust";

type SortKey = "bind" | "risk" | "dist" | "input";

const SORT_LABEL: Record<SortKey, string> = {
  bind: "结合",
  risk: "风险",
  dist: "距离",
  input: "顺序",
};

/**
 * 预测值和实测值对得上吗。
 *
 * 只在「这一批是抽出来的」时候才有东西可算：手贴的分子没有答案。
 * 返回 null 表示没有任何一行能比对 —— 界面就不显示这个开关，
 * 而不是显示一个"0 个"的空壳。
 *
 * 这里**不**算 Pearson r。一批 50 个分子里通常只有几十个有答案，而 KIBA 的
 * 真实值本身极度集中（半数落在 11.20–11.95），样本量这么小的相关系数会被
 * 一两个点左右到任何值。平均绝对误差没有这个问题：它就是"平均差多少"，
 * 读者能直接拿它和轴上的刻度比。
 */
function compareToTruth(
  rows: ScreenRow[],
  bySmiles: Record<string, number>,
): { n: number; mae: number; worst: number; worstIndex: number } | null {
  let n = 0;
  let total = 0;
  let worst = 0;
  let worstIndex = -1;
  for (const r of rows) {
    const measured = bySmiles[r.smiles];
    if (measured === undefined || r.affinity_kiba_score === null) continue;
    const error = Math.abs(r.affinity_kiba_score - measured);
    n += 1;
    total += error;
    if (error > worst) {
      worst = error;
      worstIndex = r.input_index;
    }
  }
  return n === 0 ? null : { n, mae: total / n, worst, worstIndex };
}

/** 导出成 CSV。用户要把结果带走 —— 没有导出，这个界面就是个只读的橱窗。 */
function toCsv(rows: ScreenRow[], endpoints: string[]): string {
  const head = [
    "input_index",
    "smiles",
    "error",
    "affinity_kiba_score",
    "toxicity_risk_max",
    "in_domain_toxicity",
    "nn_tanimoto_toxicity",
    "in_domain_affinity",
    "mol_weight",
    "clogp",
    "tpsa",
    ...endpoints.map((e) => `tox_${e}`),
  ];
  const cell = (v: unknown): string => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    // CSV 注入：以 = + - @ 开头的单元格会被 Excel 当公式执行。前缀一个单引号
    // 是 OWASP 的建议做法 —— 这个文件的内容里有用户自己给的 SMILES。
    const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(guarded) ? `"${guarded.replaceAll('"', '""')}"` : guarded;
  };
  const body = rows.map((r) =>
    [
      r.input_index,
      r.smiles,
      r.error,
      r.affinity_kiba_score,
      r.toxicity_risk_max,
      r.applicability_toxicity.in_domain,
      r.applicability_toxicity.nn_tanimoto,
      r.applicability_affinity?.in_domain ?? "",
      r.descriptors.mol_weight,
      r.descriptors.clogp,
      r.descriptors.tpsa,
      ...endpoints.map((e) => r.toxicity_calibrated[e] ?? r.toxicity_raw[e] ?? ""),
    ]
      .map(cell)
      .join(","),
  );
  return [head.join(","), ...body].join("\n");
}

export function ResultsPage({ onOpenMolecule }: { onOpenMolecule: () => void }) {
  const { batch, focus, setFocus, prefs, setPrefs, toast } = useStore();
  const [sort, setSort] = useState<SortKey>("bind");
  const [hover, setHover] = useState<HoverInfo | null>(null);
  // 默认关着：用户裁定过「先看预测，再揭晓」。一进来就显示答案，
  // 读者永远不会先对着预测形成判断，这个演示也就没有了意义。
  const [reveal, setReveal] = useState(false);
  // 域外分数默认遮住。两层开关：整批一个（`revealAll`，50 行不必点 50 次），
  // 以及逐个展开（`opened`，键是「行号:哪个分数」）。两者独立，批量开着时
  // 单个开关不起作用 —— 见 MaskedScore 的 `locked`。
  const [revealAll, setRevealAll] = useState(false);
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const toggleOpened = useCallback((key: string) => {
    setOpened((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }, []);

  // `batch` 才是稳定的身份；`batch?.result.rows ?? []` 每次渲染都是一个新
  // 数组，拿它当依赖的话下面三个 memo 一个都不会生效（lint 也会这么说）。
  const result = batch?.result ?? null;
  const rows = result?.rows;

  // 提前开跑：用户停在环这边的这几十秒本来就在流逝，等他点进单体页再对接就
  // 是白等一次。放在早退之前 —— hook 不能写在 `if (!batch)` 后面。
  usePrewarmDock(rows?.find((r) => r.input_index === focus)?.smiles);

  const sorted = useMemo(() => {
    if (!rows) return [];
    const by: Record<SortKey, (r: ScreenRow) => number> = {
      bind: (r) => -(r.affinity_kiba_score ?? -Infinity),
      risk: (r) => r.toxicity_risk_max ?? Infinity,
      dist: (r) => -(r.applicability_toxicity.nn_tanimoto ?? -Infinity),
      input: (r) => r.input_index,
    };
    // 不可信的永远沉底，无论按什么排。排序改的是"先看谁"，不改"能不能信"。
    return [...rows].sort((a, b) => {
      const ta = markOf(a) === "ok" ? 0 : 1;
      const tb = markOf(b) === "ok" ? 0 : 1;
      return ta - tb || by[sort](a) - by[sort](b);
    });
  }, [rows, sort]);

  /** 抽出来的那批才有答案可比。手贴的批次 `truth` 是 undefined。 */
  const truth = batch?.truth ?? null;
  const agreement = useMemo(
    () => (rows && truth ? compareToTruth(rows, truth.bySmiles) : null),
    [rows, truth],
  );

  const points = useMemo(
    () =>
      rows
        ? rowsToPoints(rows, (r) => prefs.trustedOnly && markOf(r) !== "ok")
        : [],
    [rows, prefs.trustedOnly],
  );

  // 「只看可信」以前只作用在环图上，名单纹丝不动 —— 按钮说只看可信，旁边
  // 却还列着五十个不可信的。名单收窄，环图保留压暗的点：收窄的是"读哪几
  // 个"，不是"有哪几个"，被收起来的数量在名单末尾写明。
  const listed = useMemo(
    () => (prefs.trustedOnly ? sorted.filter((r) => markOf(r) === "ok") : sorted),
    [sorted, prefs.trustedOnly],
  );
  const hidden = sorted.length - listed.length;

  /**
   * 为什么"能信"的只有这么几个。
   *
   * 「3 / 53」单独摆着像是坏了。其实两个判断的成因完全不同，而原因就在这批
   * 分子自己身上：它们是激酶抑制剂，对 KIBA 训练集的中位相似度实测 0.66，
   * 对 Tox21 训练集只有 0.28。结合分数因此多半可信，毒性多半不可信 ——
   * 这不是哪里算错了，正是适用域该说的话。
   *
   * 中位数是**从这一批现算的**，不是写死的：换一批分子，这句话跟着变。
   */
  const reach = useMemo(() => {
    if (!rows || rows.length === 0) return null;
    const mid = (xs: number[]) => {
      const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
      if (v.length === 0) return null;
      const i = v.length >> 1;
      return v.length % 2 ? v[i] : (v[i - 1] + v[i]) / 2;
    };
    return {
      toxicity: mid(rows.map((r) => r.applicability_toxicity.nn_tanimoto ?? NaN)),
      affinity: mid(
        rows.map((r) => r.applicability_affinity?.nn_tanimoto ?? NaN)),
      threshold: result?.domain_threshold ?? null,
    };
  }, [rows, result]);

  const download = useCallback(() => {
    if (!batch || !result) return;
    const csv = toCsv(result.rows, result.endpoints);
    // Blob 而不是 data: URI：data: URI 在旧版浏览器里会被当成同源文档打开，
    // 那是一个 XSS 面。文件里还有用户自己给的 SMILES。
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `screen-${batch.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast("ok", `已导出 ${result.rows.length} 行。`);
  }, [batch, result, toast]);

  if (!batch) {
    return (
      <div className="page">
        <Empty
          icon="results"
          title="还没有结果"
          body="先去「投入」给一批分子打分，这里会显示它们围着靶点的分布。"
        />
      </div>
    );
  }

  const all = batch.result.rows;
  // 分子是否可信自己数，不用后端的 n_in_domain —— 那个**只数毒性**
  // （service.screen() 里算的那个），而行上的记号要求两个数字都能信。两处用不同口径，
  // 页面就会同时说"6 / 10 个可以信"和十行里只有一行可信。
  // 分母却用 `n_input`（M10-A）：它是用户投进来的行数，解析失败的行也在里面。
  // 用 `n_scored` 会让一批里坏了几行之后比例反而变好看。
  const trust = tallyTrust(all);
  const nInput = batch.result.n_input;
  const focusRow = all.find((r) => r.input_index === focus) ?? null;
  // 当前排名那一列里有多少个被遮的分数；距离不是模型分数，不遮。
  const veiledCount =
    sort === "dist"
      ? 0
      : listed.filter((r) => {
          const v = veiledOf(r);
          return sort === "risk" ? v.toxicity : v.affinity;
        }).length;

  return (
    <div className="page results-page">
      <header>
        <h1>
          {trust.both} / {nInput}{" "}
          {trust.hasAffinity ? "个两个数都能信" : "个能信"}
        </h1>
        <span className="sub">
          {trust.toxicityOnly > 0
            ? `${trust.toxicityOnly} 个只有毒性能信，结合分数不能。`
            : null}
          {trust.affinityOnly > 0
            ? `${trust.affinityOnly} 个只有结合能信，毒性不能。`
            : null}
          {trust.neither > 0 ? `${trust.neither} 个两个都不能信。` : null}
          {trust.failed > 0 ? `${trust.failed} 行没解析成功。` : null}
          {trust.both === trust.total ? "全都在模型见过的范围里。" : null}
          {reach && reach.toxicity !== null && reach.affinity !== null ? (
            <>
              {" "}
              离 Tox21 只有 <b>{reach.toxicity.toFixed(2)}</b>、离 KIBA{" "}
              <b>{reach.affinity.toFixed(2)}</b>。
            </>
          ) : null}
          <Hint
            label="说明：可信是什么意思"
            text={
              "毒性和结合是两个模型、两套训练集，所以分开判断。一个分子可以很像毒性训练集，却完全不像结合训练集。" +
              "\n\n这一批大多数「不能信」的是毒性那一侧，原因不在模型算错，而在化学空间：抽出来的是激酶抑制剂，" +
              `而毒性模型学的是 Tox21 那套分子。这一批用的门限是 ${batch.result.domain_threshold.toFixed(2)}；` +
              "默认的 0.40 来自弃答实验（results/abstention.json）：" +
              "在 Tox21 的 scaffold 划分上只保留最像训练集的那一半，PR-AUC 从 0.3806 升到 0.4904，" +
              "是唯一一个赢过随机弃答的信号。把同一个门限用在另一类化学上，大面积判为域外正是它该有的反应。"
            }
          />
        </span>
        <div className="sp" style={{ display: "flex", gap: "var(--space-2)" }}>
          {agreement ? (
            <button
              type="button"
              className="icon-btn"
              aria-pressed={reveal}
              onClick={() => setReveal(!reveal)}
              title={
                reveal
                  ? "藏起实测值"
                  : `揭晓这 ${agreement.n} 个分子的实测值（模型一个都没拟合过）`
              }
            >
              <Icon name={reveal ? "eye-off" : "eye"} />
              <span className="lbl">{reveal ? "藏起答案" : "揭晓答案"}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="icon-btn"
            aria-pressed={prefs.trustedOnly}
            onClick={() => setPrefs({ trustedOnly: !prefs.trustedOnly })}
            title="只看可信的"
          >
            <Icon name="filter" />
            <span className="lbl">只看可信</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-pressed={revealAll}
            data-wide
            onClick={() => setRevealAll(!revealAll)}
            title={
              revealAll
                ? "重新遮住域外的分数"
                : "展开所有域外分数。它们仍然不可信，只是不再被遮住。"
            }
          >
            <Icon name={revealAll ? "eye-off" : "eye"} />
            <span className="lbl">
              {revealAll ? "遮住域外分数" : "展开全部域外分数"}
              {veiledCount > 0 ? `（${veiledCount}）` : ""}
            </span>
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={download}
            title="导出 CSV"
          >
            <Icon name="download" />
            <span className="lbl">导出</span>
          </button>
        </div>
      </header>

      <div className="results-grid">
        <aside>
          <div className="panel" style={{ gridRow: "1 / -1" }}>
            <h2>
              排名 {listed.length}
              <Hint label="说明：排名怎么排的" text="环图告诉你好不好，这一列告诉你是哪一个。不可信的永远排在后面。" />
              <span className="sp">
                <div className="seg">
                  {(["bind", "risk", "dist"] as SortKey[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={sort === k}
                      onClick={() => setSort(k)}
                    >
                      {SORT_LABEL[k]}
                    </button>
                  ))}
                </div>
              </span>
            </h2>
            {agreement && reveal ? (
              <p className="t-caption" style={{ margin: 0 }}>
                这 {agreement.n} 个有实测值的分子，<b>模型一个都没拟合过</b>
                （{truth?.split}，种子 {truth?.seed}）。
                平均差 <b>{agreement.mae.toFixed(3)}</b> 个 KIBA 单位，
                最差的是 #{agreement.worstIndex + 1}，差 {agreement.worst.toFixed(3)}。
                {/* 「没拟合过」而不是「没见过」：池子里一半来自 valid 折，那一折
                    虽然没进拟合，却是挑出这个配置的那一折。说「没见过」会把
                    "完全没影响过模型"扩大到一半分子上。 */}
                <Hint label="说明：平均差怎么读" text="平均绝对误差，不是相关系数：这么少的点算出来的相关系数会被一两个分子左右到任何值。拿它和轴上的刻度比——半数真实值只落在 11.20–11.95 之间，所以 0.3 已经是刻度上的一大截。&#10;&#10;另：池子里一半分子来自 valid 折。两折都没进过拟合，但 valid 折是挑出这个配置的那一折，所以这里写的是「没拟合过」而不是「没见过」。" />
              </p>
            ) : null}
            <div className="rank scroll" data-reveal={Boolean(reveal && agreement && sort === "bind")}>
              {listed.map((r, i) => {
                const kind = markOf(r);
                const measured = truth ? truth.bySmiles[r.smiles] : undefined;
                const veil = veiledOf(r);
                const veilKey = `${r.input_index}:${sort}`;
                return (
                  // 行是 div，选中的是里面那个按钮：域外分数的遮罩本身是个按钮，
                  // 按钮套按钮是非法的，读屏和键盘都会乱。点整行任何地方仍然选中。
                  <div
                    key={r.input_index}
                    className="row"
                    data-current={focus === r.input_index}
                    onClick={() => setFocus(r.input_index)}
                    onDoubleClick={onOpenMolecule}
                    // 逐行滑入。只给前 24 行排延迟：再往下已经在可视区之外，
                    // 给看不见的行排队只会让最后一行等上一秒多才出现。
                    style={
                      { "--row-delay": `${Math.min(i, 24) * 22}ms` } as CSSProperties
                    }
                    title={r.smiles}
                  >
                    <Mark kind={kind} withText={false} />
                    <button
                      type="button"
                      className="pick"
                      aria-current={focus === r.input_index ? "true" : undefined}
                      onClick={(e) => {
                        e.stopPropagation();
                        setFocus(r.input_index);
                      }}
                    >
                      #{r.input_index + 1}
                    </button>
                    <b>
                      {sort === "risk" ? (
                        <MaskedScore
                          value={r.toxicity_risk_max}
                          veiled={veil.toxicity}
                          open={revealAll || opened.has(veilKey)}
                          locked={revealAll}
                          onToggle={() => toggleOpened(veilKey)}
                          label={`#${r.input_index + 1} 的毒性风险`}
                        />
                      ) : sort === "dist" ? (
                        <Num value={r.applicability_toxicity.nn_tanimoto} digits={4} />
                      ) : (
                        <MaskedScore
                          value={r.affinity_kiba_score}
                          veiled={veil.affinity}
                          open={revealAll || opened.has(veilKey)}
                          locked={revealAll}
                          onToggle={() => toggleOpened(veilKey)}
                          label={`#${r.input_index + 1} 的结合分数`}
                        />
                      )}
                    </b>
                    {/* 「揭晓」打开时**每一行**都出这一格，没答案的填破折号：
                        只给有答案的行加一格，会让其余行的数字停在不同的横向
                        位置上，一列数字对不齐就没法用眼睛扫。
                        排序不是按结合时整列不出：那一列显示的是风险或距离，
                        把结合的实测值贴在旁边会被读成同一个量。 */}
                    {reveal && agreement && sort === "bind" ? (
                      <em
                        className="truth"
                        title={
                          measured === undefined
                            ? "这个分子没跟这个蛋白配过，没有实测值"
                            : "实测的 KIBA 值"
                        }
                      >
                        {measured === undefined ? "—" : `实测 ${measured.toFixed(2)}`}
                      </em>
                    ) : null}
                  </div>
                );
              })}
              {hidden > 0 ? (
                <p className="rank-more">
                  {listed.length === 0
                    ? `这一批 ${hidden} 个全都不可信，所以名单是空的。关掉「只看可信」能看到它们。`
                    : `另有 ${hidden} 个不可信的没列进来。环图里压暗的就是它们。`}
                </p>
              ) : null}
            </div>
          </div>
        </aside>

        <div className="ring-wrap">
          <Ring
            points={points}
            hubLabel={batch.targetGene ?? batch.targetId ?? "只算毒性"}
            hubSub={batch.targetId ? `${all.length} 个分子` : undefined}
            selected={focus}
            onSelect={setFocus}
            onHover={setHover}
          />
          {hover ? (
            <HoverCard info={hover} rows={all} revealAll={revealAll} />
          ) : focusRow ? (
            <button
              type="button"
              className="btn sm open-focus"
              onClick={onOpenMolecule}
            >
              看 #{focusRow.input_index + 1} 的结构
              <Icon name="chevron-right" />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * 跟着指针的小卡片。
 *
 * 位置用 fixed + clientX/Y，并且往左上夹一夹：贴着右边缘的点会把卡片推出
 * 视口，用户就只看到半张卡。
 */
function HoverCard({
  info,
  rows,
  revealAll,
}: {
  info: HoverInfo;
  rows: ScreenRow[];
  revealAll: boolean;
}) {
  const row = rows.find((r) => r.input_index === info.point.index);
  if (!row) return null;
  const kind = markOf(row);
  const veil = veiledOf(row);
  const W = 260;
  const left = Math.min(info.x + 16, window.innerWidth - W - 12);
  const top = Math.min(info.y + 16, window.innerHeight - 190);
  // 悬浮卡片是瞬时的、不能点，所以这里不给逐个展开：被遮的显示成「域外」，
  // 要看真值用页头的「展开全部」，或在排名里点开。
  const open = revealAll;
  return (
    <div className="hover-card" style={{ left, top, width: W }} role="presentation">
      <span className="id">#{row.input_index + 1}</span>
      <dl>
        <dt>结合</dt>
        <dd>
          {veil.affinity && !open ? (
            <span className="veil-static">域外 · 已遮住</span>
          ) : (
            <MaskedScore value={row.affinity_kiba_score} veiled={veil.affinity} open locked onToggle={() => {}} label="结合分数" />
          )}
        </dd>
        <dt>风险</dt>
        <dd>
          {veil.toxicity && !open ? (
            <span className="veil-static">域外 · 已遮住</span>
          ) : (
            <MaskedScore value={row.toxicity_risk_max} veiled={veil.toxicity} open locked onToggle={() => {}} label="毒性风险" />
          )}
        </dd>
        <dt>距离</dt>
        <dd>
          <Num value={row.applicability_toxicity.nn_tanimoto} />
        </dd>
      </dl>
      <p>
        <Mark kind={kind} /> ·{" "}
        {kind === "ok"
          ? "这个数字可以用。"
          : kind === "err"
            ? "这一行没解析成功。"
            : "模型没见过这类结构，数字只是算出来的。"}
      </p>
    </div>
  );
}

