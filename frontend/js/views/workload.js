/* views/workload · 成员负载名册与成员工作台 */

import { API } from "../core/api.js";
import { $ } from "../core/dom.js";
import { icon } from "../core/icons.js";
import { fullscreenButtonHTML } from "../core/fullscreen.js";
import { openTaskById } from "../core/task-actions.js";
import { readAiPref, openAssistantLazy } from "../core/ai-entry.js";
import { dueState, projectGroups, projectOptionsHTML, reqNameById, reqSetId, rt, setNameById, statusBucket } from "../core/state.js";
import { loadReqs } from "./board.js";
import { companyChipHTML } from "../lib/company.js";
import { memberRoleTitles, labelFilterText, labelSelectOptions } from "../lib/member-labels.js";
import { UI, esc, toast } from "../core/ui.js";
import { assocLinkHTML, avatarHTML, fmtMinutesShort, taskIsPublished, taskPublicationHTML, taskPublicationText, typeBadgeHTML } from "../lib/format.js";
import { caliberMarkHTML, initCaliberHelp, registerHelp } from "../lib/caliber-help.js";
import { caliberHTML, downloadCsv, fmtDate, fmtHours, loadBarHTML, taskStatusName } from "./manager-shared.js";
import { mountSingleScope } from "../core/project-scope-selector.js";

/* 负载阈值只在这里定义：工具条状态、成员徽标与口径说明共用，避免各处出现 100/85 魔法数。
   必须放在 registerHelp 之前 —— 口径说明在模块加载时就会读取这两个值。 */
var LOAD_OVER_PCT = 100, LOAD_HOT_PCT = 85;

registerHelp({
  "workload.remaining": {
    title:"待完成预估",
    rows:[
      ["怎么算", "每个未完成工作项按 max(0, 预估 − 已计工时) 计算后求和；已超出预估的工作项按 0 计。", "ok"],
      ["只算未完成", "已完成工作项不参与；未填预估的未完成项按 0 计，可能低估实际待完成，成员工作台的「手里的工作项」会标出未填预估的项数。", "mute"],
      ["不含测试待完成", "这里只算开发负责人的待完成工时；测试负责人名下的测试待完成单列，并计入该成员的总负载。名册顶部的「合计待完成」沿用本口径，避免同一项工时被开发与测试重复累加。", "warn"],
      ["和版本页不同", "版本详情的「待完成预估」直接累加未完成项预估、不扣已投入；这里扣了已计工时，两处数字会不一样。", "warn"]
    ]
  },
  "workload.load": {
    title:"负载",
    rows:[
      ["怎么算", "（开发待完成 + 测试待完成）÷（调整后容量）。调整后容量 = 容量窗口内的真实工作日 × 每日容量；真实工作日按周一至周五扣除法定节假日，并把调休上班日算回来。每日容量取各成员自己的计时设置（每天最多计入几小时），未设置按 8h。", "ok"],
      ["调整后容量", "页面同时给出「基准容量」（只按周一至周五）和「调整后容量」（扣除法定节假日、计入调休上班日）。两者不同时，成员卡片、工作台与项目成员表会列出具体假期和调休日，避免容量变小却看不到原因。", "info"],
      ["缺口 / 余量", "缺口 = 待完成 − 调整后容量，表示到截止日前还差多少工时；余量 = 调整后容量 − 待完成，表示还有多少可排。负数是缺口，正数是余量。", "warn"],
      ["测试待完成", "测试负责人名下的待测试 / 测试中工作项，按 max(0, 测试预估 − 测试窗口内已计工时) 计算；没填测试预估按 0 计。测试窗口从开始测试到测试结束，进行中的一轮暂不结算。", "info"],
      ["容量窗口", "从今天到该成员未完成工作项（含待测试 / 测试中）的最晚截止日，按真实工作日数；没有截止日按 5 个真实工作日，至少 1 天、最多按一个月（默认 22 个工作日，可在配置文件调整）算。窗口只折算容量，不代表工作项必须在该截止日前做完。", "info"],
      ["状态阈值", "大于 " + LOAD_OVER_PCT + "% 为超载；" + LOAD_HOT_PCT + "%–" + LOAD_OVER_PCT + "% 为接近满载；低于 " + LOAD_HOT_PCT + "% 为正常；没有在手工作项时为空闲。", "warn"],
      ["已计工时", "按计时开始日期落在所选工时区间统计；本周口径换周即清零，和负载不是同一个窗口。", "mute"],
      ["工时区间", "顶部可选本周、上周、近30天、本月；区间只改变工时统计，负载与容量仍按待完成预估和截止日计算。", "info"]
    ]
  },
  "workload.status": {
    title:"成员当前状态",
    rows:[
      ["空闲 / 正常 / 接近满载 / 超载", "空闲表示当前没有未完成工作项；其余按负载阈值划分，负载按成员全部项目合并计算。", "ok"],
      ["逾期 / 被阻塞", "逾期按截止日期早于今天、且未完成也未执行结束；被阻塞取工作项当前的阻塞标记，是此刻快照。", "info"],
      ["今日已计 / 最近计时", "今日已计按计时开始日期落在今天统计；最近计时取本周或上周最后一条计时记录。", "mute"]
    ]
  },
  "workload.test": {
    title:"测试身份",
    rows:[
      ["怎么算", "按工作项的「测试负责人」统计处于待测试 / 测试中的项数；测试待完成 = max(0, 测试预估 − 测试窗口内已计工时)，并入该成员的总负载。", "ok"],
      ["已计测试", "测试窗口内（开始测试 → 测试结束）自己在这个工作项上的计时合计；窗口还开着的一轮暂不结算，所以测试待完成会保持到整轮结束。", "info"],
      ["本周测试", "他在本周对自己负责测试的工作项上的计时合计，含已完成的那部分工作项。", "info"],
      ["和手里的工作项不同", "「手里的工作项」与状态计数只含他负责开发的工作项；测试项只在测试行与测试待完成里另行统计，再并入总负载。", "warn"]
    ]
  }
});
initCaliberHelp();

/* ==================== 页面状态 ==================== */

var cache = null, seq = 0, loading = false, filterWorkspace = "";
var viewMode = "person";
var workloadFilter = { reqId:"", roleTitle:"", companyName:"", department:"", open:false }, workloadOptions = {};
var workloadReqSetIds = [];
var ui = { q:"", status:"", group:"none", sort:"load", sortDir:"desc", shown:24 };
var memberUi = { key:"", openedHere:false, taskFilter:"all", projectId:"", pub:"all", taskShown:20, logScope:"week", dayIdx:"", logShown:20, focus:"" };
/* 成员工作台内的「手里的工作项」与计时明细均走服务端分页，这里保存当前页游标 */
var memberTasks = { key:"", projectId:"", pub:"all", filter:"all", items:[], total:0, hasMore:false, loading:false, seq:0, ready:false };
var memberLogs = { key:"", logScope:"week", dayIdx:"", items:[], total:0, hasMore:false, loading:false, seq:0, ready:false };
var workloadExporting = false;
var wlAiDismissed = {};
var period = "week";
var PERIOD_OPTIONS = [["week","本周"],["last","上周"],["days30","近30天"],["month","本月"]];
var PREF_KEY = "hourglass.workload.prefs";
var LIST_PAGE = 24, TASK_PAGE = 20, LOG_PAGE = 20, GROUP_CAP = 100;
var WEEK_DAY_NAMES = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
var STATUS_ORDER = ["over", "hot", "ok", "idle"];
var STATUS_META = {
  over: { label:"超载", cls:"over" },
  hot:  { label:"接近满载", cls:"hot" },
  ok:   { label:"正常", cls:"ok" },
  idle: { label:"空闲", cls:"idle" }
};
var SORT_OPTIONS = [["load","负载"],["remaining","待完成工时"],["overdue","逾期工作项"],["name","姓名"]];
var SORT_DEFAULT_DIR = { load:"desc", remaining:"desc", overdue:"desc", name:"asc" };
function wlSortDir(){ return ui.sortDir === "asc" || ui.sortDir === "desc" ? ui.sortDir : (SORT_DEFAULT_DIR[ui.sort] || "asc"); }
var GROUP_OPTIONS = [["none","不分组"],["company","按公司"],["role","按角色"],["project","按项目"],["status","按状态"]];

function loadPrefs(){
  try{
    var raw = localStorage.getItem(PREF_KEY);
    if(!raw) return;
    var pref = JSON.parse(raw) || {};
    if(pref.mode === "person" || pref.mode === "week") viewMode = pref.mode;
    if(GROUP_OPTIONS.some(function(o){ return o[0] === pref.group; })) ui.group = pref.group;
    if(SORT_OPTIONS.some(function(o){ return o[0] === pref.sort; })) ui.sort = pref.sort;
    if(pref.sortDir === "asc" || pref.sortDir === "desc") ui.sortDir = pref.sortDir;
    if(PERIOD_OPTIONS.some(function(o){ return o[0] === pref.period; })) period = pref.period;
  }catch(e){ /* 本机偏好损坏时按默认展示 */ }
}
function savePrefs(){
  try{ localStorage.setItem(PREF_KEY, JSON.stringify({ mode:viewMode, group:ui.group, sort:ui.sort, sortDir:wlSortDir(), period:period })); }catch(e){ /* 隐私模式忽略 */ }
}
loadPrefs();

function workloadWorkspace(){ return rt.currentWs && rt.currentWs.id || ""; }
function workloadSetId(){ return workloadFilter.reqId.indexOf("set:") === 0 ? workloadFilter.reqId.slice(4) : ""; }
function workloadProjects(){
  return (rt.reqList || []).filter(function(p){
    var current = p.id === workloadFilter.reqId || workloadReqSetIds.indexOf(p.id) !== -1;
    return (!p.workspaceId || p.workspaceId === workloadWorkspace())
      && (!p.archivedAt || current);
  });
}
function workloadSetProjects(){
  var sid = workloadSetId();
  return sid ? workloadProjects().filter(function(p){ return p.setId === sid && !p.archivedAt; }) : [];
}
function syncWorkloadSetIds(){
  workloadReqSetIds = workloadSetProjects().map(function(p){ return p.id; });
  if(workloadSetId() && rt.reqsLoaded && !workloadReqSetIds.length) workloadFilter.reqId = "";
}
function mountWorkloadScope(){
  var sel = $("workloadBody") && $("workloadBody").querySelector('[data-workload-filter="reqId"]');
  if(!sel) return;
  if(sel.__scopeSelector){ sel.__scopeSelector.sync(); return; }
  sel.__scopeSelector = mountSingleScope(sel, {
    mode:"single", allValue:"", setPrefix:"set:", projects:workloadProjects, title:"选择项目范围"
  });
}
function enterWorkloadView(){
  memberUi.key = routeMemberKey();
  memberUi.openedHere = false;
  syncWorkloadPageHead();
  if(rt.reqsLoaded) loadWorkload(); else loadReqs().then(loadWorkload);
}
["ds:project-roles-changed","ds:member-company-changed","ds:member-job-title-changed","ds:member-label-options-changed","ds:member-roster-changed"].forEach(function(name){
  window.addEventListener(name,function(e){
    var d = e && e.detail || {};
    if(d.workspaceId && d.workspaceId !== workloadWorkspace()) return;
    cache = null; workloadOptions = {}; seq++;
    if(document.body.dataset.view === "workload") loadWorkload({ silent:true });
  });
});
function workloadScopeText(data){
  var scope = data.scope || {}, sid = String(scope.reqId || "").indexOf("set:") === 0 ? scope.reqId.slice(4) : "";
  var project = (rt.reqList || []).filter(function(p){ return p.id === scope.reqId; })[0];
  var scopeName = sid ? ("项目集 · " + (setNameById(sid) || sid))
    : (scope.reqId ? (project ? project.name : scope.reqId) : '全部项目');
  if(scope.reqId && project){
    var setName = setNameById(reqSetId(scope.reqId));
    if(setName) scopeName = setName + " › " + scopeName;
  }
  return '项目：' + scopeName
    + ' · 公司：' + (scope.companyName === '__unset__' ? '未设公司' : labelFilterText(scope.companyName) || '全部公司')
    + ' · 部门：' + (scope.department === '__unset__' ? '未设部门' : labelFilterText(scope.department) || '全部部门')
    + ' · 角色：' + (scope.roleTitle === '__unset__' ? '未设角色' : labelFilterText(scope.roleTitle) || '全部角色');
}

/* ==================== 工具栏与筛选 ==================== */

function periodControlHTML(){
  var range = periodRange(period);
  return '<div class="wl-period" role="group" aria-label="工时区间">'
    + '<span class="wl-period-label">工时区间</span>'
    + '<div class="seg mini">' + PERIOD_OPTIONS.map(function(o){
        return '<button type="button" data-wl-period="' + o[0] + '" aria-pressed="' + (period === o[0]) + '">' + o[1] + '</button>';
      }).join("") + '</div>'
    + '<span class="wl-period-dates">' + esc(range.from) + ' ~ ' + esc(range.to) + '</span></div>';
}
function workloadFiltersHTML(){
  syncWorkloadSetIds();
  var projectList = workloadProjects();
  var setHTML = projectGroups(projectList).filter(function(g){ return !!g.set; }).map(function(g){
    return '<option value="' + esc("set:" + g.set.id) + '"' + (workloadFilter.reqId === "set:" + g.set.id ? " selected" : "") + '>项目集 · ' + esc(g.set.name) + '</option>';
  }).join("");
  var person = viewMode === "person";
  /* 手机上筛选项收进「筛选」抽屉，首屏先给成员与 KPI */
  var active = (workloadFilter.reqId ? 1 : 0) + (workloadFilter.companyName ? 1 : 0)
    + (workloadFilter.department ? 1 : 0) + (workloadFilter.roleTitle ? 1 : 0)
    + (person && ui.q ? 1 : 0)
    + (person && ui.group !== "none" ? 1 : 0) + (person && ui.sort !== "load" ? 1 : 0);
  var open = !!workloadFilter.open;
  var fields = '<label>项目 <select class="mini-select' + (workloadFilter.reqId ? ' is-filtered' : '') + '" data-workload-filter="reqId"><option value="">全部项目</option>'
    + setHTML + projectOptionsHTML(projectList, workloadFilter.reqId) + '</select></label>'
    + '<label>公司 <select class="mini-select' + (workloadFilter.companyName ? ' is-filtered' : '') + '" data-workload-filter="companyName">' + labelSelectOptions(workloadOptions.companyNames, workloadFilter.companyName, '全部公司', '未设公司') + '</select></label>'
    + '<label>部门 <select class="mini-select' + (workloadFilter.department ? ' is-filtered' : '') + '" data-workload-filter="department">' + labelSelectOptions(workloadOptions.departmentNames, workloadFilter.department, '全部部门', '未设部门') + '</select></label>'
    + '<label>角色 <select class="mini-select' + (workloadFilter.roleTitle ? ' is-filtered' : '') + '" data-workload-filter="roleTitle">' + labelSelectOptions(workloadOptions.roleTitles, workloadFilter.roleTitle, '全部角色', '未设角色') + '</select></label>'
    + (person
      ? '<label>分组 <select class="mini-select' + (ui.group !== "none" ? ' is-filtered' : '') + '" data-wl-group>' + GROUP_OPTIONS.map(function(o){ return '<option value="' + o[0] + '"' + (o[0] === ui.group ? ' selected' : '') + '>' + o[1] + '</option>'; }).join("") + '</select></label>'
        + '<label>排序 <select class="mini-select' + (ui.sort !== "load" ? ' is-filtered' : '') + '" data-wl-sort>' + SORT_OPTIONS.map(function(o){ return '<option value="' + o[0] + '"' + (o[0] === ui.sort ? ' selected' : '') + '>' + o[1] + '</option>'; }).join("") + '</select></label>'
        + '<button class="btn sm ghost smart-sort-dir" type="button" data-wl-sortdir aria-label="切换排序方向" title="' + (wlSortDir() === "desc" ? "当前降序，点击切换为升序" : "当前升序，点击切换为降序") + '">' + (wlSortDir() === "desc" ? "↓" : "↑") + '</button>'
      : '')
    + '<button class="btn sm soft" type="button" data-workload-clear>' + icon("close", 13) + '清除筛选</button>';
  var html = '<div class="wl-filterbar' + (open ? ' is-open' : '') + '">'
    + '<button class="btn sm ghost wl-filter-toggle" type="button" data-wl-filter-toggle aria-expanded="' + (open ? 'true' : 'false') + '">'
    + icon("filter", 13) + '筛选' + (active ? '<span class="n">' + active + '</span>' : '') + '</button>'
    + '<div class="wl-filter-body"><div class="manager-label-filters">' + fields + '</div></div></div>';
  if(person){
    html = '<div class="wl-filters wl-quick">'
      + '<input type="search" class="wl-search" data-member-search value="' + esc(ui.q) + '" placeholder="搜索成员、公司、角色或项目…" aria-label="搜索成员">'
      + '</div>' + html + periodControlHTML();
  }
  return html;
}
function workloadPageActionsHTML(){
  var disabled = loading || !cache ? ' disabled' : '';
  return '<button class="btn" type="button" data-workload-portfolio title="回到组合概览看全周期超载">' + icon("stats", 14) + '看全周期</button>'
    + '<button class="btn" type="button" data-load-export' + disabled + '>' + icon("download", 14) + '导出 CSV</button>'
    + fullscreenButtonHTML();
}
/* 页头按原型：H1=成员负载，导出与全屏在标题行右端；手机页头折叠时退回工具条按钮。
   副标题写明当前工时窗口与负载口径 —— 同一页上两种时间口径最容易混。 */
