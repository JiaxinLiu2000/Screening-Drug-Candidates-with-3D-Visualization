/**
 * 结果页：一圈点，加一列排名。
 *
 * 环图答"这一批行不行"，排名答"哪一个"。两个都要，因为极坐标把顺序这件事
 * 丢掉了：同半径的两个分子一样好，眼睛分不出谁在前。
 *
 * 筛掉的点是**淡出**，不是删掉。少了几个点读者不会发现，淡了会 —— 而"我现在
 * 看的不是全部"这件事必须看得见。
 */

import { useCallback, useMemo, useState } from "react";
import type { ScreenRow } from "../lib/api";
import { useStore } from "../lib/store";
import { Icon } from "../ui/Icon";
import { Empty, Hint, Mark, Num, type MarkKind } from "../ui/bits";
import { Ring, rowsToPoints, type HoverInfo } from "../ui/Ring";
import { tallyTrust, trustOf } from "../lib/trust";

type SortKey = "bind" | "risk" | "dist" | "input";

const SORT_LABEL: Record<SortKey, string> = {
  bind: "结合",
  risk: "风险",
  dist: "距离",
  input: "顺序",
};

function markOf(row: ScreenRow): MarkKind {
  const t = trustOf(row);
  if (t.failed) return "err";
  return t.both ? "ok" : "out";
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

  // `batch` 才是稳定的身份；`batch?.result.rows ?? []` 每次渲染都是一个新
  // 数组，拿它当依赖的话下面三个 memo 一个都不会生效（lint 也会这么说）。
  const result = batch?.result ?? null;
  const rows = result?.rows;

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

  const points = useMemo(
    () =>
      rows
        ? rowsToPoints(rows, (r) => prefs.trustedOnly && markOf(r) !== "ok")
        : [],
    [rows, prefs.trustedOnly],
  );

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
  // 自己数，不用后端的 n_in_domain —— 那个**只数毒性**（service.py:255），
  // 而行上的记号要求两个数字都能信。两处用不同口径，页面就会同时说
  // "6 / 10 个可以信"和十行里只有一行可信。
  const trust = tallyTrust(all);
  const focusRow = all.find((r) => r.input_index === focus) ?? null;

  return (
    <div className="page results-page">
      <header>
        <h1>
          {trust.both} / {trust.total}{" "}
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
          <Hint text="毒性和结合是两个模型、两套训练集，所以分开判断。一个分子可以很像毒性训练集，却完全不像结合训练集。" />
        </span>
        <div className="sp" style={{ display: "flex", gap: "var(--space-2)" }}>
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
              排名
              <Hint text="环图告诉你好不好，这一列告诉你是哪一个。不可信的永远排在后面。" />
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
            <div className="rank scroll">
              {sorted.map((r) => {
                const kind = markOf(r);
                return (
                  <button
                    key={r.input_index}
                    type="button"
                    aria-selected={focus === r.input_index}
                    onClick={() => setFocus(r.input_index)}
                    onDoubleClick={onOpenMolecule}
                    title={r.smiles}
                  >
                    <Mark kind={kind} withText={false} />
                    <span>#{r.input_index + 1}</span>
                    <b>
                      {sort === "risk" ? (
                        <Num value={r.toxicity_risk_max} digits={4} />
                      ) : sort === "dist" ? (
                        <Num value={r.applicability_toxicity.nn_tanimoto} digits={4} />
                      ) : (
                        <Num value={r.affinity_kiba_score} digits={4} />
                      )}
                    </b>
                  </button>
                );
              })}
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
            <HoverCard info={hover} rows={all} />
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
function HoverCard({ info, rows }: { info: HoverInfo; rows: ScreenRow[] }) {
  const row = rows.find((r) => r.input_index === info.point.index);
  if (!row) return null;
  const kind = markOf(row);
  const W = 260;
  const left = Math.min(info.x + 16, window.innerWidth - W - 12);
  const top = Math.min(info.y + 16, window.innerHeight - 190);
  return (
    <div className="hover-card" style={{ left, top, width: W }} role="presentation">
      <span className="id">#{row.input_index + 1}</span>
      <dl>
        <dt>结合</dt>
        <dd>
          <Num value={row.affinity_kiba_score} />
        </dd>
        <dt>风险</dt>
        <dd>
          <Num value={row.toxicity_risk_max} />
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

