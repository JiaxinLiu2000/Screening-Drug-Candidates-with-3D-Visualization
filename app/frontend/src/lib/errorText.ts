/**
 * 后端的英文错误 → 当前界面语言。
 *
 * 后端的 `message` 是写给开发者的英文兜底：按错误码（API 错误）和已知的行级
 * 错误串（`ScreenRow.error`）各映射一次。原文不丢：调用方把它放进 `title`。
 * 不认识的原样返回 —— 宁可露一句原文，也不编一句不对的译文。
 */

import { ERROR_CODES, TRUST } from "../i18n/trust.ts";
import type { Lang } from "./storage.ts";

/** 错误码 → 一句话；没收录返回 null。 */
export function codeText(code: string, lang: Lang): string | null {
  const table = ERROR_CODES[lang];
  return Object.hasOwn(table, code) ? table[code] : null;
}

/** `ScreenRow.error`（后端 service.py 写的）→ 当前语言；不认识的原样返回。 */
export function rowErrorText(raw: string, lang: Lang): string {
  if (/could not be parsed as a molecule/i.test(raw)) return TRUST[lang].invalidSmiles;
  return raw;
}
