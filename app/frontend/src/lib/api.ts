/**
 * 打分服务的类型化客户端。
 *
 * `applicability` 在每一行上都是必填，不是可选。项目的弃答研究测出来：模型
 * 在训练分布之外会自信地答错，而且它自己的置信度检测不到这一点。所以一个
 * 可以"忘记渲染"这个字段的接口，迟早会把一个自信的错答案当成普通答案端出来。
 *
 * 这一版相对初版加了四件上线才需要的事：
 *   1. 每个请求都带超时与 AbortSignal —— 没有超时的 fetch 会一直挂着，
 *      界面就一直转圈，用户以为卡死。
 *   2. 只对幂等的 GET 做退避重试。POST /api/screen 不重试：它会起一个新
 *      任务，网络抖一下就重试会凭空多算一批。
 *   3. 响应体先校验再交给界面。后端是自己人，但"自己人"不是安全边界 ——
 *      反代配错、缓存串台、或者有人把 VITE_API_BASE 指到别处，都会让这里
 *      收到任意 JSON；界面随后会把它当数字去 toFixed()，直接崩。
 *   4. 基址只允许 http/https，防止把 `javascript:` 之类塞进 URL。
 */

import { codeText } from "./errorText.ts";
import { API } from "../i18n/api.ts";
import { currentLang } from "./storage.ts";

/** 后端地址。构建期注入，运行期不可改。 */
const BASE = resolveBase(import.meta.env?.VITE_API_BASE);

/**
 * 校验基址。
 *
 * VITE_API_BASE 是构建期的字符串，但它会被拼进每一个 fetch 的 URL 里，
 * 并且会原样显示在"连不上服务"那一页上。只放行 http/https：一个
 * `javascript:` 基址在 fetch 里不会执行，但它会以文本形式到达用户眼前，
 * 而且 structureUrl() 的返回值将来一旦被放进某个元素的 src/href，就会执行。
 * 在边界上收窄一次，比在每个使用点各判一次可靠。
 */
function resolveBase(raw: string | undefined): string {
  const fallback = "http://127.0.0.1:18731";
  if (!raw) return fallback;
  try {
    const u = new URL(raw, window.location.href);
    if (u.protocol !== "http:" && u.protocol !== "https:") return fallback;
    return u.origin + u.pathname.replace(/\/$/, "");
  } catch {
    return fallback;
  }
}

export const apiBase = BASE;

/* ------------------------------------------------------------- 类型 */

export interface Applicability {
  nn_tanimoto: number | null;
  nn_index: number | null;
  in_domain: boolean;
  advice: string;
}

export interface Descriptors {
  mol_weight: number | null;
  clogp: number | null;
  tpsa: number | null;
  ring_count: number | null;
  aromatic_ring_count: number | null;
  rotatable_bonds: number | null;
  fraction_csp3: number | null;
  qed: number | null;
  heavy_atoms: number | null;
}

export interface ScreenRow {
  input_index: number;
  smiles: string;
  error: string | null;
  toxicity_raw: Record<string, number | null>;
  toxicity_calibrated: Record<string, number | null>;
  toxicity_risk_max: number | null;
  affinity_kiba_score: number | null;
  applicability_toxicity: Applicability;
  applicability_affinity: Applicability | null;
  descriptors: Descriptors;
}

export interface ScreenResult {
  n_input: number;
  n_scored: number;
  n_in_domain: number;
  target_id: string | null;
  domain_threshold: number;
  affinity_unit: string | null;
  toxicity_primary: "calibrated" | "raw";
  endpoints: string[];
  rows: ScreenRow[];
}

export interface Job {
  job_id: string;
  status: "running" | "done" | "error";
  n_input: number;
  /** 已经打完分的行数；后端按块更新，所以跑到一半也有数。 */
  n_done?: number;
  seconds?: number;
  error?: string;
  result?: ScreenResult;
}

export interface TargetInfo {
  target_id: string;
  dim: number;
}

export interface ModelEntry {
  name: string;
  file: string;
  task: string;
  description: string;
  sha256: string;
  bytes: number;
  loaded: boolean;
  /** 评测所在的折。注册表里有的条目记在顶层，有的记在 metrics 里，有的没有。 */
  split: string | null;
  metrics: Record<string, unknown>;
}

export interface ModelsResponse {
  format_version: number;
  models: ModelEntry[];
  protein_embeddings: Record<string, unknown>;
  applicability_reference: Record<string, unknown> | null;
  calibration: {
    available: boolean;
    method: string;
    n_endpoints_calibrated: number;
    note: string;
    /** shipped=随仓库的验证折曲线；fitted=本机现场拟合；absent=没有校准。 */
    source: "shipped" | "fitted" | "absent";
  };
}

export interface MoleculeDetail {
  smiles: string;
  n_atoms: number;
  svg: string;
  /**
   * 带三维坐标的 MOL/SDF 文本：RDKit 自己摆出来的构象，**不是**对接结果。
   * 算不出来时为 null，单体页会如实说"没有立体形状"。
   */
  molblock: string | null;
  structural_alerts: Record<string, number[]>;
  attribution:
    | {
        endpoints: string[];
        /**
         * 被标在 2D 图上的原子序号（RDKit 的原子序号，从 0 数），按归因值降序，
         * 最多 5 个。**只含"遮住它会让某个终点的概率下降"的原子**，所以可以是
         * 空数组 —— 那是"没有可标的原子"，不是"没算"。
         */
        highlighted_atoms: number[];
        per_atom: number[][];
        max_per_atom: number[];
        method: string;
      }
    | { error: string };
  nearest_training_neighbour: {
    tanimoto: number | null;
    reference_index: number;
    reference_split: string;
    reference_size: number;
    /** 按详情页收到的门限判的，不是后端默认的 0.4。 */
    in_domain: boolean;
    threshold: number | null;
    advice: string;
    note: string;
  };
}

/** `/api/generated-candidates`：冻结的一批生成分子，以及它是怎么一路筛下来的。 */
export interface GeneratedCandidates {
  /** 进入筛选的分子，就是会被填进输入框的那些。 */
  smiles: string[];
  sampled: number;
  valid: number;
  unique: number;
  /** 后端自己写的局限说明；没有就是空串。 */
  limitations: string;
  /** 去掉与训练集重复之后剩下的条数（来自 summary）；后端没给就是 null。 */
  novel: number | null;
}

