# 配色方案

`palettes.css` 提供 6 套配色（4 浅 + 2 深），在 `<html data-palette="…">` 上切换；预览：`palettes-preview.html`（截图 `palette-*.png`）。

每套只重定义原始层 `--c-<配色>-*` 与语义层映射，组件代码不变。所有数字由 WCAG 2.x 相对亮度公式计算（脚本生成，非估计）。

**统一检验规则**
- 正文/注脚/链接/语义色文字 ≥ 4.5:1；图表系列色对卡片底 ≥ 3:1（WCAG 1.4.11 图形对比）。
- `--sem-warn` 的 OKLCH 彩度（C）在全套颜色中最高——高于品牌色、危险色、成功色和全部图表色，故它是最刺眼的颜色。
- 浅色方案中危险色刻意做成深酒红（更暗、彩度更低），与橙色警示靠明度 + 色相双重区分，且永远配图标。
- 图表色彩度 ≥ 0.04 的，与三个语义色的 OKLCH 色相差均 ≥ 35°；低于 0.04 的视作中性灰，不参与色相判断。

## 老片纸张 Vellum · `vellum`（浅色）

**性格**：旧期刊合订本的暖米色纸张 + 深棕墨，品牌色是褪色的靛蓝墨水。

**适合**：人文/历史感的长篇解读页、对外展示、打印归档。

| 前景 / 背景 | 色值 | 对比度 | 要求 |
|---|---|---|---|
| fg-default / bg-page | `#2B241A` / `#F4EEDF` | **13.24:1** | ≥4.5 |
| fg-default / bg-surface | `#2B241A` / `#FBF7EC` | **14.32:1** | ≥4.5 |
| fg-default / bg-sunken | `#2B241A` / `#EAE2CE` | **11.87:1** | ≥4.5 |
| fg-muted / bg-page | `#625641` / `#F4EEDF` | **6.20:1** | ≥4.5 |
| fg-muted / bg-surface | `#625641` / `#FBF7EC` | **6.70:1** | ≥4.5 |
| fg-on-accent / accent | `#FBF7EC` / `#3B4A6B` | **8.25:1** | ≥4.5 |
| accent / bg-surface | `#3B4A6B` / `#FBF7EC` | **8.25:1** | ≥4.5 |
| sem-danger / sem-danger-bg | `#8A1C2B` / `#F6DEDC` | **7.19:1** | ≥4.5 |
| sem-danger / bg-surface | `#8A1C2B` / `#FBF7EC` | **8.60:1** | ≥4.5 |
| sem-warn / sem-warn-bg | `#B03A00` / `#FBE4C8` | **4.94:1** | ≥4.5 |
| sem-warn / bg-surface | `#B03A00` / `#FBF7EC` | **5.68:1** | ≥4.5 |
| sem-ok / sem-ok-bg | `#2F6A3B` / `#DFEBD8` | **5.24:1** | ≥4.5 |
| sem-ok / bg-surface | `#2F6A3B` / `#FBF7EC` | **6.04:1** | ≥4.5 |
| chart-1 / bg-surface | `#3B5D8F` / `#FBF7EC` | **6.23:1** | ≥3 |
| chart-2 / bg-surface | `#6A4B8C` / `#FBF7EC` | **6.54:1** | ≥3 |
| chart-3 / bg-surface | `#5B6E78` / `#FBF7EC` | **4.97:1** | ≥3 |
| chart-4 / bg-surface | `#1F6F80` / `#FBF7EC` | **5.38:1** | ≥3 |
| chart-5 / bg-surface | `#8E4A78` / `#FBF7EC` | **5.77:1** | ≥3 |
| chart-6 / bg-surface | `#7D6E55` / `#FBF7EC` | **4.63:1** | ≥3 |

彩度：warn **0.163** ＞ accent 0.059 · danger 0.144 · ok 0.097 · 图表最高 0.109

| 图表色 | 色值 | 彩度 C | 色相 H | 距最近语义色色相 |
|---|---|---|---|---|
| chart-1 | `#3B5D8F` | 0.091 | 258° | 110° |
| chart-2 | `#6A4B8C` | 0.106 | 305° | 75° |
| chart-3 | `#5B6E78` | 0.028 | 231° | 83°（中性灰，不计） |
| chart-4 | `#1F6F80` | 0.079 | 215° | 67° |
| chart-5 | `#8E4A78` | 0.109 | 341° | 38° |
| chart-6 | `#7D6E55` | 0.041 | 80° | 41° |

