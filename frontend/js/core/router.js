/* core/router · hash 路由与视图切换 */

import { $, viewTitle } from "./dom.js";
import { updateBrand } from "./filters.js";
import { handleGoLink, syncDocTitle } from "./notifications.js";
import { loadPriorities } from "./priorities.js";
import { rt, state } from "./state.js";
import { handleDeepLink } from "./task-actions.js";
import { UI } from "./ui.js";
import { ensureViewCss } from "./view-css.js";
import { loadView, viewModule } from "./view-loader.js";
import { loadBoard, loadReqs, render, showBoardSkeleton } from "../views/board.js";
import { enterCalendarView, loadCalendar } from "../views/calendar.js";
import { enterListView, loadList } from "../views/list.js";
import { enterMineView } from "../views/mine.js";

var activeView = "board";
/* 低频视图：第一次进入时才拉取模块（视图代码已按 views/*.js 拆分） */
var settingsTabPending = null;
var settingsTabActive = "space";
window.addEventListener("ds:settings-tab", function(e){
  settingsTabActive = (e.detail || "space");
  if(activeView === "settings") syncNavState("settings");
});
function lazyEnter(name, method){
  return function(isCurrent, opts){
    /* 模块尚未在内存中时才给全局进度指示；已加载的切换保持零延迟观感 */
    var pending = !viewModule(name);
    if (pending) UI.chunkBusy(true);
    return loadView(name).then(function(m){
      if (pending) UI.chunkBusy(false);
      if(isCurrent && !isCurrent()) return m;
      m[method](opts);
      return m;
    }, function(err){
      if (pending) UI.chunkBusy(false);
      throw err;
    });
  };
}
function enterRequirementsLazy(isCurrent){
  return loadView("requirements").then(function(m){
    if(!isCurrent || isCurrent()) m.enterRequirementsView();
    return m;
  });
}
/* 文档历史是 requirements 的子页：同一模块渲染，只换外层页面壳 */
function enterDocHistoryLazy(isCurrent){
  return loadView("requirements").then(function(m){
    if(isCurrent && !isCurrent()) return m;
    m.enterDocHistoryView();
    return m;
  });
}
function enterSettingsLazy(isCurrent){
  return loadView("settings").then(function(m){
    if(isCurrent && !isCurrent()) return m;
    m.enterSettingsView();
    if(settingsTabPending){ m.setSettingsTab(settingsTabPending); settingsTabPending = null; }
    return m;
  });
}
var VIEWS = {
  mine:     { title:"我的工作", sub:"我负责的开发、我带的测试、我发起的与关注的事项", enter:enterMineView },
  reminders:{ title:"定时提醒", sub:"我定时设置或别人点名提醒我的事项，到点后发送通知", enter:lazyEnter("reminders", "enterRemindersView") },
  catchup:  { title:"周五补记", sub:"把本周的痕迹逐条确认，10 分钟完成", enter:lazyEnter("catchup", "enterCatchupView") },
  board:    { title:"工作项", sub:"按状态分列，拖拽卡片流转", enter:null },
  workcolumn: { title:"工作项", sub:"单列聚焦，逐条推进状态", enter:lazyEnter("workcolumn", "enterWorkColumn") },
  canceled: { title:"工作项", sub:"已取消的终态工作项归档", enter:lazyEnter("canceled", "enterCanceledView") },
  trash:    { title:"回收站", sub:"已删除的工作项：筛选、批量恢复与彻底删除", enter:lazyEnter("trash", "enterTrashView") },
  list:     { title:"工作项", sub:"表格字段、分组排序与批量操作", enter:enterListView },
  tree:     { title:"工作项", sub:"按项目 / 版本 / 分类缩进查看层级", enter:lazyEnter("tree", "enterTreeView") },
  chain:    { title:"工作项", sub:"沿依赖关系查看影响链", enter:lazyEnter("chain", "enterChainView") },
  calendar: { title:"工作项", sub:"按截止日期查看排期", enter:enterCalendarView },
  gantt:    { title:"工作项", sub:"时间轴与依赖关系总览", enter:lazyEnter("gantt", "enterGanttView") },
  projects: { title:"项目", sub:"项目集下的项目与全局健康度", enter:lazyEnter("projects", "enterProjectsView") },
  phase:    { title:"版本", sub:"版本计划、工作项范围与交付情况", enter:lazyEnter("phase", "enterPhaseView") },
  version:  { title:"版本详情", sub:"计划与实际、工时构成与发布记录", enter:lazyEnter("version", "enterVersionView") },
  "set-versions": { title:"版本总览", sub:"一条版本覆盖多个项目；一次生产发布一条记录", enter:lazyEnter("set-versions", "enterSetVersionsView") },
  "release-feed": { title:"发布记录", sub:"成功的生产发布 · 需求摘要与交付报告", enter:lazyEnter("release-feed", "enterReleaseFeedView") },
  "version-guide": { title:"版本与发布引导", sub:"项目多时怎么建版本、排先后、选计划和推动进展", enter:lazyEnter("version-guide", "enterVersionGuideView") },
  record:   { title:"记录一次发布", sub:"记录已经发生的发布事实；与计划不符会要求写偏差理由", enter:lazyEnter("record", "enterRecordView") },
  release:  { title:"发布计划", sub:"跨项目统一排期；计划存意图，实际结果以发布记录为准", enter:lazyEnter("release", "enterReleaseView") },
  "plan-wizard": { title:"新建发布计划", sub:"计划描述「打算什么时候、交付哪些内容」；实际交付以发布记录为准", enter:lazyEnter("plan-wizard", "enterPlanWizardView") },
  delivery: { title:"交付报告", sub:"面向使用方的变更说明", enter:lazyEnter("delivery", "enterDeliveryView") },
  leadpool: { title:"线索池", sub:"业务方零散诉求的收件层：查重、归并后转入需求池", enter:lazyEnter("leadpool", "enterLeadPoolView") },
  demands:  { title:"需求池", sub:"未进入版本的需求与来源", enter:lazyEnter("demands", "enterDemandsView") },
  requirements: { title:"文档", sub:"空间文档、分类与协作记录", enter:enterRequirementsLazy },
  dochistory: { title:"文档历史", sub:"历史版本的正文与修订", enter:enterDocHistoryLazy },
  testcases: { title:"测试", sub:"用例、计划与执行结果", enter:lazyEnter("testcases", "enterTestCasesView") },
  health:   { title:"链路体检", sub:"需求 → 工作项 → 用例 → 计划 → 发布 的缺口与修复建议", enter:lazyEnter("health", "enterHealthView") },
  branches: { title:"分支", sub:"分支与工作项的关联 · 阶段与停留时间来自状态变更", enter:lazyEnter("branches", "enterBranchesView") },
  review:   { title:"周回顾", sub:"本周完成、进行中与风险", enter:lazyEnter("review", "enterReviewView") },
  analysis: { title:"运营概览", sub:"统计、完成记录与流程体检", enter:lazyEnter("analysis", "enterAnalysisView") },
  portfolio: { title:"组合概览", sub:"结论、关注清单与 8 / 12 周交付时间线", enter:lazyEnter("portfolio", "enterPortfolioView") },
  project: { title:"项目驾驶舱", sub:"项目范围、排期与风险一览", enter:lazyEnter("project", "enterProjectView") },
  workload: { title:"成员负载", sub:"负载按待完成预估 · 工时按时间范围", enter:lazyEnter("workload", "enterWorkloadView") },
  risks: { title:"逾期与阻塞", sub:"需要关注的工作项与原因", enter:lazyEnter("risks", "enterRisksView") },
  riskregister: { title:"风险登记", sub:"概率 × 影响 · 复盘提醒 · 关闭留痕", enter:lazyEnter("riskregister", "enterRiskRegisterView") },
  report: { title:"交付图表", sub:"近 14 天燃尽 · 近 4 周速度 · 近 8 周流与缺陷", enter:lazyEnter("report", "enterReportView") },
  investment: { title:"投入结构", sub:"预估与实际分开口径", enter:lazyEnter("investment", "enterInvestmentView") },
  messages: { title:"通知中心", sub:"通知与 @ 提醒", enter:lazyEnter("messages", "enterMessagesView") },
  settings: { title:"设置", sub:"空间配置、成员与可见范围", enter:enterSettingsLazy },
  profile:  { title:"个人设置", sub:"账号、计时与密码", enter:lazyEnter("profile", "enterProfileView") }
};
/* 视图 → 侧栏一级入口。多个视图共用一个入口时，靠页内子导航切换 */
var NAV_OF = {
  mine:"mine", reminders:"reminders", catchup:"mine", review:"review", messages:"messages",
  leadpool:"leadpool", demands:"demands", projects:"projects", portfolio:"projects", project:"projects", phase:"phase", health:"phase", "set-versions":"phase", "release-feed":"phase", "version-guide":"phase", version:"phase", record:"phase", release:"phase", "plan-wizard":"phase", delivery:"phase",
  board:"workitems", list:"workitems", tree:"workitems", chain:"workitems", calendar:"workitems", gantt:"workitems", workcolumn:"workitems", canceled:"workitems", trash:"workitems",
  requirements:"requirements", dochistory:"requirements", testcases:"testcases", branches:"branches",
  analysis:"insight", report:"insight", investment:"insight",
  workload:"insight", risks:"insight", riskregister:"insight", settings:"settings"
};
/* 点击一级入口落到的默认视图；workitems / insight 记住上次用过的视图 */
var NAV_HOME = {
  mine:"mine", reminders:"reminders", review:"review", messages:"messages", leadpool:"leadpool", demands:"demands", projects:"portfolio", phase:"set-versions",
  workitems:"board", requirements:"requirements", testcases:"testcases", branches:"branches",
  insight:"analysis", workload:"workload", risks:"risks", settings:"settings"
};
var navMemo = { workitems:"board", insight:"analysis" };
/* 同一业务域内的视图切换：放页内子导航，不占一级菜单 */
var SUBNAV = {
  workitems: [
    { view:"board", label:"看板", title:"按状态分列，拖拽流转" },
    { view:"list", label:"列表", title:"表格字段、分组排序与批量操作" },
    { view:"calendar", label:"日历", title:"按日期铺开，格子可新建" },
    { view:"gantt", label:"甘特", title:"依赖、里程碑与基线" },
    { view:"tree", group:"分析", label:"层级", title:"按项目/版本/分类缩进，父级进度自动聚合" },
    { view:"chain", group:"分析", label:"影响链", title:"沿前置/后继依赖展开，动一个看一串" },
    { view:"trash", group:"管理", label:"回收站", title:"已删除的工作项：筛选、批量恢复与彻底删除" }
  ],
  testcases: [
    { view:"testcases", tab:"bench", label:"工作台", title:"新手引导与测试全景： checklist、待办与进行中的计划" },
    { view:"testcases", tab:"cases", label:"用例", title:"用例库：录入、筛选与标记执行结果" },
    { view:"testcases", tab:"plans", label:"测试计划", title:"从用例库圈选一批，按版本留痕" },
    { view:"testcases", tab:"report", label:"报告", title:"按轮次与计划聚合的测试结论与导出" },
    { view:"testcases", tab:"defects", label:"缺陷", title:"按缺陷收敛质量问题：默认未关闭，按严重度排序" }
  ],
  insight: [
    { view:"analysis", label:"运营概览", title:"统计、完成记录与流程体检" },
    { view:"report", label:"交付图表", title:"燃尽、速度、累积流与交付周期" },
    { view:"investment", label:"投入结构", title:"按年度 / 季度看人力、工时与资源分布" }
  ],
  riskload: [
    { view:"workload", label:"成员负载", title:"负载按待完成预估 · 工时按时间范围" },
    { view:"risks", label:"逾期与阻塞", title:"需要关注的工作项与原因" },
    { view:"riskregister", label:"风险登记", title:"概率 × 影响 · 复盘提醒 · 关闭留痕" }
  ]
};
/* 洞察子菜单直接列出运营概览 / 投入结构 / 成员负载 / 逾期与阻塞 / 风险登记；
   后三者仍保留页内页签，方便在同一业务域内切换 */
