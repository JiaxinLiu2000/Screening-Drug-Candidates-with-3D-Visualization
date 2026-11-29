/**
 * 投入页：挑一个蛋白，给一批分子，按下去。
 *
 * 三件事按读者的顺序排：**给谁打分**（蛋白）、**打什么分**（分子）、
 * **按下去会发生什么**（三个数字各是什么意思）。第三件在真正提交之前就说
 * 清楚，因为"结合分数是算出来的不是测出来的"这句话必须在读者相信它之前到达。
 *
 * 校验在前端先做一遍，不是为了替后端把关（那不可靠），是为了让用户在等
 * 几十秒之前就知道第 7 行有问题。后端仍然会自己校验一遍。
 */

import { useCallback, useMemo, useRef, useState } from "react";
import {
  ApiError,
  submitScreen,
  waitForJob,
  type Job,
  type TargetInfo,
} from "../lib/api";
import { useStore } from "../lib/store";
import type { Catalogue } from "../lib/catalogue";
import { tallyTrust } from "../lib/trust";
import { Icon } from "../ui/Icon";
import { Empty, Hint, Progress } from "../ui/bits";

/**
 * 示例批次。
 *
 * 八个 Tox21 里的分子，加三个模型应该拒绝的：乙醇小到完全不像训练集，
 * 二肽整个是另一类化学，最后一串根本解析不了。没有这三个，演示就只会走
 * 顺利的那条路 —— 而这个界面想说的恰恰是相反的事。
 */
const EXAMPLE = [
  "CCO",
  "O=[N+]([O-])c1ccccc1",
  "Clc1ccc(cc1)C(c1ccccc1)(c1ccccc1)n1ccnc1",
  "CC(=O)Oc1ccccc1C(=O)O",
  "c1ccc2c(c1)ccc1ccccc12",
  "OC(=O)c1ccccc1O",
  "CCCCCCCCCCCCOS(=O)(=O)[O-].[Na+]",
  "CN1CCC[C@H]1c1cccnc1",
  "NCC(=O)NCC(=O)O",
  "C1=CC=C(C=C1)N(=O)=O",
  "这不是一个分子",
].join("\n");

/** 一行输入的本地判断。只看明显的毛病，深的交给 RDKit。 */
interface LineCheck {
  text: string;
  ok: boolean;
  why: string | null;
}

/**
 * SMILES 的本地粗检。
 *
 * **不**试图解析 SMILES —— 在浏览器里重写一个 RDKit 是错的，而一个半吊子的
 * 解析器会把合法结构判成非法，那比不检查更糟。只看三件一眼可见的事：
 * 空行、括号不配对、以及非 SMILES 字符。剩下的由后端逐行返回 error。
 */
function checkLine(text: string): LineCheck {
  const t = text.trim();
  if (t.length === 0) return { text: t, ok: false, why: "空行" };
  if (t.length > 600) return { text: t, ok: false, why: "太长了，不像一个分子" };
  // SMILES 的合法字符集。中文、空格、引号出现在这里几乎一定是贴错了东西。
  if (!/^[A-Za-z0-9@+\-[\]()=#$:/\\.*%]+$/.test(t)) {
    return { text: t, ok: false, why: "有 SMILES 里不会出现的字符" };
  }
  let depth = 0;
  let square = 0;
  for (const ch of t) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "[") square++;
    else if (ch === "]") square--;
    if (depth < 0 || square < 0) return { text: t, ok: false, why: "括号不配对" };
  }
  if (depth !== 0 || square !== 0) {
    return { text: t, ok: false, why: "括号没关上" };
  }
  return { text: t, ok: true, why: null };
}

/**
 * 一批最多几个分子。
 *
 * 这个数必须和 `app/backend/main.py` 的 `MAX_MOLECULES` 一致。前端写死过
 * 500，而后端是 2000，于是界面把一批 800 个的合法请求直接禁掉了按钮 ——
 * 用户看到的是一个不存在的限制，而且没有任何地方会报错。
 *
 * 真正的修法是服务端把它报出来（已写进 docs/frontend/BACKEND_GAPS.md）。
 * 在那之前这里留一个常量并注明出处：至少两个数字写在一行注释的距离内，
 * 改一个会看见另一个。
 */
const MAX_MOLECULES = 2000;

