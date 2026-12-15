/* views/release · 发布计划工作台子页（#/release?id=&reqId=&tab=）
   工作台按原型收为三步：计划范围 / 实际发布 / 历史与内容；旧的 tab=content 归到最后一步。
   步骤和版本都在 URL 里，刷新、分享、后退都回到同一步；关闭回到版本页。
   工作区本身仍由 phase.js 的同一份代码挂载，校验、留痕、幂等都没有第二套。 */

import { API } from "../core/api.js";
import { showView } from "../core/router.js";
import { icon } from "../core/icons.js";
import { mountSingleScope } from "../core/project-scope-selector.js";
import { projectOptionsHTML, projectRefsEnriched, reqSetId, rt } from "../core/state.js";
import { UI, esc, toast } from "../core/ui.js";
import { planStatusName, planStatusTone, releaseEnvironmentName, releasePlanNoText } from "../lib/format.js";
import { mountReleaseWorkspace, takeReleaseIntent } from "./phase.js";

function num(v){ return Number(v) || 0; }
var TAB_KEYS = ["plan", "actual", "history", "content"];
var host = null, handle = null;

function parseRoute(){
  var raw = String(window.location.hash || "").replace(/^#\/?/, "");
  var qi = raw.indexOf("?");
  if((qi >= 0 ? raw.substring(0, qi) : raw) !== "release") return null;
  var p = new URLSearchParams(qi >= 0 ? raw.substring(qi + 1) : "");
  var tab = p.get("tab") || "plan";
  /* 旧链接的 tab=content 并入「历史与内容」步骤 */
  if(tab === "content") tab = "history";
  return {
    id: p.get("id") || "",
    reqId: p.get("reqId") || "",
    versionId: p.get("versionId") || "",
    versionName: p.get("versionName") || "",
    plan: p.get("plan") || "",
    prep: p.get("prep") || "",
    tab: TAB_KEYS.indexOf(tab) >= 0 ? tab : "plan",
    time: p.get("time") || "",
    from: p.get("from") || "",
    set: p.get("set") || ""
  };
}
function routeHash(r){
  var h = "#/release?id=" + encodeURIComponent(r.id);
  if(r.reqId) h += "&reqId=" + encodeURIComponent(r.reqId);
  if(r.plan) h += "&plan=" + encodeURIComponent(r.plan);
  if(r.prep) h += "&prep=" + encodeURIComponent(r.prep);
  if(r.from) h += "&from=" + encodeURIComponent(r.from);
  if(r.set) h += "&set=" + encodeURIComponent(r.set);
  if(r.tab && r.tab !== "plan") h += "&tab=" + r.tab;
  return h;
}
/* 换页签压一条历史：浏览器后退能回到上一个页签，分享出去的链接也带着页签 */
function syncTabHash(tab){
  var r = parseRoute();
  if(!r || !r.id) return;
  var h = routeHash({ id:r.id, reqId:r.reqId, plan:r.plan, tab:tab, from:r.from, set:r.set });
  if(window.location.hash === h) return;
  try{ history.pushState(null, "", h); }
  catch(e){ window.location.hash = h; }
}

export function openReleasePage(opts){
  var r = { id: opts.id, reqId: opts.reqId || "", plan: opts.planId || "", prep: opts.prep || "", tab: opts.tab || "plan",
    from: opts.from || "", set: opts.set || "" };
  try{ history.pushState(null, "", routeHash(r)); }
  catch(e){ window.location.hash = routeHash(r); }
  showView("release");
}

function destroy(){
  if(handle && handle.destroy) handle.destroy();
  handle = null;
}
function goPhase(mode){
  var h = "#/phase" + (mode ? "?pmode=" + mode : "");
  try{ history.pushState(null, "", h); }
  catch(e){ window.location.hash = h; }
  showView("phase");
}
/* 原型：新建发布计划一律走 4 步向导；从列表进入不带预选版本 */
function goPlanWizard(opts){
  import("./plan-wizard.js").then(function(m){ m.openPlanWizard(opts || {}); })
    .catch(function(ex){ toast(ex && ex.message || "打不开新建计划向导", "bad"); });
}
/* 带版本上下文进来时回版本详情的发布页签；来源上下文（项目集入口）继续原样带回去 */
function backToVersionPage(){
  if(!planListState.versionId) return;
  var h = "#/version?id=" + encodeURIComponent(planListState.versionId);
  if(planListState.versionReqId) h += "&reqId=" + encodeURIComponent(planListState.versionReqId);
  if(planListState.versionFrom) h += "&from=" + encodeURIComponent(planListState.versionFrom);
  if(planListState.versionSet) h += "&set=" + encodeURIComponent(planListState.versionSet);
  h += "&tab=releases";
  try{ history.pushState(null, "", h); }
  catch(e){ window.location.hash = h; }
  showView("version");
}
function emptyState(msg){
  destroy();
  host.innerHTML = '<div class="release-page"><div class="panel"><div class="panel-head"><h3>没有可打开的发布计划</h3></div>'
    + '<div class="stack"><p class="hint">' + esc(msg) + '</p>'
    + '<div class="rel-empty-acts"><button class="btn sm primary" type="button" data-release-empty-back>去版本页创建计划</button>'
    + '<button class="btn sm" type="button" data-release-empty-all>查看全部版本</button></div>'
    + '<p class="foot-note">历史发布记录按版本归档：在版本页打开某个已发布版本的「发布记录」查看。</p></div></div></div>';
  var btn = host.querySelector("[data-release-empty-back]");
  if(btn) btn.addEventListener("click", function(){ showView("phase"); });
  var all = host.querySelector("[data-release-empty-all]");
  if(all) all.addEventListener("click", function(){ goPhase("allversions"); });
}

/* #/release 无参数：跨项目发布计划列表（独立菜单入口）。
   计划存意图——什么时候发哪些版本；实际结果以发布记录为准。 */
var planListCache = null, planListSeq = 0;
var planListPage = { total:0, limit:20, hasMore:false, loadingMore:false };
/* 默认全部时间：与版本总览、交付报告的计划清单同一口径，历史计划不被窗口藏掉。
   排序默认创建时间倒序：编辑计划不会改变位置，顺序稳定；计划日排序可在工具条切。 */
var planListState = { scope:"all", status:"all", env:"", time:"all", q:"", sort:"created_desc", versionId:"", versionName:"", versionReqId:"", versionFrom:"", versionSet:"", watching:false };
var PLAN_TIME_DEFAULT = "all";
var PLAN_SORT_DEFAULT = "created_desc";

function enterNoParamView(){
  destroy();
  host.innerHTML = '<div class="release-page">' + UI.skeletonRows(4) + '</div>';
  var current = ++planListSeq;
  API.get("/api/release-plans", { status:"all", offset:0, limit:20 }).then(function(page){
    if(current !== planListSeq || document.body.dataset.view !== "release") return;
    page = page || {};
    planListCache = Array.isArray(page) ? page : (page.items || []);
    planListPage = { total:num(page.total) || planListCache.length, limit:num(page.limit) || 20, hasMore:!!page.hasMore, loadingMore:false };
    renderPlanList();
  }).catch(function(ex){
    if(current !== planListSeq || document.body.dataset.view !== "release") return;
    host.innerHTML = UI.emptyState({
      icon:"alert", title:"发布计划加载失败", text:ex.message || "网络异常，请稍后重试", actionLabel:"重试"
    });
    var retry = host.querySelector("[data-empty-action]");
    if(retry) retry.addEventListener("click", enterNoParamView);
  });
}
function p2(n){ return (n < 10 ? "0" : "") + n; }
/* 计划窗口按原型写全年份，避免跨年时只看月日误判 */
function fmtPlanWindow(iso){
  if(!iso) return "未定时间";
  var d = new Date(iso);
  if(isNaN(d.getTime())) return "未定时间";
  return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) + " " + p2(d.getHours()) + ":" + p2(d.getMinutes());
}
function fmtUpdated(iso){
  if(!iso) return "";
  var d = new Date(iso);
  if(isNaN(d.getTime())) return "";
  return (d.getMonth() + 1) + "-" + p2(d.getDate()) + " " + p2(d.getHours()) + ":" + p2(d.getMinutes());
}
/* 计划没有独立名称：用主版本 + 环境拼出可读标题，编号放副行做唯一标识 */
function planTitle(r){
  /* sql/138：有名称用名称；存量计划与旧接口没有名称时回退「版本名 + 环境」 */
  var custom = String(r.name || "").trim();
  if(custom) return custom;
  var name = r.versionName || splitList(r.versionNames, " / ")[0] || "发布计划";
  var env = { production:"生产", staging:"预发", test:"测试" }[r.environment] || "发布";
  return name + " " + env + "发布";
}
function checkPill(r){
  if(r.status === "draft") return '<span class="rel-check" title="计划还是草稿；标为就绪前需要先通过就绪检查">未检查</span>';
  if(r.status === "canceled") return '<span class="rel-check" title="计划已取消，不再做就绪检查">—</span>';
  if(r.checkVerdict === "block") return '<span class="rel-check is-block" title="覆盖版本的就绪检查有阻断项；处理后再标为就绪">' + (r.checkBlockers || 0) + ' 项未通过</span>';
  if(r.checkVerdict === "warn") return '<span class="rel-check is-warn" title="覆盖版本的就绪检查有提醒项，不阻断发布">' + (r.checkReminders || 0) + ' 项提醒</span>';
  if(r.checkVerdict === "pass") return '<span class="rel-check is-pass" title="覆盖版本的就绪检查全部通过">' + (r.status === "completed" ? "已通过" : "通过") + '</span>';
  return '<span class="rel-check" title="暂未计算就绪检查">未检查</span>';
}
function envDot(environment){
  var key = environment || "";
  return '<span class="rel-env is-' + esc(key) + '">' + esc(releaseEnvironmentName(environment)) + '</span>';
}
function splitList(text, sep){
  return String(text || "").split(sep).map(function(s){ return s.trim(); }).filter(Boolean);
}
function planReqIds(r){
  var ids = splitList(r.versionReqIds, ",");
  if(!ids.length && r.reqId) ids = [r.reqId];
  return ids;
}
function planProjects(rows){
  var byId = {}, order = [];
  rows.forEach(function(r){
    /* versionProjectNames 与 versionReqIds 同序（逐版本），projectNames 是去重串，不能按位置配对 */
    var names = splitList(r.versionProjectNames || r.projectNames, " / ");
    planReqIds(r).forEach(function(id, i){
      if(byId[id] != null) return;
      byId[id] = names[i] || r.projectName || id;
      order.push({ id:id, name:byId[id] });
    });
  });
  return order;
}
function planScopeOptions(rows){
  var projects = planProjects(rows);
  var chosen = planListState.scope;
  var sets = (rt.projectSets || []).filter(function(s){
    return projects.some(function(p){ return reqSetId(p.id) === s.id; });
  });
  return '<option value="all"' + (chosen === "all" ? " selected" : "") + '>全部项目</option>'
    + sets.map(function(s){
      return '<option value="set:' + esc(s.id) + '"' + (chosen === "set:" + s.id ? " selected" : "") + '>项目集 · ' + esc(s.name) + '</option>';
    }).join("")
    + projectOptionsHTML(projectRefsEnriched(projects), chosen.indexOf("set:") === 0 ? "" : chosen);
}
function planScoped(rows){
  var scope = planListState.scope;
  if(!scope || scope === "all") return rows;
  if(scope.indexOf("set:") === 0){
    var sid = scope.slice(4);
    return rows.filter(function(r){
      return planReqIds(r).some(function(id){ return reqSetId(id) === sid; });
    });
  }
  return rows.filter(function(r){ return planReqIds(r).indexOf(scope) !== -1; });
}
function planTimeIn(iso, from, to){
  if(!iso) return false;
  var t = new Date(iso).getTime();
  return !isNaN(t) && t >= from && t <= to;
}
function planFiltered(scoped){
  var now = Date.now(), day = 86400000;
  var q = String(planListState.q || "").trim().toLowerCase();
  return scoped.filter(function(r){
    if(planListState.watching && !r.watching) return false;
    if(planListState.status !== "all" && r.status !== planListState.status) return false;
    if(planListState.env && r.environment !== planListState.env) return false;
    /* 从某个版本点「全部发布计划」进来时只看覆盖该版本的计划 */
    if(planListState.versionId && splitList(r.versionIds).indexOf(planListState.versionId) === -1) return false;
    if(planListState.time === "done30"){
      if(r.status !== "completed" || !planTimeIn(r.completedAt || r.updatedAt, now - 30 * day, now)) return false;
    }else if(planListState.time === "next30" || planListState.time === "next90"){
      if(planClosed(r)) return false;
      if(r.plannedAt){
        var t = new Date(r.plannedAt).getTime();
        var span = (planListState.time === "next30" ? 30 : 90) * day;
        if(!isNaN(t) && (t < now || t > now + span)) return false;
      }
    }else if(planListState.time !== "all"){
      /* 已收口计划按历史保留；未定时间的计划不因时间窗消失（否则新建草稿会看不见） */
      var closed = r.status === "completed" || r.status === "canceled";
      if(!closed && r.plannedAt){
        var t = new Date(r.plannedAt).getTime();
        if(!isNaN(t)){
          if(planListState.time === "last30" && !planTimeIn(r.plannedAt, now - 30 * day, now)) return false;
          if(planListState.time === "quarter" && !planTimeIn(r.plannedAt, now - 90 * day, now + 90 * day)) return false;
        }
      }
    }
    if(q){
      var text = [r.name, r.planNo, r.versionNames, r.versionName, r.projectNames, r.projectName, r.ownerName, planStatusName(r.status)]
        .join(" ").toLowerCase();
      if(text.indexOf(q) === -1) return false;
    }
    return true;
  });
}
function planClosed(r){ return r.status === "completed" || r.status === "canceled"; }
/* 排序维度与方向：创建时间 / 计划日，两个维度都支持正反 */
function planSortMeta(){
  var sort = planListState.sort || PLAN_SORT_DEFAULT;
  var field = sort.indexOf("created") === 0 ? "createdAt" : "plannedAt";
  var dir = sort === "created_asc" || sort === "planned_asc" ? 1 : -1;
  return { field:field, dir:dir, byCreated:field === "createdAt" };
}
/* 列表与导出共用同一份可见行，避免「看到的」和「导出的」口径不一致。
   已收口（已完成/已取消）全局沉底；主键为空值始终排最后；同值时按创建时间倒序稳定兜底。 */
