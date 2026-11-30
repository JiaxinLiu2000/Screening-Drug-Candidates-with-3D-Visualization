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
  getSample,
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
 * 不是随手抓的十一个分子，是挑出来让**四种可信状态都出现**的一组。实测过，
 * 下面每一条注释里的归属都是跑出来的，不是猜的（靶点 EGFR / P00533，门限 0.4）：
 *
 *   只有结合可信  3 个   只有毒性可信  4 个   两个都能信  1 个   两个都不能信  3 个
 *
 * 为什么要凑齐四种：第一版示例是十个 Tox21 风格的分子，结果**十个里只有一个
 * 结合分数可信**。读者看到的是一个几乎总在报警的标志，分不出它到底是在判断
 * 还是单纯一直亮着。一个不会灭的警报等于没有警报。
 *
 * 前三个是 EGFR 在 cold-drug test 折里真实的高亲和力分子 —— **模型训练时没见
 * 过它们**，但它们和训练集里的激酶抑制剂够像（相似度 0.41–0.91），所以结合
 * 分数可信；而它们完全不像 Tox21 的训练分子（0.23–0.32），所以毒性不可信。
 * 同一个分子在两个轴上结论相反，这正是 `lib/trust.ts` 存在的理由。
 * 顺带还能看出预测准不准：13.987→13.305、13.884→13.788、13.200→12.256。
 *
 * 最后一行故意不是分子：没有一个会失败的输入，演示就只会走顺利的那条路，
 * 而这个界面想说的恰恰是相反的事。
 */