## 冷白期刊 Journal · `journal`（浅色）

**性格**：纯白版面、冷灰墨、海军蓝刊头，最接近 Nature/Science 在线版。

**适合**：默认首选；正式汇报、给第一次接触的人看。

| 前景 / 背景 | 色值 | 对比度 | 要求 |
|---|---|---|---|
| fg-default / bg-page | `#111418` / `#FFFFFF` | **18.47:1** | ≥4.5 |
| fg-default / bg-surface | `#111418` / `#FFFFFF` | **18.47:1** | ≥4.5 |
| fg-default / bg-sunken | `#111418` / `#F3F5F7` | **16.90:1** | ≥4.5 |
| fg-muted / bg-page | `#525A65` / `#FFFFFF` | **6.98:1** | ≥4.5 |
| fg-muted / bg-surface | `#525A65` / `#FFFFFF` | **6.98:1** | ≥4.5 |
| fg-on-accent / accent | `#FFFFFF` / `#183A6E` | **11.23:1** | ≥4.5 |
| accent / bg-surface | `#183A6E` / `#FFFFFF` | **11.23:1** | ≥4.5 |
| sem-danger / sem-danger-bg | `#8C2030` / `#FDE8E8` | **7.56:1** | ≥4.5 |
| sem-danger / bg-surface | `#8C2030` / `#FFFFFF` | **8.88:1** | ≥4.5 |
| sem-warn / sem-warn-bg | `#B23C00` / `#FFE9CC` | **5.02:1** | ≥4.5 |
| sem-warn / bg-surface | `#B23C00` / `#FFFFFF` | **5.93:1** | ≥4.5 |
| sem-ok / sem-ok-bg | `#16683A` / `#E1F3E7` | **5.91:1** | ≥4.5 |
| sem-ok / bg-surface | `#16683A` / `#FFFFFF` | **6.83:1** | ≥4.5 |
| chart-1 / bg-surface | `#2B5C9E` / `#FFFFFF` | **6.72:1** | ≥3 |
| chart-2 / bg-surface | `#6B4FA0` / `#FFFFFF` | **6.46:1** | ≥3 |
| chart-3 / bg-surface | `#4F6B7A` / `#FFFFFF` | **5.65:1** | ≥3 |
| chart-4 / bg-surface | `#17798F` / `#FFFFFF` | **5.04:1** | ≥3 |
| chart-5 / bg-surface | `#9C4F86` / `#FFFFFF` | **5.42:1** | ≥3 |
| chart-6 / bg-surface | `#3F4A8A` / `#FFFFFF` | **8.21:1** | ≥3 |

彩度：warn **0.163** ＞ accent 0.099 · danger 0.143 · ok 0.107 · 图表最高 0.127

| 图表色 | 色值 | 彩度 C | 色相 H | 距最近语义色色相 |
|---|---|---|---|---|
| chart-1 | `#2B5C9E` | 0.119 | 257° | 103° |
| chart-2 | `#6B4FA0` | 0.127 | 298° | 80° |
| chart-3 | `#4F6B7A` | 0.041 | 232° | 79° |
| chart-4 | `#17798F` | 0.090 | 218° | 64° |
| chart-5 | `#9C4F86` | 0.124 | 339° | 39° |
| chart-6 | `#3F4A8A` | 0.106 | 274° | 104° |

## 蓝图 Blueprint · `blueprint`（浅色）

**性格**：浅蓝制图纸 + 普鲁士蓝墨线，冷静、带「方法图」的工程制图气质。

**适合**：方法说明、流程讲解、技术附录。

