/**
 * 浏览器端存储。
 *
 * 这个界面存三类东西，分得很清楚：
 *
 * 1. **偏好**（配色、结果页只看可信）—— 存 localStorage。不敏感，换个标签页
 *    也该记住，而且服务端完全用不上它。
 * 2. **批次**（提交过什么、算出什么，完整结果）—— 存 sessionStorage，最多 8 批。
 *    关掉标签页就没了，这是故意的：SMILES 是用户正在研究的化学结构，留在磁盘上
 *    等于替用户决定"这台机器可以共享你的研究方向"。刷新页面不会丢（同一个标签页）。
 * 3. **门限**（界面上拖的那个）—— 同样放 sessionStorage，跟着批次走。
 *
 * **不写 cookie。** 一个字节都不写。理由讲清楚，因为需求里点名要考虑 cookie：
 * cookie 会自动附在每个同源请求上，所以它只有在服务端需要读的时候才值得用。
 * 这里的服务端是无状态的 —— 没有登录、没有会话、没有 CSRF 令牌要发 —— 所以
 * 任何 cookie 都只是把数据暴露在网络上却没人读。localStorage 不会自动外发，
 * 是严格更小的攻击面。等哪天真加了登录，cookie 应该由服务端用
 * `HttpOnly; Secure; SameSite=Lax` 下发，而不是由前端 JS 写。
 *
 * 所有读写都包了 try/catch：Safari 无痕模式下 localStorage 存在但一写就抛，
 * 企业策略也可能整个禁掉。存储坏了不该让界面白屏。
 */

import type { ScreenResult } from "./api.ts";

const PREFIX = "orbit.";
const SCHEMA = 1;

/** 存储是否可用。隐私模式下为 false，此时所有读返回兜底值，写静默丢弃。 */
function probe(store: () => Storage): Storage | null {
  try {
    const s = store();
    const k = PREFIX + "__probe";
    s.setItem(k, "1");
    s.removeItem(k);
    return s;
  } catch {
    return null;
  }
}

const local = probe(() => window.localStorage);
const session = probe(() => window.sessionStorage);

export const storageAvailable = {
  local: local !== null,
  session: session !== null,
};

function read<T>(store: Storage | null, key: string, fallback: T): T {
  if (!store) return fallback;
  try {
    const raw = store.getItem(PREFIX + key);
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw) as { v: number; d: T };
    // 版本不符就当没有。迁移一个只存偏好的 schema 不值得写迁移代码，
    // 而把旧结构喂给新代码会让界面在读者面前崩掉。
    if (parsed?.v !== SCHEMA) return fallback;
    return parsed.d;
  } catch {
    return fallback;
  }
}

function write<T>(store: Storage | null, key: string, data: T): boolean {
  if (!store) return false;
  try {
    store.setItem(PREFIX + key, JSON.stringify({ v: SCHEMA, d: data }));
    return true;
  } catch {
    // 配额满了或被禁了。要不要退而求其次由调用方决定（saveBatches 会少存几批）。
    return false;
  }
}

/* ---------------------------------------------------------------- 偏好 */

/** 只有两套：chalk（浅，默认）、nightshift（深）。 */
export const PALETTES = ["chalk", "nightshift"] as const;
export type Palette = (typeof PALETTES)[number];

/** 界面语言。默认英文（不看浏览器语言），按钮切换后存下来。 */
export type Lang = "en" | "zh";

/** 非 React 代码取当前语言：读 <html lang>（boot-palette.js 与 store 都会写它）。 */
export const currentLang = (): Lang =>
  typeof document !== "undefined" && document.documentElement.lang.startsWith("zh") ? "zh" : "en";

export const migrateLang = (v: unknown): Lang => (v === "zh" ? "zh" : "en");

export interface Prefs {
  palette: Palette;
  lang: Lang;
  /** 结果页里只看可信的 */
  trustedOnly: boolean;
}

