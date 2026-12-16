/* views/project · 项目管理总览：单项目看板 + 全部项目透视表 */

import { API } from "../core/api.js";
import { $, searchInput, searchWrap, viewTitle } from "../core/dom.js";
import { icon } from "../core/icons.js";
import { fullscreenButtonHTML } from "../core/fullscreen.js";
import * as listPrefs from "../core/list-preferences.js";
import { activeView, setReturnOrigin, showView } from "../core/router.js";
import { hashParam, openTaskById } from "../core/task-actions.js";
import { readAiPref, openAssistantLazy } from "../core/ai-entry.js";
import { copyDeepLink, deepLink } from "../core/deep-link.js";
import { canEditReq, canManageProject, catNameById, dueState, projectOptionsHTML, reqNameById, rt, state, statusBucket } from "../core/state.js";
import { canOpenMemberWorkbench } from "../core/member-nav.js";
import { UI, esc, toast } from "../core/ui.js";
import { loadCategories } from "../core/app.js";
import { PRIORITIES, assocLinkHTML, versionLinkHTML, avatarHTML, demandNoText, fmtMinutesShort, itemNoText, priName, priTagHTML,
  severityBadgeHTML, taskDescText, taskPublicationHTML, taskVersionIds, typeBadgeHTML } from "../lib/format.js";
import { companyChipHTML } from "../lib/company.js";
import { DEFAULT_ROLE_TITLES, loadMemberLabelOptions, effectiveMemberRole, memberRoleTitles, labelFilterOption, labelFilterText, labelSelectOptions } from "../lib/member-labels.js";
import { loadReqs } from "./board.js";
import { gitEnabled } from "./branches.js";
import { milestoneEvidence, milestoneKindName, milestoneStatusTag, openMilestoneDetail } from "../lib/milestone-ui.js";
import { caliberMarkHTML, initCaliberHelp, registerHelp } from "../lib/caliber-help.js";
import { stagePanelHTML, stageDrillRows, openStageDrill } from "../lib/stage-panel.js";
import { summarizeStages } from "../lib/stage-hours.js";
import { caliberHTML, downloadCsv, fmtDate, fmtDeviationPct, fmtHours, loadBarHTML, openTaskTable, taskStatusName,
  trendCountDeltaText, trendDeltaClass, trendDeviationDeltaClass, trendDeviationDeltaText } from "./manager-shared.js";

registerHelp({
  "project.span": {
    title:"计划周期（工作项跨度）",
    rows:[
      ["怎么算", "取项目下工作项计划开始的最早日期与计划截止的最晚日期；没填日期的工作项不参与。", "ok"],
      ["不是项目计划", "顶部「项目目标」里的计划周期取项目自身的计划起止，和工作项跨度是两份数据，数值允许不一致。", "warn"],
      ["空值", "所有工作项都没填日期时显示「—」。", "mute"]
    ]
  },
  "project.estimate": {
    title:"预估工时合计",
    rows:[
      ["合计", "项目全部工作项的预估相加，未填预估的工作项按 0 计。", "ok"],
      ["剩余", "Σ max(0, 预估 − 实际)，只统计未完成的工作项；已超出预估的按 0 计，不出现负数。", "info"]
    ]
  },
  "project.actual": {
    title:"实际投入",
    rows:[
      ["包含什么", "项目全部工作项（待处理 / 进行中 / 已完成）的已结束计时 + 手工补记之和；进行中的计时和已作废的记录不计。", "ok"],
      ["窗口内 / 外", "测试窗口内 = 计时日期落在「测试开始 → 测试结束」窗口内的分钟（含首尾两天）；其余全部计入测试窗口外，包含评审、设计、开发、联调、项目管理等非测试时间。", "info"],
      ["没有测试窗口", "没进入过「测试中」，或测试还没结束的工作项，计时全部计入测试窗口外。", "mute"]
    ]
  },
  "project.variance": {
    title:"工时偏差（已完成工作项口径）",
    rows:[
      ["怎么算", "（已完成工作项的实际 − 预估）÷ 已完成工作项的预估；未完成的工作项不参与。", "ok"],
      ["预估为 0", "已完成工作项的预估合计为 0 时不给偏差率，显示「—」。", "mute"],
      ["别和总数相减", "分母不含未完成工作项，不能拿卡片上的总实际与总预估直接算这个百分比。", "warn"]
    ]
  }
});
initCaliberHelp();

var VIEW_KEY = "project-view";
var cache = null, seq = 0;
var projectAiDismissed = {};
var pfCache = null, expanded = {};
var moduleUi = { adding:false, deleting:"" };
/* 驾驶舱「需求与工作项」：需求走需求池分页接口（服务端 offset/limit），工作项随驾驶舱一次载入、前端分页 */
var PC_PAGE_SIZES = [10, 20, 50, 100];
var PC_PAGE_SIZE_DEFAULT = 10;
var PC_PAGE_SIZE_KEY = "ds.pcPageSize";
function pcPageSize(){
  try{
    var n = Number(localStorage.getItem(PC_PAGE_SIZE_KEY));
    return PC_PAGE_SIZES.indexOf(n) >= 0 ? n : PC_PAGE_SIZE_DEFAULT;
  }catch(e){ return PC_PAGE_SIZE_DEFAULT; }
}
function savePcPageSize(n){
  try{ localStorage.setItem(PC_PAGE_SIZE_KEY, String(n)); }catch(e){ /* 受限环境不记忆 */ }
}
var PC_DEMAND_STATUS = [["review","待评审"],["pass","已通过"],["plan","已排期"],["done","已完成"],["closed","已关闭"]];
var PC_DEMAND_STATUS_ORDER = { review:0, pass:1, plan:2, done:3, closed:4 };
var PC_DEMAND_STATUS_TAG = { review:"tag-ghost", pass:"tag-info", plan:"tag-success", done:"tag-plum", closed:"tag-ghost" };
var PC_DELIVERY_STAGES = { waiting:"待开工", active:"推进中", donePending:"待发布", delivered:"已交付" };
var PC_CLOSE_REASONS = { rej:"评审不通过", cancel:"中途取消", dup:"重复需求" };
var PC_CLOSE_STAGES = { review:"待评审", pass:"已通过", plan:"已排期", done:"已完成" };
var PC_KINDS = ["新功能","体验优化","缺陷","其他"];
var PC_TASK_STATUS = [["backlog","待处理"],["doing","进行中"],["ended","执行结束"],["done","已完成"]];
var PC_TASK_STATUS_ORDER = { backlog:0, doing:1, ended:2, done:3 };
var PC_TASK_STATUS_TAG = { backlog:"tag-ghost", doing:"tag-info", ended:"tag-warning", done:"tag-success" };
var PC_ITEM_TYPES = [["story","用户故事"],["task","任务"],["bug","缺陷"],["epic","史诗"]];
var PC_ITEM_TYPE_ORDER = { epic:0, story:1, task:2, bug:3 };
var projectContent = projectContentDefaults();
var projectContentGen = 0;
function projectContentDefaults(){
  return {
    tab:"demands",
    dem:freshDemandState(""),
    task:freshTaskState()
  };
}
function freshDemandState(reqId){
  return { reqId:reqId, versions:[], versionsReqId:"", loading:false, loaded:false, error:"", items:[], total:0, projectTotal:null,
    page:1, size:pcPageSize(), counts:{}, seq:0,
    q:"", status:"all", pri:"all", kind:"all", cat:"all", version:"all", group:"none" };
}
function freshTaskState(){
  return { q:"", status:"all", type:"all", owner:"all", category:"all", epic:"all", pri:"all", risk:"all",
    group:"none", page:1, size:pcPageSize() };
}
var deliveryCache = Object.create(null);
/* 版本 / 发布记录有变更时清掉交付资源缓存，避免项目驾驶舱继续显示旧数量 */
window.addEventListener("ds:delivery-changed", function(e){
  var id = e && e.detail && e.detail.reqId;
  if(id) delete deliveryCache[id];
  else deliveryCache = Object.create(null);
  if(document.body.dataset.view === "project" && currentMode() === "board") loadProject({ silent:true });
});
/* 标签变更按空间/项目失效；异步写入完成不能回刷用户已切换到的项目。 */
["ds:project-roles-changed","ds:member-company-changed","ds:member-job-title-changed","ds:member-label-options-changed","ds:member-roster-changed"].forEach(function(name){
  window.addEventListener(name, function(e){
    var d = e && e.detail || {};
    var eventWs = d.workspaceId || workspaceId();
    if(rosterCache.key && rosterCache.key.indexOf(eventWs + ":") === 0 && (!d.projectId || rosterCache.key === eventWs + ":" + d.projectId)){
      rosterCache.key = ""; rosterCache.data = null; rosterCache.seq++;
    }
    if(eventWs !== workspaceId() || (d.projectId && d.projectId !== rt.managerProjectId)) return;
    seq++;
    if(document.body.dataset.view === "project"){
      paintRoster();
      loadProject({ silent:true });
    }
  });
});
var projectWorkspaceId = "", memberFilter = { companyName:"", department:"", roleTitle:"" };
function workspaceId(){ return rt.currentWs && rt.currentWs.id || ""; }
var effectiveMode = null, drillSort = "default", drillSortDir = "asc", drillOnlyRisk = false, drillInitialized = false;
var DRILL_SORT_DEFAULT_DIR = { overdue: "desc", progress: "asc" };
function drillSortDirOf(){
  if(drillSort === "default") return "asc";
  return drillSortDir === "asc" || drillSortDir === "desc" ? drillSortDir : (DRILL_SORT_DEFAULT_DIR[drillSort] || "asc");
}
var DRILL_PAGE = 20, drillLimits = {}, drillGroups = {};
function drillLimit(key){ return drillLimits[key] || DRILL_PAGE; }
/* 页面标题承载项目名：面包屑只表示所在位置（项目 / 驾驶舱） */
function setPageTitle(text){
  if(viewTitle) viewTitle.textContent = text;
  var ph = $("pageTitleText") || $("pageTitle");
  if(ph) ph.textContent = text;
  document.title = text + " · 沙漏";
}
/* 未接入 Git 的空间不露出分支入口 */
var gitOn = false;
var hashRefreshHash = null;
var activeMilestoneId = "", activeMilestoneProjId = "", activeMilestoneLayer = null, pendingMsOpen = "";
/* 驾驶舱地址栏与内容保持一致：单项目带 ?id=，全部项目透视不带参数；打开里程碑详情时追加 &ms=。
   只 replaceState，避免切换项目/视图产生多余历史项，也不触发 hashchange 重进。 */
