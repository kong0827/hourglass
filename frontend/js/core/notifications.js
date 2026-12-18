/* core/notifications · 通知中心与到期事项 */

import { API } from "./api.js";
import { $, taskDrawer } from "./dom.js";
import { icon } from "./icons.js";
import { dueText, rt, state, taskCacheExtra } from "./state.js";
import { openTaskById } from "./task-actions.js";
import { UI, esc, toast } from "./ui.js";
import { askSwitchWorkspace, wsNameById } from "../views/mine.js";
import { openReminderModal } from "./reminders.js";
import { avatarHTML, priTagHTML } from "../lib/format.js";
import { caliberMarkHTML, initCaliberHelp, registerHelp } from "../lib/caliber-help.js";
import { ensureCss } from "./view-css.js";

/* MSG-2：铃铛只显示最近 5 条、提及是未读子集这两条口径收进 ?，页头不再用长句解释 */
initCaliberHelp();
registerHelp({
  "messages.bell": {
    title: "顶栏铃铛与未读",
    rows: [
      ["未读", "顶栏铃铛只显示最近 5 条；完整记录在本页。", "type-story"],
      ["提及", "提及是未读的子集，读过之后两边同时减少。", "type-epic"],
      ["到期事项", "逾期、今天到期与 3 天内到期的工作项单列在「到期事项」，不计入未读。", "mute"]
    ]
  }
});

var NOTIFY_ICON = {
  task_remind: "clock",
  task_due: "alert",
  task_assigned: "user",
  task_comment: "comment",
  task_watch: "eye",
  task_mention: "users",
  task_updated: "edit",
  daily_digest: "clock",
  demand_status: "list",
  demand_watch: "eye",
  test_plan_assigned: "check",
  test_plan_ready: "check",
  version_test_submission: "check",
  case_review: "check",
  doc_changed: "projects",
  branch_status: "branch",
  version_released: "tag",
  version_scope: "users",
  version_remind: "bell",
  version_overdue: "alert",
  version_deleted: "trash",
  release_prep: "bell",
  release_watch: "star",
  project_access: "shield",
  member_role: "user",
  member_removed: "users",
  manager_nudge: "alert",
  weekly_report: "calendar",
  version_report: "stats",
  milestone_confirm: "calendar",
  milestone_due: "clock",
  milestone_overdue: "alert",
  scheduled_reminder: "calSmall",
  watch_digest: "star"
};
/* 只有任务类通知的 refTaskId 才是任务 ID；需求/文档/分支等走 refKind + refId */
var TASK_REF_TYPES = {
  task_remind: 1, task_due: 1, task_assigned: 1,
  task_comment: 1, task_mention: 1, task_watch: 1, task_updated: 1,
  manager_nudge: 1
};
function isTaskRef(type){ return !!TASK_REF_TYPES[type]; }
/* 新提及写 task_mention；历史合并期的提及曾写 task_comment，标题固定以「…」提到了你 结尾 */
function isMentionNotice(x){
  return !!x && (x.type === "task_mention"
    || (x.type === "task_comment" && /」提到了你$/.test(String(x.title || ""))));
}
/* typeCounts 是服务端按当前筛选返回的类型全量计数：列表只加载一页，不能拿 items 回算 */
var notifyState = {unread:0, total:0, mentions:0, items:[], loading:false, hasMore:false, typeCounts:null,
  error:false, expanded:{}, watch:{}, received:{}};
/* 行内「⋯」菜单按通知 id 回查行模型与聚合 id 组，菜单里不再重复拼数据属性 */
var noticeModels = {};
/* 正文最多两行：报告与发布准备需要看全时给「展开」，不改变其他类型的紧凑列表 */
var EXPANDABLE_TYPES = { weekly_report:1, version_report:1, release_prep:1 };
var noticeMutationSeq = 0, unreadReqSeq = 0, noticeListReqSeq = 0;
function invalidateNotifications(){
  noticeMutationSeq++;
  /* 作废在途列表请求时同步复位 loading，否则「加载更多」会被永久拦住 */
  notifyState.loading = false;
}
var bubbleTimer = null;
var lastBubbleId = 0;
try{ lastBubbleId = parseInt(sessionStorage.getItem("ds.lastUnreadId") || "0", 10) || 0; }catch(e){ /* 受限环境忽略 */ }
var deadlineGroups = {over:[], today:[], soon:[]};
/* 三组到期提醒分别可能失败：失败组给「无法获取 + 重试」，不能并入空态说「节奏健康」 */
var deadlineFailed = {over:false, today:false, soon:false};
try{ rt.alertTab = localStorage.getItem("ds.alertTab") === "due" ? "due" : "notice"; }
catch(e){ rt.alertTab = "notice"; }
/* 通知筛选：全部 / 未读 / 提及（提及=有人 @ 到我） */
try{ rt.noticeFilter = ["unread", "mention"].indexOf(localStorage.getItem("ds.noticeFilter")) >= 0 ? localStorage.getItem("ds.noticeFilter") : "all"; }
catch(e){ rt.noticeFilter = "all"; }
/* 消息页的类型筛选只作用于已加载列表；类型按业务域归类，避免出现空类目 */
var msgType = "";
/* 「我发出的提及」：独立于 全部/未读/提及我 的第四个范围，不是未读、不带角标；
   只取当前空间，按 offset + limit 分页，每页 20 条，「加载更多」追加 */
var SENT_PAGE_SIZE = 20;
var SENT_KINDS = [
  { key:"task", label:"工作项" },
  { key:"doc", label:"文档" },
  { key:"sheet", label:"文档表格" },
  { key:"demand", label:"需求" },
  { key:"case", label:"用例" },
  { key:"version", label:"版本" }
];
var sentMode = false;
var sentState = { items:[], loading:false, error:false, hasMore:false, total:0, typeCounts:null,
  people:[], retainDays:90, kind:"", recipientId:"", expanded:{}, seq:0 };
