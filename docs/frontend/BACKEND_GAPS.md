# 新前端 × 现有后端:缺口清单

## 0. 结论摘要

> **2026-11-30 收口。每一条都有了裁定，没有一条还悬着。**
>
> | 缺口 | 裁定 |
> | --- | --- |
> | G-M 换亲和力模型 | ✅ 已上线 ExtraTrees（冷药物划分） |
> | G0 抽样端点 | ✅ 已实现；池子后扩到两折共 406 个分子 |
> | G1 统一错误格式 | ✅ 已实现（11 个 code，3 个全局 handler） |
> | G2 预热 + 非阻塞健康 | ✅ 已实现；health 从约 15 秒阻塞降到 **30 ms** |
> | G3 靶点元数据 | ✅ 以离线目录实现，**刻意不加 API 字段** |
> | G4 按需拉蛋白结构 | ❌ **不做**，理由与界面因此缺什么都写明 |
> | G5 小分子 3D 构象 | ✅ 早已实现（`molblock`） |
> | G6 批量进度 | ✅ 已实现（按 100 切块），并补了索引断言 |
> | G7 证据数字 | ⚖️ 选方案 B，**并补上它缺的那道审计闸** |
> | G8 端点形状 | ✅ a 已修（根因在 RDKit，不在路由层）；b 查证不成立 |
> | G9 可选项三条 | ❌ 逐条写明不做的理由 |
>
> 下面的原文保留，因为它记录了当初的判断依据；每节开头是实际落地与实测。

- ~~**新增的头号需求是「抽样端点」(G0)。**~~ **2026-11-29 已实现并端到端实测**,
  见下 §G0。2026-11-28 用户决定彻底去掉手动贴 SMILES 的入口,分子改由后端从留出
  测试集抽;这曾是唯一一个前端无法用假数据绕过的缺口。现在前端有输入来源了。
- **前端不能先用假数据的另一项:统一错误格式(G1)。** 固定报错窗要靠它选语义色,且 FastAPI 的 422 校验错误是数组,会直接弄坏现有的 `body.detail` 解析。其余都可以先用假数据搭界面。
- **最大的新功能是"按需拉蛋白结构"(G4)。** 方案成立,抽样覆盖率约 83%,建议"离线预解析 + 运行时只拉文件"。
- **有两个现有行为会让新界面悄悄出错,需要用户知道:**
  - ~~空行会被后端丢掉,`input_index` 因此错位(G8-a)。~~
    **已成空**:手动贴 SMILES 的入口去掉之后,列表由后端自己拼,不会有空行。
    保留 G8-a 一节供参考,但**不要再去实现它**。
  - 解析失败的行带 `in_domain:false`,会被画成"域外"(`warn`)而不是"错误"(`danger`)(G8-b)。
    注意这一项同样受影响:抽样来的分子必然能解析,所以这条路径只在后端产物损坏时才走到。
  - 首次请求并发时,模型可能被加载多次(G2)。
- ~~**抽样池只有 203 个分子**~~ **已扩到 406 个**(2026-11-30,用户裁定「质量优先」):
  test 折与 valid 折都纳入。`src/45_export_affinity_cold.py` 只在 train 折上
  `model.fit`,所以 valid 折的分子对估计器同样是没见过的。
  **两折不等价这件事没有被抹平**:valid 折是**挑出这个配置**的那一折
  (`src/43` 在 valid 上筛选),所以每个分子都带 `fold`,响应里报两折分布,界面照实写。
  **实测收益:** 每靶点可抽中位数 61 → **114**,能凑满 50 个的靶点 131 → **163**,
  文件 253 KB → 490 KB。重复仍然会有(冷药物划分留出整分子),
  界面不隐瞒,但**不得宣称「每批都是全新分子」**。
- **KIBA 中位数「冲突」已解决**(§G7.4):11.5000 是留出测试集、11.5559 是全量,两者都对。界面用测试集的那组。
- **亲和力模型要换(G-M,2026-11-28 用户决定)。** 现役 frozen MLP 在「分子没见过」这件事上是三个候选里最差的。实测取代方案为 **ExtraTrees**,见下 §G-M。这会改动 `models/registry.json`、适用域参考集、以及 `/api/screen` 返回的 `affinity_kiba_score` 的含义,**必须在前端接真数据前敲定**。

---
## G-M. 换掉亲和力模型 ★ 与 G0 并列最高优先

> 2026-11-28 新增,用户裁定「可以工作量大点,但要效果好」。
> 下列数字全部由 `src/43_algorithm_search.py` 实测并写入
> `results/algorithm_search.csv`,不是估算。

**为什么要换**

`kiba_random_seed0` 是按**配对**随机划分,不是按分子。实测:全部 2030 个分子都在训练折里,
测试折的 1816 个分子**100% 也出现在训练折**(与别的靶点配过)。
所以现役 frozen MLP 的 0.8510 衡量的是「已知分子 × 已知蛋白的未测配对」,
**不是**界面暗示的「没见过的分子」。换到真正留出分子的冷药物划分后:

| 划分 | frozen MLP | random forest |
| --- | --- | --- |
| 随机配对 | 0.8510 ± 0.0043 | 0.7841 |
| 冷药物 | **0.5820 ± 0.0483** | **0.7324 ± 0.0305** |

名次反转。外部对照(Otter,KIBA/cold_drug = 0.576)落在同一位置,
所以 0.5820 是这类架构在此任务上的正常水平,不是我们训练出了问题。

**选了什么**

在冷药物划分的 **valid 折**上筛选(test 折留着只花一次),4 种算法 × 2 种蛋白表示:

| 蛋白表示 | ridge | random forest | extra trees | hist GBM |
| --- | --- | --- | --- | --- |
| AAC+DPC (420 维) | 0.2038 | 0.7245 ± 0.0262 | 0.7332 ± 0.0261 | 0.6568 |
| ESM-2 650M (1280 维) | 0.2518 | 0.7242 ± 0.0261 | **0.7345 ± 0.0259** | 0.6459 |

- **ExtraTrees 胜过 RandomForest**:配对差均值 +0.0095,**10/10 个配对全为正**,
  配对 t 检验 p<0.0001,Wilcoxon p=0.0020。
- **两种蛋白表示没有差异**:+0.0013,p=0.38。
- **梯度提升输了**:即便给到 300 轮 / 63 叶,仍比树集成低约 0.07。

**所以选 `extra_trees` + `esm2`。** 两种表示精度相同,选 esm2 的理由是工程上的:
**229 个 ESM-2 嵌入已经提交在 `models/` 里,按登录号索引即可**;
而 AAC/DPC 需要蛋白序列,序列只存在于被 gitignore 的 92 MB `kiba.tab`,
全新克隆跑不起来。

**要改什么**

1. 新增 `models/affinity_extra_trees.joblib`(或 `.pkl`),
   在 `kiba_cold_drug_seed0` 的 **train 折**上拟合。
   **体量待测** —— ExtraTrees 在 94k × 3328 上可能是几百 MB,
   磁盘只剩约 6 GB,**落盘前必须先量**。若过大,退回 `aac_dpc`(2468 维)或减树。
2. **适用域参考集必须一起重建。** `src/38_export_models.py:70-90` 现在把亲和力参考集
   硬编码成 `kiba_random_seed0` 的训练折。只换模型不换参考集,
   「可信」标记描述的就是另一个训练集 —— 这正是 §G8-c 要解决的问题的根源。
3. `models/registry.json` 的 `metrics` 全部要换成冷药物 test 折的实测值。
4. `app/backend/service.py` 的 `affinity_unit` 文案要说明:
   这个分数来自冷药物划分,分子是模型没见过的。
5. **已报告的 0.8510 不撤回** —— 它对「基准问的问题」仍然正确,
   只是不对「界面问的问题」。两个都报。