export const PREFS_DEFAULT: Prefs = {
  palette: "chalk",
  lang: "en",
  trustedOnly: false,
};

/**
 * 把存下来的配色 id 变成合法配色。
 *
 * 旧版本有六套：浅色四套（vellum / journal / blueprint / letterpress）归到 chalk，
 * 深色两套（darkroom / observatory）归到 nightshift，所以老用户的深浅选择不丢。
 * 其余一律回默认。
 *
 * `Object.hasOwn`，不是 `in`：`in` 会走原型链，`"toString"` 会被当成合法 id。
 * localStorage 是用户可写的，一个被改成 `<img onerror=...>` 的值不能流进 DOM 属性。
 */
const LEGACY: Record<string, Palette> = {
  vellum: "chalk",
  journal: "chalk",
  blueprint: "chalk",
  letterpress: "chalk",
  darkroom: "nightshift",
  observatory: "nightshift",
};

export function migratePalette(id: unknown): Palette {
  if (typeof id !== "string") return PREFS_DEFAULT.palette;
  if ((PALETTES as readonly string[]).includes(id)) return id as Palette;
  return Object.hasOwn(LEGACY, id) ? LEGACY[id] : PREFS_DEFAULT.palette;
}

export const isDarkPalette = (id: string): boolean => id === "nightshift";

/** 深浅切换按钮按下去之后的配色。只有两套，所以就是换到另一套。 */
export function flipPalette(palette: Palette): Palette {
  return isDarkPalette(palette) ? "chalk" : "nightshift";
}

export function loadPrefs(): Prefs {
  const raw = read<Partial<Record<keyof Prefs, unknown>>>(local, "prefs", {});
  // 逐字段校验，不是整体 spread：localStorage 是用户可写的。
  return {
    palette: migratePalette(raw.palette),
    // 旧版没有这个字段 → 英文
    lang: migrateLang(raw.lang),
    trustedOnly: raw.trustedOnly === true,
  };
}

export function savePrefs(prefs: Prefs): boolean {
  return write(local, "prefs", prefs);
}

/* ---------------------------------------------------------------- 批次 */

/** 一次提交的产物，连同它当时的问题一起 —— 结果和它的靶点不能分家。 */
export interface Batch {
  id: string;
  at: number;
  targetId: string | null;
  targetGene: string | null;
  seconds: number | null;
  result: ScreenResult;
  /**
   * 这一批是抽出来的时候，每个分子对这个靶点的实测值，按 SMILES 索引。
   * 手贴的批次没有这个字段。
   *
   * 放在这里而不是掺进 `result`：`result` 是 `/api/screen` 的原样返回，
   * 往里塞一个它没给过的字段，以后就分不清哪些数来自模型、哪些来自答案。
   */
  truth?: { split: string; seed: number; bySmiles: Record<string, number> };
  /**
   * 抽出来的批次里每一行的来源，下标 = `ScreenRow.input_index`（后端保证行序等于
   * 请求序）：measured 主体 / filler 补足（没跟这个靶点配过）/ control 对照
   * （我们故意掺的域外分子）。手贴的批次没有这个字段 —— 也就没有对照组。
   *
   * 与 `truth` 分开：`truth` 是答案，这个是出身；对照行没有答案，但要单独成组。
   */
  origins?: ("measured" | "filler" | "control")[];
}

/** 最多留几批。再多 sessionStorage 的配额（约 5 MB）也装不下。 */
export const BATCH_MAX = 8;

/**
 * 读回存下来的批次，最新的在前。
 *
 * sessionStorage 只有本标签页自己能写，但开发者工具能改，所以仍然校验形状：
 * 一个残缺的批次读进来，下游会在 `rows.map` 上崩掉，整页白屏。校验的是页面真正
 * 读的那几个字段，不是重新验一遍 /api/screen 的全部响应（那一步在 api.ts 里
 * 已经做过，存进来的是通过了的）。
 */
