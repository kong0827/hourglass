/* views/plan-wizard · 新建发布计划 4 步向导（#/plan-wizard?from=&anchor=&reqId=&ids=）
   步骤：1 基本信息（名称/环境/窗口/跨项目覆盖版本）→ 2 发布内容（勾需求携带其下工作项；
   无可勾选需求归属的工作项直接勾选）
   → 3 通知与确认（执行人/覆盖与部署目标/备注/风险）→ 4 就绪检查（逐版本真实检查，例外说明）。
   保存仍走同一发布计划接口 POST /api/versions/{anchor}/release-plans，不另造一份计划模型。 */

import { API } from "../core/api.js";
import { showView } from "../core/router.js";
import { rt } from "../core/state.js";
import { UI, esc, toast } from "../core/ui.js";
import { loadView } from "../core/view-loader.js";
import { versionStatusTagHTML, priTagHTML, colName, taskVersionsText } from "../lib/format.js";
import { memberToOption, openPeoplePicker, peopleFieldHTML } from "../lib/people-picker.js";
import { versionSetChipHTML } from "../lib/version-chips.js";
import { blockingDefectChipsHTML, blockingDefectTotal } from "../lib/blocking-defects.js";

var host = null;
var W = null;

function blankWizard(){
  return {
    step: 1, maxStep: 1,
    from: "plans", anchor: "", reqId: "", ids: [],
    showOff: false, name: "", env: "production", plannedAt: "",
    owner: "", notes: "", risks: "", coverage: "unknown", targets: "",
    demandSel: {}, taskSel: {}, fallbackGroups: [], fallbackIndex: {},
    autoSelDone: false,
    scheduling: "",
    exception: "",
    versions: null, versionsError: "",
    demands: null, tasks: null, contentError: "", contentKey: "",
    members: null, membersError: "",
    checks: null, checksLoading: false, checksKey: "", checksError: "",
    saving: false, dirty: false
  };
}