**工作量**:1–1.5 天(导出 + 重建参考集 + 重测 + 接服务链路 + 更新 registry)。

**风险**

- 模型文件体量未测,磁盘紧张。**这是主要风险。**
- 界面显示的相关性从 0.85 降到约 0.73。这是诚实的代价,用户已知情同意。

**阻塞前端?**:界面不阻塞(夹具已有),但**真数据联调阻塞**,且夹具要按新模型重生成。

---

## G0. 抽样端点:「给我一批分子」✅ 已实现

> **2026-11-29 已完成并实测。** 下面原样保留当初的规格,因为实现与它逐条吻合;
> 本小节开头补记实际落地的形态与**实测数字**。
>
> | 规格要求 | 实现 | 实测 |
> | --- | --- | --- |
> | 只抽留出折,不许调用方指定 | 折叠写死在池文件里,**端点连参数都没有** | `kiba_cold_drug_seed0:test+valid` |
> | 池里的分子不得出现在训练折 | 建池时断言,不成立就拒绝写文件 | **0 / 406** |
> | 三段分别标记 | `origin` = `measured` / `filler` / `control` | EGFR n=50 → 50 / 0 / 3 |
> | 对照分子固定并提交 | 乙醇、一条二肽、水,连同"为什么"一起写进池文件 | 3 个 |
> | 同 seed 同批次 | 种子回显;实测连抽两次字节相同,换种子则不同 | ✓ |
> | `n` 上限 | 200 | `n=0`、`n=201` 均返回 422 |
> | 可抽数为 0 的靶点不报错 | 不存在的靶点返回 `measured: 0` 并用 filler 补满 | ✓ |
> | 抽样池预计算成提交 JSON | `src/51_sampling_pool.py` → `data/processed/sampling_pool.json` | **490 KB** |
>
> **规格里有一条换了做法,这里说明理由。** 原规格要 `GET /api/targets`
> 顺带返回 `n_measured_test`。那会让同一个数字有两个来源,所以 `/api/targets`
> **未改动**,前端那一列仍旧读 `kiba_target_catalogue.json`。
> 但只做到"两边一致"是不够的 —— 池子扩到两折之后,目录还在只数 test 折,
> **断言是绿的,屏幕上的数字却少报了一半**(每靶点中位数 61 而非 114),
> 还把 32 个其实能凑满一批的靶点标成了凑不满。
> 现在 `src/46_target_catalogue.py` **直接从池文件取计数**:
> 用户读到的数就是一批能抽到的数,按构造相等,不需要对账。
>
> **端到端实测(浏览器里真的点了,两折池子重测):** EGFR 抽 50 个 → 输入框 53 行 →
> 打分 → 结果页出现「揭晓答案」开关 → 打开后显示
> **这 50 个分子平均差 0.527 个 KIBA 单位**,最差的一个差 2.014
> (投入页同时写明「其中 26 个来自 test 折、24 个来自 valid 折」)。
> 原来在只有 test 折的池子上测得的是 0.423 / 1.543;池子换了,这个数就跟着换,
> 所以旧数字没有留着不动 —— 一个不能按当前产物重现的数字,留着就是错的。
> 实测值与预测分两次取(`/api/sample` 给答案、`/api/screen` 给预测),
> 所以"先看预测、再揭晓"不是假动作。
>
> 实现位置:`app/backend/service.py` 的 `get_pool()` / `sample_batch()`、
> `app/backend/main.py` 的 `GET /api/sample`、
> `app/frontend/src/lib/api.ts` 的 `getSample()`、
> 投入页的「抽一批」按钮、结果页的「揭晓答案」开关。
>
> **这一项已拍板(2026-11-30,「质量优先」):valid 折已纳入。**
> 池子 203 → **406 个分子**,每靶点可抽中位数 61 → **114**,
> 能凑满 50 个的靶点 131 → **163**,文件 253 KB → 490 KB。
> 两折都没进过拟合(`src/45` 只在 train 折上 `model.fit`),但 valid 折是挑出这个
> 配置的那一折,所以**没有并成一句话说**:每个分子带 `fold`,`/api/sample` 返回
> `folds` 分布,投入页照实写「其中 N 个来自 test 折、N 个来自 valid 折」。
> 重复仍会有 —— 冷药物划分留出的是整分子 —— 界面不隐瞒,也不宣称每批全新。

### 原规格(存档)

> 2026-11-28 新增。本项在上面的调研之后才确定,因此不在原调研范围内。
> 下列数字**由 main 实测**,不是估算。

**前端为什么需要**

用户裁定:**手动贴 SMILES 的入口整个去掉**(理由:对外行是荒谬的门槛)。
视图①从「预填好的输入框」改成「选靶点 → 点一个按钮 → 后端给 50 个分子」。
前端读不到 `data/raw/kiba.tab`(92 MB 且被 gitignore),**所以抽样只能在后端**。
没有这个端点,新前端没有任何输入来源。

**红线:只许抽冷药物划分的留出测试折**

只能抽 `splits/kiba_cold_drug_seed0.csv` 的 `test` 子集。
**端点内部强制,不接受调用方指定子集。**

> **2026-11-28 更正。** 本节原本写的是 `kiba_random_seed0` 的 test 子集。
> 那在 §G-M 决定换成冷药物模型之后就是错的:随机划分 test 折里的分子,
> 正是冷药物模型的**训练**分子。照原样实现等于让模型考自己背过的题,
> 恰恰是这条红线要防的事。
> 改用冷药物 test 折之后,「这些分子模型没见过」第一次成为**真话** ——
> 实测该折 203 个分子中,出现在训练折的个数为 **0**。

**实测的可抽量(main 重算,`kiba_cold_drug_seed0`)**

| 口径 | 冷药物(采用) | 随机配对(原,已弃用) |
| --- | --- | --- |
| 训练 / 验证 / 测试 配对数 | 94,159 / 10,908 / **12,126** | — / — / 11,720 |
| 覆盖靶点 | **229 / 229** | 228 / 229 |
| 每靶点中位可抽数 | **61** | 52 |
| 能凑满 50 个的靶点 | **131 / 229(57%)** | 118 / 229(52%) |
| 能凑满 20 个的靶点 | 167 / 229(73%) | 167 / 229(73%) |
| 测试折不同分子数 | **203** | 1,816 |
| 测试分子出现在训练折 | **0** | 1,816(100%) |
| 例:EGFR (P00533) | 109 个可抽 | 118 个可抽 |

冷药物在每一项上都更好,**只有一项更差:可抽分子池从 1816 个缩到 203 个**。
这是冷药物划分的定义使然(整个分子被留出,不是配对)。
后果:不同靶点抽出来的分子会大量重复。界面不必隐瞒,
但**不要宣称「每批都是全新分子」**。

**一批的组成(三段,必须分别标记)**

| 段 | 来源 | 有该靶点实测值 | 数量 |
| --- | --- | --- | --- |
| `measured` | 该靶点的测试集配对 | 是 | min(n, 可抽数) |
| `filler` | 测试集里没跟该靶点配过的分子 | 否 | 补足到 n |
| `control` | 刻意掺入的域外分子 | 否 | 固定 3 |

`control` 段是**刻意的**,不是随机抽到的 —— 响应里必须标出来,
否则前端无法诚实地告诉用户「这 3 个是我们故意加的」。
它的作用等同于实验里的阴性对照:保证「不可信」状态每批必然出现
(纯随机抽几乎全是域内的,演示不出本产品的核心主张)。

**建议端点**

```
GET /api/sample?target_id=P00533&n=50&seed=0
→ 200
{
  "target_id": "P00533",
  "split": "kiba_cold_drug_seed0:test",   // 写死,供前端如实显示
  "seed": 0,                               // 回显,保证可复现
  "n_requested": 50,
  "counts": { "measured": 50, "filler": 0, "control": 3 },
  "molecules": [
    { "smiles": "...", "origin": "measured",
      "measured_affinity": 12.1 },         // 仅 measured 段有
    { "smiles": "...", "origin": "filler",  "measured_affinity": null },
    { "smiles": "CCO", "origin": "control", "measured_affinity": null }
  ]
}
```

