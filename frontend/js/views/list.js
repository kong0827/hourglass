/* views/list · 列表视图 */

import { API } from "../core/api.js";
import { APP_LIMITS } from "../core/app-limits.js";
import { confirmTaskDeleteMany } from "../core/delete-task-dialog.js";
import { $, listBulkBar } from "../core/dom.js";
import { applyView, clearFilters, deleteView, openMobFilterSheet, promptSaveView, saveViewState, savedViewsFor, updateMobFilterSummary } from "../core/filters-ui.js";
import { boardParams } from "../core/filters.js";
import { icon } from "../core/icons.js";
import { isMobile } from "../core/layout.js";
import { activeView } from "../core/router.js";
import { GROUP_IDS, groupOptionsHTML } from "../core/group-dims.js";
import { taskPayloadWith } from "../core/shortcuts.js";
import { guard, loadRules, ruleFor, serverDecision } from "../core/transitions.js";
import { canActDefectTest, canCloseBug, canCreateNow, canEditReq, canEditTask, catNameById, catTag, dueDateMD, dueDateTip, dueFlag, dueState, filterOn, isDefectClose, memberNameById, progressOf, reqNameById, reqSetId, rt, setSortOf, setNameById, state, tagChip } from "../core/state.js";
import { canOpenMemberWorkbench } from "../core/member-nav.js";
import { copyTask, moveTaskToColumn, openDuePopover, openOwnerMenu, openPriorityMenu, openStatusMenu, taskLink, toggleTaskDone, toggleTaskTimer } from "../core/task-actions.js";
import { deleteTask, openTaskDrawer, ownerOptions } from "../core/task-drawer.js";
import { apply as aiApplyCapabilities } from "../core/ai-actions.js";
import { UI, copyToClipboard, esc, toast, toastAction } from "../core/ui.js";
import { bindRetry } from "../core/utils.js";
import { taskVersionsText, taskVersionLinksHTML, assocLinkHTML, taskIsPublished, taskPublicationHTML, taskPublicationText, CAT_DEFAULT_COLOR, COLUMNS, PRIORITIES, avatarHTML, colMeta, colName, demandNoText, duePresetDate, fmtShortMD, fmtTs, itemNoText, parseDate, priName, priTagHTML, severityBadgeHTML, sameIds, spanText, typeBadgeHTML, typeName, versionStatusTagHTML } from "../lib/format.js";
import { loadBoard, loadReqs } from "./board.js";
import * as listPrefs from "../core/list-preferences.js";
import { triggerDownload } from "../lib/download.js";
import { suggestVersionName } from "../lib/version-name.js";
import { buildUnitIndex, loadRepos } from "../lib/release-units.js";
import { caliberMarkHTML, initCaliberHelp, registerHelp } from "../lib/caliber-help.js";
import { loadProjectMembers, memberRoleTitles, taskMemberLabel, syncTaskMemberTooltips } from "../lib/member-labels.js";

/* 共用显示列设置读取同一份可变标签表，统一任务列表及其列设置的版本术语。 */
listPrefs.labels("task-list").version = "计划版本";

registerHelp({
  "list.progress": {
    title:"进度",
    rows:[
      ["已完成", "看板列为「已完成」时固定 100%，不看记录值。", "ok"],
      ["有检查项", "已完成检查项 ÷ 检查项总数（四舍五入）；勾选检查项不会回写工作项自身记录的进度。", "info"],
      ["其他", "取工作项上记录的进度，未填写按 0 显示；0 且不在进行中时列表显示「—」。", "mute"],
      ["与项目列表不同", "项目列表的「进度」是各工作项存储进度的平均值，不按检查项换算，同一工作项两处可能不一致。", "warn"]
    ]
  },
  "list.work": {
    title:"工时",
    rows:[
      ["怎么算", "该工作项所有已结束的计时 + 手工补录工时，满 60 分钟换算为小时（保留 1 位小数）。", "ok"],
      ["不含", "预估工时、进行中和暂停中的计时都不计入。", "mute"],
      ["预估在哪看", "预估工时是计划值，在详情抽屉或版本页单独展示，不与本列相加。", "info"]
    ]
  },
  "list.publication": {
    title:"发布态",
    rows:[
      ["已发布", "有正式生产发布成功记录，或人工补录过历史发布事实；回滚过仍算发布过。", "ok"],
      ["未发布", "没有正式生产发布记录，也没有人工标记；不代表未上线到其他环境。", "mute"],
      ["人工补录", "只影响徽标与「发布态」筛选，不写版本发布记录，不参与需求交付派生与统计。", "info"]
    ]
  }
});
initCaliberHelp();

var listBody = $("listBody"), listMeta = $("listMeta"), listSort = $("listSort"),
    btnListBulk = $("btnListBulk"), listHead = $("listHead");
var lastItems = [];
["ds:project-roles-changed", "ds:member-company-changed", "ds:member-job-title-changed", "ds:member-roster-changed"].forEach(function(name){
  window.addEventListener(name, function(){ if(activeView === "list") syncTaskMemberTooltips(listBody, lastItems); });
});
var listLoaded = false;
var listHasMore = false, listLoadingMore = false;
var LIST_PAGE_SIZE = 100;
var smartBar = null, smartTabs = null, smartGroup = null;
var serverSort = listSort.value || "column";
var smart = { current:"all", preset:"all", group:"none", subgroup:"none", hideDone:false,
  sort:"default", sortDir:"asc", collapsed:{} };
var LIST_GROUPS = GROUP_IDS;
/* 版本分组需组内完整：自动按 100/页续拉到该上限；单项可入多组，导出仍按唯一工作项去重 */
var VERSION_GROUP_MAX = 500;
/* 列头排序：dueDate/updatedAt/work 复用服务端已有的 due/updated/actual，其余按列 key 本地排序 */
var SORT_DEFAULT_DIR = {
  due:"asc", priority:"asc", estimate:"desc", actual:"desc", updated:"desc",
  title:"asc", no:"asc", type:"asc", column:"asc", publication:"asc", owner:"asc", creator:"asc", progress:"desc",
  project:"asc", demand:"asc", version:"asc", category:"asc", startDate:"asc", tags:"asc",
  subtasks:"desc", comments:"desc"
};
var HEAD_SORT_MAP = { dueDate:"due", updatedAt:"updated", work:"actual" };
var LIST_SORTS = ["default"].concat(Object.keys(SORT_DEFAULT_DIR));
/* 截止要同时放 MM-DD 与「逾期 N 天」徽标（行内直改还带 caret）；更新列悬停换成图标操作，
   144px 够用。两者宽度对调，总宽不变 */
var COL_WIDTHS = { title:"minmax(240px,1fr)", no:"76px", type:"80px", column:"96px", publication:"104px", priority:"72px", owner:"96px", creator:"112px", dueDate:"128px", progress:"108px", project:"132px", demand:"180px", version:"112px", category:"100px", startDate:"110px", tags:"160px", subtasks:"90px", work:"100px", comments:"80px", updatedAt:"144px" };

function renderSmartTabs(){
  updateMobFilterSummary();
  if(!smartTabs) return;
  var presets = [["all","全部工作项"],["mine","分派给我"],["doing","进行中"],["over","已逾期"]];
  var html = presets.map(function(p){
    var on = smart.current === p[0];
    return '<button class="smart-view-tab' + (on ? ' on' : '') + '" type="button" role="tab" aria-selected="' + on + '" data-list-preset="' + p[0] + '">' + p[1] + '</button>';
  }).join("");
  html += savedViewsFor("task").map(function(v){
    var id = String(v.id), on = smart.current === id;
    return '<span class="smart-view-custom">' +
      '<button class="smart-view-tab' + (on ? ' on' : '') + '" type="button" role="tab" aria-selected="' + on + '" data-list-saved="' + esc(id) + '" title="应用视图：' + esc(v.name) + '">' + esc(v.name) + '</button>' +
      '<button class="smart-view-del" type="button" data-list-del="' + esc(id) + '" title="删除视图" aria-label="删除视图：' + esc(v.name) + '">' + icon("close", 11) + '</button></span>';
  }).join("");
  smartTabs.innerHTML = html;
  /* 计数挂在视图标签行右侧；这行会被整体重绘，所以每次重绘后都重新挂回 */
  if(listMeta){
    listMeta.classList.add("smart-view-meta");
    smartTabs.appendChild(listMeta);
  }
}
function syncSmartControls(){
  if(smartGroup) smartGroup.value = smart.group;
  var sub = smartBar && smartBar.querySelector("[data-list-subgroup]");
  if(sub){ sub.value = effectiveSubgroup(); sub.disabled = smart.group === "none"; }
  var hideBtn = smartBar && smartBar.querySelector("[data-list-hide-done]");
  if(hideBtn){
    hideBtn.setAttribute("aria-pressed", smart.hideDone ? "true" : "false");
    hideBtn.classList.toggle("on", smart.hideDone);
    hideBtn.title = smart.hideDone ? "当前已隐藏已完成（点击显示）" : "隐藏已完成工作项，聚焦未完成项";
  }
  if(listSort) listSort.value = smart.sort;
  syncSortDirUI();
  renderSmartTabs();
}
function syncSortDirUI(){
  var btn = smartBar && smartBar.querySelector("[data-list-sortdir]");
  if(!btn) return;
  var on = smart.sort !== "default";
  btn.hidden = !on;
  btn.textContent = smart.sortDir === "desc" ? "↓" : "↑";
  btn.title = smart.sortDir === "desc" ? "当前降序，点击切换为升序" : "当前升序，点击切换为降序";
}
function activatePreset(id){
  if(["all", "mine", "doing", "over"].indexOf(id) === -1) return;
  smart.current = id;
  smart.preset = id;
  smart.group = "none";
  smart.subgroup = "none";
  smart.hideDone = false;
  smart.sort = "default";
  smart.sortDir = "asc";
  smart.collapsed = {};
  syncSmartControls();
  /* 预置视图从干净条件开始；后续在全局筛选栏追加的条件仍与预置条件叠加。 */
  clearFilters();
  saveViewState();
}
function currentListViewParams(){
  return {preset:smart.preset, group:smart.group, subgroup:effectiveSubgroup(), hideDone:smart.hideDone,
    sort:smart.sort, sortDir:smart.sortDir};
}
function currentListViewId(){ return smart.current; }
function currentListViewName(){
  for(var i = 0; i < rt.savedViews.length; i++){
    if(String(rt.savedViews[i].id) === smart.current) return rt.savedViews[i].name;
  }
  return "";
}
function applyListSavedView(id, params){
  smart.current = String(id);
  smart.preset = ["all", "mine", "doing", "over"].indexOf(params.preset) !== -1 ? params.preset : "all";
  smart.group = LIST_GROUPS.indexOf(params.group) !== -1 ? params.group : "none";
  smart.subgroup = LIST_GROUPS.indexOf(params.subgroup) !== -1 ? params.subgroup : "none";
  smart.hideDone = params.hideDone === true;
  smart.sort = LIST_SORTS.indexOf(params.sort) !== -1 ? params.sort : "default";
  smart.sortDir = params.sortDir === "desc" ? "desc"
    : (params.sortDir === "asc" ? "asc" : (SORT_DEFAULT_DIR[smart.sort] || "asc"));
  smart.collapsed = {};
  syncSmartControls();
  saveViewState();
}
function markListViewSaved(id){
  smart.current = String(id);
  renderSmartTabs();
}
function listViewDeleted(id){
  if(smart.current === String(id)) activatePreset("all");
  else renderSmartTabs();
}
function initSmartTable(){
  if(smartBar) return;
  var page = listBody.closest(".view-page");
  var toolbar = page.querySelector(".list-toolbar");
  smartBar = document.createElement("div");
  smartBar.className = "smart-list-bar";
  /* 工具行按四段收敛：分组 / 排序 / 显示（二级·隐藏已完成·保存视图）/ 列 / 导出。
     低频的二级分组、隐藏已完成与保存视图收进「显示」弹层，避免 11 个控件同排挤压。 */
  smartBar.innerHTML = '<div class="smart-view-tabs" role="tablist" aria-label="视图"></div>' +
    '<div class="smart-view-tools">' +
      '<label class="smart-view-control"><span>分组</span><select class="mini-select" data-list-group aria-label="分组方式">' +
        groupOptionsHTML(LIST_GROUPS, smart.group) + '</select></label>' +
      '<span class="smart-list-sort"></span>' +
      '<button class="btn sm ghost smart-sort-dir" type="button" data-list-sortdir hidden aria-label="切换排序方向">↑</button>' +
      '<details class="gantt-more smart-display">' +
        '<summary class="btn sm ghost" title="二级分组、隐藏已完成与保存视图">' + icon("settings", 13) + ' 显示' + icon("caretDown", 12) + '</summary>' +
        '<div class="menu popover board-display-menu smart-display-menu">' +
          '<div class="gantt-more-row"><span class="gantt-more-label">二级</span>' +
            '<select class="mini-select" data-list-subgroup aria-label="二级分组方式">' + groupOptionsHTML(LIST_GROUPS, smart.subgroup) + '</select></div>' +
          '<div class="gantt-more-row"><span class="gantt-more-label">已完成</span>' +
            '<button class="btn sm ghost list-hide-done" type="button" data-list-hide-done aria-pressed="false">隐藏已完成</button></div>' +
          '<div class="gantt-more-row"><span class="gantt-more-label">视图</span>' +
            '<button class="btn sm ghost" type="button" data-list-save>＋ 保存当前视图</button></div>' +
          '<p class="mine-display-note">保存视图会记住当前分组、排序、隐藏已完成与筛选条件。</p>' +
        '</div>' +
      '</details>' +
      '<span class="smart-view-spacer"></span>' +
      '<button class="btn sm" type="button" data-list-export title="按当前筛选条件导出全部工作项（含未载入的页）" aria-label="导出筛选结果">' + icon("download", 13) + '<span class="smart-export-label">导出</span></button>' +
    '</div>';
  page.insertBefore(smartBar, toolbar);
  /* 手机：分组/排序/导出/保存视图收进筛选面板，标签行右侧保留入口 */
  var mobSettings = document.createElement("button");
  mobSettings.type = "button";
  mobSettings.id = "listMobSettings";
  mobSettings.className = "smart-mob-settings";
  mobSettings.title = "分组、排序、导出与保存视图";
  mobSettings.setAttribute("aria-label", "视图设置：分组、排序、导出与保存视图");
  mobSettings.innerHTML = icon("settings", 13) + " 视图";
  mobSettings.addEventListener("click", function(){ openMobFilterSheet({ section: "tools" }); });
  smartBar.appendChild(mobSettings);
  smartTabs = smartBar.querySelector(".smart-view-tabs");
  smartGroup = smartBar.querySelector("[data-list-group]");
  var smartSubgroup = smartBar.querySelector("[data-list-subgroup]");
  var sortLabel = listSort.closest("label");
  smartBar.querySelector(".smart-list-sort").appendChild(sortLabel);
  sortLabel.classList.add("smart-view-control");
  /* 合并控制层：计数并入视图标签行、显示字段并入工具行，去掉原来单独的一层 list-toolbar */
  var listColsBtn = $("btnListColumns");
  if(listColsBtn){
    var spacer = smartBar.querySelector(".smart-view-spacer");
    if(spacer) spacer.parentNode.insertBefore(listColsBtn, spacer);
  }
  toolbar.hidden = true;
  listSort.innerHTML = '<option value="default">默认排序</option>' +
    '<option value="due">按截止日期</option><option value="priority">按优先级</option>' +
    '<option value="estimate">按预估工时</option><option value="actual">按实际工时</option>' +
    '<option value="updated">按更新时间</option>' +
    [["title", "按标题"], ["no", "按编号"], ["type", "按类型"], ["column", "按状态"], ["owner", "按负责人"],
     ["progress", "按进度"], ["project", "按项目"], ["version", "按计划版本"], ["category", "按分类"],
     ["startDate", "按开始日期"], ["tags", "按标签"], ["subtasks", "按子任务"], ["comments", "按评论数"]
    ].map(function(o){
      return '<option value="' + o[0] + '">' + esc(o[1]) + '</option>';
    }).join("");
  syncSmartControls();
  smartTabs.addEventListener("click", function(e){
    var del = e.target.closest("[data-list-del]");
    if(del){ deleteView(del.dataset.listDel); return; }
    var preset = e.target.closest("[data-list-preset]");
    if(preset){ activatePreset(preset.dataset.listPreset); return; }
    var saved = e.target.closest("[data-list-saved]");
    if(!saved) return;
    for(var i = 0; i < rt.savedViews.length; i++){
      if(String(rt.savedViews[i].id) === saved.dataset.listSaved){ applyView(rt.savedViews[i]); return; }
    }
  });
  smartGroup.addEventListener("change", function(){
    if(LIST_GROUPS.indexOf(smartGroup.value) === -1) return;
    smart.group = smartGroup.value;
    if(smart.group === "none" || smart.group === smart.subgroup) smart.subgroup = "none";
    smart.collapsed = {};
    syncSmartControls();
    renderListItems(lastItems);
    updateListMeta(lastItems.length);
    saveViewState();
    autoLoadVersionGroups();
  });
  smartSubgroup.addEventListener("change", function(){
    if(LIST_GROUPS.indexOf(smartSubgroup.value) === -1) return;
    smart.subgroup = smartSubgroup.value;
    smart.collapsed = {};
    syncSmartControls();
    renderListItems(lastItems);
    updateListMeta(lastItems.length);
    saveViewState();
    autoLoadVersionGroups();
  });
  /* 监听挂在工具条自身：手机档位整条会搬进筛选面板，挂在 smartBar 上会收不到点击 */
  var smartTools = smartBar.querySelector(".smart-view-tools");
  smartTools.addEventListener("click", function(e){
    if(e.target.closest("[data-list-save]")){
      var display = smartTools.querySelector(".smart-display");
      if(display) display.open = false;
      promptSaveView();
    }
    else if(e.target.closest("[data-list-export]")) exportListCsv();
    else if(e.target.closest("[data-list-sortdir]")) toggleListSortDir();
    else if(e.target.closest("[data-list-hide-done]")){
      smart.hideDone = !smart.hideDone;
      smart.collapsed = {};
      syncSmartControls();
      renderListItems(lastItems);
      updateListMeta(lastItems.length);
      saveViewState();
    }
  });
  /* 原生 details 点空白不会自己收起；手机档位整条会搬进筛选面板，按元素引用判断。
     进了筛选面板就是内联展开块，不按浮层收起 */
  var smartDisplay = smartBar.querySelector(".smart-display");
  document.addEventListener("click", function(e){
    if(!smartDisplay || !smartDisplay.open || smartDisplay.contains(e.target)) return;
    if(smartDisplay.closest("#mobFilterSheet")) return;
    smartDisplay.open = false;
  });
}
function enterListView(){
  initSmartTable();
  /* 启动时看板若未加载成功，筛选栏会没有选项：进列表时静默补拉一次 */
  if(!state.board) loadBoard({silent:true});
  listPrefs.load("task-list").then(function(){
    if(activeView !== "list") return;
    renderListHead();
    if(listLoaded) renderListItems(lastItems);
  });
  loadList();
}
/* 保存 / 删除 / 批量操作后的刷新：保留已加载分页与滚动位置，
   不闪骨架屏、不把 offset 归零；筛选或排序变化仍走普通 loadList。 */