| 前景 / 背景 | 色值 | 对比度 | 要求 |
|---|---|---|---|
| fg-default / bg-page | `#0E2340` / `#E9F0F8` | **13.72:1** | ≥4.5 |
| fg-default / bg-surface | `#0E2340` / `#F6F9FD` | **14.92:1** | ≥4.5 |
| fg-default / bg-sunken | `#0E2340` / `#DCE6F2` | **12.49:1** | ≥4.5 |
| fg-muted / bg-page | `#3E5675` / `#E9F0F8` | **6.55:1** | ≥4.5 |
| fg-muted / bg-surface | `#3E5675` / `#F6F9FD` | **7.12:1** | ≥4.5 |
| fg-on-accent / accent | `#FFFFFF` / `#1A4A9A` | **8.43:1** | ≥4.5 |
| accent / bg-surface | `#1A4A9A` / `#F6F9FD` | **7.99:1** | ≥4.5 |
| sem-danger / sem-danger-bg | `#86183A` / `#F9DDE3` | **7.47:1** | ≥4.5 |
| sem-danger / bg-surface | `#86183A` / `#F6F9FD` | **9.02:1** | ≥4.5 |
| sem-warn / sem-warn-bg | `#B03A00` / `#FFE4C7` | **4.98:1** | ≥4.5 |
| sem-warn / bg-surface | `#B03A00` / `#F6F9FD` | **5.76:1** | ≥4.5 |
| sem-ok / sem-ok-bg | `#0F6B4A` / `#D5EEE3` | **5.33:1** | ≥4.5 |
| sem-ok / bg-surface | `#0F6B4A` / `#F6F9FD` | **6.17:1** | ≥4.5 |
| chart-1 / bg-surface | `#1A4A9A` / `#F6F9FD` | **7.99:1** | ≥3 |
| chart-2 / bg-surface | `#5A4A96` / `#F6F9FD` | **6.97:1** | ≥3 |
| chart-3 / bg-surface | `#0E6E86` / `#F6F9FD` | **5.53:1** | ≥3 |
| chart-4 / bg-surface | `#4A607C` / `#F6F9FD` | **6.11:1** | ≥3 |
| chart-5 / bg-surface | `#8A4483` / `#F6F9FD` | **6.15:1** | ≥3 |
| chart-6 / bg-surface | `#2F84A8` / `#F6F9FD` | **3.99:1** | ≥3 |

彩度：warn **0.163** ＞ accent 0.141 · danger 0.145 · ok 0.097 · 图表最高 0.141

| 图表色 | 色值 | 彩度 C | 色相 H | 距最近语义色色相 |
|---|---|---|---|---|
| chart-1 | `#1A4A9A` | 0.141 | 260° | 98° |
| chart-2 | `#5A4A96` | 0.120 | 291° | 78° |
| chart-3 | `#0E6E86` | 0.088 | 221° | 58° |
| chart-4 | `#4A607C` | 0.053 | 255° | 92° |
| chart-5 | `#8A4483` | 0.126 | 331° | 38° |
| chart-6 | `#2F84A8` | 0.097 | 230° | 68° |

## 单色铅字 Letterpress · `letterpress`（浅色）

**性格**：只用黑白灰铅字，品牌色就是黑；全页唯一的彩色就是三个语义色。

**适合**：可信度信号要最大化的场景；投影、黑白打印、色弱友好。

| 前景 / 背景 | 色值 | 对比度 | 要求 |
|---|---|---|---|
| fg-default / bg-page | `#0A0A0A` / `#F7F7F5` | **18.46:1** | ≥4.5 |
| fg-default / bg-surface | `#0A0A0A` / `#FFFFFF` | **19.80:1** | ≥4.5 |
| fg-default / bg-sunken | `#0A0A0A` / `#ECECEA` | **16.74:1** | ≥4.5 |
| fg-muted / bg-page | `#555555` / `#F7F7F5` | **6.95:1** | ≥4.5 |
| fg-muted / bg-surface | `#555555` / `#FFFFFF` | **7.46:1** | ≥4.5 |
| fg-on-accent / accent | `#FFFFFF` / `#111111` | **18.88:1** | ≥4.5 |
| accent / bg-surface | `#111111` / `#FFFFFF` | **18.88:1** | ≥4.5 |
| sem-danger / sem-danger-bg | `#8E1A22` / `#FBE3E3` | **7.41:1** | ≥4.5 |
| sem-danger / bg-surface | `#8E1A22` / `#FFFFFF` | **9.05:1** | ≥4.5 |
| sem-warn / sem-warn-bg | `#B23C00` / `#FFE9CF` | **5.03:1** | ≥4.5 |
| sem-warn / bg-surface | `#B23C00` / `#FFFFFF` | **5.93:1** | ≥4.5 |
| sem-ok / sem-ok-bg | `#1D6B34` / `#E0F0E3` | **5.54:1** | ≥4.5 |
| sem-ok / bg-surface | `#1D6B34` / `#FFFFFF` | **6.55:1** | ≥4.5 |
| chart-1 / bg-surface | `#1A1A1A` / `#FFFFFF` | **17.40:1** | ≥3 |
| chart-2 / bg-surface | `#4D4D4D` / `#FFFFFF` | **8.45:1** | ≥3 |
| chart-3 / bg-surface | `#2C4A7A` / `#FFFFFF` | **8.87:1** | ≥3 |
| chart-4 / bg-surface | `#6E6E6E` / `#FFFFFF` | **5.10:1** | ≥3 |
| chart-5 / bg-surface | `#5B3F86` / `#FFFFFF` | **8.40:1** | ≥3 |
| chart-6 / bg-surface | `#8A8A8A` / `#FFFFFF` | **3.45:1** | ≥3 |

