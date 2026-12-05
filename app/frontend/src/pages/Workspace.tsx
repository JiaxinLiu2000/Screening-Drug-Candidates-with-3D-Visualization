/**
 * 工作台：唯一的主屏，三个状态在同一个地方长出来，不换页。
 *
 *   空      挑一个蛋白，一个主按钮                     → workspace/Launch
 *   跑中    按钮原地变进度条 + 同形骨架                 → workspace/Launch
 *   有结果  左边裁决与控制，右边分组的预报列表           → workspace/Board
 *
 * 单体（`#/m/<i>`）是它的第二层：弹层/抽屉盖在列表上，列表保持挂载，所以排序、
 * 滚动位置、展开的「域外」在开关弹层前后都不丢。
 */

import { Suspense, lazy, useEffect } from "react";
import { useBootData } from "../lib/bootData";
import { navigate, useRoute } from "../lib/route";
import { useStore } from "../lib/store";
import { Board } from "./workspace/Board";
import { Launch } from "./workspace/Launch";
import { useRun } from "./workspace/useRun";

const loadMolecule = () => import("./Molecule").then((m) => ({ default: m.MoleculeSheet }));
const MoleculeSheet = lazy(loadMolecule);

export function WorkspacePage() {
  const { targets, catalogue } = useBootData();
  const route = useRoute();
  const { batch, clearBatch, reveal, setReveal } = useStore();
  const { run, start, cancel, openDemo } = useRun(catalogue);

  const moleculeIndex = route.name === "molecule" ? route.index : null;
  const moleculeValid =
    moleculeIndex !== null && (batch?.result.rows.some((r) => r.input_index === moleculeIndex) ?? false);

  // 打开了一个这批里没有的序号（旧链接、批次已清）：回到工作台，不留一个空弹层
  useEffect(() => {
    if (moleculeIndex !== null && !moleculeValid) navigate({ name: "workspace" }, { replace: true });
  }, [moleculeIndex, moleculeValid]);

  // 有结果之后先把弹层的分片取下来，第一次点开时不闪
  useEffect(() => {
    if (batch) void loadMolecule();
  }, [batch]);

  // 换了一批，揭晓状态归零：答案是跟着抽样走的，不能带到别的批次上
  const batchId = batch?.id;
  useEffect(() => {
    setReveal(false);
  }, [batchId, setReveal]);

  // R 揭晓实测值。弹层开着时由弹层自己处理（否则同一次按键会翻两次）
  const hasTruth = batch?.truth !== undefined;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== "r" && e.key !== "R") return;
      if (route.name === "molecule" || document.body.dataset.lock !== undefined) return;
      if ((e.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable]")) return;
      if (!hasTruth) return;
      e.preventDefault();
      setReveal(!reveal);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [route.name, hasTruth, reveal, setReveal]);

  return (
    <>
      {batch && !run ? (
        // key = 批次 id：换一批就是一次全新的「第一次出现」（入场动画、排序、展开状态都重来）
        <Board key={batch.id} batch={batch} onNew={clearBatch} />
      ) : (
        <Launch
          targets={targets}
          catalogue={catalogue}
          run={run}
          onRun={start}
          onDemo={openDemo}
          onCancel={cancel}
        />
      )}
      {moleculeValid && moleculeIndex !== null ? (
        <Suspense fallback={null}>
          <MoleculeSheet index={moleculeIndex} />
        </Suspense>
      ) : null}
    </>
  );
}
