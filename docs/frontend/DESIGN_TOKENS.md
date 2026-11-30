# 设计令牌库

本文件 + `tokens.css` 是前端唯一的样式来源。预览：`tokens-preview.html`（截图 `preview-light.png` / `preview-dark.png`）。

**铁律**
1. 组件只能用**语义层**变量（`--bg-*` `--fg-*` `--border-*` `--accent*` `--sem-*` `--chart-*` 以及字体/间距/动效令牌）。组件里出现 `--c-*` 或裸色值（`#…` `rgb(…)`）= 违规。
2. 库里没有的，先在 `tokens.css` 里加令牌、在本文件登记，再用。
3. 深浅色由**配色**决定，组件不感知主题。只用 `tokens.css` 不加 `palettes.css` 时，`<html data-theme="light|dark">` 有效；一旦页面挂了 `data-palette`（应用和两个静态页都挂了），**`data-theme` 就永远不起作用** —— 见下。

> **一个踩过的坑：`data-theme` 会被配色块静默盖掉。**
>
> `[data-theme="dark"]`（tokens.css）和 `[data-palette="journal"]`（palettes.css）权重相同（都是 0-1-0），而 `palettes.css` 在后面加载，所以**配色块永远赢**。结果是：切换按钮改了 `<html data-theme>`，图标也跟着换了，页面却一个像素都不动。
>
> 这个毛病当时同时存在于应用、`mockup/index.html` 和 `error.html` 三处，而且三处都看不出来 —— 按钮有反馈，只是没效果。**挂了 `data-palette` 的页面，明暗开关必须换配色**（浅 `journal` ↔ 深 `observatory`），不要写 `data-theme`。

---

## 1. 两层结构

| 层 | 前缀 | 写在哪 | 谁能用 |
|---|---|---|---|
| 原始层 | `--c-paper-*` `--c-ink-*` `--c-blue-*` `--c-red-*` `--c-amber-*` `--c-green-*` `--c-cobalt-*` … | `tokens.css` §1 | **只有** `tokens.css` §2 的映射 |
| 语义层 | `--bg-*` `--fg-*` `--sem-*` `--chart-*` … | `tokens.css` §2（浅、深各一份） | 所有组件 |

原始层只说"是什么颜色"，语义层只说"用来干什么"。换配色 = 改语义层指向哪个原始色。

## 2. 颜色

### 2.1 表面 / 文字 / 品牌

| 令牌 | 用途 | 禁忌 |
|---|---|---|
| `--bg-page` | 整页底色（纸张） | — |
| `--bg-surface` | 卡片、侧栏、弹窗 | — |
| `--bg-sunken` | 输入框、代码块、凹陷区 | — |
| `--bg-overlay` | 弹窗遮罩 | 不作卡片底色 |
| `--fg-default` | 正文、标题 | — |
| `--fg-muted` | 注脚、轴标签、次要信息 | 不用于必须读到的关键数字 |
| `--fg-on-accent` | 主按钮上的字 | 只配 `--accent` 背景 |
| `--border-subtle` / `--border-strong` | 分隔线 / 输入框边 | — |
| `--border-focus` | 键盘焦点环 | 不得省略 |
| `--accent` / `--accent-soft` | 品牌、主按钮、链接、当前导航项、选中态 | 不表示状态 |

### 2.2 保留语义色（最重要）

| 令牌 | 唯一含义 | 背景配对 |
|---|---|---|
| `--sem-danger` | 后端错误、SMILES 解析失败、HTTP 4xx/5xx | `--sem-danger-bg` |
| `--sem-warn` | **域外 = 不可信**。本项目最重要的视觉语言 | `--sem-warn-bg` |
| `--sem-ok` | 域内、操作成功 | `--sem-ok-bg` |

> **这三个色不得用于装饰、品牌色、图表系列色、插画、hover 效果、强调普通文字。**
> 用户每看到一次琥珀色，都必须意味着"这条预测不可信"。挪用一次，这层含义就被稀释。

用法规则：
- 永远**颜色 + 图标 + 文字**三件套，不能只靠颜色（色盲）。
- 域外行：左侧 `--border-w-flag` 宽的 `--sem-warn` 竖条 + `--sem-warn-bg` 底 + 警示图标。不准降级成小徽标或 tooltip（见 PRODUCT.md Positioning）。
- `-bg` 只做底色，不做文字色。

### 2.3 图表系列色

`--chart-1` … `--chart-6`：钴蓝、紫、石板灰、青、梅、沙。**刻意避开红 / 琥珀 / 绿三个色相**，散点图任何系列都不会被误读成"不可信"或"错误"。

- 按顺序取用；超过 6 个系列请改用分面，不要再加色。
- 图里需要标域外点时，用 `--sem-warn`——这是语义，不是系列。
- 网格线 `--chart-grid`，坐标轴/刻度 `--chart-axis`。

### 2.4 对比度（WCAG 2.x 公式实算，非估计）

前景对 `--bg-page` / `--bg-surface`：