function syncProjectHash(pid, mode){
  if(activeView !== "project") return;
  var ms = activeMilestoneId && activeMilestoneProjId === pid ? activeMilestoneId : "";
  var h = mode === "drill"
    ? "#/project"
    : (pid ? "#/project?id=" + encodeURIComponent(pid) + (ms ? "&ms=" + encodeURIComponent(ms) : "") : "#/project");
  hashRefreshHash = h;
  if(String(window.location.hash || "") === h) return;
  try{ history.replaceState(null, "", window.location.pathname + window.location.search + h); }
  catch(e){ /* file:// 等受限环境：模式仍生效，只是不写地址栏 */ }
}
function openActiveMilestone(id, pid){
  if(!id) return;
  activeMilestoneId = id;
  activeMilestoneProjId = pid || rt.managerProjectId || "";
  var cur = rt.managerProjectId || activeMilestoneProjId;
  if(cur) syncProjectHash(cur, currentMode());
}
function closeActiveMilestone(id){
  if(id && activeMilestoneId !== id) return;
  activeMilestoneId = "";
  activeMilestoneProjId = "";
  activeMilestoneLayer = null;
  syncProjectHash(rt.managerProjectId, currentMode());
}
function maybeOpenPendingMilestone(){
  var mid = pendingMsOpen;
  pendingMsOpen = "";
  if(!mid || activeMilestoneId === mid) return;
  openMilestoneById(mid);
}
function enterProjectView(opts){
  opts = opts || {};
  var hashId = hashParam("id") || "";
  var hashMs = hashParam("ms") || "";
  var explicitId = opts.cockpit ? (opts.projectId || hashId || "") : hashId;
  if(explicitId){
    /* 深链或显式点开某个项目：临时切到单项目驾驶舱，不改写用户持久化的视图偏好 */
    rt.managerProjectId = explicitId;
    effectiveMode = "board";
    pendingMsOpen = hashMs;
  }else{
    effectiveMode = opts.cockpit ? "board" : null;
    pendingMsOpen = "";
  }
  hashRefreshHash = String(window.location.hash || "");
  gitEnabled().then(function(on){
    if(on === gitOn) return;
    gitOn = on;
    if(activeView === "project" && cache) renderProject();
  });
  listPrefs.load(VIEW_KEY).then(function(){
    if(rt.reqsLoaded) loadProject();
    else loadReqs().then(loadProject);
  });
}
/* 同一视图内 hash 变了（后退/前进/手改地址栏的 ?id=）：对齐当前项目与模式，不整页重进 */
function refreshFromHash(){
  if(activeView !== "project") return;
  var h = String(window.location.hash || "");
  if(h === hashRefreshHash) return;
  hashRefreshHash = h;
  var id = hashParam("id") || "";
  var msId = hashParam("ms") || "";
  if(id){
    if(rt.managerProjectId === id && currentMode() === "board" && cache && cache.project && cache.project.id === id){
      if(msId === activeMilestoneId) return;
      if(!msId){
        if(activeMilestoneId && activeMilestoneLayer){ UI.closeModal(activeMilestoneLayer); return; }
        activeMilestoneId = "";
        return;
      }
      activeMilestoneId = "";
      openMilestoneById(msId);
      return;
    }
    rt.managerProjectId = id;
    effectiveMode = "board";
    pendingMsOpen = msId;
  }else{
    effectiveMode = null;
    pendingMsOpen = "";
  }
  if(rt.reqsLoaded) loadProject(); else loadReqs().then(loadProject);
}
/* 临时覆盖只影响本次浏览：点项目名跳看板不改写用户持久化偏好 */
function currentMode(){ return effectiveMode || listPrefs.viewMode(VIEW_KEY); }
function selectableReqs(){
  var visible = rt.reqList.filter(function(r){ return !r.workspaceId || r.workspaceId === workspaceId(); });
  var list = visible.filter(function(r){ return !r.archivedAt || r.id === rt.managerProjectId; });
  return list.length ? list : visible;
}
function selectedProject(){
  var list = selectableReqs();
  if(!list.length) return null;
  var hit = list.filter(function(r){ return r.id === rt.managerProjectId; })[0];
  if(!hit){ hit = list[0]; rt.managerProjectId = hit.id; }
  return hit;
}
function loadProject(opts){
  opts = opts || {};
  var body = $("projectBody");
  if(!body) return;
  if(currentMode() === "drill"){ loadDrill(opts); return; }
  var selected = selectedProject();
  if(!selected){
    seq++; cache = null; rosterCache.seq++; rosterCache.key = ""; rosterCache.data = null;
    projectContent = projectContentDefaults(); projectContentGen++;
    setPageTitle("项目驾驶舱");
    syncProjectHash("", "board");
    body.innerHTML = UI.emptyState({icon:"folder", title:"还没有项目", text:"先在「项目」里创建项目。"});
    return;
  }
  setPageTitle(selected.name || "项目驾驶舱");
  syncProjectHash(selected.id, "board");
  var wsId = workspaceId();
  if(projectWorkspaceId !== wsId || !cache || !cache.project || cache.project.id !== selected.id){
    moduleUi = { adding:false, deleting:"" };
    memberFilter = { companyName:"", department:"", roleTitle:"" };
    rosterUi = { companyName:"", department:"", roleTitle:"", selected:new Set(), batchRole:"" };
    milestoneState = { reqId:"", loading:false, error:"", data:null, total:0, hasMore:false };
    milestoneSeq++;
    projectRiskState = { reqId:"", loading:false, error:"", data:null };
    projectRiskSeq++;
    projectContent = projectContentDefaults();
    projectContentGen++;
  }
  projectWorkspaceId = wsId;
  var current = ++seq;
  if(!opts.silent) body.innerHTML = UI.skeletonCards(3);
  API.get("/api/manager/projects/" + encodeURIComponent(selected.id)).then(function(data){
    if(current !== seq || wsId !== workspaceId() || selected.id !== rt.managerProjectId) return;
    cache = data; renderProject(); maybeOpenPendingMilestone();
  }).catch(function(ex){ if(current === seq && wsId === workspaceId() && selected.id === rt.managerProjectId) body.innerHTML = UI.errorState(ex.message); });
}
/* ---------- 阶段投入：与版本页同一份口径，只换范围 ---------- */
var stageMode = "actual";
function projectStageList(){
  return (cache && cache.tasks ? cache.tasks : []).filter(function(t){ return t.itemType !== "epic"; });
}
function projectStagePanelHTML(){
  var list = projectStageList();
  var s = summarizeStages(list);
  var name = (cache && cache.project && cache.project.name) || "";
  return stagePanelHTML({
    stage:s, mode:stageMode, title:"阶段投入",
    sub:"全部工作项 " + s.items + " 项 · " + s.timed + " 项有计时 · 史诗不计入",
    scope:"项目 · " + name,
    denomLabel:"本项目实际工时"
  });
}
function repaintProjectStage(){
  var box = document.getElementById("projectStagePanel");
  if(!box) return;
  box.innerHTML = projectStagePanelHTML();
}
function openProjectStageDrill(el){
  var key = el && el.dataset ? el.dataset.stageDrill : "";
  if(!key) return;
  var list = projectStageList();
  var rows = stageDrillRows(list, {
    catName:function(id){ return catNameById(id) || "未分类"; }
  });
  openStageDrill({
    scopeLabel:"项目 · " + ((cache && cache.project && cache.project.name) || ""),
    stageKey:key,
    rows:rows
  });
}
function metric(label, value, foot, kind, help){
  var mark = help ? caliberMarkHTML(help.key, !!help.warn, "查看「" + label + "」口径") : "";
  return '<div class="manager-kpi-wrap">'
    + '<button class="manager-kpi" type="button" data-project-metric="' + kind + '">'
    + '<span>' + esc(label) + '</span><b>' + value + '</b><small>' + esc(foot) + '</small></button>'
    + mark + '</div>';
}
function distRow(label, value, total, kind, cls){
  var pct = total ? Math.round(value / total * 100) : 0;
  return '<button class="manager-dist-row" type="button" data-project-metric="' + kind + '"><span><i class="manager-dot ' + (cls || "") + '"></i>' + label + '</span><span class="progress"><i style="width:' + pct + '%"></i></span><b>' + value + '</b></button>';
}
function weeklyChart(weeks){
  var max = 1;
  weeks.forEach(function(w){ max = Math.max(max, w.created, w.completed); });
  return '<div class="manager-week-chart">' + weeks.map(function(w){
    return '<div class="manager-week" title="' + esc(w.start) + '：新增 ' + w.created + ' / 完成 ' + w.completed + '">'
      + '<span class="manager-week-bars"><i class="created" style="height:' + Math.round(w.created / max * 100) + '%"></i><i class="completed" style="height:' + Math.round(w.completed / max * 100) + '%"></i></span>'
      + '<small>' + esc(fmtDate(w.start)) + '</small></div>';
  }).join("") + '</div><div class="manager-chart-legend"><span><i class="created"></i>新增</span><span><i class="completed"></i>完成</span></div>';
}
/* 项目成员表的容量口径：后端按真实工作日折算，这里只做展示与兜底 */
function memberCapacity(m){ return Number(m && m.capacityMinutes) || 0; }
function memberBaseCapacity(m){ return m && m.baseCapacityMinutes != null ? Number(m.baseCapacityMinutes) || 0 : memberCapacity(m); }
function memberCapacityGap(m){
  if(m && m.capacityGapMinutes != null) return Number(m.capacityGapMinutes) || 0;
  return memberCapacity(m) - (Number(m && m.remainingMinutes) || 0);
}
function memberGapText(gap){
  if(gap < 0) return '缺口 ' + fmtHours(-gap);
  if(gap > 0) return '余量 ' + fmtHours(gap);
  return '刚好持平';
}
function memberGapTone(gap){ return gap < 0 ? "over" : (gap === 0 ? "warn" : "ok"); }
function memberAdjustmentText(m){
  return ((m && m.capacityAdjustments) || []).map(function(a){
    var span = a.from === a.to ? fmtDate(a.from) : fmtDate(a.from) + "~" + fmtDate(a.to);
    var minutes = Number(a.minutes) || 0;
    return a.type === "holiday"
      ? a.name + " " + span + " −" + fmtHours(Math.abs(minutes))
      : span + " " + (a.name || "调休上班") + " +" + fmtHours(minutes);
  }).join("；");
}
function memberCapacityReason(m){
  var parts = ['基准 ' + fmtHours(memberBaseCapacity(m)) + '（' + (Number(m && m.baseWorkdays) || 0) + ' 个工作日）'];
  if(memberCapacity(m) !== memberBaseCapacity(m)){
    parts.push('调整后 ' + fmtHours(memberCapacity(m)) + '（' + (Number(m && m.workdays) || 0) + ' 个真实工作日）');
  }
  var adjust = memberAdjustmentText(m);
  if(adjust) parts.push('扣减 / 补回：' + adjust);
  if(m && m.capacityWindowStart && m.capacityWindowEnd){
    parts.push('容量窗口 ' + fmtDate(m.capacityWindowStart) + "~" + fmtDate(m.capacityWindowEnd));
  }
  return parts.join("；");
}
function memberRows(members){
  if(!members.length) return '<tr><td colspan="6" class="manager-empty-cell">暂无未完成工作项</td></tr>';
  return members.map(function(m){
    var gap = memberCapacityGap(m);
    var uid = m.userId || "";
    var avatar = (uid && canOpenMemberWorkbench(uid))
      ? '<span class="member-avatar-link" data-member-avatar="' + esc(uid) + '" role="button" tabindex="0" title="查看 ' + esc(m.name) + ' 的工作台">' + avatarHTML(m.name, "sm") + '</span>'
      : avatarHTML(m.name, "sm");
    return '<tr data-member-key="' + esc(m.key) + '" tabindex="0" title="查看该成员的项目工作项"><td><span class="manager-person">' + avatar + '<b>' + esc(m.name) + '</b></span><div class="manager-member-labels">' + companyChipHTML(m.companyName) + (m.jobTitle ? '<span class="roster-empty">空间岗位：' + esc(m.jobTitle) + '</span>' : '') + memberRoleTitles(m).map(function(r){ return '<span class="tag tag-ghost">' + esc(r) + '</span>'; }).join("") + '</div></td>'
      + '<td class="num">' + m.taskCount + '</td><td class="num"' + (m.testRemainingMinutes ? ' title="' + esc('含测试剩余 ' + fmtHours(m.testRemainingMinutes)) + '"' : '') + '><b>' + fmtHours(m.remainingMinutes) + '</b><span class="foot-note capacity-note-inline" title="' + esc(memberCapacityReason(m)) + '">调整后容量 ' + fmtHours(memberCapacity(m)) + ' · ' + esc(memberGapText(gap)) + '</span></td>'
      + '<td class="num">' + fmtHours(m.actualWeekMinutes) + '</td><td>' + loadBarHTML(m.loadPct) + '</td>'
      + '<td><span class="mini-tag ' + memberGapTone(gap) + '" title="' + esc(memberCapacityReason(m)) + '">' + esc(memberGapText(gap)) + '</span> ' + (m.overloaded ? '<span class="mini-tag over">超载</span>' : (m.loadPct >= 85 ? '<span class="mini-tag warn">接近满载</span>' : '<span class="mini-tag ok">正常</span>')) + '</td></tr>';
  }).join("");
}
/* ---------- 成员与角色：空间默认岗位 + 项目主角色覆盖 + 兼岗 ---------- */
var rosterCache = { key:"", data:null, loading:false, error:null, seq:0, options:{}, promise:null };
var rosterUi = { companyName:"", department:"", roleTitle:"", selected:new Set(), batchRole:"" };
var rosterWrites = new Set();
function uniqueLabels(values){ return Array.from(new Set(values.filter(Boolean))).sort(function(a,b){ return a.localeCompare(b,"zh-CN"); }); }
function roleCandidates(current){
  return uniqueLabels((rosterCache.options.roleTitles || DEFAULT_ROLE_TITLES).concat(["全栈工程师","产品经理",current === "__custom__" ? "" : current || ""]))
    .filter(function(role){ return role !== "__custom__" && role !== "__unset__"; });
}
function filterLabelOptions(values, selected, all, unset){
  return labelSelectOptions(uniqueLabels(values).map(labelFilterOption), selected, all, unset);
}
function matchesMemberLabels(m, f){
  var roles = memberRoleTitles(m), company = String(m.companyName || "").trim(), department = String(m.department || "").trim();
  return (!f.companyName || (f.companyName === "__unset__" ? !company : company === labelFilterText(f.companyName)))
    && (!f.department || (f.department === "__unset__" ? !department : department === labelFilterText(f.department)))
    && (!f.roleTitle || (f.roleTitle === "__unset__" ? !roles.length : roles.indexOf(labelFilterText(f.roleTitle)) !== -1));
}
function memberLabelFilters(list, f, prefix){
  return '<div class="manager-label-filters"><label>公司 <select class="mini-select" data-' + prefix + '-filter="companyName">'
    + filterLabelOptions(list.map(function(m){ return m.companyName; }), f.companyName, "全部公司", "未设公司") + '</select></label>'
    + '<label>部门 <select class="mini-select" data-' + prefix + '-filter="department">'
    + filterLabelOptions(list.map(function(m){ return m.department; }), f.department, "全部部门", "未设部门") + '</select></label>'
    + '<label>角色 <select class="mini-select" data-' + prefix + '-filter="roleTitle">'
    + filterLabelOptions(list.reduce(function(a,m){ return a.concat(memberRoleTitles(m)); }, []), f.roleTitle, "全部角色", "未设角色") + '</select></label>'
    + '<button class="btn sm soft" type="button" data-' + prefix + '-clear>' + icon("close", 13) + '清除筛选</button></div>';
}
function rosterPanel(){
  return '<section class="manager-panel roster-panel"><div class="manager-panel-head"><b>成员与项目角色</b>'
    + '<div class="roster-head-meta"><span class="hg-save-state" id="rosterSaveState" data-save-state role="status" aria-live="polite"></span>'
    + '<span id="rosterSummary" aria-live="polite">加载中…</span></div>'
    + '<p class="roster-note">公司与默认岗位在空间设置中维护；项目主角色留空时沿用空间默认岗位，可另设最多 5 个兼岗。项目角色只影响展示与筛选，不改变权限；空间查看者不参与项目。</p>'
    + '<div id="rosterTools"></div><div class="tbl-wrap"><table class="manager-tbl roster-tbl"><thead id="rosterHeader"></thead>'
    + '<tbody id="rosterBody"><tr><td colspan="8" class="manager-empty-cell">加载中…</td></tr></tbody></table></div></section>';
}
function roleOptions(role){
  return '<option value=""' + (!role ? ' selected' : '') + '>沿用空间默认岗位</option>'
    + roleCandidates(role).map(function(r){ return '<option value="' + esc(r) + '"' + (r === role ? ' selected' : '') + '>' + esc(r) + '</option>'; }).join("")
    + '<option value="__custom__"' + (role === "__custom__" ? ' selected' : '') + '>自定义项目角色…</option>';
}
function rosterRoleSelect(m, canEdit){
  var role = m.roleTitle || "", effective = effectiveMemberRole(m);
  var source = m.roleSource || (role ? "project" : (m.jobTitle ? "workspace" : "unset"));
  return (canEdit ? '<select class="mini-select roster-role" data-roster-role="' + esc(m.userId) + '" aria-label="' + esc(m.displayName || m.username || m.userId) + '的项目主角色"' + (rosterBusy() ? ' disabled' : '') + '>' + roleOptions(role) + '</select>'
    : '<span class="tag tag-ghost">' + esc(effective || "未设角色") + '</span>')
    + '<small class="roster-role-source">' + esc(source === "project" ? "本项目覆盖 · " + effective : (source === "workspace" ? "空间默认 · " + effective : "未设岗位（空间与项目均未设置）")) + '</small>';
}
/** 项目权限：管理者可就地调整（空间主/管理员及其本人行固定展示，避免把自己降级后失去入口） */
function rosterAccessCell(m, canManage){
  var label = m.access === "read" ? "只读" : (m.access === "test" ? "可测试" : "可参与");
  var privileged = m.source === "空间主" || m.source === "空间管理员";
  var self = rt.currentUser && String(m.userId) === String(rt.currentUser.id);
  if(!canManage || privileged || self){
    var tone = m.access === "test" ? "test" : (m.access === "read" ? "read" : "write");
    return '<span class="roster-access ' + tone + '">' + label + '</span>';
  }
  var options = [["write", "可参与"], ["test", "可测试"], ["read", "只读"], ["none", "不可见"]]
    .map(function(o){ return '<option value="' + o[0] + '"' + (m.access === o[0] ? " selected" : "") + '>' + o[1] + '</option>'; }).join("");
  return '<select class="mini-select roster-access-select" data-roster-access="' + esc(m.userId)
    + '" aria-label="' + esc((m.displayName || m.username || m.userId) + "在本项目的权限") + '"'
    + (rosterBusy() ? " disabled" : "") + '>' + options + '</select>';
}
function rosterBusy(){ return rosterWrites.has(rosterCache.key); }
function filteredRoster(){ return (rosterCache.data && rosterCache.data.members || []).filter(function(m){ return matchesMemberLabels(m, rosterUi); }); }
function rosterContext(){
  var pid = cache && cache.project && (cache.project.reqId || cache.project.id), ws = workspaceId();
  if(!pid || !ws || rosterCache.key !== ws + ":" + pid || !rosterCache.data || !rosterCache.data.canEditRole || rosterCache.loading) return null;
  return { projectId:pid, workspaceId:ws, key:rosterCache.key, revision:rosterCache.seq,
    base:"/api/workspaces/" + encodeURIComponent(ws) + "/projects/" + encodeURIComponent(pid) + "/member-roles" };
}
function sameRoster(ctx){ return !!ctx && ctx.key === rosterCache.key && ctx.workspaceId === workspaceId() && ctx.projectId === rt.managerProjectId; }
/* 候选字典是空间级配置，只有空间主/管理员能维护；项目负责人可改角色但不能改字典。 */
function canManageLabelOptions(){
  var ws = rt.currentWs;
  return !!ws && ws.type === "shared" && ["owner", "admin"].indexOf(ws.myRole) !== -1;
}
function editableRoster(ctx){ return sameRoster(ctx) && ctx.revision === rosterCache.seq && rosterCache.data && rosterCache.data.canEditRole; }
function paintRoster(){
  var body = $("rosterBody"), summary = $("rosterSummary"), tools = $("rosterTools"), header = $("rosterHeader");
  if(!body) return;
  if(tools) tools.innerHTML = "";
  if(header) header.innerHTML = "";
  if(rosterCache.error || rosterCache.loading || !rosterCache.data){
    if(summary) summary.textContent = rosterCache.error ? "加载失败" : "加载中…";
    body.innerHTML = '<tr><td colspan="8" class="manager-empty-cell">' + (rosterCache.error ? '花名册加载失败：' + esc(rosterCache.error.message || "网络异常") + ' <button class="link-btn" type="button" data-roster-retry>重试</button>' : '加载中…') + '</td></tr>';
    return;
  }
  var all = rosterCache.data.members || [], list = filteredRoster(), canEdit = !!rosterCache.data.canEditRole, busy = rosterBusy();
  var disabled = busy ? ' disabled' : '';
  /* 仅对当前过滤结果执行批量操作，隐藏行不保留选中。 */
  var visibleIds = new Set(list.map(function(m){ return m.userId; }));
  rosterUi.selected.forEach(function(id){ if(!visibleIds.has(id)) rosterUi.selected.delete(id); });
  if(summary) summary.textContent = list.length + " / " + all.length + " 位成员 · " + uniqueLabels(all.map(function(m){ return m.companyName; })).length + " 家公司" + (busy ? " · 正在处理…" : "");
  if(tools) tools.innerHTML = memberLabelFilters(all, rosterUi, "roster")
    + (canEdit ? '<div class="roster-actions"><button class="btn sm" type="button" data-roster-copy' + disabled + '>从其他项目复制</button>'
      + (canManageLabelOptions() ? '<button class="btn sm ghost" type="button" data-roster-options' + disabled + '>管理角色候选</button>' : '') + '</div>'
      + '<div class="roster-batch"><span aria-live="polite">已选 ' + rosterUi.selected.size + ' 人</span><label>项目主角色 <select class="mini-select" data-roster-batch-role' + disabled + '>' + roleOptions(rosterUi.batchRole) + '</select></label>'
      + '<button class="btn sm primary" type="button" data-roster-batch' + (busy || !rosterUi.selected.size ? ' disabled' : '') + '>批量设置</button><button class="btn sm ghost" type="button" data-roster-unselect' + disabled + '>取消选择</button>'
      + '<small>沿用默认只清除项目主角色覆盖，不清除兼岗。全选仅当前过滤行。</small></div>' : '');
  if(header) header.innerHTML = '<tr>' + (canEdit ? '<th class="roster-check"><label class="roster-check-label"><input type="checkbox" data-roster-all aria-label="全选当前过滤成员"' + (list.length && rosterUi.selected.size === list.length ? ' checked' : '') + (busy || !list.length ? ' disabled' : '') + '><span>全选当前过滤成员</span></label></th>' : '')
    + '<th>成员</th><th>公司</th><th>空间默认岗位</th><th>项目主角色</th><th>兼岗</th><th>项目权限</th><th>可见来源</th></tr>';
  var allBox = header && header.querySelector("[data-roster-all]");
  if(allBox) allBox.indeterminate = rosterUi.selected.size > 0 && rosterUi.selected.size < list.length;
  body.innerHTML = list.map(function(m){
    var name = m.displayName || m.username || m.userId;
    var secondary = m.secondaryRoleTitles || [];
    return '<tr data-roster-user="' + esc(m.userId) + '">'
      + (canEdit ? '<td class="roster-check"><label class="roster-check-label"><input type="checkbox" data-roster-check="' + esc(m.userId) + '" aria-label="选择' + esc(name) + '"' + (rosterUi.selected.has(m.userId) ? ' checked' : '') + disabled + '><span>选择' + esc(name) + '</span></label></td>' : '')
      + '<td data-label="成员"><span class="manager-person">' + avatarHTML(name, "sm") + '<span class="roster-who"><b>' + esc(name) + '</b><small>@' + esc(m.username || m.userId) + '</small></span></span></td>'
      + '<td data-label="公司">' + companyChipHTML(m.companyName) + '</td>'
      + '<td data-label="空间默认岗位">' + esc(m.jobTitle || "未设岗位") + '</td>'
      + '<td data-label="项目主角色">' + rosterRoleSelect(m, canEdit) + '</td>'
      + '<td data-label="兼岗"><div class="manager-member-labels">' + secondary.map(function(r){ return '<span class="tag tag-ghost">' + esc(r) + '</span>'; }).join("")
      + (canEdit ? '<button class="btn sm ' + (secondary.length ? "ghost" : "add") + '" type="button" data-roster-secondary="' + esc(m.userId) + '" aria-label="编辑' + esc(name) + '的兼岗"' + disabled + '>' + (secondary.length ? "编辑兼岗" : "+ 添加兼岗") + '</button>' : (!secondary.length ? '<span class="roster-empty">无兼岗</span>' : '')) + '</div></td>'
      + '<td data-label="项目权限">' + rosterAccessCell(m, !!rosterCache.data.canManageAccess) + '</td>'
      + '<td data-label="可见来源"><span class="roster-source">' + esc(m.source || "") + '</span></td></tr>';
  }).join("") || '<tr><td colspan="' + (canEdit ? 8 : 7) + '" class="manager-empty-cell">' + (all.length ? '没有匹配的成员，请清除筛选' : '当前没有可见的项目成员') + '</td></tr>';
}
function loadRoster(reqId, force){
  var ws = workspaceId();
  if(!reqId || !ws) return Promise.resolve(null);
  var key = ws + ":" + reqId;
  if(!force && rosterCache.key === key){ paintRoster(); return rosterCache.promise || Promise.resolve(rosterCache.data); }
  if(rosterCache.key && rosterCache.key !== key) rosterUi = { companyName:"", department:"", roleTitle:"", selected:new Set(), batchRole:"" };
  rosterCache = { key:key, data:null, loading:true, error:null, seq:rosterCache.seq + 1, options:{}, promise:null };
  var my = rosterCache.seq;
  paintRoster();
  var rosterBase = "/api/workspaces/" + encodeURIComponent(ws) + "/projects/" + encodeURIComponent(reqId) + "/members";
  function fetchRosterPage(offset, acc, first){
    return API.get(rosterBase, { offset: offset, limit: 100 }).then(function(data){
      var fresh = data || {};
      var rows = fresh.members || [];
      acc = acc.concat(rows);
      if(first === null) first = fresh;
      if(fresh.membersHasMore) return fetchRosterPage(acc.length, acc, first);
      first.members = acc;
      first.membersTotal = typeof first.membersTotal === "number" ? first.membersTotal : acc.length;
      first.membersOffset = 0;
      first.membersLimit = acc.length;
      first.membersHasMore = false;
      return first;
    });
  }
  var request = Promise.all([
    fetchRosterPage(0, [], null),
    loadMemberLabelOptions(ws, !!force).catch(function(){ return { roleTitles:DEFAULT_ROLE_TITLES }; })
  ]).then(function(values){
    if(my !== rosterCache.seq || key !== rosterCache.key || ws !== workspaceId() || reqId !== rt.managerProjectId) return null;
    rosterCache.data = values[0]; rosterCache.options = values[1] || {}; rosterCache.loading = false;
    paintRoster(); return values[0];
  }).catch(function(ex){
    if(my !== rosterCache.seq || ws !== workspaceId() || reqId !== rt.managerProjectId) return null;
    rosterCache.loading = false; rosterCache.error = ex; paintRoster(); return null;
  });
  rosterCache.promise = request;
  return request;
}
function startRosterWrite(ctx){
  if(!editableRoster(ctx) || rosterWrites.has(ctx.key)) return false;
  rosterWrites.add(ctx.key); paintRoster(); return true;
}
function finishRosterWrite(ctx){ rosterWrites.delete(ctx.key); if(sameRoster(ctx)) paintRoster(); }
function rosterSaving(){ UI.setSaveState($("rosterSaveState"), "saving", "保存中…"); }
function rosterSaved(){ UI.setSaveState($("rosterSaveState"), "saved", "已保存 · " + UI.clockNow()); }
function rosterSaveFailed(){ UI.setSaveState($("rosterSaveState"), "error", "保存失败，已恢复原值"); }
function announceRosterChange(ctx, message){
  toast(message, "fs");
  window.dispatchEvent(new CustomEvent("ds:project-roles-changed", { detail:{ projectId:ctx.projectId, workspaceId:ctx.workspaceId } }));
}
function customRole(value, prev){
  if(value !== "__custom__") return Promise.resolve(value || "");
  return UI.showPrompt({ title:"自定义项目主角色", desc:"只设置本项目主角色；不修改空间默认岗位或兼岗。", label:"项目角色名称", value:prev || "", maxLength:32, required:true });
}
function rosterMember(id){ return (rosterCache.data && rosterCache.data.members || []).filter(function(m){ return m.userId === id; })[0]; }
function saveRosterRole(sel){
  var m = rosterMember(sel.dataset.rosterRole), ctx = rosterContext(), value = sel.value;
  if(!m || !startRosterWrite(ctx)) return;
  customRole(value, m.roleTitle).then(function(title){
    if(title === null || !editableRoster(ctx)) return;
    rosterSaving();
    return API.put(ctx.base + "/" + encodeURIComponent(m.userId), { roleTitle:title }).then(function(){
      rosterWrites.delete(ctx.key);
      rosterSaved();
      announceRosterChange(ctx, title ? "已设置项目主角色「" + title + "」" : "已沿用空间默认岗位，兼岗保持不变");
    });
  }).catch(function(ex){ rosterSaveFailed(); toast(ex.message || "项目角色设置失败，请重试", "bad"); }).finally(function(){ finishRosterWrite(ctx); });
}
function saveRosterAccess(sel){
  var m = rosterMember(sel.dataset.rosterAccess), ctx = rosterContext(), value = sel.value;
  if(!m || !startRosterWrite(ctx)) return;
  rosterSaving();
  API.put("/api/workspaces/" + encodeURIComponent(ctx.workspaceId) + "/project-access",
    { userId:m.userId, projectId:ctx.projectId, access:value }).then(function(){
      rosterWrites.delete(ctx.key);
      rosterSaved();
      announceRosterChange(ctx, "已调整 " + (m.displayName || m.userId) + " 在本项目的权限");
    }).catch(function(ex){
      rosterSaveFailed();
      toast(ex.message || "权限调整失败，请重试", "bad");
    }).finally(function(){ finishRosterWrite(ctx); });
}
function saveRosterSecondary(id){
  var m = rosterMember(id), ctx = rosterContext();
  if(!m || !startRosterWrite(ctx)) return;
  UI.showPrompt({ title:"编辑兼岗", label:"兼岗角色（逗号分隔）", value:(m.secondaryRoleTitles || []).join("，"), required:false, maxLength:164,
    desc:"最多 5 个角色，用中文或英文逗号分隔，每个最多 32 字。重复项自动合并；留空清除兼岗，不改变项目主角色或空间默认岗位。" }).then(function(value){
      if(value === null || !editableRoster(ctx)) return;
      var roles = uniqueLabels(value.split(/[,，]/).map(function(s){ return s.trim(); }));
      if(roles.length > 5 || roles.some(function(r){ return Array.from(r).length > 32; })) throw new Error("最多 5 个兼岗，每个最多 32 字；请重新编辑");
      rosterSaving();
      return API.put(ctx.base + "/" + encodeURIComponent(id), { roleTitle:m.roleTitle || "", secondaryRoleTitles:roles }).then(function(){
        rosterWrites.delete(ctx.key); rosterSaved(); announceRosterChange(ctx, "已更新兼岗，项目主角色保持不变");
      });
    }).catch(function(ex){ rosterSaveFailed(); toast(ex.message || "兼岗设置失败，请重试", "bad"); }).finally(function(){ finishRosterWrite(ctx); });
}
function chooseRosterBatchRole(sel){
  var value = sel.value, ctx = rosterContext();
  if(value !== "__custom__"){ if(ctx && !rosterBusy()) rosterUi.batchRole = value; return; }
  if(!startRosterWrite(ctx)) return;
  customRole(value, rosterUi.batchRole).then(function(title){ if(title !== null && editableRoster(ctx)) rosterUi.batchRole = title; })
    .catch(function(ex){ toast(ex.message || "自定义项目角色输入失败", "bad"); }).finally(function(){ finishRosterWrite(ctx); });
}
function saveRosterBatch(){
  var ctx = rosterContext(), ids = filteredRoster().filter(function(m){ return rosterUi.selected.has(m.userId); }).map(function(m){ return m.userId; }), value = rosterUi.batchRole;
  if(!ids.length || !startRosterWrite(ctx)) return;
  customRole(value, "").then(function(title){
    if(title === null || !editableRoster(ctx)) return;
    return UI.showConfirm({ title:"批量设置 " + ids.length + " 位成员", danger:false, okText:"确认设置",
      msg:esc(title ? "将项目主角色设为「" + title + "」。" : "只清除本项目主角色覆盖，沿用各自空间默认岗位。") + "<br>不修改兼岗、公司或权限。" }).then(function(ok){
        if(!ok || !editableRoster(ctx)) return;
        rosterSaving();
        return API.put(ctx.base, { userIds:ids, roleTitle:title }).then(function(result){
          rosterWrites.delete(ctx.key);
          rosterSaved();
          if(sameRoster(ctx)){ rosterUi.selected.clear(); rosterUi.batchRole = title; }
          announceRosterChange(ctx, "已批量更新 " + (result.updated || 0) + " 位成员；兼岗保持不变");
        });
      });
  }).catch(function(ex){ rosterSaveFailed(); toast(ex.message || "批量设置失败，未更新，请重试", "bad"); }).finally(function(){ finishRosterWrite(ctx); });
}
function openRosterCopy(){
  var ctx = rosterContext();
  if(!ctx || rosterBusy()) return;
  var projects = rt.reqList.filter(function(p){ return p.id !== ctx.projectId && (!p.workspaceId || p.workspaceId === ctx.workspaceId); });
  var layer = document.createElement("div");
  layer.className = "modal-layer side"; layer.setAttribute("role","dialog"); layer.setAttribute("aria-modal","true"); layer.setAttribute("aria-label","从其他项目复制项目角色");
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); },0); };
  layer.innerHTML = '<form class="sheet roster-copy-sheet"><div class="sheet-head"><h2>从其他项目复制项目角色</h2><button class="icon-btn sm" type="button" data-copy-close aria-label="关闭">' + icon("close",15) + '</button></div>'
    + '<div class="sheet-body"><p class="roster-note">仅复制同空间、双方都有的成员的有效主角色（含空间继承）与兼岗，形成本项目覆盖快照；不修改公司、空间默认岗位或权限。默认跳过目标已有项目主角色覆盖或兼岗的成员；来源未设项目角色且未继承岗位的不复制。</p>'
    + '<label for="rosterCopyProject">来源项目</label><select id="rosterCopyProject" class="mini-select"' + (!projects.length ? ' disabled' : '') + '>'
    + projectOptionsHTML(projects) + '</select>'
    + (!projects.length ? '<p class="roster-note">当前没有可见的同空间其他项目。</p>' : '')
    + '<label class="roster-copy-overwrite"><input type="checkbox" data-copy-overwrite>覆盖目标已有项目主角色与兼岗（需再次确认）</label>'
    + '<p data-copy-status role="status" aria-live="polite"></p></div><div class="sheet-foot"><button class="btn" type="button" data-copy-close>取消</button><button class="btn primary" type="submit"' + (!projects.length ? ' disabled' : '') + '>复制项目角色</button></div></form>';
  document.body.appendChild(layer);
  layer.addEventListener("click",function(e){ if(e.target.closest("[data-copy-close]")) UI.closeModal(layer); });
  layer.querySelector("form").addEventListener("submit",function(e){
    e.preventDefault();
    var sourceId = layer.querySelector("select").value, overwrite = layer.querySelector("[data-copy-overwrite]").checked;
    if(!projects.some(function(p){ return p.id === sourceId; }) || !startRosterWrite(ctx)) return;
    var controls = layer.querySelectorAll('select,input,button[type="submit"]');
    controls.forEach(function(el){ el.disabled = true; });
    var status = layer.querySelector("[data-copy-status]"); status.textContent = "正在处理…";
    var confirmation = overwrite ? UI.showConfirm({ title:"覆盖目标项目角色？", msg:"将覆盖共同成员在本项目已有的项目主角色与兼岗；此操作无法撤销。", okText:"确认覆盖" }) : Promise.resolve(true);
    confirmation.then(function(ok){
      if(!ok || !layer.classList.contains("open") || !editableRoster(ctx)){ status.textContent = "已取消，未复制"; return; }
      return API.post(ctx.base + "/copy", { sourceProjectId:sourceId, overwrite:overwrite }).then(function(result){
        var message = "已复制 " + (result.copied || 0) + " 位成员，跳过 " + (result.skipped || 0) + " 位成员";
        status.textContent = message; rosterWrites.delete(ctx.key); announceRosterChange(ctx, message);
      });
    }).catch(function(ex){ status.textContent = ex.message || "复制失败，请重试"; status.setAttribute("role","alert"); })
      .finally(function(){ finishRosterWrite(ctx); if(layer.isConnected) controls.forEach(function(el){ el.disabled = !editableRoster(ctx); }); });
  });
  UI.openModal(layer, "select");
}
function filteredProjectMembers(){ return (cache && cache.members || []).filter(function(m){ return matchesMemberLabels(m, memberFilter); }); }
function projectMemberTasks(key){
  return (cache.tasks || []).filter(function(t){ return statusBucket(t) !== "done" && statusBucket(t) !== "ended" && (t.ownerUserId || t.owner || "unassigned") === key; });
}
function exportProjectMembers(){
  if(!cache) return;
  var rows = [["项目成员负载", cache.project.name], ["公司", memberFilter.companyName === "__unset__" ? "未设公司" : labelFilterText(memberFilter.companyName) || "全部公司", "部门", memberFilter.department === "__unset__" ? "未设部门" : labelFilterText(memberFilter.department) || "全部部门", "角色", memberFilter.roleTitle === "__unset__" ? "未设角色" : labelFilterText(memberFilter.roleTitle) || "全部角色"], [],
    ["成员","公司","空间默认岗位","项目有效角色（主+兼岗）","未完成工作项","待完成预估(小时)","测试待完成(小时)","基准容量(小时)","调整后容量(小时)","缺口/余量(小时)","容量扣减","本周已计(小时)","负载"]];
  var members = filteredProjectMembers();
  members.forEach(function(m){ rows.push([m.name,m.companyName || "未设公司",m.jobTitle || "",memberRoleTitles(m).join(" / "),m.taskCount,hoursNum(m.remainingMinutes),hoursNum(m.testRemainingMinutes),hoursNum(m.baseCapacityMinutes),hoursNum(m.capacityMinutes),hoursNum(memberCapacityGap(m)),memberAdjustmentText(m) || "无",hoursNum(m.actualWeekMinutes),m.loadPct + "%"]); });
  rows.push([], ["成员","工作项","状态","截止","预估(小时)","实际(小时)"]);
  members.forEach(function(m){ projectMemberTasks(m.key).forEach(function(t){ rows.push([m.name,t.title,taskStatusName(t),fmtDate(t.dueDate),hoursNum(t.estimateMinutes),hoursNum(t.totalMinutes)]); }); });
  downloadCsv("项目成员负载.csv", rows); toast("已导出当前筛选成员与工作项", "fs");
}
function modeSeg(){
  var mode = currentMode();
  return '<div class="seg mini">'
    + '<button type="button" data-pv-mode="board" aria-pressed="' + (mode === "board") + '">单项目</button>'
    + '<button type="button" data-pv-mode="drill" aria-pressed="' + (mode === "drill") + '">全部项目透视</button>'
    + '</div>';
}
/* 项目名只出现在页面标题里，切换入口用菜单而不是同名下拉 */
function projectSwitchButton(){
  if(selectableReqs().length < 2) return "";
  return '<button class="btn sm" type="button" id="btnProjectSwitch" aria-haspopup="true" aria-expanded="false">切换项目</button>';
}
function openProjectSwitch(anchor){
  var list = selectableReqs();
  if(!anchor || list.length < 2) return;
  var menu = document.createElement("div");
  menu.className = "menu";
  menu.style.minWidth = "220px";
  menu.innerHTML = list.map(function(r){
    var cur = r.id === rt.managerProjectId;
    return '<button class="menu-item" type="button" data-switch-project="' + esc(r.id) + '"'
      + (cur ? ' disabled aria-current="true"' : "") + '>'
      + '<span>' + esc(r.name) + (r.archivedAt ? "（已归档）" : "") + '</span>'
      + '<span class="k">' + (cur ? "当前" : "") + '</span></button>';
  }).join("");
  UI.openPop(menu, anchor, { align:"left", onClose:function(){ menu.remove(); } });
  menu.addEventListener("click", function(e){
    var b = e.target.closest("[data-switch-project]");
    if(!b) return;
    UI.closeAllPops();
    rt.managerProjectId = b.dataset.switchProject;
    loadProject();
  });
}
function dayDiff(from, to){
  function utc(s){ var a = String(s).slice(0, 10).split("-"); return Date.UTC(Number(a[0]), Number(a[1]) - 1, Number(a[2])); }
  return Math.round((utc(to) - utc(from)) / 86400000);
}
function projectTrendHTML(t){
  if(!t) return "";
  var od = Number(t.overdueDelta) || 0, bd = Number(t.blockedDelta) || 0;
  var devNow = t.deviationPctNow, devPrev = t.deviationPctPrev, devDelta = t.deviationDelta;
  var hasDevNow = devNow !== null && devNow !== undefined;
  var hasDevPrev = devPrev !== null && devPrev !== undefined;
  var devFoot;
  if(hasDevNow && hasDevPrev) devFoot = "前 7 天 " + fmtDeviationPct(devPrev) + " · 近 7 天完成 " + (Number(t.completedNow) || 0) + " 项";
  else if(hasDevNow) devFoot = "前 7 天无完成项 · 近 7 天完成 " + (Number(t.completedNow) || 0) + " 项";
  else if(hasDevPrev) devFoot = "近 7 天无完成项 · 前 7 天 " + fmtDeviationPct(devPrev);
  else devFoot = "近 14 天没有带预估的完成项";
  function item(label, value, deltaText, deltaCls, foot){
    return '<div class="hg-trend-item"><span class="hg-trend-label">' + esc(label) + '</span>'
      + '<span class="hg-trend-main"><b>' + esc(String(value)) + '</b><em class="' + deltaCls + '">' + esc(deltaText) + '</em></span>'
      + '<small class="hg-trend-foot">' + esc(foot) + '</small></div>';
  }
  var since = t.since ? " · 7 天前即 " + fmtDate(t.since) : "";
  return '<div class="project-brief-trend">'
    + '<span class="project-brief-label">近 7 天趋势' + esc(since) + '</span>'
    + '<div class="hg-trend-grid">'
    + item("逾期工作项", Number(t.overdueNow) || 0, trendCountDeltaText(od), trendDeltaClass(od, "bad"), "7 天前 " + (Number(t.overduePrev) || 0))
    + item("被阻塞", Number(t.blockedNow) || 0, trendCountDeltaText(bd), trendDeltaClass(bd, "warn"), "7 天前 " + (Number(t.blockedPrev) || 0))
    + item("工时偏差", hasDevNow ? fmtDeviationPct(devNow) : "—", trendDeviationDeltaText(devDelta), trendDeviationDeltaClass(devDelta), devFoot)
    + '</div></div>';
}
function projectBrief(p, m, c, members){
  var facts = [];
  facts.push('<span><i>负责人</i><b>' + esc(p.ownerName || "未指定") + '</b></span>');
  facts.push('<span><i>计划周期</i><b>' + (p.plannedStart || p.plannedEnd
    ? esc(fmtDate(p.plannedStart) + " → " + fmtDate(p.plannedEnd))
    : "未设置") + '</b></span>');
  var daysLeft = p.plannedEnd && cache.today ? dayDiff(cache.today, p.plannedEnd) : null;
  if(daysLeft !== null){
    facts.push('<span><i>计划' + (daysLeft < 0 ? "超期" : "剩余") + '</i><b' + (daysLeft < 0 ? ' style="color:var(--danger-fg)"' : "") + '>'
      + Math.abs(daysLeft) + ' 天</b></span>');
  }
  facts.push('<span><i>首版上线</i><b>' + (p.firstReleasedAt ? esc(fmtDate(p.firstReleasedAt)) : "未标记") + '</b></span>');

  var risks = [];
  if(!p.ownerName) risks.push('<span class="mini-tag warn">未指定负责人</span>');
  if(c.overdue) risks.push('<span class="mini-tag over">逾期 ' + c.overdue + ' 项</span>');
  if(c.blocked) risks.push('<span class="mini-tag warn">被阻塞 ' + c.blocked + ' 项</span>');
  var overloaded = (members || []).filter(function(x){ return x.overloaded; }).length;
  if(overloaded) risks.push('<span class="mini-tag over">' + overloaded + ' 人超载</span>');
  if(daysLeft !== null && daysLeft < 0 && (m.progressPct || 0) < 100) risks.push('<span class="mini-tag over">已超计划结束 ' + Math.abs(daysLeft) + ' 天</span>');
  if(!risks.length) risks.push('<span class="mini-tag ok">暂无风险信号</span>');

  return (p.archivedAt ? '<div class="project-brief-archived">该项目已归档：默认列表不再展示，数据完整保留。</div>' : '')
    + '<section class="manager-panel project-brief"><div class="project-brief-main">'
    + '<span class="project-brief-label">项目目标</span>'
    + '<p class="project-brief-goal' + (p.objective ? "" : " muted") + '">' + esc(p.objective || p.description || "未填写项目目标，可在「编辑项目」中补充") + '</p>'
    + '<div class="project-brief-facts">' + facts.join("") + '</div></div>'
    + '<div class="project-brief-risk"><span class="project-brief-label">风险信号</span><div>' + risks.join("") + '</div></div>'
    + projectTrendHTML(cache.trend)
    + '</section>';
}
/* AI 主动建议：先用规则筛出风险信号，用户点击后才把汇总事实交给助手；不自动调用模型 */
function projectAiSignals(){
  if(!cache) return null;
  var p = cache.project || {}, m = cache.metrics || {}, c = cache.counts || {}, members = cache.members || [];
  var overdue = (metricTasks("overdue") || []).length;
  var blocked = (metricTasks("blocked") || []).length;
  var overloaded = members.filter(function(x){ return x.overloaded; }).sort(function(a, b){
    return (Number(b.loadPct) || 0) - (Number(a.loadPct) || 0);
  });
  var daysLeft = p.plannedEnd && cache.today ? dayDiff(cache.today, p.plannedEnd) : null;
  var planOver = daysLeft !== null && daysLeft < 0 && (m.progressPct || 0) < 100;
  var list = [];
  if(overdue) list.push({ key:"overdue", text:"逾期 " + overdue + " 项", tone:"over" });
  if(blocked) list.push({ key:"blocked", text:"被阻塞 " + blocked + " 项", tone:"warn" });
  if(overloaded.length) list.push({ key:"overload", text:overloaded.length + " 人超载", tone:"over" });
  if(planOver) list.push({ key:"plan", text:"已超计划结束 " + Math.abs(daysLeft) + " 天", tone:"over" });
  if(!list.length) return null;
  var sig = [p.id || "", cache.today || "", list.map(function(x){ return x.key; }).join(","),
    overdue, blocked, overloaded.length, planOver ? daysLeft : ""].join("|");
  return { p:p, m:m, c:c, members:members, overdue:overdue, blocked:blocked, overloaded:overloaded,
    daysLeft:daysLeft, list:list, sig:sig };
}
function projectAiAdviceHTML(){
  var s = projectAiSignals();
  if(!s || projectAiDismissed[s.sig]) return "";
  var aiOn = readAiPref();
  var tags = s.list.map(function(x){ return '<span class="mini-tag ' + x.tone + '">' + esc(x.text) + '</span>'; }).join("");
  return '<section class="ai-advice" data-project-ai-card aria-label="AI 项目建议">'
    + '<div class="ai-advice-head"><span class="ai-advice-badge"><span class="spark" aria-hidden="true">✦</span>AI 建议</span>'
    + '<span class="tag tag-ghost">规则检测 · 只读</span>'
    + '<span class="ai-advice-meta">点击后才调用 AI，不会自动创建或修改任何对象</span>'
    + '<span class="ai-advice-sp"></span>'
    + '<button class="icon-btn xs" type="button" data-project-ai-dismiss aria-label="收起本次建议" title="收起本次建议">' + icon("close", 12) + '</button></div>'
    + '<div class="ai-advice-body">'
    + '<div class="ai-advice-verdict"><span>当前项目有 ' + s.list.length + ' 类风险信号</span>' + tags + '</div>'
    + '<p class="ai-advice-text">可以先让 AI 根据当前项目事实给出处理顺序与推进建议；AI 只输出建议草稿，由你确认后再动手。</p>'
    + (aiOn
        ? '<div class="ai-advice-acts"><button class="btn sm primary" type="button" data-project-ai-advice><span class="spark" aria-hidden="true">✦</span> 让 AI 给出处理建议</button>'
          + '<span class="ai-advice-foot">会带上逾期、阻塞、成员负载与计划周期等当前汇总事实</span></div>'
        : '<div class="ai-advice-degraded">' + icon("alert", 13)
          + '<span>AI 助手尚未开启：在「个人设置 → AI 设置」配置后可用。</span></div>')
    + '</div></section>';
}
function projectAdvicePrompt(s){
  if(!s) return "";
  var p = s.p, m = s.m, tasks = cache.tasks || [];
  var lines = [];
  lines.push("请基于以下项目事实，给出项目风险处理建议（只输出建议草稿，由我确认后自行操作）：");
  lines.push("- 项目：" + (p.name || "未命名"));
  lines.push("- 负责人：" + (p.ownerName || "未指定"));
  lines.push("- 计划周期：" + (p.plannedStart || p.plannedEnd
    ? fmtDate(p.plannedStart) + " 至 " + fmtDate(p.plannedEnd) : "未设置")
    + (s.daysLeft !== null ? "（" + (s.daysLeft < 0 ? "已超期 " + Math.abs(s.daysLeft) + " 天" : "剩余 " + s.daysLeft + " 天") + "）" : ""));
  lines.push("- 整体完成度：" + (m.progressPct || 0) + "%，工作项 " + tasks.length + " 项，未完成 "
    + ((s.c.backlog || 0) + (s.c.doing || 0) + (s.c.ended || 0)) + " 项");
  lines.push("- 逾期 " + s.overdue + " 项，被阻塞 " + s.blocked + " 项，超载成员 " + s.overloaded.length + " 人");
  var overTasks = tasks.filter(function(t){ return t.boardColumn !== "done" && dueState(t).kind === "over"; }).slice(0, 5);
  if(overTasks.length){
    lines.push("- 逾期工作项（最多 5 项）：" + overTasks.map(function(t){
      return t.title + "（截止 " + (t.dueDate || "未设") + (t.ownerName ? "，负责人 " + t.ownerName : "") + "）";
    }).join("；"));
  }
  var blockedTasks = tasks.filter(function(t){ return t.boardColumn !== "done" && t.blocked; }).slice(0, 5);
  if(blockedTasks.length){
    lines.push("- 被阻塞工作项（最多 5 项）：" + blockedTasks.map(function(t){
      return t.title + "（" + (t.blockedReason || "未填写阻塞原因") + (t.ownerName ? "，负责人 " + t.ownerName : "") + "）";
    }).join("；"));
  }
  if(s.overloaded.length){
    lines.push("- 超载成员（最多 5 人）：" + s.overloaded.slice(0, 5).map(function(x){
      return x.name + "（负载 " + (x.loadPct || 0) + "%，待完成 " + fmtHours(x.remainingMinutes)
        + "，调整后容量 " + fmtHours(x.capacityMinutes) + "）";
    }).join("；"));
  }
  lines.push("");
  lines.push("请按优先级输出：1）最先处理的 2–3 件事及理由；2）每件事建议的具体动作和推进角色；3）处理后如何验证效果；4）需要人工确认的风险点。");
  lines.push("只输出建议草稿供人工确认：不要创建或修改任何对象，不要编造未列出的对象、数字或人名。");
  return lines.join("\n");
}
function deliveryPanel(p){
  var data = deliveryCache[p.id] || {};
  function card(kind, label, value, foot){
    return '<button class="project-delivery-card" type="button" data-project-open="' + kind + '">'
      + '<b>' + esc(value) + '</b><span>' + esc(label) + '</span><small>' + esc(foot) + '</small></button>';
  }
  function valueOf(key){
    if(data[key] === undefined) return "—";
    if(data[key] === null) return "—";
    return String(data[key]);
  }
  function footOf(key, loading, failed){
    if(data[key] === undefined) return loading;
    if(data[key] === null) return failed;
    return "";
  }
  function casesFoot(){
    if(data.cases === undefined) return "加载中";
    if(data.cases === null) return "加载失败";
    if(data.plans === undefined || data.plans === null) return "用例库";
    return data.plans + " 个测试计划";
  }
  return '<section class="manager-panel project-delivery"><div class="manager-panel-head"><b>交付资源</b><span>打开时自动按本项目筛选</span></div>'
    + '<div class="project-delivery-grid">'
    + card("docs", "文档", valueOf("docs"), footOf("docs", "加载中", "加载失败") || "需求 / 方案文档")
    + card("tests", "测试用例", valueOf("cases"), casesFoot())
    + card("versions", "版本", valueOf("versions"), footOf("versions", "加载中", "加载失败") || "首版 / 迭代")
    + (gitOn ? card("branches", "分支", valueOf("branches"), footOf("branches", "加载中", "加载失败") || "代码分支 · 进行中") : "")
    + '</div></section>';
}
/* ---------- 项目里程碑：状态由版本发布证据 / 工作项状态 / 人工确认推导 ---------- */
var milestoneState = { reqId:"", loading:false, error:"", data:null, total:0, hasMore:false };
var milestoneSeq = 0;
function milestoneKeyMilestoneTag(m){
  return m.keyMilestone ? '<span class="tag tag-primary">关键</span>' : "";
}
function notifyMilestonesChanged(reqId){
  window.dispatchEvent(new CustomEvent("ds:milestones-changed", { detail:{ reqId:reqId } }));
}
function milestoneStats(list){
  var live = list.filter(function(m){ return m.status !== "canceled"; });
  var achieved = live.filter(function(m){ return m.status === "achieved" || m.status === "achieved_rolled_back"; }).length;
  var overdue = live.filter(function(m){ return m.status === "overdue"; }).length;
  var pending = live.length - achieved - overdue;
  var next = live.filter(function(m){ return (m.status === "pending" || m.status === "overdue") && m.targetDate; })
    .sort(function(a, b){ return String(a.targetDate).localeCompare(String(b.targetDate)); })[0];
  var nextText = "—";
  if(next){
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var days = Math.ceil((new Date(next.targetDate + "T00:00:00") - today) / 86400000);
    nextText = days < 0 ? "逾期 " + Math.abs(days) + " 天" : (days === 0 ? "今天" : days + " 天");
  }
  return { achieved:achieved, pending:pending, overdue:overdue, next:nextText, nextName:next ? next.name : "" };
}
function milestoneRowHTML(m){
  return '<tr data-ms-open="' + esc(m.id) + '" tabindex="0" title="打开里程碑详情">'
    + '<td class="ms-name"><b>' + esc(m.name) + '</b>' + milestoneKeyMilestoneTag(m) + '</td>'
    + '<td>' + esc(milestoneKindName(m.kind)) + (m.versionName ? '<span class="ms-sub">' + assocLinkHTML("version", m.versionId, m.versionName, { req:m.reqId }) + '</span>' : '') + '</td>'
    + '<td class="num">' + esc(fmtDate(m.targetDate)) + '</td>'
    + '<td>' + esc(m.ownerName || "未指派") + '</td>'
    + '<td>' + milestoneStatusTag(m) + '</td>'
    + '<td class="ms-evidence">' + esc(milestoneEvidence(m)) + '</td>'
    + '<td class="ms-gap">' + esc(m.gapText || "—") + '</td>'
    + '<td class="ms-remind">' + esc(m.remindText || "—") + '</td></tr>';
}
function milestonePanelInner(){
  var head = '<div class="manager-panel-head"><b>里程碑</b><span>状态按证据推导，不可手改</span>'
    + (cache && cache.canWriteProject ? '<button class="btn sm" type="button" data-ms-create>新建里程碑</button>' : "") + '</div>';
  if(milestoneState.loading && !milestoneState.data){
    return head + '<div class="manager-empty-cell">加载中…</div>';
  }
  if(milestoneState.error){
    return head + '<div class="manager-empty-cell">' + esc(milestoneState.error) + '</div>'
      + '<div class="phase-acts"><button class="btn sm ghost" type="button" data-ms-retry>重试</button></div>';
  }
  var list = milestoneState.data || [];
  if(!list.length){
    return head + '<div class="manager-empty-cell">还没有里程碑。里程碑只标记结果，不占工作项计数、预估与燃尽。</div>';
  }
  var stats = milestoneStats(list);
  return head
    + '<div class="ms-stats">'
    + '<div><b>' + stats.achieved + '</b><span>已达成</span></div>'
    + '<div><b>' + stats.pending + '</b><span>未达成</span></div>'
    + '<div><b class="' + (stats.overdue ? "ms-danger" : "") + '">' + stats.overdue + '</b><span>已延期</span></div>'
    + '<div><b>' + esc(stats.next) + '</b><span>距下个节点' + (stats.nextName ? " · " + esc(stats.nextName) : "") + '</span></div>'
    + '</div>'
    + '<div class="tbl-wrap"><table class="manager-tbl ms-tbl"><thead><tr><th>里程碑</th><th>达成方式</th><th class="num">目标日期</th>'
    + '<th>负责人</th><th>状态</th><th>证据</th><th>缺口证据</th><th>提醒</th></tr></thead><tbody>'
    + list.map(milestoneRowHTML).join("") + '</tbody></table></div>'
    + (milestoneState.hasMore
        ? '<div class="phase-acts"><button class="btn sm ghost" type="button" data-ms-more>加载更多（已显示 '
          + list.length + ' / 共 ' + (milestoneState.total || 0) + ' 条）</button></div>'
          + '<p class="foot-note">上方统计基于已加载的 ' + list.length + ' 条，加载更多后会更新。</p>'
        : "");
}
function paintMilestones(){
  var box = $("projectMilestones");
  if(!box) return;
  box.innerHTML = milestonePanelInner();
}
function loadMilestones(reqId, force, opts){
  opts = opts || {};
  if(!reqId) return;
  var append = !!opts.append && milestoneState.reqId === reqId && !!milestoneState.data;
  if(milestoneState.reqId !== reqId){
    milestoneState = { reqId:reqId, loading:true, error:"", data:null, total:0, hasMore:false };
  }else if(force){
    milestoneState.loading = true;
    milestoneState.error = "";
    milestoneState.data = null;
    milestoneState.total = 0;
    milestoneState.hasMore = false;
  }else if(milestoneState.data && !append){
    paintMilestones();
    return;
  }else if(!milestoneState.data){
    milestoneState.loading = true;
  }
  paintMilestones();
  var current = ++milestoneSeq;
  var offset = append ? (milestoneState.data || []).length : 0;
  API.get("/api/milestones", { reqId:reqId, offset:offset, limit:20 }).then(function(page){
    if(current !== milestoneSeq || milestoneState.reqId !== reqId || rt.managerProjectId !== reqId) return;
    page = page || {};
    var rows = page.items || [];
    milestoneState.loading = false;
    milestoneState.data = append ? (milestoneState.data || []).concat(rows) : rows;
    milestoneState.total = Number(page.total || 0) || milestoneState.data.length;
    milestoneState.hasMore = !!page.hasMore;
    paintMilestones();
  }).catch(function(ex){
    if(current !== milestoneSeq || milestoneState.reqId !== reqId) return;
    milestoneState.loading = false;
    milestoneState.error = ex.message || "里程碑加载失败";
    paintMilestones();
  });
}
function openMilestoneDetailById(id){
  var hit = (milestoneState.data || []).filter(function(m){ return m.id === id; })[0];
  if(!hit) return;
  var reqId = hit.reqId || milestoneState.reqId;
  openActiveMilestone(id, reqId);
  activeMilestoneLayer = openMilestoneDetail(hit, {
    canWrite: !!(cache && cache.canWriteProject),
    onChanged: function(changedReqId){
      loadMilestones(changedReqId || reqId, true);
      notifyMilestonesChanged(changedReqId || reqId);
    },
    onClose: function(){ closeActiveMilestone(id); }
  });
}
/* 通知深链：只带里程碑 ID，先读详情换出所属项目，再按项目写权限决定操作按钮 */
function openMilestoneById(id, provided){
  var pending = provided ? Promise.resolve(provided) : API.get("/api/milestones/" + encodeURIComponent(id));
  return pending.then(function(ms){
    if(!ms || !ms.reqId){ toast("里程碑缺少所属项目，无法定位", "warn"); return; }
    rt.managerProjectId = ms.reqId;
    var canWrite;
    if(cache && cache.project && cache.project.id === ms.reqId){
      canWrite = Promise.resolve(!!cache.canWriteProject);
    }else{
      canWrite = API.get("/api/manager/projects/" + encodeURIComponent(ms.reqId))
        .then(function(p){ return !!(p && p.canWriteProject); })
        .catch(function(){ return false; });
    }
    return canWrite.then(function(ok){
      openActiveMilestone(ms.id, ms.reqId);
      activeMilestoneLayer = openMilestoneDetail(ms, {
        canWrite: ok,
        onChanged: function(reqId){
          loadMilestones(reqId || ms.reqId, true);
          notifyMilestonesChanged(reqId || ms.reqId);
        },
        onClose: function(){ closeActiveMilestone(ms.id); }
      });
    });
  }).catch(function(ex){
    toast(ex.message || "无法打开里程碑，请稍后重试", "warn");
  });
}
function defaultMilestoneDate(offsetDays){
  var d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}
