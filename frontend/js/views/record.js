/* views/record · 记录发布页（#/record?versionId=&reqId=&planId=&from=）
   原型第 8 屏：①关联哪个计划 ②结果是什么 ③和计划一致吗。
   保存仍走 phase.js 同一条正式链路：先 /release-preview 拿 scopeToken，再 /release 带幂等键确认；
   这里只把表单收成三段引导，计划范围、覆盖与环境从所选计划带入，避免两套校验。 */

import { API } from "../core/api.js";
import { showView } from "../core/router.js";
import { rt } from "../core/state.js";
import { UI, esc, toast } from "../core/ui.js";
import {
  fmtReleaseTime, planStatusName, releaseEnvironmentName,
  releasePlanNoText, releaseNoText, taskVersionIds, versionStatusTagHTML
} from "../lib/format.js";
import { loadProjectMembers } from "../lib/member-labels.js";
import { memberToOption, openPeoplePicker, peopleFieldHTML } from "../lib/people-picker.js";
import { openAssistantLazy, readAiPref } from "../core/ai-entry.js";
import { openReleaseFix } from "../core/release-ai-fix.js";

var host = null, seq = 0;
var ver = null, reqId = "", versionId = "";
var plans = [], records = [], tasks = [], members = [];
var from = "";
var busy = false, errorMsg = "", errorInfo = null;
var form = blankForm();