/**
 * 一条预测的结合姿态。
 *
 * 它是**模型预测**，不是实验结构：`confidence` 是 DiffDock 自己的打分，
 * `rmsd_angstrom` 是对着参考共晶量的（只有归档位姿才有）。
 */
export interface PredictedPose {
  pdb_id: string;
  method: string;
  rank: number;
  confidence: number | null;
  rmsd_angstrom: number | null;
  posebusters_valid: boolean;
  posebusters_checks_passed: number;
  posebusters_checks_total: number;
  search: string;
  /**
   * `archive` 是随仓库归档的共晶复合物（有晶体 RMSD）；`job` 是用户这次在线发起的；
   * `prebuilt` 是演示前离线预先对接好的（同一个容器、同一个受体，没有晶体可比）。
   */
  source: "archive" | "job" | "prebuilt";
  /** 相对路径，经 `fetchPoseAsset` 取文本。 */
  receptor: string;
  ligand: string;
}

export interface PoseAvailability {
  enabled: boolean;
  backend: string;
  note: string;
  typical_seconds: number | null;
}

export interface PoseJob {
  job_id: string;
  status: "running" | "done" | "failed";
  pose: PredictedPose | null;
  error: string | null;
}

export interface HealthResponse {
  ok: boolean;
  /** `loading` / `ready` / `failed`；`loading` 不是失败，是还没好。 */
  state?: string;
  ready?: boolean;
  /** 统一错误对象；`null` 表示没出错。旧后端会回字符串。 */
  error?: { code?: string; message?: string; fix?: string } | string | null;
  calibration?: string;
  /** 注册表里一共几个模型，含没装入的。 */
  models?: number;
  /** 真正在内存里、能打分的几个。页脚显示的是这个。 */
  models_loaded?: number;
  targets?: number;
  endpoints?: number;
  [k: string]: unknown;
}

/** 把 health 的错误压成一句能显示的话；不给 `[object Object]`。 */
export function healthProblem(health: HealthResponse): string {
  const e = health.error;
  if (typeof e === "string" && e) return e;
  if (e && typeof e === "object") {
    const message = typeof e.message === "string" ? e.message : "";
    const fix = typeof e.fix === "string" ? e.fix : "";
    if (message) return fix ? API[currentLang()].withFix(message, fix) : message;
  }
  if (health.state === "failed") return API[currentLang()].modelsFailed;
  return API[currentLang()].notReady;
}

/* ------------------------------------------------------------- 错误 */

/** 界面要按类别决定怎么说话，所以错误带上类别而不是只有一句话。 */
export type FailKind = "offline" | "timeout" | "aborted" | "server" | "bad-data";

export class ApiError extends Error {
  readonly kind: FailKind;
  readonly status: number | null;
  /** 后端原文（英文）。界面显示中文 `message`，原文放 title 供排查。 */
  readonly raw: string | null;
  /** 后端错误码与修复命令；`advice` 按当前语言翻。 */
  readonly code: string | null;
  readonly fix: string | null;

  constructor(
    kind: FailKind,
    message: string,
    status: number | null = null,
    raw: string | null = null,
    code: string | null = null,
    fix: string | null = null,
  ) {
    super(message);
    this.raw = raw;
    this.code = code;
    this.fix = fix;
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
  }

  /** 给用户看的一句话。不道歉，直接说发生了什么、怎么办。 */
  get advice(): string {
    const lang = currentLang();
    const t = API[lang];
    switch (this.kind) {
      case "offline":
        return t.offline;
      case "timeout":
        return t.timeout;
      case "aborted":
        return t.aborted;
      case "bad-data":
        return t.badData;
      case "server": {
        const text = (this.code && codeText(this.code, lang)) || this.message;
        return this.fix ? `${text}\n${t.fixLine(this.fix)}` : text;
      }
    }
  }
}

/* ------------------------------------------------------------- 取数 */

const DEFAULT_TIMEOUT = 15_000;

interface GetOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  /** 重试次数。只有幂等请求才该给。 */
  retries?: number;
}

/** 可取消的等待。轮询间隔用；取消时立刻抛，不会白等满一拍。 */
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  if (signal?.aborted) {
    reject(new ApiError("aborted", "Cancelled"));
    return promise;
  }
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener(
    "abort",
    () => {
      clearTimeout(timer);
      reject(new ApiError("aborted", "Cancelled"));
    },
    { once: true },
  );
  return promise;
}

/** 把 fetch 的各种抛错归一成 ApiError。 */
async function request(
  path: string,
  init: RequestInit,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Response> {
  // 两个信号合一：调用方的取消，和我们自己的超时。
  const timer = new AbortController();
  const timeout = setTimeout(() => timer.abort(), timeoutMs);
  const onAbort = () => timer.abort();
  signal?.addEventListener("abort", onAbort, { once: true });

  try {
    const response = await fetch(`${BASE}${path}`, {
      ...init,
      signal: timer.signal,
      // 不带凭据。这个 API 没有会话，带上 cookie 只会扩大 CORS 面。
      credentials: "omit",
      // 不要中间缓存。打分结果必须和当前模型一致。
      cache: "no-store",
      headers: { Accept: "application/json", ...init.headers },
    });
    if (!response.ok) {
      const detail = await readDetail(response);
      throw new ApiError("server", detail.text, response.status, detail.raw, detail.code, detail.fix);
    }
    return response;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (signal?.aborted) throw new ApiError("aborted", "Cancelled");
    // fetch 对超时和断网都抛 AbortError/TypeError，靠我们自己的计时器区分。
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiError("timeout", `${path} did not respond within ${timeoutMs} ms`);
    }
    throw new ApiError("offline", `Cannot reach ${BASE}`);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", onAbort);
  }
}

/**
 * 从错误响应里取后端自己写的那句话；取不到就退回状态码。
 *
 * 两种形状都认：新的 `{error:{code,message,tone,fix}}`，以及旧的
 * `{detail:"..."}`。后者保留是因为任何没经过我们的异常处理器的中间层
 * （代理、uvicorn 自己）仍然可能那样回。
 */
