/*
 * 在第一帧之前把保存的配色写到 <html> 上。
 *
 * 这是一个独立文件而不是一段内联脚本：CSP 是 `script-src 'self'`，没有
 * `unsafe-inline`，内联的会被直接拦掉。头部的同步 <script src> 会挡住渲染，
 * 这正是这里要的 —— 晚一帧就意味着深色配色的用户每次刷新先闪一下白屏。
 *
 * 这里只认白名单里的值，和 storage.ts 的 loadPrefs 同样严格：localStorage
 * 是用户可写的，把任意字符串塞进 data 属性等于把它交给 CSS 选择器。
 *
 * 读不出来就什么都不做，让 index.html 里写死的默认值生效。这段代码绝不能
 * 抛异常：它是渲染路径上的第一个脚本，挂了整页就是空白。
 */
(function () {
  var ALLOWED = {
    vellum: 1,
    journal: 1,
    blueprint: 1,
    letterpress: 1,
    darkroom: 1,
    observatory: 1,
  };
  try {
    var raw = window.localStorage.getItem("orbit.prefs");
    if (!raw) return;
    var saved = JSON.parse(raw);
    var palette = saved && saved.d && saved.d.palette;
    if (typeof palette === "string" && Object.hasOwn(ALLOWED, palette)) {
      document.documentElement.dataset.palette = palette;
    }
  } catch (_) {
    /* 隐私模式下 localStorage 取值就会抛。默认配色已经在 html 上了。 */
  }
})();