| 令牌 | 浅色 值 | 浅 page | 浅 surface | 深色 值 | 深 page | 深 surface |
|---|---|---|---|---|---|---|
| `--fg-default` | #1A1916 | 16.57 | 17.58 | #EDEAE3 | 15.47 | 14.04 |
| `--fg-muted` | #5E5A52 | 6.47 | 6.86 | #A39E93 | 6.97 | 6.32 |
| `--accent` | #1F4E8C | 7.84 | 8.31 | #8DB4F0 | 8.78 | 7.97 |
| `--sem-danger` | #B42318 | 6.20 | 6.57 | #FF7B6E | 7.36 | 6.68 |
| `--sem-warn` | #A3540A | 5.17 | 5.48 | #F2A93B | 9.31 | 8.44 |
| `--sem-ok` | #1E7A43 | 5.05 | 5.36 | #5CC98A | 9.01 | 8.17 |
| `--chart-1` | #2B5C9E | 6.33 | 6.72 | #7FA8E6 | 7.65 | 6.94 |
| `--chart-2` | #6B4FA0 | 6.09 | 6.46 | #B49CE8 | 7.84 | 7.12 |
| `--chart-3` | #4F6B7A | 5.33 | 5.65 | #9FB6C2 | 8.80 | 7.99 |
| `--chart-4` | #17798F | 4.75 | 5.04 | #5FC6DE | 9.40 | 8.53 |
| `--chart-5` | #9C4F86 | 5.11 | 5.42 | #E39BCB | 8.69 | 7.89 |
| `--chart-6` | #7A6A4C | 4.96 | 5.26 | #CDBE9C | 10.13 | 9.19 |

语义色放在自己的 `-bg` 上（提示窗、域外行）：

| 组合 | 浅色 | 深色 |
|---|---|---|
| `--sem-danger` on `--sem-danger-bg` | 5.62 | 6.21 |
| `--sem-warn` on `--sem-warn-bg` | 4.80 | 7.38 |
| `--sem-ok` on `--sem-ok-bg` | 4.63 | 6.92 |
| `--fg-default` on danger/warn/ok-bg | 15.02 / 15.37 / 15.18 | 13.05 / 12.27 / 11.89 |
| `--fg-on-accent` on `--accent` | 8.31 | 8.78 |

全部 ≥ 4.5:1。最紧的是浅色 `--sem-ok` on `--sem-ok-bg`（4.63）和 `--sem-warn` on `--sem-warn-bg`（4.80）：改这几个色时必须重算。

## 3. 文字

### 3.1 字体（Google Fonts）

| 令牌 | 字体 | 理由 |
|---|---|---|
| `--font-display` | **Newsreader** | 为屏幕阅读设计的出版物衬线，带光学尺寸轴（6–72），大字号自动收紧变得有分量，小字号不糊。最接近 Nature 在线图表的编辑感。 |
| `--font-body` | **IBM Plex Sans** | 人文无衬线，x 高大、数字清楚，表格和 UI 标签在 12–14px 仍可读；和 Mono 同一家族，混排节奏一致。 |
| `--font-mono` | **IBM Plex Mono** | SMILES 必须等宽；`0/O`、`1/l` 区分明确（SMILES 里 `O` 是氧、`1` 是环闭合，混淆即读错分子）。 |

中文回退：`Noto Serif SC` / `Noto Sans SC`，再到系统字体。CSS 已用 `@import` 引入；离线时自动回退。

### 3.2 字阶（比例 1.25，基准 16px）

| 令牌 | px | 用途 |
|---|---|---|
| `--fs-xs` | 12 | 注脚、轴刻度、数据来源 |
| `--fs-sm` | 14 | 标签、表格、SMILES |
| `--fs-md` | 16 | 正文 |
| `--fs-lg` | 20 | 小标题 |
| `--fs-xl` | 25 | 区块标题 |
| `--fs-2xl` | 31 | 视图标题 |
| `--fs-3xl` | 39 | 关键数字（如 0.4904） |
| `--fs-4xl` | 61 | 首屏大标题，每屏最多一个 |

行高 `--lh-tight 1.1`（大标题）/ `--lh-snug 1.3`（标签、小标题）/ `--lh-body 1.55`（正文）。
字重 `--fw-regular 400` / `--fw-medium 500` / `--fw-semibold 600`。没有 700：重量靠字号和衬线给，不靠加粗。
字距 `--ls-tight -0.02em`（≥25px 标题）/ `--ls-normal 0` / `--ls-caps 0.08em`（全大写小标签）。

### 3.3 文字样式类（组件直接用，不要自己拼）

`.t-display` `.t-h1` `.t-h2`（衬线）· `.t-h3` `.t-body` `.t-label` `.t-caption` `.t-eyebrow`（无衬线）· `.t-figure`（衬线 + 等宽数字）· `.t-mono`（SMILES）。

阅读重点：每个视图只允许一个 `.t-display` 或 `.t-h1`；关键数字用 `.t-figure`；其余尽量 `.t-label` / `.t-caption`。

## 4. 间距 / 圆角 / 边框 / 阴影 / 层级