async function readDetail(
  response: Response,
): Promise<{ text: string; raw: string | null; code: string | null; fix: string | null }> {
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null) {
      if ("error" in body) {
        const e = (body as { error: unknown }).error;
        if (typeof e === "object" && e !== null && "message" in e) {
          const message = (e as { message: unknown }).message;
          const fix = (e as { fix?: unknown }).fix;
          const code = (e as { code?: unknown }).code;
          if (typeof message === "string" && message) {
            // 原文英文留在 text；界面显示时由 ApiError.advice 按错误码翻译
            return {
              text: message,
              raw: message,
              code: typeof code === "string" ? code : null,
              fix: typeof fix === "string" && fix ? fix : null,
            };
          }
        }
      }
      // `in` 收窄，不是断言：错误体来自网络，断言一个形状只会把"没有 detail"
      // 变成读到 undefined 再拼进字符串，用户看到 "undefined"。
      if ("detail" in body && typeof body.detail === "string") {
        return { text: body.detail, raw: null, code: null, fix: null };
      }
    }
  } catch {
    /* 不是 JSON，往下走 */
  }
  return { text: `Request failed: HTTP ${response.status}`, raw: null, code: null, fix: null };
}

async function get<T>(
  path: string,
  check: (v: unknown) => T,
  options: GetOptions = {},
): Promise<T> {
  const { signal, timeoutMs = DEFAULT_TIMEOUT, retries = 0 } = options;
  let lastError: ApiError | null = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await request(path, { method: "GET" }, timeoutMs, signal);
      return check(await response.json());
    } catch (err) {
      const error =
        err instanceof ApiError
          ? err
          : new ApiError("bad-data", String((err as Error)?.message ?? err));
      // 取消不重试；4xx 也不重试 —— 请求本身就不对，再发一次还是不对。
      if (error.kind === "aborted") throw error;
      if (error.status !== null && error.status < 500) throw error;
      lastError = error;
      if (attempt < retries) {
        await delay(250 * 2 ** attempt, signal);
      }
    }
  }
  throw lastError ?? new ApiError("offline", "Request failed");
}

/* ------------------------------------------- 响应校验（最小必要） */

function obj(v: unknown, what: string): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) {
    throw new ApiError("bad-data", `${what}: not an object`);
  }
  return v as Record<string, unknown>;
}

function arr(v: unknown, what: string): unknown[] {
  if (!Array.isArray(v)) throw new ApiError("bad-data", `${what}: not an array`);
  return v;
}

/** 数字或 null。NaN 当成 null：NaN 会让每个 toFixed() 吐出 "NaN"。 */
function numOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

/** 必须是布尔。不给默认值：把"缺字段"悄悄读成 true/false 就是编造一个判定。 */
function bool(v: unknown, what: string): boolean {
  if (typeof v !== "boolean") throw new ApiError("bad-data", `${what}: not a boolean`);
  return v;
}

function checkHealth(v: unknown): HealthResponse {
  const o = obj(v, "/api/health");
  return { ...o, ok: o.ok === true } as HealthResponse;
}

function checkTargets(v: unknown): {
  n_targets: number;
  embedding_model: string;
  targets: TargetInfo[];
} {
  const o = obj(v, "/api/targets");
  return {
    n_targets: numOrNull(o.n_targets) ?? 0,
    embedding_model: str(o.embedding_model),
    targets: arr(o.targets, "targets").map((t) => {
      const r = obj(t, "target");
      return { target_id: str(r.target_id), dim: numOrNull(r.dim) ?? 0 };
    }),
  };
}

function calibrationSource(v: unknown): "shipped" | "fitted" | "absent" {
  if (v === "shipped" || v === "fitted" || v === "absent") return v;
  // 不给默认值：来源区分"能当概率读"与"只能比大小"，猜一个就是编一个。
  throw new ApiError("bad-data", `/api/models calibration.source: unknown value ${String(v)}`);
}

function checkModels(v: unknown): ModelsResponse {
  const o = obj(v, "/api/models");
  const cal = obj(o.calibration ?? {}, "calibration");
  return {
    format_version: numOrNull(o.format_version) ?? 0,
    models: arr(o.models, "models").map((m) => {
      const r = obj(m, "model");
      return {
        name: str(r.name),
        file: str(r.file),
        task: str(r.task),
        description: str(r.description),
        sha256: str(r.sha256),
        bytes: numOrNull(r.bytes) ?? 0,
        loaded: r.loaded === true,
        split: typeof r.split === "string" && r.split ? r.split : null,
        metrics: (typeof r.metrics === "object" && r.metrics !== null
          ? r.metrics
          : {}) as Record<string, unknown>,
      };
    }),
    protein_embeddings: (typeof o.protein_embeddings === "object" &&
    o.protein_embeddings !== null
      ? o.protein_embeddings
      : {}) as Record<string, unknown>,
    applicability_reference: (typeof o.applicability_reference === "object"
      ? o.applicability_reference
      : null) as Record<string, unknown> | null,
    calibration: {
      available: cal.available === true,
      method: str(cal.method),
      n_endpoints_calibrated: numOrNull(cal.n_endpoints_calibrated) ?? 0,
      note: str(cal.note),
      source: calibrationSource(cal.source),
    },
  };
}

function checkApplicability(v: unknown): Applicability {
  const o = obj(v, "applicability");
  return {
    nn_tanimoto: numOrNull(o.nn_tanimoto),
    nn_index: numOrNull(o.nn_index),
    in_domain: o.in_domain === true,
    advice: str(o.advice),
  };
}

function checkNumberMap(v: unknown): Record<string, number | null> {
  if (typeof v !== "object" || v === null) return {};
  const out: Record<string, number | null> = {};
  for (const [k, raw] of Object.entries(v as Record<string, unknown>)) {
    out[k] = numOrNull(raw);
  }
  return out;
}

