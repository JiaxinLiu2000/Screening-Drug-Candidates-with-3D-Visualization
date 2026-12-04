/**
 * 怎么读这些数 + 这个站在你浏览器里存了什么。
 *
 * 两件事放一页，因为它们是同一个问题的两面："我能信这个界面吗"。一边是
 * 术语，一边是存储 —— 后者**现场读取**浏览器状态再显示，所以它是一条读者
 * 可以当场证伪的声明，不是一句承诺。
 */

import { useCallback, useEffect, useState } from "react";
import { useStore } from "../lib/store";
import { apiBase } from "../lib/api";
import { Icon } from "../ui/Icon";
import { Button, Confirm } from "../ui/bits";
import { EvidenceLink } from "../ui/EvidenceLink";
import { Decode } from "../ui/hud";
import { useT } from "../lib/i18n";
import { docs } from "../i18n/docs";
import type { EvidenceId } from "../lib/route";
import { cookieReport, storageAvailable, storageReport } from "../lib/storage";

/** 术语表的顺序与它指向的证据节；词条本身在 i18n/docs.ts。 */
const TERMS: [keyof typeof docs.en.help.terms, EvidenceId | null][] = [
  ["binding", null],
  ["toxicity", null],
  ["distance", "space"],
  ["trusted", null],
  ["controls", null],
  ["bar", null],
  ["pocket", null],
  ["spheres", null],
];

/** 快捷键：按键本身两种语言一样，说明在 i18n/docs.ts 的 keyDesc。 */
const KEYS: { keys: string[]; what: keyof typeof docs.en.help.keyDesc }[] = [
  { keys: ["/"], what: "search" },
  { keys: ["?"], what: "guide" },
  { keys: ["↑", "↓"], what: "list" },
  { keys: ["J", "K"], what: "step" },
  { keys: ["↑", "↓"], what: "arrows" },
  { keys: ["R"], what: "reveal" },
  { keys: ["Esc"], what: "close" },
];

/** 页内目录的条目：节 id 与它的标题键。 */
const SECTIONS: [string, "glossary" | "keysTitle" | "thrTitle" | "storeTitle"][] = [
  ["h-terms", "glossary"],
  ["h-keys", "keysTitle"],
  ["h-thr", "thrTitle"],
  ["h-store", "storeTitle"],
];

function jump(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  // 目标本身不可聚焦；给个临时 tabindex 让键盘/读屏用户落到这一节
  el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
}

export function HelpPage() {
  const d = useT(docs);
  const t = d.help;
  const { forgetEverything, toast } = useStore();
  const [confirming, setConfirming] = useState(false);
  const [report, setReport] = useState(() => ({
    items: storageReport(),
    cookies: cookieReport(),
  }));

  const refresh = useCallback(() => {
    setReport({ items: storageReport(), cookies: cookieReport() });
  }, []);

  // 按下真实按键时，上面对应的键帽跟着下沉：让读者看见「就是这个键」
  const [down, setDown] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const label = (k: string) =>
      k === "ArrowUp" ? "↑" : k === "ArrowDown" ? "↓" : k === "Escape" ? "Esc" : k.length === 1 ? k.toUpperCase() : k;
    const on = (e: KeyboardEvent) => setDown((s) => new Set(s).add(label(e.key)));
    const off = (e: KeyboardEvent) =>
      setDown((s) => {
        const n = new Set(s);
        n.delete(label(e.key));
        return n;
      });
    const clear = () => setDown(new Set());
    window.addEventListener("keydown", on);
    window.addEventListener("keyup", off);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", on);
      window.removeEventListener("keyup", off);
      window.removeEventListener("blur", clear);
    };
  }, []);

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

      {/* 页内目录：hash 路由下 #id 会被当成路由，所以用按钮滚动 */}
      <nav className="toc" aria-label={t.contents}>
        <span className="label">{t.contents}</span>
        <ul>
          {SECTIONS.map(([id, key]) => (
            <li key={id}>
              <button type="button" onClick={() => jump(id)}>
                <i className="sq" aria-hidden="true" />
                {t[key]}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <section className="card doc-card" aria-labelledby="h-terms">
        <h2 id="h-terms">{t.glossary}</h2>
        <dl className="terms">
          {TERMS.map(([id, to]) => (
            <div key={id}>
              <dt>{t.terms[id].q}</dt>
              <dd>
                {t.terms[id].a}
                {to ? (
                  <>
                    {" "}
                    <EvidenceLink to={to}>{d.prov.evidence}</EvidenceLink>
                  </>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="doc-pair">
        <section className="card doc-card" aria-labelledby="h-keys">
          <h2 id="h-keys">{t.keysTitle}</h2>
          <ul className="keys">
            {KEYS.map((k) => (
              <li key={k.what}>
                <span className="caps">
                  {k.keys.map((c) => (
                    <kbd key={c} data-down={down.has(c) ? "" : undefined}>{c}</kbd>
                  ))}
                </span>
                <span>{t.keyDesc[k.what]}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card doc-card" aria-labelledby="h-thr">
          <h2 id="h-thr">{t.thrTitle}</h2>
          <p className="prose">{t.thrBody}</p>
          <h2 id="h-theme" className="sub-h">
            {t.themeTitle}
          </h2>
          <p className="prose">{t.themeBody}</p>
        </section>
      </div>

      <section className="card doc-card" aria-labelledby="h-store">
        <div className="doc-row">
          <h2 id="h-store">{t.storeTitle}</h2>
          <Button variant="ghost" size="sm" icon="refresh" onClick={refresh}>
            {t.reread}
          </Button>
        </div>

        {!storageAvailable.local && !storageAvailable.session ? (
          <p className="prose">{t.storeNone}</p>
        ) : report.items.length === 0 ? (
          <p className="prose">{t.storeEmpty}</p>
        ) : (
          <div className="tbl scroller" tabIndex={0} role="region" aria-label={t.tableLabel}>
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">{t.cols.what}</th>
                  <th scope="col">{t.cols.where}</th>
                  <th scope="col" className="n">{t.cols.size}</th>
                </tr>
              </thead>
              <tbody>
                {report.items.map((it) => (
                  <tr key={it.key + it.where}>
                    <th scope="row">{(t.keyLabel as Record<string, string>)[it.key] ?? it.key}</th>
                    <td data-label={t.cols.where}>{(t.whereLabel as Record<string, string>)[it.where] ?? it.where}</td>
                    <td className="n" data-label={t.cols.size}>{t.bytes(it.bytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="prose">
          <Icon name="shield" /> <strong>{t.cookieLead}</strong> {t.cookieBody}
          {report.cookies.length === 0 ? (
            <strong> {t.cookieNone}</strong>
          ) : (
            <strong className="bad"> {report.cookies.join(t.listJoin)}</strong>
          )}
          {t.cookieEnd}
          {t.cookieAfter}
        </p>
        <p className="prose">
          {t.tabPre}
          <strong>{t.tabStrong}</strong>
          {t.tabPost}
          <code>{apiBase}</code>
          {t.addrEnd}
        </p>

        <div>
          <Button variant="danger" icon="trash" onClick={() => setConfirming(true)}>
            {t.clearAll}
          </Button>
        </div>
      </section>

      <Confirm
        open={confirming}
        danger
        title={t.confirmTitle}
        body={t.confirmBody}
        confirmLabel={t.confirmYes}
        cancelLabel={t.confirmNo}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          forgetEverything();
          refresh();
          setConfirming(false);
          toast("ok", t.cleared);
        }}
      />
    </div>
  );
}
