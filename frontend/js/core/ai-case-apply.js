/* core/ai-case-apply.js · 用例草稿分批创建
 *
 * 服务端单次 apply 上限 50 条（AiCaseApplyRequest.MAX_CASES）；
 * 表格导入可能一次出上百条草稿，前端按批顺序提交并汇总结果。
 * 某一批失败时后续批次不再提交，错误原样抛出由调用方提示。
 */
import { API } from "./api.js";

export var CASE_APPLY_CHUNK = 50;

/**
 * @param {string} reqId 归属项目
 * @param {string|null} demandId 关联需求（可空）
 * @param {Array} cases 草稿数组
 * @param {Function} [onProgress] (done, total) 每批完成后回调
 * @returns {Promise<{created:number, skipped:number, failed:Array}>}
 */
export function applyCaseDraftsChunked(reqId, demandId, cases, onProgress) {
  var all = cases || [];
  var out = { created: 0, skipped: 0, failed: [] };
  if (!all.length) return Promise.resolve(out);
  var idx = 0;
  function next() {
    var chunk = all.slice(idx, idx + CASE_APPLY_CHUNK);
    idx += chunk.length;
    return API.post("/api/ai/testcases/apply", {
      reqId: reqId,
      demandId: demandId || null,
      cases: chunk
    }).then(function (r) {
      r = r || {};
      out.created += Number(r.created) || 0;
      out.skipped += Number(r.skipped) || 0;
      if (r.failed && r.failed.length) out.failed = out.failed.concat(r.failed);
      if (typeof onProgress === "function") onProgress(Math.min(idx, all.length), all.length);
      return idx < all.length ? next() : out;
    }).catch(function (ex) {
      /* 中途失败时带上已完成的部分，调用方可以如实提示已创建多少 */
      if (ex && typeof ex === "object") ex.partial = out;
      throw ex;
    });
  }
  return next();
}
