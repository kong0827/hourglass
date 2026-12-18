/* views/set-versions · 项目集级版本与发布（#/set-versions?set=）
   未带 ?set= 时默认「全部项目集」，汇总所有可见项目的版本与发布；
   看具体项目集时一条版本覆盖集内多个项目，一次生产发布只写一条记录，部分发布记偏差。 */

import { API } from "../core/api.js";
import { showProjectCockpit, showView } from "../core/router.js";
import { canEditReq, rt } from "../core/state.js";
import { UI, esc, toast } from "../core/ui.js";
import { icon } from "../core/icons.js";
import { openTaskDrawer } from "../core/task-drawer.js";
import { openAssistantLazy, readAiPref } from "../core/ai-entry.js";
import { loadReqs } from "./board.js";
import {
  VERSION_STATUS_META, fmtReleaseTime, planStatusName, planStatusTone,
  planStatusTagHTML, releaseEnvironmentName, releaseNoText, taskVersionIds, colName
} from "../lib/format.js";
import { buildUnitIndex, loadRepos } from "../lib/release-units.js";
import { bindVersionNameSuggestion, loadVersionNames } from "../lib/version-name.js";

var host = null, layer = null, seq = 0, busy = false;
var data = null, versions = [], records = [], recordsByVersion = {};
/* 发布记录拉取失败的版本：不能把「拉不到」当「没有」，legacy 全量已发兜底对这些版本禁用 */
var recordErrors = {}, recRetrying = {};
var detail = null, detailEdit = false, detailCov = {}, detailMembers = null;
var unitIdx = null, unitIdxWait = null, openingNew = false;
var nv = null;
var emptyOpen = false, revealVersionId = "";
var pendingTaskMap = {}, pendingSeq = 0;
var state = { setId: "", tab: "versions", project: "all", status: "all", env: "all", q: "", sort: "created", sortDir: "desc", chip: "all" };
var SV_SORT_DEFAULT_DIR = { created: "desc", recent: "desc", target: "asc", name: "asc", readiness: "desc", blocked: "desc", smart: "asc" };
function svSortDir(){ return state.sortDir === "asc" || state.sortDir === "desc" ? state.sortDir : (SV_SORT_DEFAULT_DIR[state.sort] || "asc"); }
var TAB_KEYS = ["versions", "plans", "records"];