function checkRow(v: unknown): ScreenRow {
  const o = obj(v, "row");
  const d = obj(o.descriptors ?? {}, "descriptors");
  return {
    input_index: numOrNull(o.input_index) ?? 0,
    smiles: str(o.smiles),
    error: typeof o.error === "string" ? o.error : null,
    toxicity_raw: checkNumberMap(o.toxicity_raw),
    toxicity_calibrated: checkNumberMap(o.toxicity_calibrated),
    toxicity_risk_max: numOrNull(o.toxicity_risk_max),
    affinity_kiba_score: numOrNull(o.affinity_kiba_score),
    applicability_toxicity: checkApplicability(o.applicability_toxicity),
    applicability_affinity:
      o.applicability_affinity == null
        ? null
        : checkApplicability(o.applicability_affinity),
    descriptors: {
      mol_weight: numOrNull(d.mol_weight),
      clogp: numOrNull(d.clogp),
      tpsa: numOrNull(d.tpsa),
      ring_count: numOrNull(d.ring_count),
      aromatic_ring_count: numOrNull(d.aromatic_ring_count),
      rotatable_bonds: numOrNull(d.rotatable_bonds),
      fraction_csp3: numOrNull(d.fraction_csp3),
      qed: numOrNull(d.qed),
      heavy_atoms: numOrNull(d.heavy_atoms),
    },
  };
}

function checkResult(v: unknown): ScreenResult {
  const o = obj(v, "result");
  return {
    n_input: numOrNull(o.n_input) ?? 0,
    n_scored: numOrNull(o.n_scored) ?? 0,
    n_in_domain: numOrNull(o.n_in_domain) ?? 0,
    target_id: typeof o.target_id === "string" ? o.target_id : null,
    domain_threshold: numOrNull(o.domain_threshold) ?? 0,
    affinity_unit: typeof o.affinity_unit === "string" ? o.affinity_unit : null,
    toxicity_primary: o.toxicity_primary === "raw" ? "raw" : "calibrated",
    endpoints: arr(o.endpoints, "endpoints").map((e) => str(e)),
    rows: arr(o.rows, "rows").map(checkRow),
  };
}

/** 演示用的预存批次：`null` = 这台服务器没有可用的预存结果。 */
export interface DemoBatch {
  target_id: string;
  domain_threshold: number;
  generated_at: string | null;
  smiles: string[];
  result: ScreenResult;
}

function checkDemoBatch(v: unknown): DemoBatch | null {
  const o = obj(v, "/api/demo-batch");
  if (o.batch == null) return null;
  const b = obj(o.batch, "/api/demo-batch batch");
  const smiles = arr(b.smiles, "smiles").map((s) => str(s));
  const result = checkResult(b.result);
  // 行数和分子数对不上就不是这一批的结果；宁可回落到真的跑一次。
  if (result.rows.length !== smiles.length) {
    throw new ApiError("bad-data", "/api/demo-batch: rows do not match smiles");
  }
  return {
    target_id: str(b.target_id),
    domain_threshold: numOrNull(b.domain_threshold) ?? 0,
    generated_at: typeof b.generated_at === "string" ? b.generated_at : null,
    smiles,
    result,
  };
}

/**
 * 预存的演示批次。失败不抛给界面：它只是让按钮变快的一条捷径，拿不到就照常跑。
 */
export const getDemoBatch = (o?: GetOptions) =>
  get("/api/demo-batch", checkDemoBatch, { timeoutMs: 10_000, ...o });

function checkJob(v: unknown): Job {
  const o = obj(v, "job");
  const status = o.status;
  return {
    job_id: str(o.job_id),
    status:
      status === "done" || status === "error" || status === "running"
        ? status
        : "error",
    n_input: numOrNull(o.n_input) ?? 0,
    n_done: numOrNull(o.n_done) ?? undefined,
    seconds: numOrNull(o.seconds) ?? undefined,
    // 后端把 job 的失败也换成了 `{code,message,tone}`；旧的字符串形状一并认，
    // 因为一个还没重启的后端仍然会那样回。界面只显示 message。
    error: typeof o.error === "string"
      ? o.error
      : typeof o.error === "object" && o.error !== null
        && typeof (o.error as { message?: unknown }).message === "string"
        ? (o.error as { message: string }).message
        : undefined,
    result: o.result == null ? undefined : checkResult(o.result),
  };
}

function checkMolecule(v: unknown): MoleculeDetail {
  const o = obj(v, "/api/molecule");
  const nn = obj(o.nearest_training_neighbour ?? {}, "nearest_training_neighbour");
  // 归因有两种合法形状：带 max_per_atom 的结果，或者带 error 的说明。
  // 用 `in` 分辨，不用断言 —— 断言会把"两种都不是"（比如后端换了字段名）
  // 悄悄读成 undefined，然后半径全成 NaN，而 3Dmol 对 NaN 半径是静默退回
  // 默认值的：图看起来没问题，却不再携带任何归因。
  const attributionRaw = o.attribution;
  const attributionObj =
    typeof attributionRaw === "object" && attributionRaw !== null
      ? attributionRaw
      : null;
  let attribution: MoleculeDetail["attribution"];
  if (
    attributionObj !== null &&
    "max_per_atom" in attributionObj &&
    Array.isArray(attributionObj.max_per_atom)
  ) {
    const a = attributionObj as Record<string, unknown>;
    const maxPerAtom = arr(a.max_per_atom, "attribution.max_per_atom").map(
      (n) => numOrNull(n) ?? 0,
    );
    // 序号必须落在分子里。越界或带小数的序号说明两端的原子编号对不上，
    // 此时 2D 高亮、3D 标签和归因表会一起指向错的原子 —— 宁可整个拦下。
    const highlighted = arr(a.highlighted_atoms, "attribution.highlighted_atoms").map(
      (n) => {
        if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n >= maxPerAtom.length) {
          throw new ApiError("bad-data", `attribution.highlighted_atoms: ${String(n)} is not an atom index of this molecule`);
        }
        return n;
      },
    );
    attribution = {
      endpoints: arr(a.endpoints ?? [], "attribution.endpoints").map((e) => str(e)),
      highlighted_atoms: highlighted,
      per_atom: arr(a.per_atom ?? [], "attribution.per_atom").map((row) =>
        arr(row, "attribution.per_atom row").map((n) => numOrNull(n) ?? 0),
      ),
      max_per_atom: maxPerAtom,
      method: str(a.method),
    };
  } else {
    const reason =
      attributionObj !== null && "error" in attributionObj
        ? attributionObj.error
        : undefined;
    attribution = { error: str(reason, "No attribution for this molecule") };
  }

  const alerts: Record<string, number[]> = {};
  if (typeof o.structural_alerts === "object" && o.structural_alerts !== null) {
    for (const [k, idx] of Object.entries(
      o.structural_alerts as Record<string, unknown>,
    )) {
      if (Array.isArray(idx)) alerts[k] = idx.map((n) => numOrNull(n) ?? 0);
    }
  }

  return {
    smiles: str(o.smiles),
    n_atoms: numOrNull(o.n_atoms) ?? 0,
    // SVG 由后端的 RDKit 生成，但它仍然要过消毒才能进 DOM，见 lib/svg.ts。
    svg: str(o.svg),
    molblock: typeof o.molblock === "string" && o.molblock.length > 0
      ? o.molblock
      : null,
    structural_alerts: alerts,
    attribution,
    nearest_training_neighbour: {
      tanimoto: numOrNull(nn.tanimoto),
      reference_index: numOrNull(nn.reference_index) ?? -1,
      reference_split: str(nn.reference_split),
      reference_size: numOrNull(nn.reference_size) ?? 0,
      // 域内判定不给默认值：缺了就是后端和前端对不上，默认成 true 会把
      // 一个没判过的分子说成可信。
      in_domain: bool(nn.in_domain, "nearest_training_neighbour.in_domain"),
      threshold: numOrNull(nn.threshold),
      advice: str(nn.advice),
      note: str(nn.note),
    },
  };
}

