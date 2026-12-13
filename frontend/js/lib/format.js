/* lib/format · 日期、格式化、颜色与只读派生（无 DOM、无请求） */

import { rt } from "../core/state.js";
import { esc } from "../core/ui.js";
import { GS } from "./gantt-shared.js";

var COLUMNS = [
  {id:"backlog", name:"待处理", color:"#98A2B3", processingRule:"backlog"},
  {id:"doing",   name:"进行中", color:"#2E90FA", processingRule:"normal"},
  {id:"test",    name:"待测试", color:"#8b6fb5", processingRule:"waiting"},
  {id:"testing", name:"测试中", color:"#6b4e97", processingRule:"normal"},
  {id:"done",    name:"已完成", color:"#12B76A", processingRule:"done", done:true}
];
var COL_INDEX = {};
function rebuildColIndex(){
  COL_INDEX = {};
  COLUMNS.forEach(function(c, i){ COL_INDEX[c.id] = i; });
}
rebuildColIndex();
function syncColumns(defs){
  if(!defs || !defs.length) return;
  COLUMNS.length = 0;
  defs.forEach(function(d){
    /* processingRule 决定计时与逾期口径，必须随列定义一起缓存，否则前端只能按 normal 兜底 */
    COLUMNS.push({ id:d.id, name:d.name, color:d.color || "#98A2B3",
      processingRule: d.processingRule || (d.done ? "done" : "normal"), done: !!d.done });
  });
  rebuildColIndex();
}
var PRIORITIES = ["P0","P1","P2","P3"];
var PRIORITY_DEFAULTS = {
  /* 优先级不是状态：默认档（P2）用中性灰退到背景，只有紧急/高保留低饱和的红与琥珀 */
  P0:{name:"紧急", color:"#C4453C"},
  P1:{name:"高", color:"#B4752F"},
  P2:{name:"中", color:"#667085"},
  P3:{name:"低", color:"#98A2B3"}
};
var CURRENT_PRIORITIES = {};
var WORKSPACE_PRIORITIES = {};
function buildPriorityMeta(defs){
  var meta = {};
  PRIORITIES.forEach(function(code){
    meta[code] = {name:PRIORITY_DEFAULTS[code].name, color:PRIORITY_DEFAULTS[code].color};
  });
  (defs || []).forEach(function(d){
    if(!d || !meta[d.code]) return;
    var name = String(d.name == null ? "" : d.name).trim();
    var color = String(d.color || "");
    meta[d.code] = {
      name:name || PRIORITY_DEFAULTS[d.code].name,
      color:/^#[0-9a-fA-F]{6}$/.test(color) ? color : PRIORITY_DEFAULTS[d.code].color
    };
  });
  return meta;
}
function syncPriorities(defs, workspaceId){
  var meta = buildPriorityMeta(defs);
  if(workspaceId) WORKSPACE_PRIORITIES[workspaceId] = meta;
  if(!workspaceId || (rt.currentWs && rt.currentWs.id === workspaceId)) CURRENT_PRIORITIES = meta;
}
function priMeta(code, workspaceId){
  var meta = workspaceId ? WORKSPACE_PRIORITIES[workspaceId] : CURRENT_PRIORITIES;
  return (meta && meta[code]) || PRIORITY_DEFAULTS[code] || {name:code || "", color:"#98A2B3"};
}
function priName(code, workspaceId){ return priMeta(code, workspaceId).name; }
function priColor(code, workspaceId){ return priMeta(code, workspaceId).color; }
function priTagHTML(code, workspaceId, dotOnly){
  var p = code || "P2";
  return '<span class="pdot ' + esc(p) + '" style="--p-c:' + esc(priColor(p, workspaceId)) + '"><i></i>' +
    (dotOnly ? "" : esc(priName(p, workspaceId))) + '</span>';
}
CURRENT_PRIORITIES = buildPriorityMeta();
var PALETTE = ["#2563EB","#12B76A","#F79009","#F04438","#7A5AF8","#0E9384","#DD2590","#98A2B3"];
var AVATAR_COLORS = PALETTE.slice();
var CAT_DEFAULT_COLOR = "#98A2B3";
var BACKUP_NAME = "hourglass-backup.json";
var DOC_TYPES = [
  {id:"requirement", name:"需求文档"},
  {id:"technical", name:"技术方案"},
  {id:"acceptance", name:"测试验收"},
  {id:"other", name:"其他"}
];
function docTypeName(type){
  var item = DOC_TYPES.find(function(t){ return t.id === type; });
  return item ? item.name : (type || "其他");
}
var REQ_STATUS = [
  {id:"active", name:"进行中"},
  {id:"done",   name:"已交付"},
  {id:"hold",   name:"已搁置"}
];
function startOfDay(d){ return GS.startOfDay(d); }
function addDays(d, n){ return GS.addDays(d, n); }
function addWorkdays(from, n){
  var d = startOfDay(from), left = Number(n) || 0;
  while(left > 0){
    d = addDays(d, 1);
    var w = d.getDay();
    if(w !== 0 && w !== 6) left--;
  }
  return d;
}
function duePresetDate(v){
  if(v === "" || v == null) return null;
  if(v === "w5") return iso(addWorkdays(rt.TODAY, 5));
  return iso(addDays(rt.TODAY, Number(v)));
}
function startPresetDate(v){
  if(v === "" || v == null) return null;
  if(v === "week"){
    var w = rt.TODAY.getDay();
    if(w === 0) w = 7;
    return iso(addDays(rt.TODAY, 1 - w));
  }
  return iso(addDays(rt.TODAY, Number(v)));
}
function iso(d){ return GS.iso(d); }
function pad2(n){ return GS.pad2(n); }
function parseDate(s){ return GS.parseDate(s); }
/* 完成时间已是分钟级 datetime：与「日期」字段比较前收敛到日，否则当天完成会被判成逾期 */
function dayKey(s){ return s ? String(s).substring(0, 10) : ""; }
function dayDiff(a, b){ return GS.dayDiff(a, b); }
function fmtMD(d){ return GS.fmtMonthDay(d); }
function fmtShortMD(d){ return GS.fmtShortMonthDay(d); }
function fmtFull(d){ return GS.fmtFullDate(d); }
function weekdayCN(d){ return d ? ("周"+"日一二三四五六".charAt(d.getDay())) : ""; }
function fmtTs(s){
  if(!s) return "";
  var d = new Date(s);
  if(isNaN(d.getTime())) return String(s);
  /* 当年只写 MM-DD，跨年补年份：同一列表里不比出年份时容易误读 */
  var md = pad2(d.getMonth()+1)+"-"+pad2(d.getDate())+" "+pad2(d.getHours())+":"+pad2(d.getMinutes());
  return d.getFullYear() === new Date().getFullYear() ? md : (d.getFullYear() + "-" + md);
}
/* 测试等待/已测时长：粗粒度到分钟/小时/天，宁可模糊也不给出假精确 */
function spanText(from, to){
  if(!from || !to) return "";
  var a = new Date(from), b = new Date(to);
  if(isNaN(a.getTime()) || isNaN(b.getTime())) return "";
  var mins = Math.max(0, Math.floor((b.getTime() - a.getTime()) / 60000));
  if(mins < 1) return "刚刚";
  if(mins < 60) return mins + " 分钟";
  var hours = Math.floor(mins / 60);
  if(hours < 24) return hours + " 小时";
  var days = Math.floor(hours / 24);
  return days >= 7 ? Math.floor(days / 7) + " 周" : days + " 天";
}
function elapsedText(from){
  return from ? spanText(from, new Date()) : "";
}
/* Task 的版本关系只接受数组；null 保存语义由调用方保留。 */
function normalizedIds(ids){
  return Array.isArray(ids) ? Array.from(new Set(ids.filter(function(id){ return typeof id === "string" && id.trim(); }))) : [];
}
function taskVersionIds(task){ return normalizedIds((task || {}).versionIds); }
function taskVersionsText(task){
  var names = Array.isArray((task || {}).versionNames) ? task.versionNames.filter(function(n){ return typeof n === "string" && n; }) : [];
  return (names.length ? names : taskVersionIds(task)).join("、");
}
function sameIds(a, b){ return JSON.stringify(normalizedIds(a).sort()) === JSON.stringify(normalizedIds(b).sort()); }
/* 关联纯文本 → 可点跳转按钮：只产出 markup（保持本模块无 DOM、无请求）。
   跳转由 core/task-actions 的捕获阶段全局委托接现成 open* 助手完成，先于行级「开抽屉」委托命中。
   空 id 回落纯文本，避免渲染死链；按钮原生支持回车/空格。 */