- `measured_affinity` 就是「揭晓实测值」开关要显示的那一列。
  用户选了 `reveal`:前端默认不显示,点开关才显示。
  **它必须和 `/api/screen` 的预测分开返回**,否则前端藏不住。
- `seed` 回显是为了录屏可复现:同一个 seed 必然得到同一批。
- `n` 上限建议 200(远低于 `/api/screen` 的 2000 上限)。
- 靶点可抽数为 0 时(那 1 个靶点)返回 `measured: 0`,**不报错**,
  由 `counts` 让前端如实显示。

**另外需要:靶点选择器要显示可抽数**

视图①的靶点列表每行要显示「N 个已测」和一个实心/空心圆点,
所以 `GET /api/targets`(见 G3)要**顺带返回 `n_measured_test`**。
这个数可以在 G3 的离线脚本里一次算好并写进 `target_metadata.json`,
运行时零成本。

**工作量**:1–1.5 天(抽样逻辑 + 三段组装 + 对照分子清单 + 测试)。
加上 G3 里多算一个 `n_measured_test` 字段,约 +0.25 天。

**风险**

- 依赖 `data/raw/kiba.tab` 和 `splits/kiba_cold_drug_seed0.csv` 在服务端存在。
  `kiba.tab` 被 gitignore,**全新克隆跑不起来** —— 要么在 README 写明先跑数据准备,
  要么把抽样池预计算成一个小 JSON 提交。
  改用冷药物划分后这件事**变得容易很多**:池子只有 **203 个分子**(原随机划分是 1816 个),
  连同每靶点实测值一起,估计只有几百 KB,不再是「几 MB」。
  **建议直接提交,风险基本消失。**
- 对照分子清单要固定并提交,不能每次临时想 —— 否则不可复现。

**阻塞前端?**:**是,完全阻塞功能联调**;但界面可以先用固定夹具 JSON 搭出来。

---


## G1. 统一的机器可读错误格式 ✅ 已实现

> **2026-11-30 已实现并测试。** 所有失败统一成
> `{"error":{"code","message","tone","fix?"}}`，由三个全局 exception handler 覆盖：
> `HTTPException`、`RequestValidationError`、兜底 `Exception`。
> job 失败用同一个对象。
>
> **一个实测教训：** 处理器必须注册在 **Starlette 的** `HTTPException` 基类上，
> 不是 FastAPI 的子类。未匹配路由由 router 抛的是基类，注册在子类上根本收不到 ——
> 契约测试里"未知路由"那条一直失败，直到改成基类才过。
>
> 落地的 code：`validation` / `batch_too_large` / `job_lost` / `model_missing` /
> `pool_missing` / `smiles_unparseable` / `structure_none` / `warming_up` /
> `not_found` / `job_failed` / `internal`。
> `tone` 只有 `danger`(internal/job_lost/model_missing) 与 `warn` 两种。
> `fix` 带可照敲的命令 —— "模型缺失"本身不告诉任何人该做什么。
>
> 前端 `readDetail()` 两种形状都认（新 envelope 与旧 `detail` 字符串），
> 并把 `fix` 拼进提示。测试：`ErrorEnvelope` 6 项。

### 原规格（存档）

**前端为什么需要**

- 固定报错窗要按内容选 `danger` / `warn` / `ok`。
- 目前所有错误都是 `{"detail": "<字符串>"}`,只有 HTTP 状态码可用来区分,且 `main.py` 里状态码混用:
  - 解析失败 → 422
  - 超 2000 → 413
  - 模型缺失 → 503
  - job 不存在 → 404
- Pydantic 请求校验失败时 `detail` 是**对象数组**。现有 `api.ts` 的 `body.detail ?? ...` 会把数组塞进 `new Error(...)`,界面上显示成 `[object Object]`。
- 后端不可达时前端看到的是 `fetch` 的 `TypeError`,不是 HTTP 响应。这条由前端处理,但需要 G2 的健康状态配合。
- job 失败时 `error` 是 `"TypeName: msg"` 字符串,没有错误类别。

**建议**

- 所有端点(含 404 未知路由、422 校验错误)统一为:

```
HTTP 4xx/5xx
{ "error": { "code": "target_unknown" | "batch_too_large" | "model_missing" | "job_lost"
                    | "smiles_unparseable" | "structure_none" | "structure_upstream_down" | "structure_timeout"
                    | "validation" | "internal",
             "message": "<一句话,给人看,英文>",
             "fix": "<可选:要运行的命令,如 python src/38_export_models.py>",
             "tone": "danger" | "warn" }  }
```

- 实现方式:一个全局 `exception_handler`,覆盖 `HTTPException`、`RequestValidationError` 和兜底 `Exception`。
- job 的失败也用同一个对象:`{"status":"error","error":{...}}`。
- 前端把 `code` 映射到文案(换语言就是换一张表),`message` 只当兜底。
- 现有 7 个端点的 `detail` 字符串一并迁移。前端是整体替换,不需要兼容层。

**工作量**:0.5 天,含端点迁移。
**风险**:低,纯后端、无外部依赖。需要给 README 的端点表更新契约。
**阻塞前端?**:**部分阻塞。** 前端可先用状态码兜底映射,但 422 数组必须处理。建议最先做。

---

## G2. 启动预热与非阻塞健康状态 ✅ 已实现

> **2026-11-30 已实现并测试。** FastAPI `lifespan` 起一个后台线程预热，
> `GET /api/health` **绝不触发加载**，只汇报预热结果：
> `state` = `loading` / `ready` / `failed`，外加 `calibration`。
> 其他端点在 `loading` 时回 503 + `warming_up`(tone warn)，预热失败后同样是 503
> 但 code 变成 `model_missing` 并带 `fix` —— **冷启动不能看起来像装坏了**。
>
> **规格里标注"`[未测，实现时请复现]`"的那条并发缺陷，现在复现了。**
> `get_bundle()` 原来没有锁，四个线程并发首调会各自跑一遍加载器、各自拟合一次
> 校准器；界面开场正好并发打 health/targets/models，所以那是常态不是罕见竞态。
> 现在双检锁 + `_load_bundle()`，测试 `test_concurrent_first_requests_load_once`
> 实测四个并发只加载 **1 次**。
>
> 前端 `useBoot` 会在 `loading` 时轮询而不是报错，并用 `healthProblem()`
> 把错误对象压成一句话 —— 否则 `String(health.error)` 会显示 `[object Object]`。

### 原规格（存档）

**前端为什么需要**

- PRODUCT.md 写明首次请求约 15 秒(加载模型并拟合等渗校准)。
- 当前 `health()` 和 `POST /api/screen` 都在请求线程里同步调 `get_bundle()`。第一次打开页面,"在线/离线"指示灯本身就会卡 15 秒,看起来像后端挂了。
- 新前端启动时会并发打 `health`、`targets`、`models`(以及 G3、G7)。
- `get_bundle()` 的全局 `_BUNDLE` 没有加锁。**从代码阅读推断**:并发的首次调用会各自加载一遍模型,并各自拟合校准器。`[未测,实现时请复现]`

**建议**

- 用 FastAPI `lifespan` 在后台线程预热,并加锁保证只加载一次。
- `GET /api/health` 立即返回,不触发加载:

```
{ "state": "loading" | "ready" | "failed",
  "ready": false,
  "calibration": "fitted" | "absent" | "pending",
  "error": null | { "code": "model_missing", "message": "...", "fix": "python src/38_export_models.py" },
  "models": 3, "targets": 229, "endpoints": 12 }   // 仅 ready 时出现
```