function checkStructures(v: unknown): {
  n_structures: number;
  structures: { pdb_id: string; receptor: string; ligand: string }[];
} {
  const o = obj(v, "/api/structures");
  return {
    n_structures: numOrNull(o.n_structures) ?? 0,
    structures: arr(o.structures, "structures").map((s) => {
      const r = obj(s, "structure");
      return {
        pdb_id: str(r.pdb_id),
        receptor: str(r.receptor),
        ligand: str(r.ligand),
      };
    }),
  };
}

function checkGenerated(v: unknown): GeneratedCandidates {
  const o = obj(v, "/api/generated-candidates");
  const smiles = arr(o.smiles, "smiles").map((s) => {
    if (typeof s !== "string" || s.trim() === "") {
      throw new ApiError("bad-data", "generated-candidates.smiles: contains a non-string entry");
    }
    return s.trim();
  });
  // 漏斗的三个数一个都不给默认值：漏斗本身就是结论，缺一个数补成 0
  // 会把"没报"说成"全军覆没"。
  const count = (key: string) => {
    const n = o[key];
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0) {
      throw new ApiError("bad-data", `generated-candidates.${key}: not a non-negative integer`);
    }
    return n;
  };
  const summary = o.summary !== undefined ? obj(o.summary, "summary") : {};
  return {
    smiles,
    sampled: count("sampled"),
    valid: count("valid"),
    unique: count("unique"),
    limitations: str(summary.limitations),
    novel: numOrNull(summary.novel_canonical_unique),
  };
}

function checkPose(v: unknown): PredictedPose {
  const o = obj(v, "pose");
  const source = o.source;
  if (source !== "archive" && source !== "job" && source !== "prebuilt") {
    throw new ApiError("bad-data", "pose.source: not archive, job or prebuilt");
  }
  const rank = numOrNull(o.rank);
  const passed = numOrNull(o.posebusters_checks_passed);
  const total = numOrNull(o.posebusters_checks_total);
  if (rank === null || passed === null || total === null) {
    throw new ApiError("bad-data", "pose: rank or PoseBusters counts missing");
  }
  return {
    pdb_id: str(o.pdb_id),
    method: str(o.method),
    rank,
    confidence: numOrNull(o.confidence),
    rmsd_angstrom: numOrNull(o.rmsd_angstrom),
    posebusters_valid: bool(o.posebusters_valid, "pose.posebusters_valid"),
    posebusters_checks_passed: passed,
    posebusters_checks_total: total,
    search: str(o.search),
    source,
    receptor: str(o.receptor),
    ligand: str(o.ligand),
  };
}

function checkPoseEnvelope(v: unknown): PredictedPose | null {
  const o = obj(v, "/api/predicted-pose");
  if (!("pose" in o)) throw new ApiError("bad-data", "/api/predicted-pose: no pose field");
  return o.pose === null ? null : checkPose(o.pose);
}

/** 预建位姿缓存里有哪些分子。InChIKey 是后端 RDKit 算的缓存键。 */
export interface PoseCacheIndex {
  receptor_pdb: string;
  target: string;
  backend: string;
  inchikeys: string[];
}

function checkPoseCache(v: unknown): PoseCacheIndex {
  const o = obj(v, "/api/predicted-pose/cached");
  return {
    receptor_pdb: str(o.receptor_pdb),
    target: str(o.target),
    backend: str(o.backend),
    inchikeys: arr(o.inchikeys, "cached.inchikeys").filter((k): k is string => typeof k === "string"),
  };
}

function checkAvailability(v: unknown): PoseAvailability {
  const o = obj(v, "/api/pose-jobs/availability");
  return {
    enabled: bool(o.enabled, "availability.enabled"),
    backend: str(o.backend),
    note: str(o.note),
    typical_seconds: numOrNull(o.typical_seconds),
  };
}

function checkPoseJob(v: unknown): PoseJob {
  const o = obj(v, "/api/pose-jobs/{id}");
  const status = o.status;
  if (status !== "running" && status !== "done" && status !== "failed") {
    throw new ApiError("bad-data", `pose job: unknown status ${String(status)}`);
  }
  const pose = o.pose === undefined || o.pose === null ? null : checkPose(o.pose);
  // 完成了却没有位姿，是后端出了岔子；当成成功会让界面停在"已完成"而什么都不画。
  if (status === "done" && pose === null) {
    throw new ApiError("bad-data", "Docking job reported done but returned no pose");
  }
  return {
    job_id: str(o.job_id),
    status,
    pose,
    error: typeof o.error === "string" && o.error ? o.error : null,
  };
}

/**
 * 抽一批分子的返回。
 *
 * `measured_affinity` 只有 `measured` 段有，而且**只在这里**返回 ——
 * `/api/screen` 的预测里没有它。两个数分两次取，前端才藏得住实测值：
 * 如果打分接口顺手把答案一起给了，"先看预测、再揭晓"就是个假动作。
 */