彩度：warn **0.163** ＞ accent 0.0 · danger 0.15 · ok 0.114 · 图表最高 0.115

| 图表色 | 色值 | 彩度 C | 色相 H | 距最近语义色色相 |
|---|---|---|---|---|
| chart-1 | `#1A1A1A` | 0.000 | 90° | 50°（中性灰，不计） |
| chart-2 | `#4D4D4D` | 0.000 | 90° | 50°（中性灰，不计） |
| chart-3 | `#2C4A7A` | 0.089 | 259° | 110° |
| chart-4 | `#6E6E6E` | 0.000 | 90° | 50°（中性灰，不计） |
| chart-5 | `#5B3F86` | 0.115 | 300° | 84° |
| chart-6 | `#8A8A8A` | 0.000 | 90° | 50°（中性灰，不计） |

## 深色暗房 Darkroom · `darkroom`（深色）

**性格**：暖黑相纸底 + 银盐灰白字，品牌色是冷银灰，琥珀警示像安全灯。

**适合**：暗环境长时间看表、演示厅投屏。

| 前景 / 背景 | 色值 | 对比度 | 要求 |
|---|---|---|---|
| fg-default / bg-page | `#EDE6D8` / `#12110F` | **15.20:1** | ≥4.5 |
| fg-default / bg-surface | `#EDE6D8` / `#1C1A17` | **13.98:1** | ≥4.5 |
| fg-default / bg-sunken | `#EDE6D8` / `#0C0B0A` | **15.84:1** | ≥4.5 |
| fg-muted / bg-page | `#A69D8C` / `#12110F` | **7.03:1** | ≥4.5 |
| fg-muted / bg-surface | `#A69D8C` / `#1C1A17` | **6.47:1** | ≥4.5 |
| fg-on-accent / accent | `#12110F` / `#B9C4D6` | **10.72:1** | ≥4.5 |
| accent / bg-surface | `#B9C4D6` / `#1C1A17` | **9.86:1** | ≥4.5 |
| sem-danger / sem-danger-bg | `#F26D6D` / `#3A1717` | **5.46:1** | ≥4.5 |
| sem-danger / bg-surface | `#F26D6D` / `#1C1A17` | **5.94:1** | ≥4.5 |
| sem-warn / sem-warn-bg | `#FFA51F` / `#3A2508` | **7.36:1** | ≥4.5 |
| sem-warn / bg-surface | `#FFA51F` / `#1C1A17` | **8.81:1** | ≥4.5 |
| sem-ok / sem-ok-bg | `#5FC98A` / `#132D1E` | **7.18:1** | ≥4.5 |
| sem-ok / bg-surface | `#5FC98A` / `#1C1A17` | **8.44:1** | ≥4.5 |
| chart-1 / bg-surface | `#7FA8E6` / `#1C1A17` | **7.15:1** | ≥3 |
| chart-2 / bg-surface | `#B49CE8` / `#1C1A17` | **7.33:1** | ≥3 |
| chart-3 / bg-surface | `#9FB6C2` / `#1C1A17` | **8.22:1** | ≥3 |
| chart-4 / bg-surface | `#5FC6DE` / `#1C1A17` | **8.78:1** | ≥3 |
| chart-5 / bg-surface | `#E39BCB` / `#1C1A17` | **8.12:1** | ≥3 |
| chart-6 / bg-surface | `#8D96B8` / `#1C1A17` | **5.94:1** | ≥3 |