- 其他需要 bundle 的端点在 `loading` 时返回 `503` + `error.code="warming_up"`(`tone: warn`)。前端据此显示"加载中",而不是报错。

**工作量**:0.5 天。
**风险**:低。需要一个测试:并发 10 个首次请求,模型只加载一次。
**阻塞前端?**:不阻塞。前端可先轮询现有 `/api/health`,只是首次会等 15 秒。

---

## G3. 靶点元数据(名称、家族、结构可用性) ✅ 已实现（以离线目录的形式）

> **2026-11-30 裁定：做了，但不是端点。** `src/46_target_catalogue.py` 生成并提交
> `data/processed/kiba_target_catalogue.json`（36 KB，229 个靶点，基因名 + 全称 +
> 可抽条数），前端当静态资源读。**没有加 `/api/targets` 字段**，理由见 §G0：
> 同一个数字两个来源一定会漂移 —— 这件事已经真实发生过一次
> （目录只数 test 折、池子已是两折，界面少报一半）。现在目录的计数**直接从抽样池取**，
> 并由 `src/15_data_audit.py` 第 71 项守着。
>
> **没做的那部分：蛋白家族、结构可用性。** 家族对本界面的任何判断都不参与；
> 结构可用性属于 G4，而 G4 没做（见下）。

### 原规格（存档）

**前端为什么需要**

- 现在 `/api/targets` 只返回 `{target_id, dim}`,`dim` 恒为 1280,没有信息量。
- 外行看不懂 `O00141`,靶点选择器和结果页都必须显示"基因名 + 一句话蛋白名"。

**仓库里有没有现成映射**:**没有。**

- 我搜了 `src/`、`app/backend/`、`models/`、`docs/`,没有任何基因名或蛋白名映射。
- 蛋白序列只存在于 `data/raw/kiba.tab`。该文件被 gitignore 且 92.1 MB,全新克隆里没有。

**来源与实证**

- UniProt REST 的 `stream` 端点支持一次请求带多个登录号并返回 TSV。我用 5 个登录号测过,又用 70 个测过,都成功。
- 实测返回的字段包括:`accession`、`gene_primary`(如 SGK1、IKBKB、CHUK、EGFR、ERBB2、LCK、BRAF)、`protein_name`、`length`、`xref_pdb`。
- `protein_name` 带大量同义名和 EC 号,例如 IKBKB 返回约 20 个括号别名。**取第一个括号之前的部分做显示名。**
- 抽样的 75 个靶点全是蛋白激酶,与 KIBA 是激酶抑制剂数据集一致。**其余 154 个未验证,只能说"抽样全是激酶"。**

**建议:不做运行时代理,做一次性生成并提交的静态文件**

- 离线脚本(例如 `src/…_target_metadata.py`)读 `kiba.tab` 的 229 个登录号,分批(每批 ≤100)请求 UniProt,写出 `models/target_metadata.json`(位置由你定)。
- 条目形状:

```
{ "O00141": { "gene": "SGK1", "name": "Serine/threonine-protein kinase Sgk1",
              "length": 431, "n_pdb": 4, "best_pdb": {...见 G4} } }
```

- 体积约几十 KB(229 条,每条百余字节)`[估算]`。
- 之后 `/api/targets` 直接合并这份静态文件:

```
GET /api/targets → { n_targets, embedding_model,
  targets: [ { target_id, gene, name, length, structure: "available"|"none" } ] }
```

- `dim` 删除。
- 运行时无网络依赖;离线录屏时也能显示名字。

**可选**:同一脚本顺手统计每个靶点在 KIBA 里的训练对数 `n_train_pairs`,作为"这个靶点训练数据少"的信号。这需要决定是否展示,**默认不做**。

**工作量**:0.5–1 天(脚本 + 合并 + 提交 JSON)。
**风险**:

- 依赖 UniProt 在线,但只在生成时用一次。
- `data/raw/kiba.tab` 必须在运行脚本的机器上存在(你本机有)。
- 提交的 JSON 会过期,需要在 README 注明生成命令。

**阻塞前端?**:不阻塞。前端先用 `target_id` 兜底显示,JSON 到位后自动变成名字。

---

## G4. 按需拉取蛋白结构(含缓存和三种失败态) ❌ 不做（已裁定）

> **2026-11-30 裁定：不做，并说明界面因此缺什么。**
>
> 当前 3D 视图用的是**已提交的共晶结构**（`receptors/` 下的 2 个，来自对接工作），
> 不走运行时抓取。所以：
>
> - **没有要兜底的失败态** —— 规格里设计的三种失败态（无结构 / 上游挂 / 超时）
>   在当前路径上一个都不会发生。
> - 真要做，收益是「229 个靶点都能看结构」，成本是一条运行时外部依赖
>   （RCSB 抓取 + 缓存 + 三态处理），而覆盖率按规格自己的抽样只有约 83%，
>   剩下 17% 仍然要回到"没有结构"这一态。
>
> **界面因此缺的东西，说清楚：** 选一个没有已提交结构的靶点时，3D 面板显示的是
> 参照共晶结构而不是该靶点自己的结构，界面上写明了这一点
> （报告 §5.3 也列为限制：3D 面板显示的是参照共晶，不是被查询分子的对接位姿）。

### 原规格（存档）

### 4.1 覆盖率(抽样)

- 我对 75 个靶点查了 UniProt 的 PDB 交叉引用:**62 个有至少 1 个实验结构,13 个没有(约 83% / 17%)。**
- **这是便利样本,不是随机样本。** 它是 3 个药物的测量靶点并集,偏向研究充分的靶点。全量比例要靠 G3 的离线脚本得出。
- 无结构的例子:NEK4、MAP4K2、CDC42BPA、TAOK1、PIM3、MAPKAPK5、HIPK4、BRSK1、TSSK2、TSSK1B、SRMS、SGK2、DYRK4。
- 有结构但极少的例子:
  - CSNK1G2 → 1 个(2C47)
  - TYRO3 → 1 个(1RHF)
  - AURKB → 1 个(4AF3)
  - PLK3 → 1 个(4B6L)
- 极多的例子:EGFR 约 300 个,CDK2 约 450 个。
- Main 提供的已验证事实:RCSB search 按 UniProt 精确匹配可行,前 5 个靶点全部命中(4 / 9 / 20 / 10 / 21 个)。方案成立,我不再重复验证。

### 4.2 需要告知用户的坑

- **结构通常只覆盖一个结构域,不是全长。** 例如 AURKB 的 4AF3 只覆盖 UniProt 55–344 / 共 344(覆盖率 0.843),而蛋白全长更长。界面不能让人以为看到的是整个蛋白。
- **PDB 条目有的是 NMR 或冷冻电镜,不全是 X 射线。** 现有 `uniprot_xray_query` 只取 X 射线且分辨率 ≤ 阈值,会漏掉这些。
- 选哪一个条目要有规则。现有 `search_entry_ids` 返回的是**按 ID 字母序**排序,不是质量序,不能直接取第一个。

### 4.3 能复用 `src/tox21lib/rcsb.py` / `structure.py` 的哪些部分

| 部分 | 能否复用 | 说明 |
|---|---|---|
| `rcsb.SEARCH_URL`、`_attr` | 可以 | 查询拼装积木 |
| `rcsb.search_entry_ids` | 可以 | 已处理分页和 HTTP 204(无命中);超时 60 秒 |
| `rcsb.uniprot_xray_query` | **不能直接用** | 硬编码 X 射线 + 分辨率上限。需要新写"仅按登录号"的查询(`exptl.method` 和分辨率去掉) |
| `rcsb.cached_entry_ids` | 不建议 | 用 JSON 文件缓存,键是整个查询;没有过期;写到调用方给的路径 |
| `structure.fetch_pdb` | 可以,需改造 | 有缓存(文件存在且非空就跳过)、60 秒超时。但失败时抛原始 `requests` 异常,**调用方得自己区分**"404"和"断网" |
| `structure.read_structure` / `het_groups` / `pick_ligand` / `write_clean_receptor` | **不建议用于此功能** | 会清洗受体、去掉所有配体和水,还需再下载 CCD 模板(第二次联网)。Mol\* 自己能显示配体,没必要预处理 |