export interface SampleMolecule {
  smiles: string;
  origin: "measured" | "filler" | "control";
  /** 这个分子对这个靶点的实测 KIBA 值；filler 与 control 没有。 */
  measured_affinity: number | null;
  /**
   * 这个分子来自哪一折（`test` / `valid`），control 段为 null。
   *
   * 两折都没进过拟合，但 valid 折是**挑出这个配置**的那一折，所以不能并成
   * 一句话说。界面照实分开报。
   */
  fold: string | null;
  /** 只有 control 段有：为什么它是故意掺进来的。 */
  note: string | null;
}

export interface SampleResponse {
  target_id: string | null;
  /** 抽样用的划分，后端写死；原样显示，不要改写。 */
  split: string;
  seed: number;
  n_requested: number;
  counts: { measured: number; filler: number; control: number };
  /** 抽出来的分子在两折之间怎么分；键名由后端给，不在前端写死。 */
  folds: Record<string, number>;
  pool_size: number;
  /** 后端自己写的保留话术，原样转述。 */
  caveat: string;
  /** 两折不等价这件事，后端自己的措辞。 */
  fold_caveat: string;
  molecules: SampleMolecule[];
}

function checkSample(v: unknown): SampleResponse {
  const o = obj(v, "/api/sample");
  const counts = obj(o.counts ?? {}, "counts");
  return {
    target_id: typeof o.target_id === "string" ? o.target_id : null,
    split: str(o.split),
    seed: numOrNull(o.seed) ?? 0,
    n_requested: numOrNull(o.n_requested) ?? 0,
    counts: {
      measured: numOrNull(counts.measured) ?? 0,
      filler: numOrNull(counts.filler) ?? 0,
      control: numOrNull(counts.control) ?? 0,
    },
    folds: Object.fromEntries(
      Object.entries(obj(o.folds ?? {}, "folds"))
        .map(([k, v]) => [k, numOrNull(v) ?? 0] as const)
        .filter(([, v]) => v > 0),
    ),
    pool_size: numOrNull(o.pool_size) ?? 0,
    caveat: str(o.caveat),
    fold_caveat: str(o.fold_caveat),
    molecules: arr(o.molecules, "molecules").map((m) => {
      const r = obj(m, "molecule");
      // origin 决定界面怎么标这一行，所以不认识的值一律降级成 filler，
      // 而不是当成 measured —— 把来源不明的行标成"有实测值"是最坏的错。
      const origin = r.origin === "measured" || r.origin === "control"
        ? r.origin
        : "filler";
      return {
        smiles: str(r.smiles),
        origin,
        measured_affinity: origin === "measured" ? numOrNull(r.measured_affinity) : null,
        fold: typeof r.fold === "string" && r.fold ? r.fold : null,
        note: typeof r.note === "string" && r.note ? r.note : null,
      };
    }),
  };
}

/* ------------------------------------------------------------- 接口 */

export const getHealth = (o?: GetOptions) =>
  get("/api/health", checkHealth, { timeoutMs: 6_000, ...o });

export const getTargets = (o?: GetOptions) =>
  get("/api/targets", checkTargets, { retries: 2, ...o });

export const getModels = (o?: GetOptions) =>
  get("/api/models", checkModels, { retries: 2, ...o });

export const getStructures = (o?: GetOptions) =>
  get("/api/structures", checkStructures, { retries: 2, ...o });

/**
 * 抽一批留出分子。
 *
 * 折叠（划分）是后端写死的，这里连参数都没有：能指定就意味着能抽到随机划分
 * 的 test 折，而那一折的分子全在当前模型的训练集里 —— 等于让模型考自己背过
 * 的题，恰恰是这个功能要防的事。
 */
export const getSample = (
  targetId: string | null,
  n: number,
  seed: number,
  o?: GetOptions,
) =>
  get(
    `/api/sample?n=${n}&seed=${seed}` +
      (targetId ? `&target_id=${encodeURIComponent(targetId)}` : ""),
    checkSample,
    { retries: 2, ...o },
  );

/**
 * 单个分子的细节。`domainThreshold` 必须是结果页正在用的那一个：详情页自己
 * 用默认的 0.4 去判，会和结果页对同一个分子说出两种话。
 */
export const getMolecule = (smiles: string, domainThreshold: number, o?: GetOptions) =>
  get(
    `/api/molecule?smiles=${encodeURIComponent(smiles)}` +
      `&domain_threshold=${encodeURIComponent(String(domainThreshold))}`,
    checkMolecule,
    // 这个要跑 RDKit 的构象与归因，比其他接口慢。
    { timeoutMs: 30_000, ...o },
  );

export const getGeneratedCandidates = (o?: GetOptions) =>
  get("/api/generated-candidates", checkGenerated, o);

/** 这个分子对这个靶点有没有归档位姿。`null` 是正常答案，不是错误。 */
export const getPredictedPose = (smiles: string, targetId: string, o?: GetOptions) =>
  get(
    `/api/predicted-pose?smiles=${encodeURIComponent(smiles)}` +
      `&target_id=${encodeURIComponent(targetId)}`,
    checkPoseEnvelope,
    o,
  );

/** 演示前预先对接好的分子清单；没有预建时 `inchikeys` 为空，不是错误。 */
export const getPoseCache = (o?: GetOptions) =>
  get("/api/predicted-pose/cached", checkPoseCache, { timeoutMs: 6_000, ...o });

export const getPoseAvailability = (o?: GetOptions) =>
  get("/api/pose-jobs/availability", checkAvailability, { timeoutMs: 6_000, ...o });

/** 建一个在线对接任务。不重试 —— 重试会凭空多起一个占满 CPU 的任务。 */
export async function submitPoseJob(
  smiles: string,
  targetId: string,
  options: { signal?: AbortSignal } = {},
): Promise<{ job_id: string }> {
  const response = await request(
    "/api/pose-jobs",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ smiles, target_id: targetId }),
    },
    30_000,
    options.signal,
  );
  const o = obj(await response.json(), "POST /api/pose-jobs");
  const id = str(o.job_id);
  if (!id) throw new ApiError("bad-data", "POST /api/pose-jobs: no job_id");
  return { job_id: id };
}

export const getPoseJob = (jobId: string, o?: GetOptions) =>
  get(`/api/pose-jobs/${encodeURIComponent(jobId)}`, checkPoseJob, o);