彩度：warn **0.166** ＞ accent 0.028 · danger 0.164 · ok 0.135 · 图表最高 0.110

| 图表色 | 色值 | 彩度 C | 色相 H | 距最近语义色色相 |
|---|---|---|---|---|
| chart-1 | `#7FA8E6` | 0.101 | 258° | 103° |
| chart-2 | `#B49CE8` | 0.110 | 298° | 84° |
| chart-3 | `#9FB6C2` | 0.031 | 230° | 75°（中性灰，不计） |
| chart-4 | `#5FC6DE` | 0.101 | 215° | 60° |
| chart-5 | `#E39BCB` | 0.105 | 340° | 42° |
| chart-6 | `#8D96B8` | 0.051 | 273° | 109° |

## 夜间天文台 Observatory · `observatory`（深色）

**性格**：深夜蓝星图底 + 星光蓝品牌色，冷峻的深色期刊插页。

**适合**：夜间使用、与深色系统界面并排。

| 前景 / 背景 | 色值 | 对比度 | 要求 |
|---|---|---|---|
| fg-default / bg-page | `#E4EAF5` / `#0A1020` | **15.69:1** | ≥4.5 |
| fg-default / bg-surface | `#E4EAF5` / `#111A2E` | **14.36:1** | ≥4.5 |
| fg-default / bg-sunken | `#E4EAF5` / `#070B16` | **16.27:1** | ≥4.5 |
| fg-muted / bg-page | `#97A3BA` / `#0A1020` | **7.46:1** | ≥4.5 |
| fg-muted / bg-surface | `#97A3BA` / `#111A2E` | **6.82:1** | ≥4.5 |
| fg-on-accent / accent | `#0A1020` / `#82A8F5` | **8.01:1** | ≥4.5 |
| accent / bg-surface | `#82A8F5` / `#111A2E` | **7.32:1** | ≥4.5 |
| sem-danger / sem-danger-bg | `#FF7A85` / `#3B1520` | **6.37:1** | ≥4.5 |
| sem-danger / bg-surface | `#FF7A85` / `#111A2E` | **6.92:1** | ≥4.5 |
| sem-warn / sem-warn-bg | `#FFB224` / `#3A2808` | **7.83:1** | ≥4.5 |
| sem-warn / bg-surface | `#FFB224` / `#111A2E` | **9.62:1** | ≥4.5 |
| sem-ok / sem-ok-bg | `#4FD69A` / `#0F2E22` | **7.96:1** | ≥4.5 |
| sem-ok / bg-surface | `#4FD69A` / `#111A2E` | **9.43:1** | ≥4.5 |
| chart-1 / bg-surface | `#6E9BF0` / `#111A2E` | **6.28:1** | ≥3 |
| chart-2 / bg-surface | `#B79AF2` / `#111A2E` | **7.36:1** | ≥3 |
| chart-3 / bg-surface | `#5AC8E0` / `#111A2E` | **8.90:1** | ≥3 |
| chart-4 / bg-surface | `#9AA9C7` / `#111A2E` | **7.33:1** | ≥3 |
| chart-5 / bg-surface | `#E896D2` / `#111A2E` | **8.03:1** | ≥3 |
| chart-6 / bg-surface | `#4F6FB8` / `#111A2E` | **3.55:1** | ≥3 |

彩度：warn **0.164** ＞ accent 0.12 · danger 0.162 · ok 0.146 · 图表最高 0.135

| 图表色 | 色值 | 彩度 C | 色相 H | 距最近语义色色相 |
|---|---|---|---|---|
| chart-1 | `#6E9BF0` | 0.135 | 262° | 102° |
| chart-2 | `#B79AF2` | 0.127 | 298° | 78° |
| chart-3 | `#5AC8E0` | 0.105 | 214° | 54° |
| chart-4 | `#9AA9C7` | 0.047 | 264° | 104° |
| chart-5 | `#E896D2` | 0.124 | 337° | 40° |
| chart-6 | `#4F6FB8` | 0.120 | 265° | 104° |