export function SubmitPage({
  targets,
  catalogue,
  onDone,
}: {
  targets: TargetInfo[];
  /** 基因名与实测条数。空目录时退回只显示登录号。 */
  catalogue: Catalogue;
  /** 打完分跳到结果页。 */
  onDone: () => void;
}) {
  const { toast, setBatch } = useStore();
  const [query, setQuery] = useState("");
  // null 表示"还没选过"；渲染时才解析成默认值。用 effect 去设会多跑一轮
  // 渲染，而且第一帧会显示"没选中任何蛋白"然后闪一下。
  const [picked, setPicked] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [threshold, setThreshold] = useState(0.4);
  const [job, setJob] = useState<Job | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const running = job?.status === "running";

  // 默认选 EGFR：它是整个项目的参照靶点，报告里的数字都是对着它的。
  const targetId =
    picked ??
    (targets.length > 0
      ? (targets.find((t) => t.target_id === "P00533") ?? targets[0]).target_id
      : null);

  const lines = useMemo(
    () => text.split("\n").filter((l) => l.trim().length > 0).map(checkLine),
    [text],
  );
  const good = lines.filter((l) => l.ok);
  const bad = lines.filter((l) => !l.ok);

  /**
   * 可选靶点，按实测条数从多到少排。
   *
   * 排序用目录里的实测条数，不是 API 的返回顺序：读者要找的是"哪个蛋白的
   * 数据最多"，而 API 按登录号字母序返回，那个顺序对任何人都没有意义。
   */
  const rows = useMemo(() => {
    const merged = targets.map((t) => {
      const meta = catalogue.byAccession[t.target_id];
      return {
        accession: t.target_id,
        gene: meta?.gene ?? t.target_id,
        name: meta?.name ?? "",
        measured: meta?.measured ?? null,
        fillsBatch: meta?.fillsBatch ?? false,
      };
    });
    merged.sort((a, b) => (b.measured ?? -1) - (a.measured ?? -1));
    return merged;
  }, [targets, catalogue]);

  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!q) return rows.slice(0, 120);
    // 登录号、基因名、全称都能搜：没人记得住 P00533，但很多人记得 EGFR。
    return rows
      .filter(
        (r) =>
          r.accession.toUpperCase().includes(q) ||
          r.gene.toUpperCase().includes(q) ||
          r.name.toUpperCase().includes(q),
      )
      .slice(0, 120);
  }, [rows, query]);

  const submit = useCallback(async () => {
    if (good.length === 0) return;
    const controller = new AbortController();
    abort.current = controller;
    setElapsed(0);

    try {
      const started = await submitScreen(
        good.map((l) => l.text),
        targetId,
        threshold,
        { signal: controller.signal },
      );
      setJob(started);

      const finished = await waitForJob(
        started.job_id,
        (j, ms) => {
          setJob(j);
          setElapsed(ms);
        },
        { signal: controller.signal },
      );

      if (finished.status === "error" || !finished.result) {
        toast("error", finished.error ?? "打分失败，没有结果。");
        setJob(finished);
        return;
      }

      setBatch({
        id: finished.job_id,
        at: Date.now(),
        targetId,
        // 基因名从目录里解析。中心圆上写 P00533 等于要求读者背登录号；
        // 目录就是为这件事committed 进仓库的。
        targetGene: targetId
          ? (catalogue.byAccession[targetId]?.gene ?? targetId)
          : null,
        seconds: finished.seconds ?? null,
        result: finished.result,
      });
      // 口径和结果页一致：两个数字都能信才算"能信"。用后端的 n_in_domain
      // 会和页面上的记号对不上，因为那个只数毒性。
      const t = tallyTrust(finished.result.rows);
      const shaky = t.total - t.both;
      toast(
        shaky > 0 ? "warn" : "ok",
        shaky > 0
          ? `${t.both} 个两个数都能信，${shaky} 个要留神。`
          : `${t.both} 个全部可信。`,
      );
      setJob(null);
      onDone();
    } catch (err) {
      if (err instanceof ApiError && err.kind === "aborted") {
        toast("info", "已取消，没有扣任何东西。");
      } else {
        toast("error", err instanceof ApiError ? err.advice : "提交失败。");
      }
      setJob(null);
    } finally {
      abort.current = null;
    }
  }, [good, targetId, threshold, toast, setBatch, onDone, catalogue]);

  const cancel = useCallback(() => {
    abort.current?.abort();
  }, []);

  return (
    <div className="page submit-page">
      <header>
        <h1>挑一个蛋白，给一批分子</h1>
        <span className="sub">
          一行一个。一次最多 {MAX_MOLECULES} 个，超了整批退回，不会偷偷截断。
        </span>
      </header>

      <div className="submit-grid">
        <section className="left">
          <div className="panel grow">
            <h2>
              给谁打分
              <Hint text="蛋白决定结合分数。不选蛋白也能跑，那样只算毒性。" />
              <span className="sp">
                {targets.length > 0 ? `${targets.length} 个可选` : null}
              </span>
            </h2>

            {targets.length === 0 ? (
              <Empty
                icon="warn"
                kind="warn"
                title="蛋白清单没取到"
                body="没有蛋白就只能算毒性。打分服务起来之后刷新一下。"
              />
            ) : (
              <>
                <div className="field">
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜一个（基因名、编号或全称）"
                    aria-label="搜索蛋白"
                    spellCheck={false}
                    autoComplete="off"
                  />
                </div>
                <div className="target-list scroll fill" role="listbox" aria-label="蛋白">
                  {filtered.length === 0 ? (
                    <Empty
                      icon="search"
                      title="没有匹配的蛋白"
                      body="换个关键词，或者清空搜索框看全部。"
                      action={
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => setQuery("")}
                        >
                          看全部
                        </button>
                      }
                    />
                  ) : (
                    filtered.map((t) => (
                      <button
                        key={t.accession}
                        type="button"
                        className="target-row"
                        role="option"
                        aria-selected={t.accession === targetId}
                        onClick={() => setPicked(t.accession)}
                        title={
                          t.name
                            ? `${t.accession} · ${t.name}`
                            : t.accession
                        }
                      >
                        <i className="pip" data-full={t.fillsBatch} />
                        <span className="gene">{t.gene}</span>
                        <span className="full">{t.name}</span>
                        <span className="n">
                          {t.measured === null ? "—" : `${t.measured} 条`}
                        </span>
                      </button>
                    ))
                  )}
                </div>
                <p className="t-caption" style={{ margin: 0 }}>
                  {rows.length > filtered.length
                    ? `还有 ${rows.length - filtered.length} 个没列出来，搜一下。`
                    : `全部 ${filtered.length} 个都在上面。`}
                  {catalogue.total > 0
                    ? ` ● 实测够抽满一批（${catalogue.fillsBatch} 个），○ 实测少。中位 ${catalogue.medianMeasured} 条。`
                    : " 名字没载入，只能按编号认。"}
                </p>
              </>
            )}
          </div>
        </section>

        <section className="right">
          <div className="panel grow">
            <h2>
              打什么分
              <Hint text="一行一个 SMILES。不知道从哪儿找？按「放一批示例」。" />
              <span className="sp">
                <button
                  type="button"
                  className="btn sm ghost"
                  onClick={() => setText(EXAMPLE)}
                  disabled={running}
                >
                  <Icon name="copy" />
                  放一批示例
                </button>
              </span>
            </h2>
            <div className="smiles-box fill">
              <div className="field" data-invalid={bad.length > 0}>
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={"一行一个分子，例如\nCCO\nCC(=O)Oc1ccccc1C(=O)O"}
                  spellCheck={false}
                  disabled={running}
                  aria-label="分子，一行一个"
                />
              </div>
              <div className="line-state">
                {lines.length === 0 ? (
                  <span>还没有分子。</span>
                ) : (
                  <>
                    <span>
                      <Icon name="check" /> {good.length} 行可以跑
                    </span>
                    {bad.length > 0 ? (
                      <span style={{ color: "var(--sem-warn)" }}>
                        <Icon name="warn" /> {bad.length} 行有问题：
                        {bad.slice(0, 2).map((l) => l.why).join("、")}
                      </span>
                    ) : null}
                    {good.length > MAX_MOLECULES ? (
                      <span style={{ color: "var(--sem-danger)" }}>
                        超过 {MAX_MOLECULES} 个，会被整批退回。
                      </span>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="panel">
            <h2>
              按下去会发生什么
              <Hint text="三个数字一起出来，缺一个都不该单独看。" />
            </h2>
            <dl className="facts compact">
              <div>
                <dt>结合分数</dt>
                <dd>算的，不是测的</dd>
              </div>
              <div>
                <dt>毒性风险</dt>
                <dd>12 个终点里最高那个</dd>
              </div>
              <div>
                <dt>距离</dt>
                <dd>离见过的分子多远</dd>
              </div>
            </dl>

            <details className="adv">
              <summary>调一下门限</summary>
              <div className="field">
                <label htmlFor="thr">
                  距离门限 {threshold.toFixed(2)}
                  <Hint text="跟训练集最像的那个分子，相似度低于这个数就标成「不可信」。调高＝更严。" />
                </label>
                <input
                  id="thr"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                  disabled={running}
                />
              </div>
            </details>

            {running ? (
              <div className="run-state">
                <Progress
                  value={null}
                  label={`正在打分，已经 ${Math.round(elapsed / 1000)} 秒`}
                />
                <span className="t-caption">
                  正在给 {job?.n_input ?? good.length} 个分子打分 ·{" "}
                  {Math.round(elapsed / 1000)} 秒
                </span>
                <button type="button" className="btn sm" onClick={cancel}>
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn primary"
                onClick={() => void submit()}
                disabled={good.length === 0 || good.length > MAX_MOLECULES}
              >
                <Icon name="play" />
                给 {good.length} 个分子打分
              </button>
            )}
            {good.length === 0 && lines.length === 0 ? (
              <p className="t-caption" style={{ margin: 0 }}>
                先在上面放几个分子。
              </p>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}