var ASSOC_JUMP_NAME = { project:"项目", version:"版本", branch:"分支", demand:"需求", task:"工作项", case:"用例", doc:"文档" };
function assocLinkHTML(kind, id, label, opts){
  var o = opts || {};
  var text = esc(label == null ? "" : String(label));
  if(!id) return o.plain != null ? o.plain : (text || "—");
  var attrs = ' data-jump-' + kind + '="' + esc(id) + '"';
  if(o.req) attrs += ' data-jump-req="' + esc(o.req) + '"';
  var title = o.title || ("打开" + (ASSOC_JUMP_NAME[kind] || "详情") + "：" + (label || id));
  return '<button type="button" class="assoc-link' + (o.cls ? " " + o.cls : "") + '"' + attrs +
    ' title="' + esc(title) + '" aria-label="' + esc(title) + '">' + (o.html != null ? o.html : text) + '</button>';
}
/* 版本关联：名称缺失说明 version_task 指向的版本已不存在（版本表 LEFT JOIN 未命中）。
   此时回落不可点占位，避免把原始 id 渲染成点击后无目标的死链；有名称仍走 assocLinkHTML。 */
function versionLinkHTML(id, name, opts){
  var o = opts || {};
  if(!id) return o.plain != null ? o.plain : (name ? esc(name) : "—");
  if(name) return assocLinkHTML("version", id, name, o);
  return '<span class="assoc-dangling" title="关联版本已删除或不可见">已删除版本</span>';
}
function taskVersionLinksHTML(task, reqId){
  var ids = taskVersionIds(task);
  if(!ids.length) return "待规划";
  var names = Array.isArray((task || {}).versionNames) ? task.versionNames : [];
  return ids.map(function(id, i){ return versionLinkHTML(id, names[i], {req:reqId}); }).join("、");
}
function selectedVersionIds(select){
  if(!select) return [];
  var retained = [];
  try{ retained = normalizedIds(JSON.parse((select.dataset || {}).retainedIds || '[]')); }catch(ex){ /* 无保留项 */ }
  return normalizedIds(retained.concat(Array.from(select.options).filter(function(o){ return o.selected && o.value; }).map(function(o){ return o.value; })));
}
function fmtReleaseTime(s){
  if(!s) return "—";
  if(/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return String(s);
  var d = new Date(s);
  if(isNaN(d.getTime())) return String(s);
  return d.getFullYear() + "-" + pad2(d.getMonth()+1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
}
/* 分钟级时间戳：yyyy-MM-dd HH:mm；只有日期的历史值原样显示，不补一个假的 00:00 */
function fmtMinute(s){
  if(!s) return "";
  var str = String(s);
  if(/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  var d = new Date(str);
  if(isNaN(d.getTime())) return str;
  return d.getFullYear() + "-" + pad2(d.getMonth()+1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
}
function localDatetime(s){
  var d = s ? new Date(s) : new Date();
  if(isNaN(d.getTime())) return "";
  return d.getFullYear() + "-" + pad2(d.getMonth()+1) + "-" + pad2(d.getDate()) + "T" + pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
}
var PUB_STATE_META = {effective:["生产生效", "tag-success"], partial:["生产部分生效", "tag-neutral"], rolled_back:["生产已回滚", "tag-neutral"], unknown:["生产覆盖未知", "tag-neutral"]};
/* 各列表筛选与徽标同源的「已发布」判定：任一正式记录事实或人工补录都算 */
function taskIsPublished(task){
  if(!task) return false;
  return !!(task.publishedAt || task.everPublished === true || task.manualPublished === true
    || (task.publicationState && task.publicationState !== "unpublished")
    || (Array.isArray(task.publicationTargets) && task.publicationTargets.length));
}
function taskPublicationHTML(task){
  if(!task) return "";
  var meta = PUB_STATE_META[task.publicationState || "unpublished"];
  var html = meta ? '<span class="tag task-published-badge ' + meta[1] + '" title="仅来自正式生产发布记录">' + meta[0] + '</span>' : "";
  if(task.everPublished === true) html += '<span class="tag tag-neutral" title="历史发布事实，不代表当前生产生效">曾生产发布</span>';
  /* 人工标记只补录「有没有发布过」，不提供生产生效证据：正式记录存在时不重复出徽标 */
  if(task.manualPublished === true && !meta && task.everPublished !== true){
    var tip = "人工补录的历史发布事实" + (task.manualPublishedAt ? "（" + esc(task.manualPublishedAt) + "）" : "")
      + (task.manualJudgeName ? " · " + esc(task.manualJudgeName) : "")
      + (task.manualJudgeReason ? "：" + esc(task.manualJudgeReason) : "")
      + "；不代表当前生产生效，也不参与需求交付统计";
    html += '<span class="tag tag-neutral" title="' + tip + '">已发布（人工）</span>';
  }
  return html;
}
/* 纯文本版：导出/复制到表格时用，口径与徽标完全一致 */
function taskPublicationText(task){
  if(!task) return "未发布";
  var meta = PUB_STATE_META[task.publicationState || "unpublished"];
  if(meta) return meta[0];
  if(task.everPublished === true) return "曾生产发布";
  if(task.manualPublished === true) return "已发布（人工）";
  return "未发布";
}
function releaseEnvironmentName(env){ return {production:"生产", staging:"预发布", test:"测试"}[env] || env || "未记录环境"; }
function releaseOperationName(op){ return {deploy:"部署", publish:"发布", redeploy:"重部署", rollback:"回滚"}[op] || op || "未记录操作"; }
function releasePlanTime(record){
  if(record.plannedAt) return record.plannedAt;
  var plan = record.planSnapshot;
  try{ if(typeof plan === "string") plan = JSON.parse(plan); }catch(ex){ return null; }
  return plan && typeof plan === "object" ? plan.plannedAt || null : null;
}
/* 项目内编号：未取号返回空串，由调用方回退显示原 ID，不编造编号 */
function noText(prefix, no){
  var n = Number(no) || 0;
  if(n <= 0) return "";
  var s = String(n);
  while(s.length < 3) s = "0" + s;
  return prefix + "-" + s;
}
function itemNoText(no){ return noText("WI", no); }
function releaseNoText(no){ return noText("REL", no); }
function demandNoText(no){ return noText("DM", no); }
function releasePlanNoText(no){ return noText("PL", no); }
function releaseSnapshotObject(record){
  var plan = record && record.planSnapshot;
  if(typeof plan === "string"){ try{ plan = JSON.parse(plan); }catch(ex){ return null; } }
  return plan && typeof plan === "object" ? plan : null;
}
/* 冻结证据只读展示：历史记录不随之后用例结果变化，因此不提供重算入口 */
function releaseEvidenceHTML(record){
  var plan = releaseSnapshotObject(record), ev = plan && plan.testEvidence;
  if(!ev) return "";
  var policy = {strict:"严格", standard:"标准", loose:"宽松"}[ev.policy] || ev.policy || "标准";
  var verdict = ev.verdict === "block" ? ["有阻断项", "tag-danger"] : ev.verdict === "warn" ? ["有提醒", "tag-warning"] : ["通过", "tag-success"];
  var lines = [];
  if(ev.requiredTotal != null) lines.push("发布必测 " + (ev.requiredTotal || 0) + " 条：通过 " + (ev.requiredPassed || 0) + "，失败 / 阻塞 " + (ev.requiredFailed || 0) + "，未执行 / 跳过 " + (ev.requiredUntested || 0));
  if(ev.caseTotal != null) lines.push("测试计划用例 " + (ev.caseTotal || 0) + " 条：已执行 " + (ev.caseExecuted || 0) + "，通过 " + (ev.casePassed || 0) + "，失败 " + (ev.caseFailed || 0) + "，阻塞 " + (ev.caseBlocked || 0) + "，跳过 " + (ev.caseSkipped || 0) + "，未执行 " + (ev.caseUntested || 0));
  if(ev.demandsTotal != null || ev.workItemsTotal != null){
    var coverage = (!ev.demandsTotal && !ev.workItemsTotal)
      ? "本版本范围：当时还没有纳入版本的需求或工作项"
      : "本版本范围：需求级覆盖 " + (ev.demandsCovered || 0) + "/" + (ev.demandsTotal || 0) + " · 工作项级覆盖 " + (ev.workItemsCovered || 0) + "/" + (ev.workItemsTotal || 0);
    if(ev.planLinked === false) coverage += "（未关联发布计划，按本版本全部测试计划核对）";
    lines.push(coverage);
  }
  var cases = Array.isArray(ev.requiredCases) ? ev.requiredCases : [];
  var sets = Array.isArray(ev.caseSets) ? ev.caseSets : [];
  var setCell = function(v){ return esc(String(v == null ? 0 : v)); };
  return '<div class="release-evidence"><p class="release-text"><b>发布检查（已冻结）</b> <span class="tag ' + verdict[1] + '">' + verdict[0] + '</span> 策略：' + esc(policy) + ' · 检查于 ' + esc(fmtReleaseTime(ev.checkedAt)) + '</p>'
    + (lines.length ? '<p class="hint">' + lines.map(esc).join('<br>') + '</p>' : "")
    + (Array.isArray(ev.blockers) && ev.blockers.length ? '<p class="release-error">阻断：' + ev.blockers.map(esc).join("；") + '</p>' : "")
    + (Array.isArray(ev.reminders) && ev.reminders.length ? '<p class="hint">提醒：' + ev.reminders.map(esc).join("；") + '</p>' : "")
    + (cases.length ? '<div class="tbl-wrap"><table class="phase-tbl"><thead><tr><th>未通过的发布必测用例</th><th>需求</th><th>结果</th></tr></thead><tbody>'
      + cases.map(function(c){ return '<tr><td>' + esc(c.caseNo || c.caseId || "") + '<br>' + esc(c.title || "—") + '</td><td>' + esc(c.demandTitle || "—") + '</td><td>' + esc(c.result === "untested" ? "未执行" : c.result === "blocked" ? "阻塞" : c.result === "failed" ? "失败" : c.result || "—") + '</td></tr>'; }).join("")
      + '</tbody></table></div>' : "")
    + (sets.length ? '<p class="release-text">团队共享分组 ' + sets.length + ' 个（已冻结）· 只呈现结果分布，不改变当时的阻断判定</p>'
      + '<div class="tbl-wrap"><table class="phase-tbl"><thead><tr><th>分组</th><th>类型</th><th>条数</th><th>通过</th><th>失败</th><th>阻塞</th><th>跳过</th><th>未执行</th></tr></thead><tbody>'
      + sets.map(function(s){
        return '<tr><td>' + esc(s.name || s.id || "—") + '</td><td>' + esc(s.kind === "dynamic" ? "动态收录" : "手工挑选") + '</td>'
          + '<td>' + setCell(s.total) + '</td><td>' + setCell(s.passed) + '</td><td>' + setCell(s.failed) + '</td>'
          + '<td>' + setCell(s.blocked) + '</td><td>' + setCell(s.skipped) + '</td><td>' + setCell(s.untested) + '</td></tr>';
      }).join("")
      + '</tbody></table></div>'
      + '<p class="hint">分组间成员可重叠，条数不能相加当总数；指定成员 / 仅自己可见的分组不进证据。</p>' : "")
    + '</div>';
}
/* 工作项深链：相对 hash，不绑 origin / 部署路径，复制到地址栏或新标签页都能定位 */
function taskHref(id){
  return "#/board?task=" + encodeURIComponent(id);
}
function releaseSnapshotHTML(record, taskId){
  return '<details class="release-record"><summary><span class="tag ' + (record.result === "success" ? "tag-success" : "tag-neutral") + '">' + esc(record.result === "success" ? "成功" : record.result === "failed" ? "失败" : record.result || "未记录结果") + '</span> ' + esc(releaseEnvironmentName(record.environment)) + ' · ' + esc(releaseOperationName(record.operation)) + ' · ' + esc(fmtReleaseTime(record.occurredAt)) + ' · ' + esc(record.versionName || record.versionId || "") + '</summary>'
    + releaseSnapshotBodyHTML(record, taskId) + '</details>';
}
/* 卡片版复用同一份明细；hideActions 由调用方自己放操作，避免同一组按钮出现两次 */
function releaseSnapshotBodyHTML(record, taskId, opts){
  var hideActions = !!(opts && opts.hideActions);
  var items = (record.items || []).filter(function(item){ return !taskId || item.taskId === taskId; });
  var rows = items.map(function(item){
    /* 历史导入快照（sql/73）只保留当时的需求标题，task_id 是合成的，不对应 task 表记录；
       这类行不渲染成可点链接，否则点了只会弹「工作项不存在」 */
    var historical = item.itemType === "historical";
    var taskCell = esc(itemNoText(item.taskItemNo) || item.taskId || "") + '<br>' + esc(item.title || "—")
      + (historical ? ' <span class="mini-tag">历史导入</span>' : "");
    if(!taskId && item.taskId && !historical){
      taskCell = '<a class="snap-link" href="' + esc(taskHref(item.taskId)) + '" data-task-link="' + esc(item.taskId) + '" title="打开工作项详情；Ctrl / ⌘ 点击在新标签页打开">' + taskCell + '</a>';
    }
    var demandCell = esc(demandNoText(item.demandNo) || item.demandId || "") + '<br>' + esc(item.demandTitle || "—");
    if(item.demandId){
      demandCell = '<button type="button" class="snap-link" data-snap-demand="' + esc(item.demandId) + '" title="打开需求详情">' + demandCell + '</button>';
    }
    /* 版本名在快照行里是可跳转的实体引用；summary 里保持纯文本，那是整条记录的展开开关 */
    var versionCell = versionLinkHTML(record.versionId, record.versionName, { req:record.reqId, plain:"—" });
    return '<tr><td>' + taskCell + '</td><td>' + demandCell + '</td><td>' + esc(item.ownerName || item.ownerUserId || "—") + '</td><td>' + versionCell + '</td><td>' + esc(fmtReleaseTime(item.completedAt)) + '</td><td>' + esc(item.disposition || "—") + '</td></tr>';
  }).join("");
  return '<p class="hint">记录 ' + esc(releaseNoText(record.releaseNo) || ("#" + record.id)) + ' · 计划时间 ' + esc(fmtReleaseTime(releasePlanTime(record))) + ' · 记录时间 ' + esc(fmtReleaseTime(record.recordedAt)) + '</p>'
    + '<p class="release-text">目标：' + esc(normalizedIds(record.targetKeys).join("、") || "未记录") + ' · 覆盖：' + esc(record.coverage || "unknown") + '<br>制品：' + esc(record.artifactRef || "未记录") + '<br>SHA256：' + esc(record.artifactDigest || "未记录") + '<br>记录人：' + esc(record.recordedByName || record.recordedByUserId || record.releasedByName || record.releasedBy || "未记录") + ' · 实际执行人：' + esc(record.executorName || record.executorUserId || "未记录") + '<br>关联事件：' + esc(releaseNoText(record.relatedReleaseNo) || record.relatedReleaseId || "—") + '</p>'
    + (record.notes ? '<p class="release-text">说明：' + esc(record.notes) + '</p>' : "") + (record.deviationReason ? '<p class="release-text">未按计划发布的原因：' + esc(record.deviationReason) + '</p>' : "") + (record.failureReason ? '<p class="release-error">失败原因：' + esc(record.failureReason) + '</p>' : "")
    + releaseEvidenceHTML(record)
    + (!taskId && !hideActions ? '<button class="btn sm" type="button" data-release-export="' + esc(record.id) + '">导出快照 CSV</button> '
      + '<button class="btn sm" type="button" data-release-delivery="' + esc(record.id) + '" data-release-delivery-version="' + esc(record.versionId || "") + '" title="以这条发布记录为依据生成一页式交付报告">交付报告</button>' : "")
    + '<div class="tbl-wrap"><table class="phase-tbl"><thead><tr><th>工作项快照</th><th>需求快照</th><th>负责人快照</th><th>实际记录版本</th><th>完成时间</th><th>处理结果</th></tr></thead><tbody>' + (rows || '<tr><td colspan="6">未留工作项快照</td></tr>') + '</tbody></table></div>';
}
function fmtMinutes(total){
  var m = Number(total) || 0;
  if(m < 60) return m + " 分钟";
  var h = Math.floor(m/60), rest = m % 60;
  return h + " 小时" + (rest ? (" " + rest + " 分") : "");
}
function fmtMinutesShort(total){
  var m = Number(total) || 0;
  if(!m) return "—";
  if(m < 60) return m + "m";
  var h = Math.floor(m/60), rest = m % 60;
  return h + "h" + (rest ? (rest + "m") : "");
}
function fmtElapsed(total){
  var m = Number(total) || 0;
  return m < 1 ? "0m" : fmtMinutesShort(m);
}
/* 图表纵轴：把最大值抬到 4 等分的整齐刻度，避免出现 7.3 这类不可读刻度 */
function axisTicks(maxValue){
  var v = Math.max(1, Math.ceil(Number(maxValue) || 0));
  var mag = 1, steps = [1, 2, 5];
  while(true){
    for(var i = 0; i < steps.length; i++){
      var step = steps[i] * mag;
      if(step * 4 >= v) return { max: step * 4, step: step };
    }
    mag *= 10;
  }
}
function fmtSize(bytes){
  var b = Number(bytes) || 0;
  if(b < 1024) return b + " B";
  if(b < 1024*1024) return (b/1024).toFixed(0) + " KB";
  return (b/1024/1024).toFixed(1) + " MB";
}
function typeName(itemType){
  return { story:"用户故事", task:"任务", bug:"缺陷", epic:"史诗" }[itemType || "task"] || "任务";
}
/* 工作项类型徽标：task 是默认类型不亮徽标，避免满屏噪音 */
function typeBadgeHTML(itemType){
  var cls = { story:"type-story", bug:"type-bug", epic:"type-epic" }[itemType];
  if(!cls) return "";
  return '<span class="mini-tag ' + cls + '">' + typeName(itemType) + '</span>';
}
var SEVERITY_LABELS = { blocker:"致命", critical:"严重", major:"一般", minor:"轻微" };
function severityBadgeHTML(severity){
  if(!severity) return "";
  /* 空间自定义严重度按原值展示，样式回落到中性 sev-custom */
  var known = !!SEVERITY_LABELS[severity];
  return '<span class="mini-tag ' + (known ? "sev-" + severity : "sev-custom") + '">'
    + esc(known ? SEVERITY_LABELS[severity] : severity) + '</span>';
}
/* 工作项类型的通用敏捷定义（「工作项类型」旁 ! 说明弹层的文案源） */
var ITEM_TYPE_DESCS = [
  { key:"task",  desc:"具体的工作单元，通常由需求/故事拆解而来，粒度小（约 1–2 天），面向执行" },
  { key:"story", desc:"从用户视角描述的一条功能需求，惯用格式「作为〈角色〉，我希望〈功能〉，以便〈价值〉」，一个迭代内可交付" },
  { key:"bug",   desc:"已交付功能与预期行为不符的问题，来自测试或使用反馈，需修复并验证" },
  { key:"epic",  desc:"大粒度需求集合，即通用的 Epic 概念；一个迭代内做不完，需拆解为多个用户故事/任务后再排期" }
];
function itemTypeInfoHTML(){
  var badgeCls = { story:"type-story", bug:"type-bug", epic:"type-epic" };
  return '<div class="menu-title">类型区别说明</div><div class="type-help-list">' +
    ITEM_TYPE_DESCS.map(function(o){
      var cls = badgeCls[o.key] || "mute";
      return '<div class="type-help-row"><span class="mini-tag ' + cls + '">' + typeName(o.key) + '</span>' +
        '<span class="type-help-desc">' + esc(o.desc) + '</span></div>';
    }).join("") + '</div>';
}
/* 版本与首版/迭代的区分口径：抽屉「计划版本」和版本页顶部共用同一份说明 */
function versionPhaseInfoHTML(){
  return '<div class="menu-title">版本与首版 / 迭代</div><div class="type-help-list">' +
    '<div class="type-help-row"><span class="mini-tag type-story">版本</span>' +
      '<span class="type-help-desc">显式多选。一个工作项可同时关联多个版本；增减当前版本不会移走其他关联，全部取消即「待规划」。需求目标版本是独立的排期身份。已有成功正式（生产）发布的版本内容只读，工作项仍可有因关联其他活动版本；执行状态与生产发布事实独立。</span></div>' +
    '<div class="type-help-row"><span class="mini-tag type-epic">首版 / 迭代</span>' +
      '<span class="type-help-desc">不是可选项，也不单独存表。系统按项目的「首版上线日」实时归组：完成日（未完成取开始日，再取截止日）不晚于上线日算首版，晚于上线日算迭代；未标记上线日时全部算首版。</span></div>' +
    '<div class="type-help-row"><span class="mini-tag mute">关系</span>' +
      '<span class="type-help-desc">版本和阶段是两个维度：工作项可以属于 V1.1，但完成日在首版上线前，阶段仍算首版。首版上线日由空间主在「版本 &gt; 按阶段」标记。</span></div>' +
    '</div>';
}
/* 需求池甘特的计算口径：甘特页「?」说明弹层的文案源 */
function demandGanttInfoHTML(){
  var stages = [
    ["review", "评审", "需求创建 → 最后一次评审通过；待评审算到今天，评审不通过关闭停在最后一次拒绝", "区间"],
    ["plan", "排期", "评审通过 → 最后一次排期或调期决定；撤排后这段历史仍保留", "区间或单点"],
    ["design", "设计", "关联文档最早创建 → 最晚发布；还有文档未发布就画到今天并标「+」", "区间"],
    ["dev", "开发", "工作项首次离开「待处理」或首次计时 → 最后一个工作项完成；计划开始日不参与", "区间"],
    ["test", "测试", "工作项「开始测试 → 测试结束」窗口，取最早开始、最晚结束；与阶段工时同一口径，用例执行只参与完成判定", "区间"],
    ["complete", "完成", "工作项全部完成且用例无未执行、未通过时，取开发与测试较晚的收口日", "单点"],
    ["release", "发布", "成功生产发布记录中的本需求快照，不按目标版本日期推算", "单点或短条"]
  ];
  return '<div class="menu-title">需求池甘特 · 阶段口径</div>' +
    '<div class="demg-help-stages">' +
      stages.map(function(s){
        return '<div class="demg-help-row">' +
          '<i class="demg-legend-dot st-' + s[0] + '"></i>' +
          '<b class="demg-help-name">' + s[1] + '</b>' +
          '<span class="demg-help-method">' + s[2] + '</span>' +
          '<em class="demg-help-form">' + s[3] + '</em>' +
        '</div>';
      }).join("") +
    '</div>' +
    '<div class="type-help-list demg-help-rules">' +
      '<div class="type-help-row"><span class="mini-tag type-story">缺失不补</span>' +
        '<span class="type-help-desc">没有记录就不画，也不补 0 天；相邻阶段之间没有记录覆盖的日期画虚线缺口；最后一段结束到今天仍缺记录时，按卡点标出「已排期未开工 / 未执行用例 / 待发布」。</span></div>' +
      '<div class="type-help-row"><span class="mini-tag mute">天数口径</span>' +
        '<span class="type-help-desc">条形标注的是阶段首尾的自然日天数，含周末和中间缺口，不是投入工时；进行中显示「N 天+」，不随缩放或可视范围裁剪。条形太窄时不标，悬停可看完整起止与天数。</span></div>' +
      '<div class="type-help-row"><span class="mini-tag type-bug">并行与取消</span>' +
        '<span class="type-help-desc">时间重叠的阶段自动上下分层；已关闭的需求工作阶段停在关闭日，不再往今天生长，既有发布事实仍保留。</span></div>' +
      '<div class="type-help-row"><span class="mini-tag type-epic">范围与计划</span>' +
        '<span class="type-help-desc">默认自动适配已加载需求并包含今天，甘特按页加载，加载越多范围越宽；跨度超过 2 年切到按月查看。左侧「计划」是计划日期，不参与阶段计算。</span></div>' +
    '</div>';
}
function recurLabel(type){
  if(type === "daily") return "每天";
  if(type === "weekly") return "每周";
  if(type === "monthly") return "每月";
  return "";
}
function mdLite(text){
  if(!text) return "";
  var s = esc(text);
  s = s.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  return s;
}
function avatarColor(name){
  name = name || "?";
  var h = 0;
  for(var i = 0; i < name.length; i++) h = (h*31 + name.charCodeAt(i)) % 9973;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
function avatarColorIndex(name){
  name = name || "?";
  var h = 0;
  for(var i = 0; i < name.length; i++) h = (h*31 + name.charCodeAt(i)) % 9973;
  return (h % 8) + 1;
}
function initial(name){ return name ? String(name).charAt(0) : "?"; }
function avatarHTML(name, cls){
  var idx = avatarColorIndex(name);
  return '<span class="avatar avatar-c' + idx + (cls ? " " + cls : "") + '" aria-hidden="true">' +
    esc(initial(name)) + '</span>';
}
/* 终态「已取消」不落 board_column 配置表，但抽屉状态胶囊、卡片菜单与操作日志仍要显示它的名称与颜色 */
var CANCELED_COL = { id:"canceled", name:"已取消", color:"#8a8f98", processingRule:"canceled", terminal:true };
function colMeta(id){
  if(id === "canceled") return CANCELED_COL;
  for(var i = 0; i < COLUMNS.length; i++) if(COLUMNS[i].id === id) return COLUMNS[i];
  return null;
}
function colName(id){
  var c = colMeta(id);
  return c ? c.name : id;
}
function reqStatusName(id){
  for(var i = 0; i < REQ_STATUS.length; i++) if(REQ_STATUS[i].id === id) return REQ_STATUS[i].name;
  return "进行中";
}
/* ---------- 状态 → 名称与色调的单一映射（P2-11） ----------
   版本与发布计划的状态色此前散落在 phase.js / version.js 多处：phase.js 用了未定义的
   tag-neutral（回落到基础 .tag 灰底），version.js 用 ghost（描边）——同名状态两种观感。
   统一收敛到这里：安静 / 终态（计划中 / 已关闭 / 已取消 / 草稿）用 ghost，进行中 / 就绪用
   tag-info，已发布 / 已完成用 tag-success。各视图只调这里的 helper，不再各自维护映射。 */
var VERSION_STATUS_META = {
  planned:  { name:"计划中", tone:"ghost" },
  active:   { name:"进行中", tone:"tag-info" },
  released: { name:"已发布", tone:"tag-success" },
  closed:   { name:"已关闭", tone:"ghost" },
  canceled: { name:"已取消", tone:"ghost" }
};
var PLAN_STATUS_META = {
  draft:     { name:"草稿",   tone:"ghost" },
  ready:     { name:"就绪",   tone:"tag-info" },
  completed: { name:"已完成", tone:"tag-success" },
  canceled:  { name:"已取消", tone:"ghost" }
};
function versionStatusName(st){ return (VERSION_STATUS_META[st] || {}).name || st || "—"; }
function versionStatusTone(st){ return (VERSION_STATUS_META[st] || {}).tone || "ghost"; }
function versionStatusTagHTML(st){ return '<span class="tag ' + versionStatusTone(st) + '">' + esc(versionStatusName(st)) + '</span>'; }
function planStatusName(st){ return (PLAN_STATUS_META[st] || {}).name || st || "—"; }
function planStatusTone(st){ return (PLAN_STATUS_META[st] || {}).tone || "ghost"; }
function planStatusTagHTML(st){ return '<span class="tag ' + planStatusTone(st) + '">' + esc(planStatusName(st)) + '</span>'; }
function hexToRgb(hex){
  var h = String(hex || "").replace("#","");
  if(h.length === 3) h = h.charAt(0)+h.charAt(0)+h.charAt(1)+h.charAt(1)+h.charAt(2)+h.charAt(2);
  if(!/^[0-9a-fA-F]{6}$/.test(h)) return {r:152,g:162,b:179};
  return {r:parseInt(h.substr(0,2),16), g:parseInt(h.substr(2,2),16), b:parseInt(h.substr(4,2),16)};
}
function rgbaOf(hex, a){ var c = hexToRgb(hex); return "rgba("+c.r+","+c.g+","+c.b+","+a+")"; }

/* 只认白名单标签，别把历史纯文本里的 "<TBD>" 之类误判成 HTML——
   旧描述是纯文本，误判会让尖括号里的内容被当标签吞掉。 */
var HTML_TAG_RE = /<(?:p|div|br|span|b|strong|i|em|u|s|strike|sub|sup|ul|ol|li|a|img|font)(?:\s[^<>]*)?\/?>/i;
function isHtml(str){ return typeof str === "string" && HTML_TAG_RE.test(str.trim()); }
function stripHtmlTags(html){ return String(html || "").replace(/<[^>]+>/g, " "); }

/**
 * 任务描述在卡片/列表等紧凑场景下按纯文本展示。
 * 若后端已存 HTML，则剥离标签后返回；历史纯文本原样返回。
 */
function taskDescText(desc, maxLen){
  if(!desc) return "";
  var text = isHtml(desc) ? stripHtmlTags(desc) : desc;
  text = text.replace(/\s+/g, " ").trim();
  if(maxLen && text.length > maxLen) text = text.substring(0, maxLen) + "…";
  return text;
}

export { isHtml, normalizedIds, taskVersionIds, taskVersionsText, assocLinkHTML, versionLinkHTML, taskVersionLinksHTML, sameIds, selectedVersionIds, taskPublicationHTML, taskPublicationText, taskIsPublished, fmtReleaseTime, localDatetime, releaseEnvironmentName, releaseOperationName, releasePlanTime, releaseSnapshotHTML, releaseSnapshotBodyHTML, taskHref, itemNoText, releaseNoText, demandNoText, releasePlanNoText, BACKUP_NAME, CAT_DEFAULT_COLOR, COLUMNS, COL_INDEX, DOC_TYPES, ITEM_TYPE_DESCS, PALETTE, PRIORITIES, SEVERITY_LABELS, VERSION_STATUS_META, PLAN_STATUS_META, demandGanttInfoHTML, docTypeName, addDays, avatarColor, avatarColorIndex, avatarHTML, axisTicks, colMeta, colName, dayDiff, dayKey, duePresetDate, elapsedText, spanText, fmtElapsed, fmtFull, fmtMD, fmtMinute, fmtMinutes, fmtMinutesShort, fmtShortMD, fmtSize, fmtTs, initial, iso, itemTypeInfoHTML, mdLite, pad2, parseDate, planStatusName, planStatusTagHTML, planStatusTone, priColor, priName, priTagHTML, recurLabel, reqStatusName, rgbaOf, severityBadgeHTML, startOfDay, startPresetDate, syncColumns, syncPriorities, taskDescText, typeBadgeHTML, typeName, versionPhaseInfoHTML, versionStatusName, versionStatusTagHTML, versionStatusTone, weekdayCN };
