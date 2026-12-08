/* views/set-versions · 项目集级版本与发布（#/set-versions?set=）
   一条版本覆盖集内多个项目；一次生产发布只写一条记录，部分发布记偏差。 */

import { API } from "../core/api.js";
import { showView } from "../core/router.js";
import { canEditReq, rt } from "../core/state.js";
import { UI, esc, toast } from "../core/ui.js";
import { isAssistantEnabled, openAssistantWith } from "../core/assistant.js";
import { loadReqs } from "./board.js";
import {
  VERSION_STATUS_META, fmtReleaseTime, planStatusName, planStatusTone,
  planStatusTagHTML, releaseEnvironmentName, releaseNoText
} from "../lib/format.js";
import { buildUnitIndex, loadRepos } from "../lib/release-units.js";

var host = null, layer = null, seq = 0, busy = false;
var data = null, versions = [], records = [], recordsByVersion = {};
var members = null;
var detail = null, detailEdit = false, detailCov = {}, detailMembers = null;
var unitIdx = null, unitIdxWait = null, openingNew = false;
var nv = null, rel = null;
var state = { setId: "", tab: "versions", project: "all", status: "all", env: "all", q: "", sort: "smart", riskOnly: false };
var lastSetId = "";
var LOCAL_KEY = "hg.setVersions.set";
var TAB_KEYS = ["versions", "plans", "records"];

