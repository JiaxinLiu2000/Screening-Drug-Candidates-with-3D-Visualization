/**
 * 工作台的「空」与「跑中」：读者只需要做一个决定，所以只有一个主按钮。
 *
 * 跑中不换页：按钮原地变成进度条，旁边一个「取消」，下面是和结果列表同形的骨架 ——
 * 到齐时一次替换（Board 带一次错落淡入），读者看到的是「表到位了」，不是转圈。
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ApiError,
  getDemoBatch,
  getGeneratedCandidates,
  type DemoBatch,
  type GeneratedCandidates,
  type ScreenResult,
  type TargetInfo,
} from "../../lib/api";
import { sliceDemoBatch } from "../../lib/demo";
import type { Catalogue } from "../../lib/catalogue";
import { useT } from "../../lib/i18n";
import { useStore } from "../../lib/store";
import { WORKSPACE } from "../../i18n/workspace";
import { COLD_HINT_MS } from "../../lib/useBoot";
import { Button, Chip, Hint, SearchInput } from "../../ui/bits";
import { ScanRing } from "../../ui/Brand";
import { Decode, Disclosure } from "../../ui/hud";
import { Examples } from "./Examples";
import { ProteinStrip } from "./ProteinStrip";
import { Legend } from "./Legend";
import { DRAW_SIZE, type RunState } from "./useRun";

/** 后端一次最多收 2000 个，超了整批拒绝（不截断），所以在按钮上就说。 */
const MAX_OWN = 2000;
/** 常用芯片的个数。再多就不是选项而是一面墙。 */
const TOP_CHIPS = 10;
/** 搜索时最多列几个。 */
const SEARCH_CHIPS = 12;
/** 0.3 秒内跑完的批次不闪进度。 */
const PROGRESS_AFTER_MS = 300;

interface Protein {
  accession: string;
  gene: string;
  name: string;
  measured: number | null;
  fillsBatch: boolean;
}

