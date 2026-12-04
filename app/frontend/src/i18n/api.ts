/** 打分服务客户端（lib/api.ts）会露给用户的几句话。 */

import type { Msgs } from "../lib/msgs.ts";

const en = {
  withFix: (message: string, fix: string) => `${message} (fix: ${fix})`,
  fixLine: (fix: string) => `Fix: ${fix}`,
  modelsFailed: "The models could not be loaded",
  notReady: "The service reports it is not ready",
  offline: "Cannot reach the scoring service. Check that it is running, then retry.",
  timeout: "The service took too long to respond. It may be scoring a large batch; try again shortly.",
  aborted: "Cancelled.",
  badData: "The service returned data that does not match the expected shape. Nothing partial is shown, so you never read a wrong number.",
  httpFail: (status: number) => `Request failed: HTTP ${status}`,
};

const zh: Msgs<typeof en> = {
  withFix: (message, fix) => `${message}（要修：${fix}）`,
  fixLine: (fix) => `要修：${fix}`,
  modelsFailed: "模型没能载入",
  notReady: "服务说自己没准备好",
  offline: "连不上打分服务。确认它在跑，然后重试。",
  timeout: "服务太久没回应。可能在算大批次，稍等再试。",
  aborted: "已取消。",
  badData: "服务返回的数据对不上，已拦下。不显示半截结果，免得你读到错的数。",
  httpFail: (status) => `请求失败：HTTP ${status}`,
};

export const API = { en, zh };
