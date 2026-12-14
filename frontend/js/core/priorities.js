/* core/priorities · 当前空间与跨空间优先级显示配置同步 */

import { API } from "./api.js";
import { rt } from "./state.js";
import { syncPriorities } from "../lib/format.js";

var CACHE_MS = 30000;
var loadedAt = {};

function loadPriorities(workspaceId, force){
  var wsId = workspaceId || (rt.currentWs && rt.currentWs.id) || "";
  /* 空间尚未解析时先不发全局兜底请求：空间就绪后由 loadWorkspaces / 视图
     统一按 ?workspace= 拉一次，避免启动时「不带空间 + 带空间」双发 */
  if(!wsId) return Promise.resolve(null);
  if(!force && Date.now() - (loadedAt[wsId] || 0) < CACHE_MS) return Promise.resolve();
  loadedAt[wsId] = Date.now();
  var req = API.getWs(wsId, "/api/priorities");
  return req.then(function(defs){
    syncPriorities(defs, wsId);
    return defs;
  }).catch(function(){ return null; });
}

function loadPrioritySpaces(spaces){
  var seen = {}, jobs = [];
  (spaces || []).forEach(function(s){
    var id = typeof s === "string" ? s : (s && s.id);
    if(!id || seen[id]) return;
    seen[id] = true;
    jobs.push(loadPriorities(id));
  });
  return Promise.all(jobs);
}

export { loadPriorities, loadPrioritySpaces };