export function Launch({
  targets,
  catalogue,
  run,
  onRun,
  onDemo,
  onCancel,
}: {
  targets: TargetInfo[];
  catalogue: Catalogue;
  run: RunState | null;
  /** own 为 null = 抽样 */
  onRun: (targetId: string | null, own: string[] | null) => void;
  /** 打开预存的演示批次，不起任务、不等打分。 */
  onDemo: (demo: DemoBatch, result: ScreenResult) => void;
  onCancel: () => void;
}) {
  const { draft, setDraft, toast } = useStore();
  const t = useT(WORKSPACE).launch;
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  // 「这段文本是从生成候选载入的」只描述载入那一刻框里的内容，用户一改字就不再成立
  const [funnel, setFunnel] = useState<GeneratedCandidates | null>(null);
  const [ownOpen, setOwnOpen] = useState(false);
  const [loadingGenerated, setLoadingGenerated] = useState(false);
  const ownId = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const busy = run !== null;

  /** 按实测条数从多到少：读者要找的是「哪个蛋白的数据最多」，API 的字母序对谁都没意义。 */
  const proteins = useMemo<Protein[]>(() => {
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

  // 默认 EGFR：整个项目的参照靶点，报告里的数字都是对着它的
  const targetId =
    draft.picked ??
    (proteins.find((p) => p.accession === "P00533") ?? proteins[0])?.accession ??
    null;
  const chosen = proteins.find((p) => p.accession === targetId) ?? null;

  const allMatches = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!q) return null;
    // 登录号、基因名、全称都能搜：没人记得住 P00533，但很多人记得 EGFR
    return proteins.filter(
      (p) =>
        p.accession.toUpperCase().includes(q) ||
        p.gene.toUpperCase().includes(q) ||
        p.name.toUpperCase().includes(q),
    );
  }, [proteins, query]);
  const matches = useMemo(() => allMatches?.slice(0, SEARCH_CHIPS) ?? null, [allMatches]);
  // 条带图里亮着的是全部命中，不止芯片列出的那几个
  const matchSet = useMemo(() => (allMatches ? new Set(allMatches.map((p) => p.accession)) : null), [allMatches]);

  const chips = useMemo(() => {
    if (matches) return matches;
    const top = proteins.slice(0, TOP_CHIPS);
    // 选中的那个一定在场：默认 EGFR 不一定在前 10，搜出来点的更不一定
    return chosen && !top.some((p) => p.accession === chosen.accession) ? [chosen, ...top] : top;
  }, [matches, proteins, chosen]);

  /** 框里的分子，一行一个；每行只取第一个词（SMILES 里没有空格，后面是名字）。 */
  const typed = useMemo(
    () =>
      text
        .split(/\r?\n/)
        .map((line) => line.trim().split(/\s+/)[0] ?? "")
        .filter((s) => s !== ""),
    [text],
  );
  const tooMany = typed.length > MAX_OWN;

  /**
   * 预存的演示批次。整份结果在挂载时就取回来（本机实测 29 ms / 95 KB），这样
   * 按钮按下去是纯本地的一次 setState，没有任何网络在中间。取不到就当没有，
   * 按钮照常是"跑一次"——这条捷径只负责快，不负责正确性。
   */
  const [demo, setDemo] = useState<DemoBatch | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    getDemoBatch({ signal: controller.signal })
      .then(setDemo)
      .catch(() => {
        if (!controller.signal.aborted) setDemo(null);
      });
    return () => controller.abort();
  }, []);

  /**
   * 框里的分子全都在预存批次里，而且靶点对得上 —— 那就能即时打开。
   *
   * 子集算数：启动页上「全选 50 个」和「只要 49 个有位姿的」并排放着，两个都该
   * 是即时的。顺序也不要紧，切片会按框里的顺序重新编号。多一个不在预存里的分子
   * 就整批作废，表里不会出现两套计算混排的行。
   */
  const demoSlice = useMemo(() => {
    if (demo === null || demo.target_id !== targetId) return null;
    return sliceDemoBatch(demo, typed);
  }, [demo, targetId, typed]);

  const run1 = useCallback(() => {
    if (busy || tooMany) return;
    // 搜索中点按钮 = 跑按钮上写的那个（第一个匹配），并把它记为选中
    const hit = matches?.[0]?.accession;
    if (hit) {
      setDraft({ picked: hit });
      setQuery("");
    }
    // 预存批次只在没在搜别的蛋白时成立：搜索中按钮说的是那个蛋白，
    // 按下去就得跑那个蛋白，而缓存只有参照靶点的。
    if (demoSlice !== null && demo !== null && !hit) {
      onDemo(demo, demoSlice);
      return;
    }
    onRun(hit ?? targetId, typed.length > 0 ? typed : null);
  }, [busy, tooMany, onRun, onDemo, demo, demoSlice, targetId, typed, matches, setDraft]);

  /**
   * 载入生成候选。漏斗数字一律从响应读：256 → 8 → 8 → 7 本身就是结论（字符级模型
   * 采 256 条，只有 8 条能被 RDKit 读懂），只显示最后的 7 会把这件事藏起来。
   */
  const loadGenerated = useCallback(async () => {
    setLoadingGenerated(true);
    try {
      const batch = await getGeneratedCandidates();
      if (batch.smiles.length === 0) {
        toast("warn", t.noGenerated);
        return;
      }
      setText(batch.smiles.join("\n"));
      setFunnel(batch);
      setOwnOpen(true);
    } catch (err) {
      toast("error", err instanceof ApiError ? t.loadFailWhy(err.advice) : t.loadFail);
    } finally {
      setLoadingGenerated(false);
    }
  }, [toast, t]);

  // 搜索中：按钮写的是 Enter 会跑的那个蛋白（第一个匹配），不是旧的选中项
  const label = matches?.[0]?.gene ?? chosen?.gene ?? "";
  const idle = demoSlice
    ? t.runDemo(typed.length)
    : typed.length > 0
      ? t.runOwn(typed.length)
      : t.runDraw(DRAW_SIZE, label);
  const showProgress = run !== null && run.elapsed >= PROGRESS_AFTER_MS;
  let busyText = idle;
  let progress = 0;
  if (run && showProgress) {
    const secs = Math.round(run.elapsed / 1000);
    if (run.phase === "drawing") {
      busyText = t.drawing(secs);
    } else {
      busyText = t.scoring(run.done, String(run.total ?? "—"), secs);
      progress = run.total ? run.done / run.total : 0;
    }
  }

  return (
    <>
      <section className="ws-launch" aria-label={t.region}>
        <header className="ws-launch-head">
          <div className="ws-launch-copy">
            <span className="eyebrow">{t.eyebrow(proteins.length)}</span>
            <h1>
              <Decode text={t.title(DRAW_SIZE)} />
            </h1>
            <p className="ws-lede">{t.lede}</p>
          </div>
          {/* 模板标题页右侧的 HUD 环：只在宽屏、纯装饰；减少动效时 CSS 已让它静止 */}
          <ScanRing className="ws-launch-ring" />
        </header>
        <div className="card ws-pick">
          <SearchInput
            label={t.searchLabel}
            placeholder={t.searchPlaceholder}
            name="protein"
            enterKeyHint="go"
            value={query}
            disabled={busy}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // 搜 → Enter = 选第一个并立刻跑（UX_FLOW U7）
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              const first = matches?.[0];
              if (!first || busy || tooMany) return;
              e.preventDefault();
              setDraft({ picked: first.accession });
              setQuery("");
              onRun(first.accession, typed.length > 0 ? typed : null);
            }}
          />
          <ProteinStrip
            items={proteins}
            selected={matches?.[0]?.accession ?? targetId}
            matches={matchSet}
            full={DRAW_SIZE}
            disabled={busy}
            onPick={(acc) => {
              setDraft({ picked: acc });
              setQuery("");
            }}
          />
          <div className="ws-chips" role="radiogroup" aria-label={t.radioLabel}>
            {chips.length === 0 ? (
              <p className="note">{t.noMatch}</p>
            ) : (
              chips.map((p) => (
                <Chip
                  key={p.accession}
                  radio
                  selected={p.accession === targetId}
                  note={p.measured ?? "—"}
                  disabled={busy}
                  title={t.chipTitle(p.name, p.accession, p.measured)}
                  onClick={() => setDraft({ picked: p.accession })}
                >
                  {p.gene}
                </Chip>
              ))
            )}
          </div>
          <p className="lab">
            {matches ? t.stripSearching : t.stripDefault}
          </p>

          <div className="ws-runrow">
            <Button
              variant="primary"
              size="xl"
              className="ws-run"
              progress={busy && run?.phase === "scoring" ? progress : undefined}
              busy={busy && run?.phase !== "scoring"}
              disabled={!busy && (targetId === null || tooMany)}
              onClick={run1}
            >
              {busyText}
            </Button>
            {busy ? (
              <Button size="xl" onClick={onCancel}>
                {t.cancel}
              </Button>
            ) : null}
          </div>
          {run && run.elapsed >= COLD_HINT_MS && run.done === 0 ? (
            <p className="note" role="status">
              {t.warmup}
            </p>
          ) : null}
          {demoSlice && !busy ? (
            <p className="note">{t.demoNote(chosen?.gene ?? "")}</p>
          ) : null}
          {tooMany ? (
            <p id={`${ownId}-err`} className="note ws-warn" role="status">
              {t.tooMany(typed.length, MAX_OWN)}
            </p>
          ) : null}
          {typed.length === 0 && chosen && !chosen.fillsBatch && chosen.measured !== null ? (
            <p className="note">
              {t.fewMeasured(chosen.gene, chosen.measured)}
            </p>
          ) : null}
          <Examples
            text={text}
            onText={(update) => {
              setText(update);
              // 框里的内容变了，「这是生成候选」的漏斗说明就不再成立
              setFunnel(null);
            }}
            disabled={busy}
            targetId={targetId}
            targetGene={chosen?.gene ?? ""}
          />
          <Disclosure
            className="ws-own"
            headClassName="ws-own-head"
            open={ownOpen}
            onOpenChange={(next) => {
              setOwnOpen(next);
              if (next) window.setTimeout(() => area.current?.focus(), 60);
            }}
            summary={t.own(typed.length)}
          >
            <div className="ws-own-box">
              <label className="vh" htmlFor={`${ownId}-ta`}>
                {t.ownLabel}
              </label>
              <textarea
                id={`${ownId}-ta`}
                ref={area}
                className="textarea"
                value={text}
                disabled={busy}
                spellCheck={false}
                autoComplete="off"
                rows={4}
                name="smiles"
                aria-invalid={tooMany || undefined}
                aria-describedby={tooMany ? `${ownId}-err` : undefined}
                placeholder={t.ownPlaceholder}
                onChange={(e) => {
                  setText(e.target.value);
                  setFunnel(null);
                }}
              />
              <div className="ws-own-acts">
                <Button size="sm" busy={loadingGenerated} disabled={busy} onClick={() => void loadGenerated()}>
                  {t.loadGenerated}
                </Button>
                {text !== "" ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      setText("");
                      setFunnel(null);
                    }}
                  >
                    {t.clear}
                  </Button>
                ) : null}
              </div>
              {funnel ? <Funnel funnel={funnel} /> : null}
            </div>
          </Disclosure>
        </div>

        <div className="ws-launch-side">
          <aside className="card ws-legend-card" aria-label={t.legendAria}>
            <Legend />
          </aside>
          <p className="note">{t.heldOut}</p>
        </div>
      </section>

      {run ? <SkeletonList count={run.total ?? 6} /> : null}
    </>
  );
}