const EXAMPLE = [
  // 留出来的 EGFR 抑制剂：结合可信，毒性不可信
  "O=C(Cc1ccccc1)Nc1cccc(-c2nc3sccn3c2-c2ccnc(Nc3cccc(N4CCOCC4)c3)n2)c1",
  "COCCN1CC(C(N)=O)(N(C)Cc2cc3c(Nc4cccc(Cl)c4F)ncnc3cc2OC)C1",
  "CNS(=O)(=O)c1ccccc1Nc1nc(Nc2cc(OC)c(OC)c(OC)c2)ncc1Cl",
  // Tox21 里的常见分子：毒性可信，结合不可信
  "CC(=O)Oc1ccccc1C(=O)O",
  "c1ccc2c(c1)ccc1ccccc12",
  "CCCCCCCCCCCCOS(=O)(=O)[O-].[Na+]",
  "O=[N+]([O-])c1ccccc1",
  // 两个都能信的那一个
  "OC(=O)c1ccccc1O",
  // 离两个训练集都太远：小到不像药、是条肽、生物碱
  "CCO",
  "NCC(=O)NCC(=O)O",
  "CN1CCC[C@H]1c1cccnc1",
  // 根本解析不了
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
  const { toast, setBatch, draft, setDraft } = useStore();
  const [query, setQuery] = useState("");
  // 这四个在 store 里，不在这儿：换页会卸载这个页面，而输入框里的东西、抽到
  // 的那批、以及它的种子，都不该因为去结果页看了一眼就消失。
  const { picked, text, threshold, drawn } = draft;
  const [job, setJob] = useState<Job | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const [drawing, setDrawing] = useState(false);

  /**
   * 改输入框的内容。
   *
   * 内容一旦不再是抽出来的那一批，就把 `drawn` 清掉 —— 旁边那句"抽自
   * kiba_cold_drug_seed0（种子 0），50 个有实测答案…"描述的是那一批分子，
   * 按了「放一批示例」或者手改了两行之后，它描述的东西已经不在框里了。
   *
   * 跟着一起没的还有「揭晓答案」能用的实测值，这是对的：答案是按 SMILES 对
   * 上去的，框里换了分子，就没有答案可揭。想再要就再抽一次。
   */
  const setText = useCallback(
    (next: string) => {
      setDraft({ text: next, drawn: drawn && drawn.text === next ? drawn : null });
    },
    [drawn, setDraft],
  );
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

  /**
   * 抽一批留出分子。
   *
   * 每按一次换一个种子，所以"再抽一批"真的会换一批；种子在界面上显示出来，
   * 录屏或答辩时照着同一个种子一定得到同一批。
   */
  const draw = useCallback(async () => {
    setDrawing(true);
    try {
      const seed = drawn && drawn.targetId === targetId ? drawn.seed + 1 : 0;
      const batch = await getSample(targetId, 50, seed);
      const bySmiles: Record<string, number> = {};
      for (const m of batch.molecules) {
        if (m.measured_affinity !== null) bySmiles[m.smiles] = m.measured_affinity;
      }
      // 分子和它的出处一次写进去。分两次写会出现中间那一帧：输入框已经是新
      // 的一批，旁边的"抽自…种子 N"还是上一批的。
      const drawnText = batch.molecules.map((m) => m.smiles).join("\n");
      setDraft({
        text: drawnText,
        drawn: {
          targetId,
          split: batch.split,
          seed: batch.seed,
          text: drawnText,
          bySmiles,
          counts: batch.counts,
          folds: batch.folds,
          poolSize: batch.pool_size,
          caveat: batch.caveat,
          foldCaveat: batch.fold_caveat,
        },
      });
      toast(
        "ok",
        `抽了 ${batch.molecules.length} 个：${batch.counts.measured} 个有实测答案，` +
          `${batch.counts.filler} 个没跟这个蛋白配过，` +
          `${batch.counts.control} 个是我们故意掺的域外分子。`,
      );
    } catch (err) {
      toast(
        "error",
        err instanceof ApiError
          ? `抽不出来：${err.message}`
          : "抽不出来，打分服务没响应。",
      );
    } finally {
      setDrawing(false);
    }
  }, [targetId, drawn, toast, setDraft]);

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
        // 只有「这一批确实是对着这个蛋白抽出来的」才带上答案：实测值是
        // 「这个分子对**这个**蛋白」的值，换了蛋白就全部作废。答案按 SMILES
        // 索引，所以用户手工改过的行查不到任何键，自然没有"揭晓"，
        // 不会把别的分子的答案贴到它旁边。
        truth:
          drawn && drawn.targetId === targetId
            ? { split: drawn.split, seed: drawn.seed, bySmiles: drawn.bySmiles }
            : undefined,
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
  }, [good, targetId, threshold, toast, setBatch, onDone, catalogue, drawn]);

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
              <Hint label="说明：给谁打分" text="蛋白决定结合分数。不选蛋白也能跑，那样只算毒性。" />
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
                        onClick={() => setDraft({ picked: t.accession })}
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
              <Hint label="说明：打什么分" text="不知道从哪儿找分子？按「抽一批」，从模型没拟合过的两折里抽 50 个。" />
              <span className="sp">
                <button
                  type="button"
                  className="btn sm"
                  onClick={draw}
                  disabled={running || drawing}
                  title="从留出折里抽 50 个分子，外加 3 个故意掺的域外分子"
                >
                  <Icon name={drawing ? "clock" : "shuffle"} />
                  {drawing ? "抽取中" : drawn ? "再抽一批" : "抽一批"}
                </button>
                <button
                  type="button"
                  className="btn sm ghost"
                  onClick={() => setText(EXAMPLE)}
                  disabled={running || drawing}
                  title="固定的十二个分子，四种可信状态都有"
                >
                  <Icon name="copy" />
                  放一批示例
                </button>
              </span>
            </h2>
            {drawn ? (
              <p className="t-caption" style={{ margin: 0 }}>
                抽自 <b>{drawn.split}</b>（种子 {drawn.seed}，同一个种子必然抽到
                同一批）。{drawn.counts.measured} 个有实测答案、
                {drawn.counts.filler} 个没跟这个蛋白配过、
                {drawn.counts.control} 个是<b>我们故意掺的</b>域外分子。
                池子共 {drawn.poolSize} 个分子，<b>模型一个都没拟合过</b>
                （建池时实测：0 个出现在训练折）。
                {/* 两折分开报。都没进过拟合，但 valid 折是挑出这个配置的那一折，
                    合成一句话说，等于把"完全没影响过模型"扩大到了一半分子上。 */}
                {Object.keys(drawn.folds).length > 0 ? (
                  <>
                    {" "}其中{" "}
                    {Object.entries(drawn.folds)
                      .map(([fold, n]) => `${n} 个来自 ${fold} 折`)
                      .join("、")}
                    。
                  </>
                ) : null}
                <Hint label="说明：这批是从哪儿抽的" text={`${drawn.caveat}\n\n${drawn.foldCaveat}`} />
              </p>
            ) : null}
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
              <Hint label="说明：按下去会发生什么" text="三个数字一起出来，缺一个都不该单独看。" />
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
                  <Hint label="说明：不可信的门限" text="跟训练集最像的那个分子，相似度低于这个数就标成「不可信」。调高＝更严。" />
                </label>
                <input
                  id="thr"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={threshold}
                  onChange={(e) => setDraft({ threshold: Number(e.target.value) })}
                  disabled={running}
                />
              </div>
            </details>

            {running ? (
              <div className="run-state">
                {/* 后端按每 100 个一块汇报，所以这里能给真实进度；
                    第一块跑完之前没有 n_done，那时仍然是来回扫的不确定条。 */}
                <Progress
                  value={
                    job?.n_done != null && job.n_input > 0
                      ? job.n_done / job.n_input
                      : null
                  }
                  label={`正在打分，已经 ${Math.round(elapsed / 1000)} 秒`}
                />
                <span className="t-caption">
                  {job?.n_done != null
                    ? `已打完 ${job.n_done} / ${job.n_input} 个`
                    : `正在给 ${job?.n_input ?? good.length} 个分子打分`}{" "}
                  · {Math.round(elapsed / 1000)} 秒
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

