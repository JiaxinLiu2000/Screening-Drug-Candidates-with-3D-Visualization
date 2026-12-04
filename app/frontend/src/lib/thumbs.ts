/**
 * 行首的 2D 缩略图。
 *
 * 为什么不是 `<img src="${apiBase}/api/molecule/svg?smiles=…">`：CSP 的 `img-src`
 * 只放行 'self' / data: / blob:，不含 API 的源（见 index.html），图片会被浏览器拦下。
 * 改成 `fetch`（`connect-src` 放行了 API）→ `sanitizeSvg` → 内联进 DOM，和单体弹层
 * 走同一个唯一的标记入口（SECURITY.md），也让深色配色下的反相滤镜能作用到图上。
 *
 * 这个接口每次要跑一遍 RDKit 与归因，53 行同时发就是 53 个并发请求，所以：
 * - 只在行滚进视口时才请求（调用方用 IntersectionObserver）；
 * - 同时最多 3 个在途，其余排队；排队中、已没人要的直接丢掉；
 * - 取回的图按 SMILES 缓存，排序/换门限导致行重新挂载时不再请求；
 * - 失败不重试、不报错：缩略图只是辅助，行里的数字不依赖它。
 */

import { apiBase } from "./api";
import { sanitizeSvg } from "./svg";

const MAX_INFLIGHT = 3;

interface Entry {
  smiles: string;
  /** 还有几个行在等它。归零且没开始，就从队列里撤掉。 */
  waiters: number;
  started: boolean;
  listeners: Set<(svg: SVGSVGElement | null) => void>;
}

/** SMILES → 洗干净的 SVG；null = 取不到（也缓存，免得反复请求一个坏分子）。 */
const done = new Map<string, SVGSVGElement | null>();
const entries = new Map<string, Entry>();
const queue: Entry[] = [];
let inflight = 0;

async function fetchSvg(smiles: string): Promise<SVGSVGElement | null> {
  try {
    const res = await fetch(`${apiBase}/api/molecule/svg?smiles=${encodeURIComponent(smiles)}`);
    if (!res.ok) return null;
    return sanitizeSvg(await res.text()).svg;
  } catch {
    return null;
  }
}

function pump(): void {
  while (inflight < MAX_INFLIGHT) {
    const entry = queue.shift();
    if (!entry) return;
    entry.started = true;
    inflight++;
    void fetchSvg(entry.smiles).then((svg) => {
      done.set(entry.smiles, svg);
      entries.delete(entry.smiles);
      inflight--;
      for (const fn of entry.listeners) fn(svg ? (svg.cloneNode(true) as SVGSVGElement) : null);
      pump();
    });
  }
}

/**
 * 取一个分子的缩略图（回调拿到的是可直接插入的克隆）。
 * 返回的函数用来撤销：行被卸载时调用。
 */
export function loadThumb(
  smiles: string,
  onDone: (svg: SVGSVGElement | null) => void,
): () => void {
  if (done.has(smiles)) {
    const hit = done.get(smiles) ?? null;
    onDone(hit ? (hit.cloneNode(true) as SVGSVGElement) : null);
    return () => {};
  }

  let entry = entries.get(smiles);
  if (!entry) {
    entry = { smiles, waiters: 0, started: false, listeners: new Set() };
    entries.set(smiles, entry);
    queue.push(entry);
  }
  entry.waiters++;
  entry.listeners.add(onDone);
  pump();

  const mine = entry;
  return () => {
    mine.listeners.delete(onDone);
    mine.waiters--;
    if (mine.waiters === 0 && !mine.started) {
      const at = queue.indexOf(mine);
      if (at >= 0) queue.splice(at, 1);
      entries.delete(mine.smiles);
    }
  };
}
