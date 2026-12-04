import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// 带 .ts 扩展名：tsconfig.node.json 用 nodenext 解析，它要求相对导入写出
// 扩展名，而 Vite 是把这个配置打包后执行的，所以写 .js 会指向不存在的文件。
import { catalogue } from "./catalogue-plugin.ts";
import { examples } from "./examples-plugin.ts";
import { evidence } from "./evidence-plugin.ts";

/**
 * 构建配置。
 *
 * 三件事超出默认：
 *   1. 手动分块。3dmol 约 500 KB，是整个包里最大的一块，而只有单体页用它。
 *      不分出去，第一次打开投入页的人也要为它付钱。
 *   2. 关掉 sourcemap。生产的 sourcemap 等于把源码连同注释一起发给所有人；
 *      要排查生产问题应该用构建产物 + 本地的 map，不是公开它。
 *   3. 开发服务器也带一份 CSP 响应头。只在 index.html 里写 meta 的话，
 *      开发时跑在没有策略的环境里，等上线才发现有东西被拦 —— 那是最糟的
 *      发现时机。
 */

/** 和 index.html 里那份 meta 同义。两处都有是因为 meta 管不了 frame-ancestors。 */
const CSP = [
  "default-src 'none'",
  // 开发模式需要 'unsafe-inline' 给 Vite 的 HMR 客户端，所以这份头只用于
  // dev；生产由 nginx 下发不带它的那一份（见 app/README.md）。
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' ws://localhost:18732 ws://127.0.0.1:18732 http://127.0.0.1:18731 http://localhost:18731",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join("; ");

export default defineConfig({
  plugins: [react(), catalogue(), examples(), evidence()],
  server: {
    port: 18732,
    strictPort: true,
    headers: {
      "Content-Security-Policy": CSP,
      // 浏览器不要猜 MIME 类型。一个被当成 text/plain 返回的 .js 不该被执行。
      "X-Content-Type-Options": "nosniff",
      // 不许被嵌。和 CSP 的 frame-ancestors 重复，给还不支持它的浏览器兜底。
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      // 这个界面不需要摄像头、麦克风、定位、USB。全部关掉。
      "Permissions-Policy":
        "camera=(), microphone=(), geolocation=(), usb=(), payment=(), interest-cohort=()",
    },
  },
  build: {
    sourcemap: false,
    // 注释是写给维护者看的，不该让每个访问者下载。精简之前，index.html 有
    // 59% 的字节是解释 CSP 的那段注释；理由本来就在 SECURITY.md 里。
    minify: "oxc",
    // 300 KB 一块。3dmol 单独分出去之后，其余没有接近这个数的。
    chunkSizeWarningLimit: 300,
    rollupOptions: {
      output: {
        // 函数形式而不是对象形式：Vite 8 的 Rollup 只接受函数。
        // 懒加载的页面已经各自成块，这里只把两个大依赖拆开，否则 3dmol
        // 会和单体页粘在一起，导致"选中一个分子"要等 600 KB。
        manualChunks(id: string) {
          if (id.includes("node_modules/3dmol")) return "mol3d";
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) {
            return "react";
          }
          return undefined;
        },
      },
    },
  },
});