function visiblePlanRows(){
  var meta = planSortMeta();
  return planFiltered(planScoped(planListCache || [])).slice().sort(function(a, b){
    var ao = planClosed(a) ? 1 : 0, bo = planClosed(b) ? 1 : 0;
    if(ao !== bo) return ao - bo;
    var ca = String(a[meta.field] || ""), cb = String(b[meta.field] || "");
    if(!ca && cb) return 1;
    if(ca && !cb) return -1;
    if(ca !== cb) return ca < cb ? -meta.dir : meta.dir;
    var da = String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    if(da) return da;
    return String(b.id || "").localeCompare(String(a.id || ""));
  });
}
function planMonthOf(iso){
  if(!iso) return null;
  var d = new Date(iso);
  if(isNaN(d.getTime())) return null;
  return d.getFullYear() * 100 + d.getMonth() + 1;
}
/* 月份组头跟随当前排序维度：按创建时间排序就分「创建月」，按计划日排序就分「计划月」。
   已收口统一归到「已收口」组，不按日期再拆。 */
function planGroupedRowsHTML(rows, now){
  var meta = planSortMeta();
  var keyOf = function(r){
    if(planClosed(r)) return "closed";
    var m = planMonthOf(r[meta.field]);
    return m == null ? "none" : String(m);
  };
  var labels = {}, counts = {};
  rows.forEach(function(r){
    var k = keyOf(r);
    counts[k] = (counts[k] || 0) + 1;
    if(labels[k]) return;
    if(k === "closed") labels[k] = "已收口";
    else if(k === "none") labels[k] = meta.byCreated ? "更早" : "未定时间";
    else labels[k] = Math.floor(Number(k) / 100) + "年" + (Number(k) % 100) + "月";
  });
  var html = "", last = null;
  rows.forEach(function(r){
    var k = keyOf(r);
    if(k !== last){
      last = k;
      html += '<tr class="pl-group-row"><td colspan="8"><span class="pl-group-label">' + esc(labels[k])
        + '</span><span class="pl-group-count">' + counts[k] + ' 份</span></td></tr>';
    }
    html += planRowHTML(r, now);
  });
  return html;
}
function planCheckText(r){
  if(r.status === "draft") return "未检查";
  if(r.status === "canceled") return "—";
  if(r.checkVerdict === "block") return (r.checkBlockers || 0) + " 项未通过";
  if(r.checkVerdict === "warn") return (r.checkReminders || 0) + " 项提醒";
  if(r.checkVerdict === "pass") return r.status === "completed" ? "已通过" : "通过";
  return "未检查";
}
function csvCell(v){
  var s = v == null ? "" : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function loadMorePlans(){
  if(planListPage.loadingMore || !planListPage.hasMore || !planListCache) return;
  var current = planListSeq;
  planListPage.loadingMore = true;
  renderPlanList();
  API.get("/api/release-plans", { status:"all", offset: planListCache.length, limit: planListPage.limit || 20 }).then(function(page){
    if(current !== planListSeq) return;
    planListPage.loadingMore = false;
    page = page || {};
    var items = Array.isArray(page) ? page : (page.items || []);
    var seen = {};
    planListCache.forEach(function(r){ seen[r.id] = 1; });
    items.forEach(function(r){ if(r && !seen[r.id]){ seen[r.id] = 1; planListCache.push(r); } });
    planListPage.total = num(page.total) || planListPage.total;
    planListPage.hasMore = !!page.hasMore && items.length > 0;
    planListPage.limit = num(page.limit) || planListPage.limit;
    renderPlanList();
  }).catch(function(ex){
    if(current !== planListSeq) return;
    planListPage.loadingMore = false;
    toast((ex && ex.message) || "加载更多发布计划失败", "bad");
    renderPlanList();
  });
}
/* 导出当前筛选下的计划排期：与列表同一份行，编号保留供对账 */
function exportPlanSchedule(){
  if(planListPage.hasMore && planListCache){
    toast("正在汇总全部计划用于导出…", "fs");
    API.getAllPages("/api/release-plans", { status:"all" }).then(function(rows){
      planListCache = rows || [];
      planListPage.total = planListCache.length;
      planListPage.hasMore = false;
      renderPlanList();
      exportPlanSchedule();
    }).catch(function(ex){ toast((ex && ex.message) || "导出失败：计划清单加载失败", "bad"); });
    return;
  }
  var rows = visiblePlanRows();
  if(!rows.length){ toast("当前筛选没有可导出的计划", "warn"); return; }
  var lines = [["计划", "计划编号", "覆盖版本", "项目", "环境", "计划窗口", "就绪检查", "执行人", "状态", "收口时间", "更新时间"]];
  rows.forEach(function(r){
    var projects = splitList(r.versionProjectNames || r.projectNames, " / ").filter(function(v, i, arr){ return arr.indexOf(v) === i; });
    lines.push([
      planTitle(r),
      releasePlanNoText(r.planNo) || ("#" + r.id),
      splitList(r.versionNames, " / ").join("、") || r.versionName || "",
      projects.join("、"),
      releaseEnvironmentName(r.environment),
      fmtPlanWindow(r.plannedAt),
      planCheckText(r),
      r.ownerName || "未指定",
      planStatusName(r.status),
      r.status === "completed" && r.completedAt ? fmtPlanWindow(r.completedAt) : "",
      fmtPlanWindow(r.updatedAt)
    ]);
  });
  var url = URL.createObjectURL(new Blob(["\uFEFF" + lines.map(function(row){
    return row.map(csvCell).join(",");
  }).join("\r\n")], { type:"text/csv;charset=utf-8" }));
  var d = new Date(), stamp = d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate());
  var a = document.createElement("a");
  a.href = url;
  a.download = "发布计划排期-" + stamp + ".csv";
  document.body.appendChild(a);
  a.click();
  setTimeout(function(){ URL.revokeObjectURL(url); a.remove(); }, 1500);
  toast("已导出 " + rows.length + " 份计划排期");
}
function planChips(r){
  var names = splitList(r.versionNames, " / ");
  if(!names.length && r.versionName) names = [r.versionName];
  var projects = splitList(r.versionProjectNames || r.projectNames, " / ");
  var cross = Number(r.versionCount) > 1 || planReqIds(r).length > 1;
  var shown = names.slice(0, 3), rest = names.length - shown.length;
  return '<span class="release-chips">' + shown.map(function(n, i){
    var label = cross && projects[i] ? projects[i] + " · " + n : n;
    return '<span class="release-chip" title="' + esc(label) + '">' + esc(label) + '</span>';
  }).join("")
    + (rest > 0 ? '<span class="release-chip is-more" title="' + esc(names.slice(shown.length).join("、")) + '">+' + rest + '</span>' : "")
    + '</span>';
}
function planScopeSub(r){
  var projectCount = planReqIds(r).length, versionCount = Number(r.versionCount) || 1;
  if(projectCount > 1) return "跨项目计划";
  if(versionCount > 1) return versionCount + " 个版本";
  return "";
}
/* 部分发布进度：与版本详情 planCardHTML「已发 x/y」同口径（版本级，releasedVersionCount 来自覆盖版本 status），
   只标部分态——全发未收口版本详情已有「按事实收口」按钮，清单不重复提示。 */