function pad(n){ return (n < 10 ? "0" : "") + n; }
function localMinute(d){
  d = d || new Date();
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate())
    + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
}
function idemKey(){
  try{
    if(window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
  }catch(e){ /* 非安全上下文 */ }
  return "sv-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}
function readStoredSet(){
  try{ return localStorage.getItem(LOCAL_KEY) || ""; }catch(e){ return ""; }
}
function storeSet(id){
  try{ localStorage.setItem(LOCAL_KEY, id || ""); }catch(e){ /* 隐私模式忽略 */ }
}
/* AI 只出草稿：打开助手并预填，发送仍由用户确认 */
function aiReady(){ return isAssistantEnabled(); }
function aiDraft(prompt){
  if(!aiReady()){ toast("AI 助手已在个人设置中关闭", "warn"); return; }
  openAssistantWith(prompt, { replace:true });
}
function aiDraftBtn(attr, text){
  return aiReady() ? '<button class="link-btn sv-ai" type="button" ' + attr + '>✦ ' + text + '</button>' : '';
}
function versionAiContext(v){
  var cov = coverageOf(v);
  var names = cov.map(function(c){ return projectName(c.projectId); }).join("、");
  var unready = cov.filter(function(c){ return !c.released && !covReady(c); }).map(function(c){
    if(!Number(c.taskCount)) return projectName(c.projectId) + "（未挂工作项）";
    if(Number(c.blockedCount) > 0) return projectName(c.projectId) + "（" + c.blockedCount + " 个阻塞）";
    return projectName(c.projectId) + "（" + (Number(c.taskCount) - Number(c.doneCount)) + " 项未完成）";
  });
  return { names:names, unready:unready, tasks:covTaskCount(v), done:covDoneCount(v) };
}

/* ==================== 路由与数据 ==================== */

function parseRoute(){
  var raw = String(window.location.hash || "").replace(/^#\/?/, "");
  var qi = raw.indexOf("?");
  if((qi >= 0 ? raw.substring(0, qi) : raw) !== "set-versions") return null;
  var p = new URLSearchParams(qi >= 0 ? raw.substring(qi + 1) : "");
  return { set: p.get("set") || "", tab: p.get("tab") || "" };
}
function setProjects(setId){
  return (rt.reqList || []).filter(function(r){ return r.setId === setId && !r.archivedAt; });
}
function projectById(id){
  for(var i = 0; i < (rt.reqList || []).length; i++) if(rt.reqList[i].id === id) return rt.reqList[i];
  return null;
}
function projectName(id){
  var hit = projectById(id);
  if(hit) return hit.name || id;
  var fromSet = ((data && data.projects) || []).filter(function(p){ return p.id === id; })[0];
  return (fromSet && fromSet.name) || id || "";
}
function isContainer(p){ return !!(p && p.containerKind); }
function writableProjects(setId){ return setProjects(setId).filter(function(p){ return canEditReq(p.id); }); }
function deliverableWritable(setId){
  return writableProjects(setId).filter(function(p){ return !isContainer(p); });
}
/* 版本记录必须挂在一个项目下（编号唯一键、REL 编号、权限断言都按它算），
   但这属于存储宿主，不是业务范围：默认收敛到发布单元——公共容器优先，
   其次同仓库版本线的主项目，最后首个可交付项目；集内有多条版本线时才允许改。
   仓库绑定可在分支页随时改，而分支页只刷新自己的缓存，这里强制回源。 */
function refreshUnitIndex(){
  unitIdxWait = loadRepos(true).then(function(list){
    unitIdx = buildUnitIndex(rt.reqList || [], list || []);
  }).catch(function(){ unitIdx = null; });
  return unitIdxWait;
}
/* 新建抽屉要按最新仓库绑定推导归属：等进入视图时发起的回源落地再开 */
function ensureUnitIndex(){
  return unitIdxWait || refreshUnitIndex();
}
function setProjectOrder(id){
  var list = setProjects(state.setId);
  for(var i = 0; i < list.length; i++) if(list[i].id === id) return i;
  return 999;
}
function hostCandidates(){
  var writable = writableProjects(state.setId), byId = {}, out = [];
  writable.forEach(function(p){ byId[p.id] = p; });
  function order(id){ return setProjectOrder(id); }
  function add(id){
    var p = byId[id];
    if(!p) return;
    for(var i = 0; i < out.length; i++) if(out[i].id === p.id) return;
    out.push(p);
  }
  writable.filter(isContainer).sort(function(a, b){ return order(a.id) - order(b.id); })
    .forEach(function(p){ add(p.id); });
  var inSet = {};
  setProjects(state.setId).forEach(function(p){ inSet[p.id] = 1; });
  var ids = [];
  ((unitIdx && unitIdx.units) || []).forEach(function(u){
    if((u.memberReqIds || []).some(function(id){ return inSet[id]; })) ids.push(u.mainReqId);
  });
  Object.keys((unitIdx && unitIdx.reposByReq) || {}).forEach(function(id){ ids.push(id); });
  ids.sort(function(a, b){ return order(a) - order(b); });
  ids.forEach(add);
  return out;
}
function defaultHost(){
  var cands = hostCandidates();
  if(cands.length) return cands[0];
  var deliverables = deliverableWritable(state.setId);
  return deliverables[0] || writableProjects(state.setId)[0] || null;
}
function sets(){
  return (rt.projectSets || []).filter(function(s){ return !s.archivedAt; });
}
function chooseSetId(requested){
  var list = sets();
  if(requested && list.some(function(s){ return s.id === requested; })) return requested;
  if(lastSetId && list.some(function(s){ return s.id === lastSetId; })) return lastSetId;
  var stored = readStoredSet();
  if(stored && list.some(function(s){ return s.id === stored; })) return stored;
  var withProjects = list.filter(function(s){ return setProjects(s.id).length > 0; })[0];
  return (withProjects || list[0] || {}).id || "";
}

export function enterSetVersionsView(isCurrent){
  host = document.getElementById("setVersionsBody");
  if(!host) return Promise.resolve();
  var route = parseRoute();
  host.innerHTML = '<div class="sv-page">' + UI.skeletonRows(6) + '</div>';
  return loadReqs().then(function(){
    if(isCurrent && !isCurrent()) return null;
    refreshUnitIndex();
    var setId = chooseSetId(route && route.set);
    if(!setId){ renderNoSets(); return null; }
    state.setId = setId;
    lastSetId = setId;
    storeSet(setId);
    if(route && route.tab && TAB_KEYS.indexOf(route.tab) >= 0) state.tab = route.tab;
    if(route && route.set !== setId && route.set){
      try{ history.replaceState(null, "", "#/set-versions?set=" + encodeURIComponent(setId)); }catch(e){ /* 忽略 */ }
    }
    return loadSet(false);
  }).catch(function(ex){
    if(isCurrent && !isCurrent()) return;
    host.innerHTML = '<div class="sv-page"><div class="sv-panel">' + UI.errorState(ex && ex.message || "项目集加载失败") + '</div></div>';
  });
}

export function refreshFromHash(){
  if(document.body.dataset.view !== "set-versions") return;
  var route = parseRoute();
  if(!route) return;
  if(route.tab && TAB_KEYS.indexOf(route.tab) >= 0 && route.tab !== state.tab){
    state.tab = route.tab;
    state.status = "all";
    state.q = "";
    render();
    return;
  }
  if(route.set && route.set !== state.setId){
    state.setId = route.set;
    lastSetId = route.set;
    storeSet(route.set);
    loadSet(false);
  }
}

export function reloadSetVersions(){ if(state.setId) loadSet(true); }

function loadSet(silent){
  var setId = state.setId, current = ++seq;
  if(!silent) host.innerHTML = '<div class="sv-page">' + UI.skeletonRows(6) + '</div>';
  return API.get("/api/project-sets/" + encodeURIComponent(setId) + "/version-release").then(function(res){
    if(current !== seq) return null;
    data = res || {};
    versions = dedupe((data.versions || []).slice());
    recordsByVersion = {};
    var pairs = [];
    return Promise.all(versions.map(function(v){
      return API.get("/api/versions/" + encodeURIComponent(v.versionId) + "/release-records").catch(function(){ return []; });
    })).then(function(lists){
      if(current !== seq) return;
      versions.forEach(function(v, i){
        var list = lists[i] || [];
        recordsByVersion[v.versionId] = list;
        list.forEach(function(r){ pairs.push({ record:r, version:v }); });
      });
      pairs.sort(function(a, b){
        return String(b.record.occurredAt || b.record.recordedAt || "").localeCompare(String(a.record.occurredAt || a.record.recordedAt || ""));
      });
      records = pairs;
      render();
    });
  }).catch(function(ex){
    if(current !== seq) return;
    data = null;
    host.innerHTML = '<div class="sv-page"><div class="sv-panel">' + UI.errorState(ex && ex.message || "版本与发布加载失败") + '</div></div>';
  });
}

function dedupe(rows){
  var seen = {}, out = [];
  rows.forEach(function(r){ if(r && r.versionId && !seen[r.versionId]){ seen[r.versionId] = 1; out.push(r); } });
  out.sort(function(a, b){
    return String(b.updatedAt || b.targetDate || "").localeCompare(String(a.updatedAt || a.targetDate || ""));
  });
  return out;
}

/* ==================== 派生口径 ==================== */

/* 历史版本的发布记录早于覆盖项目表，没有 releaseProjectIds：
   版本级「已发布」即代表覆盖项目整体上线，不能显示成「部分发布 0/N」。 */
function legacyReleasedScope(v){
  var list = recordsByVersion[(v && (v.versionId || v.id)) || ""] || [];
  var scoped = list.some(function(r){
    return r.result === "success" && r.environment === "production"
      && (r.operation === "deploy" || r.operation === "redeploy")
      && r.releaseProjectIds && r.releaseProjectIds.length;
  });
  return ((v && v.versionStatus) || (v && v.status)) === "released" && !scoped;
}
function normalizedCoverage(v, list){
  if(!list || !list.length || !legacyReleasedScope(v)) return list || [];
  return list.map(function(c){
    var copy = {};
    for(var k in c) if(Object.prototype.hasOwnProperty.call(c, k)) copy[k] = c[k];
    copy.released = true;
    return copy;
  });
}
function coverageOf(v){
  var list = normalizedCoverage(v, (v && v.coverageProjects) || []);
  if(list.length) return list;
  /* 旧版单项目版本没有覆盖行：回落到版本所属项目，已发布就视为该项目已发 */
  return [{
    projectId: v.reqId,
    projectName: v.projectName || projectName(v.reqId),
    taskCount: v.taskCount,
    doneCount: v.doneTaskCount,
    blockedCount: 0,
    demandCount: v.demandCount,
    released: v.versionStatus === "released" || !!v.latestReleaseDate
  }];
}
function covTaskCount(v){
  return coverageOf(v).reduce(function(n, c){ return n + (Number(c.taskCount) || 0); }, 0);
}
/* 待完成：普通版本按未完成工作项；部分发布按待补发项目里仍需交付的工作项（每项目至少 1 项），
   与行内「待补发 N 个」保持同一方向，不再因为 versionStatus 已是 released 就整体归零。 */
function pendingTaskCount(v){
  if(v.versionStatus === "closed" || v.versionStatus === "canceled") return 0;
  var cov = coverageOf(v);
  if(v.versionStatus === "released"){
    var remaining = cov.filter(function(c){ return !c.released; });
    if(!remaining.length) return 0;
    return remaining.reduce(function(n, c){ return n + Math.max(Number(c.taskCount) || 0, 1); }, 0);
  }
  return Math.max(0, covTaskCount(v) - covDoneCount(v));
}
function covDoneCount(v){
  return coverageOf(v).reduce(function(n, c){ return n + (Number(c.doneCount) || 0); }, 0);
}
function covDemandCount(v){
  return coverageOf(v).reduce(function(n, c){ return n + (Number(c.demandCount) || 0); }, 0);
}
function releasedCount(v){
  return coverageOf(v).filter(function(c){ return !!c.released; }).length;
}
function covReady(c){
  var tasks = Number(c.taskCount) || 0;
  return tasks > 0 && !(Number(c.blockedCount) > 0) && (Number(c.doneCount) || 0) >= tasks;
}
function readyCount(v){ return coverageOf(v).filter(covReady).length; }
function covBlockedCount(v){
  return coverageOf(v).reduce(function(n, c){ return n + (Number(c.blockedCount) || 0); }, 0);
}
function notReadyCount(v){ return Math.max(0, coverageOf(v).length - readyCount(v)); }
function versionDue(v){
  return String(v.nextPlanAt || v.targetDate || "").slice(0, 10);
}
function todayStr(){
  var d = new Date();
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
/* 待处理：还没收口（进行中/计划中/部分发布），且确实有卡点或已过期；
   已发布/已关闭/已取消不再占「需要处理」的位置。 */
function needsAttention(v){
  var key = statusKey(v);
  if(key === "released" || key === "closed" || key === "canceled") return false;
  if(key === "partial") return true;
  if(covBlockedCount(v) > 0) return true;
  var due = versionDue(v);
  if(due && due < todayStr()) return true;
  return notReadyCount(v) > 0;
}
function statusKey(v){
  if(v.versionStatus === "released" && releasedCount(v) < coverageOf(v).length) return "partial";
  return v.versionStatus;
}
function statusPill(v){
  if(statusKey(v) === "partial") return '<span class="tag tag-warning">部分发布</span>';
  var meta = VERSION_STATUS_META[v.versionStatus] || VERSION_STATUS_META.planned;
  return '<span class="tag ' + meta.tone + '">' + esc(meta.name) + '</span>';
}
function versionLabel(v){
  return (v.versionName || "未命名版本") + (v.projectName ? " · " + v.projectName : "");
}
function versionById(id){
  for(var i = 0; i < versions.length; i++) if(versions[i].versionId === id) return versions[i];
  return null;
}
function plans(){
  /* 集级视图按「版本 + 发布窗口 + 环境」合并：同一窗口下的多条计划只占一行，避免重复行 */
  var rows = (data && data.releasePlans) || [];
  var byKey = {}, order = [];
  rows.forEach(function(p){
    if(!p) return;
    var key = p.versionId ? [p.versionId, p.plannedAt || "", p.environment || ""].join("|") : ("id:" + p.id);
    if(!byKey[key]){ byKey[key] = []; order.push(key); }
    byKey[key].push(p);
  });
  return order.map(function(key){
    var list = byKey[key].slice().sort(function(a, b){ return (Number(b.planNo) || 0) - (Number(a.planNo) || 0); });
    var rep = list[0];
    rep._groupCount = list.length;
    return rep;
  });
}
function recordNo(r){
  return releaseNoText(r.releaseNo) || ("REL-" + String(r.id || "").slice(-6));
}
function recordProjects(r){
  var ids = (r.releaseProjectIds && r.releaseProjectIds.length) ? r.releaseProjectIds : (r.reqId ? [r.reqId] : []);
  return ids.map(projectName);
}
function latestRecord(v){
  var list = recordsByVersion[v.versionId] || [];
  var prod = list.filter(function(r){ return r.result === "success" && r.environment === "production" && r.operation !== "rollback"; });
  return prod[0] || list[0] || null;
}

/* ==================== 渲染：页面 ==================== */

function ensureHost(){
  if(!host) host = document.getElementById("setVersionsBody");
  return !!host;
}

function render(){
  if(!ensureHost()) return;
  /* 集页自带头部主操作，避免与通用「新建」下拉重复 */
  var nw = document.getElementById("newWrap");
  if(nw) nw.hidden = true;
  var versionRows = filteredVersions();
  var planRows = filteredPlans();
  var recordRows = filteredRecords();
  var summary = (data && data.summary) || {};
  host.innerHTML = '<div class="sv-page">'
    + toolbarHTML()
    + kpisHTML(summary)
    + '<div class="sv-callout"><span class="tag tag-primary">建议形态</span>'
    + '<span><b>版本跟着项目集走。</b>1 条版本覆盖多个项目，工作项从各项目挂入，生产发布只写 1 条记录。</span>'
    + '<span class="sv-callout-acts">'
    + '<button class="link-btn" type="button" data-sv-guide>怎么安排先后与发布</button>'
    + '<button class="link-btn" type="button" data-sv-why>与「每项目各建版本」的差别</button>'
    + '</span></div>'
    + tabsHTML()
    + '<div class="sv-panel">'
    +   '<div class="sv-toolbar">' + filtersHTML()
      + (state.tab === "plans" ? '<button class="btn sm primary" type="button" data-sv-new-plan>＋ 新建计划</button>' : "")
      + '</div>'
    +   (state.tab === "versions" ? versionsTableHTML(versionRows)
        : state.tab === "plans" ? plansTableHTML(planRows)
        : recordsTableHTML(recordRows))
    + '</div>'
    + '</div>';
}

function toolbarHTML(){
  var options = sets().map(function(s){
    var count = setProjects(s.id).length;
    return '<option value="' + esc(s.id) + '"' + (s.id === state.setId ? " selected" : "") + '>'
      + esc(s.name) + '（' + count + ' 个项目）</option>';
  }).join("");
  var writable = deliverableWritable(state.setId);
  return '<div class="page-toolbar sv-page-toolbar">'
    + '<span class="sv-set-label">项目集</span>'
    + '<select class="mini-select sv-set-select" data-sv-set aria-label="选择项目集">' + options + '</select>'
    + '<span class="toolbar-meta">' + esc((data && data.summary && data.summary.projectCount) || setProjects(state.setId).length) + ' 个项目 · '
    + versions.length + ' 个版本 · ' + records.length + ' 条发布记录</span>'
    + '<span class="toolbar-right">'
    + (aiReady() ? '<button class="btn sm soft" type="button" data-sv-ai-summary title="让 AI 总结版本进展与发布风险">✦ AI 总结</button>' : '')
    + '<button class="btn sm" type="button" data-sv-refresh title="刷新">刷新</button>'
    + '<button class="btn sm primary" type="button" data-sv-new' + (writable.length ? '' : ' disabled') + ' title="'
    + (writable.length ? '新建一条覆盖多个项目的版本' : '你对集内项目没有写权限') + '">+ 新建版本</button>'
    + '</span></div>';
}

function kpisHTML(summary){
  var active = versions.filter(function(v){
    var key = statusKey(v);
    return key === "active" || key === "partial";
  }).length;
  var pending = versions.reduce(function(n, v){
    return n + pendingTaskCount(v);
  }, 0);
  var items = [
    { key:"projects", k:"集内项目", v:Number(summary.projectCount) || setProjects(state.setId).length, s:"个", hint:"查看集内项目并进入项目驾驶舱" },
    { key:"active", k:"进行中版本", v:active, s:"个", hint:"只看进行中的版本" },
    { key:"pending", k:"待完成工作项", v:pending, s:"项", hint:"含部分发布后仍需补发的项目，先看清卡住的项目" },
    { key:"records", k:"发布记录", v:records.length, s:"条", hint:"查看集内发布记录" }
  ];
  return '<div class="sv-kpis">' + items.map(function(m){
    return '<button class="sv-kpi" type="button" data-sv-kpi="' + m.key + '" title="' + esc(m.hint) + '">'
      + '<span class="sv-kpi-go" aria-hidden="true">查看 ›</span>'
      + '<span class="k">' + m.k + '</span><span class="v">' + m.v + '<span class="s">' + m.s + '</span></span></button>';
  }).join("") + '</div>';
}
function openSetProjects(){
  var refs = ((data && data.projects) || []).filter(function(p){ return !p.container; });
  if(!refs.length){
    refs = setProjects(state.setId).filter(function(p){ return !isContainer(p); }).map(function(p){ return { id:p.id, name:p.name, versionCount:p.versionCount }; });
  }
  var rows = refs.map(function(p){
    return '<button class="sv-proj-row" type="button" data-sv-open-project="' + esc(p.id) + '">'
      + '<span class="sv-strong">' + esc(p.name) + '</span>'
      + '<span class="spacer"></span>'
      + '<span class="sv-sub">' + (Number(p.versionCount) || 0) + ' 个版本</span>'
      + '<span class="sv-go">进入驾驶舱 →</span>'
      + '</button>';
  }).join("");
  openSheet(sheetShell({
    title:"集内项目",
    sub:setName(state.setId) + " · 点项目进入驾驶舱看进度与风险",
    body:'<div class="sv-section"><div class="sv-section-title">项目 · ' + refs.length + '</div>'
      + (rows || '<div class="sv-sub">这个项目集还没有可交付项目</div>') + '</div>',
    foot:'<div class="sheet-foot"><div class="spacer"></div><button class="btn" type="button" data-sv-close>关闭</button></div>'
  }));
}
function drillKpi(kind){
  if(kind === "projects"){ openSetProjects(); return; }
  if(kind === "records"){ setTab("records"); return; }
  state.tab = "versions";
  state.project = "all";
  state.q = "";
  state.riskOnly = false;
  if(kind === "active"){ state.status = "active"; state.sort = "smart"; }
  else { state.status = "all"; state.sort = "readiness"; }
  try{ history.replaceState(null, "", "#/set-versions?set=" + encodeURIComponent(state.setId)); }
  catch(e){ /* 忽略 */ }
  render();
  var panel = host && host.querySelector(".sv-panel");
  if(panel && panel.scrollIntoView){ try{ panel.scrollIntoView({ block:"start", behavior:"smooth" }); }catch(e){ /* 忽略 */ } }
}

function tabsHTML(){
  var tabs = [
    { id:"versions", label:"版本", count:versions.length },
    { id:"plans", label:"发布计划", count:plans().length },
    { id:"records", label:"发布记录", count:records.length }
  ];
  return '<div class="sv-tabs" role="tablist">' + tabs.map(function(t){
    return '<button class="sv-tab' + (state.tab === t.id ? " on" : "") + '" type="button" role="tab" aria-selected="' + (state.tab === t.id) + '" data-sv-tab="' + t.id + '">'
      + t.label + '<span class="cnt">' + t.count + '</span></button>';
  }).join("") + '</div>';
}

function filtersHTML(){
  var html = "";
  if(state.tab === "versions"){
    html += '<select class="mini-select" data-sv-filter="project" aria-label="按覆盖项目筛选"><option value="all">全部覆盖项目</option>'
      + projectOptions().map(function(p){
        return '<option value="' + esc(p.id) + '"' + (state.project === p.id ? " selected" : "") + '>' + esc(p.name) + '</option>';
      }).join("") + '</select>';
    html += statusOptionsHTML();
    html += sortOptionsHTML();
    html += '<label class="sv-check"><input type="checkbox" data-sv-risk' + (state.riskOnly ? " checked" : "") + '> 只看待处理</label>';
  }else if(state.tab === "plans"){
    html += planStatusOptionsHTML();
    html += '<span class="tag tag-ghost">发布窗口跟随版本</span>';
  }else{
    html += envOptionsHTML();
  }
  var ph = state.tab === "plans" ? "搜索计划或版本" : state.tab === "records" ? "搜索记录号、版本或说明" : "搜索版本或覆盖项目";
  html += '<span class="spacer"></span><div class="sv-search">'
    + '<input class="inp" type="search" data-sv-q value="' + esc(state.q) + '" placeholder="' + ph + '" aria-label="搜索">'
    + '</div>';
  return html;
}
function projectOptions(){
  var seen = {}, out = [];
  versions.concat(records.map(function(p){ return p.version; })).forEach(function(v){
    coverageOf(v).forEach(function(c){
      if(c.projectId && !seen[c.projectId]){ seen[c.projectId] = 1; out.push({ id:c.projectId, name:projectName(c.projectId) }); }
    });
  });
  return out.sort(function(a, b){ return String(a.name).localeCompare(String(b.name), "zh-Hans-CN"); });
}
function statusOptionsHTML(){
  var options = [
    ["all", "全部状态"], ["planned", "计划中"], ["active", "进行中"],
    ["partial", "部分发布"], ["released", "已发布"], ["closed", "已关闭"], ["canceled", "已取消"]
  ];
  return '<select class="mini-select" data-sv-filter="status" aria-label="按状态筛选">'
    + options.map(function(o){ return '<option value="' + o[0] + '"' + (state.status === o[0] ? " selected" : "") + '>' + o[1] + '</option>'; }).join("")
    + '</select>';
}
/* 发布计划页签用的是计划状态，和版本状态不是一套值 */
function planStatusOptionsHTML(){
  var options = [
    ["all", "全部状态"], ["draft", planStatusName("draft")], ["ready", planStatusName("ready")],
    ["completed", planStatusName("completed")], ["canceled", planStatusName("canceled")]
  ];
  return '<select class="mini-select" data-sv-filter="status" aria-label="按计划状态筛选">'
    + options.map(function(o){ return '<option value="' + o[0] + '"' + (state.status === o[0] ? " selected" : "") + '>' + o[1] + '</option>'; }).join("")
    + '</select>';
}
function sortOptionsHTML(){
  var options = [
    ["smart", "排序：先看得推进的"], ["target", "排序：计划发布日"],
    ["readiness", "排序：未就绪项目"], ["blocked", "排序：阻塞数"]
  ];
  return '<select class="mini-select" data-sv-filter="sort" aria-label="排序方式">'
    + options.map(function(o){ return '<option value="' + o[0] + '"' + (state.sort === o[0] ? " selected" : "") + '>' + o[1] + '</option>'; }).join("")
    + '</select>';
}
function envOptionsHTML(){
  var options = [["all", "全部环境"], ["production", "生产"], ["staging", "预发布"], ["test", "测试"]];
  return '<select class="mini-select" data-sv-filter="env" aria-label="按环境筛选">'
    + options.map(function(o){ return '<option value="' + o[0] + '"' + (state.env === o[0] ? " selected" : "") + '>' + o[1] + '</option>'; }).join("")
    + '</select>';
}

function cmpDueAsc(a, b){
  var da = versionDue(a), db = versionDue(b);
  if(!da && !db) return 0;
  if(!da) return 1;
  if(!db) return -1;
  return da.localeCompare(db);
}
function filteredVersions(){
  var q = state.q.trim().toLowerCase();
  var rows = versions.filter(function(v){
    var cov = coverageOf(v);
    if(state.project !== "all" && !cov.some(function(c){ return c.projectId === state.project; })) return false;
    if(state.status !== "all" && statusKey(v) !== state.status) return false;
    if(state.riskOnly && !needsAttention(v)) return false;
    if(!q) return true;
    var text = [v.versionName, v.projectName, cov.map(function(c){ return projectName(c.projectId); }).join(" ")].join(" ").toLowerCase();
    var recNo = (recordsByVersion[v.versionId] || []).map(recordNo).join(" ").toLowerCase();
    return text.indexOf(q) >= 0 || recNo.indexOf(q) >= 0;
  });
  var byUpdated = function(a, b){ return String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")); };
  if(state.sort === "target"){
    rows.sort(function(a, b){ return cmpDueAsc(a, b) || byUpdated(a, b); });
  }else if(state.sort === "readiness"){
    rows.sort(function(a, b){ return notReadyCount(b) - notReadyCount(a) || cmpDueAsc(a, b) || byUpdated(a, b); });
  }else if(state.sort === "blocked"){
    rows.sort(function(a, b){ return covBlockedCount(b) - covBlockedCount(a) || cmpDueAsc(a, b) || byUpdated(a, b); });
  }else{
    /* 智能：先看得推进的，同类里计划发布日近的在前，方便决定先后顺序 */
    var order = { active:0, partial:1, planned:2, released:3, closed:4, canceled:5 };
    rows.sort(function(a, b){
      var d = (order[statusKey(a)] == null ? 9 : order[statusKey(a)]) - (order[statusKey(b)] == null ? 9 : order[statusKey(b)]);
      if(d) return d;
      return cmpDueAsc(a, b) || byUpdated(a, b);
    });
  }
  return rows;
}
function filteredPlans(){
  var q = state.q.trim().toLowerCase();
  return plans().filter(function(p){
    if(state.status !== "all" && p.status !== state.status) return false;
    if(!q) return true;
    var text = [releasePlanNo(p), p.name, p.versionNames, p.projectNames, p.environment].join(" ").toLowerCase();
    return text.indexOf(q) >= 0;
  });
}
function filteredRecords(){
  var q = state.q.trim().toLowerCase();
  return records.filter(function(pair){
    var r = pair.record;
    if(state.env !== "all" && r.environment !== state.env) return false;
    if(!q) return true;
    var text = [recordNo(r), pair.version.versionName, r.notes, r.deviationReason, r.executorName].join(" ").toLowerCase();
    return text.indexOf(q) >= 0;
  });
}

/* ==================== 表格 ==================== */

function chipsHTML(v){
  var cov = coverageOf(v);
  var shown = cov.slice(0, 2);
  var rest = cov.length - shown.length;
  return '<span class="sv-chips" title="' + esc(cov.map(function(c){ return projectName(c.projectId); }).join("、")) + '">'
    + shown.map(function(c){
        var name = projectName(c.projectId);
        return '<button class="sv-chip is-link' + (c.released ? " is-released" : "") + '" type="button"'
          + ' data-sv-open-project="' + esc(c.projectId) + '" title="进入 ' + esc(name) + ' 的项目驾驶舱">' + esc(name) + '</button>';
      }).join("")
    + (rest > 0 ? '<span class="sv-chip more">+' + rest + '</span>' : "")
    + '</span>';
}

/* 提测五态：未提测 → 已提测(待接收) → 测试中 → 待回归(有失败/阻塞) → 测试完成
   接收进度只在已提测时作副行提示；提测与测试都不参与发布卡点 */
var TEST_STAGE = {
  UNSUBMITTED:{ name:"未提测", muted:true },
  SUBMITTED:{ name:"已提测" },
  TESTING:{ name:"测试中" },
  REGRESSION_PENDING:{ name:"待回归", tone:"warn" },
  TEST_DONE:{ name:"测试完成", tone:"ok" }
};
function testStageOf(v){
  var stage = v && v.testStage;
  if(TEST_STAGE[stage]) return stage;
  return Number(v && v.testRoundNo) ? "SUBMITTED" : "UNSUBMITTED";
}
function testCellHTML(v){
  var stage = testStageOf(v);
  var meta = TEST_STAGE[stage];
  var round = Number(v && v.testRoundNo) || 0;
  var tip = round ? ("第 " + round + " 轮提测" + (v.testSubmissionNo ? " · " + v.testSubmissionNo : "")) : "尚未发起版本级提测";
  var sub = "", tone = "";
  if(stage === "SUBMITTED"){
    var total = Number(v.testRecipientCount) || 0, got = Number(v.testReceivedCount) || 0;
    if(!total){ sub = "仅留痕，未通知"; }
    else if(got >= total){ sub = "已接收 " + got + "/" + total; tone = "ok"; }
    else { sub = "待接收 " + got + "/" + total; tone = "warn"; }
  } else if(stage === "REGRESSION_PENDING"){
    var f = Number(v.testFailedCount) || 0, b = Number(v.testBlockedCount) || 0, bits = [];
    if(f) bits.push("失败 " + f);
    if(b) bits.push("阻塞 " + b);
    sub = bits.join(" · "); tone = "warn";
  } else if(stage === "TESTING" || stage === "TEST_DONE"){
    var cov = Number(v.testCaseCount) || 0, ex = Number(v.testExecutedCount) || 0;
    if(cov || ex){ sub = "执行 " + ex + "/" + cov; tone = stage === "TEST_DONE" ? "ok" : ""; }
  }
  return '<span class="sv-test' + (meta.muted ? ' muted' : '') + (meta.tone ? ' ' + meta.tone : '') + '" title="' + esc(tip) + '">' + esc(meta.name) + '</span>'
    + (sub ? '<div class="sv-sub' + (tone ? " " + tone : "") + '">' + esc(sub) + '</div>' : "");
}

function versionsTableHTML(rows){
  if(!rows.length){
    if(!versions.length) return emptyHTML("这个项目集还没有版本", "新建一条版本，覆盖本次要一起发布的多个项目", "new");
    if(state.riskOnly) return emptyHTML("没有待处理的版本", "取消「只看待处理」或清除筛选后重试", "reset");
    return emptyHTML("没有匹配的版本", "调整覆盖项目、状态或搜索词后重试", "reset");
  }
  var html = '<div class="tbl-wrap sv-tbl-wrap"><table class="phase-tbl sv-tbl"><colgroup>'
    + '<col style="width:16%"><col style="width:13%"><col style="width:7%"><col style="width:9%"><col style="width:14%"><col style="width:10%"><col style="width:12%"><col style="width:8%"><col style="width:11%">'
    + '</colgroup><thead><tr><th>版本</th><th>覆盖项目</th><th>状态</th><th>范围</th><th>就绪</th><th title="版本级提测最近一轮与测试计划进度：未提测 / 已提测 / 测试中 / 待回归 / 测试完成；单条工作项拖进待测试不计入此列，提测与测试都不卡发布">提测</th><th>计划发布</th><th>发布记录</th><th class="r">操作</th></tr></thead><tbody>';
  rows.forEach(function(v){
    var cov = coverageOf(v);
    var tasks = covTaskCount(v), done = covDoneCount(v);
    var rc = readyCount(v), released = releasedCount(v);
    var hint, hintTone = "";
    if(v.versionStatus === "released"){ hint = released + "/" + cov.length + " 项目已发布"; hintTone = released >= cov.length ? "ok" : "warn"; }
    else if(!tasks){ hint = "尚未挂入工作项"; }
    else { hint = rc + "/" + cov.length + " 项目就绪"; hintTone = rc >= cov.length ? "ok" : "warn"; }
    var pct = tasks ? Math.round(done * 100 / tasks) : 0;
    var latest = latestRecord(v);
    var recHTML = latest
      ? '<span class="mono">' + esc(recordNo(latest)) + '</span><div class="sv-sub">共 ' + (recordsByVersion[v.versionId] || []).length + ' 条</div>'
      : '<span class="muted">—</span>';
    var fullyReleased = v.versionStatus === "released" && released >= cov.length;
    /* 就绪列只留一个信号：已发布给结论，未挂工作项给提示，其余才画进度条 */
    var readyCell;
    if(v.versionStatus === "released"){
      readyCell = '<span class="sv-progress-num">' + released + '/' + cov.length + ' 项目已发布</span>'
        + (released < cov.length ? '<div class="sv-sub warn">待补发 ' + (cov.length - released) + ' 个</div>' : "");
    }else if(!tasks){
      readyCell = '<span class="sv-sub">尚未挂入工作项</span>';
    }else{
      readyCell = '<div class="sv-progress"><span class="bar"><i class="' + (done >= tasks ? "full" : "") + '" style="width:' + pct + '%"></i></span>'
        + '<span class="sv-progress-num">' + done + '/' + tasks + '</span></div>'
        + '<div class="sv-sub ' + hintTone + '">' + esc(hint) + '</div>';
    }
    var planSub = v.nextPlanEnvironment ? esc(releaseEnvironmentName(v.nextPlanEnvironment))
      : v.versionStatus === "released" ? (fullyReleased ? "已发布" : "待补发剩余项目")
      : v.targetDate ? "未排发布计划" : "未排计划";
    html += '<tr class="data" data-sv-row="' + esc(v.versionId) + '">'
      + '<td><button class="link-btn sv-vname" type="button" data-sv-open-version="' + esc(v.versionId) + '" title="打开版本详情页">' + esc(v.versionName) + '</button>'
      + '<div class="sv-sub">' + (cov.length > 1 ? '发布单元版本 · 主项目 ' + esc(projectName(v.reqId)) : '项目版本 · 单项目') + '</div></td>'
      + '<td>' + chipsHTML(v) + '</td>'
      + '<td>' + statusPill(v) + '</td>'
      + '<td class="nowrap">' + tasks + ' 工作项<div class="sv-sub">' + covDemandCount(v) + ' 需求</div></td>'
      + '<td>' + readyCell + '</td>'
      + '<td class="nowrap">' + testCellHTML(v) + '</td>'
      + '<td class="nowrap">' + (v.nextPlanAt ? esc(fmtReleaseTime(v.nextPlanAt).slice(0, 10))
          : v.targetDate ? esc(v.targetDate) : '<span class="muted">—</span>')
      + '<div class="sv-sub">' + planSub + '</div></td>'
      + '<td class="nowrap">' + recHTML + '</td>'
      + '<td class="r"><span class="sv-row-acts">'
      + (fullyReleased
          ? '<button class="btn sm" type="button" data-sv-open-version="' + esc(v.versionId) + '">详情</button>'
          : '<button class="btn sm soft" type="button" data-sv-release="' + esc(v.versionId) + '"'
              + (tasks ? '' : ' title="先在版本里挂入工作项"') + '>' + (released ? "补记发布" : "记录发布") + '</button>')
      + '<button class="btn sm ghost" type="button" data-sv-detail="' + esc(v.versionId) + '" title="覆盖范围与发布记录速览">覆盖</button>'
      + '</span></td></tr>';
  });
  return html + '</tbody></table></div>';
}

function releasePlanNo(p){
  var no = Number(p.planNo) || 0;
  if(no <= 0) return "";
  var s = String(no);
  while(s.length < 3) s = "0" + s;
  return "PL-" + s;
}

function planName(p){
  return String(p.name || "").trim() || ((p.versionNames || p.versionName || "版本") + " " + releaseEnvironmentName(p.environment || "production") + "发布");
}

function plansTableHTML(rows){
  if(!rows.length){
    if(!plans().length) return emptyHTML("这个项目集还没有发布计划", "发布计划在版本的「发布」页排期后生成，也可以从左侧「发布计划」统一新建", "");
    return emptyHTML("没有匹配的发布计划", "调整计划状态或搜索词后重试", "reset");
  }
  var html = '<div class="tbl-wrap sv-tbl-wrap"><table class="phase-tbl sv-tbl"><colgroup>'
    + '<col style="width:22%"><col style="width:23%"><col style="width:18%"><col style="width:14%"><col style="width:11%"><col style="width:8%"><col style="width:4%">'
    + '</colgroup><thead><tr><th>发布计划</th><th>对应版本</th><th>覆盖项目</th><th>发布窗口</th><th>检查</th><th>状态</th><th class="r">操作</th></tr></thead><tbody>';
  rows.forEach(function(p){
    var v = versionById(p.versionId);
    var no = releasePlanNo(p);
    var projects = String(p.projectNames || "").split(" / ").filter(Boolean);
    var verdict = p.checkVerdict === "block" ? '<span class="tag tag-danger">有阻断</span>'
      : p.checkVerdict === "warn" ? '<span class="tag tag-warning">有提醒</span>'
      : p.checkVerdict === "pass" ? '<span class="tag tag-success">就绪</span>'
      : '<span class="tag tag-ghost">未检查</span>';
    var windowText = p.plannedAt ? fmtReleaseTime(p.plannedAt).slice(0, 16) : "未定时间";
    html += '<tr class="data">'
      + '<td><div class="sv-strong">' + esc(no || "计划") + '</div><div class="sv-sub">' + esc(planName(p))
      + (p._groupCount > 1 ? ' · 同期 ' + p._groupCount + ' 条计划' : '') + '</div></td>'
      + '<td>' + (v
          ? '<button class="link-btn sv-vname" type="button" data-sv-open-version="' + esc(v.versionId) + '" title="打开版本详情页">' + esc(v.versionName) + '</button>'
          : '<span>' + esc(p.versionNames || p.versionName || "—") + '</span>')
      + '<div class="sv-sub">' + esc(releaseEnvironmentName(p.environment)) + '</div></td>'
      + '<td><span class="sv-chips" title="' + esc(projects.join("、")) + '">'
      + (projects.length ? projects.slice(0, 2).map(function(n){ return '<span class="sv-chip">' + esc(n) + '</span>'; }).join("") : '<span class="muted">—</span>')
      + (projects.length > 2 ? '<span class="sv-chip more">+' + (projects.length - 2) + '</span>' : "")
      + '</span></td>'
      + '<td class="nowrap">' + esc(windowText) + '</td>'
      + '<td>' + verdict + '</td>'
      + '<td>' + planStatusTagHTML(p.status) + '</td>'
      + '<td class="r"><button class="btn sm" type="button" data-sv-plan="' + esc(p.id) + '">查看</button></td>'
      + '</tr>';
  });
  return html + '</tbody></table></div>';
}

function recordsTableHTML(rows){
  if(!rows.length) return emptyHTML("没有匹配的发布记录", "调整环境或搜索词后重试", "reset");
  var html = '<div class="tbl-wrap sv-tbl-wrap"><table class="phase-tbl sv-tbl"><colgroup>'
    + '<col style="width:17%"><col style="width:21%"><col style="width:18%"><col style="width:12%"><col style="width:14%"><col style="width:10%"><col style="width:8%">'
    + '</colgroup><thead><tr><th>发布记录</th><th>版本</th><th>覆盖项目</th><th>执行人</th><th>发布时间</th><th>偏差</th><th class="r">操作</th></tr></thead><tbody>';
  rows.forEach(function(pair){
    var r = pair.record, v = pair.version;
    var names = recordProjects(r);
    var deviated = !!r.deviationReason || r.coverage === "partial" || (r.releaseProjectIds && r.releaseProjectIds.length && coverageOf(v).length > r.releaseProjectIds.length);
    html += '<tr class="data">'
      + '<td><div class="mono sv-strong">' + esc(recordNo(r)) + '</div><div class="sv-sub">' + esc(releaseEnvironmentName(r.environment)) + ' · ' + esc(r.result === "success" ? "成功" : r.result === "failed" ? "失败" : r.result || "—") + '</div></td>'
      + '<td><button class="link-btn sv-vname" type="button" data-sv-open-version="' + esc(v.versionId) + '" title="打开版本详情页">' + esc(v.versionName) + '</button>'
      + '<div class="sv-sub">1 个版本 · ' + names.length + ' 个项目</div></td>'
      + '<td><span class="sv-chips" title="' + esc(names.join("、")) + '">'
      + (names.length ? names.slice(0, 2).map(function(n){ return '<span class="sv-chip">' + esc(n) + '</span>'; }).join("") : '<span class="muted">—</span>')
      + (names.length > 2 ? '<span class="sv-chip more">+' + (names.length - 2) + '</span>' : "")
      + '</span></td>'
      + '<td class="nowrap">' + esc(r.executorName || r.executorUserId || "—") + '</td>'
      + '<td class="nowrap">' + esc(fmtReleaseTime(r.occurredAt)) + '</td>'
      + '<td>' + (deviated ? '<span class="tag tag-warning">含偏差</span>' : '<span class="tag tag-success">无偏差</span>') + '</td>'
      + '<td class="r"><button class="btn sm" type="button" data-sv-record="' + esc(r.id) + '" data-sv-record-version="' + esc(v.versionId) + '">查看</button></td>'
      + '</tr>';
  });
  return html + '</tbody></table></div>';
}

function emptyHTML(title, text, action){
  var act = action === "reset" ? '<button class="btn sm" type="button" data-sv-reset>清除筛选</button>'
    : action === "new" ? '<button class="btn sm primary" type="button" data-sv-new>+ 新建版本</button>' : '';
  return '<div class="sv-empty"><div class="sv-empty-ico">◆</div><div class="sv-strong">' + esc(title) + '</div><div class="sv-sub">' + esc(text) + '</div>'
    + act + '</div>';
}

/* ==================== 抽屉 ==================== */

function ensureLayer(){
  if(layer && layer.parentNode) return layer;
  layer = document.createElement("div");
  layer.className = "modal-layer side";
  layer.id = "setVerLayer";
  document.body.appendChild(layer);
  layer.addEventListener("click", onLayerClick);
  layer.addEventListener("change", onLayerChange);
  layer.addEventListener("input", onLayerInput);
  return layer;
}
function openSheet(html, focusSel){
  ensureLayer();
  layer.innerHTML = html;
  UI.openModal(layer, focusSel);
}
function closeSheet(){
  if(layer) UI.closeModal(layer);
}
function sheetShell(o){
  return '<div class="sheet sv-sheet" role="dialog" aria-modal="true" aria-label="' + esc(o.title) + '">'
    + '<div class="sheet-head"><div class="sv-sheet-head"><h2>' + esc(o.title) + '</h2>'
    + (o.sub ? '<p class="desc">' + esc(o.sub) + '</p>' : '')
    + '</div><button class="icon-btn sm" type="button" data-sv-close aria-label="关闭">✕</button></div>'
    + '<div class="sheet-body">' + o.body + '</div>'
    + (o.foot || '')
    + '</div>';
}

function openWhy(){
  var rows = [
    ["一次 12 月发布", "20 个项目各建 1 条版本、各写 1 条发布记录", "1 条版本、1 条发布记录，覆盖 20 个项目"],
    ["安排先后", "在 20 个项目版本之间来回比较", "一页看覆盖项目与整体门禁，只排一个窗口"],
    ["范围选择", "逐个项目挑版本，容易漏项", "勾选覆盖项目，工作项从各项目挂入同一版本"],
    ["发布记录", "每个项目一个 REL 号，事后对不上", "一条 REL，偏差单独记录"],
    ["统计口径", "项目内各算一遍", "版本只算一次，项目页看本项目贡献"],
    ["权限", "沿用项目级写权限，逐项目过滤", "按覆盖项目各自的写权限控制勾选，只读项目不可改"],
    ["独立发版", "支持", "保留项目版本作为例外（如热修）"],
    ["落地方式", "—", "版本仍存主项目 + version_project 覆盖表，放宽同项目校验"]
  ];
  openSheet(sheetShell({
    title:"为什么版本跟着项目集走",
    sub:"从「每项目各建」到「一条版本覆盖一个发布单元」",
    body:'<div class="sv-why">'
      + '<div class="sv-why-nums">'
      + '<div class="box"><div class="k">现状 · 每项目各建版本</div><div class="v">20</div><div class="s">条版本 · 20 条发布记录</div></div>'
      + '<div class="arrow">→</div>'
      + '<div class="box new"><div class="k">建议 · 发布单元级版本</div><div class="v">1</div><div class="s">条版本 · 1 条记录 · 覆盖 20 个项目</div></div>'
      + '</div>'
      + '<div class="sv-why-scroll"><table class="sv-cmp"><thead><tr><th>维度</th><th>现状：每项目各建版本</th><th>建议：发布单元级版本</th></tr></thead><tbody>'
      + rows.map(function(r){
          return '<tr><td>' + esc(r[0]) + '</td><td>' + esc(r[1]) + '</td><td>' + esc(r[2]) + '</td></tr>';
        }).join("")
      + '</tbody></table></div>'
      + '<div class="sv-alert info"><span><b>推荐：</b>版本仍存在主项目（或拆分容器）下，另建「覆盖项目」关系；工作项、需求、测试计划从覆盖项目挂入同一版本。一次生产发布只写一条发布记录，部分发布记偏差。热修仍可建单项目版本，作为例外保留。</span></div>'
      + '</div>',
    foot:'<div class="sheet-foot"><div class="spacer"></div><button class="btn" type="button" data-sv-close>关闭</button>'
      + '<button class="btn primary" type="button" data-sv-close>知道了</button></div>'
  }));
}

/* ---- 新建版本 ---- */

/* 计划页签就地新建：走与其他入口相同的 4 步向导，保存/取消后回到本页 */
function openNewPlan(){
  if(!deliverableWritable(state.setId).length){ toast("你对集内项目没有写权限，无法新建发布计划", "warn"); return; }
  import("./plan-wizard.js").then(function(m){ m.openPlanWizard({ from:"set-versions" }); })
    .catch(function(ex){ toast(ex && ex.message || "打不开新建计划向导", "bad"); });
}

function openNewVersion(){
  if(openingNew) return;
  if(!writableProjects(state.setId).length){ toast("你对集内项目没有写权限，无法新建版本", "warn"); return; }
  openingNew = true;
  ensureUnitIndex().then(function(){
    openingNew = false;
    if(document.body.dataset.view !== "set-versions") return;
    var writable = writableProjects(state.setId);
    if(!writable.length){ toast("你对集内项目没有写权限，无法新建版本", "warn"); return; }
    var owner = defaultHost();
    if(!owner){ toast("集内没有可写项目，无法新建版本", "warn"); return; }
    var deliverables = writable.filter(function(p){ return !isContainer(p); });
    nv = { ownerId:owner.id, ownerOpen:false, cov:{}, name:"", start:"", target:"", desc:"", error:"" };
    deliverables.forEach(function(p){ nv.cov[p.id] = true; });
    if(!isContainer(owner)) nv.cov[owner.id] = true;
    renderNewSheet();
  });
}
function renderNewSheet(){
  var writable = writableProjects(state.setId);
  var deliverables = writable.filter(function(p){ return !isContainer(p); });
  var readonly = setProjects(state.setId).filter(function(p){ return !isContainer(p) && !canEditReq(p.id); });
  var owner = projectById(nv.ownerId);
  var cands = hostCandidates();
  var canSwitch = cands.length > 1;
  var ownerOpts = cands.filter(function(p){ return !owner || p.id !== owner.id; });
  if(owner) ownerOpts.unshift(owner);
  var ownerOptsHTML = ownerOpts.map(function(p){
    return '<option value="' + esc(p.id) + '"' + (p.id === nv.ownerId ? " selected" : "") + '>' + esc(p.name) + (isContainer(p) ? "（公共容器）" : "") + '</option>';
  }).join("");
  var ownerBar = '<div class="sv-owner-bar">'
    + '<span class="sv-owner-k">版本归属</span>'
    + '<b>' + esc(owner ? owner.name : "—") + '</b>'
    + (isContainer(owner) ? '<span class="tag tag-ghost">公共容器</span>' : '<span class="tag tag-ghost">主项目</span>')
    + '<span class="sv-sub">版本编号与发布记录记在它名下，建好后不可更改</span>'
    + (canSwitch ? '<span class="spacer"></span><button class="link-btn" type="button" data-sv-nv-own-toggle>' + (nv.ownerOpen ? "收起" : "更改") + '</button>' : '')
    + '</div>';
  var ownerEdit = canSwitch && nv.ownerOpen
    ? '<div class="field"><label for="svNvOwner">版本归属项目 <span class="sv-sub">集内有多条版本线，选择这条版本的编号与发布记录记在哪个项目下</span></label>'
      + '<select id="svNvOwner" data-sv-nv-owner>' + ownerOptsHTML + '</select></div>'
    : '';
  var rows = deliverables.map(function(p){
    var checked = !!nv.cov[p.id] || (!isContainer(owner) && p.id === nv.ownerId);
    var locked = !isContainer(owner) && p.id === nv.ownerId;
    return '<label class="sv-pick-row' + (locked ? " is-locked" : "") + '">'
      + '<input type="checkbox" data-sv-nv-cov="' + esc(p.id) + '"' + (checked ? " checked" : "") + (locked ? " disabled" : "") + '>'
      + '<span class="sv-pick-name">' + esc(p.name) + '</span>'
      + (locked ? '<span class="tag tag-ghost">主项目</span>' : '')
      + '<span class="spacer"></span><span class="sv-sub">' + (Number(p.taskCount) || 0) + ' 工作项</span></label>';
  }).join("");
  var readRows = readonly.map(function(p){
    return '<label class="sv-pick-row is-readonly"><input type="checkbox" disabled>'
      + '<span class="sv-pick-name">' + esc(p.name) + '</span><span class="spacer"></span>'
      + '<span class="tag tag-ghost">只读，无写权限</span></label>';
  }).join("");
  var count = nvCoverage().length;
  var body = '<div class="alert info sv-alert"><span><b>只创建 1 条版本记录。</b>勾选本次发布覆盖哪些项目；工作项与需求之后从各自项目挂入这个版本。</span></div>'
    + '<div class="sv-nv-own">' + ownerBar + ownerEdit + '</div>'
    + '<div class="form-grid">'
    + '<div class="field full"><label for="svNvName">版本名称 <span class="req">*</span></label>'
    + '<input id="svNvName" type="text" maxlength="40" value="' + esc(nv.name) + '" placeholder="例如：2026.12 联合版"></div>'
    + '<div class="field"><label for="svNvStart">计划开始日期</label><input id="svNvStart" type="date" value="' + esc(nv.start) + '"></div>'
    + '<div class="field"><label for="svNvTarget">计划发布日</label><input id="svNvTarget" type="date" value="' + esc(nv.target) + '"></div>'
    + '<div class="field full"><label>覆盖项目 <span class="sv-sub">' + (isContainer(owner) ? "公共容器只承接版本，不作为交付项目" : "主项目会自动包含") + '</span></label>'
    + '<div class="sv-pick-group">'
    + '<div class="sv-pick-head"><span>' + esc(setName(state.setId)) + ' · 发布单元</span>'
    + '<span class="sv-sub">默认全选，可取消不参与本次发布的项目</span>'
    + '<span class="spacer"></span>'
    + '<span class="sv-pick-acts">'
    + '<button class="link-btn" type="button" data-sv-nv-all>全选</button>'
    + '<button class="link-btn" type="button" data-sv-nv-none>全不选</button>'
    + (isContainer(owner) ? '' : '<button class="link-btn" type="button" data-sv-nv-main>仅主项目</button>')
    + '</span></div>'
    + (rows || '<div class="sv-empty-inline">集内没有可交付项目</div>') + readRows + '</div></div>'
    + '<div class="field full"><label for="svNvDesc">版本说明（选填） ' + aiDraftBtn('data-sv-ai="nv-desc"', 'AI 起草') + '</label>'
    + '<textarea id="svNvDesc" maxlength="500" placeholder="一句话说明本次发布的主题，例如：商户门户迁移至新收银台">' + esc(nv.desc) + '</textarea></div>'
    + '</div>'
    + '<div class="sv-note">创建后版本状态为「计划中」；在版本详情里可继续调整覆盖项目。版本归属建好后不可更改，发布记录、回滚与统计以整条版本为单位。</div>';
  var foot = '<div class="sheet-foot"><div class="hint">覆盖 <b data-sv-nv-count>' + count + '</b> 个项目 · 将创建 1 条版本</div>'
    + '<div class="spacer"></div><button class="btn" type="button" data-sv-close>取消</button>'
    + '<button class="btn primary" type="button" data-sv-nv-save' + (count ? '' : ' disabled') + '>创建版本</button></div>';
  openSheet(sheetShell({ title:"新建发布单元版本", sub:setName(state.setId) + " · 1 条版本覆盖多个项目", body:body, foot:foot }), "#svNvName");
}
function setName(id){
  var hit = sets().filter(function(s){ return s.id === id; })[0];
  return (hit && hit.name) || "项目集";
}
function syncNvInputs(){
  if(!nv) return;
  var name = layer.querySelector("#svNvName"), owner = layer.querySelector("#svNvOwner");
  var start = layer.querySelector("#svNvStart"), target = layer.querySelector("#svNvTarget"), desc = layer.querySelector("#svNvDesc");
  if(name) nv.name = name.value;
  if(owner) nv.ownerId = owner.value;
  if(start) nv.start = start.value;
  if(target) nv.target = target.value;
  if(desc) nv.desc = desc.value;
}
function nvCoverage(){
  var owner = projectById(nv.ownerId);
  var ids = Object.keys(nv.cov).filter(function(id){ return nv.cov[id]; });
  if(owner && !isContainer(owner) && ids.indexOf(owner.id) < 0) ids.push(owner.id);
  return ids.filter(function(id){
    var p = projectById(id);
    return p && !isContainer(p);
  });
}
function saveNewVersion(){
  syncNvInputs();
  var name = String(nv.name || "").trim();
  if(!name){ toast("请填写版本名称", "warn"); focusField("#svNvName"); return; }
  if(!nv.ownerId){ toast("版本归属项目缺失，请关闭后重新打开", "warn"); return; }
  var coverage = nvCoverage();
  if(!coverage.length){ toast("请至少保留 1 个覆盖项目", "warn"); return; }
  if(busy) return;
  busy = true;
  var btn = layer.querySelector("[data-sv-nv-save]");
  if(btn){ btn.disabled = true; btn.textContent = "创建中…"; }
  API.post("/api/versions", {
    reqId: nv.ownerId,
    name: name,
    description: String(nv.desc || "").trim() || null,
    startDate: nv.start || null,
    targetDate: nv.target || null,
    status: "planned",
    projectIds: coverage
  }).then(function(v){
    busy = false;
    closeSheet();
    toast("已创建版本「" + (v && v.name || name) + "」· 覆盖 " + coverage.length + " 个项目", "fs");
    if(v && v.id) state.tab = "versions";
    loadSet(true);
  }).catch(function(ex){
    busy = false;
    if(btn){ btn.disabled = false; btn.textContent = "创建版本"; }
    toast(ex && ex.message || "创建版本失败", "bad");
  });
}
function focusField(sel){
  var el = layer && layer.querySelector(sel);
  if(el){ try{ el.focus(); }catch(e){ /* noop */ } }
}

/* ---- 版本详情 ---- */

function openDetail(versionId){
  var v = versionById(versionId);
  if(!v){ toast("版本已不可见，请刷新", "warn"); return; }
  detail = null; detailEdit = false; detailCov = {}; detailMembers = null;
  openSheet(sheetShell({ title:v.versionName, sub:"正在加载版本范围…", body:UI.skeletonRows(4) }));
  Promise.all([
    API.get("/api/versions/" + encodeURIComponent(versionId)),
    /* 相关人员是增强信息：失败只隐藏该段，不影响版本范围与发布记录 */
    API.get("/api/versions/" + encodeURIComponent(versionId) + "/members").catch(function(){ return null; })
  ]).then(function(rs){
    var full = rs[0];
    detail = full || {};
    detailMembers = rs[1] || null;
    detail.coverageProjects = (detail.coverageProjects && detail.coverageProjects.length)
      ? normalizedCoverage(detail, detail.coverageProjects)
      : coverageOf(v);
    renderDetailSheet();
  }).catch(function(ex){
    closeSheet();
    toast(ex && ex.message || "版本详情加载失败", "bad");
  });
}
function detailStatus(){
  var v = detail || {};
  var cov = detail.coverageProjects || [];
  var released = cov.filter(function(c){ return c.released; }).length;
  if(v.status === "released" && released < cov.length) return { key:"partial", label:"部分发布", tone:"tag-warning" };
  var meta = VERSION_STATUS_META[v.status] || VERSION_STATUS_META.planned;
  return { key:v.status, label:meta.name, tone:meta.tone };
}
function detailMembersHTML(){
  var m = detailMembers;
  if(!m) return "";
  var seen = {}, people = [];
  ["manual", "owners", "testers"].forEach(function(k){
    (m[k] || []).forEach(function(r){
      var key = r.userId || ("n:" + (r.userName || ""));
      if(seen[key]) return;
      seen[key] = 1;
      people.push({ name: r.userName || r.userId || "未知成员", kind: k });
    });
  });
  var total = m.totalCount != null ? Number(m.totalCount) : people.length;
  if(!total && !people.length){
    return '<div class="sv-section"><div class="sv-section-title">相关人员 · 0</div>'
      + '<div class="sv-sub">暂无相关人员；工作项负责人与提测收件人会自动出现，可在完整版本页添加并提醒。</div></div>';
  }
  var chips = people.map(function(p){
    var tag = p.kind === "owners" ? "负责人" : p.kind === "testers" ? "测试" : "";
    return '<span class="sv-member-chip' + (p.kind === "owners" ? " owner" : "") + '" title="' + esc(p.name) + '">'
      + esc(p.name) + (tag ? '<span class="sv-member-tag">' + tag + '</span>' : '') + '</span>';
  }).join("");
  var more = people.length > 20 ? '<span class="sv-sub">等 ' + people.length + ' 人</span>' : "";
  return '<div class="sv-section"><div class="sv-section-title">相关人员 · ' + total + '</div>'
    + '<div class="sv-member-chips">' + chips + more + '</div></div>';
}
function renderDetailSheet(){
  var v = detail || {};
  var cov = v.coverageProjects || [];
  var tasks = cov.reduce(function(n, c){ return n + (Number(c.taskCount) || 0); }, 0);
  var done = cov.reduce(function(n, c){ return n + (Number(c.doneCount) || 0); }, 0);
  var demands = cov.reduce(function(n, c){ return n + (Number(c.demandCount) || 0); }, 0);
  var released = cov.filter(function(c){ return c.released; }).length;
  var ready = cov.filter(covReady).length;
  var st = detailStatus();
  var list = recordsByVersion[v.id] || [];
  var canEdit = canEditReq(v.reqId) && !v.contentLocked && (v.status === "planned" || v.status === "active") && !detailEdit;
  var banner;
  if(v.status === "released" && released >= cov.length){
    banner = '<div class="alert ok sv-alert"><span><b>已发布</b>：' + cov.length + ' 个覆盖项目均已随发布记录上线。</span></div>';
  }else if(v.status === "released"){
    var left = cov.filter(function(c){ return !c.released; }).map(function(c){ return projectName(c.projectId); });
    banner = '<div class="alert warn sv-alert"><span><b>部分发布</b>：未包含 ' + esc(left.join("、")) + '。再次发布只补剩余项目，不新建版本。</span></div>';
  }else{
    var bad = cov.filter(function(c){ return !covReady(c); });
    if(!tasks) banner = '<div class="alert warn sv-alert"><span><b>还没有挂入工作项</b>：先在各项目把工作项挂入这个版本，再记录发布。</span></div>';
    else if(!bad.length) banner = '<div class="alert ok sv-alert"><span><b>整体就绪</b>：' + cov.length + ' 个覆盖项目均无阻塞，可整版发布。</span></div>';
    else banner = '<div class="alert warn sv-alert"><span><b>整体未就绪</b>：' + bad.map(function(c){
      var n = projectName(c.projectId);
      if(!Number(c.taskCount)) return esc(n) + " 待规划范围";
      if(Number(c.blockedCount) > 0) return esc(n) + " " + c.blockedCount + " 个阻塞";
      return esc(n) + " " + ((Number(c.taskCount) || 0) - (Number(c.doneCount) || 0)) + " 项未完成";
    }).join("；") + '。可整版发布但记偏差，或先补完再发。</span></div>';
  }
  var covByPid = {};
  cov.forEach(function(c){ covByPid[c.projectId] = c; });
  /* 调整范围时列出集内全部可交付项目：未覆盖的项目显示「将加入/不包含」，不必先退出再加。 */
  var editList = detailEdit
    ? setProjects(state.setId).filter(function(p){ return !isContainer(p); }).map(function(p){ return { projectId:p.id }; })
    : cov.map(function(c){ return { projectId:c.projectId }; });
  var covRows = editList.map(function(item){
    var pid = item.projectId;
    var c = covByPid[pid];
    var p = projectById(pid);
    var checked = detailEdit ? !!detailCov[pid] : !!(c && c.released);
    var mainTag = pid === v.reqId ? ' <span class="tag tag-ghost">主项目</span>' : "";
    if(detailEdit){
      var canPick = canEditReq(pid) && !(p && p.id === v.reqId);
      if(!c){
        return '<label class="sv-cov-row edit">'
          + '<input type="checkbox" data-sv-cov-toggle="' + esc(pid) + '"' + (checked ? " checked" : "") + (canPick ? "" : " disabled") + '>'
          + '<span class="sv-cov-name">' + esc(projectName(pid)) + mainTag + '</span>'
          + '<span class="spacer"></span>'
          + '<span class="sv-sub">未在本次范围 · 当前 ' + (Number(p && p.taskCount) || 0) + ' 工作项</span>'
          + (canPick ? '<span class="tag ' + (checked ? "tag-primary" : "tag-ghost") + '">' + (checked ? "将加入" : "不包含") + '</span>'
              : '<span class="tag tag-ghost">只读</span>')
          + '</label>';
      }
      return '<label class="sv-cov-row edit">'
        + '<input type="checkbox" data-sv-cov-toggle="' + esc(pid) + '"' + (checked ? " checked" : "") + (canPick ? "" : " disabled") + '>'
        + '<span class="sv-cov-name">' + esc(projectName(pid)) + mainTag + '</span>'
        + '<span class="spacer"></span>'
        + (c.released ? '<span class="tag tag-success">已发布</span>' : canPick ? '' : '<span class="tag tag-ghost">只读</span>')
        + '</label>';
    }
    var t = Number(c.taskCount) || 0, d = Number(c.doneCount) || 0;
    var pct = t ? Math.round(d * 100 / t) : 0;
    var gate = c.released ? '<span class="tag tag-success">已发布</span>'
      : !t ? '<span class="tag tag-ghost">待规划</span>'
      : Number(c.blockedCount) > 0 ? '<span class="tag tag-danger">' + c.blockedCount + ' 阻塞</span>'
      : covReady(c) ? '<span class="tag tag-primary">就绪</span>'
      : '<span class="tag tag-warning">未完成</span>';
    return '<button class="sv-cov-row is-link" type="button" data-sv-open-project="' + esc(c.projectId) + '" title="进入 ' + esc(projectName(c.projectId)) + ' 的项目驾驶舱">'
      + '<span class="sv-cov-name">' + esc(projectName(c.projectId)) + mainTag + '</span>'
      + '<span class="sv-progress"><span class="bar"><i class="' + (t && d >= t ? "full" : "") + '" style="width:' + pct + '%"></i></span>'
      + '<span class="sv-progress-num">' + d + '/' + t + '</span></span>'
      + '<span class="sv-sub">' + (Number(c.demandCount) || 0) + ' 需求</span>'
      + '<span class="spacer"></span>' + gate
      + '<span class="sv-go" aria-hidden="true">进入 ›</span>'
      + '</button>';
  }).join("");
  var actions = [];
  actions.push('<button class="btn" type="button" data-sv-open-version="' + esc(v.id) + '">打开完整版本页</button>');
  if(canEdit) actions.push('<button class="btn soft" type="button" data-sv-cov-edit>调整范围</button>');
  if(detailEdit){
    actions = ['<button class="btn" type="button" data-sv-cov-cancel>取消</button>',
      '<button class="btn primary" type="button" data-sv-cov-save>保存范围</button>'];
  }else if(v.canPublish && v.status !== "released"){
    actions.push(tasks
      ? '<button class="btn primary" type="button" data-sv-release="' + esc(v.id) + '">记录发布</button>'
      : '<button class="btn" type="button" disabled title="先在版本里挂入工作项">记录发布</button>');
  }else if(v.status === "released" && released < cov.length){
    actions.push('<button class="btn soft" type="button" data-sv-release="' + esc(v.id) + '">补记发布</button>');
  }
  var recHTML = list.length
    ? '<div class="sv-section"><div class="sv-section-title">发布记录 · ' + list.length + ' 条</div>'
      + list.slice(0, 5).map(function(r){
          return '<button class="sv-rec-row" type="button" data-sv-record="' + esc(r.id) + '" data-sv-record-version="' + esc(v.id) + '">'
            + '<span class="mono">' + esc(recordNo(r)) + '</span>'
            + '<span>' + esc(releaseEnvironmentName(r.environment)) + '</span>'
            + '<span class="sv-sub">' + esc(fmtReleaseTime(r.occurredAt)) + '</span>'
            + '<span class="spacer"></span>'
            + (r.result === "success" ? '<span class="tag tag-success">成功</span>' : '<span class="tag tag-danger">失败</span>')
            + '</button>';
        }).join("")
      + (list.length > 5 ? '<div class="sv-sub">仅显示最近 5 条，完整记录见列表</div>' : "")
      + '</div>'
    : "";
  var latestNo = list.length ? recordNo(list[0]) : "";
  var body = '<div class="sv-meta-grid">'
    + '<div><div class="sv-meta-k">状态</div><div class="sv-meta-v"><span class="tag ' + st.tone + '">' + esc(st.label) + '</span></div></div>'
    + '<div><div class="sv-meta-k">计划发布</div><div class="sv-meta-v">' + esc(v.targetDate || "未定") + '</div></div>'
    + '<div><div class="sv-meta-k">版本形态</div><div class="sv-meta-v">' + (cov.length > 1 ? "发布单元版本" : "项目版本") + '</div></div>'
    + '<div><div class="sv-meta-k">主项目</div><div class="sv-meta-v">' + esc(projectName(v.reqId)) + '</div></div>'
    + '<div><div class="sv-meta-k">覆盖项目</div><div class="sv-meta-v">' + cov.length + ' 个</div></div>'
    + '<div><div class="sv-meta-k">版本范围</div><div class="sv-meta-v">' + tasks + ' 工作项 · ' + demands + ' 需求</div></div>'
    + '<div><div class="sv-meta-k">就绪</div><div class="sv-meta-v">' + ready + '/' + cov.length + ' 项目</div></div>'
    + '<div><div class="sv-meta-k">发布记录</div><div class="sv-meta-v mono">' + esc(latestNo || "—") + '</div></div>'
    + '</div>'
    + banner
    + '<div class="sv-section"><div class="sv-section-title">覆盖项目 · ' + cov.length + '</div>'
    + (covRows || '<div class="sv-sub">尚未设置覆盖项目</div>') + '</div>'
    + detailMembersHTML()
    + (v.description ? '<div class="sv-section"><div class="sv-section-title">版本说明</div><div class="sv-desc">' + esc(v.description) + '</div></div>' : "")
    + recHTML
    + '<div class="sv-note">' + (v.contentLocked
        ? '已有成功正式发布，版本范围只读；后续只补记未发布项目。'
        : '版本只算一次：项目页只显示本项目贡献，集页显示整版本进度；移出项目不删除其历史工作项。')
    + '</div>';
  var picked = Object.keys(detailCov).filter(function(id){
    var p = projectById(id);
    return detailCov[id] && p && !isContainer(p);
  }).length;
  var foot = '<div class="sheet-foot"><div class="hint">' + (detailEdit
      ? '覆盖 ' + picked + ' 个项目 · 只调整覆盖范围，不删除工作项'
      : '发布记录与统计以整条版本为单位') + '</div>'
    + '<div class="spacer"></div>' + actions.join("") + '</div>';
  openSheet(sheetShell({
    title:v.name,
    sub:setName(state.setId) + " · " + (cov.length > 1 ? "发布单元版本" : "项目版本") + " · " + cov.length + " 个覆盖项目"
      + (v.targetDate ? " · " + v.targetDate : ""),
    body:body, foot:foot
  }));
}
function saveCoverage(){
  if(!detail) return;
  var ids = Object.keys(detailCov).filter(function(id){
    var p = projectById(id);
    return detailCov[id] && p && !isContainer(p);
  });
  if(!ids.length){ toast("请至少保留 1 个覆盖项目", "warn"); return; }
  var owner = projectById(detail.reqId);
  if(owner && !isContainer(owner) && ids.indexOf(detail.reqId) < 0) ids.push(detail.reqId);
  if(busy) return;
  busy = true;
  var btn = layer.querySelector("[data-sv-cov-save]");
  if(btn){ btn.disabled = true; btn.textContent = "保存中…"; }
  API.put("/api/versions/" + encodeURIComponent(detail.id), {
    reqId: detail.reqId,
    name: detail.name,
    description: detail.description || null,
    startDate: detail.startDate || null,
    targetDate: detail.targetDate || null,
    status: detail.status === "active" ? "active" : "planned",
    revision: detail.revision,
    projectIds: ids
  }).then(function(){
    busy = false;
    toast("已更新覆盖范围 · " + ids.length + " 个项目", "fs");
    closeSheet();
    loadSet(true);
  }).catch(function(ex){
    busy = false;
    if(btn){ btn.disabled = false; btn.textContent = "保存范围"; }
    toast(ex && ex.message || "保存范围失败", "bad");
  });
}

/* ---- 记录发布 ---- */

function openRelease(versionId){
  var v = versionById(versionId);
  if(!v){ toast("版本已不可见，请刷新", "warn"); return; }
  var cov = coverageOf(v);
  var unreleased = cov.filter(function(c){ return !c.released; });
  if(!unreleased.length){ toast("该版本覆盖项目均已发布，无需补记", "warn"); return; }
  rel = {
    versionId: versionId,
    selected: {},
    time: localMinute(),
    env: "production",
    executor: "",
    deviation: "",
    notes: "",
    tasks: [],
    members: [],
    loading: true,
    error: ""
  };
  unreleased.forEach(function(c){ rel.selected[c.projectId] = true; });
  openSheet(sheetShell({ title:"记录发布 · " + v.versionName, sub:"正在加载版本范围与执行人…", body:UI.skeletonRows(4) }));
  var wsId = rt.currentWs && rt.currentWs.id;
  Promise.all([
    API.get("/api/release-plan-tasks", { versionIds:versionId }).catch(function(){ return []; }),
    members ? Promise.resolve(members) : (wsId ? API.get("/api/workspaces/" + encodeURIComponent(wsId) + "/members").catch(function(){ return []; }) : Promise.resolve([]))
  ]).then(function(res){
    rel.loading = false;
    rel.tasks = res[0] || [];
    rel.members = (res[1] || []).map(function(m){
      return { id:m.userId, name:m.displayName || m.username || m.userId };
    });
    if(!members) members = rel.members;
    var me = rt.currentUser && rt.currentUser.id;
    rel.executor = rel.members.some(function(m){ return m.id === me; }) ? me : ((rel.members[0] || {}).id || "");
    renderReleaseSheet();
  }).catch(function(ex){
    rel.loading = false;
    rel.error = ex && ex.message || "加载失败";
    renderReleaseSheet();
  });
}
function releaseCoverage(){
  var v = versionById(rel.versionId);
  return v ? coverageOf(v) : [];
}
function releaseSelectedIds(){
  return Object.keys(rel.selected).filter(function(id){ return rel.selected[id]; });
}
function releaseTasks(){
  var ids = releaseSelectedIds();
  return rel.tasks.filter(function(t){ return ids.indexOf(t.reqId) >= 0; });
}
function memberOptionsHTML(){
  var me = rt.currentUser || {};
  var list = rel.members.slice();
  if(me.id && !list.some(function(m){ return m.id === me.id; })) list.unshift({ id:me.id, name:me.displayName || me.username || me.id });
  return list.map(function(m){
    return '<option value="' + esc(m.id) + '"' + (rel.executor === m.id ? " selected" : "") + '>' + esc(m.name) + '</option>';
  }).join("");
}
function envSelectHTML(){
  return [["production", "生产"], ["staging", "预发布"], ["test", "测试"]].map(function(e){
    return '<option value="' + e[0] + '"' + (rel.env === e[0] ? " selected" : "") + '>' + e[1] + '</option>';
  }).join("");
}
function renderReleaseSheet(){
  var v = versionById(rel.versionId);
  if(!v) return;
  var cov = releaseCoverage();
  var unreleased = cov.filter(function(c){ return !c.released; });
  var rows = cov.map(function(c){
    var isReleased = !!c.released;
    var checked = !!rel.selected[c.projectId];
    var ready = covReady(c);
    return '<label class="sv-pick-row' + (isReleased ? " is-locked" : "") + '">'
      + '<input type="checkbox" data-sv-rel-cov="' + esc(c.projectId) + '"' + (checked ? " checked" : "") + (isReleased ? " disabled" : "") + '>'
      + '<span class="sv-pick-name">' + esc(projectName(c.projectId)) + '</span>'
      + '<span class="sv-sub">' + (Number(c.doneCount) || 0) + '/' + (Number(c.taskCount) || 0) + ' 工作项</span>'
      + '<span class="spacer"></span>'
      + (isReleased ? '<span class="tag tag-success">已发布</span>' : ready ? '<span class="tag tag-primary">就绪</span>' : '<span class="tag tag-warning">未完成</span>')
      + '</label>';
  }).join("");
  var tasks = releaseTasks();
  var prior = (recordsByVersion[v.versionId] || []).some(function(r){
    return r.result === "success" && r.environment === "production" && r.operation !== "rollback";
  });
  var body = '<div class="alert info sv-alert"><span><b>一次生产发布只写 1 条发布记录。</b>未勾选的项目保留在版本上，记为「部分发布」，后续只补剩余项目。</span></div>'
    + '<div class="sv-meta-grid">'
    + '<div><div class="sv-meta-k">版本</div><div class="sv-meta-v">' + esc(v.versionName) + '</div></div>'
    + '<div><div class="sv-meta-k">计划窗口</div><div class="sv-meta-v">' + esc(v.targetDate || "未定") + '</div></div>'
    + '<div><div class="sv-meta-k">待发布项目</div><div class="sv-meta-v">' + unreleased.length + ' 个</div></div>'
    + '<div><div class="sv-meta-k">将写入</div><div class="sv-meta-v mono">1 条生产记录</div></div>'
    + '</div>'
    + '<div class="sv-section"><div class="sv-section-title sv-row">本次发布包含的项目'
    + '<span class="spacer"></span>'
    + '<button class="link-btn" type="button" data-sv-rel-ready>只选就绪</button>'
    + '<button class="link-btn" type="button" data-sv-rel-all>全选待发布</button></div>'
    + '<div class="sv-pick-group">' + (rows || '<div class="sv-empty-inline">没有覆盖项目</div>') + '</div></div>'
    + '<div class="sv-release-summary" data-sv-rel-summary>' + releaseSummaryHTML() + '</div>'
    + '<div class="form-grid">'
    + '<div class="field"><label for="svRelTime">发布时间</label><input id="svRelTime" type="datetime-local" value="' + esc(rel.time) + '"></div>'
    + '<div class="field"><label for="svRelEnv">环境</label><select id="svRelEnv">' + envSelectHTML() + '</select></div>'
    + '<div class="field"><label for="svRelOwner">实际执行人</label><select id="svRelOwner">' + memberOptionsHTML() + '</select></div>'
    + '<div class="field"><label for="svRelNotes">发布说明（选填） ' + aiDraftBtn('data-sv-ai="rel-notes"', 'AI 起草') + '</label><input id="svRelNotes" type="text" maxlength="500" value="' + esc(rel.notes) + '" placeholder="例如：本次上线新收银台与对账规则"></div>'
    + '<div class="field full"><label for="svRelDev">偏差说明 <span class="req">*</span> <span class="sv-sub">未关联计划或含未就绪项目时必须写明</span> ' + aiDraftBtn('data-sv-ai="rel-dev"', 'AI 起草') + '</label>'
    + '<textarea id="svRelDev" maxlength="1000" placeholder="例如：商户门户未随发，待 12-15 单独补发">' + esc(rel.deviation) + '</textarea></div>'
    + '</div>'
    + '<div class="sv-note">确认后只新增 1 条发布记录，并把本次包含的项目标记为已发布；不会为每个项目各写一条。'
    + (prior ? '该版本已有成功生产记录，本次仍记为「部署」；若需重部署/回滚请到版本工作台。' : '') + '</div>';
  var foot = '<div class="sheet-foot"><div class="hint">已选 <b data-sv-rel-count>' + releaseSelectedIds().length + '</b> / ' + unreleased.length + ' 个项目 · 将登记 <b data-sv-rel-task-count>' + tasks.length + '</b> 个工作项</div>'
    + '<div class="spacer"></div><button class="btn" type="button" data-sv-close>取消</button>'
    + '<button class="btn primary" type="button" data-sv-rel-save' + (releaseSelectedIds().length && tasks.length ? '' : ' disabled') + '>确认记录</button></div>';
  openSheet(sheetShell({ title:"记录发布 · " + v.versionName, sub:"一次生产发布 = 1 条发布记录", body:body, foot:foot }));
}
function releaseSummaryHTML(){
  var cov = releaseCoverage();
  var selected = releaseSelectedIds();
  var unready = cov.filter(function(c){ return selected.indexOf(c.projectId) >= 0 && !c.released && !covReady(c); });
  var tasks = releaseTasks();
  var notDone = tasks.filter(function(t){ return t.boardColumn !== "done"; });
  var parts = [];
  if(selected.length < cov.filter(function(c){ return !c.released; }).length) parts.push("部分发布：未勾选的项目会保留在版本上");
  if(unready.length) parts.push("含未就绪项目：" + unready.map(function(c){ return projectName(c.projectId); }).join("、"));
  if(notDone.length) parts.push(notDone.length + " 个工作项未完成或完成日晚于发布时间");
  if(!tasks.length) parts.push("所选项目还没有挂入版本的工作项");
  if(!parts.length) return '<div class="alert ok sv-alert"><span><b>范围就绪</b>：所选项目均有工作项且无阻塞。</span></div>';
  return '<div class="alert warn sv-alert"><span><b>记录事实前请确认</b>：' + esc(parts.join("；")) + '。仍可记录，但必须填写偏差说明。</span></div>';
}
function syncReleaseInputs(){
  if(!rel) return;
  var time = layer.querySelector("#svRelTime"), env = layer.querySelector("#svRelEnv");
  var owner = layer.querySelector("#svRelOwner"), notes = layer.querySelector("#svRelNotes"), dev = layer.querySelector("#svRelDev");
  if(time) rel.time = time.value;
  if(env) rel.env = env.value;
  if(owner) rel.executor = owner.value;
  if(notes) rel.notes = notes.value;
  if(dev) rel.deviation = dev.value;
}
function refreshReleaseSummary(){
  var box = layer && layer.querySelector("[data-sv-rel-summary]");
  if(box) box.innerHTML = releaseSummaryHTML();
  var count = layer && layer.querySelector("[data-sv-rel-count]");
  if(count) count.textContent = releaseSelectedIds().length;
  var taskCount = layer && layer.querySelector("[data-sv-rel-task-count]");
  if(taskCount) taskCount.textContent = releaseTasks().length;
  var btn = layer && layer.querySelector("[data-sv-rel-save]");
  if(btn) btn.disabled = !(releaseSelectedIds().length && releaseTasks().length);
}
function saveRelease(){
  syncReleaseInputs();
  if(busy || !rel) return;
  var relVersionId = rel.versionId, relEnv = rel.env;
  var selected = releaseSelectedIds();
  if(!selected.length){ toast("请至少选择 1 个项目", "warn"); return; }
  var tasks = releaseTasks();
  if(!tasks.length){ toast("所选项目还没有挂入版本的工作项，先在工作项页补齐", "warn"); return; }
  if(!rel.executor){ toast("请选择实际执行人", "warn"); return; }
  if(!rel.time){ toast("请填写发布时间", "warn"); return; }
  var at = new Date(rel.time);
  if(isNaN(at.getTime())){ toast("发布时间格式不正确", "warn"); return; }
  if(at.getTime() > Date.now() + 60000){ toast("发布时间不能晚于当前时间；记录的是已经发生的事", "warn"); return; }
  var dev = String(rel.deviation || "").trim();
  if(!dev){ toast("未关联计划或含未就绪项目时必须填写偏差说明", "warn"); focusField("#svRelDev"); return; }
  var cov = releaseCoverage();
  var names = selected.map(projectName);
  var fullCoverage = selected.length >= cov.filter(function(c){ return !c.released; }).length;
  var remaining = cov.filter(function(c){ return !c.released && selected.indexOf(c.projectId) < 0; });
  var body = {
    planId: null,
    occurredAt: at.toISOString(),
    environment: rel.env,
    targetKeys: names,
    coverage: fullCoverage ? "full" : "partial",
    operation: "deploy",
    executorUserId: rel.executor,
    actualTaskIds: tasks.map(function(t){ return t.id; }),
    releaseProjectIds: selected,
    deviationReason: dev
  };
  busy = true;
  var btn = layer.querySelector("[data-sv-rel-save]");
  if(btn){ btn.disabled = true; btn.textContent = "预览中…"; }
  var base = "/api/versions/" + encodeURIComponent(rel.versionId);
  API.post(base + "/release-preview", body).then(function(preview){
    if(!preview || !preview.scopeToken) throw new Error("预览未返回范围令牌，不能确认");
    if(!preview.canPublish){
      var why = (preview.warnings || []).concat(preview.notices || []).slice(0, 3).join("；");
      throw { userMessage:why || "预览未通过：请检查发布范围与偏差说明" };
    }
    if(btn) btn.textContent = "记录中…";
    return API.post(base + "/release", Object.assign({}, body, {
      result: "success",
      notes: String(rel.notes || "").trim() || null,
      planRevision: preview.planRevision == null ? null : preview.planRevision,
      scopeToken: preview.scopeToken,
      idempotencyKey: idemKey()
    }));
  }).then(function(record){
    busy = false;
    closeSheet();
    var env = (record && record.environment) || relEnv;
    /* 只有生产且本次覆盖全部待发布项目，才收口成一个可对外确认的版本；
       部分发布仍留在本页补记，staging/test 不产生交付说明 */
    var deliverable = "production" === env && fullCoverage;
    var msg = "发布已记录：" + releaseEnvironmentName(env) + " · 成功（"
      + (remaining.length ? "还剩 " + remaining.length + " 个项目未发布；" : "")
      + "事实已保存，不可修改）";
    if(deliverable){
      UI.toastAction(msg, "去确认交付说明", function(){
        import("./delivery.js").then(function(m){
          m.openDeliveryNote((record && record.versionId) || relVersionId, (record && record.id) || "");
        }).catch(function(){ toast("打不开交付说明", "bad"); });
      }, "fs", 12000);
    }else{
      toast(msg, "fs");
    }
    state.tab = "versions";
    loadSet(true);
    window.dispatchEvent(new CustomEvent("ds:delivery-changed", { detail:{ reqId: record && record.reqId } }));
  }).catch(function(ex){
    busy = false;
    if(btn){ btn.disabled = false; btn.textContent = "确认记录"; }
    var msg = (ex && (ex.userMessage || ex.message)) || "保存失败，请稍后重试";
    toast(msg, "bad");
  });
}

/* ---- AI 草稿：只预填提示词，发送仍由用户确认 ---- */

function aiDraftNewDesc(){
  syncNvInputs();
  var ids = nvCoverage();
  var names = ids.map(function(id){
    var p = projectById(id);
    return projectName(id) + "（" + (Number(p && p.taskCount) || 0) + " 工作项）";
  }).join("、");
  aiDraft("请为项目集「" + setName(state.setId) + "」的新版本起草一句版本说明（30 字以内，不要编造具体功能）：覆盖项目 " + (names || "无")
    + (nv.target ? "；计划发布日 " + nv.target : "") + "。只输出说明文本。");
}
function aiDraftRelease(kind){
  syncReleaseInputs();
  var v = versionById(rel.versionId) || {};
  var ctx = versionAiContext(v);
  var selectedIds = releaseSelectedIds();
  var selected = selectedIds.map(projectName);
  if(kind === "dev"){
    var notIncluded = releaseCoverage().filter(function(c){
      return !c.released && selectedIds.indexOf(c.projectId) < 0;
    }).map(function(c){ return projectName(c.projectId); });
    aiDraft("请为版本「" + (v.versionName || "") + "」的这次生产发布起草偏差说明（客观，80 字以内，不要编造）："
      + "未就绪项目：" + (ctx.unready.join("、") || "无")
      + "；本次未包含：" + (notIncluded.join("、") || "无")
      + "；本次包含：" + (selected.join("、") || "无") + "。说明原因与后续补发计划。");
    return;
  }
  aiDraft("请为版本「" + (v.versionName || "") + "」的这次" + releaseEnvironmentName(rel.env) + "发布起草发布说明（40 字以内，不要编造具体功能）："
    + "覆盖项目 " + (selected.join("、") || "无")
    + "；工作项 " + ctx.tasks + " 个、已完成 " + ctx.done + " 个。只输出说明文本。");
}
function aiSummaryPrompt(){
  var unready = [];
  versions.forEach(function(v){
    if(["released", "closed", "canceled"].indexOf(v.versionStatus) >= 0) return;
    coverageOf(v).forEach(function(c){
      if(!covReady(c)) unready.push(projectName(c.projectId));
    });
  });
  unready = unready.filter(function(n, i, arr){ return arr.indexOf(n) === i; }).slice(0, 8);
  aiDraft("请总结项目集「" + setName(state.setId) + "」的版本与发布情况："
    + setProjects(state.setId).length + " 个项目、" + versions.length + " 个版本、" + records.length + " 条发布记录"
    + (unready.length ? "；未就绪项目：" + unready.join("、") : "；当前没有未就绪项目")
    + "。指出发布风险，并给出 3 条下一步建议；不要编造未提供的数据。");
}

/* ---- 发布记录详情 ---- */

function openRecord(versionId, recordId){
  var v = versionById(versionId);
  var list = (recordsByVersion[versionId] || []).filter(function(r){ return r.id === recordId; });
  var r = list[0];
  if(!r){
    records.some(function(pair){
      if(pair.record.id === recordId){ r = pair.record; v = pair.version; return true; }
      return false;
    });
  }
  if(!r){ toast("发布记录已不可见", "warn"); return; }
  var names = recordProjects(r);
  var items = r.items || [];
  var body = '<div class="sv-meta-grid">'
    + '<div><div class="sv-meta-k">发布记录</div><div class="sv-meta-v mono">' + esc(recordNo(r)) + '</div></div>'
    + '<div><div class="sv-meta-k">版本</div><div class="sv-meta-v">' + esc(v ? v.versionName : r.versionName || "—") + '</div></div>'
    + '<div><div class="sv-meta-k">环境</div><div class="sv-meta-v">' + esc(releaseEnvironmentName(r.environment)) + '</div></div>'
    + '<div><div class="sv-meta-k">发布时间</div><div class="sv-meta-v">' + esc(fmtReleaseTime(r.occurredAt)) + '</div></div>'
    + '<div><div class="sv-meta-k">实际执行人</div><div class="sv-meta-v">' + esc(r.executorName || r.executorUserId || "—") + '</div></div>'
    + '<div><div class="sv-meta-k">覆盖项目</div><div class="sv-meta-v">' + names.length + ' 个</div></div>'
    + '</div>'
    + '<div class="sv-section"><div class="sv-section-title">覆盖项目</div><div class="sv-chips">'
    + (names.length ? names.map(function(n){ return '<span class="sv-chip">' + esc(n) + '</span>'; }).join("") : '<span class="muted">—</span>')
    + '</div></div>'
    + (r.deviationReason ? '<div class="alert warn sv-alert"><span><b>偏差：</b>' + esc(r.deviationReason) + '</span></div>'
        : '<div class="alert ok sv-alert"><span><b>无偏差</b>：本次未记录计划偏离。</span></div>')
    + (r.notes ? '<div class="sv-section"><div class="sv-section-title">发布说明</div><div class="sv-desc">' + esc(r.notes) + '</div></div>' : "")
    + (r.failureReason ? '<div class="alert bad sv-alert"><span><b>失败原因：</b>' + esc(r.failureReason) + '</span></div>' : "")
    + '<div class="sv-section"><div class="sv-section-title">实际工作项 · ' + items.length + '</div>'
    + (items.length
        ? '<div class="sv-item-list">' + items.slice(0, 30).map(function(i){
            return '<div class="sv-item-row"><span class="sv-item-no mono">' + esc(i.itemNoText || i.taskItemNo || "") + '</span>'
              + '<span class="sv-item-title">' + esc(i.title || i.taskTitle || i.taskId) + '</span>'
              + '<span class="spacer"></span><span class="tag tag-ghost">' + esc(i.disposition || "—") + '</span></div>';
          }).join("") + (items.length > 30 ? '<div class="sv-sub">仅显示前 30 条</div>' : '') + '</div>'
        : '<div class="sv-sub">本次未登记工作项（如回滚记录）</div>')
    + '</div>'
    + '<div class="sv-note">发布记录是不可变事实；后续修改请新增记录或到版本工作台处理。</div>';
  openSheet(sheetShell({ title:"发布记录 " + recordNo(r), sub:(v ? v.versionName + " · " : "") + names.length + " 个项目", body:body,
    foot:'<div class="sheet-foot"><div class="spacer"></div><button class="btn" type="button" data-sv-close>关闭</button>'
      + (v ? '<button class="btn soft" type="button" data-sv-open-version="' + esc(v.versionId) + '">打开版本</button>' : '')
      + '</div>' }));
}

/* ---- 导航 ---- */

function goSet(id){
  if(!id || id === state.setId) return;
  state.setId = id;
  state.project = "all"; state.status = "all"; state.env = "all"; state.q = "";
  state.sort = "smart"; state.riskOnly = false;
  lastSetId = id;
  storeSet(id);
  try{ history.pushState(null, "", "#/set-versions?set=" + encodeURIComponent(id) + (state.tab !== "versions" ? "&tab=" + state.tab : "")); }
  catch(e){ window.location.hash = "#/set-versions?set=" + encodeURIComponent(id); }
  loadSet(false);
}
function openProjectCockpit(projectId){
  if(!projectId) return;
  closeSheet();
  rt.managerProjectId = projectId;
  showView("project");
}
function openVersionPage(versionId){
  var v = versionById(versionId);
  var h = "#/version?id=" + encodeURIComponent(versionId) + (v && v.reqId ? "&reqId=" + encodeURIComponent(v.reqId) : "");
  /* 带上来源与项目集，详情页「版本」返回能回到这里而不是版本列表 */
  h += "&from=set-versions";
  if(state.setId) h += "&set=" + encodeURIComponent(state.setId);
  try{ history.pushState(null, "", h); }
  catch(e){ window.location.hash = h; }
  showView("version");
}
function openPlan(planId){
  var p = plans().filter(function(x){ return x.id === planId; })[0];
  if(!p) return;
  var v = versionById(p.versionId);
  var reqId = (v && v.reqId) || p.reqId || "";
  closeSheet();
  import("./release.js").then(function(m){
    m.openReleasePage({ id:p.versionId, reqId:reqId, planId:p.id, tab:"plan",
      from:"set-versions", set:state.setId });
  }).catch(function(ex){ toast(ex && ex.message || "打不开发布计划", "bad"); });
}

/* ==================== 事件 ==================== */

function onLayerClick(e){
  if(e.target.closest("[data-sv-close]") || e.target === layer){ closeSheet(); return; }
  var layerProj = e.target.closest("[data-sv-open-project]");
  if(layerProj){ openProjectCockpit(layerProj.dataset.svOpenProject); return; }
  var ai = e.target.closest("[data-sv-ai]");
  if(ai){
    var kind = ai.getAttribute("data-sv-ai");
    if(kind === "nv-desc") aiDraftNewDesc();
    else if(kind === "rel-notes" || kind === "rel-dev") aiDraftRelease(kind === "rel-dev" ? "dev" : "notes");
    return;
  }
  if(nv && e.target.closest("[data-sv-nv-all]")){
    syncNvInputs();
    writableProjects(state.setId).filter(function(p){ return !isContainer(p); }).forEach(function(p){ nv.cov[p.id] = true; });
    renderNewSheet();
    return;
  }
  if(nv && (e.target.closest("[data-sv-nv-none]") || e.target.closest("[data-sv-nv-main]"))){
    syncNvInputs();
    Object.keys(nv.cov).forEach(function(id){ nv.cov[id] = false; });
    var own = projectById(nv.ownerId);
    if(own && !isContainer(own)) nv.cov[own.id] = true;
    renderNewSheet();
    return;
  }
  if(nv && e.target.closest("[data-sv-nv-own-toggle]")){
    syncNvInputs();
    nv.ownerOpen = !nv.ownerOpen;
    renderNewSheet();
    return;
  }
  if(e.target.closest("[data-sv-nv-save]")){ saveNewVersion(); return; }
  if(rel && e.target.closest("[data-sv-rel-all]")){
    syncReleaseInputs();
    releaseCoverage().forEach(function(c){ if(!c.released) rel.selected[c.projectId] = true; });
    renderReleaseSheet();
    return;
  }
  if(rel && e.target.closest("[data-sv-rel-ready]")){
    syncReleaseInputs();
    var ready = releaseCoverage().filter(function(c){ return !c.released && covReady(c); });
    if(!ready.length){ toast("没有已就绪的项目；可全选待发布并填写偏差说明", "warn"); return; }
    releaseCoverage().forEach(function(c){ rel.selected[c.projectId] = !c.released && covReady(c); });
    renderReleaseSheet();
    return;
  }
  if(e.target.closest("[data-sv-cov-edit]")){
    detailEdit = true; detailCov = {};
    (detail.coverageProjects || []).forEach(function(c){ detailCov[c.projectId] = true; });
    renderDetailSheet();
    return;
  }
  if(e.target.closest("[data-sv-cov-cancel]")){ detailEdit = false; renderDetailSheet(); return; }
  if(e.target.closest("[data-sv-cov-save]")){ saveCoverage(); return; }
  if(e.target.closest("[data-sv-rel-save]")){ saveRelease(); return; }
  var ov = e.target.closest("[data-sv-open-version]");
  if(ov){ closeSheet(); openVersionPage(ov.dataset.svOpenVersion); return; }
  var relBtn = e.target.closest("[data-sv-release]");
  if(relBtn){ closeSheet(); openRelease(relBtn.dataset.svRelease); return; }
  var rec = e.target.closest("[data-sv-record]");
  if(rec){ openRecord(rec.dataset.svRecordVersion, rec.dataset.svRecord); return; }
}
function onLayerChange(e){
  if(detail && detailEdit && e.target.matches("[data-sv-cov-toggle]")){
    detailCov[e.target.dataset.svCovToggle] = e.target.checked;
    var bodyEl = layer.querySelector(".sheet-body");
    var scrollTop = bodyEl ? bodyEl.scrollTop : 0;
    renderDetailSheet();
    var nextBody = layer.querySelector(".sheet-body");
    if(nextBody) nextBody.scrollTop = scrollTop;
    return;
  }
  if(rel && e.target.matches("[data-sv-rel-cov]")){
    rel.selected[e.target.dataset.svRelCov] = e.target.checked;
    refreshReleaseSummary();
    return;
  }
  if(rel && (e.target.id === "svRelEnv")){
    syncReleaseInputs();
    return;
  }
  if(nv && e.target.matches("[data-sv-nv-owner]")){
    syncNvInputs();
    var owner = projectById(nv.ownerId);
    if(owner && !isContainer(owner)) nv.cov[owner.id] = true;
    renderNewSheet();
    return;
  }
  if(nv && e.target.matches("[data-sv-nv-cov]")){
    nv.cov[e.target.dataset.svNvCov] = e.target.checked;
    var count = layer.querySelector("[data-sv-nv-count]");
    if(count) count.textContent = nvCoverage().length;
    var save = layer.querySelector("[data-sv-nv-save]");
    if(save) save.disabled = !nvCoverage().length;
    return;
  }
}
function onLayerInput(e){
  if(nv && (e.target.id === "svNvName" || e.target.id === "svNvStart" || e.target.id === "svNvTarget" || e.target.id === "svNvDesc")){
    syncNvInputs();
    return;
  }
  if(rel && (e.target.id === "svRelDev" || e.target.id === "svRelNotes" || e.target.id === "svRelTime")){
    syncReleaseInputs();
  }
}

function onHostClick(e){
  var kpi = e.target.closest("[data-sv-kpi]");
  if(kpi){ drillKpi(kpi.dataset.svKpi); return; }
  var proj = e.target.closest("[data-sv-open-project]");
  if(proj){ openProjectCockpit(proj.dataset.svOpenProject); return; }
  if(e.target.closest("[data-sv-why]")){ openWhy(); return; }
  if(e.target.closest("[data-sv-guide]")){ showView("version-guide"); return; }
  if(e.target.closest("[data-sv-ai-summary]")){ aiSummaryPrompt(); return; }
  var tab = e.target.closest("[data-sv-tab]");
  if(tab){ setTab(tab.dataset.svTab); return; }
  if(e.target.closest("[data-sv-refresh]")){ loadSet(true); return; }
  if(e.target.closest("[data-sv-new]")){ openNewVersion(); return; }
  if(e.target.closest("[data-sv-new-plan]")){ openNewPlan(); return; }
  if(e.target.closest("[data-sv-reset]")){
    state.project = "all"; state.status = "all"; state.env = "all"; state.q = "";
    state.sort = "smart"; state.riskOnly = false;
    render(); return;
  }
  var detailBtn = e.target.closest("[data-sv-detail]");
  if(detailBtn){ openDetail(detailBtn.dataset.svDetail); return; }
  var openBtn = e.target.closest("[data-sv-open-version]");
  if(openBtn){ openVersionPage(openBtn.dataset.svOpenVersion); return; }
  var releaseBtn = e.target.closest("[data-sv-release]");
  if(releaseBtn){ openRelease(releaseBtn.dataset.svRelease); return; }
  var planBtn = e.target.closest("[data-sv-plan]");
  if(planBtn){ openPlan(planBtn.dataset.svPlan); return; }
  var recBtn = e.target.closest("[data-sv-record]");
  if(recBtn){ openRecord(recBtn.dataset.svRecordVersion, recBtn.dataset.svRecord); return; }
  var openVer = e.target.closest("[data-sv-open-version]");
  if(openVer){ openVersionPage(openVer.dataset.svOpenVersion); return; }
  /* 整行单击直接进版本详情页；覆盖范围速览保留在行内「覆盖」按钮 */
  var row = e.target.closest("tr[data-sv-row]");
  if(row && !e.target.closest("button,a,input,select,label")){ openVersionPage(row.dataset.svRow); return; }
  var goProjects = e.target.closest("[data-sv-go-projects]");
  if(goProjects){ showView("projects"); return; }
}
function onHostChange(e){
  var setSel = e.target.closest("[data-sv-set]");
  if(setSel){ goSet(setSel.value); return; }
  if(e.target.closest("[data-sv-risk]")){
    state.riskOnly = !!e.target.checked;
    render();
    return;
  }
  var f = e.target.closest("[data-sv-filter]");
  if(f){
    state[f.dataset.svFilter] = f.value;
    render();
  }
}
function onHostInput(e){
  if(e.target.matches("[data-sv-q]")){
    state.q = e.target.value;
    render();
    var input = host.querySelector("[data-sv-q]");
    if(input){
      input.focus();
      try{ input.setSelectionRange(input.value.length, input.value.length); }catch(err){ /* search 类型可能不支持 */ }
    }
  }
}
function setTab(tab){
  if(TAB_KEYS.indexOf(tab) < 0) return;
  state.tab = tab;
  state.q = "";
  /* 版本状态与计划状态不是一套值，切页签必须回到「全部」 */
  state.status = "all";
  try{ history.replaceState(null, "", "#/set-versions?set=" + encodeURIComponent(state.setId) + (tab !== "versions" ? "&tab=" + tab : "")); }
  catch(e){ /* 忽略 */ }
  render();
}

function renderNoSets(){
  if(!host) return;
  host.innerHTML = '<div class="sv-page"><div class="sv-panel sv-no-sets">'
    + '<div class="sv-empty"><div class="sv-empty-ico">◆</div>'
    + '<div class="sv-strong">还没有项目集</div>'
    + '<div class="sv-sub">先在「项目」里建立项目集，版本才能按发布单元统一管理。</div>'
    + '<button class="btn sm primary" type="button" data-sv-go-projects>去项目列表</button>'
    + '</div></div></div>';
}

/* 全局委托只挂一次：静态视图被替换后仍能响应 */
if(typeof document !== "undefined"){
  document.addEventListener("click", function(e){
    if(document.body.dataset.view !== "set-versions" || !host) return;
    if(!host.contains(e.target)) return;
    onHostClick(e);
  });
  document.addEventListener("change", function(e){
    if(document.body.dataset.view !== "set-versions" || !host) return;
    if(!host.contains(e.target)) return;
    onHostChange(e);
  });
  document.addEventListener("input", function(e){
    if(document.body.dataset.view !== "set-versions" || !host) return;
    if(!host.contains(e.target)) return;
    onHostInput(e);
  });
  document.addEventListener("keydown", function(e){
    if(document.body.dataset.view !== "set-versions" || !host) return;
    if(e.key === "Escape" && e.target && e.target.matches("[data-sv-q]") && state.q){
      e.preventDefault();
      state.q = "";
      render();
      var input = host.querySelector("[data-sv-q]");
      if(input) input.focus();
    }
  });
  window.addEventListener("ds:delivery-changed", function(){
    if(document.body.dataset.view === "set-versions" && state.setId) loadSet(true);
  });
}
