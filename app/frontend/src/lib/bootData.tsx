/**
 * 启动时取到的数据（健康状态、模型表、蛋白清单、蛋白名字）。
 *
 * App 在启动屏通过之后用 Provider 放下来，页面不再靠 props 一层层传：每个页面
 * 都要读其中几样，而路由换页时 App 不该知道每个页面要什么。
 */

import { createContext, useContext } from "react";
import type { BootData } from "./useBoot";

export const BootDataContext = createContext<BootData | null>(null);

export function useBootData(): BootData {
  const ctx = useContext(BootDataContext);
  // 同 useStore：没有 Provider 是接线错误，不返回假数据。
  if (!ctx) throw new Error("useBootData 必须在启动屏通过之后的子树里用");
  return ctx;
}