function planReleasedBadge(r){
  var versions = Number(r.versionCount) || planReqIds(r).length || 1;
  var released = Number(r.releasedVersionCount) || 0;
  if(!(versions > 1) || released <= 0 || released >= versions) return "";
  return '<span class="tag tag-warning rel-partial-badge" title="已发 ' + released + "/" + versions
    + ' 个版本；其余版本发布后计划自动收口">已发 ' + released + "/" + versions + '</span>';
}
/* 关注星标：与需求/版本列表同一视觉；watching 为空（旧接口缓存）时不画 */
function planStarHTML(r){
  if(r.watching === undefined || r.watching === null) return "";
  var on = !!r.watching;
  return '<button class="dem-star plan-star' + (on ? " is-on" : "") + '" type="button" data-plan-star="' + esc(r.id) + '" aria-pressed="' + (on ? "true" : "false") + '" title="'
    + esc(on ? "取消关注；计划窗口变化、就绪与收口将不再通知你" : "关注后计划窗口变化、就绪与收口会通知你") + '">' + icon("star", 14) + '</button>';
}
/* 星标只改本人关注；列表重绘以同步关注人数，取消后给撤销入口 */
function togglePlanWatch(planId){
  var row = (planListCache || []).filter(function(r){ return r.id === planId; })[0];
  if(!row) return;
  var on = !!row.watching;
  var url = "/api/release-plans/" + encodeURIComponent(planId) + "/watch";
  var apply = function(res, nextOn){
    (planListCache || []).forEach(function(r){
      if(r.id !== planId) return;
      r.watching = nextOn;
      if(res && typeof res.count !== "undefined") r.watcherCount = res.count;
    });
    renderPlanList();
  };
  (on ? API.del(url) : API.post(url, {})).then(function(res){
    var nextOn = !!(res && typeof res.watching !== "undefined" ? res.watching : !on);
    apply(res, nextOn);
    if(nextOn){
      toast("已关注「" + planTitle(row) + "」", "fs");
    }else{
      UI.toastAction("已取消关注「" + planTitle(row) + "」", "撤销", function(){
        API.post(url, {}).then(function(again){
          apply(again, !!(again && again.watching));
          toast("已恢复关注", "fs");
        }).catch(function(ex){ toast(ex.message || "恢复关注失败", "bad"); });
      }, "fs", 8000);
    }
  }).catch(function(ex){ toast(ex.message || "关注操作失败", "bad"); });
}
function planRowHTML(r, now){
  var late = r.status !== "completed" && r.status !== "canceled"
    && r.plannedAt && new Date(r.plannedAt).getTime() < now;
  var open = !!(r.versionId && r.reqId);
  var canRecord = open && r.status !== "completed" && r.status !== "canceled";
  var no = releasePlanNoText(r.planNo);
  /* 原型：主行是计划标题，副行只留编号与更新时间；范围项数进 KPI 与筛选，不再占列 */
  var meta = [no || ("#" + r.id), r.updatedAt ? "更新于 " + fmtUpdated(r.updatedAt) : null]
    .filter(Boolean).join(" · ");
  var scopeSub = planScopeSub(r);
  var actual = planCompletedHTML(r);
  var acts = open
    ? '<button class="btn sm" type="button" data-rel-open-plan="' + esc(r.id) + '" data-rel-ver="' + esc(r.versionId)
      + '" data-rel-req="' + esc(r.reqId) + '" title="打开该计划覆盖版本的发布工作台">打开</button>'
      + (canRecord ? '<button class="btn sm ghost" type="button" data-rel-record-plan="' + esc(r.id) + '" data-rel-ver="' + esc(r.versionId)
        + '" data-rel-req="' + esc(r.reqId) + '" title="登记一次实际发布">记录发布</button>' : "")
      + '<button class="btn sm ghost" type="button" data-rel-delivery-plan="' + esc(r.id) + '" title="按该计划生成逐版本分章的交付报告">交付报告</button>'
      + '<button class="btn sm ghost" type="button" data-rel-share-plan="' + esc(r.id) + '" title="生成只读链接：对方无需登录即可查看计划范围与时间">分享</button>'
      + (r.status === "ready" ? '<button class="btn sm ghost" type="button" data-rel-complete-plan="' + esc(r.id)
        + '" data-rel-ver="' + esc(r.versionId) + '" title="发布事实都已成立、但计划仍停在就绪时，复核计划内版本并收口">按事实收口</button>' : "")
      + (r.status === "ready" ? '<button class="btn sm ghost" type="button" data-rel-cancel-plan="' + esc(r.id)
        + '" data-rel-ver="' + esc(r.versionId) + '" title="取消该计划；取消后不再执行，需要填写原因">取消计划</button>' : "")
      + (r.status === "completed" ? '<button class="btn sm ghost" type="button" data-rel-reopen-plan="' + esc(r.id)
        + '" data-rel-ver="' + esc(r.versionId) + '" title="回滚后仍需补发时，把已完成计划退回就绪">重开</button>' : "")
      + (r.status === "draft" || r.status === "canceled" ? '<button class="btn sm ghost" type="button" data-rel-delete-plan="' + esc(r.id)
        + '" data-rel-ver="' + esc(r.versionId) + '" title="删除草稿或已取消的计划；版本与工作项不受影响">删除</button>' : "")
    : '<span class="mute" title="该计划缺少版本关联">缺少版本</span>';
  return '<tr data-plan-row="' + esc(r.id) + '">'
    + '<td data-l="计划"><div class="pl-title-main"><b>' + esc(planTitle(r)) + '</b>' + planStarHTML(r) + '</div><div class="allv-vsub">' + esc(meta)
      + (late ? ' <span class="tag tag-warning">已过期</span>' : "") + '</div></td>'
    + '<td data-l="覆盖版本">' + planChips(r) + planReleasedBadge(r)
      + (scopeSub ? '<div class="allv-vsub" title="' + esc(scopeSub) + '">' + esc(scopeSub) + '</div>' : "") + '</td>'
    + '<td data-l="环境">' + envDot(r.environment) + '</td>'
    + '<td data-l="计划窗口"><span class="pl-win">' + esc(fmtPlanWindow(r.plannedAt)) + '</span>' + actual + '</td>'
    + '<td data-l="就绪检查">' + checkPill(r) + '</td>'
    + '<td data-l="执行人">' + esc(r.ownerName || "未指定")
      + (Number(r.watcherCount) ? '<div class="allv-vsub">关注 ' + esc(r.watcherCount) + ' 人</div>' : '') + '</td>'
    + '<td data-l="状态">' + planStatusPillHTML(r.status) + '</td>'
    + '<td data-l="操作"><div class="rel-empty-acts">' + acts + '</div></td>'
    + '</tr>';
}
function planStatusPillHTML(st){
  return '<span class="tag ' + planStatusTone(st) + ' pl-pill"><span class="dot"></span>' + esc(planStatusName(st)) + '</span>';
}
/* 已完成计划的收口时间来自覆盖版本最近一次生产成功（后端 completedAt） */
function planCompletedHTML(r){
  if(r.status !== "completed" || !r.completedAt) return "";
  return '<div class="allv-vsub pl-actual">' + esc(fmtUpdated(r.completedAt)) + ' 成功</div>';
}
function planKpis(scoped){
  var now = Date.now(), day = 86400000;
  var ready = 0, next30 = 0, draft = 0, done30 = 0;
  scoped.forEach(function(r){
    if(r.status === "ready") ready++;
    if(r.status === "draft") draft++;
    if(r.status === "completed" && planTimeIn(r.completedAt || r.updatedAt, now - 30 * day, now)) done30++;
    if(r.status !== "completed" && r.status !== "canceled" && planTimeIn(r.plannedAt, now, now + 30 * day)) next30++;
  });
  /* 原型四张卡：指标名在上、数字居中、一句口径在下 */
  return [
    [ready, "就绪待执行", "到计划窗口后执行并记录", "ready"],
    [next30, "30 天内窗口", "按计划窗口统计", "next30"],
    [draft, "草稿待完善", "通过就绪检查后才能执行", "draft"],
    [done30, "近 30 天已完成", "按计划收口时间统计", "done30"]
  ].map(function(k){
    return '<button type="button" class="pcell pl-kpi" data-pl-kpi="' + k[3] + '" title="点击按此条件筛选计划">'
      + '<span class="pl-kpi-label">' + k[1] + '</span><b>' + k[0] + '</b>'
      + '<span class="pl-kpi-sub">' + k[2] + '</span></button>';
  }).join("");
}
function planListUpdatedAt(rows){
  var latest = null;
  rows.forEach(function(r){
    if(!r.updatedAt) return;
    var t = new Date(r.updatedAt).getTime();
    if(!isNaN(t) && (latest == null || t > latest)) latest = t;
  });
  return latest == null ? "" : fmtUpdated(new Date(latest).toISOString());
}
/* 页头按原型：H1=发布计划，内联口径「N 个计划 · 跨 M 个项目 · 更新于 …」，主操作在标题行右端 */
function syncPlanListPageHead(scoped){
  if(document.body.dataset.view !== "release") return;
  var title = document.getElementById("pageTitleText"), sub = document.getElementById("pageSub");
  var pill = document.getElementById("pagePill"), acts = document.getElementById("pageActions");
  var nw = document.getElementById("newWrap");
  var projectCount = planProjects(scoped).length;
  var meta = [scoped.length + " 个计划",
    projectCount > 1 ? "跨 " + projectCount + " 个项目" : null,
    planListUpdatedAt(scoped) ? "更新于 " + planListUpdatedAt(scoped) : null].filter(Boolean).join(" · ");
  if(title) title.textContent = "发布计划";
  if(sub) sub.textContent = "计划存「打算何时、发哪些版本」；实际结果以发布记录为准。一个计划可跨项目覆盖多个版本。";
  if(pill){ pill.textContent = meta; pill.hidden = false; }
  if(acts){
    /* 从某个版本的「全部发布计划」进来：页头留返回入口，回到该版本的发布页签 */
    acts.innerHTML = (planListState.versionId
        ? '<button class="btn" type="button" data-rel-list-back>← 返回版本</button>' : '')
      + '<button class="btn" type="button" data-rel-list-export>导出排期</button>'
      + '<button class="btn primary" type="button" data-rel-list-new>'
      + '<svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 4.4v11.2M4.4 10h11.2"/></svg>新建发布计划</button>';
    acts.hidden = false;
    var backBtn = acts.querySelector("[data-rel-list-back]");
    if(backBtn) backBtn.addEventListener("click", backToVersionPage);
  }
  if(nw) nw.hidden = true;
  document.title = "发布计划 · 沙漏";
}
function renderPlanList(){
  var rows = planListCache || [];
  var now = Date.now();
  var scoped = planScoped(rows);
  syncPlanListPageHead(scoped);
  if(!rows.length){
    host.innerHTML = '<div class="release-page"><div class="panel">' + UI.emptyState({
        icon:"layers", title:"还没有发布计划",
        text:"先定一个窗口，把要一起发的版本勾进来；计划可跨项目覆盖多个版本。",
        actionLabel:"新建发布计划"
      }) + '</div></div>';
    var emptyGo = host.querySelector("[data-empty-action]");
    if(emptyGo) emptyGo.addEventListener("click", function(){ goPlanWizard({ from:"plans" }); });
    return;
  }
  var filtered = visiblePlanRows();
  var statusBtn = function(v, label){
    return '<button type="button" data-rel-list-status="' + v + '" aria-pressed="' + (planListState.status === v ? "true" : "false") + '">' + label + '</button>';
  };
  var envOpt = function(v, label){
    return '<option value="' + v + '"' + (planListState.env === v ? " selected" : "") + '>' + label + '</option>';
  };
  var timeOpt = function(v, label){
    return '<option value="' + v + '"' + (planListState.time === v ? " selected" : "") + '>' + label + '</option>';
  };
  var sortOpt = function(v, label){
    return '<option value="' + v + '"' + (planListState.sort === v ? " selected" : "") + '>' + label + '</option>';
  };
  host.innerHTML = '<div class="release-page">'
    + '<div class="pl-kpis">' + planKpis(scoped) + '</div>'
    + '<div class="panel">'
    + '<div class="phase-tbl-tools">'
    + '<label class="phase-filter">范围<select class="mini-select" data-rel-list-scope aria-label="范围">' + planScopeOptions(rows) + '</select></label>'
    + (planListState.versionId ? '<span class="phase-filter">版本 <b>' + esc(planListState.versionName || "当前版本")
      + '</b><button class="lnk" type="button" data-rel-list-ver-clear aria-label="清除版本筛选">×</button></span>' : "")
    + '<span class="phase-filter">状态<div class="seg mini" role="group" aria-label="计划状态">'
    + statusBtn("all", "全部") + statusBtn("draft", "草稿") + statusBtn("ready", "就绪")
    + statusBtn("completed", "已完成") + statusBtn("canceled", "已取消") + '</div></span>'
    + '<button class="chip ghost rel-watch-filter' + (planListState.watching ? " is-on" : "") + '" type="button" data-rel-list-watching aria-pressed="' + (planListState.watching ? "true" : "false") + '" title="只看我关注的发布计划">' + icon("star", 12) + ' 我关注的</button>'
    + '<label class="phase-filter">环境<select class="mini-select" data-rel-list-env aria-label="环境">'
    + envOpt("", "全部环境") + envOpt("production", "生产") + envOpt("staging", "预发布") + envOpt("test", "测试") + '</select></label>'
    + '<label class="phase-filter">时间<select class="mini-select" data-rel-list-time aria-label="计划窗口">'
    + timeOpt("all", "全部时间") + timeOpt("next30", "未来 30 天") + timeOpt("next90", "未来 90 天") + timeOpt("last30", "近 30 天") + timeOpt("done30", "近 30 天完成") + timeOpt("quarter", "前后 3 个月") + '</select></label>'
    + '<label class="phase-filter">排序<select class="mini-select" data-rel-list-sort aria-label="排序方式">'
    + sortOpt("created_desc", "创建时间（新→旧）") + sortOpt("created_asc", "创建时间（旧→新）")
    + sortOpt("planned_asc", "计划日（近→远）") + sortOpt("planned_desc", "计划日（远→近）") + '</select></label>'
    + '<input class="phase-filter-input" type="search" data-rel-list-q value="' + esc(planListState.q) + '" placeholder="搜索编号、计划、项目或版本" aria-label="搜索发布计划">'
    + '<span class="phase-tbl-count">' + filtered.length + ' / ' + (planListPage.total || scoped.length) + ' 份计划</span>'
    + '</div>'
    + (filtered.length
      ? '<div class="tbl-wrap phase-tbl-wrap pl-table-wrap"><table class="phase-tbl pl-table"><thead><tr>'
        + '<th>计划</th><th>覆盖版本</th><th>环境</th><th>计划窗口</th><th>就绪检查</th><th>执行人</th><th>状态</th><th>操作</th>'
        + '</tr></thead><tbody>' + planGroupedRowsHTML(filtered, now) + '</tbody></table></div>'
      : (planListState.versionId
        ? '<div class="allv-empty">这个版本还没有发布计划。</div>'
          + '<div class="rel-empty-acts" style="padding:0 12px 12px"><button class="btn sm primary" type="button" data-rel-list-ver-new>去版本页新建计划</button>'
          + '<button class="btn sm" type="button" data-rel-list-ver-clear>查看全部计划</button></div>'
        : '<div class="allv-empty">没有匹配的发布计划，试试清空筛选。</div>'
          + '<div class="rel-empty-acts" style="padding:0 12px 12px"><button class="btn sm" type="button" data-rel-list-reset>清空筛选</button></div>'))
    + (planListPage.hasMore
      ? '<div class="rel-plan-more" style="padding:10px;text-align:center"><button class="btn" type="button" data-rel-list-more'
        + (planListPage.loadingMore ? " disabled" : "") + '>'
        + (planListPage.loadingMore ? "加载中…" : "加载更多计划（已加载 " + rows.length + " / 共 " + planListPage.total + " 份）")
        + '</button></div>'
      : "")
    + '<div class="rel-plan-foot"><p class="hint">就绪后内容与环境锁定，变更需新建计划或紧急记录；计划内每个版本的全部需交付项目（有工作项的覆盖项目）都有生产成功记录后，计划自动收口为「已完成」。'
    + '历史遗留的就绪计划（发布事实已成立但未收口）可用行内「按事实收口」复核。</p></div>'
    + '</div></div>';
  wirePlanList();
}
function wirePlanList(){
  host.querySelectorAll("[data-pl-kpi]").forEach(function(b){
    b.addEventListener("click", function(){
      var k = b.dataset.plKpi;
      if(k === "ready" || k === "draft"){ planListState.status = k; planListState.time = "all"; }
      else if(k === "next30"){ planListState.status = "all"; planListState.time = "next30"; }
      else { planListState.status = "completed"; planListState.time = "done30"; }
      renderPlanList();
    });
  });
  var scope = host.querySelector("[data-rel-list-scope]");
  if(scope){
    scope.addEventListener("change", function(){ planListState.scope = scope.value || "all"; renderPlanList(); });
    mountSingleScope(scope, { allValue:"all", setPrefix:"set:", projects:function(){ return planProjects(planListCache || []); } });
  }
  var env = host.querySelector("[data-rel-list-env]");
  if(env) env.addEventListener("change", function(){ planListState.env = env.value; renderPlanList(); });
  var time = host.querySelector("[data-rel-list-time]");
  if(time) time.addEventListener("change", function(){ planListState.time = time.value || "all"; renderPlanList(); });
  var sort = host.querySelector("[data-rel-list-sort]");
  if(sort) sort.addEventListener("change", function(){ planListState.sort = sort.value || PLAN_SORT_DEFAULT; renderPlanList(); });
  host.querySelectorAll("[data-rel-list-status]").forEach(function(b){
    b.addEventListener("click", function(){ planListState.status = b.dataset.relListStatus; renderPlanList(); });
  });
  var watchFilter = host.querySelector("[data-rel-list-watching]");
  if(watchFilter) watchFilter.addEventListener("click", function(){
    planListState.watching = !planListState.watching;
    renderPlanList();
  });
  host.querySelectorAll("[data-plan-star]").forEach(function(b){
    b.addEventListener("click", function(e){ e.stopPropagation(); togglePlanWatch(b.dataset.planStar); });
  });
  var q = host.querySelector("[data-rel-list-q]");
  if(q) q.addEventListener("input", function(){
    planListState.q = q.value;
    var pos = q.selectionStart;
    renderPlanList();
    var next = host.querySelector("[data-rel-list-q]");
    if(next){ next.focus(); try{ next.setSelectionRange(pos, pos); }catch(e){ /* search 输入不支持选区 API */ } }
  });
  var reset = host.querySelector("[data-rel-list-reset]");
  if(reset) reset.addEventListener("click", function(){
    var hadVersion = !!planListState.versionId;
    planListState = { scope:"all", status:"all", env:"", time:PLAN_TIME_DEFAULT, q:"", sort:PLAN_SORT_DEFAULT, versionId:"", versionName:"", versionReqId:"", versionFrom:"", versionSet:"", watching:false };
    if(hadVersion){ try{ history.replaceState(null, "", "#/release"); }catch(e){ /* file:// 等受限环境 */ } }
    renderPlanList();
  });
  /* 从版本页进来时只看该版本的计划：清除后回到跨项目列表 */
  host.querySelectorAll("[data-rel-list-ver-clear]").forEach(function(b){
    b.addEventListener("click", function(){
      planListState.versionId = ""; planListState.versionName = ""; planListState.versionReqId = "";
      planListState.versionFrom = ""; planListState.versionSet = "";
      try{ history.replaceState(null, "", "#/release"); }catch(e){ /* noop */ }
      renderPlanList();
    });
  });
  var verNew = host.querySelector("[data-rel-list-ver-new]");
  if(verNew) verNew.addEventListener("click", function(){
    var h = "#/version?id=" + encodeURIComponent(planListState.versionId);
    if(planListState.versionReqId) h += "&reqId=" + encodeURIComponent(planListState.versionReqId);
    if(planListState.versionFrom) h += "&from=" + encodeURIComponent(planListState.versionFrom);
    if(planListState.versionSet) h += "&set=" + encodeURIComponent(planListState.versionSet);
    h += "&tab=releases";
    try{ history.pushState(null, "", h); }catch(e){ window.location.hash = h; }
    showView("version");
  });
  var fresh = document.querySelector("#pageActions [data-rel-list-new]");
  if(fresh) fresh.addEventListener("click", function(){ goPlanWizard({ from:"plans" }); });
  var exp = document.querySelector("#pageActions [data-rel-list-export]");
  if(exp) exp.addEventListener("click", exportPlanSchedule);
  var morePlans = host.querySelector("[data-rel-list-more]");
  if(morePlans) morePlans.addEventListener("click", loadMorePlans);
  host.querySelectorAll("[data-rel-open-plan]").forEach(function(b){
    b.addEventListener("click", function(){
      openReleasePage({ id:b.dataset.relVer, reqId:b.dataset.relReq, planId:b.dataset.relOpenPlan });
    });
  });
  host.querySelectorAll("[data-rel-record-plan]").forEach(function(b){
    b.addEventListener("click", function(){
      var ver = b.dataset.relVer, req = b.dataset.relReq;
      import("./record.js").then(function(m){
        m.openRecordPage({ versionId:ver, reqId:req, planId:b.dataset.relRecordPlan, from:"plans" });
      }).catch(function(ex){ toast(ex && ex.message || "打不开记录发布页", "bad"); });
    });
  });
  host.querySelectorAll("[data-rel-delivery-plan]").forEach(function(b){
    b.addEventListener("click", function(){
      var id = b.dataset.relDeliveryPlan;
      import("./delivery.js").then(function(m){ m.openPlanDeliveryNote(id); })
        .catch(function(ex){ toast(ex && ex.message || "打不开交付报告", "bad"); });
    });
  });
  host.querySelectorAll("[data-rel-share-plan]").forEach(function(b){
    b.addEventListener("click", function(){
      import("../lib/plan-share.js").then(function(m){ m.openPlanShare(b.dataset.relSharePlan); })
        .catch(function(ex){ toast(ex && ex.message || "打不开分享", "bad"); });
    });
  });
  host.querySelectorAll("[data-rel-reopen-plan]").forEach(function(b){
    b.addEventListener("click", function(){
      var planId = b.dataset.relReopenPlan, ver = b.dataset.relVer;
      UI.showPrompt({
        title:"重开发布计划",
        desc:"重开后计划回到「就绪」，可继续补发剩余项目或调整范围；请写明重开原因。",
        label:"重开原因（必填）", required:true, multiline:true, maxLength:500, okText:"重开计划"
      }).then(function(reason){
        if(reason == null) return;
        API.post("/api/versions/" + encodeURIComponent(ver) + "/release-plans/" + encodeURIComponent(planId)
          + "/reopen?reason=" + encodeURIComponent(reason), {}).then(function(){
          toast("计划已重开，回到就绪", "fs");
          enterNoParamView();
        }).catch(function(ex){ toast(ex && ex.message || "重开计划失败", "bad"); });
      });
    });
  });
  host.querySelectorAll("[data-rel-complete-plan]").forEach(function(b){
    b.addEventListener("click", function(){
      var planId = b.dataset.relCompletePlan, ver = b.dataset.relVer;
      UI.showConfirm({
        title:"按已成立事实收口",
        msg:"系统将复核计划内每个版本：只有全部版本都已完成需交付项目的生产发布，才把计划收口为「已完成」；否则会列出还缺哪个版本。",
        okText:"复核并收口"
      }).then(function(ok){
        if(!ok) return;
        API.post("/api/versions/" + encodeURIComponent(ver) + "/release-plans/" + encodeURIComponent(planId) + "/complete", {})
          .then(function(){
            toast("计划已按已成立事实收口", "fs");
            enterNoParamView();
          }).catch(function(ex){ toast(ex && ex.message || "收口失败", "bad"); });
      });
    });
  });
  host.querySelectorAll("[data-rel-cancel-plan]").forEach(function(b){
    b.addEventListener("click", function(){
      var planId = b.dataset.relCancelPlan, ver = b.dataset.relVer;
      UI.showPrompt({
        title:"取消发布计划",
        desc:"取消后计划不再执行，也不会再被实际记录引用；已自动排入的需求会退回「已通过」。请写明取消原因。",
        label:"取消原因（必填）", required:true, multiline:true, maxLength:500, okText:"取消计划"
      }).then(function(reason){
        if(reason == null) return;
        /* 列表行只有摘要，先取完整计划再按 revision 原样提交，避免用摘要覆盖掉范围字段 */
        API.getAllPages("/api/versions/" + encodeURIComponent(ver) + "/release-plans").then(function(rows){
          var p = (rows || []).filter(function(x){ return x && x.id === planId; })[0];
          if(!p) throw new Error("发布计划已不存在，请刷新后重试");
          return API.put("/api/versions/" + encodeURIComponent(ver) + "/release-plan", {
            id:p.id, revision:p.revision, name:p.name || null,
            versionIds:p.versionIds || [], plannedTaskIds:p.plannedTaskIds || [],
            environment:p.environment, targetKeys:p.targetKeys || [], coverage:p.coverage,
            plannedAt:p.plannedAt || null, ownerUserId:p.ownerUserId || null,
            notes:p.notes || null, risks:p.risks || null,
            status:"canceled", reason:reason
          });
        }).then(function(){
          toast("发布计划已取消", "fs");
          enterNoParamView();
        }).catch(function(ex){ toast(ex && ex.message || "取消计划失败", "bad"); });
      });
    });
  });
  host.querySelectorAll("[data-rel-delete-plan]").forEach(function(b){
    b.addEventListener("click", function(){
      var planId = b.dataset.relDeletePlan, ver = b.dataset.relVer;
      UI.showConfirm({
        title:"删除发布计划",
        msg:"删除后计划及其排期范围不再保留；版本与工作项不受影响。该操作不可撤销。",
        okText:"删除计划"
      }).then(function(ok){
        if(!ok) return;
        API.del("/api/versions/" + encodeURIComponent(ver) + "/release-plans/" + encodeURIComponent(planId)).then(function(){
          toast("发布计划已删除", "fs");
          enterNoParamView();
        }).catch(function(ex){ toast(ex && ex.message || "删除计划失败", "bad"); });
      });
    });
  });
}