function syncWorkloadPageHead(){
  if(document.body.dataset.view !== "workload") return;
  var title = $("pageTitleText"), sub = $("pageSub"), acts = $("pageActions"), nw = $("newWrap");
  var range = periodRange(period);
  if(title) title.textContent = "成员负载";
  if(sub) sub.textContent = "工时 " + range.label + " " + fmtDate(range.from) + "–" + fmtDate(range.to) + " · 负载按未完成工时 ÷ 至最晚截止日产能（全周期）";
  if(acts){ acts.innerHTML = workloadPageActionsHTML(); acts.hidden = false; }
  if(nw) nw.hidden = true;
  document.title = "成员负载 · 沙漏";
}
function workloadToolbar(){
  /* 页头 h1 已经是「成员负载」：面板里不再重复一次同名标题 */
  var disabled = loading || !cache ? ' disabled' : '';
  return '<div class="manager-toolbar manager-tools-card wl-tools"><div class="wl-tools-head"><div class="seg mini wl-mode">'
    + '<button type="button" data-load-mode="person" aria-pressed="' + (viewMode === 'person') + '"' + disabled + '>按人</button>'
    + '<button type="button" data-load-mode="week" aria-pressed="' + (viewMode === 'week') + '"' + disabled + '>按周</button>'
    + '</div><div class="manager-actions manager-actions-mobile">'
    + '<button class="btn sm" type="button" data-workload-portfolio>' + icon("stats", 13) + ' 看全周期</button>'
    + '<button class="btn sm" type="button" data-load-export' + disabled + '>' + icon("download", 13) + ' 导出当前范围 CSV</button>'
    + fullscreenButtonHTML() + '</div></div>' + workloadFiltersHTML() + '</div>';
}
function mergeWorkloadRows(rows, key){
  var map = Object.create(null), out = [];
  (rows || []).forEach(function(row){
    var id = String(row && (row.id || row.key || row.reqId || row.date || row.title) || "");
    if(!map[id]){ map[id] = Object.assign({}, row); out.push(map[id]); return; }
    var target = map[id];
    Object.keys(row || {}).forEach(function(k){
      var value = row[k];
      if(value == null) return;
      if(Array.isArray(value)) target[k] = (target[k] || []).concat(value);
      else if(typeof value === "number" && typeof target[k] === "number") target[k] += value;
      else target[k] = value;
    });
  });
  return out;
}
function mergeWorkloadOptions(parts){
  var out = {};
  parts.forEach(function(part){
    var options = part.filterOptions || {};
    Object.keys(options).forEach(function(key){
      if(Array.isArray(options[key])) out[key] = (out[key] || []).concat(options[key]);
      else out[key] = options[key];
    });
  });
  Object.keys(out).forEach(function(key){
    if(Array.isArray(out[key])) out[key] = out[key].filter(function(v,i,a){ return a.indexOf(v) === i; });
  });
  return out;
}
function mergeCountsInto(target, source){
  if(!source) return target || {};
  if(!target) target = {};
  ["open","doing","backlog","ended","overdue","blocked","unestimated"].forEach(function(k){
    target[k] = (Number(target[k]) || 0) + (Number(source[k]) || 0);
  });
  if(source.latestDue && (!target.latestDue || source.latestDue > target.latestDue)) target.latestDue = source.latestDue;
  return target;
}
function mergeWorkloadData(parts){
  if(parts.length === 1) return parts[0];
  var base = Object.assign({}, parts[0]), memberMap = Object.create(null), members = [];
  parts.forEach(function(part){
    (part.members || []).forEach(function(m){
      var key = m.key || m.userId || m.id || m.name;
      if(!memberMap[key]){ memberMap[key] = Object.assign({},m); members.push(memberMap[key]); return; }
      var target = memberMap[key];
      ["remainingMinutes","testRemainingMinutes","loadRemainingMinutes","weekMinutes","lastWeekMinutes","rangeMinutes","testWeekMinutes","taskTotal","weekLogTotal","lastWeekLogTotal"].forEach(function(k){
        target[k] = (Number(target[k]) || 0) + (Number(m[k]) || 0);
      });
      ["tasks","testTaskRefs"].forEach(function(k){ target[k] = (target[k] || []).concat(m[k] || []); });
      target.tasks = mergeWorkloadRows(target.tasks,"id");
      target.testTaskRefs = mergeWorkloadRows(target.testTaskRefs,"id");
      ["weekLogs","lastWeekLogs"].forEach(function(k){
        target[k] = mergeWorkloadRows((target[k] || []).concat(m[k] || []),"id");
      });
      ["taskCounts","taskCountsPublished","taskCountsUnpublished","ungroupedCounts"].forEach(function(k){
        if(m[k] || target[k]) target[k] = mergeCountsInto(Object.assign({}, target[k] || {}), m[k]);
      });
      ["weekDayCounts","lastWeekDayCounts"].forEach(function(k){
        var left = target[k] || [], right = m[k] || [];
        target[k] = Array.from({ length:Math.max(left.length,right.length) },function(_,i){
          return (Number(left[i]) || 0) + (Number(right[i]) || 0);
        });
      });
      if(m.lastLogDate && (!target.lastLogDate || m.lastLogDate > target.lastLogDate)) target.lastLogDate = m.lastLogDate;
      var leftDays = target.dayMinutes || [], rightDays = m.dayMinutes || [];
      target.dayMinutes = Array.from({ length:Math.max(leftDays.length,rightDays.length) },function(_,i){
        return (Number(leftDays[i]) || 0) + (Number(rightDays[i]) || 0);
      });
      var leftLast = target.lastWeekDayMinutes || [], rightLast = m.lastWeekDayMinutes || [];
      target.lastWeekDayMinutes = Array.from({ length:Math.max(leftLast.length,rightLast.length) },function(_,i){
        return (Number(leftLast[i]) || 0) + (Number(rightLast[i]) || 0);
      });
      target.projects = mergeWorkloadRows((target.projects || []).concat(m.projects || []),"reqId");
      target.projects.forEach(function(p){
        p.roleTitles = (p.roleTitles || []).filter(function(v,i,a){ return a.indexOf(v) === i; });
      });
    });
  });
  members.forEach(function(m){
    m.loadRemainingMinutes = loadRemainingOf(m);
    var start = "", end = "";
    parts.forEach(function(part){
      (part.members || []).forEach(function(other){
        if((other.key || other.userId || other.id || other.name) !== (m.key || m.userId || m.id || m.name)) return;
        if(other.capacityWindowStart && (!start || other.capacityWindowStart < start)) start = other.capacityWindowStart;
        if(other.capacityWindowEnd && (!end || other.capacityWindowEnd > end)) end = other.capacityWindowEnd;
      });
    });
    var perDay = Number(m.capacityMinutesPerDay) || 480, workdays = 0, cursor = parseDay(start), last = parseDay(end);
    while(cursor && last && cursor <= last){
      var day = new Date(cursor).getUTCDay();
      if(day !== 0 && day !== 6) workdays++;
      cursor += 86400000;
    }
    var adjustments = [];
    parts.forEach(function(part){
      (part.members || []).forEach(function(other){
        if((other.key || other.userId || other.id || other.name) !== (m.key || m.userId || m.id || m.name)) return;
        (other.capacityAdjustments || []).forEach(function(a){
          if((!a.to || a.to >= start) && (!a.from || a.from <= end)) adjustments.push(a);
        });
      });
    });
    adjustments = adjustments.filter(function(a,i,list){
      var key = [a.type,a.from,a.to,a.name].join("|");
      return list.findIndex(function(x){ return [x.type,x.from,x.to,x.name].join("|") === key; }) === i;
    });
    var holiday = adjustments.filter(function(a){ return a.type === "holiday"; }).reduce(function(s,a){ return s + (Number(a.workdays) || 0); },0);
    var makeup = adjustments.filter(function(a){ return a.type !== "holiday"; }).reduce(function(s,a){ return s + (Number(a.workdays) || 0); },0);
    m.capacityWindowStart = start; m.capacityWindowEnd = end;
    m.capacityAdjustments = adjustments;
    m.baseWorkdays = workdays; m.baseCapacityMinutes = workdays * perDay;
    m.holidayWorkdays = holiday; m.makeupWorkdays = makeup;
    m.workdays = Math.max(0,workdays - holiday + makeup);
    m.capacityMinutes = m.workdays * perDay;
    m.capacityGapMinutes = m.capacityMinutes - m.loadRemainingMinutes;
    m.loadPct = m.capacityMinutes > 0 ? Math.round(m.loadRemainingMinutes * 100 / m.capacityMinutes) : 0;
    m.overloaded = m.loadPct > LOAD_OVER_PCT;
    var total = m.projects.reduce(function(s,p){ return s + (Number(p.remainingMinutes) || 0); },0);
    m.projects.forEach(function(p){
      p.sharePct = total ? Math.round((Number(p.remainingMinutes) || 0) / total * 100) : 0;
      p.capacityPct = m.capacityMinutes ? Math.round((Number(p.remainingMinutes) || 0) / m.capacityMinutes * 100) : 0;
    });
  });
  base.members = members;
  base.projects = mergeWorkloadRows(parts.reduce(function(a,p){ return a.concat(p.projects || []); },[]),"id");
  base.filterOptions = mergeWorkloadOptions(parts);
  base.scope = Object.assign({},parts[0].scope || {});
  return base;
}
function fetchWorkload(params){
  var ids = workloadSetProjects().map(function(p){ return p.id; });
  if(!ids.length) return API.get("/api/manager/workload",params);
  return Promise.all(ids.map(function(id){
    return API.get("/api/manager/workload",Object.assign({},params,{reqId:id}));
  })).then(mergeWorkloadData);
}
function loadWorkload(opts){
  opts = opts || {};
  var body = $("workloadBody"); if(!body) return Promise.resolve(null);
  var ws = workloadWorkspace();
  if(filterWorkspace && filterWorkspace !== ws){
    workloadFilter = { reqId:"", roleTitle:"", companyName:"", department:"" }; workloadOptions = {}; workloadReqSetIds = []; cache = null;
    ui.shown = LIST_PAGE;
    if(memberUi.key){ memberUi.key = ""; syncMemberHash("", false); }
  }
  filterWorkspace = ws;
  syncWorkloadSetIds();
  if(workloadFilter.reqId && !workloadSetId() && rt.reqsLoaded && !rt.reqList.some(function(p){ return p.id === workloadFilter.reqId && (!p.workspaceId || p.workspaceId === ws); })) workloadFilter.reqId = "";
  var current = ++seq, scope = Object.assign({}, workloadFilter), range = periodRange(period);
  var params = { reqId:workloadSetId() ? null : (scope.reqId || null), roleTitle:scope.roleTitle || null, companyName:scope.companyName || null, department:scope.department || null };
  if(period === "days30" || period === "month"){ params.from = range.from; params.to = range.to; }
  loading = true; syncWorkloadPageHead();
  body.innerHTML = workloadToolbar() + UI.skeletonRows(5);
  mountWorkloadScope();
  body.setAttribute("aria-busy","true");
  return fetchWorkload(params).then(function(data){
    if(current !== seq || ws !== workloadWorkspace()) return null;
    cache = Object.assign({}, data, { scope:data.scope || scope }); workloadOptions = data.filterOptions || {}; loading = false;
    if(workloadSetId() && cache.scope.reqId !== workloadFilter.reqId) cache.scope.reqId = workloadFilter.reqId;
    body.setAttribute("aria-busy","false"); syncWorkloadPageHead();
    if(memberUi.key && !memberByKey(memberUi.key)){
      memberUi.key = ""; syncMemberHash("", false);
    }
    renderWorkload(); return cache;
  }).catch(function(ex){
    if(current !== seq || ws !== workloadWorkspace()) return null;
    if(scope.reqId && !workloadSetId() && (ex.code === 403 || ex.code === 404)){
      workloadFilter.reqId = ""; workloadReqSetIds = []; toast("所选项目已不可访问，已切换为全部项目", "warn"); return loadWorkload(opts);
    }
    cache = null; loading = false; body.setAttribute("aria-busy","false"); syncWorkloadPageHead();
    body.innerHTML = workloadToolbar() + UI.errorState(ex.message || "加载失败，请重试"); mountWorkloadScope(); return null;
  });
}

/* ==================== 成员视图派生 ==================== */

