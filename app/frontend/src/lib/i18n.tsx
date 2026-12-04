/**
 * 界面语言。默认英文，右上角按钮切换，选择存进 prefs（localStorage）。
 *
 * 字典按区域放在 `src/i18n/`，每个文件导出 `{ en, zh }`，并让 zh 声明成
 * `Msgs<typeof en>`，由 TS 保证两边键一致、函数签名一致。带数字的文案写成函数，
 * 复数在函数里处理。
 *
 *   const t = useT(WORKSPACE);      // React 里：当前语言那一支
 *   pick(WORKSPACE, lang)            // 非 React 代码：显式传 lang
 */

import { useStore } from "./store";
import type { Lang } from "./storage";

export type { Lang };

/** 当前界面语言。 */
export function useLang(): Lang {
  return useStore().prefs.lang;
}

/** 当前语言那一支字典。 */
export function useT<T>(dict: { en: T; zh: T }): T {
  return dict[useLang()];
}

/** 非 React 代码用：按显式的 lang 取字典。 */
export function pick<T>(dict: { en: T; zh: T }, lang: Lang): T {
  return dict[lang];
}

export type { Msgs } from "./msgs.ts";

/** 英文复数：`plural(2, "molecule")` → "2 molecules"。 */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