**间距**（4px 基准）：`--space-1` 4 · `-2` 8 · `-3` 12 · `-4` 16 · `-5` 24 · `-6` 32 · `-7` 48 · `-8` 64 · `-9` 96。组件内用 1–4，组件间 5–6，区块间 7–9。

**圆角**：`--radius-none` 0 · `-sm` 2（标签、行标记）· `-md` 4（按钮、输入、提示窗）· `-lg` 8（卡片、弹窗）· `-pill`（只用于开关和计数）。出版物气质偏方，不要大圆角。

**边框宽**：`--border-w-hair` 1px（默认）· `--border-w-thick` 2px（焦点环、选中）· `--border-w-flag` 4px（**仅**域外/错误行的左侧竖条）。

**阴影**：`--shadow-sm`（卡片）· `--shadow-md`（悬浮卡、侧栏）· `--shadow-lg`（弹窗、提示窗）。颜色由 `--shadow-color` 随主题切换。

**层级 z-index**：

| 令牌 | 值 | 给谁 |
|---|---|---|
| `--z-base` | 0 | 普通内容 |
| `--z-sticky` | 10 | 顶栏、底栏 |
| `--z-panel` | 20 | 侧栏 |
| `--z-popover` | 30 | 悬浮卡、跟随窗 |
| `--z-overlay` | 40 | 弹窗遮罩 |
| `--z-modal` | 50 | 弹窗 |
| `--z-toast` | 60 | 固定提示窗：永远最上，弹窗打开时报错也要看得见 |

禁止写其他 z-index 数字。

## 5. 动效

| 令牌 | 值 | 用途 |
|---|---|---|
| `--dur-instant` | 80ms | 悬浮变色 |
| `--dur-fast` | 160ms | 悬浮卡、按钮 |
| `--dur-base` | 240ms | 侧栏、提示窗进出 |
| `--dur-view` | 420ms | 视图切换 |
| `--dur-slow` | 640ms | 图表数据重排 |
| `--ease-out` | cubic-bezier(.16,1,.3,1) | 进场（快起慢停） |
| `--ease-in` | cubic-bezier(.7,0,.84,0) | 出场 |
| `--ease-inout` | cubic-bezier(.65,0,.35,1) | 原地换位 |
| `--shift-sm/md/lg` | 4 / 12 / 32px | 悬浮抬起 / 卡片弹出 / 视图滑移 |

**视图切换**（页面不滚动，所有视图变化都走这里）：
- 出场：`--view-exit-dur`（= dur-view × 0.5）+ `--view-exit-ease`，向左滑 `--shift-lg` 并淡出。
- 进场：`--view-enter-dur` + `--view-enter-ease`，从右 `--shift-lg` 滑入并淡入；出场结束后才开始。
- 后退：进场起点用 `--view-back-from`（从左进）。
- 原语：`.m-view-enter` `.m-view-exit` `.m-pop-in`；已接好 `::view-transition-old/new(root)`，支持 View Transitions API 时直接生效。

**`prefers-reduced-motion: reduce`**：所有位移归零，短时长归 0–1ms，视图切换只留 120ms 淡入淡出（保留"变了"的提示，去掉移动）。组件只要用令牌就自动遵守，**不准写死毫秒数**。

禁忌：不做弹跳/回弹；不做无限循环动画（加载指示除外）；同一时刻只有一个主要运动。

## 6. 图标与 favicon

`favicon.svg`：一个苯环六边形（分子）+ 右下角琥珀色圆点（`--sem-warn` 同色，"这条可能不可信"）。粗描边 3.2/32，16px 下仍能认出六边形和圆点。随系统 `prefers-color-scheme` 切换深浅。这是 `--sem-warn` 唯一允许出现在品牌物上的地方，因为它表达的正是产品主张本身。

引用：`<link rel="icon" href="/favicon.svg" type="image/svg+xml">`

## 7. 怎么换配色（实操）

**例：把品牌色从期刊蓝换成深紫**——只改 `tokens.css` §2 两处共 4 行（想让焦点环跟着变，再各改一行 `--border-focus`）：

```css
/* 浅色块 :root, [data-theme="light"] */
--accent:      var(--c-violet-600);   /* 原 var(--c-blue-700) */
--accent-soft: #EEE9F6;               /* 原 var(--c-blue-100)；更规范的做法是先在 §1 加 --c-violet-50 */

/* 深色块 [data-theme="dark"] */
--accent:      var(--c-violet-300);   /* 原 var(--c-blue-300) */
--accent-soft: #241D33;               /* 原 var(--c-blue-900) */
```

保存，全站按钮、链接、导航选中态、选中底色同时变色，组件一行不动。

**例：整套换纸张色（暖白 → 冷白）**：改 §1 的 `--c-paper-50/100/200/300` 四个值即可，语义层不用动。

**换字体**：改 §3 的 `--font-display` / `--font-body` 两行 + 顶部 `@import` 的 URL。

**换完必须做**：
1. 重算 §2.4 对比度表里受影响的行，任何文字组合 < 4.5 就不能上线。
2. 新品牌色不得落在红 / 琥珀 / 绿色相，否则会和保留语义色撞色。
3. 打开 `tokens-preview.html`，深浅两个主题各看一遍。