export function loadBatches(): Batch[] {
  // 旧版只存每批的摘要，键叫 history。现在历史由批次推出来，旧键没人读，顺手清掉。
  try {
    session?.removeItem(PREFIX + "history");
  } catch {
    /* 同上，清不掉不影响 */
  }
  const rows = read<unknown[]>(session, "batches", []);
  if (!Array.isArray(rows)) return [];
  return rows.filter(isBatch).slice(0, BATCH_MAX);
}

function isBatch(v: unknown): v is Batch {
  if (typeof v !== "object" || v === null) return false;
  const b = v as Record<string, unknown>;
  const r = b.result as Record<string, unknown> | null | undefined;
  if (typeof b.id !== "string" || typeof b.at !== "number") return false;
  if (typeof r !== "object" || r === null) return false;
  if (!Array.isArray(r.rows) || typeof r.domain_threshold !== "number") return false;
  return r.rows.every((row: unknown) => {
    if (typeof row !== "object" || row === null) return false;
    const x = row as Record<string, unknown>;
    const tox = x.applicability_toxicity as Record<string, unknown> | null;
    return (
      typeof x.input_index === "number" &&
      typeof x.smiles === "string" &&
      typeof tox === "object" &&
      tox !== null &&
      typeof tox.in_domain === "boolean"
    );
  });
}

/**
 * 存批次（最新的在前）。装不下就从最旧的开始丢，直到装下；返回实际存下的批数。
 *
 * 一批 500 个分子是几 MB，一个就可能超配额，所以丢的是批次，不是半批。
 * 内存里的状态不受影响 —— 只是刷新后恢复不回来。
 */
export function saveBatches(batches: Batch[]): number {
  const keep = batches.slice(0, BATCH_MAX);
  while (keep.length > 0) {
    if (write(session, "batches", keep)) return keep.length;
    keep.pop();
  }
  clearBatches();
  return 0;
}

export function clearBatches(): void {
  if (!session) return;
  try {
    session.removeItem(PREFIX + "batches");
  } catch {
    /* 清不掉也没关系，内存里的状态才是界面读的 */
  }
}

/** 界面上的门限。不在 [0, 1] 里（被改过）就当没有。 */
export function loadThreshold(): number | null {
  const v = read<unknown>(session, "threshold", null);
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
}

export function saveThreshold(t: number): void {
  write(session, "threshold", t);
}

/** 清掉这个站存在浏览器里的所有东西。设置里"清除"按钮用。 */
export function clearAll(): void {
  for (const store of [local, session]) {
    if (!store) continue;
    try {
      const keys: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (k?.startsWith(PREFIX)) keys.push(k);
      }
      keys.forEach((k) => store.removeItem(k));
    } catch {
      /* 同上 */
    }
  }
}

/** 这个站当前在浏览器里存了什么，给设置面板如实列出来。 */
export function storageReport(): { key: string; where: string; bytes: number }[] {
  const out: { key: string; where: string; bytes: number }[] = [];
  const pairs: [Storage | null, string][] = [
    [local, "local"],
    [session, "session"],
  ];
  for (const [store, where] of pairs) {
    if (!store) continue;
    try {
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (!k?.startsWith(PREFIX)) continue;
        out.push({
          key: k.slice(PREFIX.length),
          where,
          bytes: (store.getItem(k) ?? "").length,
        });
      }
    } catch {
      /* 读不到就不列 */
    }
  }
  return out;
}

/**
 * 这个站写过的 cookie。永远应该是空的 —— 面板会把这句话连同实测结果一起
 * 显示出来，所以它是一条可以被读者当场证伪的声明，而不是一句承诺。
 */
export function cookieReport(): string[] {
  if (typeof document === "undefined" || !document.cookie) return [];
  return document.cookie
    .split(";")
    .map((c) => c.trim().split("=")[0])
    .filter(Boolean);
}
