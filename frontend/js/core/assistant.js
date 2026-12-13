/* core/assistant.js · 右下角 AI 助手：问答、入口建议，以及建任务/提需求/需求流转/工作项移列的草稿确认
 *
 * 权限边界（改之前先读）：
 *   1. 项目下拉只来自 /api/ai/assistant/bootstrap 下发的「可写项目」，前端不自行拼选项；
 *   2. 入口链接只允许站内 #/ 与 help.html#/，其余一律不渲染；
 *   3. 任何写操作一律带上服务端下发的 requestId，最终由后端重新解析目标、校验权限与状态；
 *   4. 回答正文里的链接同样按白名单过滤，不信任模型输出；
 *   5. 页面上下文（打开的工作项/需求 id）只是线索，服务端按可见范围重新解析。
 */

import { API, csrfCookie } from "./api.js";
import { icon } from "./icons.js";
import { VIEWS, activeView, showView } from "./router.js";
import { UI, copyToClipboard, esc, toast } from "./ui.js";
import { projectOptionsHTML, projectRefsEnriched, rt, state } from "./state.js";
import { currentFilterSummary } from "./filters.js";
import { loadView, viewModule } from "./view-loader.js";
import { openTaskById } from "./task-actions.js";
import { openTaskDrawer } from "./task-drawer.js";
import { loadBoard, loadReqs } from "../views/board.js";
import { refreshGanttIfOpen } from "../views/calendar.js";
import { aiContext as mineAiContext } from "../views/mine.js";
import { initAiFields, runPageCapability } from "./ai-field.js";
import { openReleaseSummary } from "./release-ai.js";
import { openAttPreview } from "./att-preview.js";
import { memberToOption, openPeoplePicker, peopleFieldHTML } from "../lib/people-picker.js";

var MAX_HISTORY = 8;
/* 图片附件：最多 3 张；超过 1400px 或 900KB 才缩放重编码，避免截图文字被压糊 */
var MAX_IMAGES = 3;
var MAX_IMAGE_BYTES = 8 * 1024 * 1024;
var IMAGE_EDGE = 1400;
var IMAGE_KEEP_BYTES = 900 * 1024;
var ACTION_INTENTS = { create_task: 1, create_demand: 1, demand_action: 1, move_task: 1, update_task: 1,
  update_demand: 1, update_doc: 1, update_case: 1, update_version: 1,
  update_version_scope: 1, backfill_version_demands: 1,
  attach_version_demands: 1, attach_demand_tasks: 1, attach_version_cases: 1,
  add_subtask: 1, add_dependency: 1, add_comment: 1, log_time: 1, clarify: 1 };
var TYPE_LABEL = { story: "故事", task: "任务", bug: "缺陷", epic: "史诗" };
var PRIO_LABEL = { P0: "P0 紧急", P1: "P1 高", P2: "P2 中", P3: "P3 低" };
var SEVERITIES = [["blocker", "致命"], ["critical", "严重"], ["major", "一般"], ["minor", "轻微"]];
var ROLE_LABEL = { owner: "空间主", admin: "管理员", member: "成员", viewer: "查看者（只读）" };

var els = null;
var boot = null;
var bootPromise = null;
var headerEntryTimer = null;
var history = [];
var transcript = [];
var draft = null;
var requestId = "";
var missing = [];
/* 多步计划卡：与单步草稿共用 #aiDraftSlot，同一会话只保留一张 */
var planState = null;
var planRequestId = "";
var planRunning = false;
var planRunId = "";
var planRunStatus = "";
var planCancelRequested = false;
var planCanceling = false;
var planRevising = false;
var planSeq = 0;
var planPollTimer = null;
var planEdits = {};
var busy = false;
/* 本轮待发送的图片：只随本次请求发送，不进本机会话记录 */
var pendingImages = [];
var abortCtrl = null;
/* 每次发送/重置递增：迟到的回答按序号丢弃，避免清空会话后又插回旧内容 */
var chatSeq = 0;
var partialEl = null;
var mdPromise = null;
var open = false;
/* 停靠模式：页面把助手固定在右侧栏里，而不是右下角浮层；同一时刻只有一个宿主页 */
var docked = false;
var dockOnClose = null;
var dockView = "";
/* 旧版只存 sessionStorage：保留读取，升级后第一次对话会转存到本机会话列表 */
var HISTORY_KEY = "hg.ai.history.v1";
var SESSION_KEY = "hg.ai.sessions.v1";
var MAX_SESSIONS = 10;
var sessionId = "";
var historyOpen = false;
var restoredOnce = false;

/* ==================== 可见性偏好 ====================
   个人设置里的开关决定是否显示悬浮助手；默认显示，只有显式存 "off" 才隐藏。
   存 localStorage（与主题同款做法），切换即时生效，无需保存按钮。 */
var PREF_KEY = "ds.aiAssistant";
function readEnabled(){
  try{ return localStorage.getItem(PREF_KEY) !== "off"; }catch(e){ return true; }
}
function writeEnabled(on){
  try{ localStorage.setItem(PREF_KEY, on ? "on" : "off"); }catch(e){ /* 受限环境忽略 */ }
}
var enabled = readEnabled();

function isAssistantEnabled(){ return enabled; }

/* 供个人设置开关调用：写偏好并即时显隐；关闭时若面板开着则一并收起 */
function setAssistantEnabled(on){
  enabled = !!on;
  writeEnabled(enabled);
  if(enabled && !els){ buildDom(); bind(); }
  applyEnabled();
}

function applyEnabled(){
  /* 手机端两个入口：底部导航「问沙漏」页签 + 顶栏「新建」菜单项，与桌面 FAB 共用开关 */
  var mi = document.getElementById("newMenuAi");
  if (mi) mi.hidden = !enabled;
  var tab = document.getElementById("tabAi");
  if (tab) tab.hidden = !enabled;
  if(!els) return;
  els.fab.hidden = !enabled;
  if(!enabled){
    if(docked) undockAssistant("disable");
    else if(open) closePanel();
  }
  var bar = document.getElementById("pageActions");
  if(bar) ensurePageEntry(bar);
  ensureHeaderEntry();
}

/* 供顶栏「新建」菜单（移动端 AI 入口）调用 */
function toggleAssistant(){
  if(!enabled) return;
  if(open) closePanel(); else openPanel();
}

/* ==================== 初始化 ==================== */

function initAssistant(){
  initAiFields();
  if(els){ applyEnabled(); return; }
  buildDom();
  bind();
  applyEnabled();
  restoreHistory();
  mountPageEntry();
  mountHeaderEntry();
  /* 版本详情等页面把页头自己渲染，用 data-ai-open 标记统一接到同一个面板 */
  document.addEventListener("click", function(e){
    if(e.target.closest("[data-ai-open]")){
      e.preventDefault();
      openPanel();
    }
  });
  /* 路由切页由 router 在 window 上派发；页内页签切换（版本详情等）由页面补发 ai-context-change */
  window.addEventListener("ds:view-change", function(e){
    /* 停靠是页面级形态：离开宿主页就撤回浮层，避免固定栏盖在其他页面上 */
    if(docked && e.detail && e.detail.view !== dockView) undockAssistant("route");
    if(els) renderSuggestions();
  });
  window.addEventListener("ds:ai-context-change", function(){
    if(els) renderSuggestions();
  });
  /* 手机底部导航「问沙漏」页签：和 FAB 一样只开合面板，不切路由 */
  window.addEventListener("ds:ai-toggle", function(){
    toggleAssistant();
  });
}

/* ==================== 本机会话留存 ====================
   transcript 用于界面展示与恢复；history 只放可以再发给模型的消息，
   查询类回答（可能含需求/版本标题）只进 transcript，不进 history。
   最近 10 段会话存 localStorage，按「账号 + 空间」隔离，只在本机，不上传。 */
function storeKey(){
  var u = (rt.currentUser && rt.currentUser.id) || "anon";
  var w = (rt.currentWs && rt.currentWs.id) || "none";
  return SESSION_KEY + ":" + u + ":" + w;
}
function validSession(s){
  return s && typeof s.id === "string" && s.id && Array.isArray(s.messages)
    && typeof s.updatedAt === "number";
}
function readSessions(){
  try{
    var arr = JSON.parse(localStorage.getItem(storeKey()) || "[]");
    if(!Array.isArray(arr)) return [];
    return arr.filter(validSession).sort(function(a, b){ return b.updatedAt - a.updatedAt; }).slice(0, MAX_SESSIONS);
  }catch(e){ return []; }
}
function writeSessions(list){
  try{
    localStorage.setItem(storeKey(), JSON.stringify(list.slice(0, MAX_SESSIONS)));
  }catch(e){ /* 存不下就放弃本机留存，不影响对话 */ }
}
function sessionTitle(){
  for(var i = 0; i < transcript.length; i++){
    if(transcript[i].role === "user"){
      var t = String(transcript[i].content || "").replace(/\s+/g, " ").trim();
      if(t) return t.length > 40 ? t.slice(0, 40) + "…" : t;
    }
  }
  return "";
}
function activePlanSnapshot(){
  if(!planState || !planRequestId) return null;
  return {
    requestId: planRequestId,
    state: planState,
    edits: planEdits,
    runId: planRunId,
    runStatus: planRunStatus,
    cancelRequested: planCancelRequested
  };
}
function persistSession(){
  var msgs = transcript.slice(-MAX_HISTORY * 2);
  if(!msgs.length) return;
  if(!sessionId) sessionId = "s" + Date.now() + Math.random().toString(36).slice(2, 6);
  var list = readSessions();
  var prev = null;
  list.forEach(function(s){ if(s.id === sessionId) prev = s; });
  var entry = {
    id: sessionId,
    /* 标题沿用这段会话最早的问题，不随 transcript 滚动而变 */
    title: (prev && prev.title) || sessionTitle() || "未命名会话",
    updatedAt: Date.now(),
    messages: msgs,
    plan: activePlanSnapshot()
  };
  list = list.filter(function(s){ return s.id !== sessionId; });
  list.unshift(entry);
  writeSessions(list);
}
/* 兼容旧版 sessionStorage：升级后第一次对话会把这段历史续进本机会话 */
function readLegacyHistory(){
  try{
    var arr = JSON.parse(sessionStorage.getItem(HISTORY_KEY) || "null");
    if(!Array.isArray(arr)) return [];
    return arr.filter(function(m){
      return m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string";
    }).slice(-MAX_HISTORY * 2).map(function(m){
      return { role: m.role, content: m.content.slice(0, 2000), localOnly: !!m.localOnly };
    });
  }catch(e){ return []; }
}
function saveHistory(){
  persistSession();
}
function restorePlanSnapshot(saved){
  if(!saved || !saved.requestId || !saved.state || !Array.isArray(saved.state.steps)) return;
  clearDraft();
  planState = saved.state;
  planRequestId = saved.requestId;
  planEdits = saved.edits && typeof saved.edits === "object" ? saved.edits : {};
  planRunId = saved.runId || saved.requestId;
  planRunStatus = saved.runStatus || "draft";
  planCancelRequested = !!saved.cancelRequested;
  planRunning = planRunStatus === "running";
  planSeq++;
  renderPlan();
  if(planRunStatus === "running" || planRunStatus === "queued") schedulePlanPoll();
}
function requestPlanCancellation(sessionIdToUpdate){
  if(!planRunId || (planRunStatus !== "running" && planRunStatus !== "queued")) return;
  var runId = planRunId;
  API.post("/api/ai/assistant/plans/" + encodeURIComponent(runId) + "/cancel", {}).then(function(){
    if(!sessionIdToUpdate) return;
    var list = readSessions();
    var changed = false;
    list.forEach(function(s){
      if(s.id !== sessionIdToUpdate || !s.plan || s.plan.runId !== runId) return;
      s.plan.runStatus = "canceled";
      s.plan.cancelRequested = true;
      if(s.plan.state) s.plan.state.cancelRequested = true;
      changed = true;
    });
    if(changed) writeSessions(list);
  }).catch(function(){ /* 关闭本机卡片不阻断服务端执行，状态以服务端为准 */ });
}
function restoreHistory(){
  if(restoredOnce || transcript.length || !els) return;
  /* 账号与空间是异步就绪的：没就绪先不读，等打开面板时再续上次 */
  var uid = rt.currentUser && rt.currentUser.id;
  var wid = rt.currentWs && rt.currentWs.id;
  if(!uid || !wid) return;
  restoredOnce = true;
  var latest = readSessions()[0];
  var stored = latest ? latest.messages : readLegacyHistory();
  if(!stored.length) return;
  if(latest) sessionId = latest.id;
  transcript = stored;
  history = stored.filter(function(m){ return !m.localOnly; }).slice(-MAX_HISTORY).map(function(m){
    return { role: m.role, content: m.content };
  });
  els.welcome.hidden = true;
  stored.forEach(function(m){
    if(m.role === "user") appendUser(m.content);
    else appendBot(m.content, []);
  });
  if(latest) restorePlanSnapshot(latest.plan);
  scrollBottom();
}
function resetChat(){
  chatSeq++;
  /* 在途请求必须真正停下：只清 DOM 的话，旧回答返回后还会插进新会话 */
  if(abortCtrl){ try{ abortCtrl.abort(); }catch(e){ /* noop */ } }
  abortCtrl = null;
  busy = false;
  if(els) setBusy(false);
  /* 开新对话前把当前这段收进本机会话列表，之后仍可在历史里找回 */
  requestPlanCancellation(sessionId);
  persistSession();
  sessionId = "";
  history = [];
  transcript = [];
  clearDraft();
  partialEl = null;
  lastBotActionsEl = null;
  clearAttachments();
  if(els){
    els.msgs.innerHTML = "";
    els.welcome.hidden = false;
  }
  renderSuggestions();
  renderHistory();
  if(els) els.input.focus();
}

function toggleHistory(force){
  if(!els) return;
  historyOpen = typeof force === "boolean" ? force : !historyOpen;
  els.history.hidden = !historyOpen;
  if(historyOpen) renderHistory();
}

function two(n){ return n < 10 ? "0" + n : "" + n; }
function fmtWhen(ts){
  var d = new Date(ts), now = new Date();
  var hm = two(d.getHours()) + ":" + two(d.getMinutes());
  if(d.toDateString() === now.toDateString()) return "今天 " + hm;
  var yesterday = new Date(now.getTime() - 86400000);
  if(d.toDateString() === yesterday.toDateString()) return "昨天 " + hm;
  return (d.getMonth() + 1) + "月" + d.getDate() + "日 " + hm;
}
function renderHistory(){
  if(!els) return;
  var list = readSessions();
  els.historyList.innerHTML = list.length
    ? list.map(function(s){
        return '<li><button type="button" class="ai-history-item' + (s.id === sessionId ? " on" : "")
          + '" data-ai-session="' + esc(s.id) + '">'
          + '<span class="t">' + esc(s.title || "未命名会话") + '</span>'
          + '<span class="m">' + esc(fmtWhen(s.updatedAt)) + ' · ' + s.messages.length + ' 条</span>'
          + '</button></li>';
      }).join("")
    : '<li class="ai-history-empty">还没有本机会话。问一次就会自动留在这里。</li>';
}
function openSession(sid){
  var target = null;
  readSessions().forEach(function(s){ if(s.id === sid) target = s; });
  if(!target){
    toast("这段会话已不在本机", "warn");
    renderHistory();
    return;
  }
  if(target.id === sessionId){ toggleHistory(false); return; }
  if(busy || planRunning || planRunStatus === "running" || planRunStatus === "queued"){
    toast("等当前回答或计划结束后再切换会话", "warn");
    return;
  }
  chatSeq++;
  if(abortCtrl){ try{ abortCtrl.abort(); }catch(e){ /* noop */ } }
  abortCtrl = null;
  /* 先把当前这段收起来，再换成选中的会话 */
  persistSession();
  clearDraft();
  partialEl = null;
  sessionId = target.id;
  transcript = target.messages.slice(-MAX_HISTORY * 2).map(function(m){
    return { role: m.role, content: m.content, localOnly: !!m.localOnly };
  });
  history = transcript.filter(function(m){ return !m.localOnly; }).slice(-MAX_HISTORY).map(function(m){
    return { role: m.role, content: m.content };
  });
  els.msgs.innerHTML = "";
  els.welcome.hidden = transcript.length > 0;
  transcript.forEach(function(m){
    if(m.role === "user") appendUser(m.content);
    else appendBot(m.content, []);
  });
  restorePlanSnapshot(target.plan);
  toggleHistory(false);
  scrollBottom();
  try{ els.input.focus(); }catch(e){ /* noop */ }
}
function clearLocalHistory(){
  if(!readSessions().length){
    toast("本机没有可清空的会话", "warn");
    return;
  }
  if(!window.confirm("清空后，本机保存的助手会话会全部删除且无法恢复。继续？")) return;
  /* 先作废在途回答、确认和轮询，再清 UI；迟到的回调不能把旧会话写回来。 */
  chatSeq++;
  if(abortCtrl){ try{ abortCtrl.abort(); }catch(e){ /* noop */ } }
  abortCtrl = null;
  busy = false;
  if(els) setBusy(false);
  requestPlanCancellation(sessionId);
  planSeq++;
  if(planPollTimer){ clearTimeout(planPollTimer); planPollTimer = null; }
  try{ localStorage.removeItem(storeKey()); }catch(e){ /* 受限环境忽略 */ }
  sessionId = "";
  history = [];
  transcript = [];
  clearDraft();
  partialEl = null;
  lastBotActionsEl = null;
  clearAttachments();
  if(els){
    els.msgs.innerHTML = "";
    els.welcome.hidden = false;
    els.input.value = "";
  }
  renderSuggestions();
  renderHistory();
  toast("已清空本机会话", "fs");
}

function buildDom(){
  var fab = document.createElement("button");
  fab.type = "button";
  fab.className = "ai-fab";
  fab.id = "aiFab";
  fab.setAttribute("aria-label", "问沙漏");
  fab.title = "问沙漏：问答、查待办，或用一句话建工作项、提需求";
  fab.setAttribute("aria-expanded", "false");
  fab.setAttribute("aria-controls", "aiPanel");
  fab.innerHTML = icon("ai", 22);

  var panel = document.createElement("section");
  panel.className = "ai-panel";
  panel.id = "aiPanel";
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "false");
  panel.setAttribute("aria-label", "问沙漏");
  panel.innerHTML =
    '<header class="ai-head">' +
      '<span class="ai-head-ic">' + icon("ai", 17) + '</span>' +
      '<div class="ai-head-txt">' +
        '<div class="ai-head-title">问沙漏</div>' +
        '<div class="ai-head-sub" id="aiHeadSub">正在读取当前空间…</div>' +
      '</div>' +
      '<button class="ai-what-btn" type="button" data-ai-tour-open title="AI 能做什么">AI 能做什么</button>' +
      '<button class="ai-icon-btn" type="button" data-ai-history aria-label="历史会话" title="历史会话">' + icon("clock", 16) + '</button>' +
      '<button class="ai-icon-btn" type="button" data-ai-reset aria-label="新对话" title="新对话">' + icon("plus", 16) + '</button>' +
      '<button class="ai-icon-btn" type="button" data-ai-close aria-label="关闭助手">' + icon("close", 16) + '</button>' +
    '</header>' +
    '<div class="ai-history" id="aiHistory" hidden>' +
      '<div class="ai-history-head"><b>本机会话</b><span>仅保存在本机浏览器，不上传</span></div>' +
      '<ul class="ai-history-list" id="aiHistoryList"></ul>' +
      '<div class="ai-history-foot">' +
        '<span>最多保留最近 10 段</span>' +
        '<button type="button" data-ai-clear-history>清空本机会话</button>' +
      '</div>' +
    '</div>' +
    '<div class="ai-body" id="aiBody">' +
      '<div class="ai-welcome" id="aiWelcome">' +
        '<p class="ai-welcome-title">可以帮你找到入口，也能按自然语言建工作项、提需求、推进需求状态和移动工作项。</p>' +
        '<p class="ai-welcome-sub" id="aiWelcomeSub">只会使用你当前空间内有权限的项目；每次修改都要你确认，并写入操作记录。</p>' +
        '<div class="ai-suggest" id="aiSuggest"></div>' +
      '</div>' +
      '<div class="ai-msgs" id="aiMsgs"></div>' +
    '</div>' +
    '<div class="ai-draft-slot" id="aiDraftSlot" hidden></div>' +
    '<form class="ai-compose" id="aiForm">' +
      '<div class="ai-attach-list" id="aiAttachList" hidden></div>' +
      '<div class="ai-compose-row">' +
        '<button class="ai-attach-btn" id="aiAttachBtn" type="button" aria-label="添加图片" title="添加图片（也可直接粘贴或拖入，最多 3 张）">' + icon("image", 17) + '</button>' +
        '<input class="ai-file" id="aiFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple />' +
        '<textarea id="aiInput" rows="1" maxlength="2000" placeholder="问问题、发图片，或直接让我建工作项、提需求…"></textarea>' +
        '<button class="ai-send" id="aiSend" type="submit" aria-label="发送">' + icon("up", 16) + '</button>' +
      '</div>' +
    '</form>' +
    '<div class="ai-foot" id="aiFoot">只读取你有权访问的项目 · 修改前需确认</div>';

  document.body.appendChild(panel);
  document.body.appendChild(fab);

  els = {
    fab: fab,
    panel: panel,
    sub: panel.querySelector("#aiHeadSub"),
    history: panel.querySelector("#aiHistory"),
    historyList: panel.querySelector("#aiHistoryList"),
    body: panel.querySelector("#aiBody"),
    msgs: panel.querySelector("#aiMsgs"),
    welcome: panel.querySelector("#aiWelcome"),
    welcomeSub: panel.querySelector("#aiWelcomeSub"),
    suggest: panel.querySelector("#aiSuggest"),
    draftSlot: panel.querySelector("#aiDraftSlot"),
    form: panel.querySelector("#aiForm"),
    input: panel.querySelector("#aiInput"),
    send: panel.querySelector("#aiSend"),
    attachBtn: panel.querySelector("#aiAttachBtn"),
    attachList: panel.querySelector("#aiAttachList"),
    file: panel.querySelector("#aiFile"),
    foot: panel.querySelector("#aiFoot")
  };
}

function bind(){
  els.fab.addEventListener("click", function(){
    if(open) closePanel(); else openPanel();
  });
  els.panel.addEventListener("click", function(e){
    if(e.target.closest("[data-ai-close]")){ closePanel(); return; }
    if(e.target.closest("[data-ai-history]")){ toggleHistory(); return; }
    var sess = e.target.closest("[data-ai-session]");
    if(sess){ openSession(sess.getAttribute("data-ai-session")); return; }
    if(e.target.closest("[data-ai-clear-history]")){ clearLocalHistory(); return; }
    /* 点面板其他地方时收起历史浮层，但不影响这次点击本身 */
    if(historyOpen && !e.target.closest(".ai-history")) toggleHistory(false);
    if(e.target.closest("[data-ai-reset]")){ resetChat(); return; }
    var copyBtn = e.target.closest("[data-ai-copy]");
    if(copyBtn){ copyBotAnswer(copyBtn.closest(".ai-msg")); return; }
    var transformBtn = e.target.closest("[data-ai-transform]");
    if(transformBtn){ transformAnswer(transformBtn.getAttribute("data-ai-transform")); return; }
    var regenBtn = e.target.closest("[data-ai-regen]");
    if(regenBtn){ regenerateAnswer(regenBtn.closest(".ai-msg")); return; }
    var fb = e.target.closest("[data-ai-fb]");
    if(fb){ sendFeedback(fb); return; }
    var link = e.target.closest("[data-ai-href]");
    if(link){ e.preventDefault(); goHref(link.getAttribute("data-ai-href")); return; }
    var capBtn = e.target.closest("[data-ai-capability]");
    if(capBtn){
      runCapability(capBtn.getAttribute("data-ai-capability"), {
        docId: capBtn.getAttribute("data-ai-cap-doc") || "",
        demandId: capBtn.getAttribute("data-ai-cap-demand") || "",
        taskId: capBtn.getAttribute("data-ai-cap-task") || "",
        caseId: capBtn.getAttribute("data-ai-cap-case") || "",
        versionId: capBtn.getAttribute("data-ai-cap-version") || "",
        planId: capBtn.getAttribute("data-ai-cap-plan") || "",
        question: capBtn.getAttribute("data-ai-cap-question") || ""
      });
      return;
    }
    var sug = e.target.closest("[data-ai-suggest]");
    if(sug){ send(sug.getAttribute("data-ai-suggest")); return; }
    if(e.target.closest("[data-ai-retry]")){
      bootPromise = null;
      loadBootstrap();
      return;
    }
    if(e.target.closest("[data-ai-retry-answer]")){
      var err = e.target.closest(".ai-msg.error");
      if(err) err.parentNode.removeChild(err);
      requestChat();
      return;
    }
    if(e.target.closest("[data-ai-plan-discard]")){ discardPlan(); return; }
    if(e.target.closest("[data-ai-plan-confirm]")){ executePlan(false); return; }
    if(e.target.closest("[data-ai-plan-retry]")){ executePlan(false); return; }
    if(e.target.closest("[data-ai-plan-queue]")){ executePlan(true); return; }
    if(e.target.closest("[data-ai-plan-cancel]")){ cancelPlan(); return; }
    var reviseBtn = e.target.closest("[data-ai-plan-revise]");
    if(reviseBtn){ revisePlan(reviseBtn); return; }
    var planRebindEl = e.target.closest("[data-ai-plan-rebind]");
    if(planRebindEl){ planRebindByEl(planRebindEl); return; }
    if(e.target.closest("[data-ai-discard]")){ clearDraft(); return; }
    var attachDel = e.target.closest("[data-ai-attach-remove]");
    if(attachDel){
      pendingImages.splice(Number(attachDel.getAttribute("data-ai-attach-remove")), 1);
      renderAttachments();
      return;
    }
    var attachPreview = e.target.closest("[data-ai-att-preview]");
    if(attachPreview){
      var image = pendingImages[Number(attachPreview.getAttribute("data-ai-att-preview"))];
      if(image) openAttPreview({ file: image.file });
      return;
    }
    var peopleMultiBtn = e.target.closest("[data-ai-people-multi]");
    if(peopleMultiBtn){ openAiPeopleMulti(peopleMultiBtn); return; }
    var planPeopleBtn = e.target.closest("[data-ai-plan-people]");
    if(planPeopleBtn){ openPlanPeopleMulti(planPeopleBtn); return; }
    if(e.target.closest("[data-ai-remind-search]")){ searchReminderObjects(); return; }
    if(e.target.closest("[data-ai-watch-search]")){ searchWatchObjects(); return; }
    if(e.target.closest("[data-ai-preview]")){ previewDraft(); return; }
    if(e.target.closest("[data-ai-rebind]")){ rebindTask(); return; }
    if(e.target.closest("[data-ai-confirm]")){ confirmDraft(); }
  });
  els.draftSlot.addEventListener("input", function(e){
    if(planState) onPlanEdit(e);
    else {
      noteDraftUpdateInput(e);
      clearPreview();
      if(draft && draft.action === "create_version" && e.target.matches("[data-ai-title]")){
        draft.titleSuggested = false;
        dropSuggestionBadge(e.target);
      }
      if(draft && draft.action === "update_version" && e.target.matches("[data-ai-version-name]")){
        draft.titleSuggested = false;
        dropSuggestionBadge(e.target);
      }
      syncDraftState();
    }
  });
  els.draftSlot.addEventListener("change", function(e){
    if(planState) onPlanChange(e);
    else { noteDraftUpdateInput(e); clearPreview(); onDraftChange(e); }
  });
  els.form.addEventListener("submit", function(e){
    e.preventDefault();
    if(busy){ stop(); return; }
    send(els.input.value);
  });
  els.input.addEventListener("input", autoGrow);
  /* 图片：选择、粘贴、拖入三种入口都汇到 addImages，缩略图在输入框上方预览 */
  els.attachBtn.addEventListener("click", pickImages);
  els.file.addEventListener("change", function(){ addImages(els.file.files); });
  els.input.addEventListener("paste", function(e){
    var items = (e.clipboardData && e.clipboardData.items) || [];
    var files = [];
    for(var i = 0; i < items.length; i++){
      if(items[i].kind !== "file") continue;
      var f = items[i].getAsFile();
      if(f && /^image\//.test(f.type)) files.push(f);
    }
    if(!files.length) return;
    e.preventDefault();
    addImages(files);
  });
  els.form.addEventListener("dragover", function(e){
    if(!hasDraggedFiles(e)) return;
    e.preventDefault();
    els.form.classList.add("is-drop");
  });
  els.form.addEventListener("dragleave", function(e){
    if(!els.form.contains(e.relatedTarget)) els.form.classList.remove("is-drop");
  });
  els.form.addEventListener("drop", function(e){
    if(!hasDraggedFiles(e)) return;
    e.preventDefault();
    els.form.classList.remove("is-drop");
    addImages(e.dataTransfer.files);
  });
  els.input.addEventListener("keydown", function(e){
    /* 手机软键盘的回车更适合换行；桌面回车直接发送 */
    if(e.key === "Enter" && !e.shiftKey && !e.isComposing && document.documentElement.dataset.layout !== "mobile"){
      e.preventDefault();
      if(!busy) send(els.input.value);
    }
  });
  els.panel.addEventListener("keydown", function(e){
    if(e.key === "Escape" && open){ e.stopPropagation(); closePanel(); return; }
    /* 提醒对象搜索框：回车直接搜，不交给外层的图片预览按钮逻辑 */
    if(e.key === "Enter" && !e.isComposing && e.target.closest("[data-ai-remind-query]")){
      e.preventDefault();
      searchReminderObjects();
      return;
    }
    if(e.key !== "Enter" && e.key !== " ") return;
    var image = e.target.closest("[data-ai-att-preview], [data-ai-msg-preview]");
    if(image){ e.preventDefault(); image.click(); }
  });
}

function syncTabExpanded(isOpen){
  var tab = document.getElementById("tabAi");
  if(tab) tab.setAttribute("aria-expanded", isOpen ? "true" : "false");
}

function openPanel(){
  if(!enabled) return;
  /* 停靠时面板一直可见，打开动作只保证可见性，不切回浮层 */
  if(docked){
    open = true;
    els.panel.hidden = false;
    document.body.classList.add("ai-open");
    syncTabExpanded(true);
    renderSuggestions();
    return;
  }
  if(open) return;
  open = true;
  els.panel.hidden = false;
  els.fab.setAttribute("aria-expanded", "true");
  document.body.classList.add("ai-open");
  syncTabExpanded(true);
  restoreHistory();
  /* 面板常驻，打开时重算一次建议，保证页签切换后问法是最新的 */
  if(els) renderSuggestions();
  loadBootstrap();
  /* 渲染库按需加载：开面板就预取，首条回答不必等两个脚本串行下载 */
  ensureMarkdown();
  setTimeout(function(){
    try{ els.input.focus(); }catch(e){ /* noop */ }
  }, 30);
}

function closePanel(){
  if(docked){ undockAssistant("user"); return; }
  if(!open) return;
  open = false;
  els.panel.hidden = true;
  els.fab.setAttribute("aria-expanded", "false");
  document.body.classList.remove("ai-open");
  syncTabExpanded(false);
  toggleHistory(false);
  if(els.panel.contains(document.activeElement)){
    try{ els.fab.focus({preventScroll:true}); }catch(e){ /* noop */ }
  }
}

/* ==================== 页内停靠 ====================
   版本详情等入口把助手当成页面右栏用：位置与高度由 CSS 决定，宿主页负责给内容让宽。
   关闭按钮、路由离开、个人设置关闭助手都会撤挂，回到右下角浮层。 */
function dockAssistant(opts){
  opts = opts || {};
  if(!enabled || !els) return false;
  docked = true;
  dockOnClose = typeof opts.onClose === "function" ? opts.onClose : null;
  dockView = opts.view || "";
  open = true;
  els.panel.hidden = false;
  els.panel.classList.add("ai-docked");
  els.panel.setAttribute("role", "region");
  els.panel.setAttribute("aria-label", "问沙漏（页面右侧）");
  var closeBtn = els.panel.querySelector("[data-ai-close]");
  if(closeBtn){ closeBtn.title = "收起 AI 栏"; closeBtn.setAttribute("aria-label", "收起 AI 栏"); }
  els.fab.hidden = true;
  document.body.classList.add("ai-open");
  syncTabExpanded(true);
  restoreHistory();
  renderSuggestions();
  loadBootstrap();
  ensureMarkdown();
  return true;
}

/* reason: user=用户点关闭，route=离开宿主页，auto=宿主页收起，disable=设置里关闭助手 */
function undockAssistant(reason){
  if(!docked) return;
  docked = false;
  open = false;
  els.panel.classList.remove("ai-docked");
  els.panel.hidden = true;
  els.panel.setAttribute("role", "dialog");
  els.panel.setAttribute("aria-label", "问沙漏");
  var closeBtn = els.panel.querySelector("[data-ai-close]");
  if(closeBtn){ closeBtn.title = "关闭助手"; closeBtn.setAttribute("aria-label", "关闭助手"); }
  els.fab.hidden = !enabled;
  document.body.classList.remove("ai-open");
  syncTabExpanded(false);
  toggleHistory(false);
  if(els.panel.contains(document.activeElement)){
    try{ els.fab.focus({preventScroll:true}); }catch(e){ /* noop */ }
  }
  var cb = dockOnClose;
  dockOnClose = null;
  if(cb){ try{ cb(reason || "host"); }catch(e){ /* 宿主页回调失败不影响撤挂 */ } }
}

function isAssistantDocked(){ return docked; }

function autoGrow(){
  var t = els.input;
  t.style.height = "auto";
  t.style.height = Math.min(140, t.scrollHeight || 42) + "px";
}

/* ==================== 图片附件 ==================== */

function pickImages(){
  if(!els) return;
  els.file.value = "";
  els.file.click();
}

function hasDraggedFiles(e){
  var types = (e.dataTransfer && e.dataTransfer.types) || [];
  for(var i = 0; i < types.length; i++){
    if(types[i] === "Files") return true;
  }
  return false;
}

function addImages(files){
  var list = Array.prototype.slice.call(files || []).filter(function(f){
    return f && /^image\/(png|jpeg|webp|gif)$/i.test(f.type);
  });
  if(!list.length){ toast("只支持 PNG / JPEG / WebP / GIF 图片", "warn"); return; }
  var room = MAX_IMAGES - pendingImages.length;
  if(room <= 0){ toast("一次最多附 " + MAX_IMAGES + " 张图片", "warn"); return; }
  if(list.length > room){
    toast("一次最多附 " + MAX_IMAGES + " 张图片", "warn");
    list = list.slice(0, room);
  }
  list.forEach(function(file){
    if(file.size > MAX_IMAGE_BYTES){ toast("图片不能超过 8MB：" + (file.name || "图片"), "warn"); return; }
    fitImage(file).then(function(item){
      if(pendingImages.length >= MAX_IMAGES) return;
      pendingImages.push(item);
      renderAttachments();
    }).catch(function(){ toast("图片读取失败：" + (file.name || "图片"), "warn"); });
  });
}

/* 尺寸和体积都没超限就原样发送；超了才等比缩放并转 JPEG，白色兜底避免透明 PNG 变黑 */
function fitImage(file){
  return new Promise(function(resolve, reject){
    var reader = new FileReader();
    reader.onerror = reject;
    reader.onload = function(){
      var raw = String(reader.result || "");
      var img = new Image();
      img.onerror = function(){ reject(new Error("decode")); };
      img.onload = function(){
        var w = img.naturalWidth || 0, h = img.naturalHeight || 0;
        var longest = Math.max(w, h);
        if(longest <= IMAGE_EDGE && file.size <= IMAGE_KEEP_BYTES){
          resolve({ name: file.name || "图片", url: raw, file: file });
          return;
        }
        var scale = longest > IMAGE_EDGE ? IMAGE_EDGE / longest : 1;
        var canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        try{
          resolve({ name: file.name || "图片", url: canvas.toDataURL("image/jpeg", 0.86), file: file });
        }catch(e){
          resolve({ name: file.name || "图片", url: raw, file: file });
        }
      };
      img.src = raw;
    };
    reader.readAsDataURL(file);
  });
}

function renderAttachments(){
  if(!els) return;
  els.attachList.innerHTML = pendingImages.map(function(it, i){
    return '<div class="ai-attach-item">'
      + '<img src="' + esc(it.url) + '" alt="' + esc(it.name) + '" data-ai-att-preview="' + i + '" role="button" tabindex="0" title="点击查看大图" />'
      + '<button class="ai-attach-del" type="button" data-ai-attach-remove="' + i + '" aria-label="移除图片" title="移除">'
      + icon("close", 10) + '</button>'
      + '</div>';
  }).join("");
  els.attachList.hidden = pendingImages.length === 0;
}

function clearAttachments(){
  pendingImages = [];
  if(els) renderAttachments();
}

/* ==================== 启动信息 ==================== */

function loadBootstrap(){
  if(bootPromise) return bootPromise;
  els.sub.textContent = "正在读取当前空间…";
  bootPromise = API.get("/api/ai/assistant/bootstrap").then(function(v){
    boot = v || {};
    renderHead();
    renderSuggestions();
    return boot;
  }).catch(function(ex){
    bootPromise = null;
    els.sub.textContent = "无法读取当前空间";
    els.sub.title = (ex && ex.message) || "";
    els.suggest.innerHTML = '<button type="button" data-ai-retry>重试连接</button>';
    return null;
  });
  return bootPromise;
}

function renderHead(){
  if(!boot) return;
  var parts = [];
  if(ROLE_LABEL[boot.role]) parts.push(ROLE_LABEL[boot.role]);
  parts.push(boot.aiReady
    ? (boot.aiSourceName ? boot.aiSourceName + " 已就绪" : "模型已就绪")
    : "未配置模型");
  if(!boot.canCreate) parts.push("无可写项目");
  els.sub.textContent = parts.join(" · ");
  els.sub.title = boot.aiStatus || "";
  els.foot.textContent = "只读取你有权访问的项目 · 修改前需确认";
  els.foot.title = boot.privacyNotice || "";
  if(!boot.canCreate){
    els.welcomeSub.textContent = "当前空间里你没有可写的项目，助手只能回答问题，不能创建或修改工作项与需求。";
  }
}

/* 按当前页面给两三个更贴近场景的问题，服务端建议补足到 4 个 */
function contextSuggestions(){
  var v = activeView;
  var q = hashParams();
  if(v === "version"){
    /* 版本详情：按当前页签收窄建议；页面上的快捷入口用同一组意图文案 */
    if(!q.id) return ["这个版本进度到哪了？", "现在能发了吗？", "这个版本发布还缺什么？"];
    var vt = q.tab || "home";
    if(vt === "scope"){
      return ["把本版本需求下的工作项补进版本范围", "把本版本工作项对应的需求关联到这个版本",
        "这个版本发布还缺什么？"];
    }
    if(vt === "demands"){
      return ["这个版本的需求还缺什么？", "把本版本工作项对应的需求关联到这个版本",
        "把本版本需求下的工作项补进版本范围"];
    }
    if(vt === "test"){
      return ["这个版本的测试覆盖怎么样？", "把本版本工作项关联的用例带入测试计划",
        "这个版本发布还缺什么？"];
    }
    if(vt === "releases"){
      return ["这个版本发布还缺什么？", "现在能发了吗？", "这次发布要记录哪些信息？"];
    }
    if(vt === "comments"){
      return ["这个版本进度到哪了？", "这个版本发布还缺什么？"];
    }
    return ["这个版本进度和风险怎么样？", "把本版本工作项对应的需求关联到这个版本",
      "把本版本需求下的工作项补进版本范围", "这个版本发布还缺什么？"];
  }
  if(v === "project") return ["这个项目健康度怎么样？", "哪些需求还没排期？", "为这个项目新建一个版本"];
  if(v === "projects") return ["哪个项目风险最高？", "生成本周项目周报摘要", "哪些需求还没排期？"];
  if(v === "messages") return ["这周还有哪些高风险没关闭？", "我手头还有哪些没完成的工作项？"];
  if(v === "release"){
    if(q.plan) return ["这个发布计划还缺什么？", "这个版本现在能发了吗？"];
    return ["发布还缺什么？", "这个版本进度到哪了？"];
  }
  if(v === "record") return ["这个发布计划还缺什么？", "这个版本现在能发了吗？", "这次发布要记录哪些信息？"];
  if(v === "delivery") return q.planId
    ? ["这份计划交付说明还缺什么？", "这个发布计划现在能完成吗？"]
    : ["发布还缺什么？", "这个版本进度到哪了？"];
  if(v === "demands") return ["哪些需求没排期？", "最近改了什么？"];
  if(v === "workload") return ["谁最忙？", "哪个项目风险最高？"];
  if(v === "report") return ["哪个项目风险最高？", "最近改了什么？", "这周团队完成了什么？"];
  if(v === "analysis") return ["最近改了什么？", "哪个项目风险最高？"];
  if(v === "risks") return ["我手头还有哪些没完成的工作项？", "谁最忙？"];
  if(v === "riskregister") return ["还有哪些高风险没关闭？", "哪些风险复盘逾期了？", "登记一条这个项目的风险"];
  if(v === "testcases"){
    /* 测试域按子页面收窄问法：计划详情问计划、覆盖率问覆盖、用例库问评审与新建 */
    var tm = viewModule("testcases");
    var tctx = tm && tm.aiContext ? tm.aiContext() : null;
    if(tctx && tctx.testPlanId){
      return ["这个计划覆盖率怎么样？", "这个计划还有哪些必测没通过？", "这个计划的风险在哪？"];
    }
    if(tctx && tctx.caseId){
      return ["这条用例最近为什么失败？", "这条用例还缺什么步骤？", "这条用例覆盖了哪些需求？"];
    }
    var mode = tm && tm.currentTcMode ? tm.currentTcMode() : "";
    if(mode === "coverage") return ["当前覆盖率怎么样？", "哪些需求还没有用例覆盖？", "哪些必测需求缺少用例？"];
    if(mode === "plans") return ["测试计划进度怎么样？", "哪个计划风险最高？", "为这个项目新建一个测试计划"];
    if(mode === "defects") return ["帮我做缺陷分诊，哪些应该优先处理？", "这个范围的高风险缺陷有哪些？", "最近缺陷趋势怎么样？"];
    if(mode === "cases") return ["为这个项目新建一条用例", "这批用例还缺哪些场景？", "哪些需求还没有用例覆盖？", "这个项目的用例评审进度怎么样？"];
    return ["测试计划进度怎么样？", "为这个项目新建一条用例", "最近一周的测试结论怎么样？"];
  }
  if(v === "branches") return ["这个项目的分支进展怎么样？", "哪些分支还有未完成的工作项？"];
  if(v === "review") return ["这周团队完成了什么？", "这周还有哪些高风险没关闭？"];
  if(v === "board" || v === "mine") return ["我手头还有哪些没完成的工作项？", "谁最忙？"];
  return [];
}

function renderSuggestions(){
  if(!els) return;
  var list = contextSuggestions().concat((boot && boot.suggestions) || []);
  var seen = {};
  list = list.filter(function(s){
    if(!s || seen[s]) return false;
    seen[s] = 1;
    return true;
  });
  els.suggest.innerHTML = list.slice(0, 4).map(function(s){
    return '<button type="button" data-ai-suggest="' + esc(s) + '">' + esc(s) + '</button>';
  }).join("");
}

/* ==================== 对话 ==================== */

function send(text){
  text = String(text == null ? "" : text).trim();
  if(busy) return;
  var images = pendingImages.slice();
  if(!text && !images.length) return;
  /* 服务端要求本轮必须有一句用户文本；只发图片时补一句默认说明 */
  if(!text) text = "请看这张图片，说明你看到了什么。";
  if(text.length > 2000) text = text.slice(0, 2000);
  els.welcome.hidden = true;
  appendUser(text, images);
  transcript.push({ role: "user", content: text });
  /* 图片只挂在内存里的 history 上，persistSession 只存 transcript，不落本机 */
  history.push({ role: "user", content: text, images: images });
  trimHistory();
  els.input.value = "";
  clearAttachments();
  autoGrow();
  requestChat();
}

function requestChat(){
  busy = true;
  setBusy(true);
  var typing = appendTyping();
  var seq = ++chatSeq;
  var ctrl = window.AbortController ? new AbortController() : null;
  abortCtrl = ctrl;

  var body = {
    /* 服务端单条上限 2000 字：历史里的长回答必须截断，否则整轮会被 Bean Validation 拒掉 */
    messages: history.slice(-MAX_HISTORY).map(function(m){
      return { role: m.role, content: String(m.content || "").slice(0, 2000) };
    }),
    context: currentContext()
  };
  /* 只带最新一轮的图片：更早的图片不重发，控制请求体积与图片 token 费用 */
  var lastMsg = body.messages[body.messages.length - 1];
  var lastSrc = history[history.length - 1];
  if(lastMsg && lastMsg.role === "user" && lastSrc && lastSrc.images && lastSrc.images.length){
    lastMsg.images = lastSrc.images.map(function(it){ return it.url; });
  }
  if(draft) body.draft = copyDraft();

  streamChat(body, seq, typing, ctrl);
}

/* 优先走 SSE；不支持流式、代理缓冲或旧版本服务端时，退回原来的整段接口 */
function streamChat(body, seq, typing, ctrl){
  if(!window.fetch || !window.ReadableStream || !window.TextDecoder){
    plainChat(body, seq, typing, ctrl);
    return;
  }
  var typingEl = typing;
  var gotChunk = false;
  var timer = null;
  var timedOut = false;
  var url = API.url("/api/ai/assistant/chat/stream");
  var ws = window.CURRENT_WORKSPACE;
  if(ws) url += (url.indexOf("?") === -1 ? "?" : "&") + "workspace=" + encodeURIComponent(ws);
  var headers = {
    "Content-Type": "application/json;charset=UTF-8",
    "Accept": "text/event-stream",
    "X-XSRF-TOKEN": csrfCookie(),
    "X-Client-Id": window.DS_CLIENT_ID || ""
  };
  if(ctrl){
    timer = setTimeout(function(){
      timedOut = true;
      try{ ctrl.abort(); }catch(e){ /* noop */ }
    }, 180000);
  }
  (async function(){
    try{
      var res = await fetch(url, {
        method: "POST",
        credentials: "same-origin",
        headers: headers,
        body: JSON.stringify(body),
        signal: ctrl && ctrl.signal
      });
      if(res.status === 401){
        window.location.href = API.loginUrl;
        throw { message: "未登录或登录已过期", server: true };
      }
      var ct = res.headers.get("Content-Type") || "";
      /* 只有端点明确不支持（404/405）才可能尚未执行；其它失败绝不复用同一写请求。 */
      if(res.status === 404 || res.status === 405) throw { fallback: true };
      if(!res.ok || ct.indexOf("text/event-stream") < 0){
        throw { message: "助手请求失败（HTTP " + res.status + "），请稍后重试", server: true };
      }
      var reader = res.body.getReader();
      var dec = new TextDecoder();
      var buf = "";
      while(true){
        var chunk = await reader.read();
        if(chunk.done) break;
        buf += dec.decode(chunk.value, { stream: true }).replace(/\r\n/g, "\n");
        var idx;
        while((idx = buf.indexOf("\n\n")) >= 0){
          var block = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          var ev = parseSse(block);
          if(!ev) continue;
          if(ev.event === "delta"){
            var d = safeJson(ev.data);
            if(d && typeof d.text === "string"){
              gotChunk = true;
              if(typingEl){ typingEl.remove(); typingEl = null; }
              showPartial(d.text);
            }
          } else if(ev.event === "final"){
            var payload = safeJson(ev.data);
            if(!payload) throw { message: "回答解析失败，请重试", server: true };
            if(timer){ clearTimeout(timer); timer = null; }
            if(seq !== chatSeq) return;
            if(typingEl) typingEl.remove();
            removePartial();
            finishBusy();
            handleResponse(payload);
            return;
          } else if(ev.event === "error"){
            var err = safeJson(ev.data) || {};
            throw { message: err.message || "助手暂时不可用，请稍后重试", server: true };
          }
        }
      }
      if(seq !== chatSeq) return;
      if(!gotChunk) throw { message: "回答被中断，请重试" };
      throw { message: "回答被中断，请重试" };
    }catch(ex){
      if(timer){ clearTimeout(timer); timer = null; }
      if(seq !== chatSeq) return;
      var aborted = !!(ex && (ex.aborted || ex.name === "AbortError"));
      if(aborted){
        if(typingEl) typingEl.remove();
        finishBusy();
        if(timedOut) appendError("请求超时，请稍后重试", true);
        else appendNote("已停止本次回答");
        return;
      }
      if(ex && ex.fallback && !gotChunk){
        plainChat(body, seq, typingEl || typing, ctrl);
        return;
      }
      if(typingEl) typingEl.remove();
      removePartial();
      finishBusy();
      var message = (ex && ex.message) || "助手暂时不可用，请稍后重试";
      if(ex && (ex.network || ex.name === "TypeError")) message = "网络异常，请检查网络连接后重试";
      appendError(message, true);
    }
  })();
}

function plainChat(body, seq, typing, ctrl){
  API.postWithSignal("/api/ai/assistant/chat", body, ctrl && ctrl.signal).then(function(res){
    if(seq !== chatSeq) return;
    if(typing) typing.remove();
    finishBusy();
    handleResponse(res || {});
  }).catch(function(ex){
    if(seq !== chatSeq) return;
    if(typing) typing.remove();
    finishBusy();
    if(ex && ex.aborted){ appendNote("已停止本次回答"); return; }
    appendError((ex && ex.message) || "助手暂时不可用，请稍后重试", true);
  });
}

function parseSse(block){
  var event = "message";
  var data = [];
  String(block || "").split("\n").forEach(function(line){
    if(!line || line.charAt(0) === ":") return;
    var i = line.indexOf(":");
    var key = i < 0 ? line : line.slice(0, i);
    var val = i < 0 ? "" : line.slice(i + 1);
    if(val.charAt(0) === " ") val = val.slice(1);
    if(key === "event") event = val;
    else if(key === "data") data.push(val);
  });
  return data.length ? { event: event, data: data.join("\n") } : null;
}

function safeJson(text){
  try{ return JSON.parse(text || "{}"); }catch(e){ return null; }
}

function showPartial(text){
  if(!partialEl){
    partialEl = document.createElement("div");
    partialEl.className = "ai-msg bot ai-streaming";
    var body = document.createElement("div");
    body.className = "ai-md";
    partialEl.appendChild(body);
    els.msgs.appendChild(partialEl);
  }
  var target = partialEl.querySelector(".ai-md");
  if(target) target.textContent = text;
  scrollBottom();
}

function removePartial(){
  if(partialEl && partialEl.parentNode) partialEl.parentNode.removeChild(partialEl);
  partialEl = null;
}

function stop(){
  if(abortCtrl){ try{ abortCtrl.abort(); }catch(e){ /* noop */ } }
}

function finishBusy(){
  busy = false;
  abortCtrl = null;
  setBusy(false);
}

function setBusy(on){
  els.send.classList.toggle("stop", on);
  els.send.setAttribute("aria-label", on ? "停止" : "发送");
  els.send.innerHTML = on ? icon("close", 14) : icon("up", 16);
}

function handleResponse(res){
  var answer = String(res.answer || "").trim();
  var question = String(res.question || "").trim();
  var links = res.links || [];

  if(!answer && !question){
    answer = "我没有找到明确的答案。可以打开帮助中心，或换个说法再问一次。";
    if(!links.length){
      links = [
        { label: "常见问题", href: "help.html#/faq" },
        { label: "用户使用手册", href: "help.html#/manual" }
      ];
    }
  }

  if(answer){
    transcript.push({ role: "assistant", content: answer, localOnly: res.intent === "query" });
    /* 查询类回答可能带需求/版本标题：只在本地展示，下一轮不发给模型 */
    if(res.intent !== "query") history.push({ role: "assistant", content: answer });
    trimHistory();
  }
  var bot = appendBot(answer, links, {
    intent: res.intent,
    queryType: res.queryType,
    contextLabel: res.contextLabel,
    sourceLabel: res.sourceLabel,
    asOf: res.asOf,
    degraded: res.degraded,
    degradedReason: res.degradedReason
  });
  /* 查询结果只渲染、不写进 history：标题和指标不能随下一轮对话发给模型 */
  if(res.intent === "query"){
    if(res.facts && res.facts.length) appendFacts(bot, res.facts);
    if(res.tasks && res.tasks.length) appendTaskList(bot, res.tasks);
  }
  if(res.uiAction) appendCapability(bot, res.uiAction);
  if(res.executed){
    var executedKind = res.executed.kind;
    afterConfirm(executedKind === "demand" ? "demand_action"
      : executedKind === "reminder" ? "set_reminder"
      : executedKind === "watch" ? "watch_object" : "update_task", res.executed);
  }
  if(question && answer.indexOf(question) === -1){
    var q = document.createElement("div");
    q.className = "ai-msg note";
    q.textContent = "需要你补充：" + question;
    els.msgs.appendChild(q);
    scrollBottom();
  }

  if(res.intent === "plan" && res.plan && res.requestId){
    clearDraft();
    planRequestId = res.requestId;
    planEdits = {};
    planRunning = false;
    planState = normalizePlan(res.plan);
    planRunId = res.requestId;
    planRunStatus = "draft";
    planCancelRequested = false;
    applyPlanDefaults();
    renderPlan();
  } else if(res.requestId && res.draft){
    planState = null;
    planRequestId = "";
    planEdits = {};
    planRunning = false;
    planRunId = "";
    planRunStatus = "";
    planCancelRequested = false;
    missing = res.missing || [];
    draft = normalizeDraft(res.draft);
    requestId = res.requestId;
    renderDraft();
  } else if(ACTION_INTENTS[res.intent] && !draft && !question){
    /* 模型想执行操作却没给可用草稿：只提示补充，不凭空造卡片 */
    appendNote("请把要操作的对象（工作项或需求标题）和所属项目再说具体一点。");
  }
  if(transcript.length) persistSession();
}

/* ==================== 页面能力动作卡 ====================
   服务端确认当前页有目标（文档/需求）且能力可用后才下发；按钮只带能力 id 与目标 id，
   执行仍走对应页面自己的 AI 链路（进度弹窗、草稿勾选、确认落库都不绕过）。 */

function appendCapability(container, action){
  if(!action || !action.capabilityId) return;
  var params = action.params || {};
  var card = document.createElement("div");
  card.className = "ai-cap-card";
  card.innerHTML =
    '<div class="ai-cap-head">' + icon("ai", 14) + '<span>' + esc(action.label || "页面能力") + '</span></div>' +
    (action.hint ? '<div class="ai-cap-hint">' + esc(action.hint) + '</div>' : "") +
    '<div class="ai-cap-foot">' +
      '<button class="btn sm primary" type="button" data-ai-capability="' + esc(action.capabilityId) + '"' +
        ' data-ai-cap-doc="' + esc(params.docId || "") + '"' +
        ' data-ai-cap-demand="' + esc(params.demandId || "") + '"' +
        ' data-ai-cap-task="' + esc(params.taskId || "") + '"' +
        ' data-ai-cap-case="' + esc(params.caseId || "") + '"' +
        ' data-ai-cap-version="' + esc(params.versionId || "") + '"' +
        ' data-ai-cap-plan="' + esc(params.planId || "") + '"' +
        ' data-ai-cap-question="' + esc(params.question || "") + '">开始</button>' +
    '</div>';
  /* 能力卡属于回答正文的补充，统一动作行（复制/更短/…）始终排在最后 */
  container.insertBefore(card, container.querySelector(".ai-actions"));
  scrollBottom();
}

function runCapability(capId, params){
  params = params || {};
  if(capId === "demand.split"){
    if(!params.demandId){ appendError("当前页没有可拆分的需求，请先打开需求详情。"); return; }
    closePanel();
    loadView("demands").then(function(m){
      if(m && m.openDemandSplitById) m.openDemandSplitById(params.demandId);
    }).catch(function(){ /* loadView 已给出提示 */ });
    return;
  }
  /* 字段草稿：先切到可编辑的表单/抽屉，再交给字段级 AI 链路；生成与采纳仍由用户确认 */
  if(capId === "field.task_done"){
    closePanel();
    var drawer = document.querySelector("#taskDrawer .drawer");
    var editBtn = document.getElementById("btnDrawerEdit");
    if(drawer && drawer.classList.contains("read-mode") && editBtn && !editBtn.hidden){
      editBtn.click();
      setTimeout(function(){ runPageCapability("field.task_done"); }, 220);
    }else{
      runPageCapability("field.task_done");
    }
    return;
  }
  if(capId === "field.acceptance"){
    if(!params.demandId){ appendError("当前页没有打开的需求，请先打开需求详情。"); return; }
    closePanel();
    loadView("demands").then(function(m){
      if(m && m.aiAcceptanceById) m.aiAcceptanceById(params.demandId);
    }).catch(function(){ /* loadView 已给出提示 */ });
    return;
  }
  if(capId === "case.steps"){
    if(!params.caseId){ appendError("当前页没有打开的用例，请先打开用例详情。"); return; }
    closePanel();
    loadView("testcases").then(function(m){
      if(m && m.aiStartCaseSteps) m.aiStartCaseSteps(params.caseId);
    }).catch(function(){ /* loadView 已给出提示 */ });
    return;
  }
  if(capId === "case.audit"){
    closePanel();
    loadView("testcases").then(function(m){
      if(m && m.aiStartCaseAudit) m.aiStartCaseAudit();
    }).catch(function(){ /* loadView 已给出提示 */ });
    return;
  }
  if(capId === "plan.audit"){
    if(!params.planId){ appendError("当前页没有打开的测试计划，请先打开计划详情。"); return; }
    closePanel();
    loadView("testcases").then(function(m){
      if(m && m.aiStartPlanAudit) m.aiStartPlanAudit(params.planId);
    }).catch(function(){ /* loadView 已给出提示 */ });
    return;
  }
  if(capId === "demand.comment_summary"){
    if(!params.demandId){ appendError("当前页没有打开的需求，请先打开需求详情。"); return; }
    closePanel();
    loadView("demands").then(function(m){
      if(m && m.openDemandCommentSummary) m.openDemandCommentSummary(params.demandId);
    }).catch(function(){ /* loadView 已给出提示 */ });
    return;
  }
  if(capId === "task.comment_summary"){
    if(!params.taskId){ appendError("当前页没有打开的工作项，请先打开工作项详情。"); return; }
    closePanel();
    openTaskById(params.taskId).then(function(ok){
      if(!ok) return;
      setTimeout(function(){
        var btn = document.getElementById("taskCommentAiBtn");
        if(btn && !btn.hidden && !btn.disabled) btn.click();
      }, 260);
    });
    return;
  }
  if(capId === "demand.prd"){
    if(!params.demandId){ appendError("当前页没有打开的需求，请先打开需求详情。"); return; }
    closePanel();
    loadView("demands").then(function(m){
      if(m && m.aiPrdById) m.aiPrdById(params.demandId);
    }).catch(function(){ /* loadView 已给出提示 */ });
    return;
  }
  if(capId === "release.summary"){
    var scope = null;
    if(params.versionId) scope = { scopeType: "version", scopeId: params.versionId };
    else if(params.planId) scope = { scopeType: "plan", scopeId: params.planId };
    if(!scope){ appendError("当前页没有打开的版本或发布计划，请先打开交付说明。"); return; }
    closePanel();
    openReleaseSummary(scope);
    return;
  }
  if(capId === "release.notice"){
    var noticeScope = null;
    if(params.versionId) noticeScope = { scopeType: "version", scopeId: params.versionId };
    else if(params.planId) noticeScope = { scopeType: "plan", scopeId: params.planId };
    if(!noticeScope){ appendError("当前页没有打开的版本或发布计划，请先打开交付说明。"); return; }
    closePanel();
    openReleaseSummary(noticeScope, "notice");
    return;
  }
  /* 只读能力：不在前端拼数字，直接把问题交给助手，由服务端按可见范围取数 */
  if(capId === "project.digest"){
    openAssistantWith("生成本周项目周报摘要", { send: true });
    return;
  }
  if(capId === "bug.triage"){
    openAssistantWith("帮我做缺陷分诊，看看哪些缺陷应该优先处理", { send: true });
    return;
  }
  if(capId === "access.explain"){
    openAssistantWith("我为什么看不到这个项目？我的权限是什么", { send: true });
    return;
  }
  if(capId === "doc.search"){
    /* 跨文档检索需要具体关键词：放进输入框，用户补完再发送 */
    openAssistantWith("跨文档检索：", { replace: true });
    focusAssistantInput();
    return;
  }
  /* 报表三页：直接走该页已有的 AI 生成入口，进度、用量与导出保持原样 */
  if(capId === "report.weekly"){
    closePanel();
    loadView("review").then(function(m){ if(m && m.aiRunWeeklyReport) m.aiRunWeeklyReport(); })
      .catch(function(){ /* loadView 已给出提示 */ });
    return;
  }
  if(capId === "report.team_draft"){
    closePanel();
    loadView("review").then(function(m){ if(m && m.aiRunTeamDraft) m.aiRunTeamDraft(); })
      .catch(function(){ /* loadView 已给出提示 */ });
    return;
  }
  if(capId === "report.investment"){
    closePanel();
    loadView("investment").then(function(m){ if(m && m.aiRunInvestmentSummary) m.aiRunInvestmentSummary(); })
      .catch(function(){ /* loadView 已给出提示 */ });
    return;
  }
  if(capId === "report.portfolio"){
    closePanel();
    loadView("portfolio").then(function(m){ if(m && m.openPortfolioAi) m.openPortfolioAi(); })
      .catch(function(){ /* loadView 已给出提示 */ });
    return;
  }
  var docId = params.docId;
  if(!docId && activeView === "requirements"){
    var rm = viewModule("requirements");
    if(rm && rm.aiContextDoc) docId = rm.aiContextDoc();
  }
  if(!docId){ appendError("当前页没有打开的需求文档，请先打开文档，或从文档页右上角的 AI 菜单操作。"); return; }
  closePanel();
  loadView("requirements").then(function(m){
    if(m && m.runDocAiCapability) m.runDocAiCapability(capId, docId, params.question || "");
  }).catch(function(){ /* loadView 已给出提示 */ });
}

function trimHistory(){
  if(history.length > MAX_HISTORY) history = history.slice(-MAX_HISTORY);
  if(transcript.length > MAX_HISTORY * 2) transcript = transcript.slice(-MAX_HISTORY * 2);
  saveHistory();
}

/* ==================== 消息渲染 ==================== */

function appendUser(text, images){
  var el = document.createElement("div");
  el.className = "ai-msg user";
  if(images && images.length){
    var box = document.createElement("div");
    box.className = "ai-msg-imgs";
    images.forEach(function(it){
      var im = document.createElement("img");
      im.src = it.url;
      im.alt = it.name || "图片";
      im.dataset.aiMsgPreview = "";
      im.setAttribute("role", "button");
      im.tabIndex = 0;
      im.title = "点击查看大图";
      im.addEventListener("click", function(){ openAttPreview({ file: it.file }); });
      box.appendChild(im);
    });
    el.appendChild(box);
  }
  var body = document.createElement("div");
  body.className = "ai-msg-text";
  body.textContent = text;
  el.appendChild(body);
  els.msgs.appendChild(el);
  scrollBottom();
}

function appendBot(text, links, meta){
  meta = meta || {};
  var el = document.createElement("div");
  el.className = "ai-msg bot";
  if(meta.contextLabel){
    var ctx = document.createElement("div");
    ctx.className = "ai-context";
    ctx.textContent = "当前上下文 · " + meta.contextLabel;
    el.appendChild(ctx);
  }
  var body = document.createElement("div");
  body.className = "ai-md";
  el.appendChild(body);
  els.msgs.appendChild(el);
  renderMarkdown(body, text || "");
  if(links && links.length) appendLinkChips(el, links);
  if(meta.intent) appendFeedback(el, meta);
  if(meta.degradedReason){
    var note = document.createElement("div");
    note.className = "ai-degraded";
    note.innerHTML = icon("infoCircle", 14) + '<span>' + esc(meta.degradedReason) + '</span>';
    el.appendChild(note);
  }
  if(meta.sourceLabel || meta.asOf){
    var prov = document.createElement("div");
    prov.className = "ai-provenance";
    prov.textContent = (meta.asOf ? "数据截至 " + meta.asOf : "")
      + (meta.sourceLabel ? (meta.asOf ? " · " : "") + "来源：" + meta.sourceLabel : "");
    el.appendChild(prov);
  }
  appendBotActions(el);
  scrollBottom();
  return el;
}

/* ==================== 统一结果卡动作 ====================
   每条回答都可复制；「更短 / 更严格 / 重新生成」只挂在最近一条回答上，
   因为它们作用于当前对话的最后一轮，挂在旧回答上会改错对象。 */
var lastBotActionsEl = null;
function appendBotActions(el){
  var row = document.createElement("div");
  row.className = "ai-actions";
  row.innerHTML = '<button type="button" data-ai-copy>复制</button>'
    + '<button type="button" data-ai-transform="short" title="把最近一条回答压缩成要点">更短</button>'
    + '<button type="button" data-ai-transform="strict" title="补边界条件、风险与依据，重新回答最近一问">更严格</button>'
    + '<button type="button" data-ai-regen title="用同一个问题再问一次">重新生成</button>';
  el.appendChild(row);
  if(lastBotActionsEl && lastBotActionsEl !== row){
    Array.prototype.slice.call(lastBotActionsEl.querySelectorAll("[data-ai-transform],[data-ai-regen]"))
      .forEach(function(b){ lastBotActionsEl.removeChild(b); });
  }
  lastBotActionsEl = row;
}

function botAnswerText(el){
  var md = el && el.querySelector(".ai-md");
  return md ? (md.innerText || md.textContent || "").trim() : "";
}

function botQuestionText(el){
  var prev = el && el.previousElementSibling;
  while(prev){
    if(prev.classList.contains("user")){
      var t = prev.querySelector(".ai-msg-text");
      return t ? (t.textContent || "").trim() : "";
    }
    prev = prev.previousElementSibling;
  }
  return "";
}

function copyBotAnswer(el){
  var text = botAnswerText(el);
  if(!text){ toast("这条回答没有可复制的正文", "warn"); return; }
  copyToClipboard(text, "已复制回答");
}

function regenerateAnswer(el){
  if(busy) return;
  var q = botQuestionText(el);
  if(!q){ toast("找不到这条回答对应的问题，无法重新生成", "warn"); return; }
  send(q);
}

function transformAnswer(kind){
  if(busy) return;
  send(kind === "short"
    ? "把上一条回答压缩成不超过 5 条要点，保留关键数字、结论和可点击入口。"
    : "请用更严格的标准重答上一条问题：补上边界条件、风险与你无法确认的信息，并说明依据，不要泛泛而谈。");
}

function appendFacts(container, facts){
  var wrap = document.createElement("div");
  wrap.className = "ai-facts";
  var count = 0;
  (facts || []).forEach(function(f){
    if(!f || f.label == null || f.value == null) return;
    var row = document.createElement(f.href && isSafeHref(f.href) ? "button" : "div");
    row.className = "ai-fact tone-" + (f.tone || "normal");
    if(row.tagName === "BUTTON"){
      row.type = "button";
      row.setAttribute("data-ai-href", f.href);
    }
    row.innerHTML = '<span class="ai-fact-label">' + esc(f.label) + '</span>'
      + '<span class="ai-fact-value">' + esc(f.value) + '</span>';
    wrap.appendChild(row);
    count++;
  });
  if(!count) return;
  var links = container.querySelector(".ai-links");
  var actions = container.querySelector(".ai-actions");
  container.insertBefore(wrap, links || actions || null);
  scrollBottom();
}

function appendFeedback(container, meta){
  var wrap = document.createElement("div");
  wrap.className = "ai-feedback";
  var intent = esc(meta.intent || "");
  var query = esc(meta.queryType || "");
  wrap.innerHTML = '<span>这条回答</span>'
    + '<button type="button" data-ai-fb="1" data-ai-intent="' + intent + '" data-ai-query="' + query + '">有用</button>'
    + '<button type="button" data-ai-fb="0" data-ai-intent="' + intent + '" data-ai-query="' + query + '">没用</button>';
  container.appendChild(wrap);
}

function sendFeedback(btn){
  var wrap = btn.parentNode;
  if(!wrap || wrap.getAttribute("data-ai-sent")) return;
  wrap.setAttribute("data-ai-sent", "1");
  Array.prototype.slice.call(wrap.querySelectorAll("button")).forEach(function(b){
    b.disabled = true;
    if(b === btn) b.classList.add("on");
  });
  API.post("/api/ai/assistant/feedback", {
    helpful: btn.getAttribute("data-ai-fb") === "1" ? 1 : 0,
    intent: btn.getAttribute("data-ai-intent") || "",
    queryType: btn.getAttribute("data-ai-query") || ""
  }).catch(function(){ /* 反馈失败不打断对话 */ });
}

function appendTaskList(container, tasks){
  var wrap = document.createElement("div");
  wrap.className = "ai-results";
  tasks.forEach(function(t){
    if(!t || !isSafeHref(t.href)) return;
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ai-result";
    b.setAttribute("data-ai-href", t.href);
    var meta = [t.projectName, t.columnName, t.dueDate ? ("截止 " + t.dueDate) : ""].filter(Boolean).join(" · ");
    b.innerHTML = '<span class="ai-result-title">' + (t.blocked ? '<em class="ai-result-flag">被阻塞</em>' : "") + esc(t.title || "") + '</span>'
      + (meta ? '<span class="ai-result-meta">' + esc(meta) + '</span>' : "");
    wrap.appendChild(b);
  });
  if(!wrap.childNodes.length) return;
  var links = container.querySelector(".ai-links");
  var actions = container.querySelector(".ai-actions");
  container.insertBefore(wrap, links || actions || null);
  scrollBottom();
}

function appendNote(text){
  var el = document.createElement("div");
  el.className = "ai-msg note";
  el.textContent = text;
  els.msgs.appendChild(el);
  scrollBottom();
}

function appendError(text, canRetry){
  var el = document.createElement("div");
  el.className = "ai-msg error";
  el.textContent = text;
  if(canRetry){
    var retry = document.createElement("button");
    retry.type = "button";
    retry.className = "ai-retry";
    retry.setAttribute("data-ai-retry-answer", "");
    retry.textContent = "重试";
    el.appendChild(retry);
  }
  els.msgs.appendChild(el);
  if(/未配置|配置 AI|API Key|密钥|模型/.test(text)){
    appendLinkChips(el, [{ label: "前往 AI 设置", href: "#/profile" }]);
  }
  scrollBottom();
}

function appendTyping(){
  var el = document.createElement("div");
  el.className = "ai-msg bot typing";
  el.innerHTML = '<span class="ai-typing-dot"></span><span class="ai-typing-dot"></span><span class="ai-typing-dot"></span>';
  els.msgs.appendChild(el);
  scrollBottom();
  return { remove: function(){ if(el.parentNode) el.parentNode.removeChild(el); } };
}

function scrollBottom(){
  els.body.scrollTop = els.body.scrollHeight;
}

/* 只允许站内视图与帮助中心；模型或文档里出现的其他链接一律丢弃 */
function isSafeHref(href){
  href = String(href || "");
  if(href.indexOf("#/") === 0) return true;
  return href.indexOf("help.html#/") === 0;
}

function appendLinkChips(container, links){
  var wrap = document.createElement("div");
  wrap.className = "ai-links";
  var count = 0;
  (links || []).forEach(function(l){
    if(!l) return;
    var href = String(l.href || "");
    if(!isSafeHref(href)) return;
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ai-link";
    b.setAttribute("data-ai-href", href);
    var ext = href.indexOf("help.html") === 0;
    b.innerHTML = esc(l.label || href) + icon(ext ? "extlink" : "right", 12);
    wrap.appendChild(b);
    count++;
  });
  if(count) container.appendChild(wrap);
}

function renderMarkdown(body, text){
  /* 先放纯文本：渲染库还没到时气泡不留空，到了再换成排版后的内容 */
  if(!(window.marked && window.DOMPurify)) body.textContent = text;
  ensureMarkdown().then(function(ok){
    if(!ok){
      body.textContent = text;
      scrollBottom();
      return;
    }
    var html = "";
    try{ html = window.marked.parse(text, { gfm: true, breaks: true }); }catch(e){ html = ""; }
    body.innerHTML = window.DOMPurify.sanitize(html);
    Array.prototype.slice.call(body.querySelectorAll("a")).forEach(function(a){
      var href = a.getAttribute("href") || "";
      if(isSafeHref(href)){
        a.setAttribute("data-ai-href", href);
      }else{
        a.parentNode.replaceChild(document.createTextNode(a.textContent || ""), a);
      }
    });
    scrollBottom();
  });
}

function ensureMarkdown(){
  if(window.marked && window.DOMPurify) return Promise.resolve(true);
  if(mdPromise) return mdPromise;
  function load(src){
    return new Promise(function(resolve, reject){
      var s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  mdPromise = load(API.url("/vendor/markdown/marked.min.js"))
    .then(function(){ return load(API.url("/vendor/markdown/purify.min.js")); })
    .then(function(){ return true; })
    .catch(function(){ mdPromise = null; return false; });
  return mdPromise;
}

/* ==================== 草稿卡片 ====================
   四类动作共用一张卡：create_task 建工作项 / create_demand 提需求 / demand_action 需求流转 / move_task 工作项移列。
   卡片上的选项全部来自服务端草稿（可写项目、当前可执行流转、可排期版本、看板列、按可见范围检索出的候选）；
   前端只负责展示和改选，确认时服务端会按当前权限与目标最新状态重新校验。 */

var ITEM_KINDS = ["新功能", "体验优化", "缺陷", "其他"];
var NOTE_REQUIRED = { rej: 1, replan: 1, unplan: 1, cancel: 1, restore: 1 };
var ACTION_NAME = { pass: "通过", rej: "拒绝", plan: "排期", replan: "调期", unpass: "撤回评审",
  unplan: "撤销排期", cancel: "取消", restore: "恢复", reopen: "重新打开" };
var STATUS_NAME = { review: "待评审", pass: "已通过", plan: "已排期", done: "已完成", closed: "已关闭", rej: "已拒绝", canceled: "已取消", cancelled: "已取消" };
/* 拒绝 / 取消的落点是已关闭（关闭原因区分），重开回到待评审，恢复回到已通过 */
var TARGET_STATUS = { pass: "pass", rej: "closed", plan: "plan", replan: "plan", unpass: "review",
  reopen: "review", unplan: "pass", restore: "pass", cancel: "closed" };
var CARD_TITLE = { create_task: "待确认的工作项", create_demand: "待确认的需求",
  demand_action: "待确认的需求流转", move_task: "待确认的工作项流转", update_task: "待确认的工作项更新",
  update_demand: "待确认的需求更新", update_doc: "待确认的文档更新", update_case: "待确认的用例更新",
  create_test_case: "待确认的测试用例", update_version: "待确认的版本更新",
  add_subtask: "待确认的子任务", add_dependency: "待确认的工作项依赖",
  add_comment: "待确认的评论", log_time: "待确认的工时记录", create_version: "待确认的版本",
  create_test_plan: "待确认的测试计划", set_test_plan_status: "待确认的计划状态流转",
  add_test_plan_cases: "待确认的带入用例", assign_test_plan_cases: "待确认的用例分派",
  remove_test_plan_cases: "待确认的用例移出", copy_test_plan: "待确认的计划复制",
  batch_update_tasks: "待确认的批量调整",
  update_version_scope: "待确认的版本范围调整", backfill_version_demands: "待确认的需求补齐",
  attach_version_demands: "待确认的需求关联", attach_demand_tasks: "待确认的版本范围补充",
  attach_version_cases: "待确认的用例带入",
  save_release_plan: "待确认的发布计划", run_test_case: "待确认的执行结果",
  file_case_defect: "待确认的缺陷", batch_run_test_plan: "待确认的批量执行",
  review_test_cases: "待确认的用例评审", save_milestone: "待确认的里程碑",
  save_category: "待确认的分类", grant_project_access: "待确认的项目授权",
  create_doc: "待确认的文档", save_risk: "待确认的风险登记",
  set_reminder: "待确认的定时提醒", watch_object: "待确认的关注",
  publication_judge: "待确认的发布标记",
  version_action: "待确认的版本状态流转", set_branch_status: "待确认的分支状态流转" };
var DEP_TYPES = [{ value:"FS", label:"FS · 完成后开始" }, { value:"SS", label:"SS · 同时开始" },
  { value:"FF", label:"FF · 同时完成" }, { value:"SF", label:"SF · 完成后完成" }];
var COMMENT_TARGETS = [{ value:"demand", label:"需求" }, { value:"task", label:"工作项" }];
var PLAN_STATUS = [{ value:"draft", label:"草稿" }, { value:"running", label:"进行中" }, { value:"done", label:"已完成" }];
/* 用例类型 / 适用阶段：与服务端 normalizeCaseType / normalizeCaseStage 枚举保持一致 */
var CASE_TYPE_OPTIONS = [["functional","功能"],["api","接口"],["perf","性能"],["security","安全"],["compat","兼容"],["usability","易用"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var CASE_STAGE_OPTIONS = [["smoke","冒烟"],["regress","回归"],["accept","验收"],["system","系统"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var RUN_STATUS_OPTIONS = [["passed","通过"],["failed","失败"],["blocked","阻塞"],["skipped","跳过"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var REVIEW_DECISION_OPTIONS = [["approve","通过"],["reject","驳回"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var RP_STATUS_OPTIONS = [["draft","草稿"],["ready","就绪"],["canceled","已取消"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var RP_ENV_OPTIONS = [["production","生产"],["staging","预发"],["test","测试"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var RP_COVERAGE_OPTIONS = [["full","全量"],["partial","灰度"],["unknown","未知"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var ACCESS_OPTIONS = [["write","可写"],["read","只读"],["test","可测试"],["none","不可见"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var VISIBILITY_OPTIONS = [["team","团队共享"],["members","指定成员"],["personal","仅自己"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var DOC_TYPE_OPTIONS = [["requirement","需求"],["technical","技术方案"],["acceptance","测试验收"],["other","其他"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
/* 风险等级 / 状态：与服务端 normalizeRiskLevel / normalizeRiskStatus 枚举保持一致 */
var RISK_LEVEL_OPTIONS = [["low","低"],["medium","中"],["high","高"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var RISK_STATUS_OPTIONS = [["open","待处理"],["monitoring","跟进中"],["closed","已关闭"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
/* 版本状态流转 / 分支状态：与服务端 normalizeLifecycleAction / normalizeBranchStatus 枚举一致 */
var VERSION_ACTION_OPTIONS = [["start","开始开发"],["close","关闭版本"],["cancel","取消版本"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var BRANCH_STATUS_OPTIONS = [["dev","开发中"],["testing","待测试"],["merging","待合并"],["released","已发布"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
function versionStatusName(v){
  if(v === "planned") return "计划中";
  if(v === "active") return "进行中";
  if(v === "closed") return "已关闭";
  if(v === "canceled") return "已取消";
  if(v === "released") return "已发布";
  return v ? String(v) : "";
}
function branchStatusName(v){
  if(v === "dev") return "开发中";
  if(v === "testing") return "待测试";
  if(v === "merging") return "待合并";
  if(v === "released") return "已发布";
  return v ? String(v) : "";
}
var MILESTONE_KIND_OPTIONS = [["manual","手动"],["version","版本型"],["tasks","工作项型"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
function optionLabelOf(options, value, fallback){
  var hit = list(options).filter(function(o){ return o && o.value === value; })[0];
  return hit ? hit.label : (fallback || value || "");
}
function releasePlanStatusName(v){
  if(v === "draft") return "草稿";
  if(v === "ready") return "就绪";
  if(v === "canceled") return "已取消";
  if(v === "completed") return "已完成";
  return v ? String(v) : "";
}
function planStatusName(v){ if(v === "draft") return "草稿"; if(v === "running") return "进行中"; if(v === "done") return "已完成"; return v ? String(v) : ""; }

function list(v){ return Array.isArray(v) ? v.slice() : []; }
function stripDepPrefix(v){ v = String(v || ""); return v.indexOf("dep:") === 0 ? v.slice(4) : v; }
function isFutureDate(v){ return !!v && String(v).slice(0, 10) > todayText(); }
function todayText(){
  var d = new Date();
  return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
}
function taskCandidates(d){ return list(d.taskCandidates).filter(function(c){ return String(c.value).indexOf("dep:") !== 0; }); }
function predecessorCandidates(d){
  return list(d.taskCandidates).filter(function(c){ return String(c.value).indexOf("dep:") === 0; })
    .map(function(c){ return { value: stripDepPrefix(c.value), label: c.label }; });
}
function hasDemandUpdate(d){ return hasUpdateFields(d, "update_demand"); }
/* clearFields 只认服务端允许清空的字段；负责人/优先级/标题/类型的留空仍是不修改。 */
var CLEARABLE_UPDATE_FIELDS = {
  update_task: ["startDate", "dueDate", "description", "categoryId"],
  update_demand: ["description", "acceptText", "source", "expectDate", "plannedStart", "plannedEnd",
    "categoryId", "proposedDate", "reviewerUserId", "wsjfBusiness", "wsjfUrgency", "wsjfRisk", "wsjfEffort"],
  update_doc: ["docCategoryId", "docParentId"],
  update_case: ["precondition", "testData"],
  update_version: ["description", "startDate", "targetDate"]
};
function isUpdateCleared(d, action, field){
  return list(d.clearFields).some(function(f){ return f === field; })
    && list(CLEARABLE_UPDATE_FIELDS[action] || []).indexOf(field) >= 0;
}
function hasVal(v){ return v !== "" && v != null; }
function hasUpdateFields(d, action){
  var values;
  if(action === "update_task"){
    values = [d.title, d.itemType, d.severity, d.taskCategoryId, d.ownerUserId, d.priority,
      d.startDate, d.dueDate, d.description, d.linkDemandId];
  } else if(action === "update_doc"){
    values = [d.title, d.docCategoryId, d.docParentId];
  } else if(action === "update_case"){
    values = [d.title, d.precondition, d.testData, d.priority, d.caseType, d.stage, d.caseModuleId,
      list(d.steps).length ? "steps" : ""];
  } else if(action === "update_version"){
    values = [d.title, d.description, d.startDate, d.targetDate];
  } else {
    values = [d.title, d.description, d.acceptText, d.source, d.itemKind, d.priority, d.expectDate,
      d.plannedStart, d.plannedEnd, d.categoryId, d.proposedDate, d.reviewerUserId,
      d.wsjfBusiness, d.wsjfUrgency, d.wsjfRisk, d.wsjfEffort];
  }
  if(values.some(hasVal)) return true;
  var clearable = CLEARABLE_UPDATE_FIELDS[action] || [];
  return list(d.clearFields).some(function(f){ return clearable.indexOf(f) >= 0; });
}
function validMinutes(v){ v = Number(v); return isFinite(v) && v >= 1 && v <= 1440 ? Math.floor(v) : null; }
function markUpdateCleared(d, field, cleared){
  var fields = list(d.clearFields).filter(function(f){ return f !== field; });
  if(cleared) fields.push(field);
  d.clearFields = fields;
}
function updateFieldsPayload(p, d){
  ["title", "description", "acceptText", "source", "itemKind", "priority", "expectDate", "plannedStart",
    "plannedEnd", "categoryId", "proposedDate", "reviewerUserId"].forEach(function(f){
    if(d[f]) p[f] = d[f];
  });
  /* WSJF 允许 0 分，不能用真假判断 */
  ["wsjfBusiness", "wsjfUrgency", "wsjfRisk", "wsjfEffort"].forEach(function(f){
    if(d[f] != null && d[f] !== "") p[f] = Number(d[f]);
  });
  p.clearFields = list(d.clearFields);
}

function normalizeDraft(d){
  var action = CARD_TITLE[d.action] ? d.action : "create_task";
  return {
    action: action,
    title: d.title || "",
    description: d.description || "",
    itemType: TYPE_LABEL[d.itemType] ? d.itemType : (d.action === "update_task" ? "" : "task"),
    reqId: d.reqId || "",
    projectName: d.projectName || "",
    priority: d.priority || "",
    startDate: d.startDate || "",
    dueDate: d.dueDate || "",
    targetDate: d.targetDate || "",
    severity: d.severity || "",
    boardColumn: d.boardColumn || "backlog",
    fromDemand: !!d.fromDemand,
    itemKind: ITEM_KINDS.indexOf(d.itemKind) >= 0 ? d.itemKind : (d.action === "update_demand" ? "" : "新功能"),
    source: d.source || "",
    acceptText: d.acceptText || "",
    expectDate: d.expectDate || "",
    plannedStart: d.plannedStart || "",
    plannedEnd: d.plannedEnd || "",
    demandId: d.demandId || "",
    demandTitle: d.demandTitle || "",
    demandStatus: d.demandStatus || "",
    demandStatusName: d.demandStatusName || STATUS_NAME[d.demandStatus] || "",
    demandCloseStage: d.demandCloseStage || d.closeStage || "",
    demandAction: d.demandAction || "",
    note: d.note || "",
    versionId: d.versionId || "",
    versionName: d.versionName || "",
    taskId: d.taskId || "",
    taskTitle: d.taskTitle || "",
    taskQuery: d.taskQuery || "",
    ownerUserId: d.ownerUserId || "",
    ownerName: d.ownerName || "",
    ownerOptions: list(d.ownerOptions),
    linkDemandId: d.linkDemandId || "",
    linkDemandTitle: d.linkDemandTitle || "",
    linkDemandQuery: d.linkDemandQuery || "",
    dependsOnTaskId: stripDepPrefix(d.dependsOnTaskId),
    dependsOnTaskTitle: d.dependsOnTaskTitle || d.dependsOnTaskTitleDisplay || "",
    dependsOnTaskQuery: d.dependsOnTaskQuery || "",
    dependencyType: DEP_TYPES.some(function(t){ return t.value === d.dependencyType; }) ? d.dependencyType : "FS",
    lagDays: typeof d.lagDays === "number" ? d.lagDays : 0,
    commentTargetType: d.commentTargetType === "demand" ? "demand" : "task",
    content: d.content || "",
    mentionUserIds: list(d.mentionUserIds),
    mentionOptions: list(d.mentionOptions),
    mentionNames: list(d.mentionNames),
    timeDate: d.timeDate || "",
    minutes: typeof d.minutes === "number" ? d.minutes : null,
    forUserId: d.forUserId || "",
    forUserName: d.forUserName || "",
    timeNote: d.timeNote || "",
    clearFields: list(d.clearFields),
    touchedUpdate: Object.assign({}, d.touchedUpdate || {}),
    originalUpdate: Object.assign({
      ownerUserId: d.ownerUserId || "", priority: d.priority || "", startDate: d.startDate || "",
      dueDate: d.dueDate || "", description: d.description || "", title: d.title || "",
      acceptText: d.acceptText || "", source: d.source || "", itemKind: d.itemKind || "",
      expectDate: d.expectDate || "", plannedStart: d.plannedStart || "", plannedEnd: d.plannedEnd || ""
    }, d.originalUpdate || {}),
    bindTask: !!d.bindTask,
    bindTaskId: d.bindTaskId || "",
    bindTaskTitle: d.bindTaskTitle || "",
    currentColumn: d.currentColumn || "",
    currentColumnName: d.currentColumnName || "",
    targetColumn: d.targetColumn || "",
    reason: d.reason || "",
    allowedActions: list(d.allowedActions),
    versions: list(d.versions),
    /* update_doc：标题 / 分类 / 父文档 */
    docId: d.docId || "",
    docQuery: d.docQuery || "",
    docTitle: d.docTitle || "",
    docCategoryId: d.docCategoryId || "",
    docCategoryName: d.docCategoryName || "",
    docCategoryQuery: d.docCategoryQuery || "",
    docParentId: d.docParentId || "",
    docParentTitle: d.docParentTitle || "",
    docParentQuery: d.docParentQuery || "",
    docCandidates: list(d.docCandidates),
    docCategoryOptions: list(d.docCategoryOptions),
    docParentCandidates: list(d.docParentCandidates),
    /* create_doc：类型 / 可见范围 / 指定成员 */
    docType: d.docType || "",
    docVisibility: d.docVisibility || "",
    docMemberIds: list(d.docMemberIds),
    docMemberOptions: list(d.docMemberOptions),
    /* update_case：标题 / 前置 / 测试数据 / 优先级 / 类型 / 阶段 / 目录 / 步骤 */
    caseId: d.caseId || "",
    caseQuery: d.caseQuery || "",
    caseTitle: d.caseTitle || "",
    precondition: d.precondition || "",
    testData: d.testData || "",
    caseType: d.caseType || "",
    stage: d.stage || "",
    caseModuleId: d.caseModuleId || "",
    caseModuleName: d.caseModuleName || "",
    caseModuleQuery: d.caseModuleQuery || "",
    caseCandidates: list(d.caseCandidates),
    caseModuleOptions: list(d.caseModuleOptions),
    steps: list(d.steps).map(function(s){
      s = s || {};
      return { action: s.action || "", expected: s.expected || s.result || "" };
    }),
    /* update_version：名称复用 title，另带说明与两个日期 */
    versionQuery: d.versionQuery || "",
    versionTitle: d.versionTitle || "",
    versionCandidates: list(d.versionCandidates),
    /* version_action：生命周期动作与原因 */
    lifecycleAction: d.lifecycleAction || "",
    versionLifecycleReason: d.versionLifecycleReason || "",
    versionCurrentStatus: d.versionCurrentStatus || "",
    /* set_branch_status：分支定位与目标状态 */
    branchId: d.branchId || "",
    branchQuery: d.branchQuery || "",
    branchTitle: d.branchTitle || "",
    branchCurrentStatus: d.branchCurrentStatus || "",
    branchStatus: d.branchStatus || "",
    branchNote: d.branchNote || "",
    branchCandidates: list(d.branchCandidates),
    /* update_task 分类 */
    taskCategoryId: d.taskCategoryId || "",
    taskCategoryName: d.taskCategoryName || "",
    taskCategoryQuery: d.taskCategoryQuery || "",
    taskCategoryOptions: list(d.taskCategoryOptions),
    /* update_demand 分类 / 提出日期 / WSJF / 评审人 */
    categoryId: d.categoryId || "",
    categoryName: d.categoryName || "",
    categoryQuery: d.categoryQuery || "",
    categoryOptions: list(d.categoryOptions),
    proposedDate: d.proposedDate || "",
    wsjfBusiness: typeof d.wsjfBusiness === "number" ? d.wsjfBusiness : null,
    wsjfUrgency: typeof d.wsjfUrgency === "number" ? d.wsjfUrgency : null,
    wsjfRisk: typeof d.wsjfRisk === "number" ? d.wsjfRisk : null,
    wsjfEffort: typeof d.wsjfEffort === "number" ? d.wsjfEffort : null,
    reviewerUserId: d.reviewerUserId || "",
    reviewerName: d.reviewerName || "",
    reviewerQuery: d.reviewerQuery || "",
    reviewerOptions: list(d.reviewerOptions),
    planId: d.planId || "",
    planTitle: d.planTitle || "",
    planQuery: d.planQuery || "",
    planStatus: PLAN_STATUS.some(function(s){ return s.value === d.planStatus; }) ? d.planStatus : "",
    planCurrentStatus: d.planCurrentStatus || "",
    planCurrentStatusName: d.planCurrentStatusName || planStatusName(d.planCurrentStatus),
    planCaseCount: typeof d.planCaseCount === "number" ? d.planCaseCount : null,
    planCandidates: list(d.planCandidates),
    columns: list(d.columns),
    demandCandidates: list(d.demandCandidates),
    taskCandidates: list(d.taskCandidates),
    /* 计划内依赖：服务端注入前序步骤结果，前端只用于展示依赖与勾选级联 */
    demandIdFromStep: typeof d.demandIdFromStep === "number" ? d.demandIdFromStep : null,
    taskIdFromStep: typeof d.taskIdFromStep === "number" ? d.taskIdFromStep : null,
    dependsOnTaskIdFromStep: typeof d.dependsOnTaskIdFromStep === "number" ? d.dependsOnTaskIdFromStep : null,
    reqIdFromStep: typeof d.reqIdFromStep === "number" ? d.reqIdFromStep : null,
    versionIdFromStep: typeof d.versionIdFromStep === "number" ? d.versionIdFromStep : null,
    /* update_version_scope / backfill_version_demands */
    versionAction: d.versionAction === "remove" ? "remove" : (d.versionAction === "add" ? "add" : ""),
    versionChangeReason: d.versionChangeReason || "",
    versionTaskIds: list(d.versionTaskIds),
    versionTaskTitles: list(d.versionTaskTitles),
    versionUnmatchedQueries: list(d.versionUnmatchedQueries),
    versionTaskCandidates: list(d.versionTaskCandidates),
    backfillTaskIds: list(d.backfillTaskIds),
    backfillTaskTitles: list(d.backfillTaskTitles),
    /* attach_version_demands / attach_demand_tasks / attach_version_cases */
    attachDemandIds: list(d.attachDemandIds),
    attachDemandTitles: list(d.attachDemandTitles),
    attachDemandStatuses: list(d.attachDemandStatuses),
    attachDemandActions: list(d.attachDemandActions),
    attachDemandSkipped: list(d.attachDemandSkipped),
    attachTaskIds: list(d.attachTaskIds),
    attachTaskTitles: list(d.attachTaskTitles),
    attachTaskSkipped: list(d.attachTaskSkipped),
    attachPlanIds: list(d.attachPlanIds),
    attachPlanTitles: list(d.attachPlanTitles),
    attachPlanCaseCounts: list(d.attachPlanCaseCounts),
    attachPlanCaseTitles: list(d.attachPlanCaseTitles),
    attachPlanSkipped: list(d.attachPlanSkipped),
    /* save_release_plan */
    releasePlanId: d.releasePlanId || "",
    releasePlanQuery: d.releasePlanQuery || "",
    releasePlanName: d.releasePlanName || "",
    releasePlanStatus: d.releasePlanStatus || "",
    releasePlanCurrentStatus: d.releasePlanCurrentStatus || "",
    releasePlanEnvironment: d.releasePlanEnvironment || "",
    releasePlanTargets: list(d.releasePlanTargets),
    releasePlanCoverage: d.releasePlanCoverage || "",
    releasePlanPlannedAt: d.releasePlanPlannedAt || "",
    releasePlanOwnerUserId: d.releasePlanOwnerUserId || "",
    releasePlanOwnerName: d.releasePlanOwnerName || "",
    releasePlanNotes: d.releasePlanNotes || "",
    releasePlanRisks: d.releasePlanRisks || "",
    releasePlanReason: d.releasePlanReason || "",
    releasePlanRevision: typeof d.releasePlanRevision === "number" ? d.releasePlanRevision : null,
    releasePlanTaskIds: list(d.releasePlanTaskIds),
    releasePlanTaskTitles: list(d.releasePlanTaskTitles),
    releasePlanTaskQueries: list(d.releasePlanTaskQueries),
    releasePlanUnmatchedQueries: list(d.releasePlanUnmatchedQueries),
    releasePlanCandidates: list(d.releasePlanCandidates),
    /* run_test_case / file_case_defect / batch_run_test_plan / review_test_cases */
    runStatus: d.runStatus || "",
    runEnvironment: d.runEnvironment || "",
    runNote: d.runNote || "",
    runSteps: list(d.runSteps),
    runStepResults: [],
    reviewDecision: d.reviewDecision || "",
    reviewNote: d.reviewNote || "",
    reviewCaseIds: list(d.reviewCaseIds),
    reviewCaseTitles: list(d.reviewCaseTitles),
    reviewMissingQueries: list(d.reviewMissingQueries),
    defectTitle: d.defectTitle || "",
    defectDescription: d.defectDescription || "",
    defectSeverity: d.defectSeverity || "",
    batchRunKey: d.batchRunKey || "",
    /* save_milestone / save_category / grant_project_access */
    milestoneId: d.milestoneId || "",
    milestoneQuery: d.milestoneQuery || "",
    milestoneName: d.milestoneName || "",
    milestoneKind: d.milestoneKind || "",
    milestoneTargetDate: d.milestoneTargetDate || "",
    milestoneRevision: typeof d.milestoneRevision === "number" ? d.milestoneRevision : null,
    milestoneVersionId: d.milestoneVersionId || "",
    milestoneVersionName: d.milestoneVersionName || "",
    milestoneTaskIds: list(d.milestoneTaskIds),
    milestoneTaskTitles: list(d.milestoneTaskTitles),
    milestoneCandidates: list(d.milestoneCandidates),
    categoryAction: d.categoryAction || "",
    categoryTargetId: d.categoryTargetId || "",
    categoryTargetName: d.categoryTargetName || "",
    categoryNameValue: d.categoryNameValue || "",
    categoryParentId: d.categoryParentId || "",
    categoryParentQuery: d.categoryParentQuery || "",
    categoryTargetOptions: list(d.categoryTargetOptions),
    grantAccess: d.grantAccess || "",
    grantProjectOptions: list(d.grantProjectOptions),
    /* save_risk：风险登记 / 更新 */
    riskId: d.riskId || "",
    riskQuery: d.riskQuery || "",
    riskTitle: d.riskTitle || "",
    riskDescription: d.riskDescription || "",
    riskProbability: d.riskProbability || "",
    riskImpact: d.riskImpact || "",
    riskResponse: d.riskResponse || "",
    riskReviewDate: d.riskReviewDate || "",
    riskStatus: d.riskStatus || "",
    riskCurrentStatus: d.riskCurrentStatus || "",
    riskCloseNote: d.riskCloseNote || "",
    riskRevision: typeof d.riskRevision === "number" ? d.riskRevision : null,
    riskCandidates: list(d.riskCandidates),
    /* set_reminder：定时提醒 */
    reminderObjectType: d.reminderObjectType || "",
    reminderObjectId: d.reminderObjectId || "",
    reminderObjectQuery: d.reminderObjectQuery || "",
    reminderObjectTitle: d.reminderObjectTitle || "",
    reminderFireAtRaw: d.reminderFireAtRaw || "",
    reminderFireAt: d.reminderFireAt || "",
    reminderRecipientIds: list(d.reminderRecipientIds),
    reminderRecipientNames: list(d.reminderRecipientNames),
    reminderRecipientOptions: list(d.reminderRecipientOptions),
    reminderNote: d.reminderNote || "",
    /* watch_object：复用提醒对象字段，多一个关注动作 */
    watchAction: d.watchAction || "",
    /* publication_judge：人工发布标记 */
    publicationAction: d.publicationAction || "",
    publicationMode: d.publicationMode || "",
    publicationScopeCompletion: d.publicationScopeCompletion || "",
    publicationScopePubState: d.publicationScopePubState || "",
    publicationTaskIds: list(d.publicationTaskIds),
    publicationTaskTitles: list(d.publicationTaskTitles),
    publicationCount: typeof d.publicationCount === "number" ? d.publicationCount : 0,
    publicationMissingQueries: list(d.publicationMissingQueries),
    publicationEffectiveOn: d.publicationEffectiveOn || "",
    publicationNote: d.publicationNote || "",
    publicationScopeText: d.publicationScopeText || ""
  };
}

/* 回传给下一轮对话的上一版草稿：只带服务端 DTO 认识的字段；需求/工作项标题不回传，避免进提示词。
   拆分草稿的标题默认取自需求标题，同样不回传，只带需求 ID 让服务端重新解析 */
function copyDraft(){
  var ownTitle = (draft.action === "create_task" && !draft.fromDemand) || draft.action === "create_demand"
    || draft.action === "update_demand" || draft.action === "update_doc" || draft.action === "update_case"
    || draft.action === "create_test_case"
    || draft.action === "update_version" || draft.action === "add_subtask"
    || draft.action === "create_version" || draft.action === "create_test_plan"
    || draft.action === "copy_test_plan";
  var planDates = draft.action === "create_test_plan" || draft.action === "copy_test_plan"
    || draft.action === "update_demand" || draft.action === "demand_action";
  return {
    action: draft.action,
    title: ownTitle ? (draft.title || "") : "",
    description: draft.description || "",
    acceptText: draft.action === "update_demand" || draft.action === "create_demand" ? (draft.acceptText || "") : "",
    source: draft.action === "update_demand" || draft.action === "create_demand" ? (draft.source || "") : "",
    itemKind: draft.action === "update_demand" ? (draft.itemKind || "") : (draft.itemKind || "新功能"),
    expectDate: draft.expectDate || null,
    plannedStart: planDates ? (draft.plannedStart || null) : null,
    plannedEnd: planDates ? (draft.plannedEnd || null) : null,
    itemType: draft.action === "update_task" ? (draft.itemType || "") : (draft.itemType || "task"),
    reqId: draft.reqId || "",
    priority: draft.priority || "",
    startDate: draft.startDate || null,
    dueDate: draft.dueDate || null,
    targetDate: draft.action === "create_version" || draft.action === "update_version" ? (draft.targetDate || null) : null,
    severity: draft.severity || "",
    boardColumn: draft.boardColumn || "backlog",
    fromDemand: !!draft.fromDemand,
    bindTask: draft.action === "create_demand" && !!draft.bindTask,
    bindTaskId: draft.action === "create_demand" && draft.bindTask ? (draft.bindTaskId || "") : "",
    taskId: draft.action === "update_task" || draft.action === "move_task" || draft.action === "add_subtask"
      || draft.action === "add_dependency" || (draft.action === "add_comment" && draft.commentTargetType === "task")
      || draft.action === "log_time" ? (draft.taskId || "") : "",
    taskQuery: draft.taskQuery || "",
    demandQuery: draft.demandQuery || "",
    demandId: draft.fromDemand ? (draft.demandId || "") : (draft.action === "update_demand"
      || (draft.action === "add_comment" && draft.commentTargetType === "demand") ? (draft.demandId || "") : ""),
    dependsOnTaskId: draft.action === "add_dependency" ? (draft.dependsOnTaskId || "") : "",
    dependencyType: draft.action === "add_dependency" ? (draft.dependencyType || "FS") : "",
    lagDays: draft.action === "add_dependency" ? draft.lagDays : null,
    commentTargetType: draft.action === "add_comment" ? draft.commentTargetType : "",
    content: draft.action === "add_comment" ? (draft.content || "") : "",
    mentionUserIds: draft.action === "add_comment" ? list(draft.mentionUserIds) : [],
    timeDate: draft.action === "log_time" ? (draft.timeDate || null) : null,
    minutes: draft.action === "log_time" ? draft.minutes : null,
    forUserId: draft.action === "log_time" ? (draft.forUserId || "") : "",
    timeNote: draft.action === "log_time" ? (draft.timeNote || "") : "",
    targetColumn: draft.action === "move_task" ? (draft.targetColumn || "") : "",
    reason: draft.action === "move_task" ? (draft.reason || "") : "",
    demandAction: draft.action === "demand_action" ? (draft.demandAction || "") : "",
    note: draft.action === "demand_action" || draft.action === "move_task"
      || draft.action === "create_test_plan" || draft.action === "set_test_plan_status"
      ? (draft.note || draft.reason || "") : "",
    ownerUserId: draft.action === "update_task" || draft.action === "create_task"
      || draft.action === "create_test_plan" || draft.action === "assign_test_plan_cases"
      || draft.action === "batch_update_tasks"
      || draft.action === "save_release_plan" || draft.action === "save_milestone"
      || draft.action === "grant_project_access" ? (draft.ownerUserId || "") : "",
    linkDemandId: draft.action === "update_task" ? (draft.linkDemandId || "") : "",
    linkDemandQuery: draft.action === "update_task" ? (draft.linkDemandQuery || "") : "",
    /* batch_update_tasks：一次调整多条工作项的公共字段 */
    taskIds: draft.action === "batch_update_tasks" ? list(draft.taskIds) : [],
    taskQueries: draft.action === "batch_update_tasks" ? list(draft.taskQueries) : [],
    planCaseIds: draft.action === "remove_test_plan_cases" ? list(draft.planCaseIds) : [],
    planId: draft.planId || "",
    planTitle: draft.planTitle || "",
    planQuery: draft.planQuery || "",
    planStatus: draft.planStatus || "",
    /* update_doc：目标与待改字段 */
    docId: draft.action === "update_doc" ? (draft.docId || "") : "",
    docQuery: draft.action === "update_doc" ? (draft.docQuery || "") : "",
    categoryQuery: draft.action === "update_task" ? (draft.taskCategoryQuery || "")
      : draft.action === "update_doc" ? (draft.docCategoryQuery || "") : (draft.categoryQuery || ""),
    parentDocQuery: draft.action === "update_doc" ? (draft.docParentQuery || "") : "",
    parentDocId: draft.action === "update_doc" ? (draft.docParentId || "") : "",
    /* update_case：目标与字段 */
    caseId: draft.action === "update_case" || draft.action === "run_test_case"
      || draft.action === "file_case_defect" ? (draft.caseId || "") : "",
    caseQuery: draft.action === "update_case" || draft.action === "run_test_case"
      || draft.action === "file_case_defect" ? (draft.caseQuery || "") : "",
    precondition: (draft.action === "update_case" || draft.action === "create_test_case") ? (draft.precondition || "") : "",
    testData: (draft.action === "update_case" || draft.action === "create_test_case") ? (draft.testData || "") : "",
    caseType: (draft.action === "update_case" || draft.action === "create_test_case") ? (draft.caseType || "") : "",
    stage: (draft.action === "update_case" || draft.action === "create_test_case") ? (draft.stage || "") : "",
    moduleQuery: (draft.action === "update_case" || draft.action === "create_test_case") ? (draft.caseModuleQuery || "") : "",
    moduleId: (draft.action === "update_case" || draft.action === "create_test_case") ? (draft.caseModuleId || "") : "",
    steps: (draft.action === "update_case" || draft.action === "create_test_case") ? list(draft.steps) : null,
    /* update_version：目标与待改字段 */
    versionId: draft.action === "update_version" || draft.action === "update_version_scope"
      || draft.action === "backfill_version_demands" || draft.action === "save_release_plan"
      || draft.action === "version_action"
      ? (draft.versionId || "") : "",
    versionQuery: draft.action === "update_version" || draft.action === "update_version_scope"
      || draft.action === "backfill_version_demands" || draft.action === "save_release_plan"
      || draft.action === "version_action"
      ? (draft.versionQuery || "") : "",
    versionAction: draft.action === "update_version_scope" ? (draft.versionAction || "") : "",
    lifecycleAction: draft.action === "version_action" ? (draft.lifecycleAction || "") : "",
    versionLifecycleReason: draft.action === "version_action" ? (draft.versionLifecycleReason || "") : "",
    branchId: draft.action === "set_branch_status" ? (draft.branchId || "") : "",
    branchQuery: draft.action === "set_branch_status" ? (draft.branchQuery || "") : "",
    branchStatus: draft.action === "set_branch_status" ? (draft.branchStatus || "") : "",
    branchNote: draft.action === "set_branch_status" ? (draft.branchNote || "") : "",
    releasePlanQuery: draft.action === "save_release_plan" ? (draft.releasePlanQuery || "") : "",
    releasePlanStatus: draft.action === "save_release_plan" ? (draft.releasePlanStatus || "") : "",
    /* 续补/微调发布计划时把上一版字段带回，模型才能只改用户提到的部分 */
    releasePlanName: draft.action === "save_release_plan" ? (draft.releasePlanName || "") : "",
    releasePlanEnvironment: draft.action === "save_release_plan" ? (draft.releasePlanEnvironment || "") : "",
    releasePlanCoverage: draft.action === "save_release_plan" ? (draft.releasePlanCoverage || "") : "",
    releasePlanPlannedAt: draft.action === "save_release_plan" ? (draft.releasePlanPlannedAt || "") : "",
    releasePlanTargets: draft.action === "save_release_plan" ? list(draft.releasePlanTargets) : [],
    releasePlanTaskIds: draft.action === "save_release_plan" ? list(draft.releasePlanTaskIds) : [],
    releasePlanNotes: draft.action === "save_release_plan" ? (draft.releasePlanNotes || "") : "",
    releasePlanRisks: draft.action === "save_release_plan" ? (draft.releasePlanRisks || "") : "",
    releasePlanReason: draft.action === "save_release_plan" ? (draft.releasePlanReason || "") : "",
    milestoneQuery: draft.action === "save_milestone" ? (draft.milestoneQuery || "") : "",
    grantAccess: draft.action === "grant_project_access" ? (draft.grantAccess || "") : "",
    reviewDecision: draft.action === "review_test_cases" ? (draft.reviewDecision || "") : "",
    /* update_demand：分类 / 提出日期 / WSJF / 评审人 */
    proposedDate: draft.action === "update_demand" ? (draft.proposedDate || null) : null,
    reviewerUserId: draft.action === "update_demand" ? (draft.reviewerUserId || "") : "",
    reviewerQuery: draft.action === "update_demand" ? (draft.reviewerQuery || "") : "",
    wsjfBusiness: draft.action === "update_demand" ? draft.wsjfBusiness : null,
    wsjfUrgency: draft.action === "update_demand" ? draft.wsjfUrgency : null,
    wsjfRisk: draft.action === "update_demand" ? draft.wsjfRisk : null,
    wsjfEffort: draft.action === "update_demand" ? draft.wsjfEffort : null,
    /* save_risk：风险定位与字段 */
    riskId: draft.action === "save_risk" ? (draft.riskId || "") : "",
    riskQuery: draft.action === "save_risk" ? (draft.riskQuery || "") : "",
    riskTitle: draft.action === "save_risk" ? (draft.riskTitle || "") : "",
    riskDescription: draft.action === "save_risk" ? (draft.riskDescription || "") : "",
    riskProbability: draft.action === "save_risk" ? (draft.riskProbability || "") : "",
    riskImpact: draft.action === "save_risk" ? (draft.riskImpact || "") : "",
    riskResponse: draft.action === "save_risk" ? (draft.riskResponse || "") : "",
    riskReviewDate: draft.action === "save_risk" ? (draft.riskReviewDate || null) : null,
    riskStatus: draft.action === "save_risk" ? (draft.riskStatus || "") : "",
    riskCloseNote: draft.action === "save_risk" ? (draft.riskCloseNote || "") : "",
    /* set_reminder / watch_object：对象字段同形；时间、收件人只在提醒里回传 */
    reminderObjectType: (draft.action === "set_reminder" || draft.action === "watch_object")
      ? (draft.reminderObjectType || "") : "",
    reminderObjectId: (draft.action === "set_reminder" || draft.action === "watch_object")
      ? (draft.reminderObjectId || "") : "",
    reminderObjectQuery: (draft.action === "set_reminder" || draft.action === "watch_object")
      ? (draft.reminderObjectId ? "" : (draft.reminderObjectQuery || "")) : "",
    reminderFireAt: draft.action === "set_reminder" ? String(draft.reminderFireAt || "").replace(" ", "T") : "",
    reminderRecipientIds: draft.action === "set_reminder" ? (draft.reminderRecipientIds || []) : [],
    reminderNote: draft.action === "set_reminder" ? (draft.reminderNote || "") : "",
    /* watch_object：关注动作单独回传 */
    watchAction: draft.action === "watch_object" ? (draft.watchAction || "follow") : "",
    /* publication_judge：范围模式回传项目与范围，执行时按最终动作重算 */
    publicationAction: draft.action === "publication_judge" ? (draft.publicationAction || "") : "",
    publicationMode: draft.action === "publication_judge" ? (draft.publicationMode || "") : "",
    publicationScopeCompletion: draft.action === "publication_judge" ? (draft.publicationScopeCompletion || "") : "",
    publicationScopePubState: draft.action === "publication_judge" ? (draft.publicationScopePubState || "") : "",
    publicationTaskIds: draft.action === "publication_judge" ? list(draft.publicationTaskIds) : [],
    publicationEffectiveOn: draft.action === "publication_judge" ? (draft.publicationEffectiveOn || null) : null,
    publicationNote: draft.action === "publication_judge" ? (draft.publicationNote || "") : ""
  };
}

function writableProjects(){ return (boot && boot.projects) || []; }

/* 服务端为缺失字段给出的推荐项：只用于预选，用户仍可改；不信任前端自造选项 */
function recommendedOption(field){
  for(var i = 0; i < (missing || []).length; i++){
    var m = missing[i];
    if(m.field !== field) continue;
    var opts = m.options || [];
    for(var j = 0; j < opts.length; j++){
      if(opts[j].recommended) return opts[j];
    }
    return null;
  }
  return null;
}

function missingHintOf(field){
  for(var i = 0; i < (missing || []).length; i++){
    if(missing[i].field === field) return missing[i].hint || "";
  }
  return "";
}

function projectOptions(){
  var projects = writableProjects();
  if(!projects.length){
    draft.reqId = "";
    return '<option value="">没有可写项目</option>';
  }
  /* 候选仍只来自服务端下发的可写项目；层级字段按 ID 从项目缓存补齐，不新增候选 */
  var list = projectRefsEnriched(projects);
  var found = list.some(function(p){ return p.id === draft.reqId; });
  /* 服务端草稿里的项目不在可写集合中时，宁可清空也不展示 */
  if(!found) draft.reqId = "";
  if(!draft.reqId){
    var rec = recommendedOption("reqId");
    if(rec && list.some(function(p){ return p.id === rec.value; })) draft.reqId = rec.value;
  }
  return '<option value="">请选择项目</option>' + projectOptionsHTML(list, draft.reqId);
}

function optionsHTML(options, selected, placeholder){
  var html = placeholder == null ? [] : ['<option value="">' + esc(placeholder) + '</option>'];
  var found = false;
  options.forEach(function(o){
    var on = Array.isArray(selected) ? selected.indexOf(o.value) >= 0 : o.value === selected;
    if(on) found = true;
    html.push('<option value="' + esc(o.value) + '"' + (on ? " selected" : "") +
      (o.hint ? ' title="' + esc(o.hint) + '"' : "") + '>' + esc(o.label) + '</option>');
  });
  return { html: html.join(""), found: found };
}

function severityOptions(){
  var rec = recommendedOption("severity");
  if(!draft.severity && rec) draft.severity = rec.value;
  return '<option value="">请选择</option>' + SEVERITIES.map(function(s){
    var hint = rec && rec.value === s[0] ? ' title="' + esc(rec.hint || "推荐") + '"' : "";
    return '<option value="' + s[0] + '"' + (draft.severity === s[0] ? " selected" : "") + hint + '>' + s[1] + '</option>';
  }).join("");
}

function dateRangeText(){
  if(draft.startDate && draft.dueDate) return draft.startDate + " → " + draft.dueDate;
  if(draft.dueDate) return "截止 " + draft.dueDate;
  if(draft.startDate) return "开始 " + draft.startDate;
  return "";
}

function chip(text){ return text ? '<span class="ai-chip">' + esc(text) + '</span>' : ""; }

function descHTML(){
  var desc = String(draft.description || "").trim();
  return desc ? '<div class="ai-draft-desc">' + esc(desc) + '</div>' : "";
}

/* ---- 测试计划卡：项目/计划候选只来自服务端 missing.options，不前端自造 ---- */
function tpMissingOptions(fieldName){
  for(var i = 0; i < (missing || []).length; i++){
    if(missing[i].field === fieldName) return missing[i].options || [];
  }
  return [];
}

function tpProjectChoices(){ return tpMissingOptions("reqId"); }

function tpProjectField(){
  var choices = tpProjectChoices();
  if(choices.length){
    return '<label class="ai-field"><span>所属项目</span><select data-ai-tp-req>' +
      optionsHTML(choices, draft.reqId, "请选择项目").html + '</select></label>';
  }
  return '<div class="ai-target"><div class="ai-target-meta">所属项目</div>' +
    '<div class="ai-target-title">' + esc(draft.projectName || "当前页面所属项目") + '</div></div>';
}

function tpPlanField(){
  if(draft.planId){
    var meta = [];
    if(draft.planCurrentStatusName) meta.push(draft.planCurrentStatusName);
    if(draft.planCaseCount != null) meta.push(draft.planCaseCount + " 条用例");
    if(draft.versionName) meta.push("版本 " + draft.versionName);
    return '<div class="ai-target">' +
      '<div class="ai-target-meta">测试计划' + (meta.length ? " · " + esc(meta.join(" · ")) : "") + '</div>' +
      '<div class="ai-target-title">' + esc(draft.planTitle || draft.planId) + '</div></div>';
  }
  var choices = tpMissingOptions("planId");
  if(choices.length){
    return '<label class="ai-field"><span>测试计划</span><select data-ai-tp-plan>' +
      optionsHTML(choices, "", "请选择测试计划").html + '</select></label>';
  }
  return '<div class="ai-target"><div class="ai-target-meta">测试计划</div>' +
    '<div class="ai-target-title">' + esc(draft.planQuery ? "没有匹配到「" + draft.planQuery + "」" : "还没有匹配到测试计划") + '</div></div>';
}

function tpExecutorField(required){
  return '<label class="ai-field"><span>执行人' + (required ? "" : " <em>选填</em>") + '</span>' +
    '<select data-ai-owner>' + optionsHTML(draft.ownerOptions, draft.ownerUserId, required ? "请选择执行人" : "暂不指定").html + '</select></label>';
}

function tpWarn(text){ return text ? '<div class="ai-preview-warn">' + esc(text) + '</div>' : ""; }

function testPlanBody(){
  if(draft.action === "create_test_plan"){
    return tpProjectField() +
      '<label class="ai-field"><span>计划名称</span>' +
        '<input type="text" maxlength="100" data-ai-title value="' + esc(draft.title) + '" placeholder="例如：V2.0 回归测试" />' +
      '</label>' +
      '<div class="ai-field-row">' +
        '<label class="ai-field"><span>计划开始 <em>选填</em></span>' +
          '<input type="date" data-ai-tp-start value="' + esc(draft.plannedStart || "") + '" /></label>' +
        '<label class="ai-field"><span>计划结束 <em>选填</em></span>' +
          '<input type="date" data-ai-tp-end value="' + esc(draft.plannedEnd || "") + '" /></label>' +
      '</div>' +
      '<div class="ai-field-row">' +
        '<label class="ai-field"><span>关联版本 <em>选填</em></span>' +
          '<select data-ai-version>' + optionsHTML(draft.versions, draft.versionId, "暂不关联版本").html + '</select></label>' +
        tpExecutorField(false) +
      '</div>' +
      '<label class="ai-field"><span>说明 <em>选填</em></span>' +
        '<input type="text" maxlength="500" data-ai-note value="' + esc(draft.note) + '" placeholder="计划目标或范围" /></label>' +
      '<div class="ai-chips">' + chip("新建为草稿") + chip(draft.versionName || "") + '</div>';
  }
  var head = tpProjectField() + tpPlanField();
  if(draft.action === "set_test_plan_status"){
    return head +
      '<label class="ai-field"><span>目标状态</span><select data-ai-tp-status>' +
        optionsHTML(PLAN_STATUS, draft.planStatus, "请选择状态").html + '</select></label>' +
      '<label class="ai-field"><span>回退原因 <em>从已完成回退时必填</em></span>' +
        '<input type="text" maxlength="500" data-ai-note value="' + esc(draft.note) + '" placeholder="说明为什么回退" /></label>';
  }
  if(draft.action === "remove_test_plan_cases"){
    var removeWarn = "";
    if(draft.planId && draft.planCurrentStatus === "done"){
      removeWarn = "计划已完成（快照口径），需先改回执行中才能移出用例。";
    }
    var removeIds = list(draft.planCaseIds);
    var removeTitles = list(draft.planCaseTitles);
    var removeList = removeTitles.slice(0, 5).join("、") + (removeTitles.length > 5 ? " 等" : "");
    var unmatchedWarn = list(draft.planCaseUnmatched).length
      ? tpWarn("计划内没有匹配到：" + list(draft.planCaseUnmatched).join("、")) : "";
    return head + tpWarn(removeWarn) +
      (removeIds.length
        ? '<div class="ai-target"><div class="ai-target-meta">将移出 ' + removeIds.length + ' 条用例</div>' +
          '<div class="ai-target-title">' + esc(removeList) + '</div></div>'
        : '<div class="ai-target"><div class="ai-target-meta">没有匹配到计划内要移出的用例，换个标题关键词再说一次。</div></div>') +
      unmatchedWarn;
  }
  if(draft.action === "copy_test_plan"){
    var copyWarn = "";
    if(draft.planTitle && draft.planId == null){
      copyWarn = "还没有锁定要复制的计划，换一个名称关键词或先确定所属项目。";
    }
    return head + tpWarn(copyWarn) +
      '<label class="ai-field"><span>新计划名称 <em>留空默认「原名（副本）」</em></span>' +
        '<input type="text" maxlength="100" data-ai-title value="' + esc(draft.title) +
          '" placeholder="' + esc(draft.planTitle ? draft.planTitle + "（副本）" : "例如：V2.0 回归测试（第二版）") + '" /></label>' +
      '<div class="ai-field-row">' +
        '<label class="ai-field"><span>计划开始 <em>选填</em></span>' +
          '<input type="date" data-ai-tp-start value="' + esc(draft.plannedStart || "") + '" /></label>' +
        '<label class="ai-field"><span>计划结束 <em>选填</em></span>' +
          '<input type="date" data-ai-tp-end value="' + esc(draft.plannedEnd || "") + '" /></label>' +
      '</div>' +
      '<div class="ai-chips">' + chip("复制为草稿") +
        (draft.planCaseCount != null ? chip("带入 " + draft.planCaseCount + " 条用例") : "") + '</div>';
  }
  if(draft.action === "add_test_plan_cases"){
    var addWarn = "";
    if(draft.planId && draft.planCurrentStatus === "done"){
      addWarn = "计划已完成（快照口径），需先改回执行中才能继续带入用例。";
    }else if(draft.planId && !draft.versionId){
      addWarn = "计划没有关联版本，无法按版本带入用例。";
    }
    return head + tpWarn(addWarn) +
      '<div class="ai-draft-desc">会把计划关联版本下的用例全部带入，已在计划内的自动跳过；P0/P1 自动标记发布必测。</div>';
  }
  var assignWarn = "";
  if(draft.planId && draft.planCurrentStatus === "done"){
    assignWarn = "计划已完成（快照口径），需先改回执行中才能分派。";
  }else if(draft.planId && draft.planCaseCount === 0){
    assignWarn = "计划还没有圈选用例，无法分派。";
  }
  return head + tpWarn(assignWarn) + tpExecutorField(true) +
    (draft.planId && draft.planCaseCount != null
      ? '<div class="ai-chips">' + chip("将分派 " + draft.planCaseCount + " 条用例") + '</div>' : "");
}

/* ---- 版本范围 / 需求补齐 / 发布计划 / 测试执行 / 项目治理 ---- */
function scopeVersionField(){
  if(draft.versionId){
    return '<div class="ai-target"><div class="ai-target-meta">目标版本' +
      (draft.projectName ? " · " + esc(draft.projectName) : "") + '</div>' +
      '<div class="ai-target-title">' + esc(draft.versionTitle || draft.versionId) + '</div></div>';
  }
  var choices = tpMissingOptions("versionId");
  if(choices.length){
    return '<label class="ai-field"><span>目标版本</span><select data-ai-version-update>' +
      optionsHTML(choices, "", "请选择版本").html + '</select></label>';
  }
  return '<div class="ai-target"><div class="ai-target-meta">目标版本</div><div class="ai-target-title">' +
    esc(draft.versionQuery ? "没有匹配到「" + draft.versionQuery + "」" : "还没有匹配到版本") + '</div></div>';
}

function versionScopeBody(){
  var remove = draft.versionAction === "remove";
  var html = scopeVersionField();
  html += '<label class="ai-field"><span>调整方式</span><select data-ai-version-action>' +
    '<option value="add"' + (remove ? "" : " selected") + '>加入版本</option>' +
    '<option value="remove"' + (remove ? " selected" : "") + '>移出版本</option></select></label>';
  var chips = (draft.versionTaskTitles || []).map(chip).join("");
  if(chips) html += '<div class="ai-chips">' + chips + '</div>';
  var cands = draft.versionTaskCandidates || [];
  if(cands.length){
    html += '<label class="ai-field"><span>候选工作项</span><select data-ai-vs-task multiple size="' +
      Math.min(6, cands.length) + '">' + optionsHTML(cands, [], null).html + '</select></label>';
  }
  if((draft.versionUnmatchedQueries || []).length){
    html += tpWarn("没有唯一匹配到：" + draft.versionUnmatchedQueries.join("、") + "。请换更精确的标题，或从候选中选择。");
  }
  html += '<label class="ai-field"><span>调整原因 <em>选填</em></span>' +
    '<textarea maxlength="500" data-ai-version-reason placeholder="会写入版本操作记录">' + esc(draft.versionChangeReason) + '</textarea></label>';
  return html;
}

function backfillBody(){
  var html = scopeVersionField();
  var titles = draft.backfillTaskTitles || [];
  if(!titles.length){
    return html + '<div class="ai-target"><div class="ai-target-meta">该版本没有需要补齐需求的工作项。</div></div>';
  }
  var rows = titles.map(function(t, i){
    return '<label class="ai-check"><input type="checkbox" data-ai-backfill value="' +
      esc(draft.backfillTaskIds[i]) + '" checked /> ' + esc(t) + '</label>';
  }).join("");
  return html + '<div class="ai-draft-desc">为下列 ' + titles.length +
    ' 个工作项各新建一条需求并绑定，已有关联或已不可见的会自动跳过（最多 20 个）。</div>' +
    '<div class="ai-field"><span>待补齐工作项</span><div class="ai-checks">' + rows + '</div></div>';
}

function attachDemandBody(){
  var html = scopeVersionField();
  var ids = draft.attachDemandIds || [];
  var skipped = draft.attachDemandSkipped || [];
  if(!ids.length){
    return html + (skipped.length ? skippedNote(skipped) :
      '<div class="ai-target"><div class="ai-target-meta">该版本内工作项还没有可关联的需求。</div></div>');
  }
  var rows = ids.map(function(id, i){
    var action = (draft.attachDemandActions || [])[i];
    var status = (draft.attachDemandStatuses || [])[i] || "";
    var to = action === "plan" ? "排期到本版本" : "列入版本候选";
    return '<label class="ai-check"><input type="checkbox" data-ai-attach-demand value="' + esc(id) + '" checked /> ' +
      esc((draft.attachDemandTitles || [])[i] || id) +
      '<span class="ai-check-meta">' + esc(status) + ' → ' + esc(to) + '</span></label>';
  }).join("");
  return html + '<div class="ai-draft-desc">把版本内工作项已关联的需求带入本版本：待评审转候选、已通过转排期（' +
    ids.length + ' 条）。</div><div class="ai-field"><span>待关联需求</span><div class="ai-checks">' + rows +
    '</div></div>' + (skipped.length ? skippedNote(skipped) : "");
}

function attachTaskBody(){
  var html = scopeVersionField();
  var ids = draft.attachTaskIds || [];
  var skipped = draft.attachTaskSkipped || [];
  if(!ids.length){
    return html + (skipped.length ? skippedNote(skipped) :
      '<div class="ai-target"><div class="ai-target-meta">版本需求下的工作项都已在版本范围内。</div></div>');
  }
  var rows = ids.map(function(id, i){
    return '<label class="ai-check"><input type="checkbox" data-ai-attach-task value="' + esc(id) + '" checked /> ' +
      esc((draft.attachTaskTitles || [])[i] || id) + '</label>';
  }).join("");
  return html + '<div class="ai-draft-desc">把已排到本版本的需求下的工作项补进版本范围（' + ids.length +
    ' 个），已取消和已在范围内的自动跳过。</div><div class="ai-field"><span>待补进工作项</span><div class="ai-checks">' +
    rows + '</div></div>' + (skipped.length ? skippedNote(skipped) : "");
}

function attachCaseBody(){
  var html = scopeVersionField();
  var ids = draft.attachPlanIds || [];
  var skipped = draft.attachPlanSkipped || [];
  if(!ids.length){
    return html + (skipped.length ? skippedNote(skipped) :
      '<div class="ai-target"><div class="ai-target-meta">该版本还没有可带入用例的测试计划。</div></div>');
  }
  var rows = ids.map(function(id, i){
    var n = (draft.attachPlanCaseCounts || [])[i];
    var cases = (draft.attachPlanCaseTitles || [])[i];
    cases = Array.isArray(cases) ? cases : [];
    /* 条数不再是一句空话：展开就能看到具体是哪几条用例，不需要先去计划里核对 */
    var more = cases.length
      ? '<details class="ai-case-more"><summary>查看将新增的 ' + cases.length + ' 条用例</summary>'
        + '<ul class="ai-case-list">' + cases.map(function(t){ return '<li>' + esc(t) + '</li>'; }).join("") + '</ul>'
        + '</details>'
      : "";
    return '<div class="ai-check-item"><label class="ai-check"><input type="checkbox" data-ai-attach-plan value="' +
      esc(id) + '" checked /> ' + esc((draft.attachPlanTitles || [])[i] || id) +
      (typeof n === "number" ? '<span class="ai-check-meta">新增 ' + n + ' 条</span>' : "") + '</label>' + more + '</div>';
  }).join("");
  return html + '<div class="ai-draft-desc">把版本工作项关联的用例带入版本下已存在的测试计划（' + ids.length +
    ' 个计划），已在计划内的自动跳过。</div><div class="ai-field"><span>待带入测试计划</span><div class="ai-checks">' +
    rows + '</div></div>' + (skipped.length ? skippedNote(skipped) : "");
}

function skippedNote(items){
  return '<div class="ai-draft-desc">已跳过：' + esc(items.join("；")) + '。</div>';
}

/* 勾选列表回写：按 data-* 收集保留项，对应的标题/状态数组按原索引同步，保证展示与提交一致 */
function collectAttach(attr, idsKey, titlesKey, metaKey, extraKey, caseKey){
  var nodes = els.draftSlot.querySelectorAll("[" + attr + "]");
  if(!nodes.length) return;
  var ids = [], titles = [], meta = [], extra = [], cases = [];
  Array.prototype.slice.call(nodes).forEach(function(el){
    if(!el.checked) return;
    var i = (draft[idsKey] || []).indexOf(el.value);
    ids.push(el.value);
    titles.push(i >= 0 ? (draft[titlesKey] || [])[i] : el.value);
    if(metaKey) meta.push(i >= 0 && draft[metaKey] ? draft[metaKey][i] : "");
    if(extraKey) extra.push(i >= 0 && draft[extraKey] ? draft[extraKey][i] : null);
    if(caseKey) cases.push(i >= 0 && draft[caseKey] ? draft[caseKey][i] : []);
  });
  draft[idsKey] = ids;
  draft[titlesKey] = titles;
  if(metaKey) draft[metaKey] = meta;
  if(extraKey) draft[extraKey] = extra;
  if(caseKey) draft[caseKey] = cases;
}

function releasePlanBody(){
  var html = scopeVersionField();
  var planMissing = tpMissingOptions("releasePlanId");
  if(!draft.releasePlanId && planMissing.length){
    html += '<label class="ai-field"><span>目标发布计划</span><select data-ai-rp-pick>' +
      optionsHTML(planMissing, "", "请选择发布计划").html + '</select></label>';
  }else if(draft.releasePlanId){
    html += '<div class="ai-chips">' + chip("计划 " + (draft.releasePlanName || draft.releasePlanId)) +
      (draft.releasePlanCurrentStatus ? chip("当前 " + releasePlanStatusName(draft.releasePlanCurrentStatus)) : "") + '</div>';
  }
  var status = draft.releasePlanStatus === "completed" ? "" : draft.releasePlanStatus;
  html += '<label class="ai-field"><span>计划名称</span><input maxlength="80" data-ai-rp-name value="' +
    esc(draft.releasePlanName) + '" placeholder="默认：版本名 + 发布计划" /></label>';
  html += '<div class="ai-field-row">' +
    '<label class="ai-field"><span>目标状态</span><select data-ai-rp-status>' +
      optionsHTML(RP_STATUS_OPTIONS, status, "请选择状态").html + '</select></label>' +
    '<label class="ai-field"><span>发布环境</span><select data-ai-rp-env>' +
      optionsHTML(RP_ENV_OPTIONS, draft.releasePlanEnvironment, "默认生产").html + '</select></label>' +
    '</div>';
  html += '<div class="ai-field-row">' +
    '<label class="ai-field"><span>计划发布时间 <em>就绪时必填</em></span>' +
      '<input type="datetime-local" data-ai-rp-at value="' + esc(localDateTimeInput(draft.releasePlanPlannedAt)) + '" /></label>' +
    '<label class="ai-field"><span>覆盖率</span><select data-ai-rp-coverage>' +
      optionsHTML(RP_COVERAGE_OPTIONS, draft.releasePlanCoverage, "默认未知").html + '</select></label>' +
    '</div>';
  html += '<label class="ai-field"><span>计划负责人 <em>就绪时必填</em></span><select data-ai-owner>' +
    optionsHTML(draft.ownerOptions, draft.ownerUserId, "暂不指定").html + '</select></label>';
  var ids = draft.releasePlanTaskIds || [];
  if(ids.length){
    var rows = ids.map(function(id, i){
      return '<label class="ai-check"><input type="checkbox" data-ai-rp-task value="' + esc(id) + '" checked /> ' +
        esc(draft.releasePlanTaskTitles[i] || id) + '</label>';
    }).join("");
    html += '<div class="ai-field"><span>计划任务范围</span><div class="ai-checks">' + rows + '</div></div>';
  }
  if(draft.releasePlanStatus === "completed"){
    html += tpWarn("「已完成」是成功生产发布后的自动结果，不能手工设置；请选择草稿 / 就绪 / 已取消。");
  }
  if((draft.releasePlanUnmatchedQueries || []).length){
    html += tpWarn("没有唯一匹配到工作项：" + draft.releasePlanUnmatchedQueries.join("、") + "。请换更精确的标题。");
  }
  html += '<label class="ai-field"><span>发布说明 <em>选填</em></span>' +
    '<textarea maxlength="2000" data-ai-rp-notes placeholder="发布内容或影响范围">' + esc(draft.releasePlanNotes) + '</textarea></label>' +
    '<label class="ai-field"><span>风险说明 <em>选填</em></span>' +
    '<textarea maxlength="1000" data-ai-rp-risks placeholder="已知风险与应对">' + esc(draft.releasePlanRisks) + '</textarea></label>' +
    '<label class="ai-field"><span>调整原因 <em>调整就绪计划或取消时必填</em></span>' +
    '<textarea maxlength="500" data-ai-rp-reason placeholder="会写入发布计划操作记录">' + esc(draft.releasePlanReason) + '</textarea></label>';
  return html;
}

function localDateTimeInput(v){
  var s = String(v || "");
  if(!s) return "";
  return s.length > 16 ? s.slice(0, 16) : s;
}

function caseTargetField(){
  if(draft.caseId){
    return '<div class="ai-target"><div class="ai-target-title">' + esc(draft.caseTitle || "测试用例") + '</div>' +
      (draft.projectName ? '<div class="ai-target-meta">' + esc(draft.projectName) + '</div>' : "") + '</div>';
  }
  var choices = draft.caseCandidates.length ? draft.caseCandidates : tpMissingOptions("caseId");
  if(!choices.length){
    return '<div class="ai-target"><div class="ai-target-meta">没有找到匹配的测试用例，请补充用例标题关键词。</div></div>';
  }
  return '<label class="ai-field"><span>目标用例</span><select data-ai-case>' +
    optionsHTML(choices, "", "请选择测试用例").html + '</select></label>';
}

var STEP_STATUS_OPTIONS = [["", "未标记"], ["passed", "通过"], ["failed", "失败"], ["blocked", "阻塞"]];

function runStepRows(){
  var steps = draft.runSteps || [];
  if(!steps.length) return "";
  var marked = draft.runStepResults || [];
  var rows = steps.map(function(s, i){
    var idx = i + 1;
    var cur = "";
    for(var k = 0; k < marked.length; k++){
      if(marked[k].idx === idx){ cur = marked[k].status; break; }
    }
    var opts = STEP_STATUS_OPTIONS.map(function(o){
      return '<option value="' + o[0] + '"' + (cur === o[0] ? " selected" : "") + '>' + o[1] + '</option>';
    }).join("");
    var label = s && s.action ? s.action : ("步骤 " + idx);
    var title = s && s.expected ? ("预期：" + s.expected) : "";
    return '<div class="ai-step-row">' +
      '<span class="ai-step-idx">' + idx + '</span>' +
      '<span class="ai-step-text" title="' + esc(title) + '">' + esc(label) + '</span>' +
      '<select data-ai-step-status data-ai-step-idx="' + idx + '">' + opts + '</select>' +
    '</div>';
  }).join("");
  return '<div class="ai-field"><span>逐步结果 <em>选填</em></span>' +
    '<div class="ai-step-list">' + rows + '</div></div>';
}

function derivedRunStatusFromSteps(){
  var marked = draft.runStepResults || [];
  if(!marked.length) return "";
  for(var i = 0; i < marked.length; i++){
    if(marked[i].status === "failed") return "failed";
  }
  for(var j = 0; j < marked.length; j++){
    if(marked[j].status === "blocked") return "blocked";
  }
  if(marked.length === (draft.runSteps || []).length) return "passed";
  return "";
}

function runCaseBody(){
  return caseTargetField() +
    '<div class="ai-field-row">' +
      '<label class="ai-field"><span>执行结果</span><select data-ai-run-status>' +
        optionsHTML(RUN_STATUS_OPTIONS, draft.runStatus, "请选择执行结果").html + '</select></label>' +
      '<label class="ai-field"><span>执行环境 <em>选填</em></span><input maxlength="120" data-ai-run-env value="' +
        esc(draft.runEnvironment) + '" placeholder="例如 iOS 18 / Chrome" /></label>' +
    '</div>' +
    runStepRows() +
    '<label class="ai-field"><span>备注 <em>选填</em></span><textarea maxlength="500" data-ai-run-note placeholder="记录执行说明">' +
      esc(draft.runNote) + '</textarea></label>';
}

function fileDefectBody(){
  var sev = SEVERITIES.map(function(s){
    return '<option value="' + s[0] + '"' + (draft.defectSeverity === s[0] ? " selected" : "") + '>' + s[1] + '</option>';
  }).join("");
  return caseTargetField() +
    '<div class="ai-field-row">' +
      '<label class="ai-field"><span>严重度</span><select data-ai-defect-sev><option value="">默认一般</option>' +
        sev + '</select></label>' +
      '<label class="ai-field"><span>执行环境 <em>选填</em></span><input maxlength="120" data-ai-run-env value="' +
        esc(draft.runEnvironment) + '" placeholder="例如 iOS 18 / Chrome" /></label>' +
    '</div>' +
    '<label class="ai-field"><span>缺陷描述 <em>选填</em></span><textarea maxlength="2000" data-ai-defect-desc placeholder="补充复现步骤或现象">' +
      esc(draft.defectDescription) + '</textarea></label>' +
    tpWarn("仅当该用例最近一次执行结果为失败时才能转缺陷；缺陷标题沿用用例标题。");
}

function batchRunBody(){
  var html = "";
  if(draft.planId){
    html += '<div class="ai-target"><div class="ai-target-title">' + esc(draft.planTitle || "测试计划") + '</div>' +
      (draft.projectName ? '<div class="ai-target-meta">' + esc(draft.projectName) + '</div>' : "") + '</div>';
  }else{
    var choices = tpMissingOptions("planId");
    if(choices.length){
      html += '<label class="ai-field"><span>测试计划</span><select data-ai-tp-plan>' +
        optionsHTML(choices, "", "请选择测试计划").html + '</select></label>';
    }else{
      html += '<div class="ai-target"><div class="ai-target-meta">没有匹配到测试计划，请补充计划名称或先确定所属项目。</div></div>';
    }
  }
  return html +
    '<div class="ai-field-row">' +
      '<label class="ai-field"><span>执行结果</span><select data-ai-run-status>' +
        optionsHTML(RUN_STATUS_OPTIONS, draft.runStatus, "请选择执行结果").html + '</select></label>' +
      '<label class="ai-field"><span>执行环境 <em>选填</em></span><input maxlength="120" data-ai-run-env value="' +
        esc(draft.runEnvironment) + '" placeholder="例如 回归环境" /></label>' +
    '</div>' +
    '<label class="ai-field"><span>备注 <em>选填</em></span><textarea maxlength="500" data-ai-run-note placeholder="记录批量执行说明">' +
      esc(draft.runNote) + '</textarea></label>' +
    '<div class="ai-chips">' + chip("批量记录计划内全部用例（最多 100 条）") + '</div>';
}

/* batch_update_tasks：先把匹配到的工作项与将改字段摊开，逐条权限由服务端复核 */
function batchUpdateBody(){
  var ids = list(draft.taskIds);
  var titles = list(draft.taskTitles);
  var html = "";
  if(ids.length){
    var matched = [];
    var missing = [];
    titles.forEach(function(t){
      if(/（未匹配）$/.test(t)) missing.push(t.replace(/（未匹配）$/, ""));
      else matched.push(t);
    });
    html += '<div class="ai-target"><div class="ai-target-meta">将调整 ' + ids.length + ' 个工作项</div>' +
      '<div class="ai-target-title">' + esc(matched.slice(0, 6).join("、") + (matched.length > 6 ? " 等" : "")) + '</div></div>';
    if(missing.length){
      html += '<div class="ai-preview-warn">没有唯一匹配到：' + esc(missing.join("、")) + '，这些工作项不会被修改。</div>';
    }
  }else{
    html += '<div class="ai-target"><div class="ai-target-meta">没有匹配到要调整的工作项，换个标题关键词再说一次。</div></div>';
  }
  html += '<div class="ai-field-row">' +
      '<label class="ai-field"><span>负责人 <em>留空不改</em></span><select data-ai-update-owner>' +
        optionsHTML(draft.ownerOptions, draft.ownerUserId, "不修改").html + '</select></label>' +
      '<label class="ai-field"><span>优先级 <em>留空不改</em></span><select data-ai-update-priority>' +
        optionsHTML(["P0", "P1", "P2", "P3"].map(function(p){ return { value:p, label:(PRIO_LABEL[p] || p) }; }),
          draft.priority, "不修改").html + '</select></label>' +
    '</div>' +
    '<label class="ai-field"><span>截止日期 <em>留空不改</em></span>' +
      '<input type="date" data-ai-update-due value="' + esc(draft.dueDate) + '" /></label>' +
    '<div class="ai-chips">' + chip("逐条按项目写权限复核，单条失败不影响其他") + '</div>';
  return html;
}

function reviewCasesBody(){
  var html = "";
  var ids = draft.reviewCaseIds || [];
  if(ids.length){
    var rows = ids.map(function(id, i){
      return '<label class="ai-check"><input type="checkbox" data-ai-review-case value="' + esc(id) + '" checked /> ' +
        esc(draft.reviewCaseTitles[i] || id) + '</label>';
    }).join("");
    html += '<div class="ai-field"><span>待评审用例</span><div class="ai-checks">' + rows + '</div></div>';
  }else if((draft.caseCandidates || []).length){
    html += '<label class="ai-field"><span>候选用例</span><select data-ai-review-pick multiple size="' +
      Math.min(6, draft.caseCandidates.length) + '">' + optionsHTML(draft.caseCandidates, [], null).html + '</select></label>';
  }else{
    html += '<div class="ai-target"><div class="ai-target-meta">没有找到要评审的用例，请补充用例标题关键词。</div></div>';
  }
  if((draft.reviewMissingQueries || []).length){
    html += tpWarn("没有唯一匹配到：" + draft.reviewMissingQueries.join("、") + "。请换更精确的标题，或从候选中选择。");
  }
  html += '<label class="ai-field"><span>评审结论</span><select data-ai-review-decision>' +
    optionsHTML(REVIEW_DECISION_OPTIONS, draft.reviewDecision, "请选择评审结论").html + '</select></label>' +
    '<label class="ai-field"><span>评审意见 <em>驳回时必填</em></span>' +
    '<textarea maxlength="500" data-ai-review-note placeholder="会写入用例评审记录">' + esc(draft.reviewNote) + '</textarea></label>';
  return html;
}

function milestoneBody(){
  var html = "";
  var choices = tpMissingOptions("reqId");
  if(!draft.reqId && choices.length){
    html += '<label class="ai-field"><span>所属项目</span><select data-ai-ms-req>' +
      optionsHTML(choices, "", "请选择项目").html + '</select></label>';
  }else{
    html += '<div class="ai-target"><div class="ai-target-meta">所属项目' +
      (draft.projectName ? "" : "（当前页面）") + '</div><div class="ai-target-title">' +
      esc(draft.projectName || "当前页面所属项目") + '</div></div>';
  }
  if(draft.milestoneId){
    html += '<div class="ai-chips">' + chip("更新已有里程碑") + '</div>';
  }else if((draft.milestoneCandidates || []).length){
    html += '<label class="ai-field"><span>要更新的里程碑</span><select data-ai-ms-pick>' +
      optionsHTML(draft.milestoneCandidates, "", "选择已有里程碑，或直接填名称新建").html + '</select></label>';
  }
  html += '<label class="ai-field"><span>里程碑名称</span><input maxlength="120" data-ai-ms-name value="' +
    esc(draft.milestoneName) + '" placeholder="例如 1.0 发布" /></label>';
  if(!draft.milestoneId){
    html += '<label class="ai-field"><span>类型</span><select data-ai-ms-kind>' +
      optionsHTML(MILESTONE_KIND_OPTIONS, draft.milestoneKind, "默认手动").html + '</select></label>';
    if(draft.milestoneKind === "version"){
      html += draft.milestoneVersionId
        ? '<div class="ai-chips">' + chip("关联版本 " + (draft.milestoneVersionName || draft.milestoneVersionId)) + '</div>'
        : tpWarn("版本型里程碑需要关联版本，请说明版本名称。");
    }else if(draft.milestoneKind === "tasks"){
      var tt = (draft.milestoneTaskTitles || []).map(chip).join("");
      html += tt ? '<div class="ai-chips">' + tt + '</div>'
        : tpWarn("工作项型里程碑需要关联工作项，请说明工作项标题。");
    }
  }
  html += '<label class="ai-field"><span>目标日期 <em>选填</em></span>' +
    '<input type="date" data-ai-ms-date value="' + esc(draft.milestoneTargetDate) + '" /></label>' +
    '<label class="ai-field"><span>负责人 <em>选填</em></span><select data-ai-owner>' +
    optionsHTML(draft.ownerOptions, draft.ownerUserId, "暂不指定").html + '</select></label>' +
    '<label class="ai-field"><span>说明 <em>选填</em></span>' +
    '<textarea maxlength="500" data-ai-note placeholder="里程碑说明">' + esc(draft.note) + '</textarea></label>';
  return html;
}

function categoryBody(){
  var html = "";
  var choices = tpMissingOptions("reqId");
  if(!draft.reqId && choices.length){
    html += '<label class="ai-field"><span>所属项目</span><select data-ai-ms-req>' +
      optionsHTML(choices, "", "请选择项目").html + '</select></label>';
  }else{
    html += '<div class="ai-target"><div class="ai-target-meta">所属项目</div><div class="ai-target-title">' +
      esc(draft.projectName || "当前页面所属项目") + '</div></div>';
  }
  if(draft.categoryTargetId){
    html += '<div class="ai-chips">' + chip("更新分类 " + (draft.categoryTargetName || draft.categoryTargetId)) + '</div>';
  }else if((draft.categoryTargetOptions || []).length){
    html += '<label class="ai-field"><span>目标分类</span><select data-ai-cat-target>' +
      optionsHTML(draft.categoryTargetOptions, "", "选择已有分类，或直接填名称新建").html + '</select></label>';
  }
  html += '<label class="ai-field"><span>分类名称</span><input maxlength="50" data-ai-cat-name value="' +
    esc(draft.categoryNameValue) + '" placeholder="例如 用户中心" /></label>';
  if((draft.categoryTargetOptions || []).length){
    html += '<label class="ai-field"><span>上级分类 <em>选填</em></span><select data-ai-cat-parent>' +
      optionsHTML(draft.categoryTargetOptions, draft.categoryParentId, "建在顶级").html + '</select></label>';
  }
  if(draft.categoryParentQuery && !draft.categoryParentId && !(draft.categoryTargetOptions || []).length){
    html += tpWarn("没有唯一匹配到上级分类「" + draft.categoryParentQuery + "」，请换一个名称或改为顶级。");
  }
  return html;
}

function grantAccessBody(){
  var html = "";
  if(!draft.reqId){
    var projects = tpMissingOptions("reqId");
    var opts = projects.length ? projects : draft.grantProjectOptions;
    html += opts.length
      ? '<label class="ai-field"><span>目标项目</span><select data-ai-grant-project>' +
        optionsHTML(opts, "", "请选择项目").html + '</select></label>'
      : '<div class="ai-target"><div class="ai-target-meta">没有可管理的项目，请先在项目设置里授予管理权限。</div></div>';
  }else{
    html += '<div class="ai-target"><div class="ai-target-meta">目标项目</div><div class="ai-target-title">' +
      esc(draft.projectName || draft.reqId) + '</div></div>';
  }
  var members = draft.ownerOptions.length ? draft.ownerOptions : tpMissingOptions("memberUserId");
  html += '<label class="ai-field"><span>目标成员</span><select data-ai-owner>' +
    optionsHTML(members, draft.ownerUserId, "请选择成员").html + '</select></label>';
  html += '<label class="ai-field"><span>可见范围</span><select data-ai-grant-access>' +
    optionsHTML(ACCESS_OPTIONS, draft.grantAccess, "请选择可见范围").html + '</select></label>';
  return html;
}

function createDocBody(){
  var html = "";
  var choices = tpMissingOptions("reqId");
  if(!draft.reqId && choices.length){
    html += '<label class="ai-field"><span>所属项目</span><select data-ai-cd-req>' +
      optionsHTML(choices, "", "请选择项目").html + '</select></label>';
  }else{
    html += '<div class="ai-target"><div class="ai-target-meta">所属项目</div><div class="ai-target-title">' +
      esc(draft.projectName || "当前页面所属项目") + '</div></div>';
  }
  html += '<label class="ai-field"><span>文档标题</span><input maxlength="100" data-ai-title value="' +
    esc(draft.title) + '" placeholder="给文档起个名字" /></label>';
  html += '<div class="ai-field-row">' +
    '<label class="ai-field"><span>文档类型</span><select data-ai-doc-type>' +
      optionsHTML(DOC_TYPE_OPTIONS, draft.docType, "默认需求文档").html + '</select></label>' +
    '<label class="ai-field"><span>可见范围</span><select data-ai-visibility>' +
      optionsHTML(VISIBILITY_OPTIONS, draft.docVisibility, "默认团队共享").html + '</select></label>' +
    '</div>';
  if((draft.docCategoryOptions || []).length){
    html += '<label class="ai-field"><span>分类 <em>选填</em></span><select data-ai-doc-category>' +
      optionsHTML(draft.docCategoryOptions, draft.docCategoryId, "不指定分类").html + '</select></label>';
  }
  if(draft.docVisibility === "members"){
    html += aiPeopleMultiFieldHTML("doc-members", '指定成员 <em>可多选</em>',
      draft.docMemberOptions, draft.docMemberIds, "未选择", "点击选择成员");
  }
  return html;
}

function createTaskBody(){
  var head = "";
  if(draft.fromDemand){
    if(!draft.demandId){
      var cands = optionsHTML(draft.demandCandidates, "", "请选择需求");
      return '<label class="ai-field"><span>匹配到多条需求，选一条来拆分</span><select data-ai-demand>' + cands.html + '</select></label>';
    }
    head = '<div class="ai-target">' +
        '<div class="ai-target-meta">拆分自需求' + (draft.demandStatusName ? " · " + esc(draft.demandStatusName) : "") + '</div>' +
        '<div class="ai-target-title">' + esc(draft.demandTitle || "需求") + '</div>' +
      '</div>';
  }
  return head +
    '<label class="ai-field"><span>标题</span>' +
      '<input type="text" maxlength="60" data-ai-title value="' + esc(draft.title) + '" placeholder="给工作项起个名字" />' +
    '</label>' +
    '<div class="ai-field-row">' +
      /* 拆分出的工作项只能落在需求所在项目，项目不可改选 */
      '<label class="ai-field"><span>所属项目</span><select data-ai-req' + (draft.fromDemand ? " disabled" : "") + '>' + projectOptions() + '</select></label>' +
      (draft.itemType === "bug"
        ? '<label class="ai-field"><span>严重度</span><select data-ai-sev>' + severityOptions() + '</select></label>'
        : "") +
    '</div>' +
    '<label class="ai-field"><span>负责人 <em>选填</em></span>' +
      '<select data-ai-owner>' + optionsHTML(draft.ownerOptions, draft.ownerUserId, "暂不分配").html + '</select></label>' +
    '<div class="ai-chips">' +
      chip(TYPE_LABEL[draft.itemType] || "任务") +
      chip(draft.ownerName || (draft.ownerUserId ? ownerLabel(draft.ownerOptions, draft.ownerUserId) : "")) +
      chip(draft.priority ? (PRIO_LABEL[draft.priority] || draft.priority) : "") +
      chip(dateRangeText()) +
      chip(draft.fromDemand && draft.versionName ? "继承版本 " + draft.versionName : "") +
    '</div>' + descHTML();
}

function createDemandBody(){
  var kinds = optionsHTML(ITEM_KINDS.map(function(k){ return { value: k, label: k }; }), draft.itemKind, null);
  var head = "";
  var bind = !!draft.bindTask;
  if(bind){
    if(draft.bindTaskId){
      head = '<div class="ai-target">' +
          '<div class="ai-target-meta">提交后绑定到工作项' + (draft.projectName ? " · " + esc(draft.projectName) : "") +
            (draft.taskCandidates.length ? '<button class="ai-rebind" type="button" data-ai-rebind>换一个</button>' : "") +
          '</div>' +
          '<div class="ai-target-title">' + esc(draft.bindTaskTitle || draft.bindTaskId) + '</div>' +
        '</div>';
    }else if(draft.taskCandidates.length){
      var cands = optionsHTML(draft.taskCandidates, draft.bindTaskId, "请选择要绑定的工作项");
      head = '<label class="ai-field"><span>绑定到工作项</span><select data-ai-bind>' + cands.html + '</select></label>';
    }else{
      head = '<div class="ai-target"><div class="ai-target-meta">要绑定到哪个工作项？请在对话里说明工作项标题。</div></div>';
    }
  }
  return head +
    '<label class="ai-field"><span>需求标题</span>' +
      '<input type="text" maxlength="80" data-ai-title value="' + esc(draft.title) + '" placeholder="一句话说清要做什么" />' +
    '</label>' +
    '<div class="ai-field-row">' +
      /* 绑定工作项时项目由工作项决定，不再让用户改 */
      (bind ? "" : '<label class="ai-field"><span>所属项目</span><select data-ai-req>' + projectOptions() + '</select></label>') +
      '<label class="ai-field"><span>需求类型</span><select data-ai-kind>' + kinds.html + '</select></label>' +
    '</div>' +
    '<div class="ai-chips">' +
      chip(draft.priority ? (PRIO_LABEL[draft.priority] || draft.priority) : "") +
      chip(draft.expectDate ? "期望 " + draft.expectDate : "") +
      chip(draft.source ? "来源 " + draft.source : "") +
      chip(bind && draft.projectName ? "项目随工作项 " + draft.projectName : "") +
    '</div>' + descHTML();
}

function versionBody(){
  return '<label class="ai-field"><span>版本名称' + (draft.titleSuggested ? ' <em>建议，可修改</em>' : '') + '</span>' +
      '<input type="text" maxlength="40" data-ai-title value="' + esc(draft.title) + '" placeholder="例如 V0.9 或 2026-12-10 发布" />' +
    '</label>' +
    '<div class="ai-field-row">' +
      '<label class="ai-field"><span>所属项目</span><select data-ai-req>' + projectOptions() + '</select></label>' +
      '<label class="ai-field"><span>目标发布日期</span><input type="date" data-ai-version-target value="' + esc(draft.targetDate) + '" /></label>' +
    '</div>' +
    '<div class="ai-chips">' + chip(draft.projectName) +
      chip(draft.targetDate ? "目标 " + draft.targetDate : "") + '</div>';
}

/* 用户改过名称后就不再是系统建议，撤掉标签避免误导 */
function dropSuggestionBadge(input){
  var label = input && input.closest("label");
  var em = label && label.querySelector("span em");
  if(em && em.parentNode) em.parentNode.removeChild(em);
}

/* update_doc：改名 / 调整分类 / 调整父文档，均限文档所属范围 */
function docBody(){
  var html = "";
  if(!draft.docId){
    if(!draft.docCandidates.length){
      return '<div class="ai-target"><div class="ai-target-meta">没有找到匹配的文档，请补充文档标题关键词。</div></div>';
    }
    return '<label class="ai-field"><span>目标文档</span><select data-ai-doc>' +
      optionsHTML(draft.docCandidates, "", "请选择文档").html + '</select></label>';
  }
  html += '<div class="ai-target"><div class="ai-target-title">' + esc(draft.docTitle || "文档") + '</div>' +
    (draft.projectName ? '<div class="ai-target-meta">' + esc(draft.projectName) + '</div>' : "") + '</div>';
  html += '<label class="ai-field"><span>文档标题 <em>留空则不修改</em></span>' +
    '<input maxlength="100" data-ai-doc-title value="' + esc(draft.title) + '" placeholder="不修改" /></label>';
  if(draft.docCategoryOptions.length){
    var ch = optionsHTML(draft.docCategoryOptions, draft.docCategoryId, "不修改");
    if(!ch.found && draft.docCategoryId) draft.docCategoryId = "";
    html += '<label class="ai-field"><span>分类</span><select data-ai-doc-category>' +
      ch.html + '<option value="__none__"' +
      (isUpdateCleared(draft, "update_doc", "docCategoryId") ? " selected" : "") +
      '>移出分类</option></select></label>';
  }
  if(draft.docParentCandidates.length){
    var ph = optionsHTML(draft.docParentCandidates, draft.docParentId, "不修改");
    if(!ph.found && draft.docParentId) draft.docParentId = "";
    html += '<label class="ai-field"><span>父文档</span><select data-ai-doc-parent>' +
      ph.html + '<option value="__root__"' +
      (isUpdateCleared(draft, "update_doc", "docParentId") ? " selected" : "") +
      '>移到根级</option></select></label>';
  }
  return html +
    '<div class="ai-chips">' +
      chip(draft.docCategoryId ? "分类 " + ownerLabel(draft.docCategoryOptions, draft.docCategoryId) : "") +
      chip(draft.docParentId ? "父文档 " + ownerLabel(draft.docParentCandidates, draft.docParentId) : "") +
    '</div>';
}

/* update_case：标题 / 前置 / 测试数据 / 优先级 / 类型 / 阶段 / 目录；步骤整体替换 */
function caseBody(){
  var html = "";
  if(!draft.caseId){
    if(!draft.caseCandidates.length){
      return '<div class="ai-target"><div class="ai-target-meta">没有找到匹配的测试用例，请补充用例标题关键词。</div></div>';
    }
    return '<label class="ai-field"><span>目标用例</span><select data-ai-case>' +
      optionsHTML(draft.caseCandidates, "", "请选择测试用例").html + '</select></label>';
  }
  html += '<div class="ai-target"><div class="ai-target-title">' + esc(draft.caseTitle || "测试用例") + '</div>' +
    (draft.projectName ? '<div class="ai-target-meta">' + esc(draft.projectName) + '</div>' : "") + '</div>';
  html += '<label class="ai-field"><span>用例标题 <em>留空则不修改</em></span>' +
    '<input maxlength="100" data-ai-case-title value="' + esc(draft.title) + '" placeholder="不修改" /></label>' +
    '<label class="ai-field"><span>前置条件 <em>编辑后留空则清空</em></span><textarea maxlength="1000" data-ai-case-pre placeholder="编辑后留空则清空">' + esc(draft.precondition) + '</textarea></label>' +
    '<label class="ai-field"><span>测试数据 <em>编辑后留空则清空</em></span><textarea maxlength="1000" data-ai-case-data placeholder="编辑后留空则清空">' + esc(draft.testData) + '</textarea></label>';
  var prios = optionsHTML(["P0", "P1", "P2", "P3"].map(function(p){ return { value:p, label:(PRIO_LABEL[p] || p) }; }), draft.priority, "不修改");
  var types = optionsHTML(CASE_TYPE_OPTIONS, draft.caseType, "不修改");
  var stages = optionsHTML(CASE_STAGE_OPTIONS, draft.stage, "不修改");
  html += '<div class="ai-field-row">' +
      '<label class="ai-field"><span>优先级</span><select data-ai-case-priority>' + prios.html + '</select></label>' +
      '<label class="ai-field"><span>用例类型</span><select data-ai-case-type>' + types.html + '</select></label>' +
    '</div>' +
    '<label class="ai-field"><span>适用阶段</span><select data-ai-case-stage>' + stages.html + '</select></label>';
  if(draft.caseModuleOptions.length){
    var mh = optionsHTML(draft.caseModuleOptions, draft.caseModuleId, "不修改");
    if(!mh.found && draft.caseModuleId) draft.caseModuleId = "";
    html += '<label class="ai-field"><span>用例目录</span><select data-ai-case-module>' + mh.html + '</select></label>';
  } else if(draft.caseModuleQuery){
    html += '<div class="ai-target"><div class="ai-target-meta">没有匹配到用例目录：只能选同项目目录，换个名称再说一次。</div></div>';
  }
  if(draft.steps.length){
    html += '<div class="ai-target"><div class="ai-target-meta">执行步骤 · 确认后整体替换（共 ' +
      draft.steps.length + ' 步，需调整请在对话里说明）</div>' +
      draft.steps.map(function(s, i){
        return '<div class="ai-target-meta">' + (i + 1) + '. ' + esc(s.action || "") +
          (s.expected ? " → " + esc(s.expected) : "") + '</div>';
      }).join("") + '</div>';
  }
  return html;
}

/* create_test_case：项目 / 标题 / 前置 / 测试数据 / 优先级 / 类型 / 阶段 / 目录；步骤只读预览 */
function createCaseBody(){
  var html = "";
  /* 项目候选用服务端下发的可写项目；已确定时只读展示，避免选到只读项目 */
  var choices = tpMissingOptions("reqId");
  if(!draft.reqId && choices.length){
    html += '<label class="ai-field"><span>所属项目</span><select data-ai-ct-req>' +
      optionsHTML(choices, "", "请选择项目").html + '</select></label>';
  }else{
    html += '<div class="ai-target"><div class="ai-target-meta">所属项目</div><div class="ai-target-title">' +
      esc(draft.projectName || "当前页面所属项目") + '</div></div>';
  }
  html += '<label class="ai-field"><span>用例标题</span><input maxlength="100" data-ai-title value="' +
    esc(draft.title) + '" placeholder="用例标题" /></label>';
  html += '<label class="ai-field"><span>前置条件</span><textarea maxlength="1000" data-ai-case-pre placeholder="可选">' +
    esc(draft.precondition) + '</textarea></label>';
  html += '<label class="ai-field"><span>测试数据</span><textarea maxlength="1000" data-ai-case-data placeholder="可选">' +
    esc(draft.testData) + '</textarea></label>';
  var prios = optionsHTML(["P0", "P1", "P2", "P3"].map(function(p){ return { value:p, label:(PRIO_LABEL[p] || p) }; }), draft.priority, "不指定");
  var types = optionsHTML(CASE_TYPE_OPTIONS, draft.caseType, "不指定");
  var stages = optionsHTML(CASE_STAGE_OPTIONS, draft.stage, "不指定");
  html += '<div class="ai-field-row">' +
      '<label class="ai-field"><span>优先级</span><select data-ai-case-priority>' + prios.html + '</select></label>' +
      '<label class="ai-field"><span>用例类型</span><select data-ai-case-type>' + types.html + '</select></label>' +
    '</div>' +
    '<label class="ai-field"><span>适用阶段</span><select data-ai-case-stage>' + stages.html + '</select></label>';
  if(draft.caseModuleOptions.length){
    var mh = optionsHTML(draft.caseModuleOptions, draft.caseModuleId, "不指定目录");
    if(!mh.found && draft.caseModuleId) draft.caseModuleId = "";
    html += '<label class="ai-field"><span>用例目录</span><select data-ai-case-module>' + mh.html + '</select></label>';
  } else if(draft.caseModuleQuery){
    html += '<div class="ai-target"><div class="ai-target-meta">没有匹配到用例目录：只能选同项目目录，换个名称再说一次。</div></div>';
  }
  if(draft.steps.length){
    html += '<div class="ai-target"><div class="ai-target-meta">执行步骤（共 ' + draft.steps.length + ' 步，需调整请在对话里说明）</div>' +
      draft.steps.map(function(s, i){
        return '<div class="ai-target-meta">' + (i + 1) + '. ' + esc(s.action || "") +
          (s.expected ? " → " + esc(s.expected) : "") + '</div>';
      }).join("") + '</div>';
  }
  return html;
}

function riskStatusName(v){
  if(v === "open") return "待处理";
  if(v === "monitoring") return "跟进中";
  if(v === "closed") return "已关闭";
  return v || "";
}

/* save_risk：项目 / 目标风险 / 标题 / 描述 / 概率 / 影响 / 应对 / 复盘日期 / 状态 / 关闭说明 */
function riskBody(){
  var html = "";
  var choices = tpMissingOptions("reqId");
  if(!draft.reqId && choices.length){
    html += '<label class="ai-field"><span>所属项目</span><select data-ai-risk-req>' +
      optionsHTML(choices, "", "请选择项目").html + '</select></label>';
  }else{
    html += '<div class="ai-target"><div class="ai-target-meta">所属项目</div><div class="ai-target-title">' +
      esc(draft.projectName || "当前页面所属项目") + '</div></div>';
  }
  /* 目标风险：已定位则展示，多条让选，关键词匹配不到给提示；都为空即新建 */
  if(draft.riskId){
    html += '<div class="ai-target"><div class="ai-target-meta">更新风险' +
      (draft.riskCurrentStatus ? " · " + esc(riskStatusName(draft.riskCurrentStatus)) : "") + '</div></div>';
  }else if((draft.riskCandidates || []).length){
    html += '<label class="ai-field"><span>匹配到多条风险，选一条</span><select data-ai-risk-candidate>' +
      optionsHTML(draft.riskCandidates, "", "请选择风险").html + '</select></label>';
  }else if(draft.riskQuery){
    html += tpWarn("没有匹配到风险「" + draft.riskQuery + "」，换个关键词或改成登记新风险。");
  }
  html += '<label class="ai-field"><span>风险标题</span><input maxlength="200" data-ai-risk-title value="' +
    esc(draft.riskTitle) + '" placeholder="一句话描述风险" /></label>' +
    '<label class="ai-field"><span>风险描述 <em>选填</em></span><textarea maxlength="4000" data-ai-risk-desc placeholder="可选">' +
      esc(draft.riskDescription) + '</textarea></label>';
  html += '<div class="ai-field-row">' +
      '<label class="ai-field"><span>发生概率</span><select data-ai-risk-prob>' +
        optionsHTML(RISK_LEVEL_OPTIONS, draft.riskProbability, "请选择").html + '</select></label>' +
      '<label class="ai-field"><span>影响程度</span><select data-ai-risk-impact>' +
        optionsHTML(RISK_LEVEL_OPTIONS, draft.riskImpact, "请选择").html + '</select></label>' +
    '</div>';
  html += '<label class="ai-field"><span>应对措施 <em>选填</em></span><textarea maxlength="4000" data-ai-risk-response placeholder="可选">' +
    esc(draft.riskResponse) + '</textarea></label>';
  html += '<div class="ai-field-row">' +
      '<label class="ai-field"><span>复盘日期 <em>选填</em></span><input type="date" data-ai-risk-review value="' +
        esc(draft.riskReviewDate) + '" /></label>' +
      '<label class="ai-field"><span>状态</span><select data-ai-risk-status>' +
        optionsHTML(RISK_STATUS_OPTIONS, draft.riskStatus || "open", "请选择").html + '</select></label>' +
    '</div>';
  if(draft.riskStatus === "closed"){
    html += '<label class="ai-field"><span>关闭说明 <em class="req">必填</em></span><textarea maxlength="1000" data-ai-risk-close-note placeholder="说明关闭原因">' +
      esc(draft.riskCloseNote) + '</textarea></label>';
  }
  return html;
}

var REMINDER_TYPE_OPTIONS = [{ value:"demand", label:"需求" }, { value:"task", label:"工作项" }, { value:"doc", label:"文档" }];
function reminderTypeLabel(v){
  for(var i = 0; i < REMINDER_TYPE_OPTIONS.length; i++) if(REMINDER_TYPE_OPTIONS[i].value === v) return REMINDER_TYPE_OPTIONS[i].label;
  return "";
}
/* set_reminder：对象 / 时间 / 提醒谁 / 备注；时间与收件人都可以在卡片里改 */
/* 服务端已按 AI 给的标题匹配出的候选 + 卡片里自己搜到的，合成一份下拉 */
function reminderObjectOptions(){
  var merged = [];
  var seen = {};
  var add = function(list){
    for(var i = 0; i < (list || []).length; i++){
      var o = list[i];
      if(!o || !o.value || seen[o.value]) continue;
      seen[o.value] = 1;
      merged.push(o);
    }
  };
  add(tpMissingOptions("reminderObjectId"));
  add(draft.reminderSearchOptions || []);
  return merged;
}

function reminderBody(){
  var html = "";
  var typeLabel = reminderTypeLabel(draft.reminderObjectType);
  if(draft.reminderObjectTitle){
    html += '<div class="ai-target"><div class="ai-target-meta">提醒对象' + (typeLabel ? " · " + esc(typeLabel) : "") +
      '</div><div class="ai-target-title">' + esc(draft.reminderObjectTitle) + '</div></div>';
  }else{
    /* 还没定对象时类型保持可改：选错类型不该把卡片带进死胡同 */
    html += '<label class="ai-field"><span>对象类型</span><select data-ai-remind-type>' +
      optionsHTML(REMINDER_TYPE_OPTIONS, draft.reminderObjectType || "", "请选择").html + '</select></label>';
    if(draft.reminderObjectType){
      var cand = reminderObjectOptions();
      if(cand.length){
        html += '<label class="ai-field"><span>选择' + esc(typeLabel) + '</span><select data-ai-remind-object>' +
          optionsHTML(cand, draft.reminderObjectId || "", "请选择").html + '</select></label>';
      }
      html += '<div class="ai-remind-search-row">' +
        '<label class="ai-field"><span>搜索' + esc(typeLabel) + '标题</span><input maxlength="60" data-ai-remind-query value="' +
          esc(draft.reminderObjectQuery || "") + '" placeholder="输入标题关键词" /></label>' +
        '<button type="button" class="btn sm ai-remind-search" data-ai-remind-search' +
          (draft.reminderSearchBusy ? " disabled" : "") + '>' +
          (draft.reminderSearchBusy ? "搜索中…" : "搜索") + '</button>' +
        '</div>';
      if(!cand.length && draft.reminderObjectQuery && !draft.reminderSearchBusy){
        html += tpWarn("没有找到匹配的" + esc(typeLabel) + "「" + esc(draft.reminderObjectQuery) + "」，换个关键词试试。");
      }
    }
  }
  var fireVal = "";
  if(draft.reminderFireAt) fireVal = String(draft.reminderFireAt).replace(" ", "T").slice(0, 16);
  html += '<label class="ai-field"><span>提醒时间</span><input type="datetime-local" data-ai-remind-fire value="' +
    esc(fireVal) + '" /></label>';
  var opts = draft.reminderRecipientOptions || [];
  if(opts.length){
    html += aiPeopleMultiFieldHTML("remind-recipients", '提醒谁 <em>不选只提醒自己</em>',
      opts, draft.reminderRecipientIds, "只提醒自己", "点击选择提醒成员");
  }
  if((draft.reminderRecipientNames || []).length){
    html += '<div class="foot-note">没匹配到：' + esc(draft.reminderRecipientNames.join("、")) + '，可在下面选人或让对方本人设置。</div>';
  }
  html += '<label class="ai-field"><span>提醒备注 <em>选填</em></span><input maxlength="200" data-ai-remind-note value="' +
    esc(draft.reminderNote || "") + '" placeholder="到点时想看到的一句话" /></label>';
  return html;
}

var WATCH_TYPE_OPTIONS = [{ value:"demand", label:"需求" }, { value:"task", label:"工作项" },
  { value:"doc", label:"文档" }, { value:"version", label:"版本" }, { value:"release_plan", label:"发布计划" }];
function watchTypeLabel(v){
  for(var i = 0; i < WATCH_TYPE_OPTIONS.length; i++) if(WATCH_TYPE_OPTIONS[i].value === v) return WATCH_TYPE_OPTIONS[i].label;
  return "";
}

/* watch_object：关注/取关；关注后靠对象自身的评论与状态变化消息，不需要时间与收件人 */
function watchBody(){
  var html = "";
  var typeLabel = watchTypeLabel(draft.reminderObjectType);
  var following = draft.watchAction !== "unfollow";
  if(draft.reminderObjectTitle){
    html += '<div class="ai-target"><div class="ai-target-meta">' + (following ? "关注对象" : "取消关注") +
      (typeLabel ? " · " + esc(typeLabel) : "") +
      '</div><div class="ai-target-title">' + esc(draft.reminderObjectTitle) + '</div></div>';
  }else{
    html += '<label class="ai-field"><span>对象类型</span><select data-ai-watch-type>' +
      optionsHTML(WATCH_TYPE_OPTIONS, draft.reminderObjectType || "", "请选择").html + '</select></label>';
    if(draft.reminderObjectType){
      var cand = reminderObjectOptions();
      if(cand.length){
        html += '<label class="ai-field"><span>选择' + esc(typeLabel) + '</span><select data-ai-watch-object>' +
          optionsHTML(cand, draft.reminderObjectId || "", "请选择").html + '</select></label>';
      }
      html += '<div class="ai-remind-search-row">' +
        '<label class="ai-field"><span>搜索' + esc(typeLabel) + '</span><input maxlength="60" data-ai-watch-query value="' +
          esc(draft.reminderObjectQuery || "") + '" placeholder="输入标题关键词" /></label>' +
        '<button type="button" class="btn sm ai-remind-search" data-ai-watch-search' +
          (draft.reminderSearchBusy ? " disabled" : "") + '>' +
          (draft.reminderSearchBusy ? "搜索中…" : "搜索") + '</button>' +
        '</div>';
      if(!cand.length && draft.reminderObjectQuery && !draft.reminderSearchBusy){
        html += tpWarn("没有找到匹配的" + esc(typeLabel) + "「" + esc(draft.reminderObjectQuery) + "」，换个关键词试试。");
      }
    }
  }
  if(draft.reminderObjectId){
    html += '<label class="ai-field"><span>动作</span><select data-ai-watch-action>' +
      optionsHTML([{ value:"follow", label:"关注，有动静通知我" }, { value:"unfollow", label:"取消关注" }],
        following ? "follow" : "unfollow", "请选择").html + '</select></label>';
  }
  return html;
}

var PUB_ACTION_OPTIONS = [{ value:"mark", label:"标记为已发布" }, { value:"revoke", label:"撤销发布标记" }];
var PUB_COMPLETION_OPTIONS = [{ value:"done", label:"只看已完成" }, { value:"all", label:"全部状态" }];
var PUB_PUBSTATE_OPTIONS = [{ value:"unpublished", label:"未发布" }, { value:"published", label:"已发布" }, { value:"all", label:"不限发布态" }];

function publicationToday(){
  var d = new Date();
  var m = d.getMonth() + 1, day = d.getDate();
  return d.getFullYear() + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
}

/* publication_judge：人工补录/撤销「已发布」标记；范围模式执行时按最终动作重算 */
function publicationBody(){
  var html = "";
  var mark = draft.publicationAction !== "revoke";
  html += '<label class="ai-field"><span>动作</span><select data-ai-pub-action>' +
    optionsHTML(PUB_ACTION_OPTIONS, draft.publicationAction || "", "请选择标记还是撤销").html + '</select></label>';
  if(draft.publicationMode === "project"){
    html += '<div class="ai-target"><div class="ai-target-meta">' + esc(draft.projectName || "项目") +
      (draft.publicationScopeText ? " · " + esc(draft.publicationScopeText) : "") + '</div>' +
      '<div class="ai-target-title">范围内 ' + (draft.publicationCount || 0) + ' 个工作项</div></div>';
    html += '<div class="ai-field-row">' +
      '<label class="ai-field"><span>完成范围</span><select data-ai-pub-completion>' +
        optionsHTML(PUB_COMPLETION_OPTIONS, draft.publicationScopeCompletion || "done", "请选择").html + '</select></label>' +
      '<label class="ai-field"><span>发布态</span><select data-ai-pub-pubstate>' +
        optionsHTML(PUB_PUBSTATE_OPTIONS,
          draft.publicationScopePubState || (mark ? "unpublished" : "published"), "请选择").html + '</select></label>' +
      '</div>';
    if((draft.publicationCount || 0) > 100){
      html += tpWarn("范围内共 " + draft.publicationCount + " 个工作项，超过单次 100 条上限，请收窄范围或点名具体工作项。");
    } else if(!draft.publicationCount){
      html += tpWarn("按当前范围没有找到工作项，换个完成范围或发布态再试。");
    }
  } else if((draft.publicationTaskTitles || []).length){
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.projectName ? esc(draft.projectName) + " · " : "") + '点名 ' + draft.publicationTaskTitles.length + ' 个工作项</div>' +
      '<div class="foot-note">' + esc(draft.publicationTaskTitles.join("、")) + '</div></div>';
  } else {
    html += tpWarn("还没有确定要处理的工作项，请补充项目范围或工作项标题。");
  }
  if((draft.publicationMissingQueries || []).length){
    html += tpWarn("没有唯一匹配到：" + draft.publicationMissingQueries.join("、") +
      "，这些关键词不会被执行；请换更精确的标题或从候选选择。");
  }
  html += '<div class="ai-field-row">' +
    '<label class="ai-field"><span>生效日期</span><input type="date" data-ai-pub-date max="' +
      publicationToday() + '" value="' + esc(draft.publicationEffectiveOn || publicationToday()) + '" /></label>' +
    '</div>';
  html += '<label class="ai-field"><span>标记原因 <em class="req">必填</em></span>' +
    '<textarea maxlength="500" data-ai-pub-note placeholder="例如：历史数据从旧系统迁移补录">' +
    esc(draft.publicationNote || "") + '</textarea></label>';
  return html;
}

/* 卡片里按关键词搜对象：只取当前用户可见的；确认时服务端还会再校验一次 */
function searchWatchObjects(){
  if(!draft || draft.action !== "watch_object" || !draft.reminderObjectType) return;
  readDraftInputs();
  var q = String(draft.reminderObjectQuery || "").trim();
  if(!q){ toast("先输入要搜索的标题关键词"); return; }
  var type = draft.reminderObjectType;
  draft.reminderObjectQuery = q;
  draft.reminderSearchBusy = true;
  clearPreview();
  renderDraft();
  API.get("/api/reminders/object-search", { objectType: type, q: q, _: Date.now() }).then(function(list){
    if(!draft || draft.action !== "watch_object" || draft.reminderObjectType !== type) return;
    draft.reminderSearchBusy = false;
    draft.reminderSearchOptions = (list || []).map(function(o){ return { value: o.id, label: o.title }; });
    renderDraft();
  }).catch(function(ex){
    if(!draft || draft.action !== "watch_object") return;
    draft.reminderSearchBusy = false;
    renderDraft();
    toast(ex.message || "搜索失败", "warn");
  });
}

/* 卡片里按关键词搜对象：只取当前用户可见的；确认时服务端还会再校验一次 */
function searchReminderObjects(){
  if(!draft || draft.action !== "set_reminder" || !draft.reminderObjectType) return;
  readDraftInputs();
  var q = String(draft.reminderObjectQuery || "").trim();
  if(!q){ toast("先输入要搜索的标题关键词"); return; }
  var type = draft.reminderObjectType;
  draft.reminderObjectQuery = q;
  draft.reminderSearchBusy = true;
  clearPreview();
  renderDraft();
  API.get("/api/reminders/object-search", { objectType: type, q: q, _: Date.now() }).then(function(list){
    if(!draft || draft.action !== "set_reminder" || draft.reminderObjectType !== type) return;
    draft.reminderSearchBusy = false;
    draft.reminderSearchOptions = (list || []).map(function(o){ return { value: o.id, label: o.title }; });
    renderDraft();
  }).catch(function(ex){
    if(!draft || draft.action !== "set_reminder") return;
    draft.reminderSearchBusy = false;
    renderDraft();
    toast(ex.message || "搜索失败", "warn");
  });
}

/* version_action：版本状态流转；开始无需原因，关闭/取消必须填原因 */
function versionTargetStatus(action){
  if(action === "start") return "active";
  if(action === "close") return "closed";
  if(action === "cancel") return "canceled";
  return "";
}
function versionActionBody(){
  var html = "";
  if(!draft.versionId){
    if(!draft.versionCandidates.length){
      return tpWarn("没有找到匹配的版本「" + (draft.versionQuery || "") + "」，换个名称关键词再说一次。");
    }
    return '<label class="ai-field"><span>目标版本</span><select data-ai-version-candidate>' +
      optionsHTML(draft.versionCandidates, "", "请选择版本").html + '</select></label>';
  }
  html += '<div class="ai-target"><div class="ai-target-title">' + esc(draft.versionTitle || "版本") + '</div>' +
    (draft.projectName ? '<div class="ai-target-meta">' + esc(draft.projectName) + '</div>' : "") +
    '<div class="ai-flow"><span class="ai-flow-from">' + esc(versionStatusName(draft.versionCurrentStatus) || "当前状态") + '</span>' +
      (draft.lifecycleAction ? icon("right", 12) + '<span class="ai-flow-to">' +
        esc(versionStatusName(versionTargetStatus(draft.lifecycleAction))) + '</span>' : "") +
    '</div></div>';
  var acts = optionsHTML(VERSION_ACTION_OPTIONS, draft.lifecycleAction, "请选择操作");
  if(!acts.found) draft.lifecycleAction = "";
  html += '<label class="ai-field"><span>操作</span><select data-ai-lifecycle-action>' + acts.html + '</select></label>';
  if(draft.lifecycleAction === "close" || draft.lifecycleAction === "cancel"){
    html += '<label class="ai-field"><span>' + (draft.lifecycleAction === "close" ? "关闭" : "取消") +
      '原因 <em class="req">必填</em></span><textarea maxlength="500" data-ai-version-lifecycle-reason ' +
      'placeholder="说明原因，会写入版本操作记录">' + esc(draft.versionLifecycleReason) + '</textarea></label>';
  }
  return html;
}

/* set_branch_status：分支状态流转；可附一句说明写进时间线 */
function branchStatusBody(){
  var html = "";
  if(!draft.branchId){
    if(!draft.branchCandidates.length){
      return tpWarn("没有找到匹配的分支「" + (draft.branchQuery || "") + "」，换个名称关键词再说一次。");
    }
    return '<label class="ai-field"><span>目标分支</span><select data-ai-branch-candidate>' +
      optionsHTML(draft.branchCandidates, "", "请选择分支").html + '</select></label>';
  }
  html += '<div class="ai-target"><div class="ai-target-title">' + esc(draft.branchTitle || "分支") + '</div>' +
    (draft.projectName ? '<div class="ai-target-meta">' + esc(draft.projectName) + '</div>' : "") +
    '<div class="ai-flow"><span class="ai-flow-from">' + esc(branchStatusName(draft.branchCurrentStatus) || "当前状态") + '</span>' +
      (draft.branchStatus ? icon("right", 12) + '<span class="ai-flow-to">' + esc(branchStatusName(draft.branchStatus)) + '</span>' : "") +
    '</div></div>';
  var st = optionsHTML(BRANCH_STATUS_OPTIONS, draft.branchStatus, "请选择状态");
  if(!st.found) draft.branchStatus = "";
  html += '<label class="ai-field"><span>目标状态</span><select data-ai-branch-status>' + st.html + '</select></label>' +
    '<label class="ai-field"><span>状态说明 <em>选填</em></span><input maxlength="80" data-ai-branch-note value="' +
      esc(draft.branchNote) + '" placeholder="如：测试环境已部署" /></label>';
  return html;
}

/* update_version：名称 / 说明 / 开始与目标发布日期；已发布或已正式交付由服务端拒绝 */
function updateVersionBody(){
  var html = "";
  if(!draft.versionId){
    if(!draft.versionCandidates.length){
      return '<div class="ai-target"><div class="ai-target-meta">没有找到匹配的版本，请补充版本名称关键词。</div></div>';
    }
    return '<label class="ai-field"><span>目标版本</span><select data-ai-version-update>' +
      optionsHTML(draft.versionCandidates, "", "请选择版本").html + '</select></label>';
  }
  html += '<div class="ai-target"><div class="ai-target-title">' + esc(draft.versionTitle || "版本") + '</div>' +
    (draft.projectName ? '<div class="ai-target-meta">' + esc(draft.projectName) + '</div>' : "") + '</div>';
  return html +
    '<label class="ai-field"><span>版本名称' +
      (draft.titleSuggested ? ' <em>建议，可修改</em>' : ' <em>留空则不修改</em>') + '</span>' +
      '<input maxlength="40" data-ai-version-name value="' + esc(draft.title) + '" placeholder="不修改" /></label>' +
    '<label class="ai-field"><span>版本说明 <em>编辑后留空则清空</em></span>' +
      '<textarea maxlength="2000" data-ai-version-desc placeholder="编辑后留空则清空">' + esc(draft.description) + '</textarea></label>' +
    '<div class="ai-field-row">' +
      '<label class="ai-field"><span>开始日期</span><input type="date" data-ai-version-start value="' + esc(draft.startDate) + '" /></label>' +
      '<label class="ai-field"><span>目标发布日期</span><input type="date" data-ai-version-target value="' + esc(draft.targetDate) + '" /></label>' +
    '</div>';
}

function demandActionBody(){
  var html = "";
  if(!draft.demandId){
    if(!draft.demandCandidates.length){
      return '<div class="ai-target"><div class="ai-target-meta">没有在你可见的项目里找到匹配的需求，换个标题关键词再说一次。</div></div>';
    }
    var cands = optionsHTML(draft.demandCandidates, "", "请选择需求");
    return '<label class="ai-field"><span>匹配到多条需求，选一条</span><select data-ai-demand>' + cands.html + '</select></label>';
  }
  html += '<div class="ai-target">' +
      '<div class="ai-target-title">' + esc(draft.demandTitle || "需求") + '</div>' +
      (draft.projectName ? '<div class="ai-target-meta">' + esc(draft.projectName) + '</div>' : "") +
      '<div class="ai-flow"><span class="ai-flow-from">' + esc(draft.demandStatusName || "") + '</span>' +
        (draft.demandAction ? icon("right", 12) + '<span class="ai-flow-to">' +
          esc(STATUS_NAME[previewTargetStatus(draft)] || "") + '</span>' : "") +
      '</div>' +
    '</div>';
  if(!draft.allowedActions.length){
    return html + '<div class="ai-draft-note">你在当前状态下没有可执行的流转。</div>';
  }
  var acts = optionsHTML(draft.allowedActions, draft.demandAction, "请选择动作");
  if(!acts.found) draft.demandAction = "";
  html += '<label class="ai-field"><span>流转动作</span><select data-ai-action>' + acts.html + '</select></label>';
  if(draft.demandAction === "plan" || draft.demandAction === "replan"){
    /* 当前版本已预选时不再额外放「保持当前」，否则同一版本会出现两次；当前版本已发布时才保留占位 */
    var keep = draft.versionId ? null : (draft.versionName ? "保持当前：" + draft.versionName : "不指定版本");
    var vers = optionsHTML(draft.versions, draft.versionId, keep);
    if(!vers.found) draft.versionId = "";
    html += '<label class="ai-field"><span>目标版本</span><select data-ai-version>' + vers.html + '</select></label>';
  }
  if(draft.demandAction){
    var need = !!NOTE_REQUIRED[draft.demandAction];
    html += '<label class="ai-field"><span>' + esc(ACTION_NAME[draft.demandAction] || "") + '原因 ' +
        (need ? '<em class="req">必填</em>' : '<em>选填</em>') + '</span>' +
      '<textarea maxlength="500" data-ai-note placeholder="会写入需求的操作记录">' + esc(draft.note) + '</textarea></label>';
  }
  return html;
}

function moveTaskBody(){
  var html = "";
  if(!draft.taskId){
    if(!draft.taskCandidates.length){
      html += '<div class="ai-target"><div class="ai-target-meta">没有在你可见的项目里找到匹配的工作项，换个标题关键词再说一次。</div></div>';
    } else {
      var cands = optionsHTML(draft.taskCandidates, "", "请选择工作项");
      html += '<label class="ai-field"><span>匹配到多个工作项，选一个</span><select data-ai-task>' + cands.html + '</select></label>';
    }
  } else {
    html += '<div class="ai-target">' +
        '<div class="ai-target-title">' + esc(draft.taskTitle || "工作项") + '</div>' +
        (draft.projectName ? '<div class="ai-target-meta">' + esc(draft.projectName) + '</div>' : "") +
        '<div class="ai-flow"><span class="ai-flow-from">' + esc(draft.currentColumnName || "") + '</span>' +
          (draft.targetColumn ? icon("right", 12) + '<span class="ai-flow-to">' + esc(columnLabel(draft.targetColumn)) + '</span>' : "") +
        '</div>' +
      '</div>';
  }
  var cols = draft.columns.filter(function(c){ return !draft.currentColumn || c.value !== draft.currentColumn; });
  if(!draft.targetColumn){
    var rec = recommendedOption("targetColumn");
    if(rec && cols.some(function(c){ return c.value === rec.value; })) draft.targetColumn = rec.value;
  }
  var colSel = optionsHTML(cols, draft.targetColumn, "请选择目标列");
  if(!colSel.found) draft.targetColumn = "";
  html += '<label class="ai-field"><span>移到</span><select data-ai-column>' + colSel.html + '</select></label>' +
    '<label class="ai-field"><span>说明 <em>选填，部分流转规则要求填写</em></span>' +
      '<textarea maxlength="500" data-ai-note placeholder="会写入工作项的操作记录">' + esc(draft.reason) + '</textarea></label>';
  return html;
}

function updateTaskBody(){
  var html = "";
  if(!draft.taskId){
    if(!draft.taskCandidates.length){
      return '<div class="ai-target"><div class="ai-target-meta">没有在你可见的项目里找到匹配的工作项，换个标题关键词再说一次。</div></div>';
    }
    var cands = optionsHTML(draft.taskCandidates, "", "请选择工作项");
    html += '<label class="ai-field"><span>匹配到多个工作项，选一个</span><select data-ai-task>' + cands.html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-title">' + esc(draft.taskTitle || "工作项") + '</div>' +
      (draft.projectName ? '<div class="ai-target-meta">' + esc(draft.projectName) + '</div>' : "") + '</div>';
  }
  var priorities = optionsHTML(["P0", "P1", "P2", "P3"].map(function(p){ return { value:p, label:(PRIO_LABEL[p] || p) }; }), draft.priority, "不修改");
  var types = optionsHTML(Object.keys(TYPE_LABEL).map(function(t){
    return { value: t, label: TYPE_LABEL[t] };
  }), draft.itemType, "不修改");
  var severitySel = draft.itemType === "bug"
    ? '<label class="ai-field"><span>严重度</span><select data-ai-update-sev>' + severityOptions() + '</select></label>'
    : "";
  var categorySel = "";
  if(draft.taskCategoryOptions.length){
    var ch = optionsHTML(draft.taskCategoryOptions, draft.taskCategoryId, "不修改");
    if(!ch.found && draft.taskCategoryId) draft.taskCategoryId = "";
    categorySel = '<label class="ai-field"><span>分类 <em>仅同项目模块</em></span><select data-ai-update-category>' +
      ch.html + '<option value="__none__"' +
      (isUpdateCleared(draft, "update_task", "categoryId") ? " selected" : "") +
      '>未指定分类</option></select></label>';
  } else if(draft.taskCategoryQuery){
    categorySel = '<div class="ai-target"><div class="ai-target-meta">没有匹配到分类：只能选同项目模块，换个名称再说一次。</div></div>';
  }
  var demandSel = "";
  if(draft.demandCandidates.length){
    var dh = optionsHTML(draft.demandCandidates, draft.linkDemandId, "不修改");
    /* 已关联值不在候选里时宁可清空，避免提交一个界面看不到的需求 */
    if(!dh.found) draft.linkDemandId = "";
    demandSel = '<label class="ai-field"><span>关联需求 <em>仅同项目</em></span><select data-ai-update-demand>' + dh.html + '</select></label>';
  } else if(draft.linkDemandQuery){
    demandSel = '<div class="ai-target"><div class="ai-target-meta">没有匹配到可关联的需求：只能关联同项目需求，换个关键词再说一次。</div></div>';
  }
  return html +
    '<label class="ai-field"><span>标题 <em>留空则不修改</em></span>' +
      '<input maxlength="60" data-ai-update-title value="' + esc(draft.title) + '" placeholder="不修改" /></label>' +
    '<div class="ai-field-row">' +
      '<label class="ai-field"><span>类型</span><select data-ai-update-type>' + types.html + '</select></label>' +
      severitySel +
    '</div>' +
    '<div class="ai-field-row">' +
      '<label class="ai-field"><span>负责人</span><select data-ai-update-owner>' + optionsHTML(draft.ownerOptions, draft.ownerUserId, "不修改").html + '</select></label>' +
      '<label class="ai-field"><span>优先级</span><select data-ai-update-priority>' + priorities.html + '</select></label>' +
    '</div>' +
    categorySel +
    demandSel +
    '<div class="ai-field-row">' +
      '<label class="ai-field"><span>开始日期</span><input type="date" data-ai-update-start value="' + esc(draft.startDate) + '" /></label>' +
      '<label class="ai-field"><span>截止日期</span><input type="date" data-ai-update-due value="' + esc(draft.dueDate) + '" /></label>' +
    '</div>' +
    '<label class="ai-field"><span>描述 <em>编辑后留空则清空</em></span><textarea maxlength="2000" data-ai-update-desc placeholder="编辑后留空则清空">' + esc(draft.description) + '</textarea></label>';
}

function updateDemandBody(){
  var html = "";
  if(!draft.demandId){
    if(!draft.demandCandidates.length) return '<div class="ai-target"><div class="ai-target-meta">没有找到匹配的需求，请补充需求标题关键词。</div></div>';
    html += '<label class="ai-field"><span>目标需求</span><select data-ai-demand-update>' +
      optionsHTML(draft.demandCandidates, "", "请选择需求").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-title">' + esc(draft.demandTitle || "需求") + '</div>' +
      (draft.projectName ? '<div class="ai-target-meta">' + esc(draft.projectName) + '</div>' : "") + '</div>';
  }
  /* 状态决定可改字段：待评审整单可改；已通过/已排期只放行内容字段；已完成不能改期望交付 */
  var st = draft.demandStatus;
  var review = !st || st === "review";
  var done = st === "done";
  var allowTitle = review || done;
  var allowExpect = !done;
  var restricted = !!st && !review;
  /* 当前状态下服务端会拒绝的字段直接清掉，避免界面上看不到却被提交 */
  if(!allowTitle) draft.title = "";
  if(!allowExpect){ draft.expectDate = ""; markUpdateCleared(draft, "expectDate", false); }
  if(!review){
    draft.itemKind = "";
    draft.plannedStart = "";
    draft.plannedEnd = "";
    markUpdateCleared(draft, "itemKind", false);
    markUpdateCleared(draft, "plannedStart", false);
    markUpdateCleared(draft, "plannedEnd", false);
  }
  if(restricted){
    html += '<div class="ai-draft-note">当前为' + esc(draft.demandStatusName || STATUS_NAME[st] || st) +
      '，只能修改内容字段' + (done ? "与标题" : "，优先级 / 期望交付 / 评审人按行内快捷入口更新") + '。</div>';
  }
  html +=
    (allowTitle ? '<label class="ai-field"><span>需求标题 <em>留空则不修改</em></span><input maxlength="80" data-ai-demand-update-field="title" value="' + esc(draft.title) + '" placeholder="不修改" /></label>' : '') +
    '<label class="ai-field"><span>需求说明 <em>编辑后留空则清空</em></span><textarea maxlength="2000" data-ai-demand-update-field="description" placeholder="编辑后留空则清空">' + esc(draft.description) + '</textarea></label>' +
    '<label class="ai-field"><span>验收标准 <em>编辑后留空则清空</em></span><textarea maxlength="2000" data-ai-demand-update-field="acceptText" placeholder="编辑后留空则清空">' + esc(draft.acceptText) + '</textarea></label>' +
    '<div class="ai-field-row"><label class="ai-field"><span>需求来源 <em>选填</em></span><input maxlength="40" data-ai-demand-update-field="source" value="' + esc(draft.source) + '" /></label>' +
      (review ? '<label class="ai-field"><span>需求类型</span><select data-ai-demand-update-field="itemKind">' +
        optionsHTML(ITEM_KINDS.map(function(k){ return { value:k, label:k }; }), draft.itemKind, "不修改").html + '</select></label>' : '') + '</div>' +
    '<div class="ai-field-row"><label class="ai-field"><span>优先级</span><select data-ai-demand-update-field="priority">' +
      optionsHTML(["P0", "P1", "P2", "P3"].map(function(p){ return { value:p, label:PRIO_LABEL[p] }; }), draft.priority, "不修改").html + '</select></label>' +
      (allowExpect ? '<label class="ai-field"><span>期望日期</span><input type="date" data-ai-demand-update-field="expectDate" value="' + esc(draft.expectDate) + '" /></label>' : '') + '</div>';
  if(review){
    html += '<div class="ai-field-row"><label class="ai-field"><span>计划开始</span><input type="date" data-ai-demand-update-field="plannedStart" value="' + esc(draft.plannedStart) + '" /></label>' +
      '<label class="ai-field"><span>计划结束</span><input type="date" data-ai-demand-update-field="plannedEnd" value="' + esc(draft.plannedEnd) + '" /></label></div>';
  }
  var catSel = "";
  if(draft.categoryOptions.length){
    var ch = optionsHTML(draft.categoryOptions, draft.categoryId, "不修改");
    if(!ch.found && draft.categoryId) draft.categoryId = "";
    catSel = '<label class="ai-field"><span>分类 <em>仅同项目</em></span><select data-ai-demand-update-field="categoryId">' +
      ch.html + '<option value="__none__"' +
      (isUpdateCleared(draft, "update_demand", "categoryId") ? " selected" : "") +
      '>未指定分类</option></select></label>';
  } else if(draft.categoryQuery){
    catSel = '<div class="ai-target"><div class="ai-target-meta">没有匹配到分类：只能选同项目分类，换个名称再说一次。</div></div>';
  }
  var revSel = "";
  if(draft.reviewerOptions.length){
    var rh = optionsHTML(draft.reviewerOptions, draft.reviewerUserId, "不修改");
    if(!rh.found && draft.reviewerUserId) draft.reviewerUserId = "";
    revSel = '<label class="ai-field"><span>评审人</span><select data-ai-demand-update-field="reviewerUserId">' +
      rh.html + '<option value="__clear__"' +
      (isUpdateCleared(draft, "update_demand", "reviewerUserId") ? " selected" : "") +
      '>清除评审人</option></select></label>';
  } else if(draft.reviewerQuery){
    revSel = '<div class="ai-target"><div class="ai-target-meta">没有匹配到评审人：只能选空间成员，换个名称再说一次。</div></div>';
  }
  return html +
    '<label class="ai-field"><span>业务提出日期</span><input type="date" data-ai-demand-update-field="proposedDate" value="' + esc(draft.proposedDate) + '" /></label>' +
    catSel + revSel +
    '<div class="ai-field-row"><label class="ai-field"><span>WSJF 业务价值 <em>0–10</em></span><input type="number" min="0" max="10" step="1" data-ai-demand-update-field="wsjfBusiness" value="' + esc(draft.wsjfBusiness == null ? "" : draft.wsjfBusiness) + '" /></label>' +
      '<label class="ai-field"><span>WSJF 时间紧迫 <em>0–10</em></span><input type="number" min="0" max="10" step="1" data-ai-demand-update-field="wsjfUrgency" value="' + esc(draft.wsjfUrgency == null ? "" : draft.wsjfUrgency) + '" /></label></div>' +
    '<div class="ai-field-row"><label class="ai-field"><span>WSJF 风险降低 <em>0–10</em></span><input type="number" min="0" max="10" step="1" data-ai-demand-update-field="wsjfRisk" value="' + esc(draft.wsjfRisk == null ? "" : draft.wsjfRisk) + '" /></label>' +
      '<label class="ai-field"><span>WSJF 工作量 <em>1–10</em></span><input type="number" min="1" max="10" step="1" data-ai-demand-update-field="wsjfEffort" value="' + esc(draft.wsjfEffort == null ? "" : draft.wsjfEffort) + '" /></label></div>';
}

function relationTargetBody(){
  if(!draft.taskId){
    if(!taskCandidates(draft).length) return '<div class="ai-target"><div class="ai-target-meta">没有找到匹配的工作项，请补充标题关键词。</div></div>';
    return '<label class="ai-field"><span>目标工作项</span><select data-ai-relation-task>' +
      optionsHTML(taskCandidates(draft), "", "请选择工作项").html + '</select></label>';
  }
  return '<div class="ai-target"><div class="ai-target-title">' + esc(draft.taskTitle || "工作项") + '</div>' +
    (draft.projectName ? '<div class="ai-target-meta">' + esc(draft.projectName) + '</div>' : "") + '</div>';
}

function addSubtaskBody(){ return relationTargetBody() +
  '<label class="ai-field"><span>子任务标题</span><input maxlength="60" data-ai-title value="' + esc(draft.title) + '" placeholder="要新增的子任务" /></label>'; }

function addDependencyBody(){
  var html = relationTargetBody();
  if(!draft.dependsOnTaskId){
    if(!predecessorCandidates(draft).length) return html + '<div class="ai-target"><div class="ai-target-meta">没有找到匹配的前驱工作项，请补充前驱标题关键词。</div></div>';
    html += '<label class="ai-field"><span>前驱工作项</span><select data-ai-depends-on>' +
      optionsHTML(predecessorCandidates(draft), "", "请选择前驱工作项").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">前驱工作项</div><div class="ai-target-title">' +
      esc(draft.dependsOnTaskTitle || draft.dependsOnTaskId) + '</div></div>';
  }
  html += '<div class="ai-field-row"><label class="ai-field"><span>依赖类型</span><select data-ai-dependency-type>' +
    optionsHTML(DEP_TYPES, draft.dependencyType, null).html + '</select></label>' +
    '<label class="ai-field"><span>间隔天数</span><input type="number" step="1" data-ai-lag-days value="' + esc(draft.lagDays) + '" /></label></div>';
  return html;
}

function commentTargetBody(){
  if(draft.commentTargetType === "demand"){
    if(!draft.demandId){
      if(!draft.demandCandidates.length) return '<div class="ai-target"><div class="ai-target-meta">没有找到匹配的需求，请补充标题关键词。</div></div>';
      return '<label class="ai-field"><span>目标需求</span><select data-ai-comment-demand>' + optionsHTML(draft.demandCandidates, "", "请选择需求").html + '</select></label>';
    }
    return '<div class="ai-target"><div class="ai-target-title">' + esc(draft.demandTitle || "需求") + '</div><div class="ai-target-meta">需求</div></div>';
  }
  if(!draft.taskId){
    if(!taskCandidates(draft).length) return '<div class="ai-target"><div class="ai-target-meta">没有找到匹配的工作项，请补充标题关键词。</div></div>';
    return '<label class="ai-field"><span>目标工作项</span><select data-ai-comment-task>' + optionsHTML(taskCandidates(draft), "", "请选择工作项").html + '</select></label>';
  }
  return '<div class="ai-target"><div class="ai-target-title">' + esc(draft.taskTitle || "工作项") + '</div><div class="ai-target-meta">工作项</div></div>';
}

function addCommentBody(){
  var chips = draft.mentionUserIds.map(function(id){ return chip("@ " + ownerLabel(draft.mentionOptions, id)); }).join("");
  return '<div class="ai-field-row"><label class="ai-field"><span>评论目标</span><select data-ai-comment-target-type>' +
      optionsHTML(COMMENT_TARGETS, draft.commentTargetType, null).html + '</select></label></div>' + commentTargetBody() +
    '<label class="ai-field"><span>评论内容</span><textarea maxlength="500" data-ai-comment-content placeholder="输入评论内容">' + esc(draft.content) + '</textarea></label>' +
    aiPeopleMultiFieldHTML("comment-mentions", '提醒成员 <em>选填，仅从空间成员选择</em>',
      draft.mentionOptions, draft.mentionUserIds, "不提醒", "点击选择成员") +
    '<div class="ai-chips" data-ai-mention-chips>' + chips + '</div>';
}

function logTimeBody(){
  return relationTargetBody() +
    '<div class="ai-field-row"><label class="ai-field"><span>实际工作日期</span><input type="date" data-ai-time-date max="' + todayText() + '" value="' + esc(draft.timeDate) + '" /></label>' +
      '<label class="ai-field"><span>工时（分钟）</span><input type="number" min="1" max="1440" step="1" data-ai-minutes value="' + esc(draft.minutes == null ? "" : draft.minutes) + '" placeholder="1–1440" /></label></div>' +
    '<label class="ai-field"><span>记录人</span><select data-ai-for-user>' + optionsHTML(draft.mentionOptions, draft.forUserId, draft.forUserName ? "请选择记录人：" + draft.forUserName : "不修改").html + '</select></label>' +
    '<label class="ai-field"><span>工时说明 <em>选填</em></span><input maxlength="200" data-ai-time-note value="' + esc(draft.timeNote) + '" /></label>' +
    (isFutureDate(draft.timeDate) ? '<div class="ai-draft-note">补记日期不能晚于今天，请选择今天或更早日期。</div>' : "");
}

function ownerLabel(options, id){
  for(var i = 0; i < options.length; i++) if(options[i].value === id) return options[i].label;
  return id || "";
}

/* 计划步骤里的提醒成员：确认后写回隐藏 select 并触发 change，沿用 onPlanEdit 的编辑记录与重绘 */
function openPlanPeopleMulti(btn){
  if(!planState || planRunning) return;
  var step = planStepByIndex(Number(btn.getAttribute("data-ai-plan-index")));
  if(!step || step.status === "ok") return;
  var sel = btn.parentNode.querySelector('select[data-ai-plan-edit="mentionUserIds"]');
  if(!sel) return;
  var ids = Array.prototype.slice.call(sel.selectedOptions).map(function(o){ return o.value; }).filter(Boolean);
  btn.setAttribute("aria-expanded", "true");
  openPeoplePicker({
    anchor: btn, multi: true, title: "提醒成员",
    options: aiPeopleOptions(step.draft.mentionOptions), selectedIds: ids,
    emptyText: "暂无可选成员",
    onConfirm: function(next){
      Array.prototype.forEach.call(sel.options, function(o){ o.selected = next.indexOf(o.value) >= 0; });
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
}

/* AI 下发的候选只有 id + 姓名，公司 / 部门 / 岗位从空间成员缓存补齐后再交给统一人员浮层；
   缓存缺失（如个人空间）时退回纯姓名行，不编造组织信息。 */
function aiPeopleOptions(options){
  var byId = Object.create(null);
  (rt.wsMembersCache || []).forEach(function(m){ if(m && m.userId) byId[m.userId] = m; });
  var out = [], seen = Object.create(null);
  (options || []).forEach(function(o){
    var id = o && (o.value || o.id);
    if(!id || seen[id]) return;
    seen[id] = 1;
    var member = byId[id];
    out.push(member ? memberToOption(member) : { id: id, name: o.label || id, plain: true });
  });
  return out;
}
function aiPickedPeople(options, ids){
  var wanted = Object.create(null);
  (ids || []).forEach(function(id){ if(id) wanted[id] = true; });
  return aiPeopleOptions(options).filter(function(o){ return wanted[o.id]; });
}
/* 已选摘要：首位成员 + 「等 N 人」，副标题仍按公司 · 部门 · 岗位展示 */
function aiPeopleButtonHTML(attrs, options, ids, emptyLabel, emptySub){
  var picked = aiPickedPeople(options, ids);
  var head = null;
  if(picked.length){
    var first = picked[0];
    head = {
      id: first.id, company: first.company, dept: first.dept, role: first.role,
      name: first.name + (picked.length > 1 ? " 等 " + picked.length + " 人" : "")
    };
    if(first.plain) head.subText = "空间成员";
  }
  return '<button type="button" class="people-field ai-people-multi' + (head ? "" : " is-empty") + '" ' + attrs +
    ' aria-haspopup="dialog" aria-expanded="false">' +
    peopleFieldHTML(head, emptyLabel || "未选择", emptySub || "点击选择成员") + '</button>';
}
function aiPeopleMultiFieldHTML(attr, labelHTML, options, ids, emptyLabel, emptySub){
  return '<div class="ai-field"><span>' + labelHTML + '</span>' +
    aiPeopleButtonHTML('data-ai-people-multi="' + esc(attr) + '"', options, ids, emptyLabel, emptySub) +
    '</div>';
}
function openAiPeopleMulti(btn){
  if(!draft) return;
  var attr = btn.getAttribute("data-ai-people-multi");
  var conf = {
    "remind-recipients": {
      options: draft.reminderRecipientOptions, ids: draft.reminderRecipientIds || [], title: "提醒谁",
      emptyText: "暂无可提醒成员",
      apply: function(ids){
        draft.reminderRecipientIds = ids;
        draft.reminderRecipientNames = [];
        missing = (missing || []).filter(function(m){
          return m.field !== "reminderRecipientIds" && m.field !== "reminderRecipientNames";
        });
      }
    },
    "doc-members": {
      options: draft.docMemberOptions, ids: draft.docMemberIds || [], title: "指定成员",
      emptyText: "暂无可选成员",
      apply: function(ids){
        draft.docMemberIds = ids;
        missing = (missing || []).filter(function(m){ return m.field !== "memberIds"; });
      }
    },
    "comment-mentions": {
      options: draft.mentionOptions, ids: draft.mentionUserIds || [], title: "提醒成员",
      emptyText: "暂无可选成员",
      apply: function(ids){
        draft.mentionUserIds = ids;
        draft.mentionNames = [];
        missing = (missing || []).filter(function(m){ return m.field !== "mentionUserIds"; });
      }
    }
  }[attr];
  if(!conf) return;
  readDraftInputs();
  btn.setAttribute("aria-expanded", "true");
  openPeoplePicker({
    anchor: btn, multi: true, title: conf.title,
    options: aiPeopleOptions(conf.options), selectedIds: conf.ids,
    emptyText: conf.emptyText,
    onConfirm: function(ids){ conf.apply(ids); renderDraft(); }
  });
}

function columnLabel(id){
  for(var i = 0; i < draft.columns.length; i++){
    if(draft.columns[i].value === id) return draft.columns[i].label;
  }
  return id;
}

function confirmLabel(){
  if(draft.action === "create_demand") return "确认提交";
  if(draft.action === "demand_action") return draft.demandAction ? "确认" + (ACTION_NAME[draft.demandAction] || "") : "确认执行";
  if(draft.action === "move_task") return "确认移动";
  if(draft.action === "update_task") return "确认更新";
  if(draft.action === "update_demand") return "确认更新";
  if(draft.action === "update_doc") return "确认更新";
  if(draft.action === "update_case") return "确认更新";
  if(draft.action === "create_test_case") return "确认新建用例";
  if(draft.action === "update_version") return "确认更新";
  if(draft.action === "add_subtask") return "确认新增子任务";
  if(draft.action === "add_dependency") return "确认新增依赖";
  if(draft.action === "add_comment") return "确认发表评论";
  if(draft.action === "log_time") return "确认记录工时";
  if(draft.action === "create_version") return "确认创建版本";
  if(draft.action === "create_test_plan") return "确认新建计划";
  if(draft.action === "set_test_plan_status") return "确认流转";
  if(draft.action === "add_test_plan_cases") return "确认带入用例";
  if(draft.action === "assign_test_plan_cases") return "确认分派";
  if(draft.action === "remove_test_plan_cases") return "确认移出";
  if(draft.action === "copy_test_plan") return "确认复制";
  if(draft.action === "update_version_scope") return draft.versionAction === "remove" ? "确认移出版本" : "确认加入版本";
  if(draft.action === "backfill_version_demands") return "确认补齐需求";
  if(draft.action === "attach_version_demands") return "确认关联需求";
  if(draft.action === "attach_demand_tasks") return "确认补进范围";
  if(draft.action === "attach_version_cases") return "确认带入用例";
  if(draft.action === "save_release_plan") return draft.releasePlanStatus === "canceled" ? "确认取消计划" : "确认保存计划";
  if(draft.action === "run_test_case") return "确认记录结果";
  if(draft.action === "file_case_defect") return "确认转缺陷";
  if(draft.action === "batch_run_test_plan") return "确认批量执行";
  if(draft.action === "review_test_cases") return draft.reviewDecision === "reject" ? "确认驳回" : "确认通过";
  if(draft.action === "save_milestone") return draft.milestoneId ? "确认更新" : "确认新建里程碑";
  if(draft.action === "save_category") return draft.categoryTargetId ? "确认更新" : "确认新建分类";
  if(draft.action === "grant_project_access") return "确认授权";
  if(draft.action === "create_doc") return "确认新建文档";
  if(draft.action === "save_risk") return draft.riskId ? "确认更新风险" : "确认登记风险";
  if(draft.action === "set_reminder") return "确认设置提醒";
  if(draft.action === "watch_object") return draft.watchAction === "unfollow" ? "确认取消关注" : "确认关注";
  if(draft.action === "publication_judge") return draft.publicationAction === "revoke" ? "确认撤销标记" : "确认标记";
  if(draft.action === "version_action"){
    if(draft.lifecycleAction === "start") return "确认开始";
    if(draft.lifecycleAction === "close") return "确认关闭";
    if(draft.lifecycleAction === "cancel") return "确认取消";
    return "确认执行";
  }
  if(draft.action === "set_branch_status") return "确认流转";
  return "确认创建";
}

function renderDraft(){
  if(!draft || !requestId){ clearDraft(); return; }
  var body = draft.action === "create_demand" ? createDemandBody()
    : draft.action === "demand_action" ? demandActionBody()
    : draft.action === "move_task" ? moveTaskBody()
    : draft.action === "update_task" ? updateTaskBody()
    : draft.action === "update_demand" ? updateDemandBody()
    : draft.action === "update_doc" ? docBody()
    : draft.action === "update_case" ? caseBody()
    : draft.action === "create_test_case" ? createCaseBody()
    : draft.action === "update_version" ? updateVersionBody()
    : draft.action === "add_subtask" ? addSubtaskBody()
    : draft.action === "add_dependency" ? addDependencyBody()
    : draft.action === "add_comment" ? addCommentBody()
    : draft.action === "log_time" ? logTimeBody()
    : draft.action === "create_version" ? versionBody()
    : (draft.action === "create_test_plan" || draft.action === "set_test_plan_status"
      || draft.action === "add_test_plan_cases" || draft.action === "assign_test_plan_cases"
      || draft.action === "remove_test_plan_cases" || draft.action === "copy_test_plan") ? testPlanBody()
    : draft.action === "update_version_scope" ? versionScopeBody()
    : draft.action === "backfill_version_demands" ? backfillBody()
    : draft.action === "attach_version_demands" ? attachDemandBody()
    : draft.action === "attach_demand_tasks" ? attachTaskBody()
    : draft.action === "attach_version_cases" ? attachCaseBody()
    : draft.action === "save_release_plan" ? releasePlanBody()
    : draft.action === "run_test_case" ? runCaseBody()
    : draft.action === "file_case_defect" ? fileDefectBody()
    : draft.action === "batch_run_test_plan" ? batchRunBody()
    : draft.action === "batch_update_tasks" ? batchUpdateBody()
    : draft.action === "review_test_cases" ? reviewCasesBody()
    : draft.action === "save_milestone" ? milestoneBody()
    : draft.action === "save_category" ? categoryBody()
    : draft.action === "grant_project_access" ? grantAccessBody()
    : draft.action === "create_doc" ? createDocBody()
    : draft.action === "save_risk" ? riskBody()
    : draft.action === "set_reminder" ? reminderBody()
    : draft.action === "watch_object" ? watchBody()
    : draft.action === "publication_judge" ? publicationBody()
    : draft.action === "version_action" ? versionActionBody()
    : draft.action === "set_branch_status" ? branchStatusBody()
    : createTaskBody();
  var slot = els.draftSlot;
  slot.hidden = false;
  var title = draft.action === "create_demand" && draft.bindTask
    ? "待确认的需求 · 绑定工作项" : CARD_TITLE[draft.action];
  slot.innerHTML =
    '<div class="ai-draft-card" data-ai-action-kind="' + esc(draft.action) + '">' +
      '<div class="ai-draft-head">' + icon("checklist", 14) + '<span>' + esc(title) + '</span>' +
        '<button class="ai-icon-btn" type="button" data-ai-discard aria-label="放弃草稿">' + icon("close", 14) + '</button>' +
      '</div>' +
      body +
      '<div class="ai-draft-note" data-ai-hint></div>' +
      '<div class="ai-preview" data-ai-preview-slot hidden></div>' +
      '<div class="ai-draft-foot">' +
        '<button class="btn sm" type="button" data-ai-preview>预览变更</button>' +
        '<button class="btn sm" type="button" data-ai-discard>放弃</button>' +
        '<button class="btn sm primary" type="button" data-ai-confirm>' + esc(confirmLabel()) + '</button>' +
      '</div>' +
    '</div>';
  syncDraftState();
}

function field(sel){ return els.draftSlot.querySelector(sel); }

function noteDraftUpdateInput(e){
  if(!draft) return;
  var el = e.target.closest("[data-ai-demand-update-field], [data-ai-update-owner], [data-ai-update-priority], " +
    "[data-ai-update-start], [data-ai-update-due], [data-ai-update-desc], [data-ai-update-title], " +
    "[data-ai-update-type], [data-ai-update-sev], [data-ai-update-category], [data-ai-doc-title], " +
    "[data-ai-doc-category], [data-ai-doc-parent], [data-ai-case-title], [data-ai-case-pre], " +
    "[data-ai-case-data], [data-ai-case-priority], [data-ai-case-type], [data-ai-case-stage], " +
    "[data-ai-case-module], [data-ai-version-name], [data-ai-version-desc], [data-ai-version-start], " +
    "[data-ai-version-target]");
  if(!el) return;
  var name = el.getAttribute("data-ai-demand-update-field");
  if(!name){
    var attrs = { "data-ai-update-owner": "ownerUserId", "data-ai-update-priority": "priority",
      "data-ai-update-start": "startDate", "data-ai-update-due": "dueDate", "data-ai-update-desc": "description",
      "data-ai-update-title": "title", "data-ai-update-type": "itemType", "data-ai-update-sev": "severity",
      "data-ai-update-category": "taskCategoryId", "data-ai-doc-title": "title",
      "data-ai-doc-category": "docCategoryId", "data-ai-doc-parent": "docParentId",
      "data-ai-case-title": "title", "data-ai-case-pre": "precondition", "data-ai-case-data": "testData",
      "data-ai-case-priority": "priority", "data-ai-case-type": "caseType", "data-ai-case-stage": "stage",
      "data-ai-case-module": "caseModuleId", "data-ai-version-name": "title",
      "data-ai-version-desc": "description", "data-ai-version-start": "startDate",
      "data-ai-version-target": "targetDate" };
    for(var attr in attrs){
      if(el.hasAttribute(attr)){ name = attrs[attr]; break; }
    }
  }
  if(name) draft.touchedUpdate[name] = true;
}

function readDraftInputs(){
  if(!draft) return;
  var t = field("[data-ai-title]"), r = field("[data-ai-req]"), s = field("[data-ai-sev]"),
      k = field("[data-ai-kind]"), n = field("[data-ai-note]"), v = field("[data-ai-version]"),
      uo = field("[data-ai-update-owner]"), up = field("[data-ai-update-priority]"),
      co = field("[data-ai-owner]"),
      us = field("[data-ai-update-start]"), ud = field("[data-ai-update-due]"),
      udm = field("[data-ai-update-demand]"),
      ux = field("[data-ai-update-desc]");
  Array.prototype.slice.call(els.draftSlot.querySelectorAll("[data-ai-demand-update-field]")).forEach(function(el){
    var name = el.getAttribute("data-ai-demand-update-field");
    var touched = !!draft.touchedUpdate[name];
    if(name === "categoryId" && el.value === "__none__"){
      draft.categoryId = ""; markUpdateCleared(draft, "categoryId", true); return;
    }
    if(name === "reviewerUserId" && el.value === "__clear__"){
      draft.reviewerUserId = ""; markUpdateCleared(draft, "reviewerUserId", true); return;
    }
    if(!touched && el.value === "") return;
    draft[name] = name.indexOf("wsjf") === 0 ? (el.value === "" ? null : Number(el.value)) : el.value;
    if((CLEARABLE_UPDATE_FIELDS.update_demand || []).indexOf(name) >= 0){
      markUpdateCleared(draft, name, !el.value);
    }
  });
  /* update_doc：标题留空即不修改；分类 / 父文档的「不修改」与「移出」用哨兵值区分 */
  var docTitleEl = field("[data-ai-doc-title]");
  if(docTitleEl && (draft.touchedUpdate.title || docTitleEl.value)) draft.title = docTitleEl.value;
  var docCatEl = field("[data-ai-doc-category]");
  if(docCatEl){
    if(docCatEl.value === "__none__"){ draft.docCategoryId = ""; markUpdateCleared(draft, "docCategoryId", true); }
    else { draft.docCategoryId = docCatEl.value; markUpdateCleared(draft, "docCategoryId", false); }
  }
  var docParentEl = field("[data-ai-doc-parent]");
  if(docParentEl){
    if(docParentEl.value === "__root__"){ draft.docParentId = ""; markUpdateCleared(draft, "docParentId", true); }
    else { draft.docParentId = docParentEl.value; markUpdateCleared(draft, "docParentId", false); }
  }
  /* update_case：文本编辑后留空才清空，未触碰的空值不写入 */
  var caseTitleEl = field("[data-ai-case-title]");
  if(caseTitleEl && (draft.touchedUpdate.title || caseTitleEl.value)) draft.title = caseTitleEl.value;
  var casePreEl = field("[data-ai-case-pre]");
  if(casePreEl && (draft.touchedUpdate.precondition || casePreEl.value)){
    draft.precondition = casePreEl.value;
    markUpdateCleared(draft, "precondition", !casePreEl.value);
  }
  var caseDataEl = field("[data-ai-case-data]");
  if(caseDataEl && (draft.touchedUpdate.testData || caseDataEl.value)){
    draft.testData = caseDataEl.value;
    markUpdateCleared(draft, "testData", !caseDataEl.value);
  }
  var casePrioEl = field("[data-ai-case-priority]"); if(casePrioEl) draft.priority = casePrioEl.value;
  var caseTypeEl = field("[data-ai-case-type]"); if(caseTypeEl) draft.caseType = caseTypeEl.value;
  var caseStageEl = field("[data-ai-case-stage]"); if(caseStageEl) draft.stage = caseStageEl.value;
  var caseModuleEl = field("[data-ai-case-module]"); if(caseModuleEl) draft.caseModuleId = caseModuleEl.value;
  /* update_version */
  var vNameEl = field("[data-ai-version-name]");
  if(vNameEl && (draft.touchedUpdate.title || vNameEl.value)) draft.title = vNameEl.value;
  var vDescEl = field("[data-ai-version-desc]");
  if(vDescEl && (draft.touchedUpdate.description || vDescEl.value)){
    draft.description = vDescEl.value;
    if(draft.action === "update_version") markUpdateCleared(draft, "description", !vDescEl.value);
  }
  var vStartEl = field("[data-ai-version-start]");
  if(vStartEl && (draft.touchedUpdate.startDate || vStartEl.value)){
    draft.startDate = vStartEl.value;
    if(draft.action === "update_version") markUpdateCleared(draft, "startDate", !vStartEl.value);
  }
  /* update_task：标题 / 类型 / 严重度 / 分类 */
  var updateTitleEl = field("[data-ai-update-title]");
  if(updateTitleEl && (draft.touchedUpdate.title || updateTitleEl.value)) draft.title = updateTitleEl.value;
  var updateTypeEl = field("[data-ai-update-type]");
  if(updateTypeEl){
    draft.itemType = updateTypeEl.value;
    if(draft.itemType !== "bug"){ draft.severity = ""; markUpdateCleared(draft, "severity", false); }
  }
  var updateSevEl = field("[data-ai-update-sev]"); if(updateSevEl) draft.severity = updateSevEl.value;
  var updateCatEl = field("[data-ai-update-category]");
  if(updateCatEl){
    if(updateCatEl.value === "__none__"){ draft.taskCategoryId = ""; markUpdateCleared(draft, "categoryId", true); }
    else { draft.taskCategoryId = updateCatEl.value; markUpdateCleared(draft, "categoryId", false); }
  }
  var relationTask = field("[data-ai-relation-task]"), commentTask = field("[data-ai-comment-task]");
  if(relationTask){ draft.taskId = relationTask.value; draft.taskTitle = ownerLabel(taskCandidates(draft), relationTask.value); }
  if(commentTask){ draft.taskId = commentTask.value; draft.taskTitle = ownerLabel(taskCandidates(draft), commentTask.value); }
  var dep = field("[data-ai-depends-on]");
  if(dep){ draft.dependsOnTaskId = dep.value; draft.dependsOnTaskTitle = ownerLabel(predecessorCandidates(draft), dep.value); }
  var dt = field("[data-ai-dependency-type]"); if(dt) draft.dependencyType = dt.value;
  var lag = field("[data-ai-lag-days]"); if(lag) draft.lagDays = lag.value === "" ? 0 : Number(lag.value);
  var ct = field("[data-ai-comment-target-type]"); if(ct) draft.commentTargetType = ct.value;
  var content = field("[data-ai-comment-content]"); if(content) draft.content = content.value;
  var date = field("[data-ai-time-date]"); if(date) draft.timeDate = date.value;
  var versionTarget = field("[data-ai-version-target]");
  if(versionTarget && (draft.touchedUpdate.targetDate || versionTarget.value !== "")){
    draft.targetDate = versionTarget.value;
    if(draft.action === "update_version") markUpdateCleared(draft, "targetDate", !versionTarget.value);
  }
  var mins = field("[data-ai-minutes]"); if(mins) draft.minutes = mins.value === "" ? null : Number(mins.value);
  var forUser = field("[data-ai-for-user]"); if(forUser){ draft.forUserId = forUser.value; draft.forUserName = forUser.value ? ownerLabel(draft.mentionOptions, forUser.value) : ""; }
  var timeNote = field("[data-ai-time-note]"); if(timeNote) draft.timeNote = timeNote.value;
  var tpReq = field("[data-ai-tp-req]"); if(tpReq) draft.reqId = tpReq.value;
  var tpPlan = field("[data-ai-tp-plan]");
  if(tpPlan){
    draft.planId = tpPlan.value;
    draft.planTitle = tpPlan.value ? ownerLabel(draft.planCandidates, tpPlan.value) : "";
  }
  var tpStatus = field("[data-ai-tp-status]"); if(tpStatus) draft.planStatus = tpStatus.value;
  var tpStart = field("[data-ai-tp-start]"); if(tpStart) draft.plannedStart = tpStart.value;
  var tpEnd = field("[data-ai-tp-end]"); if(tpEnd) draft.plannedEnd = tpEnd.value;
  /* 版本范围 */
  var vsAction = field("[data-ai-version-action]"); if(vsAction) draft.versionAction = vsAction.value;
  var vsReason = field("[data-ai-version-reason]"); if(vsReason) draft.versionChangeReason = vsReason.value;
  var vsTasks = field("[data-ai-vs-task]");
  if(vsTasks){
    Array.prototype.slice.call(vsTasks.selectedOptions).forEach(function(o){
      if(draft.versionTaskIds.indexOf(o.value) < 0){
        draft.versionTaskIds.push(o.value);
        draft.versionTaskTitles.push(o.textContent || o.value);
      }
    });
    vsTasks.selectedIndex = -1;
  }
  var backfill = els.draftSlot.querySelectorAll("[data-ai-backfill]");
  if(backfill.length){
    var keepIds = [], keepTitles = [];
    Array.prototype.slice.call(backfill).forEach(function(el){
      if(!el.checked) return;
      var i = draft.backfillTaskIds.indexOf(el.value);
      keepIds.push(el.value);
      var label = el.parentNode ? String(el.parentNode.textContent || "").trim() : "";
      keepTitles.push(i >= 0 ? draft.backfillTaskTitles[i] : (label || el.value));
    });
    draft.backfillTaskIds = keepIds;
    draft.backfillTaskTitles = keepTitles;
  }
  /* 版本聚合带入：勾选即提交，取消勾选同步从列表移除 */
  collectAttach("data-ai-attach-demand", "attachDemandIds", "attachDemandTitles",
    "attachDemandStatuses", "attachDemandActions");
  collectAttach("data-ai-attach-task", "attachTaskIds", "attachTaskTitles");
  collectAttach("data-ai-attach-plan", "attachPlanIds", "attachPlanTitles", "attachPlanCaseCounts", null,
    "attachPlanCaseTitles");
  /* 发布计划 */
  var rpName = field("[data-ai-rp-name]"); if(rpName) draft.releasePlanName = rpName.value;
  /* 「已完成」在卡片里显示为占位，不能被下拉的空值覆盖掉 */
  var rpStatus = field("[data-ai-rp-status]");
  if(rpStatus && rpStatus.value) draft.releasePlanStatus = rpStatus.value;
  var rpEnv = field("[data-ai-rp-env]"); if(rpEnv) draft.releasePlanEnvironment = rpEnv.value;
  var rpCov = field("[data-ai-rp-coverage]"); if(rpCov) draft.releasePlanCoverage = rpCov.value;
  var rpAt = field("[data-ai-rp-at]"); if(rpAt) draft.releasePlanPlannedAt = rpAt.value;
  var rpNotes = field("[data-ai-rp-notes]"); if(rpNotes) draft.releasePlanNotes = rpNotes.value;
  var rpRisks = field("[data-ai-rp-risks]"); if(rpRisks) draft.releasePlanRisks = rpRisks.value;
  var rpReason = field("[data-ai-rp-reason]"); if(rpReason) draft.releasePlanReason = rpReason.value;
  var rpTasks = els.draftSlot.querySelectorAll("[data-ai-rp-task]");
  if(rpTasks.length){
    var rpIds = [], rpTitles = [];
    Array.prototype.slice.call(rpTasks).forEach(function(el){
      if(!el.checked) return;
      var i = draft.releasePlanTaskIds.indexOf(el.value);
      rpIds.push(el.value);
      rpTitles.push(i >= 0 ? draft.releasePlanTaskTitles[i] : el.value);
    });
    draft.releasePlanTaskIds = rpIds;
    draft.releasePlanTaskTitles = rpTitles;
  }
  /* 测试执行 / 评审 */
  var runStatusEl = field("[data-ai-run-status]"); if(runStatusEl) draft.runStatus = runStatusEl.value;
  var runEnvEl = field("[data-ai-run-env]"); if(runEnvEl) draft.runEnvironment = runEnvEl.value;
  var runNoteEl = field("[data-ai-run-note]"); if(runNoteEl) draft.runNote = runNoteEl.value;
  var stepSels = els.draftSlot.querySelectorAll("[data-ai-step-status]");
  if(stepSels.length){
    var stepResults = [];
    Array.prototype.slice.call(stepSels).forEach(function(el){
      if(!el.value) return;
      stepResults.push({ idx: parseInt(el.getAttribute("data-ai-step-idx"), 10), status: el.value });
    });
    stepResults.sort(function(a, b){ return a.idx - b.idx; });
    draft.runStepResults = stepResults;
    /* 勾了步骤就以步骤为准，避免总结果与逐步结果两套口径 */
    var derived = derivedRunStatusFromSteps();
    if(derived) draft.runStatus = derived;
  }
  var defectSev = field("[data-ai-defect-sev]"); if(defectSev) draft.defectSeverity = defectSev.value;
  var defectDesc = field("[data-ai-defect-desc]"); if(defectDesc) draft.defectDescription = defectDesc.value;
  var reviewDecisionEl = field("[data-ai-review-decision]"); if(reviewDecisionEl) draft.reviewDecision = reviewDecisionEl.value;
  var reviewNoteEl = field("[data-ai-review-note]"); if(reviewNoteEl) draft.reviewNote = reviewNoteEl.value;
  var reviewCases = els.draftSlot.querySelectorAll("[data-ai-review-case]");
  if(reviewCases.length){
    var rcIds = [], rcTitles = [];
    Array.prototype.slice.call(reviewCases).forEach(function(el){
      if(!el.checked) return;
      var i = draft.reviewCaseIds.indexOf(el.value);
      rcIds.push(el.value);
      rcTitles.push(i >= 0 ? draft.reviewCaseTitles[i] : el.value);
    });
    draft.reviewCaseIds = rcIds;
    draft.reviewCaseTitles = rcTitles;
  }
  var reviewPick = field("[data-ai-review-pick]");
  if(reviewPick){
    Array.prototype.slice.call(reviewPick.selectedOptions).forEach(function(o){
      if(draft.reviewCaseIds.indexOf(o.value) < 0){
        draft.reviewCaseIds.push(o.value);
        draft.reviewCaseTitles.push(o.textContent || o.value);
      }
    });
    reviewPick.selectedIndex = -1;
  }
  /* 项目治理 */
  var msName = field("[data-ai-ms-name]"); if(msName) draft.milestoneName = msName.value;
  var msKind = field("[data-ai-ms-kind]"); if(msKind) draft.milestoneKind = msKind.value;
  var msDate = field("[data-ai-ms-date]"); if(msDate) draft.milestoneTargetDate = msDate.value;
  var catName = field("[data-ai-cat-name]"); if(catName) draft.categoryNameValue = catName.value;
  var catParent = field("[data-ai-cat-parent]"); if(catParent) draft.categoryParentId = catParent.value;
  var catTarget = field("[data-ai-cat-target]");
  if(catTarget && catTarget.value){
    draft.categoryAction = "update";
    draft.categoryTargetId = catTarget.value;
    draft.categoryTargetName = catTarget.options[catTarget.selectedIndex]
      ? catTarget.options[catTarget.selectedIndex].textContent : draft.categoryTargetId;
    if(!(draft.categoryNameValue || "").trim()) draft.categoryNameValue = draft.categoryTargetName;
  }
  var grantAccessEl = field("[data-ai-grant-access]"); if(grantAccessEl) draft.grantAccess = grantAccessEl.value;
  var docTypeEl = field("[data-ai-doc-type]"); if(docTypeEl) draft.docType = docTypeEl.value;
  var visibilityEl = field("[data-ai-visibility]"); if(visibilityEl) draft.docVisibility = visibilityEl.value;
  /* 风险登记 */
  var riskTitleEl = field("[data-ai-risk-title]"); if(riskTitleEl) draft.riskTitle = riskTitleEl.value;
  var riskDescEl = field("[data-ai-risk-desc]"); if(riskDescEl) draft.riskDescription = riskDescEl.value;
  var riskProbEl = field("[data-ai-risk-prob]"); if(riskProbEl) draft.riskProbability = riskProbEl.value;
  var riskImpactEl = field("[data-ai-risk-impact]"); if(riskImpactEl) draft.riskImpact = riskImpactEl.value;
  var riskRespEl = field("[data-ai-risk-response]"); if(riskRespEl) draft.riskResponse = riskRespEl.value;
  var riskReviewEl = field("[data-ai-risk-review]"); if(riskReviewEl) draft.riskReviewDate = riskReviewEl.value;
  var riskStatusEl = field("[data-ai-risk-status]"); if(riskStatusEl) draft.riskStatus = riskStatusEl.value;
  var riskCloseEl = field("[data-ai-risk-close-note]"); if(riskCloseEl) draft.riskCloseNote = riskCloseEl.value;
  /* 定时提醒 */
  var remTypeEl = field("[data-ai-remind-type]"); if(remTypeEl) draft.reminderObjectType = remTypeEl.value;
  var remQueryEl = field("[data-ai-remind-query]"); if(remQueryEl) draft.reminderObjectQuery = remQueryEl.value;
  var remFireEl = field("[data-ai-remind-fire]");
  if(remFireEl) draft.reminderFireAt = remFireEl.value ? remFireEl.value.replace("T", " ") : "";
  var remNoteEl = field("[data-ai-remind-note]"); if(remNoteEl) draft.reminderNote = remNoteEl.value;
  /* 关注/取关 */
  var watchTypeEl = field("[data-ai-watch-type]"); if(watchTypeEl) draft.reminderObjectType = watchTypeEl.value;
  var watchQueryEl = field("[data-ai-watch-query]"); if(watchQueryEl) draft.reminderObjectQuery = watchQueryEl.value;
  var watchActEl = field("[data-ai-watch-action]"); if(watchActEl) draft.watchAction = watchActEl.value;
  /* 版本状态流转 */
  var vcandEl = field("[data-ai-version-candidate]");
  if(vcandEl){
    draft.versionId = vcandEl.value;
    draft.versionTitle = vcandEl.value ? ownerLabel(draft.versionCandidates, vcandEl.value) : "";
  }
  var lifActEl = field("[data-ai-lifecycle-action]"); if(lifActEl) draft.lifecycleAction = lifActEl.value;
  var lifReasonEl = field("[data-ai-version-lifecycle-reason]"); if(lifReasonEl) draft.versionLifecycleReason = lifReasonEl.value;
  /* 分支状态流转 */
  var brCandEl = field("[data-ai-branch-candidate]");
  if(brCandEl){
    draft.branchId = brCandEl.value;
    draft.branchTitle = brCandEl.value ? ownerLabel(draft.branchCandidates, brCandEl.value) : "";
  }
  var brStatusEl = field("[data-ai-branch-status]"); if(brStatusEl) draft.branchStatus = brStatusEl.value;
  var brNoteEl = field("[data-ai-branch-note]"); if(brNoteEl) draft.branchNote = brNoteEl.value;
  /* 人工发布标记 */
  var pubActEl = field("[data-ai-pub-action]"); if(pubActEl) draft.publicationAction = pubActEl.value;
  var pubCompEl = field("[data-ai-pub-completion]"); if(pubCompEl) draft.publicationScopeCompletion = pubCompEl.value;
  var pubPubEl = field("[data-ai-pub-pubstate]"); if(pubPubEl) draft.publicationScopePubState = pubPubEl.value;
  var pubDateEl = field("[data-ai-pub-date]"); if(pubDateEl) draft.publicationEffectiveOn = pubDateEl.value;
  var pubNoteEl = field("[data-ai-pub-note]"); if(pubNoteEl) draft.publicationNote = pubNoteEl.value;
  if(t) draft.title = t.value;
  if(r) draft.reqId = r.value;
  if(s) draft.severity = s.value;
  if(k) draft.itemKind = k.value;
  if(v) draft.versionId = v.value;
  if(co){
    draft.ownerUserId = co.value;
    draft.ownerName = co.value ? ownerLabel(draft.ownerOptions, co.value) : "";
    draft.originalUpdate.ownerUserId = draft.ownerUserId;
  }
  if(uo){ draft.ownerUserId = uo.value.trim(); if(draft.touchedUpdate.ownerUserId) markUpdateCleared(draft, "ownerUserId", !draft.ownerUserId); }
  if(up){ draft.priority = up.value; if(draft.touchedUpdate.priority) markUpdateCleared(draft, "priority", !draft.priority); }
  if(us){ draft.startDate = us.value; if(draft.touchedUpdate.startDate) markUpdateCleared(draft, "startDate", !draft.startDate); }
  if(ud){ draft.dueDate = ud.value; if(draft.touchedUpdate.dueDate) markUpdateCleared(draft, "dueDate", !draft.dueDate); }
  if(udm){ draft.linkDemandId = udm.value; draft.linkDemandTitle = udm.value ? ownerLabel(draft.demandCandidates, udm.value) : ""; }
  if(ux){ draft.description = ux.value; if(draft.touchedUpdate.description) markUpdateCleared(draft, "description", !draft.description); }
  if(n){
    if(draft.action === "move_task") draft.reason = n.value; else draft.note = n.value;
  }
}

/* 改选动作 / 目标列会改变卡片结构（原因必填、版本下拉、状态箭头），需要重绘 */
function onDraftChange(e){
  if(!draft) return;
  var a = e.target.closest("[data-ai-action]");
  if(a){ readDraftInputs(); draft.demandAction = a.value; renderDraft(); return; }
  var c = e.target.closest("[data-ai-column]");
  if(c){ readDraftInputs(); draft.targetColumn = c.value; renderDraft(); return; }
  var tpReq = e.target.closest("[data-ai-tp-req]");
  if(tpReq){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "reqId"; });
    draft.versionId = ""; draft.versionName = ""; draft.versions = [];
    if(draft.action === "create_test_plan"){
      if(draft.reqId) loadPlanVersions(draft.reqId);
    }else{
      draft.planId = ""; draft.planTitle = ""; draft.planCurrentStatus = ""; draft.planCurrentStatusName = "";
      draft.planCaseCount = null;
      if(draft.reqId) loadProjectPlans(draft.reqId);
    }
    renderDraft(); return;
  }
  var tpPlan = e.target.closest("[data-ai-tp-plan]");
  if(tpPlan){ pickTestPlan(tpPlan.value); return; }
  var tpStatus = e.target.closest("[data-ai-tp-status]");
  if(tpStatus){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "planStatus"; });
    renderDraft(); return;
  }
  var dm = e.target.closest("[data-ai-demand], [data-ai-demand-update]");
  if(dm){
    if(draft.action === "update_demand"){
      readDraftInputs(); draft.demandId = dm.value;
      draft.demandTitle = ownerLabel(draft.demandCandidates, dm.value);
      draft.demandStatus = "";
      draft.demandStatusName = "";
      missing = (missing || []).filter(function(m){ return m.field !== "demandId"; });
      renderDraft();
      if(dm.value) hydrateDemandUpdate(dm.value);
      return;
    }
    pickDemand(dm.value); return;
  }
  var docPick = e.target.closest("[data-ai-doc]");
  if(docPick){ pickDoc(docPick.value); return; }
  var docSel = e.target.closest("[data-ai-doc-category], [data-ai-doc-parent]");
  if(docSel){ readDraftInputs(); renderDraft(); return; }
  var casePick = e.target.closest("[data-ai-case]");
  if(casePick){ pickCase(casePick.value); return; }
  var verPick = e.target.closest("[data-ai-version-update]");
  if(verPick){ pickVersionUpdate(verPick.value); return; }
  /* 版本范围 / 需求补齐 / 发布计划 / 测试执行 / 项目治理 */
  var vsActionSel = e.target.closest("[data-ai-version-action]");
  if(vsActionSel){ readDraftInputs(); renderDraft(); return; }
  var vsTasksSel = e.target.closest("[data-ai-vs-task]");
  if(vsTasksSel){ readDraftInputs(); renderDraft(); return; }
  var rpPick = e.target.closest("[data-ai-rp-pick]");
  if(rpPick){
    readDraftInputs();
    draft.releasePlanId = rpPick.value;
    draft.releasePlanName = rpPick.value ? ownerLabel(draft.releasePlanCandidates, rpPick.value) : "";
    missing = (missing || []).filter(function(m){ return m.field !== "releasePlanId"; });
    renderDraft(); return;
  }
  var rpStatusSel = e.target.closest("[data-ai-rp-status]");
  if(rpStatusSel){ readDraftInputs(); renderDraft(); return; }
  var rpTaskChk = e.target.closest("[data-ai-rp-task]");
  if(rpTaskChk){ readDraftInputs(); syncDraftState(); return; }
  var runStatusSel = e.target.closest("[data-ai-run-status]");
  if(runStatusSel){ readDraftInputs(); syncDraftState(); return; }
  var runStepSel = e.target.closest("[data-ai-step-status]");
  if(runStepSel){ readDraftInputs(); renderDraft(); return; }
  var reviewDecisionSel = e.target.closest("[data-ai-review-decision]");
  if(reviewDecisionSel){ readDraftInputs(); renderDraft(); return; }
  var reviewPickSel = e.target.closest("[data-ai-review-pick]");
  if(reviewPickSel){ readDraftInputs(); renderDraft(); return; }
  var reviewCaseChk = e.target.closest("[data-ai-review-case]");
  if(reviewCaseChk){ readDraftInputs(); syncDraftState(); return; }
  var msPick = e.target.closest("[data-ai-ms-pick]");
  if(msPick){
    readDraftInputs();
    draft.milestoneId = msPick.value;
    if(msPick.value) draft.milestoneName = ownerLabel(draft.milestoneCandidates, msPick.value) || draft.milestoneName;
    missing = (missing || []).filter(function(m){ return m.field !== "milestoneId"; });
    renderDraft(); return;
  }
  var msKindSel = e.target.closest("[data-ai-ms-kind]");
  if(msKindSel){ readDraftInputs(); renderDraft(); return; }
  var msReqSel = e.target.closest("[data-ai-ms-req]");
  if(msReqSel){
    readDraftInputs();
    draft.reqId = msReqSel.value;
    draft.projectName = msReqSel.value ? ownerLabel(tpMissingOptions("reqId"), msReqSel.value) : "";
    if(draft.action === "save_category"){
      draft.categoryTargetId = ""; draft.categoryTargetName = "";
      draft.categoryParentId = ""; draft.categoryTargetOptions = [];
    }
    missing = (missing || []).filter(function(m){ return m.field !== "reqId"; });
    renderDraft(); return;
  }
  var cdReqSel = e.target.closest("[data-ai-cd-req]");
  if(cdReqSel){
    readDraftInputs();
    draft.reqId = cdReqSel.value;
    draft.projectName = cdReqSel.value ? ownerLabel(tpMissingOptions("reqId"), cdReqSel.value) : "";
    draft.docCategoryId = ""; draft.docCategoryOptions = [];
    missing = (missing || []).filter(function(m){ return m.field !== "reqId"; });
    renderDraft(); return;
  }
  var grantProjectSel = e.target.closest("[data-ai-grant-project]");
  if(grantProjectSel){
    readDraftInputs();
    draft.reqId = grantProjectSel.value;
    draft.projectName = grantProjectSel.value
      ? ownerLabel(draft.grantProjectOptions.concat(tpMissingOptions("reqId")), grantProjectSel.value) : "";
    missing = (missing || []).filter(function(m){ return m.field !== "reqId"; });
    renderDraft(); return;
  }
  var catTargetSel = e.target.closest("[data-ai-cat-target]");
  if(catTargetSel){ readDraftInputs(); renderDraft(); return; }
  var catParentSel = e.target.closest("[data-ai-cat-parent]");
  if(catParentSel){
    readDraftInputs();
    draft.categoryParentId = catParentSel.value;
    missing = (missing || []).filter(function(m){ return m.field !== "categoryParentId"; });
    renderDraft(); return;
  }
  var visSel = e.target.closest("[data-ai-visibility]");
  if(visSel){ readDraftInputs(); renderDraft(); return; }
  var riskReqSel = e.target.closest("[data-ai-risk-req]");
  if(riskReqSel){
    readDraftInputs();
    draft.reqId = riskReqSel.value;
    draft.projectName = riskReqSel.value ? ownerLabel(tpMissingOptions("reqId"), riskReqSel.value) : "";
    draft.riskId = ""; draft.riskCurrentStatus = ""; draft.riskCandidates = []; draft.riskRevision = null;
    missing = (missing || []).filter(function(m){ return m.field !== "reqId" && m.field !== "riskId"; });
    renderDraft(); return;
  }
  var riskCandidateSel = e.target.closest("[data-ai-risk-candidate]");
  if(riskCandidateSel){ pickRisk(riskCandidateSel.value); return; }
  /* 关注/取关：切对象类型 / 选对象 / 改动作 */
  var watchTypeSel = e.target.closest("[data-ai-watch-type]");
  if(watchTypeSel){
    readDraftInputs();
    draft.reminderObjectId = ""; draft.reminderObjectTitle = ""; draft.reminderObjectQuery = "";
    draft.reminderSearchOptions = []; draft.reminderSearchBusy = false;
    missing = (missing || []).filter(function(m){
      return m.field !== "reminderObjectType" && m.field !== "reminderObjectId";
    });
    renderDraft(); return;
  }
  var watchObjectSel = e.target.closest("[data-ai-watch-object]");
  if(watchObjectSel){
    readDraftInputs();
    var watchId = watchObjectSel.value;
    draft.reminderObjectId = watchId;
    draft.reminderObjectTitle = watchId ? ownerLabel(reminderObjectOptions(), watchId) : "";
    missing = (missing || []).filter(function(m){ return m.field !== "reminderObjectId"; });
    renderDraft(); return;
  }
  var watchActSel = e.target.closest("[data-ai-watch-action]");
  if(watchActSel){ readDraftInputs(); draft.watchAction = watchActSel.value; renderDraft(); return; }
  /* 定时提醒：切对象类型 / 选对象 / 改时间 */
  var remTypeSel = e.target.closest("[data-ai-remind-type]");
  if(remTypeSel){
    readDraftInputs();
    draft.reminderObjectId = ""; draft.reminderObjectTitle = ""; draft.reminderObjectQuery = "";
    draft.reminderSearchOptions = []; draft.reminderSearchBusy = false;
    /* 旧类型的候选是服务端按上一个类型匹配的，换类型后不能再选；空态提示也一并清掉 */
    missing = (missing || []).filter(function(m){
      return m.field !== "reminderObjectType" && m.field !== "reminderObjectId";
    });
    renderDraft(); return;
  }
  var remObjectSel = e.target.closest("[data-ai-remind-object]");
  if(remObjectSel){
    readDraftInputs();
    var remId = remObjectSel.value;
    draft.reminderObjectId = remId;
    draft.reminderObjectTitle = remId ? ownerLabel(reminderObjectOptions(), remId) : "";
    missing = (missing || []).filter(function(m){ return m.field !== "reminderObjectId"; });
    renderDraft(); return;
  }
  var remFireSel = e.target.closest("[data-ai-remind-fire]");
  if(remFireSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "reminderFireAt" && m.field !== "reminderFireAtRaw"; });
    renderDraft(); return;
  }
  var riskStatusSel = e.target.closest("[data-ai-risk-status]");
  if(riskStatusSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "riskCloseNote"; });
    renderDraft(); return;
  }
  /* 版本状态流转：选候选 / 切操作 / 改原因 */
  var vcandSel = e.target.closest("[data-ai-version-candidate]");
  if(vcandSel){ pickVersionAction(vcandSel.value); return; }
  var lifActSel = e.target.closest("[data-ai-lifecycle-action]");
  if(lifActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "lifecycleAction" && m.field !== "versionLifecycleReason"; });
    renderDraft(); return;
  }
  /* 分支状态流转：选候选 / 切状态 */
  var brCandSel = e.target.closest("[data-ai-branch-candidate]");
  if(brCandSel){ pickBranch(brCandSel.value); return; }
  var brStatusSel = e.target.closest("[data-ai-branch-status]");
  if(brStatusSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "branchStatus"; });
    renderDraft(); return;
  }
  /* 人工发布标记：切换动作时，未被用户改过的发布态范围跟着切到对应默认值 */
  var pubActSel = e.target.closest("[data-ai-pub-action]");
  if(pubActSel){
    var prevAct = draft.publicationAction;
    readDraftInputs();
    var prevDefault = prevAct === "revoke" ? "published" : "unpublished";
    if(draft.publicationMode === "project" && draft.publicationScopePubState === prevDefault){
      draft.publicationScopePubState = pubActSel.value === "revoke" ? "published" : "unpublished";
    }
    missing = (missing || []).filter(function(m){ return m.field !== "publicationAction"; });
    renderDraft(); return;
  }
  /* create_test_case：改项目后清空目录候选，避免提交到上一项目的目录 */
  var ctReqSel = e.target.closest("[data-ai-ct-req]");
  if(ctReqSel){
    readDraftInputs();
    draft.reqId = ctReqSel.value;
    draft.projectName = ctReqSel.value ? ownerLabel(tpMissingOptions("reqId"), ctReqSel.value) : "";
    draft.caseModuleId = ""; draft.caseModuleName = ""; draft.caseModuleQuery = ""; draft.caseModuleOptions = [];
    missing = (missing || []).filter(function(m){ return m.field !== "reqId" && m.field !== "caseModuleId"; });
    renderDraft(); return;
  }
  var updateTypeSel = e.target.closest("[data-ai-update-type]");
  if(updateTypeSel){ readDraftInputs(); renderDraft(); return; }
  var relationTask = e.target.closest("[data-ai-relation-task], [data-ai-comment-task]");
  if(relationTask){
    readDraftInputs();
    var taskId = relationTask.value;
    draft.taskId = taskId; draft.taskTitle = ownerLabel(taskCandidates(draft), taskId);
    missing = (missing || []).filter(function(m){ return m.field !== "taskId"; });
    renderDraft(); return;
  }
  var depends = e.target.closest("[data-ai-depends-on]");
  if(depends){
    readDraftInputs(); draft.dependsOnTaskId = depends.value;
    draft.dependsOnTaskTitle = ownerLabel(predecessorCandidates(draft), depends.value);
    missing = (missing || []).filter(function(m){ return m.field !== "dependsOnTaskId"; });
    renderDraft(); return;
  }
  var commentDemand = e.target.closest("[data-ai-comment-demand]");
  if(commentDemand){
    readDraftInputs(); draft.demandId = commentDemand.value;
    draft.demandTitle = ownerLabel(draft.demandCandidates, commentDemand.value);
    missing = (missing || []).filter(function(m){ return m.field !== "demandId"; });
    renderDraft(); return;
  }
  var commentType = e.target.closest("[data-ai-comment-target-type]");
  if(commentType){
    readDraftInputs(); draft.commentTargetType = commentType.value;
    draft.demandId = ""; draft.taskId = ""; renderDraft(); return;
  }
  var bt = e.target.closest("[data-ai-bind]");
  if(bt){ pickBindTask(bt.value); return; }
  var tk = e.target.closest("[data-ai-task]");
  if(tk){ pickTask(tk.value); return; }
  var updateDemand = e.target.closest("[data-ai-update-demand]");
  if(updateDemand){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "linkDemandId"; });
    renderDraft();
    return;
  }
  var owner = e.target.closest("[data-ai-owner], [data-ai-update-owner]");
  if(owner){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "ownerUserId"; });
    renderDraft();
    return;
  }
  syncDraftState();
}

/* 候选需求：读详情接口（服务端按可见范围校验，不可见直接 404），
   可执行动作用与服务端相同的口径预览；确认时仍由服务端按最新状态与权限复核 */
function pickDemand(id){
  if(!id) return;
  if(draft.action === "create_task"){ pickSplitDemand(id); return; }
  var cand = draft.demandCandidates.filter(function(c){ return c.value === id; })[0];
  API.get("/api/demands/" + encodeURIComponent(id)).then(function(d){
    if(!draft || draft.action !== "demand_action") return;
    var canWrite = writableProjects().some(function(p){ return p.id === d.reqId; });
    var canManage = !!d.canSchedule;
    var acts = previewDemandActions(d.status, d.closeReason, canWrite, canManage);
    draft.demandId = d.id;
    draft.demandTitle = d.title || (cand && cand.label) || "";
    draft.demandStatus = d.status;
    draft.demandStatusName = STATUS_NAME[d.status] || d.status || "";
    draft.demandCloseStage = d.closeStage || "";
    draft.projectName = "";
    draft.allowedActions = acts.map(function(a){ return { value: a, label: ACTION_NAME[a] }; });
    if(acts.indexOf(draft.demandAction) < 0) draft.demandAction = "";
    /* 版本列表随后补取；取到之前排期沿用当前版本，确认时由服务端校验 */
    draft.versions = [];
    draft.versionId = "";
    draft.versionName = d.versionName || "";
    missing = (missing || []).filter(function(m){ return m.field !== "demandId"; });
    renderDraft();
    if(acts.indexOf("plan") >= 0 || acts.indexOf("replan") >= 0) loadDemandVersions(d);
  }).catch(function(ex){
    appendError((ex && ex.message) || "需求不存在或无权查看");
  });
}

/* 候选路径补取版本，口径与需求池排期弹窗一致：只列未发布版本；确认时服务端仍会复核 */
function loadDemandVersions(d){
  API.get("/api/versions", { reqId: d.reqId, includeCovering: 1 }).then(function(list){
    if(!draft || draft.demandId !== d.id) return;
    readDraftInputs();
    draft.versions = (list || []).filter(function(v){ return v.status !== "released" && !v.releasedAt; })
      .map(function(v){ return { value: v.id, label: v.name }; });
    var cur = draft.versions.some(function(v){ return v.value === d.versionId; });
    if(cur && !draft.versionId) draft.versionId = d.versionId;
    renderDraft();
  }).catch(function(){ /* 版本取不到时仍可「保持当前」确认 */ });
}

/* 测试计划：改选项目后重取可排期版本；确认时服务端仍按项目范围复核 */
function loadPlanVersions(reqId){
  API.get("/api/versions", { reqId: reqId, includeCovering: 1 }).then(function(list){
    if(!draft || draft.action !== "create_test_plan" || draft.reqId !== reqId) return;
    readDraftInputs();
    draft.versions = (list || []).filter(function(v){ return v.status !== "released" && !v.releasedAt; })
      .map(function(v){ return { value: v.id, label: v.name }; });
    if(!draft.versions.some(function(v){ return v.value === draft.versionId; })) draft.versionId = "";
    renderDraft();
  }).catch(function(){ /* 取不到版本时仍可先不关联 */ });
}

/* 测试计划：项目改选后按新项目重取计划候选；只为补展示，确认时服务端按最新状态复核 */
function loadProjectPlans(reqId){
  API.get("/api/test-plans", { reqId: reqId, limit: 100 }).then(function(res){
    if(!draft || draft.action === "create_test_plan" || draft.reqId !== reqId) return;
    readDraftInputs();
    var items = (res && res.items) || [];
    draft.planCandidates = items.map(function(p){ return { value: p.id, label: p.name }; });
    if(!draft.planCandidates.some(function(c){ return c.value === draft.planId; })) draft.planId = "";
    missing = (missing || []).filter(function(m){ return m.field !== "planId"; });
    renderDraft();
  }).catch(function(){ /* 取不到候选时仍可确认已选计划 */ });
}

/* 计划候选选中后补详情：状态/用例数/版本决定回退原因与带入提示 */
function pickTestPlan(id){
  if(!id) return;
  readDraftInputs();
  var cand = (draft.planCandidates || []).filter(function(c){ return c.value === id; })[0];
  draft.planId = id;
  draft.planTitle = cand ? cand.label : "";
  draft.planCurrentStatus = ""; draft.planCurrentStatusName = "";
  draft.planCaseCount = null; draft.versionId = ""; draft.versionName = "";
  missing = (missing || []).filter(function(m){ return m.field !== "planId"; });
  renderDraft();
  API.get("/api/test-plans/" + encodeURIComponent(id)).then(function(res){
    if(!draft || draft.planId !== id) return;
    var p = (res && res.plan) || {};
    draft.planTitle = p.name || draft.planTitle;
    draft.planCurrentStatus = p.status || "";
    draft.planCurrentStatusName = planStatusName(p.status);
    draft.planCaseCount = typeof p.caseCount === "number" ? p.caseCount : null;
    draft.versionId = p.versionId || "";
    draft.versionName = p.versionName || "";
    renderDraft();
  }).catch(function(){ /* 详情取不到时仍可确认，服务端会复核 */ });
}

/* 拆分候选：候选已由服务端按「可写且未取消」过滤；这里只补展示与默认值，确认时服务端再按最新状态复核 */
function pickSplitDemand(id){
  readDraftInputs();
  API.get("/api/demands/" + encodeURIComponent(id)).then(function(d){
    if(!draft || draft.action !== "create_task" || !draft.fromDemand) return;
    draft.demandId = d.id;
    draft.demandTitle = d.title || "";
    draft.demandStatusName = STATUS_NAME[d.status] || d.status || "";
    draft.reqId = d.reqId || "";
    if(!String(draft.title || "").trim()) draft.title = String(d.title || "").slice(0, 60);
    if(!draft.startDate && d.plannedStart) draft.startDate = d.plannedStart;
    if(!draft.dueDate && (d.plannedEnd || d.expectDate)) draft.dueDate = d.plannedEnd || d.expectDate;
    draft.versionName = d.status === "plan" && d.versionId ? (d.versionName || "") : "";
    missing = (missing || []).filter(function(m){ return m.field !== "demandId"; });
    renderDraft();
  }).catch(function(ex){
    appendError((ex && ex.message) || "需求不存在或无权查看");
  });
}

/* 与服务端 allowedDemandActions 同口径：done 无流转动作；closed 按关闭原因给重开 / 恢复 */
function previewDemandActions(status, closeReason, canWrite, canManage){
  var out = [];
  if(status === "review"){ if(canWrite){ out.push("pass"); out.push("rej"); } }
  else if(status === "pass"){ if(canWrite) out.push("unpass"); if(canManage) out.push("plan"); }
  else if(status === "plan"){ if(canManage){ out.push("replan"); out.push("unplan"); } }
  else if(status === "closed"){
    if(canManage) out.push("restore");
    if(canWrite && closeReason === "rej") out.push("reopen");
  }
  else if(status === "rej"){ if(canWrite) out.push("reopen"); }
  else if(status === "canceled"){ if(canManage) out.push("restore"); }
  if(canManage && (status === "review" || status === "pass" || status === "plan")) out.push("cancel");
  return out;
}

/* 恢复的落点由关闭前阶段决定：评审阶段关闭回到待评审，其余回到已通过（与服务端 targetStatusFor 同口径） */
function previewTargetStatus(d){
  if(d.demandAction === "restore") return d.demandCloseStage === "review" ? "review" : "pass";
  return TARGET_STATUS[d.demandAction];
}

function pickBindTask(id){
  if(!id) return;
  var cand = draft.taskCandidates.filter(function(c){ return c.value === id; })[0];
  readDraftInputs();
  draft.bindTaskId = id;
  draft.bindTaskTitle = cand ? cand.label : "";
  /* 项目由服务端按工作项确定，这里不猜；候选标题也不回传模型 */
  missing = (missing || []).filter(function(m){ return m.field !== "bindTaskId"; });
  renderDraft();
}

/* 换绑：回到候选下拉；已选标题清掉，避免旧标题跟着提交又和选择不一致 */
function rebindTask(){
  if(!draft) return;
  readDraftInputs();
  draft.bindTaskId = "";
  draft.bindTaskTitle = "";
  renderDraft();
}

function pickTask(id){
  if(!id) return;
  var cand = draft.taskCandidates.filter(function(c){ return c.value === id; })[0];
  readDraftInputs();
  draft.taskId = id;
  draft.taskTitle = cand ? cand.label : "";
  draft.currentColumn = "";
  draft.currentColumnName = "";
  missing = (missing || []).filter(function(m){ return m.field !== "taskId"; });
  renderDraft();
}

/* update_doc：候选跨项目检索，选中后按文档所属项目补分类与父文档候选 */
function flattenDocCats(nodes, out){
  list(nodes).forEach(function(n){
    if(!n) return;
    out.push({ value: n.id, label: n.name || n.id });
    flattenDocCats(n.children, out);
  });
  return out;
}
function pickDoc(id){
  if(!id) return;
  readDraftInputs();
  draft.docId = id;
  draft.docQuery = "";
  missing = (missing || []).filter(function(m){ return m.field !== "docId"; });
  renderDraft();
  API.get("/api/req-docs/" + encodeURIComponent(id)).then(function(doc){
    if(!draft || draft.action !== "update_doc" || draft.docId !== id) return;
    var scope = doc.reqId || "";
    draft.docTitle = doc.title || "";
    draft.reqId = scope;
    var p = writableProjects().filter(function(x){ return x.id === scope; })[0];
    draft.projectName = p ? p.name : "";
    var cats = API.get("/api/doc-categories").then(function(all){
      var out = [];
      list(all).forEach(function(n){
        if(!n || (n.reqId || "") !== scope) return;
        out.push({ value: n.id, label: n.name || n.id });
        flattenDocCats(n.children, out);
      });
      return out;
    }).catch(function(){ return []; });
    var docs = API.get("/api/req-docs", { limit: 500 }).then(function(page){
      return list(page && page.items).filter(function(x){
        return x && x.id !== id && (x.reqId || "") === scope;
      }).map(function(x){ return { value: x.id, label: x.title || x.id }; });
    }).catch(function(){ return []; });
    Promise.all([cats, docs]).then(function(res){
      if(!draft || draft.action !== "update_doc" || draft.docId !== id) return;
      draft.docCategoryOptions = res[0];
      draft.docParentCandidates = res[1];
      renderDraft();
    });
  }).catch(function(ex){
    appendError((ex && ex.message) || "文档不存在或无权查看");
  });
}

function pickCase(id){
  if(!id) return;
  var cand = draft.caseCandidates.filter(function(c){ return c.value === id; })[0];
  readDraftInputs();
  draft.caseId = id;
  draft.caseTitle = cand ? cand.label : "";
  missing = (missing || []).filter(function(m){ return m.field !== "caseId"; });
  renderDraft();
}

/* save_risk：选中候选风险后补齐当前值，避免把空字段当成「改成空」提交 */
function pickRisk(id){
  if(!id) return;
  readDraftInputs();
  draft.riskId = id;
  draft.riskQuery = "";
  draft.riskCurrentStatus = "";
  missing = (missing || []).filter(function(m){ return m.field !== "riskId"; });
  renderDraft();
  API.get("/api/project-risks/" + encodeURIComponent(id)).then(function(v){
    if(!draft || draft.action !== "save_risk" || draft.riskId !== id) return;
    v = v || {};
    if(v.title) draft.riskTitle = v.title;
    draft.riskDescription = v.description || "";
    if(v.probability) draft.riskProbability = v.probability;
    if(v.impact) draft.riskImpact = v.impact;
    draft.riskResponse = v.response || "";
    draft.riskReviewDate = v.reviewDate || "";
    if(v.status){ draft.riskStatus = v.status; draft.riskCurrentStatus = v.status; }
    draft.riskRevision = typeof v.revision === "number" ? v.revision : null;
    if(v.reqId) draft.reqId = v.reqId;
    if(v.projectName) draft.projectName = v.projectName;
    renderDraft();
  }).catch(function(ex){
    appendError((ex && ex.message) || "风险不存在或无权查看");
  });
}

function pickVersionUpdate(id){
  if(!id) return;
  var cand = draft.versionCandidates.filter(function(c){ return c.value === id; })[0];
  readDraftInputs();
  draft.versionId = id;
  draft.versionTitle = cand ? cand.label : "";
  missing = (missing || []).filter(function(m){ return m.field !== "versionId"; });
  renderDraft();
}

/* version_action：选候选后补取版本当前状态，用于展示「当前 → 目标」并提示是否可操作 */
function pickVersionAction(id){
  if(!id) return;
  var cand = draft.versionCandidates.filter(function(c){ return c.value === id; })[0];
  readDraftInputs();
  draft.versionId = id;
  draft.versionTitle = cand ? cand.label : "";
  draft.versionCurrentStatus = "";
  missing = (missing || []).filter(function(m){ return m.field !== "versionId"; });
  renderDraft();
  if(!draft.reqId) return;
  /* 按版本 ID 直接查状态：集级版本由别处宿主，按项目列表反查会查不到 */
  API.get("/api/versions/" + encodeURIComponent(id)).then(function(v){
    if(!draft || draft.action !== "version_action" || draft.versionId !== id) return;
    draft.versionCurrentStatus = (v && v.status) || "";
    renderDraft();
  }).catch(function(){ /* 取不到状态时仍可确认，服务端会复核 */ });
}

/* set_branch_status：选候选后补取分支当前状态 */
function pickBranch(id){
  if(!id) return;
  var cand = draft.branchCandidates.filter(function(c){ return c.value === id; })[0];
  readDraftInputs();
  draft.branchId = id;
  draft.branchTitle = cand ? cand.label : "";
  draft.branchCurrentStatus = "";
  missing = (missing || []).filter(function(m){ return m.field !== "branchId"; });
  renderDraft();
  API.get("/api/branches/" + encodeURIComponent(id)).then(function(b){
    if(!draft || draft.action !== "set_branch_status" || draft.branchId !== id) return;
    if(b && b.status) draft.branchCurrentStatus = b.status;
    renderDraft();
  }).catch(function(){ /* 取不到状态时仍可确认，服务端会复核 */ });
}

/* update_demand：候选选中后补状态、项目与分类候选；评审人候选仅服务端草稿已解析时提供 */
function hydrateDemandUpdate(id){
  API.get("/api/demands/" + encodeURIComponent(id)).then(function(d){
    if(!draft || draft.action !== "update_demand" || draft.demandId !== id) return;
    draft.demandStatus = d.status || "";
    draft.demandStatusName = STATUS_NAME[d.status] || d.status || "";
    draft.reqId = d.reqId || draft.reqId;
    var p = writableProjects().filter(function(x){ return x.id === d.reqId; })[0];
    draft.projectName = p ? p.name : "";
    renderDraft();
    API.get("/api/categories", { project: d.reqId }).then(function(cats){
      if(!draft || draft.action !== "update_demand" || draft.demandId !== id) return;
      draft.categoryOptions = list(cats).map(function(c){ return { value: c.id, label: c.name }; });
      renderDraft();
    }).catch(function(){ /* 分类加载失败不阻塞其它字段 */ });
  }).catch(function(ex){
    appendError((ex && ex.message) || "需求不存在或无权查看");
  });
}

function draftNeeds(){
  var need = [];
  if((draft.action === "create_task" || draft.action === "update_task") && draft.ownerName && !draft.ownerUserId) need.push("负责人");
  if(draft.action === "create_task" || draft.action === "create_demand"){
    if(draft.fromDemand && !draft.demandId){ need.push("要拆分的需求"); return need; }
    var bind = draft.action === "create_demand" && draft.bindTask;
    if(bind && !draft.bindTaskId){ need.push("要绑定的工作项"); }
    if(!(draft.title || "").trim()) need.push(draft.action === "create_demand" ? "需求标题" : "标题");
    if(!draft.reqId && !bind) need.push("所属项目");
    if(draft.action === "create_task" && draft.itemType === "bug" && !draft.severity) need.push("严重度");
  } else if(draft.action === "demand_action"){
    if(!draft.demandId) need.push("目标需求");
    else if(!draft.demandAction) need.push("流转动作");
    else if(NOTE_REQUIRED[draft.demandAction] && !(draft.note || "").trim()) need.push((ACTION_NAME[draft.demandAction] || "") + "原因");
  } else if(draft.action === "move_task"){
    if(!draft.taskId) need.push("目标工作项");
    if(!draft.targetColumn) need.push("目标列");
  } else if(draft.action === "update_task"){
    if(!draft.taskId) need.push("目标工作项");
    if(draft.linkDemandQuery && !draft.linkDemandId) need.push("关联需求");
    if(draft.taskCategoryQuery && !draft.taskCategoryId) need.push("分类");
    if(draft.itemType === "bug" && !draft.severity) need.push("严重度");
    if(!hasUpdateFields(draft, "update_task")) need.push("至少一个要更新的字段");
  } else if(draft.action === "update_demand"){
    if(!draft.demandId) need.push("目标需求");
    if(draft.categoryQuery && !draft.categoryId) need.push("分类");
    if(draft.reviewerQuery && !draft.reviewerUserId) need.push("评审人");
    if(!hasDemandUpdate(draft)) need.push("至少一个要更新的字段");
  } else if(draft.action === "update_doc"){
    if(!draft.docId) need.push("目标文档");
    if(!hasUpdateFields(draft, "update_doc")) need.push("至少一个要更新的字段");
  } else if(draft.action === "update_case"){
    if(!draft.caseId) need.push("目标用例");
    if(!hasUpdateFields(draft, "update_case")) need.push("至少一个要更新的字段");
  } else if(draft.action === "create_test_case"){
    if(!draft.reqId) need.push("所属项目");
    if(!(draft.title || "").trim()) need.push("用例标题");
    if(draft.caseModuleQuery && !draft.caseModuleId) need.push("用例目录");
  } else if(draft.action === "update_version"){
    if(!draft.versionId) need.push("目标版本");
    if(!draft.reqId) need.push("所属项目");
    if(!hasUpdateFields(draft, "update_version")) need.push("至少一个要更新的字段");
  } else if(draft.action === "add_subtask"){
    if(!draft.taskId) need.push("所属工作项");
    if(!(draft.title || "").trim()) need.push("子任务标题");
  } else if(draft.action === "add_dependency"){
    if(!draft.taskId) need.push("后继工作项");
    if(!draft.dependsOnTaskId) need.push("前驱工作项");
    if(draft.taskId && draft.taskId === draft.dependsOnTaskId) need.push("不同的前驱工作项");
    if(!isFinite(Number(draft.lagDays))) need.push("有效间隔天数");
  } else if(draft.action === "add_comment"){
    if(draft.commentTargetType === "demand" ? !draft.demandId : !draft.taskId) need.push("评论目标");
    if(!(draft.content || "").trim()) need.push("评论内容");
    if(list(missing).some(function(m){ return m.field === "mentionUserIds"; }) && list(draft.mentionNames).length) need.push("提醒成员");
  } else if(draft.action === "log_time"){
    if(!draft.taskId) need.push("目标工作项");
    if(!draft.timeDate || isFutureDate(draft.timeDate)) need.push("不晚于今天的实际工作日期");
    if(validMinutes(draft.minutes) == null) need.push("1–1440 分钟的工时");
    if(draft.forUserName && !draft.forUserId) need.push("工时记录人");
  } else if(draft.action === "create_version"){
    if(!(draft.title || "").trim()) need.push("版本名称");
    if(!draft.reqId) need.push("所属项目");
    if(!draft.targetDate) need.push("目标发布日期");
  } else if(draft.action === "create_test_plan"){
    if(!(draft.title || "").trim()) need.push("计划名称");
    if(!draft.reqId) need.push("所属项目");
  } else if(draft.action === "set_test_plan_status"){
    if(!draft.planId) need.push("测试计划");
    if(!draft.planStatus) need.push("目标状态");
    if(draft.planCurrentStatus === "done" && draft.planStatus && draft.planStatus !== "done"
      && !(draft.note || "").trim()) need.push("从已完成回退的原因");
  } else if(draft.action === "add_test_plan_cases"){
    if(!draft.planId) need.push("测试计划");
  } else if(draft.action === "assign_test_plan_cases"){
    if(!draft.planId) need.push("测试计划");
    if(!draft.ownerUserId) need.push("执行人");
  } else if(draft.action === "remove_test_plan_cases"){
    if(!draft.planId) need.push("测试计划");
    if(!(draft.planCaseIds || []).length) need.push("计划内要移出的用例");
    if((draft.planCaseUnmatched || []).length) need.push("可唯一匹配的用例");
  } else if(draft.action === "copy_test_plan"){
    if(!draft.planId) need.push("要复制的测试计划");
  } else if(draft.action === "batch_update_tasks"){
    if(!(draft.taskIds || []).length) need.push("要调整的工作项");
    if(!draft.ownerUserId && !draft.priority && !draft.dueDate) need.push("至少一个要调整的字段");
  } else if(draft.action === "update_version_scope"){
    if(!draft.versionId) need.push("目标版本");
    if(!(draft.versionTaskIds || []).length) need.push(draft.versionAction === "remove" ? "要移出的工作项" : "要加入的工作项");
    if((draft.versionUnmatchedQueries || []).length) need.push("可唯一匹配的工作项");
  } else if(draft.action === "backfill_version_demands"){
    if(!draft.versionId) need.push("目标版本");
    if(!(draft.backfillTaskIds || []).length) need.push("需要补齐需求的工作项");
  } else if(draft.action === "attach_version_demands"){
    if(!draft.versionId) need.push("目标版本");
    if(!(draft.attachDemandIds || []).length) need.push("要关联的需求");
  } else if(draft.action === "attach_demand_tasks"){
    if(!draft.versionId) need.push("目标版本");
    if(!(draft.attachTaskIds || []).length) need.push("要补进范围的工作项");
  } else if(draft.action === "attach_version_cases"){
    if(!draft.versionId) need.push("目标版本");
    if(!(draft.attachPlanIds || []).length) need.push("要带入用例的测试计划");
  } else if(draft.action === "save_release_plan"){
    if(!draft.versionId) need.push("目标版本");
    if(draft.releasePlanCurrentStatus === "completed") need.push("新建计划（已完成计划不能改动）");
    if(draft.releasePlanStatus === "completed") need.push("草稿 / 就绪 / 已取消（已完成不可手工设置）");
    if((draft.releasePlanUnmatchedQueries || []).length) need.push("可唯一匹配的计划工作项");
    if(((draft.releasePlanId && draft.releasePlanCurrentStatus === "ready") || draft.releasePlanStatus === "canceled")
      && !(draft.releasePlanReason || "").trim()) need.push("调整原因");
    if(draft.releasePlanStatus === "ready"){
      if(!draft.releasePlanPlannedAt) need.push("计划发布时间");
      if(!draft.ownerUserId) need.push("计划负责人");
      if(!(draft.releasePlanTaskIds || []).length) need.push("计划任务范围");
    }
  } else if(draft.action === "run_test_case"){
    if(!draft.caseId) need.push("目标用例");
    if(!draft.runStatus) need.push("执行结果");
  } else if(draft.action === "file_case_defect"){
    if(!draft.caseId) need.push("目标用例");
  } else if(draft.action === "batch_run_test_plan"){
    if(!draft.planId) need.push("测试计划");
    if(!draft.runStatus) need.push("执行结果");
  } else if(draft.action === "review_test_cases"){
    if(!(draft.reviewCaseIds || []).length) need.push("要评审的用例");
    if(!draft.reviewDecision) need.push("评审结论");
    else if(draft.reviewDecision === "reject" && !(draft.reviewNote || "").trim()) need.push("驳回原因");
  } else if(draft.action === "save_milestone"){
    if(!draft.reqId) need.push("所属项目");
    if(!draft.milestoneId && !(draft.milestoneName || "").trim()) need.push("里程碑名称");
    if(!draft.milestoneId && draft.milestoneKind === "version" && !draft.milestoneVersionId) need.push("关联版本");
    if(!draft.milestoneId && draft.milestoneKind === "tasks" && !(draft.milestoneTaskIds || []).length) need.push("关联工作项");
    if(!draft.milestoneId && draft.milestoneQuery && (draft.milestoneCandidates || []).length) need.push("要更新的里程碑");
  } else if(draft.action === "save_category"){
    if(!draft.reqId) need.push("所属项目");
    if(!(draft.categoryNameValue || "").trim()) need.push("分类名称");
    if(draft.categoryParentQuery && !draft.categoryParentId) need.push("上级分类");
  } else if(draft.action === "grant_project_access"){
    if(!draft.reqId) need.push("目标项目");
    if(!draft.ownerUserId) need.push("目标成员");
    if(!draft.grantAccess) need.push("可见范围");
  } else if(draft.action === "create_doc"){
    if(!draft.reqId) need.push("所属项目");
    if(!(draft.title || "").trim()) need.push("文档标题");
    if(draft.docVisibility === "members" && !(draft.docMemberIds || []).length) need.push("指定成员");
  } else if(draft.action === "save_risk"){
    if(!draft.reqId) need.push("所属项目");
    if(!draft.riskId && (draft.riskCandidates || []).length) need.push("要更新的风险");
    if(!draft.riskId && !(draft.riskTitle || "").trim()) need.push("风险标题");
    if(!draft.riskProbability) need.push("发生概率");
    if(!draft.riskImpact) need.push("影响程度");
    if(draft.riskStatus === "closed" && !(draft.riskCloseNote || "").trim()) need.push("关闭说明");
  } else if(draft.action === "version_action"){
    if(!draft.versionId) need.push("目标版本");
    if(!draft.lifecycleAction) need.push("流转操作");
    if((draft.lifecycleAction === "close" || draft.lifecycleAction === "cancel")
      && !(draft.versionLifecycleReason || "").trim()) need.push((draft.lifecycleAction === "close" ? "关闭" : "取消") + "原因");
  } else if(draft.action === "set_reminder"){
    if(!draft.reminderObjectType) need.push("提醒对象类型");
    if(!draft.reminderObjectId) need.push("提醒对象");
    if(!draft.reminderFireAt) need.push("提醒时间");
  } else if(draft.action === "watch_object"){
    if(!draft.reminderObjectType) need.push("关注对象类型");
    if(!draft.reminderObjectId) need.push("关注对象");
  } else if(draft.action === "publication_judge"){
    if(!draft.publicationAction) need.push("发布标记动作");
    if(draft.publicationMode === "project"){
      if(!draft.reqId) need.push("所属项目");
      else if(draft.publicationCount > 100) need.push("不超过 100 条的工作项范围");
      else if(!(draft.publicationTaskIds || []).length) need.push("范围内的工作项");
    } else if(!(draft.publicationTaskIds || []).length){
      need.push("要标记的工作项");
    }
    if((draft.publicationMissingQueries || []).length) need.push("可唯一匹配的工作项");
    if(!(draft.publicationNote || "").trim()) need.push("标记原因");
  } else if(draft.action === "set_branch_status"){
    if(!draft.branchId) need.push("目标分支");
    if(!draft.branchStatus) need.push("目标状态");
  }
  return need;
}

function readyHint(){
  if(draft.action === "create_demand") return "确认后提交到需求池「待评审」；评审、排期仍按项目权限进行。";
  if(draft.action === "demand_action") return "确认后按你的权限与需求最新状态执行，并写入需求操作记录。";
  if(draft.action === "move_task") return "确认后按看板流转规则移动（不会强制越过规则），并写入工作项操作记录。";
  if(draft.action === "update_task") return "确认后只更新填写的字段；关联需求会按同项目与可见范围复核。";
  if(draft.action === "update_demand") return "确认后只更新填写的需求字段；留空字段保持不变，权限与状态由服务端复核。";
  if(draft.action === "update_doc") return "确认后按文档可见范围改名或调整分类 / 父文档；留空字段保持不变。";
  if(draft.action === "update_case") return "确认后只更新填写的用例字段，标签、主需求与工作项关联保持不变。";
  if(draft.action === "update_version") return "确认后沿用原状态与关联工作项，只改名称 / 说明 / 日期；已发布或已正式交付的版本会被拒绝。";
  if(draft.action === "add_subtask") return "确认后在所属工作项下新增子任务，并写入操作记录。";
  if(draft.action === "add_dependency") return "确认后新增工作项依赖；服务端会复核目标、权限与依赖状态。";
  if(draft.action === "add_comment") return "确认后发表评论；仅提醒所选空间成员，不会自动解析或新增 @。";
  if(draft.action === "log_time") return "确认后补记实际工时；日期不能晚于今天，目标与记录人由服务端复核。";
  if(draft.action === "create_version") return "确认后在所属项目新建计划中的版本，并写入版本操作记录；名称在同一项目内唯一。";
  if(draft.action === "create_test_plan") return "确认后以「草稿」状态新建测试计划；所属项目按可测试能力复核。";
  if(draft.action === "set_test_plan_status") return "确认后按计划当前状态流转；从已完成回退必须写明原因并留痕。";
  if(draft.action === "add_test_plan_cases") return "确认后把计划关联版本下的用例全部带入，已在计划内的自动跳过。";
  if(draft.action === "assign_test_plan_cases") return "确认后把计划内全部用例分派给所选执行人，可在计划内逐条调整。";
  if(draft.action === "remove_test_plan_cases") return "确认后从计划中移出所选用例；计划已完成时需先改回执行中。";
  if(draft.action === "copy_test_plan") return "确认后复制计划本体、用例与分派，新计划从草稿开始，不带执行结果。";
  if(draft.action === "batch_update_tasks") return "确认后逐条按项目写权限调整所选工作项；未匹配到的工作项不会被修改。";
  if(draft.action === "update_version_scope") return "确认后按最新版本范围增删工作项；只允许同一项目内可见的工作项。";
  if(draft.action === "backfill_version_demands") return "确认后为所选工作项各新建一条需求并绑定，已有关联的自动跳过。";
  if(draft.action === "save_release_plan") return "确认后保存发布计划；「已完成」只能由成功的生产发布自动产生。";
  if(draft.action === "run_test_case") return "确认后记录本次用例执行结果与备注。";
  if(draft.action === "file_case_defect") return "确认后按最近一次失败执行转出缺陷，并关联该用例。";
  if(draft.action === "batch_run_test_plan") return "确认后把计划内全部用例批量记录为所选结果，可在计划内逐条复核。";
  if(draft.action === "review_test_cases") return "确认后按你的评审权限通过或驳回所选用例；驳回需写明原因。";
  if(draft.action === "save_milestone") return "确认后按所选项目保存里程碑，并写入操作记录。";
  if(draft.action === "save_category") return "确认后在所属项目新建或重命名分类；同名分类会被拒绝。";
  if(draft.action === "grant_project_access") return "确认后调整该成员对目标项目的可见与操作范围，由服务端复核管理权限。";
  if(draft.action === "create_doc") return "确认后在所属项目新建草稿文档，分类与可见范围按所选保存。";
  if(draft.action === "save_risk") return draft.riskId
    ? "确认后更新该风险；标题、概率、影响与状态由服务端复核，关闭需写明说明。"
    : "确认后在所属项目登记一条风险；关联合规与复盘日期按所选保存。";
  if(draft.action === "version_action") return "确认后按版本当前状态开始 / 关闭 / 取消；关闭与取消需写明原因，已发布或已结束的版本不可操作。";
  if(draft.action === "set_reminder") return "确认后按所选时间提醒：站内必收；提醒他人默认再加邮件，对方需能查看该对象。";
  if(draft.action === "publication_judge") return "确认后写入或撤销「已发布（人工）」标记：只影响徽标与「发布态」筛选，不写正式发布记录，也不改统计与交付阶段。";
  if(draft.action === "set_branch_status") return "确认后按分支流转规则切换状态并写入操作记录；说明选填（≤80 字）。";
  if(draft.fromDemand) return "确认后在需求所在项目创建到「待处理」并关联该需求；已排期需求的版本会自动继承。";
  return "确认后创建到「待处理」列，并按所选负责人分配。";
}

function syncDraftState(){
  if(!draft) return;
  readDraftInputs();
  var need = draftNeeds();
  var btn = field("[data-ai-confirm]");
  if(btn) btn.disabled = need.length > 0 || !requestId;
  var hint = field("[data-ai-hint]");
  if(hint){
    var msg = need.length ? ("还需要补充：" + need.join("、")) : readyHint();
    if(need.length){
      for(var i = 0; i < (missing || []).length; i++){
        if(missing[i].hint){ msg += "（" + missing[i].hint + "）"; break; }
      }
    }
    hint.textContent = msg;
  }
}

function discardPlan(){
  requestPlanCancellation(sessionId);
  clearDraft();
  persistSession();
}
function clearDraft(){
  if(planPollTimer){ clearTimeout(planPollTimer); planPollTimer = null; }
  draft = null;
  requestId = "";
  missing = [];
  planState = null;
  planRequestId = "";
  planEdits = {};
  planRunning = false;
  planRunId = "";
  planRunStatus = "";
  planCancelRequested = false;
  planCanceling = false;
  planRevising = false;
  planSeq++;
  if(!els) return;
  els.draftSlot.hidden = true;
  els.draftSlot.innerHTML = "";
}

function confirmPayload(){
  var p = { requestId: requestId };
  if(draft.action === "create_task" || draft.action === "create_demand"){
    p.reqId = draft.reqId;
    p.title = String(draft.title || "").trim();
    if(draft.action === "create_task" && draft.itemType === "bug") p.severity = draft.severity;
    if(draft.action === "create_task" && draft.fromDemand) p.demandId = draft.demandId;
    if(draft.action === "create_task" && draft.ownerUserId) p.ownerUserId = draft.ownerUserId;
    if(draft.action === "create_demand") p.itemKind = draft.itemKind;
    if(draft.action === "create_demand" && draft.bindTask && draft.bindTaskId) p.bindTaskId = draft.bindTaskId;
  } else if(draft.action === "demand_action"){
    p.demandId = draft.demandId;
    p.demandAction = draft.demandAction;
    p.note = String(draft.note || "").trim();
    if(draft.versionId) p.versionId = draft.versionId;
  } else if(draft.action === "move_task"){
    p.taskId = draft.taskId;
    p.targetColumn = draft.targetColumn;
    p.note = String(draft.reason || "").trim();
  } else if(draft.action === "update_task"){
    p.taskId = draft.taskId;
    if(String(draft.title || "").trim()) p.title = String(draft.title).trim();
    if(draft.itemType) p.itemType = draft.itemType;
    if(draft.severity) p.severity = draft.severity;
    if(draft.taskCategoryId) p.categoryId = draft.taskCategoryId;
    else if(isUpdateCleared(draft, "update_task", "categoryId")) p.categoryId = "";
    if(draft.ownerUserId) p.ownerUserId = draft.ownerUserId;
    if(draft.priority) p.priority = draft.priority;
    if(draft.startDate) p.startDate = draft.startDate;
    if(draft.dueDate) p.dueDate = draft.dueDate;
    if(draft.description) p.description = draft.description;
    if(draft.linkDemandId) p.linkDemandId = draft.linkDemandId;
    p.clearFields = list(draft.clearFields);
  } else if(draft.action === "update_demand"){
    p.demandId = draft.demandId;
    updateFieldsPayload(p, draft);
  } else if(draft.action === "update_doc"){
    p.docId = draft.docId;
    if(String(draft.title || "").trim()) p.docTitle = String(draft.title).trim();
    if(draft.docCategoryId) p.docCategoryId = draft.docCategoryId;
    else if(isUpdateCleared(draft, "update_doc", "docCategoryId")) p.docCategoryId = "";
    if(draft.docParentId) p.docParentId = draft.docParentId;
    else if(isUpdateCleared(draft, "update_doc", "docParentId")) p.docParentId = "";
  } else if(draft.action === "update_case"){
    p.caseId = draft.caseId;
    if(String(draft.title || "").trim()) p.caseTitle = String(draft.title).trim();
    if(draft.precondition) p.precondition = draft.precondition;
    else if(isUpdateCleared(draft, "update_case", "precondition")) p.precondition = "";
    if(draft.testData) p.testData = draft.testData;
    else if(isUpdateCleared(draft, "update_case", "testData")) p.testData = "";
    if(draft.priority) p.priority = draft.priority;
    if(draft.caseType) p.caseType = draft.caseType;
    if(draft.stage) p.stage = draft.stage;
    if(draft.caseModuleId) p.moduleId = draft.caseModuleId;
    if(draft.steps.length) p.steps = draft.steps.map(function(s){
      return { action: s.action || "", expected: s.expected || "" };
    });
  } else if(draft.action === "create_test_case"){
    p.reqId = draft.reqId;
    p.title = String(draft.title || "").trim();
    if(draft.precondition) p.precondition = draft.precondition;
    if(draft.testData) p.testData = draft.testData;
    if(draft.priority) p.priority = draft.priority;
    if(draft.caseType) p.caseType = draft.caseType;
    if(draft.stage) p.stage = draft.stage;
    if(draft.caseModuleId) p.moduleId = draft.caseModuleId;
    if(draft.steps.length) p.steps = draft.steps.map(function(s){
      return { action: s.action || "", expected: s.expected || "" };
    });
  } else if(draft.action === "update_version"){
    p.versionId = draft.versionId;
    if(draft.reqId) p.reqId = draft.reqId;
    if(String(draft.title || "").trim()) p.title = String(draft.title).trim();
    if(draft.description) p.description = draft.description;
    if(draft.startDate) p.startDate = draft.startDate;
    if(draft.targetDate) p.targetDate = draft.targetDate;
    p.clearFields = list(draft.clearFields);
  } else if(draft.action === "add_subtask"){
    p.taskId = draft.taskId;
    p.title = String(draft.title || "").trim();
  } else if(draft.action === "add_dependency"){
    p.taskId = draft.taskId;
    p.dependsOnTaskId = draft.dependsOnTaskId;
    p.dependencyType = draft.dependencyType;
    p.lagDays = isFinite(Number(draft.lagDays)) ? Number(draft.lagDays) : 0;
  } else if(draft.action === "add_comment"){
    if(draft.commentTargetType === "demand") p.demandId = draft.demandId; else p.taskId = draft.taskId;
    p.commentTargetType = draft.commentTargetType;
    p.content = String(draft.content || "").trim();
    if(draft.mentionUserIds.length) p.mentionUserIds = draft.mentionUserIds.slice();
  } else if(draft.action === "log_time"){
    p.taskId = draft.taskId;
    p.timeDate = draft.timeDate;
    p.minutes = validMinutes(draft.minutes);
    if(draft.forUserId) p.forUserId = draft.forUserId;
    if(draft.timeNote) p.timeNote = draft.timeNote;
  } else if(draft.action === "create_version"){
    p.reqId = draft.reqId;
    p.title = String(draft.title || "").trim();
    p.targetDate = draft.targetDate;
  } else if(draft.action === "create_test_plan"){
    p.reqId = draft.reqId;
    p.title = String(draft.title || "").trim();
    if(draft.versionId) p.versionId = draft.versionId;
    if(draft.plannedStart) p.plannedStart = draft.plannedStart;
    if(draft.plannedEnd) p.plannedEnd = draft.plannedEnd;
    if(draft.ownerUserId) p.ownerUserId = draft.ownerUserId;
    if(draft.note) p.note = String(draft.note).trim();
  } else if(draft.action === "set_test_plan_status" || draft.action === "add_test_plan_cases"
    || draft.action === "assign_test_plan_cases" || draft.action === "remove_test_plan_cases"
    || draft.action === "copy_test_plan"){
    if(draft.planId) p.planId = draft.planId;
    if(draft.action === "set_test_plan_status"){
      if(draft.planStatus) p.planStatus = draft.planStatus;
      if(draft.note) p.note = String(draft.note).trim();
    }
    if(draft.action === "assign_test_plan_cases" && draft.ownerUserId) p.ownerUserId = draft.ownerUserId;
    if(draft.action === "remove_test_plan_cases"){
      p.planCaseIds = (draft.planCaseIds || []).slice();
    }
    if(draft.action === "copy_test_plan"){
      if(String(draft.title || "").trim()) p.title = String(draft.title).trim();
      if(draft.plannedStart) p.plannedStart = draft.plannedStart;
      if(draft.plannedEnd) p.plannedEnd = draft.plannedEnd;
    }
  } else if(draft.action === "batch_update_tasks"){
    p.taskIds = (draft.taskIds || []).slice();
    if(!p.taskIds.length && (draft.taskQueries || []).length) p.taskQueries = draft.taskQueries.slice();
    if(draft.ownerUserId) p.ownerUserId = draft.ownerUserId;
    if(draft.priority) p.priority = draft.priority;
    if(draft.dueDate) p.dueDate = draft.dueDate;
  } else if(draft.action === "update_version_scope" || draft.action === "backfill_version_demands"){
    p.versionId = draft.versionId;
    if(draft.reqId) p.reqId = draft.reqId;
    if(draft.action === "update_version_scope"){
      p.versionAction = draft.versionAction === "remove" ? "remove" : "add";
      p.versionTaskIds = (draft.versionTaskIds || []).slice();
      if((draft.versionChangeReason || "").trim()) p.note = draft.versionChangeReason.trim();
    }else{
      p.backfillTaskIds = (draft.backfillTaskIds || []).slice();
    }
  } else if(draft.action === "attach_version_demands" || draft.action === "attach_demand_tasks"
    || draft.action === "attach_version_cases"){
    p.versionId = draft.versionId;
    if(draft.reqId) p.reqId = draft.reqId;
    if(draft.action === "attach_version_demands") p.attachDemandIds = (draft.attachDemandIds || []).slice();
    if(draft.action === "attach_demand_tasks") p.attachTaskIds = (draft.attachTaskIds || []).slice();
    if(draft.action === "attach_version_cases") p.attachPlanIds = (draft.attachPlanIds || []).slice();
  } else if(draft.action === "save_release_plan"){
    p.versionId = draft.versionId;
    if(draft.reqId) p.reqId = draft.reqId;
    if(draft.releasePlanId) p.releasePlanId = draft.releasePlanId;
    if((draft.releasePlanName || "").trim()) p.title = draft.releasePlanName.trim();
    if(draft.releasePlanStatus) p.releasePlanStatus = draft.releasePlanStatus;
    if(draft.releasePlanPlannedAt) p.plannedAt = localDateTimeInput(draft.releasePlanPlannedAt);
    if(draft.releasePlanEnvironment) p.environment = draft.releasePlanEnvironment;
    if(draft.releasePlanCoverage) p.coverage = draft.releasePlanCoverage;
    if((draft.releasePlanTargets || []).length) p.targetKeys = draft.releasePlanTargets.slice();
    if((draft.releasePlanTaskIds || []).length) p.plannedTaskIds = draft.releasePlanTaskIds.slice();
    if(draft.ownerUserId) p.ownerUserId = draft.ownerUserId;
    if((draft.releasePlanNotes || "").trim()) p.notes = draft.releasePlanNotes.trim();
    if((draft.releasePlanRisks || "").trim()) p.risks = draft.releasePlanRisks.trim();
    if((draft.releasePlanReason || "").trim()) p.note = draft.releasePlanReason.trim();
  } else if(draft.action === "run_test_case"){
    p.caseId = draft.caseId;
    if(draft.runStatus) p.runStatus = draft.runStatus;
    if((draft.runNote || "").trim()) p.runNote = draft.runNote.trim();
    if((draft.runEnvironment || "").trim()) p.environment = draft.runEnvironment.trim();
    if((draft.runStepResults || []).length){
      p.stepResults = draft.runStepResults.map(function(s){
        return { idx: s.idx, status: s.status };
      });
    }
  } else if(draft.action === "file_case_defect"){
    p.caseId = draft.caseId;
    if(draft.defectSeverity) p.severity = draft.defectSeverity;
    if((draft.defectDescription || "").trim()) p.description = draft.defectDescription.trim();
    if((draft.runEnvironment || "").trim()) p.environment = draft.runEnvironment.trim();
  } else if(draft.action === "batch_run_test_plan"){
    p.planId = draft.planId;
    if(draft.runStatus) p.runStatus = draft.runStatus;
    if((draft.runNote || "").trim()) p.runNote = draft.runNote.trim();
    if((draft.runEnvironment || "").trim()) p.environment = draft.runEnvironment.trim();
    if(draft.batchRunKey) p.batchRunKey = draft.batchRunKey;
  } else if(draft.action === "review_test_cases"){
    p.caseIds = (draft.reviewCaseIds || []).slice();
    if(draft.reviewDecision) p.reviewDecision = draft.reviewDecision;
    if((draft.reviewNote || "").trim()) p.note = draft.reviewNote.trim();
  } else if(draft.action === "save_milestone"){
    if(draft.reqId) p.reqId = draft.reqId;
    if(draft.milestoneId) p.milestoneId = draft.milestoneId;
    if(draft.milestoneKind) p.milestoneKind = draft.milestoneKind;
    if((draft.milestoneName || "").trim()) p.title = draft.milestoneName.trim();
    if(draft.milestoneTargetDate) p.targetDate = draft.milestoneTargetDate;
    if(draft.ownerUserId) p.ownerUserId = draft.ownerUserId;
    if((draft.note || "").trim()) p.note = draft.note.trim();
  } else if(draft.action === "save_category"){
    if(draft.reqId) p.reqId = draft.reqId;
    if((draft.categoryNameValue || "").trim()) p.title = draft.categoryNameValue.trim();
    if(draft.categoryTargetId) p.categoryId = draft.categoryTargetId;
    if(draft.categoryParentId) p.categoryParentId = draft.categoryParentId;
  } else if(draft.action === "grant_project_access"){
    if(draft.reqId) p.reqId = draft.reqId;
    if(draft.ownerUserId) p.ownerUserId = draft.ownerUserId;
    if(draft.grantAccess) p.grantAccess = draft.grantAccess;
  } else if(draft.action === "create_doc"){
    if(draft.reqId) p.reqId = draft.reqId;
    p.title = String(draft.title || "").trim();
    if(draft.docType) p.docType = draft.docType;
    if(draft.docVisibility) p.visibility = draft.docVisibility;
    if(draft.docCategoryId) p.docCategoryId = draft.docCategoryId;
    if((draft.docMemberIds || []).length) p.memberIds = draft.docMemberIds.slice();
  } else if(draft.action === "save_risk"){
    if(draft.reqId) p.reqId = draft.reqId;
    if(draft.riskId) p.riskId = draft.riskId;
    if((draft.riskTitle || "").trim()) p.riskTitle = draft.riskTitle.trim();
    if((draft.riskDescription || "").trim()) p.riskDescription = draft.riskDescription.trim();
    if(draft.riskProbability) p.riskProbability = draft.riskProbability;
    if(draft.riskImpact) p.riskImpact = draft.riskImpact;
    if((draft.riskResponse || "").trim()) p.riskResponse = draft.riskResponse.trim();
    if(draft.riskReviewDate) p.riskReviewDate = draft.riskReviewDate;
    if(draft.riskStatus) p.riskStatus = draft.riskStatus;
    /* 只在关闭时带关闭说明，避免打开状态残留旧说明 */
    if(draft.riskStatus === "closed" && (draft.riskCloseNote || "").trim()) p.riskCloseNote = draft.riskCloseNote.trim();
    if(draft.riskId && typeof draft.riskRevision === "number") p.riskRevision = draft.riskRevision;
  } else if(draft.action === "version_action"){
    if(draft.reqId) p.reqId = draft.reqId;
    p.versionId = draft.versionId;
    p.lifecycleAction = draft.lifecycleAction;
    if((draft.versionLifecycleReason || "").trim()) p.versionLifecycleReason = draft.versionLifecycleReason.trim();
  } else if(draft.action === "set_reminder"){
    p.reminderObjectType = draft.reminderObjectType;
    p.reminderObjectId = draft.reminderObjectId;
    p.reminderObjectQuery = draft.reminderObjectId ? "" : (draft.reminderObjectQuery || "");
    p.reminderFireAt = draft.reminderFireAt;
    p.reminderRecipientIds = list(draft.reminderRecipientIds);
    p.reminderNote = String(draft.reminderNote || "").trim();
  } else if(draft.action === "watch_object"){
    p.reminderObjectType = draft.reminderObjectType;
    p.reminderObjectId = draft.reminderObjectId;
    p.reminderObjectQuery = draft.reminderObjectId ? "" : (draft.reminderObjectQuery || "");
    p.watchAction = draft.watchAction === "unfollow" ? "unfollow" : "follow";
  } else if(draft.action === "publication_judge"){
    if(draft.reqId) p.reqId = draft.reqId;
    p.publicationAction = draft.publicationAction;
    p.publicationMode = draft.publicationMode;
    p.publicationScopeCompletion = draft.publicationScopeCompletion;
    p.publicationScopePubState = draft.publicationScopePubState;
    p.publicationTaskIds = list(draft.publicationTaskIds);
    p.publicationEffectiveOn = draft.publicationEffectiveOn || null;
    p.publicationNote = String(draft.publicationNote || "").trim();
  } else if(draft.action === "set_branch_status"){
    if(draft.reqId) p.reqId = draft.reqId;
    p.branchId = draft.branchId;
    p.branchStatus = draft.branchStatus;
    if((draft.branchNote || "").trim()) p.branchNote = draft.branchNote.trim();
  }
  return p;
}

function confirmDraft(){
  if(!draft || !requestId) return;
  syncDraftState();
  var btn = field("[data-ai-confirm]");
  if(btn && btn.disabled) return;
  var need = draftNeeds();
  if(need.length){ toast("还需要补充：" + need.join("、"), "warn"); return; }

  var label = confirmLabel();
  var action = draft.action;
  var splitFrom = action === "create_task" && draft.fromDemand ? draft.demandId : "";
  /* 确认可能跨重置/新对话/新草稿：只有同一代响应才能改当前卡片与消息。 */
  var seq = chatSeq, rid = requestId, draftSeq = planSeq, sid = sessionId;
  function current(){
    return seq === chatSeq && rid === requestId && draftSeq === planSeq && sid === sessionId && !!draft;
  }
  if(btn){ btn.disabled = true; btn.textContent = "执行中…"; }

  API.post("/api/ai/assistant/tasks/confirm", confirmPayload()).then(function(res){
    if(!current()) return;
    res = res || {};
    clearDraft();
    afterConfirm(action, res);
    if(splitFrom) refreshDemands(splitFrom);
  }).catch(function(ex){
    if(!current()) return;
    if(btn){ btn.disabled = false; btn.textContent = label; }
    appendError((ex && ex.message) || "执行失败，请稍后重试");
    /* 无权或目标不存在时草稿已不可能成功，直接作废；其余（缺原因、状态已变）保留让用户改 */
    if(ex && (ex.code === 403 || ex.code === 404)) clearDraft();
    else syncDraftState();
  });
}

/* 预检只读：按与确认相同的规则算出会改哪些字段，不写库、不消耗额度 */
function previewDraft(){
  if(!draft || !requestId) return;
  syncDraftState();
  var btn = field("[data-ai-preview]");
  if(btn && btn.disabled) return;
  var need = draftNeeds();
  if(need.length){ toast("还需要补充：" + need.join("、"), "warn"); return; }
  var seq = chatSeq, rid = requestId, sid = sessionId;
  if(btn){ btn.disabled = true; btn.textContent = "预检中…"; }
  API.post("/api/ai/assistant/preview", confirmPayload()).then(function(res){
    if(seq !== chatSeq || rid !== requestId || sid !== sessionId) return;
    if(btn){ btn.disabled = false; btn.textContent = "预览变更"; }
    renderPreview(res || {});
  }).catch(function(ex){
    if(seq !== chatSeq || rid !== requestId || sid !== sessionId) return;
    if(btn){ btn.disabled = false; btn.textContent = "预览变更"; }
    var slot = field("[data-ai-preview-slot]");
    if(slot){
      slot.hidden = false;
      slot.innerHTML = '<div class="ai-preview-warn">无法预检：' +
        esc((ex && ex.message) || "请稍后重试") + '</div>';
    }
  });
}

function renderPreview(res){
  var slot = field("[data-ai-preview-slot]");
  if(!slot) return;
  slot.hidden = false;
  var changes = res.changes || [], warnings = res.warnings || [];
  var blocked = res.canExecute === false;
  var html = '<div class="ai-preview-head' + (blocked ? " warn" : "") + '">' +
    esc(res.message || (blocked ? "这次无法执行" : "预检结果")) + '</div>';
  for(var i = 0; i < warnings.length; i++){
    html += '<div class="ai-preview-warn">' + esc(warnings[i]) + '</div>';
  }
  if(changes.length){
    html += '<ul class="ai-preview-list">';
    for(var j = 0; j < changes.length; j++){
      var c = changes[j];
      var before = c.before ? String(c.before) : "";
      var after = c.after ? String(c.after) : "";
      var val = before ? (esc(before) + ' → ' + esc(after)) : esc(after);
      html += '<li><span class="k">' + esc(c.label || c.field || "") + '</span><span class="v">' + val + '</span></li>';
    }
    html += '</ul>';
  } else if(!blocked){
    html += '<div class="ai-preview-empty">没有需要修改的字段。</div>';
  }
  slot.innerHTML = html;
}

function clearPreview(){
  var slot = field("[data-ai-preview-slot]");
  if(slot){ slot.hidden = true; slot.innerHTML = ""; }
}

function afterConfirm(action, res){
  var msg = res.message || "已完成。";
  var links = [];
  if(res.href){
    var hrefLabel = res.href.indexOf("#/board") === 0 ? "打开工作项"
      : res.href.indexOf("#/go?kind=demand") === 0 ? "查看需求"
      : res.href.indexOf("#/go?kind=task") === 0 ? "打开工作项"
      : res.href.indexOf("#/go?kind=doc") === 0 ? "打开文档"
      : res.href.indexOf("#/demands") === 0 ? "查看需求"
      : res.href.indexOf("#/version") === 0 ? "打开版本"
      : res.href.indexOf("#/requirements") === 0 ? "打开文档"
      : res.href.indexOf("#/testcases") === 0 ? (action === "update_case" ? "打开用例" : "打开测试计划")
      : res.href.indexOf("#/gantt") === 0 ? "打开甘特图" : "查看结果";
    links.push({ label: hrefLabel, href: res.href });
  }
  if(res.demandId && (!res.href || res.href.indexOf("#/demands") !== 0)){
    links.push({ label: "查看需求", href: "#/demands?demand=" + encodeURIComponent(res.demandId) });
  } else if(res.taskId && !res.href){
    links.push({ label: "打开工作项", href: "#/board?task=" + encodeURIComponent(res.taskId) });
  }
  appendBot((res.title ? "「" + res.title + "」" : "") + msg, links);
  var successText = {
    create_task: "已创建工作项", create_demand: "需求已提交", demand_action: "需求已更新",
    move_task: "工作项已移动", update_task: "工作项已更新", update_demand: "需求已更新",
    update_doc: "文档已更新", update_case: "用例已更新", update_version: "版本已更新",
    add_subtask: "子任务已新增", add_dependency: "依赖已新增", add_comment: "评论已发表", log_time: "工时已记录",
    create_version: "版本已创建",
    create_test_plan: "已新建测试计划", set_test_plan_status: "计划状态已更新",
    add_test_plan_cases: "用例已带入", assign_test_plan_cases: "用例已分派",
    remove_test_plan_cases: "用例已移出", copy_test_plan: "计划已复制",
    batch_update_tasks: "工作项已批量调整",
    update_version_scope: "版本范围已调整", backfill_version_demands: "需求已补齐",
    attach_version_demands: "需求已关联到版本", attach_demand_tasks: "工作项已补进版本",
    attach_version_cases: "用例已带入测试计划",
    set_reminder: "提醒已设置", watch_object: "关注状态已更新"
  };
  toast(successText[action] || "已完成", "fs");
  if(res.demandId) refreshDemands(res.demandId);
  if(res.taskId || action === "create_task") loadBoard({ silent: true });
  if(action === "create_task") loadReqs();
  if(action === "add_dependency") refreshGanttIfOpen();
  /* 版本页操作完成后就地刷新，避免页签仍显示调整前的范围/需求/测试数据 */
  if(activeView === "version" && (
    action === "update_version_scope" || action === "backfill_version_demands"
    || action === "attach_version_demands" || action === "attach_demand_tasks"
    || action === "attach_version_cases")){
    var vm = viewModule("version");
    if(vm && typeof vm.reload === "function") vm.reload();
  }
  if(action === "move_task" && res.taskId && rt.editingId === res.taskId){
    appendNote("工作项抽屉里显示的状态可能已过期，重新打开即可看到最新状态。");
  }
  if(res.verified === false){
    appendNote(res.verifyNote || "执行已提交，但未能核对结果，请打开目标确认。");
  }
}

/* ==================== 多步计划卡 ====================
   服务端把一句话拆成有序写步骤后才下发；前端只做三件事：
   勾选（含依赖级联）、少量关键字段的行内修改、逐行结果展示。
   权限、可见范围与流转规则全部在服务端复核，这里不自行判断能否执行。 */

function normalizePlan(p){
  var steps = list(p.steps).map(function(s, i){
    return {
      index: typeof s.index === "number" ? s.index : i,
      action: s.action || "",
      label: s.label || "",
      draft: normalizeDraft(s.draft || {}),
      missing: list(s.missing),
      checked: true,
      status: "",
      statusText: "",
      result: null
    };
  });
  /* 服务端没定项目的步骤要一直保留项目行：预选后草稿里已有值，仍应可见可改 */
  for(var k = 0; k < steps.length; k++){
    steps[k].projectSlot = planNeedsProject(steps[k]);
    /* 选定项目后 missing 会被清掉，候选必须提前留一份，否则下拉会退化成「没有可写的项目」 */
    if(steps[k].projectSlot) steps[k].projectOptions = planMissingOptions(steps[k], "reqId");
  }
  return {
    title: p.title || "执行计划", summary: p.summary || "", steps: steps, lastSummary: "",
    runId: p.runId || "", status: p.status || "", cancelRequested: !!p.cancelRequested
  };
}

function planStepByIndex(idx){
  if(!planState) return null;
  for(var i = 0; i < planState.steps.length; i++){
    if(planState.steps[i].index === idx) return planState.steps[i];
  }
  return null;
}

function planMissingOptions(step, fld){
  var ms = step.missing || [];
  for(var i = 0; i < ms.length; i++){
    if(ms[i].field === fld) return ms[i].options || [];
  }
  return [];
}

function planRecommended(step, fld){
  var opts = planMissingOptions(step, fld);
  for(var i = 0; i < opts.length; i++){
    if(opts[i].recommended) return opts[i].value;
  }
  return "";
}

/* 目标候选只认服务端下发的缺失项候选；没有时退回草稿里同名候选 */
function planTargetOptions(step, fld){
  var opts = planMissingOptions(step, fld);
  if(opts.length){
    if(fld === "taskId") return opts.filter(function(o){ return String(o.value).indexOf("dep:") !== 0; });
    if(fld === "dependsOnTaskId") return opts.map(function(o){ return { value:stripDepPrefix(o.value), label:o.label, hint:o.hint }; }).filter(function(o){ return o.value; });
    return opts;
  }
  if(fld === "demandId") return step.draft.demandCandidates;
  if(fld === "dependsOnTaskId") return predecessorCandidates(step.draft);
  return taskCandidates(step.draft);
}

function planNeedsProject(step){
  var d = step.draft;
  if((step.action === "create_task" || step.action === "create_demand" || step.action === "create_version")
    && !d.reqId && !d.fromDemand && !d.bindTask
    && typeof d.reqIdFromStep !== "number" && typeof d.demandIdFromStep !== "number") return true;
  /* 独立发布计划：没有跟随前一步新建版本时，先要确定项目才能解析版本 */
  return step.action === "save_release_plan"
    && typeof d.versionIdFromStep !== "number" && !d.versionId && !d.reqId;
}

/* 服务端对缺失项目 / 目标列给了推荐值时预选，并把预选值作为本次改动提交：
   计划草稿里没有这个值，不提交会在确认时仍被判为缺失。候选同样只来自服务端。 */
function applyPlanDefaults(){
  if(!planState) return;
  for(var i = 0; i < planState.steps.length; i++){
    var step = planState.steps[i], d = step.draft, rec;
    if(planNeedsProject(step) && (rec = planRecommended(step, "reqId"))){
      d.reqId = rec;
      step.reqIdPrefilled = true;
      (planEdits[step.index] || (planEdits[step.index] = {})).reqId = rec;
    }
    if(step.action === "move_task" && !d.targetColumn && (rec = planRecommended(step, "targetColumn"))){
      d.targetColumn = rec;
      (planEdits[step.index] || (planEdits[step.index] = {})).targetColumn = rec;
    }
  }
}

/* 目标类下拉留空时清掉连带字段，避免用旧目标的状态与动作去提交新目标 */
function planClearDemand(step){
  var d = step.draft, bucket = planEdits[step.index];
  d.demandTitle = "";
  d.demandStatus = "";
  d.demandStatusName = "";
  d.demandCloseStage = "";
  d.allowedActions = [];
  d.demandAction = "";
  d.versions = [];
  d.versionId = "";
  d.versionName = "";
  if(bucket){ delete bucket.demandAction; delete bucket.versionId; }
}

function planClearTask(step){
  var d = step.draft;
  d.taskTitle = "";
  d.currentColumn = "";
  d.currentColumnName = "";
}

function planDepsOf(step){
  var d = step.draft, out = [];
  if(typeof d.demandIdFromStep === "number") out.push(d.demandIdFromStep);
  if(typeof d.taskIdFromStep === "number") out.push(d.taskIdFromStep);
  if(typeof d.dependsOnTaskIdFromStep === "number") out.push(d.dependsOnTaskIdFromStep);
  if(typeof d.reqIdFromStep === "number") out.push(d.reqIdFromStep);
  if(typeof d.versionIdFromStep === "number") out.push(d.versionIdFromStep);
  return out;
}

/* 勾选级联：依赖的前序步骤没勾选，本步自动取消；返回 index -> 是否生效 */
function planEffective(){
  var eff = {};
  for(var i = 0; i < planState.steps.length; i++){
    var s = planState.steps[i], on = !!s.checked;
    var deps = planDepsOf(s);
    for(var j = 0; j < deps.length; j++){
      if(!eff[deps[j]]) on = false;
    }
    eff[s.index] = on;
  }
  return eff;
}

/* 与服务端确认时的必填口径一致：缺字段只用于前端提示与按钮禁用，最终由服务端复核 */
function stepNeeds(step){
  var d = step.draft, need = [];
  if(step.action === "query") return need;
  if((step.action === "create_task" || step.action === "update_task") && d.ownerName && !d.ownerUserId) need.push("负责人");
  var fromDemand = d.fromDemand || typeof d.demandIdFromStep === "number";
  var projectFromStep = typeof d.reqIdFromStep === "number" || typeof d.demandIdFromStep === "number";
  if(step.action === "create_task" || step.action === "create_demand"){
    if(!(d.title || "").trim()) need.push(step.action === "create_demand" ? "需求标题" : "标题");
    var bind = step.action === "create_demand" && d.bindTask;
    if(bind && !d.bindTaskId) need.push("要绑定的工作项");
    if(!d.reqId && !fromDemand && !projectFromStep && !bind) need.push("所属项目");
    if(step.action === "create_task" && d.itemType === "bug" && !d.severity) need.push("严重度");
  } else if(step.action === "demand_action"){
    if(!d.demandId && typeof d.demandIdFromStep !== "number") need.push("目标需求");
    if(!d.demandAction) need.push("流转动作");
    else if(NOTE_REQUIRED[d.demandAction] && !(d.note || "").trim()) need.push((ACTION_NAME[d.demandAction] || "") + "原因");
  } else if(step.action === "move_task"){
    if(!d.taskId && typeof d.taskIdFromStep !== "number") need.push("目标工作项");
    if(!d.targetColumn) need.push("目标列");
  } else if(step.action === "update_task"){
    if(!d.taskId && typeof d.taskIdFromStep !== "number") need.push("目标工作项");
    if(!hasUpdateFields(d, "update_task")) need.push("至少一个要更新的字段");
  } else if(step.action === "update_demand"){
    if(!d.demandId && typeof d.demandIdFromStep !== "number") need.push("目标需求");
    if(!hasDemandUpdate(d)) need.push("至少一个要更新的字段");
  } else if(step.action === "add_subtask"){
    if(!d.taskId && typeof d.taskIdFromStep !== "number") need.push("所属工作项");
    if(!(d.title || "").trim()) need.push("子任务标题");
  } else if(step.action === "add_dependency"){
    if(!d.taskId && typeof d.taskIdFromStep !== "number") need.push("后继工作项");
    if(!d.dependsOnTaskId && typeof d.dependsOnTaskIdFromStep !== "number") need.push("前驱工作项");
    if(d.taskId && d.dependsOnTaskId && d.taskId === d.dependsOnTaskId) need.push("不同的前驱工作项");
    if(!isFinite(Number(d.lagDays))) need.push("有效间隔天数");
  } else if(step.action === "add_comment"){
    if(d.commentTargetType === "demand"){
      if(!d.demandId && typeof d.demandIdFromStep !== "number") need.push("评论目标需求");
    } else if(!d.taskId && typeof d.taskIdFromStep !== "number") need.push("评论目标工作项");
    if(!(d.content || "").trim()) need.push("评论内容");
    if(list(d.mentionNames).length && !d.mentionUserIds.length) need.push("提醒成员");
  } else if(step.action === "log_time"){
    if(!d.taskId && typeof d.taskIdFromStep !== "number") need.push("目标工作项");
    if(!d.timeDate || isFutureDate(d.timeDate)) need.push("不晚于今天的实际工作日期");
    if(validMinutes(d.minutes) == null) need.push("1–1440 分钟的工时");
    if(d.forUserName && !d.forUserId) need.push("工时记录人");
  } else if(step.action === "create_version"){
    if(!(d.title || "").trim()) need.push("版本名称");
    if(!d.reqId && !projectFromStep) need.push("所属项目");
    if(!d.targetDate) need.push("目标发布日期");
  } else if(step.action === "save_release_plan"){
    if(typeof d.versionIdFromStep !== "number" && !d.versionId) need.push("目标版本");
    if(!projectFromStep && typeof d.versionIdFromStep !== "number" && !d.reqId && !d.versionId) need.push("所属项目");
    if(d.releasePlanStatus === "completed") need.push("草稿 / 就绪 / 已取消（已完成不可手工设置）");
    if(d.releasePlanStatus === "ready"){
      if(!d.releasePlanPlannedAt) need.push("计划发布时间");
      if(!d.ownerUserId) need.push("计划负责人");
      if(!list(d.releasePlanTaskIds).length && !list(d.releasePlanTaskQueries).length
        && typeof d.versionIdFromStep !== "number") need.push("计划任务范围");
    }
    if(d.releasePlanStatus === "canceled" && !(d.releasePlanReason || "").trim()) need.push("取消原因");
  }
  return need;
}

function planMissingHint(step){
  for(var i = 0; i < (step.missing || []).length; i++){
    if(step.missing[i].hint) return step.missing[i].hint;
  }
  return "";
}

function planSelect(step, field, options, placeholder, disabled){
  var d = step.draft;
  var cur = d[field] == null ? "" : d[field];
  var multi = Array.isArray(cur);
  var found = multi || !cur;
  var html = ['<option value="">' + esc(placeholder) + '</option>'];
  for(var i = 0; i < options.length; i++){
    var o = options[i];
    var on = multi ? cur.indexOf(o.value) >= 0 : o.value === cur;
    if(on) found = true;
    html.push('<option value="' + esc(o.value) + '"' + (on ? " selected" : "") +
      (o.hint ? ' title="' + esc(o.hint) + '"' : "") + '>' + esc(o.label) + '</option>');
  }
  if(!found) d[field] = "";
  /* 人员多选改统一浮层：按钮展示已选摘要，隐藏 select 只作为取值来源，change 仍走 onPlanEdit */
  if(field === "mentionUserIds"){
    return '<div class="ai-people-plan">' +
      aiPeopleButtonHTML('data-ai-plan-people="' + field + '" data-ai-plan-index="' + step.index + '"',
        options, cur || [], placeholder, "点击选择成员") +
      '<select data-ai-plan-edit="' + field + '" data-ai-plan-index="' + step.index + '" multiple hidden>' +
      html.join("") + '</select></div>';
  }
  return '<select data-ai-plan-edit="' + field + '" data-ai-plan-index="' + step.index + '"' +
    (multi ? ' multiple size="3"' : '') + (disabled ? ' disabled' : '') + '>' + html.join("") + '</select>';
}

function planInjectedTarget(step, field, title){
  var d = step.draft;
  var from = field === "dependsOnTaskId" ? d.dependsOnTaskIdFromStep : field === "demandId" ? d.demandIdFromStep : d.taskIdFromStep;
  return '<label class="ai-field"><span>' + esc(field === "dependsOnTaskId" ? "前驱工作项" : field === "demandId" ? "目标需求" : "目标工作项") +
    ' <em>来自第 ' + (from + 1) + ' 步，不可修改</em></span>' +
    '<select disabled data-ai-plan-injected="' + field + '"><option>' + esc(title || "等待前序步骤结果") + '</option></select></label>';
}

function planTargetBox(step, field, title, meta){
  var d = step.draft;
  var canSwap = planTargetOptions(step, field).length > 0;
  return '<div class="ai-target">' +
      '<div class="ai-target-meta">' + meta +
        (canSwap ? '<button class="ai-rebind" type="button" data-ai-plan-rebind="' + field + '"' +
          ' data-ai-plan-index="' + step.index + '">换一个</button>' : "") +
      '</div>' +
      '<div class="ai-target-title">' + esc(title || d[field]) + '</div>' +
    '</div>';
}

function planFieldsHTML(step){
  var d = step.draft, idx = step.index, html = "";
  if(step.action === "query"){
    return '<div class="ai-plan-msg">只读查询；执行后在此显示结果。</div>';
  }
  if(step.action === "create_task" || step.action === "create_demand"){
    html += '<label class="ai-field"><span>标题</span>' +
        '<input type="text" maxlength="60" data-ai-plan-edit="title" data-ai-plan-index="' + idx + '"' +
          ' value="' + esc(d.title) + '" /></label>';
    if(step.projectSlot){
      var projs = step.projectOptions || [];
      html += projs.length
        ? '<label class="ai-field"><span>所属项目</span>' + planSelect(step, "reqId", projs, "请选择项目") + '</label>'
        : '<div class="ai-target"><div class="ai-target-meta">没有可写的项目，无法新建。</div></div>';
    }
    if(step.action === "create_task" && typeof d.demandIdFromStep === "number"){
      html += planInjectedTarget(step, "demandId", d.demandTitle || "第 " + (d.demandIdFromStep + 1) + " 步创建的需求");
    }
    if(step.action === "create_task"){
      html += '<label class="ai-field"><span>负责人 <em>选填</em></span>' +
        planSelect(step, "ownerUserId", d.ownerOptions, "暂不分配") + '</label>';
    }
    if(step.action === "create_task" && d.itemType === "bug"){
      var sevs = SEVERITIES.map(function(s){ return { value: s[0], label: s[1] }; });
      html += '<label class="ai-field"><span>严重度</span>' + planSelect(step, "severity", sevs, "请选择") + '</label>';
    }
    if(step.action === "create_demand"){
      var kinds = ITEM_KINDS.map(function(k){ return { value: k, label: k }; });
      html += '<div class="ai-field-row">' +
          '<label class="ai-field"><span>需求类型</span>' + planSelect(step, "itemKind", kinds, "新功能") + '</label>' +
          '<label class="ai-field"><span>期望日期 <em>选填</em></span>' +
            '<input type="date" data-ai-plan-edit="expectDate" data-ai-plan-index="' + idx + '" value="' + esc(d.expectDate) + '" /></label>' +
        '</div>';
      if(d.bindTask && d.taskCandidates.length){
        html += '<label class="ai-field"><span>绑定工作项</span>' +
            planSelect(step, "bindTaskId", d.taskCandidates, "请选择工作项") + '</label>';
      }
    }
  } else if(step.action === "create_version"){
    html += '<label class="ai-field"><span>版本名称' + (d.titleSuggested ? ' <em>建议，可修改</em>' : '') + '</span>' +
        '<input type="text" maxlength="40" data-ai-plan-edit="title" data-ai-plan-index="' + idx + '"' +
          ' value="' + esc(d.title) + '" placeholder="版本名称" /></label>';
    if(step.projectSlot){
      var vProjs = step.projectOptions || [];
      html += vProjs.length
        ? '<label class="ai-field"><span>所属项目</span>' + planSelect(step, "reqId", vProjs, "请选择项目") + '</label>'
        : '<div class="ai-target"><div class="ai-target-meta">没有可写的项目，无法新建版本。</div></div>';
    } else if(d.projectName){
      html += '<div class="ai-target"><div class="ai-target-meta">所属项目</div>' +
        '<div class="ai-target-title">' + esc(d.projectName) + '</div></div>';
    }
    html += '<label class="ai-field"><span>目标发布日期</span>' +
        '<input type="date" data-ai-plan-edit="targetDate" data-ai-plan-index="' + idx + '"' +
          ' value="' + esc(d.targetDate) + '" /></label>';
  } else if(step.action === "save_release_plan"){
    if(typeof d.versionIdFromStep === "number"){
      html += '<label class="ai-field"><span>目标版本 <em>来自第 ' + (d.versionIdFromStep + 1) + ' 步，不可修改</em></span>' +
        '<select disabled data-ai-plan-injected="versionId"><option>等待前序步骤创建版本</option></select></label>';
    } else if(step.projectSlot){
      var rpProjs = step.projectOptions || [];
      html += rpProjs.length
        ? '<label class="ai-field"><span>所属项目</span>' + planSelect(step, "reqId", rpProjs, "请选择项目") + '</label>'
        : '<div class="ai-target"><div class="ai-target-meta">没有可写的项目，无法创建发布计划。</div></div>';
    } else if(!d.versionId){
      var rpVers = planMissingOptions(step, "versionId");
      html += rpVers.length
        ? '<label class="ai-field"><span>目标版本</span>' + planSelect(step, "versionId", rpVers, "请选择版本") + '</label>'
        : '<div class="ai-target"><div class="ai-target-meta">没有找到匹配的版本，换个名称或先确定项目。</div></div>';
    } else {
      html += '<div class="ai-target"><div class="ai-target-meta">目标版本</div>' +
        '<div class="ai-target-title">' + esc(d.versionTitle || d.versionId) + '</div></div>';
    }
    html += '<label class="ai-field"><span>计划名称 <em>留空默认版本名 + 发布计划</em></span>' +
        '<input type="text" maxlength="80" data-ai-plan-edit="releasePlanName" data-ai-plan-index="' + idx + '"' +
          ' value="' + esc(d.releasePlanName) + '" placeholder="默认：版本名 + 发布计划" /></label>' +
      '<div class="ai-field-row">' +
        '<label class="ai-field"><span>目标状态</span>' +
          planSelect(step, "releasePlanStatus", RP_STATUS_OPTIONS, "默认草稿") + '</label>' +
        '<label class="ai-field"><span>发布环境</span>' +
          planSelect(step, "releasePlanEnvironment", RP_ENV_OPTIONS, "默认生产") + '</label>' +
      '</div>' +
      '<div class="ai-field-row">' +
        '<label class="ai-field"><span>计划发布时间 <em>就绪时必填</em></span>' +
          '<input type="datetime-local" data-ai-plan-edit="releasePlanPlannedAt" data-ai-plan-index="' + idx + '"' +
            ' value="' + esc(localDateTimeInput(d.releasePlanPlannedAt)) + '" /></label>' +
        '<label class="ai-field"><span>覆盖率</span>' +
          planSelect(step, "releasePlanCoverage", RP_COVERAGE_OPTIONS, "默认未知") + '</label>' +
      '</div>' +
      '<label class="ai-field"><span>计划负责人 <em>就绪时必填</em></span>' +
        planSelect(step, "ownerUserId", d.ownerOptions, "暂不指定") + '</label>';
    if(typeof d.versionIdFromStep === "number"){
      html += '<div class="ai-plan-msg">任务范围取第 ' + (d.versionIdFromStep + 1) + ' 步新建版本内的工作项；新版本初始为空，可创建后到版本页补充。</div>';
    } else if(list(d.releasePlanTaskTitles).length){
      html += '<div class="ai-target"><div class="ai-target-meta">计划任务范围（' + d.releasePlanTaskTitles.length + ' 项）</div>' +
        '<div class="ai-target-title">' + esc(d.releasePlanTaskTitles.slice(0, 4).join("、") + (d.releasePlanTaskTitles.length > 4 ? " 等" : "")) + '</div></div>';
    }
    html += '<label class="ai-field"><span>发布说明 <em>选填</em></span>' +
        '<textarea maxlength="2000" data-ai-plan-edit="releasePlanNotes" data-ai-plan-index="' + idx + '" placeholder="发布内容或影响范围">' + esc(d.releasePlanNotes) + '</textarea></label>' +
      '<label class="ai-field"><span>风险说明 <em>选填</em></span>' +
        '<textarea maxlength="1000" data-ai-plan-edit="releasePlanRisks" data-ai-plan-index="' + idx + '" placeholder="已知风险与应对">' + esc(d.releasePlanRisks) + '</textarea></label>' +
      '<label class="ai-field"><span>调整原因 <em>调整就绪计划或取消时必填</em></span>' +
        '<textarea maxlength="500" data-ai-plan-edit="releasePlanReason" data-ai-plan-index="' + idx + '" placeholder="会写入发布计划操作记录">' + esc(d.releasePlanReason) + '</textarea></label>';
  } else if(step.action === "demand_action"){
    if(typeof d.demandIdFromStep !== "number"){
      if(!d.demandId){
        var dems = planTargetOptions(step, "demandId");
        html += dems.length
          ? '<label class="ai-field"><span>目标需求</span>' + planSelect(step, "demandId", dems, "请选择需求") + '</label>'
          : '<div class="ai-target"><div class="ai-target-meta">没有在可见项目里找到匹配的需求，换个标题关键词再说一次。</div></div>';
      } else {
        html += planTargetBox(step, "demandId", d.demandTitle,
          "需求" + (d.demandStatusName ? " · " + esc(d.demandStatusName) : ""));
      }
    } else {
      html += planInjectedTarget(step, "demandId", "第 " + (d.demandIdFromStep + 1) + " 步创建的需求");
    }
    if(d.allowedActions.length){
      html += '<label class="ai-field"><span>流转动作</span>' +
          planSelect(step, "demandAction", d.allowedActions, "请选择动作") + '</label>';
    }
    if(d.demandAction){
      var need = !!NOTE_REQUIRED[d.demandAction];
      html += '<label class="ai-field"><span>' + esc(ACTION_NAME[d.demandAction] || "") + '原因 ' +
          (need ? '<em class="req">必填</em>' : '<em>选填</em>') + '</span>' +
          '<textarea maxlength="500" data-ai-plan-edit="note" data-ai-plan-index="' + idx + '"' +
            ' placeholder="会写入需求的操作记录">' + esc(d.note) + '</textarea></label>';
    }
    if((d.demandAction === "plan" || d.demandAction === "replan") && d.versions.length){
      html += '<label class="ai-field"><span>目标版本</span>' +
          planSelect(step, "versionId", d.versions, "不指定版本") + '</label>';
    }
  } else if(step.action === "update_task"){
    if(typeof d.taskIdFromStep !== "number"){
      if(!d.taskId){
        var updateTasks = planTargetOptions(step, "taskId");
        html += updateTasks.length
          ? '<label class="ai-field"><span>目标工作项</span>' + planSelect(step, "taskId", updateTasks, "请选择工作项") + '</label>'
          : '<div class="ai-target"><div class="ai-target-meta">没有在可见项目里找到匹配的工作项，换个标题关键词再说一次。</div></div>';
      } else {
        html += planTargetBox(step, "taskId", d.taskTitle, "工作项");
      }
    } else {
      html += planInjectedTarget(step, "taskId", "第 " + (d.taskIdFromStep + 1) + " 步创建的工作项");
    }
    var priorities = ["P0", "P1", "P2", "P3"].map(function(p){ return { value:p, label:(PRIO_LABEL[p] || p) }; });
    html += '<div class="ai-field-row">' +
        '<label class="ai-field"><span>负责人</span>' + planSelect(step, "ownerUserId", d.ownerOptions, "不修改") + '</label>' +
        '<label class="ai-field"><span>优先级</span>' + planSelect(step, "priority", priorities, "不修改") + '</label>' +
      '</div>' +
      '<div class="ai-field-row">' +
        '<label class="ai-field"><span>开始日期</span><input type="date" data-ai-plan-edit="startDate" data-ai-plan-index="' + idx + '" value="' + esc(d.startDate) + '" /></label>' +
        '<label class="ai-field"><span>截止日期</span><input type="date" data-ai-plan-edit="dueDate" data-ai-plan-index="' + idx + '" value="' + esc(d.dueDate) + '" /></label>' +
      '</div>' +
      '<label class="ai-field"><span>描述 <em>编辑后留空则清空</em></span><textarea maxlength="2000" data-ai-plan-edit="description" data-ai-plan-index="' + idx + '" placeholder="编辑后留空则清空">' + esc(d.description) + '</textarea></label>';
  } else if(step.action === "move_task"){
    if(typeof d.taskIdFromStep !== "number"){
      if(!d.taskId){
        var tasks = planTargetOptions(step, "taskId");
        html += tasks.length
          ? '<label class="ai-field"><span>目标工作项</span>' + planSelect(step, "taskId", tasks, "请选择工作项") + '</label>'
          : '<div class="ai-target"><div class="ai-target-meta">没有在可见项目里找到匹配的工作项，换个标题关键词再说一次。</div></div>';
      } else {
        html += planTargetBox(step, "taskId", d.taskTitle,
          "工作项" + (d.currentColumnName ? " · " + esc(d.currentColumnName) : ""));
      }
    } else {
      html += planInjectedTarget(step, "taskId", "第 " + (d.taskIdFromStep + 1) + " 步创建的工作项");
    }
    var cols = d.columns.filter(function(c){ return !d.currentColumn || c.value !== d.currentColumn; });
    if(cols.length){
      html += '<label class="ai-field"><span>移到</span>' + planSelect(step, "targetColumn", cols, "请选择目标列") + '</label>';
    }
    html += '<label class="ai-field"><span>说明 <em>选填，部分流转规则要求填写</em></span>' +
        '<textarea maxlength="500" data-ai-plan-edit="note" data-ai-plan-index="' + idx + '"' +
          ' placeholder="会写入工作项的操作记录">' + esc(d.reason) + '</textarea></label>';
  } else if(step.action === "update_demand"){
    if(typeof d.demandIdFromStep !== "number"){
      if(!d.demandId){
        var updateDems = planTargetOptions(step, "demandId");
        html += updateDems.length
          ? '<label class="ai-field"><span>目标需求</span>' + planSelect(step, "demandId", updateDems, "请选择需求") + '</label>'
          : '<div class="ai-target"><div class="ai-target-meta">没有找到匹配的需求，请补充标题关键词。</div></div>';
      } else {
        html += planTargetBox(step, "demandId", d.demandTitle, "需求");
      }
    } else {
      html += planInjectedTarget(step, "demandId", "第 " + (d.demandIdFromStep + 1) + " 步创建的需求");
    }
    html += '<label class="ai-field"><span>需求标题 <em>留空则不修改</em></span><input maxlength="80" data-ai-plan-edit="title" data-ai-plan-index="' + idx + '" value="' + esc(d.title) + '" placeholder="不修改" /></label>' +
      '<label class="ai-field"><span>需求说明 <em>编辑后留空则清空</em></span><textarea maxlength="2000" data-ai-plan-edit="description" data-ai-plan-index="' + idx + '" placeholder="编辑后留空则清空">' + esc(d.description) + '</textarea></label>' +
      '<label class="ai-field"><span>验收标准 <em>编辑后留空则清空</em></span><textarea maxlength="2000" data-ai-plan-edit="acceptText" data-ai-plan-index="' + idx + '" placeholder="编辑后留空则清空">' + esc(d.acceptText) + '</textarea></label>' +
      '<div class="ai-field-row"><label class="ai-field"><span>需求来源 <em>选填</em></span><input maxlength="40" data-ai-plan-edit="source" data-ai-plan-index="' + idx + '" value="' + esc(d.source) + '" /></label>' +
        '<label class="ai-field"><span>需求类型</span>' + planSelect(step, "itemKind", ITEM_KINDS.map(function(k){ return { value:k, label:k }; }), "不修改") + '</label></div>' +
      '<div class="ai-field-row"><label class="ai-field"><span>优先级</span>' + planSelect(step, "priority", ["P0", "P1", "P2", "P3"].map(function(p){ return { value:p, label:PRIO_LABEL[p] }; }), "不修改") + '</label>' +
        '<label class="ai-field"><span>期望日期</span><input type="date" data-ai-plan-edit="expectDate" data-ai-plan-index="' + idx + '" value="' + esc(d.expectDate) + '" /></label></div>' +
      '<div class="ai-field-row"><label class="ai-field"><span>计划开始</span><input type="date" data-ai-plan-edit="plannedStart" data-ai-plan-index="' + idx + '" value="' + esc(d.plannedStart) + '" /></label>' +
        '<label class="ai-field"><span>计划结束</span><input type="date" data-ai-plan-edit="plannedEnd" data-ai-plan-index="' + idx + '" value="' + esc(d.plannedEnd) + '" /></label></div>';
  } else if(step.action === "add_subtask"){
    html += planTaskTargetField(step);
    html += '<label class="ai-field"><span>子任务标题</span><input maxlength="60" data-ai-plan-edit="title" data-ai-plan-index="' + idx + '" value="' + esc(d.title) + '" /></label>';
  } else if(step.action === "add_dependency"){
    html += planTaskTargetField(step, "后继工作项");
    if(typeof d.dependsOnTaskIdFromStep !== "number"){
      if(!d.dependsOnTaskId){
        var predecessors = planTargetOptions(step, "dependsOnTaskId");
        html += predecessors.length
          ? '<label class="ai-field"><span>前驱工作项</span>' + planSelect(step, "dependsOnTaskId", predecessors, "请选择前驱工作项") + '</label>'
          : '<div class="ai-target"><div class="ai-target-meta">没有找到匹配的前驱工作项。</div></div>';
      } else {
        html += planTargetBox(step, "dependsOnTaskId", d.dependsOnTaskTitle, "前驱工作项");
      }
    } else {
      html += planInjectedTarget(step, "dependsOnTaskId", "第 " + (d.dependsOnTaskIdFromStep + 1) + " 步创建的工作项");
    }
    html += '<div class="ai-field-row"><label class="ai-field"><span>依赖类型</span>' + planSelect(step, "dependencyType", DEP_TYPES, "FS") + '</label>' +
      '<label class="ai-field"><span>间隔天数</span><input type="number" step="1" data-ai-plan-edit="lagDays" data-ai-plan-index="' + idx + '" value="' + esc(d.lagDays) + '" /></label></div>';
  } else if(step.action === "add_comment"){
    var commentTargetLocked = typeof d.demandIdFromStep === "number" || typeof d.taskIdFromStep === "number";
    html += '<label class="ai-field"><span>评论目标</span>' +
      planSelect(step, "commentTargetType", COMMENT_TARGETS, "task", commentTargetLocked) + '</label>';
    if(d.commentTargetType === "demand"){
      if(typeof d.demandIdFromStep !== "number"){
        if(!d.demandId){
          var commentDems = planTargetOptions(step, "demandId");
          html += commentDems.length
            ? '<label class="ai-field"><span>目标需求</span>' + planSelect(step, "demandId", commentDems, "请选择需求") + '</label>'
            : '<div class="ai-target"><div class="ai-target-meta">没有找到匹配的需求。</div></div>';
        } else html += planTargetBox(step, "demandId", d.demandTitle, "需求");
      } else html += planInjectedTarget(step, "demandId", "第 " + (d.demandIdFromStep + 1) + " 步创建的需求");
    } else {
      html += planTaskTargetField(step);
    }
    html += '<label class="ai-field"><span>评论内容</span><textarea maxlength="500" data-ai-plan-edit="content" data-ai-plan-index="' + idx + '">' + esc(d.content) + '</textarea></label>' +
      '<label class="ai-field"><span>提醒成员 <em>选填，仅从空间成员选择</em></span>' + planSelect(step, "mentionUserIds", d.mentionOptions, "不提醒") + '</label>';
  } else if(step.action === "log_time"){
    html += planTaskTargetField(step);
    html += '<div class="ai-field-row"><label class="ai-field"><span>实际工作日期</span><input type="date" max="' + todayText() + '" data-ai-plan-edit="timeDate" data-ai-plan-index="' + idx + '" value="' + esc(d.timeDate) + '" /></label>' +
      '<label class="ai-field"><span>工时（分钟）</span><input type="number" min="1" max="1440" step="1" data-ai-plan-edit="minutes" data-ai-plan-index="' + idx + '" value="' + esc(d.minutes == null ? "" : d.minutes) + '" placeholder="1–1440" /></label></div>' +
      '<label class="ai-field"><span>记录人</span>' + planSelect(step, "forUserId", d.mentionOptions, "不修改") + '</label>' +
      '<label class="ai-field"><span>工时说明 <em>选填</em></span><input maxlength="200" data-ai-plan-edit="timeNote" data-ai-plan-index="' + idx + '" value="' + esc(d.timeNote) + '" /></label>' +
      '<div class="ai-plan-msg" data-ai-time-warning' + (isFutureDate(d.timeDate) ? '' : ' hidden') + '>补记日期不能晚于今天，请选择今天或更早日期。</div>';
  }
  return html;
}

function planTaskTargetField(step, label){
  var d = step.draft;
  if(typeof d.taskIdFromStep === "number") return planInjectedTarget(step, "taskId", "第 " + (d.taskIdFromStep + 1) + " 步创建的工作项");
  if(d.taskId) return planTargetBox(step, "taskId", d.taskTitle, label || "工作项");
  var tasks = planTargetOptions(step, "taskId");
  return tasks.length
    ? '<label class="ai-field"><span>' + esc(label || "目标工作项") + '</span>' + planSelect(step, "taskId", tasks, "请选择工作项") + '</label>'
    : '<div class="ai-target"><div class="ai-target-meta">没有找到匹配的工作项。</div></div>';
}

function planStepHTML(step, eff){
  var deps = planDepsOf(step);
  /* 依赖没生效才强制禁用；自己主动取消的步骤仍可再次勾回 */
  var blockedByDep = false;
  for(var di = 0; di < deps.length; di++){
    if(!eff[deps[di]]){ blockedByDep = true; break; }
  }
  var on = !!step.checked && !blockedByDep;
  var off = !on;
  var running = step.status === "running";
  var cls = "ai-plan-step" + (off ? " off" : "") + (step.status ? " st-" + step.status : "");
  var lock = blockedByDep || running || planRunning || planRevising || step.status === "ok";
  var badge = "";
  if(running) badge = '<span class="ai-plan-badge">执行中…</span>';
  else if(step.status === "ok") badge = '<span class="ai-plan-badge ok">已完成</span>';
  else if(step.status === "failed") badge = '<span class="ai-plan-badge failed">未完成</span>';
  else if(step.status === "skipped") badge = '<span class="ai-plan-badge">已跳过</span>';

  var meta = "";
  if(deps.length){
    var nums = deps.map(function(i){ return i + 1; });
    meta += '<div class="ai-plan-dep">依赖第 ' + nums.join("、") + ' 步' +
      (blockedByDep ? " · 前序步骤已取消，本步暂不执行" : "") + '</div>';
  }
  if(step.status === "failed" || step.status === "skipped"){
    meta += '<div class="ai-plan-msg">' + esc(step.statusText || "") + '</div>';
    if(step.status === "failed"){
      meta += '<button class="ai-rebind" type="button" data-ai-plan-revise="' + step.index + '"' +
        (planRevising ? " disabled" : "") + '>让助手修正</button>';
    }
  } else if(step.status === "ok"){
    var href = step.result && step.result.href
      ? '<button class="ai-rebind" type="button" data-ai-href="' + esc(step.result.href) + '">' +
          (step.result.kind === "demand" ? "查看需求"
            : step.result.kind === "release_plan" ? "查看发布计划"
            : step.result.kind === "version" ? "查看版本" : "打开工作项") + '</button>' : "";
    meta += '<div class="ai-plan-msg ok">' + esc(step.statusText || "已完成") + href + '</div>';
    if(step.result && step.result.verified === false){
      meta += '<div class="ai-plan-msg warn">' +
        esc(step.result.verifyNote || "已提交，但未能核对结果，请打开目标确认。") + '</div>';
    }
  } else if(!off && !planRunning){
    var miss = planMissingHint(step);
    if(miss) meta += '<div class="ai-plan-msg">' + esc(miss) + '</div>';
  }
  return '<div class="' + cls + '" data-ai-plan-step="' + step.index + '">' +
      '<label class="ai-plan-row">' +
        '<input type="checkbox" data-ai-plan-check="' + step.index + '"' +
          (off ? "" : " checked") + (lock ? " disabled" : "") + ' />' +
        '<span class="ai-plan-label">' + esc(step.label || ("第 " + (step.index + 1) + " 步")) + '</span>' + badge +
      '</label>' + meta + (lock ? "" : planFieldsHTML(step)) +
    '</div>';
}

function planFootHTML(){
  var total = planState.steps.length, done = 0, failed = 0;
  for(var i = 0; i < planState.steps.length; i++){
    var st = planState.steps[i].status;
    if(st === "ok" || st === "skipped") done++;
    if(st === "failed") failed++;
  }
  if(planRevising){
    return '<button class="btn sm primary" type="button" disabled>正在整理修正计划…</button>';
  }
  if(planRunning || planRunStatus === "running" || planRunStatus === "queued"){
    var stateText = planCancelRequested ? "已请求取消…" :
      (planRunStatus === "queued" ? "后台等待执行…" : "执行中…");
    return '<button class="btn sm" type="button" disabled>' + stateText + '</button>' +
      '<button class="btn sm" type="button" data-ai-plan-cancel' + (planCanceling || planCancelRequested ? " disabled" : "") + '>取消执行</button>';
  }
  /* 发布计划等必须逐项确认的步骤不能转后台，服务端也会拒绝，这里先不展示入口 */
  var queueNeedsConfirm = false;
  for(var qi = 0; qi < planState.steps.length; qi++){
    if(planState.steps[qi].action === "save_release_plan"){ queueNeedsConfirm = true; break; }
  }
  var queueBtn = queueNeedsConfirm ? "" : '<button class="btn sm" type="button" data-ai-plan-queue>后台执行</button>';
  if(planRunStatus === "canceled"){
    return '<span class="foot-note">已取消执行</span><button class="btn sm primary" type="button" data-ai-plan-discard>关闭</button>';
  }
  if(failed > 0){
    return '<button class="btn sm" type="button" data-ai-plan-discard>关闭</button>' + queueBtn +
      '<button class="btn sm primary" type="button" data-ai-plan-retry>重新执行未完成步骤</button>';
  }
  if(done === total){
    return '<button class="btn sm primary" type="button" data-ai-plan-discard>完成</button>';
  }
  return '<button class="btn sm" type="button" data-ai-plan-discard>放弃</button>' + queueBtn +
    '<button class="btn sm primary" type="button" data-ai-plan-confirm>执行 ' + planPendingCount() + ' 步</button>';
}

function planPendingCount(eff){
  eff = eff || planEffective();
  var n = 0;
  for(var i = 0; i < planState.steps.length; i++){
    var s = planState.steps[i];
    if(eff[s.index] && s.status !== "ok") n++;
  }
  return n;
}

function renderPlan(){
  if(!planState || !planRequestId){ clearDraft(); return; }
  var eff = planEffective();
  var html = "";
  for(var i = 0; i < planState.steps.length; i++){
    html += planStepHTML(planState.steps[i], eff);
  }
  var slot = els.draftSlot;
  slot.hidden = false;
  slot.innerHTML =
    '<div class="ai-draft-card ai-plan-card">' +
      '<div class="ai-draft-head">' + icon("checklist", 14) +
        '<span>' + esc(planState.title) + ' · ' + planState.steps.length + ' 步</span>' +
        '<button class="ai-icon-btn" type="button" data-ai-plan-discard aria-label="关闭计划">' + icon("close", 14) + '</button>' +
      '</div>' +
      (planState.summary ? '<div class="ai-plan-summary">' + esc(planState.summary) + '</div>' : "") +
      '<div class="ai-plan-steps">' + html + '</div>' +
      '<div class="ai-draft-note" data-ai-plan-hint></div>' +
      '<div class="ai-draft-foot">' + planFootHTML() + '</div>' +
    '</div>';
  syncPlanState();
}

/* 只刷新按钮与提示，避免输入标题时整卡重绘丢焦点 */
function syncPlanState(){
  if(!planState) return;
  var eff = planEffective(), needs = [];
  for(var i = 0; i < planState.steps.length; i++){
    var s = planState.steps[i];
    if(!eff[s.index] || s.status === "ok" || s.status === "skipped") continue;
    var n = stepNeeds(s);
    if(n.length) needs.push("第 " + (i + 1) + " 步：" + n.join("、"));
  }
  var blocked = needs.length > 0;
  var pending = planPendingCount(eff);
  var btn = field("[data-ai-plan-confirm]");
  if(btn){
    btn.disabled = blocked || planRunning || pending === 0;
    btn.textContent = "执行 " + pending + " 步";
  }
  var retry = field("[data-ai-plan-retry]");
  if(retry) retry.disabled = blocked || planRunning || pending === 0;
  var queue = field("[data-ai-plan-queue]");
  if(queue) queue.disabled = blocked || planRunning || pending === 0;
  var hint = field("[data-ai-plan-hint]");
  Array.prototype.slice.call(els.draftSlot.querySelectorAll("[data-ai-time-warning]")).forEach(function(el){
    var step = planStepByIndex(Number(el.closest(".ai-plan-step").getAttribute("data-ai-plan-step")));
    el.hidden = !step || !isFutureDate(step.draft.timeDate);
  });
  if(hint){
    if(planRevising) hint.textContent = "正在根据失败原因整理新计划，请稍候。";
    else if(planRunning) hint.textContent = "正在按顺序执行；每步独立校验权限与状态，失败会停止后续步骤。";
    else if(planRunStatus === "queued") hint.textContent = "已提交后台队列；只有 auto 授权覆盖的动作才会真正执行，可随时取消。";
    else if(planRunStatus === "running") hint.textContent = "计划正在执行，可请求取消；当前步骤完成后停止后续步骤。";
    else if(needs.length) hint.textContent = "还需要补充 —— " + needs.join("；");
    else if(planState.lastSummary) hint.textContent = planState.lastSummary;
    else hint.textContent = "确认后按顺序执行，每步独立校验；失败即停止后续，已完成的步骤不会回滚。后台执行仅对 auto 授权动作生效。";
  }
}

function onPlanChange(e){
  var cb = e.target.closest("[data-ai-plan-check]");
  if(cb){
    if(!planState || planRunning) return;
    var step = planStepByIndex(Number(cb.getAttribute("data-ai-plan-check")));
    if(step && step.status !== "ok"){ step.checked = cb.checked; renderPlan(); persistSession(); }
    return;
  }
  onPlanEdit(e);
}

/* 目标补选只记相对服务端草稿的差异；项目 / 目标列的预选值必须一直随确认提交 */
function planRecordEdit(step, f, val){
  var d = step.draft;
  var orig = (f === "note" && step.action === "move_task" ? d.reason : d[f]);
  if(orig == null) orig = "";
  var bucket = planEdits[step.index] || (planEdits[step.index] = {});
  var keepDefault = f === "reqId" && step.reqIdPrefilled && val;
  var same = Array.isArray(val) || Array.isArray(orig) ? JSON.stringify(val) === JSON.stringify(orig) : String(val) === String(orig);
  if(Array.isArray(val)){ if(same && !keepDefault) delete bucket[f]; else bucket[f] = val; }
  else if(!val && (f === "reqId" || f === "demandId" || f === "taskId" || f === "dependsOnTaskId")) delete bucket[f];
  else if(same && !keepDefault) delete bucket[f];
  else bucket[f] = val;
}

function onPlanEdit(e){
  var el = e.target.closest("[data-ai-plan-edit]");
  if(!el || !planState || planRunning) return;
  var step = planStepByIndex(Number(el.getAttribute("data-ai-plan-index")));
  if(!step || step.status === "ok") return;
  var f = el.getAttribute("data-ai-plan-edit");
  var val = el.value;
  if(f === "title" && step.action === "create_version"){
    step.draft.titleSuggested = false;
    dropSuggestionBadge(el);
  }
  if(f === "commentTargetType" && (typeof step.draft.demandIdFromStep === "number" || typeof step.draft.taskIdFromStep === "number")) return;
  if(f === "mentionUserIds"){
    val = Array.prototype.slice.call(el.selectedOptions).map(function(o){ return o.value; });
  }
  if(f === "lagDays") val = val === "" ? 0 : Number(val);
  if(f === "minutes") val = val === "" ? null : Number(val);
  var updateField = step.action === "update_task"
    ? ["ownerUserId", "priority", "startDate", "dueDate", "description"].indexOf(f) >= 0
    : step.action === "update_demand" && ["title", "description", "acceptText", "source", "itemKind", "priority", "expectDate", "plannedStart", "plannedEnd"].indexOf(f) >= 0;
  if(updateField){
    var cleared = list(step.draft.clearFields).filter(function(name){ return name !== f; });
    if(!val) cleared.push(f);
    step.draft.clearFields = cleared;
  }
  planRecordEdit(step, f, val);
  if(updateField){
    var bucket = planEdits[step.index] || (planEdits[step.index] = {});
    bucket.clearFields = cleared;
    if(!cleared.length && Object.keys(bucket).length === 1) delete planEdits[step.index];
  }
  if(f === "ownerUserId"){
    step.draft.ownerName = val ? ownerLabel(step.draft.ownerOptions, val) : "";
    step.missing = (step.missing || []).filter(function(m){ return m.field !== "ownerUserId"; });
  }
  if(f === "forUserId") step.draft.forUserName = val ? ownerLabel(step.draft.mentionOptions, val) : "";
  if(f === "mentionUserIds") step.draft.mentionNames = [];
  if(f === "commentTargetType"){
    step.draft.commentTargetType = val;
    step.draft.demandId = ""; step.draft.taskId = "";
    if(planEdits[step.index]){ delete planEdits[step.index].demandId; delete planEdits[step.index].taskId; }
  }
  if(f === "note" && step.action === "move_task") step.draft.reason = val; else step.draft[f] = val;
  if(f === "reqId" && val){
    step.missing = (step.missing || []).filter(function(m){ return m.field !== "reqId"; });
  } else if(f === "demandId" && !val){
    planClearDemand(step);
  } else if(f === "taskId" && !val){
    planClearTask(step);
  }
  /* 下拉会改变卡片结构（目标块、原因必填、版本下拉、禁用原因），整卡重绘 */
  if(el.tagName === "SELECT"){
    renderPlan();
    if(f === "demandId" && val) planLoadDemand(step, val);
    else if(f === "taskId" && val) planPickTask(step, val);
  } else {
    syncPlanState();
  }
  persistSession();
}

/* 补选需求后按与服务端相同的口径预览可执行动作；确认时仍由服务端按最新状态与权限复核 */
function planLoadDemand(step, id){
  API.get("/api/demands/" + encodeURIComponent(id)).then(function(d){
    if(!planState || planRunning) return;
    var cur = planStepByIndex(step.index);
    if(!cur || cur.action !== "demand_action" || cur.draft.demandId !== id) return;
    var canWrite = writableProjects().some(function(p){ return p.id === d.reqId; });
    var acts = previewDemandActions(d.status, d.closeReason, canWrite, !!d.canSchedule);
    cur.draft.demandTitle = d.title || "";
    cur.draft.demandStatus = d.status;
    cur.draft.demandStatusName = STATUS_NAME[d.status] || d.status || "";
    cur.draft.demandCloseStage = d.closeStage || "";
    cur.draft.allowedActions = acts.map(function(a){ return { value: a, label: ACTION_NAME[a] }; });
    if(acts.indexOf(cur.draft.demandAction) < 0) cur.draft.demandAction = "";
    cur.draft.versions = [];
    cur.draft.versionId = "";
    cur.draft.versionName = d.versionName || "";
    cur.missing = (cur.missing || []).filter(function(m){ return m.field !== "demandId"; });
    var bucket = planEdits[cur.index];
    if(bucket){
      if(cur.draft.demandAction !== bucket.demandAction) delete bucket.demandAction;
      if(!cur.draft.versionId) delete bucket.versionId;
    }
    renderPlan();
    if(acts.indexOf("plan") >= 0 || acts.indexOf("replan") >= 0) planLoadVersions(cur, d);
  }).catch(function(ex){
    appendError((ex && ex.message) || "需求不存在或无权查看");
    var cur = planState && planStepByIndex(step.index);
    if(!cur || cur.draft.demandId !== id) return;
    /* 取不到就退回未选状态，不把不可见 id 留在卡片里 */
    cur.draft.demandId = "";
    planClearDemand(cur);
    if(planEdits[cur.index]) delete planEdits[cur.index].demandId;
    renderPlan();
  });
}

function planLoadVersions(step, d){
  API.get("/api/versions", { reqId: d.reqId, includeCovering: 1 }).then(function(list){
    var cur = planState && planStepByIndex(step.index);
    if(!cur || cur.draft.demandId !== d.id) return;
    cur.draft.versions = (list || []).filter(function(v){ return v.status !== "released" && !v.releasedAt; })
      .map(function(v){ return { value: v.id, label: v.name }; });
    renderPlan();
  }).catch(function(){ /* 版本取不到时仍可不指定版本确认 */ });
}

function planPickTask(step, id){
  var cands = planTargetOptions(step, "taskId");
  for(var i = 0; i < cands.length; i++){
    if(cands[i].value === id){ step.draft.taskTitle = cands[i].label; break; }
  }
  step.missing = (step.missing || []).filter(function(m){ return m.field !== "taskId"; });
  renderPlan();
}

function planRebind(step, field){
  var d = step.draft, bucket = planEdits[step.index];
  if(field === "demandId"){
    d.demandId = "";
    planClearDemand(step);
    if(bucket) delete bucket.demandId;
  } else if(field === "dependsOnTaskId"){
    d.dependsOnTaskId = "";
    d.dependsOnTaskTitle = "";
    if(bucket) delete bucket.dependsOnTaskId;
  } else if(field === "taskId"){
    d.taskId = "";
    planClearTask(step);
    if(bucket) delete bucket.taskId;
  } else {
    d.reqId = "";
    if(bucket) delete bucket.reqId;
  }
  renderPlan();
}

function planRebindByEl(el){
  if(!planState || planRunning) return;
  var step = planStepByIndex(Number(el.getAttribute("data-ai-plan-index")));
  if(!step || step.status === "ok") return;
  planRebind(step, el.getAttribute("data-ai-plan-rebind"));
}

function executePlan(background){
  if(!planState || !planRequestId || planRunning || planRevising) return;
  var eff = planEffective(), skip = [], running = 0;
  for(var i = 0; i < planState.steps.length; i++){
    var s = planState.steps[i];
    if(!eff[s.index] || s.status === "ok") skip.push(s.index);
    else if(!background) s.status = "running";
    if(s.status === "running") running++;
  }
  if(!background && !running){
    toast("请至少勾选一步再执行", "warn");
    renderPlan();
    return;
  }
  var steps = [];
  for(var k in planEdits){
    if(!Object.prototype.hasOwnProperty.call(planEdits, k)) continue;
    var fields = planEdits[k];
    if(!fields || !Object.keys(fields).length) continue;
    var stepIdx = Number(k), rpStep = planStepByIndex(stepIdx);
    var edit = { index: stepIdx };
    for(var f in fields){
      if(!Object.prototype.hasOwnProperty.call(fields, f)) continue;
      /* 清空字段不传空串：由 clearFields 表达，避免日期解析或默认值把空串变成新值 */
      if(!fields[f] && !Array.isArray(fields[f]) && f !== "lagDays") continue;
      if(f === "minutes" && validMinutes(fields[f]) == null) continue;
      /* 发布计划名称与调整原因在行内用专名字段，提交时落到通用 title / note */
      var out = f;
      if(rpStep && rpStep.action === "save_release_plan"){
        if(f === "releasePlanName") out = "title";
        else if(f === "releasePlanReason") out = "note";
      }
      edit[out] = fields[f];
    }
    if(Object.keys(edit).length > 1) steps.push(edit);
  }
  var body = { requestId: planRequestId, skip: skip, steps: steps };
  if(background) body.background = true;
  var seq = ++planSeq;
  planRunning = !background;
  planRunId = planRequestId;
  planRunStatus = background ? "queued" : "running";
  planCancelRequested = false;
  planCanceling = false;
  renderPlan();
  /* 首事件/队列响应到达前就落盘，刷新后才能恢复 running/queued 并继续轮询。 */
  persistSession();
  if(background){
    API.post("/api/ai/assistant/plans/" + encodeURIComponent(planRunId) + "/queue", body).then(function(res){
      if(seq !== planSeq || !planState) return;
      applyPlanResults(res || {});
    }).catch(function(ex){
      if(seq !== planSeq || !planState) return;
      recoverPlanStatus(seq, (ex && ex.message) || "后台执行提交失败，请稍后重试");
    });
    return;
  }
  /* 只有明确不支持流式时才回退确认接口；已开始执行后的断线先查服务端状态，避免重复触发失败步骤。 */
  streamPlan(body, function(row){
    if(seq !== planSeq || !planState) return;
    applyPlanStepRow(row);
    renderPlan();
    persistSession();
  }).then(function(res){
    if(seq !== planSeq || !planState) return;
    applyPlanResults(res || {});
  }).catch(function(ex){
    if(seq !== planSeq || !planState) return;
    if(!ex || !ex.streamUnavailable){ recoverPlanStatus(seq, (ex && ex.message) || "执行状态暂时无法确认"); return; }
    API.post("/api/ai/assistant/plans/confirm", body).then(function(res){
      if(seq !== planSeq || !planState) return;
      applyPlanResults(res || {});
    }).catch(function(confirmError){
      if(seq !== planSeq || !planState) return;
      recoverPlanStatus(seq, (confirmError && confirmError.message) || "执行失败，请稍后重试");
    });
  });
}

function recoverPlanStatus(seq, message){
  API.get("/api/ai/assistant/plans/" + encodeURIComponent(planRunId || planRequestId)).then(function(res){
    if(seq !== planSeq || !planState) return;
    if(res && res.status === "draft"){
      planRunning = false;
      planRunStatus = "draft";
      for(var i = 0; i < planState.steps.length; i++){
        if(planState.steps[i].status === "running") planState.steps[i].status = "";
      }
      renderPlan();
      persistSession();
      if(message) appendError(message);
      return;
    }
    applyPlanResults(res || {});
  }).catch(function(ex){
    if(seq !== planSeq || !planState) return;
    if(ex && ex.code === 404){
      appendError("计划已过期，请重新描述一次要做的操作");
      clearDraft();
      persistSession();
      return;
    }
    planRunning = planRunStatus === "running";
    planRunStatus = "running";
    renderPlan();
    persistSession();
    schedulePlanPoll();
    appendError("暂时无法确认执行状态，正在重试；请勿重复提交。");
  });
}

/* 与聊天 SSE 使用同一套 API 根路径、workspace 与 CSRF 约定 */
function streamPlan(body, onStep){
  if(!window.fetch || !window.ReadableStream || !window.TextDecoder){
    var unsupported = new Error("当前浏览器不支持流式执行");
    unsupported.streamUnavailable = true;
    return Promise.reject(unsupported);
  }
  var url = API.url("/api/ai/assistant/plans/" + encodeURIComponent(body.requestId) + "/stream");
  var ws = window.CURRENT_WORKSPACE;
  if(ws) url += (url.indexOf("?") === -1 ? "?" : "&") + "workspace=" + encodeURIComponent(ws);
  var headers = {
    "Content-Type": "application/json;charset=UTF-8",
    "Accept": "text/event-stream",
    "X-XSRF-TOKEN": csrfCookie(),
    "X-Client-Id": window.DS_CLIENT_ID || ""
  };
  return fetch(url, {
    method: "POST", credentials: "same-origin", headers: headers, body: JSON.stringify(body)
  }).then(function(res){
    if(res.status === 401){
      window.location.href = API.loginUrl;
      throw new Error("未登录或登录已过期");
    }
    var ct = res.headers.get("Content-Type") || "";
    if(!res.ok || ct.indexOf("text/event-stream") < 0){
      var unavailable = new Error("流式执行不可用");
      unavailable.code = res.status;
      unavailable.streamUnavailable = res.status === 404 || res.status === 405;
      throw unavailable;
    }
    var reader = res.body.getReader(), dec = new TextDecoder(), buf = "";
    function consume(block){
      var ev = parseSse(block);
      if(!ev) return null;
      if(ev.event === "step"){
        var row = safeJson(ev.data);
        if(row) onStep(row);
      } else if(ev.event === "final"){
        return safeJson(ev.data);
      } else if(ev.event === "error"){
        var err = safeJson(ev.data) || {};
        var failure = new Error(err.message || "计划执行失败");
        failure.code = err.code;
        failure.serverEvent = true;
        throw failure;
      }
      return null;
    }
    function read(){
      return reader.read().then(function(chunk){
        if(chunk.done){
          buf += dec.decode();
          if(buf.trim()){
            var last = consume(buf.replace(/\r\n/g, "\n"));
            if(last) return last;
          }
          throw new Error("流式执行被中断");
        }
        buf += dec.decode(chunk.value, { stream: true }).replace(/\r\n/g, "\n");
        var idx;
        while((idx = buf.indexOf("\n\n")) >= 0){
          var block = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          var result = consume(block);
          if(result) return result;
        }
        return read();
      });
    }
    return read();
  });
}

function applyPlanStepRow(row){
  var step = planStepByIndex(typeof row.stepNo === "number" ? row.stepNo : -1);
  if(!step) return;
  var status = row.status || "";
  step.status = status === "pending" ? "" : status;
  step.statusText = row.message || "";
  step.result = row.resultJson ? safeJson(row.resultJson) : null;
}

function cancelPlan(){
  if(!planRunId || planCanceling || planCancelRequested) return;
  if(!planRunning && planRunStatus !== "running" && planRunStatus !== "queued") return;
  var seq = planSeq;
  planCanceling = true;
  renderPlan();
  API.post("/api/ai/assistant/plans/" + encodeURIComponent(planRunId) + "/cancel", {}).then(function(res){
    if(seq !== planSeq || !planState) return;
    planCanceling = false;
    applyPlanResults(res || {});
  }).catch(function(ex){
    if(seq !== planSeq || !planState) return;
    planCanceling = false;
    renderPlan();
    appendError((ex && ex.message) || "取消失败，请稍后重试");
  });
}

function revisePlan(btn){
  if(!planState || !planRunId || planRevising || planRunning) return;
  var index = Number(btn.getAttribute("data-ai-plan-revise"));
  var step = planStepByIndex(index);
  if(!step || step.status !== "failed") return;
  var seq = planSeq;
  var succeeded = [];
  planState.steps.forEach(function(s){
    if(s.status === "ok") succeeded.push({ index: s.index, statusText: s.statusText, result: s.result });
  });
  UI.showPrompt({
    title: "让助手修正计划",
    desc: "失败原因：" + (step.statusText || "未知") + "。只修正失败及后续步骤，已成功步骤不会重复执行。",
    label: "希望怎么改", placeholder: "例如：改用另一个工作项，或先补齐缺少的字段",
    maxLength: 1000, multiline: true, required: true, okText: "生成修正计划"
  }).then(function(feedback){
    if(!feedback || seq !== planSeq || !planState) return;
    planRevising = true;
    renderPlan();
    API.post("/api/ai/assistant/plans/" + encodeURIComponent(planRunId) + "/revise", { feedback: feedback }).then(function(res){
      if(seq !== planSeq) return;
      planRevising = false;
      handleResponse(res || {});
      if(!planState) return;
      succeeded.forEach(function(old){
        var current = planStepByIndex(old.index);
        if(!current) return;
        current.status = "ok";
        current.statusText = old.statusText;
        current.result = old.result;
      });
      planRunId = planRequestId;
      planRunStatus = "draft";
      planCancelRequested = false;
      renderPlan();
    }).catch(function(ex){
      if(seq !== planSeq || !planState) return;
      planRevising = false;
      renderPlan();
      appendError((ex && ex.message) || "修正计划生成失败，请补充说明后重试");
    });
  });
}

function schedulePlanPoll(){
  if(planPollTimer) clearTimeout(planPollTimer);
  var seq = planSeq, runId = planRunId;
  planPollTimer = setTimeout(function(){
    planPollTimer = null;
    if(seq !== planSeq || !planState || !runId) return;
    API.get("/api/ai/assistant/plans/" + encodeURIComponent(runId)).then(function(res){
      if(seq !== planSeq || !planState) return;
      applyPlanResults(res || {});
    }).catch(function(ex){
      if(seq !== planSeq || !planState) return;
      if(ex && ex.code === 404){
        planRunning = false;
        planRunStatus = "failed";
        renderPlan();
        appendError("计划不存在或已过期，请重新描述要做的操作");
        clearDraft();
        persistSession();
        return;
      }
      schedulePlanPoll();
    });
  }, 1500);
}

function applyPlanResults(res){
  planRunning = false;
  planCanceling = false;
  planRunId = res.runId || res.planRequestId || planRunId || planRequestId;
  planRunStatus = res.status || (res.failed ? "failed" : "completed");
  if(planRunStatus !== "queued" && planRunStatus !== "running" && planPollTimer){
    clearTimeout(planPollTimer);
    planPollTimer = null;
  }
  planCancelRequested = !!res.cancelRequested;
  var results = res.results || [], touchedDemand = false;
  for(var i = 0; i < results.length; i++){
    var r = results[i];
    var step = planStepByIndex(typeof r.index === "number" ? r.index : -1);
    if(!step) continue;
    var status = r.status;
    step.status = status === "ok" || status === "failed" || status === "skipped" || status === "running" ? status : "";
    step.statusText = r.message || "";
    step.result = r;
    if(r.status === "ok" && r.kind === "demand") touchedDemand = true;
  }
  planState.lastSummary = res.summary || "";
  renderPlan();
  persistSession();
  if(planRunStatus === "queued" || planRunStatus === "running"){
    toast(planRunStatus === "queued" ? "已提交后台执行" : "计划正在执行", "fs");
    schedulePlanPoll();
    return;
  }
  if(res.summary) appendNote(res.summary);
  toast(planRunStatus === "canceled" ? "已取消执行" : (res.failed ? "有步骤未完成，按提示处理后可重试" : "计划已执行完成"), res.failed ? "warn" : "fs");
  loadBoard({ silent: true });
  loadReqs();
  if(touchedDemand) refreshDemands();
}

/* 需求池在别的 chunk 里：只在已加载且正处于需求池时刷新；打开着的同一需求详情已过期，直接收起 */
function refreshDemands(demandId){
  if(demandId){
    var stale = document.querySelector('.modal-layer[data-ai-demand="' + cssEscape(demandId) + '"]');
    if(stale) UI.closeModal(stale);
  }
  var m = viewModule("demands");
  if(m && activeView === "demands" && m.loadDemands) m.loadDemands();
}

function cssEscape(v){
  return window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, "\\$&");
}

/* 当前页面上下文：打开着的工作项抽屉 / 需求详情 / 需求池当前项目 / 版本与文档页签。
   只是线索：服务端会按可见范围重新解析，不可见的 id 一律当作没有上下文 */
function currentContext(){
  var ctx = { view: activeView };
  var pt = document.getElementById("pageTitleText");
  if(pt){
    var title = String(pt.textContent || "").replace(/\s+/g, " ").trim();
    if(title) ctx.pageTitle = title.slice(0, 40);
  }
  if(rt.editingId) ctx.taskId = rt.editingId;
  var dl = document.querySelector(".modal-layer[data-ai-demand]");
  if(dl) ctx.demandId = dl.getAttribute("data-ai-demand");
  if(!ctx.demandId){
    var dform = document.getElementById("dlgDemand");
    if(dform && dform.classList.contains("open") && dform.dataset.aiDemand) ctx.demandId = dform.dataset.aiDemand;
  }
  var q = hashParams();
  if(q.doc) ctx.docId = q.doc;
  /* 编辑页的文档 id 不在 hash 里：从需求文档模块取当前打开的那一篇 */
  if(!ctx.docId && activeView === "requirements"){
    var rm = viewModule("requirements");
    if(rm && rm.aiContextDoc){
      var curDoc = rm.aiContextDoc();
      if(curDoc) ctx.docId = curDoc;
    }
  }
  /* 版本详情页：项目来自深链参数，查询才能落到当前项目/版本，而不是全空间 */
  if(activeView === "version"){
    if(q.reqId) ctx.projectId = q.reqId;
    if(q.id) ctx.versionId = q.id;
  }
  /* 周回顾页团队 / 我 两种范围：让服务端把周报与团队起草落到正确的一档 */
  if(activeView === "review"){
    var rm = viewModule("review");
    if(rm && rm.aiReviewScope){
      var scope = rm.aiReviewScope();
      if(scope) ctx.subView = scope;
    }
  }
  if(activeView === "release"){
    if(q.id) ctx.versionId = q.id;
    if(q.plan) ctx.releasePlanId = q.plan;
  }
  if(activeView === "record"){
    if(q.versionId) ctx.versionId = q.versionId;
    if(q.planId) ctx.releasePlanId = q.planId;
  }
  if(activeView === "delivery"){
    if(q.versionId) ctx.versionId = q.versionId;
    if(q.planId) ctx.releasePlanId = q.planId;
    var dm = viewModule("delivery");
    var dctx = dm && dm.aiContext ? dm.aiContext() : null;
    if(dctx){
      if(dctx.projectId) ctx.projectId = dctx.projectId;
      if(dctx.versionId) ctx.versionId = dctx.versionId;
      if(dctx.releasePlanId) ctx.releasePlanId = dctx.releasePlanId;
    }
  }
  if(activeView === "plan-wizard" && q.ids){
    var firstVersion = String(q.ids).split(",")[0];
    if(firstVersion) ctx.versionId = firstVersion;
  }
  if(activeView === "project" && rt.managerProjectId) ctx.projectId = rt.managerProjectId;
  /* 项目列表：搜索 / 范围 / 分组只影响展示，作为「当前视图」提示带给助手 */
  if(activeView === "projects"){
    var pm = viewModule("projects");
    var pctx = pm && pm.aiContext ? pm.aiContext() : null;
    if(pctx && pctx.filters) ctx.filters = pctx.filters;
  }
  if(activeView === "demands" && rt.demandReqId) ctx.projectId = rt.demandReqId;
  if(activeView === "testcases"){
    var tm = viewModule("testcases");
    var tctx = tm && tm.aiContext ? tm.aiContext() : null;
    if(tctx){
      if(tctx.caseId) ctx.caseId = tctx.caseId;
      if(tctx.testPlanId) ctx.testPlanId = tctx.testPlanId;
      if(tctx.projectId) ctx.projectId = tctx.projectId;
      if(tctx.subView) ctx.subView = tctx.subView;
      if(tctx.filters) ctx.filters = tctx.filters;
    }
  }
  if(activeView === "report"){
    var rp = viewModule("report");
    var rctx = rp && rp.aiContext ? rp.aiContext() : null;
    if(rctx){
      if(rctx.projectId) ctx.projectId = rctx.projectId;
      if(rctx.versionId) ctx.versionId = rctx.versionId;
    }
  }
  /* 风险登记：项目筛选是页面内状态，不带给助手「这个项目」就落不到具体范围 */
  if(activeView === "riskregister"){
    var rk = viewModule("riskregister");
    var rkctx = rk && rk.aiContext ? rk.aiContext() : null;
    if(rkctx && rkctx.projectId) ctx.projectId = rkctx.projectId;
  }
  /* 列表/看板：把当前筛选摘要带给助手，回答就能落到「你现在看的这一批」 */
  if(activeView === "list" || activeView === "board"){
    var fs = currentFilterSummary();
    if(fs) ctx.filters = fs;
    if(state.reqs && state.reqs.length === 1) ctx.projectId = state.reqs[0];
  }
  if(activeView === "mine"){
    /* mine 是首屏静态加载模块，不在 viewModule 的懒加载登记表里，直接取上下文 */
    var mctx = mineAiContext();
    if(mctx && mctx.filters) ctx.filters = mctx.filters;
  }
  /* 消息中心：左侧「全部 / 未读 / 提及我 / 截止提醒」是页面内状态，
     不带过去问「我漏了什么」就只能得到全空间口径 */
  if(activeView === "messages"){
    var msgTab = rt.alertTab === "due" ? "截止提醒"
      : (rt.noticeFilter === "unread" ? "未读" : (rt.noticeFilter === "mention" ? "提及我" : "全部"));
    ctx.filters = "消息中心 · " + msgTab;
  }
  if(!ctx.projectId && q.reqId){
    ctx.projectId = q.reqId;
  }
  return ctx;
}

function hashParams(){
  var raw = String(location.hash || "").replace(/^#\//, "");
  var qi = raw.indexOf("?");
  var out = {};
  if(qi < 0) return out;
  raw.substring(qi + 1).split("&").forEach(function(p){
    if(!p) return;
    var kv = p.split("=");
    try{ out[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || ""); }catch(e){ /* 跳过坏参数 */ }
  });
  return out;
}

/* ==================== 页级入口 ====================
   路由切页会先清空 #pageActions 再渲染，因此用 MutationObserver 在页面动作渲染好后补一个「问沙漏」。 */
function mountPageEntry(){
  var bar = document.getElementById("pageActions");
  if(!bar || bar.__aiEntryBound) return;
  bar.__aiEntryBound = true;
  bar.addEventListener("click", function(e){
    if(e.target.closest("[data-ai-page-entry]")){
      e.preventDefault();
      openPanel();
    }
  });
  new MutationObserver(function(){ ensurePageEntry(bar); })
    .observe(bar, { childList: true, attributes: true, attributeFilter: ["hidden"] });
  ensurePageEntry(bar);
}

function ensurePageEntry(bar){
  var old = bar.querySelector("[data-ai-page-entry]");
  if(!enabled || bar.hidden || !bar.children.length){
    if(old) old.parentNode.removeChild(old);
    return;
  }
  if(old) return;
  var b = document.createElement("button");
  b.type = "button";
  b.className = "btn ai-page-entry";
  b.setAttribute("data-ai-page-entry", "");
  b.innerHTML = icon("ai", 15) + '<span>问沙漏</span>';
  bar.appendChild(b);
}

/* 项目 / 版本 / 发布计划等页面没有页级操作按钮，#pageActions 是空的；
   在这些页面把「问沙漏」补到页头按钮区，和右下角悬浮球共用同一个面板。 */
/* 有业务对象上下文、但页级操作区常为空的页面：补一个页头「问沙漏」，与悬浮球共用面板。
   非对象页（设置 / 个人 / 消息等）不再单独加图标，交给全局悬浮球。 */
var HEADER_ENTRY_VIEWS = { project:1, version:1, release:1, record:1, delivery:1, "plan-wizard":1,
  testcases:1, branches:1, riskregister:1, review:1, report:1 };

function mountHeaderEntry(){
  var acts = document.querySelector(".ph-acts");
  if(!acts || acts.__aiHeaderBound) return;
  acts.__aiHeaderBound = true;
  acts.addEventListener("click", function(e){
    if(e.target.closest("[data-ai-header-entry]")){
      e.preventDefault();
      openPanel();
    }
  });
  var bar = document.getElementById("pageActions");
  if(bar){
    new MutationObserver(scheduleHeaderEntry)
      .observe(bar, { childList:true, attributes:true, attributeFilter:["hidden"] });
  }
  window.addEventListener("ds:view-change", scheduleHeaderEntry);
  ensureHeaderEntry();
}

function scheduleHeaderEntry(){
  if(headerEntryTimer) return;
  headerEntryTimer = setTimeout(function(){
    headerEntryTimer = null;
    ensureHeaderEntry();
  }, 40);
}

function ensureHeaderEntry(){
  var acts = document.querySelector(".ph-acts");
  if(!acts) return;
  var old = acts.querySelector("[data-ai-header-entry]");
  var bar = document.getElementById("pageActions");
  var hasPageActions = !!(bar && !bar.hidden && bar.children.length);
  var want = enabled && !!HEADER_ENTRY_VIEWS[activeView] && !hasPageActions
    && document.body.dataset.layout !== "mobile";
  if(!want){
    if(old) old.parentNode.removeChild(old);
    return;
  }
  if(old) return;
  var b = document.createElement("button");
  b.type = "button";
  b.className = "btn ai-page-entry";
  b.setAttribute("data-ai-header-entry", "");
  b.innerHTML = icon("ai", 15) + '<span>问沙漏</span>';
  acts.appendChild(b);
}

/* ==================== 站内跳转 ==================== */

function goHref(href){
  if(!isSafeHref(href)) return;
  if(href.indexOf("help.html#/") === 0){
    window.open(API.appBase + "/" + href, "_blank", "noopener");
    return;
  }
  var raw = href.replace(/^#\//, "");
  var qi = raw.indexOf("?");
  var view = qi >= 0 ? raw.substring(0, qi) : raw;
  var query = qi >= 0 ? raw.substring(qi + 1) : "";
  var params = {};
  query.split("&").forEach(function(p){
    if(!p) return;
    var kv = p.split("=");
    params[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || "");
  });
  if(!VIEWS[view]) return;
  if(view === "board" && params.task){
    showView("board").then(function(){ openTaskById(params.task); closePanel(); });
    return;
  }
  if(view === "demands" && params.demand){
    closePanel();
    showView("demands").then(function(){ return loadView("demands"); }).then(function(m){
      if(m && m.openDemandDetailById) m.openDemandDetailById(params.demand);
    });
    return;
  }
  if(view === "board" && params.new === "1"){
    showView("board").then(function(){ openTaskDrawer("backlog"); closePanel(); });
    return;
  }
  showView(view).then(function(){ closePanel(); });
}

/* 从工作项抽屉等入口打开：带一句预填提示，焦点落在输入框；发送仍由用户确认。
   opts.replace 为 true 时用新提示覆盖输入框（字段级「AI 起草」连点时以最新上下文为准）。 */
function openAssistantWith(prefill, opts){
  if(!enabled) return;
  openPanel();
  if(prefill && els && ((opts && opts.replace) || !els.input.value)){
    els.input.value = prefill;
    els.input.dispatchEvent(new Event("input"));
  }
  /* 页面快捷入口：打开面板后直接把意图发出去；结果仍是待确认草稿，不会直接落库 */
  if(prefill && opts && opts.send && !busy){
    send(prefill);
    return;
  }
  setTimeout(function(){
    try{ els.input.focus(); }catch(e){ /* noop */ }
  }, 60);
}

/* 供 AI 引导等外部模块收起面板：停靠时按自动收起处理，不覆盖用户的开合偏好 */
function closeAssistant(){ if(docked) undockAssistant("auto"); else closePanel(); }

/* 快捷入口发出提问后把光标放回输入框，便于紧接着追问改草稿 */
function focusAssistantInput(){
  if(!els || els.panel.hidden) return;
  setTimeout(function(){
    try{ els.input.focus({ preventScroll:true }); }catch(e){ /* noop */ }
  }, 40);
}

function isAssistantBusy(){ return busy; }

export { initAssistant, isAssistantEnabled, setAssistantEnabled, toggleAssistant, openAssistantWith, closeAssistant,
  dockAssistant, undockAssistant, isAssistantDocked, focusAssistantInput, isAssistantBusy };