/** 和结果列表同一套网格的占位行（见 workspace.css `.wl-row.is-skel`）。 */
function SkeletonList({ count }: { count: number }) {
  const n = Math.min(Math.max(count, 3), 60);
  return (
    <section className="ws-skel scan" data-scan="loop" aria-hidden="true">
      <ul className="panel wl-list">
        {Array.from({ length: n }, (_, i) => (
          <li key={i} className="wl-row is-skel">
            <div className="wl-rank">
              <i className="sk" />
            </div>
            <div className="wl-thumb">
              <i className="sk" />
            </div>
            <div className="wl-id">
              <i className="sk" style={{ width: `${40 + ((i * 17) % 30)}%` }} />
              <i className="sk" style={{ width: `${62 + ((i * 11) % 30)}%`, marginTop: 8 }} />
            </div>
            <div className="wl-trust">
              <i className="sk" style={{ width: 52, height: 24 }} />
            </div>
            <div className="wl-bind">
              <i className="sk" style={{ gridColumn: "1 / -1", height: 14 }} />
            </div>
            <div className="wl-risk">
              <i className="sk" style={{ width: 44, marginLeft: "auto" }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * 生成候选的漏斗：采样 → 可解析 → 去重 → 进入筛选。
 *
 * 四个数缺一不可：这个漏斗本身就是结论 —— 模型吐出来的字符串绝大多数连分子都
 * 不是。数字全部来自响应，这里不写死任何一个。
 */
function Funnel({ funnel }: { funnel: GeneratedCandidates }) {
  const t = useT(WORKSPACE).launch;
  const entered = funnel.smiles.length;
  const steps = [
    { n: funnel.sampled, label: t.funnelSampled },
    { n: funnel.valid, label: t.funnelValid },
    { n: funnel.unique, label: t.funnelUnique },
    { n: entered, label: t.funnelEntered },
  ];
  // 后端报告里的「新颖」数恰好等于进入筛选的数时，才敢说最后一步掉的是什么
  const dropped = funnel.unique - entered;
  const lastStep =
    dropped > 0 && funnel.novel === entered
      ? t.funnelDup(dropped)
      : dropped > 0
        ? t.funnelDropped(dropped)
        : null;

  return (
    <div className="ws-funnel" role="group" aria-label={t.funnelAria}>
      <ol>
        {steps.map((s, i) => (
          <li key={s.label}>
            <b>{s.n}</b>
            <span>{s.label}</span>
            {i < steps.length - 1 ? <i aria-hidden="true">→</i> : null}
          </li>
        ))}
      </ol>
      <p className="lab">
        {t.funnelNote(funnel.sampled, funnel.valid)} {lastStep}
        {funnel.limitations ? <Hint label={t.limitsLabel} text={funnel.limitations} /> : null}
      </p>
    </div>
  );
}