function pad(n){ return (n < 10 ? "0" : "") + n; }
/* 空 setId 表示「全部项目集」；地址栏不带 ?set= 即是该态 */
function validSetId(id){ return !!id && sets().some(function(s){ return s.id === id; }); }
function routeHash(){
  var qs = [];
  if(state.setId) qs.push("set=" + encodeURIComponent(state.setId));
  if(state.tab !== "versions") qs.push("tab=" + state.tab);
  return "#/set-versions" + (qs.length ? "?" + qs.join("&") : "");
}
/* 全部模式下没有唯一项目集：按全部可见项目汇总 */
function scopeProjects(){
  if(state.setId) return setProjects(state.setId);
  return (rt.reqList || []).filter(function(p){ return !p.archivedAt; });
}
function scopeName(){ return state.setId ? setName(state.setId) : "全部项目集"; }
function versionSetId(v){
  var p = projectById(v && v.reqId);
  return (p && p.setId) || state.setId;
}
/* AI 只出草稿：打开助手并预填，发送仍由用户确认 */
function aiReady(){ return readAiPref(); }
function aiDraft(prompt){
  if(!aiReady()){ toast("问沙漏已在个人设置中关闭", "warn"); return; }
  openAssistantLazy(prompt, { replace:true })
    .catch(function(ex){ toast(ex && ex.message || "打开 AI 助手失败", "bad"); });
}
function aiDraftBtn(attr, text){
  return aiReady() ? '<button class="link-btn sv-ai" type="button" ' + attr + '>✦ ' + text + '</button>' : '';
}
function versionAiContext(v){
  var cov = coverageOf(v);
  var names = cov.map(function(c){ return projectName(c.projectId); }).join("、");
  var unready = cov.filter(function(c){ return !c.released && !covReady(c); }).map(function(c){
    if(!Number(c.taskCount)) return projectName(c.projectId) + "（未挂工作项）";
    if(Number(c.blockedCount) > 0) return projectName(c.projectId) + "（" + c.blockedCount + " 个被阻塞）";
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
/* 全部项目集下新建：先选版本归属——有可写项目的项目集，或未归组的可写项目 */
function newVersionSets(){
  return sets().filter(function(s){ return deliverableWritable(s.id).length > 0; });
}
function looseWritableProjects(){
  return (rt.reqList || []).filter(function(p){
    return !p.archivedAt && !p.setId && canEditReq(p.id);
  });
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

export function enterSetVersionsView(isCurrent){
  host = document.getElementById("setVersionsBody");
  if(!host) return Promise.resolve();
  var route = parseRoute();
  host.innerHTML = '<div class="sv-page">' + UI.skeletonRows(6) + '</div>';
  return loadReqs().then(function(){
    if(isCurrent && !isCurrent()) return null;
    refreshUnitIndex();
    var requested = route && route.set ? route.set : "";
    state.setId = validSetId(requested) ? requested : "";
    if(route && route.tab && TAB_KEYS.indexOf(route.tab) >= 0) state.tab = route.tab;
    /* 地址栏里过期或无效的 ?set= 归一化成全部，避免停在不存在的项目集 */
    if(requested !== state.setId){
      try{ history.replaceState(null, "", routeHash()); }catch(e){ /* 忽略 */ }
    }
    return loadSet(false);
  }).catch(function(ex){
    if(isCurrent && !isCurrent()) return;
    host.innerHTML = '<div class="sv-page"><div class="sv-panel">' + UI.errorState(ex && ex.message || "版本与发布加载失败") + '</div></div>';
  });
}

export function refreshFromHash(){
  if(document.body.dataset.view !== "set-versions") return;
  var route = parseRoute();
  if(!route) return;
  var tabChanged = !!(route.tab && TAB_KEYS.indexOf(route.tab) >= 0 && route.tab !== state.tab);
  if(tabChanged){
    state.tab = route.tab;
    state.status = "all";
    state.q = "";
  }
  var nextSet = route.set && (!rt.reqsLoaded || validSetId(route.set)) ? route.set : "";
  /* 无效/过期 set 留在地址栏会误导刷新与复制：页内切换同样改写为全部 */
  if(route.set && !nextSet){
    try{ history.replaceState(null, "", routeHash()); }catch(e){ /* 忽略 */ }
  }
  if(nextSet !== state.setId){
    state.setId = nextSet;
    state.project = "all";
    state.env = "all";
    loadSet(false);
    return;
  }
  if(tabChanged) render();
}

export function reloadSetVersions(){ loadSet(true); }

/* 全部模式与项目集模式共用的发布记录拉取：按版本取最近记录，限制并发避免一次打爆接口 */
function mapLimit(items, limit, fn){
  var out = new Array(items.length), next = 0;
  function worker(){
    if(next >= items.length) return Promise.resolve();
    var idx = next++;
    return fn(items[idx]).then(function(v){ out[idx] = v; return worker(); });
  }
  var workers = [];
  for(var i = 0; i < Math.min(limit, items.length); i++) workers.push(worker());
  return Promise.all(workers).then(function(){ return out; });
}

/* 全部项目集：跨项目版本与发布日程直接复用现成接口，统计口径与集级聚合一致 */
function assembleAllScope(versionRows, planRows){
  var all = (rt.reqList || []).filter(function(p){ return !p.archivedAt; });
  var counts = {}, containers = {};
  all.forEach(function(p){
    counts[p.id] = 0;
    if(isContainer(p)) containers[p.id] = 1;
  });
  var seen = {}, versionCount = 0, active = 0, pending = 0;
  (versionRows || []).forEach(function(row){
    if(counts[row.reqId] != null) counts[row.reqId]++;
    /* 容器项目只承接版本：没有覆盖项目的拆分前历史版本不计入总数 */
    if(containers[row.reqId] && !(row.coverageProjects || []).length) return;
    if(seen[row.versionId]) return;
    seen[row.versionId] = 1;
    versionCount++;
    if(row.versionStatus === "active") active++;
    if(row.versionStatus === "active" || row.versionStatus === "planned") pending++;
  });
  var deliverables = all.filter(function(p){ return !isContainer(p); });
  return {
    projectSet:null,
    projects:deliverables.map(function(p){
      return { id:p.id, name:p.name, container:false, versionCount:counts[p.id] || 0 };
    }),
    versions:versionRows || [],
    releasePlans:planRows || [],
    summary:{
      projectCount:deliverables.length,
      versionCount:versionCount,
      activeVersionCount:active,
      pendingVersionCount:pending,
      planCount:(planRows || []).length
    }
  };
}

/* 集级版本 / 发布计划两个列表独立分页，前端循环拉满后再聚合（统计口径仍取服务端全量 summary） */
function fetchSetVersionReleaseAll(setId){
  var url = "/api/project-sets/" + encodeURIComponent(setId) + "/version-release";
  var first = null, versions = [], plans = [];
  var vOff = 0, pOff = 0, guard = 0, LIMIT = 100;
  function next(){
    return API.get(url, { versionOffset: vOff, versionLimit: LIMIT, planOffset: pOff, planLimit: LIMIT }).then(function(d){
      d = d || {};
      if(!first) first = d;
      var vRows = d.versions || [];
      var pRows = d.releasePlans || [];
      versions = versions.concat(vRows);
      plans = plans.concat(pRows);
      vOff += vRows.length;
      pOff += pRows.length;
      guard++;
      if(((d.versionHasMore && vRows.length) || (d.planHasMore && pRows.length)) && guard < 200) return next();
      return Object.assign({}, first, {
        versions: versions,
        releasePlans: plans,
        versionOffset: 0, versionLimit: LIMIT, versionHasMore: false,
        planOffset: 0, planLimit: LIMIT, planHasMore: false
      });
    });
  }
  return next();
}
function loadSet(silent){
  var setId = state.setId, current = ++seq;
  if(!silent) host.innerHTML = '<div class="sv-page">' + UI.skeletonRows(6) + '</div>';
  var pending = setId
    ? fetchSetVersionReleaseAll(setId)
    : Promise.all([
        API.getAllPages("/api/versions/cross-project"),
        API.getAllPages("/api/release-plans")
      ]).then(function(res){ return assembleAllScope(res[0], res[1]); });
  return pending.then(function(res){
    if(current !== seq) return null;
    data = res || {};
    versions = dedupe((data.versions || []).slice());
    recordsByVersion = {};
    recordErrors = {};
    return mapLimit(versions, 8, function(v){
      /* null=拉取失败，[]=成功且无记录；失败版本行内给「暂不可用·重试」，不静默当空 */
      return API.getAllPages("/api/versions/" + encodeURIComponent(v.versionId) + "/release-records").catch(function(){ return null; });
    }).then(function(lists){
      if(current !== seq) return;
      versions.forEach(function(v, i){
        var list = lists[i];
        if(list === null){
          recordErrors[v.versionId] = 1;
          recordsByVersion[v.versionId] = [];
          return;
        }
        recordsByVersion[v.versionId] = list;
      });
      rebuildRecordPairs();
      render();
      revealCreatedVersion();
    });
  }).catch(function(ex){
    if(current !== seq) return;
    data = null;
    host.innerHTML = '<div class="sv-page"><div class="sv-panel">' + UI.errorState(ex && ex.message || "版本与发布加载失败") + '</div></div>';
  });
}

function rebuildRecordPairs(){
  var pairs = [];
  versions.forEach(function(v){
    (recordsByVersion[v.versionId] || []).forEach(function(r){ pairs.push({ record:r, version:v }); });
  });
  pairs.sort(function(a, b){
    return String(b.record.occurredAt || b.record.recordedAt || "").localeCompare(String(a.record.occurredAt || a.record.recordedAt || ""));
  });
  records = pairs;
}
/* 行内/抽屉「重试」：只补拉该版本的发布记录，成功后重算派生口径并刷新当前视图 */
function retryRecords(versionId){
  if(!versionId || recRetrying[versionId]) return;
  recRetrying[versionId] = 1;
  var current = seq;
  API.getAllPages("/api/versions/" + encodeURIComponent(versionId) + "/release-records").then(function(list){
    delete recRetrying[versionId];
    if(current !== seq) return;
    recordsByVersion[versionId] = list || [];
    delete recordErrors[versionId];
    rebuildRecordPairs();
    render();
    if(detail && detail.id === versionId && layer && layer.querySelector(".sheet-body")){
      detail.coverageProjects = (detail.coverageProjects && detail.coverageProjects.length)
        ? normalizedCoverage(detail, detail.coverageProjects)
        : coverageOf(versionById(versionId) || {});
      renderDetailSheet();
    }
  }).catch(function(){
    delete recRetrying[versionId];
    if(current !== seq) return;
    toast("发布记录仍拉取失败，请稍后重试", "warn");
  });
}
function recErrorHTML(versionId){
  return '<span class="sv-sub warn">发布记录暂不可用</span> '
    + '<button class="link-btn sv-rec-retry" type="button" data-sv-rec-retry="' + esc(versionId) + '">重试</button>';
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
  var key = (v && (v.versionId || v.id)) || "";
  /* 兜底只在「接口成功且确无逐项目记录」时生效：拉取失败不能反推成全量已发布 */
  if(recordErrors[key]) return false;
  var list = recordsByVersion[key] || [];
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
  var remaining = cov.filter(function(c){ return !c.released; });
  if(remaining.length < cov.length){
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
/* 全空版本：没有工作项、需求、发布计划、发布记录，也没被卡点引用。
   它只是占了一行，不该算「待处理」，状态也不该显示「进行中」（VER-1）。 */
function isEmptyVersion(v){
  var key = statusKey(v);
  if(key === "released" || key === "closed" || key === "canceled" || key === "partial") return false;
  return !covTaskCount(v) && !covDemandCount(v) && !covBlockedCount(v)
    && !v.nextPlanAt && !(recordsByVersion[v.versionId] || []).length
    /* 记录拉取失败时不判空：避免把可能有发布事实的版本收进折叠组 */
    && !recordErrors[v.versionId];
}
/* 待处理：还没收口（进行中/计划中/部分发布），且确实有卡点或已过期；
   已发布/已关闭/已取消与全空版本不再占「需要处理」的位置。 */
function needsAttention(v){
  if(isEmptyVersion(v)) return false;
  var key = statusKey(v);
  if(key === "released" || key === "closed" || key === "canceled") return false;
  if(key === "partial") return true;
  if(covBlockedCount(v) > 0) return true;
  var due = versionDue(v);
  if(due && due < todayStr()) return true;
  return notReadyCount(v) > 0;
}
/* 部分发布不是独立状态：只要有覆盖项目已发布、还有项目未发布，就按部分发布展示 */
function statusKey(v){
  if(v.versionStatus === "closed" || v.versionStatus === "canceled") return v.versionStatus;
  var released = releasedCount(v);
  if(released > 0 && released < coverageOf(v).length) return "partial";
  return v.versionStatus;
}
function statusPill(v){
  if(statusKey(v) === "partial") return '<span class="tag tag-warning">部分发布</span>';
  /* 没有任何内容的版本不装作「进行中」：给中性「尚未开始」，避免虚增在办数量 */
  if(isEmptyVersion(v)) return '<span class="tag tag-ghost">尚未开始</span>';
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
  var reps = order.map(function(key){
    var list = byKey[key].slice().sort(function(a, b){ return (Number(b.planNo) || 0) - (Number(a.planNo) || 0); });
    var rep = list[0];
    rep._groupCount = list.length;
    return rep;
  });
  /* 创建时间倒序：与发布计划列表默认一致，改计划不改位置 */
  reps.sort(function(a, b){
    var ca = String(a.createdAt || ""), cb = String(b.createdAt || "");
    if(!ca && cb) return 1;
    if(ca && !cb) return -1;
    if(ca !== cb) return ca < cb ? 1 : -1;
    return (Number(b.planNo) || 0) - (Number(a.planNo) || 0);
  });
  return reps;
}
function recordNo(r){
  return releaseNoText(r.releaseNo) || ("REL-" + String(r.id || "").slice(-6));
}
function recordProjects(r){
  var ids = (r.releaseProjectIds && r.releaseProjectIds.length) ? r.releaseProjectIds : (r.reqId ? [r.reqId] : []);
  return ids.map(projectName);
}
function byOccurredDesc(a, b){
  return String(b.occurredAt || b.recordedAt || "").localeCompare(String(a.occurredAt || a.recordedAt || ""));
}
function latestRecord(v){
  var list = (recordsByVersion[v.versionId] || []).slice().sort(byOccurredDesc);
  var prod = list.filter(function(r){ return r.result === "success" && r.environment === "production" && r.operation !== "rollback"; });
  return prod[0] || list[0] || null;
}
/* 最近一次成功的正式生产发布：列表「发布记录」列与「最近发布优先」排序同源 */
function latestProd(v){
  return (recordsByVersion[v.versionId] || []).filter(function(r){
    return r.result === "success" && r.environment === "production" && r.operation !== "rollback";
  }).sort(byOccurredDesc)[0] || null;
}
function monthDay(s){
  var t = String(s || "");
  if(/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(5, 10);
  return t ? fmtReleaseTime(t).slice(5, 10) : "";
}

/* ==================== 渲染：页面 ==================== */

function ensureHost(){
  if(!host) host = document.getElementById("setVersionsBody");
  return !!host;
}

function calloutHidden(){
  try{ return localStorage.getItem("hg.sv.calloutHidden") === "1"; }catch(e){ return false; }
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
    + toolbarHTML(versionRows, planRows, recordRows)
    + kpisHTML(summary)
    + (calloutHidden() ? "" : '<div class="sv-callout"><span class="tag tag-primary">建议形态</span>'
      + '<span><b>版本跟着项目集走。</b>1 条版本覆盖多个项目，工作项从各项目挂入，生产发布只写 1 条记录。</span>'
      + '<span class="sv-callout-acts">'
      + '<button class="link-btn" type="button" data-sv-guide>怎么安排先后与发布</button>'
      + '<button class="link-btn" type="button" data-sv-why>与「每项目各建版本」的差别</button>'
      + '<button class="sv-callout-hide" type="button" data-sv-callout-hide title="隐藏提示，之后可在工具条重新打开" aria-label="隐藏提示">×</button>'
      + '</span></div>')
    + tabsHTML()
    + '<div class="sv-panel">'
    +   '<div class="sv-toolbar">' + filtersHTML()
      + (state.tab === "plans" ? '<button class="btn sm primary" type="button" data-sv-new-plan'
          + (state.setId ? '' : ' disabled') + ' title="' + (state.setId ? '' : '先选择具体项目集，再新建发布计划') + '">＋ 新建计划</button>' : "")
      + '</div>'
    +   (state.tab === "versions" ? versionsTableHTML(versionRows)
        : state.tab === "plans" ? plansTableHTML(planRows)
        : recordsTableHTML(recordRows))
    + '</div>'
    + '</div>';
}

function toolbarHTML(versionRows, planRows, recordRows){
  var setOpts = sets().map(function(s){
    var count = setProjects(s.id).length;
    return '<option value="' + esc(s.id) + '"' + (s.id === state.setId ? " selected" : "") + '>'
      + esc(s.name) + '（' + count + ' 个项目）</option>';
  }).join("");
  var options = '<option value=""' + (state.setId ? "" : " selected") + '>全部项目集</option>' + setOpts;
  var writable = state.setId ? deliverableWritable(state.setId) : [];
  var canNew = state.setId ? writable.length > 0 : !!(newVersionSets().length || looseWritableProjects().length);
  var newTitle = !state.setId ? (canNew ? "选择项目集后新建版本" : "当前没有可写项目，无法新建版本")
    : writable.length ? "新建一条覆盖多个项目的版本" : "你对集内项目没有写权限";
  var projectCount = (data && data.summary && data.summary.projectCount);
  if(projectCount == null) projectCount = scopeProjects().filter(function(p){ return !isContainer(p); }).length;
  var shown = state.tab === "versions" ? (versionRows || []).length
    : state.tab === "plans" ? (planRows || []).length
    : (recordRows || []).length;
  var total = state.tab === "versions" ? versions.length
    : state.tab === "plans" ? plans().length
    : records.length;
  var unit = state.tab === "versions" ? "个版本" : state.tab === "plans" ? "份计划" : "条记录";
  return '<div class="page-toolbar sv-page-toolbar">'
    + '<span class="sv-set-label">项目集</span>'
    + '<select class="mini-select sv-set-select" data-sv-set aria-label="选择项目集">' + options + '</select>'
    + '<span class="toolbar-meta">' + esc(projectCount) + ' 个项目 · '
    + versions.length + ' 个版本 · ' + records.length + ' 条发布记录</span>'
    + (shown !== total ? '<span class="toolbar-meta sv-filter-hint">筛选出 ' + shown + ' / ' + total + ' ' + unit + '</span>' : "")
    + '<span class="toolbar-right">'
    + (calloutHidden() ? '<button class="link-btn sv-callout-restore" type="button" data-sv-callout-show title="重新显示版本模型说明">版本模型说明</button>' : "")
    + (aiReady() ? '<button class="btn sm soft" type="button" data-sv-ai-summary title="让 AI 总结版本进展与发布风险">✦ AI 总结</button>' : '')
    + '<button class="btn sm" type="button" data-sv-refresh title="刷新">刷新</button>'
    + '<button class="btn sm primary" type="button" data-sv-new' + (canNew ? '' : ' disabled') + ' title="'
    + newTitle + '">+ 新建版本</button>'
    + '</span></div>';
}

function kpisHTML(summary){
  var active = versions.filter(function(v){
    if(isEmptyVersion(v)) return false;
    var key = statusKey(v);
    return key === "active" || key === "partial";
  }).length;
  var pending = versions.reduce(function(n, v){
    return n + pendingTaskCount(v);
  }, 0);
  var items = [
    { key:"projects", k:state.setId ? "集内项目" : "全部项目", v:Number(summary.projectCount) || scopeProjects().filter(function(p){ return !isContainer(p); }).length, s:"个", hint:state.setId ? "查看集内项目并进入项目驾驶舱" : "查看全部项目并进入项目驾驶舱" },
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
    refs = scopeProjects().filter(function(p){ return !isContainer(p); }).map(function(p){ return { id:p.id, name:p.name, versionCount:p.versionCount }; });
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
    title:state.setId ? "集内项目" : "全部项目",
    sub:scopeName() + " · 点项目进入驾驶舱看进度与风险",
    body:'<div class="sv-section"><div class="sv-section-title">项目 · ' + refs.length + '</div>'
      + (rows || '<div class="sv-sub">还没有可交付项目</div>') + '</div>',
    foot:'<div class="sheet-foot"><div class="spacer"></div><button class="btn" type="button" data-sv-close>关闭</button></div>'
  }));
}
function openPendingTasks(){
  var candidates = versions.filter(function(v){ return pendingTaskCount(v) > 0; });
  if(!candidates.length){ toast("当前没有待完成工作项", "fs"); return; }
  var current = ++pendingSeq;
  openSheet(sheetShell({
    title:"待完成工作项",
    sub:candidates.length + " 个版本 · 正在加载明细…",
    body:'<div data-sv-pending-list>' + UI.skeletonRows(5) + '</div>'
  }));
  var targetLayer = layer;
  mapLimit(candidates, 6, function(v){
    var cov = coverageOf(v);
    var projectIds = cov.map(function(c){ return c.projectId; }).filter(Boolean);
    return API.getAllPages("/api/versions/task-options", { reqId:v.reqId, projectIds:projectIds }).then(function(rows){
      var remaining = cov.filter(function(c){ return !c.released; }).map(function(c){ return c.projectId; });
      return (rows || []).filter(function(t){
        if(taskVersionIds(t).indexOf(v.versionId) < 0 || t.boardColumn === "done") return false;
        return remaining.length === cov.length || !t.reqId || remaining.indexOf(t.reqId) >= 0;
      }).map(function(t){ return { task:t, version:v }; });
    }).catch(function(){ return []; });
  }).then(function(parts){
    if(current !== pendingSeq || targetLayer !== layer || !targetLayer.querySelector("[data-sv-pending-list]")) return;
    var desc = targetLayer.querySelector(".sheet-head .desc");
    if(desc) desc.textContent = candidates.length + " 个版本 · 按版本与工作项名称排序";
    var rows = [], seen = {};
    parts.forEach(function(part){
      (part || []).forEach(function(x){
        if(!x.task.id || seen[x.task.id]) return;
        seen[x.task.id] = 1; rows.push(x);
      });
    });
    rows.sort(function(a, b){
      return String(a.version.versionName || "").localeCompare(String(b.version.versionName || ""), "zh-Hans-CN")
        || String(a.task.title || "").localeCompare(String(b.task.title || ""), "zh-Hans-CN");
    });
    pendingTaskMap = {};
    rows.forEach(function(x){ pendingTaskMap[x.task.id] = x.task; });
    var shown = rows.slice(0, 100);
    var body = shown.map(function(x){
      var t = x.task;
      return '<button class="sv-proj-row" type="button" data-sv-pending-task="' + esc(t.id) + '">'
        + '<span class="sv-strong">' + esc(t.title || "未命名工作项") + '</span>'
        + '<span class="sv-sub">' + esc(x.version.versionName + " · " + projectName(t.reqId) + " · " + (colName(t.boardColumn) || "未开始")) + '</span>'
        + '<span class="spacer"></span><span class="sv-sub">查看 ›</span></button>';
    }).join("");
    targetLayer.querySelector("[data-sv-pending-list]").innerHTML = '<div class="sv-section">'
      + '<div class="sv-section-title">实际未完成 ' + rows.length + ' 项 · 点击工作项打开详情</div>'
      + (body || '<div class="sv-sub">没有可显示的未完成工作项；部分发布版本可能只剩待补发项目。</div>')
      + (rows.length > shown.length ? '<div class="sv-sub">仅显示前 100 项，完整清单请进入版本详情筛选。</div>' : "")
      + '</div>';
  });
}
function drillKpi(kind){
  if(kind === "projects"){ openSetProjects(); return; }
  if(kind === "records"){ setTab("records"); return; }
  if(kind === "pending"){ openPendingTasks(); return; }
  state.tab = "versions";
  state.project = "all";
  state.q = "";
  if(kind === "active"){ state.chip = "active"; state.sort = "created"; state.sortDir = "desc"; }
  else { state.chip = "attention"; state.sort = "target"; state.sortDir = "asc"; }
  var h = routeHash();
  if(String(window.location.hash || "") !== h){
    try{ history.pushState(null, "", h); }
    catch(e){ try{ window.location.hash = h; }catch(e2){ /* 忽略 */ } }
  }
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

/* 版本筛选条：默认「全部」，待处理只是可取消的快捷筛选；计数与筛选同源 */
function versionChipCounts(){
  var c = { all: versions.length, attention:0, upcoming:0, active:0, released:0, ended:0 };
  versions.forEach(function(v){
    var key = statusKey(v), empty = isEmptyVersion(v);
    if(needsAttention(v)) c.attention++;
    if(!empty && (key === "planned" || key === "active" || key === "partial")) c.upcoming++;
    if(!empty && (key === "active" || key === "partial")) c.active++;
    if(key === "released") c.released++;
    if(key === "closed" || key === "canceled") c.ended++;
  });
  return c;
}
function versionFilterChipsHTML(){
  var c = versionChipCounts();
  var chips = [
    ["all", "全部", c.all],
    ["attention", "待处理", c.attention, "warn"],
    ["upcoming", "待发布", c.upcoming],
    ["active", "进行中", c.active],
    ["released", "已发布", c.released],
    ["ended", "已关闭", c.ended]
  ];
  return '<div class="sv-fchips" role="group" aria-label="版本快捷筛选">' + chips.map(function(x){
    var tip = x[0] === "attention" ? "部分发布、有被阻塞、已逾期或未就绪的版本"
      : x[0] === "upcoming" ? "计划中 + 进行中 + 部分发布"
      : x[0] === "ended" ? "已关闭 + 已取消" : "";
    return '<button class="sv-fchip' + (x[3] ? " " + x[3] : "") + (state.chip === x[0] ? " on" : "")
      + '" type="button" data-sv-chip="' + x[0] + '" aria-pressed="' + (state.chip === x[0]) + '"'
      + (tip ? ' title="' + esc(tip) + '"' : "") + '>' + x[1] + '<b>' + x[2] + '</b></button>';
  }).join("") + '</div>';
}
function filtersHTML(){
  var html = "";
  if(state.tab === "versions"){
    html += versionFilterChipsHTML();
    html += sortOptionsHTML();
    html += '<select class="mini-select" data-sv-filter="project" aria-label="按覆盖项目筛选"><option value="all">全部覆盖项目</option>'
      + projectOptions().map(function(p){
        return '<option value="' + esc(p.id) + '"' + (state.project === p.id ? " selected" : "") + '>' + esc(p.name) + '</option>';
      }).join("") + '</select>';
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
    ["created", "排序：创建时间"], ["recent", "排序：最近发布"],
    ["target", "排序：计划发布日"], ["name", "排序：名称"]
  ];
  var dir = svSortDir();
  return '<select class="mini-select" data-sv-filter="sort" aria-label="排序方式">'
    + options.map(function(o){ return '<option value="' + o[0] + '"' + (state.sort === o[0] ? " selected" : "") + '>' + o[1] + '</option>'; }).join("")
    + '</select>'
    + '<button class="btn sm ghost smart-sort-dir" type="button" data-sv-sortdir aria-label="切换排序方向" title="'
    + (dir === "desc" ? "当前降序，点击切换为升序" : "当前升序，点击切换为降序") + '">'
    + (dir === "desc" ? "↓" : "↑") + '</button>';
}
function envOptionsHTML(){
  var options = [["all", "全部环境"], ["production", "生产"], ["staging", "预发布"], ["test", "测试"]];
  return '<select class="mini-select" data-sv-filter="env" aria-label="按环境筛选">'
    + options.map(function(o){ return '<option value="' + o[0] + '"' + (state.env === o[0] ? " selected" : "") + '>' + o[1] + '</option>'; }).join("")
    + '</select>';
}

/* 无计划发布日的版本不分方向，始终排在末尾 */
function cmpVersionDue(a, b, dir){
  var da = versionDue(a), db = versionDue(b);
  if(!da && !db) return 0;
  if(!da) return 1;
  if(!db) return -1;
  return dir === "desc" ? db.localeCompare(da) : da.localeCompare(db);
}
function cmpDueAsc(a, b){ return cmpVersionDue(a, b, "asc"); }
function filteredVersions(){
  var q = state.q.trim().toLowerCase();
  var rows = versions.filter(function(v){
    var cov = coverageOf(v);
    var key = statusKey(v);
    if(state.project !== "all" && !cov.some(function(c){ return c.projectId === state.project; })) return false;
    if(state.chip === "attention" && !needsAttention(v)) return false;
    if(state.chip === "upcoming" && (isEmptyVersion(v) || ["planned", "active", "partial"].indexOf(key) < 0)) return false;
    if(state.chip === "active" && (isEmptyVersion(v) || (key !== "active" && key !== "partial"))) return false;
    if(state.chip === "released" && key !== "released") return false;
    if(state.chip === "ended" && key !== "closed" && key !== "canceled") return false;
    if(!q) return true;
    var text = [v.versionName, v.projectName, cov.map(function(c){ return projectName(c.projectId); }).join(" ")].join(" ").toLowerCase();
    var recNo = (recordsByVersion[v.versionId] || []).map(recordNo).join(" ").toLowerCase();
    return text.indexOf(q) >= 0 || recNo.indexOf(q) >= 0;
  });
  var byUpdated = function(a, b){ return String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")); };
  var byName = function(a, b){ return String(a.versionName || "").localeCompare(String(b.versionName || ""), "zh-Hans-CN"); };
  var sdir = svSortDir();
  var sign = sdir === "desc" ? -1 : 1;
  var dirCmp = function(x, y){ return x === y ? 0 : (x < y ? -1 : 1) * sign; };
  if(state.sort === "recent"){
    rows.sort(function(a, b){
      var pa = latestProd(a), pb = latestProd(b);
      if(!pa && !pb) return byUpdated(a, b) || byName(a, b);
      if(!pa) return 1;
      if(!pb) return -1;
      var d = dirCmp(String(pa.occurredAt || ""), String(pb.occurredAt || ""));
      if(d) return d;
      return byUpdated(a, b) || byName(a, b);
    });
  }else if(state.sort === "name"){
    rows.sort(function(a, b){
      var na = String(a.versionName || ""), nb = String(b.versionName || "");
      if(!na && nb) return 1;
      if(na && !nb) return -1;
      return dirCmp(na.localeCompare(nb, "zh-Hans-CN"), 0) || byUpdated(a, b);
    });
  }else if(state.sort === "target"){
    rows.sort(function(a, b){ return cmpVersionDue(a, b, sdir) || byUpdated(a, b); });
  }else if(state.sort === "created"){
    /* 创建时间排序：版本编辑不改变位置，顺序稳定 */
    rows.sort(function(a, b){
      var ca = String(a.createdAt || ""), cb = String(b.createdAt || "");
      if(ca !== cb) return dirCmp(ca, cb);
      return String(b.versionId || "").localeCompare(String(a.versionId || ""));
    });
  }else if(state.sort === "readiness"){
    rows.sort(function(a, b){ return dirCmp(notReadyCount(a), notReadyCount(b)) || cmpDueAsc(a, b) || byUpdated(a, b); });
  }else if(state.sort === "blocked"){
    rows.sort(function(a, b){ return dirCmp(covBlockedCount(a), covBlockedCount(b)) || cmpDueAsc(a, b) || byUpdated(a, b); });
  }else{
    /* 智能：先看得推进的，同类里计划发布日近的在前，方便决定先后顺序 */
    var order = { active:0, partial:1, planned:2, released:3, closed:4, canceled:5 };
    rows.sort(function(a, b){
      var oa = order[statusKey(a)], ob = order[statusKey(b)];
      var d = dirCmp(oa == null ? 9 : oa, ob == null ? 9 : ob);
      if(d) return d;
      return cmpVersionDue(a, b, sdir) || byUpdated(a, b);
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
    if(!versions.length){
      var canNew = !!(newVersionSets().length || looseWritableProjects().length);
      return state.setId
        ? emptyHTML("这个项目集还没有版本", "新建一条版本，覆盖本次要一起发布的多个项目", "new")
        : emptyHTML("还没有版本", canNew ? "选一个项目集或项目，新建一条版本；这里会汇总全部项目集的版本" : "先在具体项目集里新建版本，这里会汇总全部项目集的版本", canNew ? "new" : "");
    }
    if(state.chip === "attention") return emptyHTML("没有待处理的版本", "部分发布、有被阻塞、已逾期或未就绪的版本会出现在这里；切回「全部」可查看已发布与已关闭。", "reset");
    return emptyHTML("没有匹配的版本", "调整快捷筛选、覆盖项目或搜索词后重试", "reset");
  }
  var emptyRows = rows.filter(isEmptyVersion);
  var mainRows = rows.filter(function(v){ return !isEmptyVersion(v); });
  var html = '<div class="tbl-wrap sv-tbl-wrap"><table class="phase-tbl sv-tbl' + (emptyOpen ? ' show-empty' : '') + '"><colgroup>'
    + '<col style="width:15%"><col style="width:12%"><col style="width:7%"><col style="width:9%"><col style="width:14%"><col style="width:10%"><col style="width:12%"><col style="width:10%"><col style="width:11%">'
    + '</colgroup><thead><tr><th>版本</th><th>覆盖项目</th><th>状态</th><th>范围</th><th>就绪</th><th title="版本级提测最近一轮与测试计划进度：未提测 / 已提测 / 测试中 / 待回归 / 测试完成；单条工作项拖进待测试不计入此列，提测与测试都不卡发布">提测</th><th>计划发布</th><th>发布记录</th><th>操作</th></tr></thead><tbody>';
  mainRows.forEach(function(v){
    var cov = coverageOf(v);
    var tasks = covTaskCount(v), done = covDoneCount(v);
    var rc = readyCount(v), released = releasedCount(v);
    var hasRelease = v.versionStatus === "released" || released > 0;
    var hint, hintTone = "";
    if(hasRelease){ hint = released + "/" + cov.length + " 项目已发布"; hintTone = released >= cov.length ? "ok" : "warn"; }
    else if(!tasks){ hint = "尚未挂入工作项"; }
    else { hint = rc + "/" + cov.length + " 项目就绪"; hintTone = rc >= cov.length ? "ok" : "warn"; }
    var pct = tasks ? Math.round(done * 100 / tasks) : 0;
    var latest = latestRecord(v), prod = latestProd(v);
    var recTotal = (recordsByVersion[v.versionId] || []).length;
    /* 「发了什么、哪天发的」直接写在列表里：生产发布日优先，其次提示最近一次是回滚 */
    var recHTML = recordErrors[v.versionId]
      ? recErrorHTML(v.versionId)
      : prod
      ? '<span class="mono" title="共 ' + recTotal + ' 条发布记录">' + esc(recordNo(prod)) + '</span>'
        + '<div class="sv-sub ok">生产成功 ' + esc(monthDay(prod.occurredAt)) + '</div>'
      : latest && latest.operation === "rollback"
        ? '<span class="muted">—</span><div class="sv-sub warn">最近为回滚</div>'
        : '<span class="muted">—</span><div class="sv-sub">未发布</div>';
    var fullyReleased = hasRelease && released >= cov.length;
    var releaseTitle = !tasks ? "先在版本里挂入工作项"
      : released ? "版本已有项目发布，继续为剩余项目记录生产发布"
      : "记录一次生产发布";
    /* 就绪列只留一个信号：已发布给结论，未挂工作项给提示，其余才画进度条 */
    var readyCell;
    if(hasRelease && recordErrors[v.versionId]){
      /* 记录缺失时不画「0/N 已发布·待补发」：已发范围要等记录恢复后才能确认 */
      readyCell = '<span class="sv-sub warn">已发范围待记录恢复后确认</span>';
    }else if(hasRelease){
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
      : fullyReleased ? "已发布"
      : hasRelease && recordErrors[v.versionId] ? "发布记录待恢复"
      : hasRelease ? "待补发剩余项目"
      : v.targetDate ? "未排发布计划" : "未排计划";
    html += '<tr class="data" data-sv-row="' + esc(v.versionId) + '">'
      + '<td><button class="link-btn sv-vname" type="button" data-sv-open-version="' + esc(v.versionId) + '" title="打开版本详情页">' + esc(v.versionName) + '</button>'
      + '<div class="sv-sub">' + (cov.length > 1 ? '项目集版本 · 主项目 ' + esc(projectName(v.reqId)) : '项目版本 · 单项目') + '</div></td>'
      + '<td>' + chipsHTML(v) + '</td>'
      + '<td>' + statusPill(v) + '</td>'
      + '<td class="nowrap">' + tasks + ' 工作项<div class="sv-sub">' + covDemandCount(v) + ' 需求</div></td>'
      + '<td>' + readyCell + '</td>'
      + '<td class="nowrap">' + testCellHTML(v) + '</td>'
      + '<td class="nowrap">' + (v.nextPlanAt ? esc(fmtReleaseTime(v.nextPlanAt).slice(0, 10))
          : v.targetDate ? esc(v.targetDate) : '<span class="muted">—</span>')
      + '<div class="sv-sub">' + planSub + '</div></td>'
      + '<td class="nowrap">' + recHTML + '</td>'
      + '<td><span class="sv-row-acts">'
      + (fullyReleased || v.versionStatus === "closed" || v.versionStatus === "canceled"
          || (recordErrors[v.versionId] && v.versionStatus === "released" && !released)
          ? '<button class="btn sm" type="button" data-sv-open-version="' + esc(v.versionId) + '">详情</button>'
          : '<button class="btn sm soft" type="button" data-sv-release="' + esc(v.versionId) + '" title="' + esc(releaseTitle) + '">' + (released ? "补发" : "记录发布") + '</button>')
      + '<button class="btn sm ghost" type="button" data-sv-detail="' + esc(v.versionId) + '" title="覆盖范围与发布记录速览">覆盖</button>'
      + '</span></td></tr>';
  });
  /* 全空版本收进折叠组；展开状态跨筛选和刷新保留，新建后可直接展开定位 */
  if(emptyRows.length){
    html += '<tr class="sv-empty-toggle"><td colspan="9">'
      + '<button class="link-btn sv-empty-toggle-btn" type="button" data-sv-empty-toggle aria-expanded="' + emptyOpen + '">'
      + '<span class="sv-empty-caret" aria-hidden="true">' + icon("chevronRight", 12) + '</span>空版本 ' + emptyRows.length + ' 个 · 未挂工作项、未排计划</button>'
      + '</td></tr>';
    emptyRows.forEach(function(v){
      var cov = coverageOf(v);
      var form = cov.length > 1 ? '项目集版本 · 主项目 ' + esc(projectName(v.reqId)) : '项目版本 · 单项目';
      html += '<tr class="data sv-empty-row" data-sv-row="' + esc(v.versionId) + '">'
        + '<td><button class="link-btn sv-vname" type="button" data-sv-open-version="' + esc(v.versionId) + '" title="打开版本详情页">' + esc(v.versionName) + '</button>'
        + '<div class="sv-sub">' + form + '</div></td>'
        + '<td>' + chipsHTML(v) + '</td>'
        + '<td>' + statusPill(v) + '</td>'
        + '<td class="nowrap">0 工作项<div class="sv-sub">0 需求</div></td>'
        + '<td><span class="sv-sub">尚未挂入工作项</span></td>'
        + '<td class="nowrap">' + testCellHTML(v) + '</td>'
        + '<td class="nowrap">' + (v.targetDate ? esc(v.targetDate) : '<span class="muted">—</span>')
        + '<div class="sv-sub">未排计划</div></td>'
        + '<td class="nowrap"><span class="muted">—</span><div class="sv-sub">未发布</div></td>'
        + '<td><span class="sv-row-acts">'
        + '<button class="btn sm" type="button" data-sv-open-version="' + esc(v.versionId) + '">详情</button>'
        + '<button class="btn sm ghost" type="button" data-sv-detail="' + esc(v.versionId) + '" title="覆盖范围与发布记录速览">覆盖</button>'
        + '</span></td></tr>';
    });
  }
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
    if(!plans().length) return state.setId
      ? emptyHTML("这个项目集还没有发布计划", "发布计划在版本的「发布」页排期后生成，也可以从左侧「发布计划」统一新建", "")
      : emptyHTML("还没有发布计划", "在具体项目集的版本里排期，这里会汇总全部项目集的计划", "");
    return emptyHTML("没有匹配的发布计划", "调整计划状态或搜索词后重试", "reset");
  }
  var html = '<div class="tbl-wrap sv-tbl-wrap"><table class="phase-tbl sv-tbl"><colgroup>'
    + '<col style="width:22%"><col style="width:23%"><col style="width:18%"><col style="width:14%"><col style="width:11%"><col style="width:8%"><col style="width:4%">'
    + '</colgroup><thead><tr><th>发布计划</th><th>对应版本</th><th>覆盖项目</th><th>发布窗口</th><th>检查</th><th>状态</th><th>操作</th></tr></thead><tbody>';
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
      + '<td><button class="btn sm" type="button" data-sv-plan="' + esc(p.id) + '">查看</button></td>'
      + '</tr>';
  });
  return html + '</tbody></table></div>';
}

/* 记录行上的需求摘要：同一次发布里按需求去重，最多露出 2 条标题 */
function recordDemands(r){
  var seen = {}, out = [];
  ((r && r.items) || []).forEach(function(i){
    var key = i.demandId || i.demandNo || i.demandTitle;
    if(!key || seen[key]) return;
    seen[key] = 1;
    out.push({ title: i.demandTitle || (i.demandNo ? "需求 " + i.demandNo : "未命名需求") });
  });
  return out;
}
var RECORD_OP = { deploy:"发布", publish:"发布", redeploy:"重部署", rollback:"回滚" };
/* 记录页签明示缺口：哪些版本的记录没拉到，可逐个重试，不让列表假装完整 */
function recErrNoticeHTML(){
  var ids = Object.keys(recordErrors);
  if(!ids.length) return "";
  return '<div class="alert warn sv-alert sv-rec-err"><span><b>' + ids.length + ' 个版本的发布记录拉取失败</b>：下方列表不含这些版本的记录。</span>'
    + ids.slice(0, 5).map(function(id){
        var v = versionById(id);
        return '<button class="link-btn" type="button" data-sv-rec-retry="' + esc(id) + '">重试 ' + esc(v ? v.versionName : id) + '</button>';
      }).join("")
    + (ids.length > 5 ? '<span class="sv-sub">等 ' + ids.length + ' 个版本，可用工具条「刷新」全部重试</span>' : "")
    + '</div>';
}
function recordsTableHTML(rows){
  var notice = recErrNoticeHTML();
  if(!rows.length){
    return notice + (records.length
      ? emptyHTML("没有匹配的发布记录", "调整环境或搜索词后重试", "reset")
      : emptyHTML("还没有发布记录", "在版本里记录一次生产发布后，这里会按发布时间倒序汇总", ""));
  }
  var html = notice + '<div class="tbl-wrap sv-tbl-wrap"><table class="phase-tbl sv-tbl"><colgroup>'
    + '<col style="width:14%"><col style="width:24%"><col style="width:15%"><col style="width:17%"><col style="width:18%"><col style="width:12%">'
    + '</colgroup><thead><tr><th>发布记录</th><th>版本</th><th>环境 · 结果</th><th>发布时间</th><th>上线需求</th><th>操作</th></tr></thead><tbody>';
  rows.forEach(function(pair){
    var r = pair.record, v = pair.version;
    var demands = recordDemands(r);
    var op = RECORD_OP[r.operation] || "发布";
    var isRollback = r.operation === "rollback";
    var result = r.result === "success" ? "成功" : r.result === "failed" ? "失败" : (r.result || "—");
    var envResult = isRollback
      ? '<span class="tag tag-warning">' + esc(releaseEnvironmentName(r.environment)) + '回滚 · ' + esc(result) + '</span>'
      : '<span class="tag ' + (r.result === "success" ? "tag-success" : "tag-danger") + '">' + esc(releaseEnvironmentName(r.environment)) + ' · ' + esc(result) + '</span>';
    html += '<tr class="data">'
      + '<td><div class="mono sv-strong">' + esc(recordNo(r)) + '</div><div class="sv-sub">' + esc(op) + '</div></td>'
      + '<td><button class="link-btn sv-vname" type="button" data-sv-open-version="' + esc(v.versionId) + '" title="打开版本详情页">' + esc(v.versionName) + '</button>'
      + '<div class="sv-sub">' + (coverageOf(v).length > 1 ? "项目集版本" : "项目版本") + '</div></td>'
      + '<td>' + envResult + '</td>'
      + '<td class="nowrap">' + esc(fmtReleaseTime(r.occurredAt)) + '</td>'
      + '<td>' + (demands.length
          ? '<span class="sv-strong">' + demands.length + ' 条需求</span><div class="sv-sub">' + esc(demands.slice(0, 2).map(function(d){ return d.title; }).join("、")) + '</div>'
          : '<span class="muted">—</span>')
      + '</td>'
      + '<td><button class="btn sm" type="button" data-sv-record="' + esc(r.id) + '" data-sv-record-version="' + esc(v.versionId) + '">查看</button></td>'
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
    sub:"从「每项目各建」到「一条版本覆盖一个项目集」",
    body:'<div class="sv-why">'
      + '<div class="sv-why-nums">'
      + '<div class="box"><div class="k">现状 · 每项目各建版本</div><div class="v">20</div><div class="s">条版本 · 20 条发布记录</div></div>'
      + '<div class="arrow">→</div>'
      + '<div class="box new"><div class="k">建议 · 项目集版本</div><div class="v">1</div><div class="s">条版本 · 1 条记录 · 覆盖 20 个项目</div></div>'
      + '</div>'
      + '<div class="sv-why-scroll"><table class="sv-cmp"><thead><tr><th>维度</th><th>现状：每项目各建版本</th><th>建议：项目集版本</th></tr></thead><tbody>'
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
  if(!state.setId){ toast("先选择具体项目集，再新建发布计划", "warn"); return; }
  if(!deliverableWritable(state.setId).length){ toast("你对集内项目没有写权限，无法新建发布计划", "warn"); return; }
  import("./plan-wizard.js").then(function(m){ m.openPlanWizard({ from:"set-versions" }); })
    .catch(function(ex){ toast(ex && ex.message || "打不开新建计划向导", "bad"); });
}

/* 全部项目集下没有唯一的归属：先选项目集（或未归组项目），再走原来的新建流程 */
function openNewVersionPicker(){
  var setOpts = newVersionSets();
  var loose = looseWritableProjects();
  if(!setOpts.length && !loose.length){ toast("当前没有可写项目，先在「项目」里创建项目或申请写权限", "warn"); return; }
  var setRows = setOpts.map(function(s){
    var n = deliverableWritable(s.id).length;
    return '<button class="sv-proj-row" type="button" data-sv-nv-set="' + esc(s.id) + '">'
      + '<span class="sv-strong">' + esc(s.name) + '</span>'
      + '<span class="spacer"></span>'
      + '<span class="sv-sub">' + n + ' 个可写项目</span>'
      + '<span class="sv-go">新建版本 →</span></button>';
  }).join("");
  var looseRows = loose.map(function(p){
    return '<button class="sv-proj-row" type="button" data-sv-nv-project="' + esc(p.id) + '">'
      + '<span class="sv-strong">' + esc(p.name) + '</span>'
      + '<span class="spacer"></span>'
      + '<span class="sv-sub">未归组 · 单项目版本</span>'
      + '<span class="sv-go">新建版本 →</span></button>';
  }).join("");
  openSheet(sheetShell({
    title:"新建版本",
    sub:"版本归属项目集，先选一个项目集；未归组项目单独建项目版本",
    body:(setRows ? '<div class="sv-section"><div class="sv-section-title">项目集 · ' + setOpts.length + '</div>' + setRows + '</div>' : "")
      + (looseRows ? '<div class="sv-section"><div class="sv-section-title">未归组项目 · ' + loose.length + '</div>' + looseRows + '</div>' : ""),
    foot:'<div class="sheet-foot"><div class="spacer"></div><button class="btn" type="button" data-sv-close>取消</button></div>'
  }));
}
function startNewVersionInSet(setId){
  if(!validSetId(setId) || !deliverableWritable(setId).length){ toast("该项目集没有可写项目", "warn"); return; }
  if(state.setId !== setId){
    state.setId = setId;
    state.project = "all"; state.status = "all"; state.env = "all"; state.q = "";
    state.chip = "all"; state.sort = "created"; state.sortDir = "desc";
    try{ history.pushState(null, "", routeHash()); }
    catch(e){ window.location.hash = routeHash(); }
    loadSet(true);
  }
  openNewVersion();
}
/* 未归组项目没有集内覆盖范围：按单项目版本走项目版本页的新建弹窗 */
function startNewVersionInProject(projectId){
  if(!projectId || !canEditReq(projectId)){ toast("你对该项目只有查看权限", "warn"); return; }
  closeSheet();
  rt.phaseReqId = projectId;
  var h = "#/phase?new=1";
  try{ history.pushState(null, "", h); }
  catch(e){ window.location.hash = h; }
  showView("phase");
}

function openNewVersion(){
  if(openingNew) return;
  if(!state.setId){ openNewVersionPicker(); return; }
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
      + '<select id="svNvOwner" data-sv-nv-owner data-people-native="1">' + ownerOptsHTML + '</select></div>'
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
    + '<input id="svNvName" type="text" maxlength="40" value="' + esc(nv.name) + '" placeholder="例如：1.4.0-r20261230">'
    + '<span class="hint">推荐按「版本号-r日期」命名，如 1.4.0-r20261230；r = Release，日期取计划发布日，表示当天交付的最终版本。</span></div>'
    + '<div class="field"><label for="svNvStart">计划开始日期</label><input id="svNvStart" type="date" value="' + esc(nv.start) + '"></div>'
    + '<div class="field"><label for="svNvTarget">计划发布日</label><input id="svNvTarget" type="date" value="' + esc(nv.target) + '"></div>'
    + '<div class="field full"><label>覆盖项目 <span class="sv-sub">' + (isContainer(owner) ? "公共容器只承接版本，不作为交付项目" : "主项目会自动包含") + '</span></label>'
    + '<div class="sv-pick-group">'
    + '<div class="sv-pick-head"><span>' + esc(setName(state.setId)) + ' · 覆盖项目</span>'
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
  openSheet(sheetShell({ title:"新建项目集版本", sub:setName(state.setId) + " · 1 条版本覆盖多个项目", body:body, foot:foot }), "#svNvName");
  if(!String(nv.name || "").trim()){
    var ownerId = nv.ownerId;
    loadVersionNames(ownerId).then(function(names){
      var nameInput = layer.querySelector("#svNvName"), targetInput = layer.querySelector("#svNvTarget");
      if(!nv || nv.ownerId !== ownerId || !nameInput || nameInput.dataset.versionSuggestion) return;
      if(String(nameInput.value || "").trim()) return;
      nameInput.dataset.versionSuggestion = "1";
      bindVersionNameSuggestion(nameInput, targetInput, names, {
        onApply: function(next){ if(nv) nv.name = next; }
      });
    });
  }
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
    if(v && v.id){
      state.tab = "versions";
      state.project = "all"; state.status = "all"; state.env = "all"; state.q = "";
      state.chip = "all"; state.sort = "created"; state.sortDir = "desc";
      emptyOpen = true;
      revealVersionId = v.id;
      try{ history.replaceState(null, "", routeHash()); }catch(ex){ /* 忽略 */ }
    }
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
function revealCreatedVersion(){
  if(!revealVersionId || !host) return;
  var row = host.querySelector('[data-sv-row="' + revealVersionId + '"]');
  revealVersionId = "";
  if(!row) return;
  row.classList.add("is-flash");
  try{ row.scrollIntoView({ block:"center", behavior:"smooth" }); }catch(e){ /* 忽略 */ }
  var link = row.querySelector("[data-sv-open-version]");
  if(link){ try{ link.focus({ preventScroll:true }); }catch(e){ /* 忽略 */ } }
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
    API.getAllPagedGroups("/api/versions/" + encodeURIComponent(versionId) + "/members", {}, ["manual", "owners", "testers"]).catch(function(){ return null; })
  ]).then(function(rs){
    var full = rs[0];
    detail = full || {};
    if(rs[1] === null){
      detailMembers = null;
    }else{
      var m = rs[1] || {};
      detailMembers = {
        manual: m.manual || [],
        owners: m.owners || [],
        testers: m.testers || [],
        totalCount: m.totalCount || 0,
        canManage: m.canManage === true
      };
    }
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
  var key = statusKey({ versionStatus:v.status, coverageProjects:v.coverageProjects || [] });
  if(key === "partial") return { key:"partial", label:"部分发布", tone:"tag-warning" };
  var meta = VERSION_STATUS_META[key] || VERSION_STATUS_META.planned;
  return { key:key, label:meta.name, tone:meta.tone };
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
      people.push({
        name: r.userName || r.userId || "未知成员",
        org: [r.companyName, r.department, r.jobTitle].filter(Boolean).join(" · "),
        kind: k
      });
    });
  });
  var total = m.totalCount != null ? Number(m.totalCount) : people.length;
  if(!total && !people.length){
    return '<div class="sv-section"><div class="sv-section-title">相关人员 · 0</div>'
      + '<div class="sv-sub">暂无相关人员；工作项负责人与提测收件人会自动出现，可在完整版本页添加并提醒。</div></div>';
  }
  var chips = people.map(function(p){
    var tag = p.kind === "owners" ? "负责人" : p.kind === "testers" ? "测试" : "";
    var title = p.name + (p.org ? " · " + p.org : "");
    return '<span class="sv-member-chip' + (p.kind === "owners" ? " owner" : "") + '" title="' + esc(title) + '" aria-label="' + esc(title) + '">'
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
  var recErr = !!recordErrors[v.id];
  var canEdit = canEditReq(v.reqId) && !v.contentLocked && (v.status === "planned" || v.status === "active") && !detailEdit;
  var banner;
  if(cov.length && released >= cov.length){
    banner = '<div class="alert ok sv-alert"><span><b>已发布</b>：' + cov.length + ' 个覆盖项目均已随发布记录上线。</span></div>';
  }else if(released > 0){
    var left = cov.filter(function(c){ return !c.released; }).map(function(c){ return projectName(c.projectId); });
    banner = '<div class="alert warn sv-alert"><span><b>部分发布</b>：未包含 ' + esc(left.join("、")) + '。再次发布只补剩余项目，不新建版本；已发布项目如需纠正，先在发布记录中回滚。</span></div>';
  }else{
    var bad = cov.filter(function(c){ return !covReady(c); });
    if(!tasks) banner = '<div class="alert warn sv-alert"><span><b>还没有挂入工作项</b>：先在各项目把工作项挂入这个版本，再记录发布。</span></div>';
    else if(!bad.length) banner = '<div class="alert ok sv-alert"><span><b>整体就绪</b>：' + cov.length + ' 个覆盖项目均无被阻塞工作项，可整版发布。</span></div>';
    else banner = '<div class="alert warn sv-alert"><span><b>整体未就绪</b>：' + bad.map(function(c){
      var n = projectName(c.projectId);
      if(!Number(c.taskCount)) return esc(n) + " 待规划范围";
      if(Number(c.blockedCount) > 0) return esc(n) + " " + c.blockedCount + " 个被阻塞";
      return esc(n) + " " + ((Number(c.taskCount) || 0) - (Number(c.doneCount) || 0)) + " 项未完成";
    }).join("；") + '。可整版发布但记偏差，或先补完再发。</span></div>';
  }
  var covByPid = {};
  cov.forEach(function(c){ covByPid[c.projectId] = c; });
  if(recErr){
    /* 记录缺失时不给「已发布/整体就绪」结论，避免把拉取失败当发布事实 */
    banner = '<div class="alert warn sv-alert"><span><b>发布记录暂不可用</b>：已发布范围待记录恢复后确认。</span>'
      + '<button class="link-btn" type="button" data-sv-rec-retry="' + esc(v.id) + '">重试</button></div>';
  }
  /* 调整范围时列出集内全部可交付项目：未覆盖的项目显示「将加入/不包含」，不必先退出再加。 */
  var editList = detailEdit
    ? setProjects(versionSetId(v)).filter(function(p){ return !isContainer(p); }).map(function(p){ return { projectId:p.id }; })
    : cov.map(function(c){ return { projectId:c.projectId }; });
  var covRows = editList.map(function(item){
    var pid = item.projectId;
    var c = covByPid[pid];
    var p = projectById(pid);
    var checked = detailEdit ? !!detailCov[pid] : !!(c && c.released);
    var mainTag = pid === v.reqId ? ' <span class="tag tag-ghost">主项目</span>' : "";
    if(detailEdit){
      /* 已发布的覆盖项目在首发后冻结：勾选禁用 + 行内说明，别让用户勾完保存才吃 422 */
      var canPick = canEditReq(pid) && !(p && p.id === v.reqId) && !(c && c.released);
      var frozenNote = c && c.released
        ? '<span class="sv-sub">已随发布记录上线 · 范围冻结，纠正走发布记录回滚</span>'
        : "";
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
        + frozenNote
        + (c.released ? '<span class="tag tag-success">已发布</span>' : canPick ? '' : '<span class="tag tag-ghost">只读</span>')
        + '</label>';
    }
    var t = Number(c.taskCount) || 0, d = Number(c.doneCount) || 0;
    var pct = t ? Math.round(d * 100 / t) : 0;
    var gate = c.released ? '<span class="tag tag-success">已发布</span>'
      : !t ? '<span class="tag tag-ghost">待规划</span>'
      : Number(c.blockedCount) > 0 ? '<span class="tag tag-danger">' + c.blockedCount + ' 被阻塞</span>'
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
  }else if(v.canPublish && v.status !== "released" && v.status !== "closed" && v.status !== "canceled"){
    actions.push(tasks
      ? '<button class="btn primary" type="button" data-sv-release="' + esc(v.id) + '">' + (released ? "补记发布" : "记录发布") + '</button>'
      : '<button class="btn" type="button" disabled title="先在版本里挂入工作项">记录发布</button>');
  }
  var recHTML = recErr && !list.length
    ? '<div class="sv-section"><div class="sv-section-title">发布记录</div>'
      + '<div class="sv-sub warn">发布记录暂不可用 '
      + '<button class="link-btn sv-rec-retry" type="button" data-sv-rec-retry="' + esc(v.id) + '">重试</button></div></div>'
    : list.length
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
    + '<div><div class="sv-meta-k">版本形态</div><div class="sv-meta-v">' + (cov.length > 1 ? "项目集版本" : "项目版本") + '</div></div>'
    + '<div><div class="sv-meta-k">主项目</div><div class="sv-meta-v">' + esc(projectName(v.reqId)) + '</div></div>'
    + '<div><div class="sv-meta-k">覆盖项目</div><div class="sv-meta-v">' + cov.length + ' 个</div></div>'
    + '<div><div class="sv-meta-k">版本范围</div><div class="sv-meta-v">' + tasks + ' 工作项 · ' + demands + ' 需求</div></div>'
    + '<div><div class="sv-meta-k">就绪</div><div class="sv-meta-v">' + ready + '/' + cov.length + ' 项目</div></div>'
    + '<div><div class="sv-meta-k">发布记录</div><div class="sv-meta-v mono">' + (recErr ? '<span class="sv-sub warn">暂不可用</span>' : esc(latestNo || "—")) + '</div></div>'
    + '</div>'
    + banner
    + '<div class="sv-section"><div class="sv-section-title">覆盖项目 · ' + cov.length + '</div>'
    + (covRows || '<div class="sv-sub">尚未设置覆盖项目</div>') + '</div>'
    + detailMembersHTML()
    + (v.description ? '<div class="sv-section"><div class="sv-section-title">版本说明</div><div class="sv-desc">' + esc(v.description) + '</div></div>' : "")
    + recHTML
    + '<div class="sv-note">' + (v.contentLocked
        ? '版本已按覆盖项目全量发布，范围与成员关系冻结；如需改动，先在发布记录中回滚对应项目。'
        : '版本只算一次：项目页只显示本项目贡献，集页显示整版本进度；部分发布后仍可继续补剩余项目；移出项目不删除其历史工作项。')
    + '</div>';
  var picked = Object.keys(detailCov).filter(function(id){
    var p = projectById(id);
    return detailCov[id] && p && !isContainer(p);
  }).length;
  var foot = '<div class="sheet-foot"><div class="hint">' + (detailEdit
      ? '覆盖 ' + picked + ' 个项目 · 只调整覆盖范围，不删除工作项'
      : '发布记录与统计以整条版本为单位') + '</div>'
    + '<div class="spacer"></div>' + actions.join("") + '</div>';
  var subParts = [];
  if(state.setId) subParts.push(setName(state.setId));
  subParts.push(cov.length > 1 ? "项目集版本" : "项目版本");
  subParts.push(cov.length + " 个覆盖项目");
  if(v.targetDate) subParts.push(v.targetDate);
  openSheet(sheetShell({
    title:v.name,
    sub:subParts.join(" · "),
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

/* ---- 记录发布：统一走记录发布页，避免集页与版本页各有一套确认提交 ---- */

function openRecordRelease(versionId){
  var v = versionById(versionId);
  if(!v){ toast("版本已不可见，请刷新", "warn"); return; }
  var open = plans().filter(function(p){
    return p.versionId === versionId && p.status !== "completed" && p.status !== "canceled";
  });
  var ready = open.filter(function(p){ return p.status === "ready"; })[0];
  var planId = (ready || open[0] || {}).id || "";
  import("./record.js").then(function(m){
    m.openRecordPage({ versionId:versionId, reqId:v.reqId || "", planId:planId });
  }).catch(function(ex){ toast(ex && ex.message || "打不开记录发布", "bad"); });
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
function aiSummaryPrompt(){
  var unready = [];
  versions.forEach(function(v){
    if(["released", "closed", "canceled"].indexOf(v.versionStatus) >= 0) return;
    coverageOf(v).forEach(function(c){
      if(!covReady(c)) unready.push(projectName(c.projectId));
    });
  });
  unready = unready.filter(function(n, i, arr){ return arr.indexOf(n) === i; }).slice(0, 8);
  var scope = scopeProjects();
  aiDraft("请总结" + (state.setId ? "项目集「" + setName(state.setId) + "」" : "全部项目") + "的版本与发布情况："
    + scope.length + " 个项目、" + versions.length + " 个版本、" + records.length + " 条发布记录"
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
    + '<div><div class="sv-meta-k">操作 · 结果</div><div class="sv-meta-v">' + esc(RECORD_OP[r.operation] || "发布")
      + ' · ' + esc(r.result === "success" ? "成功" : r.result === "failed" ? "失败" : r.result || "—") + '</div></div>'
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
      + (v ? '<button class="btn" type="button" data-sv-delivery="' + esc(v.versionId) + '" data-sv-delivery-release="' + esc(r.id) + '">交付报告</button>' : '')
      + (v ? '<button class="btn soft" type="button" data-sv-open-version="' + esc(v.versionId) + '">打开版本</button>' : '')
      + '</div>' }));
}

/* ---- 导航 ---- */

function goSet(id){
  var next = id || "";
  if(next === state.setId) return;
  if(next && !validSetId(next)) next = "";
  state.setId = next;
  state.project = "all"; state.status = "all"; state.env = "all"; state.q = "";
  state.chip = "all"; state.sort = "created"; state.sortDir = "desc";
  try{ history.pushState(null, "", routeHash()); }
  catch(e){ window.location.hash = routeHash(); }
  loadSet(false);
}
function openProjectCockpit(projectId){
  if(!projectId) return;
  closeSheet();
  showProjectCockpit(projectId);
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
function openDeliveryNote(versionId, releaseId){
  var h = "#/delivery?versionId=" + encodeURIComponent(versionId) + (releaseId ? "&releaseId=" + encodeURIComponent(releaseId) : "");
  try{ history.pushState(null, "", h); }
  catch(e){ window.location.hash = h; }
  showView("delivery");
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
  var recRetry = e.target.closest("[data-sv-rec-retry]");
  if(recRetry){ retryRecords(recRetry.dataset.svRecRetry); return; }
  var nvSet = e.target.closest("[data-sv-nv-set]");
  if(nvSet){ startNewVersionInSet(nvSet.dataset.svNvSet); return; }
  var nvProj = e.target.closest("[data-sv-nv-project]");
  if(nvProj){ startNewVersionInProject(nvProj.dataset.svNvProject); return; }
  var pendingTask = e.target.closest("[data-sv-pending-task]");
  if(pendingTask){
    var task = pendingTaskMap[pendingTask.dataset.svPendingTask];
    if(task){ closeSheet(); openTaskDrawer(null, task); }
    return;
  }
  var layerProj = e.target.closest("[data-sv-open-project]");
  if(layerProj){ openProjectCockpit(layerProj.dataset.svOpenProject); return; }
  if(e.target.closest("[data-sv-ai='nv-desc']")){ aiDraftNewDesc(); return; }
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
  if(e.target.closest("[data-sv-cov-edit]")){
    detailEdit = true; detailCov = {};
    (detail.coverageProjects || []).forEach(function(c){ detailCov[c.projectId] = true; });
    renderDetailSheet();
    return;
  }
  if(e.target.closest("[data-sv-cov-cancel]")){ detailEdit = false; renderDetailSheet(); return; }
  if(e.target.closest("[data-sv-cov-save]")){ saveCoverage(); return; }
  var dl = e.target.closest("[data-sv-delivery]");
  if(dl){ closeSheet(); openDeliveryNote(dl.dataset.svDelivery, dl.dataset.svDeliveryRelease); return; }
  var ov = e.target.closest("[data-sv-open-version]");
  if(ov){ closeSheet(); openVersionPage(ov.dataset.svOpenVersion); return; }
  var relBtn = e.target.closest("[data-sv-release]");
  if(relBtn){ closeSheet(); openRecordRelease(relBtn.dataset.svRelease); return; }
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
  }
}

function onHostClick(e){
  var recRetry = e.target.closest("[data-sv-rec-retry]");
  if(recRetry){ retryRecords(recRetry.dataset.svRecRetry); return; }
  var kpi = e.target.closest("[data-sv-kpi]");
  if(kpi){ drillKpi(kpi.dataset.svKpi); return; }
  var proj = e.target.closest("[data-sv-open-project]");
  if(proj){ openProjectCockpit(proj.dataset.svOpenProject); return; }
  if(e.target.closest("[data-sv-why]")){ openWhy(); return; }
  if(e.target.closest("[data-sv-guide]")){ showView("version-guide"); return; }
  if(e.target.closest("[data-sv-callout-hide]")){
    try{ localStorage.setItem("hg.sv.calloutHidden", "1"); }catch(err){ /* 忽略 */ }
    render(); return;
  }
  if(e.target.closest("[data-sv-callout-show]")){
    try{ localStorage.removeItem("hg.sv.calloutHidden"); }catch(err){ /* 忽略 */ }
    render(); return;
  }
  if(e.target.closest("[data-sv-ai-summary]")){ aiSummaryPrompt(); return; }
  var chip = e.target.closest("[data-sv-chip]");
  if(chip){ state.chip = chip.dataset.svChip; render(); return; }
  if(e.target.closest("[data-sv-sortdir]")){
    state.sortDir = svSortDir() === "desc" ? "asc" : "desc";
    render();
    return;
  }
  var tab = e.target.closest("[data-sv-tab]");
  if(tab){ setTab(tab.dataset.svTab); return; }
  if(e.target.closest("[data-sv-refresh]")){ loadSet(true); return; }
  if(e.target.closest("[data-sv-new]")){ openNewVersion(); return; }
  if(e.target.closest("[data-sv-new-plan]")){ openNewPlan(); return; }
  if(e.target.closest("[data-sv-reset]")){
    state.project = "all"; state.status = "all"; state.env = "all"; state.q = "";
    state.chip = "all"; state.sort = "created"; state.sortDir = "desc";
    render(); return;
  }
  var detailBtn = e.target.closest("[data-sv-detail]");
  if(detailBtn){ openDetail(detailBtn.dataset.svDetail); return; }
  var openBtn = e.target.closest("[data-sv-open-version]");
  if(openBtn){ openVersionPage(openBtn.dataset.svOpenVersion); return; }
  var releaseBtn = e.target.closest("[data-sv-release]");
  if(releaseBtn){ openRecordRelease(releaseBtn.dataset.svRelease); return; }
  var planBtn = e.target.closest("[data-sv-plan]");
  if(planBtn){ openPlan(planBtn.dataset.svPlan); return; }
  var recBtn = e.target.closest("[data-sv-record]");
  if(recBtn){ openRecord(recBtn.dataset.svRecordVersion, recBtn.dataset.svRecord); return; }
  var openVer = e.target.closest("[data-sv-open-version]");
  if(openVer){ openVersionPage(openVer.dataset.svOpenVersion); return; }
  var emptyToggle = e.target.closest("[data-sv-empty-toggle]");
  if(emptyToggle){
    var tbl = emptyToggle.closest("table");
    var open = !(tbl && tbl.classList.contains("show-empty"));
    emptyOpen = open;
    if(tbl) tbl.classList.toggle("show-empty", open);
    emptyToggle.setAttribute("aria-expanded", String(open));
    return;
  }
  /* 整行单击直接进版本详情页；覆盖范围速览保留在行内「覆盖」按钮 */
  var row = e.target.closest("tr[data-sv-row]");
  if(row && !e.target.closest("button,a,input,select,label")){ openVersionPage(row.dataset.svRow); return; }
  var goProjects = e.target.closest("[data-sv-go-projects]");
  if(goProjects){ showView("projects"); return; }
}
function onHostChange(e){
  var setSel = e.target.closest("[data-sv-set]");
  if(setSel){ goSet(setSel.value); return; }
  var f = e.target.closest("[data-sv-filter]");
  if(f){
    state[f.dataset.svFilter] = f.value;
    if(f.dataset.svFilter === "sort") state.sortDir = SV_SORT_DEFAULT_DIR[f.value] || "asc";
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
  var changed = tab !== state.tab;
  state.tab = tab;
  state.q = "";
  /* 版本状态与计划状态不是一套值，切页签必须回到「全部」；环境筛选也只属于发布记录 */
  state.status = "all";
  state.env = "all";
  var h = routeHash();
  if(String(window.location.hash || "") !== h){
    try{
      if(changed) history.pushState(null, "", h);
      else history.replaceState(null, "", h);
    }catch(e){ try{ window.location.hash = h; }catch(e2){ /* 忽略 */ } }
  }
  render();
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
    if(e.key === "Escape" && e.target && e.target.matches && e.target.matches("[data-sv-q]") && state.q){
      e.preventDefault();
      state.q = "";
      render();
      var input = host.querySelector("[data-sv-q]");
      if(input) input.focus();
    }
  });
  window.addEventListener("ds:delivery-changed", function(){
    if(document.body.dataset.view === "set-versions") loadSet(true);
  });
}
