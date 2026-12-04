/**
 * 字典的类型工具。单独一个 .ts：node:test 要跑 trust.ts → i18n/trust.ts，
 * 而 i18n.tsx 依赖 React 与 store，测试环境里解析不了。lib/i18n.tsx 会重新导出。
 */

/** 让 zh 分支与 en 分支键、签名完全一致：`const zh: Msgs<typeof en> = {…}`。 */
export type Msgs<T> = {
  [K in keyof T]: T[K] extends (...a: infer A) => string
    ? (...a: A) => string
    : T[K] extends object
      ? Msgs<T[K]>
      : string;
};