function subnavKey(navKey, name){
  return (name === "workload" || name === "risks" || name === "riskregister") ? "riskload" : navKey;
}
/* 详情页归属的父级子导航项：驾驶舱从项目列表进入，用父项标出所在分区 */
var SUBNAV_PARENT = { project:"projects", workcolumn:"board", canceled:"board" };
/* 移动端「更多视图」的分组顺序，与侧栏保持一致 */
var NAV_GROUPS = [
  { title:"我的", items:[["mine","我的工作"],["messages","通知中心"],["reminders","定时提醒"],["review","周回顾"]] },
  { title:"规划", items:[["demands","需求池"],["portfolio","组合概览"],["phase","版本总览"],["release","发布计划"],["release-feed","发布记录"]] },
  { title:"交付", items:[["requirements","文档"],["testcases","测试"],["branches","分支"]] },
  { title:"分析", items:[["insight","洞察"],["investment","投入结构"],["workload","成员负载"],["risks","逾期与阻塞"],["riskregister","风险登记"]] },
  { title:"", items:[["settings","设置"]] }
];
var TAB_OF = {
  mine: "mine", reminders: "mine", catchup: "mine", review: "mine",
  board: "board", list: "board", calendar: "board", gantt: "board", branches: "projects", workcolumn: "board", canceled: "board", trash: "board",
  projects: "projects", requirements: "projects", dochistory: "projects", leadpool: "projects", demands: "projects", testcases: "projects",
  portfolio: "projects", project: "projects", phase: "projects", health: "projects", "set-versions": "projects", "release-feed": "projects", "version-guide": "projects", version: "projects", delivery: "projects",
  messages: "messages",
  settings: "me", profile: "me"
};
function syncTab(name){
  var bar = document.getElementById("tabBar");
  if(!bar) return;
  var want = Object.prototype.hasOwnProperty.call(TAB_OF, name) ? TAB_OF[name] : "";
  bar.querySelectorAll("[data-tab]").forEach(function(b){
    var on = b.dataset.tab === want;
    b.classList.toggle("on", on);
    if(on) b.setAttribute("aria-current","page"); else b.removeAttribute("aria-current");
  });
}
/* ---------- 应用内返回栈：切视图、下钻、换页签都会压一条历史，保证每次点击进入都能回退一步 ----------
   浏览器历史是唯一事实来源：包装 push/replace 记录条目，popstate 时按相邻条目同步指针；
   左下角胶囊优先显示显式 returnOrigin（带回原抽屉等），没有时显示栈里的上一步 */