/** 位姿文件的文本。路径来自后端，先确认它是本 API 下的相对路径。 */
export async function fetchPoseAsset(path: string, signal?: AbortSignal): Promise<string> {
  if (!path.startsWith("/api/") || path.includes("..") || path.includes("//")) {
    throw new ApiError("bad-data", `Invalid pose file path: ${path}`);
  }
  const response = await request(path, { method: "GET", headers: { Accept: "*/*" } }, 30_000, signal);
  return response.text();
}

/**
 * 轮询在线对接任务到结束。
 *
 * 间隔 ≥ 1.5 秒：对接在 CPU 上要几十秒到几分钟，更密的轮询只是白占服务端。
 * 每一拍回调，界面才有已用时间可显示。
 *
 * 默认 65 分钟，对齐后端 `SCREENING_DIFFDOCK_TIMEOUT` 的 3600 秒再留一点余量。
 * 先前是 20 分钟，比后端短得多：慢一点的 CPU 上前端会先放弃，把一个**还在跑**的
 * 任务说成失败，而那个任务仍占着单 worker，于是接下来每次点击都收到 409「worker 忙」。
 * 放弃等待时也不说"失败"——任务还在后台，只是这一页不再等它。
 */
export async function waitForPoseJob(
  jobId: string,
  onTick: (elapsedMs: number) => void,
  options: { signal?: AbortSignal; timeoutMs?: number; intervalMs?: number } = {},
): Promise<PoseJob> {
  const { signal, timeoutMs = 65 * 60_000, intervalMs = 1_500 } = options;
  const interval = Math.max(intervalMs, 1_500);
  const started = Date.now();
  for (;;) {
    const job = await getPoseJob(jobId, { signal, retries: 2 });
    const elapsed = Date.now() - started;
    if (job.status !== "running") return job;
    onTick(elapsed);
    if (elapsed > timeoutMs) {
      throw new ApiError(
        "timeout",
        `Waited ${Math.round(elapsed / 60_000)} min; no longer waiting on this page. ` +
          `Job ${jobId} is still running in the background and new docking requests are rejected until it finishes`,
      );
    }
    await delay(interval, signal);
  }
}

export const getJob = (jobId: string, o?: GetOptions) =>
  get(`/api/screen/${encodeURIComponent(jobId)}`, checkJob, o);

/** 结构文件的直链。只用于 fetch 文本，不往 src 里放。 */
export const structureUrl = (pdbId: string, kind: "receptor" | "ligand") =>
  `${BASE}/api/structures/${encodeURIComponent(pdbId)}/${kind}`;

/**
 * 提交一批分子。不重试 —— 重试会凭空多起一个任务。
 */
export async function submitScreen(
  smiles: string[],
  targetId: string | null,
  domainThreshold: number,
  options: { signal?: AbortSignal } = {},
): Promise<Job> {
  const response = await request(
    "/api/screen",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        smiles,
        target_id: targetId,
        domain_threshold: domainThreshold,
      }),
    },
    30_000,
    options.signal,
  );
  return checkJob(await response.json());
}

/**
 * 轮询到任务结束。
 *
 * 每一拍都回调，界面才有东西可显示 —— 一个只在结束时才动的进度条，和没有
 * 进度条是一回事。超时按批次大小给：53 个分子要几秒，500 个要几分钟，
 * 用一个固定值要么杀掉大批次，要么让坏掉的小批次吊着。
 */
export async function waitForJob(
  jobId: string,
  onTick: (job: Job, elapsedMs: number) => void,
  options: { signal?: AbortSignal; timeoutMs?: number; intervalMs?: number } = {},
): Promise<Job> {
  const { signal, timeoutMs = 300_000, intervalMs = 700 } = options;
  const started = Date.now();

  for (;;) {
    const job = await getJob(jobId, { signal, retries: 2 });
    const elapsed = Date.now() - started;
    onTick(job, elapsed);
    if (job.status !== "running") return job;
    if (elapsed > timeoutMs) {
      throw new ApiError(
        "timeout",
        `Job ${jobId} still running after ${Math.round(elapsed / 1000)} s`,
      );
    }
    await delay(intervalMs, signal);
  }
}

/* -------------------------------------------------------------- 对接 */

export interface DockResult {
  pdb_id: string;
  smiles: string;
  /** 对接出来的最好那个姿势，SDF 文本。 */
  molblock: string;
  /** Vina 打分，kcal/mol，越负越好。 */
  vina_score: number;
  n_poses: number;
  vina_version: string;
  exhaustiveness: number;
  seed: number;
}

/** 对接任务。和打分任务是两种 `result`，所以不共用 `checkJob`。 */
export interface DockJob {
  job_id: string;
  status: "running" | "done" | "error";
  seconds?: number;
  error?: string;
  result?: DockResult;
}

function checkDockResult(v: unknown): DockResult {
  const o = obj(v, "/api/dock result");
  const molblock = str(o.molblock);
  if (!molblock.includes("V2000") && !molblock.includes("V3000")) {
    // 没有这一行就不是 MOL/SDF，交给 3Dmol 只会画出一团空白。
    throw new ApiError("bad-data", "Docking did not return a MOL block");
  }
  return {
    pdb_id: str(o.pdb_id),
    smiles: str(o.smiles),
    molblock,
    vina_score: numOrNull(o.vina_score) ?? 0,
    n_poses: numOrNull(o.n_poses) ?? 0,
    vina_version: str(o.vina_version),
    exhaustiveness: numOrNull(o.exhaustiveness) ?? 0,
    seed: numOrNull(o.seed) ?? 0,
  };
}

function checkDockJob(v: unknown): DockJob {
  const o = obj(v, "dock job");
  const status = o.status;
  return {
    job_id: str(o.job_id),
    status:
      status === "done" || status === "error" || status === "running"
        ? status
        : "error",
    seconds: numOrNull(o.seconds) ?? undefined,
    error:
      typeof o.error === "string"
        ? o.error
        : typeof o.error === "object" &&
            o.error !== null &&
            typeof (o.error as { message?: unknown }).message === "string"
          ? (o.error as { message: string }).message
          : undefined,
    result: o.result == null ? undefined : checkDockResult(o.result),
  };
}

/**
 * 把一个分子对接进一个口袋。
 *
 * 实测约 47 秒，所以是任务不是请求。不重试：重试会在后台多起一次对接，而那是
 * 一分钟的 CPU。
 */
