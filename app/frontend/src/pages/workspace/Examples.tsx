/**
 * 示例分子：50 个现成的分子，点一下就进「自备分子」框。
 *
 * 选中状态不另存：它由文本框里的 SMILES 推出来（文本是唯一的真相），所以用户
 * 在框里手动删掉一行，这里的芯片会跟着熄灭，反过来也一样。数据由本组件自己载入，
 * 载入失败只让这一块说明白，不影响启动页其余部分。
 *
 * 「位姿已就绪」只看后端 `/api/predicted-pose/cached` 报的 InChIKey —— 磁盘上真有的
 * 才标；JSON 里的 `dockable` 只是意图，不是事实，所以不用它来标。
 */

import { useEffect, useId, useMemo, useState } from "react";
import { getPoseCache } from "../../lib/api";
import {
  addExamples,
  loadExamples,
  removeExamples,
  smilesInText,
  type DemoExample,
  type DemoExamples,
  type ExampleGroup,
} from "../../lib/examples";
import { useLang, useT } from "../../lib/i18n";
import { WORKSPACE } from "../../i18n/workspace";
import { Button, Chip, Hint } from "../../ui/bits";
import { Disclosure } from "../../ui/hud";

const GROUPS: ExampleGroup[] = ["egfr", "kinase", "control"];

/** 预建位姿只对这个靶点成立；文件和 API 都没给时的兜底，只在两边都失联时用到。 */
const POSE_TARGET = "P00533";

type Load<T> = { state: "loading" } | { state: "ok"; value: T } | { state: "fail" };

export function Examples({
  text,
  onText,
  disabled,
  targetId,
  targetGene,
}: {
  text: string;
  /** 以函数形式改文本框：连点几个芯片时每次都基于最新的文本。 */
  onText: (update: (prev: string) => string) => void;
  disabled: boolean;
  targetId: string | null;
  targetGene: string;
}) {
  const t = useT(WORKSPACE).examples;
  const lang = useLang();
  const headId = useId();
  const [examples, setExamples] = useState<Load<DemoExamples>>({ state: "loading" });
  const [cache, setCache] = useState<Load<{ target: string; keys: Set<string> }>>({ state: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    loadExamples(controller.signal)
      .then((value) => setExamples({ state: "ok", value }))
      .catch(() => {
        if (!controller.signal.aborted) setExamples({ state: "fail" });
      });
    getPoseCache({ signal: controller.signal })
      .then((c) => setCache({ state: "ok", value: { target: c.target, keys: new Set(c.inchikeys) } }))
      .catch(() => {
        if (!controller.signal.aborted) setCache({ state: "fail" });
      });
    return () => controller.abort();
  }, []);

  const list = useMemo(() => (examples.state === "ok" ? examples.value.list : []), [examples]);
  const inBox = useMemo(() => smilesInText(text), [text]);
  const readyKeys = cache.state === "ok" ? cache.value.keys : null;
  const isReady = (inchikey: string) => readyKeys?.has(inchikey) === true;

  const selected = list.filter((e) => inBox.has(e.smiles));
  const ready = list.filter((e) => isReady(e.inchikey));
  const poseTarget =
    (cache.state === "ok" && cache.value.target) ||
    (examples.state === "ok" && examples.value.dockableTarget) ||
    POSE_TARGET;
  // 选了有位姿的分子、靶点却不是 EGFR：口袋视图会查不到位姿，要如实说
  const mismatch = targetId !== null && targetId !== poseTarget && selected.some((e) => isReady(e.inchikey));

  const toggle = (e: DemoExample) => {
    onText((prev) => (smilesInText(prev).has(e.smiles) ? removeExamples(prev, [e]) : addExamples(prev, [e])));
  };

  return (
    <Disclosure
      className="ws-ex"
      headClassName="ws-own-head"
      summary={t.summary(selected.length, list.length)}
    >
      <div className="ws-ex-body">
        {examples.state === "loading" ? <p className="note">{t.loading}</p> : null}
        {examples.state === "fail" ? (
          <p className="note" role="status">
            {t.loadFail}
          </p>
        ) : null}

        {list.length > 0 ? (
          <>
            <div className="ws-ex-acts" role="group" aria-label={t.bulkAria}>
              <Button size="sm" disabled={disabled} onClick={() => onText((prev) => addExamples(prev, list))}>
                {t.selectAll(list.length)}
              </Button>
              <Button
                size="sm"
                disabled={disabled || ready.length === 0}
                onClick={() =>
                  onText((prev) =>
                    addExamples(
                      removeExamples(
                        prev,
                        list.filter((e) => !isReady(e.inchikey)),
                      ),
                      ready,
                    ),
                  )
                }
              >
                {t.selectReady(ready.length)}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={disabled || selected.length === 0}
                onClick={() => onText((prev) => removeExamples(prev, list))}
              >
                {t.clear}
              </Button>
              <Hint text={t.hint} label={t.hintLabel} align="start" />
            </div>

            {GROUPS.map((g) => {
              const members = list.filter((e) => e.group === g);
              if (members.length === 0) return null;
              return (
                <div key={g} className="ws-ex-group" role="group" aria-labelledby={`${headId}-${g}`}>
                  <h3 id={`${headId}-${g}`} className="label">
                    {t.groups[g].title} · {members.length}
                  </h3>
                  <p className="note">{t.groups[g].why}</p>
                  <div className="ws-chips">
                    {members.map((e) => {
                      const hasPose = isReady(e.inchikey);
                      return (
                        <Chip
                          key={e.slug}
                          selected={inBox.has(e.smiles)}
                          note={hasPose ? t.ready : undefined}
                          disabled={disabled}
                          title={
                            t.chipTitle(e.name, e.note, e.smiles) + (hasPose ? `\n${t.readyTitle}` : "")
                          }
                          onClick={() => toggle(e)}
                        >
                          {lang === "zh" ? e.nameZh : e.name}
                        </Chip>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {cache.state === "fail" ? (
              <p className="note" role="status">
                {t.cacheFail}
              </p>
            ) : null}
            {cache.state === "ok" && ready.length === 0 ? <p className="note">{t.cacheEmpty}</p> : null}
            {mismatch ? (
              <p className="note" role="status">
                {t.nonEgfr(targetGene, poseTarget)}
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </Disclosure>
  );
}