function renderAlertBar(){
  var c = state.board ? state.board.counts : {over:0, today:0, soon:0};
  $("nOver").textContent = c.over;
  $("nToday").textContent = c.today;
  $("nSoon").textContent = c.soon;

  var chipOver = $("chipOver"), chipToday = $("chipToday"), chipSoon = $("chipSoon"), chipFocus = $("chipFocus");
  chipOver.setAttribute("aria-pressed", state.due === "over");
  chipToday.setAttribute("aria-pressed", state.due === "today");
  chipSoon.setAttribute("aria-pressed", state.due === "soon");
  chipFocus.setAttribute("aria-pressed", state.focus);

  chipOver.hidden  = !(c.over > 0 || state.due === "over");
  chipToday.hidden = !(c.today > 0 || state.due === "today");
  chipSoon.hidden  = !(c.soon > 0 || state.due === "soon");

  /* 角标只表示未读通知数；逾期/今天到期在面板汇总与 tooltip 里说明 */
  var urgent = c.over + c.today;
  var healthy = $("chipHealthy");
  healthy.hidden = urgent > 0;
  if(urgent === 0){
    healthy.textContent = c.soon > 0 ? ("暂无逾期，最近一项 " + c.soon + " 天后到期") : "暂无逾期";
  }
  renderBellBadge();
  updateBellTitle();
  refreshMsgBrief();
}
function renderBellBadge(){
  var dot = $("alertDot"), bell = $("btnAlert");
  var n = notifyState.unread;
  if(bell) bell.classList.toggle("has-unread", n > 0);
  if(dot){
    dot.hidden = n <= 0;
    dot.textContent = n > 99 ? "99+" : n;
  }
  /* 侧栏「通知中心」入口与铃铛同一份未读数，避免两处各算各的 */
  var navItem = $("navMessages"), navCnt = $("navMsgCnt");
  if(navItem) navItem.classList.toggle("has-unread", n > 0);
  if(navCnt){
    navCnt.hidden = n <= 0;
    navCnt.textContent = n > 99 ? "99+" : n;
  }
  syncDocTitle();
}
/* 标题栏未读计数：切到别的标签页也能扫到；导航换标题后由 router 重新同步 */
function syncDocTitle(){
  var base = (document.title || "").replace(/^\(\d+\+?\)\s*/, "");
  if(!base) base = "沙漏";
  var n = notifyState.unread;
  document.title = (n > 0 ? "(" + (n > 99 ? "99+" : n) + ") " : "") + base;
}
function updateBellTitle(){
  var c = state.board ? state.board.counts : {over:0, today:0, soon:0};
  var parts = [];
  if(notifyState.unread > 0) parts.push("未读 " + notifyState.unread);
  if(c.over > 0) parts.push("逾期 " + c.over);
  if(c.today > 0) parts.push("今天到期 " + c.today);
  var label = parts.length ? ("通知中心：" + parts.join(" · ")) : "通知中心";
  $("btnAlert").title = label;
  $("btnAlert").setAttribute("aria-label", label);
}
function relTime(v){
  if(!v) return "";
  var s = String(v).replace(" ", "T");
  var d = new Date(s);
  if(isNaN(d.getTime())) return s.substring(0, 16).replace("T", " ");
  var diff = Date.now() - d.getTime();
  if(diff < 0) diff = 0;
  var min = Math.floor(diff / 60000);
  if(min < 1) return "刚刚";
  if(min < 60) return min + " 分钟前";
  var hr = Math.floor(min / 60);
  if(hr < 24) return hr + " 小时前";
  var day = Math.floor(hr / 24);
  if(day === 1) return "昨天";
  if(day < 30) return day + " 天前";
  return s.substring(0, 10);
}
var unreadFetchedAt = 0;
var unreadPrimed = false;
function loadUnread(force){
  var now = Date.now();
  if(!force && now - unreadFetchedAt < 3000) return Promise.resolve();
  unreadFetchedAt = now;
  var req = ++unreadReqSeq, mutation = noticeMutationSeq;
  return API.getGlobal("/api/notifications/unread").then(function(d){
    if(req !== unreadReqSeq || mutation !== noticeMutationSeq) return;
    var n = (d && d.unread) || 0;
    var prev = notifyState.unread;
    var changed = n !== prev;
    /* 首次只建立未读基线：启动不再为气泡额外拉通知列表，后续真正新增未读仍照常浮出 */
    var first = !unreadPrimed;
    unreadPrimed = true;
    notifyState.unread = n;
    renderBellBadge();
    updateBellTitle();
    syncMessagesReadAllButton();
    if(changed){
      /* 其他端已读/新消息只会改计数：列表正被看着时一并重排，别让计数变了列表还是旧的 */
      var panel = $("alertPanel");
      var watching = !!panel && !panel.hidden;
      if(rt.alertTab === "notice" && (watching || (document.body.dataset.view === "messages" && !sentMode))) loadNoticeList();
      if(n > prev && !first) maybeUnreadBubble();
    }
  }).catch(function(){ /* 通知是增强能力：失败静默，不打扰用户 */ });
}
function alertCenterHTML(isPage){
  var unread = notifyState.unread;
  var html = '<div class="ap-tabs" role="tablist">' +
      '<button class="ap-tab" type="button" role="tab" data-ap-tab="notice" aria-selected="' + (rt.alertTab === "notice") + '">' +
        icon("bell", 14) + '通知' +
        (unread > 0 ? '<span class="n">' + (unread > 99 ? "99+" : unread) + '</span>' : '') +
      '</button>' +
      '<button class="ap-tab" type="button" role="tab" data-ap-tab="due" aria-selected="' + (rt.alertTab === "due") + '">' +
        icon("clock", 14) + '到期事项' +
      '</button>' +
    '</div><div class="ap-body">' +
      (rt.alertTab === "notice" ? noticeFilterHTML() + noticeListHTML() : dueGroupsHTML()) +
    '</div>';

  var foot = "";
  /* 面板是浮层，需要一条去完整消息页的出口；消息页自身不再重复显示 */
  if(!isPage && document.body.dataset.view !== "messages") foot += '<button class="btn sm" type="button" data-ap-all title="打开通知中心，与这个面板同一份数据">查看全部</button>';
  if(rt.alertTab === "notice"){
    /* 消息页把「一键已读」放到页头常驻；浮层面板仍放在底部，按未读数显隐 */
    if(!isPage && unread > 0 && !notifyState.error) foot += '<button class="btn sm soft" type="button" data-ap-readall>' + icon("check", 13) + '全部标为已读</button>';
  }else if(rt.currentWs && rt.currentWs.myRole === "owner"){
    foot += '<button class="btn sm" type="button" data-ap-test>在空间中测试推送</button>';
  }
  if(foot) html += '<div class="ap-foot">' + foot + '</div>';
  return html;
}
function renderAlertPanel(){
  var panel = $("alertPanel");
  if(!panel) return;
  panel.innerHTML = alertCenterHTML();
  renderMessagesPage();
}
/* 消息页与右上角通知面板共用同一份数据；页面是「左范围 + 按类型 + 时间流」两栏布局 */
var MSG_TYPE_META = [
  { key:"work", label:"工作项", types:["task_remind","task_due","task_assigned","task_watch","task_updated","manager_nudge"] },
  { key:"doc", label:"文档", types:["doc_changed"] },
  { key:"version", label:"发布", types:["version_released","version_scope","version_remind","version_overdue","version_deleted","branch_status","release_prep","release_watch"] },
  { key:"demand", label:"需求", types:["demand_status","demand_watch"] },
  { key:"test", label:"测试", types:["test_plan_assigned","test_plan_ready","version_test_submission","case_review"] },
  { key:"report", label:"报告", types:["weekly_report","version_report","watch_digest"] },
  { key:"milestone", label:"里程碑", types:["milestone_confirm","milestone_due","milestone_overdue"] },
  { key:"reminder", label:"定时提醒", types:["scheduled_reminder"] },
  { key:"comment", label:"评论", types:["task_comment","task_mention"] },
  { key:"member", label:"成员与角色", types:["project_access","member_role","member_removed"] }
];
function msgTypeOf(type){
  for(var i = 0; i < MSG_TYPE_META.length; i++) if(MSG_TYPE_META[i].types.indexOf(type) >= 0) return MSG_TYPE_META[i].key;
  return "other";
}
/* 当前「全部 / 未读 / 提及」筛选下的本地条目；类型筛选由调用方另加 */
function msgFilteredItems(){
  var items = notifyState.items || [];
  if(rt.noticeFilter === "unread") items = items.filter(function(x){ return !x.readAt; });
  else if(rt.noticeFilter === "mention") items = items.filter(isMentionNotice);
  return items;
}
function msgTypeCounts(){
  var m = {};
  var raw = notifyState.typeCounts;
  if(raw && typeof raw === "object"){
    Object.keys(raw).forEach(function(t){
      var k = msgTypeOf(t);
      m[k] = (m[k] || 0) + (Number(raw[t]) || 0);
    });
    return m;
  }
  /* 旧服务端没有 typeCounts 时退回本地计数，保证类型按钮仍可用 */
  msgFilteredItems().forEach(function(x){ var k = msgTypeOf(x.type); m[k] = (m[k] || 0) + 1; });
  return m;
}
/* 服务端类型计数只在重新拉列表时刷新；未读筛选下本地标已读后同步扣减，避免页签数字大于列表 */
function dropUnreadTypeCounts(types){
  if(rt.noticeFilter !== "unread" || !notifyState.typeCounts) return;
  types.forEach(function(t){
    var n = Number(notifyState.typeCounts[t]) || 0;
    if(n <= 1) delete notifyState.typeCounts[t];
    else notifyState.typeCounts[t] = n - 1;
  });
}
function msgPageItems(){
  var items = msgFilteredItems();
  if(msgType) items = items.filter(function(x){ return msgTypeOf(x.type) === msgType; });
  return items;
}
function msgRailItem(attr, key, label, n, active){
  return '<button class="msg-rail-item' + (active ? " on" : "") + '" type="button" ' + attr + (key ? '="' + key + '"' : "") +
    ' aria-pressed="' + active + '"><span>' + esc(label) + '</span>' + (n ? '<span class="n">' + (n > 99 ? "99+" : n) + '</span>' : '') + '</button>';
}
function msgTypeCountSpan(n){
  return n ? ' <span class="n">' + (n > 99 ? "99+" : n) + '</span>' : '';
}
function msgTypeChips(){
  var counts = msgTypeCounts();
  var html = '<button class="msg-chip' + (msgType ? "" : " on") + '" type="button" data-msg-type="" aria-pressed="' + (!msgType) + '">全部类型</button>';
  MSG_TYPE_META.forEach(function(m){
    var n = counts[m.key] || 0;
    if(!n && msgType !== m.key) return;
    /* 页签是否出现由服务端全量计数决定：历史消息没加载到也要保留入口；计数随当前筛选变化 */
    html += '<button class="msg-chip' + (msgType === m.key ? " on" : "") + '" type="button" data-msg-type="' + m.key + '" aria-pressed="' + (msgType === m.key) + '">'
      + esc(m.label) + msgTypeCountSpan(n) + '</button>';
  });
  if(counts.other || msgType === "other"){
    html += '<button class="msg-chip' + (msgType === "other" ? " on" : "") + '" type="button" data-msg-type="other" aria-pressed="' + (msgType === "other") + '">'
      + '其他' + msgTypeCountSpan(counts.other || 0) + '</button>';
  }
  return html;
}
function msgPageListHTML(){
  if(notifyState.loading && !notifyState.items.length) return UI.skeletonRows(5);
  var items = msgPageItems();
  if(!items.length){
    if(notifyState.error) return noticeErrorHTML();
    var what = rt.noticeFilter === "mention" ? "没有 @ 到我的通知" : (rt.noticeFilter === "unread" ? "没有未读通知" : "还没有通知");
    var sub = rt.noticeFilter === "all" ? "工作项到点提醒、评论与指派都会出现在这里" : "切换「全部」查看历史通知";
    var c = state.board ? state.board.counts : null;
    if(rt.noticeFilter === "all" && c && (c.over || c.today)){
      sub = "另有 " + (c.over || 0) + " 项逾期、" + (c.today || 0) + " 项今天到期，切换到「到期事项」查看";
    }
    return '<div class="ap-empty">' + icon("checkCircle", 22) + '<div style="margin-top:6px">' + what + '</div>'
      + '<div class="ap-empty-sub">' + sub + '</div></div>';
  }
  /* 全部 / 提及我 里未读与已读混排时，只用 5px 圆点区分太弱：点开一条后它留在原处，看起来仍像未读。
     按铃铛面板同一口径分成「未读 / 已读」两段，点开即离开未读段；未读范围本身只有未读，不再重复分段。 */
  return rt.noticeFilter === "unread" ? noticeGroupsHTML(items) : noticeSplitHTML(items);
}
/* 未读在前、已读在后；两段内部仍按时间与自然日分组，合并规则不变 */
function noticeSplitHTML(items){
  var unread = [], read = [];
  items.forEach(function(x){ (x.readAt ? read : unread).push(x); });
  var html = "";
  if(unread.length){
    html += '<div class="ap-glabel">未读 ' + unread.length + '</div>' + noticeGroupsHTML(unread);
  }
  if(read.length){
    html += '<div class="ap-glabel"' + (unread.length ? ' style="margin-top:6px"' : '') + '>已读</div>' + noticeGroupsHTML(read);
  }
  return html;
}
/* 加载失败与「一条都没有」是两件事：前者给重试入口，别让人以为消息丢了 */
function noticeErrorHTML(title, sub){
  return '<div class="ap-empty" role="alert">' + icon("alertCircle", 22) +
    '<div style="margin-top:6px">' + esc(title || "无法加载通知") + '</div>' +
    '<div class="ap-empty-sub">' + esc(sub || "网络异常，请稍后重试") + '</div>' +
    '<button class="btn sm" type="button" data-ap-retry style="margin-top:10px">重试</button></div>';
}
function setAlertTab(next){
  next = next === "due" ? "due" : "notice";
  if(next === rt.alertTab && !(next === "due" && sentMode)) return;
  if(next === "due") sentMode = false;
  rt.alertTab = next;
  try{ localStorage.setItem("ds.alertTab", rt.alertTab); }catch(err){ /* 受限环境忽略 */ }
  renderAlertPanel();
  loadAlertPanel();
}
/* 消息页的标题、未读数与页级操作交给页头（原型 p-messages）；
   正文里的 .msg-page-head 只在手机保留一份，桌面由 CSS 隐藏，避免同一状态出现两次 */
function syncMessagesPageHead(){
  if(document.body.dataset.view !== "messages") return;
  var titleEl = $("pageTitleText"), sub = $("pageSub"), pill = $("pagePill");
  var acts = $("pageActions"), nw = $("newWrap");
  var unread = notifyState.unread || 0, mentions = notifyState.mentions || 0;
  var ws = (rt.currentWs && rt.currentWs.name) || "";
  if(titleEl) titleEl.textContent = "通知中心";
  if(sub){
    /* 副标题只放定位（空间名）；未读/提及等状态统一进 pagePill，避免同屏重复计数 */
    sub.innerHTML = notifyState.error
      ? esc("通知暂时无法加载，请稍后重试")
      : (ws ? esc(ws) : "") + caliberMarkHTML("messages.bell", false, "查看顶栏铃铛与未读口径");
  }
  if(pill){
    pill.hidden = !unread || notifyState.error;
    pill.textContent = unread ? ("未读 " + (unread > 99 ? "99+" : unread) + " · 提及 " + mentions) : "";
  }
  if(acts){
    acts.innerHTML = '<button class="btn" type="button" data-msg-prefs>通知偏好</button>'
      + (unread > 0 && !notifyState.error ? '<button class="btn" type="button" data-ap-readall>' + icon("check", 14) + ' 全部标为已读</button>' : "");
    acts.hidden = false;
  }
  if(nw) nw.hidden = true;
  document.title = "通知中心 · 沙漏";
}
/* 消息摘要：把「未读 / 提及 / 待接收提测 / 待评审用例 / 逾期」压成一条可跳转的快照。
   数字口径：未读与提及来自服务端全量计数；其余按已加载的未读条目统计，加载更多时加「+」。
   只做归纳与跳转，不替用户改状态；深度解读交给 AI（未配置时明确提示，不静默失败）。 */
