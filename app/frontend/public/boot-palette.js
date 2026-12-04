/*
 * 在第一帧之前把保存的配色写到 <html> 上。
 *
 * 这是一个独立文件而不是一段内联脚本：CSP 是 `script-src 'self'`，没有
 * `unsafe-inline`，内联的会被直接拦掉。头部的同步 <script src> 会挡住渲染，
 * 这正是这里要的 —— 晚一帧就意味着深色配色的用户每次刷新先闪一下白屏。
 *
 * 这里只认白名单里的值，并和 storage.ts 的 migratePalette 一样把旧版六套配色
 * 按深浅归到 chalk / nightshift：localStorage 是用户可写的，把任意字符串塞进
 * data 属性等于把它交给 CSS 选择器。
 *
 * 读不出来就什么都不做，让 index.html 里写死的默认值（chalk）生效。这段代码绝不能
 * 抛异常：它是渲染路径上的第一个脚本，挂了整页就是空白。
 */
(function () {
  // 值与 palettes.css 里的 --bg 相同；CSS 还没加载，只能在这里抄一份。
  var BG = { chalk: "#e9e6e1", nightshift: "#111719" };
  var LEGACY = {
    vellum: "chalk",
    journal: "chalk",
    blueprint: "chalk",
    letterpress: "chalk",
    darkroom: "nightshift",
    observatory: "nightshift",
  };
  try {
    var raw = window.localStorage.getItem("orbit.prefs");
    if (!raw) return;
    var saved = JSON.parse(raw);
    // 语言先写：英文是默认（html 上已是 en），只有存过 zh 才改
    if (saved && saved.d && saved.d.lang === "zh") document.documentElement.lang = "zh-CN";
    var id = saved && saved.d && saved.d.palette;
    var palette = Object.hasOwn(BG, id) ? id : Object.hasOwn(LEGACY, id) ? LEGACY[id] : null;
    if (!palette) return;
    var root = document.documentElement;
    root.dataset.palette = palette;
    root.dataset.scheme = palette === "nightshift" ? "dark" : "light";
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", BG[palette]);
  } catch (_) {
    /* 隐私模式下 localStorage 取值就会抛。默认配色已经在 html 上了。 */
  }
})();