**选条目与链:** 推荐用 PDBe 的 `best_structures` 端点(我实测 Q96GD4 成功),它直接返回:

```
{ pdb_id, chain_id, experimental_method, resolution, unp_start, unp_end, coverage }
```

它的排序文档我没有核实,实现时核对 `[未验证]`。这个调用放在离线脚本里做,**不进运行时**。

### 4.4 建议的架构:离线预解析 + 运行时只拉文件

- **离线(与 G3 同一脚本):** 对 229 个靶点解析出 `best_pdb`(`pdb_id, chain, method, resolution, coverage`),写进 G3 的 JSON。无结构的写 `null`。
- **好处:**
  - "无实验结构"成为**确定性状态**,不需要联网就能在靶点选择器里显示图标。
  - 运行时只依赖一个第三方(RCSB 文件下载),不依赖 PDBe 或 search。
  - 失败态简化,见 4.6。
- **缺点:** 新沉积的结构不会自动出现,需要重跑脚本。可接受。

### 4.5 端点

```
GET /api/targets/{target_id}/structure
  target_id 必须在已知 229 个里(否则 404 target_unknown)。
  不接受任意 pdb_id,避免用户输入拼进 URL 或文件路径。
  内部若要用 pdb_id,校验正则 ^[0-9][A-Za-z0-9]{3}$。

成功 200:
  Content-Type: application/octet-stream (bcif) 或 chemical/x-cif
  Headers: X-Pdb-Id, X-Chain, X-Method, X-Resolution, X-Coverage, X-Cache: hit|miss

GET /api/targets/{target_id}/structure/info     ← 可选,元数据不下载文件
  → { "status": "none" | "cached" | "fetchable",
      "pdb_id", "chain", "method", "resolution", "coverage", "unp_range": [55, 344] }
```

- **格式建议用 bcif**(`https://models.rcsb.org/{ID}.bcif`)。我实测 4AF3 为 221.8 KB,Mol\* 原生支持。
- PDB 文本格式(现有 `fetch_pdb` 用的)对大结构有限制,且更大。
- 对比我在 `data/raw/` 里看到的 EGFR 原始 PDB:约 200 KB–3.3 MB,多数 400–500 KB。
- 现有 `/api/structures`、`/api/structures/{id}/receptor|ligand` 被这个端点取代,按"整体切换"原则删除。EGFR 的共晶体可以作为 `best_pdb` 之外的特例保留,需用户定。

### 4.6 三种失败态必须在 API 层可区分

| 状态 | 判定 | HTTP | `error.code` | `tone` |
|---|---|---|---|---|
| **加载中** | 不是 API 状态,是前端等待响应的状态;请求在途即为加载中 | —— | —— | —— |
| **无实验结构** | 离线表里 `best_pdb == null`(或 RCSB search 返回 204) | 404 | `structure_none` | `warn` |
| **网络不通** | `requests.ConnectionError` / `Timeout` / 5xx | 502 或 504 | `structure_upstream_down` / `structure_timeout` | `danger` |

- 第三种失败发生在"表里有结构、本地未缓存、下载失败"时。此时前端应能提示"曾经联网才能看",而不是"没有结构"。
- 第二种与第三种**必须用不同的 `code` 和不同的 HTTP 状态**,否则界面又会把它们混成一个空状态。
- 若本地已缓存,断网时仍返回 200(`X-Cache: hit`)。
- 超时要设上限(建议 ≤15 秒 `[未测]`),并返回 `structure_timeout`,别让前端永远转圈。

### 4.7 缓存

- **位置:** `data/cache/structures/{PDBID}.bcif`。需要在 `.gitignore` 加一行 `data/cache/`。
  - 不能放进 `receptors/`,该目录是**被提交的**,缓存会被误提交。
  - 不能放进 `models/` 或 `results/`。
  - `data/raw/` 虽已被忽略,但语义是"原始数据集",且已有 500+ MB 的对接用文件,不宜混放。
- **大小:**
  - 单个 bcif 约 220 KB(实测 1 个)。
  - 参考 EGFR 的 PDB 文本:约 400–500 KB,最大 3.3 MB。
  - 若 229 个全看过,按 PDB 文本 430 KB 估算约 100 MB 量级 `[估算]`。实际按需,一般远小于此。
- **并发:** 同一靶点的并发首次请求要加锁或写临时文件再原子重命名,避免写出半截文件。

**工作量**:离线脚本并入 G3 约 +0.5 天;运行时端点 + 缓存 + 错误区分 1–1.5 天;测试(断网、无结构、缓存命中)0.5 天。**合计约 2–2.5 天。**
**风险:**

- RCSB 可用性(录屏时断网)。缓解:演示前预热常用靶点缓存。
- 结构只是片段(见 4.2)。
- 若要覆盖那约 17% 无结构的靶点,可选 AlphaFold DB(我对 Q86V86 测过:有预测模型,带 `bcifUrl` 和 pLDDT)。
  - **这是预测结构,不是实验结构。** 与产品"区分计算值与预测值"的原则有张力,必须在界面强标。
  - **默认不做,由用户决定。**

**阻塞前端?**:**不阻塞界面搭建。** 前端可先用本地 EGFR 文件 + 假的三种状态走通 Mol\* 集成。真实联调依赖本项。

---

## G5. 小分子 3D 构象 ✅ 已实现

> **2026-11-30 核实：已经做了**，在 `service._conformer()`，`/api/molecule` 返回
> `molblock`（RDKit 生成的构象，SDF 块）。这是当初为「两个 3D 视图同时可见」
> 做的后端改动，当时单独向用户报备过。
>
> **它是生成的构象，不是对接位姿** —— 代码注释和界面都这么写。

### 原规格（存档）

**前端为什么需要**:Mol\* 里显示查询分子本身。现在没有端点。

**能力**:仓库已有 ETKDG 用法(`docking.py` 的 `prepare_ligand`:`AddHs` + `AllChem.ETKDGv3()` + `LIGAND_EMBED_SEED = 0`)。构象生成可直接复用这个种子。

**建议**

```
GET /api/molecule/conformer?smiles=<SMILES>
  200 → Content-Type: chemical/x-mdl-sdfile   (SDF,单构象,含氢)
        Headers: X-Embed: etkdgv3, X-Seed: 0, X-Optimized: mmff|none
  422 → error.code = "smiles_unparseable"
  422 → error.code = "conformer_failed"   (embed 返回非 0)
```

- 选 SDF 而非 MOL:与现有 `/api/structures/{id}/ligand` 同一 media type,Mol\* 两者都能读。
- 用固定种子,同一分子每次得到同一构象。
- 加氢后可选 MMFF 优化(RDKit 标准做法);不优化也可展示,但键长键角会粗糙。
- **耗时 `[未测]`**:凭 RDKit 经验,类药分子(约 30 个重原子)应在几十毫秒量级,大环或多片段会更慢甚至失败。实现时用 10 个样例测一次再写进文档。
- **必须诚实标注**(README"刻意省略"一节已明确不做实时对接):这是**生成的一个可能形状,不是结合姿势**。
  - 外行看到分子悬在蛋白旁边会以为它"对接上了"。界面必须写清楚。
  - 立体中心未指定时,ETKDG 会任选一个构型。
  - 对盐、多片段、金属配合物可能失败或只处理最大片段,需要定规则(建议:最大片段,并在响应头标注)。