export async function submitDock(
  smiles: string,
  pdbId: string,
  options: { signal?: AbortSignal } = {},
): Promise<DockJob> {
  const response = await request(
    "/api/dock",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ smiles, pdb_id: pdbId }),
    },
    30_000,
    options.signal,
  );
  return checkDockJob(await response.json());
}

/**
 * 轮询对接任务。
 *
 * 轮询间隔比打分宽（2 秒）：对接期间 Vina 不汇报任何进度，拍得再密也只是反复
 * 收到同一个 "running"。超时 5 分钟 —— 实测 47 秒，留足余量给慢机器。
 */
export async function waitForDock(
  jobId: string,
  onTick: (elapsedMs: number) => void,
  options: { signal?: AbortSignal } = {},
): Promise<DockJob> {
  const started = Date.now();
  for (;;) {
    const job = await get(
      `/api/screen/${encodeURIComponent(jobId)}`,
      checkDockJob,
      { signal: options.signal, retries: 2 },
    );
    const elapsed = Date.now() - started;
    onTick(elapsed);
    if (job.status !== "running") return job;
    if (elapsed > 300_000) {
      throw new ApiError("timeout", `Docking still running after ${Math.round(elapsed / 1000)} s`);
    }
    await delay(2000, options.signal);
  }
}

/**
 * 停掉一个还在跑的对接。
 *
 * 后端会把 Vina 进程杀掉。只在前端 abort 是不够的：那只是不再等，而那一核
 * 会照样烧满 47 秒 —— 按钮上写着"取消"，实际什么也没取消。
 *
 * 失败不抛：取消是尽力而为的收尾动作，用户已经不看这个任务了，为它弹一条错
 * 没有意义。
 */
export async function cancelDockJob(jobId: string): Promise<void> {
  try {
    await request(
      `/api/dock/${encodeURIComponent(jobId)}/cancel`,
      { method: "POST" },
      10_000,
    );
  } catch {
    // 后端没了或任务早结束了，两种都不用管。
  }
}

/* ------------------------------------------------------ 配体—蛋白相互作用 */

/** 接触的种类。后端按几何判据给出，顺序即图例顺序。 */
export const CONTACT_KINDS = [
  "hbond",
  "polar",
  "hydrophobic",
  "pi_stack",
  "pi_cation",
  "salt_bridge",
  "halogen",
] as const;

export type ContactKind = (typeof CONTACT_KINDS)[number];

export interface Contact {
  kind: ContactKind;
  chain: string;
  resi: number;
  resn: string;
  label: string;
  /** Å。 */
  distance: number;
  /** 度；这一类没有角度判据时是 null。 */
  angle: number | null;
  /** 蛋白侧锚点：原子中心，或环 / 电荷基团的质心。 */
  protein: [number, number, number];
  ligand: [number, number, number];
  protein_atom: string | null;
  /** 配体原子在 molblock 原子块里的位置（0 起），不是 3Dmol 的全局 index。 */
  ligand_atoms: number[];
  note: string | null;
}

export interface ContactResidue {
  chain: string;
  resi: number;
  resn: string;
  label: string;
  kinds: ContactKind[];
}

export interface Interactions {
  pdb_id: string;
  source: "structure" | "pose";
  n_contacts: number;
  contacts: Contact[];
  residues: ContactResidue[];
}

function isContactKind(v: unknown): v is ContactKind {
  return (CONTACT_KINDS as readonly unknown[]).includes(v);
}

function point(v: unknown, what: string): [number, number, number] {
  const a = arr(v, what);
  const x = numOrNull(a[0]);
  const y = numOrNull(a[1]);
  const z = numOrNull(a[2]);
  if (a.length !== 3 || x === null || y === null || z === null) {
    throw new ApiError("bad-data", `${what}: not a 3-vector`);
  }
  return [x, y, z];
}

function checkInteractions(v: unknown): Interactions {
  const o = obj(v, "/api/interactions");
  const source = o.source;
  if (source !== "structure" && source !== "pose") {
    throw new ApiError("bad-data", "/api/interactions: unknown source");
  }
  const contacts = arr(o.contacts, "/api/interactions contacts").map((c): Contact => {
    const k = obj(c, "contact");
    if (!isContactKind(k.kind)) {
      throw new ApiError("bad-data", `contact: unknown kind ${String(k.kind)}`);
    }
    return {
      kind: k.kind,
      chain: str(k.chain),
      resi: numOrNull(k.resi) ?? 0,
      resn: str(k.resn),
      label: str(k.label),
      distance: numOrNull(k.distance) ?? 0,
      angle: numOrNull(k.angle),
      protein: point(k.protein, "contact.protein"),
      ligand: point(k.ligand, "contact.ligand"),
      protein_atom: typeof k.protein_atom === "string" ? k.protein_atom : null,
      ligand_atoms: arr(k.ligand_atoms, "contact.ligand_atoms").flatMap((i) => {
        const n = numOrNull(i);
        return n === null ? [] : [n];
      }),
      note: typeof k.note === "string" ? k.note : null,
    };
  });
  const residues = arr(o.residues, "/api/interactions residues").map((r): ContactResidue => {
    const k = obj(r, "contact residue");
    return {
      chain: str(k.chain),
      resi: numOrNull(k.resi) ?? 0,
      resn: str(k.resn),
      label: str(k.label),
      kinds: arr(k.kinds, "contact residue kinds").filter(isContactKind),
    };
  });
  return {
    pdb_id: str(o.pdb_id),
    source,
    n_contacts: numOrNull(o.n_contacts) ?? contacts.length,
    contacts,
    residues,
  };
}

/**
 * 这个配体在这个受体里的非共价接触（几何判据，不是实验测量）。
 *
 * 幂等、只读，但不重试：它是画图的附加层，失败了就不画，不值得让口袋多等。
 */
export async function getInteractions(
  args: { pdbId: string; source: "structure" | "pose"; molblock: string },
  options: { signal?: AbortSignal } = {},
): Promise<Interactions> {
  const response = await request(
    "/api/interactions",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pdb_id: args.pdbId,
        source: args.source,
        molblock: args.molblock,
      }),
    },
    30_000,
    options.signal,
  );
  return checkInteractions(await response.json());
}
