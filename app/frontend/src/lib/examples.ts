/**
 * 演示用的 50 个示例分子。
 *
 * 数据在 `data/processed/demo_examples.json`，由 `src/56_demo_examples.py` 生成，
 * 构建时由 examples-plugin 原样发出。和 catalogue.ts 一样逐字段校验：它是静态
 * 文件，但经过网络、并且会被当成文本渲染进 DOM，信任等级和 API 响应相同。
 *
 * `inchikey` 是 RDKit 对这条 SMILES 算出的，也是后端位姿缓存的键 —— 前端只拿它
 * 去和 `/api/predicted-pose/cached` 比对，不自己算。
 */

export type ExampleGroup = "egfr" | "kinase" | "control";

export interface DemoExample {
  slug: string;
  name: string;
  nameZh: string;
  group: ExampleGroup;
  note: string;
  smiles: string;
  inchikey: string;
  /** 文件希望它能被预先对接（只代表意图；位姿是否真在磁盘上以 API 为准）。 */
  dockable: boolean;
}

export interface DemoExamples {
  list: DemoExample[];
  /** 文件自己声称的总数；与 `list.length` 不一致说明有行被丢弃。 */
  total: number;
  nDockable: number;
  /** 预建位姿对应的靶点登录号，如 P00533。 */
  dockableTarget: string;
  dockableReceptor: string;
}

function text(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** SMILES 里不会有空白；有就是坏数据，而且它会被拼进以空白分词的文本框。 */
const SMILES_OK = /^\S+$/;

export async function loadExamples(signal?: AbortSignal): Promise<DemoExamples> {
  const response = await fetch("/demo-examples.json", {
    signal,
    credentials: "omit",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`demo-examples.json: HTTP ${response.status}`);
  const raw: unknown = await response.json();
  if (typeof raw !== "object" || raw === null) throw new Error("demo-examples.json 不是对象");

  const o = raw as Record<string, unknown>;
  const rows = Array.isArray(o.examples) ? o.examples : [];
  const list: DemoExample[] = [];
  const seen = new Set<string>();

  for (const entry of rows) {
    if (typeof entry !== "object" || entry === null) continue;
    const e = entry as Record<string, unknown>;
    const g = e.group === "egfr" || e.group === "kinase" || e.group === "control" ? e.group : null;
    const slug = text(e.slug);
    const smiles = text(e.smiles);
    const inchikey = text(e.inchikey);
    // 缺任何一个标识就丢掉这一行：没有 SMILES 没法跑，没有 InChIKey 没法对缓存，
    // 重复的 slug 会让两个芯片共用一个 key。
    if (!g || !slug || !SMILES_OK.test(smiles) || !inchikey || seen.has(slug)) continue;
    seen.add(slug);
    const name = text(e.name) || slug;
    list.push({
      slug,
      name,
      nameZh: text(e.name_zh) || name,
      group: g,
      note: text(e.note),
      smiles,
      inchikey,
      // 以组为准，不信一个可能与 group 矛盾的布尔值
      dockable: g === "egfr",
    });
  }

  return {
    list,
    total: num(o.n) || list.length,
    nDockable: num(o.n_dockable),
    dockableTarget: text(o.dockable_target),
    dockableReceptor: text(o.dockable_receptor),
  };
}

/** 文本框一行的 SMILES：和 Launch 的解析一致，取第一个空白分隔的词。 */
const firstToken = (line: string) => line.trim().split(/\s+/)[0] ?? "";

/** 框里已经有哪些 SMILES。选中状态由文本推出，文本是唯一的真相，不另存一份。 */
export function smilesInText(text: string): Set<string> {
  return new Set(text.split(/\r?\n/).map(firstToken).filter((s) => s !== ""));
}

/** 追加示例行（`SMILES<TAB>名字`）。已在框里的不重复追加；手写的内容原样保留。 */
export function addExamples(text: string, add: DemoExample[]): string {
  const have = smilesInText(text);
  const lines = add.filter((e) => !have.has(e.smiles)).map((e) => `${e.smiles}\t${e.name}`);
  if (lines.length === 0) return text;
  const base = text.replace(/\s+$/, "");
  return base === "" ? lines.join("\n") : `${base}\n${lines.join("\n")}`;
}

/** 删掉这些示例对应的行；其余行（包括用户手写的）一字不动。 */
export function removeExamples(text: string, drop: DemoExample[]): string {
  const gone = new Set(drop.map((e) => e.smiles));
  return text
    .split(/\r?\n/)
    .filter((line) => !gone.has(firstToken(line)))
    .join("\n");
}