function blankForm(){
  return {
    planId:"", environment:"production", result:"success", occurredAt:"", executorUserId:"",
    artifactRef:"", artifactDigest:"", failureReason:"", deviationReason:"", relatedReleaseId:""
  };
}
function pad(n){ return (n < 10 ? "0" : "") + n; }
function localMinute(d){
  d = d || new Date();
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate())
    + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
}
function fmtInput(iso){
  if(!iso) return "";
  var d = new Date(iso);
  return isNaN(d.getTime()) ? "" : localMinute(d);
}
function parseRoute(){
  var raw = String(window.location.hash || "").replace(/^#\/?/, "");
  var qi = raw.indexOf("?");
  if((qi >= 0 ? raw.substring(0, qi) : raw) !== "record") return null;
  var p = new URLSearchParams(qi >= 0 ? raw.substring(qi + 1) : "");
  return {
    versionId: p.get("versionId") || p.get("id") || "",
    reqId: p.get("reqId") || "",
    planId: p.get("planId") || "",
    from: p.get("from") || ""
  };
}
export function openRecordPage(opts){
  opts = opts || {};
  if(!opts.versionId){ toast("请先从版本总览选择要记录的版本", "warn"); return; }
  var h = "#/record?versionId=" + encodeURIComponent(opts.versionId);
  if(opts.reqId) h += "&reqId=" + encodeURIComponent(opts.reqId);
  if(opts.planId) h += "&planId=" + encodeURIComponent(opts.planId);
  if(opts.from) h += "&from=" + encodeURIComponent(opts.from);
  try{ history.pushState(null, "", h); }
  catch(e){ window.location.hash = h; }
  showView("record");
}
function versionHash(){
  return "#/version?id=" + encodeURIComponent(versionId) + (reqId ? "&reqId=" + encodeURIComponent(reqId) : "") + "&tab=releases";
}
function leave(){
  if(from === "worklist"){
    try{ history.pushState(null, "", "#/record"); }
    catch(e){ window.location.hash = "#/record"; }
    showView("record");
    return;
  }
  if(from === "plans"){
    try{ history.pushState(null, "", "#/release"); }
    catch(e){ window.location.hash = "#/release"; }
    showView("release");
    return;
  }
  try{ history.pushState(null, "", versionHash()); }
  catch(e){ window.location.hash = versionHash(); }
  showView("version");
}
/* 计划未就绪时直接带到该计划的计划步：缺口会就地高亮，改完保存即可回来记录 */
function openPlanFix(){
  var plan = selectedPlan();
  import("./release.js").then(function(m){
    m.openReleasePage({ id: versionId, reqId: reqId, planId: plan ? plan.id : "", tab: "plan" });
  }).catch(function(ex){ toast(ex && ex.message || "打不开发布计划", "bad"); });
}
/* 需要回滚 / 重部署 / 偏差说明或完整字段时转到发布工作台的「实际发布」步：同一份正式链路，不是第二套 */
function openWorkbenchActual(){
  import("./release.js").then(function(m){
    m.openReleasePage({ id: versionId, reqId: reqId, tab: "actual" });
  }).catch(function(ex){ toast(ex && ex.message || "打不开发布工作台", "bad"); });
}
function openVersionTab(tab){
  var h = "#/version?id=" + encodeURIComponent(versionId) + (reqId ? "&reqId=" + encodeURIComponent(reqId) : "") + "&tab=" + tab;
  try{ history.pushState(null, "", h); }
  catch(e){ window.location.hash = h; }
  showView("version");
}
/* 换产物只能另起版本：落到当前项目的版本列表并预开新建弹窗 */
function openNewVersion(){
  if(reqId) rt.phaseReqId = reqId;
  try{ history.pushState(null, "", "#/phase?new=1"); }
  catch(e){ window.location.hash = "#/phase?new=1"; }
  showView("phase");
}
function planDisplayName(p){
  var custom = String(p.name || "").trim();
  if(custom) return custom;
  return (ver && ver.name ? ver.name : "版本") + " " + releaseEnvironmentName(p.environment || "production") + "发布";
}
function planLabel(p){
  var no = releasePlanNoText(p.planNo);
  return (no ? no + " · " : "") + planDisplayName(p) + "（" + planStatusName(p.status) + " · " + releaseEnvironmentName(p.environment) + "）";
}
function memberName(uid){
  var hit = members.filter(function(m){ return m.id === uid; })[0];
  return (hit && hit.name) || "";
}
function selectedPlan(){
  return plans.filter(function(p){ return p.id === form.planId; })[0] || null;
}
function scopeTaskIds(){
  if(!ver) return [];
  return tasks.filter(function(t){ return taskVersionIds(t).indexOf(ver.id) !== -1; }).map(function(t){ return t.id; });
}
/* 实际登记范围：计划内属于当前版本的工作项；计划没圈定或没有交集时退回版本全部工作项 */
function actualIds(){
  var plan = selectedPlan(), scope = scopeTaskIds();
  if(!plan) return scope;
  var ids = (plan.plannedTaskIds || []).filter(function(id){ return scope.indexOf(id) !== -1; });
  return ids.length ? ids : scope;
}
/* 集级版本：本次实际发布项目按实际任务所属项目派生，避免把未带走任务的项目标成已发布 */
function actualProjectIds(){
  var ids = actualIds(), out = [];
  tasks.forEach(function(t){
    if(ids.indexOf(t.id) !== -1 && t.reqId && out.indexOf(t.reqId) === -1) out.push(t.reqId);
  });
  return out;
}
/* 覆盖项目事实：零工作项项目只登记范围，不参与收口与偏差判断 */
function coverageRows(){ return (ver && ver.coverageProjects) || []; }
function deliverableCoverage(){ return coverageRows().filter(function(p){ return (Number(p.taskCount) || 0) > 0; }); }
function coverageProjectName(p){ return p.projectName || p.projectId || ""; }
function coverageGapText(projects){
  return projects.map(function(p){
    var name = coverageProjectName(p), tasks = Number(p.taskCount) || 0, done = Number(p.doneCount) || 0;
    var blocked = Number(p.blockedCount) || 0;
    var gap = actualProjectIds().indexOf(p.projectId) === -1 ? "本次未包含"
      : blocked > 0 ? "仍有 " + blocked + " 个被阻塞"
      : done < tasks ? "仍有 " + (tasks - done) + " 项未完成" : "";
    return gap ? "「" + name + "」" + gap : "";
  }).filter(Boolean);
}
function rollbackCandidates(){
  var ids = actualIds();
  return records.filter(function(r){
    if(r.result !== "success" || r.operation === "rollback") return false;
    if(r.environment !== form.environment) return false;
    var tids = (r.items || []).map(function(i){ return i.taskId; });
    return ids.every(function(id){ return tids.indexOf(id) !== -1; });
  });
}
/* 重部署只要求同版本同环境同制品，不要求本次任务是被引用事件的子集，因此比回滚候选更宽 */
function redeployCandidates(){
  return records.filter(function(r){
    return r.result === "success" && r.operation !== "rollback" && r.environment === form.environment;
  });
}
function relatedCandidates(){
  return form.result === "redeploy" ? redeployCandidates() : rollbackCandidates();
}
/* 与后端 409 同口径：该版本已有的生产成功事件（按发生时间倒序，取最近一条） */
function priorProdEvent(){
  return records.filter(function(r){
    return r.result === "success" && r.environment === "production" && r.operation !== "rollback";
  })[0] || null;
}
/* 已有生产成功事件：制品默认带入，但不再锁定，更换制品只做异常提示 */
function hasPriorProduction(){
  return form.environment === "production" && form.result !== "rollback" && !!priorProdEvent();
}
function relatedRecord(){
  return records.filter(function(r){ return r.id === form.relatedReleaseId; })[0] || null;
}
/* 回滚 / 重部署的制品必须等于被引用事件，这里直接沿用，省得手抄 64 位 SHA */
function adoptArtifact(ref){
  if(!ref) return;
  form.artifactRef = ref.artifactRef || form.artifactRef;
  form.artifactDigest = ref.artifactDigest || "";
}
function requestTargets(){
  var plan = selectedPlan();
  if(plan && (plan.targetKeys || []).length) return plan.targetKeys.slice();
  /* 计划外：重部署 / 回滚沿用被引用事件的目标；普通部署可留空，交给后端记为未填目标 */
  var ref = form.result === "redeploy" || form.result === "rollback" ? relatedRecord() : null;
  return ref && (ref.targetKeys || []).length ? ref.targetKeys.slice() : [];
}
/* 同一计划、同一产物、同一目标的重复「部署」不是新事实，与后端 409 同口径先在页面上拦下；
   重部署本身就是「再发一次」，不受重复拦截 */
function priorDuplicate(){
  if(form.result === "redeploy" || !hasPriorProduction()) return null;
  var plan = selectedPlan(), p = priorProdEvent();
  if(!p || String(p.planId || "") !== (plan ? plan.id : "")) return null;
  /* 制品不同就是新事实，与后端同口径：只拦同一制品、同一计划、同一目标的重复部署 */
  if(String(form.artifactRef || "") !== String(p.artifactRef || "") || String(form.artifactDigest || "") !== String(p.artifactDigest || "")) return null;
  var prev = p.targetKeys || [], targets = requestTargets();
  if(prev.length !== targets.length || prev.some(function(k){ return targets.indexOf(k) === -1; })) return null;
  return p;
}
function preferredPlanId(routePlanId){
  var usable = plans.filter(function(p){ return p.status !== "completed" && p.status !== "canceled"; });
  if(routePlanId && usable.some(function(p){ return p.id === routePlanId; })) return routePlanId;
  var ready = usable.filter(function(p){ return p.status === "ready" && (p.environment || "production") === form.environment; });
  return ready.length ? ready[0].id : "";
}
function syncRelated(auto){
  var list = relatedCandidates();
  if(auto || !list.some(function(r){ return r.id === form.relatedReleaseId; })){
    form.relatedReleaseId = list.length ? list[0].id : "";
  }
  if(form.result === "rollback" || form.result === "redeploy") adoptArtifact(relatedRecord());
}

/* ==================== 数据 ==================== */

function load(route){
  versionId = route.versionId;
  reqId = route.reqId;
  from = route.from;
  errorMsg = ""; errorInfo = null;
  var current = ++seq;
  host.innerHTML = '<div class="record-page">' + UI.skeletonRows(4) + '</div>';
  /* 按版本 ID 直达（覆盖项目成员也能读），再由覆盖项目取候选工作项与执行人名册 */
  var base = "/api/versions/" + encodeURIComponent(versionId);
  API.get(base).then(function(v){
    if(current !== seq) return null;
    if(!v){ renderFatal("找不到这个版本，它可能已被删除，或你已没有该项目的访问权限。"); return null; }
    ver = v;
    if(!reqId) reqId = v.reqId || "";
    var coverage = coverageProjectIds(ver);
    return Promise.all([
      API.getAllPages(base + "/release-plans").catch(function(){ return []; }),
      API.getAllPages(base + "/release-records").catch(function(){ return []; }),
      API.getAllPages("/api/versions/task-options", { reqId: reqId, projectIds: coverage }).catch(function(){ return []; }),
      loadMembers(coverage)
    ]);
  }).then(function(rs){
    if(!rs || current !== seq) return;
    plans = rs[0] || [];
    records = rs[1] || [];
    tasks = rs[2] || [];
    members = rs[3] || [];
    form = blankForm();
    form.planId = preferredPlanId(route.planId);
    var plan = selectedPlan();
    form.environment = (plan && plan.environment) || "production";
    form.occurredAt = localMinute();
    form.executorUserId = executorDefault(plan);
    var prior = priorProdEvent();
    if(prior && form.environment === "production"){ form.artifactRef = prior.artifactRef || form.artifactRef; form.artifactDigest = prior.artifactDigest || ""; }
    syncRelated(true);
    render();
  }).catch(function(ex){
    if(current !== seq) return;
    renderFatal(ex.message || "加载失败，请稍后重试");
  });
}
/* 覆盖项目；缺省只含所属项目，与后端口径一致 */
function coverageProjectIds(v){
  var ids = ((v && v.coverageProjects) || []).map(function(p){ return p.projectId; }).filter(Boolean);
  if(!ids.length && v && v.reqId) ids = [v.reqId];
  return ids;
}
/* 执行人候选按覆盖项目合并名册：集级版本的执行人可能来自任一覆盖项目 */
function loadMembers(projectIds){
  var wsId = rt.currentWs && rt.currentWs.id;
  var ids = (projectIds || []).slice();
  if(!wsId || !ids.length) return Promise.resolve([]);
  return Promise.all(ids.map(function(pid){
    return loadProjectMembers(wsId, pid).catch(function(){ return null; });
  })).then(function(parts){
    var byId = {};
    (parts || []).forEach(function(data){
      ((data && data.members) || []).forEach(function(m){
        var entry = memberEntry(m);
        if(entry.id && !byId[entry.id]) byId[entry.id] = entry;
      });
    });
    return Object.keys(byId).map(function(id){ return byId[id]; });
  });
}
function memberEntry(m){
  var o = memberToOption(m);
  return { id:o.id, name:o.name, company:o.company, dept:o.dept, role:o.role, secondary:o.secondary };
}

/* ==================== 渲染 ==================== */

function renderFatal(msg){
  host.innerHTML = '<div class="record-page"><div class="panel"><div class="panel-head"><h3>记录发布</h3></div>'
    + '<div class="stack"><p class="hint">' + esc(msg) + '</p>'
    + '<div class="rel-empty-acts"><button class="btn sm" type="button" data-rec-back>返回版本</button>'
    + '<button class="btn sm" type="button" data-rec-retry>重试</button></div></div></div></div>';
}
function versionEnded(){ return !!ver && /closed|canceled/i.test(String(ver.status || "")); }
function canPublish(){ return !!ver && ver.canPublish === true && !versionEnded(); }
function saveButtonText(){ return versionEnded() ? "版本不可补记" : canPublish() ? "保存发布记录" : "无记录发布权限"; }
function planOptionsHTML(){
  var usable = plans.filter(function(p){ return p.status !== "completed" && p.status !== "canceled"; });
  return '<option value="">无计划 —— 计划外 / 紧急发布</option>'
    + usable.map(function(p){
      return '<option value="' + esc(p.id) + '"' + (form.planId === p.id ? " selected" : "") + '>' + esc(planLabel(p)) + '</option>';
    }).join("");
}
function envCardsHTML(){
  return [["test", "测试"], ["staging", "预发布"], ["production", "生产"]].map(function(e){
    return '<button type="button" class="rc' + (form.environment === e[0] ? " on" : "") + '" data-rec-env-val="' + e[0] + '" aria-pressed="' + (form.environment === e[0] ? "true" : "false") + '">' + e[1] + '</button>';
  }).join("");
}
function resultCardsHTML(){
  return [["success", "成功"], ["failed", "失败"], ["rollback", "回滚"], ["redeploy", "重部署"]].map(function(r){
    return '<button type="button" class="rc' + (form.result === r[0] ? " on" : "") + '" data-rec-result-val="' + r[0] + '" aria-pressed="' + (form.result === r[0] ? "true" : "false") + '">' + r[1] + '</button>';
  }).join("");
}
/* 默认执行人：计划执行人 → 当前用户 → 花名册第一位，且只在本项目候选内取 */
function executorDefault(plan){
  var owner = plan && plan.ownerUserId;
  if(owner && members.some(function(m){ return m.id === owner; })) return owner;
  var me = rt.currentUser && rt.currentUser.id;
  if(me) return me;
  return (members[0] && members[0].id) || "";
}
function executorList(){
  var list = members.slice();
  var me = rt.currentUser;
  if(me && me.id && !list.some(function(m){ return m.id === me.id; })){
    var mine = (rt.wsMembersCache || []).filter(function(m){ return m && m.userId === me.id; })[0];
    list.unshift(mine ? memberToOption(mine) : { id:me.id, name:me.displayName || me.username || me.id, company:"", dept:"", role:"", secondary:[] });
  }
  return list;
}
function executorOption(){
  var hit = executorList().filter(function(m){ return m.id === form.executorUserId; })[0];
  return hit || (form.executorUserId ? { id:form.executorUserId, name:form.executorUserId, subText:"原执行人 · 已不在候选范围" } : null);
}
function openExecutorPicker(anchor){
  if(!anchor) return;
  var cur = executorOption();
  var found = cur && !cur.subText ? cur : null;
  openPeoplePicker({
    anchor:anchor, title:"实际执行人", options:executorList(),
    currentId:found ? found.id : "", currentName:cur ? cur.name : "",
    unavailable:(form.executorUserId && !found) ? { id:form.executorUserId, name:cur ? cur.name : form.executorUserId } : null,
    allowClear:false,
    rec:{ params:{ role:"executor", title:(ver && ver.name) || "", projectId:reqId || "" } },
    emptyText:"覆盖项目的花名册里暂无可执行成员",
    foot:"<b>岗位</b> = 空间默认岗位；执行人必须是当前空间成员，保存时服务端会再校验。",
    onPick:function(o){
      if(!o) return;
      form.executorUserId = o.id;
      anchor.innerHTML = peopleFieldHTML(o, "请选择执行人");
      anchor.classList.remove("is-empty");
      clearError();
    }
  });
}
function relatedOptionsHTML(){
  var list = relatedCandidates();
  if(!list.length) return '<option value="">当前环境没有可引用的成功发布</option>';
  return '<option value="">请选择（' + (form.result === "redeploy" ? "重部署" : "回滚") + '必填）</option>' + list.map(function(r){
    return '<option value="' + esc(r.id) + '"' + (form.relatedReleaseId === r.id ? " selected" : "") + '>'
      + esc((releaseNoText(r.releaseNo) || "#" + r.id) + " · " + releaseEnvironmentName(r.environment) + "成功 · " + fmtReleaseTime(r.occurredAt).slice(5, 16)) + '</option>';
  }).join("");
}
function compareState(){
  var plan = selectedPlan(), out = { rows:[], deviations:[] };
  if(!plan){
    out.rows.push({ tone:"warn", t:"未关联计划", d:"将记为「计划外发布」，不触发计划收口；保存前必须写明偏差理由。" });
    out.deviations.push("未关联发布计划");
    return out;
  }
  var envSame = (plan.environment || "production") === form.environment;
  out.rows.push({ tone:envSame ? "ok" : "warn", t:"环境比对", d:"计划 " + releaseEnvironmentName(plan.environment) + " → 实际 " + releaseEnvironmentName(form.environment) });
  if(!envSame) out.deviations.push("环境与计划不一致");
  var ready = plan.status === "ready";
  out.rows.push({ tone:ready ? "ok" : "warn", t:"计划状态", d:ready ? "计划已就绪，内容与环境已锁定" : "计划状态是「" + planStatusName(plan.status) + "」，不是「就绪」", act:ready ? "" : "planReady" });
  if(!ready) out.deviations.push("计划未就绪");
  var at = form.occurredAt ? new Date(form.occurredAt) : null, planned = plan.plannedAt ? new Date(plan.plannedAt) : null;
  if(at && planned && !isNaN(at.getTime()) && !isNaN(planned.getTime())){
    var m = Math.round((at.getTime() - planned.getTime()) / 60000);
    out.rows.push({ tone:"ok", t:"窗口比对", d:"计划 " + fmtReleaseTime(plan.plannedAt).slice(5, 16) + " → 实际 " + fmtReleaseTime(form.occurredAt).slice(5, 16)
      + (m === 0 ? "（一致）" : "（" + (m > 0 ? "晚" : "早") + " " + fmtGap(m) + "）") });
  }else{
    out.rows.push({ tone:"ok", t:"窗口比对", d:"计划未定窗口，按实际时间记录" });
  }
  var planIds = plan.plannedTaskIds || [], scope = scopeTaskIds();
  var plannedInScope = planIds.filter(function(id){ return scope.indexOf(id) !== -1; });
  var planOutside = planIds.filter(function(id){ return scope.indexOf(id) === -1; });
  var notPlanned = scope.filter(function(id){ return planIds.indexOf(id) === -1; });
  var scopeText = "计划 " + plannedInScope.length + " 项在本版本范围，本次按计划登记 " + plannedInScope.length + " 项";
  if(notPlanned.length) scopeText += "；版本内另有 " + notPlanned.length + " 项不在计划";
  if(planOutside.length) scopeText += "；计划中 " + planOutside.length + " 项已不在本版本范围";
  out.rows.push({ tone:"ok", t:"范围比对", d:scopeText });
  var deliverable = deliverableCoverage();
  if(deliverable.length > 1 || (coverageRows().length > deliverable.length && deliverable.length)){
    var gaps = coverageGapText(deliverable);
    var idle = coverageRows().length - deliverable.length;
    if(!gaps.length){
      out.rows.push({ tone:"ok", t:"覆盖比对", d:"本次覆盖全部 " + deliverable.length + " 个需交付项目"
        + (idle ? "（另有 " + idle + " 个项目未挂工作项，不参与收口）" : "") });
    }else{
      out.rows.push({ tone:"warn", t:"覆盖比对", d:"未覆盖 " + gaps.join("；") + "；本次属部分发布，需填写偏差理由" });
      out.deviations.push("部分发布：" + gaps.join("；"));
    }
  }
  return out;
}
function fmtGap(m){
  var abs = Math.abs(m);
  if(abs < 60) return abs + " 分钟";
  if(abs < 1440){
    var h = Math.floor(abs / 60), mi = abs % 60;
    return h + " 小时" + (mi ? " " + mi + " 分钟" : "");
  }
  var d = Math.floor(abs / 1440), hr = Math.round((abs % 1440) / 60);
  return d + " 天" + (hr ? " " + hr + " 小时" : "");
}
function compareHTML(){
  return compareState().rows.map(function(r){
    return '<div class="record-chk is-' + r.tone + '"><span class="record-chk-i">' + (r.tone === "ok" ? "✓" : "!") + '</span>'
      + '<span class="record-chk-tx"><b>' + esc(r.t) + '</b><span>' + esc(r.d) + '</span></span>'
      + (r.act === "planReady" ? '<button class="btn sm" type="button" data-rec-plan-ready>去设为就绪</button>' : "")
      + '<span class="tag ' + (r.tone === "ok" ? "tag-success" : "tag-warning") + '">' + (r.tone === "ok" ? "通过" : "有偏差") + '</span></div>';
  }).join("");
}
/* 偏差理由起草：把比对结果作为事实交给助手生成可粘贴的说明；
   草稿只出现在对话里，不回填、不保存，粘贴前由用户核对 */
function draftDeviation(){
  readInputs();
  var plan = selectedPlan();
  var st = compareState();
  var labels = { success:"成功", failed:"失败", rollback:"回滚", redeploy:"重部署" };
  var parts = [];
  parts.push("请起草一段可直接粘贴到「偏差理由」里的发布说明，2–3 句、只陈述事实，不要执行任何操作。");
  if(ver) parts.push("版本：" + ver.name);
  parts.push(plan
    ? "发布计划：" + planDisplayName(plan) + "（状态 " + planStatusName(plan.status) + "，计划环境 " + releaseEnvironmentName(plan.environment) + "）"
    : "本次为计划外发布，未关联发布计划。");
  parts.push("实际记录：环境 " + releaseEnvironmentName(form.environment) + "，结果 " + (labels[form.result] || form.result)
    + (form.occurredAt ? "，时间 " + form.occurredAt.replace("T", " ") : ""));
  parts.push("偏差项：" + (st.deviations.length ? st.deviations.join("、") : "无"));
  if(!readAiPref()){ toast("问沙漏已在个人设置中关闭", "warn"); return; }
  openAssistantLazy(parts.join("\n"), { replace:true })
    .catch(function(ex){ toast(ex && ex.message || "打开 AI 助手失败", "bad"); });
}
function affectsRows(){
  var plan = selectedPlan();
  var versions = plan ? (plan.versions || []).map(function(v){ return v.versionName; }).filter(Boolean) : [];
  var count = plan ? (Number(plan.versionCount) || versions.length || 1) : 1;
  var released = plan ? Number(plan.releasedVersionCount) || 0 : 0;
  var isProd = form.environment === "production";
  var list = [];
  list.push(["计划", plan ? planDisplayName(plan) : "计划外发布"]);
  list.push(["覆盖版本", plan && count > 1 ? count + " 个版本（" + (versions.slice(0, 2).join(" / ") || "跨项目") + (versions.length > 2 ? " 等" : "") + "）" : "单版本 · " + (ver ? ver.name : "")]);
  list.push(["登记范围", actualIds().length + " 项工作项"]);
  var covAll = coverageRows(), deliverable = deliverableCoverage();
  if(covAll.length > 1){
    var projectIds = actualProjectIds();
    var names = deliverable.filter(function(p){ return projectIds.indexOf(p.projectId) !== -1; })
      .map(function(p){ return coverageProjectName(p); });
    var idle = covAll.length - deliverable.length;
    list.push(["实际发布项目", (names.length ? names.join(" / ") + "（" + names.length + "/" + deliverable.length + "）" : "按实际任务派生")
      + (idle ? "；另有 " + idle + " 个未挂工作项，不计入收口" : "")]);
  }
  list.push(["结果口径", !isProd
    ? "只留" + releaseEnvironmentName(form.environment) + "环境事实，不计入生产发布"
    : form.result === "failed" ? "只留失败事实，不计入已上线"
      : form.result === "rollback" ? "撤销引用记录里对应工作项的已发布；版本不再全量交付时退回进行中，相关已完成计划同步重开"
        : form.result === "redeploy" ? "重部署：沿用已登记制品再次部署，不新增已发布工作项"
          : !actualIds().length ? "尚无可登记工作项，补齐版本范围后才能保存"
            : "计入「已发布」：本版本新增一次生产成功记录"]);
  list.push(["计划收口", form.result === "rollback" ? "回滚成功后，版本不再全量交付时退回进行中，已完成计划同步重开"
    : !plan ? "计划外记录不触发计划收口"
    : count > 1 ? "覆盖 " + count + " 个版本；每个版本的全部需交付项目都有生产成功记录后才自动完成（已发 " + released + "/" + count + "）"
      : "本版本全部需交付项目（有工作项的覆盖项目）都有生产成功记录后，计划自动收口为「已完成」"]);
  return list;
}
function affectsHTML(){
  return affectsRows().map(function(row){
    return '<div class="record-affect"><span>' + esc(row[0]) + '</span><b>' + esc(row[1]) + '</b></div>';
  }).join("");
}
/* 已有成功生产事件时把事实摆出来：制品预填并锁定，换产物与重新部署各有出口 */
function priorHTML(){
  var p = priorProdEvent();
  if(!p) return "";
  var no = releaseNoText(p.releaseNo) || ("#" + p.id);
  var sha = p.artifactDigest ? " · SHA256 " + p.artifactDigest.slice(0, 12) + "…" : "";
  return iconText("info")
    + '<div class="record-prior-tx"><b>已有生产成功记录 ' + esc(no) + ' · 制品 ' + esc(p.artifactRef || "未记录") + '</b>'
    + '<span>' + esc(fmtReleaseTime(p.occurredAt).slice(5, 16) + sha)
    + '。本次可沿用该产物，也可填写不同制品（属异常，会提示确认）；再发一次建议选「重部署」并关联这条记录，换制品建议新建后续版本。</span></div>'
    + '<button class="btn sm primary" type="button" data-rec-set-redeploy>按「重部署」记录本次发布</button>'
    + '<button class="btn sm" type="button" data-rec-newversion>新建后续版本</button>';
}
function render(){
  var lock = canPublish() ? ""
    : '<div class="record-lock">' + iconText("alert") + (versionEnded()
      ? '版本已关闭或已取消，只能查看历史发布，不能再补记。'
      : '当前身份只能查看发布事实；记录发布需空间主 / 管理员或项目负责人。') + '</div>';
  host.innerHTML = '<div class="record-page">'
    + '<div class="record-crumbs"><button class="record-back" type="button" data-rec-back>← '
    + (from === "worklist" ? "待记录发布" : esc(ver.name) + ' / 发布') + '</button><span>/</span><span>记录发布</span></div>'
    + '<div class="record-grid">'
    + '<section class="panel record-card">'
    + '<div class="panel-head"><h3>记录发布</h3><span class="meta-right">' + esc(ver.name) + ' · ' + esc(releaseEnvironmentName(form.environment)) + '</span></div>'
    + lock
    + '<div id="recPrior" class="record-prior"' + (hasPriorProduction() ? "" : " hidden") + '>' + priorHTML() + '</div>'
    + '<div id="recError" class="record-error"' + (errorMsg ? "" : " hidden") + ' role="alert">' + errorHTML() + '</div>'
    + '<div class="record-body">'
    /* ① 计划 */
    + '<section class="record-sec"><div class="record-sec-h"><span class="record-no">1</span><div><b>这次发布关联哪个计划？</b>'
    + '<p>关联计划可自动核对偏差。已完成计划不可复用；不关联记为「计划外发布」。</p></div></div>'
    + '<label class="record-fld"><span>关联计划<i class="req">*</i></span>'
    + '<select data-rec-plan aria-label="关联发布计划">' + planOptionsHTML() + '</select></label></section>'
    /* ② 结果 */
    + '<section class="record-sec"><div class="record-sec-h"><span class="record-no">2</span><div><b>发布结果是什么？</b>'
    + '<p>成功、失败、回滚、重部署都会保留为发布事实；重部署需关联同环境的成功记录。</p></div></div>'
    + '<div class="record-two">'
    + '<div class="record-fld"><span>环境<i class="req">*</i></span><div class="radio-cards" role="group" aria-label="发布环境">' + envCardsHTML() + '</div></div>'
    + '<div class="record-fld"><span>结果<i class="req">*</i></span><div class="radio-cards vd-pri4" role="group" aria-label="发布结果">' + resultCardsHTML() + '</div></div>'
    + '</div>'
    + '<div class="record-three">'
    + '<label class="record-fld"><span>发布时间<i class="req">*</i></span>'
    + '<input type="datetime-local" data-rec-time value="' + esc(form.occurredAt) + '" aria-label="发布发生时间"></label>'
    + '<div class="record-fld"><span>执行人<i class="req">*</i></span>'
    + '<button type="button" class="people-field' + (executorOption() ? "" : " is-empty") + '" data-rec-owner-btn data-rec-owner aria-haspopup="dialog" aria-expanded="false" aria-label="实际执行人">'
    + peopleFieldHTML(executorOption(), "请选择执行人") + '</button></div>'
    + '<label class="record-fld"><span>制品 / SHA <i class="opt">选填</i></span>'
    + '<input type="text" data-rec-artifact value="' + esc(form.artifactRef) + '" placeholder="例：build-486；没有制品信息可留空" maxlength="500" aria-label="制品标识"'
    + '></label>'
    + '</div>'
    + '<label class="record-fld" id="recFailWrap"' + (form.result === "failed" ? "" : " hidden") + '><span>失败原因<i class="req">*</i></span>'
    + '<textarea rows="2" data-rec-failure placeholder="例：数据库迁移脚本超时">' + esc(form.failureReason) + '</textarea></label>'
    + '<label class="record-fld" id="recRelatedWrap"' + (form.result === "rollback" || form.result === "redeploy" ? "" : " hidden") + '><span id="recRelatedLabel">' + (form.result === "redeploy" ? "重部署自哪次成功发布" : "回滚到哪次成功发布") + '<i class="req">*</i></span>'
    + '<select data-rec-related aria-label="被引用的成功发布记录">' + relatedOptionsHTML() + '</select></label>'
    + '</section>'
    /* ③ 与计划比对 */
    + '<section class="record-sec"><div class="record-sec-h"><span class="record-no">3</span><div><b>和计划一致吗？</b>'
    + '<p>系统自动与所选计划比对；不一致的项必须填理由，理由进入发布记录。</p></div></div>'
    + '<div class="record-compare" id="recCompare">' + compareHTML() + '</div>'
    + '<label class="record-fld" id="recReasonWrap"><span>偏差理由<i class="opt" id="recReasonOpt">有偏差时必填</i>'
    + (compareState().deviations.length
      ? ' <button class="link-btn" type="button" data-rec-draft-reason title="按当前比对结果起草一段说明；只填到对话里，粘贴前请自行核对">✦ AI 起草</button>'
      : '')
    + '</span>'
    + '<textarea rows="2" data-rec-deviation placeholder="例：按 12-06 评审结论使用 #482 制品，运营配置随下个计划发布……">' + esc(form.deviationReason) + '</textarea>'
    + '<em class="record-err" id="recReasonErr" hidden>有偏差时必须填写理由，否则无法保存</em></label>'
    + '</section>'
    + '</div>'
    + '<div class="record-foot"><button class="btn" type="button" data-rec-back>取消</button><span class="sp"></span>'
    + '<span class="hint">保存后出现在发布记录，并通知关注成员</span>'
    + '<button class="btn primary" type="button" data-rec-save' + (canPublish() ? "" : " disabled") + '>' + saveButtonText() + '</button></div>'
    + '</section>'
    + '<aside class="record-side">'
    + '<section class="panel"><div class="panel-head"><h3>填写说明</h3></div><div class="record-help">'
    + '<p class="record-help-role">这里是<b>快速登记</b>：可记录成功、失败、回滚和重部署，并填写偏差说明。需要逐项调整发布范围、部署目标或完整发布信息时，请用<button class="link-btn" type="button" data-rec-workbench>发布工作台</button>。</p>'
    + '<p>· 记录的是<b>已经发生的事</b>，不是计划；填之前确认发布动作已执行。</p>'
    + '<p>· 同一制品再发一次记为「重部署」，不新增已发布工作项。</p>'
    + '<p>· 发布成功 ≠ 工作项自动完成，完成状态仍由负责人流转。</p>'
    + '<p>· 记错了不能改这条记录，追加一条「回滚」或「失败」记录说明。</p>'
    + '<p>· 生产成功且非回滚时，版本的全部需交付项目都有生产成功记录后，计划自动收口「已完成」。</p>'
    + '</div></section>'
    + '<section class="panel"><div class="panel-head"><h3>本次发布将计入</h3></div><div class="record-affects" id="recAffects">' + affectsHTML() + '</div></section>'
    + '</aside>'
    + '</div></div>';
  wire();
}
function iconText(name){
  /* 轻量内嵌图标：只用于权限与既成事实提示，不引入额外依赖 */
  if(name === "info") return '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="8" cy="8" r="6.4" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.2v4M8 4.8v.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  if(name !== "alert") return "";
  return '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="8" cy="8" r="6.4" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 4.8v3.8M8 11.1v.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
}

/* ==================== 交互 ==================== */

function readInputs(){
  if(!host) return;
  var el;
  if((el = host.querySelector("[data-rec-plan]"))) form.planId = el.value || "";
  if((el = host.querySelector("[data-rec-time]"))) form.occurredAt = el.value || "";
  if((el = host.querySelector("[data-rec-artifact]"))) form.artifactRef = el.value || "";
  if((el = host.querySelector("[data-rec-failure]"))) form.failureReason = el.value || "";
  if((el = host.querySelector("[data-rec-deviation]"))) form.deviationReason = el.value || "";
  if((el = host.querySelector("[data-rec-related]"))) form.relatedReleaseId = el.value || "";
}
function paintEnv(){
  host.querySelectorAll("[data-rec-env-val]").forEach(function(b){
    var on = b.getAttribute("data-rec-env-val") === form.environment;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  var meta = host.querySelector(".record-card .panel-head .meta-right");
  if(meta) meta.textContent = ver.name + " · " + releaseEnvironmentName(form.environment);
  paintArtifact();
}
function paintResult(){
  host.querySelectorAll("[data-rec-result-val]").forEach(function(b){
    var on = b.getAttribute("data-rec-result-val") === form.result;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  var fail = host.querySelector("#recFailWrap");
  if(fail) fail.hidden = form.result !== "failed";
  var needsRelated = form.result === "rollback" || form.result === "redeploy";
  var rel = host.querySelector("#recRelatedWrap");
  if(rel) rel.hidden = !needsRelated;
  if(needsRelated){
    var label = host.querySelector("#recRelatedLabel");
    if(label) label.innerHTML = (form.result === "redeploy" ? "重部署自哪次成功发布" : "回滚到哪次成功发布") + '<i class="req">*</i>';
    var sel = host.querySelector("[data-rec-related]");
    if(sel) sel.innerHTML = relatedOptionsHTML();
  }
  paintArtifact();
}
/* 制品：回滚沿用被引用事件；首次加载已有成功记录时带入上次制品，允许改写 */
function paintArtifact(){
  var input = host.querySelector("[data-rec-artifact]");
  if(input){
    if(form.result === "rollback") adoptArtifact(relatedRecord());
    if(input.value !== form.artifactRef) input.value = form.artifactRef;
  }
  var box = host.querySelector("#recPrior");
  if(box){
    box.hidden = !hasPriorProduction();
    box.innerHTML = box.hidden ? "" : priorHTML();
  }
}
function paintCompare(){
  var box = host.querySelector("#recCompare");
  if(box) box.innerHTML = compareHTML();
  var opt = host.querySelector("#recReasonOpt");
  var devs = compareState().deviations;
  if(opt) opt.textContent = devs.length ? "本次有偏差，必填" : "有偏差时必填";
}
function paintAffects(){
  var box = host.querySelector("#recAffects");
  if(box) box.innerHTML = affectsHTML();
}
function clearError(){
  errorMsg = ""; errorInfo = null;
  var box = host.querySelector("#recError");
  if(box){ box.hidden = true; box.innerHTML = ""; }
  host.querySelectorAll(".record-fld .is-error").forEach(function(el){ el.classList.remove("is-error"); });
}
/* 报错统一按「发生了什么 / 具体原因 / 下一步」三段展示，别只抛一句服务端原话 */
function explainError(msg, ex){
  msg = String(msg || "");
  if(ex && (ex.network || /网络异常|请求超时/.test(msg))) return {
    title:"网络没连上，记录可能没提交", detail:msg,
    hint:"先在版本「发布记录」里确认是否已经生成这条记录，再决定是否重试，避免重复登记。", acts:["records"]
  };
  if(/可登记的工作项/.test(msg)) return {
    title:"这个版本还没有可登记的工作项", detail:msg,
    hint:"发布登记的范围来自版本内的已完成工作项；先在版本「范围」里把实际发布的工作项纳入并走到已完成，再回来记录。", acts:["scope"]
  };
  if(/没有可引用的成功发布记录|无法记录回滚|无法记录重部署/.test(msg)) return {
    title:"当前环境还没有成功的发布记录", detail:msg,
    hint:"回滚 / 重部署必须引用同一环境上一条成功发布；当前环境还没有成功记录。先按「成功」记录本次发布，或换到有成功记录的环境。", acts:["success"]
  };
  if(ex && ex.code === 401) return { title:"登录已过期", detail:msg, hint:"刷新页面重新登录后再保存。", acts:[] };
  if(ex && ex.code === 403) return {
    title:"没有记录发布的权限", detail:msg,
    hint:"记录发布需要空间主 / 管理员、该版本宿主项目的负责人，或由管理员在「设置 → 工作流 → 发布权限」放开项目可写成员；发布权限跟随版本宿主项目。", acts:[]
  };
  if(ex && ex.code === 404) return {
    title:"找不到这个版本或计划", detail:msg,
    hint:"它可能已被删除，或你已没有该项目权限；返回版本列表刷新后再试。", acts:[]
  };
  if(/已有相同的成功生产事件/.test(msg)) return {
    title:"没有新的发布事实可记", detail:msg,
    hint:"同一计划、同一产物、同一目标已经成功记录过一次，重复登记会虚增发布次数。要再发一次，把结果改为「重部署」并关联这条记录；换制品请新建后续版本。",
    acts:["redeploy"]
  };
    if(/关联事件/.test(msg)) return {
    title:"回滚 / 重部署与被引用事件对不上", detail:msg,
    hint:"环境、制品、SHA256 与发布目标都要能对上被引用的成功事件；换一条同链路的成功记录再保存，制品与计划外目标会自动沿用。", acts:[]
  };
  if(/必须关联成功事件/.test(msg)) return {
    title:"重部署 / 回滚要选一条成功记录", detail:msg,
    hint:"在「关联哪次成功发布」里选择同环境最近一次成功记录，制品会自动沿用。", acts:[]
  };
  if(/无计划|计划外/.test(msg)) return {
    title:"计划外记录需要写明原因", detail:msg,
    hint:"不关联计划时，必须在「偏差理由」里说明为什么计划外发布。", acts:[]
  };
  if(/晚于当前时间/.test(msg)) return {
    title:"发布时间不对", detail:msg,
    hint:"这里记录的是已经发生的事，时间不能晚于现在。", acts:[]
  };
  if(/SHA256|十六进制/.test(msg)) return {
    title:"SHA256 格式不对", detail:msg,
    hint:"要么留空表示未记录，要么填制品文件的完整 64 位十六进制；commit id 是 40 位，不能填在这里。", acts:[]
  };
  if(/执行人/.test(msg)) return {
    title:"实际执行人不可用", detail:msg,
    hint:"执行人必须是当前空间成员且未停用；重新选择后再保存。", acts:[]
  };
  if(/已完成|不可复用/.test(msg)) return {
    title:"这个发布计划不能再用了", detail:msg,
    hint:"已完成的计划只读、不可复用；要沿用这次范围再发一次，把结果改为「重部署」并关联对应的成功记录；否则换一个计划，或不关联计划按计划外记录。", acts:[]
  };
  if(/必须属于计划|不属于计划/.test(msg)) return {
    title:"当前版本不在所选计划内", detail:msg,
    hint:"换一个包含当前版本的发布计划，或不关联计划按计划外记录。", acts:[]
  };
  if(/计划任务身份|项目已变化/.test(msg)) return {
    title:"计划内容已经变了", detail:msg,
    hint:"刷新页面后重新选择计划与范围，再保存。", acts:[]
  };
  if(/上下文已变化|重新预览/.test(msg)) return {
    title:"页面数据已经过期", detail:msg,
    hint:"重新进入本页或再保存一次，会按最新数据重新校验。", acts:["retry"]
  };
  if(/阻断项|发布检查/.test(msg)) return {
    title:"发布检查有阻断项", detail:msg,
    hint:"仍可记录事实，但必须填写偏差理由，说明为什么带着阻断项发布。", acts:[]
  };
  if(/偏差理由|未按计划发布的原因|说明原因|必须填写/.test(msg)) return {
    title:"还差必填说明", detail:msg,
    hint:"在「偏差理由」里写清实际与计划的差异，保存时会一并留档。", acts:[]
  };
  if(/请填写|请选择|不能为空|必填|至少/.test(msg)) return {
    title:"还有必填项没填", detail:msg,
    hint:"标红的位置就是缺的内容，补齐后可直接保存。", acts:[]
  };
  return {
    title:"没保存成功", detail:msg,
    hint:"如果反复失败，请先在版本「发布记录」里核对是否已生成，再联系管理员查看服务日志。", acts:[]
  };
}
/* 每种出口一个按钮：报错不能只给一句话，要给出「去哪里改」 */
function actBtn(act){
  if(act === "redeploy") return '<button class="btn sm" type="button" data-rec-set-redeploy>改用「重部署」记录</button>';
  if(act === "newversion") return '<button class="btn sm" type="button" data-rec-newversion>新建后续版本</button>';
  if(act === "scope") return '<button class="btn sm" type="button" data-rec-scope>去版本「范围」补工作项</button>';
  if(act === "success") return '<button class="btn sm" type="button" data-rec-set-success>改按「成功」记录</button>';
  if(act === "records") return '<button class="btn sm" type="button" data-rec-records>查看版本发布记录</button>';
  if(act === "retry") return '<button class="btn sm" type="button" data-rec-retry-save>按最新数据重新保存</button>';
  return "";
}
function errorHTML(){
  if(!errorMsg) return "";
  var info = errorInfo || { title:"没保存成功", detail:errorMsg, hint:"", acts:[] };
  var acts = (info.acts || []).map(actBtn).filter(Boolean);
  if(canPublish()){
    acts.push('<button class="btn sm soft" type="button" data-rec-ai-fix title="按报错与候选清单给出可确认的字段修正；只改本页表单，不自动保存">让 AI 修正</button>');
  }
  return '<div class="record-error-h">' + iconText("alert") + '<b>' + esc(info.title) + '</b></div>'
    + '<p class="record-error-d">' + esc(info.detail || errorMsg) + '</p>'
    + (info.hint ? '<p class="record-error-hint">' + esc(info.hint) + '</p>' : "")
    + (acts.length ? '<div class="record-error-acts">' + acts.join("") + '</div>' : "");
}
function showError(msg, focusSel, ex){
  readInputs();
  errorMsg = msg;
  errorInfo = explainError(msg, ex);
  var box = host.querySelector("#recError");
  if(box){
    box.hidden = false;
    box.innerHTML = errorHTML();
    try{ box.scrollIntoView({ block:"center", behavior:"smooth" }); }catch(e){ /* noop */ }
  }
  host.querySelectorAll(".record-fld .is-error").forEach(function(el){ el.classList.remove("is-error"); });
  if(!focusSel) return;
  var el = host.querySelector(focusSel);
  if(!el) return;
  if(el.matches("input,select,textarea")) el.classList.add("is-error");
  try{ el.focus({ preventScroll:true }); }catch(e2){ /* noop */ }
}
/* 报错时让 AI 按候选清单给字段修正：只回填本页 form，保存仍由用户点 */
function aiErrorText(){
  var parts = [];
  if(errorInfo && errorInfo.title) parts.push("现象：" + errorInfo.title);
  if(errorMsg) parts.push("原始报错：" + errorMsg);
  if(errorInfo && errorInfo.hint) parts.push("页面建议：" + errorInfo.hint);
  return parts.join("\n").slice(0, 1000);
}
function openFix(){
  readInputs();
  openReleaseFix({
    mode: "record",
    projectId: reqId,
    versionName: ver ? ver.name : "",
    error: aiErrorText(),
    draft: {
      planId: form.planId,
      environment: form.environment,
      result: form.result,
      relatedReleaseId: form.relatedReleaseId,
      artifactRef: form.artifactRef
    },
    plans: plans.map(function(p){
      return {
        id: p.id, name: planDisplayName(p),
        environment: p.environment || "production", coverage: p.coverage || "full",
        status: p.status || "draft", plannedAt: p.plannedAt || "",
        targetKeys: (p.targetKeys || []).join("\n")
      };
    }),
    events: records.map(function(r){
      return {
        id: r.id, label: releaseNoText(r.releaseNo) || ("#" + r.id),
        result: r.result || "", environment: r.environment || "",
        operation: r.operation || "", artifactRef: r.artifactRef || "",
        artifactDigest: r.artifactDigest || "", occurredAt: r.occurredAt || "",
        targetKeys: (r.targetKeys || []).join("\n")
      };
    }),
    members: members.map(function(m){ return { id: m.id, name: m.name }; }),
    onApply: applyAiFixes
  });
}
function applyAiFixes(changes){
  var allowed = ["planId", "environment", "result", "relatedReleaseId", "artifactRef"], n = 0;
  readInputs();
  changes.forEach(function(ch){
    if(!ch || allowed.indexOf(ch.field) === -1) return;
    form[ch.field] = ch.to || "";
    n++;
  });
  if(form.result !== "failed") form.failureReason = "";
  if(form.result === "rollback" || form.result === "redeploy") syncRelated(false);
  else form.relatedReleaseId = "";
  errorMsg = ""; errorInfo = null;
  render();
  toast("已写入 AI 建议的 " + n + " 项，请核对后再保存", "fs");
}
function wire(){
  host.querySelector("[data-rec-plan]").addEventListener("change", function(e){
    readInputs();
    var plan = selectedPlan();
    if(plan) form.environment = plan.environment || "production";
    syncRelated(true);
    paintEnv(); paintCompare(); paintAffects();
    clearError();
  });
  host.addEventListener("click", function(e){
    var envBtn = e.target.closest("[data-rec-env-val]");
    if(envBtn){
      readInputs();
      form.environment = envBtn.getAttribute("data-rec-env-val");
      syncRelated(true);
      paintEnv(); paintResult(); paintCompare(); paintAffects();
      clearError();
      return;
    }
    var resBtn = e.target.closest("[data-rec-result-val]");
    if(resBtn){
      readInputs();
      form.result = resBtn.getAttribute("data-rec-result-val");
      if(form.result !== "failed"){ form.failureReason = ""; var f = host.querySelector("[data-rec-failure]"); if(f) f.value = ""; }
      if(form.result === "rollback" || form.result === "redeploy") syncRelated(true);
      paintResult(); paintAffects();
      clearError();
      return;
    }
    if(e.target.closest("[data-rec-owner-btn]")){ readInputs(); openExecutorPicker(e.target.closest("[data-rec-owner-btn]")); return; }
    if(e.target.closest("[data-rec-back]")){ leave(); return; }
    if(e.target.closest("[data-rec-newversion]")){ openNewVersion(); return; }
    if(e.target.closest("[data-rec-set-redeploy]")){
      readInputs();
      form.result = "redeploy"; form.failureReason = "";
      var failEl = host.querySelector("[data-rec-failure]");
      if(failEl) failEl.value = "";
      syncRelated(true);
      paintResult(); paintAffects(); clearError();
      toast("已切换到「重部署」：确认关联的成功发布后重新保存", "ok");
      return;
    }
    if(e.target.closest("[data-rec-plan-ready]")){ openPlanFix(); return; }
    if(e.target.closest("[data-rec-workbench]")){ openWorkbenchActual(); return; }
    if(e.target.closest("[data-rec-scope]")){ openVersionTab("scope"); return; }
    if(e.target.closest("[data-rec-records]")){ openVersionTab("releases"); return; }
    if(e.target.closest("[data-rec-retry-save]")){ save(); return; }
    if(e.target.closest("[data-rec-set-success]")){
      readInputs();
      form.result = "success"; form.relatedReleaseId = ""; form.failureReason = "";
      var fail = host.querySelector("[data-rec-failure]");
      if(fail) fail.value = "";
      paintResult(); paintAffects(); clearError();
      toast("已切换到「成功」，确认无误后重新保存", "ok");
      return;
    }
    if(e.target.closest("[data-rec-retry]")){ load(parseRoute() || {}); return; }
    if(e.target.closest("[data-rec-ai-fix]")){ openFix(); return; }
    if(e.target.closest("[data-rec-draft-reason]")){ draftDeviation(); return; }
    if(e.target.closest("[data-rec-save]")){ save(); return; }
  });
  host.addEventListener("input", function(e){
    if(!e.target.matches("[data-rec-deviation]")) return;
    var err = host.querySelector("#recReasonErr");
    if(err) err.hidden = true;
    clearError();
  });
  host.addEventListener("change", function(e){
    if(!e.target.matches("[data-rec-related]")) return;
    readInputs();
    adoptArtifact(relatedRecord());
    paintArtifact();
    paintCompare();
  });
}

/* ==================== 保存 ==================== */

function validate(){
  readInputs();
  if(!form.occurredAt) return { msg:"请填写发布发生时间", sel:"[data-rec-time]" };
  var at = new Date(form.occurredAt);
  if(isNaN(at.getTime())) return { msg:"发布时间格式不正确", sel:"[data-rec-time]" };
  if(at.getTime() > Date.now() + 60000) return { msg:"发布时间不能晚于当前时间；记录的是已经发生的事", sel:"[data-rec-time]" };
  if(!form.executorUserId) return { msg:"请选择实际执行人", sel:"[data-rec-owner]" };
  if(!actualIds().length) return { msg:"该版本还没有可登记的工作项，先在工作项页补齐再记录发布", sel:"" };
  if(form.result === "failed" && !form.failureReason.trim()) return { msg:"记录失败必须填写失败原因", sel:"[data-rec-failure]" };
  if(form.result === "rollback"){
    if(!rollbackCandidates().length) return { msg:"当前环境没有可引用的成功发布记录，无法记录回滚", sel:"" };
    if(!form.relatedReleaseId) return { msg:"请选择回滚要引用的成功发布记录", sel:"[data-rec-related]" };
  }
  if(form.result === "redeploy"){
    if(!redeployCandidates().length) return { msg:"当前环境没有可引用的成功发布记录，无法记录重部署", sel:"" };
    if(!form.relatedReleaseId) return { msg:"请选择重部署要引用的成功发布记录", sel:"[data-rec-related]" };
  }
  var dup = priorDuplicate();
  if(dup){
    var dupNo = releaseNoText(dup.releaseNo) || ("#" + dup.id);
    return { msg:"该版本已有相同的成功生产事件（" + dupNo + "），没有新事实可记；要再发一次请选「重部署」并关联该记录", sel:'[data-rec-result-val="redeploy"]' };
  }
  if(compareState().deviations.length && !form.deviationReason.trim()){
    var err = host.querySelector("#recReasonErr");
    if(err) err.hidden = false;
    return { msg:"有偏差时必须填写理由，否则无法保存", sel:"[data-rec-deviation]", reason:true };
  }
  return null;
}
function releaseBody(){
  var plan = selectedPlan();
  return {
    planId: plan ? plan.id : null,
    occurredAt: new Date(form.occurredAt).toISOString(),
    environment: form.environment,
    targetKeys: requestTargets(),
    coverage: (plan && plan.coverage) || "unknown",
    artifactRef: form.artifactRef.trim() || null,
    artifactDigest: form.artifactDigest || null,
    operation: form.result === "rollback" ? "rollback" : form.result === "redeploy" ? "redeploy" : "deploy",
    relatedReleaseId: form.result === "rollback" || form.result === "redeploy" ? form.relatedReleaseId : null,
    executorUserId: form.executorUserId,
    actualTaskIds: actualIds(),
    releaseProjectIds: actualProjectIds(),
    deviationReason: form.deviationReason.trim() || null
  };
}
/* 幂等键：表单内容不变就复用同一键，网络抖动后的重提会命中服务端幂等重放，不再产生重复记录；
   内容变了（任何字段/结果/失败原因）才换新键；保存成功后必须清掉，下一次登记是新事实 */
var idem = null, idemSig = "";
function idemKeyFor(body, result, failureReason){
  var sig = JSON.stringify([body, result, failureReason]);
  if(!idem || sig !== idemSig){
    idem = window.crypto && window.crypto.randomUUID
      ? window.crypto.randomUUID()
      : "release-" + Date.now() + "-" + Math.random().toString(36).slice(2);
    idemSig = sig;
  }
  return idem;
}
function setBusy(on){
  busy = on;
  var b = host.querySelector("[data-rec-save]");
  if(b){ b.disabled = on || !canPublish(); b.textContent = on ? "保存中…" : saveButtonText(); }
}
function enrichSaveError(msg){
  if(!msg) return msg;
  var p = priorProdEvent();
  if(!p || msg.indexOf("制品") !== -1) return msg;
  if(!/产物不可更换|已有相同的成功生产事件/.test(msg)) return msg;
  return msg + "。该版本已有 " + (releaseNoText(p.releaseNo) || ("#" + p.id))
    + " 生产成功 · 制品 " + (p.artifactRef || "未记录") + "；重新部署请用「重部署」，换产物请新建版本";
}
function save(){
  if(busy || !canPublish()) return;
  clearError();
  var bad = validate();
  if(bad){ showError(bad.msg, bad.sel); return; }
  var base = "/api/versions/" + encodeURIComponent(versionId);
  var body = releaseBody();
  setBusy(true);
  API.post(base + "/release-preview", body).then(function(rs){
    if(!rs || !rs.scopeToken) throw new Error("预览未返回范围令牌，不能确认");
    if((rs.requiresDeviationReason || rs.canPublish === false) && !body.deviationReason){
      var err = host.querySelector("#recReasonErr");
      if(err) err.hidden = false;
      var why = (rs.warnings || []).slice(0, 3).join("；");
      var check = rs.testCheck || {};
      if(!why && check.verdict && check.verdict !== "pass"){
        why = (check.blockers || []).concat(check.reminders || []).slice(0, 3).join("；");
      }
      throw { userMessage: why
        ? "预览提示：" + why + "。填写偏差理由后再保存"
        : "预览未通过：本次事实存在异常，需填写偏差理由后重新预览", sel:"[data-rec-deviation]" };
    }
    var plan = selectedPlan();
    var finalResult = form.result === "failed" ? "failed" : "success";
    var finalFailure = finalResult === "failed" ? form.failureReason.trim() : null;
    var confirm = Object.assign({}, body, {
      result: finalResult,
      failureReason: finalFailure,
      notes: "",
      planRevision: rs.planRevision == null ? (plan ? plan.revision : null) : rs.planRevision,
      scopeToken: rs.scopeToken,
      idempotencyKey: idemKeyFor(body, finalResult, finalFailure)
    });
    return API.post(base + "/release", confirm).then(function(record){
      idem = null; idemSig = ""; /* 本次提交已落库：下一次保存是新事实，不能重放这条 */
      var msg = "发布已记录：" + releaseEnvironmentName(record.environment) + " · "
        + (record.result === "success" ? "成功" : "失败")
        + (record.operation === "rollback" ? " · 回滚" : record.operation === "redeploy" ? " · 重部署" : "")
        + "（事实已保存，不可修改）";
      /* 成功且非回滚的生产发布才会生成交付说明；其余结果没有可确认的对外版本 */
      var deliverable = record.result === "success" && record.environment === "production"
        && record.operation !== "rollback";
      window.dispatchEvent(new CustomEvent("ds:delivery-changed", { detail:{ reqId:reqId } }));
      if(deliverable){
        UI.toastAction(msg, "去确认交付说明", function(){
          import("./delivery.js").then(function(m){
            m.openDeliveryNote(record.versionId || versionId, record.id || "");
          }).catch(function(){ toast("打不开交付说明", "bad"); });
        }, "fs", 12000);
      }else{
        toast(msg, "fs");
      }
      leave();
    });
  }).catch(function(ex){
    if(!ex) return;
    if(ex.userMessage){
      showError(ex.userMessage, ex.sel, ex);
    }else{
      showError(enrichSaveError(ex.message) || "保存失败，请稍后重试；若响应不确定请先在发布记录里核对", null, ex);
    }
  }).then(function(){ setBusy(false); });
}

/* ==================== 入口 ==================== */

export function enterRecordView(){
  host = document.getElementById("recordBody");
  if(!host) return;
  var route = parseRoute();
  if(!route || !route.versionId){
    renderWorklist();
    return;
  }
  load(route);
}

/* ==================== 待记录发布清单（菜单直接进入，未带版本） ==================== */

/* 默认只列未收尾版本，按「该记了」排序；可展开已收尾版本补录或查历史。
   数据复用跨项目版本清单；所有分组单次合计最多渲染 100 行。 */
var wlWired = false, wlRows = [], wlShowEnded = false, wlQuery = "";
function renderWorklist(){
  host.innerHTML = '<div class="record-page">'
    + '<section class="panel recw-panel">'
    + '<div class="recw-top">'
    + '<div class="panel-head"><h3>待记录发布</h3>'
    + '<span class="meta-right"><button class="btn sm ghost" type="button" data-rec-wl-back>版本总览 →</button></span></div>'
    + '<p class="recw-intro">登记的是<b>已经发生</b>的发布。默认只列未收尾版本，越该记的排越前；已发布版本可补记，已关闭或已取消版本仅查看历史。</p>'
    + '<div class="recw-tools"><label class="recw-ended"><input type="checkbox" data-rec-wl-ended' + (wlShowEnded ? ' checked' : '') + '> 显示已收尾版本</label>'
    + '<input class="inp recw-search" type="search" data-rec-wl-q value="' + esc(wlQuery) + '" placeholder="搜索版本或项目" aria-label="搜索待记录版本"></div>'
    + '</div>'
    + '<div id="recwList">' + UI.skeletonRows(3) + '</div>'
    + '</section></div>';
  wireWorklist();
  API.getAllPages("/api/versions/cross-project").then(function(rows){
    if(!host || !host.querySelector("#recwList")) return;
    wlRows = (rows || []).filter(function(r){ return r && r.versionId; });
    renderWorklistRows();
  }).catch(function(ex){
    var box = host && host.querySelector("#recwList");
    if(!box) return;
    box.innerHTML = '<div class="recw-empty"><b>发布记录清单加载失败</b>'
      + '<p>' + esc(ex && ex.message || "请稍后重试") + '</p>'
      + '<div class="recw-empty-acts"><button class="btn sm" type="button" data-rec-wl-retry>重试</button>'
      + '<button class="btn sm" type="button" data-rec-wl-back>版本总览</button></div></div>';
  });
}
function worklistEnded(r){
  return !!r.releasedAt || /released|closed|canceled/i.test(String(r.versionStatus || ""));
}
function worklistClosed(r){ return /closed|canceled/i.test(String(r.versionStatus || "")); }
function renderWorklistRows(){
  var box = host && host.querySelector("#recwList");
  if(!box) return;
  var q = wlQuery.trim().toLowerCase();
  var list = wlRows.filter(function(r){
    if(!wlShowEnded && worklistEnded(r)) return false;
    if(!q) return true;
    var coverage = (r.coverageProjects || []).map(function(c){ return c.projectName || ""; }).join(" ");
    return [r.versionName, r.projectName, coverage].join(" ").toLowerCase().indexOf(q) >= 0;
  });
  if(!list.length){ box.innerHTML = worklistEmptyHTML(); return; }
  var pending = list.filter(function(r){ return !worklistEnded(r); });
  var ended = list.filter(worklistEnded).sort(function(a, b){
    return String(b.releasedAt || b.targetDate || "").localeCompare(String(a.releasedAt || a.targetDate || ""));
  });
  var buckets = bucketWorkRows(pending);
  var all = buckets.prior.concat(buckets.rest, ended);
  var shown = all.slice(0, 100);
  var priorIds = {};
  buckets.prior.forEach(function(r){ priorIds[r.versionId] = true; });
  var pendingShown = shown.filter(function(r){ return !worklistEnded(r); });
  box.innerHTML = worklistGroupHTML("该记录了", "已过目标日或计划已就绪，先处理这些", pendingShown.filter(function(r){ return priorIds[r.versionId]; }), true)
    + worklistGroupHTML("其他进行中", "按目标日排序", pendingShown.filter(function(r){ return !priorIds[r.versionId]; }), false)
    + worklistGroupHTML("已收尾版本", "已发布可补记；已关闭或已取消仅查看", shown.filter(worklistEnded), false)
    + (all.length > shown.length
      ? '<div class="recw-more">当前共 ' + all.length + ' 个匹配版本，先显示前 100 个；请搜索版本或项目缩小范围。</div>'
      : "");
}
function worklistEmptyHTML(){
  var noMatch = !!wlQuery.trim();
  return '<div class="recw-empty"><b>' + (noMatch ? "没有匹配的版本" : wlShowEnded ? "当前没有可显示的版本" : "当前没有待记录的版本") + '</b>'
    + '<p>' + (noMatch ? "换一个版本名或项目名，或清除搜索后查看全部。"
      : wlShowEnded ? "当前范围内还没有版本。"
      : "所有版本都已收尾，或还没有开工的版本。需要补记已发布版本时，可显示已收尾版本。") + '</p>'
    + '<div class="recw-empty-acts">'
    + (noMatch ? '<button class="btn sm" type="button" data-rec-wl-clear>清除搜索</button>' : '')
    + (!wlShowEnded && !noMatch ? '<button class="btn sm" type="button" data-rec-wl-show-ended>显示已收尾版本</button>' : '')
    + '<button class="btn sm" type="button" data-rec-wl-back>版本总览</button></div></div>';
}
function worklistGroupHTML(title, note, rows, urgent){
  if(!rows.length) return "";
  return '<div class="recw-group"><div class="recw-group-h">'
    + '<i class="recw-dot' + (urgent ? " is-danger" : "") + '" aria-hidden="true"></i>'
    + '<b>' + esc(title) + '</b><span>' + esc(note) + '</span><em>' + rows.length + '</em></div>'
    + rows.map(worklistRowHTML).join("") + '</div>';
}
function worklistRowHTML(r){
  var past = daysPast(r.targetDate);
  var overdue = isOverdueRow(r);
  var planReady = r.nextPlanStatus === "ready";
  var due = r.targetDate ? "目标 " + String(r.targetDate).slice(5, 10) : "未定目标日";
  var chips = [];
  if(overdue) chips.push('<span class="recw-chip is-danger">已过目标日 ' + past + ' 天</span>');
  if(r.nextPlanStatus){
    var when = r.nextPlanAt ? fmtReleaseTime(r.nextPlanAt).slice(5, 16) : "未定窗口";
    chips.push('<span class="recw-chip' + (planReady ? " is-info" : "") + '">计划' + esc(planStatusName(r.nextPlanStatus)) + ' · ' + esc(when) + '</span>');
  }else{
    chips.push('<span class="recw-chip">无进行中的计划</span>');
  }
  var acts = r.canManage === true && !worklistClosed(r)
    ? '<button class="btn sm primary" type="button" data-rec-wl-go>' + (worklistEnded(r) ? "补记发布" : "记录发布") + '</button>'
    : '<button class="btn sm ghost" type="button" data-rec-wl-open>查看发布记录</button>';
  if(r.nextPlanStatus) acts += '<button class="btn sm ghost" type="button" data-rec-wl-plan>发布计划</button>';
  var facts = worklistFactsText(r);
  return '<div class="recw-row" data-rec-wl-ver="' + esc(r.versionId) + '" data-rec-wl-req="' + esc(r.reqId || "") + '">'
    + '<div class="recw-main"><div class="recw-line">'
    + '<button class="recw-name" type="button" data-rec-wl-open title="查看版本详情与发布记录">' + esc(r.versionName || "未命名版本") + '</button>'
    + versionStatusTagHTML(r.versionStatus)
    + '<span class="recw-meta">' + esc(r.projectName || "") + (r.projectName ? ' · ' : '')
    + '<span' + (overdue ? ' class="is-danger"' : '') + '>' + esc(due) + '</span></span>'
    + '</div><div class="recw-chips">' + chips.join("") + '</div></div>'
    + '<div class="recw-facts" title="' + esc(facts) + '">' + esc(facts) + '</div>'
    + '<div class="recw-acts">' + acts + '</div></div>';
}
function worklistFactsText(r){
  var prod = intOf(r.productionSuccessCount), stg = intOf(r.stagingSuccessCount);
  if(prod) return "生产成功 " + prod + " 次" + (r.latestReleaseDate ? " · 最近 " + String(r.latestReleaseDate).slice(5, 10) : "");
  if(stg) return "测试成功 " + stg + " 次 · 尚未生产发布";
  return "尚无发布记录";
}
function intOf(v){ return Number(v) || 0; }
/* 已过目标日且还没有生产成功记录：这条版本最可能漏记，排最前 */
function isOverdueRow(r){ return daysPast(r.targetDate) > 0 && intOf(r.productionSuccessCount) === 0; }
function daysPast(dateStr){
  if(!dateStr) return -1;
  var d = new Date(String(dateStr).slice(0, 10) + "T00:00:00");
  if(isNaN(d.getTime())) return -1;
  var today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((today.getTime() - d.getTime()) / 86400000);
}
function cmpTarget(a, b){
  return String(a.targetDate || "9999-12-31").localeCompare(String(b.targetDate || "9999-12-31"));
}
function bucketWorkRows(rows){
  var prior = [], rest = [];
  rows.forEach(function(r){ (isOverdueRow(r) || r.nextPlanStatus === "ready" ? prior : rest).push(r); });
  prior.sort(function(a, b){
    return (isOverdueRow(a) ? 0 : 1) - (isOverdueRow(b) ? 0 : 1) || cmpTarget(a, b);
  });
  rest.sort(cmpTarget);
  return { prior: prior, rest: rest };
}
function openVersionReleases(req, id){
  import("./version.js").then(function(m){ m.openVersionDetail(req, id, "releases"); })
    .catch(function(){ toast("打不开版本详情", "bad"); });
}
function openPlanPage(id, req){
  import("./release.js").then(function(m){ m.openReleasePage({ id: id, reqId: req, tab: "plan" }); })
    .catch(function(ex){ toast(ex && ex.message || "打不开发布计划", "bad"); });
}
function wireWorklist(){
  if(wlWired) return;
  wlWired = true;
  host.addEventListener("click", function(e){
    var row = e.target.closest("[data-rec-wl-ver]");
    var id = row ? row.getAttribute("data-rec-wl-ver") : "";
    var req = row ? row.getAttribute("data-rec-wl-req") || "" : "";
    if(row && e.target.closest("[data-rec-wl-go]")){ openRecordPage({ versionId: id, reqId: req, from: "worklist" }); return; }
    if(row && e.target.closest("[data-rec-wl-open]")){ openVersionReleases(req, id); return; }
    if(row && e.target.closest("[data-rec-wl-plan]")){ openPlanPage(id, req); return; }
    if(e.target.closest("[data-rec-wl-back]")){ showView("set-versions"); return; }
    if(e.target.closest("[data-rec-wl-set]")){ showView("set-versions"); return; }
    if(e.target.closest("[data-rec-wl-retry]")){ renderWorklist(); return; }
    if(e.target.closest("[data-rec-wl-clear]")){ wlQuery = ""; renderWorklist(); return; }
    if(e.target.closest("[data-rec-wl-show-ended]")){ wlShowEnded = true; renderWorklist(); return; }
  });
  host.addEventListener("input", function(e){
    if(!e.target.matches("[data-rec-wl-q]")) return;
    wlQuery = e.target.value;
    renderWorklistRows();
  });
  host.addEventListener("change", function(e){
    if(!e.target.matches("[data-rec-wl-ended]")) return;
    wlShowEnded = e.target.checked;
    renderWorklistRows();
  });
}
export function refreshFromHash(){
  var route = parseRoute();
  if(!route || !route.versionId){ enterRecordView(); return; }
  if(route.versionId === versionId && (route.planId || "") === (form.planId || "")
    && (route.reqId || "") === (reqId || "")) return;
  load(route);
}
export { leave as backFromRecord };