var navStack = [];
var navIdx = -1;
var navTrackReady = false;
var autoBackHidden = false;
var muteAutoBackForNextPush = false;
var pendingOriginRestore = null;
function currentHash(){ return String(window.location.hash || ""); }
function viewOfHash(h){
  var raw = String(h || "").replace(/^#\/?/, "");
  var qi = raw.indexOf("?");
  var name = qi >= 0 ? raw.substring(0, qi) : raw;
  if(VIEWS[name]) return name;
  if(!name) return "mine";
  return name;
}
function makeNavEntry(h){ return { hash:h, view:viewOfHash(h) }; }
function initNavStack(){
  navStack = [makeNavEntry(currentHash())];
  navIdx = 0;
  navTrackReady = true;
}
function stackBackEntry(){
  return (navIdx > 0 && navStack[navIdx - 1]) ? navStack[navIdx - 1] : null;
}
function trackPushEntry(){
  if(!navTrackReady) return;
  if(navIdx < navStack.length - 1) navStack = navStack.slice(0, navIdx + 1);
  navStack.push(makeNavEntry(currentHash()));
  navIdx = navStack.length - 1;
  if(muteAutoBackForNextPush){ autoBackHidden = true; muteAutoBackForNextPush = false; }
  else autoBackHidden = false;
  syncReturnPill();
}
function trackReplaceEntry(){
  if(!navTrackReady || navIdx < 0) return;
  navStack[navIdx] = makeNavEntry(currentHash());
  syncReturnPill();
}
function syncNavStackOnPop(){
  if(!navTrackReady) return;
  var h = currentHash();
  if(navStack[navIdx] && navStack[navIdx].hash === h) return;
  if(navIdx > 0 && navStack[navIdx - 1] && navStack[navIdx - 1].hash === h){
    navIdx--;
  }else if(navIdx < navStack.length - 1 && navStack[navIdx + 1] && navStack[navIdx + 1].hash === h){
    navIdx++;
  }else{
    var best = -1, dist = Infinity;
    for(var i = 0; i < navStack.length; i++){
      if(i === navIdx || navStack[i].hash !== h) continue;
      var d = Math.abs(i - navIdx);
      if(d < dist){ dist = d; best = i; }
    }
    if(best >= 0){
      navIdx = best;
    }else{
      navStack = navStack.slice(0, navIdx + 1);
      navStack.push(makeNavEntry(h));
      navIdx = navStack.length - 1;
    }
  }
  autoBackHidden = false;
}
/* 直接给 location.hash 赋值（受限环境兜底 / 少量入口）会新增一条浏览历史但不触发 popstate */
function recordHashNavigation(){
  if(!navTrackReady) return;
  var h = currentHash();
  if(navStack[navIdx] && navStack[navIdx].hash === h) return;
  navStack = navStack.slice(0, navIdx + 1);
  navStack.push(makeNavEntry(h));
  navIdx = navStack.length - 1;
  autoBackHidden = false;
  syncReturnPill();
}
function installHistoryTracking(){
  if(window.__hgHistoryTracking || !window.history) return;
  var push = history.pushState, replace = history.replaceState;
  if(typeof push !== "function" || typeof replace !== "function") return;
  window.__hgHistoryTracking = true;
  history.pushState = function(){
    var ret = push.apply(history, arguments);
    trackPushEntry();
    return ret;
  };
  history.replaceState = function(){
    var ret = replace.apply(history, arguments);
    trackReplaceEntry();
    return ret;
  };
}
initNavStack();
installHistoryTracking();
/* ---------- 跨视图返回：从详情跳到文档 / 用例等页面后，左下角留一条回到来源的入口 ---------- */
var returnOrigin = null;
function returnPillEl(){
  var el = document.getElementById("returnOrigin");
  if(el) return el;
  el = document.createElement("div");
  el.id = "returnOrigin";
  el.className = "return-origin";
  el.hidden = true;
  el.innerHTML =
    '<button class="return-origin-go" type="button" title="回到来源页面">'
    + '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 10H4"/><path d="m9 5-5 5 5 5"/></svg>'
    + '<span>返回</span><b data-return-label></b></button>'
    + '<button class="return-origin-x" type="button" aria-label="关闭返回入口" title="关闭">'
    + '<svg width="11" height="11" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg>'
    + '</button>';
  el.addEventListener("click", function(e){
    if(e.target.closest(".return-origin-x")){
      if(returnOrigin) setReturnOrigin(null);
      else { autoBackHidden = true; syncReturnPill(); }
      return;
    }
    if(!e.target.closest(".return-origin-go")) return;
    if(returnOrigin){
      if(activeView !== returnOrigin.view) triggerExplicitReturn(returnOrigin);
      return;
    }
    if(!stackBackEntry()) return;
    try{ history.back(); }catch(err){ /* 受限环境忽略 */ }
  });
  document.body.appendChild(el);
  return el;
}
/* 显式来源优先走浏览器后退（历史里上一条就是来源时最干净，也能带回原筛选/页签）；
   上一条不是来源（助手等用 replaceState 直接换页）时仍按原视图重进并恢复原抽屉 */
function triggerExplicitReturn(origin){
  var prev = stackBackEntry();
  if(prev && prev.view === origin.view){
    pendingOriginRestore = origin;
    try{ history.back(); return; }catch(err){ pendingOriginRestore = null; }
  }
  muteAutoBackForNextPush = true;
  var entered = showView(origin.view);
  muteAutoBackForNextPush = false;
  /* 已经通过重新进入回到来源：别再提示「返回刚刚离开的那一页」 */
  if(activeView === origin.view){ autoBackHidden = true; syncReturnPill(); }
  Promise.resolve(entered).then(function(){
    /* 被「未保存改动」守卫拦下时仍停在目标页，保留入口，别丢掉原来的返回位置 */
    if(activeView !== origin.view) return;
    setReturnOrigin(null);
    if(origin.restore) origin.restore();
  });
}
function finishPopstateRoute(){
  var origin = pendingOriginRestore;
  pendingOriginRestore = null;
  if(origin && activeView === origin.view){
    setReturnOrigin(null);
    if(origin.restore && origin.historyRestores !== true){
      try{ origin.restore(); }catch(err){ /* 恢复抽屉失败不阻塞路由 */ }
    }
  }
  syncReturnPill();
}
function syncReturnPill(){
  var el = returnPillEl();
  var go = el.querySelector(".return-origin-go");
  var label = el.querySelector("[data-return-label]");
  function show(text, tip){
    if(label) label.textContent = text;
    if(go) go.title = tip;
    el.hidden = false;
  }
  if(returnOrigin && activeView !== returnOrigin.view){
    show(returnOrigin.label
      || (VIEWS[returnOrigin.view] && VIEWS[returnOrigin.view].title) || "上一页", "回到来源页面");
    return;
  }
  if(returnOrigin){ el.hidden = true; return; }
  var prev = autoBackHidden ? null : stackBackEntry();
  if(!prev){ el.hidden = true; return; }
  var prevTitle = VIEWS[prev.view] && VIEWS[prev.view].title;
  var curTitle = VIEWS[activeView] && VIEWS[activeView].title;
  var text = (prev.view === activeView || !prevTitle || prevTitle === curTitle) ? "上一步" : prevTitle;
  show(text, "回到上一步");
}
/* origin: { view, label, restore? }；restore 在回到来源视图后执行，用来重开原抽屉 */
function setReturnOrigin(origin){
  returnOrigin = origin || null;
  syncReturnPill();
}
function hasReturnOrigin(){ return !!returnOrigin; }

var routeSeq = 0;
var scrollMemo = Object.create(null);
function saveScroll(){
  var cur = document.querySelector(".view.on");
  if(cur) scrollMemo[cur.id] = cur.scrollTop || 0;
}
function restoreScroll(name){
  var el = document.getElementById("view-" + name);
  if(!el) return;
  el.scrollTop = scrollMemo["view-" + name] || 0;
  requestAnimationFrame(function(){ el.scrollTop = scrollMemo["view-" + name] || 0; });
}
function syncNavState(name){
  var nav = $("sideNav");
  if(!nav) return;
  var navKey = NAV_OF[name] || "";
  nav.querySelectorAll(".nav-item[data-view]").forEach(function(b){
    var on = b.dataset.view === navKey;
    b.classList.toggle("on", on);
    if(on) b.setAttribute("aria-current","page"); else b.removeAttribute("aria-current");
  });
  nav.querySelectorAll(".nav-sub-item").forEach(function(b){
    var on = b.dataset.view === name;
    if(!on && b.dataset.subAlias){
      on = b.dataset.subAlias.split(",").indexOf(name) >= 0;
    }
    if(on && b.dataset.subTab){
      if(name === "testcases") on = b.dataset.subTab === subnavCurrentTab("testcases");
      else if(name === "analysis") on = b.dataset.subTab === rt.analysisTab;
    }
    if(on && b.dataset.setNav) on = name === "settings" && b.dataset.setNav === settingsTabActive;
    b.classList.toggle("on", on);
    if(on) b.setAttribute("aria-current","page"); else b.removeAttribute("aria-current");
  });
  nav.querySelectorAll(".nav-group").forEach(function(g){
    var open = !!g.querySelector(".nav-item.on");
    g.classList.toggle("open", open);
    var exp = g.querySelector(".nav-exp");
    if(exp) exp.setAttribute("aria-expanded", open ? "true" : "false");
  });
}
/* 视图加载/渲染失败时给可见反馈：只吞掉异常会让页面静默空白，排查只能靠控制台 */
function viewErrorHost(name){
  return document.getElementById("view-" + name);
}
function clearViewError(name){
  var sec = viewErrorHost(name);
  var box = sec && sec.querySelector(".hg-view-error");
  if(box) box.remove();
}
function showViewError(name, err){
  console.error("[view] " + name + " 加载失败", err);
  var sec = viewErrorHost(name);
  if(!sec) return;
  clearViewError(name);
  var box = document.createElement("div");
  box.className = "hg-view-error";
  box.setAttribute("role", "alert");
  box.innerHTML = '<div class="hg-view-error-card">'
    + '<b>这个页面没能加载出来</b>'
    + '<p>可能是网络抖动，或刚发布的版本还没生效。其他页面不受影响。</p>'
    + '<div class="hg-view-error-acts">'
    + '<button type="button" class="btn sm primary" data-view-error-retry>重新加载</button>'
    + '<button type="button" class="btn sm ghost" data-view-error-home>回到看板</button>'
    + '</div></div>';
  box.querySelector("[data-view-error-retry]").addEventListener("click", function(){
    box.remove();
    showView(name);
  });
  box.querySelector("[data-view-error-home]").addEventListener("click", function(){
    box.remove();
    showView("board");
  });
  sec.appendChild(box);
}
function showView(name, opts){
  /* 兼容旧入口：用户管理→平台 */
  if(name === "users"){ settingsTabPending = "account"; showView("settings"); return; }
  /* 兼容旧入口：分析页的三个页签 */
  if(name === "stats" || name === "completions" || name === "flow"){
    rt.analysisTab = name; showView("analysis"); return;
  }
  if(!VIEWS[name]) return;
  /* 已在项目驾驶舱内再次 showView("project") 属程序化切换（如调用方先改 rt.managerProjectId）：
     以指定项目为准，不被地址栏里上一个项目的 ?id= 盖回 */
  if(name === "project" && !opts && activeView === "project"){
    opts = { cockpit:true, projectId: rt.managerProjectId || "" };
  }
  /* 路由守卫：先让正在编辑的浮层决定是否放行（如任务抽屉有未保存改动） */
  if(activeView && activeView !== name){
    var fromView = activeView;
    var guard = new CustomEvent("ds:before-route", {cancelable:true, detail:{from:activeView, to:name}});
    if(!window.dispatchEvent(guard)){
      /* 守卫收口浮层时可能已通过 ds:route-go 再次发起跳转并切走了视图；
         此时保留新路由的完整 hash（含 ?id=&tab= 等查询参数），别回写成旧视图 */
      if(activeView === fromView){
        try{ history.replaceState(null, "", "#/" + fromView); }catch(e){ /* noop */ }
      }
      /* 跳转被拦下：保留返回入口，处理完未保存改动后还能再点一次 */
      return Promise.resolve(null);
    }
  }
  var seq = ++routeSeq;
  /* 路由切换统一收口：弹窗不跟随新页面残留（抽屉由 ds:before-route 监听方自行关闭） */
  document.querySelectorAll(".modal-layer.open").forEach(function(m){ UI.closeModal(m); });
  function isCurrent(){ return seq === routeSeq && activeView === name; }
  saveScroll();
  activeView = name;
  document.body.dataset.view = name;
  syncTab(name);
  var navKey = NAV_OF[name] || "";
  /* 记住多视图业务域上次查看的视图，再点一级入口时回到那里 */
  if(navKey === "workitems" || navKey === "insight") navMemo[navKey] = name;
  var nav = $("sideNav");
  if(nav) syncNavState(name);
  renderSubnav(name);
  syncAuxTabs(name);
  document.querySelectorAll(".view").forEach(function(s){
    s.classList.toggle("on", s.id === "view-" + name);
  });
  restoreScroll(name);
  if(viewTitle) viewTitle.textContent = VIEWS[name].title;
  var phTitleText = $("pageTitleText"), phSub = $("pageSub");
  if(phTitleText) phTitleText.textContent = VIEWS[name].title;
  if(phSub) phSub.textContent = VIEWS[name].sub || "";
  /* 页级覆盖先清空：项目 / 项目集等页面进入后再按原型补标题 pill 与专属按钮 */
  var phPill = $("pagePill");
  if(phPill){ phPill.hidden = true; phPill.textContent = ""; }
  var phInlineMeta = $("pageInlineMeta");
  if(phInlineMeta){ phInlineMeta.hidden = true; phInlineMeta.textContent = ""; }
  rt.phaseListScope = "";
  var phActs = $("pageActions");
  if(phActs){ phActs.hidden = true; phActs.innerHTML = ""; }
  var newWrap = $("newWrap");
  if(newWrap) newWrap.hidden = false;
  document.title = VIEWS[name].title + " · 沙漏";
  syncDocTitle();
  updateBrand();
  window.dispatchEvent(new CustomEvent("ds:view-change", { detail: { view: name } }));
  /* 项目列表（reqList / projectSets）是多数视图筛选与标题的来源：离开「我的工作」时按需补一次，
     同一空间进行中请求复用；个人页/通知中心等不用项目的页面不拉 */
  if(name !== "mine" && name !== "reminders" && name !== "catchup" && name !== "messages" && name !== "profile"
    && !rt.reqsLoaded && !rt.reqsLoading) loadReqs();
  if(name !== "mine" && rt.currentWs) window.dispatchEvent(new CustomEvent("ds:ws-members-needed"));
  UI.closeAllPops();
  /* 已经回到来源视图（手动导航或胶囊返回）就结束这次返回上下文，别让胶囊跟到后续页面 */
  if(returnOrigin && activeView === returnOrigin.view) setReturnOrigin(null);
  else syncReturnPill();
  syncViewHash(name);
  /* 视图真正可交互（模块样式就绪、入口页签数据画完）后通知窗口：首屏后的延迟模块据此让路加载 */
  var readySent = false;
  function markViewReady(){
    if(readySent) return;
    readySent = true;
    if(isCurrent()) window.dispatchEvent(new CustomEvent("ds:view-ready", { detail: { view: name } }));
  }
  var entered = Promise.all([loadPriorities(), ensureViewCss(name)]).then(function(){
    if(!isCurrent()) return null;
    return VIEWS[name].enter ? VIEWS[name].enter(isCurrent, opts) : null;
  }).then(function(r){
    if(isCurrent()) clearViewError(name);
    return r;
  }).catch(function(err){
    /* 只有用户还停在这一页时才提示；已经切走的失败不打扰当前页面 */
    if(isCurrent()) showViewError(name, err);
    else console.error("[view] " + name + " 加载失败", err);
    return null;
  });
  /* 看板不在当前视图时只置脏：数据脏了就静默重载，纯渲染脏了就重画；
     首次进入看板且启动时未预取（从我的工作等页面进入）则按需加载 */
  if(name === "board"){
    if(!state.board){
      showBoardSkeleton();
      Promise.resolve(loadBoard({animate:true})).then(markViewReady, markViewReady);
    } else if(rt.boardDataDirty){
      rt.boardDataDirty = false;
      Promise.resolve(loadBoard({silent:true})).then(markViewReady, markViewReady);
    } else if(rt.boardDirty){
      rt.boardDirty = false;
      render({animate:false});
      entered.then(markViewReady);
    } else {
      entered.then(markViewReady);
    }
  } else {
    entered.then(markViewReady);
  }
  return entered;
}
function subnavCurrentTab(navKey){
  if(navKey === "insight") return rt.analysisTab;
  if(navKey === "testcases"){
    var m = viewModule("testcases");
    var mode = (m && m.currentTcMode) ? m.currentTcMode() : "cases";
    /* 覆盖收进「测试计划」页签；工作台/报告各有独立入口 */
    return mode === "coverage" ? "plans" : mode;
  }
  return "";
}
function renderSubnav(name){
  var el = $("subNav");
  if(!el) return;
  var navKey = NAV_OF[name] || "";
  var items = SUBNAV[subnavKey(navKey, name)];
  if(!items){
    el.hidden = true;
    el.innerHTML = "";
    return;
  }
  var lastGroup = "";
  var html = items.map(function(it){
    var sep = "";
    if(it.group && it.group !== lastGroup){
      sep = '<span class="subnav-sec" role="presentation">' + UI.esc(it.group) + '</span>';
      lastGroup = it.group;
    }
    return sep + '<button class="subnav-item" type="button" data-sub-view="' + it.view + '"'
      + (it.tab ? ' data-sub-tab="' + it.tab + '"' : "")
      + (it.title ? ' title="' + UI.esc(it.title) + '"' : "")
      + '>' + UI.esc(it.label) + '</button>';
  }).join("");
  el.innerHTML = html;
  el.hidden = false;
  updateSubnavState(name);
}
/* 只同步高亮，不重建 DOM：同域切页签时保留按钮焦点 */
function updateSubnavState(name){
  var el = $("subNav");
  if(!el) return;
  name = name || activeView;
  var navKey = NAV_OF[name] || "";
  var key = subnavKey(navKey, name);
  var items = SUBNAV[key];
  if(!items) return;
  var curTab = subnavCurrentTab(navKey);
  el.querySelectorAll(".subnav-item").forEach(function(b){
    var on = b.dataset.subView === name && (!b.dataset.subTab || b.dataset.subTab === curTab);
    var parent = !on && SUBNAV_PARENT[name] === b.dataset.subView;
    b.classList.toggle("on", on);
    b.classList.toggle("is-parent", parent);
    if(on) b.setAttribute("aria-current","page");
    else if(parent) b.setAttribute("aria-current","location");
    else b.removeAttribute("aria-current");
  });
  /* 页签多到需要横向滚动时（窄屏 5 个入口），把当前页签滚进可见区 */
  var current = el.querySelector(".subnav-item.on");
  if(current && el.scrollWidth > el.clientWidth){
    var cr = current.getBoundingClientRect(), er = el.getBoundingClientRect();
    if(cr.left < er.left) el.scrollLeft += cr.left - er.left - 8;
    else if(cr.right > er.right) el.scrollLeft += cr.right - er.right + 8;
  }
}
function goSubView(view, tab){
  if(view === "analysis" && tab) rt.analysisTab = tab;
  if(view === "testcases" && tab){
    loadView("testcases").then(function(m){ m.setTcMode(tab); updateSubnavState(); syncNavState("testcases"); });
    return;
  }
  if(view === activeView){
    if(view === "analysis" && tab){ loadView("analysis").then(function(m){ m.setAnalysisTab(tab); }); syncNavState("analysis"); }
    updateSubnavState();
    return;
  }
  showView(view);
}
var subNavEl = $("subNav");
if(subNavEl) subNavEl.addEventListener("click", function(e){
  var b = e.target.closest("[data-sub-view]");
  if(!b) return;
  goSubView(b.dataset.subView, b.dataset.subTab);
});
/* 风险与负载页内页签：成员负载 / 逾期与阻塞 */
function syncAuxTabs(name){
  name = name || activeView;
  document.querySelectorAll("[data-go-view]").forEach(function(b){
    var on = b.dataset.goView === name;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
}
document.addEventListener("click", function(e){
  var b = e.target.closest("[data-go-view]");
  if(!b) return;
  showView(b.dataset.goView);
});
/* 窄屏旋转 / 窗口变窄后页签可能溢出，重新把当前页签带进可见区 */
window.addEventListener("resize", function(){
  if(activeView) updateSubnavState(activeView);
});

function viewFromHash(){
  var raw = String(window.location.hash || "").replace(/^#\/?/, "");
  var q = raw.indexOf("?");
  var name = q >= 0 ? raw.substring(0, q) : raw;
  var legacy = {users:1, stats:1, completions:1, flow:1};
  if(VIEWS[name] || legacy[name] || name === "go") return name;
  /* 无 hash 时固定落「我的工作」：登录首屏对所有角色一致 */
  return "mine";
}
var suppressHashSync = false;
function syncViewHash(name){
  if(suppressHashSync) return;
  /* #/go 是邮件/通知的统一入口：空间就绪并解析前不能被临时首屏改写成 #/mine */
  if(String(window.location.hash || "").indexOf("#/go?") === 0) return;
  var h = "#/" + name;
  if(window.location.hash === h) return;
  /* 分支、工作项列、需求主状态工作页、版本详情与文档深链：保留查询参数，避免 showView 抹掉下钻位置；
     phase/testcases/requirements/branches/demands 还承载全局「新建」菜单的 ?new=1 跨视图创建参数 */
  if((name === "branches" || name === "workcolumn" || name === "canceled" || name === "delivery" || name === "demands" || name === "version" || name === "record" || name === "release" || name === "plan-wizard" || name === "requirements" || name === "dochistory" || name === "workload" || name === "phase" || name === "set-versions" || name === "testcases" || name === "health" || name === "project" || name === "riskregister")
      && String(window.location.hash || "").indexOf(h + "?") === 0) return;
  /* pushState：让浏览器后退能回到上一个视图；file:// 等受限环境降级为直接改 hash */
  try{ history.pushState(null, "", h); }
  catch(e){ try{ window.location.hash = h; }catch(e2){ /* 完全不可用则忽略 */ } }
}
var demandRouteHash = "";
function enterDemandRoute(){
  demandRouteHash = String(window.location.hash || "");
  loadView("demands").then(function(m){
    if(viewFromHash() === "demands") m.enterDemandsView();
  });
}
window.addEventListener("popstate", function(){
  syncNavStackOnPop();
  var n = viewFromHash();
  if(n === "go"){ pendingOriginRestore = null; handleGoLink(); syncReturnPill(); return; }
  if(n === "demands") demandRouteHash = String(window.location.hash || "");
  /* 后退时正在编辑需求且未保存：留在编辑页并问是否保存，避免静默丢正文 */
  var reqMod = viewModule("requirements");
  if(n !== activeView && activeView === "requirements" && reqMod && reqMod.isReqDocEditing()){
    try{ history.pushState(null, "", "#/requirements"); }catch(e){ /* noop */ }
    pendingOriginRestore = null;
    reqMod.tryCloseReqDocEditor();
    syncReturnPill();
    return;
  }
  var asyncView = false;
  if(n !== activeView){
    suppressHashSync = true;
    var entered;
    try{ entered = showView(n); } finally { suppressHashSync = false; }
    if(entered && typeof entered.then === "function"){
      asyncView = true;
      entered.then(finishPopstateRoute, finishPopstateRoute);
    }
  }else if(n === "workcolumn"){
    /* 同一视图内只改了 ?col=&range=：把 hash 变化交给工作页自己处理 */
    var wcMod = viewModule("workcolumn");
    if(wcMod && wcMod.refreshFromHash) wcMod.refreshFromHash();
  }else if(n === "canceled"){
    /* 已取消页只按 ?reason= 切原因：交给页面自己重取，不整页重进 */
    var cnMod = viewModule("canceled");
    if(cnMod && cnMod.refreshFromHash) cnMod.refreshFromHash();
  }else if(n === "version"){
    /* 同一版本内换页签 / 改筛选，或后退到另一个版本：都交给详情页对齐 */
    var vdMod = viewModule("version");
    if(vdMod && vdMod.refreshFromHash) vdMod.refreshFromHash();
  }else if(n === "set-versions"){
    /* 项目集版本：后退/前进换项目集或页签都交给子页对齐 */
    var svMod = viewModule("set-versions");
    if(svMod && svMod.refreshFromHash) svMod.refreshFromHash();
  }else if(n === "record"){
    /* 记录发布：后退/前进换版本或换计划都交给子页对齐 */
    var recMod = viewModule("record");
    if(recMod && recMod.refreshFromHash) recMod.refreshFromHash();
  }else if(n === "release"){
    /* 发布工作台：后退/前进换页签或换版本都交给子页对齐，不整页重进 */
    var relMod = viewModule("release");
    if(relMod && relMod.refreshFromHash) relMod.refreshFromHash();
  }else if(n === "health"){
    /* 链路体检：同一页内后退/前进换项目或版本，按新范围重取 */
    var hlMod = viewModule("health");
    if(hlMod && hlMod.refreshFromHash) hlMod.refreshFromHash();
  }else if(n === "plan-wizard"){
    var pwMod = viewModule("plan-wizard");
    if(pwMod && pwMod.refreshFromHash) pwMod.refreshFromHash();
  }else if(n === "delivery"){
    /* 交付报告：深链换版本时跟着 hash 重新聚合 */
    var dlMod = viewModule("delivery");
    if(dlMod && dlMod.refreshFromHash) dlMod.refreshFromHash();
  }else if(n === "dochistory"){
    /* 文档历史：后退/前进换版本或视图，交给子页对齐 */
    var rhMod = viewModule("requirements");
    if(rhMod && rhMod.refreshDocHistoryFromHash) rhMod.refreshDocHistoryFromHash();
  }else if(n === "requirements"){
    /* 文档阅读：后退/前进换 ?doc= 时让阅读器对齐，不整页重进 */
    var rqMod = viewModule("requirements");
    if(rqMod && rqMod.refreshReqDocFromHash) rqMod.refreshReqDocFromHash();
  }else if(n === "workload"){
    /* 成员负载：后退/前进在名册与成员工作台之间切换，交给子页对齐 */
    var wlMod = viewModule("workload");
    if(wlMod && wlMod.refreshFromHash) wlMod.refreshFromHash();
  }else if(n === "project"){
    /* 项目驾驶舱：同一视图内后退/前进换 ?id= 或回到全部项目透视 */
    var pjMod = viewModule("project");
    if(pjMod && pjMod.refreshFromHash) pjMod.refreshFromHash();
  }else if(n === "riskregister"){
    /* 风险登记：深链参数变化时让页面按 hash 对齐筛选与详情 */
    var rrMod = viewModule("riskregister");
    if(rrMod && rrMod.refreshFromHash) rrMod.refreshFromHash();
  }else if(n === "demands"){
    enterDemandRoute();
  }
  if(!asyncView) finishPopstateRoute();
  /* 返回到带 ?task= 的历史项时直接打开对应任务 */
  handleDeepLink();
});
window.addEventListener("hashchange", function(){
  recordHashNavigation();
  if(viewFromHash() === "go"){ handleGoLink(); return; }
  /* 受限环境直接用 location.hash 换页签/筛选时，版本详情同样要跟着 hash 对齐 */
  if(viewFromHash() === "version" && activeView === "version"){
    var vHashMod = viewModule("version");
    if(vHashMod && vHashMod.refreshFromHash) vHashMod.refreshFromHash();
    return;
  }
  if(viewFromHash() === "release" && activeView === "release"){
    var relMod = viewModule("release");
    if(relMod && relMod.refreshFromHash) relMod.refreshFromHash();
    return;
  }
  if(viewFromHash() === "plan-wizard" && activeView === "plan-wizard"){
    var pwMod = viewModule("plan-wizard");
    if(pwMod && pwMod.refreshFromHash) pwMod.refreshFromHash();
    return;
  }
  if(viewFromHash() === "set-versions" && activeView === "set-versions"){
    var svMod = viewModule("set-versions");
    if(svMod && svMod.refreshFromHash) svMod.refreshFromHash();
    return;
  }
  if(viewFromHash() === "dochistory" && activeView === "dochistory"){
    var rhMod = viewModule("requirements");
    if(rhMod && rhMod.refreshDocHistoryFromHash) rhMod.refreshDocHistoryFromHash();
    return;
  }
  /* 文档深链：同页改 ?doc=（通知/聊天里点链接）也要打开对应正文 */
  if(viewFromHash() === "requirements" && activeView === "requirements"){
    var rqHashMod = viewModule("requirements");
    if(rqHashMod && rqHashMod.refreshReqDocFromHash) rqHashMod.refreshReqDocFromHash();
    return;
  }
  if(viewFromHash() === "project" && activeView === "project"){
    var pjHashMod = viewModule("project");
    if(pjHashMod && pjHashMod.refreshFromHash) pjHashMod.refreshFromHash();
    return;
  }
  if(viewFromHash() === "riskregister" && activeView === "riskregister"){
    var rrHashMod = viewModule("riskregister");
    if(rrHashMod && rrHashMod.refreshFromHash) rrHashMod.refreshFromHash();
    return;
  }
  if(activeView !== "demands" || viewFromHash() !== "demands") return;
  if(String(window.location.hash || "") === demandRouteHash) return;
  enterDemandRoute();
});
function refreshActiveView(opts){
  /* 看板在 SSE 流程里已由 refreshBoardPreserving 刷新，这里只在手动下拉刷新时兜底 */
  if(activeView === "board"){ if(opts && opts.manual) loadBoard({silent:true}); }
  else if(activeView === "calendar") loadCalendar({silent:true});
  else if(activeView === "list") loadList({silent:true, keepLoaded:true});
  else if(activeView === "projects") loadReqs();
  else if(activeView === "mine") window.dispatchEvent(new CustomEvent("ds:refresh-mine"));
  else if(activeView === "branches") loadView("branches").then(function(m){ m.loadBranches(true).then(m.renderBranches); });
  else if(activeView === "gantt") loadView("gantt").then(function(m){ m.loadGantt({silent:true}); });
  else if(activeView === "analysis") loadView("analysis").then(function(m){ m.refreshAnalysisTab(true); });
  else if(activeView === "requirements") loadView("requirements").then(function(m){ m.loadReqDocs(!!(opts && opts.manual)); });
  else if(activeView === "testcases") loadView("testcases").then(function(m){ m.enterTestCasesView(); });
  else if(activeView === "phase") loadView("phase").then(function(m){ m.enterPhaseView(); });
  else if(activeView === "set-versions") loadView("set-versions").then(function(m){ m.reloadSetVersions(); });
  /* 需求池在实时同步里是「原地补数据」：整页重进会把临时关键词清空并用骨架顶掉列表 */
  else if(activeView === "demands") loadView("demands").then(function(m){ m.refreshDemandsInline(); });
  else if(activeView === "portfolio") loadView("portfolio").then(function(m){ m.loadPortfolio({silent:true}); });
  else if(activeView === "project") loadView("project").then(function(m){ m.loadProject({silent:true}); });
  else if(activeView === "workload") loadView("workload").then(function(m){ m.loadWorkload({silent:true}); });
  else if(activeView === "risks") loadView("risks").then(function(m){ m.loadRisks({silent:true}); });
  else if(activeView === "riskregister") loadView("riskregister").then(function(m){ m.loadRiskRegister({silent:true}); });
  else if(activeView === "report") loadView("report").then(function(m){ m.loadReport({silent:true}); });
  else if(activeView === "investment") loadView("investment").then(function(m){ m.loadInvestment({silent:true}); });
  else if(activeView === "messages") loadView("messages").then(function(m){ m.enterMessagesView(); });
  /* 回收站不做实时补数据：SSE 高频重载会打断筛选与滚动，只在手动刷新时重取 */
  else if(activeView === "trash"){ if(opts && opts.manual) loadView("trash").then(function(m){ m.loadTrashPage({silent:true}); }); }
  else if(activeView === "settings"){
    loadView("settings").then(function(m){
      if(m.settingsTab === "platform") m.refreshPlatformTab();
    });
  }
}
$("sideNav").addEventListener("click", function(e){
  /* MOB-1：底部 tab 的「更多」 */
  if(e.target.closest("#mobMore")){ openMobMore(); return; }
  /* SHELL-1：父项展开/收起，不触发页面跳转 */
  var exp = e.target.closest("[data-nav-exp]");
  if(exp){
    var group = exp.closest(".nav-group");
    if(group){
      var open = group.classList.toggle("open");
      exp.setAttribute("aria-expanded", open ? "true" : "false");
    }
    return;
  }
  var b = e.target.closest("[data-view]");
  if(!b) return;
  var key = b.dataset.view;
  /* 一级「版本」入口落项目集版本（默认全部项目集，可在页内收窄到某个集）；「版本列表」仍从侧栏子项进入 */
  if(key === "phase" && !b.closest(".nav-sub")){
    if(activeView !== "set-versions") showView("set-versions");
    return;
  }
  /* 子项页签：测试/报表在业务域内切换页签，不重复进栈 */
  if(b.dataset.subTab){
    if(key === "testcases"){
      var tab = b.dataset.subTab;
      function applyTab(){ loadView("testcases").then(function(m){ m.setTcMode(tab); updateSubnavState(); syncNavState("testcases"); }); }
      if(activeView === "testcases") applyTab();
      else showView("testcases").then(applyTab);
      return;
    }
    if(key === "analysis"){
      rt.analysisTab = b.dataset.subTab;
      if(activeView === "analysis"){
        loadView("analysis").then(function(m){ m.setAnalysisTab(rt.analysisTab); });
        updateSubnavState();
        syncNavState("analysis");
        return;
      }
    }
  }
  /* 设置子项：同一视图内切换分区，不重复进栈 */
  if(b.dataset.setNav){
    var setTab = b.dataset.setNav;
    settingsTabPending = setTab;
    if(activeView === "settings"){
      loadView("settings").then(function(m){ m.setSettingsTab(setTab); settingsTabPending = null; });
    }else{
      showView("settings");
    }
    return;
  }
  /* 发布计划是一级子页：点菜单回到计划清单，不保留上一次打开的工作台深链 */
  if(key === "release"){
    var relHash = "#/release";
    if(String(window.location.hash || "") !== relHash){
      try{ history.pushState(null, "", relHash); }
      catch(e){ try{ window.location.hash = relHash; }catch(e2){ /* 受限环境忽略 */ } }
    }
    showView("release");
    return;
  }
  /* 记录发布是清单入口：点菜单回到待记录清单，不保留上一次打开的版本表单 */
  if(key === "record"){
    var recHash = "#/record";
    if(String(window.location.hash || "") !== recHash){
      try{ history.pushState(null, "", recHash); }
      catch(e){ try{ window.location.hash = recHash; }catch(e2){ /* 受限环境忽略 */ } }
    }
    showView("record");
    return;
  }
  /* 一级入口就是视图本身 */
  if(VIEWS[key]){ showView(key); return; }
  /* 已在本业务域内：单独点击不打断当前视图（子导航负责切换） */
  if(NAV_OF[activeView] === key) return;
  var target = navMemo[key] || NAV_HOME[key];
  if(target) showView(target);
});
var sideBrandBtn = $("sideBrand");
/* Logo 回首页：与登录首屏一致，固定落「我的工作」 */
if(sideBrandBtn) sideBrandBtn.addEventListener("click", function(){ showView("mine"); });
/* 底栏已覆盖的入口不再放进「更多视图」；分组与侧栏一致，设置置底 */
function moreMenuHTML(withPageViews){
  var html = "";
  /* 手机档位页头子导航会隐藏，当前业务域的视图切换要能从「更多视图」进 */
  if(withPageViews){
    var navKey = NAV_OF[activeView] || "";
    var views = SUBNAV[subnavKey(navKey, activeView)];
    if(views){
      var curTab = subnavCurrentTab(navKey);
      html += '<div class="menu-sec">本页视图</div>' + views.map(function(it){
        var on = it.view === activeView && (!it.tab || it.tab === curTab);
        return '<button class="menu-item" type="button" data-sub-view="' + it.view + '"'
          + (it.tab ? ' data-sub-tab="' + it.tab + '"' : "")
          + (on ? ' aria-current="page"' : "")
          + '>' + UI.esc(it.label) + '</button>';
      }).join("");
    }
  }
  return html + NAV_GROUPS.map(function(g){
    var items = g.items.map(function(it){
      return '<button class="menu-item" type="button" data-nav-key="' + it[0] + '">' + UI.esc(it[1]) + '</button>';
    }).join("");
    if(!items) return "";
    return (g.title ? '<div class="menu-sec">' + UI.esc(g.title) + '</div>' : "") + items;
  }).join("");
}
function openMobMore(anchor, withPageViews){
  var btn = anchor || $("mobMore");
  if(!btn) return;
  var menu = $("mobMoreMenu");
  if(UI.popOpen(menu)){ UI.closeAllPops(); return; }
  if(!menu){
    menu = document.createElement("div");
    menu.className = "menu";
    menu.id = "mobMoreMenu";
    document.body.appendChild(menu);
    menu.addEventListener("click", function(ev){
      var sb = ev.target.closest("[data-sub-view]");
      if(sb){
        UI.closeAllPops();
        goSubView(sb.dataset.subView, sb.dataset.subTab);
        return;
      }
      var mb = ev.target.closest("[data-nav-key]");
      if(!mb) return;
      UI.closeAllPops();
      var key = mb.dataset.navKey;
      if(VIEWS[key]){ showView(key); return; }
      var target = navMemo[key] || NAV_HOME[key];
      if(target) showView(target);
    });
  }
  menu.innerHTML = moreMenuHTML(withPageViews);
  UI.openPop(menu, btn, {align:"right"});
}
/* 手机顶栏「更多视图」：复用平板的视图菜单，并带上当前页的视图切换 */
var mobViewsBtn = $("btnMobViews");
if(mobViewsBtn) mobViewsBtn.addEventListener("click", function(){ openMobMore(mobViewsBtn, true); });

/* 移动端底部 Tab：消息落独立页面；me 落个人设置 */
window.addEventListener("ds:tab", function(e){
  var tab = e.detail && e.detail.tab;
  if(!tab) return;
  if(tab === "me"){ showView("profile"); return; }
  /* 底部「问沙漏」页签不是路由页：交给助手面板开合，当前页面保持不变 */
  if(tab === "ai"){ window.dispatchEvent(new CustomEvent("ds:ai-toggle")); return; }
  if(tab === "board"){ showView(navMemo.workitems || "board"); return; }
  showView(tab);
});

/* 浮层确认放弃改动后，重新发起被守卫拦下的路由 */
window.addEventListener("ds:route-go", function(e){
  var to = e.detail && e.detail.view;
  if(to && VIEWS[to]) showView(to);
});

/* 显式进入某个项目的驾驶舱：不受「全部项目透视」持久化偏好影响，只临时切回单项目 */
function showProjectCockpit(reqId){
  if(reqId) rt.managerProjectId = reqId;
  return showView("project", { cockpit:true, projectId:reqId || "" });
}

export { VIEWS, activeView, refreshActiveView, showView, showProjectCockpit, syncNavState, updateSubnavState, viewFromHash, setReturnOrigin, hasReturnOrigin };