/* 桌面端真正的滚动容器是 .list-scroll（#view-list 为 overflow:hidden），
   静默刷新必须还原它而不是外层的 scrollTop。 */
function listScroller(){
  var view = document.getElementById("view-list");
  return (view && view.querySelector(".list-scroll")) || view;
}
function refreshListIfOpen(){
  if(activeView !== "list") return null;
  var scroller = listScroller();
  var top = scroller ? scroller.scrollTop : 0;
  return loadList({silent:true, keepLoaded:true, restoreScroll:top});
}
/* 行内改状态的乐观重绘：直接按缓存重排分组与计数，不等网络往返 */
function repaintListRows(){
  if(activeView !== "list" || !lastItems.length) return;
  var scroller = listScroller();
  var top = scroller ? scroller.scrollTop : 0;
  renderListItems(lastItems);
  if(scroller) scroller.scrollTop = top;
}
function listRequestParams(offset, limit){
  var requestSort = smart.sort === "default" ? serverSort : smart.sort;
  if(requestSort === "estimate" || requestSort === "actual") requestSort = serverSort;
  var extra = {sort:requestSort, offset:offset || 0, limit:limit || LIST_PAGE_SIZE};
  /* 方向下推服务端，翻页时各页按同一方向截取，不会出现首屏是升序、本地倒排后顺序错位 */
  if(requestSort === smart.sort && (requestSort === "due" || requestSort === "priority" || requestSort === "updated")){
    extra.sortDir = smart.sortDir;
  }
  /* 能下推的预置条件下推，避免 500 条上限截断后本地预置结果偏少。 */
  if(smart.preset === "mine" && !state.owners.length && rt.currentUser){
    var myName = rt.currentUser.displayName || rt.currentUser.username;
    if(myName) extra.owners = [myName];
  }
  if(smart.preset === "doing" && !state.columns.length) extra.columns = ["doing"];
  if(smart.preset === "over" && !state.due) extra.due = "over";
  return boardParams(extra);
}
function updateListMeta(rawCount){
  var shown = currentViewRows().length;
  var hasLocalPreset = ["mine", "doing", "over"].indexOf(smart.preset) !== -1;
  /* 计数只出现一次：总数在前、已载入在后，与原型「共 428 项 · 已载入 100」同序 */
  var text = "共 " + rt.listTotal + " 项 · 已载入 " + lastItems.length;
  if(filterOn() || hasLocalPreset) text += " · 当前视图 " + shown + " 项";
  if(smart.group !== "none") text += " · " + currentViewGroups().length + " 组";
  if(smart.hideDone) text += " · 已隐藏已完成";
  listMeta.textContent = text;
}
function versionGroupingActive(){
  return smart.group === "version" || effectiveSubgroup() === "version";
}
/* 版本分组要看到组内全貌：按服务端 100 条/页自动续拉，直到 500 上限或没有更多 */
function autoLoadVersionGroups(added){
  /* added=0 防死循环：服务端说还有下一页但本页为空（期间被删）时不再自动续拉 */
  if(added === 0) return;
  if(activeView !== "list" || !versionGroupingActive() || !listHasMore || listLoadingMore) return;
  if(lastItems.length >= VERSION_GROUP_MAX) return;
  loadList({more:true, silent:true});
}
function loadList(opts){
  opts = opts || {};
  var append = !!(opts.more && lastItems.length);
  /* 保留已加载分页：一次重新拉取与当前加载量等量的数据，避免回到第一页 */
  var keep = !!(opts.keepLoaded && lastItems.length && !append);
  var offset = append ? lastItems.length : 0;
  var limit = keep ? Math.min(500, Math.max(LIST_PAGE_SIZE, lastItems.length)) : LIST_PAGE_SIZE;
  var seq = ++rt.listSeq;
  listLoadingMore = append;
  if(!append) listHasMore = false;
  if(!opts.silent && !append && !keep){
    listBody.innerHTML = UI.skeletonRows(8);
    listMeta.textContent = "加载中…";
  }
  renderListHead();
  /* 选中态不在重载时清空：批量操作后会重载，清空让人误以为操作没生效；
     真正失效的 id 在 renderListItems 里按可见行裁剪 */
  syncListSelectionUI();
  return API.get("/api/tasks/list", listRequestParams(offset, limit)).then(function(d){
    if(seq !== rt.listSeq) return;
    rt.listTotal = d.total || 0;
    listHasMore = !!d.hasMore;
    listLoadingMore = false;
    listLoaded = true;
    var items = d.items || [];
    renderListItems(append ? lastItems.concat(items) : items);
    updateListMeta((append ? lastItems.length : items.length));
    if(opts.restoreScroll != null){
      var scroller = listScroller();
      if(scroller){
        scroller.scrollTop = opts.restoreScroll;
        requestAnimationFrame(function(){ scroller.scrollTop = opts.restoreScroll; });
      }
    }
    autoLoadVersionGroups(items.length);
  }).catch(function(ex){
    if(seq !== rt.listSeq) return;
    listLoadingMore = false;
    if(append || keep || opts.silent){
      toast(ex.message || "列表刷新失败", "bad");
      if(append) renderListItems(lastItems);
      return;
    }
    listMeta.textContent = "";
    listBody.innerHTML = UI.errorState(ex.message);
    bindRetry(listBody, function(){ loadList(); });
  });
}
function applyGrid(el){
  var cols = listPrefs.columns("task-list");
  var widths = cols.map(function(key){ return COL_WIDTHS[key] || "120px"; });
  /* 行尾动作并入「更新」列（悬停时时间换成操作）：只有「更新」被隐藏时才留独立动作列 */
  var tail = cols.indexOf("updatedAt") === -1 ? ["48px"] : [];
  el.style.gridTemplateColumns = ["40px"].concat(widths, tail).join(" ");
}
/* 列头带口径提示的字段；标记必须与排序按钮平级，避免按钮嵌套按钮 */
var LIST_HEAD_HELP = { progress:"list.progress", work:"list.work", publication:"list.publication" };
function renderListHead(){
  var labels = listPrefs.labels("task-list");
  var cols = listPrefs.columns("task-list");
  listHead.innerHTML = '<span><input type="checkbox" class="cbx" data-list-select-all aria-label="全选当前页" /></span>' +
    cols.map(function(key){
      var sortKey = HEAD_SORT_MAP[key] || key;
      var active = smart.sort === sortKey;
      var ind = active ? (smart.sortDir === "desc" ? "↓" : "↑") : "";
      var help = LIST_HEAD_HELP[key]
        ? caliberMarkHTML(LIST_HEAD_HELP[key], false, "查看「" + labels[key] + "」口径") : "";
      var cls = [help ? "th-help-wrap" : "", key === "updatedAt" ? "ta-r" : ""].filter(Boolean).join(" ");
      return '<span' + (cls ? ' class="' + cls + '"' : "") +
        ' aria-sort="' + (active ? (smart.sortDir === "desc" ? "descending" : "ascending") : "none") + '">' +
        '<button class="lh-sort' + (active ? " on" : "") + '" type="button" data-sort-col="' + esc(key) + '"' +
          ' title="按「' + esc(labels[key]) + '」排序">' + esc(labels[key]) +
          '<i class="lh-ind" aria-hidden="true">' + ind + '</i></button>' + help + '</span>';
    }).join("") + (cols.indexOf("updatedAt") === -1 ? '<span></span>' : "");
  applyGrid(listHead);
  syncListColumnsBtn();
}
function syncListColumnsBtn(){
  var btn = $("btnListColumns");
  if(!btn) return;
  var shown = listPrefs.columns("task-list").length;
  var total = Object.keys(listPrefs.labels("task-list")).length;
  btn.textContent = "显示字段 " + shown + "/" + total;
  btn.title = "当前显示 " + shown + "/" + total + " 个字段；点击勾选或调整顺序";
}
function minutesText(value){
  var n = Number(value) || 0;
  if(!n) return "—";
  return n < 60 ? (n + " 分钟") : ((Math.round(n / 60 * 10) / 10) + " 小时");
}
/* 列表搜索命中：服务端返回 matchFields / searchSnippet，标题与摘要按关键词标黄 */
function listSearchQ(){ return String(state.q || "").trim(); }
function listHi(text, q){
  text = String(text == null ? "" : text);
  var kw = String(q || "").trim();
  if(!kw) return esc(text);
  var lower = text.toLowerCase(), needle = kw.toLowerCase(), out = "", i = 0;
  for(;;){
    var idx = lower.indexOf(needle, i);
    if(idx < 0){ out += esc(text.slice(i)); break; }
    out += esc(text.slice(i, idx)) + "<mark>" + esc(text.slice(idx, idx + kw.length)) + "</mark>";
    i = idx + kw.length;
  }
  return out;
}
/* 只命中标题时标黄已足够；命中描述/备注/字段时再补一行说明，避免多占一行 */
function taskHitLine(t, q, cls){
  if(!q) return "";
  var fields = (Array.isArray(t.matchFields) ? t.matchFields : []).filter(function(f){ return f !== "标题"; });
  var snippet = t.searchSnippet ? String(t.searchSnippet) : "";
  if(!fields.length && !snippet) return "";
  var why = fields.length ? "命中 " + fields.map(esc).join(" · ") : "";
  var body = snippet ? (why ? why + "：" : "") + listHi(snippet, q) : why;
  return '<span class="' + (cls || "lr-why") + '">' + body + '</span>';
}
function taskCell(t, key, hasTypeCol, rowEdit){
  if(key === "title"){
    var q = listSearchQ();
    return '<span class="lr-task"><span class="lr-t" title="' + esc(t.title) + '">' + (hasTypeCol ? "" : typeBadgeHTML(t.itemType) + severityBadgeHTML(t.severity)) + listHi(t.title, q)
      + '</span>' + taskHitLine(t, q) + '</span>';
  }
  if(key === "no"){
    var noTxt = itemNoText(t.itemNo);
    return '<span class="cell' + (noTxt ? '" title="工作项编号' : ' muted" title="未取号') + '">' + esc(noTxt || "—") + '</span>';
  }
  if(key === "type") return '<span class="cell">' + (typeBadgeHTML(t.itemType) || esc(typeName(t.itemType))) + severityBadgeHTML(t.severity) + '</span>';
  if(key === "publication"){
    if(!taskIsPublished(t)) return '<span class="cell muted" title="没有正式生产发布记录，也没有人工标记">未发布</span>';
    var formal = !!(t.publishedAt || t.everPublished === true
      || (t.publicationState && t.publicationState !== "unpublished")
      || (Array.isArray(t.publicationTargets) && t.publicationTargets.length));
    var label = formal ? "已发布" : "已发布（人工）";
    var tone = formal ? "tag-success" : "tag-neutral";
    var tip = formal ? taskPublicationText(t) : "人工补录的历史发布事实；不代表当前生产生效，也不参与需求交付统计";
    return '<span class="cell"><span class="tag ' + tone + '" title="' + esc(tip) + '">' + label + '</span></span>';
  }
  if(key === "column"){
    var colC = colMeta(t.boardColumn), color = colC ? colC.color : CAT_DEFAULT_COLOR;
    var chip = '<span class="tag tag-cat" style="--tag-c:' + color + '"><span class="dot" aria-hidden="true"></span>' + esc(colName(t.boardColumn)) + '</span>';
    /* 状态点开即改：可写才做成按钮，只读项目保持纯标签；缺陷回归列对可测试档位也放开 */
    if(canEditTask(t) || canActDefectTest(t)){
      chip = '<button class="tag tag-cat row-status" type="button" style="--tag-c:' + color + '"' +
        ' data-row-status="' + esc(t.id) + '" aria-haspopup="menu"' +
        ' aria-label="状态：' + esc(colName(t.boardColumn)) + '，点击修改"' +
        ' title="点击改状态"><span class="dot" aria-hidden="true"></span>' + esc(colName(t.boardColumn)) +
        '<svg class="row-status-caret" width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6.5 8 10.5l4-4"/></svg>' +
      '</button>';
    }
    /* 到期提醒跟着截止日期走：状态列只有 96px，徽标留在状态格里会被截成省略号 */
    return '<span class="cell">' + chip + '</span>';
  }
  if(key === "priority"){
    var priInner = t.boardColumn === "done" ? '<span class="pdot" style="color:var(--success-fg)">' + icon("check", 13) + '</span>' : priTagHTML(t.priority);
    /* 行内直改：可写项目点开优先级菜单，读态与普通单元格一致 */
    if(rowEdit && canEditTask(t)){
      return '<button class="cell row-inline-edit" type="button" data-row-pri="' + esc(t.id) + '"' +
        ' aria-haspopup="menu" aria-expanded="false" aria-label="优先级：' + esc(priName(t.priority)) + '，点击修改"' +
        ' title="点击改优先级"><span class="row-inline-edit-t">' + priInner + '</span>' + icon("caretDown", 11) + '</button>';
    }
    return '<span>' + priInner + '</span>';
  }
  if(key === "owner"){
    var ownerCls = "cell" + (t.owner ? "" : " muted");
    if(rowEdit && canEditTask(t)){
      return '<button class="' + ownerCls + ' row-inline-edit" type="button" data-row-owner="' + esc(t.id) + '"' +
        ' data-member-task="' + esc(t.id) + '" aria-haspopup="menu" aria-expanded="false"' +
        ' aria-label="负责人：' + esc(t.owner || "未指派") + '，点击修改" title="点击改负责人">' +
        '<span class="row-inline-edit-t">' + esc(t.owner || "—") + '</span>' + icon("caretDown", 11) + '</button>';
    }
    return '<span class="' + ownerCls + '" data-member-task="' + esc(t.id) + '" title="负责人：' + esc(t.owner || "") + (taskMemberLabel(t) ? ' · ' + esc(taskMemberLabel(t)) : '') + '">' + esc(t.owner || "—") + '</span>';
  }
  if(key === "creator"){
    var crId = t.createdByUserId;
    if(!crId) return '<span class="cell muted" title="历史数据未记录提出人">—</span>';
    var crName = memberNameById(crId) || "已离开成员";
    var crInner = avatarHTML(crName, "sm") + '<span class="lr-creator-name">' + esc(crName) + '</span>';
    if(canOpenMemberWorkbench(crId)){
      return '<span class="cell lr-creator"><button class="lr-creator-btn" type="button" data-member-avatar="' + esc(crId) + '"' +
        ' title="查看 ' + esc(crName) + ' 的工作台" aria-label="查看 ' + esc(crName) + ' 的工作台">' + crInner + '</button></span>';
    }
    return '<span class="cell lr-creator" title="提出人：' + esc(crName) + '">' + crInner + '</span>';
  }
  if(key === "dueDate"){
    if(!t.dueDate){
      if(rowEdit && canEditTask(t)){
        return '<button class="cell muted row-inline-edit" type="button" data-row-due="' + esc(t.id) + '"' +
          ' aria-haspopup="menu" aria-expanded="false" aria-label="截止日期：未设置，点击修改"' +
          ' title="点击设置截止日期"><span class="row-inline-edit-t">—</span>' + icon("caretDown", 11) + '</button>';
      }
      return '<span class="cell muted">—</span>';
    }
    var dueKind = dueState(t).kind;
    var dueCls = dueKind === "over" ? " over" : (dueKind === "today" ? " today" : "");
    var df = dueFlag(t);
    var dfHTML = df ? '<span class="mini-tag ' + (df.kind === "over" ? "over" : (df.kind === "today" ? "warn" : "")) + '">' + esc(df.text) + '</span>' : "";
    if(rowEdit && canEditTask(t)){
      return '<button class="cell' + dueCls + ' row-inline-edit" type="button" data-row-due="' + esc(t.id) + '"' +
        ' aria-haspopup="menu" aria-expanded="false" aria-label="截止日期：' + esc(t.dueDate) + '，点击修改"' +
        ' title="点击改截止日期"><span class="row-inline-edit-t">' + esc(dueDateMD(t)) + dfHTML + '</span>' + icon("caretDown", 11) + '</button>';
    }
    return '<span class="cell' + dueCls + '" title="' + esc(dueDateTip(t)) + '">' + esc(dueDateMD(t)) + dfHTML + '</span>';
  }
  if(key === "progress"){
    var p = progressOf(t);
    /* 未开始且进度为 0 时不画空进度条，与「我的工作」保持一致 */
    if(p <= 0 && t.boardColumn !== "doing") return '<span class="cell muted">—</span>';
    return '<span><span class="progress mini"><span class="bar"><i style="width:' + p + '%"></i></span><span class="pv">' + p + '%</span></span></span>';
  }
  if(key === "project") return '<span class="cell">' + assocLinkHTML("project", t.reqId, reqNameById(t.reqId)) + '</span>';
  if(key === "demand"){
    if(!t.demandId) return '<span class="cell muted">—</span>';
    var dNo = demandNoText(t.demandNo), dName = t.demandTitle || "关联需求";
    var dTip = (dNo ? dNo + " · " : "") + dName;
    return '<span class="cell">' + assocLinkHTML("demand", t.demandId, dName, {title:"打开需求详情：" + dTip}) + '</span>';
  }
  if(key === "version"){
    var vText = taskVersionsText(t) || "待规划";
    var vTitle = t.reqId
      ? "计划版本：" + vText + "；不代表实际交付。调整后需填写理由。"
      : "计划版本：工作项还没有归属项目，无法关联版本。";
    /* 版本属于项目：没有归属项目的工作项连候选都取不到，不给入口，避免点了只弹一句拒绝 */
    if(rowEdit && canEditTask(t) && t.reqId){
      return '<span class="cell row-ver-cell" title="' + esc(vTitle) + '">'
        + '<span class="row-ver-links">' + taskVersionLinksHTML(t, t.reqId) + '</span>'
        + '<button class="row-ver-edit" type="button" data-row-version="' + esc(t.id) + '"' +
          ' aria-haspopup="menu" aria-expanded="false" aria-label="计划版本：' + esc(vText) + '，点击调整"' +
          ' title="调整计划版本">' + icon("caretDown", 11) + '</button>'
      + '</span>';
    }
    return '<span class="cell" title="' + esc(vTitle) + '">' + taskVersionLinksHTML(t, t.reqId) + '</span>';
  }
  if(key === "category"){
    var cat = catTag(t.categoryId);
    return '<span class="cell' + (cat ? "" : " muted") + '">' + (cat || "—") + '</span>';
  }
  if(key === "startDate") return '<span class="cell' + (t.startDate ? "" : " muted") + '">' + (t.startDate ? esc(fmtShortMD(parseDate(t.startDate))) : "—") + '</span>';
  if(key === "tags") return '<span class="cell lr-tags' + ((t.tags || []).length ? "" : " muted") + '">' + ((t.tags || []).map(tagChip).join("") || "—") + '</span>';
  if(key === "subtasks") return '<span class="cell' + (Number(t.subtaskTotal) ? "" : " muted") + '">' + (Number(t.subtaskTotal) ? (Number(t.subtaskDone || 0) + "/" + Number(t.subtaskTotal)) : "—") + '</span>';
  if(key === "work") return '<span class="cell' + (Number(t.totalMinutes) ? "" : " muted") + '">' + esc(minutesText(t.totalMinutes)) + '</span>';
  if(key === "comments") return '<span class="cell">' + (Number(t.commentCount) || 0) + '</span>';
  if(key === "updatedAt") return '<span class="cell' + (t.updatedAt ? "" : " muted") + '">' + (t.updatedAt ? esc(fmtTs(t.updatedAt)) : "—") + '</span>';
  return '<span class="cell muted">—</span>';
}
function mineMatches(t){
  var u = rt.currentUser;
  if(!u) return false;
  if(t.ownerUserId) return String(t.ownerUserId) === String(u.id);
  /* 历史任务未绑定账号时，沿用系统的负责人显示名回落规则。 */
  return !!t.owner && t.owner === (u.displayName || u.username);
}
function isDoneTask(t){
  var c = colMeta(t.boardColumn);
  return !!(c && c.done) || t.boardColumn === "done";
}
function filterPresetRows(items){
  var list = smart.hideDone ? items.filter(function(t){ return !isDoneTask(t); }) : items;
  return list.filter(function(t){
    if(smart.preset === "mine") return mineMatches(t);
    if(smart.preset === "doing") return t.boardColumn === "doing";
    if(smart.preset === "over") return dueState(t).kind === "over";
    return true;
  });
}
function presetFilteredItems(){
  return filterPresetRows(lastItems);
}
function sortValue(t, key){
  if(key === "title") return String(t.title || "");
  if(key === "no") return t.itemNo == null ? null : Number(t.itemNo);
  if(key === "type") return typeName(t.itemType) || "";
  if(key === "column"){
    var ci = -1;
    COLUMNS.forEach(function(c, i){ if(c.id === t.boardColumn) ci = i; });
    return ci < 0 ? 99 : ci;
  }
  if(key === "priority"){
    var pi = PRIORITIES.indexOf(t.priority);
    return pi < 0 ? 9 : pi;
  }
  if(key === "owner") return String(t.owner || "");
  if(key === "creator") return t.createdByUserId ? String(memberNameById(t.createdByUserId) || "") : null;
  if(key === "due") return t.dueDate || null;
  if(key === "progress") return progressOf(t);
  if(key === "publication") return taskIsPublished(t) ? 0 : 1;
  if(key === "project") return t.reqId ? String(reqNameById(t.reqId) || "") : "";
  if(key === "demand") return t.demandId ? String(t.demandTitle || "") : "";
  if(key === "version") return taskVersionsText(t);
  if(key === "category") return catNameById(t.categoryId) || "";
  if(key === "startDate") return t.startDate || null;
  if(key === "tags") return (t.tags || []).join(",");
  if(key === "subtasks") return Number(t.subtaskTotal) || 0;
  if(key === "actual") return Number(t.totalMinutes) || 0;
  if(key === "estimate") return Number(t.estimateMinutes) || 0;
  if(key === "comments") return Number(t.commentCount) || 0;
  if(key === "updated") return t.updatedAt || null;
  return "";
}
function compareTasks(a, b){
  if(smart.sort === "default") return 0;
  var x = sortValue(a, smart.sort), y = sortValue(b, smart.sort);
  /* 空值（未填截止/开始/更新时间）任何方向都排最后 */
  if(x === null && y === null) return 0;
  if(x === null) return 1;
  if(y === null) return -1;
  var r = (typeof x === "number" && typeof y === "number")
    ? x - y
    : String(x).localeCompare(String(y), "zh-Hans-CN");
  return smart.sortDir === "desc" ? -r : r;
}
function sortedTasks(rows){
  var out = rows.slice();
  if(smart.sort !== "default") out.sort(compareTasks);
  return out;
}
function setListSort(key){
  var mapped = HEAD_SORT_MAP[key] || key;
  if(LIST_SORTS.indexOf(mapped) === -1) return;
  if(mapped === smart.sort){
    smart.sortDir = smart.sortDir === "desc" ? "asc" : "desc";
  }else{
    smart.sort = mapped;
    smart.sortDir = SORT_DEFAULT_DIR[mapped] || "asc";
  }
  if(mapped === "due" || mapped === "priority" || mapped === "updated") serverSort = mapped;
  syncSmartControls();
  renderListHead();
  renderListItems(lastItems);
  saveViewState();
}
function toggleListSortDir(){
  if(smart.sort === "default") return;
  smart.sortDir = smart.sortDir === "desc" ? "asc" : "desc";
  syncSmartControls();
  renderListHead();
  renderListItems(lastItems);
  saveViewState();
}
function groupInfoBy(t, dim){
  if(dim === "status") return {key:t.boardColumn || "unknown", label:colName(t.boardColumn) || "未设置状态"};
  if(dim === "owner") return {key:t.owner || "__none", label:t.owner || "未分配"};
  if(dim === "priority") return {key:t.priority || "unknown", label:t.priority ? priName(t.priority) : "未设置优先级"};
  if(dim === "project") return {key:t.reqId || "__none", label:t.reqId ? reqNameById(t.reqId) : "未归类"};
  if(dim === "set"){
    var sid = reqSetId(t.reqId);
    return {key:sid || "__none", label:setNameById(sid) || "未归组"};
  }
  return null;
}
/* 版本标签来自看板 meta：同名版本跨项目时用项目名消歧，进行中版本排前 */
var versionLabelCache = null, versionLabelSource = null;
function versionGroupMeta(){
  var meta = state.board && state.board.meta;
  if(versionLabelCache && versionLabelSource === meta) return versionLabelCache;
  var map = {}, nameCount = {};
  var list = (meta && meta.versions) || [];
  list.forEach(function(v){ nameCount[v.name] = (nameCount[v.name] || 0) + 1; });
  list.forEach(function(v){
    map[v.id] = {
      label: nameCount[v.name] > 1 && v.projectName ? v.name + "（" + v.projectName + "）" : v.name,
      status: v.status
    };
  });
  versionLabelCache = map;
  versionLabelSource = meta;
  return map;
}
/* 一项可绑定多个版本：分组时进入每个所属版本组，未绑定的归「待规划」 */
function versionGroupInfos(t){
  var ids = Array.isArray(t.versionIds) ? t.versionIds : [];
  var names = Array.isArray(t.versionNames) ? t.versionNames : [];
  if(!ids.length) return [{key:"__none", label:"待规划"}];
  var map = versionGroupMeta(), seen = {}, out = [];
  ids.forEach(function(id, i){
    if(seen[id]) return;
    seen[id] = 1;
    var m = map[id];
    out.push({key:id, label:(m && m.label) || names[i] || "已删除版本"});
  });
  return out;
}
function groupInfosBy(t, dim){
  if(dim === "version") return versionGroupInfos(t);
  var info = groupInfoBy(t, dim);
  return info ? [info] : [];
}
/* 二级维度不能与一级重复；一级不分组时二级无意义 */
function effectiveSubgroup(){
  return (smart.group === "none" || smart.subgroup === "none" || smart.subgroup === smart.group)
    ? "none" : smart.subgroup;
}
function groupCompare(dim){
  return function(a, b){
    if(dim === "status"){
      var ai = -1, bi = -1;
      COLUMNS.forEach(function(c, i){ if(c.id === a.key) ai = i; if(c.id === b.key) bi = i; });
      return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    }
    if(dim === "priority"){
      return (PRIORITIES.indexOf(a.key) < 0 ? 9 : PRIORITIES.indexOf(a.key)) -
        (PRIORITIES.indexOf(b.key) < 0 ? 9 : PRIORITIES.indexOf(b.key));
    }
    if(dim === "version"){
      var map = versionGroupMeta();
      var rank = function(key){
        if(key === "__none") return 2;
        var m = map[key];
        return m && m.status === "active" ? 0 : 1;
      };
      return rank(a.key) - rank(b.key) || a.label.localeCompare(b.label, "zh-CN");
    }
    if(dim === "set"){
      var ra = a.key === "__none" ? 9999 : setSortOf(a.key);
      var rb = b.key === "__none" ? 9999 : setSortOf(b.key);
      return ra - rb || a.label.localeCompare(b.label, "zh-CN");
    }
    return a.label.localeCompare(b.label, "zh-CN");
  };
}
function currentViewGroups(){
  if(smart.group === "none") return [];
  var groups = [], groupIndex = {}, subIndex = {};
  var subDim = effectiveSubgroup();
  presetFilteredItems().forEach(function(t){
    groupInfosBy(t, smart.group).forEach(function(info){
      var group = groupIndex[info.key];
      if(!group){ group = {key:info.key, label:info.label, rows:[], subgroups:[]}; groupIndex[info.key] = group; groups.push(group); }
      group.rows.push(t);
      if(subDim === "none") return;
      groupInfosBy(t, subDim).forEach(function(subInfo){
        var subKey = info.key + "/" + subInfo.key;
        var sub = subIndex[subKey];
        if(!sub){ sub = {key:subInfo.key, label:subInfo.label, rows:[]}; subIndex[subKey] = sub; group.subgroups.push(sub); }
        sub.rows.push(t);
      });
    });
  });
  groups.forEach(function(g){
    g.rows = sortedTasks(g.rows);
    g.subgroups.forEach(function(s){ s.rows = sortedTasks(s.rows); });
    g.subgroups.sort(groupCompare(smart.subgroup));
  });
  groups.sort(groupCompare(smart.group));
  return groups;
}
function currentViewRows(){
  if(smart.group === "none") return sortedTasks(presetFilteredItems());
  /* 一项可入多个版本组：导出/计数按工作项去重，避免同一条重复出现 */
  var seen = {}, rows = [];
  currentViewGroups().forEach(function(g){
    g.rows.forEach(function(t){
      if(seen[t.id]) return;
      seen[t.id] = 1;
      rows.push(t);
    });
  });
  return rows;
}
function csvCell(value){
  var s = value === null || value === undefined ? "" : String(value);
  if(!/^-?\d+(\.\d+)?$/.test(s) && /^\s*[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
function taskCsvValue(t, key){
  if(key === "title") return t.title || "";
  if(key === "no") return itemNoText(t.itemNo) || "";
  if(key === "type") return typeName(t.itemType);
  if(key === "column") return colName(t.boardColumn);
  if(key === "priority") return t.priority || "";
  if(key === "owner") return t.owner || "";
  if(key === "creator") return t.createdByUserId ? (memberNameById(t.createdByUserId) || "") : "";
  if(key === "dueDate") return t.dueDate || "";
  if(key === "progress") return progressOf(t) + "%";
  if(key === "publication") return taskPublicationText(t);
  if(key === "project") return t.reqId ? reqNameById(t.reqId) : "";
  if(key === "demand") return t.demandId ? (t.demandTitle || "") : "";
  if(key === "version") return taskVersionsText(t);
  if(key === "category") return catNameById(t.categoryId) || "";
  if(key === "startDate") return t.startDate || "";
  if(key === "tags") return (t.tags || []).join(" ");
  if(key === "subtasks") return Number(t.subtaskTotal) ? (Number(t.subtaskDone || 0) + "/" + Number(t.subtaskTotal)) : "";
  if(key === "work") return Number(t.totalMinutes) || 0;
  if(key === "comments") return Number(t.commentCount) || 0;
  if(key === "updatedAt") return t.updatedAt ? fmtTs(t.updatedAt) : "";
  return "";
}
/* 导出与「全选筛选结果」共用：按当前筛选条件（含下推的排序/预置）分页取全量 */
function fetchAllTaskRows(){
  var acc = [];
  function step(){
    return API.get("/api/tasks/list", listRequestParams(acc.length, LIST_PAGE_SIZE)).then(function(page){
      var items = page.items || [];
      acc = acc.concat(items);
      var total = Number(page.total || 0);
      var hasMore = page.hasMore !== undefined ? !!page.hasMore : acc.length < total;
      /* 空页兜底：服务端说还有但期间被删时不空转 */
      if(items.length && hasMore && acc.length < total) return step();
      return acc;
    });
  }
  return step();
}
var listExportBusy = false, listSelectAllBusy = false;
function setListExportBusy(busy){
  Array.prototype.forEach.call(document.querySelectorAll("[data-list-export]"), function(b){
    b.disabled = !!busy;
    if(busy){
      if(!b.dataset.idle) b.dataset.idle = b.innerHTML;
      b.textContent = "导出中…";
    }else if(b.dataset.idle){
      b.innerHTML = b.dataset.idle;
      delete b.dataset.idle;
    }
  });
}
function exportListCsv(){
  if(listExportBusy) return;
  var needAll = rt.listTotal > lastItems.length;
  listExportBusy = true;
  if(needAll) setListExportBusy(true);
  (needAll ? fetchAllTaskRows() : Promise.resolve(lastItems)).then(function(all){
    var rows = sortedTasks(filterPresetRows(all));
    if(!rows.length){ toast("当前视图没有可导出的工作项", "warn"); return; }
    var columns = listPrefs.columns("task-list"), labels = listPrefs.labels("task-list");
    var lines = [columns.map(function(key){ return labels[key]; })];
    rows.forEach(function(t){ lines.push(columns.map(function(key){ return taskCsvValue(t, key); })); });
    var csv = "\uFEFF" + lines.map(function(line){ return line.map(csvCell).join(","); }).join("\r\n");
    var presetNames = {all:"全部工作项", mine:"分派给我", doing:"进行中", over:"已逾期"};
    var name = currentListViewName() || presetNames[smart.preset] || "工作项列表";
    name = name.replace(/[\\/:*?"<>|]/g, "-");
    triggerDownload(name + "-" + rt.TODAY_ISO + ".csv", csv, "text/csv;charset=utf-8;");
    toast("已导出 " + rows.length + " 项" + (needAll ? "（当前筛选全部）" : ""), "fs");
  }).catch(function(ex){
    toast("导出失败：" + (ex.message || "网络异常"), "bad");
  }).then(function(){
    listExportBusy = false;
    setListExportBusy(false);
  });
}
function mobileListCardHTML(t){
  var f = dueFlag(t);
  var col = colMeta(t.boardColumn) || {};
  var p = progressOf(t);
  var projectName = t.reqId ? reqNameById(t.reqId) : "";
  var colChip = '<span class="mtc-chip" style="--c:' + esc(col.color || CAT_DEFAULT_COLOR) + '"><i></i>' + esc(colName(t.boardColumn)) + '</span>';
  if(canEditTask(t) || canActDefectTest(t)){
    colChip = '<button class="mtc-chip mtc-status" type="button" style="--c:' + esc(col.color || CAT_DEFAULT_COLOR) + '"' +
      ' data-row-status="' + esc(t.id) + '" aria-haspopup="menu"' +
      ' aria-label="状态：' + esc(colName(t.boardColumn)) + '，点击修改"><i></i>' + esc(colName(t.boardColumn)) +
      '<svg width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6.5 8 10.5l4-4"/></svg></button>';
  }
  var cardQ = listSearchQ();
  return '<article class="mob-task-card" data-list-id="' + esc(t.id) + '" tabindex="0" role="row">' +
    '<div class="mtc-top">' +
      priTagHTML(t.priority || "P2") +
      colChip +
      (t.itemType && t.itemType !== "task" ? '<span class="mtc-chip ghost">' + esc(typeName(t.itemType)) + '</span>' : '') +
      '<span class="sp"></span>' +
      '<button class="mtc-ico" type="button" data-row-menu="' + esc(t.id) + '" aria-label="更多操作" title="更多操作">' + icon("more", 16) + '</button>' +
    '</div>' +
    '<h3 class="mtc-title">' + listHi(t.title, cardQ) + '</h3>' + taskHitLine(t, cardQ, "mtc-why") + taskPublicationHTML(t) +
    '<div class="mtc-meta">' +
      '<span class="mtc-path">' + assocLinkHTML("project", t.reqId, projectName, {plain:"未关联项目"}) + '</span>' +
      (t.dueDate ? '<span class="mtc-due" title="' + esc(dueDateTip(t)) + '">' + esc(dueDateMD(t)) + '</span>' : '<span class="mtc-due">未设截止</span>') +
      (f ? '<span class="mini-tag ' + (f.kind === "over" ? "over" : (f.kind === "today" ? "warn" : "")) + '">' + esc(f.text) + '</span>' : '') +
    '</div>' +
    '<div class="mtc-foot">' +
      '<span class="progress mini' + (p >= 100 ? " full" : "") + '"><span class="bar"><i style="width:' + p + '%"></i></span>' +
        '<span class="pv">' + p + '%</span></span>' +
      '<span class="mtc-owner" data-member-task="' + esc(t.id) + '" title="负责人：' + esc(t.owner || "—") + (taskMemberLabel(t) ? ' · ' + esc(taskMemberLabel(t)) : '') + '">' + avatarHTML(t.owner || "—") + '</span>' +
    '</div>' +
    '<div class="mtc-swipe">' +
      '<button class="mtc-act done" type="button" data-mob-done="' + esc(t.id) + '">完成</button>' +
      '<button class="mtc-act" type="button" data-mob-timer="' + esc(t.id) + '">计时</button>' +
    '</div>' +
  '</article>';
}
function renderMobileListItems(viewRows, groups){
  var partialCount = listHasMore || rt.listTotal > lastItems.length;
  var cards = function(rows){ return rows.map(mobileListCardHTML).join(""); };
  if(smart.group === "none" || !groups || !groups.length){
    listBody.innerHTML = cards(viewRows);
    return;
  }
  listBody.innerHTML = groups.map(function(g){
    var collapsed = !!smart.collapsed["$" + g.key];
    var inner = "";
    if(!collapsed){
      if(g.subgroups.length){
        inner = g.subgroups.map(function(s){
          var sc = !!smart.collapsed["$sub:" + g.key + "/" + s.key];
          return '<div class="mob-list-subgroup">' +
            '<button class="mob-subgroup-head" type="button" data-list-subgroup-toggle="' + esc(g.key + "/" + s.key) + '" aria-expanded="' + (!sc) + '">' +
            '<h4>' + esc(s.label) + '</h4><span class="mob-group-n"' + (partialCount ? ' title="仅统计已载入的工作项，可下拉加载更多"' : '') + '>' + s.rows.length + '</span>' +
            '<span class="mob-group-caret' + (sc ? "" : " open") + '">' + icon("chevronRight", 12) + '</span></button>' +
            (sc ? "" : '<div class="mob-card-list">' + cards(s.rows) + '</div>') + '</div>';
        }).join("");
      }else{
        inner = '<div class="mob-card-list">' + cards(g.rows) + '</div>';
      }
    }
    return '<div class="mob-list-group"><button class="mob-group-head" type="button" data-list-group-toggle="' + esc(g.key) + '" aria-expanded="' + (!collapsed) + '">' +
      '<h3>' + esc(g.label) + '</h3><span class="mob-group-n"' + (partialCount ? ' title="仅统计已载入的工作项，可下拉加载更多"' : '') + '>' + g.rows.length + '</span>' +
      '<span class="mob-group-caret' + (collapsed ? "" : " open") + '">' + icon("chevronRight", 12) + '</span></button>' +
      inner + '</div>';
  }).join("");
}
function renderListItems(items){
  lastItems = items || [];
  rt.listCache = {};
  /* 未载入全量时，分组计数只代表已加载部分，标题里要写明口径 */
  var partialCount = listHasMore || rt.listTotal > lastItems.length;
  renderListHead();
  var groups = currentViewGroups();
  var viewRows = currentViewRows();
  if(!viewRows.length){
    rt.listSelected = {};
    var hasConditions = filterOn() || smart.preset !== "all" || smart.hideDone;
    listBody.innerHTML = '<div style="padding:8px">' + (hasConditions
      ? UI.emptyState({ icon:"filterOff", title:"没有符合当前视图条件的工作项", text:"切换视图，或调整、清空筛选条件后重试。", actionLabel:"查看全部工作项", compact:true })
      : (canCreateNow()
        ? UI.emptyState({ icon:"inbox", title:"这里还没有工作项", textHtml:"新建一个工作项；或用快捷键 <b>N</b>（会自动切到看板并聚焦列内录入框）。", actionLabel:"新建工作项", compact:true })
        : UI.emptyState({ icon:"inbox", title:"这里还没有工作项", text:"当前空间还没有工作项。你是查看者或没有可写项目，只能浏览。", compact:true }))) + '</div>';
    bindRetry(listBody, function(){ if(hasConditions) activatePreset("all"); else if(canCreateNow()) openTaskDrawer("backlog"); });
    syncListSelectionUI();
    appendListMore();
    return;
  }
  var keepSelected = {}, visibleColumns = listPrefs.columns("task-list");
  var hasTypeCol = visibleColumns.indexOf("type") !== -1;
  viewRows.forEach(function(t){ rt.listCache[t.id] = t; });
  if(isMobile()){
    renderMobileListItems(viewRows, groups);
    syncTaskMemberTooltips(listBody, viewRows);
    rt.listSelected = {};
    syncListSelectionUI();
    appendListMore();
    return;
  }
  /* 行尾悬停动作：完成 / 计时 / 更多；与「更新」列共用一格，时间在悬停时让位 */
  function hoverActs(t, editable){
    return '<span class="ha-acts">' +
      (!isDoneTask(t) && editable
        ? '<button class="icon-btn sm" type="button" data-mob-done="' + esc(t.id) + '" aria-label="标记完成" title="标记完成">' + icon("check", 15) + '</button>'
        : '') +
      '<button class="icon-btn sm" type="button" data-mob-timer="' + esc(t.id) + '" aria-label="开始或停止计时" title="开始 / 停止计时">' + icon("timer", 15) + '</button>' +
      (editable && !t.demandId
        ? '<button class="icon-btn sm" type="button" data-row-attr="' + esc(t.id) + '" aria-label="关联归因建议" title="关联归因（AI 建议，需确认）">' + icon("ai", 15) + '</button>'
        : '') +
      '<button class="icon-btn sm" type="button" data-row-menu="' + esc(t.id) + '" aria-label="更多操作" title="更多操作">' + icon("more", 15) + '</button>' +
    '</span>';
  }
  function cellHTML(t, key, editable){
    if(key === "updatedAt"){
      /* 行尾读相对时间（与原型一致），悬停可看精确时间 */
      var rel = t.updatedAt ? spanText(t.updatedAt, new Date()) : "";
      var text = rel ? (rel === "刚刚" ? rel : rel + "前") : "—";
      return '<span class="cell ha-cell">' +
        '<span class="ha-time" title="' + esc(t.updatedAt ? fmtTs(t.updatedAt) : "无更新时间") + '">' + esc(text) + '</span>' + hoverActs(t, editable) + '</span>';
    }
    return taskCell(t, key, hasTypeCol, editable);
  }
  function rowHTML(t){
    var editable = canEditTask(t);
    /* 只保留可编辑任务的选中态：权限被收回后不能继续参与批量写操作 */
    if(rt.listSelected[t.id] && editable) keepSelected[t.id] = true;
    return '<div class="list-row" data-list-id="' + esc(t.id) + '" tabindex="0" role="row">' +
      '<span><input type="checkbox" class="cbx" data-row-check="' + esc(t.id) + '"' +
        (editable ? '' : ' disabled title="只读项目不可批量操作"') +
        ' aria-label="选择工作项：' + esc(t.title) + '"' + (keepSelected[t.id] ? ' checked' : '') + ' /></span>' +
      visibleColumns.map(function(key){ return cellHTML(t, key, editable); }).join("") +
      (visibleColumns.indexOf("updatedAt") === -1
        ? '<span class="cell-act">' + hoverActs(t, editable) + '</span>' : '') + '</div>';
  }
  if(smart.group === "none"){
    listBody.innerHTML = viewRows.map(rowHTML).join("");
  }else{
    listBody.innerHTML = groups.map(function(g){
      var collapsed = !!smart.collapsed["$" + g.key];
      var head = '<div class="list-group-row"><button type="button" data-list-group-toggle="' + esc(g.key) + '" aria-expanded="' + (!collapsed) + '">' +
        '<span class="list-group-caret' + (collapsed ? '' : ' open') + '">' + icon("chevronRight", 12) + '</span><span class="list-group-name">' + esc(g.label) + '</span>' +
        '<span class="list-group-count">' + (partialCount ? "已载入 " : "") + g.rows.length + ' 项</span></button></div>';
      if(collapsed) return head;
      if(!g.subgroups.length) return head + g.rows.map(rowHTML).join("");
      return head + g.subgroups.map(function(s){
        var sc = !!smart.collapsed["$sub:" + g.key + "/" + s.key];
        var subHead = '<div class="list-subgroup-row"><button type="button" data-list-subgroup-toggle="' + esc(g.key + "/" + s.key) + '" aria-expanded="' + (!sc) + '">' +
          '<span class="list-subgroup-caret' + (sc ? '' : ' open') + '">' + icon("chevronRight", 12) + '</span><span class="list-subgroup-name">' + esc(s.label) + '</span>' +
          '<span class="list-subgroup-count">' + (partialCount ? "已载入 " : "") + s.rows.length + ' 项</span></button></div>';
        return subHead + (sc ? "" : s.rows.map(rowHTML).join(""));
      }).join("");
    }).join("");
  }
  syncTaskMemberTooltips(listBody, viewRows);
  Array.prototype.forEach.call(listBody.querySelectorAll(".list-row"), applyGrid);
  /* 只保留当前展开行的选中态，避免隐藏任务被批量删除 */
  rt.listSelected = keepSelected;
  syncListSelectionUI();
  appendListMore();
}
function appendListMore(){
  if(!listHasMore) return;
  var more = document.createElement("div");
  more.style.cssText = "padding:14px;text-align:center;";
  more.innerHTML = '<button class="btn" type="button" data-list-more' + (listLoadingMore ? " disabled" : "") + '>' +
    (listLoadingMore ? "加载中…" : "加载更多（已 " + lastItems.length + " / 共 " + rt.listTotal + " 项）") + '</button>';
  listBody.appendChild(more);
}
if($("btnListColumns")) $("btnListColumns").addEventListener("click", function(){
  listPrefs.openColumnSettings("task-list", function(){ renderListItems(lastItems); });
});
function syncListSelectionUI(){
  /* 以选区集合为准：未载入/折叠分组的已选项不在 DOM 里，按 DOM 统计会漏 */
  var ids = bulkIds();
  var n = ids.length;
  var selectable = filterPresetRows(lastItems).filter(canEditTask);
  /* 还有未载入页时要允许「全选筛选结果」，否则全量入口永远不出现 */
  var canSelectMore = n < selectable.length || rt.listTotal > lastItems.length;
  /* 原「移入回收站」按钮在顶部工具栏、其它批量操作在列表上方，两条并存既重复、
     又让批量入口看起来"只有一个删除"。现在统一收进列表上方那一条（元素保留，仅常驻隐藏）。 */
  btnListBulk.hidden = true;
  if(listBulkBar){
    listBulkBar.hidden = n === 0;
    if(n > 0){
      /* 人工发布标记要逐条校验项目权限：混合权限的选区不提供入口，避免整批被后端拒绝 */
      var pubOK = canBulkPublish(ids);
      /* 版本属于项目：选中项缺少归属项目时不提供批量改版本；跨项目只给共同覆盖的版本 */
      var verOK = !!bulkVersionContext(ids);
      listBulkBar.innerHTML = '<div class="bulk-bar">' +
        '<span class="bk-n">已选 ' + n + ' 项' +
          (canSelectMore ? ' <button class="bk-all" type="button" data-bulk="all" title="把当前筛选结果全部选中（含未载入与折叠分组）">全选筛选结果</button>' : '') +
        '</span>' +
        '<button class="btn sm soft" type="button" data-bulk="ai" title="用一句话统一调整负责人、优先级、截止日或关联需求（先预览，确认后写入）">✦ 用一句话调整</button>' +
        '<button class="btn sm soft" type="button" data-bulk="doc" data-ai-cap="reqdoc.compose" title="把勾选的工作项按模块整理成文档草稿（先预览，确认后保存）">✦ 整理成文档</button>' +
        '<button class="btn sm" type="button" data-bulk="pri">改优先级</button>' +
        '<button class="btn sm" type="button" data-bulk="owner">改负责人</button>' +
        '<button class="btn sm" type="button" data-bulk="due">改截止</button>' +
        (verOK ? '<button class="btn sm" type="button" data-bulk="version">改版本</button>' : '') +
        '<button class="btn sm" type="button" data-bulk="col">改所在列</button>' +
        '<button class="btn sm" type="button" data-bulk="tag">加标签</button>' +
        (pubOK
          ? '<button class="btn sm" type="button" data-bulk="pub">标记已发布</button>' +
            '<button class="btn sm" type="button" data-bulk="pub-revoke">撤销发布标记</button>'
          : "") +
        '<span class="spacer"></span>' +
        '<button class="btn sm danger" type="button" data-bulk="del">' + icon("trash", 13) + ' 移入回收站</button>' +
        '<button class="btn sm ghost" type="button" data-bulk="clear">取消选择</button>' +
      '</div>';
      /* AI 按钮跟注册表对齐：不可用时置灰，点击由全局拦截给原因 */
      aiApplyCapabilities(listBulkBar);
    }else{
      listBulkBar.innerHTML = "";
    }
  }
  var all = listBody.querySelectorAll("[data-row-check]");
  var checkedLoaded = 0, checkable = 0;
  Array.prototype.forEach.call(all, function(cb){
    if(cb.disabled) return;
    checkable++;
    if(cb.checked) checkedLoaded++;
  });
  var selectAll = listHead.querySelector("[data-list-select-all]");
  if(selectAll){
    /* 查看者/只读视图没有可批量行：全选框不可点，避免"点了没反应" */
    selectAll.disabled = checkable === 0;
    selectAll.title = selectAll.disabled ? "当前视图没有可批量操作的工作项" : "";
    selectAll.checked = checkable > 0 && checkedLoaded === checkable;
    selectAll.indeterminate = checkedLoaded > 0 && checkedLoaded < checkable;
  }
}
/* 全选当前筛选结果：按需拉全量并展开分组，保证未载入/折叠分组也纳入选区 */
function selectAllFiltered(){
  if(listSelectAllBusy) return;
  listSelectAllBusy = true;
  var needFetch = rt.listTotal > lastItems.length;
  (needFetch ? fetchAllTaskRows() : Promise.resolve(lastItems)).then(function(rows){
    if(needFetch){
      lastItems = rows;
      listHasMore = false;
    }
    smart.collapsed = {};
    rt.listSelected = {};
    var viewRows = filterPresetRows(lastItems);
    var editable = 0;
    viewRows.forEach(function(t){
      rt.listCache[t.id] = t;
      if(canEditTask(t)){
        rt.listSelected[t.id] = true;
        editable++;
      }
    });
    renderListItems(lastItems);
    updateListMeta();
    if(!editable){ toast("当前筛选结果没有可批量操作的工作项", "warn"); return; }
    var skipped = viewRows.length - editable;
    toast("已选择 " + editable + " 项" + (skipped ? "（" + skipped + " 项只读已跳过）" : ""), "fs");
  }).catch(function(ex){
    toast("全选失败：" + (ex.message || "网络异常"), "bad");
  }).then(function(){
    listSelectAllBusy = false;
  });
}
function bulkIds(){
  return Object.keys(rt.listSelected).filter(function(k){ return rt.listSelected[k]; });
}
/* 人工发布标记单次上限与后端一致；选区里有任一项当前身份无权标记就不提供批量入口 */
var MAX_PUBLICATION_BATCH = 100;
function canBulkPublish(ids){
  if(!ids || !ids.length || ids.length > MAX_PUBLICATION_BATCH) return false;
  for(var i = 0; i < ids.length; i++){
    var t = rt.listCache[ids[i]];
    if(!t || t.deletedAt || !t.canJudgePublication) return false;
  }
  return true;
}
function refreshAfterBulkWrite(){
  rt.listSelected = {};
  /* 同步清掉 DOM 勾选：重载返回前若还显示「已选」而选区已空，用户下一次点行会变成取消而不是选择 */
  if(listBody) Array.prototype.forEach.call(listBody.querySelectorAll("[data-row-check]"), function(cb){ cb.checked = false; });
  syncListSelectionUI();
  /* 批量操作常发生在列表中段：原位刷新，别把用户打回顶部 */
  refreshListIfOpen() || loadList();
  loadBoard({silent:true});
  loadReqs();
}
function openBulkPublicationDialog(){
  var ids = bulkIds();
  if(!ids.length) return;
  if(ids.length > MAX_PUBLICATION_BATCH){ toast("单次最多标记 " + MAX_PUBLICATION_BATCH + " 项，请减少选择", "warn"); return; }
  if(!canBulkPublish(ids)){ toast("所选中存在你无权标记发布的工作项，请分开操作", "warn"); return; }
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.innerHTML = '<div class="sheet xs"><div class="sheet-body"><div class="panel"><div class="panel-head"><h3>'
    + '标记 ' + ids.length + ' 项为已发布（人工）</h3>'
    + '<button class="icon-btn sm" type="button" data-bulkpub-x aria-label="关闭">' + icon("close", 14) + '</button></div>'
    + '<div class="stack"><p class="foot-note">只影响工作项徽标与「发布态」筛选，不写入版本发布记录，也不参与需求交付派生与统计；每项单独留痕。</p>'
    + '<label class="field"><span>生效日期</span><input class="input" type="date" id="bulkPubDate" value="' + esc(rt.TODAY_ISO) + '" max="' + esc(rt.TODAY_ISO) + '"></label>'
    + '<label class="field"><span>补录原因（必填）</span><textarea class="input" id="bulkPubNote" rows="4" maxlength="500" placeholder="例如：从旧系统迁移，原系统发布记录未同步"></textarea></label>'
    + '<div class="row row-gap"><button class="btn primary" type="button" data-bulkpub-ok>保存标记</button>'
    + '<button class="btn" type="button" data-bulkpub-x>取消</button></div>'
    + '</div></div></div></div>';
  document.body.appendChild(layer);
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-bulkpub-x]")){ UI.closeModal(layer); return; }
    var ok = e.target.closest("[data-bulkpub-ok]");
    if(!ok) return;
    var note = layer.querySelector("#bulkPubNote").value.trim();
    var effectiveOn = layer.querySelector("#bulkPubDate").value;
    if(!effectiveOn){ toast("请选择标记生效日期", "warn"); layer.querySelector("#bulkPubDate").focus(); return; }
    if(!note){ toast("请填写人工标记原因", "warn"); layer.querySelector("#bulkPubNote").focus(); return; }
    ok.disabled = true;
    UI.syncBusy(true);
    API.post("/api/tasks/publication-judgement/batch", {
      taskIds: ids, effectiveOn: effectiveOn, note: note
    }).then(function(res){
      UI.syncBusy(false);
      UI.closeModal(layer);
      toast("已标记 " + ((res && res.marked) || ids.length) + " 项为发布过（仅影响展示与筛选）", "fs");
      refreshAfterBulkWrite();
    }).catch(function(ex){
      UI.syncBusy(false);
      ok.disabled = false;
      toast(ex.message || "批量标记失败", "bad");
    });
  });
  UI.openModal(layer, "select");
}
function revokeBulkPublication(){
  var ids = bulkIds();
  if(!ids.length) return;
  if(ids.length > MAX_PUBLICATION_BATCH){ toast("单次最多撤销 " + MAX_PUBLICATION_BATCH + " 项，请减少选择", "warn"); return; }
  if(!canBulkPublish(ids)){ toast("所选中存在你无权标记发布的工作项，请分开操作", "warn"); return; }
  UI.showPrompt({ title:"撤销 " + ids.length + " 项的发布标记", desc:"撤销后回落为未发布；正式发布记录不受影响，历史记录保留。没有生效标记的条目会自动跳过。",
    label:"撤销原因（必填）", required:true, maxLength:500, okText:"撤销标记" }).then(function(note){
    if(note === null) return;
    if(!note.trim()){ toast("请填写撤销原因", "warn"); return; }
    UI.syncBusy(true);
    API.post("/api/tasks/publication-judgement/batch/revoke", { taskIds: ids, note: note.trim() })
      .then(function(res){
        UI.syncBusy(false);
        toast("已撤销 " + ((res && res.revoked) || ids.length) + " 项发布标记", "fs");
        refreshAfterBulkWrite();
      }).catch(function(ex){
        UI.syncBusy(false);
        toast(ex.message || "批量撤销失败", "bad");
      });
  });
}
function bulkApply(patchFor, label){
  var ids = bulkIds();
  if(!ids.length) return;
  var okN = 0, failures = [];
  UI.syncBusy(true);
  Promise.all(ids.map(function(id){
    var t = rt.listCache[id];
    if(!t) return Promise.resolve();
    var patch = patchFor(t);
    if(!patch || !Object.keys(patch).length) return Promise.resolve();
    return API.put("/api/tasks/" + encodeURIComponent(id), taskPayloadWith(t, patch))
      .then(function(){ okN++; })
      .catch(function(ex){
        failures.push({ title: t.title || id, message: (ex && ex.message) || "保存失败" });
      });
  })).then(function(){
    UI.syncBusy(false);
    if(failures.length){
      /* 逐项给出失败原因：全量 PUT 带 oldUpdatedAt 后，冲突是正常结果，不能只报一个数字 */
      toast("批量" + label + "：" + okN + " 项成功，" + failures.length + " 项未更新", "warn");
      UI.showConfirm({
        title: "批量" + label + "未全部完成",
        msg: "已成功 " + okN + " 项。以下条目未更新：<br>" +
          failures.slice(0, 8).map(function(f){
            return "「" + esc(f.title) + "」" + esc(f.message);
          }).join("<br>") +
          (failures.length > 8 ? "<br>…另有 " + (failures.length - 8) + " 项" : ""),
        okText: "知道了",
        cancelText: "关闭",
        danger: false
      });
    }else{
      toast("批量" + label + "完成：" + okN + " 项成功", "fs");
    }
    refreshListIfOpen() || loadList();
    loadBoard({silent:true});
    loadReqs();
  });
}
function bulkMoveTo(column){
  var ids = bulkIds();
  if(!ids.length) return;
  if(column === "done" && ids.some(function(id){
    var t = rt.listCache[id];
    return t && isDefectClose(t, "done") && !canCloseBug(t);
  })){
    toast("缺陷只能由测试人员或管理员关闭", "warn");
    return;
  }
  var wsId = rt.currentWs && rt.currentWs.id;
  var items = ids.map(function(id){
    var t = rt.listCache[id];
    return { from: t && t.boardColumn, title: t && t.title };
  });
  guard(wsId, items, column).then(function(pass){
    if(!pass) return;
    var body = { ids: ids, column: column, autoTimer: false, autoResume: false };
    if(pass.reason) body.reason = pass.reason;
    if(pass.force) body.force = true;
    var retried = false;
    function fail(ex){
      /* 每次请求失败先归还占用：重试的 send() 会重新占用，不能留两次计数 */
      UI.syncBusy(false);
      if(retried){
        toast("批量移动失败：" + (ex.message || "网络异常"), "bad");
        return;
      }
      retried = true;
      serverDecision(wsId, items, column, ex).then(function(retry){
        if(!retry){
          if(ex.code !== 422 && ex.code !== 412) toast("批量移动失败：" + (ex.message || "网络异常"), "bad");
          return;
        }
        body.reason = retry.reason;
        body.force = retry.force;
        send();
      }).catch(function(decisionError){
        toast("批量移动失败：" + (decisionError.message || "网络异常"), "bad");
      });
    }
    function send(){
      UI.syncBusy(true);
      API.post("/api/tasks/bulk-move", body).then(function(res){
        UI.syncBusy(false);
        toast("已批量移动到「" + colName(column) + "」：" + ((res && res.moved) || ids.length) + " 项", "fs");
        refreshListIfOpen() || loadList();
        loadBoard({silent:true});
        loadReqs();
      }).catch(fail);
    }
    send();
  });
}
function bulkOwnerCandidates(ids, wsId){
  var projectIds = [], tasks = ids.map(function(id){ return rt.listCache[id]; }).filter(Boolean);
  tasks.forEach(function(t){ if(t.reqId && projectIds.indexOf(t.reqId) === -1) projectIds.push(t.reqId); });
  var base = ownerOptions("");
  return Promise.all(projectIds.map(function(pid){ return loadProjectMembers(wsId, pid, true); })).then(function(rosters){
    return base.filter(function(o){ return rosters.every(function(data){ return (data && data.members || []).some(function(m){ return m.userId === o.id; }); }); }).map(function(o){
      var roles = [], company = o.company;
      rosters.forEach(function(data){
        var m = (data.members || []).filter(function(x){ return x.userId === o.id; })[0];
        if(m){ company = m.companyName || company; memberRoleTitles(m).forEach(function(r){ if(roles.indexOf(r) === -1) roles.push(r); }); }
      });
      return {id:o.id, name:o.name, company:company, role:roles.length ? roles.join(" / ") : o.role};
    });
  });
}
/* ---------- 计划版本：列表内就地调整（单项 / 批量共用） ---------- */
var ROW_VERSION_INFO = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M8 7.2v4M8 4.9v.2"/></svg>';
function versionReadOnlyForRow(v){
  return !!(v && (v.contentLocked === true || v.status === "released" || v.status === "closed" || v.status === "canceled"));
}
function versionLockTip(v){
  if(!v) return "";
  if(v.status === "closed") return "已关闭版本，现有成员不能调整";
  if(v.status === "canceled") return "已取消版本，现有成员不能调整";
  if(v.contentLocked === true || v.status === "released") return "已有正式发布，版本内容已冻结";
  return "";
}
function versionMenuMeta(v){
  var bits = [];
  var from = v.startDate ? String(v.startDate).substring(5, 10) : "";
  var to = v.targetDate ? String(v.targetDate).substring(5, 10) : "";
  if(from || to) bits.push("计划 " + (from || "未定") + " → " + (to || "未定"));
  var total = Number(v.taskCount) || 0;
  if(total) bits.push("工作项 " + (Number(v.doneCount) || 0) + "/" + total);
  return bits.join(" · ");
}
function openVersionTab(id){
  if(!id) return;
  /* 不传项目：覆盖本项目的集级版本宿主在别处，交给版本页反查 */
  var base = String(window.location.href).split("#")[0];
  window.open(base + "#/version?id=" + encodeURIComponent(id), "_blank", "noopener");
}
/* 列表行没有需求目标版本字段：保存版本时才按需拉取，用于判断是否偏离需求目标。 */
function demandTargetsOf(ids){
  var seen = {}, uniq = [];
  (ids || []).forEach(function(id){ if(id && !seen[id]){ seen[id] = 1; uniq.push(id); } });
  return Promise.all(uniq.map(function(id){
    return API.get("/api/demands/" + encodeURIComponent(id)).catch(function(){ return null; });
  })).then(function(list){
    var targets = [];
    list.forEach(function(d){
      if(!d || d.status !== "plan") return;
      var t = d.targetVersionId || d.versionId;
      if(t && targets.indexOf(t) === -1) targets.push(t);
    });
    return targets;
  });
}
/* 多选版本菜单：只有移除已有版本或偏离需求目标才要理由；纯新增直接保存。 */
function openTaskVersionMenu(anchor, opts){
  var el = document.createElement("div");
  el.className = "menu ver-edit-menu";
  var versions = [], chosen = (opts.initialIds || []).slice(), origin = chosen.slice(), retained = opts.retained || [];
  var taskIds = opts.taskIds || [];
  var recMap = {};
  var reqIds = opts.reqIds && opts.reqIds.length ? opts.reqIds : [opts.reqId];
  var cross = reqIds.length > 1;
  var sharedSet = "";
  (function(){
    var first = reqSetId(reqIds[0]);
    if(!first) return;
    for(var i = 1; i < reqIds.length; i++) if(reqSetId(reqIds[i]) !== first) return;
    sharedSet = first;
  })();
  function projectOf(id){
    var list = rt.reqList || [];
    for(var i = 0; i < list.length; i++) if(list[i].id === id) return list[i];
    return null;
  }
  function isContainer(p){ return !!(p && p.containerKind); }
  var setProjects = sharedSet ? (rt.reqList || []).filter(function(p){ return p.setId === sharedSet && !p.archivedAt; }) : [];
  var setDeliverables = setProjects.filter(function(p){ return !isContainer(p); });
  var writableDeliverables = setDeliverables.filter(function(p){ return canEditReq(p.id); });
  var setBlocked = "";
  if(!sharedSet) setBlocked = "所选工作项分属不同项目集或未归入项目集，版本只能覆盖同一项目集内的项目。";
  else if(!reqIds.every(function(id){ return canEditReq(id); })) setBlocked = "你对所选工作项所在的部分项目没有编辑权限，不能新建覆盖这些项目的版本。";
  else if(reqIds.some(function(id){ return !writableDeliverables.some(function(p){ return p.id === id; }); })) setBlocked = "所选工作项所在项目不是可交付项目，不能纳入项目集版本的覆盖范围。";
  else if(!writableDeliverables.length) setBlocked = "项目集内没有可写项目。";
  var canSet = !!sharedSet && !setBlocked;
  var canSingle = !cross && canEditReq(opts.reqId);
  var canNew = canSingle || canSet;
  var form = null;
  var nameCache = {}, nameWait = {};
  var unitIdx = null, unitWait = null;
  function rememberNames(hostId, list){
    var all = [], own = [];
    (list || []).forEach(function(v){
      if(!v || !v.name) return;
      var nm = String(v.name);
      if(all.indexOf(nm) === -1) all.push(nm);
      if((!v.reqId || v.reqId === hostId) && own.indexOf(nm) === -1) own.push(nm);
    });
    nameCache[hostId] = { all: all, own: own };
  }
  function ensureNames(hostId){
    if(nameCache[hostId]) return Promise.resolve(nameCache[hostId]);
    if(!nameWait[hostId]){
      nameWait[hostId] = API.getAllPages("/api/versions", { reqId: hostId, includeCovering: 1 }).then(function(list){
        rememberNames(hostId, list || []);
        return nameCache[hostId];
      }).catch(function(){
        nameCache[hostId] = { all: [], own: [] };
        return nameCache[hostId];
      }).then(function(cache){
        delete nameWait[hostId];
        if(form){
          var curHost = form.mode === "set" ? form.hostId : opts.reqId;
          if(curHost === hostId) applySuggestion();
        }
        return cache;
      });
    }
    return nameWait[hostId];
  }
  function setProjectOrder(id){
    for(var i = 0; i < setProjects.length; i++) if(setProjects[i].id === id) return i;
    return 999;
  }
  /* 版本归属推导与项目集版本页一致：可写容器优先 → 同仓库版本线主项目 → 仓库绑定项目 → 首个可交付项目 */
  function hostCandidates(){
    var writable = setProjects.filter(function(p){ return canEditReq(p.id); });
    var byId = {}, out = [];
    writable.forEach(function(p){ byId[p.id] = p; });
    function add(id){
      var p = byId[id];
      if(!p) return;
      for(var i = 0; i < out.length; i++) if(out[i].id === p.id) return;
      out.push(p);
    }
    writable.filter(isContainer).sort(function(a, b){ return setProjectOrder(a.id) - setProjectOrder(b.id); })
      .forEach(function(p){ add(p.id); });
    var inSet = {};
    setProjects.forEach(function(p){ inSet[p.id] = 1; });
    var ids = [];
    ((unitIdx && unitIdx.units) || []).forEach(function(u){
      if((u.memberReqIds || []).some(function(id){ return inSet[id]; })) ids.push(u.mainReqId);
    });
    Object.keys((unitIdx && unitIdx.reposByReq) || {}).forEach(function(id){ ids.push(id); });
    ids.sort(function(a, b){ return setProjectOrder(a) - setProjectOrder(b); });
    ids.forEach(add);
    return out;
  }
  function defaultHostId(){
    var cands = hostCandidates();
    if(cands.length) return cands[0].id;
    if(writableDeliverables.length) return writableDeliverables[0].id;
    var writable = setProjects.filter(function(p){ return canEditReq(p.id); });
    return (writable[0] && writable[0].id) || reqIds[0] || opts.reqId;
  }
  function ensureUnits(){
    if(unitIdx || unitWait) return;
    unitWait = loadRepos().then(function(list){
      unitIdx = buildUnitIndex(rt.reqList || [], list || []);
    }).catch(function(){
      unitIdx = buildUnitIndex(rt.reqList || [], []);
    }).then(function(){
      unitWait = null;
      if(form && form.mode === "set" && !form.hostPicked){
        var next = defaultHostId();
        if(next !== form.hostId){
          readDraft();
          form.hostId = next;
          var owner = projectOf(next);
          if(owner && !isContainer(owner)) form.cov[owner.id] = true;
          renderForm();
        }
      }
    });
  }
  function initCoverage(){
    writableDeliverables.forEach(function(p){ form.cov[p.id] = true; });
    var owner = projectOf(form.hostId);
    if(owner && !isContainer(owner)) form.cov[owner.id] = true;
  }
  function coverageIds(){
    if(!form) return [];
    var owner = projectOf(form.hostId);
    var ownerDeliverable = owner && !isContainer(owner) ? owner.id : "";
    var out = [];
    writableDeliverables.forEach(function(p){
      if(form.cov[p.id] || reqIds.indexOf(p.id) !== -1 || p.id === ownerDeliverable) out.push(p.id);
    });
    return out;
  }
  function readDraft(){
    if(!form) return;
    var nameEl = el.querySelector("#verNewName"), targetEl = el.querySelector("#verNewTarget");
    if(nameEl) form.names = nameEl.value;
    if(targetEl) form.target = targetEl.value;
  }
  function applySuggestion(){
    if(!form || form.nameDirty) return;
    var hostId = form.mode === "set" ? form.hostId : opts.reqId;
    var cache = nameCache[hostId];
    if(!cache){ ensureNames(hostId); return; }
    var next = suggestVersionName(cache.all, form.target);
    if(!next) return;
    form.names = next;
    var nameEl = el.querySelector("#verNewName");
    if(nameEl) nameEl.value = next;
  }
  function showNewError(msg, focusName){
    if(form) form.err = msg;
    var errEl = el.querySelector("[data-ver-new-err]");
    if(errEl){ errEl.hidden = false; errEl.textContent = msg; }
    if(focusName){
      var nameEl = el.querySelector("#verNewName");
      if(nameEl){ try{ nameEl.focus(); }catch(ex){ /* 忽略 */ } }
    }
  }
  function clearNewError(){
    if(!form) return;
    form.err = "";
    var errEl = el.querySelector("[data-ver-new-err]");
    if(errEl){ errEl.hidden = true; errEl.textContent = ""; }
  }
  function coverageHTML(owner){
    var ownerIsContainer = !owner || isContainer(owner);
    var rows = setDeliverables.map(function(p){
      if(!canEditReq(p.id)){
        return '<label class="ver-new-cov-row is-readonly" title="你对该项目没有编辑权限，不能纳入覆盖范围">'
          + '<input type="checkbox" disabled />'
          + '<span class="ver-new-cov-name">' + esc(p.name) + '</span>'
          + '<span class="tag ghost">只读</span></label>';
      }
      var isSel = reqIds.indexOf(p.id) !== -1;
      var isMain = !ownerIsContainer && owner && p.id === owner.id;
      var locked = isSel || isMain;
      var checked = locked || !!form.cov[p.id];
      return '<label class="ver-new-cov-row' + (locked ? " is-locked" : "") + '" title="' + esc(p.name) + '">'
        + '<input type="checkbox" data-ver-new-cov="' + esc(p.id) + '"' + (checked ? " checked" : "") + (locked ? " disabled" : "") + ' />'
        + '<span class="ver-new-cov-name">' + esc(p.name) + '</span>'
        + (isMain ? '<span class="tag ghost">主项目</span>' : '')
        + (isSel ? '<span class="tag ghost">所选项目</span>' : '')
        + '</label>';
    }).join("");
    var optional = writableDeliverables.some(function(p){
      return reqIds.indexOf(p.id) === -1 && (ownerIsContainer || !owner || p.id !== owner.id);
    });
    return '<div class="menu-field ver-new-cov-field">'
      + '<div class="ver-new-cov-head">'
        + '<label class="menu-label" style="margin:0">覆盖项目 <span class="ver-new-count" data-ver-new-count>' + coverageIds().length + '</span></label>'
        + '<span class="ver-new-cov-acts">'
          + '<button class="link-btn" type="button" data-ver-new-all>全选</button>'
          + (optional ? '<button class="link-btn" type="button" data-ver-new-none>仅保留必选</button>' : '')
        + '</span>'
      + '</div>'
      + '<div class="ver-new-cov">' + (rows || '<div class="ver-new-cov-empty">项目集内没有可交付项目</div>') + '</div>'
      + '<p class="ver-new-hint">' + (ownerIsContainer ? "公共容器只承接版本，不作为交付项目；" : "主项目与所选工作项目自动包含；") + '其余默认全选，可取消不参与本次发布的项目。</p>'
      + '</div>';
  }
  function renderForm(){
    if(!form) return;
    var mode = form.mode;
    var showRange = !cross && canSingle && canSet;
    var html = '<div class="menu-title">新建版本</div>'
      + '<div class="ver-new-note">创建后自动勾选并回到版本列表，还需点底部「保存」应用到'
      + (opts.itemCount > 1 ? "所选 " + opts.itemCount + " 项工作项" : "工作项") + '。</div>';
    if(showRange){
      html += '<div class="menu-field ver-new-range">'
        + '<label class="menu-label">版本范围</label>'
        + '<div class="seg mini" role="group" aria-label="版本范围">'
          + '<button type="button" data-ver-new-mode="single" aria-pressed="' + (mode === "single" ? "true" : "false") + '">仅本项目</button>'
          + '<button type="button" data-ver-new-mode="set" aria-pressed="' + (mode === "set" ? "true" : "false") + '">项目集版本</button>'
        + '</div>'
        + '<p class="ver-new-hint">项目集版本：创建 1 条版本，可同时覆盖「' + esc(setNameById(sharedSet)) + '」内多个项目。</p>'
        + '</div>';
    } else if(cross){
      html += '<div class="ver-new-note">所选工作项跨 ' + reqIds.length + ' 个项目：将新建「' + esc(setNameById(sharedSet)) + '」项目集版本，至少覆盖所选工作项所在项目。</div>';
    }
    if(mode === "single"){
      html += '<p class="ver-new-owner-line">所属项目：<b>' + esc(reqNameById(opts.reqId)) + '</b></p>';
    } else {
      var owner = projectOf(form.hostId);
      var cands = hostCandidates();
      if(cands.length > 1){
        html += '<div class="menu-field"><label class="menu-label" for="verNewOwner">版本归属项目</label>'
          + '<select id="verNewOwner" class="mini-select ver-new-owner" data-ver-new-owner>'
          + cands.map(function(p){
            return '<option value="' + esc(p.id) + '"' + (p.id === form.hostId ? " selected" : "") + '>' + esc(p.name) + (isContainer(p) ? "（公共容器）" : "") + '</option>';
          }).join("")
          + '</select>'
          + '<p class="ver-new-hint">版本编号与发布记录记在归属项目名下，建好后不可更改。</p></div>';
      } else {
        html += '<p class="ver-new-owner-line">版本归属：<b>' + esc(owner ? owner.name : "—") + '</b>'
          + (owner ? ' <span class="tag ghost">' + (isContainer(owner) ? "公共容器" : "主项目") + '</span>' : '')
          + ' · 建好后不可更改</p>';
      }
      html += coverageHTML(owner);
    }
    html += '<div class="menu-field"><label class="menu-label" for="verNewName">版本名称（必填）</label>'
      + '<input class="input" id="verNewName" maxlength="40" placeholder="例如：1.4.0-r20261230" autocomplete="off" value="' + esc(form.names || "") + '" /></div>'
      + '<p class="menu-note">推荐按「版本号-r日期」命名，如 1.4.0-r20261230；r = Release，日期取目标日期。</p>'
      + '<div class="menu-field"><label class="menu-label" for="verNewTarget">目标日期（选填）</label>'
      + '<input class="input" id="verNewTarget" type="date" value="' + esc(form.target || "") + '" /></div>'
      + '<p class="menu-note plan-ver-err ver-new-err" data-ver-new-err' + (form.err ? '' : ' hidden') + '>' + esc(form.err || '') + '</p>'
      + '<div class="menu-foot">'
        + '<button class="btn sm" type="button" data-ver-new-back' + (form.busy ? " disabled" : "") + '>返回</button>'
        + '<button class="btn sm primary" type="button" data-ver-new-save' + (form.busy ? " disabled" : "") + '>' + (form.busy ? "创建中…" : "创建并选中") + '</button>'
      + '</div>';
    el.innerHTML = html;
    if(!form.nameDirty) applySuggestion();
  }
  function openNewForm(){
    if(!canNew) return;
    var mode = (cross || !canSingle) && canSet ? "set" : "single";
    form = {
      mode: mode,
      hostId: mode === "set" ? defaultHostId() : opts.reqId,
      hostPicked: false,
      cov: {},
      covInit: false,
      names: "",
      nameDirty: false,
      target: "",
      err: "",
      busy: false
    };
    if(mode === "set"){
      ensureUnits();
      initCoverage();
      form.covInit = true;
    }
    renderForm();
  }
  function submitNewForm(){
    if(!form || form.busy) return;
    readDraft();
    var name = String(form.names || "").trim();
    if(!name){ showNewError("请填写版本名称", true); return; }
    var mode = form.mode;
    var hostId = mode === "set" ? form.hostId : opts.reqId;
    if(mode === "set" && !hostId){ showNewError("版本归属项目缺失，请返回后重试"); return; }
    var coverage = mode === "set" ? coverageIds() : null;
    if(mode === "set" && !coverage.length){ showNewError("请至少保留 1 个覆盖项目"); return; }
    var cache = nameCache[hostId];
    if(cache && cache.own.indexOf(name) !== -1){ showNewError("版本「" + name + "」已存在，请换一个名称", true); return; }
    form.err = "";
    form.busy = true;
    var btn = el.querySelector("[data-ver-new-save]");
    if(btn){ btn.disabled = true; btn.textContent = "创建中…"; }
    var payload = {
      reqId: hostId,
      name: name,
      status: "planned",
      startDate: null,
      targetDate: form.target || null,
      description: null
    };
    if(mode === "set") payload.projectIds = coverage;
    API.post("/api/versions", payload).then(function(v){
      if(!document.body.contains(el)) return;
      if(form){ form.busy = false; form = null; }
      v = v || {};
      var created = Object.assign({}, v, {
        reqId: v.reqId || hostId,
        name: v.name || name,
        status: v.status || "planned",
        contentLocked: false
      });
      if(created.id){
        if(!versions.some(function(x){ return x.id === created.id; })) versions.unshift(created);
        if(chosen.indexOf(created.id) === -1) chosen.push(created.id);
      }
      if(nameCache[hostId]){
        if(nameCache[hostId].all.indexOf(created.name) === -1) nameCache[hostId].all.push(created.name);
        if(nameCache[hostId].own.indexOf(created.name) === -1) nameCache[hostId].own.push(created.name);
      }
      render();
      var count = Number(opts.itemCount) || 1;
      toast("已新建版本「" + created.name + "」并选中，点「保存」应用到" + (count > 1 ? "所选 " + count + " 项工作项" : "工作项"), "fs");
    }).catch(function(ex){
      if(!document.body.contains(el)) return;
      if(form) form.busy = false;
      var b = el.querySelector("[data-ver-new-save]");
      if(b){ b.disabled = false; b.textContent = "创建并选中"; }
      showNewError((ex && ex.message) || "新建版本失败");
    });
  }
  function retainedName(id){
    var hit = versions.filter(function(v){ return v.id === id; })[0];
    if(hit) return hit.name || "未命名版本";
    var r = retained.filter(function(x){ return x.id === id; })[0];
    return r ? r.name : "已删除版本";
  }
  function rowHTML(v){
    var on = chosen.indexOf(v.id) !== -1;
    var locked = versionReadOnlyForRow(v);
    var tip = versionLockTip(v);
    var meta = versionMenuMeta(v);
    var rec = recMap[v.id];
    return '<div class="ver-edit-row' + (locked ? " is-locked" : "") + (rec ? " is-rec" : "") + '">'
      + '<label class="ver-edit-pick" title="' + esc(tip || (on ? "取消关联该版本" : "关联该版本")) + '">'
        + '<input type="checkbox" class="cbx" data-ver-pick="' + esc(v.id) + '"' + (on ? " checked" : "") + (locked ? " disabled" : "") + ' />'
        + '<span class="ver-edit-main"><span class="ver-edit-top">'
          + (rec ? '<span class="ver-edit-rec-tag">推荐</span>' : "")
          + '<span class="ver-edit-name">' + esc(v.name || "未命名版本") + '</span>'
          + versionStatusTagHTML(v.status) + (locked ? '<span class="ver-edit-lock">锁定</span>' : "")
        + '</span>'
        + (rec ? '<span class="ver-edit-why"><span class="sp-why">' + esc(rec.reason || "") + '</span>'
          + (rec.lowConfidence ? '<span class="sp-weak">建议核对</span>' : "") + '</span>' : "")
        + (meta ? '<span class="ver-edit-meta">' + esc(meta) + '</span>' : "")
        + (v.description ? '<span class="ver-edit-desc" title="' + esc(v.description) + '">' + esc(v.description) + '</span>' : "")
        + '</span>'
      + '</label>'
      + '<button class="plan-ver-detail" type="button" data-ver-detail="' + esc(v.id) + '" title="在新标签页查看版本详情" aria-label="查看版本详情">' + ROW_VERSION_INFO + '<span>详情</span></button>'
    + '</div>';
  }
  function topNoteHTML(){
    var html = esc(opts.note || "");
    if(cross && canSet){
      html += " 可在底部「新建版本」创建覆盖所选项目的项目集版本。";
    } else if(cross && !canSet){
      html += " " + esc(setBlocked) + ' <button class="link-btn" type="button" data-ver-goto-sets>去项目集版本新建</button>';
    }
    return html;
  }
  function render(){
    if(form){ renderForm(); return; }
    var ids = origin.concat(chosen).filter(function(id, i, arr){ return arr.indexOf(id) === i; });
    var missing = ids.filter(function(id){ return !versions.some(function(v){ return v.id === id; }); });
    /* 推荐版本置顶，其余保持原顺序 */
    var ordered = versions.slice().sort(function(a, b){
      return (recMap[a.id] ? 0 : 1) - (recMap[b.id] ? 0 : 1);
    });
    var body = ordered.map(rowHTML).join("");
    body += missing.map(function(id){
      return '<div class="ver-edit-row is-locked">'
        + '<label class="ver-edit-pick" title="版本已删除或不可见，保留现有关系">'
          + '<input type="checkbox" class="cbx" checked disabled />'
          + '<span class="ver-edit-main"><span class="ver-edit-top"><span class="ver-edit-name">' + esc(retainedName(id)) + '</span><span class="ver-edit-lock">保留</span></span></span>'
        + '</label>'
      + '</div>';
    }).join("");
    var empty = opts.emptyText || (cross ? "没有同时覆盖所选项目的版本" : "该项目还没有可调整的版本");
    el.innerHTML = '<div class="menu-title">' + esc(opts.title) + '</div>'
      + '<p class="menu-note">' + topNoteHTML() + '</p>'
      + '<div class="ver-edit-list">' + (body || '<p class="foot-note" style="padding:8px 10px;margin:0">' + esc(empty) + '</p>') + '</div>'
      + '<div class="menu-foot">'
        + (canNew ? '<button class="btn sm" type="button" data-ver-new>＋ 新建版本</button>' : '')
        + '<button class="btn sm" type="button" data-ver-cancel>取消</button>'
        + '<button class="btn sm primary" type="button" data-ver-save>保存</button>'
      + '</div>';
  }
  /* 推荐版本：按所选工作项所属需求 / 截止日期 / 标题相似度，只排序+标注理由，不替用户勾选 */
  function loadRecs(){
    if(!taskIds.length) return;
    API.get("/api/versions/bulk-suggestions", { taskIds: taskIds.join(",") }).then(function(res){
      if(!document.body.contains(el)) return;
      var next = {};
      ((res && res.items) || []).forEach(function(it){ if(it && it.id) next[it.id] = it; });
      recMap = next;
      if(!form) render();
    }).catch(function(){ /* 推荐失败不影响改版本 */ });
  }
  function load(){
    el.innerHTML = '<div class="menu-title">' + esc(opts.title) + '</div>'
      + '<div class="menu-field"><p class="foot-note" style="margin:0">版本候选加载中…</p></div>';
    loadRecs();
    if(sharedSet) ensureUnits();
    if(reqIds.length > 1){
      /* 跨项目：只保留同时出现在每个项目版本清单里的版本，避免给工作项挂上不覆盖其项目的版本。
         每份清单都带覆盖本项目的集级版本，交集才是同时覆盖所有所选项目的版本。 */
      Promise.all(reqIds.map(function(rid){ return API.getAllPages("/api/versions", { reqId: rid, includeCovering: 1 }).catch(function(){ return []; }); }))
        .then(function(lists){
          if(!document.body.contains(el)) return;
          lists.forEach(function(list, idx){ rememberNames(reqIds[idx], list || []); });
          var maps = lists.map(function(list){ var m = {}; (list || []).forEach(function(v){ m[v.id] = v; }); return m; });
          versions = (lists[0] || []).filter(function(v){
            return maps.every(function(m){ return !!m[v.id]; });
          }).map(function(v){
            return Object.assign({}, v, { reqId: v.reqId || opts.reqId });
          }).filter(function(v){
            return !versionReadOnlyForRow(v) || origin.indexOf(v.id) !== -1;
          });
          render();
        }).catch(function(ex){
          if(!document.body.contains(el)) return;
          el.innerHTML = '<div class="menu-title">' + esc(opts.title) + '</div>'
            + '<p class="foot-note" style="padding:8px 10px;margin:0;color:var(--danger-fg)">' + esc(ex.message || "版本加载失败") + '</p>'
            + '<div class="menu-foot"><button class="btn sm" type="button" data-ver-retry>重试</button>'
            + '<button class="btn sm" type="button" data-ver-cancel>取消</button></div>';
        });
      return;
    }
    API.getAllPages("/api/versions", { reqId: opts.reqId, includeCovering: 1 }).then(function(list){
      if(!document.body.contains(el)) return;
      rememberNames(opts.reqId, list || []);
      /* 锁定版本只保留「当前已关联」的项：既能看到勾选来源，也不能新增或移除 */
      versions = (list || []).filter(function(v){
        return !versionReadOnlyForRow(v) || origin.indexOf(v.id) !== -1;
      });
      render();
    }).catch(function(ex){
      if(!document.body.contains(el)) return;
      el.innerHTML = '<div class="menu-title">' + esc(opts.title) + '</div>'
        + '<p class="foot-note" style="padding:8px 10px;margin:0;color:var(--danger-fg)">' + esc(ex.message || "版本加载失败") + '</p>'
        + '<div class="menu-foot"><button class="btn sm" type="button" data-ver-retry>重试</button>'
        + '<button class="btn sm" type="button" data-ver-cancel>取消</button></div>';
    });
  }
  UI.openPop(el, anchor, { align:"left", width:Math.min(360, window.innerWidth - 16), onClose:function(){ el.remove(); } });
  load();
  el.addEventListener("change", function(e){
    var ownerSel = e.target.closest("[data-ver-new-owner]");
    if(ownerSel){
      if(!form || form.mode !== "set") return;
      readDraft();
      form.hostId = ownerSel.value;
      form.hostPicked = true;
      var owner = projectOf(form.hostId);
      if(owner && !isContainer(owner)) form.cov[owner.id] = true;
      clearNewError();
      renderForm();
      return;
    }
    var covEl = e.target.closest("[data-ver-new-cov]");
    if(covEl){
      if(!form || form.mode !== "set" || covEl.disabled) return;
      form.cov[covEl.getAttribute("data-ver-new-cov")] = covEl.checked;
      var cnt = el.querySelector("[data-ver-new-count]");
      if(cnt) cnt.textContent = String(coverageIds().length);
      return;
    }
    var cb = e.target.closest("[data-ver-pick]");
    if(!cb || cb.disabled) return;
    var id = cb.getAttribute("data-ver-pick"), i = chosen.indexOf(id);
    if(cb.checked && i === -1) chosen.push(id);
    if(!cb.checked && i !== -1) chosen.splice(i, 1);
  });
  el.addEventListener("click", function(e){
    if(e.target.closest("[data-ver-new]")){ if(!form) openNewForm(); return; }
    if(e.target.closest("[data-ver-new-back]")){
      if(form && form.busy) return;
      form = null;
      render();
      return;
    }
    var modeBtn = e.target.closest("[data-ver-new-mode]");
    if(modeBtn){
      if(!form || form.busy) return;
      var nextMode = modeBtn.getAttribute("data-ver-new-mode");
      if((nextMode !== "single" && nextMode !== "set") || nextMode === form.mode) return;
      readDraft();
      form.mode = nextMode;
      form.err = "";
      if(nextMode === "set"){
        ensureUnits();
        form.hostPicked = false;
        form.hostId = defaultHostId();
        if(!form.covInit){ initCoverage(); form.covInit = true; }
      }
      renderForm();
      return;
    }
    if(e.target.closest("[data-ver-new-all]")){
      if(!form || form.busy) return;
      readDraft();
      writableDeliverables.forEach(function(p){ form.cov[p.id] = true; });
      renderForm();
      return;
    }
    if(e.target.closest("[data-ver-new-none]")){
      if(!form || form.busy) return;
      readDraft();
      writableDeliverables.forEach(function(p){ form.cov[p.id] = false; });
      var ownP = projectOf(form.hostId);
      if(ownP && !isContainer(ownP)) form.cov[ownP.id] = true;
      renderForm();
      return;
    }
    if(e.target.closest("[data-ver-new-save]")){ submitNewForm(); return; }
    if(e.target.closest("[data-ver-cancel]")){ UI.closeAllPops(); return; }
    if(e.target.closest("[data-ver-retry]")){ load(); return; }
    if(e.target.closest("[data-ver-goto-sets]")){
      UI.closeAllPops();
      window.location.hash = "#/set-versions";
      return;
    }
    var detail = e.target.closest("[data-ver-detail]");
    if(detail){ UI.closeAllPops(); openVersionTab(detail.getAttribute("data-ver-detail")); return; }
    var save = e.target.closest("[data-ver-save]");
    if(!save || save.disabled) return;
    if(sameIds(chosen, origin)){ UI.closeAllPops(); return; }
    var next = chosen.slice();
    /* 只有移除已有版本或偏离需求目标版本才要理由；从空到有、纯追加直接保存。
       批量时 currentIds 传各行版本并集，避免只看交集漏判「统一替换」造成的移除。 */
    var current = opts.currentIds || origin;
    var removed = current.some(function(id){ return next.indexOf(id) === -1; });
    UI.closeAllPops();
    demandTargetsOf(opts.demandIds).then(function(targetIds){
      var deviated = targetIds.some(function(id){ return next.indexOf(id) === -1; });
      if(!removed && !deviated){ opts.onSave(next, ""); return; }
      UI.showPrompt({
        title:"版本调整理由",
        desc:(opts.confirmDesc ? opts.confirmDesc + " " : "")
          + (removed ? "移除了已有计划版本" : "调整后的计划版本偏离需求目标")
          + "，请说明调整原因。",
        label:"理由（必填）", required:true, maxLength:500, okText:"保存"
      }).then(function(reason){
        if(reason === null) return;
        if(!String(reason).trim()){ toast("请填写版本调整理由", "warn"); return; }
        opts.onSave(next, String(reason).trim());
      });
    });
  });
  el.addEventListener("input", function(e){
    if(!form) return;
    if(e.target.id === "verNewName"){
      form.names = e.target.value;
      form.nameDirty = true;
      clearNewError();
    } else if(e.target.id === "verNewTarget"){
      form.target = e.target.value;
      applySuggestion();
    }
  });
  el.addEventListener("keydown", function(e){
    if(e.key !== "Enter" || !form || form.busy) return;
    if(!e.target.closest("#verNewName, #verNewTarget")) return;
    e.preventDefault();
    submitNewForm();
  });
}
function openRowVersionMenu(btn){
  var t = rt.listCache[btn.getAttribute("data-row-version")];
  if(!t){ return; }
  if(!canEditTask(t)){ toast("你对该项目只有查看权限", "warn"); return; }
  if(!t.reqId){ toast("工作项还没有归属项目，无法关联版本", "warn"); return; }
  var retained = (t.versionIds || []).map(function(id, i){
    return { id:id, name:(t.versionNames || [])[i] || "已删除版本" };
  });
  openTaskVersionMenu(btn, {
    reqId: t.reqId,
    itemCount: 1,
    title: "计划版本",
    note: "版本名称仍可跳转详情；勾选后保存，只有移除已有版本或偏离需求目标时才需填写理由。",
    initialIds: t.versionIds || [],
    retained: retained,
    taskIds: [t.id],
    demandIds: t.demandId ? [t.demandId] : [],
    onSave: function(ids, reason){
      API.put("/api/tasks/" + encodeURIComponent(t.id), taskPayloadWith(t, { versionIds: ids, versionChangeReason: reason }))
        .then(function(){
          toast(ids.length ? "计划版本已更新" : "已清空计划版本", "fs");
          refreshListIfOpen() || loadList();
          loadBoard({silent:true});
        })
        .catch(function(ex){ toast(ex.message || "调整计划版本失败", "bad"); });
    }
  });
}
/* 批量改版本：单项目用本项目的版本；跨项目时只提供同时覆盖所有所选项目的版本（通常是集级版本） */
function bulkVersionContext(ids){
  var reqIds = [], common = null, rows = [];
  for(var i = 0; i < ids.length; i++){
    var t = rt.listCache[ids[i]];
    if(!t || !t.reqId) return null;
    if(reqIds.indexOf(t.reqId) === -1) reqIds.push(t.reqId);
    var vids = Array.isArray(t.versionIds) ? t.versionIds : [];
    common = common === null ? vids.slice() : common.filter(function(id){ return vids.indexOf(id) !== -1; });
    rows.push(t);
  }
  return reqIds.length ? { reqId:reqIds[0], reqIds:reqIds, common:common || [], rows:rows } : null;
}
function openBulkVersionMenu(anchor){
  var ids = bulkIds().slice().sort();
  var ctx = bulkVersionContext(ids);
  if(!ctx){ toast("所选工作项缺少归属项目，无法调整计划版本", "warn"); return; }
  var retainedMap = {};
  ctx.rows.forEach(function(t){
    (t.versionIds || []).forEach(function(id, i){ retainedMap[id] = (t.versionNames || [])[i] || "已删除版本"; });
  });
  var retained = Object.keys(retainedMap).map(function(id){ return { id:id, name:retainedMap[id] }; });
  var currentIds = Object.keys(retainedMap);
  var uniform = ctx.rows.every(function(t){ return sameIds(t.versionIds || [], ctx.common); });
  var cross = ctx.reqIds.length > 1;
  openTaskVersionMenu(anchor, {
    reqId: ctx.reqId,
    reqIds: ctx.reqIds,
    itemCount: ids.length,
    title: "批量调整计划版本 · " + ids.length + " 项",
    note: cross
      ? "所选工作项跨 " + ctx.reqIds.length + " 个项目：只列出同时覆盖这些项目的版本（通常是项目集版本）。保存后统一替换计划版本，未勾选的版本会从这些工作项移除。"
      : uniform
        ? "保存后统一替换这些工作项的计划版本；全不勾选即「待规划」。只有移除已有版本或偏离需求目标时才需填写理由。"
        : "所选工作项当前版本不一致：保存后将统一替换为勾选结果，未勾选的版本会从这些工作项移除。只有移除已有版本或偏离需求目标时才需填写理由。",
    emptyText: cross
      ? "没有同时覆盖所选 " + ctx.reqIds.length + " 个项目的版本。"
      : "",
    confirmDesc: "将统一调整这些工作项的计划版本。",
    initialIds: ctx.common,
    currentIds: currentIds,
    retained: retained,
    taskIds: ids,
    demandIds: ctx.rows.map(function(t){ return t.demandId; }).filter(Boolean),
    onSave: function(next, reason){
      if(JSON.stringify(bulkIds().slice().sort()) !== JSON.stringify(ids)){
        toast("选择已变更，请重新打开批量改版本", "warn");
        return;
      }
      bulkApply(function(){ return { versionIds: next, versionChangeReason: reason }; }, "改版本");
    }
  });
}
function openBulkMenu(anchor, kind){
  var el = document.createElement("div"), disposed = false, selectedIds = bulkIds().slice().sort(), wsId = rt.currentWs && rt.currentWs.id;
  el.className = "menu";
  var html = "";
  if(kind === "pri"){
    html = '<div class="menu-title">改为优先级</div>' + PRIORITIES.map(function(p){
      return '<button class="menu-item" type="button" data-bv="pri" data-v="' + p + '">' +
        priTagHTML(p) + '</button>';
    }).join("");
  }else if(kind === "owner"){
    html = '<div class="menu-title" role="status">正在确认所选项目的共同可指派成员…</div>';
    bulkOwnerCandidates(selectedIds, wsId).then(function(options){
      if(disposed || !rt.currentWs || rt.currentWs.id !== wsId) return;
      el.innerHTML = '<div class="menu-title">共同可指派成员（各项目角色汇总）</div>' + (options.map(function(o){
        var label = o.name + " · " + (o.role || "未设角色") + " · " + (o.company || "未标注公司");
        return '<button class="menu-item" type="button" data-bv="owner" data-v="' + esc(o.id) + '" data-n="' + esc(o.name) + '" title="' + esc(label) + '">' + avatarHTML(o.name, "sm") + '<span style="white-space:normal">' + esc(label) + '</span></button>';
      }).join("") || '<div class="menu-title">没有所选项目的共同候选，请按项目分别指派。</div>');
    }).catch(function(ex){ if(!disposed) el.innerHTML = '<div class="menu-title" role="alert">' + esc(ex.message || "加载失败，请关闭后重试") + '</div>'; });
  }else if(kind === "due"){
    html = '<div class="menu-title">改为截止日期</div>' +
      [["0","今天"],["1","明天"],["w5","一周后（5 个工作日）"]].map(function(x){
        return '<button class="menu-item" type="button" data-bv="due" data-v="' + x[0] + '">' + x[1] + '</button>';
      }).join("") +
      '<button class="menu-item" type="button" data-bv="due" data-v="">清除截止日期</button>';
  }else if(kind === "col"){
    html = '<div class="menu-title">改为所在列</div>' + COLUMNS.map(function(c){
      return '<button class="menu-item" type="button" data-bv="col" data-v="' + esc(c.id) + '">' +
        '<span style="width:8px;height:8px;border-radius:50%;background:' + esc(c.color || CAT_DEFAULT_COLOR) + '"></span>' +
        esc(c.name) + '</button>';
    }).join("");
  }
  el.innerHTML = html;
  el.addEventListener("click", function(e){
    var b = e.target.closest("[data-bv]");
    if(!b) return;
    var k = b.dataset.bv, v = b.dataset.v, n = b.dataset.n;
    UI.closeAllPops();
    if(k === "pri") bulkApply(function(){ return {priority: v}; }, "改优先级");
    else if(k === "owner"){
      if(!rt.currentWs || rt.currentWs.id !== wsId || JSON.stringify(bulkIds().slice().sort()) !== JSON.stringify(selectedIds)){ toast("空间或选择已变更，请重新打开负责人候选", "warn"); return; }
      bulkApply(function(){ return {owner: n, ownerUserId: v || null}; }, "改负责人");
    }
    else if(k === "due") bulkApply(function(){ return {dueDate: duePresetDate(v)}; }, "改截止");
    else if(k === "col") bulkMoveTo(v);
  });
  UI.openPop(el, anchor, {align:"left", width:Math.min(480, window.innerWidth - 16), onClose: function(){ disposed = true; el.remove(); }});
}
if(listBulkBar){
  listBulkBar.addEventListener("click", function(e){
    var b = e.target.closest("[data-bulk]");
    if(!b) return;
    var kind = b.dataset.bulk;
    if(kind === "clear"){
      rt.listSelected = {};
      listBody.querySelectorAll("[data-row-check]").forEach(function(cb){ cb.checked = false; });
      syncListSelectionUI();
      return;
    }
    if(kind === "all"){ selectAllFiltered(); return; }
    if(kind === "del"){
      /* 复用原有的二次确认 + 撤销 Toast 流程（元素常驻隐藏，但 JS 仍可触发） */
      btnListBulk.click();
      return;
    }
    if(kind === "pub"){ openBulkPublicationDialog(); return; }
    if(kind === "pub-revoke"){ revokeBulkPublication(); return; }
    if(kind === "version"){ openBulkVersionMenu(b); return; }
    if(kind === "ai"){ import("../core/task-batch-ai.js").then(function(m){ m.openBatchAiDialog(bulkIds(), refreshAfterBulkWrite); }).catch(function(){}); return; }
    if(kind === "doc"){
      var docIds = bulkIds();
      var projectId = null, why = "";
      for(var di = 0; di < docIds.length; di++){
        var dt = rt.listCache[docIds[di]];
        if(!dt || !dt.reqId){ why = "所选工作项里有未归属项目的条目，请取消选择后再整理"; break; }
        if(projectId && dt.reqId !== projectId){ why = "只能把同一项目下的工作项整理成一份文档"; break; }
        projectId = dt.reqId;
      }
      if(why){ toast(why, "warn"); return; }
      import("../core/ai-doc-compose.js").then(function(m){ m.openDocComposeDialog(docIds, refreshAfterBulkWrite); }).catch(function(){ toast("文档整理组件加载失败，请重试", "bad"); });
      return;
    }
    if(kind === "tag"){
      UI.showPrompt({ title: "批量添加标签", label: "标签名（≤16 字，已存在则跳过）", maxLength: 16, okText: "添加" })
        .then(function(input){
          if(!input) return;
          var name = String(input).trim().slice(0, 16);
          if(!name) return;
          bulkApply(function(t){
            var tags = (t.tags || []).slice();
            if(tags.indexOf(name) === -1){
              if(tags.length >= 8) return null;   // 已达上限：跳过该条
              tags.push(name);
            }
            return {tags: tags};
          }, "加标签");
        });
      return;
    }
    openBulkMenu(b, kind);
  });
}
listBody.addEventListener("click", function(e){
  if(e.target.closest("[data-list-more]")){
    if(!listLoadingMore) loadList({more:true});
    return;
  }
  var subgroupToggle = e.target.closest("[data-list-subgroup-toggle]");
  if(subgroupToggle){
    var subKey = "$sub:" + subgroupToggle.dataset.listSubgroupToggle;
    smart.collapsed[subKey] = !smart.collapsed[subKey];
    renderListItems(lastItems);
    return;
  }
  var groupToggle = e.target.closest("[data-list-group-toggle]");
  if(groupToggle){
    var key = "$" + groupToggle.dataset.listGroupToggle;
    smart.collapsed[key] = !smart.collapsed[key];
    renderListItems(lastItems);
    return;
  }
  if(e.target.closest("input[type=checkbox]")) return;
  var mobDone = e.target.closest("[data-mob-done]");
  if(mobDone){ toggleTaskDone(mobDone.dataset.mobDone); return; }
  var mobTimer = e.target.closest("[data-mob-timer]");
  if(mobTimer){ toggleTaskTimer(mobTimer.dataset.mobTimer); return; }
  var attrBtn = e.target.closest("[data-row-attr]");
  if(attrBtn){
    /* 关联归因面板低频：按需加载，别把它挂在首屏模块闭包里 */
    import("../core/governance.js").then(function(m){
      m.openTaskAttribution(attrBtn.dataset.rowAttr, { onApplied: function(){ refreshListIfOpen(); } });
    }).catch(function(){ toast("关联治理面板加载失败，请重试", "bad"); });
    return;
  }
  var menuBtn = e.target.closest("[data-row-menu]");
  if(menuBtn){ openRowMenu(menuBtn, menuBtn.dataset.rowMenu); return; }
  var priBtn = e.target.closest("[data-row-pri]");
  if(priBtn){ openPriorityMenu(priBtn, priBtn.dataset.rowPri); return; }
  var ownerBtn = e.target.closest("[data-row-owner]");
  if(ownerBtn){ openOwnerMenu(ownerBtn, ownerBtn.dataset.rowOwner); return; }
  var dueBtn = e.target.closest("[data-row-due]");
  if(dueBtn){ openDuePopover(dueBtn, dueBtn.dataset.rowDue); return; }
  var versionBtn = e.target.closest("[data-row-version]");
  if(versionBtn){ openRowVersionMenu(versionBtn); return; }
  var statusBtn = e.target.closest("[data-row-status]");
  if(statusBtn){ openStatusMenu(statusBtn, statusBtn.dataset.rowStatus); return; }
  var row = e.target.closest("[data-list-id]");
  if(!row) return;
  var t = rt.listCache[row.dataset.listId];
  if(t) openTaskDrawer(null, t);
});
listBody.addEventListener("change", function(e){
  var cb = e.target.closest("[data-row-check]");
  if(!cb) return;
  rt.listSelected[cb.dataset.rowCheck] = cb.checked;
  syncListSelectionUI();
});
listBody.addEventListener("keydown", function(e){
  if(e.key !== "Enter" && e.key !== " ") return;
  if(e.target.closest("input,button")) return;
  var row = e.target.closest("[data-list-id]");
  if(!row) return;
  e.preventDefault();
  var t = rt.listCache[row.dataset.listId];
  if(t) openTaskDrawer(null, t);
});
listHead.addEventListener("change", function(e){
  var selectAll = e.target.closest("[data-list-select-all]");
  if(!selectAll) return;
  listBody.querySelectorAll("[data-row-check]").forEach(function(cb){
    if(cb.disabled) return;
    cb.checked = selectAll.checked;
    rt.listSelected[cb.dataset.rowCheck] = selectAll.checked;
  });
  syncListSelectionUI();
});
btnListBulk.addEventListener("click", function(){
  var ids = Object.keys(rt.listSelected).filter(function(k){ return rt.listSelected[k]; });
  if(!ids.length) return;
  confirmTaskDeleteMany(ids.length).then(function(res){
    if(!res) return;
    btnListBulk.disabled = true;
    UI.syncBusy(true);
    var deleted = [], failed = [];
    Promise.all(ids.map(function(id){
      return API.del("/api/tasks/" + encodeURIComponent(id), res.reason ? { reason: res.reason } : null)
        .then(function(){ deleted.push(id); })
        .catch(function(ex){ failed.push({ id: id, error: ex }); });
    })).then(function(){
      UI.syncBusy(false);
      btnListBulk.disabled = false;
      refreshListIfOpen() || loadList(); loadBoard({animate:false}); loadReqs();
      if(!deleted.length){
        toast("批量移入回收站失败：" + ((failed[0] && failed[0].error && failed[0].error.message) || "网络异常"), "bad");
        return;
      }
      var msg = "已移入回收站 " + deleted.length + " 项" + (failed.length ? ("，" + failed.length + " 项失败") : "");
      toastAction(msg, "撤销", function(){
        var restored = [], restoreFailed = 0;
        UI.syncBusy(true);
        Promise.all(deleted.map(function(id){
          return API.post("/api/tasks/" + encodeURIComponent(id) + "/restore", {})
            .then(function(){ restored.push(id); })
            .catch(function(){ restoreFailed++; });
        })).then(function(){
          UI.syncBusy(false);
          refreshListIfOpen() || loadList(); loadBoard({animate:false}); loadReqs();
          if(!restored.length){
            toast("恢复失败：" + restoreFailed + " 项均未恢复", "bad");
            return;
          }
          toast("已恢复 " + restored.length + " 项" +
            (restoreFailed ? ("，" + restoreFailed + " 项失败") : ""), restoreFailed ? "warn" : "fs");
        });
      }, failed.length ? "warn" : "", 8000);
    });
  });
});
function openRowMenu(anchor, id){
  var t = rt.listCache[id];
  if(!t) return;
  var editable = canEditTask(t);
  var isDone = t.boardColumn === "done";
  var running = !!(state.runningTimer && state.runningTimer.taskId === t.id);
  var html = '<button class="menu-item" type="button" data-row-act="edit">' + icon("edit", 14) + '编辑</button>';
  if(canCreateNow()){
    html += '<button class="menu-item" type="button" data-row-act="clone">' + icon("copy", 14) + '复制工作项</button>';
  }
  if(editable){
    html +=
      '<button class="menu-item" type="button" data-row-act="done">' + icon(isDone ? "undo" : "check", 14) +
        (isDone ? "取消完成" : "标记完成") + '</button>' +
      '<button class="menu-item" type="button" data-row-act="due">' + icon("calSmall", 14) + '改期</button>';
    /* 待领取的缺陷不在任何人的「我的工作」里：列表行内给一键归位入口 */
    if(t.itemType === "bug" && !t.owner && !t.ownerUserId){
      html += '<button class="menu-item" type="button" data-row-act="claim">' + icon("checkCircle", 14) + '领取缺陷（负责人改为我）</button>';
    }
  }
  if(editable || running){
    /* 停止自己已开始的计时不受只读限制（与后端口径一致） */
    html += '<button class="menu-item" type="button" data-row-act="timer">' +
      icon("timer", 14) + (running ? "停止计时" : "开始计时") + '</button>';
  }
  html +=
    '<button class="menu-item" type="button" data-row-act="copy">' + icon("copy", 14) + '复制标题</button>' +
    '<button class="menu-item" type="button" data-row-act="link">' + icon("extlink", 14) + '复制工作项链接</button>';
  var others = editable ? COLUMNS.filter(function(c){ return c.id !== t.boardColumn; }) : [];
  var wsId = t.workspaceId || (rt.currentWs && rt.currentWs.id);
  function moveButtonsHTML(){
    return others.map(function(c){
      var blocked = c.id === "done" && isDefectClose(t, c.id) && !canCloseBug(t);
      var rule = blocked ? "deny" : ruleFor(wsId, t.boardColumn, c.id);
      var tip = blocked ? "缺陷只能由测试人员或管理员关闭"
        : rule === "deny" ? "该流转被限制，需空间主 / 管理员强制"
        : rule === "reason" ? "该流转需要填写原因"
        : "移动到「" + c.name + "」";
      return '<button class="menu-item" type="button" data-row-move="' + esc(c.id) + '"' +
        (blocked ? ' disabled' : '') + ' title="' + esc(tip) + '">' +
        '<span style="width:8px;height:8px;border-radius:50%;background:' + esc(c.color || CAT_DEFAULT_COLOR) + '"></span>' +
        esc(c.name) +
        (blocked ? '<span class="k">仅测试/管理员</span>' : rule === "reason" ? '<span class="k">需原因</span>' : rule === "deny" ? '<span class="k">受限</span>' : '') +
        '</button>';
    }).join("");
  }
  if(others.length){
    html += '<div class="menu-sep"></div><div class="menu-title">移动到</div><div data-row-moves>' + moveButtonsHTML() + '</div>';
  }
  if(editable){
    html += '<div class="menu-sep"></div>' +
      '<button class="menu-item danger" type="button" data-row-act="del">' + icon("trash", 14) + '移到回收站</button>';
  }
  var el = document.createElement("div");
  el.className = "menu";
  el.innerHTML = html;
  el.addEventListener("click", function(e){
    var act = e.target.closest("[data-row-act]");
    var mv = e.target.closest("[data-row-move]");
    UI.closeAllPops();
    if(act){
      var k = act.dataset.rowAct;
      if(k === "due"){
        setTimeout(function(){ openDuePopover(anchor, t.id); }, 0);
      }else if(k === "edit") openTaskDrawer(null, t);
      else if(k === "clone") copyTask(t.id);
      else if(k === "done"){
        toggleTaskDone(t.id);
      }
      else if(k === "timer") toggleTaskTimer(t.id);
      else if(k === "claim"){
        API.post("/api/tasks/" + encodeURIComponent(t.id) + "/claim", {}).then(function(){
          toast("已领取缺陷，负责人改为你", "fs");
          loadList(); loadBoard({animate:false});
          window.dispatchEvent(new CustomEvent("ds:refresh-mine"));
        }).catch(function(ex){
          toast("领取失败：" + (ex.message || "网络异常"), "bad");
          loadList();
        });
      }
      else if(k === "link") copyToClipboard(taskLink(t.id), "工作项链接已复制（可直接定位到该工作项）");
      else if(k === "copy") copyToClipboard(t.title, "标题已复制到剪贴板");
      else if(k === "del") deleteTask(t.id);
      return;
    }
    if(mv){
      moveTaskToColumn(t, mv.dataset.rowMove);
    }
  });
  UI.openPop(el, anchor, {align:"left", onClose: function(){ el.remove(); }});
  if(others.length){
    /* 规则首次读取是异步的：先按默认规则开菜单，拿到矩阵后原地补上标记 */
    loadRules(wsId).then(function(){
      if(!el.isConnected) return;
      var box = el.querySelector("[data-row-moves]");
      if(box) box.innerHTML = moveButtonsHTML();
    }).catch(function(){});
  }
}
if(listHead){
  listHead.addEventListener("click", function(e){
    var h = e.target.closest("[data-sort-col]");
    if(h) setListSort(h.dataset.sortCol);
  });
}
listSort.addEventListener("change", function(){
  if(LIST_SORTS.indexOf(listSort.value) === -1) return;
  smart.sort = listSort.value;
  smart.sortDir = SORT_DEFAULT_DIR[smart.sort] || "asc";
  if(smart.sort === "default") smart.sortDir = "asc";
  if(smart.sort === "due" || smart.sort === "priority" || smart.sort === "updated") serverSort = smart.sort;
  syncSmartControls();
  renderListHead();
  loadList();
  saveViewState();
});
window.addEventListener("ds:layout", function(){
  if(lastItems && lastItems.length) renderListItems(lastItems);
});
/* 移动 / 完成 / 抽屉改列都可能由服务端停表；列表也要跟着计时身份变化重绘 */
var lastTimerTaskId = state.runningTimer ? state.runningTimer.taskId : null;
window.addEventListener("ds:running-timer", function(){
  var id = state.runningTimer ? state.runningTimer.taskId : null;
  if(id === lastTimerTaskId) return;
  lastTimerTaskId = id;
  if(activeView !== "list") return;
  /* 计时只影响行内按钮，本地重绘即可；没有已加载数据时才回源 */
  if(lastItems && lastItems.length) renderListItems(lastItems);
  else refreshListIfOpen();
});

export { applyListSavedView, COL_WIDTHS, currentListViewId, currentListViewName, currentListViewParams, enterListView, isDoneTask, listViewDeleted, loadList, markListViewSaved, minutesText, refreshListIfOpen, renderSmartTabs, repaintListRows, taskCell };