var STORE_MSG_BRIEF = "ds.msgBriefHide.v1";
function todayStamp(){
  var d = new Date();
  function p(n){ return n < 10 ? "0" + n : String(n); }
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}
function msgBriefHidden(){
  try{ return localStorage.getItem(STORE_MSG_BRIEF) === todayStamp(); }catch(e){ return false; }
}
function hideMsgBrief(){
  try{ localStorage.setItem(STORE_MSG_BRIEF, todayStamp()); }catch(e){ /* 受限环境忽略 */ }
}
function msgBriefStats(){
  var unreadItems = (notifyState.items || []).filter(function(x){ return !x.readAt; });
  var byType = {}, submissions = 0, reviews = 0;
  unreadItems.forEach(function(x){
    var k = msgTypeOf(x.type);
    byType[k] = (byType[k] || 0) + 1;
    if(x.type === "version_test_submission") submissions++;
    if(x.type === "case_review") reviews++;
  });
  var c = (state.board && state.board.counts) || {over:0, today:0, soon:0};
  return {
    unread: notifyState.unread || 0,
    mentions: notifyState.mentions || 0,
    submissions: submissions,
    reviews: reviews,
    test: byType.test || 0,
    version: byType.version || 0,
    demand: byType.demand || 0,
    doc: byType.doc || 0,
    work: byType.work || 0,
    over: Number(c.over) || 0,
    today: Number(c.today) || 0,
    partial: !!notifyState.hasMore
  };
}
function msgBriefN(n, partial){
  return String(n) + (partial ? "+" : "");
}
function msgBriefSig(s){
  return [s.unread, s.mentions, s.submissions, s.reviews, s.test, s.work, s.version, s.demand, s.doc,
    s.over, s.today, s.partial ? 1 : 0].join("|");
}
function msgBriefHTML(){
  if(msgBriefHidden() || notifyState.error) return "";
  /* 列表首屏还没到时不先摆一条缺少分类的摘要，等条目回来再出现 */
  if(notifyState.loading && !(notifyState.items || []).length) return "";
  var s = msgBriefStats();
  /* 全部读完后摘要就收起：到期项在左栏「到期事项」已有入口，不必再占一条横幅 */
  if(!s.unread) return "";
  var needs = s.mentions + s.submissions + s.reviews;
  var title = needs > 0
    ? "有 " + msgBriefN(needs, s.partial) + " 件在等你回应"
    : (s.unread ? "有 " + s.unread + " 条未读消息" : "没有新消息，但有到期项");
  var parts = [];
  if(s.mentions) parts.push("@" + s.mentions + " 条提及");
  if(s.submissions) parts.push(s.submissions + " 份提测待接收");
  if(s.reviews) parts.push(s.reviews + " 个用例待评审");
  if(s.test) parts.push(s.test + " 条测试动态");
  if(s.work) parts.push(s.work + " 条工作项动态");
  if(s.version) parts.push(s.version + " 条发布动态");
  if(s.demand) parts.push(s.demand + " 条需求动态");
  if(s.doc) parts.push(s.doc + " 条文档更新");
  if(s.over || s.today) parts.push("逾期 " + s.over + " · 今天到期 " + s.today);
  var sub = parts.length ? parts.slice(0, 4).join(" · ")
    : (s.unread ? "其他类型未读，点「未读」逐条查看" : "都已读完，可以安心干活");
  var jumps = [];
  if(s.mentions) jumps.push({f:"mention", t:"", label:"提及我", n:s.mentions});
  if(s.over || s.today) jumps.push({f:"", t:"", label:"到期事项", due:true});
  if(s.test) jumps.push({f:"unread", t:"test", label:"测试待处理", n:s.test, partial:s.partial});
  if(s.work) jumps.push({f:"unread", t:"work", label:"工作项", n:s.work, partial:s.partial});
  if(s.version) jumps.push({f:"unread", t:"version", label:"发布动态", n:s.version, partial:s.partial});
  if(s.demand) jumps.push({f:"unread", t:"demand", label:"需求动态", n:s.demand, partial:s.partial});
  if(s.doc) jumps.push({f:"unread", t:"doc", label:"文档更新", n:s.doc, partial:s.partial});
  var jumpHTML = jumps.slice(0, 4).map(function(j){
    if(j.due){
      return '<button class="msg-brief-chip" type="button" data-msg-brief-due>' + esc(j.label) + '</button>';
    }
    return '<button class="msg-brief-chip" type="button" data-msg-brief-jump="' + j.f + '"' +
      (j.t ? ' data-msg-brief-type="' + j.t + '"' : '') + '>' +
      esc(j.label) + '<span class="n">' + msgBriefN(j.n, j.partial) + '</span></button>';
  }).join("");
  return '<div class="msg-brief" role="region" aria-label="消息摘要" data-sig="' + esc(msgBriefSig(s)) + '">'
    + '<span class="msg-brief-ic" aria-hidden="true">' + icon("ai", 15) + '</span>'
    + '<div class="msg-brief-body"><div class="msg-brief-h"><b>' + esc(title) + '</b><span>' + esc(sub) + '</span></div>'
      + (jumpHTML ? '<div class="msg-brief-acts">' + jumpHTML + '</div>' : '')
      + '</div>'
    + '<div class="msg-brief-side"><button class="msg-brief-ai" type="button" data-msg-brief-ai>'
      + icon("ai", 12) + ' AI 解读</button>'
      + '<button class="msg-brief-hide" type="button" data-msg-brief-hide title="今天内不再显示这条摘要">今天不再提醒</button>'
      + '</div></div>';
}
function jumpMsgScope(filter, type){
  msgType = type || "";
  if(rt.alertTab === "notice" && (rt.noticeFilter || "all") === filter){
    renderMessagesPage();
    return;
  }
  setNoticeFilter(filter || "all");
  renderMessagesPage();
}
/* 到期计数与未读数可能晚于首次渲染到达：只换摘要条本身，不整页重绘，避免丢滚动位置 */
function refreshMsgBrief(){
  if(document.body.dataset.view !== "messages") return;
  if(sentMode || msgType || rt.alertTab === "due" || rt.noticeFilter === "mention") return;
  refreshStage1Digest();
  var box = $("messagesBody");
  if(!box) return;
  var el = box.querySelector(".msg-brief");
  var s = msgBriefStats();
  if(el && el.getAttribute("data-sig") === msgBriefSig(s)) return;
  var html = msgBriefHTML();
  if(!html){
    if(el) el.remove();
    var orphan = box.querySelector("#msgAiPanel");
    if(orphan) orphan.remove();
    syncMessageAiPanel();
    return;
  }
  if(el){
    el.outerHTML = html;
    if(!box.querySelector("#msgAiPanel")){
      var cur = box.querySelector(".msg-brief");
      if(cur) cur.insertAdjacentHTML("afterend", '<div id="msgAiPanel" class="msg-ai-host"></div>');
    }
    syncMessageAiPanel();
    return;
  }
  var layout = box.querySelector(".msg-layout");
  if(layout){
    layout.insertAdjacentHTML("beforebegin", html + '<div id="msgAiPanel" class="msg-ai-host"></div>');
    syncMessageAiPanel();
  }
}
var msgAiMod = null;
function ensureMessageAi(){
  ensureCss(["css/message-ai.css"]);
  if(msgAiMod) return Promise.resolve(msgAiMod);
  return import("./message-ai.js").then(function(m){ msgAiMod = m; return m; });
}
function syncMessageAiPanel(){
  if(!msgAiMod) return;
  msgAiMod.syncMessageAiPanel($("msgAiPanel"));
}
function openMsgBriefAI(){
  ensureMessageAi().then(function(m){
    m.openMessageAi();
    syncMessageAiPanel();
  }).catch(function(){
    toast("AI 解读暂时不可用，请稍后重试", "bad");
  });
}
function renderMessagesPage(){
  var box = $("messagesBody");
  if(!box) return;
  var view = box.closest(".view");
  if(view && !view.classList.contains("on")) return;
  syncMessagesPageHead();
  var unread = notifyState.unread || 0, mentions = notifyState.mentions || 0, total = notifyState.total || 0;
  var isDue = !sentMode && rt.alertTab === "due";
  var scopeLabel = sentMode ? "我发出的提及"
    : (isDue ? "到期事项" : (rt.noticeFilter === "unread" ? "未读消息" : (rt.noticeFilter === "mention" ? "提及我的消息" : "全部消息")));
  /* 类型筛选只在正文顶部一处：左栏再放一份同名按钮会让用户不确定哪处生效 */
  var dueCount = deadlineGroups.over.length + deadlineGroups.today.length + deadlineGroups.soon.length;
  var shown = isDue ? 0 : (sentMode ? sentState.items.length : msgPageItems().length);
  var body = sentMode
    ? sentListHTML()
    : (isDue ? dueGroupsHTML() : msgPageListHTML());
  /* 桌面由页头承担状态；手机页头收起，这里只留一行「未读 · 提及」与两个动作。
     铃铛口径收进 ?，不再用副标题长句重复计数 */
  var head = '<div class="msg-page-head">'
    + '<div class="msg-page-txt"><span class="msg-page-sub">'
      + (notifyState.error
        ? '<span class="msg-sub-text">通知暂时无法加载，请稍后重试</span>'
        : (unread
          ? '<span class="msg-unread"><i></i>未读 ' + unread + ' · 提及 ' + mentions + '</span>'
          : '<span class="msg-sub-text">已全部读完</span>') + caliberMarkHTML("messages.bell", false, "查看顶栏铃铛与未读口径"))
      + '</span></div>'
    + '<div class="manager-actions"><button class="btn sm" type="button" data-msg-prefs aria-label="通知偏好" title="通知偏好">'
      + icon("bell", 14) + '<span class="msg-act-label">通知偏好</span></button>'
      /* 没有未读时不摆一个永远点不动的按钮：页头已写明「已全部读完」 */
      + (unread > 0 && !notifyState.error ? '<button class="btn sm" type="button" data-ap-readall aria-label="全部标为已读" title="全部标为已读">'
        + icon("check", 14) + '<span class="msg-act-label">全部标为已读</span></button>' : '') + '</div></div>';
  var mainHead = sentMode
    ? sentMainHeadHTML()
    : '<div class="msg-main-head"><b>' + scopeLabel + '</b>'
      + (!isDue ? '<div class="msg-chips">' + msgTypeChips() + '</div>' : '<span class="msg-hint">逾期 / 今天到期 / 3 天内 · 点一条打开工作项</span>')
      + (!isDue ? '<span class="msg-hint">' + (rt.noticeFilter === "unread"
          ? "按时间倒序 · 同任务连续消息已合并"
          : "未读在前、已读在后 · 同任务连续消息已合并") + '</span>' : '') + '</div>';
  var foot = sentMode
    ? sentFootHTML()
    : (isDue ? ""
      : '<div class="msg-foot"><span>已显示 ' + shown + ' 条' + (notifyState.hasMore ? ' · 还有更多' : '')
        + ' · ' + (rt.noticeFilter === "unread" ? '标记已读后立即从「未读」移除' : '标记已读后立即移入「已读」') + '</span>'
        + (notifyState.hasMore ? '<button class="btn sm" type="button" data-ap-more>加载更多</button>' : '') + '</div>');
  /* 摘要只在「全部 / 未读」总览里出现：类型、提及或我发出的提及下用户已经收窄，
     再摆一份以当前列表回算的摘要会给出错误的全量感 */
  var brief = (isDue || sentMode || msgType || rt.noticeFilter === "mention") ? "" : msgBriefHTML();
  box.innerHTML = head
    + brief
    + (brief ? '<div id="msgAiPanel" class="msg-ai-host"></div>' : "")
    + '<div class="msg-layout"><aside class="msg-rail">'
    + '<div class="msg-rail-card"><div class="msg-rail-title">通知</div>'
      + msgRailItem('data-msg-filter', "all", "全部", total, !isDue && !sentMode && rt.noticeFilter === "all")
      + msgRailItem('data-msg-filter', "unread", "未读", unread, !isDue && !sentMode && rt.noticeFilter === "unread")
      + msgRailItem('data-msg-filter', "mention", "提及我", mentions, !isDue && !sentMode && rt.noticeFilter === "mention")
      + '<button class="msg-rail-item' + (sentMode ? " on" : "") + '" type="button" data-msg-sent aria-pressed="' + sentMode + '"><span>我发出的提及</span><span class="new">新</span></button>'
      + '</div>'
    + '<div class="msg-rail-card"><div class="msg-rail-title">到期</div>'
      + msgRailItem('data-msg-due', "", "到期事项", dueCount, isDue) + '</div>'
    + '<div class="msg-rail-note">提及是未读的子集，读过之后两边同时减少。</div>'
    + '<div class="msg-rail-note">「我发出的提及」按我发表的时间倒序，保留最近 ' + sentState.retainDays + ' 天；被 @ 人的未读 / 已读取自对方站内通知。</div>'
    + '</aside><section class="msg-pane">' + mainHead + '<div class="msg-list">' + body + '</div>' + foot + '</section></div>';
  syncMessageAiPanel();
  if(!(isDue || sentMode || msgType || rt.noticeFilter === "mention")) refreshStage1Digest();
  if(view) view.scrollTop = view.scrollTop || 0;
}
/* ---------- 我发出的提及：头部筛选 / 列表 / 展开 / 分页 ---------- */
var SENT_ICON = {
  task:'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 10h8M8 14h5"/></svg>',
  doc:'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h6M10 16h4"/></svg>',
  sheet:'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M4 9h16M4 14.5h16M10 4v16"/></svg>',
  demand:'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5h14v11H9l-4 3z"/><path d="M9 9h6M9 12h4"/></svg>',
  case:'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5.5 7 7.5 10.5 4M5 12l2 2 3.5-3.5M5 18.5l2 2 3.5-3.5"/><path d="M13 6h6M13 12.5h6M13 19h6"/></svg>',
  version:'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12 4 7.5"/></svg>'
};
var SENT_ARROW = '<svg width="11" height="11" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 10h11M11 5.5 15.5 10 11 14.5"/></svg>';
var SENT_EMPTY_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16v12H4z"/><path d="M4 8l8 5 8-5"/></svg>';
function sentKindLabel(kind){
  for(var i = 0; i < SENT_KINDS.length; i++) if(SENT_KINDS[i].key === kind) return SENT_KINDS[i].label;
  return "提及";
}
function sentAvatar(name){
  return avatarHTML(name || "?", "sm");
}
function sentPad(n){
  return n < 10 ? "0" + n : String(n);
}
function sentParseDate(v){
  if(!v) return null;
  if(Object.prototype.toString.call(v) === "[object Array]" && v.length >= 3){
    var d0 = new Date(Number(v[0]), Number(v[1]) - 1, Number(v[2]), Number(v[3] || 0), Number(v[4] || 0), Number(v[5] || 0));
    return isNaN(d0.getTime()) ? null : d0;
  }
  var d = new Date(String(v).replace(" ", "T"));
  return isNaN(d.getTime()) ? null : d;
}
function sentClock(v){
  var d = sentParseDate(v);
  if(!d) return String(v || "").substring(11, 16);
  return sentPad(d.getHours()) + ":" + sentPad(d.getMinutes());
}
function sentDayInfo(v){
  var d = sentParseDate(v);
  if(!d) return { main:"更早", md:"" };
  var md = sentPad(d.getMonth() + 1) + "-" + sentPad(d.getDate());
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  var diff = Math.round((today - day) / 86400000);
  if(diff <= 0) return { main:"今天", md:md };
  if(diff === 1) return { main:"昨天", md:md };
  return { main: d.getFullYear() === now.getFullYear() ? md : d.getFullYear() + "-" + md, md:"" };
}
function sentDateTime(v){
  var d = sentParseDate(v);
  if(!d) return "";
  return sentPad(d.getMonth() + 1) + "-" + sentPad(d.getDate()) + " " + sentPad(d.getHours()) + ":" + sentPad(d.getMinutes());
}
function sentEscReg(s){
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
/* 正文里的 @ 用主色高亮；只高亮这条记录真实的被 @ 人，避免把邮箱之类误当提及 */
function sentInlineAt(text, recipients){
  var html = esc(text == null ? "" : text);
  var names = [];
  (recipients || []).forEach(function(r){
    if(!r || !r.name) return;
    var n = esc(r.name);
    if(names.indexOf(n) < 0) names.push(n);
  });
  names.sort(function(a, b){ return b.length - a.length; });
  if(!names.length) return html;
  var re = new RegExp("@(?:" + names.map(sentEscReg).join("|") + ")", "g");
  return html.replace(re, function(m){ return '<span class="at">' + m + '</span>'; });
}
function sentStateLabel(st){
  if(st === "unread") return '<span class="msent-st unread">未读</span>';
  if(st === "read") return '<span class="msent-st read">已读</span>';
  return '<span class="msent-st none" title="通知已过保留期或未生成">—</span>';
}
function sentMainHeadHTML(){
  var counts = sentState.typeCounts || {};
  var chips = [{ key:"", label:"全部" }].concat(SENT_KINDS).map(function(c){
    var n = Number(counts[c.key || "all"]) || 0;
    var on = sentState.kind === c.key;
    return '<button class="msent-chip' + (on ? " on" : "") + '" type="button" data-msent-kind="' + esc(c.key) + '" aria-pressed="' + on + '">'
      + '<span class="cdot"></span>' + esc(c.label) + '<span class="n">' + n + '</span></button>';
  }).join("");
  var people = sentState.people || [];
  var opts = '<option value="">被 @ 的人：全部</option>';
  var found = !sentState.recipientId;
  people.forEach(function(p){
    if(!p || !p.id) return;
    if(p.id === sentState.recipientId) found = true;
    opts += '<option value="' + esc(p.id) + '"' + (p.id === sentState.recipientId ? " selected" : "") + '>被 @ 的人：' + esc(p.name || p.id) + '</option>';
  });
  /* 类型切换后被 @ 人列表可能不再包含当前选中项：先保留选项，加载结果回来再决定是否复位 */
  if(sentState.recipientId && !found){
    opts += '<option value="' + esc(sentState.recipientId) + '" selected>被 @ 的人：' + esc(sentState.recipientId) + '</option>';
  }
  return '<div class="msg-main-head"><b>我发出的提及</b>'
    + '<div class="msent-chips" role="group" aria-label="按对象类型筛选">' + chips + '</div>'
    + '<select class="msent-person-filter" data-msent-person aria-label="按被 @ 的人筛选">' + opts + '</select>'
    + '<span class="msg-hint" style="margin-left:0">按发表时间倒序 · 点一条展开原评论</span></div>';
}
function sentFootHTML(){
  var n = sentState.items.length, total = sentState.total || n;
  var text = "已显示 " + n + " 条 · 保留最近 " + sentState.retainDays + " 天" + (n < total ? "（共 " + total + " 条）" : "");
  return '<div class="msg-foot"><span>' + esc(text) + '</span>'
    + (sentState.hasMore ? '<button class="btn sm" type="button" data-msent-more' + (sentState.loading ? ' disabled' : '') + '>'
      + (sentState.loading ? "加载中…" : "加载更多") + '</button>' : '')
    + '</div>';
}
function sentErrorHTML(){
  return '<div class="ap-empty" role="alert">' + icon("alertCircle", 22)
    + '<div style="margin-top:6px">无法加载我发出的提及</div>'
    + '<div class="ap-empty-sub">网络异常，请稍后重试</div>'
    + '<button class="btn sm" type="button" data-msent-retry style="margin-top:10px">重试</button></div>';
}
function sentRowHTML(it){
  var open = !!sentState.expanded[it.id];
  var recipients = it.recipients || [];
  var kind = it.kind || "doc";
  var who = recipients.map(function(r){
    return '<span class="msent-person">' + sentAvatar(r.name) + esc(r.name) + sentStateLabel(r.state) + '</span>';
  }).join("");
  var html = '<div class="msent-row' + (open ? " open" : "") + '">'
    + '<div class="msent-head" role="button" tabindex="0" aria-expanded="' + open + '" data-msent-toggle="' + esc(it.id) + '">'
      + '<span class="msent-ico k-' + esc(kind) + '">' + (SENT_ICON[kind] || SENT_ICON.doc) + '</span>'
      + '<div class="msent-main">'
        + '<div class="msent-top"><span class="msent-kind k-' + esc(kind) + '">' + esc(sentKindLabel(kind)) + '</span>'
          + '<span class="msent-obj">' + esc(it.objectTitle || "") + '</span>'
          + (it.location ? '<span class="msent-where">· ' + esc(it.location) + '</span>' : '') + '</div>'
        + '<p class="msent-excerpt">' + sentInlineAt(it.content, recipients) + '</p>'
        + '<div class="msent-who"><span class="msent-who-k">被 @</span>' + who + '</div>'
      + '</div>'
      + '<div class="msent-side"><div class="msent-time">' + esc(sentClock(it.createdAt)) + '</div>'
        + '<button class="msent-open" type="button" data-msent-jump="' + esc(it.id) + '" data-msent-target="comment">打开原评论 ' + SENT_ARROW + '</button></div>'
    + '</div>';
  if(open){
    var receivers = recipients.map(function(r){
      return '<span class="msent-recv-chip">' + sentAvatar(r.name) + esc(r.name) + sentStateLabel(r.state) + '</span>';
    }).join("");
    var actions = it.commentDeleted
      ? '<span class="msent-deleted">原评论已删除</span>'
      : '<button class="btn sm primary" type="button" data-msent-jump="' + esc(it.id) + '" data-msent-target="comment">打开原评论</button>';
    actions += '<button class="btn sm" type="button" data-msent-jump="' + esc(it.id) + '" data-msent-target="object">打开所在对象</button>'
      + '<span class="msent-note">未读 / 已读取自对方站内通知；读过即变为已读</span>';
    var me = (rt.currentUser && (rt.currentUser.displayName || rt.currentUser.username)) || "我";
    html += '<div class="msent-detail"><div class="msent-detail-inner">'
      + '<div class="msent-quote">'
        + '<div class="msent-q-head">' + sentAvatar(me) + '<b>' + esc(me) + '</b><span>我 · ' + esc(sentDateTime(it.createdAt)) + ' 发表</span></div>'
        + '<div class="msent-q-body">' + sentInlineAt(it.content, recipients) + '</div>'
      + '</div>'
      + '<div class="msent-receivers"><span>被 @ 的人</span>' + receivers + '</div>'
      + '<div class="msent-actions">' + actions + '</div>'
    + '</div></div>';
  }
  return html + '</div>';
}
function sentListHTML(){
  if(sentState.loading && !sentState.items.length) return UI.skeletonRows(5);
  if(!sentState.items.length){
    if(sentState.error) return sentErrorHTML();
    var filtered = !!(sentState.kind || sentState.recipientId);
    return '<div class="msent-empty"><div class="e-ico">' + SENT_EMPTY_ICON + '</div>'
      + '<b>' + (filtered ? "当前筛选下没有我发出的提及" : "还没有发出过 @ 提及") + '</b>'
      + '<p>' + (filtered ? "换个对象类型或被 @ 的人再试试。" : "在评论里 @ 同事后，会在这里留下记录，方便回头找到那条讨论。") + '</p></div>';
  }
  var html = "", lastDay = "";
  sentState.items.forEach(function(it){
    var info = sentDayInfo(it.createdAt);
    var dayKey = info.main + "|" + info.md;
    if(dayKey !== lastDay){
      lastDay = dayKey;
      html += '<div class="msent-day"><span>' + esc(info.main) + '</span>' + (info.md ? '<em>' + esc(info.md) + '</em>' : '') + '</div>';
    }
    html += sentRowHTML(it);
  });
  return html;
}
function sentPersonKnown(people, id){
  for(var i = 0; i < (people || []).length; i++){
    if(people[i] && people[i].id === id) return true;
  }
  return false;
}
function loadSentMentions(opts){
  opts = opts || {};
  var append = !!opts.more && sentState.items.length > 0;
  if(append && sentState.loading) return Promise.resolve();
  var req = ++sentState.seq;
  sentState.loading = true;
  if(!append) sentState.error = false;
  renderMessagesPage();
  var ws = window.CURRENT_WORKSPACE || (rt.currentWs && rt.currentWs.id) || "";
  var params = {
    workspace: ws,
    offset: append ? sentState.items.length : 0,
    limit: SENT_PAGE_SIZE
  };
  if(sentState.kind) params.kind = sentState.kind;
  if(sentState.recipientId) params.recipientId = sentState.recipientId;
  return API.getGlobal("/api/notifications/sent-mentions", params).then(function(d){
    if(req !== sentState.seq) return;
    sentState.loading = false;
    sentState.error = false;
    var rows = (d && d.items) || [];
    var people = (d && d.people) || [];
    sentState.people = people;
    if(d && typeof d.retainDays === "number") sentState.retainDays = d.retainDays;
    /* 类型切换后当前被 @ 人已不在可选范围：复位成「全部」再拉一次，避免筛选条与列表对不上 */
    if(!append && sentState.recipientId && !sentPersonKnown(people, sentState.recipientId)){
      sentState.recipientId = "";
      sentState.items = [];
      sentState.expanded = {};
      loadSentMentions();
      return;
    }
    sentState.items = append ? sentState.items.concat(rows) : rows;
    sentState.hasMore = !!(d && d.hasMore) && rows.length > 0;
    sentState.total = d && typeof d.total === "number" ? d.total : sentState.items.length;
    sentState.typeCounts = d && d.typeCounts ? d.typeCounts : null;
    renderMessagesPage();
  }).catch(function(){
    if(req !== sentState.seq) return;
    sentState.loading = false;
    if(append){
      renderMessagesPage();
      toast("更多提及加载失败，请稍后重试", "warn");
      return;
    }
    if(sentState.items.length){
      renderMessagesPage();
      toast("我发出的提及刷新失败，当前显示上次加载的内容", "warn");
      return;
    }
    sentState.error = true;
    sentState.hasMore = false;
    sentState.typeCounts = null;
    sentState.people = [];
    renderMessagesPage();
  });
}
function openSentMentions(){
  if(rt.alertTab !== "notice"){
    rt.alertTab = "notice";
    try{ localStorage.setItem("ds.alertTab", "notice"); }catch(e){ /* 受限环境忽略 */ }
  }
  sentMode = true;
  msgType = "";
  sentState.error = false;
  renderMessagesPage();
  loadSentMentions();
}
function sentItemById(id){
  var items = sentState.items || [];
  for(var i = 0; i < items.length; i++) if(String(items[i].id) === String(id)) return items[i];
  return null;
}
function openSentMention(it, objectOnly){
  if(!it) return;
  if(!objectOnly && it.commentDeleted){
    toast("原评论已删除，记录仍保留在「我发出的提及」", "warn");
    return;
  }
  var refKind = it.refKind || it.kind;
  var refId = it.refId;
  if(!refKind || !refId){ toast("缺少关联对象，无法定位", "warn"); return; }
  var isComment = !!it.refSubId;
  if(!objectOnly && isComment){
    if(refKind === "task"){ routeNotificationLink("task", refId); return; }
    if(refKind === "doc"){ routeNotificationLink("doc", refId, "task_comment", it.refSubId); return; }
    if(refKind === "version"){ routeNotificationLink("version", refId, "task_comment", it.refSubId); return; }
    routeNotificationLink(refKind, refId, "task_comment", it.refSubId);
    return;
  }
  if(refKind === "version"){ routeNotificationLink("version", refId, "version_scope", ""); return; }
  routeNotificationLink(refKind, refId);
}
function handleNoticeChange(e){
  var sel = e.target && e.target.closest ? e.target.closest("[data-msent-person]") : null;
  if(!sel) return;
  var v = sel.value || "";
  if(v === sentState.recipientId) return;
  sentState.recipientId = v;
  sentState.items = [];
  sentState.expanded = {};
  sentState.error = false;
  renderMessagesPage();
  loadSentMentions();
}
function handleNoticeKeydown(e){
  if(e.key !== "Enter" && e.key !== " ") return;
  var t = e.target && e.target.closest ? e.target.closest("[data-msent-toggle]") : null;
  if(!t) return;
  e.preventDefault();
  var id = t.getAttribute("data-msent-toggle");
  sentState.expanded[id] = !sentState.expanded[id];
  renderMessagesPage();
  var again = document.querySelector('[data-msent-toggle="' + String(id).replace(/["\\]/g, "") + '"]');
  if(again) again.focus();
}
function refreshStage1Digest(){
  ensureCss(["css/ai-stage1.css", "css/ai-stage2.css"]).then(function(){
    return import("./ai-stage1.js");
  }).then(function(m){
    if(m && m.renderMessageDigest) m.renderMessageDigest();
  }).catch(function(){ /* 未读摘要是增强模块，失败不影响消息列表 */ });
}
function enterMessagesView(){
  renderMessagesPage();
  loadUnread(true);
  loadDeadlineGroups();
  if(sentMode) loadSentMentions();
  else loadAlertPanel();
}
/* 未读数变化时只同步页头按钮状态，避免整页重绘导致消息页滚动位置丢失 */
function syncMessagesReadAllButton(){
  var btns = document.querySelectorAll("#messagesBody [data-ap-readall], #pageActions [data-ap-readall]");
  btns.forEach(function(btn){ btn.disabled = (notifyState.unread || 0) <= 0; });
  syncMessagesPageHead();
}
function togglePlanWatch(btn){
  var planId = btn.getAttribute("data-apn-watch");
  if(!planId || btn.disabled) return;
  var watching = notifyState.watch[planId] === true;
  var url = "/api/release-plans/" + encodeURIComponent(planId) + "/watch";
  btn.disabled = true;
  (watching ? API.del(url) : API.post(url)).then(function(rs){
    notifyState.watch[planId] = !!(rs && rs.watching);
    /* 同一计划的预处理通知可能有多条，状态要一起回填 */
    document.querySelectorAll("[data-apn-watch]").forEach(function(b){
      if(b.getAttribute("data-apn-watch") !== planId) return;
      b.disabled = false;
      b.textContent = notifyState.watch[planId] ? "已关注" : "关注";
    });
    toast(notifyState.watch[planId] ? "已关注该发布计划，改期、范围变化和发布日会提醒你" : "已取消关注", "fs");
  }).catch(function(ex){
    btn.disabled = false;
    toast(ex.message || "关注操作失败，请重试", "bad");
  });
}
/* 接收本轮版本提测：只代表认领，不代表开始或完成测试；服务端幂等，重复点不会出错 */
function receiveSubmissionNotice(submissionId, btn){
  if(!submissionId || (btn && btn.disabled)) return;
  var old = btn ? btn.textContent : "";
  if(btn){ btn.disabled = true; btn.textContent = "接收中…"; }
  API.post("/api/test-submissions/" + encodeURIComponent(submissionId) + "/receive").then(function(){
    notifyState.received[submissionId] = true;
    /* 服务端已按该单把站内提醒标为已读：本地同步未读数与条目状态，不必等轮询 */
    var marked = 0, types = [];
    notifyState.items.forEach(function(n){
      if(n.refKind === "version_test_submission" && n.refId === submissionId && !n.readAt){
        n.readAt = new Date().toISOString();
        marked++;
        types.push(n.type);
      }
    });
    if(marked > 0){
      invalidateNotifications();
      dropUnreadTypeCounts(types);
      notifyState.unread = Math.max(0, notifyState.unread - marked);
      renderBellBadge();
      updateBellTitle();
      renderAlertPanel();
    }
    loadUnread(true);
    toast("已接收本轮提测，可在版本「测试」页签查看范围", "fs");
  }).catch(function(ex){
    if(btn){ btn.disabled = false; btn.textContent = old || "接收"; }
    toast(ex.message || "接收失败，请稍后重试", "bad");
  });
}
function handleNoticeClick(e){
  /* 我发出的提及：左栏入口 / 类型筛选 / 分页 / 展开 / 跳转 */
  if(e.target.closest("[data-msg-sent]")){
    openSentMentions();
    return;
  }
  var sentKindBtn = e.target.closest("[data-msent-kind]");
  if(sentKindBtn){
    var nk = sentKindBtn.getAttribute("data-msent-kind") || "";
    if(nk === sentState.kind) return;
    sentState.kind = nk;
    sentState.items = [];
    sentState.expanded = {};
    sentState.error = false;
    loadSentMentions();
    return;
  }
  if(e.target.closest("[data-msent-more]")){
    loadSentMentions({more:true});
    return;
  }
  if(e.target.closest("[data-msent-retry]")){
    loadSentMentions();
    return;
  }
  var sentJump = e.target.closest("[data-msent-jump]");
  if(sentJump){
    e.stopPropagation();
    openSentMention(sentItemById(sentJump.getAttribute("data-msent-jump")),
      sentJump.getAttribute("data-msent-target") === "object");
    return;
  }
  var sentTog = e.target.closest("[data-msent-toggle]");
  if(sentTog){
    var sid = sentTog.getAttribute("data-msent-toggle");
    sentState.expanded[sid] = !sentState.expanded[sid];
    renderMessagesPage();
    return;
  }
  /* 消息摘要：跳范围 / 打开 AI 解读 / 今天不再提醒 */
  if(e.target.closest("[data-msg-brief-hide]")){
    hideMsgBrief();
    renderMessagesPage();
    return;
  }
  if(e.target.closest("[data-msg-brief-ai]")){
    openMsgBriefAI();
    return;
  }
  var briefDue = e.target.closest("[data-msg-brief-due]");
  if(briefDue){
    setAlertTab("due");
    return;
  }
  var briefJump = e.target.closest("[data-msg-brief-jump]");
  if(briefJump){
    jumpMsgScope(briefJump.getAttribute("data-msg-brief-jump"), briefJump.getAttribute("data-msg-brief-type") || "");
    return;
  }
  if(e.target.closest("[data-ap-more]")){
    loadNoticeList({more:true});
    return;
  }
  if(e.target.closest("[data-ap-retry]")){
    loadAlertPanel();
    return;
  }
  /* 条目动作：展开正文 / 关注计划，都不触发整行跳转 */
  var expandBtn = e.target.closest("[data-apn-expand]");
  if(expandBtn){
    var row = expandBtn.closest("[data-apn-row]");
    var open = row ? !row.classList.contains("is-expanded") : true;
    if(row){
      row.classList.toggle("is-expanded", open);
      var nid = row.getAttribute("data-apn-row");
      if(nid) notifyState.expanded[nid] = open;
    }
    expandBtn.setAttribute("aria-expanded", open ? "true" : "false");
    expandBtn.textContent = open ? "收起" : "展开";
    return;
  }
  var watchBtn = e.target.closest("[data-apn-watch]");
  if(watchBtn){
    togglePlanWatch(watchBtn);
    return;
  }
  var menuBtn = e.target.closest("[data-apn-menu]");
  if(menuBtn){
    openNoticeActionMenu(menuBtn);
    return;
  }
  var recvBtn = e.target.closest("[data-apn-recv]");
  if(recvBtn){
    receiveSubmissionNotice(recvBtn.getAttribute("data-apn-recv"), recvBtn);
    return;
  }
  /* 通知筛选：全部 / 未读 / 提及 */
  var filterBtn = e.target.closest("[data-ap-filter]");
  if(filterBtn){
    setNoticeFilter(filterBtn.dataset.apFilter);
    return;
  }
  /* 消息页左栏：范围 / 类型 / 到期事项 */
  var scopeBtn = e.target.closest("[data-msg-filter]");
  if(scopeBtn){
    setNoticeFilter(scopeBtn.dataset.msgFilter);
    return;
  }
  var typeBtn = e.target.closest("[data-msg-type]");
  if(typeBtn){
    msgType = typeBtn.dataset.msgType || "";
    renderMessagesPage();
    return;
  }
  if(e.target.closest("[data-msg-due]")){
    setAlertTab("due");
    return;
  }
  if(e.target.closest("[data-msg-prefs]")){
    window.dispatchEvent(new CustomEvent("ds:route-go", {detail:{view:"profile"}}));
    return;
  }
  /* 顶部 tab：通知 / 到期事项 */
  var tabBtn = e.target.closest("[data-ap-tab]");
  if(tabBtn){
    setAlertTab(tabBtn.dataset.apTab);
    return;
  }
  /* 完整消息页入口：面板与消息页共用同一份数据，路由由 router 统一处理 */
  if(e.target.closest("[data-ap-all]")){
    UI.closeAllPops();
    window.dispatchEvent(new CustomEvent("ds:route-go", {detail:{view:"messages"}}));
    return;
  }
  /* 全部标为已读 */
  if(e.target.closest("[data-ap-readall]")){
    invalidateNotifications();
    API.postGlobal("/api/notifications/read-all").then(function(){
      notifyState.items.forEach(function(x){ if(!x.readAt) x.readAt = new Date().toISOString(); });
      notifyState.unread = 0;
      notifyState.mentions = 0;
      /* 未读筛选下类型计数归零；其他筛选仍含已读，计数不变 */
      if(rt.noticeFilter === "unread") notifyState.typeCounts = {};
      renderBellBadge(); updateBellTitle(); renderAlertPanel();
      loadAlertPanel();
      loadUnread(true);
      toast("已全部标为已读", "fs");
    }).catch(function(ex){
      loadAlertPanel();
      loadUnread(true);
      toast(ex.message || "操作失败", "bad");
    });
    return;
  }
  /* 通知项：标记已读 + 打开关联任务 */
  var apn = e.target.closest("[data-apn]");
  if(apn){
    UI.closeAllPops();
    openFromNotification(apn.dataset);
    return;
  }
  var t = e.target.closest("[data-ap-task]");
  if(t){
    UI.closeAllPops();
    var taskId = t.dataset.apTask;
    /* 动态引入，避免 notifications ↔ task-drawer ↔ router 的静态循环依赖 */
    import("./task-actions.js").then(function(m){ m.openTaskById(taskId); });
    return;
  }
  if(e.target.closest("[data-ap-test]")){
    UI.closeAllPops();
    import("../views/settings.js").then(function(){
      var b = $("btnNotifyTest");
      if(b) b.click();
    }).catch(function(){ toast("请在「设置 · 通知与集成」中测试推送", "warn"); });
  }
}
function noticeFilterHTML(){
  /* 计数只给「读完能归零」的行动量：未读与未读提及。
     「全部」是保留期内的历史库存，标记已读也不会让它变小，显示数字反而会被读成待办量，故只留标签。
     计数来自服务端全量统计；列表只返回当前筛选的一页，不能拿列表长度当计数。 */
  var unread = notifyState.unread || 0;
  var mentions = notifyState.mentions || 0;
  function tab(key, label, n){
    return '<button class="ap-filter" type="button" data-ap-filter="' + key + '" aria-pressed="' + (rt.noticeFilter === key) + '">'
      + label + (n ? '<span class="n">' + (n > 99 ? "99+" : n) + '</span>' : '') + '</button>';
  }
  return '<div class="ap-filters" role="group" aria-label="通知筛选">'
    + tab("all", "全部") + tab("unread", "未读", unread) + tab("mention", "提及", mentions)
    + '</div>';
}
function dayKey(v){
  var s = String(v || "");
  return s.length >= 10 ? s.slice(0, 10) : "";
}
function dayLabel(key){
  if(!key) return "更早";
  var d = new Date(key + "T00:00:00");
  if(isNaN(d.getTime())) return key;
  function p(n){ return n < 10 ? "0" + n : String(n); }
  var md = p(d.getMonth() + 1) + "-" + p(d.getDate());
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var diff = Math.round((today - d) / 86400000);
  if(diff <= 0) return "今天 · " + md;
  if(diff === 1) return "昨天 · " + md;
  return d.getFullYear() === now.getFullYear() ? md : key;
}
function noticeListHTML(){
  if(notifyState.loading && !notifyState.items.length) return UI.skeletonRows(4);
  if(!notifyState.items.length){
    if(notifyState.error) return noticeErrorHTML();
    var dueSub = "工作项到点提醒、评论与指派都会出现在这里";
    var c = state.board ? state.board.counts : null;
    if(c && (c.over || c.today)){
      dueSub = "另有 " + (c.over || 0) + " 项逾期、" + (c.today || 0) + " 项今天到期，切换到「到期事项」查看";
    }
    return '<div class="ap-empty">' + icon("checkCircle", 22) +
      '<div style="margin-top:6px">还没有通知</div>' +
      '<div class="ap-empty-sub">' + dueSub + '</div></div>';
  }
  var items = msgFilteredItems();
  if(!items.length){
    return '<div class="ap-empty">' + icon("checkCircle", 22) +
      '<div style="margin-top:6px">' + (rt.noticeFilter === "mention" ? "没有 @ 到我的通知" : "没有未读通知") + '</div>' +
      '<div class="ap-empty-sub">切换「全部」查看历史通知</div></div>';
  }
  /* 「已读」是历史，数字既不指向待办也清不掉，标题只作分区用；与消息页共用同一分段口径 */
  var html = noticeSplitHTML(items);
  if(notifyState.hasMore){
    html += '<div class="ap-more"><button class="btn sm block" type="button" data-ap-more>加载更多</button></div>';
  }
  return html;
}
/* 连续的同任务 + 同类型通知合并为一条：避免一次编辑/关注刷出十几条近似消息；再按自然日分组 */
function noticeGroupsHTML(items){
  var groups = [];
  items.forEach(function(x){
    var last = groups[groups.length - 1];
    if(last && x.refTaskId && last.lead.refTaskId === x.refTaskId && last.lead.type === x.type){
      last.items.push(x);
      return;
    }
    groups.push({lead:x, items:[x]});
  });
  var html = "", day = null;
  groups.forEach(function(g){
    var k = dayKey(g.lead.createdAt);
    if(k !== day){
      day = k;
      html += '<div class="ap-day">' + esc(dayLabel(k)) + '</div>';
    }
    html += noticeItemHTML(g);
  });
  return html;
}
function clockOf(v){
  var s = String(v || "").replace(" ", "T");
  var d = new Date(s);
  if(isNaN(d.getTime())) return "";
  function p(n){ return n < 10 ? "0" + n : String(n); }
  var now = new Date();
  return d.toDateString() === now.toDateString() ? p(d.getHours()) + ":" + p(d.getMinutes()) : (p(d.getMonth() + 1) + "-" + p(d.getDate()));
}
/* 列表徽标用类型字而非线图标：一列消息扫下来能直接分辨「提及 / 评论 / 文档 / 发布」 */
var NOTIFY_CHAR = {
  task_mention:"提", task_comment:"评", task_remind:"提", task_due:"期",
  task_assigned:"派", task_watch:"关", task_updated:"改", manager_nudge:"催",
  doc_changed:"文", demand_status:"需", demand_watch:"需",
  version_released:"发", version_scope:"版", version_remind:"醒", version_overdue:"期",
  version_deleted:"发", branch_status:"支",
  release_prep:"备", release_watch:"关",
  weekly_report:"报", version_report:"报",
  version_test_submission:"测",
  milestone_confirm:"碑", milestone_due:"碑", milestone_overdue:"期",
  scheduled_reminder:"醒",
  watch_digest:"关",
  case_review:"评",
  project_access:"权", member_role:"人", member_removed:"人"
};
function notifyChar(type){
  return NOTIFY_CHAR[type] || (String(type || "").indexOf("test") === 0 ? "测" : "通");
}
/* 通知能直接设为提醒的对象：任务走 refTaskId，其余按 refKind；跨空间的通知不铺入口 */
var REMIND_KINDS = { task: "task", demand: "demand", doc: "doc", version: "version", test_plan: "test_plan" };
function remindTargetOf(x){
  var kind = x.refTaskId ? "task" : x.refKind;
  var id = x.refTaskId || x.refId;
  var type = REMIND_KINDS[kind];
  if(!type || !id) return null;
  if(x.workspaceId && !(rt.currentWs && x.workspaceId === rt.currentWs.id)) return null;
  return { type: type, id: id };
}
/* 通知行「⋯」：标记已读 / 提醒我（复用对象提醒浮层）/ 打开对象，不改变整行点击的跳转行为 */
function openNoticeActionMenu(btn){
  var model = noticeModels[btn.getAttribute("data-apn-menu")];
  if(!model) return;
  var x = model.x;
  var target = remindTargetOf(x);
  var canOpen = !!(x.refTaskId || (x.type !== "member_removed" && x.refKind && x.refId));
  var ids = String(model.ids || "").split(",").map(Number).filter(function(n){ return n > 0; });
  var anyUnread = ids.some(function(nid){
    return notifyState.items.some(function(n){ return n.id === nid && !n.readAt; });
  });
  var html = '';
  /* 稍后 1 天：现在不处理，也不标已读；明天同一时间这条再浮回通知中心与角标 */
  html += '<button class="menu-item" type="button" data-nact="snooze" title="明天同一时间再把这条提上来">'
    + icon("clock", 14) + '稍后 1 天</button>';
  if(anyUnread) html += '<button class="menu-item" type="button" data-nact="read">' + icon("check", 14) + '标记已读</button>';
  if(target) html += '<button class="menu-item" type="button" data-nact="remind">' + icon("clock", 14) + '提醒我</button>';
  if(canOpen) html += '<button class="menu-item" type="button" data-nact="open">' + icon("extlink", 14) + '打开对象</button>';
  var el = document.createElement("div");
  el.className = "menu";
  el.innerHTML = html;
  el.addEventListener("click", function(e){
    var b = e.target.closest("[data-nact]");
    if(!b) return;
    /* 稍后 1 天：只藏这条，不标已读；到点后服务端列表自动放回并恢复未读角标 */
    if(b.dataset.nact === "snooze"){
      closeMenu(true);
      snoozeNotices(ids);
      return;
    }
    /* 标记已读不跳转：只收起菜单，通知面板留在原位，读完还能接着看下一条 */
    if(b.dataset.nact === "read"){
      closeMenu(true);
      markNoticesRead(ids);
      toast("已标记为已读", "fs");
      return;
    }
    UI.closeAllPops();
    if(b.dataset.nact === "remind"){
      openReminderModal({ objectType: target.type, objectId: target.id, objectTitle: x.title });
      return;
    }
    openFromNotification({
      apn: String(x.id), apnIds: model.ids,
      apnTask: x.refTaskId || "", apnKind: x.refKind || "", apnRef: x.refId || "",
      apnSub: x.refSubId || "", apnWs: x.workspaceId || ""
    });
  });
  /* keep：菜单挂在已打开的通知面板上，不要把父面板一起收掉 */
  var closeMenu = UI.openPop(el, btn, { keep: true, onClose: function(){ el.remove(); } });
}
function noticeItemHTML(g){
  var x = g.lead;
  var count = g.items.length;
  var ids = g.items.map(function(n){ return n.id; }).join(",");
  var expanded = !!notifyState.expanded[x.id];
  var meta = [];
  if(count > 1) meta.push("共 " + count + " 条同类通知");
  if(x.type === "release_prep" && x.refOwnerName) meta.push("计划负责人 " + x.refOwnerName);
  if(x.workspaceName) meta.push(x.workspaceName);
  /* 动作与整行点击分离：动作按钮不能嵌在跳转按钮里，否则键盘与读屏会把两个操作混成一个 */
  var acts = "";
  if(EXPANDABLE_TYPES[x.type]){
    acts += '<button class="apn-act" type="button" data-apn-expand aria-expanded="' + (expanded ? "true" : "false") + '">'
      + (expanded ? "收起" : "展开") + '</button>';
  }
  /* 版本提测：未读提醒上直接给「接收」；接收后服务端会把这条站内信标为已读，按钮随之消失 */
  if(x.type === "version_test_submission" && x.refKind === "version_test_submission" && x.refId && !x.readAt){
    acts += '<button class="apn-act" type="button" data-apn-recv="' + esc(x.refId) + '">接收</button>';
  }
  var canOpen = !!(x.refTaskId || (x.type !== "member_removed" && x.refKind && x.refId));
  noticeModels[x.id] = { x: x, ids: ids };
  var watchable = x.type === "release_prep" && x.refKind === "release_plan" && x.refId
    && rt.currentWs && x.workspaceId === rt.currentWs.id;
  var watching = watchable ? notifyState.watch[x.refId] : undefined;
  if(watchable && watching !== undefined){
    acts += '<button class="apn-act" type="button" data-apn-watch="' + esc(x.refId) + '">'
      + (watching ? "已关注" : "关注") + '</button>';
  }
  return '<div class="apn' + (x.readAt ? "" : " unread") + (expanded ? " is-expanded" : "") + '" data-apn-row="' + esc(x.id) + '">' +
    '<button class="apn-hit" type="button"' +
    ' data-apn="' + esc(x.id) + '" data-apn-ids="' + esc(ids) + '"' +
    (isTaskRef(x.type) && x.refTaskId ? ' data-apn-task="' + esc(x.refTaskId) + '"' : "") +
    /* 评论类通知（需求/文档/用例评论）沿用 task_comment 类型但没有 refTaskId，靠 refKind/refId 定位：
       不能按类型一刀切排除，否则点击后没有跳转目标。 */
    (!x.refTaskId && x.type !== "member_removed" && x.refKind && x.refId
      ? ' data-apn-kind="' + esc(x.refKind) + '" data-apn-ref="' + esc(x.refId) + '"'
        + (x.refSubId ? ' data-apn-sub="' + esc(x.refSubId) + '"' : "") : "") +
    (x.workspaceId ? ' data-apn-ws="' + esc(x.workspaceId) + '"' : "") +
    ' title="' + esc(x.title) + '">' +
    '<span class="apn-ic">' + esc(notifyChar(x.type)) + '</span>' +
    '<span class="apn-main">' +
      '<span class="apn-title">' + esc(x.title) +
        (count > 1 ? ' <span class="apn-count">×' + count + '</span>' : "") + '</span>' +
      /* 正文由后端按纯文本拼行；空行在只显示两行的列表里会白占一行，先折成单换行 */
      (x.body ? '<span class="apn-body">' + esc(String(x.body).replace(/\n{2,}/g, "\n")) + '</span>' : "") +
      (meta.length ? '<span class="apn-meta">' + esc(meta.join(" · ")) + '</span>' : "") +
    '</span>' +
    (x.readAt ? "" : '<i class="apn-dot"></i>') +
    '</button>' +
    '<span class="apn-side">' +
      '<span class="apn-time">' + esc(clockOf(x.createdAt)) + '</span>' +
      /* 菜单恒有「稍后 1 天」：没有关联对象或提醒目标的通知也能延后处理 */
      '<button class="apn-more" type="button" data-apn-menu="' + esc(x.id) + '" aria-label="更多操作" aria-haspopup="menu" aria-expanded="false" title="更多操作">' + icon("more", 15) + '</button>' +
    '</span>' +
    (acts ? '<div class="apn-acts">' + acts + '</div>' : "") +
  '</div>';
}
function dueGroupsHTML(){
  var g = deadlineGroups;
  var allFailed = deadlineFailed.over && deadlineFailed.today && deadlineFailed.soon;
  if(allFailed) return noticeErrorHTML("无法获取到期事项");
  var total = g.over.length + g.today.length + g.soon.length;
  var anyFailed = deadlineFailed.over || deadlineFailed.today || deadlineFailed.soon;
  var html = "";
  function group(cls, label, list, failed){
    if(failed){
      html += '<div class="ap-group ' + cls + '"><div class="ap-glabel"><i></i>' + label + '</div>' +
        '<button class="ap-item ap-item-fail" type="button" data-ap-retry>' +
        '<span class="apt">无法获取 ' + label + '，点击重试</span></button></div>';
      return;
    }
    if(!list.length) return;
    html += '<div class="ap-group ' + cls + '"><div class="ap-glabel"><i></i>' + label + ' ' + list.length + '</div>';
    list.forEach(function(t){
      html += '<button class="ap-item" type="button" data-ap-task="' + esc(t.id) + '">' +
        priTagHTML(t.priority) +
        '<span class="apt">' + esc(t.title) + '</span>' +
        '<span class="' + (cls === "over" ? "meta over" : (cls === "today" ? "meta today" : "meta ok")) + '">' + esc(dueText(t)) + '</span>' +
      '</button>';
    });
    html += '</div>';
  }
  group("over","已逾期", g.over, deadlineFailed.over);
  group("today","今天到期", g.today, deadlineFailed.today);
  group("soon","3 天内", g.soon, deadlineFailed.soon);
  if(!total && anyFailed){
    html += '<div class="ap-item-fail-note">部分提醒加载失败，数字可能偏少</div>';
  }
  if(!total && !anyFailed){
    html += '<div class="ap-empty">' + icon("checkCircle", 22) + '<div style="margin-top:6px">节奏健康，没有逾期或临期工作项</div></div>';
  }
  return html;
}
function loadAlertPanel(){
  if(rt.alertTab === "notice") return loadNoticeList();
  return loadDeadlineGroups();
}
function loadNoticeList(opts){
  opts = opts || {};
  var append = !!opts.more && notifyState.items.length > 0;
  if(append && notifyState.loading) return Promise.resolve();
  var req = ++noticeListReqSeq, mutation = noticeMutationSeq;
  notifyState.loading = true;
  if(!append) notifyState.error = false;
  if(!append && !notifyState.items.length) renderAlertPanel();
  /* 服务端按 all/unread/mention 过滤，并返回全量计数，避免「加载 200 条再本地数」失真 */
  return API.getGlobal("/api/notifications", {
    offset: append ? notifyState.items.length : 0,
    limit: 100,
    filter: rt.noticeFilter
  }).then(function(d){
    if(req !== noticeListReqSeq || mutation !== noticeMutationSeq) return;
    notifyState.loading = false;
    notifyState.error = false;
    var rows = (d && d.items) || [];
    notifyState.items = append ? notifyState.items.concat(rows) : rows;
    notifyState.hasMore = !!(d && d.hasMore) && rows.length > 0;
    if(d && typeof d.unread === "number") notifyState.unread = d.unread;
    if(d && typeof d.total === "number") notifyState.total = d.total; /* 服务端仍返回总量，前端不展示（见 noticeFilterHTML） */
    if(d && typeof d.mentions === "number") notifyState.mentions = d.mentions; /* 口径：未读的 @ 我的通知数 */
    notifyState.typeCounts = d && d.typeCounts ? d.typeCounts : null; /* 服务端全量类型计数，切换筛选后随本次响应更新 */
    loadWatchStates();
    renderBellBadge();
    updateBellTitle();
    renderAlertPanel();
  }).catch(function(){
    if(req !== noticeListReqSeq || mutation !== noticeMutationSeq) return;
    notifyState.loading = false;
    if(append){
      /* 追加失败保留已加载内容，只提示这一次没取到更多 */
      renderAlertPanel();
      toast("更多通知加载失败，请稍后重试", "warn");
      return;
    }
    /* 失败不能伪装成空态：已有内容保留并提示；没有内容时进入错误态，给重试入口 */
    if(notifyState.items.length){
      renderAlertPanel();
      toast("通知刷新失败，当前显示上次加载的内容", "warn");
      return;
    }
    notifyState.error = true;
    notifyState.hasMore = false;
    notifyState.typeCounts = null;
    renderAlertPanel();
  });
}
/* 切换「全部 / 未读 / 提及」：清空旧列表并重新按服务端筛选拉取 */
function setNoticeFilter(f){
  if(f !== "unread" && f !== "mention") f = "all";
  /* 从「到期事项」右栏点回消息范围时要真的离开提醒模式，否则左栏高亮和右侧内容对不上 */
  var leaveDue = rt.alertTab !== "notice";
  if(leaveDue){
    rt.alertTab = "notice";
    try{ localStorage.setItem("ds.alertTab", "notice"); }catch(e){ /* 受限环境忽略 */ }
  }
  var wasSent = sentMode;
  sentMode = false;
  if(f === rt.noticeFilter && !leaveDue && !wasSent) return;
  rt.noticeFilter = f;
  try{ localStorage.setItem("ds.noticeFilter", f); }catch(e){ /* 受限环境忽略 */ }
  notifyState.items = [];
  notifyState.typeCounts = null;
  notifyState.error = false;
  notifyState.loading = true;
  renderAlertPanel();
  loadNoticeList();
}
/* 发布准备条目的「关注」需要知道当前是否已关注；只在当前空间取一次，切空间后按新空间重新取 */
function loadWatchStates(){
  if(!rt.currentWs || !rt.currentWs.id) return;
  var ids = [];
  notifyState.items.forEach(function(x){
    if(x.type !== "release_prep" || x.refKind !== "release_plan" || !x.refId) return;
    if(x.workspaceId !== rt.currentWs.id) return;
    if(Object.prototype.hasOwnProperty.call(notifyState.watch, x.refId)) return;
    notifyState.watch[x.refId] = null;
    ids.push(x.refId);
  });
  if(!ids.length) return;
  Promise.all(ids.map(function(id){
    return API.get("/api/release-plans/" + encodeURIComponent(id) + "/watch").then(function(rs){
      notifyState.watch[id] = !!(rs && rs.watching);
    }).catch(function(){
      delete notifyState.watch[id];
    });
  })).then(function(){
    /* 就地回填状态，避免整块重绘把打开中的面板滚动位置打回顶部 */
    document.querySelectorAll("[data-apn-watch]").forEach(function(btn){
      var id = btn.getAttribute("data-apn-watch");
      if(ids.indexOf(id) < 0) return;
      var st = notifyState.watch[id];
      if(st === undefined) return;
      btn.textContent = st ? "已关注" : "关注";
    });
  });
}
function loadDeadlineGroups(){
  function fetchGroup(due){
    return API.get("/api/tasks/list", {due: due, sort:"due"}).then(function(d){
      var items = (d.items || []).slice(0, 5);
      items.forEach(function(t){ taskCacheExtra[t.id] = t; });
      return {items:items, failed:false};
    }).catch(function(){ return {items:[], failed:true}; });
  }
  return Promise.all([fetchGroup("over"), fetchGroup("today"), fetchGroup("soon")]).then(function(r){
    deadlineGroups = {over:r[0].items, today:r[1].items, soon:r[2].items};
    deadlineFailed = {over:r[0].failed, today:r[1].failed, soon:r[2].failed};
    renderAlertPanel();
  });
}
/* 未读数增加且前台空闲时，右上角浮出最新一条通知（点击进通知中心） */
function maybeUnreadBubble(){
  if(document.hidden) return;
  if(UI.anyDialogOpen()) return;
  if(!$("alertPanel") || !$("alertPanel").hidden) return;
  if(taskDrawer && taskDrawer.classList.contains("on")) return;
  API.getGlobal("/api/notifications", {limit:1}).then(function(d){
    var it = d && d.items && d.items[0];
    if(!it || it.readAt || it.id === lastBubbleId) return;
    lastBubbleId = it.id;
    try{ sessionStorage.setItem("ds.lastUnreadId", String(it.id)); }catch(e){ /* 受限环境忽略 */ }
    showUnreadBubble(it);
  }).catch(function(){ /* 气泡是增强能力：失败静默 */ });
}
function showUnreadBubble(it){
  var b = $("unreadBubble");
  if(!b) return;
  $("unreadBubbleIcon").innerHTML = icon(NOTIFY_ICON[it.type] || "bell", 14);
  $("unreadBubbleTitle").textContent = it.title || "收到新通知";
  $("unreadBubbleMeta").textContent = relTime(it.createdAt) + (it.workspaceName ? " · " + it.workspaceName : "");
  b.classList.remove("leaving");
  b.hidden = false;
  if(bubbleTimer){ clearTimeout(bubbleTimer); bubbleTimer = null; }
  bubbleTimer = setTimeout(hideUnreadBubble, 6000);
}
function hideUnreadBubble(){
  var b = $("unreadBubble");
  if(!b) return;
  if(bubbleTimer){ clearTimeout(bubbleTimer); bubbleTimer = null; }
  b.classList.add("leaving");
  bubbleTimer = setTimeout(function(){
    if(!$("unreadBubble")) return;
    b.hidden = true;
    b.classList.remove("leaving");
  }, 260);
}
function openAlertCenterFromBubble(){
  var panel = $("alertPanel"), bell = $("btnAlert");
  if(!panel || !bell || UI.popOpen(panel)) return;
  if(rt.alertTab !== "notice"){
    rt.alertTab = "notice";
    try{ localStorage.setItem("ds.alertTab", "notice"); }catch(e){ /* 受限环境忽略 */ }
  }
  renderAlertPanel();
  loadAlertPanel();
  loadUnread();
  UI.openPop(panel, bell, {align:"left"});
}
/* 锚点提醒深链的公共增强：按提醒 ID 解析位置、打开对象后定位。
   定位模块按需加载，解析或定位失败只影响「精确落点」，不阻断打开对象本身 */
function resolveReminderAnchor(remindId){
  var id = String(remindId || "").trim();
  if(!id) return Promise.resolve(null);
  return import("./anchor-locate.js").then(function(m){
    return m.resolveAnchor(id);
  }).then(function(view){
    var anchor = view && view.anchor;
    return anchor && anchor.kind ? anchor : null;
  }).catch(function(){ return null; });
}
function locateReminderAnchor(type, anchor, opts){
  if(!anchor || !anchor.kind) return Promise.resolve(false);
  return import("./anchor-locate.js").then(function(m){
    return m.locateAnchor(type, anchor, opts);
  }).catch(function(){ return false; });
}
/* 非任务通知深链：kind 决定目标页面，模块按需加载，避免通知中心与各视图循环依赖。
   anchor 为可选的对象内锚点（评论/正文选中文字/表格单元格），仅锚定提醒会带 */
function routeNotificationLink(kind, refId, type, sub, anchor){
  if(!kind || (kind !== "mywork" && !refId)) return false;
  if(!(anchor && anchor.kind)) anchor = null;
  /* 部分类型要先读详情再落页面：序号变了说明已有更新的跳转，旧回调不再抢导航 */
  var seq = goLinkSeq;
  function stale(){ return seq !== goLinkSeq; }
  function go(view, open){
    Promise.all([import("./router.js"), import("./view-loader.js")]).then(function(mods){
      if(stale()) return;
      var showView = mods[0].showView, loadView = mods[1].loadView;
      /* 项目驾驶舱带项目 id：走显式入口，不受「全部项目透视」持久化偏好影响 */
      var enter = view === "project" ? mods[0].showProjectCockpit(rt.managerProjectId) : showView(view);
      return enter.then(function(){
        if(stale()) return;
        return loadView(view).then(function(m){ if(!stale() && open) open(m); });
      });
    }).catch(function(){
      toast("无法打开通知关联内容，请手动前往对应页面", "warn");
    });
  }
  if(kind === "task"){
    go("board", function(){
      /* 锚定提醒先取最新工作项再定位，避免本地看板缓存里的旧描述/旧评论让引用命中错位 */
      var opened = openTaskById(refId, anchor ? { refresh: true } : undefined);
      if(anchor && opened && opened.then){
        opened.then(function(ok){ if(ok && !stale()) locateReminderAnchor("task", anchor); });
      }
    });
    return true;
  }
  if(kind === "demand"){
    go("demands", function(m){ m.openDemandDetailById(refId, anchor || undefined); });
    return true;
  }
  if(kind === "lead"){
    go("leadpool", function(m){ if(m.openLeadById) m.openLeadById(refId); });
    return true;
  }
  if(kind === "case"){
    /* 通知只带用例 ID：先读用例换出所属项目，再落到用例抽屉的「评论」页签 */
    API.get("/api/test-cases/" + encodeURIComponent(refId)).then(function(c){
      if(stale()) return;
      if(!c || !c.reqId){ toast("用例缺少所属项目，无法定位", "warn"); return; }
      return go("testcases", function(m){ m.openCaseInProject(c.reqId, c.id || refId, "comments"); });
    }).catch(function(ex){ toast(ex.message || "无法打开用例，请稍后重试", "warn"); });
    return true;
  }
  if(kind === "doc"){
    /* 锚定提醒（type=scheduled_reminder）的 sub/refSubId 是提醒 ID，不能当评论 ID 用：
       评论锚点复用评论侧栏高亮；正文/表格锚点打开阅读模式后定位；评论已删除时停在文档顶部并提示 */
    if(anchor && anchor.kind === "comment" && !anchor.stale && anchor.ref){
      go("requirements", function(m){
        var opened = m.openReqDocComments ? m.openReqDocComments(refId, anchor.ref)
          : (m.openReqDocAndJump ? m.openReqDocAndJump(refId) : null);
        /* 评论侧栏加载是异步的：统一走锚点定位轮询，命中后与其它锚点一致用 .hg-anchor-flash 高亮 */
        Promise.resolve(opened).then(function(){
          if(!stale()) locateReminderAnchor("doc", anchor, { timeout: 8000 });
        });
      });
      return true;
    }
    if(anchor && anchor.kind === "comment"){
      go("requirements", function(m){
        var opened = m.openReqDocAndJump ? m.openReqDocAndJump(refId) : null;
        Promise.resolve(opened).then(function(){
          if(!stale()) locateReminderAnchor("doc", anchor, { topSelector: "#reqDocReaderBody" });
        });
      });
      return true;
    }
    if(anchor){
      go("requirements", function(m){
        if(m.openReqDocAnchor) return m.openReqDocAnchor(refId, anchor);
        if(m.openReqDocAndJump) m.openReqDocAndJump(refId);
      });
      return true;
    }
    /* 文档评论（@我/有新评论/回复我）都落在阅读模式评论侧栏，并高亮被通知的那条；
       文档更新/发布等仍打开编辑页。旧的站内通知/邮件没有评论 ID 时只打开评论区、不精确高亮。 */
    var isDocComment = type !== "scheduled_reminder" && (!!sub || type === "task_comment" || type === "task_mention");
    if(isDocComment){
      go("requirements", function(m){
        if(m.openReqDocComments) m.openReqDocComments(refId, sub || "");
        else m.openReqDocAndJump(refId);
      });
    }else{
      go("requirements", function(m){ m.openReqDocAndJump(refId); });
    }
    return true;
  }
  if(kind === "branch"){ go("branches", function(m){ if(m.openBranchById) m.openBranchById(refId); }); return true; }
  if(kind === "test_plan"){
    /* 详情接口返回 {plan, passRate, assigneeStats}，所属项目在 plan 内层 */
    API.get("/api/test-plans/" + encodeURIComponent(refId)).then(function(res){
      if(stale()) return;
      var plan = (res && res.plan) || res || {};
      if(!plan.reqId){ toast("测试计划缺少所属项目，无法定位", "warn"); return; }
      return go("testcases", function(m){ m.openPlanInProject(plan.reqId, plan.id || refId); });
    }).catch(function(ex){ toast(ex.message || "无法打开测试计划，请稍后重试", "warn"); });
    return true;
  }
  if(kind === "version"){
    /* 带锚点的定时提醒：打在版本评论或对象本身，视图加载后定位并高亮 */
    if(anchor){
      import("../views/version.js").then(function(m){
        if(!stale()) m.openVersionDetail("", refId, anchor.kind === "comment" ? "comments" : "home", { anchor: anchor });
      }).catch(function(){ toast("无法打开版本详情，请稍后重试", "warn"); });
      return true;
    }
    /* 版本评论（新评论/@我/回复我）落在版本详情「评论」页签 */
    if(type === "task_comment" || type === "task_mention"){
      import("../views/version.js").then(function(m){
        if(!stale()) m.openVersionDetail("", refId, "comments");
      }).catch(function(){ toast("无法打开版本评论，请稍后重试", "warn"); });
      return true;
    }
    /* 名单相关提醒与定时提醒都落在版本详情「概览」，而不是旧发布说明弹窗；
       定时提醒的站内/邮件 type 是 scheduled_reminder，列表 href 带 version_remind */
    if(type === "version_scope" || type === "version_remind" || type === "version_overdue"
      || type === "scheduled_reminder"){
      import("../views/version.js").then(function(m){
        if(!stale()) m.openVersionDetail("", refId, "home");
      }).catch(function(){ toast("无法打开版本详情，请稍后重试", "warn"); });
      return true;
    }
    if(type === "version_deleted"){
      go("phase", function(){ toast("该版本已删除，可在版本列表中查看历史", "warn"); });
      return true;
    }
    if(type === "version_report"){
      import("../views/delivery.js").then(function(m){ if(!stale()) m.openDeliveryNote(refId); })
        .catch(function(){ toast("无法打开发布说明，请稍后重试", "warn"); });
      return true;
    }
    go("phase", function(m){ if(m.showReleaseNote) m.showReleaseNote(refId); });
    return true;
  }
  if(kind === "version_report"){
    import("../views/delivery.js").then(function(m){ if(!stale()) m.openDeliveryNote(refId); })
      .catch(function(){ toast("无法打开发布说明，请稍后重试", "warn"); });
    return true;
  }
  if(kind === "version_test_submission"){
    /* 通知只带提测单 ID：先读单换出所属版本与项目，再落版本「测试」页签 */
    API.get("/api/test-submissions/" + encodeURIComponent(refId)).then(function(s){
      if(stale()) return;
      var vid = s && s.versionId;
      if(!vid){ toast("提测单缺少版本信息，无法定位", "warn"); return; }
      return import("../views/version.js").then(function(m){
        if(stale()) return;
        m.openVersionDetail(s.reqId || "", vid, "test");
      });
    }).catch(function(ex){ toast(ex.message || "无法打开提测单，请稍后重试", "warn"); });
    return true;
  }
  if(kind === "release_plan"){
    /* 通知只带计划 ID：先用准备汇总换出首个版本与项目，再落发布工作台 */
    API.get("/api/release-plans/" + encodeURIComponent(refId) + "/prep").then(function(rs){
      if(stale()) return;
      var plan = (rs && rs.plan) || {};
      if(!plan.versionId){
        toast("该计划缺少版本关联，请到发布计划查看", "warn");
        return;
      }
      return import("../views/release.js").then(function(m){
        if(stale()) return;
        m.openReleasePage({
          id: plan.versionId,
          reqId: plan.reqId || "",
          tab: "plan",
          planId: refId,
          prep: type === "release_prep" ? "me" : ""
        });
      });
    }).catch(function(ex){ toast(ex.message || "无法打开发布计划，请稍后重试", "warn"); });
    return true;
  }
  if(kind === "project"){
    rt.managerProjectId = refId;
    go("project");
    return true;
  }
  if(kind === "milestone"){
    /* 通知只带里程碑 ID：先读详情换出所属项目，再落到项目驾驶舱打开详情弹层 */
    API.get("/api/milestones/" + encodeURIComponent(refId)).then(function(ms){
      if(stale()) return;
      if(!ms || !ms.reqId){ toast("里程碑缺少所属项目，无法定位", "warn"); return; }
      rt.managerProjectId = ms.reqId;
      return go("project", function(m){ if(m.openMilestoneById) m.openMilestoneById(refId, ms); });
    }).catch(function(ex){ toast(ex.message || "无法打开里程碑，请稍后重试", "warn"); });
    return true;
  }
  if(kind === "workspace"){ go("settings"); return true; }
  if(kind === "governance"){ go("settings", function(m){ m.setSettingsTab("governance"); }); return true; }
  if(kind === "member"){ go("settings", function(m){ m.setSettingsTab("members"); }); return true; }
  if(kind === "mywork"){ go("mine"); return true; }
  return false;
}

var goLinkSeq = 0;
var lastGoLinkKey = "";
var lastGoLinkAt = 0;
function handleGoLink(){
  var hash = String(window.location.hash || "");
  if(hash.indexOf("#/go?") !== 0) return false;
  /* 同一次 hash 跳转在部分浏览器会同时触发 popstate 与 hashchange，
     两个监听都调到这里：短时间内同一条链接只处理一次，避免跨空间确认框被第二次调用顶掉 */
  var now = Date.now();
  if(hash === lastGoLinkKey && now - lastGoLinkAt < 120) return true;
  lastGoLinkKey = hash;
  lastGoLinkAt = now;
  var seq = ++goLinkSeq;
  var params = null;
  try{ params = new URLSearchParams(hash.substring(hash.indexOf("?") + 1)); }
  catch(e){ params = null; }
  var kind = params ? params.get("kind") || "" : "";
  var id = params ? params.get("id") || "" : "";
  var wsId = params ? params.get("ws") || "" : "";
  var type = params ? params.get("type") || "" : "";
  var sub = params ? params.get("sub") || "" : "";
  var remindId = params ? params.get("r") || "" : "";
  var known = ["task", "demand", "doc", "branch", "case", "test_plan", "version",
    "version_report", "version_test_submission", "release_plan", "project", "milestone", "workspace", "member", "mywork"];
  function fallback(message){
    if(seq !== goLinkSeq) return Promise.resolve(false);
    if(message) toast(message, "warn");
    try{ history.replaceState(null, "", "#/mine"); }catch(e){ /* 受限环境忽略 */ }
    return import("./router.js").then(function(m){ return m.showView("mine"); });
  }
  if(!params || known.indexOf(kind) < 0 || (kind !== "mywork" && !id)){
    return fallback("邮件链接已失效，请从通知中心重新打开");
  }
  if(!rt.currentWs) return fallback("尚未确定当前空间，请稍后重试");
  if(wsId && wsId !== rt.currentWs.id){
    var target = null;
    for(var i = 0; i < rt.allWorkspaces.length; i++){
      if(rt.allWorkspaces[i].id === wsId){ target = rt.allWorkspaces[i]; break; }
    }
    if(!target) return fallback("你已没有该空间的访问权限");
    return askSwitchWorkspace(wsId, target.name, {
      title: "打开其他空间的通知",
      okText: "切换并打开",
      linkTitle: "邮件中的关联内容",
      /* 切换空间会整页 reload：把目标链接（含锚点提醒 ID）交给 main.js 接力 */
      openLink: { kind: kind, id: id, type: type, sub: sub, remindId: remindId || undefined }
    }).then(function(ok){ return ok ? true : fallback("已取消打开"); });
  }
  try{ history.replaceState(null, "", "#/mine"); }catch(e){ /* 受限环境忽略 */ }
  if(!remindId){
    if(!routeNotificationLink(kind, id, type, sub)) return fallback("暂时无法识别这条链接");
    return Promise.resolve(true);
  }
  /* 锚定提醒：先解析位置再路由；解析失败照常打开对象本身 */
  return resolveReminderAnchor(remindId).then(function(anchor){
    if(seq !== goLinkSeq) return false;
    if(!routeNotificationLink(kind, id, type, sub, anchor)) return fallback("暂时无法识别这条链接");
    return true;
  });
}
/* 稍后 1 天：逐条写入 snooze_until；成功后就地收起这几条并重拉角标，
   不标已读——到点后服务端列表自动放回，等于「明天再提醒我一次」。 */
function snoozeNotices(ids){
  if(!ids.length) return;
  var reqs = ids.map(function(id){
    return API.postGlobal("/api/notifications/" + encodeURIComponent(id) + "/snooze?days=1");
  });
  Promise.all(reqs).then(function(){
    invalidateNotifications();
    notifyState.items = notifyState.items.filter(function(n){ return ids.indexOf(n.id) < 0; });
    renderAlertPanel();
    loadUnread(true);
    loadAlertPanel();
    toast("已稍后 1 天，明天同一时间再提醒你", "fs");
  }).catch(function(ex){
    toast("稍后失败：" + ((ex && ex.message) || "请稍后再试"), "warn");
    loadAlertPanel();
  });
}
/* 把一组通知标记为已读：列表与徽标先乐观更新，服务端失败再退回未读。
   通知行点开与行内「⋯ → 标记已读」共用，避免两套计数口径。返回组内第一条用于跳转。 */
function markNoticesRead(ids){
  var item = null;
  var marked = 0, markedMentions = 0, markedTypes = [], markedItems = [];
  /* 聚合条目一次标掉组内全部通知，避免点开任务后还剩一串未读 */
  ids.forEach(function(nid){
    for(var i = 0; i < notifyState.items.length; i++){
      var n = notifyState.items[i];
      if(n.id !== nid) continue;
      if(!item) item = n;
      if(!n.readAt){
        var mention = isMentionNotice(n);
        n.readAt = new Date().toISOString();
        marked++;
        if(mention) markedMentions++;
        markedTypes.push(n.type);
        markedItems.push({n:n, mention:mention, type:n.type, id:nid});
      }
      break;
    }
  });
  if(marked > 0){
    invalidateNotifications();
    dropUnreadTypeCounts(markedTypes);
    notifyState.unread = Math.max(0, notifyState.unread - marked);
    /* 「提及我」只数未读提及：点开一条就同步扣减，不等下次轮询 */
    if(markedMentions > 0) notifyState.mentions = Math.max(0, notifyState.mentions - markedMentions);
    renderBellBadge();
    updateBellTitle();
    renderAlertPanel();
    /* 已读是乐观更新：服务端失败要把这一批退回未读，否则刷新后又变回未读 */
    Promise.all(markedItems.map(function(x){
      return API.postGlobal("/api/notifications/" + x.id + "/read").then(function(){ return true; }, function(){ return false; });
    })).then(function(ok){
      var failed = markedItems.filter(function(x, i){ return !ok[i]; });
      if(!failed.length) return;
      failed.forEach(function(x){
        x.n.readAt = null;
        /* 类型计数只在「未读」筛选下被扣减过，按同口径加回 */
        if(rt.noticeFilter === "unread" && notifyState.typeCounts){
          notifyState.typeCounts[x.type] = (Number(notifyState.typeCounts[x.type]) || 0) + 1;
        }
      });
      var failedMentions = failed.filter(function(x){ return x.mention; }).length;
      notifyState.unread += failed.length;
      if(failedMentions > 0) notifyState.mentions += failedMentions;
      renderBellBadge();
      updateBellTitle();
      renderAlertPanel();
      toast("标记已读失败，已恢复为未读", "warn");
      loadUnread(true);
    });
  }
  return item;
}
function openFromNotification(ds){
  var taskId = ds.apnTask || "";
  var refKind = ds.apnKind || "";
  var refId = ds.apnRef || "";
  var refSub = ds.apnSub || "";
  var wsId = ds.apnWs || "";
  var ids = String(ds.apnIds || ds.apn || "").split(",").map(Number).filter(function(n){ return n > 0; });
  var item = markNoticesRead(ids);
  var canDeepLink = !!taskId || !!(refKind && refId);
  if(!canDeepLink){
    toast(item && item.body ? item.body : (item ? item.title : "已读"));
    return;
  }
  var itemType = item ? item.type : "";
  /* 锚定定时提醒的 refSubId 是提醒 ID：跨空间时一并接力；同空间先解析位置再路由 */
  var anchorRemindId = itemType === "scheduled_reminder" && refSub ? refSub : "";
  if(wsId && rt.currentWs && wsId !== rt.currentWs.id){
    /* 跨空间通知：先二次确认（切空间会 reload，别让人点一下就被带走） */
    askSwitchWorkspace(wsId, (item && item.workspaceName) || wsNameById(wsId), taskId ? {
      title: "打开其他空间的工作项",
      okText: "切换并打开",
      taskTitle: item ? item.title : "",
      openTaskId: taskId
    } : {
      title: "打开其他空间的通知",
      okText: "切换并打开",
      linkTitle: item ? item.title : "",
      openLink: { kind: refKind, id: refId, type: itemType, sub: refSub, remindId: anchorRemindId || undefined }
    });
    return;
  }
  if(taskId){
    openTaskById(taskId);
    return;
  }
  if(anchorRemindId){
    resolveReminderAnchor(anchorRemindId).then(function(anchor){
      routeNotificationLink(refKind, refId, itemType, "", anchor);
    });
    return;
  }
  routeNotificationLink(refKind, refId, itemType, refSub);
}
/* 跨空间接力后的统一入口：带提醒 ID 时先解析锚点再路由 */
function openNotificationLink(kind, refId, type, sub, remindId){
  if(!remindId) return Promise.resolve(routeNotificationLink(kind, refId, type, sub));
  return resolveReminderAnchor(remindId).then(function(anchor){
    return routeNotificationLink(kind, refId, type, sub, anchor);
  });
}

(function(){
  var b = $("unreadBubble");
  if(!b) return;
  $("unreadBubbleMain").addEventListener("click", function(){
    hideUnreadBubble();
    openAlertCenterFromBubble();
  });
  $("unreadBubbleX").addEventListener("click", hideUnreadBubble);
})();

export { enterMessagesView, handleGoLink, handleNoticeChange, handleNoticeClick, handleNoticeKeydown, invalidateNotifications, loadAlertPanel, loadUnread, notifyState, openFromNotification, openNotificationLink, renderAlertBar, renderAlertPanel, renderBellBadge, renderMessagesPage, routeNotificationLink, setNoticeFilter, syncDocTitle, updateBellTitle };