/* 负责人候选取项目花名册：没有未完成工作项的成员也要能指派，
   不能用「成员负载」口径的 cache.members（只含有在办工作项的人）。 */
function milestoneOwnerCandidates(pid){
  var ws = workspaceId();
  if(!ws || !pid) return null;
  if(rosterCache.key !== ws + ":" + pid || !rosterCache.data) return null;
  return (rosterCache.data.members || []).filter(function(m){ return m.userId; }).map(function(m){
    return { id:m.userId, name:m.displayName || m.username || m.userId };
  });
}
function paintMilestoneOwner(sel, preferredId){
  if(!sel) return;
  var pid = rt.managerProjectId, key = workspaceId() + ":" + pid;
  var opts = milestoneOwnerCandidates(pid);
  if(opts === null){
    var project = cache && cache.project || {};
    if(rosterCache.key === key && rosterCache.error){
      /* 花名册失败时只保留后端兜底的那一个默认值，不假装成完整候选 */
      sel.innerHTML = project.ownerUserId
        ? '<option value="' + esc(project.ownerUserId) + '">' + esc(project.ownerName || project.ownerUserId) + '（项目负责人）</option>'
        : '<option value="">成员加载失败</option>';
      sel.disabled = !project.ownerUserId;
      return;
    }
    sel.innerHTML = '<option value="">加载成员…</option>';
    sel.disabled = true;
    return;
  }
  if(!opts.length){
    sel.innerHTML = '<option value="">暂无项目成员</option>';
    sel.disabled = true;
    return;
  }
  var ids = Object.create(null);
  opts.forEach(function(o){ ids[o.id] = true; });
  var current = sel.value || preferredId || "";
  if(!ids[current]) current = ids[preferredId] ? preferredId : opts[0].id;
  sel.innerHTML = opts.map(function(o){
    return '<option value="' + esc(o.id) + '"' + (o.id === current ? " selected" : "") + '>' + esc(o.name) + '</option>';
  }).join("");
  sel.disabled = false;
}
function openMilestoneCreate(){
  var reqId = rt.managerProjectId;
  if(!reqId) return;
  if(!(cache && cache.canWriteProject)){ toast("没有该项目的写权限，不能新建里程碑", "warn"); return; }
  var tasks = (cache.tasks || []).filter(function(t){ return t.itemType !== "epic"; });
  var ownerDefault = cache.project.ownerUserId || "";
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-label", "新建里程碑");
  layer.innerHTML = '<div class="sheet sm"><div class="sheet-head"><div style="flex:1;min-width:0"><h2>新建里程碑</h2>'
    + '<p class="desc">一条里程碑只表达一条达成条件；发布型只认 production 成功记录。</p></div>'
    + '<button class="icon-btn sm" type="button" data-ms-close aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body"><div class="ms-form">'
    + '<label>达成方式<select class="mini-select" data-ms-kind>'
    + '<option value="version">版本发布后</option><option value="tasks">工作项全部完成</option><option value="manual">人工确认</option>'
    + '</select></label>'
    + '<label>名称<input class="input" data-ms-name maxlength="120" placeholder="留空自动生成"></label>'
    + '<label>目标日期<input class="input" type="date" data-ms-date value="' + esc(defaultMilestoneDate(14)) + '"></label>'
    + '<label>负责人<select class="mini-select" data-ms-owner></select></label>'
    + '<div data-ms-cond="version"><label>关联版本<select class="mini-select" data-ms-version><option value="">加载中…</option></select></label></div>'
    + '<div data-ms-cond="tasks" hidden><label>关联工作项</label>'
    + '<div class="ms-task-tools">'
    + '<input class="input" type="search" placeholder="搜索工作项标题" aria-label="搜索工作项" data-ms-search autocomplete="off">'
    + '<select class="mini-select" data-ms-state aria-label="按状态筛选"><option value="">全部状态</option><option value="done">仅已完成</option><option value="open">仅未完成</option></select>'
    + '<select class="mini-select" data-ms-scope aria-label="按勾选状态筛选"><option value="">全部</option><option value="selected">已选</option><option value="unselected">未选</option></select>'
    + '<span class="ms-task-count" data-ms-task-count role="status"></span></div>'
    + '<div class="ms-task-list">' + (tasks.length
      ? tasks.map(function(t){
        var done = t.boardColumn === "done";
        return '<label class="ms-task-opt" data-ms-task-row data-task-state="' + (done ? "done" : "open") + '" data-task-title="' + esc(String(t.title || "").toLowerCase()) + '"><input type="checkbox" value="' + esc(t.id) + '" data-ms-task>'
          + '<span>' + esc(t.title) + '</span>' + taskPublicationHTML(t) + (done ? '<small>已完成</small>' : '') + '</label>';
      }).join("")
      : '<p class="foot-note">该项目还没有可关联的工作项。</p>') + '</div>'
    + '<p class="foot-note" data-ms-task-empty hidden>没有匹配的工作项，试试清空搜索或切换筛选。</p>'
    + '<p class="foot-note" data-ms-task-hint>关联工作项全部完成才算达成。</p></div>'
    + '<label class="ms-check"><input type="checkbox" data-ms-key checked>关键里程碑（用于概览提示，不影响判定）</label>'
    + '<div class="ms-remind"><div class="ms-remind-head"><span>到期提醒</span><small data-ms-remind-hint></small></div>'
    + '<div class="ms-remind-chips">'
    + '<label class="ms-chip"><input type="checkbox" value="7" data-ms-off checked><span>T-7</span></label>'
    + '<label class="ms-chip"><input type="checkbox" value="3" data-ms-off checked><span>T-3</span></label>'
    + '<label class="ms-chip"><input type="checkbox" value="1" data-ms-off checked><span>T-1</span></label>'
    + '<label class="ms-chip"><input type="checkbox" value="0" data-ms-off checked><span>当天</span></label>'
    + '</div></div>'
    + '<label>说明（可选）<textarea class="textarea" data-ms-note maxlength="500" rows="2"></textarea></label>'
    + '<div class="phase-acts"><button class="btn sm primary" type="button" data-ms-save>新建里程碑</button>'
    + '<button class="btn sm ghost" type="button" data-ms-close>取消</button></div>'
    + '</div></div></div>';
  document.body.appendChild(layer);
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };
  UI.openModal(layer, "[data-ms-kind]");

  var kindEl = layer.querySelector("[data-ms-kind]");
  var dateEl = layer.querySelector("[data-ms-date]");
  var versionEl = layer.querySelector("[data-ms-version]");
  var ownerEl = layer.querySelector("[data-ms-owner]");
  var saveBtn = layer.querySelector("[data-ms-save]");
  paintMilestoneOwner(ownerEl, ownerDefault);
  if(milestoneOwnerCandidates(reqId) === null){
    loadRoster(reqId).then(function(){ if(layer.isConnected){ paintMilestoneOwner(ownerEl, ownerDefault); syncRemindHint(); } });
  }
  function selectedOffsets(){
    return Array.prototype.slice.call(layer.querySelectorAll("[data-ms-off]"))
      .filter(function(x){ return x.checked; })
      .map(function(x){ return Number(x.value); });
  }
  function remindRecipientsText(){
    var ownerName = ownerEl.selectedIndex >= 0 ? ownerEl.options[ownerEl.selectedIndex].text : "";
    var parts = ownerName ? [ownerName + "（负责人）"] : [];
    if(layer.querySelector("[data-ms-key]").checked){
      var projectOwner = (cache && cache.project && cache.project.ownerName) || "";
      if(projectOwner && projectOwner !== ownerName) parts.push(projectOwner + "（项目负责人）");
    }
    return parts.length ? parts.join(" · ") : "创建后按负责人发送";
  }
  function syncRemindHint(){
    var hint = layer.querySelector("[data-ms-remind-hint]");
    if(!hint) return;
    hint.textContent = selectedOffsets().length
      ? "发送给：" + remindRecipientsText() + " · 站内通知，每日 9:20 扫描"
      : "已关闭提醒；之后无法补发历史档位";
  }
  var versions = [];
  function selectedTasks(){
    return Array.prototype.slice.call(layer.querySelectorAll("[data-ms-task]")).filter(function(x){ return x.checked; });
  }
  var msQuery = "", msState = "", msScope = "";
  /* 只隐藏行，不重建：勾选、日期联动和「至少 1 项」判定都还读同一批输入框 */
  function filterTasks(){
    var q = msQuery.trim().toLowerCase(), rows = layer.querySelectorAll("[data-ms-task-row]"), shown = 0, checked = 0;
    rows.forEach(function(row){
      var cb = row.querySelector("[data-ms-task]");
      var chosen = !!(cb && cb.checked);
      if(chosen) checked++;
      var match = (!q || (row.getAttribute("data-task-title") || "").indexOf(q) !== -1)
        && (!msState || (msState === "done" ? row.getAttribute("data-task-state") === "done" : row.getAttribute("data-task-state") !== "done"))
        && (!msScope || (msScope === "selected" ? chosen : !chosen));
      row.hidden = !match; if(match) shown++;
    });
    var count = layer.querySelector("[data-ms-task-count]");
    if(count) count.textContent = "已选 " + checked + " / 共 " + rows.length + " 项";
    var empty = layer.querySelector("[data-ms-task-empty]");
    if(empty) empty.hidden = !(rows.length && !shown);
  }
  function versionOf(id){
    return versions.filter(function(v){ return v.id === id; })[0] || null;
  }
  function latestTaskDue(){
    var best = "";
    selectedTasks().forEach(function(x){
      var t = tasks.filter(function(item){ return item.id === x.value; })[0];
      if(t && t.dueDate && String(t.dueDate) > best) best = String(t.dueDate);
    });
    return best;
  }
  function syncRule(){
    var kind = kindEl.value;
    layer.querySelectorAll("[data-ms-cond]").forEach(function(box){ box.hidden = box.getAttribute("data-ms-cond") !== kind; });
    layer.querySelector("[data-ms-name]").placeholder = kind === "version" ? "留空使用「版本名 发布」"
      : (kind === "tasks" ? "留空使用「关联工作项全部完成」" : "留空使用「项目里程碑」");
    var blocked = kind === "tasks" && !selectedTasks().length;
    saveBtn.disabled = blocked || (kind === "version" && !versions.length);
    var hint = layer.querySelector("[data-ms-task-hint]");
    if(hint) hint.textContent = blocked ? "至少选择 1 个工作项才能创建。" : "关联工作项全部完成才算达成；重开会回到未达成。";
    if(kind === "version"){
      var v = versionOf(versionEl.value);
      if(v && v.targetDate && !dateEl.dataset.touched) dateEl.value = v.targetDate;
    }else if(kind === "tasks"){
      var due = latestTaskDue();
      if(due && !dateEl.dataset.touched) dateEl.value = due;
    }
    filterTasks();
  }
  API.getAllPages("/api/versions", { reqId:reqId, includeCovering: 1 }).then(function(rows){
    /* 已关闭 / 已取消的版本不会再有 production 成功证据，不能作为发布型里程碑条件 */
    versions = (rows || []).filter(function(v){ return v.status !== "closed" && v.status !== "canceled"; });
    versionEl.innerHTML = versions.length
      ? versions.map(function(v){
        return '<option value="' + esc(v.id) + '">' + esc(v.name)
          + '（' + esc({planned:"计划中",active:"进行中",released:"已发布"}[v.status] || v.status) + '）</option>';
      }).join("")
      : '<option value="">暂无可用版本，请先创建版本</option>';
    syncRule();
  }).catch(function(ex){
    versionEl.innerHTML = '<option value="">版本加载失败</option>';
    toast(ex.message || "版本加载失败", "bad");
    syncRule();
  });

  kindEl.addEventListener("change", syncRule);
  dateEl.addEventListener("change", function(){ dateEl.dataset.touched = "1"; });
  versionEl.addEventListener("change", function(){ dateEl.dataset.touched = ""; syncRule(); });
  layer.addEventListener("input", function(e){
    if(!e.target.matches("[data-ms-search]")) return;
    msQuery = e.target.value;
    filterTasks();
  });
  layer.addEventListener("change", function(e){
    if(e.target.matches("[data-ms-state]")){ msState = e.target.value; filterTasks(); return; }
    if(e.target.matches("[data-ms-scope]")){ msScope = e.target.value; filterTasks(); return; }
    if(e.target.matches("[data-ms-off]") || e.target.matches("[data-ms-key]") || e.target === ownerEl){ syncRemindHint(); }
    if(e.target.matches("[data-ms-task]")){
      dateEl.dataset.touched = "";
      syncRule();
    }
  });
  layer.addEventListener("click", function(e){
    if(e.target === layer || e.target.closest("[data-ms-close]")){ UI.closeModal(layer); return; }
    if(!e.target.closest("[data-ms-save]")) return;
    /* 花名册未就绪时下拉是禁用态，此时保存会把空值当「用项目负责人」提交 */
    if(ownerEl.disabled){ toast("负责人候选未就绪，请稍候再试", "warn"); return; }
    var kind = kindEl.value;
    var taskIds = selectedTasks().map(function(x){ return x.value; });
    if(kind === "tasks" && !taskIds.length){ toast("至少选择 1 个工作项", "warn"); return; }
    if(kind === "version" && !versionEl.value){ toast("请选择关联版本", "warn"); return; }
    var body = {
      reqId: reqId,
      kind: kind,
      name: layer.querySelector("[data-ms-name]").value.trim() || null,
      targetDate: dateEl.value || null,
      ownerUserId: layer.querySelector("[data-ms-owner]").value || null,
      keyMilestone: layer.querySelector("[data-ms-key]").checked,
      note: layer.querySelector("[data-ms-note]").value.trim() || null,
      versionId: kind === "version" ? versionEl.value : null,
      taskIds: kind === "tasks" ? taskIds : null,
      reminderOffsets: selectedOffsets()
    };
    saveBtn.disabled = true;
    API.post("/api/milestones", body).then(function(){ 
      UI.closeModal(layer);
      toast("已创建里程碑", "fs");
      loadMilestones(reqId, true);
      notifyMilestonesChanged(reqId);
    }).catch(function(ex){
      saveBtn.disabled = false;
      toast(ex.message || "创建里程碑失败", "bad");
    });
  });
  syncRule();
  syncRemindHint();
}
function moduleDeviation(value){
  return value === null || value === undefined ? "—" : ((value > 0 ? "+" : "") + value + "%");
}
function moduleRisk(row){
  var tags = [];
  if(row.overdue) tags.push('<span class="mini-tag over">逾期 ' + row.overdue + '</span>');
  if(row.blocked) tags.push('<span class="mini-tag warn">被阻塞 ' + row.blocked + '</span>');
  return tags.length ? tags.join("") : "—";
}
function moduleTasksOf(id){
  var modules = cache.modules || [];
  return (cache.tasks || []).filter(function(t){
    var cid = t.categoryId || "";
    if(id === "__none") return !cid || !modules.some(function(x){ return x.id === cid; });
    return cid === id;
  });
}
function moduleMetricCells(row){
  var pct = Math.max(0, Math.min(100, Math.round(Number(row.progressPct) || 0)));
  return '<td data-label="进度"><span class="project-module-progress"><span class="progress"><i style="width:' + pct + '%"></i></span><b>' + pct + '%</b></span></td>'
    + '<td class="num" data-label="工作项">' + (Number(row.done) || 0) + ' / ' + (Number(row.total) || 0) + '</td>'
    + '<td class="num" data-label="预估">' + fmtHours(row.estimateMinutes) + '</td>'
    + '<td class="num" data-label="实际工时">' + fmtHours(row.actualMinutes) + '</td>'
    + '<td class="num" data-label="窗口外">' + fmtHours(row.devMinutes) + '</td>'
    + '<td class="num" data-label="窗口内">' + fmtHours(row.testMinutes) + '</td>'
    + '<td class="num" data-label="剩余">' + fmtHours(row.remainingMinutes) + '</td>'
    + '<td class="num" data-label="偏差">' + moduleDeviation(row.deviationPct) + '</td>';
}
function moduleDeleteRow(row, colspan){
  var taskCount = Number(row.total) || 0;
  var options = (cache.modules || []).filter(function(x){ return x.id !== row.id; }).map(function(x){
    return '<option value="' + esc(x.id) + '">' + esc(x.name) + '</option>';
  }).join("");
  var hint = taskCount
    ? taskCount + ' 个工作项及其需求将迁到目标分类，历史工时随工作项一起迁移，无法恢复。'
    : '该分类暂无工作项，删除后不可恢复。';
  return '<tr class="project-module-editor"><td colspan="' + colspan + '"><div class="project-module-del">'
    + '<span class="project-module-del-icon" aria-hidden="true">' + icon("trash", 14) + '</span>'
    + '<span class="project-module-del-text"><b>删除「' + esc(row.name) + '」？</b><small>' + hint + '</small></span>'
    + (taskCount ? '<label class="project-module-target">迁到 <select data-module-target>' + options + '</select></label>' : '')
    + '<button class="btn sm danger" type="button" data-module-del-confirm="' + esc(row.id) + '">确认删除</button>'
    + '<button class="btn sm ghost" type="button" data-module-del-cancel>取消</button></div></td></tr>';
}
function moduleRowHTML(row, canManage, moduleCount){
  var ops = canManage
    ? '<td class="project-module-ops" data-label="操作"><button class="icon-btn sm danger" type="button" data-module-del="' + esc(row.id) + '" title="删除分类" aria-label="删除分类"' + (moduleCount <= 1 ? " disabled" : "") + '>' + icon("trash", 14) + '</button></td>'
    : "";
  return '<tr class="project-module-row' + (moduleUi.deleting === row.id ? ' is-deleting' : '') + '" data-module-open="' + esc(row.id) + '" tabindex="0" title="查看该分类的工作项">'
    + '<td class="project-module-name"><i class="project-module-dot" style="background:' + esc(row.color || "#8a8578") + '"></i><span>' + esc(row.name) + '</span></td>'
    + moduleMetricCells(row)
    + '<td data-label="风险">' + moduleRisk(row) + '</td>' + ops + '</tr>'
    + (moduleUi.deleting === row.id ? moduleDeleteRow(row, canManage ? 11 : 10) : "");
}
function moduleEmptyRow(colspan, canManage){
  return '<tr><td colspan="' + colspan + '" class="manager-empty-cell">该项目还没有分类'
    + (canManage ? '，点右上角「添加分类」添加第一个' : '') + '</td></tr>';
}
function moduleUnassignedRow(row, canManage){
  return '<tr class="project-module-row is-unassigned" data-module-open="__none" tabindex="0" title="查看未归属分类的工作项">'
    + '<td class="project-module-name"><i class="project-module-dot"></i><span>未分类</span><span class="mini-tag">未归类</span></td>'
    + moduleMetricCells(row)
    + '<td data-label="风险">' + moduleRisk(row) + '</td>'
    + (canManage ? '<td class="project-module-ops"></td>' : '') + '</tr>';
}
function moduleTotalRow(m, c, total, canManage){
  var pct = Math.max(0, Math.min(100, Math.round(Number(m.progressPct) || 0)));
  return '<tr class="project-modules-total"><td class="project-module-name"><b>合计</b></td>'
    + '<td data-label="进度"><span class="project-module-progress"><span class="progress"><i style="width:' + pct + '%"></i></span><b>' + pct + '%</b></span></td>'
    + '<td class="num" data-label="工作项">' + (c.done || 0) + ' / ' + total + '</td>'
    + '<td class="num" data-label="预估">' + fmtHours(m.estimateMinutes) + '</td>'
    + '<td class="num" data-label="实际工时">' + fmtHours(m.actualMinutes) + '</td>'
    + '<td class="num" data-label="窗口外">' + fmtHours(m.devMinutes) + '</td>'
    + '<td class="num" data-label="窗口内">' + fmtHours(m.testMinutes) + '</td>'
    + '<td class="num" data-label="剩余">' + fmtHours(m.remainingMinutes) + '</td>'
    + '<td class="num" data-label="偏差" title="项目整体偏差见上方工时偏差卡片">—</td>'
    + '<td data-label="风险">' + moduleRisk({ overdue:c.overdue, blocked:c.blocked, done:c.done, total:total }) + '</td>'
    + (canManage ? '<td class="project-module-ops"></td>' : '') + '</tr>';
}
function modulePanel(p, m, c){
  var modules = cache.modules || [];
  var unassigned = cache.unassigned || {};
  var projectId = cache.id || p.id;
  /* 写成员可添加分类；删除仍限空间主 / 管理员 / 项目负责人 */
  var canWrite = canEditReq(projectId);
  var canManage = canManageProject(projectId);
  var colspan = canManage ? 11 : 10;
  var total = (cache.tasks || []).length;
  var body = modules.map(function(row){ return moduleRowHTML(row, canManage, modules.length); }).join("");
  if(!modules.length) body = moduleEmptyRow(colspan, canWrite);
  if(Number(unassigned.total)) body += moduleUnassignedRow(unassigned, canManage);
  body += moduleTotalRow(m, c, total, canManage);
  if(canWrite && moduleUi.adding){
    body += '<tr class="project-module-editor"><td colspan="' + colspan + '"><div class="project-module-inline">'
      + '<b>添加分类</b>'
      + '<input type="color" data-module-new-color value="#8a8578" aria-label="分类颜色" />'
      + '<input type="text" data-module-new-name maxlength="12" placeholder="分类名称，最多 12 个字" aria-label="分类名称" />'
      + '<button class="btn sm primary" type="button" data-module-save>添加</button>'
      + '<button class="btn sm ghost" type="button" data-module-cancel>取消</button></div></td></tr>';
  }
  return '<section class="manager-panel project-modules">'
    + '<div class="manager-panel-head project-modules-head"><div class="project-modules-title"><b>分类</b><span>'
    + modules.length + ' 个分类 · ' + total + ' 个工作项</span></div>'
    + '<div class="project-modules-tools">'
    + '<details class="manager-caliber project-modules-caliber"><summary>口径</summary><div>'
    + '分类指标与项目驾驶舱同一套公式：进度 = Σ工作项完成度 ÷ 工作项数；预估、实际、剩余按工作项汇总；窗口内 / 外按测试窗口（开始测试 → 测试结束）内的计时拆分，窗口外含评审、设计、开发、运维等全部其余计时，窗口内 + 外 = 实际工时；偏差只取已完成且填了预估的工作项。'
    + 'Σ分类 + 未分类 = 项目合计；项目整体进度仍按全部工作项计算，不是分类百分比的平均。</div></details>'
    + (canWrite ? '<button class="btn sm" type="button" data-module-add>+ 添加分类</button>' : '')
    + '</div></div>'
    + '<div class="tbl-wrap"><table class="manager-tbl project-modules-tbl"><thead><tr>'
    + '<th>分类</th><th>进度</th><th class="num">工作项</th><th class="num">预估</th><th class="num">实际工时</th><th class="num">窗口外</th><th class="num">窗口内</th><th class="num">剩余</th><th class="num">偏差</th><th>风险</th>'
    + (canManage ? '<th class="num" aria-label="操作"></th>' : '') + '</tr></thead><tbody>' + body + '</tbody></table></div>'
    + (canManage ? "" : '<p class="project-modules-foot-note"><span class="project-modules-foot-main"><i class="project-modules-foot-info" aria-hidden="true">' + icon("infoCircle", 13) + '</i>'
      + (canWrite ? "<span>写成员可添加分类；删除需空间主、管理员或项目负责人且具备「维护项目资料」能力。</span>" : "<span>仅项目写成员可维护分类。</span>") + '</span></p>')
    + '</section>';
}
function saveModule(){
  var nameEl = document.querySelector("[data-module-new-name]");
  var colorEl = document.querySelector("[data-module-new-color]");
  var name = nameEl ? nameEl.value.trim() : "";
  if(!name){ toast("请填写分类名称", "warn"); if(nameEl) nameEl.focus(); return; }
  var pid = cache && cache.project && cache.project.id;
  if(!pid) return;
  API.post("/api/categories?project=" + encodeURIComponent(pid), { name: name, color: colorEl ? colorEl.value : "" }).then(function(){
    toast("已添加分类「" + name + "」", "fs");
    moduleUi.adding = false;
    loadCategories(true);
    loadProject({ silent:true });
  }).catch(function(ex){ toast(ex.message || "添加失败", "bad"); });
}
function deleteModule(id){
  var targetEl = document.querySelector("[data-module-target]");
  var target = targetEl ? targetEl.value : "";
  var query = target ? "?targetId=" + encodeURIComponent(target) : "";
  API.del("/api/categories/" + encodeURIComponent(id) + query).then(function(){
    toast(target ? "分类已删除，工作项与需求已迁移" : "分类已删除", "fs");
    moduleUi.deleting = "";
    loadCategories(true);
    loadProject({ silent:true });
  }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
}
function loadProjectDelivery(p){
  if(!p || !p.id) return;
  var id = p.id;
  var cached = deliveryCache[id];
  /* 分支入口依赖 Git 探测：结果晚到时只补分支计数，其余资源已缓存就不再重拉 */
  var needBranch = gitOn && (!cached || cached.branches === undefined);
  if(cached && !needBranch) return;
  var first = !cached;
  if(first) deliveryCache[id] = {};
  function paint(){
    var box = document.querySelector('[data-project-open="docs"]');
    if(!box || rt.managerProjectId !== id || currentMode() !== "board") return;
    var panel = box.closest(".project-delivery-grid");
    if(!panel) return;
    var data = deliveryCache[id] || {};
    var docsBtn = panel.querySelector('[data-project-open="docs"]');
    var casesBtn = panel.querySelector('[data-project-open="tests"]');
    var verBtn = panel.querySelector('[data-project-open="versions"]');
    if(docsBtn && data.docs !== null && data.docs !== undefined){
      docsBtn.querySelector("b").textContent = data.docs;
      docsBtn.querySelector("small").textContent = "需求 / 方案文档";
    }
    if(casesBtn && data.cases !== null && data.cases !== undefined){
      casesBtn.querySelector("b").textContent = data.cases;
      casesBtn.querySelector("small").textContent = (data.plans || 0) + " 个测试计划";
    }
    if(verBtn && data.versions !== null && data.versions !== undefined){
      verBtn.querySelector("b").textContent = data.versions;
      verBtn.querySelector("small").textContent = "首版 / 迭代";
    }
    var brBtn = panel.querySelector('[data-project-open="branches"]');
    if(brBtn && data.branches !== null && data.branches !== undefined){
      brBtn.querySelector("b").textContent = data.branches;
      brBtn.querySelector("small").textContent = "代码分支 · 进行中";
    }
  }
  function fail(kind, ex){
    deliveryCache[id] = deliveryCache[id] || {};
    deliveryCache[id][kind] = null;
    var panel = document.querySelector(".project-delivery-grid");
    if(!panel) return;
    var btn = panel.querySelector('[data-project-open="' + (kind === "cases" ? "tests" : kind) + '"]');
    if(btn){ btn.querySelector("b").textContent = "—"; btn.querySelector("small").textContent = ex.message || "加载失败"; }
  }
  if(needBranch){
    API.get("/api/branches/board", { project: id, outcome: "open", limit: 1 }).then(function(board){
      var counts = (board && board.counts) || {};
      deliveryCache[id].branches = counts.all || 0;
      paint();
    }).catch(function(ex){ fail("branches", ex); });
  }
  if(!first) return;
  API.getAllPages("/api/req-docs", {}).then(function(rows){
    var n = rows.filter(function(d){ return d.reqId === id; }).length;
    deliveryCache[id].docs = n; paint();
  }).catch(function(ex){ fail("docs", ex); });
  API.get("/api/test-cases/stats", { reqId: id }).then(function(s){
    deliveryCache[id].cases = (s && s.total) || 0; paint();
  }).catch(function(ex){ fail("cases", ex); });
  API.getAllPages("/api/test-plans", { reqId: id }).then(function(rows){
    deliveryCache[id].plans = rows.length; paint();
  }).catch(function(){ deliveryCache[id].plans = 0; paint(); });
  API.getAllPages("/api/versions", { reqId: id }).then(function(rows){
    deliveryCache[id].versions = (rows || []).length; paint();
  }).catch(function(ex){ fail("versions", ex); });
}
/* ---------- 需求与工作项：项目驾驶舱内嵌明细区 ---------- */
var projectContentSearchTimer = null;
function projectReqId(){
  return (cache && cache.project && (cache.project.reqId || cache.project.id)) || rt.managerProjectId || "";
}
function pcTaskOwnerName(t){ return t.owner || t.ownerUserId || ""; }
function pcOwnerKey(t){ return pcTaskOwnerName(t) || "unassigned"; }
function pcOwnerLabel(key){ return key === "unassigned" ? "未指派" : key; }
function pcPriorityOrder(code){
  var i = PRIORITIES.indexOf(code || "P2");
  return i < 0 ? 90 : i;
}
function pcModuleOrder(id){
  if(!id) return 999;
  var modules = (cache && cache.modules) || [];
  for(var i = 0; i < modules.length; i++) if(modules[i].id === id) return i;
  return 900;
}
function pcCategoryName(id){
  if(!id) return "";
  var modules = (cache && cache.modules) || [];
  for(var i = 0; i < modules.length; i++) if(modules[i].id === id) return modules[i].name;
  return catNameById(id);
}
function pcEpicTitle(id){
  var tasks = (cache && cache.tasks) || [];
  for(var i = 0; i < tasks.length; i++) if(tasks[i].itemType === "epic" && tasks[i].id === id) return tasks[i].title;
  return "";
}
function pcEpicOrder(id){
  var epics = (cache && cache.epics) || [];
  for(var i = 0; i < epics.length; i++) if(epics[i].id === id) return i;
  return 900;
}
function pcItemTypeName(type){
  var key = type || "task";
  for(var i = 0; i < PC_ITEM_TYPES.length; i++) if(PC_ITEM_TYPES[i][0] === key) return PC_ITEM_TYPES[i][1];
  return key;
}
function pcTaskStatusName(bucket){
  for(var i = 0; i < PC_TASK_STATUS.length; i++) if(PC_TASK_STATUS[i][0] === bucket) return PC_TASK_STATUS[i][1];
  return bucket || "";
}
function pcDemandKey(d){
  var st = d.status;
  if(st === "closed" || st === "rej" || st === "canceled" || st === "cancelled") return "closed";
  return PC_DEMAND_STATUS_ORDER[st] === undefined ? "review" : st;
}
function pcDemandStatusName(key){
  for(var i = 0; i < PC_DEMAND_STATUS.length; i++) if(PC_DEMAND_STATUS[i][0] === key) return PC_DEMAND_STATUS[i][1];
  return key || "待评审";
}
function pcDemandVersionName(d){
  if(d.versionName) return d.versionName;
  var list = projectContent.dem.versions || [];
  for(var i = 0; i < list.length; i++) if(list[i].id === d.versionId) return list[i].name;
  return "";
}
/* 分组：同一维度内按业务顺序，未知键排最后，再按名称排序 */
function pcGroupItems(items, specOf){
  var map = {}, groups = [];
  items.forEach(function(item){
    var spec = specOf(item), key = spec.key || "";
    if(!map[key]){
      map[key] = { key:key, label:spec.label || "", order:spec.order || 0, items:[] };
      groups.push(map[key]);
    }
    map[key].items.push(item);
  });
  groups.sort(function(a, b){ return (a.order - b.order) || String(a.label).localeCompare(String(b.label), "zh-CN"); });
  return groups;
}
function pcDemandGroupOf(d){
  var g = projectContent.dem.group;
  if(g === "status"){
    var key = pcDemandKey(d);
    return { key:key, label:pcDemandStatusName(key), order:PC_DEMAND_STATUS_ORDER[key] };
  }
  if(g === "priority"){
    var p = d.priority || "P2";
    return { key:p, label:p + " · " + priName(p), order:pcPriorityOrder(p) };
  }
  if(g === "kind"){
    var kind = d.itemKind || "__none";
    return { key:kind, label:kind === "__none" ? "未填类型" : kind, order:kind === "__none" ? 99 : PC_KINDS.indexOf(kind) };
  }
  if(g === "category"){
    var cid = d.categoryId || "__none";
    return { key:cid, label:cid === "__none" ? "未指定分类" : (pcCategoryName(d.categoryId) || "—"), order:pcModuleOrder(d.categoryId) };
  }
  if(g === "version"){
    var vid = d.versionId || "__none";
    return { key:vid, label:vid === "__none" ? "未关联版本" : (pcDemandVersionName(d) || "—"), order:0 };
  }
  return { key:"", label:"", order:0 };
}
function pcTaskGroupOf(t){
  var g = projectContent.task.group;
  if(g === "status"){
    var bucket = statusBucket(t);
    return { key:bucket, label:pcTaskStatusName(bucket), order:PC_TASK_STATUS_ORDER[bucket] };
  }
  if(g === "type"){
    var type = t.itemType || "task";
    return { key:type, label:pcItemTypeName(type), order:PC_ITEM_TYPE_ORDER[type] === undefined ? 99 : PC_ITEM_TYPE_ORDER[type] };
  }
  if(g === "owner"){
    var owner = pcOwnerKey(t);
    return { key:owner, label:pcOwnerLabel(owner), order:owner === "unassigned" ? 999 : 0 };
  }
  if(g === "category"){
    var cid = t.categoryId || "__none";
    return { key:cid, label:cid === "__none" ? "未分类" : (pcCategoryName(t.categoryId) || "—"), order:pcModuleOrder(t.categoryId) };
  }
  if(g === "priority"){
    var p = t.priority || "P2";
    return { key:p, label:p + " · " + priName(p), order:pcPriorityOrder(p) };
  }
  if(g === "epic"){
    if(t.itemType === "epic") return { key:"__epic", label:"史诗（本级）", order:-1 };
    var eid = t.epicId || "__none";
    return { key:eid, label:eid === "__none" ? "未挂史诗" : (pcEpicTitle(eid) || "史诗详情"), order:eid === "__none" ? 998 : pcEpicOrder(eid) };
  }
  return { key:"", label:"", order:0 };
}
function pcDemandGroupMeta(items){
  var tasks = 0, done = 0, delivered = 0;
  items.forEach(function(d){
    tasks += Number(d.taskCount) || 0;
    done += Number(d.taskDone) || 0;
    if(d.deliveryStage === "delivered") delivered++;
  });
  var bits = [];
  if(tasks) bits.push("工作项 " + done + "/" + tasks);
  if(delivered) bits.push("已交付 " + delivered);
  return bits.join(" · ");
}
function pcTaskGroupMeta(items){
  var done = 0, estimate = 0, actual = 0;
  items.forEach(function(t){
    if(statusBucket(t) === "done") done++;
    estimate += Number(t.estimateMinutes) || 0;
    actual += Number(t.totalMinutes) || 0;
  });
  return "完成 " + done + " · 预估 " + fmtHours(estimate) + " · 实际 " + fmtHours(actual);
}
function pcGroupRowHTML(label, count, meta, colspan){
  return '<tr class="pc-group"><td colspan="' + colspan + '"><span class="pc-group-name">' + esc(label) + '</span>'
    + '<span class="pc-group-count">' + count + ' 条</span>'
    + (meta ? '<span class="pc-group-meta">' + esc(meta) + '</span>' : '') + '</td></tr>';
}
function pcSelectHTML(spec, label, options, current, focus){
  return '<label>' + esc(label) + '<select class="mini-select" data-pc-filter="' + esc(spec) + '" data-pc-focus="' + esc(focus) + '">'
    + options.map(function(o){
      return '<option value="' + esc(o[0]) + '"' + (String(current) === String(o[0]) ? " selected" : "") + '>' + esc(o[1]) + '</option>';
    }).join("") + '</select></label>';
}
function pcGroupSelectHTML(tab, options, current){
  return '<label>分组<select class="mini-select" data-pc-group="' + esc(tab) + '" data-pc-focus="' + esc(tab + ":group") + '">'
    + options.map(function(o){
      return '<option value="' + esc(o[0]) + '"' + (String(current) === String(o[0]) ? " selected" : "") + '>' + esc(o[1]) + '</option>';
    }).join("") + '</select></label>';
}
function pcDemandFiltersHTML(){
  var d = projectContent.dem, modules = (cache && cache.modules) || [];
  var statusOptions = [["all","全部状态"]].concat(PC_DEMAND_STATUS);
  var priOptions = [["all","全部优先级"]].concat(PRIORITIES.map(function(p){ return [p, p + " · " + priName(p)]; }));
  var kindOptions = [["all","全部类型"]].concat(PC_KINDS.map(function(k){ return [k, k]; }));
  var catOptions = [["all","全部分类"]].concat(modules.map(function(m){ return [m.id, m.name]; }));
  var versionOptions = [["all","全部版本"]].concat((d.versions || []).map(function(v){ return [v.id, v.name]; }), [["__none","未关联版本"]]);
  var groupOptions = [["none","不分组"],["status","按状态"],["priority","按优先级"],["kind","按类型"],["category","按分类"],["version","按版本"]];
  return '<div class="pc-filters">'
    + '<input class="pc-search" type="search" data-pc-search="demand" data-pc-focus="demand:q" value="' + esc(d.q)
    + '" placeholder="搜索 DM 编号、标题或来源" aria-label="搜索需求" autocomplete="off">'
    + pcSelectHTML("demand.status", "状态", statusOptions, d.status, "demand:status")
    + pcSelectHTML("demand.pri", "优先级", priOptions, d.pri, "demand:pri")
    + pcSelectHTML("demand.kind", "类型", kindOptions, d.kind, "demand:kind")
    + pcSelectHTML("demand.cat", "分类", catOptions, d.cat, "demand:cat")
    + pcSelectHTML("demand.version", "版本", versionOptions, d.version, "demand:version")
    + pcGroupSelectHTML("demand", groupOptions, d.group)
    + '<button class="btn sm ghost pc-reset" type="button" data-pc-reset="demand">清除筛选</button>'
    + '</div>';
}
function pcTaskFiltersHTML(){
  var f = projectContent.task;
  var statusOptions = [["all","全部状态"]].concat(PC_TASK_STATUS);
  var typeOptions = [["all","全部类型"]].concat(PC_ITEM_TYPES);
  var ownerSeen = {}, ownerOptions = [["all","全部负责人"]];
  (cache && cache.tasks || []).forEach(function(t){
    var key = pcOwnerKey(t);
    if(!ownerSeen[key]){ ownerSeen[key] = true; ownerOptions.push([key, pcOwnerLabel(key)]); }
  });
  ownerOptions = [ownerOptions[0]].concat(ownerOptions.slice(1).sort(function(a, b){
    if(a[0] === "unassigned") return 1;
    if(b[0] === "unassigned") return -1;
    return a[1].localeCompare(b[1], "zh-CN");
  }));
  var catOptions = [["all","全部分类"]].concat(((cache && cache.modules) || []).map(function(m){ return [m.id, m.name]; }), [["__none","未分类"]]);
  var epicSeen = {}, epicOptions = [["all","全部 Epic"]];
  (cache && cache.tasks || []).forEach(function(t){
    if(t.itemType === "epic" && !epicSeen[t.id]){ epicSeen[t.id] = true; epicOptions.push([t.id, t.title]); }
  });
  epicOptions.push(["__none","未挂史诗"]);
  var priOptions = [["all","全部优先级"]].concat(PRIORITIES.map(function(p){ return [p, p + " · " + priName(p)]; }));
  var riskOptions = [["all","全部风险"],["overdue","仅逾期"],["blocked","仅被阻塞"]];
  var groupOptions = [["none","不分组"],["status","按状态"],["type","按类型"],["owner","按负责人"],["category","按分类"],["priority","按优先级"],["epic","按 Epic"]];
  return '<div class="pc-filters">'
    + '<input class="pc-search" type="search" data-pc-search="task" data-pc-focus="task:q" value="' + esc(f.q)
    + '" placeholder="搜索 WI 编号、标题、需求或负责人" aria-label="搜索工作项" autocomplete="off">'
    + pcSelectHTML("task.status", "状态", statusOptions, f.status, "task:status")
    + pcSelectHTML("task.type", "类型", typeOptions, f.type, "task:type")
    + pcSelectHTML("task.owner", "负责人", ownerOptions, f.owner, "task:owner")
    + pcSelectHTML("task.category", "分类", catOptions, f.category, "task:category")
    + pcSelectHTML("task.epic", "Epic", epicOptions, f.epic, "task:epic")
    + pcSelectHTML("task.pri", "优先级", priOptions, f.pri, "task:pri")
    + pcSelectHTML("task.risk", "风险", riskOptions, f.risk, "task:risk")
    + pcGroupSelectHTML("task", groupOptions, f.group)
    + '<button class="btn sm ghost pc-reset" type="button" data-pc-reset="task">清除筛选</button>'
    + '</div>';
}
function pcDemandSummaryHTML(){
  var d = projectContent.dem, counts = d.counts || {};
  var total = d.projectTotal != null ? d.projectTotal : (counts.all === undefined ? d.total : (Number(counts.all) || 0));
  var filtered = !!(d.q || d.status !== "all" || d.pri !== "all" || d.kind !== "all" || d.cat !== "all" || d.version !== "all");
  var shown = Number(d.total) || 0;
  var chips = PC_DEMAND_STATUS.map(function(s){
    return '<span class="pc-count' + (d.status === s[0] ? " on" : "") + '"><i>' + esc(s[1]) + '</i><b>' + (Number(counts[s[0]]) || 0) + '</b></span>';
  }).join("");
  var regroup = d.group !== "none" ? '<span class="pc-summary-note">分组与组内统计基于本页</span>' : "";
  var totalText = filtered && shown !== total
    ? '项目共 <b>' + total + '</b> 条 · 当前筛选 <b>' + shown + '</b> 条'
    : '共 <b>' + total + '</b> 条';
  return '<div class="pc-summary" role="status"><span class="pc-summary-total">' + totalText + '</span>'
    + chips + regroup + '</div>';
}
function pcTaskSummaryHTML(total, list){
  var done = 0, epics = 0, estimate = 0, actual = 0;
  list.forEach(function(t){
    if(statusBucket(t) === "done") done++;
    if(t.itemType === "epic") epics++;
    estimate += Number(t.estimateMinutes) || 0;
    actual += Number(t.totalMinutes) || 0;
  });
  return '<div class="pc-summary" role="status"><span class="pc-summary-total">共 <b>' + total + '</b> 项</span>'
    + '<span class="pc-count"><i>已完成</i><b>' + done + '</b></span>'
    + '<span class="pc-count"><i>史诗</i><b>' + epics + '</b></span>'
    + '<span class="pc-count"><i>预估</i><b>' + fmtHours(estimate) + '</b></span>'
    + '<span class="pc-count"><i>实际</i><b>' + fmtHours(actual) + '</b></span>'
    + '<span class="pc-summary-note">全部工作项随驾驶舱载入，筛选与分组在前端完成</span></div>';
}
function pcDemandSubHTML(d){
  var bits = [];
  if(d.source) bits.push("来源 " + d.source);
  if(d.plannedStart || d.plannedEnd) bits.push("计划 " + (d.plannedStart || "未定") + " → " + (d.plannedEnd || "未定"));
  if(d.wsjfScore !== null && d.wsjfScore !== undefined) bits.push("WSJF " + (Math.round(d.wsjfScore * 10) / 10));
  return bits.map(function(x){ return '<span>' + esc(x) + '</span>'; }).join('<i class="pc-sep" aria-hidden="true">·</i>');
}
function pcTaskSubHTML(t){
  var bits = [];
  if(t.demandId) bits.push('<span>需求 ' + assocLinkHTML("demand", t.demandId, t.demandTitle || "关联需求") + '</span>');
  if(t.itemType === "bug" && t.severity) bits.push(severityBadgeHTML(t.severity));
  var desc = taskDescText(t.description, 72);
  if(desc) bits.push('<span class="pc-desc">' + esc(desc) + '</span>');
  return bits.join('<i class="pc-sep" aria-hidden="true">·</i>');
}
function pcDemandStatusHTML(d){
  var key = pcDemandKey(d);
  var html = '<span class="tag ' + (PC_DEMAND_STATUS_TAG[key] || "tag-ghost") + '">' + esc(pcDemandStatusName(key)) + '</span>';
  if(key === "closed"){
    var reason = PC_CLOSE_REASONS[d.closeReason || (d.status === "rej" ? "rej" : "cancel")] || "已关闭";
    var stage = PC_CLOSE_STAGES[d.closeStage || (d.status === "rej" ? "review" : "pass")] || "待评审";
    html += '<small class="pc-note">' + esc(reason) + ' · 关闭前 ' + esc(stage) + '</small>';
  }
  return html;
}
function pcDemandCategoryHTML(d){
  if(!d.categoryId) return '<span class="pc-none">未指定</span>';
  var name = pcCategoryName(d.categoryId);
  return name ? '<span class="tag tag-ghost">' + esc(name) + '</span>' : '<span class="pc-none" title="' + esc(d.categoryId) + '">—</span>';
}
function pcDemandVersionHTML(d){
  var name = pcDemandVersionName(d);
  if(!name) return '<span class="pc-none">未关联</span>';
  return d.versionId ? assocLinkHTML("version", d.versionId, name, { req:d.reqId }) : esc(name);
}
function pcDemandExpectHTML(d){
  if(!d.expectDate) return '<span class="pc-none">未评估</span>';
  var date = String(d.expectDate).substring(0, 10);
  var late = pcDemandKey(d) !== "closed" && d.status !== "done" && cache && cache.today && date < String(cache.today);
  return '<span' + (late ? ' class="pc-warn"' : '') + '>' + esc(fmtDate(date)) + '</span>'
    + (late ? '<small class="pc-note pc-warn">已逾期</small>' : "");
}
function pcDemandEvidenceHTML(d){
  var key = pcDemandKey(d);
  if(key !== "plan" && key !== "done") return '<span class="pc-none">—</span>';
  var total = Number(d.taskCount) || 0, done = Number(d.taskDone) || 0;
  var cases = Number(d.caseCount) || 0, passed = Number(d.casePassed) || 0;
  var line = total ? ("工作项 " + done + "/" + total) : (key === "done" ? "无关联工作项" : "未拆工作项");
  if(cases) line += " · 用例 " + passed + "/" + cases;
  var stage = d.deliveryStage
    ? '<span class="pc-stage st-' + esc(d.deliveryStage) + '" title="' + esc(d.deliveryStageSource === "manual" ? "人工判定；真实发布证据优先" : "由工作项、用例与发布记录派生") + '">'
      + esc(PC_DELIVERY_STAGES[d.deliveryStage] || d.deliveryStage) + '</span>'
    : "";
  return '<div class="pc-ev">' + (stage ? '<span class="pc-ev-stage">' + stage + '</span>' : '')
    + '<span class="pc-ev-line">' + esc(line) + '</span>'
    + (d.deliveryEvidenceMissing ? '<small class="pc-warn">缺发布记录</small>' : '') + '</div>';
}
function pcDemandRowHTML(d){
  var no = d.demandNo ? demandNoText(d.demandNo) : "";
  var sub = pcDemandSubHTML(d);
  return '<tr class="pc-row" data-pc-demand="' + esc(d.id) + '" tabindex="0" title="打开需求详情">'
    + '<td class="pc-main"><div class="pc-title-row">'
    + (no ? '<span class="pc-no">' + esc(no) + '</span>' : '')
    + '<button class="link-title pc-title-btn" type="button" title="打开需求详情">' + esc(d.title) + '</button>'
    + '</div>' + (sub ? '<div class="pc-sub">' + sub + '</div>' : '') + '</td>'
    + '<td>' + pcDemandStatusHTML(d) + '</td>'
    + '<td><span class="tag ghost">' + esc(d.itemKind || "其他") + '</span></td>'
    + '<td>' + priTagHTML(d.priority || "P2") + '</td>'
    + '<td>' + pcDemandCategoryHTML(d) + '</td>'
    + '<td>' + pcDemandVersionHTML(d) + '</td>'
    + '<td class="num">' + pcDemandExpectHTML(d) + '</td>'
    + '<td>' + pcDemandEvidenceHTML(d) + '</td></tr>';
}
function pcDemandTableHTML(){
  var d = projectContent.dem;
  var groups = d.group === "none" ? [{ key:"", label:"", items:d.items }] : pcGroupItems(d.items, pcDemandGroupOf);
  var rows = "";
  groups.forEach(function(g){
    if(d.group !== "none") rows += pcGroupRowHTML(g.label, g.items.length, pcDemandGroupMeta(g.items), 8);
    rows += g.items.map(pcDemandRowHTML).join("");
  });
  return '<div class="tbl-wrap"><table class="manager-tbl pc-tbl pc-tbl-demand"><thead><tr>'
    + '<th>需求</th><th>状态</th><th>类型</th><th>优先级</th><th>分类</th><th>目标版本</th><th class="num">期望交付</th><th>交付证据</th>'
    + '</tr></thead><tbody>' + rows + '</tbody></table></div>';
}
function pcTaskStatusHTML(t){
  var bucket = statusBucket(t);
  var blocked = t.boardColumn !== "done" && t.blocked;
  return '<span class="tag ' + (PC_TASK_STATUS_TAG[bucket] || "tag-ghost") + '">' + esc(pcTaskStatusName(bucket)) + '</span>'
    + (blocked ? '<small class="pc-note pc-warn">被阻塞' + (t.blockedReason ? "：" + esc(t.blockedReason) : "") + '</small>' : "");
}
function pcTaskOwnerHTML(t){
  var name = pcTaskOwnerName(t);
  if(!name) return '<span class="pc-none">未指派</span>';
  return '<span class="manager-person">' + avatarHTML(name, "sm") + esc(name) + '</span>';
}
function pcTaskCategoryHTML(t){
  var name = pcCategoryName(t.categoryId);
  return name ? '<span class="tag tag-ghost">' + esc(name) + '</span>' : '<span class="pc-none">未分类</span>';
}
function pcTaskEpicHTML(t){
  if(t.itemType === "epic") return '<span class="pc-none">—</span>';
  if(!t.epicId) return '<span class="pc-none">未挂史诗</span>';
  return assocLinkHTML("task", t.epicId, pcEpicTitle(t.epicId) || "史诗详情", { req:t.reqId });
}
function pcTaskVersionsHTML(t){
  var ids = taskVersionIds(t);
  if(!ids.length) return '<span class="pc-none">待规划</span>';
  var names = Array.isArray(t.versionNames) ? t.versionNames : [];
  return ids.map(function(id, i){ return versionLinkHTML(id, names[i], { req:t.reqId }); }).join("、");
}
function pcTaskDueHTML(t){
  if(!t.dueDate) return '<span class="pc-none">未设截止</span>';
  var st = dueState(t), note = "", warn = false;
  if(st.kind === "over"){ note = "逾期 " + st.n + " 天"; warn = true; }
  else if(st.kind === "today"){ note = "今天到期"; warn = true; }
  else if(st.kind === "soon"){ note = st.n + " 天后"; }
  return '<span' + (warn ? ' class="pc-warn"' : '') + '>' + esc(fmtDate(t.dueDate)) + '</span>'
    + (note ? '<small class="pc-note' + (warn ? " pc-warn" : "") + '">' + esc(note) + '</small>' : "");
}
function pcTaskRowHTML(t){
  var no = t.itemNo != null ? itemNoText(t.itemNo) : "";
  var sub = pcTaskSubHTML(t);
  return '<tr class="pc-row" data-pc-task="' + esc(t.id) + '" tabindex="0" title="打开工作项详情">'
    + '<td class="pc-main"><div class="pc-title-row">'
    + (no ? '<span class="pc-no">' + esc(no) + '</span>' : '')
    + typeBadgeHTML(t.itemType)
    + '<button class="link-title pc-title-btn" type="button" title="打开工作项详情">' + esc(t.title) + '</button>'
    + taskPublicationHTML(t)
    + '</div>' + (sub ? '<div class="pc-sub">' + sub + '</div>' : '') + '</td>'
    + '<td>' + pcTaskStatusHTML(t) + '</td>'
    + '<td>' + priTagHTML(t.priority || "P2") + '</td>'
    + '<td>' + pcTaskOwnerHTML(t) + '</td>'
    + '<td>' + pcTaskCategoryHTML(t) + '</td>'
    + '<td>' + pcTaskEpicHTML(t) + '</td>'
    + '<td>' + pcTaskVersionsHTML(t) + '</td>'
    + '<td class="num">' + pcTaskDueHTML(t) + '</td>'
    + '<td>' + miniBar(taskPct(t)) + '</td>'
    + '<td class="num">' + (Number(t.estimateMinutes) ? fmtHours(t.estimateMinutes) : "—") + '</td>'
    + '<td class="num">' + (Number(t.totalMinutes) ? fmtHours(t.totalMinutes) : "—") + '</td></tr>';
}
function pcTaskCompare(a, b){
  var ad = a.dueDate ? String(a.dueDate) : "9999-99-99", bd = b.dueDate ? String(b.dueDate) : "9999-99-99";
  if(ad !== bd) return ad < bd ? -1 : 1;
  var ap = pcPriorityOrder(a.priority), bp = pcPriorityOrder(b.priority);
  if(ap !== bp) return ap - bp;
  var an = a.itemNo == null ? 1e9 : a.itemNo, bn = b.itemNo == null ? 1e9 : b.itemNo;
  return an - bn;
}
function pcTaskMatches(t){
  var f = projectContent.task;
  if(f.status !== "all" && statusBucket(t) !== f.status) return false;
  if(f.type !== "all" && (t.itemType || "task") !== f.type) return false;
  if(f.owner !== "all" && pcOwnerKey(t) !== f.owner) return false;
  if(f.category !== "all"){
    if(f.category === "__none"){ if(pcCategoryName(t.categoryId)) return false; }
    else if(t.categoryId !== f.category) return false;
  }
  if(f.epic !== "all"){
    if(f.epic === "__none"){ if(t.epicId || t.itemType === "epic") return false; }
    else if(t.epicId !== f.epic) return false;
  }
  if(f.pri !== "all" && (t.priority || "P2") !== f.pri) return false;
  if(f.risk === "overdue" && dueState(t).kind !== "over") return false;
  if(f.risk === "blocked" && !(t.boardColumn !== "done" && t.blocked)) return false;
  if(f.q){
    var terms = f.q.toLowerCase().split(/\s+/).filter(Boolean);
    var hay = [t.title, itemNoText(t.itemNo), pcItemTypeName(t.itemType || "task"), pcTaskOwnerName(t),
      t.demandTitle || "", pcCategoryName(t.categoryId), taskDescText(t.description)].join(" ").toLowerCase();
    for(var i = 0; i < terms.length; i++) if(hay.indexOf(terms[i]) === -1) return false;
  }
  return true;
}
function pcTaskTableHTML(rows, allList){
  var group = projectContent.task.group;
  var groupTotals = {};
  if(group !== "none"){
    pcGroupItems(allList, pcTaskGroupOf).forEach(function(g){
      groupTotals[g.key] = { count:g.items.length, meta:pcTaskGroupMeta(g.items) };
    });
  }
  var groups = group === "none" ? [{ key:"", label:"", items:rows }] : pcGroupItems(rows, pcTaskGroupOf);
  var html = "";
  groups.forEach(function(g){
    if(group !== "none"){
      var all = groupTotals[g.key] || { count:g.items.length, meta:pcTaskGroupMeta(g.items) };
      var meta = all.meta + (all.count > g.items.length ? " · 本页 " + g.items.length + " 条" : "");
      html += pcGroupRowHTML(g.label, all.count, meta, 11);
    }
    html += g.items.map(pcTaskRowHTML).join("");
  });
  return '<div class="tbl-wrap"><table class="manager-tbl pc-tbl pc-tbl-task"><thead><tr>'
    + '<th>工作项</th><th>状态</th><th>优先级</th><th>负责人</th><th>分类</th><th>Epic</th><th>计划版本</th>'
    + '<th class="num">截止</th><th>进度</th><th class="num">预估</th><th class="num">实际</th>'
    + '</tr></thead><tbody>' + html + '</tbody></table></div>';
}
function pcPageSizeSelectHTML(size){
  return '<label>每页<select class="mini-select" data-pc-size data-pc-focus="pc:size">'
    + PC_PAGE_SIZES.map(function(n){
      return '<option value="' + n + '"' + (n === size ? " selected" : "") + '>' + n + ' 条</option>';
    }).join("") + '</select></label>';
}
function pcPageNums(page, pages){
  var nums = [], from = Math.max(1, page - 2), to = Math.min(pages, page + 2);
  if(from > 1){ nums.push(1); if(from > 2) nums.push(0); }
  for(var i = from; i <= to; i++) nums.push(i);
  if(to < pages){ if(to < pages - 1) nums.push(0); nums.push(pages); }
  return nums;
}
function pcPagerHTML(page, pages, total, size){
  if(!total) return "";
  var nums = pages > 1 ? pcPageNums(page, pages).map(function(n){
    if(!n) return '<span class="pc-page-gap" aria-hidden="true">…</span>';
    return '<button class="btn sm pc-page-num' + (n === page ? " on" : "") + '" type="button" data-pc-page="' + n + '"'
      + (n === page ? ' aria-current="page"' : "") + '>' + n + '</button>';
  }).join("") : "";
  return '<div class="pc-pager"><span class="pc-pager-pos">第 <b>' + page + '</b> / ' + pages + ' 页</span>'
    + pcPageSizeSelectHTML(size)
    + '<button class="btn sm" type="button" data-pc-page="' + (page - 1) + '"' + (page <= 1 ? " disabled" : "") + '>上一页</button>'
    + nums
    + '<button class="btn sm" type="button" data-pc-page="' + (page + 1) + '"' + (page >= pages ? " disabled" : "") + '>下一页</button></div>';
}
function pcDemandEmptyHTML(){
  var d = projectContent.dem;
  var filtered = d.q || d.status !== "all" || d.pri !== "all" || d.kind !== "all" || d.cat !== "all" || d.version !== "all";
  return '<div class="pc-empty manager-empty-cell">' + (filtered ? "没有匹配的需求，试试调整筛选。" : "本项目还没有需求池需求。")
    + (filtered ? ' <button class="btn sm ghost" type="button" data-pc-reset="demand">清除筛选</button>' : "")
    + '</div>';
}
function pcTaskEmptyHTML(){
  var f = projectContent.task;
  var filtered = f.q || f.status !== "all" || f.type !== "all" || f.owner !== "all" || f.category !== "all"
    || f.epic !== "all" || f.pri !== "all" || f.risk !== "all";
  return '<div class="pc-empty manager-empty-cell">' + (filtered ? "没有匹配的工作项，试试调整筛选。" : "本项目还没有工作项。")
    + (filtered ? ' <button class="btn sm ghost" type="button" data-pc-reset="task">清除筛选</button>' : "")
    + '</div>';
}
function pcDemandInner(){
  var d = projectContent.dem, reqId = projectReqId();
  if(!reqId) return '<div class="manager-empty-cell">请先选择项目</div>';
  if(d.reqId !== reqId) return '<div class="pc-loading">加载中…</div>';
  var size = d.size || PC_PAGE_SIZE_DEFAULT;
  var pages = Math.max(1, Math.ceil((Number(d.total) || 0) / size));
  var page = Math.min(Math.max(1, d.page || 1), pages);
  var body;
  if(d.error){
    body = '<div class="pc-empty manager-empty-cell">需求加载失败：' + esc(d.error)
      + ' <button class="btn sm ghost" type="button" data-pc-retry="demand">重试</button></div>';
  }else if(d.loading && !d.items.length){
    body = '<div class="pc-loading">加载中…</div>';
  }else if(!d.items.length){
    body = pcDemandEmptyHTML();
  }else{
    body = pcDemandTableHTML() + pcPagerHTML(page, pages, d.total, size);
  }
  return pcDemandFiltersHTML() + (d.loaded ? pcDemandSummaryHTML() : "") + body;
}
function pcTaskInner(){
  var all = (cache && cache.tasks || []).filter(pcTaskMatches).sort(pcTaskCompare);
  var size = projectContent.task.size || PC_PAGE_SIZE_DEFAULT;
  var pages = Math.max(1, Math.ceil(all.length / size));
  var page = Math.min(Math.max(1, projectContent.task.page), pages);
  projectContent.task.page = page;
  var rows = all.slice((page - 1) * size, page * size);
  var body = all.length ? pcTaskTableHTML(rows, all) + pcPagerHTML(page, pages, all.length, size) : pcTaskEmptyHTML();
  return pcTaskFiltersHTML() + pcTaskSummaryHTML(all.length, all) + body;
}
function projectContentInner(){
  var d = projectContent.dem;
  var demTotal = d.reqId === projectReqId() && d.loaded ? (d.projectTotal != null ? d.projectTotal : (d.counts.all === undefined ? d.total : (Number(d.counts.all) || 0))) : null;
  var taskTotal = (cache && cache.tasks || []).length;
  var demandOn = projectContent.tab === "demands";
  return '<div class="pc-top"><div class="seg mini pc-tabs">'
    + '<button type="button" data-pc-tab="demands" data-pc-focus="tab:demands" aria-pressed="' + demandOn + '">需求'
    + (demTotal === null ? "" : ' <span class="pc-tab-n">' + demTotal + '</span>') + '</button>'
    + '<button type="button" data-pc-tab="tasks" data-pc-focus="tab:tasks" aria-pressed="' + (!demandOn) + '">工作项 <span class="pc-tab-n">' + taskTotal + '</span></button>'
    + '</div><button class="btn sm ghost" type="button" data-pc-open-demands>打开需求池</button></div>'
    + (demandOn ? pcDemandInner() : pcTaskInner());
}
function projectContentPanel(){
  return '<section class="manager-panel project-content" id="projectContent">'
    + '<div class="manager-panel-head project-content-head"><div class="project-content-title"><b>需求与工作项</b>'
    + '<span>本项目需求池需求与全部工作项（含史诗）；点行查看详情</span></div></div>'
    + '<div id="projectContentBody">' + projectContentInner() + '</div></section>';
}
function paintProjectContent(focusKey){
  var box = $("projectContentBody");
  if(!box) return;
  var active = document.activeElement, key = focusKey || "", start = null, end = null;
  if(!key && active && box.contains(active)){
    key = active.getAttribute("data-pc-focus") || "";
    if(active.matches && active.matches("[data-pc-search]")){
      try{ start = active.selectionStart; end = active.selectionEnd; }catch(ex){ start = end = null; }
    }
  }
  box.innerHTML = projectContentInner();
  if(key){
    var next = box.querySelector('[data-pc-focus="' + key + '"]');
    if(next){
      next.focus();
      if(start !== null && next.setSelectionRange){ try{ next.setSelectionRange(start, end); }catch(ex){ /* 非文本控件 */ } }
    }
  }
}
function ensureProjectDemands(){
  var reqId = projectReqId();
  if(!reqId) return;
  if(projectContent.dem.reqId !== reqId){
    projectContent.dem = freshDemandState(reqId);
    projectContentGen++;
  }
  var d = projectContent.dem;
  if(!d.loaded && !d.loading && !d.error) loadDemandPage(1, true);
}
function loadProjectVersionOptions(reqId){
  var d = projectContent.dem;
  if(!reqId || d.versionsReqId === reqId) return;
  d.versionsReqId = reqId;
  var gen = projectContentGen;
  API.getAllPages("/api/versions", { reqId:reqId, includeCovering: 1 }).then(function(rows){
    if(gen !== projectContentGen || d.reqId !== reqId) return;
    d.versions = rows || [];
    paintProjectContent();
  }).catch(function(){ /* 版本只影响筛选项，失败不阻塞清单 */ });
}
function loadDemandPage(page, reset, focusKey){
  var d = projectContent.dem, reqId = d.reqId, gen = projectContentGen;
  if(!reqId) return;
  var size = d.size || PC_PAGE_SIZE_DEFAULT;
  var wanted = Math.max(1, Math.round(Number(page) || 1));
  d.items = [];
  if(reset){ d.total = 0; d.loaded = false; d.counts = {}; }
  d.page = wanted;
  d.loading = true; d.error = "";
  var current = ++d.seq;
  paintProjectContent();
  var params = { reqId:reqId, offset:(wanted - 1) * size, limit:size, sort:"default" };
  if(d.q) params.q = d.q;
  if(d.status !== "all") params.status = d.status;
  if(d.pri !== "all") params.pris = d.pri;
  if(d.kind !== "all") params.kinds = d.kind;
  if(d.cat !== "all") params.cats = d.cat;
  if(d.version !== "all") params.versionId = d.version;
  API.get("/api/demands", params).then(function(pageData){
    if(gen !== projectContentGen || current !== d.seq || d.reqId !== reqId) return;
    var total = Number(pageData.total) || 0;
    var pages = Math.max(1, Math.ceil(total / size));
    if(wanted > pages){ d.loading = false; d.total = total; loadDemandPage(pages, false, focusKey); return; }
    d.items = pageData.items || [];
    d.total = total;
    d.counts = pageData.counts || {};
    /* counts 是筛选后的口径：项目总数只在无筛选时记录，筛选期间用它对照「共 X 条 / 当前筛选 Y 条」 */
    if(!d.q && d.status === "all" && d.pri === "all" && d.kind === "all" && d.cat === "all" && d.version === "all") d.projectTotal = total;
    d.loading = false; d.loaded = true;
    paintProjectContent(focusKey);
  }).catch(function(ex){
    if(gen !== projectContentGen || current !== d.seq) return;
    d.loading = false;
    d.error = ex.message || "需求加载失败";
    paintProjectContent();
  });
}
function loadProjectContent(){
  var reqId = projectReqId();
  if(!reqId) return;
  if(projectContent.tab !== "demands") return;
  if(projectContent.dem.reqId !== reqId){
    projectContent.dem = freshDemandState(reqId);
    projectContentGen++;
  }
  loadProjectVersionOptions(reqId);
  ensureProjectDemands();
}
function switchProjectContentTab(tab){
  if((tab !== "demands" && tab !== "tasks") || projectContent.tab === tab) return;
  projectContent.tab = tab;
  paintProjectContent("tab:" + tab);
  if(tab === "demands") loadProjectContent();
}
function setProjectContentFilter(spec, value){
  var parts = String(spec || "").split("."), tab = parts[0], field = parts[1];
  if(!field) return;
  if(tab === "demand"){
    if(projectContent.dem[field] === value) return;
    projectContent.dem[field] = value;
    loadDemandPage(1, true);
    return;
  }
  if(projectContent.task[field] === value) return;
  projectContent.task[field] = value;
  projectContent.task.page = 1;
  paintProjectContent();
}
function resetProjectContentFilters(tab){
  if(tab === "demand"){
    var keep = {
      reqId:projectContent.dem.reqId,
      versions:projectContent.dem.versions,
      versionsReqId:projectContent.dem.versionsReqId,
      group:projectContent.dem.group
    };
    projectContent.dem = Object.assign(freshDemandState(keep.reqId), keep);
    projectContentGen++;
    loadDemandPage(1, true);
    return;
  }
  var group = projectContent.task.group;
  projectContent.task = freshTaskState();
  projectContent.task.group = group;
  paintProjectContent("task:q");
}
function openProjectDemands(){
  var pid = (cache && cache.project && cache.project.id) || rt.managerProjectId;
  if(!pid) return;
  var pname = (cache && cache.project && cache.project.name) || reqNameById(pid) || "当前项目";
  import("./demands.js").then(function(m){
    m.openDemandsForReq(pid);
    showView("demands");
    toast("已按项目筛选需求池：" + pname);
  }).catch(function(ex){ toast(ex.message || "打开需求池失败", "bad"); });
}
function openProjectDemand(id){
  if(!id) return;
  import("./demands.js").then(function(m){ m.openDemandDetailById(id); }).catch(function(ex){ toast(ex.message || "打开需求失败", "bad"); });
}
function onProjectContentInput(e){
  var input = e.target.closest ? e.target.closest("[data-pc-search]") : null;
  if(!input) return;
  var tab = input.getAttribute("data-pc-search"), value = input.value.trim();
  clearTimeout(projectContentSearchTimer);
  projectContentSearchTimer = setTimeout(function(){
    if(tab === "demand"){
      if(projectContent.dem.q === value) return;
      projectContent.dem.q = value;
      loadDemandPage(1, true);
    }else{
      if(projectContent.task.q === value) return;
      projectContent.task.q = value;
      projectContent.task.page = 1;
      paintProjectContent();
    }
  }, 220);
}

/* 项目排期：清掉工作项域的旧筛选，只留当前项目，进入工作项甘特。
   单项目筛选时甘特会自动带出该项目里程碑轨道；返回胶囊回到本驾驶舱。 */
function openProjectGantt(pid){
  var pname = (cache && cache.project && cache.project.name) || "";
  state.q = ""; state.owners = []; state.testOwners = []; state.pris = []; state.cats = [];
  state.tags = []; state.types = []; state.versions = []; state.columns = [];
  state.completion = ""; state.pubState = null; state.due = null; state.noDue = false;
  state.dueFrom = null; state.dueTo = null; state.startFrom = null; state.startTo = null;
  state.focus = false; state.blocked = false;
  state.reqs = [pid]; state.reqSets = []; state.reqAll = false;
  searchInput.value = "";
  searchWrap.classList.remove("has");
  setReturnOrigin({ view:"project", label: pname ? "项目 " + pname : "项目详情" });
  showView("gantt");
  toast("已按项目筛选甘特", "fs");
}
/* 项目风险：只读摘要，登记与关闭都在「风险登记」页完成，避免驾驶舱出现第二套表单 */
var projectRiskState = { reqId:"", loading:false, error:"", data:null };
var projectRiskSeq = 0;
function projectRiskPanelHTML(){
  var st = projectRiskState;
  var rows = (st.data && st.data.items) || [];
  var totalRows = (st.data && typeof st.data.total === "number") ? st.data.total : rows.length;
  var head = '<div class="manager-panel-head"><b>风险登记</b><span>'
    + (st.loading && !st.data ? "加载中…" : (totalRows ? totalRows + " 条未关闭 · 按高风险与复盘日排" : "没有未关闭风险"))
    + '</span></div>';
  var body;
  if(st.error){
    body = '<div class="manager-empty-cell">' + esc(st.error) + ' <button class="btn sm ghost" type="button" data-project-risk-retry>重试</button></div>';
  }else if(!rows.length){
    body = '<div class="manager-empty-cell">' + (st.loading ? "加载中…" : "还没有登记风险；可从「逾期与阻塞」一键转入，或到风险登记新建。") + '</div>';
  }else{
    body = '<div class="tbl-wrap"><table class="manager-tbl"><thead><tr><th>风险</th><th>概率 × 影响</th><th>负责人</th><th>复盘</th><th>状态</th></tr></thead><tbody>'
      + rows.slice(0, 6).map(function(r){
        var flags = [];
        if(r.high) flags.push('<span class="mini-tag over">高风险</span>');
        if(r.reviewOverdue) flags.push('<span class="mini-tag over">复盘逾期</span>');
        else if(r.dueSoon) flags.push('<span class="mini-tag warn">7 天内复盘</span>');
        if(r.stale) flags.push('<span class="mini-tag">14 天未更新</span>');
        return '<tr><td><b>' + esc(r.title) + '</b>' + (flags.length ? ' ' + flags.join(" ") : "") + '</td>'
          + '<td class="num">' + esc({ low:"低", medium:"中", high:"高" }[r.probability] || r.probability) + ' × '
          + esc({ low:"低", medium:"中", high:"高" }[r.impact] || r.impact) + '</td>'
          + '<td>' + esc(r.ownerName || "未指派") + '</td>'
          + '<td>' + esc(fmtDate(r.reviewDate)) + '</td>'
          + '<td><span class="tag ' + (r.status === "monitoring" ? "tag-primary" : "tag-ghost") + '">'
          + esc({ open:"待处理", monitoring:"跟进中", closed:"已关闭" }[r.status] || r.status) + '</span></td></tr>';
      }).join("") + '</tbody></table></div>'
      + (totalRows > 6 ? '<p class="roster-note">还有 ' + (totalRows - 6) + ' 条，去风险登记查看全部。</p>' : "");
  }
  return head + body
    + '<p class="roster-note"><button class="btn sm ghost" type="button" data-project-risk-register="' + esc(st.reqId || "") + '">在风险登记中跟进</button></p>';
}
function loadProjectRisks(reqId){
  if(!reqId) return;
  if(projectRiskState.reqId !== reqId){
    projectRiskState = { reqId:reqId, loading:true, error:"", data:null };
  }else if(projectRiskState.data){
    return;
  }else{
    projectRiskState.loading = true;
  }
  var current = ++projectRiskSeq;
  API.get("/api/project-risks", { reqId: reqId, status: "active" }).then(function(data){
    if(current !== projectRiskSeq || rt.managerProjectId !== reqId) return;
    projectRiskState.loading = false;
    projectRiskState.data = data;
    paintProjectRisks();
  }).catch(function(ex){
    if(current !== projectRiskSeq || rt.managerProjectId !== reqId) return;
    projectRiskState.loading = false;
    projectRiskState.error = ex.message || "风险登记加载失败";
    paintProjectRisks();
  });
}
function paintProjectRisks(){
  var box = $("projectRisks");
  if(box) box.innerHTML = projectRiskPanelHTML();
}
function renderProject(){
  var p = cache.project || {}, m = cache.metrics || {}, c = cache.counts || {}, tasks = cache.tasks || [];
  var total = tasks.length, done = c.done || 0, progress = m.progressPct || 0;
  setPageTitle(p.name || "项目驾驶舱");
  var deviation = m.deviationPct === null || m.deviationPct === undefined ? "—" : ((m.deviationPct > 0 ? "+" : "") + m.deviationPct + "%");
  var epics = cache.epics || [];
  var reqMeta = null;
  for(var i = 0; i < (rt.reqList || []).length; i++) if(rt.reqList[i].id === p.id){ reqMeta = rt.reqList[i]; break; }
  var setTag = reqMeta && reqMeta.setName
    ? '<span class="tag tag-ghost" title="所属项目集（只读归组）">项目集 · ' + esc(reqMeta.setName) + '</span>' : '';
  if(reqMeta && reqMeta.containerKind) setTag += '<span class="tag tag-ghost" title="拆分后的公共容器：承接版本、发布与文档">公共容器</span>';
  var toolbar = '<div class="manager-toolbar"><div>' + projectSwitchButton() + '</div>'
    + '<div class="toolbar-right">' + setTag + modeSeg()
    + '<button class="btn sm ghost" type="button" data-project-gantt title="在工作项甘特中查看本项目排期，可调整起止与依赖">' + icon("calendar", 14) + '排期</button>'
    + '<button class="icon-btn sm" type="button" data-project-copy-link title="复制项目驾驶舱链接" aria-label="复制项目驾驶舱链接">' + icon("link", 14) + '</button>'
    + '<span class="tag tag-primary">整体完成 ' + progress + '%</span>' + fullscreenButtonHTML() + '</div></div>';
  var overview = caliberHTML('整体进度 = Σ工作项完成度 ÷ 工作项数；指标由工作项流转、预估与自动计时汇总，不提供手填项目进度。各指标卡右上角的 ? / ! 说明该数字的细分口径与边界。分布按看板列的处理规则归类：待处理含「等待接续」列，进行中含「正常处理」的自定义列，「执行结束」列单独计数、不计未完成。')
    + projectBrief(p, m, c, cache.members)
    + projectAiAdviceHTML()
    + '<div class="manager-kpis">'
    + metric("工作项跨度", '<span class="manager-date-value">' + fmtDate(m.startDate) + ' → ' + fmtDate(m.dueDate) + '</span>', total + " 个工作项", "all", {key:"project.span", warn:true})
    + metric("预估工时合计", fmtHours(m.estimateMinutes), "剩余 " + fmtHours(m.remainingMinutes), "estimate", {key:"project.estimate"})
    + metric("实际投入", fmtHours(m.actualMinutes), "窗口外 " + fmtHours(m.devMinutes) + " · 窗口内 " + fmtHours(m.testMinutes), "actual", {key:"project.actual"})
    + metric("工时偏差（已完成工作项口径）", deviation, "（实际−预估）÷预估", "variance", {key:"project.variance", warn:true}) + '</div>'
    + '<div id="projectStagePanel">' + projectStagePanelHTML() + '</div>'
    + modulePanel(p, m, c)
    + projectContentPanel()
    + '<div class="manager-two-col"><section class="manager-panel"><div class="manager-panel-head"><b>工作项分布</b><span>' + total + ' 个工作项</span></div>'
    + distRow("待处理", c.backlog || 0, total, "backlog") + distRow("进行中", c.doing || 0, total, "doing", "info")
    + (c.ended ? distRow("执行结束", c.ended, total, "ended") : "")
    + distRow("已完成", done, total, "done", "success") + distRow("逾期", c.overdue || 0, total, "overdue", "danger")
    + distRow("被阻塞", c.blocked || 0, total, "blocked", "warning") + '</section>'
    + '<section class="manager-panel"><div class="manager-panel-head"><b>近 8 周新增 / 完成</b><span>按周汇总</span></div>' + weeklyChart(cache.weekly || []) + '</section></div>'
    + deliveryPanel(p)
    + '<section class="manager-panel project-risks" id="projectRisks">' + projectRiskPanelHTML() + '</section>'
    + '<section class="manager-panel project-milestones" id="projectMilestones">' + milestonePanelInner() + '</section>';
  var epicsPanel = '<section class="manager-panel"><div class="manager-panel-head"><b>史诗汇总</b><span>点名称打开史诗 · 点子项数看下级</span></div>'
    + (epics.length ? epics.map(function(ep){
      return '<div class="manager-epic"><span><i class="tag tag-plum">史诗</i>' + assocLinkHTML("task", ep.id, ep.title, {cls:"manager-epic-name"}) + '</span>'
        + '<span class="progress"><i style="width:' + ep.progressPct + '%"></i></span>'
        + '<button class="manager-epic-sub" type="button" data-epic="' + esc(ep.id) + '" title="查看该史诗的子项">' + ep.done + ' / ' + ep.total + ' 子项 · ' + ep.progressPct + '%</button></div>';
    }).join("") : '<div class="manager-empty-cell">该项目还没有史诗</div>') + '</section>';
  var membersPanel = '<section class="manager-panel"><div class="manager-panel-head"><b>成员负载</b><span>（开发剩余 + 测试剩余）÷ 调整后容量；容量按真实工作日折算：扣法定节假日、计调休上班日 × 各成员每日容量（未设置按 ' + ((Math.round((Number(cache.capacityMinutesPerDay) || 480) / 6) / 10) + 'h') + '）</span></div>'
    + memberLabelFilters(cache.members || [], memberFilter, "project-member")
    + '<p class="roster-note">悬停「调整后容量」可看基准容量与具体扣减原因；缺口为负表示本项目剩余已超出该成员调整后容量。项目角色匹配本项目有效主角色或兼岗；下钻与导出使用相同成员范围。仅列出有未完成工作项的成员，不等于下方「项目成员与角色」的完整花名册。</p><button class="btn sm" type="button" data-project-member-export>导出当前成员负载</button>'
    + '<div class="tbl-wrap"><table class="manager-tbl"><thead><tr><th>成员</th><th class="num">未完成工作项</th><th class="num">待完成 / 调整后容量</th><th class="num">本周已计</th><th>负载</th><th>状态</th></tr></thead><tbody>'
    + memberRows(filteredProjectMembers()) + '</tbody></table></div></section>';
  /* 四个分区改为顺序分组：分组标题即原先的页内 Tab，导航只保留侧栏 + 二级导航两层 */
  $("projectBody").innerHTML = toolbar + overview + epicsPanel + membersPanel + rosterPanel();
  loadProjectDelivery(p);
  loadMilestones(p.reqId || p.id);
  loadProjectRisks(p.reqId || p.id);
  loadProjectContent();
  var moduleInput = document.querySelector("[data-module-new-name]");
  if(moduleUi.adding && moduleInput) moduleInput.focus();
  loadRoster(p.reqId || p.id);
}
/* —— 全部项目透视：项目 → Epic → 任务 逐层展开 —— */
function loadDrill(opts){
  opts = opts || {};
  var body = $("projectBody");
  if(!body) return;
  syncProjectHash("", "drill");
  var wsId = workspaceId();
  if(projectWorkspaceId !== wsId){ pfCache = null; expanded = {}; drillLimits = {}; drillGroups = {}; projectWorkspaceId = wsId; }
  var current = ++seq;
  if(!opts.silent && !pfCache) body.innerHTML = UI.skeletonCards(3);
  API.get("/api/manager/portfolio").then(function(data){
    if(current !== seq || wsId !== workspaceId()) return;
    pfCache = data; renderDrill();
  }).catch(function(ex){
    if(current === seq && wsId === workspaceId()) body.innerHTML = UI.errorState(ex.message);
  });
}
function statusName(st){
  return { active:"进行中", done:"已交付", hold:"已搁置" }[st] || st || "—";
}
function miniBar(pct){
  var n = Math.max(0, Math.min(100, Math.round(pct || 0)));
  return '<span class="progress mini"><span class="bar"><i style="width:' + n + '%"></i></span><span class="pv">' + n + '%</span></span>';
}
/* portfolio 不再下发全量 tasks：透视的项目/史诗行统计取项目卡，子项展开按组走分页接口 */
function drillGroupOf(key){
  if(!drillGroups[key]){
    drillGroups[key] = { items:[], total:0, hasMore:false, loading:false, loaded:false, error:"", seq:0 };
  }
  return drillGroups[key];
}
function drillGroupMeta(key){
  var list = (pfCache && pfCache.projects) || [];
  for(var i = 0; i < list.length; i++){
    var p = list[i];
    if(key.charAt(0) === "e"){
      var id = key.slice(2);
      var ep = (p.epics || []).filter(function(x){ return x.id === id; })[0];
      if(ep) return { p:p, ep:ep };
    }else if("g:" + p.reqId === key){
      return { p:p };
    }
  }
  return null;
}
function drillPagedTasks(params, offset, limit){
  var q = Object.assign({}, params, { offset: offset || 0, limit: limit || DRILL_PAGE });
  return API.get("/api/manager/portfolio/tasks", q).then(function(page){
    return { items:(page && page.items) || [], total:(page && page.total) || 0, hasMore:!!(page && page.hasMore) };
  });
}
function loadDrillGroup(key, append, cb){
  var meta = drillGroupMeta(key);
  if(!meta) return;
  var st = drillGroupOf(key);
  var params = meta.ep ? { reqId:meta.p.reqId, epicId:meta.ep.id } : { reqId:meta.p.reqId, ungrouped:true };
  var offset = append ? st.items.length : 0;
  var seq = ++st.seq;
  st.loading = true;
  drillPagedTasks(params, offset, DRILL_PAGE).then(function(page){
    if(seq !== st.seq) return;
    st.loading = false;
    st.loaded = true;
    st.error = "";
    st.items = append ? st.items.concat(page.items) : page.items;
    st.total = page.total;
    st.hasMore = page.hasMore;
    if(cb) cb(); else if(currentMode() === "drill") renderDrill();
  }).catch(function(ex){
    if(seq !== st.seq) return;
    st.loading = false;
    st.loaded = true;
    st.error = ex.message || "加载失败";
    if(cb) cb(); else if(currentMode() === "drill") renderDrill();
  });
}
function drillFetchAll(params){
  var all = [];
  function next(offset){
    return drillPagedTasks(params, offset, 100).then(function(page){
      all = all.concat(page.items);
      if(page.hasMore && page.items.length) return next(offset + page.items.length);
      return all;
    });
  }
  return next(0);
}
function drillOpenPaged(title, params, desc){
  drillPagedTasks(params, 0, DRILL_PAGE).then(function(page){
    openTaskTable(title + " · " + page.total, page.items, desc, {
      total: page.total,
      hasMore: page.hasMore,
      fetch: function(offset){ return drillPagedTasks(params, offset, DRILL_PAGE); }
    });
  }).catch(function(ex){ toast(ex.message || "加载工作项失败", "bad"); });
}
function isDone(t){ return t.boardColumn === "done"; }
/* 与后端 TaskCalc.progressOf 同口径：已完成记 100，其余取记录进度 */
function taskPct(t){
  return isDone(t) ? 100 : Math.max(0, Math.min(100, Number(t.progress) || 0));
}
/** 「执行结束」不计未完成：附在已完成后单独标注，避免与已完成混算 */
function doneCell(done, ended){
  return (done || 0) + (ended ? ' <span class="muted" title="另有 ' + ended + ' 项在「执行结束」列">+' + ended + '</span>' : "");
}
function nums4(c){
  return '<td class="num">' + c.backlog + '</td><td class="num">' + c.doing + '</td><td class="num">' + doneCell(c.done, c.ended) + '</td>'
    + '<td class="num"' + (c.overdue ? ' style="color:var(--danger-fg)"' : "") + '>' + c.overdue + '</td>';
}
function caretBtn(key, open, label){
  return '<button class="manager-drill-caret' + (open ? " open" : "") + '" type="button" data-drill-toggle="' + esc(key)
    + '" aria-label="' + esc(label) + '" aria-expanded="' + open + '">' + icon("chevronRight", 12) + '</button>';
}
function caretPlaceholder(){
  return '<span class="manager-drill-caret" style="visibility:hidden" aria-hidden="true">' + icon("chevronRight", 12) + '</span>';
}
function drillName(level, inner){
  return '<td class="drill-name"><div class="manager-drill-name" style="padding-left:' + (level * 20) + 'px">' + inner + '</div></td>';
}
function emptyCols(n){
  var s = "";
  for(var i = 0; i < n; i++) s += '<td></td>';
  return s;
}
function drillTaskRow(t){
  return '<tr data-open-task="' + esc(t.id) + '" tabindex="0" title="打开工作项详情">'
    + drillName(2, caretPlaceholder() + '<div class="manager-task-title">' + typeBadgeHTML(t.itemType) + esc(t.title) + taskPublicationHTML(t) + '</div>')
    + '<td>' + esc(taskStatusName(t)) + '</td>'
    + '<td class="num">' + taskPct(t) + '%</td>'
    + emptyCols(4)
    + '<td><span class="manager-person">' + avatarHTML(t.owner || "未", "sm") + esc(t.owner || "未指派") + '</span></td>'
    + '<td class="num">' + esc(fmtDate(t.dueDate)) + '</td>'
    + '<td class="num drill-cost">' + (t.estimateMinutes ? fmtMinutesShort(t.estimateMinutes) : "—") + '</td>'
    + '<td class="num drill-cost">' + (t.totalMinutes ? fmtMinutesShort(t.totalMinutes) : "—") + '</td></tr>';
}
function drillGroupRow(level, key, open, badge, title, stats, openAttr){
  stats = stats || {};
  var total = Number(stats.total) || 0;
  var st = drillGroupOf(key);
  var shown = open ? st.items : [];
  var loading = open && st.loading;
  var more = "";
  if(open){
    if(loading && !shown.length){
      more = '<tr class="drill-more"><td colspan="11" class="manager-empty-cell">加载中…</td></tr>';
    }else if(st.error && !shown.length){
      more = '<tr class="drill-more"><td colspan="11" class="manager-empty-cell">' + esc(st.error) + '</td></tr>';
    }else if(st.hasMore || (st.total > shown.length && !st.loaded)){
      more = '<tr class="drill-more"><td colspan="11" class="manager-more-cell"><button class="btn sm block" type="button" data-drill-more="' + esc(key) + '"'
        + (loading ? ' disabled' : '') + '>'
        + (loading ? '加载中…' : '加载更多（已加载 ' + shown.length + ' / 共 ' + st.total + ' 项）')
        + '</button></td></tr>';
    }
  }
  var done = Number(stats.done) || 0;
  var head = (total ? caretBtn(key, open, "展开") : caretPlaceholder())
    + (badge || "")
    + (openAttr
      ? '<button class="manager-drill-link" type="button" data-drill-open="' + esc(openAttr) + '" title="查看工作项明细">' + esc(title) + '</button>'
      : '<span class="manager-drill-title">' + esc(title) + '</span>')
    + '<span class="manager-drill-count">' + done + ' / ' + total + ' 完成</span>';
  return '<tr class="drill-group">'
    + drillName(level, head)
    + '<td><span class="tag ghost">' + (!total ? "—" : (done === total ? "已完成" : "进行中")) + '</span></td>'
    + '<td class="num">' + miniBar(stats.progressPct) + '</td>'
    + nums4({ backlog:Number(stats.backlog)||0, doing:Number(stats.doing)||0, done:done, ended:Number(stats.ended)||0, overdue:Number(stats.overdue)||0 })
    + '<td></td>'
    + '<td class="num">' + esc(fmtDate(stats.latestDue)) + '</td>'
    + '<td class="num drill-cost">' + fmtHours(stats.estimateMinutes) + '</td>'
    + '<td class="num drill-cost">' + fmtHours(stats.actualMinutes) + '</td></tr>'
    + shown.map(drillTaskRow).join("") + more;
}
function drillProjectRow(p){
  var key = "p:" + p.reqId, open = !!expanded[key];
  var epics = p.epics || [], unStats = p.ungrouped || { total:0 };
  var hasUn = Number(unStats.total) > 0;
  var healthName = p.health === "green" ? "正常" : "需关注";
  var name = caretBtn(key, open, "展开项目")
    + '<i class="manager-light ' + esc(p.health) + '" title="' + healthName + '" aria-label="' + healthName + '"></i>'
    + '<button class="manager-project-name" type="button" data-open-project="' + esc(p.reqId) + '" title="打开项目驾驶舱">' + esc(p.name) + '</button>';
  var rows = '<tr class="drill-project">'
    + drillName(0, name)
    + '<td><span class="tag ghost">' + esc(statusName(p.status)) + '</span></td>'
    + '<td class="num">' + miniBar(p.progressPct) + '</td>'
    + '<td class="num">' + (p.backlog || 0) + '</td><td class="num">' + (p.doing || 0) + '</td><td class="num">' + doneCell(p.done, p.ended) + '</td>'
    + '<td class="num"' + (p.overdue ? ' style="color:var(--danger-fg)"' : "") + '>' + (p.overdue || 0) + '</td>'
    + '<td><span class="manager-avatars">' + (p.members || []).slice(0, 4).map(function(n){ return avatarHTML(n, "sm"); }).join("") + '</span></td>'
    + '<td class="num">' + esc(fmtDate(p.latestDue)) + '</td>'
    + '<td class="num drill-cost">' + fmtHours(p.estimateMinutes) + '</td>'
    + '<td class="num drill-cost">' + fmtHours(p.actualMinutes) + '</td></tr>';
  if(open){
    if(epics.length || hasUn){
      rows += epics.map(function(ep){
        var ek = "e:" + ep.id;
        return drillGroupRow(1, ek, !!expanded[ek], '<i class="tag tag-plum">史诗</i>', ep.title, ep.stats || {}, ek);
      }).join("");
      if(hasUn) rows += drillGroupRow(1, "g:" + p.reqId, !!expanded["g:" + p.reqId], "", "未归入史诗", unStats, "g:" + p.reqId);
    }else{
      rows += '<tr class="drill-empty"><td colspan="11" class="manager-empty-cell">该项目还没有工作项</td></tr>';
    }
  }
  return rows;
}
function sortedProjects(){
  var list = ((pfCache && pfCache.projects) || []).slice();
  if(drillOnlyRisk) list = list.filter(function(p){ return p.health !== "green"; });
  var sign = drillSortDirOf() === "desc" ? -1 : 1;
  function dirCmp(x, y){ return x === y ? 0 : (x < y ? -1 : 1) * sign; }
  if(drillSort === "overdue") list.sort(function(a, b){
    return dirCmp(a.overdue || 0, b.overdue || 0) || (a.progressPct || 0) - (b.progressPct || 0);
  });
  if(drillSort === "progress") list.sort(function(a, b){ return dirCmp(a.progressPct || 0, b.progressPct || 0); });
  return list;
}
/* 只按当前可见项目判断：被「只看需关注」过滤掉的项目留有展开态，不应让按钮显示「全部收起」 */
function anyDrillExpanded(){
  return sortedProjects().some(function(p){ return !!expanded["p:" + p.reqId]; });
}
function drillControls(){
  function opt(v, label){
    return '<option value="' + v + '"' + (drillSort === v ? " selected" : "") + '>' + label + '</option>';
  }
  var sd = drillSortDirOf();
  return '<select id="drillSort" class="mini-select" aria-label="项目排序">'
    + opt("default", "默认排序") + opt("overdue", "按逾期数") + opt("progress", "按进度") + '</select>'
    + (drillSort !== "default"
      ? '<button class="btn sm ghost smart-sort-dir" type="button" data-drill-sortdir aria-label="切换排序方向" title="'
        + (sd === "desc" ? "当前降序，点击切换为升序" : "当前升序，点击切换为降序") + '">'
        + (sd === "desc" ? "↓" : "↑") + '</button>'
      : '')
    + '<button class="btn sm" type="button" data-drill-risk aria-pressed="' + drillOnlyRisk + '">只看需关注</button>'
    + '<button class="btn sm" type="button" data-drill-expand-toggle>' + (anyDrillExpanded() ? "全部收起" : "全部展开") + '</button>'
    + '<button class="btn sm" type="button" data-drill-export>导出</button>';
}
function renderDrill(){
  var projects = sortedProjects();
  setPageTitle("全部项目透视");
  if(!drillInitialized && projects.length){
    drillInitialized = true;
    var first = projects[0];
    if((first.epics || []).length || Number((first.ungrouped || {}).total) > 0) expanded["p:" + first.reqId] = true;
  }
  var head = '<tr><th>名称</th><th>状态</th><th class="num">进度</th><th class="num">待处理</th><th class="num">进行中</th>'
    + '<th class="num">已完成</th><th class="num">逾期</th><th>负责人</th><th class="num">截止</th>'
    + '<th class="num drill-cost">预估</th><th class="num drill-cost">实际</th></tr>';
  var body;
  if(projects.length){
    body = '<section class="manager-panel"><div class="tbl-wrap"><table class="manager-tbl manager-drill-tbl"><thead>' + head + '</thead><tbody>'
      + projects.map(drillProjectRow).join("") + '</tbody></table></div></section>';
  }else if(pfCache && (pfCache.projects || []).length){
    body = '<section class="manager-panel"><div class="manager-empty-cell">没有需要关注的项目</div></section>';
  }else{
    body = UI.emptyState({icon:"folder", title:"还没有项目", text:"先在「项目」里创建项目。"});
  }
  $("projectBody").innerHTML = '<div class="manager-toolbar"><div><span>逐层展开史诗与工作项</span></div>'
    + '<div class="toolbar-right">' + drillControls() + modeSeg() + fullscreenButtonHTML() + '</div></div>'
    + caliberHTML('进度 = Σ工作项完成度 ÷ 工作项数（与单项目驾驶舱同口径）；项目行统计该项目全部工作项（含史诗本身），史诗行只统计其子工作项，因此子行数字相加不等于项目行。项目名进入项目驾驶舱，史诗名称查看子工作项明细，工作项行打开详情。')
    + body;
}
function expandAllDrill(){
  var pending = 0;
  function doneOne(){ pending--; if(pending <= 0 && currentMode() === "drill") renderDrill(); }
  ((pfCache && pfCache.projects) || []).forEach(function(p){
    var epics = p.epics || [], unStats = p.ungrouped || { total:0 };
    if(epics.length || Number(unStats.total) > 0) expanded["p:" + p.reqId] = true;
    epics.forEach(function(ep){
      var ek = "e:" + ep.id;
      expanded[ek] = true;
      var st = drillGroupOf(ek);
      if(!st.loaded && !st.loading && Number(ep.stats && ep.stats.total) > 0){
        pending++;
        loadDrillGroup(ek, false, doneOne);
      }
    });
    if(Number(unStats.total) > 0){
      var gk = "g:" + p.reqId;
      expanded[gk] = true;
      var stg = drillGroupOf(gk);
      if(!stg.loaded && !stg.loading){
        pending++;
        loadDrillGroup(gk, false, doneOne);
      }
    }
  });
  renderDrill();
}
function collapseAllDrill(){
  expanded = {};
  drillLimits = {};
  Object.keys(drillGroups).forEach(function(k){
    drillGroups[k].seq++;
    drillGroups[k].loading = false;
  });
  renderDrill();
}
function hoursNum(minutes){
  return (Math.round((Number(minutes) || 0) / 60 * 10) / 10).toFixed(1);
}
function exportDrill(){
  if(!pfCache) return;
  var rows = [["项目透视", pfCache.today], [],
    ["层级","名称","所属项目","状态","健康度","进度","待处理","进行中","执行结束","已完成","逾期","负责人","截止","预估(小时)","实际(小时)"]];
  function taskRow(p, t){
    rows.push(["工作项", t.title, p.name, taskStatusName(t), "", taskPct(t) + "%", "", "", "", "", "",
      t.owner || "未指派", fmtDate(t.dueDate), hoursNum(t.estimateMinutes), hoursNum(t.totalMinutes)]);
  }
  function groupRow(p, name, stats, kids){
    stats = stats || {};
    rows.push(["史诗", name, p.name, "", "", (stats.progressPct || 0) + "%",
      stats.backlog || 0, stats.doing || 0, stats.ended || 0, stats.done || 0, stats.overdue || 0, "",
      fmtDate(stats.latestDue), hoursNum(stats.estimateMinutes), hoursNum(stats.actualMinutes)]);
    kids.forEach(function(t){ taskRow(p, t); });
  }
  var chain = Promise.resolve();
  (pfCache.projects || []).forEach(function(p){
    chain = chain.then(function(){
      rows.push(["项目", p.name, p.name, statusName(p.status), p.health === "green" ? "正常" : "需关注",
        (p.progressPct || 0) + "%", p.backlog || 0, p.doing || 0, p.ended || 0, p.done || 0, p.overdue || 0,
        (p.members || []).join("、"), fmtDate(p.latestDue),
        hoursNum(p.estimateMinutes), hoursNum(p.actualMinutes)]);
      var step = Promise.resolve();
      (p.epics || []).forEach(function(ep){
        step = step.then(function(){
          return drillFetchAll({ reqId:p.reqId, epicId:ep.id }).then(function(kids){
            groupRow(p, ep.title, ep.stats || {}, kids);
          });
        });
      });
      var unStats = p.ungrouped || { total:0 };
      if(Number(unStats.total) > 0){
        step = step.then(function(){
          return drillFetchAll({ reqId:p.reqId, ungrouped:true }).then(function(kids){
            groupRow(p, "未归入史诗", unStats, kids);
          });
        });
      }
      return step;
    });
  });
  chain.then(function(){
    downloadCsv("项目透视-" + pfCache.today + ".csv", rows);
    toast("已导出项目透视", "fs");
  }).catch(function(ex){ toast(ex.message || "导出失败", "bad"); });
}
function metricTasks(kind){
  var rows = cache.tasks || [];
  if(kind === "backlog" || kind === "doing" || kind === "ended" || kind === "done") return rows.filter(function(t){ return statusBucket(t) === kind; });
  if(kind === "overdue") return rows.filter(function(t){ return dueState(t).kind === "over"; });
  if(kind === "blocked") return rows.filter(function(t){ return t.boardColumn !== "done" && t.blocked; });
  if(kind === "estimate") return rows.filter(function(t){ return t.estimateMinutes > 0; });
  if(kind === "actual") return rows.filter(function(t){ return t.totalMinutes > 0; });
  if(kind === "variance") return rows.filter(function(t){ return t.boardColumn === "done" && t.estimateMinutes > 0; });
  return rows;
}
function onClick(e){
  if(e.target.closest("[data-project-ai-dismiss]")){
    var aiSig = projectAiSignals();
    if(aiSig){
      projectAiDismissed[aiSig.sig] = true;
      var aiCard = e.target.closest("[data-project-ai-card]");
      if(aiCard) aiCard.remove();
    }
    return;
  }
  var aiAdviceBtn = e.target.closest("[data-project-ai-advice]");
  if(aiAdviceBtn){
    var aiState = projectAiSignals();
    if(!aiState) return;
    if(!readAiPref()){ toast("AI 助手尚未开启：在「个人设置 → AI 设置」配置后可用", "warn"); return; }
    openAssistantLazy(projectAdvicePrompt(aiState), { send:true })
      .catch(function(ex){ toast(ex && ex.message || "打开 AI 助手失败", "bad"); });
    return;
  }
  var stageModeBtn = e.target.closest("[data-stage-mode]");
  if(stageModeBtn){ stageMode = stageModeBtn.dataset.stageMode; repaintProjectStage(); return; }
  var stageDrill = e.target.closest("[data-stage-drill]");
  if(stageDrill){ openProjectStageDrill(stageDrill); return; }
  var switchBtn = e.target.closest("#btnProjectSwitch");
  if(switchBtn){ openProjectSwitch(switchBtn); return; }
  if(e.target.closest("[data-empty-action]")){ loadProject(); return; }
  var pcTabBtn = e.target.closest("[data-pc-tab]");
  if(pcTabBtn){ switchProjectContentTab(pcTabBtn.dataset.pcTab); return; }
  if(e.target.closest("[data-pc-open-demands]")){ openProjectDemands(); return; }
  var pcRetry = e.target.closest("[data-pc-retry]");
  if(pcRetry){ if(pcRetry.dataset.pcRetry === "demand") loadDemandPage(projectContent.dem.page || 1, true); return; }
  var pcReset = e.target.closest("[data-pc-reset]");
  if(pcReset){ resetProjectContentFilters(pcReset.dataset.pcReset); return; }
  var pcPage = e.target.closest("[data-pc-page]");
  if(pcPage){
    var targetPage = Math.max(1, Number(pcPage.dataset.pcPage) || 1);
    if(projectContent.tab === "demands") loadDemandPage(targetPage);
    else { projectContent.task.page = targetPage; paintProjectContent(); }
    return;
  }
  var pcDemandRow = e.target.closest("[data-pc-demand]");
  if(pcDemandRow){ openProjectDemand(pcDemandRow.dataset.pcDemand); return; }
  var pcTaskRow = e.target.closest("[data-pc-task]");
  if(pcTaskRow){ openTaskById(pcTaskRow.dataset.pcTask); return; }
  if(e.target.closest("[data-project-copy-link]")){
    var cpPid = (cache && cache.project && cache.project.id) || rt.managerProjectId || "";
    if(cpPid) copyDeepLink(deepLink("project", { id: cpPid }), "已复制项目驾驶舱链接");
    return;
  }
  if(e.target.closest("[data-project-gantt]")){
    var ganttPid = (cache && cache.project && cache.project.id) || rt.managerProjectId;
    if(ganttPid) openProjectGantt(ganttPid);
    return;
  }
  var openRes = e.target.closest("[data-project-open]");
  if(openRes){
    var kind = openRes.dataset.projectOpen;
    var pid = (cache && cache.project && cache.project.id) || rt.managerProjectId;
    if(!pid) return;
    var go = function(view){
      var pname = (cache && cache.project && cache.project.name) || "";
      setReturnOrigin({ view:"project", label: pname ? "项目 " + pname : "项目详情" });
      window.dispatchEvent(new CustomEvent("ds:route-go", { detail:{ view:view } }));
    };
    import("../core/view-loader.js").then(function(m){
      if(kind === "versions"){
        return m.loadView("phase").then(function(mod){
          if(mod && mod.setPhaseProject) mod.setPhaseProject(pid, "version");
          go("phase");
        });
      }
      if(kind === "docs"){
        return m.loadView("requirements").then(function(mod){
          if(mod && mod.setReqDocProjectFilter) mod.setReqDocProjectFilter(pid);
          go("requirements");
        });
      }
      if(kind === "branches"){
        var h = "#/branches?project=" + encodeURIComponent(pid);
        try{ history.pushState(null, "", h); }catch(e){ try{ window.location.hash = h; }catch(e2){ /* noop */ } }
        go("branches");
        return;
      }
      return m.loadView("testcases").then(function(mod){
        if(mod && mod.setTcProject) mod.setTcProject(pid);
        go("testcases");
      });
    }).catch(function(ex){ toast(ex.message || "打开失败", "bad"); });
    return;
  }
  if(e.target.closest("[data-roster-retry]")){
    loadRoster((cache && cache.project && cache.project.id) || rt.managerProjectId, true);
    return;
  }
  if(e.target.closest("[data-roster-options]")){
    var labelCtx = rosterContext();
    if(labelCtx && !rosterBusy()) import("../core/view-loader.js").then(function(m){ return m.loadView("settings"); }).then(function(){
      if(workspaceId() === labelCtx.workspaceId) window.dispatchEvent(new CustomEvent("ds:open-member-label-options"));
    }).catch(function(ex){ toast(ex.message || "候选设置打开失败", "bad"); });
    return;
  }
  if(e.target.closest("[data-roster-copy]")){ openRosterCopy(); return; }
  if(e.target.closest("[data-roster-batch]")){ saveRosterBatch(); return; }
  if(e.target.closest("[data-roster-unselect]")){ if(!rosterBusy()){ rosterUi.selected.clear(); paintRoster(); } return; }
  if(e.target.closest("[data-roster-clear]")){ rosterUi.companyName = ""; rosterUi.department = ""; rosterUi.roleTitle = ""; paintRoster(); return; }
  var secondaryBtn = e.target.closest("[data-roster-secondary]");
  if(secondaryBtn){ saveRosterSecondary(secondaryBtn.dataset.rosterSecondary); return; }
  if(e.target.closest("[data-project-member-clear]")){ memberFilter = { companyName:"", department:"", roleTitle:"" }; renderProject(); return; }
  if(e.target.closest("[data-project-member-export]")){ exportProjectMembers(); return; }
  if(e.target.closest("[data-module-add]")){
    moduleUi.adding = true;
    moduleUi.deleting = "";
    renderProject();
    return;
  }
  if(e.target.closest("[data-module-cancel]")){ moduleUi.adding = false; renderProject(); return; }
  if(e.target.closest("[data-module-save]")){ saveModule(); return; }
  var moduleDel = e.target.closest("[data-module-del]");
  if(moduleDel){
    if((cache.modules || []).length <= 1){ toast("至少需要保留一个分类", "warn"); return; }
    moduleUi.deleting = moduleDel.dataset.moduleDel;
    moduleUi.adding = false;
    renderProject();
    return;
  }
  if(e.target.closest("[data-module-del-cancel]")){ moduleUi.deleting = ""; renderProject(); return; }
  var moduleDelConfirm = e.target.closest("[data-module-del-confirm]");
  if(moduleDelConfirm){ deleteModule(moduleDelConfirm.dataset.moduleDelConfirm); return; }
  var moduleRow = e.target.closest("[data-module-open]");
  if(moduleRow){
    var moduleId = moduleRow.dataset.moduleOpen;
    var moduleHit = moduleId === "__none" ? null : (cache.modules || []).filter(function(x){ return x.id === moduleId; })[0];
    openTaskTable((cache.project.name || "项目") + " · " + (moduleHit ? moduleHit.name : "未分类"), moduleTasksOf(moduleId), null, null, { split:true });
    return;
  }
  var pvMode = e.target.closest("[data-pv-mode]");
  if(pvMode){
    var m = pvMode.dataset.pvMode;
    if(m === currentMode()) return;
    effectiveMode = m;
    renderAfterModeSwitch();
    listPrefs.setViewMode(VIEW_KEY, m).catch(function(ex){ toast(ex.message || "偏好保存失败", "bad"); });
    return;
  }
  if(pfCache){
    var toggle = e.target.closest("[data-drill-toggle]");
    if(toggle){
      var key = toggle.dataset.drillToggle;
      expanded[key] = !expanded[key];
      if(!expanded[key]){
        delete drillLimits[key];
        if(key.charAt(0) === "e" || key.charAt(0) === "g"){
          var closing = drillGroupOf(key);
          closing.seq++;
          closing.loading = false;
        }
      }else if(key.charAt(0) === "e" || key.charAt(0) === "g"){
        var opening = drillGroupOf(key);
        if(!opening.loaded && !opening.loading) loadDrillGroup(key, false);
      }
      renderDrill();
      return;
    }
    var drillMore = e.target.closest("[data-drill-more]");
    if(drillMore){
      var mkey = drillMore.dataset.drillMore;
      var mst = drillGroupOf(mkey);
      if(!mst.loading && mst.hasMore){
        loadDrillGroup(mkey, true);
        renderDrill();
      }
      return;
    }
    if(e.target.closest("[data-drill-risk]")){
      drillOnlyRisk = !drillOnlyRisk;
      renderDrill();
      return;
    }
    if(e.target.closest("[data-drill-sortdir]")){
      drillSortDir = drillSortDirOf() === "desc" ? "asc" : "desc";
      renderDrill();
      return;
    }
    if(e.target.closest("[data-drill-expand-toggle]")){
      if(anyDrillExpanded()) collapseAllDrill(); else expandAllDrill();
      return;
    }
    if(e.target.closest("[data-drill-export]")){ exportDrill(); return; }
    var epicOpen = e.target.closest("[data-drill-open]");
    if(epicOpen){
      var ok = epicOpen.dataset.drillOpen;
      var meta = drillGroupMeta(ok);
      if(!meta) return;
      var prefix = meta.p ? meta.p.name + " · " : "";
      if(meta.ep){
        drillOpenPaged(prefix + meta.ep.title + " · 子项", { reqId:meta.p.reqId, epicId:meta.ep.id });
      }else{
        drillOpenPaged(prefix + "未归入史诗", { reqId:meta.p.reqId, ungrouped:true });
      }
      return;
    }
    var open = e.target.closest("[data-open-project]");
    if(open){
      effectiveMode = "board";
      rt.managerProjectId = open.dataset.openProject;
      loadProject();
      return;
    }
    var task = e.target.closest("[data-open-task]");
    if(task){ openTaskById(task.dataset.openTask); return; }
  }
  if(e.target.closest("[data-ms-create]")){ openMilestoneCreate(); return; }
  if(e.target.closest("[data-project-risk-retry]")){ loadProjectRisks(projectRiskState.reqId || rt.managerProjectId); return; }
  var riskJump = e.target.closest("[data-project-risk-register]");
  if(riskJump){
    rt.riskRegisterReqId = riskJump.dataset.projectRiskRegister || rt.managerProjectId || "";
    showView("riskregister");
    return;
  }
  if(e.target.closest("[data-ms-retry]")){ loadMilestones(milestoneState.reqId || rt.managerProjectId, true); return; }
  if(e.target.closest("[data-ms-more]")){ loadMilestones(milestoneState.reqId || rt.managerProjectId, false, { append:true }); return; }
  var msRow = e.target.closest("[data-ms-open]");
  if(msRow){ openMilestoneDetailById(msRow.dataset.msOpen); return; }
  var metricBtn = e.target.closest("[data-project-metric]");
  if(metricBtn){
    var kind = metricBtn.dataset.projectMetric;
    var names = {all:"全部工作项",backlog:"待处理",doing:"进行中",ended:"执行结束",done:"已完成",overdue:"逾期",blocked:"被阻塞",estimate:"有预估的工作项",actual:"有实际工时的工作项",variance:"已完成工作项工时偏差"};
    openTaskTable((cache.project.name || "项目") + " · " + names[kind], metricTasks(kind)); return;
  }
  var epic = e.target.closest("[data-epic]");
  if(epic){
    var id = epic.dataset.epic;
    var ep = (cache.epics || []).filter(function(x){ return x.id === id; })[0];
    openTaskTable((ep ? ep.title : "史诗") + " · 子项", (cache.tasks || []).filter(function(t){ return t.epicId === id; })); return;
  }
  var member = e.target.closest("[data-member-key]");
  if(member){
    var key = member.dataset.memberKey;
    var hit = filteredProjectMembers().filter(function(m){ return m.key === key; })[0];
    if(hit) openTaskTable(hit.name + " · 成员项目工作项", projectMemberTasks(key));
  }
}
function renderAfterModeSwitch(){
  if(currentMode() === "drill") loadDrill();
  else loadProject();
}
function onChange(e){
  if(e.target.id === "drillSort"){
    drillSort = e.target.value;
    drillSortDir = DRILL_SORT_DEFAULT_DIR[drillSort] || "asc";
    renderDrill();
  }
  var pcSizeSel = e.target.closest("[data-pc-size]");
  if(pcSizeSel){
    var size = Number(pcSizeSel.value);
    if(PC_PAGE_SIZES.indexOf(size) < 0) size = PC_PAGE_SIZE_DEFAULT;
    savePcPageSize(size);
    var dem = projectContent.dem;
    dem.size = size;
    dem.page = 1;
    projectContent.task.size = size;
    projectContent.task.page = 1;
    if(projectContent.tab === "demands"){ loadDemandPage(1, true, "pc:size"); return; }
    /* 尺寸改了，需求页签按旧尺寸取回的这一页已不成立：作废并丢弃在途请求，切回时重取第一页 */
    dem.loaded = false; dem.loading = false; dem.error = ""; dem.items = []; dem.total = 0; dem.counts = {}; dem.seq++;
    paintProjectContent("pc:size");
    return;
  }
  var pcGroupSel = e.target.closest("[data-pc-group]");
  if(pcGroupSel){
    if(pcGroupSel.dataset.pcGroup === "demand") projectContent.dem.group = pcGroupSel.value;
    else { projectContent.task.group = pcGroupSel.value; projectContent.task.page = 1; }
    paintProjectContent();
    return;
  }
  var pcFilterSel = e.target.closest("[data-pc-filter]");
  if(pcFilterSel){ setProjectContentFilter(pcFilterSel.dataset.pcFilter, pcFilterSel.value); return; }
  var roleSel = e.target.closest("[data-roster-role]");
  if(roleSel){ saveRosterRole(roleSel); return; }
  var accessSel = e.target.closest("[data-roster-access]");
  if(accessSel){ saveRosterAccess(accessSel); return; }
  var check = e.target.closest("[data-roster-check]"), all = e.target.closest("[data-roster-all]");
  if((check || all) && rosterContext() && !rosterBusy()){
    if(check){ if(check.checked) rosterUi.selected.add(check.dataset.rosterCheck); else rosterUi.selected.delete(check.dataset.rosterCheck); }
    else filteredRoster().forEach(function(m){ if(all.checked) rosterUi.selected.add(m.userId); else rosterUi.selected.delete(m.userId); });
    var id = check ? check.dataset.rosterCheck : null;
    paintRoster();
    var target = id ? Array.from(document.querySelectorAll("[data-roster-check]")).filter(function(el){ return el.dataset.rosterCheck === id; })[0] : document.querySelector("[data-roster-all]");
    if(target) target.focus();
    return;
  }
  if(e.target.matches("[data-roster-batch-role]")){ chooseRosterBatchRole(e.target); return; }
  var filter = e.target.closest("[data-roster-filter]");
  if(filter){ rosterUi[filter.dataset.rosterFilter] = filter.value; paintRoster(); var next = document.querySelector('[data-roster-filter="' + filter.dataset.rosterFilter + '"]'); if(next) next.focus(); }
  var mf = e.target.closest("[data-project-member-filter]");
  if(mf){ memberFilter[mf.dataset.projectMemberFilter] = mf.value; renderProject(); var field = document.querySelector('[data-project-member-filter="' + mf.dataset.projectMemberFilter + '"]'); if(field) field.focus(); }
}
/* 透视树行键盘可达：聚焦任务行后 Enter/空格打开详情 */
function onKeydown(e){
  if(e.key === "Enter" && e.target.matches && e.target.matches("[data-module-new-name]")){
    e.preventDefault();
    saveModule();
    return;
  }
  if(e.key !== "Enter" && e.key !== " ") return;
  var stageRow = e.target.closest ? e.target.closest("tr[data-stage-drill]") : null;
  if(stageRow && stageRow === e.target){ e.preventDefault(); openProjectStageDrill(stageRow); return; }
  var row = e.target.closest ? e.target.closest("tr[data-open-task]") : null;
  if(row && row === e.target){ e.preventDefault(); openTaskById(row.dataset.openTask); return; }
  var memberRow = e.target.closest ? e.target.closest("tr[data-member-key]") : null;
  if(memberRow && memberRow === e.target){ e.preventDefault(); memberRow.click(); return; }
  var moduleRow = e.target.closest ? e.target.closest("tr[data-module-open]") : null;
  if(moduleRow && moduleRow === e.target){ e.preventDefault(); moduleRow.click(); return; }
  var msRow = e.target.closest ? e.target.closest("tr[data-ms-open]") : null;
  if(msRow && msRow === e.target){ e.preventDefault(); openMilestoneDetailById(msRow.dataset.msOpen); return; }
  var pcDemandRow = e.target.closest ? e.target.closest("tr[data-pc-demand]") : null;
  if(pcDemandRow && pcDemandRow === e.target){ e.preventDefault(); openProjectDemand(pcDemandRow.dataset.pcDemand); return; }
  var pcTaskRow = e.target.closest ? e.target.closest("tr[data-pc-task]") : null;
  if(pcTaskRow && pcTaskRow === e.target){ e.preventDefault(); openTaskById(pcTaskRow.dataset.pcTask); }
}
if($("projectBody")){
  $("projectBody").addEventListener("click", onClick);
  $("projectBody").addEventListener("change", onChange);
  $("projectBody").addEventListener("input", onProjectContentInput);
  $("projectBody").addEventListener("keydown", onKeydown);
}

export { enterProjectView, loadProject, openMilestoneById, refreshFromHash };
