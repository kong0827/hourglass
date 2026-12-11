/* lib/dem-log-prefs · 需求流转记录合并窗口（分钟）
   只影响记录页签的展示合并，不改日志落库与接口；0 表示不合并。 */

var KEY = "ds.demLogMergeMin";
export var DEM_LOG_MERGE_DEFAULT_MIN = 1;
export var DEM_LOG_MERGE_MAX_MIN = 60;

function clampMin(v){
  var n = Math.round(Number(v));
  if(!isFinite(n) || n < 0) return DEM_LOG_MERGE_DEFAULT_MIN;
  return Math.min(n, DEM_LOG_MERGE_MAX_MIN);
}
export function demLogMergeMinutes(){
  var raw = null;
  try{ raw = localStorage.getItem(KEY); }catch(e){ raw = null; }
  if(raw === null || raw === "") return DEM_LOG_MERGE_DEFAULT_MIN;
  return clampMin(raw);
}
export function setDemLogMergeMinutes(min){
  var v = clampMin(min);
  try{ localStorage.setItem(KEY, String(v)); }catch(e){ /* 受限环境只生效本次会话 */ }
  return v;
}