**工作量**:0.5 天(含失败处理 + 10 个样例的耗时记录)。
**风险**:低。纯 RDKit,无网络。
**阻塞前端?**:不阻塞。前端可先用现有 EGFR 共晶体配体 SDF 当假数据。

**需要用户决定的产品问题(不是后端缺口,但影响这项值不值得做):**3D 里要不要把查询分子放进口袋?

| 选项 | 做法 | 代价 |
|---|---|---|
| a) 仅蛋白 | 只显示 G4 的结构 | 最诚实,最省事 |
| b) 蛋白 + 晶体配体 | Mol\* 直接显示 PDB 条目里自带的配体 | 无需后端改造;配体是"实验里真实结合的那个",不是查询分子 |
| c) 查询分子单独并排 | G5 的构象 | 本项 |
| d) 实时对接 | 把查询分子放进口袋 | 每个分子数十秒(README 原话),不在本次范围 |

---

## G6. 批量进度 ✅ 已实现

> **2026-11-30 已实现并测试。** `_run_job` 把批次按 **每块 100 个**切开逐块调用，
> 每块完成后更新 job 的 `n_done`，前端据此显示真实进度条
> （第一块完成前仍是不确定条）。
>
> **切块当场重新引入了 G8-a 的 bug，被测试挡住了。** `service.screen` 的
> `input_index` 是**相对它收到的那一段**从 0 编号的，所以合并后会出现重复下标，
> 结果被挂到错误的分子上 —— 和"丢空行"是同一种破坏，只是方向相反。
> `_merge()` 因此按整批重新编号，并**断言**合并后的下标恰好是 `range(n)`；
> 聚合量（`n_scored`/`n_in_domain`）也从合并后的行重算，不是把各块的数加起来。
>
> 测试：`test_indices_are_unique_across_chunk_boundaries`（200 个分子，跨两块）。

### 原规格（存档）

**前端为什么需要**:几百个分子时要进度条。现在 job 只有 `running|done|error`,且 `seconds` 只在结束时才有。

**现状(读 `main.py`)**:`_run_job` 对整批一次性调用 `service.screen(...)`,中间没有任何可汇报的点。

**建议改动位置**

- **`main.py` 的 `_run_job`:** 把 `smiles` 切成块(如每块 100 个),逐块调用,每块完成后更新 job。
- **`service.screen` 要加一个起始偏移参数,** 否则每块的 `input_index` 都从 0 开始。
- 汇总字段(`n_scored`、`n_in_domain`)在最后合并。每行互相独立,所以分块不改变结果。**需要一个测试:分块结果与整批结果逐行相等。**

```
GET /api/screen/{job_id}  (running)
→ { job_id, status:"running", n_input, n_done, elapsed, stage:"scoring"|"finalizing" }
  done → { ..., status:"done", n_done:n_input, seconds, result }
```

- 块大小影响锁:`service.screen` 在 `bundle._lock` 内跑预测。分块后锁在块间释放,可以与 `/api/molecule` 交替,反而更好。
- 不要把增量结果提前返回(行序约束),完成前 `result` 不出现。

**工作量**:0.5–1 天(含"分块 = 整批"的等价测试)。
**风险:**

- 中等偏低。
- 分块会略增总耗时 `[未测]`。
- job 字典永不淘汰,每个 job 都留着全量结果,长时间使用会涨内存。本地使用问题不大,建议顺手加上限,如保留最近 20 个。

**阻塞前端?**:不阻塞。前端可先做不确定进度(循环动画),有 `n_done` 后切换成百分比。

---

## G7. 证据数字的读取 ⚖️ 选了方案 B，并补上它缺的那道闸

> **2026-11-30 裁定：不加 `/api/evidence` 端点（方案 A），用构建期常量（方案 B），
> 但把方案 B 的已知弱点堵上。**
>
> 规格自己列的取舍是：A 单一来源不漂移，B 两份拷贝要手动同步。选 B 的理由是
> 这些数字**一年也不会变一次**，为它加一条运行时端点是拿常驻复杂度换一个
> 本来就静态的值；而且界面没有后端也应该能把轴画对。
>
> **但"手动同步"正是这个项目反复栽跟头的地方**，所以不能只靠自觉：
> `src/15_data_audit.py` 新增一项检查，从 `splits/kiba_cold_drug_seed0.csv`
> **重算**中位数、四分位、±0.6 覆盖率，再逐一比对**两份手写拷贝**
> （`app/backend/service.py` 的 `affinity_unit` 句子、
> `app/frontend/src/lib/scale.ts` 的 `SCALE`）。对不上就判失败。
>
> **首次运行的实测（之前没有任何东西在查）：**
> test 折 n=12,126，中位 **11.5000**，四分位 **11.2000–11.9000**，
> ±0.6 内 **73.6%** —— 两份拷贝都对。
> 也就是说它们**一直是对的，但一直没人验证过**；现在验证了。

### 原规格（存档）

**前端为什么需要**:展示 PRODUCT.md "Evidence on Hand" 的那些已测量数字。**KIBA 轴必须按测量分布锚定**,这要数值,不是现在的一段英文散文(`affinity_unit` 字符串)。

### 7.1 两种方案

| | A. 只读端点 `GET /api/evidence` | B. 构建时烘进前端 |
|---|---|---|
| 单一来源 | **是**,直接读 `results/*.json`,不会漂移 | 否,两份拷贝,`results/` 重跑后要手动同步 |
| 可追溯 | **可以**把产物路径一起返回,悬浮时显示"来源 `results/abstention.json`" | 可以,但需要构建脚本带路径 |
| 后端挂了时 | 证据页不可用 | **仍可用**,这个页面本来就不需要模型 |
| 首次 15 秒 | 不受影响,该端点不依赖 bundle | 不受影响 |
| 工作量 | 约 1 天 | 约 0.5 天 + 每次改数字要重构建 |
| 风险 | 提取规则要对每个文件写一次 | 数字漂移,违反"不得编造" |

**推荐 A,且是白名单提取,不是原样转发。**

- 理由:产品最看重"数字都有出处"。
- 可选加强:前端缓存最近一次成功响应,后端挂时仍能展示上次的数字。

### 7.2 为什么不能原样转发 `results/*.json`

`results/tox_reliability.json` 里有 `NaN`(例如 `"tox21_measured_label": NaN`)。

- Python `json.load` 可以读。
- 但 `NaN` 不是合法 JSON:浏览器 `JSON.parse` 会失败,FastAPI 在默认设置下序列化也会报错(500)。

所以必须白名单挑字段,且挑出来的数值要是有限数。

### 7.3 建议形状

```
GET /api/evidence
→ { "items": [
     { "id": "abstention",
       "source": "results/abstention.json",
       "values": { "distance_from_half": 0.2079, "forest_agreement": 0.2024,
                   "random": 0.3983, "tanimoto_to_train": 0.4904 },   // pr_auc_at_50pct_coverage
       "split": "scaffold" },
     { "id": "kiba_distribution", "source": "results/binding_dataset_stats.json",
       "values": { "min": 0.0, "p25": 11.2000, "median": ..., "p75": 11.9499, "max": 17.2002 } },
     ... ] }
```

- 我读过的产物与可对上的数字:

| 产物 | 我读到的值 | 与 PRODUCT.md 对得上? |
|---|---|---|
| `results/abstention.json` | `pr_auc_at_50pct_coverage`:distance_from_half 0.20789、forest_agreement 0.20245、random 0.39830、tanimoto_to_train 0.49041 | 对得上 |
| `models/registry.json` | `pearson_r` 0.84870(服务路径),`five_seed_mean_pearson` 0.85096 | 对得上 |
| `results/tox_reliability.json` | `per_fit_mean_ece` **random** 0.06529,`per_fit_mean_ece_isotonic` **random** 0.02524 | 对得上 0.0653→0.0252,**但是随机划分**。scaffold 划分是 0.0722→0.0253。界面必须标明是哪个划分 |