function parseWizardRoute(){
  var raw = String(window.location.hash || "").replace(/^#\/?/, "");
  var qi = raw.indexOf("?");
  if((qi >= 0 ? raw.substring(0, qi) : raw) !== "plan-wizard") return null;
  var p = new URLSearchParams(qi >= 0 ? raw.substring(qi + 1) : "");
  return {
    from: p.get("from") || "plans",
    anchor: p.get("anchor") || "",
    reqId: p.get("reqId") || "",
    ids: String(p.get("ids") || "").split(",").filter(Boolean)
  };
}

export function openPlanWizard(opts){
  var o = opts || {};
  var p = new URLSearchParams();
  p.set("from", o.from || "plans");
  if(o.anchor) p.set("anchor", o.anchor);
  if(o.reqId) p.set("reqId", o.reqId);
  if(o.ids && o.ids.length) p.set("ids", o.ids.join(","));
  var h = "#/plan-wizard?" + p.toString();
  try{ history.pushState(null, "", h); }
  catch(e){ window.location.hash = h; }
  showView("plan-wizard");
}

/* ---------- 基础工具 ---------- */

function versionsById(){
  var map = {};
  (W.versions || []).forEach(function(r){ map[r.versionId] = r; });
  return map;
}
function projectCount(){
  var seen = {}, n = 0;
  W.ids.forEach(function(id){
    var r = versionsById()[id];
    if(r && !seen[r.reqId]){ seen[r.reqId] = 1; n++; }
  });
  return n;
}
function selectedRows(){
  var map = versionsById();
  return W.ids.map(function(id){ return map[id]; }).filter(Boolean);
}
function offStatus(st){ return st === "released" || st === "closed" || st === "canceled"; }
function selectable(r){
  return !!r && r.canManage === true && !offStatus(r.versionStatus);
}
function offReason(r){
  if(!r) return "";
  if(r.versionStatus === "released") return "已发布不可选";
  if(r.versionStatus === "closed") return "已关闭不可选";
  if(r.versionStatus === "canceled") return "已取消不可选";
  if(r.canManage !== true) return "只读项目不可选";
  return "";
}
function dayText(d){ return d ? String(d).slice(0, 10) : "目标日期未定"; }
function taskDone(t){ return t && t.boardColumn === "done"; }
function lines(text){
  return String(text || "").split("\n").map(function(s){ return s.trim(); }).filter(Boolean);
}
function versionName(id){
  var r = versionsById()[id];
  return r ? r.versionName : id;
}
function tasksOfDemand(id){
  return (W.tasks || []).filter(function(t){ return t.demandId === id; });
}
/* 没有可勾选需求归属的工作项：无需求、需求已关闭、需求不在本版本、需求不可用。
   发布记录与发布准备都按 plannedTaskIds 走，所以这些工作项必须能直接勾进计划，否则会漏记。 */
var FALLBACK_META = {
  nodemand: { label:"无需求归属" },
  closed: { label:"需求已关闭或不通过" },
  otherversion: { label:"需求不在本版本" },
  unavailable: { label:"需求不可用" }
};
var FALLBACK_ORDER = ["nodemand", "closed", "otherversion", "unavailable"];
var CLOSE_REASON = { rej:"评审不通过", cancel:"中途取消", dup:"重复需求" };
function isClosedDemand(d){
  var st = d && d.status;
  return st === "closed" || st === "rej" || st === "canceled" || st === "cancelled";
}
function demandLabel(d){ return (d && (d.title || d.demandNo || d.id)) || ""; }
function fallbackReason(d){
  if(d.status === "rej") return "评审不通过";
  if(d.status === "canceled" || d.status === "cancelled") return "中途取消";
  return CLOSE_REASON[d.closeReason] || "已关闭";
}
function buildFallbackGroups(allById, selectableIds){
  var groups = {}, order = [];
  (W.tasks || []).forEach(function(t){
    if(t.demandId && selectableIds[t.demandId]) return;
    var key = "nodemand", sub = "";
    if(t.demandId){
      var d = allById[t.demandId];
      if(!d){ key = "unavailable"; sub = "所属需求 " + t.demandId; }
      else if(isClosedDemand(d)){ key = "closed"; sub = "所属需求「" + demandLabel(d) + "」" + fallbackReason(d); }
      else { key = "otherversion"; sub = "所属需求「" + demandLabel(d) + "」" + (d.versionId ? "挂在其他版本" : "未挂版本"); }
    }
    if(!groups[key]){ groups[key] = { key: key, items: [] }; order.push(key); }
    groups[key].items.push({ task: t, sub: sub });
  });
  order.sort(function(a, b){ return FALLBACK_ORDER.indexOf(a) - FALLBACK_ORDER.indexOf(b); });
  return order.map(function(k){ return { key: k, label: FALLBACK_META[k].label, items: groups[k].items }; });
}
function plannedTaskIds(){
  var ids = {}, out = [];
  (W.demands || []).forEach(function(d){
    if(!W.demandSel[d.id]) return;
    tasksOfDemand(d.id).forEach(function(t){
      if(ids[t.id]) return;
      ids[t.id] = 1; out.push(t.id);
    });
  });
  (W.tasks || []).forEach(function(t){
    if(!W.taskSel[t.id] || !W.fallbackIndex[t.id] || ids[t.id]) return;
    ids[t.id] = 1; out.push(t.id);
  });
  return out;
}

/* ---------- 数据加载 ---------- */

function loadVersions(){
  var my = ++loadVersions.seq;
  W.versions = null; W.versionsError = "";
  render();
  API.getAllPages("/api/versions/cross-project").then(function(rows){
    if(my !== loadVersions.seq || !W) return;
    W.versions = rows || [];
    var allow = {};
    W.versions.forEach(function(r){ if(selectable(r)) allow[r.versionId] = 1; });
    W.ids = W.ids.filter(function(id){ return allow[id]; });
    if(!W.ids.length && W.anchor && allow[W.anchor]) W.ids = [W.anchor];
    render();
    if(W.ids.length) loadContent();
  }).catch(function(ex){
    if(my !== loadVersions.seq || !W) return;
    W.versions = [];
    W.versionsError = ex.message || "版本加载失败";
    render();
  });
}
loadVersions.seq = 0;

function defaultOwner(){
  if(!W || W.owner || !Array.isArray(W.members)) return;
  var me = (rt.currentUser || {}).id;
  if(me && W.members.some(function(m){ return (m.userId || m.id) === me; })){
    W.owner = me;
    render();
  }
}
window.addEventListener("ds:user-ready", function(){
  if(!W) return;
  if(!W.members || !W.members.length) loadMembers();
  else defaultOwner();
});

function loadMembers(){
  var wsId = (rt.currentWs || {}).id;
  /* 深链首屏可能早于空间确定：保持「加载中」并在短间隔内重试，别把空成员列表当成结果 */
  if(!wsId){
    W.members = null;
    if(loadMembers.tries < 20){
      loadMembers.tries++;
      setTimeout(function(){ if(W && W.members === null) loadMembers(); }, 250);
    }
    return;
  }
  loadMembers.tries = 0;
  API.getAllPages("/api/workspaces/" + encodeURIComponent(wsId) + "/members").then(function(rows){
    if(!W) return;
    W.members = rows || [];
    defaultOwner();
    render();
  }).catch(function(ex){
    if(!W) return;
    W.members = [];
    W.membersError = ex.message || "成员加载失败";
    render();
  });
}
loadMembers.tries = 0;

function loadContent(){
  if(!W || !W.ids.length){ return; }
  var key = W.ids.slice().sort().join(",");
  var my = ++loadContent.seq;
  W.contentKey = key; W.contentError = "";
  W.demands = null; W.tasks = null;
  render();
  var rows = selectedRows();
  var reqIds = [];
  rows.forEach(function(r){ if(reqIds.indexOf(r.reqId) === -1) reqIds.push(r.reqId); });
  var demandCalls = reqIds.map(function(reqId){
    return API.getAllPages("/api/demands", { reqId: reqId }).catch(function(){ return { __error: true }; });
  });
  Promise.all([
    Promise.all(demandCalls),
    API.getAllPages("/api/release-plan-tasks", { versionIds: W.ids })
  ]).then(function(rs){
    if(my !== loadContent.seq || !W || W.contentKey !== key) return;
    var failed = rs[0].some(function(x){ return x && x.__error; });
    var byVersion = {};
    rows.forEach(function(r){ byVersion[r.versionId] = r; });
    /* 全量需求用于判定工作项归属（关闭 / 其他版本 / 未挂版本），列表本身只展示可勾选需求 */
    var allById = {};
    rs[0].forEach(function(list){
      if(!Array.isArray(list)) return;
      list.forEach(function(d){ allById[d.id] = d; });
    });
    var demands = [];
    rs[0].forEach(function(list){
      if(!Array.isArray(list)) return;
      list.forEach(function(d){
        if(!byVersion[d.versionId]) return;
        if(isClosedDemand(d)) return;
        d._project = byVersion[d.versionId].projectName;
        d._version = byVersion[d.versionId].versionName;
        demands.push(d);
      });
    });
    W.tasks = Array.isArray(rs[1]) ? rs[1] : [];
    var tasksByDemand = {};
    W.tasks.forEach(function(t){
      if(!t.demandId) return;
      (tasksByDemand[t.demandId] = tasksByDemand[t.demandId] || []).push(t);
    });
    /* 未挂版本的需求：目标版本为空，但已有工作项排进覆盖版本。
       发布计划只存工作项，勾选这类需求只携带其在覆盖版本内的工作项，不改需求排期。 */
    var seenDemand = {};
    demands.forEach(function(d){ seenDemand[d.id] = 1; });
    rs[0].forEach(function(list){
      if(!Array.isArray(list)) return;
      list.forEach(function(d){
        if(seenDemand[d.id] || d.versionId || d.status !== "pass") return;
        var owned = tasksByDemand[d.id];
        if(!owned || !owned.length) return;
        d._project = owned[0].reqName || "";
        d._version = "未挂版本";
        d._unscheduled = true;
        seenDemand[d.id] = 1;
        demands.push(d);
      });
    });
    demands.sort(function(a, b){
      return String(a._project).localeCompare(String(b._project), "zh")
        || String(a._version).localeCompare(String(b._version), "zh")
        || (Number(a.demandNo) || 0) - (Number(b.demandNo) || 0);
    });
    var alive = {};
    demands.forEach(function(d){ alive[d.id] = 1; });
    Object.keys(W.demandSel).forEach(function(id){ if(!alive[id]) delete W.demandSel[id]; });
    W.demands = demands;
    W.fallbackGroups = buildFallbackGroups(allById, alive);
    W.fallbackIndex = {};
    W.fallbackGroups.forEach(function(g){
      g.items.forEach(function(it){ W.fallbackIndex[it.task.id] = g.key; });
    });
    Object.keys(W.taskSel).forEach(function(id){ if(!W.fallbackIndex[id]) delete W.taskSel[id]; });
    /* 版本入口默认全选：版本已带入时，「发布内容」不应再要求逐条勾一遍 */
    if(!W.autoSelDone){
      demands.forEach(function(d){ W.demandSel[d.id] = true; });
      W.tasks.forEach(function(t){ if(W.fallbackIndex[t.id]) W.taskSel[t.id] = true; });
      W.autoSelDone = true;
    }
    if(failed) W.contentError = "部分项目的需求加载失败，未列出的需求可能属于加载失败的项目";
    render();
  }).catch(function(ex){
    if(my !== loadContent.seq || !W) return;
    W.demands = []; W.tasks = [];
    W.fallbackGroups = []; W.fallbackIndex = {};
    W.contentError = ex.message || "需求与工作项加载失败";
    render();
  });
}
loadContent.seq = 0;

function loadChecks(){
  if(!W || !W.ids.length) return Promise.resolve();
  var key = W.ids.slice().sort().join(",");
  if(W.checksKey === key && W.checks) return Promise.resolve();
  var my = ++loadChecks.seq;
  W.checksLoading = true; W.checksError = ""; W.checks = null; W.checksKey = key;
  render();
  return Promise.all(W.ids.map(function(id){
    return API.get("/api/versions/" + encodeURIComponent(id) + "/release-check")
      .then(function(r){ return { id: id, data: r || {} }; })
      .catch(function(ex){ return { id: id, error: ex.message || "检查失败" }; });
  })).then(function(rows){
    if(my !== loadChecks.seq || !W) return;
    W.checks = rows;
    W.checksLoading = false;
    render();
  });
}
loadChecks.seq = 0;

/* ---------- 渲染 ---------- */

var STEPS = [
  { n: 1, t: "1 基本信息", d: "名称、环境、窗口、覆盖版本" },
  { n: 2, t: "2 发布内容", d: "本计划打算交付的需求与工作项" },
  { n: 3, t: "3 通知与确认", d: "执行人、部署目标、备注与风险" },
  { n: 4, t: "4 就绪检查", d: "自动校验，标为就绪后锁定" }
];

function selectedDemandList(){
  return (W.demands || []).filter(function(d){ return W.demandSel[d.id]; });
}
function stepDesc(s){
  if(s.n === 1 && (W.name.trim() || W.ids.length)){
    return (W.name.trim() || "未命名计划") + (W.ids.length ? " · " + projectCount() + " 个项目 " + W.ids.length + " 个版本" : "");
  }
  if(s.n === 2){
    var picked = selectedDemandList(), ids = plannedTaskIds();
    if(picked.length){
      var names = [];
      picked.forEach(function(d){ if(names.indexOf(d._project) === -1) names.push(d._project); });
      return names.join(" + ") + " · " + picked.length + " 个需求 · " + ids.length + " 个工作项";
    }
    if(ids.length) return "直接勾选的工作项 · " + ids.length + " 个";
  }
  if(s.n === 3 && (W.plannedAt || W.owner)){
    var when = W.plannedAt ? W.plannedAt.replace("T", " ").slice(5) : "";
    var who = "";
    if(W.owner && W.members){
      var me = W.members.filter(function(m){ return (m.userId || m.id) === W.owner; })[0];
      if(me) who = "执行人 " + (me.displayName || me.username || W.owner);
    }
    return [when, who].filter(Boolean).join(" · ");
  }
  if(s.n === 4 && W.checks && !W.checksLoading){
    var agg = checkStats(W.checks);
    var bad = agg.blocks + agg.errors;
    if(bad) return "按版本分别校验 · " + bad + " 项未通过";
    if(agg.warns) return "按版本分别校验 · " + agg.warns + " 项提醒";
    return "逐版本校验 · 全部通过";
  }
  return s.d;
}
function railHTML(){
  return '<aside class="pw-rail"><div class="pw-rail-t">发布计划</div>'
    + STEPS.map(function(s){
      var on = W.step === s.n, done = s.n < W.step;
      return '<button type="button" class="pw-step' + (on ? " is-on" : "") + (done ? " is-done" : "")
        + '" data-pw-step="' + s.n + '"' + (s.n <= W.maxStep ? "" : " disabled") + '>'
        + '<span class="pw-n">' + (done ? "✓" : s.n) + '</span>'
        + '<span class="pw-step-tx"><b>' + esc(s.t) + '</b><i>' + esc(stepDesc(s)) + '</i></span></button>';
    }).join("")
    + '</aside>';
}

/* 只有单个文本控件才用 label 关联；分段按钮、版本清单这类复合控件用 div + span，
   否则点标题或清单空白会被 label 激活行为转发到第一个按钮 / 复选框。 */
function field(label, control, req, opt, ctlId){
  var tag = ctlId ? "label" : "span";
  return '<div class="pw-field"><' + tag + ' class="pw-label"' + (ctlId ? ' for="' + ctlId + '"' : "") + '>'
    + esc(label)
    + (req ? ' <em class="pw-req">*</em>' : "")
    + (opt ? ' <em class="pw-opt">' + esc(opt) + '</em>' : "") + '</' + tag + '>' + control + '</div>';
}

function step1HTML(){
  var sel = selectedRows();
  var projs = projectCount();
  var chips = sel.length
    ? sel.map(function(r){
      return '<span class="pw-chip">' + esc(r.projectName) + " · " + esc(r.versionName)
        + '<button type="button" class="pw-chip-x" data-pw-remove="' + esc(r.versionId) + '" aria-label="移除">✕</button></span>';
    }).join("")
    : '<span class="pw-muted">还没有选版本，从下面勾选（可按项目跨选）</span>';
  var summary = '<div class="pw-sum"><div class="pw-sum-t"><b>已选 ' + sel.length + ' 个版本 · 覆盖 ' + projs + ' 个项目</b>'
    + (projs > 1 ? '<span class="tag tag-info">跨项目计划</span>' : "") + '</div><div class="pw-chips">' + chips + '</div></div>';
  var list = versionListHTML();
  return '<div class="pw-pane"><div class="pw-hd"><h2>这个计划叫什么、发到哪？</h2>'
    + '<p>一个计划可以覆盖<b>多个版本、多个项目</b>——同一次生产窗口要发多个项目时，在下面一起勾选即可。'
    + '列表默认只显示计划中/进行中的版本；已发布、已关闭的版本不可选，需要时可展开查看。</p></div>'
    + '<div class="pw-form">'
    + field("计划名称", '<input class="input" type="text" id="pwfName" maxlength="120" data-pw-field="name" value="' + esc(W.name) + '" placeholder="例：12-08 多项目生产发布">', true, "", "pwfName")
    + '<div class="pw-grid2">'
    + field("目标环境", envHTML(), true)
    + field("计划窗口", '<input class="input" type="datetime-local" id="pwfPlannedAt" data-pw-field="plannedAt" value="' + esc(W.plannedAt) + '">', true, "预计执行时间", "pwfPlannedAt")
    + '</div>'
    + field("覆盖版本", '<div class="pw-vbox">' + summary + list + '</div>', true, "可勾多个 · 可按项目跨选")
    + '<p class="pw-help">跨项目勾选后，发布内容与就绪检查会按项目、按版本分别核对；记录发布时环境或覆盖范围与计划不一致，会要求填写偏差理由。</p>'
    + '</div></div>';
}

function envHTML(){
  return '<div class="pw-seg" role="radiogroup" aria-label="目标环境">'
    + [["test", "测试"], ["staging", "预发"], ["production", "生产"]].map(function(p){
      return '<button type="button" class="pw-seg-b' + (W.env === p[0] ? " is-on" : "") + '" data-pw-env="' + p[0] + '">' + p[1] + '</button>';
    }).join("") + '</div>';
}

function versionListHTML(){
  if(W.versions === null) return UI.skeletonRows(3);
  if(W.versionsError) return '<div class="pw-error">' + esc(W.versionsError) + ' <button class="btn sm" type="button" data-pw-retry-versions>重试</button></div>';
  if(!W.versions.length) return '<div class="pw-empty-s"><p>还没有可选的版本：先在项目里新建版本，再回来做发布计划。</p>'
    + '<button class="btn sm primary" type="button" data-pw-newversion>去新建版本</button></div>';
  var groups = [], groupIndex = {};
  W.versions.forEach(function(r){
    if(!groupIndex[r.reqId]){ groupIndex[r.reqId] = { reqId:r.reqId, name:r.projectName, rows:[], hidden:0 }; groups.push(groupIndex[r.reqId]); }
    groupIndex[r.reqId].rows.push(r);
  });
  var hiddenN = 0;
  var body = groups.map(function(g){
    var visible = g.rows.filter(function(r){
      var off = offStatus(r.versionStatus);
      var on = W.ids.indexOf(r.versionId) !== -1;
      if(off && !W.showOff && !on){ hiddenN++; return false; }
      return true;
    });
    if(!visible.length) return "";
    var readonly = g.rows.length && g.rows.every(function(r){ return r.canManage !== true; });
    return '<div class="pw-vgroup"><div class="pw-vgroup-h">' + esc(g.name)
      + (readonly ? ' <span class="tag tag-warning">只读</span>' : "") + '</div>'
      + visible.map(versionRowHTML).join("") + '</div>';
  }).join("");
  var more = hiddenN
    ? '<div class="pw-vmore">已隐藏 <b>' + hiddenN + '</b> 个已发布/已关闭/已取消版本（不可选，默认不展示）'
      + '<button type="button" class="lnk" data-pw-showoff>' + (W.showOff ? "收起" : "显示") + '</button></div>'
    : (W.showOff ? '<div class="pw-vmore"><button type="button" class="lnk" data-pw-showoff>收起已发布/已关闭版本</button></div>' : "");
  return body + more;
}

function versionRowHTML(r){
  var off = offStatus(r.versionStatus);
  var on = W.ids.indexOf(r.versionId) !== -1;
  var dis = off || r.canManage !== true;
  var reason = offReason(r);
  var stat = "";
  if(r.canManage === true && !off) stat = versionStatusTagHTML(r.versionStatus);
  var right = reason ? '<span class="tag">' + esc(reason) + '</span>' : stat;
  return '<label class="pw-vrow' + (dis ? " is-dis" : "") + (on ? " is-on" : "") + '">'
    + '<input type="checkbox" data-pw-version="' + esc(r.versionId) + '"' + (on ? " checked" : "") + (dis ? " disabled" : "") + '>'
    + '<span class="pw-vtx"><b>' + esc(r.versionName)
    + (r.versionId === W.anchor ? ' <span class="tag tag-info">当前版本</span>' : "") + '</b>'
    + versionSetChipHTML(r, null)
    + '<i>' + esc(dayText(r.targetDate)) + ' · 工作项 ' + (Number(r.doneTaskCount) || 0) + '/' + (Number(r.taskCount) || 0) + '</i></span>'
    + right + '</label>';
}

function coverageBarHTML(){
  var chips = selectedRows().map(function(r){
    return '<span class="pw-chip is-static">' + esc(r.projectName) + " · " + esc(r.versionName) + '</span>';
  }).join("");
  return '<div class="pw-covbar"><span class="pw-covbar-l">覆盖版本</span>' + chips
    + (projectCount() > 1 ? '<span class="pw-covbar-hint">跨项目计划：按项目分别核对就绪</span>' : "")
    + '<button class="btn sm ghost pw-covbar-btn" type="button" data-pw-step="1">添加/调整版本</button></div>';
}
function step2HTML(){
  if(W.demands === null) return '<div class="pw-pane"><div class="pw-hd"><h2>这个计划交付什么？</h2></div><div class="pw-form">' + UI.skeletonRows(4) + '</div></div>';
  var rows = W.demands || [];
  var fbGroups = W.fallbackGroups || [];
  var taskIds = plannedTaskIds();
  var selN = Object.keys(W.demandSel).filter(function(k){ return W.demandSel[k]; }).length;
  var body;
  if(W.contentError){
    body = '<div class="pw-error">' + esc(W.contentError) + ' <button class="btn sm" type="button" data-pw-retry-content>重试</button></div>';
  }else{
    var parts = [];
    if(rows.length){
      var hasUnscheduled = rows.some(function(d){ return d._unscheduled; });
      parts.push('<div class="pw-card"><div class="pw-card-h"><b>需求</b>'
        + '<span class="pw-hint">勾选需求会携带其下全部工作项（含已完成）'
        + (hasUnscheduled ? '；未挂版本的需求只携带覆盖版本内的工作项，计划标为「就绪」时会自动排入，也可点「排入本版本」提前排期' : '') + '</span></div>'
        + '<div class="pw-table-wrap"><table class="pw-table"><thead><tr>'
        + '<th class="pw-col-ck"><input type="checkbox" data-pw-selectall aria-label="全选需求" title="全选 / 取消全选"'
        + (rows.length && selN === rows.length ? " checked" : "") + '></th>'
        + '<th>需求</th><th>优先级</th><th>携带工作项</th><th>完成度</th><th>用例覆盖</th>'
        + '</tr></thead><tbody>' + rows.map(demandRowHTML).join("") + '</tbody></table></div></div>');
    }else if(fbGroups.length){
      parts.push('<div class="pw-card"><div class="pw-card-h"><b>需求</b>'
        + '<span class="pw-hint">覆盖的版本里没有可勾选的需求</span></div>'
        + '<div class="pw-empty-s"><p>可直接勾选下方的其他工作项。</p></div></div>');
    }else{
      var selRows = selectedRows();
      parts.push('<div class="pw-card"><div class="pw-empty"><b>覆盖的版本里还没有需求</b><p>先在覆盖的版本里添加需求或工作项，再回来勾选发布内容。</p>'
        + '<div class="pw-empty-acts">'
        + (selRows.length === 1
          ? '<button class="btn sm" type="button" data-pw-demands-go="' + esc(selRows[0].versionId) + '">去「' + esc(selRows[0].versionName) + '」添加需求</button>'
          : selRows.map(function(r){
            return '<button class="btn sm" type="button" data-pw-demands-go="' + esc(r.versionId) + '">去「' + esc(r.projectName + " · " + r.versionName) + '」</button>';
          }).join(""))
        + '</div></div></div>');
    }
    if(fbGroups.length) parts.push(fallbackCardHTML(fbGroups));
    body = parts.join("");
  }
  return '<div class="pw-pane"><div class="pw-hd"><h2>这个计划交付什么？</h2>'
    + '<p>从覆盖的版本（可跨项目）勾内容。勾选需求会自动带上其下全部工作项；没有可勾选需求归属的工作项，可在下方直接勾选纳入计划。</p></div>'
    + coverageBarHTML()
    + '<div class="pw-form">'
    + '<div class="pw-sec-h"><b>发布内容</b><span class="pw-hint">已选 ' + selN + ' 个需求 · ' + taskIds.length + ' 个工作项 · 覆盖 ' + projectCount() + ' 个项目</span></div>'
    + body
    + '<p class="pw-help">勾不满没关系：就绪检查只提示缺口，不阻止存草稿。</p></div></div>';
}

/* 兜底分组：需求表覆盖不到的工作项直接列出并勾选。发布记录按计划范围取数，纳入后即随版本登记。 */
function fallbackCardHTML(groups){
  var total = 0, sel = 0;
  var body = groups.map(function(g){
    var gsel = 0;
    g.items.forEach(function(it){ total++; if(W.taskSel[it.task.id]){ gsel++; sel++; } });
    return '<div class="pw-fb-group">'
      + '<div class="pw-fb-h"><label class="pw-fb-all"><input type="checkbox" data-pw-fb-all="' + esc(g.key) + '"'
      + (gsel && gsel === g.items.length ? " checked" : "") + '> <b>' + esc(g.label) + '</b></label>'
      + '<span class="pw-hint">已选 ' + gsel + ' / ' + g.items.length + '</span></div>'
      + g.items.map(fallbackRowHTML).join("")
      + '</div>';
  }).join("");
  return '<div class="pw-card pw-fb-card"><div class="pw-card-h"><b>其他工作项</b>'
    + '<span class="pw-hint">已选 ' + sel + ' / ' + total + '</span></div>'
    + '<p class="pw-fb-note">这些工作项没有可勾选的需求归属（无需求 / 需求已关闭 / 需求不在本版本）。需要随本次发布交付的，直接勾选即可纳入计划。</p>'
    + body + '</div>';
}

function fallbackRowHTML(it){
  var t = it.task, on = !!W.taskSel[t.id];
  var meta = [];
  if(t.reqName) meta.push(t.reqName);
  var ver = taskVersionsText(t);
  if(ver) meta.push("版本 " + ver);
  meta.push(colName(t.boardColumn));
  if(it.sub) meta.push(it.sub);
  return '<label class="pw-fb-row' + (on ? " is-on" : "") + '">'
    + '<input type="checkbox" data-pw-task="' + esc(t.id) + '"' + (on ? " checked" : "") + '>'
    + '<span class="pw-fb-tx"><b>' + esc(t.title || t.id) + '</b><i>' + esc(meta.join(" · ")) + '</i></span>'
    + '<span class="tag' + (t.boardColumn === "done" ? " tag-success" : "") + '">' + esc(colName(t.boardColumn)) + '</span>'
    + '</label>';
}

function demandRowHTML(d){
  var tasks = tasksOfDemand(d.id);
  var open = tasks.filter(function(t){ return !taskDone(t); }).length;
  var done = tasks.length - open;
  var on = !!W.demandSel[d.id];
  var cases = Number(d.caseCount) || 0;
  var canSchedule = d._unscheduled && d.canSchedule === true;
  var rowTitle = d._unscheduled
    ? "需求未排期；勾选只携带它在覆盖版本内的工作项，不改需求目标版本。"
      + (canSchedule ? "点「排入本版本」可把需求排入覆盖版本；计划标为就绪时也会自动排入。" : "") + "打开需求详情"
    : "打开需求详情";
  var versionMark = d._unscheduled
    ? '<span class="tag tag-warning">未挂版本</span>'
    : esc(d._version);
  /* 未挂版本但具备排期权限：一键排进覆盖版本，排期后按正常需求携带全部工作项。 */
  var scheduleBtn = canSchedule
    ? ' <button class="btn sm primary" type="button" data-pw-schedule="' + esc(d.id) + '"'
      + (W.scheduling ? " disabled" : "") + '>' + (W.scheduling === d.id ? "排入中…" : "排入本版本") + '</button>'
    : '';
  return '<tr class="' + (on ? "is-on" : "") + '" data-pw-demand-open="' + esc(d.id) + '" tabindex="0" title="' + esc(rowTitle) + '">'
    + '<td class="pw-col-ck"><input type="checkbox" data-pw-demand="' + esc(d.id) + '" aria-label="纳入「' + esc(d.title) + '」"' + (on ? " checked" : "") + '></td>'
    + '<td><b class="pw-dt">' + esc(d.title) + '</b><i class="pw-dsub"><span class="tag">' + esc(d._project) + '</span> ' + versionMark + scheduleBtn + '</i></td>'
    + '<td>' + (d.priority ? priTagHTML(d.priority) : "—") + '</td>'
    + '<td>' + (tasks.length
      ? (on ? (tasks.length + ' 项已自动携带' + (open ? '' : '<span class="pw-muted"> · 均已完成</span>')) : tasks.length + ' 项（未纳入）')
      : '<span class="pw-muted">未挂工作项</span>') + '</td>'
    + '<td>' + (tasks.length
      ? '<div class="progress mini' + (done === tasks.length ? " full" : "") + '"><span class="bar"><i style="width:'
        + Math.round(done / tasks.length * 100) + '%"></i></span><span class="pv">' + done + '/' + tasks.length + '</span></div>'
      : "—") + '</td>'
    + '<td>' + (cases ? (Number(d.casePassed) || 0) + '/' + cases : '<span class="pw-muted">无用例</span>') + '</td>'
    + '</tr>';
}

function step3HTML(){
  var members = W.members;
  var ownerControl;
  if(members === null){
    ownerControl = '<span class="pw-muted">成员加载中…</span>';
  }else if(W.membersError){
    ownerControl = '<span class="pw-error-s">' + esc(W.membersError) + '</span>';
  }else{
    var ownerList = members.map(memberToOption);
    var ownerCur = ownerList.filter(function(o){ return o.id === W.owner; })[0]
      || (W.owner ? { id:W.owner, name:W.owner, subText:"原执行人 · 已不在候选范围" } : null);
    ownerControl = '<button type="button" class="people-field' + (ownerCur ? "" : " is-empty") + '" id="pwfOwner" data-pw-owner-btn data-pw-field="owner" aria-haspopup="dialog" aria-expanded="false">'
      + peopleFieldHTML(ownerCur, "请选择执行人") + '</button>';
  }
  return '<div class="pw-pane"><div class="pw-hd"><h2>谁来执行、发布范围怎么核对？</h2>'
    + '<p>执行人负责到窗口执行并回来记录发布；覆盖范围与部署目标会和实际发布逐项比对，不一致时需要说明偏差。</p></div>'
    + '<div class="pw-form pw-narrow">'
    + field("执行人", ownerControl, true, "", "pwfOwner")
    + field("覆盖范围", coverageHTML(), true, "全量 / 部分需填写部署目标")
    + field("部署目标（服务或节点）", '<textarea class="textarea" rows="3" id="pwfTargets" data-pw-field="targets" placeholder="一行一个，例：api-gateway、web-app、prod-shanghai-a">' + esc(W.targets) + '</textarea>'
      + '<p class="pw-help">填写本次发布涉及的服务、应用或节点标识。记录发布时会按计划带入并核对；每行一个，不要填工作项名称。</p>', false, "覆盖为全量/部分时必填", "pwfTargets")
    + field("备注", '<textarea class="textarea" rows="3" id="pwfNotes" data-pw-field="notes" placeholder="例：窗口内避开对账任务；回滚走预案 A">' + esc(W.notes) + '</textarea>', false, "", "pwfNotes")
    + field("风险提示", '<textarea class="textarea" rows="2" id="pwfRisks" data-pw-field="risks" placeholder="例：结算中心依赖第三方对账接口，失败时先降级">' + esc(W.risks) + '</textarea>', false, "", "pwfRisks")
    + '</div></div>';
}

function coverageHTML(){
  return '<div class="pw-seg" role="radiogroup" aria-label="覆盖范围">'
    + [["full", "全量"], ["partial", "部分"], ["unknown", "未知"]].map(function(p){
      return '<button type="button" class="pw-seg-b' + (W.coverage === p[0] ? " is-on" : "") + '" data-pw-coverage="' + p[0] + '">' + p[1] + '</button>';
    }).join("") + '</div>';
}

function checkStats(rows){
  var blocks = 0, warns = 0, errors = 0, worst = "pass";
  (rows || []).forEach(function(x){
    if(x.error){ errors++; worst = "block"; return; }
    var d = x.data || {};
    blocks += (d.blockers || []).length;
    warns += (d.reminders || []).length;
    if(d.verdict === "block") worst = "block";
    else if(d.verdict === "warn" && worst !== "block") worst = "warn";
  });
  return { blocks: blocks, warns: warns, errors: errors, worst: worst };
}

function step4HTML(){
  if(W.checksLoading || W.checks === null){
    return '<div class="pw-pane"><div class="pw-hd"><h2>计划可以执行了吗？</h2>'
      + '<p>「未通过」需要处理或写明理由才能标为就绪；「警告」不阻塞，执行时会再次提示。</p></div>'
      + '<div class="pw-form">' + UI.skeletonRows(4) + '</div></div>';
  }
  var agg = checkStats(W.checks);
  var tasks = plannedTaskIds();
  var demandsN = Object.keys(W.demandSel).filter(function(k){ return W.demandSel[k]; }).length;
  var bad = agg.blocks + agg.errors;
  var banner = '<div class="pw-banner is-' + (bad || agg.warns ? "warn" : "ok") + '"><div class="pw-banner-tx">'
    + (bad
      ? '<b>' + bad + ' 项未通过、' + agg.warns + ' 项提醒。</b>先处理未通过项，或在例外说明里写明理由；标为就绪后内容与环境锁定。'
      : agg.warns
        ? '<b>' + agg.warns + ' 项提醒，不阻塞。</b>标为就绪后执行时会再次提示；内容与环境将锁定。'
        : '<b>自动校验完成，全部通过。</b>标为就绪后内容与环境锁定，变更需新建计划或紧急记录。')
    + '</div>'
    + '<button class="btn sm" type="button" data-pw-criteria>查看检查口径</button></div>';
  var rows = '<div class="pw-check"><div class="pw-check-row is-ok"><span class="pw-ci">✓</span>'
    + '<span class="pw-ctx"><b>范围：' + projectCount() + ' 个项目 · ' + W.ids.length + ' 个版本</b>'
    + '<i>' + esc(selectedRows().map(function(r){ return r.projectName + " · " + r.versionName; }).join("、"))
    + '。跨项目计划按版本分别校验，互不合并。</i></span><span class="tag">已核对</span></div>'
    + '<div class="pw-check-row is-ok"><span class="pw-ci">✓</span>'
    + '<span class="pw-ctx"><b>计划内容：' + demandsN + ' 个需求 · ' + tasks.length + ' 个工作项</b>'
    + '<i>' + (tasks.length ? '含所选需求携带的全部工作项与直接勾选的其他工作项（已完成也会纳入）；发布准备按此范围逐项确认。' : '还没有纳入任何工作项；就绪计划至少需要 1 个工作项。') + '</i></span>'
    + (tasks.length ? '<span class="tag">已纳入</span>'
      : '<button class="btn sm" type="button" data-pw-gap="tasks">去补内容</button>') + '</div>'
    + (W.checks || []).map(checkRowHTML).join("") + '</div>';
  return '<div class="pw-pane"><div class="pw-hd"><h2>计划可以执行了吗？</h2>'
    + '<p>「未通过」需要处理或写明理由才能标为就绪；「警告」不阻塞，执行时会再次提示。</p></div>'
    + '<div class="pw-form">' + gapBarHTML() + banner + rows
    + field("例外说明（写入计划说明）", '<textarea class="textarea" rows="2" id="pwfException" data-pw-field="exception" placeholder="例：运营配置随下个计划发布，本次仅验证开关读取……">' + esc(W.exception) + '</textarea>', false, "有未通过项但仍要标就绪时必填，会以「例外说明」前缀追加到计划说明", "pwfException")
    + '</div></div>';
}

function checkRowHTML(x){
  var r = versionsById()[x.id] || { projectName:"", versionName: versionName(x.id) };
  var title = r.projectName + " · " + r.versionName;
  if(x.error){
    return '<div class="pw-check-row is-block"><span class="pw-ci">✕</span>'
      + '<span class="pw-ctx"><b>' + esc(title) + '：检查失败</b><i>' + esc(x.error) + '</i></span>'
      + '<button class="btn sm" type="button" data-pw-goto="' + esc(x.id) + '">去处理</button></div>';
  }
  var d = x.data || {};
  var verdict = d.verdict || "pass";
  var cls = verdict === "block" ? "is-block" : verdict === "warn" ? "is-warn" : "is-ok";
  var icon = verdict === "block" ? "✕" : verdict === "warn" ? "!" : "✓";
  var detail = (d.blockers || []).concat((d.reminders || []).map(function(s){ return "提醒：" + s; }));
  var stats = [];
  if(Number(d.workItemsTotal)) stats.push("工作项 " + (Number(d.workItemsCovered) || 0) + "/" + d.workItemsTotal + " 有用例");
  if(Number(d.demandsTotal)) stats.push("需求 " + (Number(d.demandsCovered) || 0) + "/" + d.demandsTotal + " 有用例");
  if(Number(d.caseTotal)) stats.push("用例通过 " + (Number(d.casePassed) || 0) + "/" + d.caseTotal);
  var line = detail.length ? detail.join("；") : (stats.join(" · ") || "工作项完成、需求用例覆盖、窗口冲突与制品均无异常。");
  /* 阻断缺陷内联前几条 chip，点击开任务抽屉；余量没有列表入口，只给计数（行尾「去处理」跳该版本） */
  var defectChips = blockingDefectChipsHTML(d.blockingDefects, {
    total: blockingDefectTotal(d.policy, d.defectOpen, d.defectBlocking)
  });
  return '<div class="pw-check-row ' + cls + '"><span class="pw-ci">' + icon + '</span>'
    + '<span class="pw-ctx"><b>' + esc(title) + '：' + (verdict === "block" ? "有未通过项" : verdict === "warn" ? "有提醒" : "检查通过") + '</b>'
    + '<i>' + esc(line) + '</i>' + defectChips + '</span>'
    + (verdict === "pass" ? '<span class="tag tag-success">通过</span>'
      : '<button class="btn sm" type="button" data-pw-goto="' + esc(x.id) + '">去处理</button>') + '</div>';
}

function readyBlockReason(){
  if(W.saving) return "保存中…";
  if(!W.name.trim()) return "请填写计划名称";
  if(!W.ids.length) return "请至少勾选 1 个版本";
  if(!W.plannedAt) return "请填写计划窗口";
  if(!W.owner) return "请选择执行人";
  if(!plannedTaskIds().length) return "至少纳入 1 个工作项（勾需求或直接勾工作项）";
  if(W.coverage !== "unknown" && !lines(W.targets).length) return "覆盖为全量/部分时必须填写部署目标，或把覆盖改为未知";
  if(W.checksLoading) return "就绪检查进行中";
  var agg = checkStats(W.checks);
  if(agg.errors) return "有版本就绪检查失败，请重试或去版本处理";
  if(agg.blocks && !W.exception.trim()) return "有 " + agg.blocks + " 项未通过：去处理或填写例外说明";
  return "";
}

var NEXT_TEXT = { 1:"下一步", 2:"下一步：通知与确认", 3:"下一步：就绪检查", 4:"标为就绪" };
var FOOT_NOTE = {
  1:"· 标为就绪前都可回来修改",
  2:"· 已选内容可随时修改，标为就绪后锁定",
  3:"· 标为就绪后内容与环境锁定",
  4:"· 标为就绪后只能新建计划或紧急记录来变更"
};
/* 每个缺口对应的步骤与控件：点「去补」直接跳过去并高亮 */
var GAP_META = {
  name:{ step:1, sel:'[data-pw-field="name"]', label:"计划名称" },
  versions:{ step:1, sel:'[data-pw-version]:not([disabled])', label:"覆盖版本" },
  plannedAt:{ step:1, sel:'[data-pw-field="plannedAt"]', label:"计划窗口" },
  tasks:{ step:2, sel:'[data-pw-demand],[data-pw-task]', label:"发布内容" },
  owner:{ step:3, sel:'[data-pw-field="owner"]', label:"执行人" },
  targets:{ step:3, sel:'[data-pw-field="targets"]', label:"部署目标" },
  exception:{ step:4, sel:'[data-pw-field="exception"]', label:"例外说明" }
};
function readyGaps(){
  if(!W) return [];
  var gaps = [];
  if(!W.name.trim()) gaps.push({ key:"name", why:"还没填计划名称" });
  if(!W.ids.length) gaps.push({ key:"versions", why:"还没勾选要发布的版本" });
  if(!W.plannedAt) gaps.push({ key:"plannedAt", why:"还没填计划窗口" });
  if(!plannedTaskIds().length) gaps.push({ key:"tasks", why:"还没纳入任何工作项" });
  if(!W.owner) gaps.push({ key:"owner", why:"还没选执行人" });
  if(W.coverage !== "unknown" && !lines(W.targets).length) gaps.push({ key:"targets", why:"覆盖范围不是「未知」，需要填部署目标" });
  if(!W.checksLoading){
    var agg = checkStats(W.checks);
    if(agg.blocks && !W.exception.trim()) gaps.push({ key:"exception", why:"有 " + agg.blocks + " 项未通过，需要处理或写例外说明" });
  }
  return gaps;
}
/* 跳到缺口所在步骤 → 滚动并聚焦控件 → 临时高亮容器 */
function focusGap(key){
  var m = GAP_META[key];
  if(!m || !W) return false;
  if(W.step !== m.step){
    /* 点「去补 / 存草稿」是用户主动去修复，允许越过尚未走到的步骤（下一步仍按校验放行） */
    if(m.step > W.maxStep) W.maxStep = m.step;
    gotoStep(m.step);
  }
  var el = host && host.querySelector(m.sel);
  if(!el) return false;
  var box = el.closest(".pw-field,.pw-vbox,.pw-card,.pw-table-wrap") || el;
  try{ box.scrollIntoView({ block:"center", behavior:"smooth" }); }catch(e){ /* noop */ }
  box.classList.add("is-attention");
  setTimeout(function(){ box.classList.remove("is-attention"); }, 1800);
  try{ el.focus({ preventScroll:true }); }catch(e2){ try{ el.focus(); }catch(e3){ /* noop */ } }
  return true;
}
function gapBarHTML(){
  var gaps = readyGaps();
  if(!gaps.length) return "";
  return '<div class="pw-gaps"><div class="pw-gaps-h"><b>还差 ' + gaps.length + ' 项才能标为就绪</b>'
    + '<span>点「去补」会跳到对应步骤，缺的地方会高亮。</span></div>'
    + '<div class="pw-gap-list">' + gaps.map(function(g){
      return '<button class="pw-gap" type="button" data-pw-gap="' + esc(g.key) + '">'
        + '<i>·</i><span>' + esc(GAP_META[g.key].label) + '</span><em>' + esc(g.why) + '</em><b>去补 →</b></button>';
    }).join("") + '</div></div>';
}
function footHTML(){
  var atEnd = W.step === 4;
  var why = atEnd ? readyBlockReason() : "";
  var gaps = atEnd && why ? readyGaps() : [];
  var nextLabel = W.saving ? "保存中…" : (atEnd && why && gaps.length ? "去补 " + gaps.length + " 项缺口" : NEXT_TEXT[W.step]);
  var nextDis = W.saving || (!!why && !gaps.length);
  return '<div class="pw-foot"><span class="pw-note">第 ' + W.step + ' 步 / 共 4 步 ' + FOOT_NOTE[W.step] + '</span><span class="pw-spacer"></span>'
    + '<button class="btn" type="button" data-pw-prev' + (W.step === 1 || W.saving ? " disabled" : "") + '>上一步</button>'
    + '<button class="btn" type="button" data-pw-draft' + (W.saving ? " disabled" : "") + '>存为草稿</button>'
    + '<button class="btn primary" type="button" data-pw-next' + (nextDis ? " disabled" : "") + (nextDis && why ? ' title="' + esc(why) + '"' : "") + '>' + nextLabel + '</button>'
    + '</div>';
}

function paneHTML(){
  if(W.step === 1) return step1HTML();
  if(W.step === 2) return step2HTML();
  if(W.step === 3) return step3HTML();
  return step4HTML();
}

function render(){
  if(!host || !W) return;
  syncHead();
  host.innerHTML = '<div class="pw">' + railHTML() + '<div class="pw-main">'
    + '<div class="pw-body">' + paneHTML() + '</div>' + footHTML() + '</div></div>';
  syncSelectAll();
}

/* 执行人：与全站统一人员浮层一致（公司分组 + 主岗位 / 兼岗）；候选来自空间成员。 */
function openWizardOwnerPicker(anchor){
  if(!W || !Array.isArray(W.members) || !anchor) return;
  var list = W.members.map(memberToOption);
  var cur = list.filter(function(o){ return o.id === W.owner; })[0] || null;
  openPeoplePicker({
    anchor:anchor, title:"执行人", options:list,
    currentId:cur ? cur.id : "", currentName:cur ? cur.name : W.owner,
    unavailable:(W.owner && !cur) ? { id:W.owner, name:W.owner } : null,
    rec:{ params:{ role:"executor", title:W.name || "", projectId:W.reqId || "" } },
    foot:"<b>岗位</b> = 空间默认岗位；执行人负责窗口内执行并回来记录发布。",
    onPick:function(o){
      if(!o) return;
      W.owner = o.id; W.dirty = true;
      render();
      refocus("#pwfOwner");
    }
  });
}
function refocus(sel){
  var el = host && host.querySelector(sel);
  if(!el) return;
  try{ el.focus({ preventScroll:true }); }catch(e){ try{ el.focus(); }catch(e2){ /* noop */ } }
}

function syncSelectAll(){
  var box = host && host.querySelector("[data-pw-selectall]");
  if(box){
    var rows = W.demands || [], selN = 0;
    rows.forEach(function(d){ if(W.demandSel[d.id]) selN++; });
    box.checked = rows.length > 0 && selN === rows.length;
    box.indeterminate = selN > 0 && selN < rows.length;
    box.disabled = !rows.length;
  }
  (W.fallbackGroups || []).forEach(function(g){
    var all = host && host.querySelector('[data-pw-fb-all="' + g.key + '"]');
    if(!all) return;
    var sel = g.items.filter(function(it){ return W.taskSel[it.task.id]; }).length;
    all.checked = sel > 0 && sel === g.items.length;
    all.indeterminate = sel > 0 && sel < g.items.length;
  });
}

function syncHead(){
  if(document.body.dataset.view !== "plan-wizard") return;
  var title = document.getElementById("pageTitleText"), sub = document.getElementById("pageSub");
  var pill = document.getElementById("pagePill"), acts = document.getElementById("pageActions");
  var nw = document.getElementById("newWrap");
  if(title) title.textContent = "新建发布计划";
  if(sub) sub.textContent = "计划描述「打算什么时候、交付哪些内容」；一个计划可以跨项目覆盖多个版本。";
  if(pill){ pill.textContent = ""; pill.hidden = true; }
  if(acts){
    acts.innerHTML = '<button class="btn" type="button" data-pw-cancel>取消</button>';
    acts.hidden = false;
  }
  if(nw) nw.hidden = true;
  document.title = "新建发布计划 · 沙漏";
}

/* ---------- 交互 ---------- */

function gotoStep(n){
  if(!W || n < 1 || n > 4 || n > W.maxStep) return;
  W.step = n;
  render();
}

function validateStep1(){
  if(!W.name.trim()){ toast("请填写计划名称", "warn"); focusGap("name"); return false; }
  if(!W.ids.length){ toast("请至少勾选 1 个版本", "warn"); focusGap("versions"); return false; }
  if(!W.plannedAt){ toast("请填写计划窗口", "warn"); focusGap("plannedAt"); return false; }
  return true;
}

function validateStep3(){
  if(!W.owner){ toast("请选择执行人", "warn"); focusGap("owner"); return false; }
  if(W.coverage !== "unknown" && !lines(W.targets).length){
    toast("覆盖为全量/部分时必须填写至少 1 个部署目标，或把覆盖改为未知", "warn");
    focusGap("targets");
    return false;
  }
  return true;
}

function next(){
  if(!W || W.saving) return;
  if(W.step === 1 && !validateStep1()) return;
  if(W.step === 3 && !validateStep3()) return;
  if(W.step < 4){
    W.step++;
    W.maxStep = Math.max(W.maxStep, W.step);
    render();
    if(W.step === 4) loadChecks();
    return;
  }
  var why = readyBlockReason();
  if(why){
    var gaps = readyGaps();
    if(gaps.length) focusGap(gaps[0].key);
    toast(why, "warn");
    return;
  }
  save("ready");
}

function draft(){
  if(!W || W.saving) return;
  if(!W.ids.length){ toast("草稿也至少要勾 1 个版本", "warn"); focusGap("versions"); return; }
  if(W.coverage !== "unknown" && !lines(W.targets).length){
    toast("覆盖为全量/部分时必须填写至少 1 个部署目标，或把覆盖改为未知", "warn");
    focusGap("targets");
    return;
  }
  save("draft");
}

function save(status){
  if(!W || W.saving || !W.ids.length) return;
  W.saving = true; render();
  var anchor = W.ids.indexOf(W.anchor) >= 0 ? W.anchor : W.ids[0];
  var notes = W.notes.trim();
  if(W.exception.trim()) notes = (notes ? notes + "\n" : "") + "例外说明：" + W.exception.trim();
  var body = {
    versionIds: W.ids.slice(),
    plannedTaskIds: plannedTaskIds(),
    environment: W.env,
    targetKeys: lines(W.targets),
    coverage: W.coverage,
    plannedAt: W.plannedAt || null,
    ownerUserId: W.owner || null,
    notes: notes || null,
    risks: W.risks.trim() || null,
    status: status,
    name: W.name.trim() || null,
    reason: W.exception.trim() || null
  };
  API.post("/api/versions/" + encodeURIComponent(anchor) + "/release-plans", body).then(function(saved){
    if(!W) return;
    W.saving = false;
    toast(status === "ready" ? "计划「" + (W.name.trim() || versionName(anchor)) + "」已标为就绪" : "已存为草稿", "ok");
    afterSave(anchor, saved);
  }).catch(function(ex){
    if(!W) return;
    W.saving = false; render();
    toast(ex.message || "计划保存失败", "bad");
  });
}

function afterSave(anchor, saved){
  var planId = saved && saved.id ? saved.id : "";
  /* 原型：从哪进入退回哪——计划列表回列表、全部版本回跨项目选版、版本发布页回该版本发布页签 */
  if(W.from === "set-versions"){
    goHash("#/set-versions");
    showView("set-versions");
    return;
  }
  if(W.from === "plans"){
    goHash("#/release");
    showView("release");
    return;
  }
  if(W.from === "phase"){
    goPhaseAll();
    return;
  }
  goVersion(anchor, W.reqId, "releases", planId);
}

function goPhaseAll(){
  goHash("#/phase?pmode=allversions");
  showView("phase");
}

function goHash(hash){
  try{ history.pushState(null, "", hash); }
  catch(e){ try{ window.location.hash = hash; }catch(e2){ /* noop */ } }
}

function goVersion(id, reqId, tab, planId){
  if(!id) return;
  var h = "#/version?id=" + encodeURIComponent(id);
  if(reqId) h += "&reqId=" + encodeURIComponent(reqId);
  if(tab) h += "&tab=" + encodeURIComponent(tab);
  if(planId) h += "&plan=" + encodeURIComponent(planId);
  goHash(h);
  showView("version");
}

function cancel(){
  if(!W || W.saving) return;
  if(!W.dirty){ leaveWizard(); return; }
  UI.showConfirm({
    title:"放弃未保存的计划？",
    msg:"当前填写和勾选尚未保存，离开后这些内容会丢失。也可以先存为草稿。",
    okText:"放弃并离开", cancelText:"继续填写"
  }).then(function(ok){ if(ok && W) leaveWizard(); });
}
function leaveWizard(){
  if(W.from === "set-versions"){
    goHash("#/set-versions");
    showView("set-versions");
    return;
  }
  if(W.from === "plans" || (!W.anchor && W.from !== "phase")){
    goHash("#/release");
    showView("release");
    return;
  }
  if(W.from === "phase"){
    goPhaseAll();
    return;
  }
  goVersion(W.anchor, W.reqId, "releases");
}

function toggleId(id, on){
  W.dirty = true;
  if(on && W.ids.indexOf(id) === -1) W.ids.push(id);
  if(!on) W.ids = W.ids.filter(function(x){ return x !== id; });
  W.demandSel = {}; W.taskSel = {}; W.autoSelDone = false; W.fallbackGroups = []; W.fallbackIndex = {};
  W.checksKey = ""; W.checks = null;
  render();
  if(W.ids.length) loadContent();
  else W.demands = W.tasks = null;
}

function openDemand(id){
  loadView("demands").then(function(m){ m.openDemandDetailById(id); })
    .catch(function(ex){ toast(ex.message || "打开需求详情失败", "bad"); });
}

/* 未挂版本但有排期权限的需求：可直接排进覆盖版本；排期后重新加载候选并保留勾选。 */
function planVersionCandidates(d){
  return selectedRows().filter(function(r){ return r.reqId === d.reqId; });
}
function scheduleDemandVersion(d, row){
  if(!W || W.scheduling || !d || !row) return;
  W.scheduling = d.id;
  render();
  API.post("/api/demands/" + encodeURIComponent(d.id) + "/plan", {
    versionId: row.versionId,
    plannedStart: null,
    plannedEnd: null,
    priority: d.priority || "P2",
    revision: d.revision,
    note: null
  }).then(function(){
    if(!W) return;
    W.scheduling = "";
    /* 排期成功后需求会出现在版本需求表里：保留勾选，继续携带其工作项 */
    W.demandSel[d.id] = true;
    toast("已将「" + demandLabel(d) + "」排入「" + row.versionName + "」", "fs");
    loadContent();
  }).catch(function(ex){
    if(!W) return;
    W.scheduling = "";
    toast(ex.message || "排入版本失败", "bad");
    if(ex.code === 409) loadContent(); else render();
  });
}
function pickScheduleVersion(anchor, cands, onPick){
  var el = document.createElement("div");
  el.className = "menu";
  el.innerHTML = '<div class="menu-title">排入哪个版本</div>'
    + cands.map(function(r){
      return '<button class="menu-item" type="button" data-pw-pick-version="' + esc(r.versionId) + '">'
        + esc(r.versionName) + '<span class="pw-muted"> · ' + esc(dayText(r.targetDate)) + '</span></button>';
    }).join("");
  UI.openPop(el, anchor, { align:"left", width:Math.min(280, window.innerWidth - 16), onClose:function(){ el.remove(); } });
  el.addEventListener("click", function(e){
    var b = e.target.closest("[data-pw-pick-version]");
    if(!b) return;
    var id = b.getAttribute("data-pw-pick-version");
    UI.closeAllPops();
    var hit = cands.filter(function(r){ return r.versionId === id; })[0];
    if(hit) onPick(hit);
  });
}
function scheduleDemandIntoPlan(btn){
  var id = btn.getAttribute("data-pw-schedule");
  var d = (W.demands || []).filter(function(x){ return x.id === id; })[0];
  if(!d || !d._unscheduled || d.canSchedule !== true || W.scheduling) return;
  var cands = planVersionCandidates(d);
  if(!cands.length){ toast("覆盖版本里没有该需求所属项目的版本", "warn"); return; }
  if(cands.length === 1){ scheduleDemandVersion(d, cands[0]); return; }
  pickScheduleVersion(btn, cands, function(row){ scheduleDemandVersion(d, row); });
}

function bind(){
  if(!host || host.__pwWired) return;
  host.__pwWired = true;
  host.addEventListener("click", function(e){
    if(!W || !e.target.closest) return;
    /* 需求行整行可点开详情，行内按钮必须先于行点击处理，否则会被提前 return 吃掉 */
    var sch = e.target.closest("[data-pw-schedule]");
    if(sch){ scheduleDemandIntoPlan(sch); return; }
    var row = e.target.closest("[data-pw-demand-open]");
    if(row){
      if(e.target.closest("input,button,a,td.pw-col-ck")) return;
      openDemand(row.getAttribute("data-pw-demand-open"));
      return;
    }
    var t = e.target.closest("button,[data-pw-goto]");
    if(!t) return;
    if(t.hasAttribute("data-pw-newversion")){
      /* 带上已知项目，进入 phase 即开「新建版本」；没有项目时那边会提示先选项目 */
      if(W.reqId) rt.phaseReqId = W.reqId;
      goHash("#/phase?new=1");
      showView("phase");
      return;
    }
    if(t.hasAttribute("data-pw-demands-go")){
      var dvid = t.getAttribute("data-pw-demands-go");
      var drow = selectedRows().filter(function(r){ return r.versionId === dvid; })[0];
      goVersion(dvid, drow ? drow.reqId : W.reqId, "demands");
      return;
    }
    if(t.hasAttribute("data-pw-owner-btn")){ openWizardOwnerPicker(t); return; }
    if(t.hasAttribute("data-pw-gap")){ focusGap(t.getAttribute("data-pw-gap")); return; }
    if(t.hasAttribute("data-pw-step")){ gotoStep(Number(t.getAttribute("data-pw-step"))); return; }
    if(t.hasAttribute("data-pw-env")){
      var env = t.getAttribute("data-pw-env");
      if(W.env !== env){ W.env = env; W.dirty = true; render(); }
      return;
    }
    if(t.hasAttribute("data-pw-coverage")){
      var coverage = t.getAttribute("data-pw-coverage");
      if(W.coverage !== coverage){ W.coverage = coverage; W.dirty = true; render(); }
      return;
    }
    if(t.hasAttribute("data-pw-remove")){ toggleId(t.getAttribute("data-pw-remove"), false); return; }
    if(t.hasAttribute("data-pw-showoff")){ W.showOff = !W.showOff; render(); return; }
    if(t.hasAttribute("data-pw-prev")){ if(W.step > 1){ W.step--; render(); } return; }
    if(t.hasAttribute("data-pw-next")){ next(); return; }
    if(t.hasAttribute("data-pw-draft")){ draft(); return; }
    if(t.hasAttribute("data-pw-criteria")){
      toast("检查口径：工作项完成 / 需求用例覆盖 / 窗口冲突 / 制品存在；警告不阻塞，未通过需处理或写例外说明", "info");
      return;
    }
    if(t.hasAttribute("data-pw-goto")){
      var vid = t.getAttribute("data-pw-goto");
      var row = versionsById()[vid];
      goVersion(vid, row ? row.reqId : W.reqId, "home");
      return;
    }
    if(t.hasAttribute("data-pw-retry-versions")){ loadVersions(); return; }
    if(t.hasAttribute("data-pw-retry-content")){ loadContent(); return; }
  });
  host.addEventListener("change", function(e){
    if(!W || !e.target) return;
    if(e.target.matches("[data-pw-selectall],[data-pw-task],[data-pw-fb-all],[data-pw-version],[data-pw-demand],[data-pw-field='owner']")) W.dirty = true;
    if(e.target.hasAttribute && e.target.hasAttribute("data-pw-selectall")){
      var on = e.target.checked;
      (W.demands || []).forEach(function(d){ W.demandSel[d.id] = on; });
      render();
      refocus("[data-pw-selectall]");
      return;
    }
    if(e.target.hasAttribute && e.target.hasAttribute("data-pw-task")){
      var tid = e.target.getAttribute("data-pw-task");
      W.taskSel[tid] = e.target.checked;
      render();
      refocus('[data-pw-task="' + tid + '"]');
      return;
    }
    if(e.target.hasAttribute && e.target.hasAttribute("data-pw-fb-all")){
      var fOn = e.target.checked, fk = e.target.getAttribute("data-pw-fb-all");
      (W.fallbackGroups || []).forEach(function(g){
        if(g.key === fk) g.items.forEach(function(it){ W.taskSel[it.task.id] = fOn; });
      });
      render();
      refocus('[data-pw-fb-all="' + fk + '"]');
      return;
    }
    var v = e.target.getAttribute && e.target.getAttribute("data-pw-version");
    if(v){ toggleId(v, e.target.checked); return; }
    var d = e.target.getAttribute && e.target.getAttribute("data-pw-demand");
    if(d){
      W.demandSel[d] = e.target.checked;
      render();
      refocus('[data-pw-demand="' + d + '"]');
      return;
    }
    var owner = e.target.getAttribute && e.target.getAttribute("data-pw-field");
    if(owner === "owner"){ W.owner = e.target.value || ""; render(); return; }
  });
  host.addEventListener("input", function(e){
    if(!W || !e.target) return;
    var f = e.target.getAttribute && e.target.getAttribute("data-pw-field");
    if(!f || f === "owner") return;
    W[f] = e.target.value;
    W.dirty = true;
  });
  host.addEventListener("keydown", function(e){
    if(!W || (e.key !== "Enter" && e.key !== " ")) return;
    var row = e.target.closest && e.target.closest("[data-pw-demand-open]");
    if(row && row === e.target){
      e.preventDefault();
      openDemand(row.getAttribute("data-pw-demand-open"));
    }
  });
}

document.addEventListener("click", function(e){
  if(document.body.dataset.view !== "plan-wizard") return;
  if(e.target.closest && e.target.closest("[data-pw-cancel]")) cancel();
});

/* ---------- 视图入口 ---------- */

export function enterPlanWizardView(){
  host = document.getElementById("planWizardBody");
  if(!host) return;
  var route = parseWizardRoute() || { from:"plans", anchor:"", reqId:"", ids:[] };
  /* 同一次进入保留已输入内容：只有入口参数变化时才重置 */
  var key = [route.from, route.anchor, route.reqId, route.ids.join(",")].join("|");
  if(!W || W.entryKey !== key){
    W = blankWizard();
    W.entryKey = key;
    W.from = route.from;
    W.anchor = route.anchor;
    W.reqId = route.reqId;
    W.ids = route.ids.slice();
  }
  bind();
  render();
  loadVersions();
  if(W.members === null) loadMembers();
}

export function refreshFromHash(){
  if(document.body.dataset.view !== "plan-wizard") return;
  W = null;
  enterPlanWizardView();
}
