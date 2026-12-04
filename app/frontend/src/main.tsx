/**
 * 入口。
 *
 * 样式的加载顺序有意义：tokens 先定义尺度与派生变量，palettes 再给出颜色，
 * base 做重置与排版，ui 是共享组件，shell 是外壳；各页自己的样式文件由页面
 * 引入后排在它们后面。
 */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { StoreProvider } from "./lib/store";
import { ErrorBoundary } from "./ui/ErrorBoundary";

import "./design/tokens.css";
import "./design/palettes.css";
import "./design/base.css";
import "./design/ui.css";
import "./design/hud.css";
import "./design/shell.css";
import "./design/workspace.css";
import "./design/molecule.css";
import "./design/docs.css";
import "./design/evidence.css";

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