- **其余证据(骨架惩罚 0.0713 及 CI、对接 52.8%、70 项检查、multitask_fix)我没有读它们的 JSON 结构,** 白名单的键路径要在实现时逐个确认。

### 7.4 ✅ 已解决:KIBA 中位数「冲突」

调研时报为冲突,**已由 main 重算核实:两个数字都对,只是总体不同**。

| 总体 | n | 中位数 | p25 | p75 | ±0.6 内占比 |
|---|---|---|---|---|---|
| **冷药物 test 折 `kiba_cold_drug_seed0`** ← **轴取这一行** | 12,126 | **11.5000** | 11.2000 | **11.9000** | **73.6%** |
| 随机 test 折 `kiba_random_seed0` | 11,720 | 11.5000 | 11.2000 | 11.9539 | 74.7% |
| 全部配对 | 117,193 | 11.5559 | 11.2000 | 11.9500 | 74.4% |

- `results/binding_dataset_stats.json` 存的是**全量**,所以是 11.5559。三者不矛盾,只是总体不同。
- **结论(2026-11-28 再次修订):轴改用冷药物 test 折。**
  §G-M 把服役模型换成了在该折上训练与评测的 ExtraTrees,
  而轴的参照必须与报告的准确率同源 —— 这正是本节最初要解决的问题,
  只是「同源」的对象随模型一起变了。
  原先的结论(继续用随机 test 折)在换模型之前是对的,现在不是。
- **不要**改成从 `binding_dataset_stats.json` 读 —— 那是全量总体,与任何一个模型都不同源。
- 已同步更新:`PRODUCT.md`、`DISCUSSION.md` §5、`models/README.md`、
  `docs/frontend/mockup/directions/`(含 5 个方向的图注)。
  原型壳加了一道运行时守卫:图注里的四分位文字与实际画的色带不符时,直接在界面上报错。
- **仍未改、且现在是对的**:`app/frontend/src/ScatterPlot.tsx:33-38`。
  那是现役前端,服役的仍是随机划分的 MLP,所以它引用随机 test 折正确。
  **等新模型导出、前端重做时一并改。**
- `src/38_export_models.py:253` 与 `app/backend/service.py:246` 的文案写的是「11.50 median」,
  数值对两折都成立(中位数都是 11.5000)但未点明总体 ——
  **是否补上折名请你决定**(纯文案,不影响计算)。

**工作量**:0(本项已解决)。证据端点本身(G7 主体)仍是 1 天。
**风险**:低。依赖 `results/` 存在(已提交)。某文件缺失时该项返回 `null`,不应让整个端点失败。
**阻塞前端?**:不阻塞,KIBA 轴的数值已确定。

---

## G8. 现有端点中不适合新设计的形状 ✅ a 已修，b 已查

> **2026-11-30。**
>
> **a) 空行丢行、索引错位 —— 已修，而且根因和规格里写的不一样。**
> 规格把它当成"`main.py` 过滤掉了空行"。真正的根因在更下面一层：
> **RDKit 把 `""` 和纯空白解析成一个合法的、0 个原子的分子**（不是 `None`），
> 所以它通过了所有调用方的 `MolFromSmiles(s) is not None` 检查，
> 一路走到图转换里，在空特征数组上抛 `IndexError` —— **整批请求 500**，
> 只因为有一行是空的。
> 现在 `model_io._has_atoms()` 按"有没有原子"判，三处调用点统一换掉；
> `main.py` 不再丢空行，空行作为"打不了分的一行"原位返回，
> `input_index` 因此就是调用方自己的下标。
> 测试：`test_blank_rows_keep_their_position`。
>
> **b) 解析失败的行被画成"域外"而不是"错误" —— 查过，不成立。**
> 前端 `trust.ts` 的 `markOf()` 先判 `failed` 再判域内外，
> 解析失败的行拿到的是 `err`（danger），不是 `out`（warn）。
> 规格这条是对着更早的一版写的。

### 原规格（存档）

### a) 空行被丢掉,索引错位 ★ 高优先

- `main.py:POST /api/screen` 里 `cleaned = [s.strip() for s in request.smiles if s and s.strip()]`。
- 若前端发送的数组中有空行,返回的 `input_index` 是**清洗后**的下标。前端按原下标对号入座就会**把结果对到错误的分子上**,违反"绝不丢行"。
- 现状下前端可以自己先过滤空行规避,但这属于"靠调用方小心"。
- **建议:** 空行保留为一行,`error.code="empty"`(`tone: danger`)。如不改,至少在契约里写明索引是清洗后的。
- 工作量 0.25 天。**不阻塞,但要在前端 CSV 解析里明确处理。**

### b) 解析失败被当成"域外" ★ 高优先

- `applicability.assess` 对无法解析的分子返回 `{in_domain: false, advice: "unparseable molecule; no prediction"}`。
- 前端若只看 `in_domain`,解析失败(应是 `danger`)会被画成域外(`warn`),**违反两种语义色互不挪用**。
- 当前能区分的方式是:行级 `error != null` 或 `nn_tanimoto == null`。
- **建议:** 每行加一个互斥的 `verdict`:`"in_domain" | "out_of_domain" | "error"`,前端只信它。

### c) 两个域判断,没有合成一个

- 每行有 `applicability_toxicity` 与(选了靶点时)`applicability_affinity`,分别对着不同的参考集(Tox21 训练折 4915 个、KIBA 的 2030 个)。
- 汇总的 `n_in_domain` **只数毒性这一轴**。选了靶点后,一个分子毒性在域内、亲和力在域外,汇总仍算它"域内"。
- 这会让 PRODUCT 原则 1("不可信的预测必须看起来不可信")失守。
- **产品决策**(不是纯技术问题):排序用哪个。建议:选了靶点时 `trusted = 两者都在域内`,并分别给出 `n_in_domain_toxicity` / `n_in_domain_affinity`。
- 工作量 0.25 天。**用户需拍板规则。**

### d) 阈值滑块不应调后端

- `domain_threshold` 在提交时就固化进 `in_domain` 和 `n_in_domain`。
- 每行已携带 `nn_tanimoto`,所以**前端本地用 `nn_tanimoto >= t` 重算即可,无需重新提交。**
- 这是前端实现约束,不需要后端改动。契约里应写明 `nn_tanimoto` 是权威值,`in_domain` 只是提交时的快照。

### e) 后端返回的英文长句不适合"换语言"

- 这些字段是写死的英文散文:`advice`、`affinity_unit`、`calibration.note`、`attribution.method`、`nearest_training_neighbour.note`、行级 `error`。
- 目标是"少文字 + 一键换语言"。**建议前端不展示这些字符串,只用结构化字段(`verdict`、`code`)和自己的文案表。** 后端可以保留它们作为 API 文档用途。
- 无后端工作量,但要写进前端规范。

### f) 2D 分子图的颜色与令牌库冲突

- `service._svg` 用 RDKit 默认调色板,固定 380×280,默认白底。
- RDKit 的默认元素色里 O 是红色,**与保留色 `danger` 撞色**;白底也无法随主题换色;`attribution` 要对齐原子,只能在 SVG 上叠加。
- **建议:** 把绘图改成透明背景 + 黑白调色板,并在 `/api/molecule` 响应里加每个原子的像素坐标(RDKit 的 `drawer.GetDrawCoords(i)`),让前端用令牌色叠加归因光晕。

```
{ ..., "svg": "<svg…>", "viewbox": [380, 280],
  "atoms": [ { "idx": 0, "x": 120.5, "y": 98.2 }, ... ] }
```

- 同一批更新:删除或合并 `/api/molecule/svg`(它重复调用 `molecule_detail`,会再算一遍归因)。
- 工作量 0.5 天。**不阻塞**:前端可先内联一个手写 SVG 样例。

### g) `/api/molecule` 每次都重算归因

