/**
 * 跑过的：存在这个标签页里的批次。
 *
 * 只存在**这个标签页**里（sessionStorage），关掉就没了。这是故意的：SMILES
 * 是用户正在研究的化学结构，留在磁盘上等于替他决定"这台机器可以共享你的
 * 研究方向"。页面把这件事直接写出来，不藏在隐私政策里。
 *
 * 每一行是一个按钮：点一下就把那一批重新放回工作台（store.openBatch），
 * 然后回到 `#/` 看结果 —— 完整结果在 sessionStorage 里，不用重跑。
 */

import { useEffect, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { useStore } from "../lib/store";
import { useNavigate } from "../lib/route";
import { useBootData } from "../lib/bootData";
import { storageAvailable } from "../lib/storage";
import { Icon } from "../ui/Icon";
import { Button, Confirm, Empty, Hint, cx } from "../ui/bits";
import { Decode } from "../ui/hud";
import { useLang, useT, type Lang } from "../lib/i18n";
import { docs, LOCALE } from "../i18n/docs";

/** 相对时间：区域跟界面语言走；绝对时间放在 title 里，这里只回答「多久以前」。 */
function ago(ms: number, lang: Lang, justNow: string): string {
  const sec = Math.round((ms - Date.now()) / 1000);
  const abs = Math.abs(sec);
  if (abs < 60) return justNow;
  const rtf = new Intl.RelativeTimeFormat(LOCALE[lang], { numeric: "auto" });
  if (abs < 3600) return rtf.format(Math.round(sec / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(sec / 3600), "hour");
  return rtf.format(Math.round(sec / 86_400), "day");
}

function absolute(ms: number, lang: Lang): string {
  return new Intl.DateTimeFormat(LOCALE[lang], { dateStyle: "medium", timeStyle: "medium", hourCycle: "h23" }).format(ms);
}

/** SMILES 可以很长；列表里只要够认出是哪一批。 */
function clip(s: string, max = 22): string {
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

export function HistoryPage() {
  const t = useT(docs).history;
  const lang = useLang();
  const { history, batch, openBatch, forgetBatches, toast } = useStore();
  const { catalogue } = useBootData();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [morph, setMorph] = useState<string | null>(null);
  // 页面开着时每分钟重算一次相对时间，否则「刚刚」会一直刚刚
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 60_000);
    return () => window.clearInterval(id);
  }, []);

  if (!storageAvailable.session) {
    return (
      <div className="doc">
        <header className="doc-head">
          <div>
            <span className="eyebrow">{t.eyebrow}</span>
            <h1 className="doc-title">
              <Decode text={t.title} />
            </h1>
          </div>
        </header>
        <Empty icon="warn" title={t.noStorageTitle} body={t.noStorageBody} />
      </div>
    );
  }

  if (history.length === 0) {
    return (
      <div className="doc">
        <header className="doc-head">
          <div>
            <span className="eyebrow">{t.eyebrow}</span>
            <h1 className="doc-title">
              <Decode text={t.title} />
            </h1>
          </div>
        </header>
        <Empty
          icon="history"
          title={t.emptyTitle}
          body={t.emptyBody}
          action={
            <Button
              variant="primary"
              icon="submit"
              onClick={() => navigate({ name: "workspace" })}
            >
              {t.emptyAction}
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="doc">
      <header className="doc-head">
        <div>
          <span className="eyebrow">{t.eyebrow}</span>
          <h1 className="doc-title">
            <Decode text={t.title} />
          </h1>
          <p className="doc-sub">
            {t.count(history.length)}
            <Hint label={t.hintLabel} text={t.hintText} />
          </p>
        </div>
        <Button variant="ghost" size="sm" icon="trash" onClick={() => setConfirming(true)}>
          {t.clear}
        </Button>
      </header>

      <div className="card doc-card hist">
        <div className="hist-cols" aria-hidden="true">
          <span>{t.cols.when}</span>
          <span>{t.cols.target}</span>
          <span className="n">{t.cols.trusted}</span>
          <span className="n">{t.cols.threshold}</span>
          <span className="n">{t.cols.time}</span>
          <span>{t.cols.first}</span>
        </div>
        <ul className="hist-list">
          {history.map((h, idx) => {
            const current = batch?.id === h.id;
            const gene = h.targetId
              ? (catalogue.byAccession[h.targetId]?.gene ?? h.targetGene ?? h.targetId)
              : t.toxOnly;
            return (
              <li key={h.id} style={{ "--i": idx } as CSSProperties}>
                <button
                  type="button"
                  className={cx("hrow", current && "current")}
                  aria-current={current ? "true" : undefined}
                  onClick={() => {
                    // 先让这一行的蛋白名拿到 vt-protein（顶栏那个此时已让出），
                    // 再换批次、换页：View Transition 抓旧画面时它就在这里。
                    if (h.targetId) flushSync(() => setMorph(h.id));
                    if (!openBatch(h.id)) {
                      setMorph(null);
                      toast("error", t.gone);
                      return;
                    }
                    navigate({ name: "workspace" });
                  }}
                >
                  <span className="h-when" title={absolute(h.at, lang)}>
                    {ago(h.at, lang, t.justNow)}
                    {current ? (
                      <span className="h-cur">
                        <i className="sq" aria-hidden="true" />
                        {t.current}
                      </span>
                    ) : null}
                  </span>
                  <span
                    className="h-gene"
                    title={h.targetId ?? undefined}
                    style={morph === h.id ? { viewTransitionName: "vt-protein" } : undefined}
                  >
                    {gene}
                  </span>
                  <span
                    className="h-n n"
                    title={h.hasAffinity ? undefined : t.toxOnlyTip}
                  >
                    <span className="h-lab">{h.hasAffinity ? t.labTrustedBoth : t.labTrustedTox}</span>
                    <span><b>{h.nBoth}</b> / {h.nInput}</span>
                    <span className="h-trust" aria-hidden="true" style={{ "--p": h.nInput > 0 ? h.nBoth / h.nInput : 0 } as CSSProperties}>
                      <i />
                    </span>
                  </span>
                  <span className="h-thr n">
                    <span className="h-lab">{t.labThreshold}</span>
                    <span>{h.threshold.toFixed(2)}</span>
                  </span>
                  <span className="h-sec n">
                    <span className="h-lab">{t.labTime}</span>
                    <span>{h.seconds === null ? "—" : `${h.seconds} s`}</span>
                  </span>
                  <span className="h-smi" title={h.preview.join("\n")}>
                    {h.preview.map((s, i) => (
                      <code key={i}>{clip(s)}</code>
                    ))}
                  </span>
                  <Icon name="chevron-right" className="h-go" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <Confirm
        open={confirming}
        danger
        title={t.confirmTitle}
        body={t.confirmBody}
        confirmLabel={t.confirmYes}
        cancelLabel={t.confirmNo}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          forgetBatches();
          setConfirming(false);
          toast("ok", t.cleared);
        }}
      />
    </div>
  );
}