function mount(route, version, intent){
  destroy();
  /* 工作区按 rt.phaseReqId 校验迟到的响应；直接打开链接时先把它对齐到当前版本 */
  if(version.reqId) rt.phaseReqId = version.reqId;
  var back = null;
  if(intent && intent.returnHash) back = { hash:intent.returnHash, view:"version" };
  else if(route.from === "set-versions"){
    back = {
      hash:"#/set-versions" + (route.set ? "?set=" + encodeURIComponent(route.set) : ""),
      view:"set-versions",
      label:"返回项目集版本"
    };
  }
  handle = mountReleaseWorkspace(host, {
    id: route.id,
    tab: route.tab,
    planId: (intent && intent.planId) || route.plan || "",
    prep: (intent && intent.prep) || route.prep || "",
    entry: intent ? intent.entry : (route.tab === "actual" ? "actual" : "plan"),
    version: version,
    onClose: intent ? intent.onClose : null,
    presetVersionIds: intent ? intent.presetVersionIds : null,
    forceNewPlan: !!(intent && intent.forceNewPlan),
    back: back,
    onTab: syncTabHash
  });
}

export function enterReleaseView(){
  host = document.getElementById("releaseBody");
  if(!host) return;
  var route = parseRoute();
  var intent = takeReleaseIntent();
  if(!route || !route.id){
    /* 版本页「全部发布计划」带 ?versionId= 进来：先只看该版本的计划，其他筛选清空避免结果被藏掉 */
    if(route && route.versionId){
      planListState.versionId = route.versionId;
      planListState.versionName = route.versionName || "";
      planListState.versionReqId = route.reqId || "";
      planListState.versionFrom = route.from || "";
      planListState.versionSet = route.set || "";
      planListState.scope = "all"; planListState.status = "all"; planListState.env = "";
      planListState.q = "";
      planListState.time = "all";
    }else{
      planListState.versionId = ""; planListState.versionName = ""; planListState.versionReqId = "";
      planListState.versionFrom = ""; planListState.versionSet = "";
    }
    /* 版本页「查看全部发布计划」带 ?time= 进来：只切时间窗，状态与范围留给列表自己的筛选 */
    if(route && !route.versionId && ["all", "next30", "last30", "quarter"].indexOf(route.time) >= 0) planListState.time = route.time;
    enterNoParamView();
    return;
  }
  if(intent && intent.id !== route.id) intent = null;
  if(intent && intent.version){ mount(route, intent.version, intent); return; }
  var reqId = (intent && intent.reqId) || route.reqId;
  host.innerHTML = '<div class="release-page">' + UI.skeletonRows(4) + '</div>';
  /* 带覆盖项目：集级版本的发布计划页对覆盖项目成员同样可读 */
  API.getAllPages("/api/versions", { reqId: reqId, includeCovering: 1 }).then(function(vs){
    if(document.body.dataset.view !== "release") return;
    var v = (vs || []).filter(function(item){ return item.id === route.id; })[0];
    if(!v){ emptyState("版本已变化或不可见"); return; }
    /* 直接从链接进入时没有入口参数，版本从接口取到的这份为准 */
    if(!reqId) route.reqId = v.reqId;
    mount(route, v, intent);
  }).catch(function(ex){
    if(document.body.dataset.view !== "release") return;
    emptyState(ex.message || "版本加载失败，请稍后重试");
  });
}

export function refreshFromHash(){
  var route = parseRoute();
  if(!route || !route.id){ enterReleaseView(); return; }
  if(handle && handle.id === route.id){ handle.setTab(route.tab); return; }
  enterReleaseView();
}

/* 离开路由（后退 / 点菜单 / 返回版本）时清掉 SSE 监听与入口回调 */
window.addEventListener("ds:before-route", function(e){
  if(e.detail && e.detail.from === "release" && e.detail.to !== "release") destroy();
});

/* 只有直接改地址栏 hash 才会走这里；pushState 走 popstate */
window.addEventListener("hashchange", function(){
  if(document.body.dataset.view !== "release" || !parseRoute()) return;
  refreshFromHash();
});