- 单原子遮蔽法,耗时 `[未测]`,且持全局锁。
- 若新界面在悬停时就调用,批量表格里快速滑动会堆请求。建议前端只在选中某行时调用,且做防抖。
- 可选:后端加一个小 LRU 缓存。

### h) 其他小项

- `/api/targets` 的 `dim` 删除(见 G3)。
- `POST /api/screen` 在返回 202 **之前**同步调 `get_bundle()`(见 G2)。
- CORS 只允许 `localhost:18732` / `127.0.0.1:18732` 和 GET/POST。前端端口改了需要同步。
- 路径参数校验:新增的所有端点都要验证 `target_id` 属于 229 集合,不拼接用户输入到 URL 或路径。

---

## G9. 可选项(不做也能上线,由用户拍板)

> **2026-11-30 逐条裁定（用户："1,2,3 都做了"，这三条是明确标为"可选、由用户拍板"的，
> 不在那三项之内；下面记明为何不做，而不是悄悄留着）：**
>
> 1. **展示"最近的训练分子" —— 不做，理由是政策不是工作量。**
>    它要把 4,915 个 Tox21 SMILES 提交进仓库，而 `.gitignore` 的既定政策是
>    **不提交可再分发的数据集**（`data/` 下只有两个索引文件进得去，
>    `src/15_data_audit.py` 有白名单断言守着）。为一个"更直观"的展示破这条政策，
>    代价和收益不成比例。
> 2. **AlphaFold 兜底 —— 不做。** 它属于 G4（按需拉结构），而 G4 本身没有实现：
>    当前 3D 视图用的是已提交的共晶结构，不走运行时抓取，所以没有要兜底的失败态。
> 3. **每靶点训练对数 —— 已经有了，形式不同。** 目录里每个靶点带的 `measured`
>    就是"这个靶点能抽多少条"，由 `src/46` 从抽样池直接取（见 §G0）。

### 原备注（存档）

1. **展示"最近的训练分子"。**
   - `/api/molecule` 返回了 `reference_index`,但参考集只存指纹,**结构无法还原**。
   - 对外行,"它长得像哪个我们训练过的分子"最直观,但需要把 4915 个 Tox21 SMILES 提交进仓库。`.gitignore` 的政策是不提交再分发的数据集,这是个**政策决定**。
   - 工作量 0.5 天,风险:数据集许可。
2. **AlphaFold 兜底**(见 G4 风险)。
3. **每靶点训练对数**(见 G3 可选)。

---

## 附:不是后端缺口的两项

- **favicon、404 / HTTP 错误页模板**是前端静态资源和路由,不需要后端。
- 目前前端由 Vite 提供,未知路径返回 `index.html`(状态码 200),**不会有真正的 HTTP 404**。如果需要真实状态码,得让 FastAPI 托管构建产物。PRODUCT.md 说"没有部署",**建议不做。**

---

## 优先级总表

| # | 项目 | 工作量 | 外部依赖 / 风险 | 阻塞前端? | 优先级 |
|---|---|---|---|---|---|
| **G0** | **抽样端点「给我一批分子」** | **1–1.5 天** | 需 `kiba.tab` + splits;建议预计算成提交产物 | **是,无它则前端无输入** | **P0 最高** |
| G1 | 统一错误格式 | 0.5 天 | 低 | **部分**(422 数组会弄坏解析;可先按状态码兜底) | **P0** |
| G2 | 启动预热 + 非阻塞健康 | 0.5 天 | 低;并发加载竞态待复现 | 否 | **P0** |
| G8-a | 空行保留,索引对齐 | 0.25 天 | 低 | 否(前端可先自己滤空行) | **P0** |
| G8-b | 行级互斥 `verdict` | 0.25 天 | 低 | 否 | **P0** |
| G8-c | 毒性/亲和力合成域判断 | 0.25 天 | **需用户定规则** | 否 | **P0** |
| G3 | 靶点元数据 + 结构可用性(离线生成) | 0.5–1 天 | UniProt(仅生成时);需 `kiba.tab` | 否(先用登录号兜底) | **P1** |
| G4 | 按需拉结构 + 缓存 + 三态 | 2–2.5 天 | RCSB 可用性;磁盘 ~≤100 MB `[估]`;`.gitignore` 加一行 | 联调阻塞,界面不阻塞 | **P1** |
| G7 | 证据只读端点(白名单) | 1 天 | `NaN` 陷阱 | 否(KIBA 中位数已确认,见 G7.4) | **P1** |
| G6 | 批量进度 | 0.5–1 天 | 低;需"分块=整批"测试 | 否 | **P2** |
| G5 | 3D 构象端点 | 0.5 天 | 无网络;耗时 `[未测]`;**界面必须标"非结合姿势"** | 否 | **P2** |
| G8-f | 2D 图透明底 + 黑白 + 原子坐标 | 0.5 天 | 低 | 否 | **P2** |
| G8-g | `/api/molecule` 缓存/防抖 | 0.25 天 | 低 | 否 | P3 |
| G9-1 | 展示最近训练分子 | 0.5 天 | **数据许可** | 否 | P3(需决策) |
| G9-2 | AlphaFold 兜底 | 1 天 | 预测结构与产品原则有张力 | 否 | P3(默认不做) |

**合计:P0 约 2.75–3.25 天(含 G0),P1 约 3.5–4.5 天,P2 约 1.5–2 天。**

## 需要用户拍板的决定

1. **G0 的抽样池是现读 `kiba.tab`,还是预计算成一个提交的 JSON?**
   后者让全新克隆也能跑,但新增一个几 MB 的提交产物。**建议后者。**
2. **G0 的 3 个对照分子用哪几个?** 必须固定并提交才可复现。
   建议沿用现有演示批里已验证为域外的那两个(乙醇 nn=0.357、某二肽 nn=0.390)再加 1 个。
3. 选了靶点时,"可信"是"毒性域内"还是"两个域都在内"?(G8-c)
4. 3D 视图要做到哪一档:仅蛋白 / 蛋白 + 晶体配体 / 加查询分子单独并排?(G5)
5. 无实验结构的靶点是否用 AlphaFold 兜底?默认不做。(G4 / G9-2)
6. 证据采用端点方案(推荐)还是构建时烘焙?(G7)
7. `src/38_export_models.py:253` 与 `app/backend/service.py:246` 的 KIBA 文案
   是否补上「held-out test split」字样?纯文案,不影响计算。(G7.4)

---

## 验证记录(我实际做的事)

- 读过的文件:`PRODUCT.md`、`app/backend/main.py`、`service.py`、`app/README.md`、`tox21lib/{model_io,applicability,rcsb,structure,docking(部分),datasets(部分)}.py`、`src/19_esm_embed.py`、`models/registry.json`、`results/{abstention,tox_reliability(前 300 行),binding_dataset_stats,esm2_embedding_stats}.json`、`results/tox_calibration.csv`、`app/frontend/src/api.ts`、`receptors/` 与 `data/raw/` 的目录清单。
- 发过的网络请求:
  - UniProt `stream`:5 个登录号 + 70 个登录号。
  - PDBe `best_structures`:Q96GD4。
  - RCSB search(GET):Q96GD4 → 4AF3。
  - AlphaFold API:Q86V86。
  - `models.rcsb.org/4AF3.bcif`:221.8 KB。
  - RCSB `data/rest/v1/core/uniprot/…` 返回 404,**不要用**。
- **没做的事:** 没下载任何结构到本地;没跑任何测试或训练;没读 `frozen_baseline.json`、`docking_scaleup.json`、`multitask_fix.json`、`data_audit.json`、`tox_reliability.json` 的后半段。这些证据项的键路径要在实现 G7 时确认。
- `[未测]` 项:ETKDG 耗时、归因耗时、首次并发加载竞态、PDBe 排序规则、分块对总耗时的影响、bcif 的全量缓存大小。