function memberByKey(key){
  return (cache && cache.members || []).filter(function(m){ return m.key === key; })[0];
}
function todayIso(){
  if(rt && rt.TODAY_ISO) return rt.TODAY_ISO;
  var d = new Date();
  return d.getFullYear() + "-" + (d.getMonth() < 9 ? "0" : "") + (d.getMonth() + 1) + "-" + (d.getDate() < 10 ? "0" : "") + d.getDate();
}
function parseDay(iso){
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
}
function addDaysISO(iso, days){
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  if(!m) return "";
  var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function weekTodayIndex(weekStart){
  var today = todayIso();
  if(!weekStart || !today) return -1;
  var diff = Math.round((parseDay(today) - parseDay(weekStart)) / 86400000);
  return diff >= 0 && diff < 7 ? diff : -1;
}
/* 工时区间只影响“已计工时”类数字；负载仍按待完成预估 ÷ 工作日容量计算 */
function periodRange(key){
  var today = todayIso();
  var dow = new Date(parseDay(today)).getUTCDay();
  var monday = addDaysISO(today, -((dow + 6) % 7));
  if(key === "last") return { from:addDaysISO(monday, -7), to:addDaysISO(monday, -1), label:"上周" };
  if(key === "days30") return { from:addDaysISO(today, -29), to:today, label:"近30天" };
  if(key === "month") return { from:today.slice(0, 7) + "-01", to:today, label:"本月" };
  return { from:monday, to:addDaysISO(monday, 6), label:"本周" };
}
function periodLabel(){ return periodRange(period).label; }
/* 兼容旧后端：未返回 loadRemainingMinutes 时回退为开发待完成 + 测试待完成 */
function loadRemainingOf(m){
  if(m && m.loadRemainingMinutes != null) return Number(m.loadRemainingMinutes) || 0;
  return (Number(m && m.remainingMinutes) || 0) + (Number(m && m.testRemainingMinutes) || 0);
}
/* 调整后容量：后端已按真实工作日（扣法定节假日、计调休上班日）折算；旧后端回退到 capacityMinutes */
function capacityOf(m){ return Number(m && m.capacityMinutes) || 0; }
function baseCapacityOf(m){ return m && m.baseCapacityMinutes != null ? Number(m.baseCapacityMinutes) || 0 : capacityOf(m); }
function capacityGapOf(m){
  if(m && m.capacityGapMinutes != null) return Number(m.capacityGapMinutes) || 0;
  return capacityOf(m) - loadRemainingOf(m);
}
function gapText(gap){
  if(gap < 0) return '缺口 ' + fmtHours(-gap);
  if(gap > 0) return '余量 ' + fmtHours(gap);
  return '刚好持平';
}
function gapTone(gap){ return gap < 0 ? "over" : (gap === 0 ? "warn" : "ok"); }
function adjustmentText(m){
  var list = (m && m.capacityAdjustments) || [];
  return list.map(function(a){
    var span = a.from === a.to ? fmtDate(a.from) : fmtDate(a.from) + "~" + fmtDate(a.to);
    var minutes = Number(a.minutes) || 0;
    if(a.type === "holiday") return a.name + " " + span + " −" + fmtHours(Math.abs(minutes));
    return span + " " + (a.name || "调休上班") + " +" + fmtHours(minutes);
  }).join("；");
}
/* 成员 / 项目视图共用的容量说明：基准、调整后与逐条扣减原因 */
function capacityReason(m){
  var parts = ['基准 ' + fmtHours(baseCapacityOf(m)) + '（' + (Number(m && m.baseWorkdays) || 0) + ' 个工作日）'];
  if(capacityOf(m) !== baseCapacityOf(m)){
    parts.push('调整后 ' + fmtHours(capacityOf(m)) + '（' + (Number(m && m.workdays) || 0) + ' 个真实工作日）');
  }
  var adjust = adjustmentText(m);
  if(adjust) parts.push('扣减 / 补回：' + adjust);
  if(m && m.capacityWindowStart && m.capacityWindowEnd){
    parts.push('容量窗口 ' + fmtDate(m.capacityWindowStart) + "~" + fmtDate(m.capacityWindowEnd));
  }
  return parts.join("；");
}
function capacityLineHTML(m){
  return '待完成 ' + fmtHours(loadRemainingOf(m)) + ' / 调整后容量 ' + fmtHours(capacityOf(m))
    + ' <span class="mini-tag ' + gapTone(capacityGapOf(m)) + '">' + esc(gapText(capacityGapOf(m))) + '</span>';
}
function periodMinutes(m){
  if(period === "week") return Number(m.weekMinutes) || 0;
  if(period === "last") return Number(m.lastWeekMinutes) || 0;
  return Number(m.rangeMinutes) || 0;
}
function periodHint(m){
  if(period === "week") return '上周 ' + fmtHours(m.lastWeekMinutes);
  if(period === "last") return '本周 ' + fmtHours(m.weekMinutes);
  return '含 ' + (Number(cache && cache.rangeWorkdays) || 0) + ' 个工作日';
}
function todayMinutes(m){
  var idx = weekTodayIndex(cache && cache.weekStart);
  return idx < 0 ? 0 : (Number((m.dayMinutes || [])[idx]) || 0);
}
function lastLogDate(m){
  if(m && m.lastLogDate) return m.lastLogDate;
  var logs = (m.weekLogs || []).concat(m.lastWeekLogs || []);
  var latest = "";
  logs.forEach(function(l){ if(l && l.date && l.date > latest) latest = l.date; });
  return latest;
}
function taskOverdue(t){ return dueState(t).kind === "over"; }
function emptyCounts(){ return { open:0, doing:0, backlog:0, ended:0, overdue:0, blocked:0, unestimated:0, latestDue:"" }; }
/* 后端按全量工作项算出状态计数，前端优先用服务端汇总，只在旧接口缺字段时回退到本地统计 */
function normalizeCounts(raw){
  var c = emptyCounts();
  if(!raw) return c;
  ["open","doing","backlog","ended","overdue","blocked","unestimated"].forEach(function(k){
    c[k] = Number(raw[k]) || 0;
  });
  c.latestDue = raw.latestDue || "";
  return c;
}
function memberCounts(m){
  return m && m.taskCounts ? normalizeCounts(m.taskCounts) : taskCounts(m && m.tasks);
}
function taskCounts(tasks){
  var c = { open:0, doing:0, backlog:0, ended:0, overdue:0, blocked:0, unestimated:0, latestDue:"" };
  (tasks || []).forEach(function(t){
    var bucket = statusBucket(t);
    if(bucket === "done") return;
    c.open++;
    if(bucket === "doing") c.doing++;
    else if(bucket === "backlog") c.backlog++;
    else if(bucket === "ended") c.ended++;
    if(taskOverdue(t)) c.overdue++;
    if(t.blocked) c.blocked++;
    if(!t.estimateMinutes) c.unestimated++;
    if(t.dueDate && t.dueDate > c.latestDue) c.latestDue = t.dueDate;
  });
  return c;
}
/* 测试项只统计「测试负责人」身份下的待测试 / 测试中，不并入负责人口径 */
function testRefCounts(refs, reqId){
  var c = { waiting:0, doing:0, total:0 };
  (refs || []).forEach(function(t){
    if(reqId !== undefined && (t.reqId || "") !== (reqId || "")) return;
    c.total++;
    if(t.column === "test") c.waiting++;
    else if(t.column === "testing") c.doing++;
  });
  return c;
}
function memberStatus(m, counts){
  if(!(Number(m.taskTotal) || (m.tasks || []).length) && !(m.testTaskRefs || []).length) return "idle";
  var pct = Number(m.loadPct) || 0;
  if(pct > LOAD_OVER_PCT || m.overloaded) return "over";
  if(pct >= LOAD_HOT_PCT) return "hot";
  return "ok";
}
function memberProjectList(m){
  var map = Object.create(null), order = [];
  function ensure(reqId, name){
    var key = reqId || "";
    if(!map[key]){
      map[key] = { reqId:reqId || "", name:name || "未归类", taskCount:0, testTaskCount:0, remainingMinutes:0, testRemainingMinutes:0, logMinutes:0, roleTitles:[] };
      order.push(key);
    }
    return map[key];
  }
  (m.projects || []).forEach(function(p){
    var item = ensure(p.reqId, p.name);
    item.taskCount = Number(p.taskCount) || 0;
    item.testTaskCount = Number(p.testTaskCount) || 0;
    item.remainingMinutes = Number(p.remainingMinutes) || 0;
    item.testRemainingMinutes = Number(p.testRemainingMinutes) || 0;
    item.roleTitles = (p.roleTitles || []).slice();
  });
  (m.weekLogs || []).concat(m.lastWeekLogs || []).forEach(function(l){
    var item = ensure(l.reqId, l.reqName);
    item.logMinutes += Number(l.minutes) || 0;
  });
  return order.map(function(key){ return map[key]; }).sort(function(a, b){
    return (b.remainingMinutes - a.remainingMinutes) || String(a.name).localeCompare(String(b.name), "zh");
  });
}
function memberView(m){
  var counts = memberCounts(m);
  return {
    m: m,
    key: m.key,
    status: memberStatus(m, counts),
    counts: counts,
    tests: testRefCounts(m.testTaskRefs),
    projects: memberProjectList(m),
    todayMinutes: todayMinutes(m),
    lastLog: lastLogDate(m)
  };
}
function allMemberViews(){
  return (cache && cache.members || []).map(memberView);
}
function memberSearchText(mv){
  var m = mv.m;
  return [
    m.name,
    m.companyName,
    m.jobTitle,
    (Array.isArray(m.roleTitles) ? m.roleTitles : memberRoleTitles(m)).join(" "),
    mv.projects.map(function(p){ return p.name; }).join(" ")
  ].join(" ").toLowerCase();
}
function memberMatchesSearch(mv, terms){
  if(!terms.length) return true;
  var hay = memberSearchText(mv);
  return terms.every(function(t){ return hay.indexOf(t) !== -1; });
}
function compareViews(a, b){
  var sign = wlSortDir() === "desc" ? -1 : 1;
  function cmpNum(x, y){ return x === y ? 0 : (x < y ? -1 : 1) * sign; }
  function byName(){ return String(a.m.name || "").localeCompare(String(b.m.name || ""), "zh"); }
  if(ui.sort === "remaining") return cmpNum(loadRemainingOf(a.m), loadRemainingOf(b.m)) || byName();
  if(ui.sort === "overdue") return cmpNum(Number(a.counts.overdue) || 0, Number(b.counts.overdue) || 0) || cmpNum(Number(a.m.loadPct) || 0, Number(b.m.loadPct) || 0) || byName();
  if(ui.sort === "name"){
    var na = String(a.m.name || ""), nb = String(b.m.name || "");
    if(!na && nb) return 1;
    if(na && !nb) return -1;
    return na.localeCompare(nb, "zh") * sign;
  }
  return cmpNum(Number(a.m.loadPct) || 0, Number(b.m.loadPct) || 0) || byName();
}
function memberStatusTag(status){
  var meta = STATUS_META[status] || STATUS_META.ok;
  return '<span class="member-status ' + meta.cls + '">' + meta.label + '</span>';
}
/* 岗位与项目角色同名时不重复显示；两者不同才并列 */
function jobTitleSpan(jobTitle, roles){
  if(!jobTitle) return "";
  var same = (Array.isArray(roles) ? roles : []).some(function(r){ return r === jobTitle; });
  return same ? "" : '<span>' + esc(jobTitle) + '</span>';
}
function memberRoleTagsHtml(list, limit){
  var roles = Array.isArray(list) ? list : [];
  var shown = roles.slice(0, limit || 3);
  return shown.map(function(r){ return '<span class="tag tag-ghost">' + esc(r) + '</span>'; }).join("")
    + (roles.length > shown.length ? '<span class="roster-empty">+' + (roles.length - shown.length) + '</span>' : '')
    + (!roles.length ? '<span class="roster-empty">未设角色</span>' : '');
}

/* ==================== 名册渲染 ==================== */

function summaryHTML(){
  var views = allMemberViews();
  var over = 0, hot = 0, idle = 0, remaining = 0, worked = 0, overdue = 0, blocked = 0;
  views.forEach(function(mv){
    if(mv.status === "over") over++;
    else if(mv.status === "hot") hot++;
    else if(mv.status === "idle") idle++;
    remaining += Number(mv.m.remainingMinutes) || 0;
    worked += periodMinutes(mv.m);
    overdue += mv.counts.overdue;
    blocked += mv.counts.blocked;
  });
  return '<div class="wl-summary">'
    + '<div class="wl-summary-item"><span>成员</span><b>' + views.length + ' 人</b><small>空闲 ' + idle + ' 人</small></div>'
    + '<div class="wl-summary-item' + (over ? ' danger' : '') + '"><span>超载</span><b>' + over + ' 人</b><small>接近满载 ' + hot + ' 人</small></div>'
    + '<div class="wl-summary-item"><span class="caliber-label">合计待完成' + caliberMarkHTML("workload.remaining", false, "查看「待完成预估」口径") + '</span><b>' + fmtHours(remaining) + '</b><small>未完成工作项 ' + views.reduce(function(n, mv){ return n + mv.counts.open; }, 0) + ' 项</small></div>'
    + '<div class="wl-summary-item"><span>' + esc(periodLabel()) + '已计</span><b>' + fmtHours(worked) + '</b><small>逾期 ' + overdue + ' 项 · 被阻塞 ' + blocked + ' 项</small></div>'
    + '</div>';
}
function statusChipsHTML(){
  /* WL-3：人数只在 KPI 卡里出现，状态筛选不再重复同一个计数 */
  return '<div class="wl-chips" role="group" aria-label="按成员状态筛选">'
    + chipHTML("", "全部")
    + STATUS_ORDER.map(function(key){ return chipHTML(key, STATUS_META[key].label); }).join("")
    + '</div>';
}
function chipHTML(key, label){
  return '<button class="wl-chip" type="button" data-member-status="' + key + '" aria-pressed="' + (ui.status === key) + '">'
    + label + '</button>';
}
function groupNoteHTML(){
  if(ui.group === "role") return '<p class="roster-note">按成员在空间或项目中的有效主角色分组，兼岗不重复计入。</p>';
  return '';
}
function projectScopeCounts(m, reqId){
  var key = reqId || "";
  if(m && m.ungroupedCounts && key === "") return normalizeCounts(m.ungroupedCounts);
  var proj = (m && m.projects || []).filter(function(p){ return (p.reqId || "") === key; })[0];
  if(proj && proj.counts) return normalizeCounts(proj.counts);
  return taskCounts((m && m.tasks || []).filter(function(t){ return (t.reqId || "") === key; }));
}
function memberCardHTML(mv, scope){
  var m = mv.m, counts = scope ? projectScopeCounts(m, scope.reqId) : mv.counts;
  var tests = scope ? testRefCounts(m.testTaskRefs, scope.reqId) : mv.tests;
  var testRemainingMinutes = scope
    ? Number((mv.projects.filter(function(p){ return (p.reqId || "") === (scope.reqId || ""); })[0] || {}).testRemainingMinutes) || 0
    : Number(m.testRemainingMinutes) || 0;
  var roles = Array.isArray(m.roleTitles) ? m.roleTitles : memberRoleTitles(m);
  var projects = mv.projects.slice(0, 3);
  /* 卡片脚注展示「上周 Yh」时，进工作台默认也停在上周明细，保持同一窗口 */
  var logScopeAttr = ' data-member-scope="' + (period === "last" ? "last" : "week") + '"';
  return '<article class="member-card" data-member-open="' + esc(m.key) + '"' + logScopeAttr + '>'
    + '<div class="member-card-head">' + avatarHTML(m.name, "lg")
    + '<div class="member-card-id"><b>' + esc(m.name) + '</b><div class="member-card-sub">' + companyChipHTML(m.companyName) + jobTitleSpan(m.jobTitle, roles) + '</div></div>'
    + memberStatusTag(mv.status) + '</div>'
    + '<div class="member-card-roles">' + memberRoleTagsHtml(roles, 3) + '</div>'
    + '<div class="member-loadline"><span class="caliber-label">总负载' + caliberMarkHTML("workload.load", false, "查看「负载」口径") + '</span>'
    + loadBarHTML(m.loadPct) + '<span title="' + esc(capacityReason(m)) + '">' + capacityLineHTML(m) + '</span></div>'
    + '<div class="member-card-stats">'
    + statHTML("进行中", counts.doing)
    + statHTML("待处理", counts.backlog)
    + statHTML("逾期", counts.overdue, counts.overdue ? "danger" : "mute")
    + statHTML("被阻塞", counts.blocked, counts.blocked ? "warn" : "mute")
    + '</div>'
    + (tests.total
        ? '<div class="member-card-tests"><span class="member-test-label">测试' + caliberMarkHTML("workload.test", false, "查看「测试身份」口径") + '</span>'
          + '<span>待测试 <b>' + tests.waiting + '</b></span>'
          + '<span>测试中 <b>' + tests.doing + '</b></span>'
          + (testRemainingMinutes ? '<span>测试待完成 <b>' + fmtHours(testRemainingMinutes) + '</b></span>' : '')
          + (!scope && m.testWeekMinutes ? '<span>本周测试 <b>' + fmtHours(m.testWeekMinutes) + '</b></span>' : '')
          + '</div>'
        : '')
    + '<div class="member-card-projects">' + (projects.length
        ? projects.map(function(p){
            var setName = p.reqId ? setNameById(reqSetId(p.reqId)) : "";
            var capPct = capacityOf(m) > 0 ? Math.round((Number(p.remainingMinutes) || 0) / capacityOf(m) * 100) : 0;
            var tip = [setName ? "项目集 " + setName + " › " + p.name : p.name, "占其调整后容量 " + capPct + "%"].join(" · ");
            return '<span class="wl-proj-chip' + (scope && (scope.reqId || "") === (p.reqId || "") ? ' on' : '') + '"'
              + ' title="' + esc(tip) + '"'
              + '><b>' + esc(p.name) + '</b><i>' + fmtHours(p.remainingMinutes) + '</i></span>';
          }).join("")
          + (mv.projects.length > projects.length ? '<span class="wl-proj-more">+' + (mv.projects.length - projects.length) + ' 个项目</span>' : '')
        : '<span class="roster-empty">暂无参与项目</span>') + '</div>'
    + '<div class="member-card-foot"><span>' + esc(periodLabel()) + ' ' + fmtHours(periodMinutes(m)) + ' · 今日 ' + (mv.todayMinutes ? fmtHours(mv.todayMinutes) : "—") + '</span>'
    + (mv.lastLog ? '<span>最近计时 ' + esc(fmtDate(mv.lastLog)) + '</span>' : '')
    + '<button class="member-link" type="button" data-member-open="' + esc(m.key) + '"' + logScopeAttr + '>工作台 →</button></div>'
    + '</article>';
}
function statHTML(label, value, tone){
  return '<div class="member-stat' + (tone ? ' ' + tone : '') + '"><i>' + label + '</i><b>' + value + '</b></div>';
}
/* 按人视图：与原型一致用表格，负载条 + 待完成/本周已计/工作项/项目工时一屏可比 */
function memberTableRowsHTML(views){
  return views.map(function(mv){
    var m = mv.m;
    var roles = Array.isArray(m.roleTitles) ? m.roleTitles : memberRoleTitles(m);
    var roleText = (m.jobTitle && roles.indexOf(m.jobTitle) === -1 ? [m.jobTitle].concat(roles) : roles).join(" / ") || "未设角色";
    var proj = mv.projects.slice(0, 2).map(function(p){ return esc(p.name) + ' <b>' + fmtHours(p.remainingMinutes) + '</b>'; }).join(" · ")
      + (mv.projects.length > 2 ? ' <span class="foot-note">+' + (mv.projects.length - 2) + '</span>' : '');
    return '<tr data-member-open="' + esc(m.key) + '">'
      + '<td><div class="wl-week-who"><button class="manager-person manager-cell-link" type="button" data-member-open="' + esc(m.key) + '" title="打开成员工作台">'
      + avatarHTML(m.name, "sm") + '<b>' + esc(m.name) + '</b></button></div>'
      + '<span class="wl-week-company">' + esc(m.companyName || "未设公司") + ' · ' + esc(roleText) + '</span></td>'
      + '<td><div class="wl-loadcell">' + loadBarHTML(m.loadPct) + '<span class="foot-note" title="' + esc(capacityReason(m)) + '">' + capacityLineHTML(m) + '</span></div></td>'
      + '<td class="num" data-label="待完成"><b>' + fmtHours(loadRemainingOf(m)) + '</b></td>'
      + '<td class="num" data-label="' + esc(periodLabel()) + '已计">' + fmtHours(periodMinutes(m)) + '</td>'
      + '<td data-label="工作项"><span class="tag tag-ghost">进行中 ' + mv.counts.doing + '</span> ' + (mv.counts.overdue
        ? '<span class="tag tag-danger">逾期 ' + mv.counts.overdue + '</span>'
        : '<span class="tag tag-ghost">逾期 0</span>') + '</td>'
      + '<td class="wl-projcell" data-label="项目工时">' + (proj || '<span class="roster-empty">暂无参与项目</span>') + '</td>'
    + '</tr>';
  }).join("");
}
function memberTableHTML(views){
  return '<section class="manager-panel"><div class="tbl-wrap"><table class="manager-tbl wl-tbl">'
    + '<thead><tr><th>成员 / 岗位</th><th>负载（待完成 / 容量）</th><th class="num">待完成</th><th class="num">' + esc(periodLabel()) + '已计</th><th>工作项</th><th>项目工时</th></tr></thead>'
    + '<tbody>' + memberTableRowsHTML(views) + '</tbody></table></div></section>';
}
function memberGridHTML(pairs){
  return '<div class="wl-grid">' + pairs.map(function(pair){ return memberCardHTML(pair.mv, pair.scope); }).join("") + '</div>';
}
function groupMeta(entries){
  var over = 0, remaining = 0, tasks = 0;
  entries.forEach(function(pair){
    if(pair.mv.status === "over") over++;
    remaining += pair.scope ? (Number(pair.mv.projects.filter(function(p){ return (p.reqId || "") === (pair.scope.reqId || ""); })[0] || {}).remainingMinutes) || 0 : loadRemainingOf(pair.mv.m);
    tasks += pair.scope ? projectScopeCounts(pair.mv.m, pair.scope.reqId).open : pair.mv.counts.open;
  });
  return { over:over, remaining:remaining, tasks:tasks };
}
function groupedHTML(views){
  var groups = [], byKey = Object.create(null);
  function addGroup(key, label, order){
    if(!byKey[key]){ byKey[key] = { key:key, label:label, order:order || 0, entries:[] }; groups.push(byKey[key]); }
    return byKey[key];
  }
  views.forEach(function(mv){
    if(ui.group === "project"){
      var list = mv.projects.length ? mv.projects : [{ reqId:"", name:"未归类" }];
      list.forEach(function(p){
        var label = p.name || "未归类";
        var setName = p.reqId ? setNameById(reqSetId(p.reqId)) : "";
        if(setName) label = setName + " › " + label;
        addGroup(p.reqId || "", label, projectOrder(p.reqId)).entries.push({ mv:mv, scope:{ reqId:p.reqId || "", name:p.name || "未归类" } });
      });
      return;
    }
    var label = "未分组", order = 0;
    if(ui.group === "company") label = mv.m.companyName || "未设公司";
    else if(ui.group === "role") label = (Array.isArray(mv.m.roleTitles) ? mv.m.roleTitles : memberRoleTitles(mv.m))[0] || "未设角色";
    else if(ui.group === "status"){ label = STATUS_META[mv.status].label; order = STATUS_ORDER.indexOf(mv.status); }
    addGroup(label, label, order).entries.push({ mv:mv, scope:null });
  });
  if(ui.group === "status") groups.sort(function(a, b){ return a.order - b.order; });
  else if(ui.group === "project") groups.sort(function(a, b){ return a.order - b.order || String(a.label).localeCompare(String(b.label), "zh"); });
  else groups.sort(function(a, b){ return String(a.label).localeCompare(String(b.label), "zh"); });
  return groups.map(function(group){
    var meta = groupMeta(group.entries);
    return '<section class="wl-group"><div class="wl-group-head"><b>' + esc(group.label) + '<span class="roster-empty">' + group.entries.length + ' 人</span></b>'
      + '<span>待完成 ' + fmtHours(meta.remaining) + ' · 未完成 ' + meta.tasks + ' 项' + (meta.over ? ' · 超载 ' + meta.over + ' 人' : '') + '</span></div>'
      + memberGridHTML(group.entries) + '</section>';
  }).join("");
}
function projectOrder(reqId){
  var list = (cache && cache.projects) || [];
  for(var i = 0; i < list.length; i++) if((list[i].id || "") === (reqId || "")) return i;
  return list.length + 1;
}
/* AI 主动建议：先用规则筛出负载信号，用户点击后才把汇总事实交给助手；不自动调用模型 */
function wlAiScopeKey(){
  return [workloadWorkspace() || "", workloadFilter.reqId || "*", workloadFilter.companyName || "",
    workloadFilter.department || "", workloadFilter.roleTitle || ""].join("|");
}
function workloadAiStats(views){
  var over = [], hot = [], overdue = 0, blocked = 0;
  (views || []).forEach(function(mv){
    if(mv.status === "over") over.push(mv);
    else if(mv.status === "hot") hot.push(mv);
    overdue += Number(mv.counts.overdue) || 0;
    blocked += Number(mv.counts.blocked) || 0;
  });
  function byLoad(a, b){
    return (Number(b.m.loadPct) || 0) - (Number(a.m.loadPct) || 0)
      || String(a.m.name || "").localeCompare(String(b.m.name || ""), "zh");
  }
  over.sort(byLoad);
  hot.sort(byLoad);
  return { over:over, hot:hot, overdue:overdue, blocked:blocked };
}
function wlRosterAiSig(stats){
  return wlAiScopeKey() + "|" + todayIso() + "|"
    + stats.over.map(function(mv){ return mv.m.key + ":" + (Number(mv.m.loadPct) || 0); }).join(",")
    + "|" + stats.hot.length + "|" + stats.overdue + "|" + stats.blocked;
}
function workloadAiAdviceHTML(views){
  var stats = workloadAiStats(views);
  if(!stats.over.length && !stats.hot.length && !stats.overdue && !stats.blocked) return "";
  var sig = wlRosterAiSig(stats);
  if(wlAiDismissed[sig]) return "";
  var aiOn = readAiPref();
  var tags = [];
  if(stats.over.length) tags.push('<span class="mini-tag over">超载 ' + stats.over.length + ' 人</span>');
  if(stats.hot.length) tags.push('<span class="mini-tag warn">接近满载 ' + stats.hot.length + ' 人</span>');
  if(stats.overdue) tags.push('<span class="mini-tag over">逾期 ' + stats.overdue + ' 项</span>');
  if(stats.blocked) tags.push('<span class="mini-tag warn">被阻塞 ' + stats.blocked + ' 项</span>');
  var names = stats.over.concat(stats.hot).slice(0, 3).map(function(mv){
    return mv.m.name + " " + (Number(mv.m.loadPct) || 0) + "%";
  }).join("、");
  return '<section class="ai-advice" data-wl-ai-card="roster" aria-label="AI 成员负载建议">'
    + '<div class="ai-advice-head"><span class="ai-advice-badge"><span class="spark" aria-hidden="true">✦</span>AI 建议</span>'
    + '<span class="tag tag-ghost">规则检测 · 只读</span>'
    + '<span class="ai-advice-meta">只给建议，不会自动改派或修改工作项</span>'
    + '<span class="ai-advice-sp"></span>'
    + '<button class="icon-btn xs" type="button" data-wl-ai-dismiss="roster" aria-label="收起本次建议" title="收起本次建议">' + icon("close", 12) + '</button></div>'
    + '<div class="ai-advice-body">'
    + '<div class="ai-advice-verdict"><span>' + (names ? "负载偏高：" + esc(names) : "当前范围内存在交付风险信号") + '</span>' + tags.join("") + '</div>'
    + '<p class="ai-advice-text">可以让 AI 根据当前成员负载、逾期与阻塞事实，给出优先级调整、拆分或求助建议；只输出草稿，由你确认后自行处理。</p>'
    + (aiOn
        ? '<div class="ai-advice-acts"><button class="btn sm primary" type="button" data-wl-ai-advice="roster"><span class="spark" aria-hidden="true">✦</span> 让 AI 给出负载均衡建议</button>'
          + '<span class="ai-advice-foot">会带上当前筛选范围、超载成员与逾期阻塞汇总</span></div>'
        : '<div class="ai-advice-degraded">' + icon("alert", 13)
          + '<span>AI 助手尚未开启：在「个人设置 → AI 设置」配置后可用。</span></div>')
    + '</div></section>';
}
function memberAiSig(mv){
  return "member|" + mv.key + "|" + todayIso() + "|" + (Number(mv.m.loadPct) || 0)
    + "|" + mv.counts.overdue + "|" + mv.counts.blocked + "|" + mv.status;
}
function memberAiAdviceHTML(mv){
  if(!mv) return "";
  if(!(mv.status === "over" || mv.status === "hot" || mv.counts.overdue || mv.counts.blocked)) return "";
  var sig = memberAiSig(mv);
  if(wlAiDismissed[sig]) return "";
  var aiOn = readAiPref();
  var m = mv.m;
  var tags = [];
  tags.push('<span class="mini-tag ' + (mv.status === "over" ? "over" : "warn") + '">' + esc(STATUS_META[mv.status].label) + ' ' + (Number(m.loadPct) || 0) + '%</span>');
  tags.push('<span class="mini-tag ' + (capacityGapOf(m) < 0 ? "over" : "ok") + '">' + esc(gapText(capacityGapOf(m))) + '</span>');
  if(mv.counts.overdue) tags.push('<span class="mini-tag over">逾期 ' + mv.counts.overdue + ' 项</span>');
  if(mv.counts.blocked) tags.push('<span class="mini-tag warn">被阻塞 ' + mv.counts.blocked + ' 项</span>');
  return '<section class="ai-advice" data-wl-ai-card="member" aria-label="AI 成员建议">'
    + '<div class="ai-advice-head"><span class="ai-advice-badge"><span class="spark" aria-hidden="true">✦</span>AI 建议</span>'
    + '<span class="tag tag-ghost">规则检测 · 只读</span>'
    + '<span class="ai-advice-meta">只给建议，不会自动改派或修改工作项</span>'
    + '<span class="ai-advice-sp"></span>'
    + '<button class="icon-btn xs" type="button" data-wl-ai-dismiss="member" aria-label="收起本次建议" title="收起本次建议">' + icon("close", 12) + '</button></div>'
    + '<div class="ai-advice-body">'
    + '<div class="ai-advice-verdict"><span>' + esc(m.name) + ' 当前负载需要关注</span>' + tags.join("") + '</div>'
    + '<p class="ai-advice-text">可以让 AI 根据该成员的负载、参与项目与逾期阻塞情况，给出减负与推进建议；只输出草稿，由你确认后自行处理。</p>'
    + (aiOn
        ? '<div class="ai-advice-acts"><button class="btn sm primary" type="button" data-wl-ai-advice="member"><span class="spark" aria-hidden="true">✦</span> 让 AI 给出该成员减负建议</button>'
          + '<span class="ai-advice-foot">会带上负载、容量、缺口与状态计数等当前事实</span></div>'
        : '<div class="ai-advice-degraded">' + icon("alert", 13)
          + '<span>AI 助手尚未开启：在「个人设置 → AI 设置」配置后可用。</span></div>')
    + '</div></section>';
}
function memberLoadLine(mv){
  var m = mv.m;
  var parts = [m.name + "：负载 " + (Number(m.loadPct) || 0) + "%，待完成 " + fmtHours(loadRemainingOf(m))
    + "，调整后容量 " + fmtHours(capacityOf(m)) + "，" + gapText(capacityGapOf(m))];
  if(mv.counts.overdue || mv.counts.blocked){
    parts.push("逾期 " + mv.counts.overdue + " 项、被阻塞 " + mv.counts.blocked + " 项");
  }
  if(mv.projects.length){
    parts.push("参与项目 " + mv.projects.slice(0, 3).map(function(p){
      return p.name + " " + fmtHours(p.remainingMinutes);
    }).join(" / "));
  }
  return parts.join("，");
}
function workloadRosterPrompt(){
  var views = allMemberViews().slice().sort(function(a, b){
    return (Number(b.m.loadPct) || 0) - (Number(a.m.loadPct) || 0)
      || String(a.m.name || "").localeCompare(String(b.m.name || ""), "zh");
  });
  var stats = workloadAiStats(views);
  var lines = ["请基于以下成员负载事实，给出负载均衡与交付风险处理建议（只输出建议草稿，由我人工确认后操作）："];
  lines.push("- 统计范围：" + (cache ? workloadScopeText(cache) : "全部项目"));
  lines.push("- 成员 " + views.length + " 人：超载 " + stats.over.length + " 人，接近满载 " + stats.hot.length
    + " 人，逾期 " + stats.overdue + " 项，被阻塞 " + stats.blocked + " 项");
  if(stats.over.length) lines.push("- 超载成员：" + stats.over.slice(0, 8).map(memberLoadLine).join("；"));
  if(stats.hot.length) lines.push("- 接近满载成员：" + stats.hot.slice(0, 8).map(memberLoadLine).join("；"));
  if(!stats.over.length && !stats.hot.length){
    lines.push("- 负载最高的成员：" + views.slice(0, 5).map(memberLoadLine).join("；"));
  }
  lines.push("");
  lines.push("请输出：1）最需要调整的 2–3 名成员及理由；2）可延后、拆分或求助的工作建议（只给建议，不直接改派）；3）需要协调的角色；4）调整后如何验证效果。");
  lines.push("只输出建议草稿供人工确认：不要创建或修改任何对象，不要编造未列出的对象、数字或人名。");
  return lines.join("\n");
}
function workloadMemberPrompt(){
  var m = memberByKey(memberUi.key);
  if(!m) return "";
  var mv = memberView(m);
  var lines = ["请基于以下成员负载事实，给出该成员的减负与推进建议（只输出建议草稿，由我人工确认后操作）："];
  lines.push("- 统计范围：" + (cache ? workloadScopeText(cache) : "全部项目"));
  lines.push("- 成员：" + m.name + (m.companyName ? "（" + m.companyName + "）" : "") + (m.jobTitle ? "，" + m.jobTitle : ""));
  lines.push("- 状态：" + STATUS_META[mv.status].label + "；负载 " + (Number(m.loadPct) || 0) + "%");
  lines.push("- 待完成 " + fmtHours(loadRemainingOf(m)) + "，调整后容量 " + fmtHours(capacityOf(m))
    + "，" + gapText(capacityGapOf(m)) + (m.capacityWindowEnd ? "（容量窗口至 " + fmtDate(m.capacityWindowEnd) + "）" : ""));
  lines.push("- 未完成工作项 " + mv.counts.open + " 项：进行中 " + mv.counts.doing + "、待处理 " + mv.counts.backlog
    + "、逾期 " + mv.counts.overdue + "、被阻塞 " + mv.counts.blocked
    + (mv.counts.unestimated ? "、未填预估 " + mv.counts.unestimated : ""));
  if(m.testRemainingMinutes || mv.tests.total){
    lines.push("- 测试身份：待测试 " + mv.tests.waiting + "、测试中 " + mv.tests.doing + "、测试待完成 " + fmtHours(m.testRemainingMinutes));
  }
  if(mv.projects.length){
    lines.push("- 参与项目：" + mv.projects.slice(0, 5).map(function(p){
      return p.name + "（未完成 " + (p.taskCount || 0) + " 项，待完成 " + fmtHours(p.remainingMinutes) + "）";
    }).join("；"));
  }
  lines.push("");
  lines.push("请输出：1）当前最该优先推进或协调的 2–3 件事及理由；2）哪些工作建议延后、拆分或请人协助；3）需要找什么角色沟通；4）处理后如何验证负载恢复。");
  lines.push("只输出建议草稿供人工确认：不要创建或修改任何对象，不要编造未列出的对象、数字或人名。");
  return lines.join("\n");
}
function rosterHTML(){
  var views = allMemberViews().sort(compareViews);
  var terms = ui.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  var searched = views.filter(function(mv){ return memberMatchesSearch(mv, terms); });
  var filtered = ui.status ? searched.filter(function(mv){ return mv.status === ui.status; }) : searched;
  var head = summaryHTML() + workloadAiAdviceHTML(views) + statusChipsHTML(searched) + groupNoteHTML();
  if(!filtered.length){
    return head + '<div class="wl-empty">' + (views.length ? '当前筛选下没有成员' : '当前范围暂无成员负载数据')
      + (ui.status || ui.q ? '<button class="btn sm soft" type="button" data-member-reset>清除成员筛选</button>' : '') + '</div>';
  }
  if(ui.group !== "none"){
    var capped = filtered.slice(0, GROUP_CAP);
    return head + groupedHTML(capped)
      + (filtered.length > capped.length ? '<p class="roster-note">分组视图最多展示 ' + GROUP_CAP + ' 人，当前 ' + filtered.length + ' 人，请用筛选收窄范围。</p>' : '');
  }
  var shown = filtered.slice(0, ui.shown);
  return head + memberTableHTML(shown)
    + '<div class="wl-more">' + (filtered.length > shown.length
      ? '<button class="btn sm block" type="button" data-member-more>显示更多（已显示 ' + shown.length + ' / 共 ' + filtered.length + ' 人）</button>'
      : (filtered.length > LIST_PAGE ? '<span class="foot-note">已显示全部 ' + filtered.length + ' 人</span>' : '')) + '</div>';
}
function renderRosterOnly(){
  var el = $("memberRoster");
  if(el) el.innerHTML = rosterHTML();
}

/* ==================== 按周工时 ==================== */

function weekTable(){
  var rows = (cache.members || []).map(function(m){
    var mv = memberView(m);
    var hasLogs = Number(m.weekLogTotal) > 0 || (m.weekLogs || []).length > 0 || Number(m.weekMinutes) > 0;
    var nameHTML = '<button class="manager-person manager-cell-link" type="button" data-member-open="' + esc(m.key) + '" data-member-layer="logs" title="打开成员工作台">'
      + avatarHTML(m.name, "sm") + '<b>' + esc(m.name) + '</b></button>' + memberStatusTag(mv.status);
    var cells = (m.dayMinutes || []).map(function(n, i){
      if(!n) return '<td class="num">—</td>';
      if(!hasLogs) return '<td class="num">' + fmtHours(n) + '</td>';
      return '<td class="num"><button class="manager-cell-link" type="button" data-member-open="' + esc(m.key) + '" data-member-layer="logs" data-member-day="' + i + '" title="查看该日计时明细">' + fmtHours(n) + '</button></td>';
    }).join("");
    var diff = (m.weekMinutes || 0) - (m.lastWeekMinutes || 0), cls = diff > 0 ? "tag-warning" : (diff < 0 ? "tag-success" : "tag-ghost");
    var diffHTML = '<span class="tag ' + cls + '">' + (diff === 0 ? '持平' : ((diff > 0 ? '+' : '−') + fmtHours(Math.abs(diff)))) + '</span>';
    if(Number(m.lastWeekLogTotal) > 0 || (m.lastWeekLogs || []).length || Number(m.lastWeekMinutes) > 0){
      diffHTML = '<button class="manager-cell-link" type="button" data-member-open="' + esc(m.key) + '" data-member-layer="logs" data-member-scope="last" title="查看上周计时明细">' + diffHTML + '</button>';
    }
    var totalHTML = hasLogs ? '<button class="manager-cell-link" type="button" data-member-open="' + esc(m.key) + '" data-member-layer="logs" title="查看本周计时明细"><b>' + fmtHours(m.weekMinutes) + '</b></button>' : '<b>' + fmtHours(m.weekMinutes) + '</b>';
    return '<tr><td><div class="wl-week-who">' + nameHTML + '</div>' + '<span class="wl-week-company">' + esc(m.companyName || "未设公司") + '</span></td>' + cells + '<td class="num">' + totalHTML + '</td><td>' + diffHTML + '</td></tr>';
  }).join("") || '<tr><td colspan="10" class="manager-empty-cell">本周暂无计时记录</td></tr>';
  return '<section class="manager-panel"><div class="manager-panel-head"><b>本周工时</b></div><div class="tbl-wrap"><table class="manager-tbl"><thead><tr><th>成员</th>' + WEEK_DAY_NAMES.map(function(d){ return '<th class="num">' + d + '</th>'; }).join("") + '<th class="num">本周合计</th><th>上周对比</th></tr></thead><tbody>' + rows + '</tbody></table></div></section>';
}

/* ==================== 成员工作台 ==================== */

/* 每日容量与默认 8h 不同时补一行，避免「容量 240h」看着像按 8h 折算 */
function perDaySuffix(m){
  var perDay = Number(m && m.capacityMinutesPerDay) || 480;
  return perDay === 480 ? "" : '（每日 ' + fmtHours(perDay) + '）';
}
function memberKpisHTML(mv){
  var m = mv.m;
  var open = Number(m.taskTotal) || (m.tasks || []).length || mv.counts.open;
  return '<div class="member-sheet-kpis">'
    + '<div class="member-sheet-kpi"><i>未完成工作项</i><b>' + open + ' 项</b></div>'
    + '<div class="member-sheet-kpi"><i class="caliber-label">待完成预估' + caliberMarkHTML("workload.remaining", false, "查看「待完成预估」口径") + '</i><b>' + fmtHours(loadRemainingOf(m)) + '</b><span>' + (m.testRemainingMinutes ? '含测试 ' + fmtHours(m.testRemainingMinutes) + ' · ' : '') + '按 ' + (m.workdays || 0) + ' 个真实工作日容量计</span></div>'
    + '<div class="member-sheet-kpi"><i>' + esc(periodLabel()) + '已计</i><b>' + fmtHours(periodMinutes(m)) + '</b><span>' + esc(periodHint(m)) + '</span></div>'
    + '<div class="member-sheet-kpi"><i class="caliber-label">负载' + caliberMarkHTML("workload.load", false, "查看「负载」口径") + '</i><b>' + (Number(m.loadPct) || 0) + '%</b><span title="' + esc(capacityReason(m)) + '">调整后容量 ' + fmtHours(capacityOf(m)) + ' · ' + esc(gapText(capacityGapOf(m))) + (perDaySuffix(m)) + '</span></div>'
    + '</div>'
    + capacityNoteHTML(m);
}
/* 成员工作台单独一行说明容量为什么被扣：基准、真实工作日、逐条假期与调休 */
function capacityNoteHTML(m){
  var adjust = adjustmentText(m);
  return '<p class="member-state-note member-capacity-note"><b>调整后容量 ' + fmtHours(capacityOf(m)) + '</b>'
    + ' · 基准 ' + fmtHours(baseCapacityOf(m)) + '（' + (Number(m.baseWorkdays) || 0) + ' 个工作日）'
    + (adjust ? ' · 扣减 / 补回：' + esc(adjust) : ' · 窗口内无法定节假日扣减')
    + ' · ' + esc(gapText(capacityGapOf(m)))
    + (m.capacityWindowEnd ? ' · 窗口至 ' + esc(fmtDate(m.capacityWindowEnd)) : '')
    + '</p>';
}
function statePanelHTML(mv){
  var c = mv.counts;
  return '<div class="manager-panel-head"><b>当前状态</b><span class="caliber-label">口径' + caliberMarkHTML("workload.status", false, "查看「成员当前状态」口径") + '</span></div>'
    + '<div class="member-state-grid">'
    + stateTileHTML("进行中", c.doing)
    + stateTileHTML("待处理", c.backlog)
    + stateTileHTML("执行结束", c.ended, c.ended ? "" : "mute")
    + stateTileHTML("逾期", c.overdue, c.overdue ? "danger" : "mute")
    + stateTileHTML("被阻塞", c.blocked, c.blocked ? "warn" : "mute")
    + stateTileHTML("今日已计", mv.todayMinutes ? fmtHours(mv.todayMinutes) : "—")
    + (mv.tests.total || Number(mv.m.testWeekMinutes)
        ? stateTileHTML("待测试", mv.tests.waiting, mv.tests.waiting ? "" : "mute")
          + stateTileHTML("测试中", mv.tests.doing, mv.tests.doing ? "" : "mute")
          + stateTileHTML("测试待完成", mv.m.testRemainingMinutes ? fmtHours(mv.m.testRemainingMinutes) : "—", mv.m.testRemainingMinutes ? "" : "mute")
          + stateTileHTML("本周测试", mv.m.testWeekMinutes ? fmtHours(mv.m.testWeekMinutes) : "—")
        : '')
    + '</div>'
    + '<p class="member-state-note">最晚截止 ' + (c.latestDue ? esc(fmtDate(c.latestDue)) : "—")
    + ' · 最近计时 ' + (mv.lastLog ? esc(fmtDate(mv.lastLog)) : "—")
    + (c.unestimated ? ' · ' + c.unestimated + ' 项未填预估' : '')
    + (mv.tests.total ? ' · 测试项 ' + mv.tests.total + ' 项已计入负载' : '') + '</p>';
}
function stateTileHTML(label, value, tone){
  return '<div class="member-state' + (tone && tone !== "mute" ? ' ' + tone : '') + '"><i>' + label + '</i><b>' + value + '</b></div>';
}
function projectKey(reqId){ return reqId || "__none__"; }
function projectsPanelHTML(mv){
  var total = loadRemainingOf(mv.m);
  var capacity = capacityOf(mv.m);
  var body = mv.projects.length ? mv.projects.map(function(p){
    var pct = total ? Math.round((Number(p.remainingMinutes) || 0) / total * 100) : 0;
    var capPct = capacity ? Math.round((Number(p.remainingMinutes) || 0) / capacity * 100) : 0;
    var roles = memberRoleTagsHtml(p.roleTitles && p.roleTitles.length ? p.roleTitles : memberRoleTitles(p), 2);
    return '<tr class="member-proj-row' + (memberUi.projectId === projectKey(p.reqId) ? ' on' : '') + '" data-member-project="' + esc(projectKey(p.reqId)) + '" tabindex="0" title="筛选该项目下的工作项">'
      + '<td><b class="manager-drill-title">' + esc(p.name) + '</b><div class="manager-member-labels">' + roles + '</div></td>'
      + '<td class="num">' + (p.taskCount || 0) + (p.testTaskCount ? ' <span class="roster-empty">+' + p.testTaskCount + ' 测试</span>' : '') + '</td>'
      + '<td class="num"' + (p.testRemainingMinutes ? ' title="' + esc('含测试待完成 ' + fmtHours(p.testRemainingMinutes)) + '"' : '') + '>' + fmtHours(p.remainingMinutes) + '</td>'
      + '<td><div class="member-share"><span class="progress"><i style="width:' + pct + '%"></i></span><b>' + pct + '%</b></div></td>'
      + '<td class="num" title="' + esc('该项目单独占用其调整后容量的 ' + capPct + '%') + '"><b>' + capPct + '%</b></td>'
      + '</tr>';
  }).join("") : '<tr><td colspan="5" class="manager-empty-cell">该成员暂无参与项目</td></tr>';
  return '<div class="manager-panel-head"><b>参与项目</b><span>' + mv.projects.length + ' 个 · 按剩余工时拆分，不做资源预留</span></div>'
    + '<div class="tbl-wrap"><table class="manager-tbl member-drill-tbl"><thead><tr>'
    + '<th>项目 / 我的角色</th><th class="num">未完成</th><th class="num">待完成</th><th>占其负载</th><th class="num">占其容量</th>'
    + '</tr></thead><tbody>' + body + '</tbody></table></div>';
}
/* 成员工作台分页接口共用当前负载范围的筛选条件（项目集展开成 reqIds 列表） */
function workloadQueryBase(){
  var ids = workloadSetProjects().map(function(p){ return p.id; });
  var scope = (cache && cache.scope) || workloadFilter || {};
  var base = {};
  if(ids.length) base.reqIds = ids;
  else if(scope.reqId) base.reqIds = [scope.reqId];
  ["roleTitle","companyName","department"].forEach(function(k){
    if(scope[k]) base[k] = scope[k];
  });
  if(period === "days30" || period === "month"){
    var range = periodRange(period);
    base.from = range.from; base.to = range.to;
  }
  return base;
}
function memberTaskParams(extra){
  var params = Object.assign({}, workloadQueryBase(), { memberKey: memberUi.key });
  if(memberUi.projectId === "__none__") params.ungrouped = true;
  else if(memberUi.projectId) params.projectReqId = memberUi.projectId;
  if(memberUi.pub && memberUi.pub !== "all") params.pub = memberUi.pub;
  if(memberUi.taskFilter && memberUi.taskFilter !== "all") params.filter = memberUi.taskFilter;
  Object.keys(extra || {}).forEach(function(k){
    if(extra[k] !== undefined && extra[k] !== null && extra[k] !== "") params[k] = extra[k];
  });
  return params;
}
function memberLogParams(extra){
  var params = Object.assign({}, workloadQueryBase(), { memberKey: memberUi.key, logScope: memberUi.logScope });
  if(memberUi.dayIdx !== "") params.dayIdx = Number(memberUi.dayIdx);
  Object.keys(extra || {}).forEach(function(k){
    if(extra[k] !== undefined && extra[k] !== null && extra[k] !== "") params[k] = extra[k];
  });
  return params;
}
function memberTaskScopeCounts(m){
  if(memberUi.pub === "published" || memberUi.pub === "unpublished"){
    var wantPub = memberUi.pub === "published";
    if(!memberUi.projectId){
      var memberPub = wantPub ? m.taskCountsPublished : m.taskCountsUnpublished;
      if(memberPub) return normalizeCounts(memberPub);
    }else{
      var pubProject = (m.projects || []).filter(function(p){ return projectKey(p.reqId) === memberUi.projectId; })[0];
      if(pubProject){
        var projectPub = wantPub ? pubProject.countsPublished : pubProject.countsUnpublished;
        if(projectPub) return normalizeCounts(projectPub);
      }
    }
  }
  if(memberUi.projectId){
    if(memberUi.projectId === "__none__" && m.ungroupedCounts) return normalizeCounts(m.ungroupedCounts);
    var row = (m.projects || []).filter(function(p){ return projectKey(p.reqId) === memberUi.projectId; })[0];
    if(row && row.counts) return normalizeCounts(row.counts);
  }
  return memberCounts(m);
}
function tasksStateMatches(m){
  return memberTasks.key === m.key && memberTasks.projectId === memberUi.projectId
    && memberTasks.pub === memberUi.pub && memberTasks.filter === memberUi.taskFilter;
}
function resetMemberTasksState(m, useCache){
  memberTasks.seq++;
  memberTasks.loading = false;
  memberTasks.key = m.key;
  memberTasks.projectId = memberUi.projectId;
  memberTasks.pub = memberUi.pub;
  memberTasks.filter = memberUi.taskFilter;
  var cached = !!useCache && !memberUi.projectId && memberUi.pub === "all" && memberUi.taskFilter === "all";
  memberTasks.items = cached ? (m.tasks || []).slice() : [];
  memberTasks.total = cached ? (Number(m.taskTotal) || memberTasks.items.length) : 0;
  memberTasks.hasMore = cached ? (!!m.tasksHasMore || memberTasks.total > memberTasks.items.length) : false;
  memberTasks.ready = !!cached;
}
function loadMemberTasks(append){
  var m = memberByKey(memberUi.key);
  if(!m) return;
  if(!tasksStateMatches(m)) resetMemberTasksState(m, false);
  if(append && (memberTasks.loading || !memberTasks.hasMore)) return;
  var seq = ++memberTasks.seq;
  memberTasks.loading = true;
  if(!append && !memberTasks.items.length){ memberTasks.total = 0; memberTasks.hasMore = false; }
  paintMemberTasks();
  var offset = append ? memberTasks.items.length : 0;
  API.get("/api/manager/workload/member/tasks", memberTaskParams({ offset: offset, limit: TASK_PAGE })).then(function(page){
    if(seq !== memberTasks.seq) return;
    memberTasks.loading = false;
    var items = (page && page.items) || [];
    if(append){
      var known = Object.create(null);
      memberTasks.items.forEach(function(t){ known[t.id] = 1; });
      items.forEach(function(t){ if(!known[t.id]){ known[t.id] = 1; memberTasks.items.push(t); } });
    }else{
      memberTasks.items = items;
    }
    var total = page && page.total != null ? Number(page.total) : memberTasks.items.length;
    memberTasks.total = isNaN(total) ? memberTasks.items.length : total;
    memberTasks.hasMore = !!(page && page.hasMore) && memberTasks.items.length < memberTasks.total;
    memberTasks.ready = true;
    paintMemberTasks();
  }).catch(function(ex){
    if(seq !== memberTasks.seq) return;
    memberTasks.loading = false;
    memberTasks.ready = true;
    paintMemberTasks();
    toast(ex && ex.message ? ex.message : "加载工作项失败", "bad");
  });
}
function dueCellHTML(t){
  if(!t.dueDate) return '<span class="roster-empty">未设</span>';
  var state = dueState(t) || {};
  if(state.kind === "over") return '<span class="member-due over">逾期' + (state.n ? ' ' + state.n + ' 天' : '') + '</span>';
  if(state.kind === "today") return '<span class="member-due today">今天</span>';
  if(state.kind === "soon") return '<span class="member-due soon">' + esc(fmtDate(t.dueDate)) + '</span>';
  return esc(fmtDate(t.dueDate));
}
function taskRowsHTML(tasks){
  return tasks.map(function(t){
    return '<tr data-open-task="' + esc(t.id) + '" tabindex="0" title="打开工作项详情">'
      + '<td><div class="manager-task-title">' + typeBadgeHTML(t.itemType) + esc(t.title) + taskPublicationHTML(t) + '</div></td>'
      + '<td>' + assocLinkHTML("project", t.reqId, t.reqName, { plain:"未归类" }) + '</td>'
      + '<td>' + esc(taskStatusName(t)) + '</td>'
      + '<td><span class="member-pri ' + esc(String(t.priority || "P2").toLowerCase()) + '">' + esc(t.priority || "P2") + '</span></td>'
      + '<td class="num">' + dueCellHTML(t) + '</td>'
      + '<td class="num">' + (t.estimateMinutes ? fmtMinutesShort(t.estimateMinutes) : "—") + '</td>'
      + '<td class="num">' + (t.totalMinutes ? fmtMinutesShort(t.totalMinutes) : "—") + '</td></tr>';
  }).join("");
}
function tasksPanelHTML(mv){
  var m = mv.m;
  var counts = memberTaskScopeCounts(m);
  var stateOk = tasksStateMatches(m);
  var items = stateOk ? memberTasks.items : [];
  var total = stateOk ? memberTasks.total : (Number(m.taskTotal) || 0);
  var loading = !stateOk || memberTasks.loading;
  var projectOptions = '<option value="">全部项目</option>' + mv.projects.map(function(p){
    var key = projectKey(p.reqId);
    return '<option value="' + esc(key) + '"' + (memberUi.projectId === key ? ' selected' : '') + '>' + esc(p.name) + '</option>';
  }).join("");
  var filters = [["all","全部",counts.open],["doing","进行中",counts.doing],["backlog","待处理",counts.backlog],["overdue","逾期",counts.overdue],["blocked","被阻塞",counts.blocked]];
  var rows = items.length ? taskRowsHTML(items) : '<tr><td colspan="7" class="manager-empty-cell">' + (loading ? "加载中…" : "该口径下暂无工作项") + '</td></tr>';
  var more = total > items.length
    ? '<div class="member-more"><button class="btn sm" type="button" data-member-task-more' + (loading ? ' disabled' : '') + '>'
      + (loading ? '加载中…' : '加载更多（已加载 ' + items.length + ' / 共 ' + total + ' 项）') + '</button></div>'
    : '';
  return '<div class="manager-panel-head"><b>手里的工作项</b><span>共 ' + total + ' 项 · 逾期 ' + counts.overdue + ' · 被阻塞 ' + counts.blocked
    + (counts.unestimated ? ' · 未填预估 ' + counts.unestimated + ' 项' : '') + '</span></div>'
    + '<div class="member-work-tools"><div class="seg mini member-task-seg">'
    + filters.map(function(f){ return '<button type="button" data-member-task-filter="' + f[0] + '" aria-pressed="' + (memberUi.taskFilter === f[0]) + '">' + f[1] + '<b>' + f[2] + '</b></button>'; }).join("")
    + '</div><select class="mini-select' + (memberUi.projectId ? ' is-filtered' : '') + '" data-member-task-project aria-label="按项目筛选工作项">' + projectOptions + '</select>'
    + '<select class="mini-select' + (memberUi.pub !== "all" ? ' is-filtered' : '') + '" data-member-task-pub aria-label="按发布状态筛选工作项">'
    + [["all","全部发布状态"],["published","已发布"],["unpublished","未发布"]].map(function(o){
        return '<option value="' + o[0] + '"' + (memberUi.pub === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join("")
    + '</select>'
    + (memberUi.projectId ? '<button class="member-link" type="button" data-member-project-clear>清除项目筛选</button>' : '') + '</div>'
    + '<div class="tbl-wrap"><table class="manager-tbl member-drill-tbl"><thead><tr>'
    + '<th>工作项</th><th>项目</th><th>状态</th><th>优先级</th><th class="num">截止</th><th class="num">预估</th><th class="num">已计</th>'
    + '</tr></thead><tbody>' + rows + '</tbody></table></div>'
    + more;
}
/* 发起的任务：该成员作为提出人（建单账号）创建、尚未完成的工作项。
   与「手里的工作项」互补——这里的负责人可能是别人；按更新时间倒序，分页加载。 */
var MEMBER_CREATED_PAGE = 50;
var memberCreated = { userId:"", items:[], total:0, loading:false, seq:0 };
function createdRowHTML(t){
  return '<tr data-open-task="' + esc(t.id) + '" tabindex="0" title="打开工作项详情">'
    + '<td><div class="manager-task-title">' + typeBadgeHTML(t.itemType) + esc(t.title) + '</div></td>'
    + '<td>' + assocLinkHTML("project", t.reqId, t.reqName || reqNameById(t.reqId), { plain:"未归类" }) + '</td>'
    + '<td>' + esc(taskStatusName(t)) + '</td>'
    + '<td>' + (t.owner ? esc(t.owner) : '<span class="roster-empty">未指派</span>') + '</td>'
    + '<td class="num">' + dueCellHTML(t) + '</td></tr>';
}
function createdPanelHTML(items, total, loadingMore){
  var body = items.length
    ? items.map(createdRowHTML).join("")
    : '<tr><td colspan="5" class="manager-empty-cell">该成员暂无未完成的发起任务</td></tr>';
  var more = total > items.length
    ? '<div class="member-more"><button class="btn sm" type="button" data-member-created-more'
      + (loadingMore ? ' disabled' : '') + '>'
      + (loadingMore ? '加载中…' : '加载更多（已显示 ' + items.length + ' / 共 ' + total + ' 项）')
      + '</button></div>'
    : '';
  return '<div class="manager-panel-head"><b>发起的任务</b><span>该成员创建、尚未完成 · 共 ' + total + ' 项</span></div>'
    + '<div class="tbl-wrap"><table class="manager-tbl member-drill-tbl"><thead><tr>'
    + '<th>工作项</th><th>项目</th><th>状态</th><th>负责人</th><th class="num">截止</th>'
    + '</tr></thead><tbody>' + body + '</tbody></table></div>' + more;
}
function createdEmptyHTML(message){
  return '<div class="manager-panel-head"><b>发起的任务</b></div>'
    + '<p class="manager-empty-cell">' + message + '</p>';
}
function loadMemberCreated(m, append){
  var panel = document.querySelector("[data-member-created-panel]");
  if(!panel) return;
  if(!m || !m.userId){
    panel.innerHTML = createdEmptyHTML("该成员未绑定账号，无法按提出人回溯");
    return;
  }
  var more = !!append && memberCreated.userId === m.userId && !memberCreated.loading;
  if(append && !more) return;
  if(memberCreated.userId !== m.userId){
    memberCreated.userId = m.userId;
    memberCreated.items = [];
    memberCreated.total = 0;
  }
  var seq = ++memberCreated.seq;
  memberCreated.loading = true;
  if(more){
    panel.innerHTML = createdPanelHTML(memberCreated.items, memberCreated.total, true);
  }else{
    memberCreated.items = [];
    memberCreated.total = 0;
    panel.setAttribute("aria-busy", "true");
    panel.innerHTML = '<div class="manager-panel-head"><b>发起的任务</b><span>加载中…</span></div>';
  }
  var offset = more ? memberCreated.items.length : 0;
  var q = "?creators=" + encodeURIComponent(m.userId) + "&completion=open&sort=updated&offset=" + offset + "&limit=" + MEMBER_CREATED_PAGE;
  API.get("/api/tasks/list" + q).then(function(d){
    if(seq !== memberCreated.seq) return;
    var el = document.querySelector("[data-member-created-panel]");
    if(!el) return;
    memberCreated.loading = false;
    el.removeAttribute("aria-busy");
    var items = (d && d.items) || [];
    if(more){
      var known = Object.create(null);
      memberCreated.items.forEach(function(t){ known[t.id] = 1; });
      items.forEach(function(t){ if(!known[t.id]){ known[t.id] = 1; memberCreated.items.push(t); } });
    }else{
      memberCreated.items = items;
    }
    memberCreated.total = Number(d && d.total) || memberCreated.items.length;
    el.innerHTML = createdPanelHTML(memberCreated.items, memberCreated.total, false);
  }).catch(function(){
    if(seq !== memberCreated.seq) return;
    var el = document.querySelector("[data-member-created-panel]");
    if(!el) return;
    memberCreated.loading = false;
    el.removeAttribute("aria-busy");
    if(more){
      el.innerHTML = createdPanelHTML(memberCreated.items, memberCreated.total, false);
      toast("加载更多失败，请稍后重试", "bad");
    }else{
      el.innerHTML = createdEmptyHTML("加载失败，请稍后重试");
    }
  });
}
function logsStateMatches(m){
  return memberLogs.key === m.key && memberLogs.logScope === memberUi.logScope && memberLogs.dayIdx === memberUi.dayIdx;
}
function resetMemberLogsState(m, useCache){
  memberLogs.seq++;
  memberLogs.loading = false;
  memberLogs.key = m.key;
  memberLogs.logScope = memberUi.logScope;
  memberLogs.dayIdx = memberUi.dayIdx;
  var last = memberUi.logScope === "last";
  var cached = !!useCache && memberUi.dayIdx === "";
  memberLogs.items = cached ? ((last ? m.lastWeekLogs : m.weekLogs) || []).slice() : [];
  memberLogs.total = cached ? (Number(last ? m.lastWeekLogTotal : m.weekLogTotal) || memberLogs.items.length) : 0;
  memberLogs.hasMore = cached ? (!!(last ? m.lastWeekLogsHasMore : m.weekLogsHasMore) || memberLogs.total > memberLogs.items.length) : false;
  memberLogs.ready = !!cached;
}
function loadMemberLogs(append){
  var m = memberByKey(memberUi.key);
  if(!m) return;
  if(!logsStateMatches(m)) resetMemberLogsState(m, false);
  if(append && (memberLogs.loading || !memberLogs.hasMore)) return;
  var seq = ++memberLogs.seq;
  memberLogs.loading = true;
  if(!append && !memberLogs.items.length){ memberLogs.total = 0; memberLogs.hasMore = false; }
  paintMemberLogs();
  var offset = append ? memberLogs.items.length : 0;
  API.get("/api/manager/workload/member/logs", memberLogParams({ offset: offset, limit: LOG_PAGE })).then(function(page){
    if(seq !== memberLogs.seq) return;
    memberLogs.loading = false;
    var items = (page && page.items) || [];
    function logKey(l){ return String(l && (l.id || (l.date + "|" + l.taskId + "|" + l.minutes))); }
    if(append){
      var known = Object.create(null);
      memberLogs.items.forEach(function(l){ known[logKey(l)] = 1; });
      items.forEach(function(l){ var k = logKey(l); if(!known[k]){ known[k] = 1; memberLogs.items.push(l); } });
    }else{
      memberLogs.items = items;
    }
    var total = page && page.total != null ? Number(page.total) : memberLogs.items.length;
    memberLogs.total = isNaN(total) ? memberLogs.items.length : total;
    memberLogs.hasMore = !!(page && page.hasMore) && memberLogs.items.length < memberLogs.total;
    memberLogs.ready = true;
    paintMemberLogs();
  }).catch(function(ex){
    if(seq !== memberLogs.seq) return;
    memberLogs.loading = false;
    memberLogs.ready = true;
    paintMemberLogs();
    toast(ex && ex.message ? ex.message : "加载计时明细失败", "bad");
  });
}
function logRowsHTML(logs){
  return logs.map(function(l){
    var attrs = l.taskId ? ' data-open-task="' + esc(l.taskId) + '" tabindex="0" title="打开工作项详情"' : "";
    var origin = l.origin === "manual" ? ' <span class="tag tag-ghost">补记</span>' : "";
    return '<tr' + attrs + '><td class="num">' + esc(fmtDate(l.date)) + '</td>'
      + '<td><div class="manager-task-title">' + esc(l.title) + origin + '</div></td>'
      + '<td>' + assocLinkHTML("project", l.reqId, l.reqName, { plain:"未归类" }) + '</td><td class="num">' + fmtHours(l.minutes) + '</td></tr>';
  }).join("");
}
function logsPanelHTML(mv){
  var m = mv.m;
  var last = memberUi.logScope === "last";
  var start = last ? (cache && cache.lastWeekStart) : (cache && cache.weekStart);
  var stateOk = logsStateMatches(m);
  var items = stateOk ? memberLogs.items : [];
  var loading = !stateOk || memberLogs.loading;
  var dayIdxNum = memberUi.dayIdx === "" ? -1 : Number(memberUi.dayIdx);
  var serverDayMinutes = last ? m.lastWeekDayMinutes : m.dayMinutes;
  var hasServerDays = Array.isArray(serverDayMinutes) && serverDayMinutes.length >= 7;
  var dayTotals = hasServerDays ? serverDayMinutes.slice() : [0,0,0,0,0,0,0];
  if(!hasServerDays){
    items.forEach(function(l){
      var idx = Math.round((parseDay(l.date) - parseDay(start)) / 86400000);
      if(idx >= 0 && idx < 7) dayTotals[idx] += Number(l.minutes) || 0;
    });
  }
  var dayCounts = last ? m.lastWeekDayCounts : m.weekDayCounts;
  var hasServerCounts = Array.isArray(dayCounts) && dayCounts.length >= 7;
  var fallbackCount = dayIdxNum >= 0
    ? (hasServerCounts ? (Number(dayCounts[dayIdxNum]) || 0) : 0)
    : (Number(last ? m.lastWeekLogTotal : m.weekLogTotal) || items.length);
  var totalCount = stateOk && memberLogs.ready ? memberLogs.total : fallbackCount;
  if(dayIdxNum >= 0 && !(stateOk && memberLogs.ready) && hasServerCounts) totalCount = Number(dayCounts[dayIdxNum]) || 0;
  var totalMinutes;
  if(dayIdxNum >= 0){
    totalMinutes = hasServerDays ? (Number(dayTotals[dayIdxNum]) || 0)
      : items.reduce(function(n, l){ return n + (Number(l.minutes) || 0); }, 0);
  }else if(hasServerDays){
    var serverTotal = Number(last ? m.lastWeekMinutes : m.weekMinutes) || 0;
    totalMinutes = serverTotal;
    if(!serverTotal && !totalCount && items.length){
      totalMinutes = items.reduce(function(n, l){ return n + (Number(l.minutes) || 0); }, 0);
    }
  }else{
    totalMinutes = items.reduce(function(n, l){ return n + (Number(l.minutes) || 0); }, 0);
  }
  var todayIdx = last ? -1 : weekTodayIndex(start);
  var days = WEEK_DAY_NAMES.map(function(name, i){
    var on = String(memberUi.dayIdx) === String(i);
    return '<button class="member-day' + (i === todayIdx ? ' is-today' : '') + (on ? ' on' : '') + '" type="button" data-member-day="' + i + '" aria-pressed="' + on + '" title="只看 ' + name + ' 的计时">'
      + '<span>' + name + '</span><b>' + (dayTotals[i] ? fmtHours(dayTotals[i]) : "—") + '</b></button>';
  }).join("");
  var label = memberUi.dayIdx === "" ? (last ? "上周工时" : "本周工时") : (WEEK_DAY_NAMES[Number(memberUi.dayIdx)] + " · " + fmtDate(addDaysISO(start, Number(memberUi.dayIdx))));
  var rows = items.length ? logRowsHTML(items) : '<tr><td colspan="4" class="manager-empty-cell">' + (loading ? "加载中…" : "该时段暂无计时记录") + '</td></tr>';
  var more = totalCount > items.length
    ? '<div class="member-more"><button class="btn sm" type="button" data-member-log-more' + (loading ? ' disabled' : '') + '>'
      + (loading ? '加载中…' : '加载更多（已加载 ' + items.length + ' / 共 ' + totalCount + ' 条）') + '</button></div>'
    : '';
  return '<div class="manager-panel-head"><b>' + label + '</b><span>共 ' + totalCount + ' 条 · 合计 ' + fmtHours(totalMinutes) + '</span></div>'
    + '<div class="member-work-tools"><div class="seg mini">'
    + '<button type="button" data-member-log-scope="week" aria-pressed="' + (!last) + '">本周</button>'
    + '<button type="button" data-member-log-scope="last" aria-pressed="' + last + '">上周</button></div>'
    + (memberUi.dayIdx !== "" ? '<button class="member-link" type="button" data-member-day-clear>清除日期筛选</button>' : '')
    + '</div>'
    + '<div class="member-days">' + days + '</div>'
    + '<div class="tbl-wrap member-log-tbl"><table class="manager-tbl member-drill-tbl"><thead><tr>'
    + '<th class="num">日期</th><th>工作项</th><th>项目</th><th class="num">耗时</th>'
    + '</tr></thead><tbody>' + rows + '</tbody></table></div>'
    + more;
}
function memberPageHTML(mv){
  var m = mv.m;
  var roles = Array.isArray(m.roleTitles) ? m.roleTitles : memberRoleTitles(m);
  return '<div class="member-page">'
    + '<button class="member-back" type="button" data-member-back>← 返回成员负载</button>'
    + '<header class="member-page-head"><div class="member-page-id">' + avatarHTML(m.name, "xl")
    + '<div><h2>' + esc(m.name) + memberStatusTag(mv.status) + '</h2>'
    + '<div class="member-page-meta">' + companyChipHTML(m.companyName) + jobTitleSpan(m.jobTitle, roles)
    + '<span>待完成 ' + fmtHours(loadRemainingOf(m)) + (m.testRemainingMinutes ? '（含测试 ' + fmtHours(m.testRemainingMinutes) + '）' : '') + ' · ' + esc(periodLabel()) + ' ' + fmtHours(periodMinutes(m)) + '</span></div>'
    + '<div class="member-card-roles">' + memberRoleTagsHtml(roles, 6) + '</div></div></div>'
    + '<div class="member-page-actions"><button class="btn sm soft" type="button" data-member-export>' + icon("download", 13) + '导出该成员 CSV</button></div></header>'
    + memberKpisHTML(mv)
    + memberAiAdviceHTML(mv)
    + '<div class="manager-two-col"><section class="manager-panel">' + statePanelHTML(mv) + '</section>'
    + '<section class="manager-panel">' + projectsPanelHTML(mv) + '</section></div>'
    + '<section class="manager-panel" data-member-tasks-panel>' + tasksPanelHTML(mv) + '</section>'
    + '<section class="manager-panel" data-member-created-panel></section>'
    + '<section class="manager-panel" data-member-logs-panel>' + logsPanelHTML(mv) + '</section>'
    + '</div>';
}
function renderMemberPage(){
  var body = $("workloadBody"); if(!body) return;
  var m = memberByKey(memberUi.key);
  if(!m){ renderWorkload(); return; }
  var mv = memberView(m);
  body.setAttribute("aria-busy","false");
  resetMemberTasksState(m, true);
  resetMemberLogsState(m, true);
  body.innerHTML = memberPageHTML(mv);
  loadMemberCreated(m);
  loadMemberTasks(false);
  loadMemberLogs(false);
  if(memberUi.focus){
    var focus = memberUi.focus;
    memberUi.focus = "";
    requestAnimationFrame(function(){
      var el = document.querySelector(focus === "logs" ? "[data-member-logs-panel]" : "[data-member-tasks-panel]");
      if(el && el.scrollIntoView) el.scrollIntoView({ block:"start", behavior:"smooth" });
    });
  }
}
function paintMemberTasks(){
  var m = memberByKey(memberUi.key); if(!m) return;
  var el = document.querySelector("[data-member-tasks-panel]");
  if(el) el.innerHTML = tasksPanelHTML(memberView(m));
  document.querySelectorAll("[data-member-project]").forEach(function(row){
    row.classList.toggle("on", !!memberUi.projectId && row.dataset.memberProject === memberUi.projectId);
  });
}
function paintMemberLogs(){
  var m = memberByKey(memberUi.key); if(!m) return;
  var el = document.querySelector("[data-member-logs-panel]");
  if(el) el.innerHTML = logsPanelHTML(memberView(m));
}

/* ==================== 路由：名册 ⇄ 成员工作台 ==================== */

function routeMemberKey(){
  try{
    if(!window.location) return "";
    var raw = String(window.location.hash || "").replace(/^#\/?/, "");
    var qi = raw.indexOf("?");
    if((qi >= 0 ? raw.substring(0, qi) : raw) !== "workload") return "";
    if(typeof URLSearchParams !== "function") return "";
    return new URLSearchParams(raw.substring(qi + 1)).get("member") || "";
  }catch(e){ return ""; }
}
function memberHash(key){ return "#/workload" + (key ? "?member=" + encodeURIComponent(key) : ""); }
function syncMemberHash(key, push){
  try{
    if(!window.location) return;
    var hash = memberHash(key);
    if(window.location.hash === hash) return;
    if(typeof history === "undefined"){ window.location.hash = hash; return; }
    if(push) history.pushState(null, "", hash); else history.replaceState(null, "", hash);
  }catch(e){ /* file:// 等环境忽略 */ }
}
function resetMemberUi(opts){
  opts = opts || {};
  memberUi.taskFilter = "all";
  memberUi.projectId = opts.projectId || "";
  memberUi.pub = "all";
  memberUi.taskShown = TASK_PAGE;
  memberUi.logScope = opts.logScope === "last" ? "last" : "week";
  memberUi.dayIdx = opts.dayIdx === undefined || opts.dayIdx === null ? "" : String(opts.dayIdx);
  memberUi.logShown = LOG_PAGE;
  memberUi.focus = opts.focus || "";
}
function openMemberPage(key, opts){
  var m = memberByKey(key);
  if(!m) return;
  memberUi.key = key;
  memberUi.openedHere = true;
  resetMemberUi(opts);
  renderMemberPage();
  syncMemberHash(key, true);
}
function closeMemberPage(){
  memberUi.key = "";
  if(memberUi.openedHere && typeof history !== "undefined" && history.length > 1){
    memberUi.openedHere = false;
    history.back();
    if(cache) renderWorkload();
    return;
  }
  memberUi.openedHere = false;
  syncMemberHash("", false);
  if(cache) renderWorkload();
}
function refreshFromHash(){
  var key = routeMemberKey();
  if(key === memberUi.key) return;
  if(key){
    var m = memberByKey(key);
    if(!m){ memberUi.key = ""; syncMemberHash("", false); if(cache) renderWorkload(); return; }
    memberUi.key = key;
    memberUi.openedHere = false;
    resetMemberUi({});
    renderMemberPage();
    return;
  }
  memberUi.key = "";
  memberUi.openedHere = false;
  if(cache) renderWorkload();
}

/* ==================== 导出 ==================== */

function memberScopeQueryFor(memberKey, extra){
  var params = Object.assign({}, workloadQueryBase(), { memberKey: memberKey });
  Object.keys(extra || {}).forEach(function(k){
    if(extra[k] !== undefined && extra[k] !== null && extra[k] !== "") params[k] = extra[k];
  });
  return params;
}
function fetchAllMemberTasks(memberKey){
  return API.getAllPages("/api/manager/workload/member/tasks", memberScopeQueryFor(memberKey));
}
function exportWorkloadScope(){
  if(!cache || loading || filterWorkspace !== workloadWorkspace() || workloadExporting) return;
  var range = periodRange(period);
  var rows = [["成员负载", workloadScopeText(cache)], ["统计日期", todayIso(), "工时区间", periodLabel(), range.from + " ~ " + range.to],
    ["本周开始", cache.weekStart || ""], [],
    ["成员","状态","公司","空间默认岗位","项目角色（主+兼岗）","未完成工作项","逾期","被阻塞","待完成预估(h)","测试待完成(h)","基准容量(h)","调整后容量(h)","缺口/余量(h)","容量扣减","负载","本周工时(h)","上周工时(h)","区间工时(h)"].concat(WEEK_DAY_NAMES.map(function(d){ return d + "(h)"; }))];
  var members = cache.members || [];
  members.forEach(function(m){
    var counts = memberCounts(m);
    rows.push([m.name,STATUS_META[memberStatus(m, counts)].label,m.companyName || "未设公司",m.jobTitle || "",(Array.isArray(m.roleTitles) ? m.roleTitles : memberRoleTitles(m)).join(" / "),counts.open,counts.overdue,counts.blocked,
      (Number(m.remainingMinutes) || 0) / 60,(Number(m.testRemainingMinutes) || 0) / 60,(Number(m.baseCapacityMinutes) || 0) / 60,(Number(m.capacityMinutes) || 0) / 60,capacityGapOf(m) / 60,adjustmentText(m),(m.loadPct || 0) + "%",(Number(m.weekMinutes) || 0) / 60,(Number(m.lastWeekMinutes) || 0) / 60,periodMinutes(m) / 60]
      .concat(WEEK_DAY_NAMES.map(function(_,i){ return (Number((m.dayMinutes || [])[i]) || 0) / 60; })));
  });
  rows.push([], ["成员","项目","项目角色","未完成工作项","待完成预估(h)","测试待完成(h)","占其负载","占其容量"]);
  members.forEach(function(m){
    var total = loadRemainingOf(m), capacity = capacityOf(m);
    (m.projects || []).forEach(function(p){
      var share = total ? Math.round((Number(p.remainingMinutes) || 0) / total * 100) : 0;
      var capPct = capacity ? Math.round((Number(p.remainingMinutes) || 0) / capacity * 100) : 0;
      rows.push([m.name,p.name,(Array.isArray(p.roleTitles) ? p.roleTitles : memberRoleTitles(p)).join(" / "),p.taskCount,(Number(p.remainingMinutes) || 0) / 60,(Number(p.testRemainingMinutes) || 0) / 60,share + "%",capPct + "%"]);
    });
  });
  /* 明细导出必须取全量分页，不能只导出首屏 20 条 */
  var taskRows = [], logRows = [];
  function appendLists(){
    rows.push([], ["成员","项目","工作项","状态","优先级","截止","预估(h)","实际(h)"]);
    taskRows.forEach(function(r){ rows.push(r); });
    rows.push([], ["计时成员","项目","工作项","日期","耗时(h)","时段"]);
    logRows.forEach(function(r){ rows.push(r); });
    downloadCsv("成员负载-" + todayIso() + ".csv", rows);
    toast("已导出当前筛选范围", "fs");
    workloadExporting = false;
  }
  function next(i){
    if(i >= members.length){ appendLists(); return null; }
    var m = members[i];
    return fetchAllMemberTasks(m.key).then(function(tasks){
      tasks.forEach(function(t){ taskRows.push([m.name,t.reqName,t.title,taskStatusName(t),t.priority || "",fmtDate(t.dueDate),(Number(t.estimateMinutes) || 0) / 60,(Number(t.totalMinutes) || 0) / 60]); });
      return API.getAllPages("/api/manager/workload/member/logs", memberScopeQueryFor(m.key, { logScope:"week" }));
    }).then(function(logs){
      logs.forEach(function(l){ logRows.push([m.name,l.reqName,l.title,l.date,(Number(l.minutes) || 0) / 60,"本周"]); });
      return API.getAllPages("/api/manager/workload/member/logs", memberScopeQueryFor(m.key, { logScope:"last" }));
    }).then(function(logs){
      logs.forEach(function(l){ logRows.push([m.name,l.reqName,l.title,l.date,(Number(l.minutes) || 0) / 60,"上周"]); });
      return next(i + 1);
    });
  }
  workloadExporting = true;
  Promise.resolve().then(function(){ return next(0); }).catch(function(ex){
    workloadExporting = false;
    toast(ex && ex.message ? ex.message : "导出失败，请稍后重试", "bad");
  });
}
function exportMember(){
  if(!cache || loading || filterWorkspace !== workloadWorkspace() || workloadExporting) return;
  var m = memberByKey(memberUi.key); if(!m) return;
  var mv = memberView(m), counts = mv.counts, range = periodRange(period);
  var rows = [["成员工作台", m.name], ["状态", STATUS_META[mv.status].label, "统计日期", todayIso()], ["筛选范围", workloadScopeText(cache)], [],
    ["工时区间", periodLabel(), range.from + " ~ " + range.to],
    ["公司", m.companyName || "未设公司", "岗位", m.jobTitle || "", "角色", (Array.isArray(m.roleTitles) ? m.roleTitles : memberRoleTitles(m)).join(" / ")],
    ["未完成工作项", counts.open, "进行中", counts.doing, "待处理", counts.backlog],
    ["逾期", counts.overdue, "被阻塞", counts.blocked, "未填预估", counts.unestimated],
    ["待完成预估(h)", (Number(m.remainingMinutes) || 0) / 60, "测试待完成(h)", (Number(m.testRemainingMinutes) || 0) / 60, "基准容量(h)", (Number(m.baseCapacityMinutes) || 0) / 60, "调整后容量(h)", (Number(m.capacityMinutes) || 0) / 60],
    ["缺口/余量(h)", capacityGapOf(m) / 60, "容量扣减", adjustmentText(m) || "无", "负载", (Number(m.loadPct) || 0) + "%"],
    ["本周工时(h)", (Number(m.weekMinutes) || 0) / 60, "上周工时(h)", (Number(m.lastWeekMinutes) || 0) / 60, "区间工时(h)", periodMinutes(m) / 60], [],
    ["参与项目","我的角色","未完成","待完成预估(h)","测试待完成(h)","占其负载","占其容量"]
  ];
  var exportTotal = loadRemainingOf(m), exportCapacity = capacityOf(m);
  mv.projects.forEach(function(p){
    var share = exportTotal ? Math.round((Number(p.remainingMinutes) || 0) / exportTotal * 100) : 0;
    var capPct = exportCapacity ? Math.round((Number(p.remainingMinutes) || 0) / exportCapacity * 100) : 0;
    rows.push([p.name, (p.roleTitles || []).join(" / "), p.taskCount, (Number(p.remainingMinutes) || 0) / 60, (Number(p.testRemainingMinutes) || 0) / 60, share + "%", capPct + "%"]);
  });
  rows.push([], ["工作项","项目","状态","优先级","发布","截止","预估(h)","已计(h)"]);
  workloadExporting = true;
  fetchAllMemberTasks(m.key).then(function(tasks){
    tasks.forEach(function(t){ rows.push([t.title,t.reqName,taskStatusName(t),t.priority || "",taskPublicationText(t),fmtDate(t.dueDate),(Number(t.estimateMinutes) || 0) / 60,(Number(t.totalMinutes) || 0) / 60]); });
    rows.push([], ["计时日期","工作项","项目","耗时(h)","时段"]);
    return API.getAllPages("/api/manager/workload/member/logs", memberScopeQueryFor(m.key, { logScope:"week" }));
  }).then(function(logs){
    logs.forEach(function(l){ rows.push([l.date,l.title,l.reqName,(Number(l.minutes) || 0) / 60,"本周"]); });
    return API.getAllPages("/api/manager/workload/member/logs", memberScopeQueryFor(m.key, { logScope:"last" }));
  }).then(function(logs){
    logs.forEach(function(l){ rows.push([l.date,l.title,l.reqName,(Number(l.minutes) || 0) / 60,"上周"]); });
    downloadCsv("成员工作台-" + m.name + ".csv", rows);
    toast("已导出该成员的工作台数据", "fs");
    workloadExporting = false;
  }).catch(function(ex){
    workloadExporting = false;
    toast(ex && ex.message ? ex.message : "导出失败，请稍后重试", "bad");
  });
}

/* ==================== 渲染与交互 ==================== */

/* 每日容量按成员自己的计时设置折算，顶层 capacityMinutesPerDay 只是未设置时的默认值 */
function capacityHoursLabel(data){
  var perDay = Number(data && data.capacityMinutesPerDay) || 480;
  return (Math.round(perDay / 6) / 10) + "h";
}
function maxWorkdaysLabel(data){
  return Number(data && data.maxWorkdays) || 22;
}
function renderWorkload(){
  if(!cache || loading || filterWorkspace !== workloadWorkspace()) return;
  if(memberUi.key){ renderMemberPage(); return; }
  var focusKey = document.activeElement && document.activeElement.dataset.workloadFilter;
  $("workloadBody").innerHTML = workloadToolbar()
    + caliberHTML('负载 =（开发待完成 + 测试待完成）÷ 调整后容量；调整后容量按真实工作日折算：周一至周五扣除法定节假日、计入调休上班日。基准容量只按周一至周五。测试待完成 = max(0, 测试预估 − 测试窗口内已计工时)，并入成员总负载。每日容量取成员自己的计时设置（未设置按 ' + capacityHoursLabel(cache) + '），无截止日按 5 个真实工作日计，窗口上限 ' + maxWorkdaysLabel(cache) + ' 个工作日（约一个月）。窗口只决定容量，与实际截止日分开看；缺口为负表示待完成超出容量。')
    + (viewMode === 'week'
      ? weekTable()
      : '<div id="memberRoster" class="member-roster">' + rosterHTML() + '</div>');
  mountWorkloadScope();
  if(focusKey){ var field = document.querySelector('[data-workload-filter="' + focusKey + '"]'); if(field) field.focus(); }
}
function syncModeButtons(){
  var body = $("workloadBody");
  if(!body) return;
  body.querySelectorAll("[data-load-mode]").forEach(function(b){ b.setAttribute("aria-pressed", b.dataset.loadMode === viewMode); });
}
function setViewMode(mode){
  if(mode !== "person" && mode !== "week") return;
  viewMode = mode; savePrefs(); renderWorkload();
}
function resetMemberFilters(){
  ui.q = ""; ui.status = ""; ui.shown = LIST_PAGE;
  workloadFilter = { reqId:"", roleTitle:"", companyName:"", department:"", open: workloadFilter.open };
  workloadReqSetIds = [];
  loadWorkload();
}

if($("workloadBody")) $("workloadBody").addEventListener("click", function(e){
  var wlAiBtn = e.target.closest("[data-wl-ai-advice]");
  if(wlAiBtn){
    if(!cache) return;
    if(!readAiPref()){ toast("AI 助手尚未开启：在「个人设置 → AI 设置」配置后可用", "warn"); return; }
    var wlPrompt = wlAiBtn.dataset.wlAiAdvice === "member" ? workloadMemberPrompt() : workloadRosterPrompt();
    if(!wlPrompt) return;
    openAssistantLazy(wlPrompt, { send:true })
      .catch(function(ex){ toast(ex && ex.message || "打开 AI 助手失败", "bad"); });
    return;
  }
  var wlAiDismiss = e.target.closest("[data-wl-ai-dismiss]");
  if(wlAiDismiss){
    var wlWhich = wlAiDismiss.dataset.wlAiDismiss || "roster";
    if(wlWhich === "member"){
      var dmv = memberByKey(memberUi.key);
      if(dmv) wlAiDismissed[memberAiSig(memberView(dmv))] = true;
    }else{
      wlAiDismissed[wlRosterAiSig(workloadAiStats(allMemberViews()))] = true;
    }
    var wlCard = wlAiDismiss.closest("[data-wl-ai-card]");
    if(wlCard) wlCard.remove();
    return;
  }
  var filterToggle = e.target.closest("[data-wl-filter-toggle]");
  if(filterToggle){
    workloadFilter.open = !workloadFilter.open;
    renderWorkload();
    return;
  }
  var back = e.target.closest("[data-member-back]");
  if(back){ closeMemberPage(); return; }
  var modeBtn = e.target.closest("[data-load-mode]");
  if(modeBtn && cache && !loading){ setViewMode(modeBtn.dataset.loadMode); return; }
  var periodBtn = e.target.closest("[data-wl-period]");
  if(periodBtn){
    if(periodBtn.dataset.wlPeriod !== period){
      period = periodBtn.dataset.wlPeriod; savePrefs(); loadWorkload();
    }
    return;
  }
  if(e.target.closest("[data-workload-clear]")){ resetMemberFilters(); return; }
  if(e.target.closest("[data-workload-portfolio]")){ window.dispatchEvent(new CustomEvent("ds:route-go", { detail:{ view:"portfolio" } })); return; }
  if(e.target.closest("[data-member-reset]")){ ui.q = ""; ui.status = ""; ui.shown = LIST_PAGE; renderRosterOnly(); return; }
  if(e.target.closest("[data-load-export]")){ exportWorkloadScope(); return; }
  if(e.target.closest("[data-empty-action]")){ loadWorkload(); return; }
  if(e.target.closest("[data-member-export]")){ exportMember(); return; }

  if(e.target.closest("[data-wl-sortdir]")){
    ui.sortDir = wlSortDir() === "desc" ? "asc" : "desc";
    ui.shown = LIST_PAGE;
    savePrefs();
    renderRosterOnly();
    return;
  }
  var statusChip = e.target.closest("[data-member-status]");
  if(statusChip){ ui.status = ui.status === statusChip.dataset.memberStatus ? "" : statusChip.dataset.memberStatus; ui.shown = LIST_PAGE; renderRosterOnly(); return; }
  var more = e.target.closest("[data-member-more]");
  if(more){ ui.shown += LIST_PAGE; renderRosterOnly(); return; }
  var taskFilter = e.target.closest("[data-member-task-filter]");
  if(taskFilter){
    memberUi.taskFilter = taskFilter.dataset.memberTaskFilter;
    var fm = memberByKey(memberUi.key);
    if(fm){ resetMemberTasksState(fm, false); loadMemberTasks(false); }
    return;
  }
  var logScope = e.target.closest("[data-member-log-scope]");
  if(logScope){
    memberUi.logScope = logScope.dataset.memberLogScope === "last" ? "last" : "week";
    memberUi.dayIdx = "";
    var lm = memberByKey(memberUi.key);
    if(lm){ resetMemberLogsState(lm, false); loadMemberLogs(false); }
    return;
  }
  var day = e.target.closest("[data-member-day]");
  if(day){
    memberUi.dayIdx = memberUi.dayIdx === day.dataset.memberDay ? "" : day.dataset.memberDay;
    var dm = memberByKey(memberUi.key);
    if(dm){ resetMemberLogsState(dm, false); loadMemberLogs(false); }
    return;
  }
  if(e.target.closest("[data-member-day-clear]")){
    memberUi.dayIdx = "";
    var dcm = memberByKey(memberUi.key);
    if(dcm){ resetMemberLogsState(dcm, false); loadMemberLogs(false); }
    return;
  }
  var dayMore = e.target.closest("[data-member-log-more]");
  if(dayMore){ loadMemberLogs(true); return; }
  var taskMore = e.target.closest("[data-member-task-more]");
  if(taskMore){ loadMemberTasks(true); return; }
  if(e.target.closest("[data-member-project-clear]")){
    memberUi.projectId = ""; memberUi.taskFilter = "all";
    var pcm = memberByKey(memberUi.key);
    if(pcm){ resetMemberTasksState(pcm, false); loadMemberTasks(false); }
    return;
  }

  var proj = e.target.closest("[data-member-project]");
  if(proj){
    memberUi.projectId = proj.dataset.memberProject || ""; memberUi.taskFilter = "all";
    var pm = memberByKey(memberUi.key);
    if(pm){ resetMemberTasksState(pm, false); loadMemberTasks(false); }
    return;
  }
  var task = e.target.closest("[data-open-task]");
  if(task){ openTaskById(task.dataset.openTask); return; }
  if(e.target.closest("[data-member-created-more]")){ loadMemberCreated(memberByKey(memberUi.key), true); return; }

  var opener = e.target.closest("[data-member-open]");
  if(opener && cache && !loading && filterWorkspace === workloadWorkspace()){
    openMemberPage(opener.dataset.memberOpen, {
      logScope: opener.dataset.memberScope === "last" ? "last" : "week",
      dayIdx: opener.dataset.memberDay === undefined ? "" : opener.dataset.memberDay,
      focus: opener.dataset.memberLayer === "logs" ? "logs" : ""
    });
  }
});

if($("workloadBody")) $("workloadBody").addEventListener("change", function(e){
  var field = e.target.closest("[data-workload-filter]");
  if(field){
    var key = field.dataset.workloadFilter;
    if(["reqId","companyName","department","roleTitle"].indexOf(key) === -1) return;
    workloadFilter[key] = field.value;
    if(key === "reqId") syncWorkloadSetIds();
    loadWorkload();
    var next = document.querySelector('[data-workload-filter="' + key + '"]'); if(next) next.focus();
    return;
  }
  if(e.target.closest("[data-wl-group]")){
    ui.group = e.target.value; ui.shown = LIST_PAGE; savePrefs();
    renderWorkload();
    return;
  }
  if(e.target.closest("[data-wl-sort]")){
    ui.sort = e.target.value;
    ui.sortDir = SORT_DEFAULT_DIR[ui.sort] || "asc";
    ui.shown = LIST_PAGE;
    savePrefs();
    renderRosterOnly();
    return;
  }
  if(e.target.closest("[data-member-task-project]")){
    memberUi.projectId = e.target.value; memberUi.taskFilter = "all";
    var tpm = memberByKey(memberUi.key);
    if(tpm){ resetMemberTasksState(tpm, false); loadMemberTasks(false); }
    return;
  }
  if(e.target.closest("[data-member-task-pub]")){
    var pub = e.target.value;
    memberUi.pub = pub === "published" || pub === "unpublished" ? pub : "all";
    var pubm = memberByKey(memberUi.key);
    if(pubm){ resetMemberTasksState(pubm, false); loadMemberTasks(false); }
  }
});

if($("workloadBody")) $("workloadBody").addEventListener("input", function(e){
  var search = e.target.closest("[data-member-search]");
  if(!search) return;
  ui.q = search.value; ui.shown = LIST_PAGE;
  renderRosterOnly();
});

if($("workloadBody")) $("workloadBody").addEventListener("keydown", function(e){
  if(e.key !== "Enter" && e.key !== " ") return;
  var target = e.target.closest("[data-member-open],[data-open-task],[data-member-project]");
  if(!target || e.target !== target) return;
  e.preventDefault();
  target.click();
});

/* 页头的导出按钮与工具条里的是同一动作；手机页头折叠时只剩工具条那份 */
if($("pageActions")) $("pageActions").addEventListener("click", function(e){
  if(document.body.dataset.view !== "workload") return;
  if(e.target.closest("[data-workload-portfolio]")){ window.dispatchEvent(new CustomEvent("ds:route-go", { detail:{ view:"portfolio" } })); return; }
  if(e.target.closest("[data-load-export]")) exportWorkloadScope();
});

window.addEventListener("hashchange", function(){
  if(document.body.dataset.view === "workload") refreshFromHash();
});

export { enterWorkloadView, loadWorkload, refreshFromHash };
