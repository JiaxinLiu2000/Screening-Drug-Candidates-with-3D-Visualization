/**
 * 浏览器端存储。
 *
 * 这个界面存两类东西，分得很清楚：
 *
 * 1. **偏好**（主题、配色、看过引导没有）—— 存 localStorage。不敏感，
 *    换个标签页也该记住，而且服务端完全用不上它。
 * 2. **批次历史**（提交过什么、算出什么）—— 存 sessionStorage。
 *    关掉标签页就没了，这是故意的：SMILES 是用户正在研究的化学结构，
 *    留在磁盘上等于替用户决定"这台机器可以共享你的研究方向"。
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
    // 配额满了。历史是唯一会长大的东西，所以先砍它再试一次。
    try {
      store.removeItem(PREFIX + "history");
      store.setItem(PREFIX + key, JSON.stringify({ v: SCHEMA, d: data }));
      return true;
    } catch {
      return false;
    }
  }
}

/* ---------------------------------------------------------------- 偏好 */

export interface Prefs {
  palette: string;
  /** 上一次用的配色，给深浅切换按钮当"回去"的落点。 */
  paletteBack: string;
  /** 看过第一次的引导没有 */
  onboarded: boolean;
  /** 结果页里只看可信的 */
  trustedOnly: boolean;
}

export const PREFS_DEFAULT: Prefs = {
  palette: "journal",
  paletteBack: "observatory",
  onboarded: false,
  trustedOnly: false,
};

/** 合法配色 id。防止旧值或手改的值把 data-palette 设成不存在的名字。 */
const PALETTES: Record<string, true> = {
  vellum: true,
  journal: true,
  blueprint: true,
  letterpress: true,
  darkroom: true,
  observatory: true,
};

/**
 * 哪几套是深色的。
 *
 * 深浅由配色决定，没有第二个开关。曾经有过一个 `theme: "light" | "dark"`
 * 偏好，写成 `<html data-theme>`；它永远不起作用 —— 令牌库里
 * `[data-palette="…"]` 和 `[data-theme="…"]` 权重相同，而 palettes.css 在
 * tokens.css 之后加载，所以配色块总是赢。按钮的图标会换，页面纹丝不动。
 * 与其让两个来源抢同一组变量，不如只留一个。
 */
const DARK: Record<string, true> = { darkroom: true, observatory: true };

export const isDarkPalette = (id: string): boolean => Object.hasOwn(DARK, id);

/**
 * 深浅切换按钮按下去之后的新偏好。
 *
 * 记着上一次是从哪儿来的，所以「单色铅字 → 深色 → 浅色」回到单色铅字，而不是
 * 粗暴地回到默认的冷白期刊。`paletteBack` 如果和要去的那一侧不符（比如用户
 * 中途在设置里直接挑了另一套），就退回该侧的默认值。
 */
export function flipPalette(prefs: Prefs): Pick<Prefs, "palette" | "paletteBack"> {
  const wantDark = !isDarkPalette(prefs.palette);
  const back = prefs.paletteBack;
  const target =
    Object.hasOwn(PALETTES, back) && isDarkPalette(back) === wantDark
      ? back
      : wantDark
        ? "observatory"
        : "journal";
  return { palette: target, paletteBack: prefs.palette };
}

export function loadPrefs(): Prefs {
  const raw = read<Partial<Prefs>>(local, "prefs", {});
  // 逐字段校验，不是整体 spread：localStorage 是用户可写的，一个被改成
  // `{palette: "<img onerror=...>"}` 的值会直接进 DOM 属性。
  //
  // `Object.hasOwn`，不是 `in`：`in` 会走原型链，所以 `"toString"` 会被
  // 当成合法配色，然后 data-palette 上就出现一个没有样式块的值。
  const pick = (v: unknown, fallback: string) =>
    typeof v === "string" && Object.hasOwn(PALETTES, v) ? v : fallback;
  return {
    palette: pick(raw.palette, PREFS_DEFAULT.palette),
    paletteBack: pick(raw.paletteBack, PREFS_DEFAULT.paletteBack),
    onboarded: raw.onboarded === true,
    trustedOnly: raw.trustedOnly === true,
  };
}

export function savePrefs(prefs: Prefs): boolean {
  return write(local, "prefs", prefs);
}

/* ---------------------------------------------------------------- 历史 */

export interface HistoryEntry {
  id: string;
  /** 毫秒时间戳 */
  at: number;
  targetId: string | null;
  targetGene: string | null;
  nInput: number;
  nScored: number;
  nInDomain: number;
  seconds: number | null;
  /** 只留前几个，够认出是哪一批就行，不是完整留档 */
  preview: string[];
}

const HISTORY_MAX = 20;

export function loadHistory(): HistoryEntry[] {
  const rows = read<unknown[]>(session, "history", []);
  if (!Array.isArray(rows)) return [];
  return rows.filter(isHistoryEntry).slice(0, HISTORY_MAX);
}

function isHistoryEntry(v: unknown): v is HistoryEntry {
  if (typeof v !== "object" || v === null) return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.id === "string" &&
    typeof e.at === "number" &&
    typeof e.nInput === "number" &&
    Array.isArray(e.preview)
  );
}

export function pushHistory(entry: HistoryEntry): HistoryEntry[] {
  const next = [entry, ...loadHistory().filter((e) => e.id !== entry.id)].slice(
    0,
    HISTORY_MAX,
  );
  write(session, "history", next);
  return next;
}

export function clearHistory(): void {
  if (session) {
    try {
      session.removeItem(PREFIX + "history");
    } catch {
      /* 清不掉也没关系，内存里的状态才是界面读的 */
    }
  }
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
    [local, "本机（关掉浏览器还在）"],
    [session, "本标签页（关掉就没了）"],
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
