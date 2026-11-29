/**
 * 入口。
 *
 * 样式的加载顺序有意义：tokens 先定义语义变量，palettes 再覆盖它们，
 * orbit 最后用它们。反过来的话配色会被令牌的默认值盖掉。
 */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { StoreProvider } from "./lib/store";
import { ErrorBoundary } from "./ui/ErrorBoundary";

import "./design/tokens.css";
import "./design/palettes.css";
import "./design/orbit.css";

const root = document.getElementById("root");
// 抛错而不是静默退出：挂载点不在是构建或模板坏了，静默退出只会留一个白屏。
if (!root) throw new Error("#root 不在，index.html 坏了");

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary where="应用">
      <StoreProvider>
        <App />
      </StoreProvider>
    </ErrorBoundary>
  </StrictMode>,
);
