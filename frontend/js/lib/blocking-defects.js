/* lib/blocking-defects · 发布检查「阻断缺陷」内联 chip（三处面板共用）
   版本详情发布准备卡（views/version.js）、发布工作台检查面板（views/phase.js）、
   新建计划向导就绪检查（views/plan-wizard.js）都拿 release-check 现成的
   blockingDefects 渲染同一段 chip：后端已按严重度排序、最多 20 条
   （strict=全部未关闭缺陷，standard/loose 只含阻断与严重，loose 下 blocks=false 仅提醒）。
   chip 用 data-jump-task 走 core/task-actions.js 的捕获阶段全局委托开任务抽屉，
   宿主不必再接各自的点击委托；「查看全部」入口由宿主经 opts.moreAttr 透传。 */

var MAX_INLINE = 5;

function esc(s){
  return String(s == null ? "" : s).replace(/[&<>"']/g, function(ch){
    return { "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch];
  });
}

function defectTone(severity){
  var s = String(severity || "").toLowerCase();
  return (s === "blocker" || s === "critical") ? "bad" : (s === "major" ? "warn" : "soft");
}

/* 内联 chip 之外还剩多少条的总数口径，与各面板主数字一致：
   strict=全部未关闭（defectOpen），standard/loose=阻断与严重（defectBlocking）。 */
export function blockingDefectTotal(policy, openDefects, blockingCount){
  return String(policy || "").toLowerCase() === "strict" ? (Number(openDefects) || 0) : (Number(blockingCount) || 0);
}

export function blockingDefectChipsHTML(defects, opts){
  opts = opts || {};
  var list = Array.isArray(defects) ? defects.filter(function(d){ return d && d.id; }) : [];
  if(!list.length) return "";
  var total = Math.max(Number(opts.total) || 0, list.length);
  var chips = list.slice(0, MAX_INLINE).map(function(d){
    var tone = defectTone(d.severity);
    var tip = (d.severityName || d.severity || "") + " · " + d.title
      + (d.owner ? " · 负责人 " + d.owner : "") + (d.columnName ? " · 所在列 " + d.columnName : "");
    return '<button type="button" class="bd-chip is-' + tone + '" data-jump-task="' + esc(d.id) + '" title="' + esc(tip) + '">'
      + '<i class="bd-dot" aria-hidden="true"></i>'
      + (d.itemNo != null ? '<span class="bd-no">#' + esc(d.itemNo) + '</span>' : "")
      + '<span class="bd-tt">' + esc(d.title) + '</span>'
      + (d.owner ? '<span class="bd-own">' + esc(d.owner) + '</span>' : "")
      + '</button>';
  }).join("");
  var rest = Math.max(0, total - MAX_INLINE);
  var more = "";
  if(rest > 0){
    more = opts.moreAttr
      ? '<button type="button" class="bd-more" ' + opts.moreAttr + '>查看全部 ' + rest + ' 项</button>'
      : '<span class="bd-more is-text">等 ' + rest + ' 项</span>';
  }
  return '<div class="bd-chips">' + chips + more + '</div>';
}
