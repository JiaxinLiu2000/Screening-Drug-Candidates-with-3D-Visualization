/**
 * 蛋白目录。
 *
 * `/api/targets` 只返回登录号和嵌入维度（229 个全是 1280）。那两样对用户都
 * 没有意义：`O00141` 说不出它是什么，而 1280 是向量长度 —— 把它显示在"有多少
 * 条实测"的位置上，是在用一个无关的数字冒充证据。
 *
 * 真正有用的那两样（基因名、这个靶点有多少条实测可抽）
 * 在 `data/processed/kiba_target_catalogue.json` 里，由 `src/46_target_catalogue.py`
 * 生成，已经提交进仓库。这里把它当静态资源发（36 KB，gzip 后更小），
 * 而不是给后端加一个端点 —— **后端改动要先交给你定**，而这份数据是构建期就
 * 确定的，没有理由走运行时。
 *
 * 取不到也不致命：界面退回只显示登录号，并且说明白"名字没载入"，
 * 而不是显示一个空白或者编一个名字。
 */

export interface TargetMeta {
  accession: string;
  gene: string;
  /** 蛋白全称，鼠标悬停时显示。 */
  name: string;
  /**
   * 这个靶点在抽样池里有多少条实测配对 —— 也就是`/api/sample` 真能抽出来的条数。
   *
   * 由 `src/46_target_catalogue.py` 从 `data/processed/sampling_pool.json` 直接取，
   * 不是另算一遍：这两个数曾经各算各的，池子扩到两折之后目录还在只数 test 折，
   * 于是界面把每个靶点都少报了一半，并且把 32 个其实能凑满一批的靶点标成了凑不满。
   */
  measured: number;
  /** 实测条数够抽满一个批次。 */
  fillsBatch: boolean;
}

export interface Catalogue {
  byAccession: Record<string, TargetMeta>;
  list: TargetMeta[];
  total: number;
  /** 实测够抽满一批的有几个。 */
  fillsBatch: number;
  medianMeasured: number;
  split: string;
}

export const EMPTY_CATALOGUE: Catalogue = {
  byAccession: {},
  list: [],
  total: 0,
  fillsBatch: 0,
  medianMeasured: 0,
  split: "",
};

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function text(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/**
 * 读目录。
 *
 * 和 API 响应一样逐字段校验：这是一个静态文件，但它经过网络，而且会被当成
 * 文本渲染进 DOM。`/public` 里的文件和后端的响应在信任等级上没有区别。
 */
export async function loadCatalogue(signal?: AbortSignal): Promise<Catalogue> {
  const response = await fetch("/targets.json", {
    signal,
    credentials: "omit",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`targets.json: HTTP ${response.status}`);
  const raw: unknown = await response.json();
  if (typeof raw !== "object" || raw === null) throw new Error("targets.json 不是对象");

  const o = raw as Record<string, unknown>;
  const rows = Array.isArray(o.targets) ? o.targets : [];
  const list: TargetMeta[] = [];
  const byAccession: Record<string, TargetMeta> = {};

  for (const entry of rows) {
    if (typeof entry !== "object" || entry === null) continue;
    const e = entry as Record<string, unknown>;
    const accession = text(e.accession);
    if (!accession) continue;
    const meta: TargetMeta = {
      accession,
      // 基因名缺失时退回登录号，不留空：空白格子会让人以为这一行坏了。
      gene: text(e.gene) || accession,
      name: text(e.name),
      measured: num(e.measured),
      fillsBatch: e.fills_batch === true,
    };
    list.push(meta);
    byAccession[accession] = meta;
  }

  return {
    byAccession,
    list,
    total: num(o.n_targets) || list.length,
    fillsBatch: num(o.n_fills_batch),
    medianMeasured: num(o.median_measured),
    split: text(o.split),
  };
}
