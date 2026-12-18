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
import { VIEWS, activeView, refreshActiveView, showProjectCockpit, showView } from "./router.js";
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
import { initAiTrust, syncContext, packetFor, decorateResultCard, afterConfirmLedger, saveServerSession, deleteServerSessions } from "./ai-trust.js";
import { openReleaseSummary } from "./release-ai.js";
import { openAttPreview } from "./att-preview.js";
import { mountDraftBoard } from "./ai-draft-board.js";
import { applyCaseDraftsChunked } from "./ai-case-apply.js";
import { openImportDraftDialog, closeImportDraftDialog } from "./ai-import.js";
import { aiUsageText, aiApplyFailText } from "./ai-progress.js";
import { memberToOption, openPeoplePicker, peopleFieldHTML } from "../lib/people-picker.js";
import { ensureCss } from "./view-css.js";
import { adoptAssistant, setAiEntryEnabled } from "./ai-entry.js";

/* 助手可按需从任意页面动态 import（抽屉/通知/搜索/视图），样式不随首屏同步加载，
   这里在模块求值时立刻插入对应样式表，保证直接打开的入口也有完整外观。 */
ensureCss(["css/ai-trust.css", "css/ai-tour.css"]);

var MAX_HISTORY = 8;
/* 图片附件：最多 3 张；超过 1400px 或 900KB 才缩放重编码，避免截图文字被压糊 */
var MAX_IMAGES = 3;
var MAX_IMAGE_BYTES = 8 * 1024 * 1024;
var IMAGE_EDGE = 1400;
var IMAGE_KEEP_BYTES = 900 * 1024;
/* 文件附件：最多 3 个，与后端/nginx 体积口径一致（单文件 4MB、合计 6MB） */
var MAX_FILES = 3;
var MAX_FILE_BYTES = 4 * 1024 * 1024;
var MAX_FILES_TOTAL_BYTES = 6 * 1024 * 1024;
var FILE_EXT_RE = /\.(xlsx|xls|csv|docx|doc|txt|md)$/i;
var ACTION_INTENTS = { create_task: 1, create_demand: 1, demand_action: 1, move_task: 1, update_task: 1,
  update_demand: 1, update_doc: 1, update_case: 1, update_version: 1,
  update_version_scope: 1, backfill_version_demands: 1,
  attach_version_demands: 1, attach_demand_tasks: 1, attach_version_cases: 1,
  add_subtask: 1, add_dependency: 1, add_comment: 1, log_time: 1, clarify: 1,
  create_demand_tasks: 1 };
var TYPE_LABEL = { story: "故事", task: "任务", bug: "缺陷", epic: "史诗" };
var PRIO_LABEL = { P0: "P0 紧急", P1: "P1 高", P2: "P2 中", P3: "P3 低" };
var SEVERITIES = [["blocker", "致命"], ["critical", "严重"], ["major", "一般"], ["minor", "轻微"]];
var ROLE_LABEL = { owner: "空间主", admin: "管理员", member: "成员", viewer: "查看者（只读）" };

var els = null;
var boot = null;
var bootPromise = null;
var history = [];
var transcript = [];
var draft = null;
var requestId = "";
var missing = [];
/* 表格语义导入多轮确认令牌：只在服务端要求追问时下发，下一轮回复带上，出草稿/失败/新会话即清空 */
var pendingImportId = "";
/* 需求判已交付后的「补录工作项发布」确认卡：与服务器草稿分开，不占 requestId */
var pubFollow = null;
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
/* 本轮待发送的文件（办公文档/表格）：send 时才读成 base64，避免页面内存常驻大字符串 */
var pendingFiles = [];
var pendingSend = false;
/* 文件转用例确认台状态：同一时刻只挂一块确认台 */
var caseDraftState = null;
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
  if(enabled && !els){ initAssistant(); return; }
  applyEnabled();
}

function applyEnabled(){
  /* 悬浮球 / 页级与页头入口 / 手机端菜单与页签的显隐统一由 ai-entry 维护 */
  setAiEntryEnabled(enabled, true);
  if(!els) return;
  if(!enabled){
    if(docked) undockAssistant("disable");
    else if(open) closePanel();
  }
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
  enabled = readEnabled();
  buildDom();
  bind();
  applyEnabled();
  restoreHistory();
  adoptAssistant({
    openPanel: openPanel,
    toggle: toggleAssistant,
    openAssistantWith: openAssistantWith,
    closeAssistant: closeAssistant,
    setEnabled: function(on){ enabled = !!on; applyEnabled(); }
  });
  initAiTrust({
    openPanel: openPanel,
    openAssistantWith: openAssistantWith,
    closePanel: closePanel,
    goHref: goHref,
    currentContext: currentContext,
    refreshAfterUndo: refreshAfterUndo
  });
  try{ syncContext(currentContext()); }catch(e){ /* 上下文依据读取失败不影响对话 */ }
  /* 路由切页由 router 在 window 上派发；页内页签切换（版本详情等）由页面补发 ai-context-change */
  window.addEventListener("ds:view-change", function(e){
    /* 停靠是页面级形态：离开宿主页就撤回浮层，避免固定栏盖在其他页面上 */
    if(docked && e.detail && e.detail.view !== dockView) undockAssistant("route");
    if(els) renderSuggestions();
  });
  window.addEventListener("ds:ai-context-change", function(){
    if(els) renderSuggestions();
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
  try{ saveServerSession(entry); }catch(e){ /* 服务端会话备份失败不影响本机会话 */ }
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
    if(m.role === "user") appendUser(m.content, null, m.files);
    else appendBot(m.content, [], { skipDecorate: true });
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
  clearPubFollow();
  pendingImportId = "";
  closeCaseDraftDialog();
  closeImportDraftDialog();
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
  clearPubFollow();
  pendingImportId = "";
  closeCaseDraftDialog();
  closeImportDraftDialog();
  partialEl = null;
  sessionId = target.id;
  transcript = target.messages.slice(-MAX_HISTORY * 2).map(function(m){
    return { role: m.role, content: m.content, localOnly: !!m.localOnly, files: m.files || null };
  });
  history = transcript.filter(function(m){ return !m.localOnly; }).slice(-MAX_HISTORY).map(function(m){
    return { role: m.role, content: m.content };
  });
  els.msgs.innerHTML = "";
  els.welcome.hidden = transcript.length > 0;
  transcript.forEach(function(m){
    if(m.role === "user") appendUser(m.content, null, m.files);
    else appendBot(m.content, [], { skipDecorate: true });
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
  var clearedIds = readSessions().map(function(s){ return s.id; });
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
  try{ deleteServerSessions(clearedIds); }catch(e){ /* 服务端会话删除失败不影响本机清空 */ }
  sessionId = "";
  history = [];
  transcript = [];
  clearDraft();
  clearPubFollow();
  pendingImportId = "";
  closeCaseDraftDialog();
  closeImportDraftDialog();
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
  /* 悬浮球由 ai-entry 在首屏先挂出占位，这里直接接管，避免重复节点与闪动 */
  var fab = document.getElementById("aiFab");
  if(!fab){
    fab = document.createElement("button");
    fab.type = "button";
    fab.className = "ai-fab";
    fab.id = "aiFab";
    fab.setAttribute("aria-label", "问沙漏");
    fab.title = "问沙漏：问答、查待办，或用一句话建工作项、提需求";
    fab.setAttribute("aria-expanded", "false");
    fab.setAttribute("aria-controls", "aiPanel");
    fab.innerHTML = icon("ai", 22);
    document.body.appendChild(fab);
  }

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
      '<button class="ai-what-btn" type="button" data-ai-open-shelf title="查看已保存的 AI 草稿，关闭面板后也能从这里恢复">草稿架</button>' +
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
    '<div class="ai-ctx-bar" id="aiCtxBar" hidden></div>' +
    '<div class="ai-body" id="aiBody">' +
      '<div class="ai-welcome" id="aiWelcome">' +
        '<p class="ai-welcome-title">可以帮你找到入口，也能按自然语言建工作项、提需求、推进需求状态和移动工作项。</p>' +
        '<p class="ai-welcome-sub" id="aiWelcomeSub">只会使用你当前空间内有权限的项目；每次修改都要你确认，并写入操作记录。</p>' +
        '<div class="ai-suggest" id="aiSuggest"></div>' +
      '</div>' +
      '<div class="ai-msgs" id="aiMsgs"></div>' +
    '</div>' +
    '<div class="ai-pub-follow" id="aiPubFollowSlot" hidden></div>' +
    '<div class="ai-draft-slot" id="aiDraftSlot" hidden></div>' +
    '<form class="ai-compose" id="aiForm">' +
      '<div class="ai-attach-list" id="aiAttachList" hidden></div>' +
      '<div class="ai-compose-row">' +
        '<button class="ai-attach-btn" id="aiAttachBtn" type="button" aria-label="添加图片或文件" title="添加图片或文件（也可直接粘贴或拖入；最多 3 张图片 + 3 个文件）">' + icon("clip", 17) + '</button>' +
        '<input class="ai-file" id="aiFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif,.xlsx,.xls,.csv,.docx,.doc,.txt,.md" multiple />' +
        '<textarea id="aiInput" rows="1" maxlength="2000" placeholder="问问题、发图片或表格文件，或直接让我建工作项、提需求…"></textarea>' +
        '<button class="ai-send" id="aiSend" type="submit" aria-label="发送">' + icon("up", 16) + '</button>' +
      '</div>' +
    '</form>' +
    '<div class="ai-foot" id="aiFoot">只读取你有权访问的项目 · 修改前需确认</div>';

  document.body.appendChild(panel);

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
    pubFollowSlot: panel.querySelector("#aiPubFollowSlot"),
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
    var gapBtn = e.target.closest("[data-ai-gap-create], [data-ai-gap-all-create]");
    if(gapBtn){
      createDemandTasksFromPicker(gapBtn.closest("[data-ai-gap-picker]"),
        gapBtn.hasAttribute("data-ai-gap-all-create"));
      return;
    }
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
    if(e.target.closest("[data-ai-pf-close]")){ closePubFollow(); return; }
    if(e.target.closest("[data-ai-pf-dismiss]")){ dismissPubFollow(); return; }
    if(e.target.closest("[data-ai-pf-to-confirm]")){ pubFollowGoConfirm(); return; }
    var pfSubmit = e.target.closest("[data-ai-pf-submit]");
    if(pfSubmit){ submitPubFollow(pfSubmit); return; }
    if(e.target.closest("[data-ai-pf-preview]")){ previewPubFollow(); return; }
    if(e.target.closest("[data-ai-pf-undo]")){ undoPubFollow(); return; }
    if(e.target.closest("[data-ai-pf-open-board]")){ goHref("#/board"); return; }
    if(e.target.closest("[data-ai-pf-go-release]")){ gotoPubRelease(); return; }
    var attachDel = e.target.closest("[data-ai-attach-remove]");
    if(attachDel){
      pendingImages.splice(Number(attachDel.getAttribute("data-ai-attach-remove")), 1);
      renderAttachments();
      return;
    }
    var fileDel = e.target.closest("[data-ai-file-remove]");
    if(fileDel){
      pendingFiles.splice(Number(fileDel.getAttribute("data-ai-file-remove")), 1);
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
  els.msgs.addEventListener("change", function(e){
    var gapAll = e.target.closest("[data-ai-gap-all]");
    if(gapAll){
      var wrap = gapAll.closest("[data-ai-gap-picker]");
      if(!wrap) return;
      Array.prototype.slice.call(wrap.querySelectorAll("[data-ai-gap-check]")).forEach(function(el){
        if(!el.disabled) el.checked = gapAll.checked;
      });
      syncGapPicker(wrap);
      return;
    }
    var gapChk = e.target.closest("[data-ai-gap-check]");
    if(gapChk){
      var wrap2 = gapChk.closest("[data-ai-gap-picker]");
      if(!wrap2) return;
      if(gapChk.checked){
        var picked = 0;
        Array.prototype.slice.call(wrap2.querySelectorAll("[data-ai-gap-check]")).forEach(function(el){
          if(!el.disabled && el.checked) picked++;
        });
        if(picked > 20){
          gapChk.checked = false;
          toast("单次最多为 20 条需求新建工作项，请分批选择", "warn");
        }
      }
      syncGapPicker(wrap2);
    }
  });
  els.pubFollowSlot.addEventListener("input", function(e){
    if(!pubFollow) return;
    if(e.target.id === "aiPfNote"){
      pubFollow.note = e.target.value;
      if(pubFollow.errorNote && e.target.value.trim()){
        pubFollow.errorNote = false;
        e.target.classList.remove("ai-pub-err");
      }
    } else if(e.target.id === "aiPfDate"){
      pubFollow.effectiveOn = e.target.value;
    }
  });
  els.pubFollowSlot.addEventListener("change", function(e){
    if(!pubFollow) return;
    if(e.target.id === "aiPfDate"){ pubFollow.effectiveOn = e.target.value; return; }
    var pick = e.target.closest("[data-ai-pf-pick]");
    if(!pick) return;
    pubFollow.selected[pick.getAttribute("data-ai-pf-pick")] = pick.checked;
    var row = pick.closest(".ai-pub-row");
    if(row) row.classList.toggle("is-off", !pick.checked);
    refreshPubConfirmState();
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
  /* 图片/文件：选择、粘贴、拖入三种入口都汇到 addPickedFiles，缩略图与文件条在输入框上方预览 */
  els.attachBtn.addEventListener("click", pickImages);
  els.file.addEventListener("change", function(){ addPickedFiles(els.file.files); els.file.value = ""; });
  els.input.addEventListener("paste", function(e){
    var items = (e.clipboardData && e.clipboardData.items) || [];
    var files = [];
    for(var i = 0; i < items.length; i++){
      if(items[i].kind !== "file") continue;
      var f = items[i].getAsFile();
      if(f) files.push(f);
    }
    if(!files.length) return;
    e.preventDefault();
    addPickedFiles(files);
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
    addPickedFiles(e.dataTransfer.files);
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
  try{ syncContext(currentContext()); }catch(e){ /* 上下文依据刷新失败不影响打开面板 */ }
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

/* ==================== 图片 / 文件附件 ==================== */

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

/* 选择 / 粘贴 / 拖入统一入口：图片进缩略图，办公文档与表格进文件条 */
function addPickedFiles(files){
  var all = Array.prototype.slice.call(files || []).filter(Boolean);
  if(!all.length) return;
  var images = [], docs = [];
  all.forEach(function(f){
    if(/^image\/(png|jpeg|webp|gif)$/i.test(f.type || "")) images.push(f);
    else docs.push(f);
  });
  if(images.length) addImages(images);
  if(docs.length) addFiles(docs);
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

function addFiles(files){
  var list = Array.prototype.slice.call(files || []).filter(Boolean);
  var added = 0;
  list.forEach(function(file){
    var name = file.name || "未命名文件";
    if(!FILE_EXT_RE.test(name)){
      toast("不支持的文件类型：" + name + "（支持 xlsx / xls / csv / docx / doc / txt / md）", "warn");
      return;
    }
    if(pendingFiles.length >= MAX_FILES){
      toast("一次最多附 " + MAX_FILES + " 个文件", "warn");
      return;
    }
    if(file.size > MAX_FILE_BYTES){
      toast("单个文件不能超过 4MB：" + name, "warn");
      return;
    }
    var total = file.size || 0;
    pendingFiles.forEach(function(it){ total += it.size || 0; });
    if(total > MAX_FILES_TOTAL_BYTES){
      toast("附件总大小不能超过 6MB", "warn");
      return;
    }
    pendingFiles.push({ name: name, size: file.size || 0, file: file });
    added++;
  });
  if(added) renderAttachments();
}

function formatFileSize(n){
  n = Number(n) || 0;
  if(n < 1024) return n + " B";
  if(n < 1024 * 1024) return (n / 1024).toFixed(n < 10 * 1024 ? 1 : 0) + " KB";
  return (n / (1024 * 1024)).toFixed(1) + " MB";
}

function readFileBase64(file){
  return new Promise(function(resolve, reject){
    var reader = new FileReader();
    reader.onerror = function(){ reject(new Error("读取失败")); };
    reader.onload = function(){
      var raw = String(reader.result || "");
      var i = raw.indexOf(",");
      resolve(i >= 0 ? raw.slice(i + 1) : raw);
    };
    reader.readAsDataURL(file);
  });
}

/* 发送时才读取文件内容：避免未发送的大文件常驻页面内存 */
function readPendingFiles(list){
  var out = [];
  return list.reduce(function(p, it){
    return p.then(function(){
      return readFileBase64(it.file).then(function(data){
        out.push({ name: it.name, mimeType: it.file.type || "", data: data });
      }, function(){
        throw new Error("文件读取失败：" + it.name);
      });
    });
  }, Promise.resolve()).then(function(){ return out; });
}

function summarizeFiles(files){
  return (files || []).map(function(it){ return { name: it.name, size: it.size || 0 }; });
}

function defaultFilePrompt(files){
  var names = (files || []).map(function(it){ return "「" + it.name + "」"; }).join("、");
  return "请阅读上传的文件" + names + "，把里面的内容整理成测试用例草稿。";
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
  var imgs = pendingImages.map(function(it, i){
    return '<div class="ai-attach-item">'
      + '<img src="' + esc(it.url) + '" alt="' + esc(it.name) + '" data-ai-att-preview="' + i + '" role="button" tabindex="0" title="点击查看大图" />'
      + '<button class="ai-attach-del" type="button" data-ai-attach-remove="' + i + '" aria-label="移除图片" title="移除">'
      + icon("close", 10) + '</button>'
      + '</div>';
  }).join("");
  var docs = pendingFiles.map(function(it, i){
    return '<div class="ai-attach-file" title="' + esc(it.name) + '">'
      + '<span class="ai-attach-file-ic">' + icon("docW", 14) + '</span>'
      + '<span class="ai-attach-file-name">' + esc(it.name) + '</span>'
      + '<span class="ai-attach-file-size">' + esc(formatFileSize(it.size)) + '</span>'
      + '<button class="ai-attach-file-del" type="button" data-ai-file-remove="' + i + '" aria-label="移除文件" title="移除">'
      + icon("close", 10) + '</button>'
      + '</div>';
  }).join("");
  els.attachList.innerHTML = imgs + docs;
  els.attachList.hidden = pendingImages.length === 0 && pendingFiles.length === 0;
}

function clearAttachments(){
  pendingImages = [];
  pendingFiles = [];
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
  if(busy || pendingSend) return;
  var images = pendingImages.slice();
  var files = pendingFiles.slice();
  if(!text && !images.length && !files.length) return;
  /* 服务端要求本轮必须有一句用户文本；只发附件时补一句默认说明 */
  if(!text) text = files.length ? defaultFilePrompt(files) : "请看这张图片，说明你看到了什么。";
  if(text.length > 2000) text = text.slice(0, 2000);
  if(!files.length){
    submitMessage(text, images, [], []);
    return;
  }
  pendingSend = true;
  readPendingFiles(files).then(function(attachments){
    pendingSend = false;
    submitMessage(text, images, files, attachments);
  }).catch(function(ex){
    pendingSend = false;
    toast((ex && ex.message) || "读取文件失败", "bad");
  });
}

function submitMessage(text, images, files, attachments){
  if(!els) return;
  /* 新上传文件/图片开启新一轮分析，不再续接上一轮待确认的表格导入 */
  if((files && files.length) || (images && images.length)) pendingImportId = "";
  lockClarifyOptions();
  els.welcome.hidden = true;
  appendUser(text, images, files);
  /* 本机会话只留文件名与大小，不落文件内容与 base64 */
  transcript.push({ role: "user", content: text, files: summarizeFiles(files) });
  /* 图片和文件内容只挂在内存里的 history 上，persistSession 只存 transcript */
  history.push({ role: "user", content: text, images: images, attachments: attachments });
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
    context: (function(){
      var ctx = currentContext();
      try{ ctx.packet = packetFor(ctx); }catch(e){ ctx.packet = []; }
      return ctx;
    })()
  };
  /* 只带最新一轮的图片/文件：更早的附件不重发，控制请求体积与 token 费用 */
  var lastMsg = body.messages[body.messages.length - 1];
  var lastSrc = history[history.length - 1];
  if(lastMsg && lastMsg.role === "user" && lastSrc){
    if(lastSrc.images && lastSrc.images.length){
      lastMsg.images = lastSrc.images.map(function(it){ return it.url; });
    }
    if(lastSrc.attachments && lastSrc.attachments.length){
      lastMsg.attachments = lastSrc.attachments;
    }
  }
  if(draft) body.draft = copyDraft();
  if(pendingImportId) body.pendingImportId = pendingImportId;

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
  lockClarifyOptions();
  /* 只有服务端仍要求追问时才保留令牌；草稿/失败/普通回答一律清空 */
  pendingImportId = res.pendingImportId || "";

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
    if(res.demandGaps && res.demandGaps.length) appendDemandGapPicker(bot, res.demandGaps);
    if(res.demandAssignSuggestions && res.demandAssignSuggestions.length) appendDemandAssignList(bot, res.demandAssignSuggestions);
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
  if(res.pendingImportId && res.missing && res.missing.length){
    appendClarifyOptions(bot, res);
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
  } else if(res.intent === "case_draft" && res.caseDraft && res.caseDraft.cases && res.caseDraft.cases.length){
    /* 上传文件转用例：草稿不落库，确认台里逐条勾选后再走 /api/ai/testcases/apply */
    appendCaseDraftEntry(bot, res.caseDraft);
  } else if(res.intent === "import_draft" && res.importDraft && res.importDraft.items && res.importDraft.items.length){
    /* 表格语义导入缺陷/需求/文档：草稿不落库，确认台里逐条勾选后再走 /api/ai/table-import/apply */
    appendImportDraftEntry(bot, res.importDraft);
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

/* ==================== 多轮澄清的快捷选项 ====================
   选项值只来自服务端 missing.options（目标/项目/标题列），点一下等同于回复这句文本；
   旧选项在下一次发送或新回答渲染时置灰，避免重复提交过期令牌。 */

function lockClarifyOptions(){
  if(!els || !els.msgs) return;
  Array.prototype.forEach.call(els.msgs.querySelectorAll("[data-ai-import-opt]"), function(b){
    b.disabled = true;
  });
}

function appendClarifyOptions(bot, res){
  var groups = (res.missing || []).filter(function(m){ return m && m.options && m.options.length; });
  if(!groups.length) return;
  var wrap = document.createElement("div");
  wrap.className = "ai-opts";
  groups.forEach(function(m){
    var row = document.createElement("div");
    row.className = "ai-opt-group";
    if(m.label){
      var lb = document.createElement("span");
      lb.className = "ai-opt-label";
      lb.textContent = m.label + "：";
      row.appendChild(lb);
    }
    m.options.forEach(function(o){
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ai-opt" + (o.recommended ? " rec" : "");
      b.setAttribute("data-ai-import-opt", "");
      b.textContent = o.label || o.value || "";
      if(o.hint) b.title = o.hint;
      b.addEventListener("click", function(){
        var v = String(o.value || o.label || "").trim();
        if(v) send(v);
      });
      row.appendChild(b);
    });
    wrap.appendChild(row);
  });
  var actions = bot.querySelector(".ai-actions");
  bot.insertBefore(wrap, actions || null);
  scrollBottom();
}

/* ==================== 表格语义导入确认台（缺陷 / 需求 / 文档） ==================== */

function appendImportDraftEntry(bot, draft){
  var items = draft.items || [];
  var target = draft.target === "demand" ? "demand" : (draft.target === "doc" ? "doc" : "defect");
  var label = target === "demand" ? "需求" : (target === "doc" ? "文档" : "缺陷");
  var title = draft.fileName || "上传文件";
  var card = document.createElement("div");
  card.className = "ai-case-card";
  card.innerHTML =
    '<div class="ai-case-card-head">' + icon("ai", 14)
      + '<span>' + esc("表格导入 · " + title + " · " + items.length + " 条" + label + "草稿") + '</span></div>'
    + '<div class="ai-case-card-hint">' + esc("按表头语义识别，未写入项目。打开确认台后可逐条修改、批量设置并勾选创建。") + '</div>'
    + '<div class="ai-case-card-foot"><button class="btn sm primary" type="button" data-ai-import-open>打开确认台</button></div>';
  card.querySelector("[data-ai-import-open]").addEventListener("click", function(){
    openImportDialog(draft);
  });
  bot.insertBefore(card, bot.querySelector(".ai-actions"));
  scrollBottom();
  openImportDialog(draft);
}

function openImportDialog(draft){
  openImportDraftDialog({
    draft: draft,
    projects: projectRefsEnriched(writableProjects()),
    onNote: function(text){ appendNote(text); },
    onApplied: function(res, target, reqId){ refreshAfterTableImport(target, reqId); }
  });
}

function refreshAfterTableImport(target, reqId){
  try{
    if(activeView === "board"){
      loadBoard({ silent: true });
    } else if(activeView === "demands"){
      loadView("demands").then(function(m){
        if(m && typeof m.refreshDemandsInline === "function") m.refreshDemandsInline();
      }).catch(function(){ /* 列表刷新失败不影响已创建结果 */ });
    } else if(activeView === "requirements"){
      loadView("requirements").then(function(m){
        if(m && typeof m.loadReqDocs === "function") m.loadReqDocs(true);
      }).catch(function(){ /* noop */ });
    } else if(activeView === "testcases" && target === "defect"){
      loadView("testcases").then(function(m){
        if(m && typeof m.reloadCurrentTestCases === "function") m.reloadCurrentTestCases(reqId);
      }).catch(function(){ /* noop */ });
    } else {
      refreshActiveView();
    }
    window.dispatchEvent(new CustomEvent("ds:refresh-mine"));
  }catch(e){ /* 刷新失败不影响已创建结果 */ }
}

/* ==================== 上传文件转用例确认台 ====================
   草稿只在内存里；用户勾选并选定项目后才 POST /api/ai/testcases/apply。
   字段编辑、一句话调整与勾选复用 mountDraftBoard，与文档生成用例同一块确认台。 */

function appendCaseDraftEntry(bot, draft){
  var cases = draft.cases || [];
  var title = draft.sourceTitle || "上传文件";
  var tableMode = draft.importMode === "table";
  var headText = (tableMode ? "表格导入 · " : "") + title + " · " + cases.length + " 条测试用例草稿";
  var card = document.createElement("div");
  card.className = "ai-case-card";
  card.innerHTML =
    '<div class="ai-case-card-head">' + icon("ai", 14)
      + '<span>' + esc(headText) + '</span></div>'
    + '<div class="ai-case-card-hint">' + esc(tableMode
        ? "按表头直接解析，未写入项目。打开确认台后可批量设置、逐条修改并勾选创建。"
        : "草稿还没有写入。打开确认台后可逐条修改、勾选，再创建到项目。") + '</div>'
    + '<div class="ai-case-card-foot"><button class="btn sm primary" type="button" data-ai-case-open>打开确认台</button></div>';
  card.querySelector("[data-ai-case-open]").addEventListener("click", function(){
    openCaseDraftDialog(draft);
  });
  bot.insertBefore(card, bot.querySelector(".ai-actions"));
  scrollBottom();
  openCaseDraftDialog(draft);
}

function ensureCaseDraftDialog(){
  var m = document.getElementById("dlgAiCaseDraft");
  if(m) return m;
  m = document.createElement("div");
  m.className = "modal-layer side";
  m.id = "dlgAiCaseDraft";
  m.setAttribute("role", "dialog");
  m.setAttribute("aria-modal", "true");
  m.setAttribute("aria-labelledby", "aiCaseDraftTitle");
  m.innerHTML =
    '<div class="sheet ai-dlg ai-case-dlg">'
    + '<div class="panel-head">'
      + '<h3 id="aiCaseDraftTitle">AI 生成测试用例</h3>'
      + '<button class="icon-btn sm" type="button" data-ai-case-close aria-label="关闭">' + icon("close", 15) + '</button>'
    + '</div>'
    + '<p class="reqdoc-dlg-msg ai-case-msg" id="aiCaseDraftMsg"></p>'
    + '<div class="ai-case-proj">'
      + '<label for="aiCaseDraftProj">创建到项目</label>'
      + '<select id="aiCaseDraftProj" data-ai-case-proj></select>'
      + '<span class="ai-case-proj-hint">只列出当前账号可写的项目；没有可写项目时无法创建。</span>'
    + '</div>'
    + '<div class="ai-list" id="aiCaseDraftList"></div>'
    + '<div class="ai-usage" id="aiCaseDraftUsage"></div>'
    + '<div class="reqdoc-dlg-foot">'
      + '<button class="btn ghost" type="button" data-ai-case-cancel>取消</button>'
      + '<button class="btn primary" type="button" data-ai-case-apply>创建选中用例</button>'
    + '</div>'
    + '</div>';
  document.body.appendChild(m);
  m.addEventListener("click", function(e){
    if(e.target.closest("[data-ai-case-close]") || e.target.closest("[data-ai-case-cancel]")){
      closeCaseDraftDialog();
      return;
    }
    if(e.target.closest("[data-ai-case-apply]")) applyCaseDraftDialog();
  });
  m.addEventListener("change", function(e){
    if(!caseDraftState || !e.target.matches("[data-ai-case-proj]")) return;
    caseDraftState.reqId = e.target.value;
    syncCaseDraftFoot();
  });
  return m;
}

function openCaseDraftDialog(draft){
  if(!draft || !draft.cases || !draft.cases.length) return;
  closeCaseDraftDialog();
  var m = ensureCaseDraftDialog();
  var projects = projectRefsEnriched(writableProjects());
  var pid = draft.reqId || "";
  if(pid && !projects.some(function(p){ return p.id === pid; })) pid = "";
  if(!pid && projects.length === 1) pid = projects[0].id;
  var title = draft.sourceTitle || "上传文件";
  var srcLabel = draft.source === "file" ? "上传文件" : (draft.sourceTitle || "来源");
  var tableMode = draft.importMode === "table";
  var msg;
  if(tableMode){
    msg = "从「" + srcLabel + "」《" + title + "》按表头解析出 " + draft.cases.length + " 条测试用例草稿，创建后归属所选项目";
    if(draft.totalRows) msg += "（数据行 " + draft.totalRows + " 行）";
    if(draft.headerRow) msg += "，表头在第 " + draft.headerRow + " 行";
    if(draft.skippedRows) msg += "，跳过 " + draft.skippedRows + " 行";
    msg += "。标题、前置条件、优先级、分类、类型、阶段和步骤都能直接改，也能批量设置；没勾的不会创建。";
    if(draft.ignoredColumns && draft.ignoredColumns.length){
      msg += " 未导入的列：" + draft.ignoredColumns.slice(0, 6).join("、")
        + (draft.ignoredColumns.length > 6 ? " 等 " + draft.ignoredColumns.length + " 列" : "") + "。";
    }
  } else {
    msg = "从「" + srcLabel + "」《" + title + "》整理出 " + draft.cases.length + " 条测试用例草稿，创建后归属所选项目。"
      + "标题、前置条件、优先级、分类、类型、阶段和步骤都能直接改，也能用一句话让 AI 调整；没勾的不会创建。";
    if(draft.truncated) msg += " 文件内容较长，只读取了前 12000 字。";
  }
  var warns = (draft.warnings || []).filter(Boolean);
  if(warns.length){
    msg += " 提示：" + warns.slice(0, 3).join("；") + (warns.length > 3 ? " 等 " + warns.length + " 条" : "") + "。";
  }
  m.querySelector("#aiCaseDraftTitle").textContent = (tableMode ? "表格导入用例 · " : "AI 生成用例 · ") + title;
  m.querySelector("#aiCaseDraftMsg").textContent = msg;
  m.querySelector("#aiCaseDraftUsage").textContent = aiUsageText(draft.usage);
  m.querySelector("[data-ai-case-proj]").innerHTML =
    '<option value="">请选择项目</option>' + projectOptionsHTML(projects, pid);
  caseDraftState = { draft: draft, reqId: pid, applying: false, progress: "", board: null };
  var board = mountDraftBoard({
    kind: "case",
    root: m.querySelector("#aiCaseDraftList"),
    drafts: draft.cases,
    context: { sourceTitle: title, sourceLabel: srcLabel, showDemand: false },
    options: {},
    onSelectionChange: function(){ syncCaseDraftFoot(); }
  });
  caseDraftState.board = board;
  syncCaseDraftFoot();
  UI.openModal(m);
}

function syncCaseDraftFoot(){
  if(!caseDraftState) return;
  var m = document.getElementById("dlgAiCaseDraft");
  if(!m) return;
  var btn = m.querySelector("[data-ai-case-apply]");
  if(!btn) return;
  var count = caseDraftState.board ? caseDraftState.board.selectedCount() : 0;
  if(caseDraftState.applying){
    btn.disabled = true;
    btn.textContent = caseDraftState.progress || "创建中…";
    return;
  }
  btn.disabled = count === 0 || !caseDraftState.reqId;
  btn.textContent = count ? "创建选中 " + count + " 条用例" : "创建选中用例";
}

function collectCaseDraftCases(){
  if(!caseDraftState || !caseDraftState.board) return [];
  var picked = [];
  caseDraftState.board.getSelected().forEach(function(it){
    var title = String(it.title || "").trim();
    if(!title) return;
    picked.push({
      title: title,
      precondition: it.precondition || "",
      testData: it.testData || "",
      module: String(it.module || "").trim(),
      priority: it.priority || "P2",
      caseType: it.caseType || "",
      stage: it.stage || "",
      steps: (it.steps || []).map(function(s){ return { action: s.action, expected: s.expected }; }),
      reason: it.reason || "",
      draftIndex: it.index
    });
  });
  return picked;
}

function applyCaseDraftDialog(){
  if(!caseDraftState || caseDraftState.applying) return;
  var picked = collectCaseDraftCases();
  if(!picked.length){ toast("至少选一条要创建的用例", "warn"); return; }
  if(!caseDraftState.reqId){ toast("请选择要创建到的项目", "warn"); return; }
  var reqId = caseDraftState.reqId;
  caseDraftState.applying = true;
  caseDraftState.progress = "创建中…";
  syncCaseDraftFoot();
  applyCaseDraftsChunked(reqId, null, picked, function(done, total){
    if(!caseDraftState) return;
    caseDraftState.progress = done < total ? "创建中 " + done + "/" + total + "…" : "处理中…";
    syncCaseDraftFoot();
  }).then(function(r){
    if(!caseDraftState) return;
    var msg = "已创建 " + r.created + " 条用例";
    if(r.skipped) msg += "，跳过 " + r.skipped + " 条同名";
    msg += aiApplyFailText(r.failed, "条");
    closeCaseDraftDialog();
    toast(msg, r.failed && r.failed.length ? "warn" : "fs");
    appendNote(msg + "。");
    refreshTestCasesAfterCaseDraft(reqId);
  }).catch(function(ex){
    if(!caseDraftState) return;
    caseDraftState.applying = false;
    caseDraftState.progress = "";
    syncCaseDraftFoot();
    if(ex && ex.partial && ex.partial.created > 0){
      var pmsg = "已创建 " + ex.partial.created + " 条，后续批次失败：" + ((ex && ex.message) || "请检查网络后重试");
      toast(pmsg, "warn");
      appendNote(pmsg + "。");
      refreshTestCasesAfterCaseDraft(reqId);
      return;
    }
    toast((ex && ex.message) || "新建失败", "bad");
  });
}

function refreshTestCasesAfterCaseDraft(reqId){
  if(activeView !== "testcases") return;
  loadView("testcases").then(function(m){
    if(m && m.reloadCurrentTestCases) m.reloadCurrentTestCases(reqId);
  }).catch(function(){ /* 列表刷新失败不影响已创建结果 */ });
}

function closeCaseDraftDialog(){
  if(caseDraftState && caseDraftState.board){
    try{ caseDraftState.board.destroy(); }catch(e){ /* noop */ }
  }
  caseDraftState = null;
  var m = document.getElementById("dlgAiCaseDraft");
  if(!m) return;
  if(m.classList.contains("open")) UI.closeModal(m);
  else m.classList.remove("open");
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

function appendUser(text, images, files){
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
  if(files && files.length){
    var fbox = document.createElement("div");
    fbox.className = "ai-msg-files";
    files.forEach(function(it){
      var chip = document.createElement("div");
      chip.className = "ai-msg-file";
      chip.title = it.name || "文件";
      chip.innerHTML = icon("docW", 13) + '<span>' + esc(it.name || "文件") + '</span>'
        + (it.size ? '<em>' + esc(formatFileSize(it.size)) + '</em>' : "");
      fbox.appendChild(chip);
    });
    el.appendChild(fbox);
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
  if(!meta.skipDecorate){
    try{ decorateResultCard(el, meta); }catch(e){ /* 结果卡增强失败不影响回答展示 */ }
  }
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

/* 需求缺口候选：按回答里的服务端顺序编号，勾选后生成批量新建确认草稿 */
function appendDemandGapPicker(container, gaps){
  var rows = (gaps || []).filter(function(g){ return g && g.demandId; });
  if(!rows.length) return;
  var creatable = rows.filter(function(g){ return g.canCreateTask; }).length;
  var wrap = document.createElement("div");
  wrap.className = "ai-gap-picker";
  wrap.setAttribute("data-ai-gap-picker", "1");
  var list = rows.map(function(g, i){
    var off = !g.canCreateTask;
    var meta = [g.projectName || "未知项目", g.priority || "", g.statusName || STATUS_NAME[g.status] || "",
      (g.gaps || []).join("、")].filter(Boolean).join(" · ");
    return '<div class="ai-gap-row' + (off ? ' off' : '') + '">' +
      '<label class="ai-check ai-gap-main">' +
        '<input type="checkbox" data-ai-gap-check value="' + esc(g.demandId) + '"' + (off ? ' disabled' : '') + ' />' +
        '<span class="ai-gap-idx">' + (i + 1) + '.</span>' +
        '<span class="ai-gap-title">' + esc(g.title || g.demandId) + '</span>' +
      '</label>' +
      '<div class="ai-gap-meta">' + esc(meta) + '</div>' +
      (off && g.disabledReason ? '<div class="ai-gap-reason">' + esc(g.disabledReason) + '</div>' : '') +
    '</div>';
  }).join("");
  wrap.innerHTML = '<div class="ai-gap-head">可新建工作项的需求缺口 · 共 ' + rows.length + ' 条，其中 ' +
      creatable + ' 条可新建</div>' +
    '<div class="ai-gap-list">' + list + '</div>' +
    '<div class="ai-gap-foot">' +
      '<label class="ai-gap-all"><input type="checkbox" data-ai-gap-all' + (creatable ? '' : ' disabled') +
        ' /> 全选可新建</label>' +
      '<span class="ai-gap-count" data-ai-gap-count>已选 0 条</span>' +
      '<div class="ai-gap-btns">' +
        '<button class="btn sm" type="button" data-ai-gap-create disabled>为选中 0 个需求新建工作项</button>' +
        '<button class="btn sm primary" type="button" data-ai-gap-all-create' + (creatable ? '' : ' disabled') + '>' +
          (creatable > 20 ? '全部补齐（共 ' + creatable + ' 条，需分批）' : '全部补齐（' + creatable + '）') + '</button>' +
      '</div>' +
    '</div>';
  var links = container.querySelector(".ai-links");
  var actions = container.querySelector(".ai-actions");
  container.insertBefore(wrap, links || actions || null);
  scrollBottom();
}

function syncGapPicker(wrap){
  if(!wrap) return;
  var checks = Array.prototype.slice.call(wrap.querySelectorAll("[data-ai-gap-check]"))
    .filter(function(el){ return !el.disabled; });
  var picked = checks.filter(function(el){ return el.checked; }).length;
  var all = wrap.querySelector("[data-ai-gap-all]");
  if(all){
    all.checked = checks.length > 0 && picked === checks.length;
    all.indeterminate = picked > 0 && picked < checks.length;
  }
  var count = wrap.querySelector("[data-ai-gap-count]");
  if(count) count.textContent = "已选 " + picked + " 条";
  var createBtn = wrap.querySelector("[data-ai-gap-create]");
  if(createBtn){
    createBtn.disabled = picked === 0;
    createBtn.textContent = "为选中 " + picked + " 个需求新建工作项";
  }
  var allBtn = wrap.querySelector("[data-ai-gap-all-create]");
  if(allBtn) allBtn.disabled = checks.length === 0;
}

function createDemandTasksFromPicker(wrap, all){
  if(!wrap || wrap.getAttribute("data-busy")) return;
  var checks = Array.prototype.slice.call(wrap.querySelectorAll("[data-ai-gap-check]"))
    .filter(function(el){ return !el.disabled; });
  var ids = checks.filter(function(el){ return all || el.checked; })
    .map(function(el){ return el.value; });
  if(!ids.length){ toast("请先勾选至少一条可新建工作项的需求", "warn"); return; }
  if(ids.length > 20){
    toast("单次最多为 20 条需求新建工作项，请先勾选不超过 20 条，分两批新建", "warn");
    return;
  }
  wrap.setAttribute("data-busy", "1");
  Array.prototype.slice.call(wrap.querySelectorAll("button")).forEach(function(b){ b.disabled = true; });
  API.post("/api/ai/assistant/demand-tasks/draft", { demandIds: ids }).then(function(res){
    wrap.removeAttribute("data-busy");
    syncGapPicker(wrap);
    handleResponse(res || {});
  }).catch(function(ex){
    wrap.removeAttribute("data-busy");
    syncGapPicker(wrap);
    appendError((ex && ex.message) || "生成确认草稿失败，请稍后重试");
  });
}

/* 需求适配推荐：只读展示候选成员与依据，不提供自动指派 */
var ASSIGN_SOURCE_LABEL = {
  demand_reviewer: "需求评审人",
  demand_creator: "需求创建人",
  category_history: "同模块历史",
  project_history: "同项目历史",
  similar_demand: "相似需求",
  workload: "当前负载"
};

function appendDemandAssignList(container, rows){
  var list = (rows || []).filter(function(r){ return r && r.demandId; });
  if(!list.length) return;
  var wrap = document.createElement("div");
  wrap.className = "ai-assign-list";
  wrap.setAttribute("data-ai-assign-list", "1");
  var html = list.map(function(r){
    var meta = [r.projectName || "未知项目", r.priority || "", r.statusName || STATUS_NAME[r.status] || ""]
      .filter(Boolean).join(" · ");
    var cands = (r.candidates || []).slice(0, 3).map(function(c){
      var pct = Math.round((Number(c.confidence) || 0) * 100);
      var tags = [ASSIGN_SOURCE_LABEL[c.source] || c.source || ""].filter(Boolean);
      if(c.lowConfidence) tags.push("仅供参考");
      var load = (typeof c.loadPct === "number" ? "负载 " + c.loadPct + "%" : "") +
        (c.overloaded ? "（已超载）" : "");
      var who = [c.department, c.jobTitle].filter(Boolean).join(" · ");
      return '<div class="ai-assign-cand">' +
        '<div class="ai-assign-cand-head">' +
          '<span class="ai-assign-name">' + esc(c.name || c.userId || "未命名成员") + '</span>' +
          '<span class="ai-assign-score">' + pct + '%</span>' +
          tags.map(function(t){ return '<span class="ai-assign-tag">' + esc(t) + '</span>'; }).join("") +
        '</div>' +
        '<div class="ai-assign-sub">' + esc([who, load].filter(Boolean).join(" · ")) + '</div>' +
        (c.reason ? '<div class="ai-assign-reason">' + esc(c.reason) + '</div>' : '') +
      '</div>';
    }).join("");
    return '<div class="ai-assign-row">' +
      '<div class="ai-assign-demand">' +
        '<span class="ai-assign-title">' + esc(r.title || r.demandId) + '</span>' +
        '<div class="ai-assign-meta">' + esc(meta) + '</div>' +
      '</div>' +
      '<div class="ai-assign-cands">' + (cands || '<div class="ai-assign-sub">暂无可推荐成员</div>') + '</div>' +
    '</div>';
  }).join("");
  wrap.innerHTML = '<div class="ai-assign-head">需求适配推荐 · 共 ' + list.length +
      ' 条（仅推荐，不会自动指派；需要时可继续让我为缺口需求新建工作项并预填推荐负责人）</div>' +
    '<div class="ai-assign-rows">' + html + '</div>';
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
var NOTE_REQUIRED = { rej: 1, replan: 1, unplan: 1, cancel: 1, restore: 1, hold: 1, defer: 1 };
var ACTION_NAME = { pass: "通过", rej: "拒绝", plan: "排期", replan: "调期", unpass: "撤回评审",
  unplan: "撤销排期", cancel: "取消", restore: "恢复", reopen: "重新打开",
  claim_review: "认领评审", candidate: "列入候选", uncandidate: "移出候选",
  hold: "冻结", unhold: "解冻", defer: "暂缓" };
var STATUS_NAME = { review: "待评审", pass: "已通过", plan: "已排期", done: "已完成", closed: "已关闭", rej: "已拒绝", canceled: "已取消", cancelled: "已取消" };
/* 拒绝 / 取消的落点是已关闭（关闭原因区分），重开回到待评审，恢复回到已通过 */
var TARGET_STATUS = { pass: "pass", rej: "closed", plan: "plan", replan: "plan", unpass: "review",
  reopen: "review", unplan: "pass", restore: "pass", cancel: "closed", defer: "closed",
  claim_review: "review", candidate: "review", uncandidate: "review" };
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
  record_release: "待确认的发布记录", release_plan_action: "待确认的发布计划动作",
  demand_delivery_judge: "待确认的人工交付判定",
  version_action: "待确认的版本状态流转", set_branch_status: "待确认的分支状态流转",
  task_lifecycle: "待确认的工作项生命周期", copy_task: "待确认的工作项复制",
  move_task_project: "待确认的所属项目调整", subtask_action: "待确认的检查项动作",
  claim_test: "待确认的测试负责人", timer_control: "待确认的计时操作",
  manage_watchers: "待确认的关注人变更",
  demand_trash: "待确认的需求回收站操作", manage_demand_docs: "待确认的需求文档关联",
  reorder_demand: "待确认的需求排序", manage_comment: "待确认的评论操作",
  update_doc_body: "待确认的文档正文更新", manage_doc: "待确认的文档操作",
  manage_doc_share: "待确认的文档分享", manage_doc_comments: "待确认的文档评论",
  manage_doc_category: "待确认的文档分类", manage_doc_template: "待确认的文档模板",
  manage_test_case: "待确认的用例操作", manage_test_plan: "待确认的测试计划操作",
  manage_case_set: "待确认的用例集操作", manage_test_module: "待确认的用例目录操作",
  manage_case_comment: "待确认的用例评论",
  manage_version_member: "待确认的版本相关人员", manage_version_comment: "待确认的版本评论",
  manage_version_docs: "待确认的版本文档挂载", receive_test_submission: "待确认的提测接收",
  manage_delivery_note: "待确认的交付说明操作", manage_release_plan_share: "待确认的发布计划分享",
  manage_branch: "待确认的分支操作", milestone_action: "待确认的里程碑动作",
  delete_risk: "待确认的风险删除", manage_category: "待确认的分类操作",
  manage_dependency: "待确认的依赖操作",
  manage_project: "待确认的项目操作", manage_project_set: "待确认的项目集操作",
  manage_column: "待确认的看板列操作", manage_transition: "待确认的流转规则",
  manage_member: "待确认的成员操作", manage_invite: "待确认的邀请操作",
  manage_space: "待确认的空间设置", manage_policy: "待确认的权限策略",
  manage_profile: "待确认的个人资料", manage_notification_prefs: "待确认的通知偏好",
  manage_work_hours: "待确认的计时设置", manage_automation: "待确认的自动化设置",
  manager_nudge: "待确认的催办", manage_notify: "待确认的空间推送",
  manage_gantt_share: "待确认的甘特分享", manage_gantt_baseline: "待确认的甘特基线",
  branch_outcome: "待确认的分支人工判定", risk_from_task: "待确认的工作项转风险",
  manage_release_prep: "待确认的发布准备",
  manage_priorities: "待确认的优先级设置", manage_catchup: "待确认的补记操作",
  create_demand_tasks: "待确认的批量新建工作项" };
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
/* 文档正文 / 管理 / 分享 / 评论 / 分类 / 模板：枚举与服务端 normalize* 方法保持一致 */
var DOC_BODY_MODE_OPTIONS = [["replace","覆盖整篇"],["append","追加到末尾"],["prepend","插入到开头"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var DOC_MANAGE_ACTION_OPTIONS = [["publish","发布"],["unpublish","撤回发布"],["status","修改状态"],
  ["favorite","收藏"],["unfavorite","取消收藏"],["duplicate","复制文档"],["trash","移入回收站"],
  ["restore","从回收站恢复"],["purge","彻底删除"],["move_project","更换项目"],
  ["restore_version","恢复历史版本"],["reorder","调整顺序"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var DOC_STATUS_OPTIONS = [["draft","草稿"],["active","进行中"],["done","已完成"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var DOC_ORDER_OPTIONS = [["first","移到最前"],["last","移到最后"],["before","移到某篇之前"],["after","移到某篇之后"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var SHARE_ACTION_OPTIONS = [["create","生成/重置分享链接"],["revoke","撤销分享链接"],["notify","通知成员"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var SHARE_NOTIFY_SCOPE_OPTIONS = [["project","项目成员"],["workspace","空间成员"],["members","文档指定成员"],["users","指定成员"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var DOC_COMMENT_ACTION_OPTIONS = [["create","发表评论"],["edit","编辑评论"],["delete","删除评论"],
  ["resolve","标记解决"],["unresolve","重新打开"],["react","表情回应"],["to_task","转为工作项"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var DOC_CATEGORY_ACTION_OPTIONS = [["create","新建分类"],["rename","重命名"],["visibility","调整可见范围"],["delete","删除分类"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var DOC_TEMPLATE_ACTION_OPTIONS = [["save","新建/更新模板"],["delete","删除模板"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var DOC_TEMPLATE_FORMAT_OPTIONS = [["markdown","Markdown"],["html","富文本 HTML"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
/* 批次5：用例 / 测试计划 / 用例集 / 目录 / 评论 */
var CASE_MANAGE_ACTION_OPTIONS = [["copy","复制用例"],["delete","删除用例"],["batch_delete","批量删除"],
  ["batch_update","批量调整"],["move","移动目录"],["reorder","调整顺序"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var TEST_PLAN_MANAGE_ACTION_OPTIONS = [["update","更新计划"],["delete","删除计划"],["batch_status","批量改状态"],
  ["batch_version","批量关联版本"],["batch_delete","批量删除"],["set_required","设置发布必测"],
  ["add_cases","加入用例"],["add_regression","加入回归用例"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var CASE_SET_ACTION_OPTIONS = [["create","新建用例集"],["update","编辑用例集"],["delete","删除用例集"],
  ["delete_pack","整包删除"],["order","调整顺序"],["add_members","加入用例"],["remove_members","移出用例"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var CASE_MODULE_ACTION_OPTIONS = [["create","新建目录"],["rename","重命名目录"],["move","移动目录"],
  ["delete","删除目录"],["order","调整顺序"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var CASE_COMMENT_ACTION_OPTIONS = [["create","发表评论"],["delete","删除评论"]]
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
/* 批次7：分支管理 / 里程碑动作 / 分类删除排序 / 依赖管理，取值与服务端 normalize* 枚举一致 */
var BRANCH_MANAGE_ACTION_OPTIONS = [["create","新建分支"],["update","编辑分支"],["delete","删除分支"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var MILESTONE_ACTION_OPTIONS = [["reschedule","改期"],["cancel","取消里程碑"],
  ["achieve","确认达成"],["revoke","撤销达成"]].map(function(o){ return { value:o[0], label:o[1] }; });
var CATEGORY_MANAGE_ACTION_OPTIONS = [["delete","删除分类"],["reorder","调整同级顺序"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var CATEGORY_ORDER_POSITION_OPTIONS = [["first","移到同级最前"],["last","移到同级最后"],
  ["before","移到参照分类之前"],["after","移到参照分类之后"]].map(function(o){ return { value:o[0], label:o[1] }; });
var DEPENDENCY_MANAGE_ACTION_OPTIONS = [["update","修改类型或滞后"],["delete","删除依赖"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
/* 批次8：项目 / 项目集 / 看板列 / 流转矩阵，取值与服务端 normalize* 枚举一致 */
var PROJECT_MANAGE_ACTION_OPTIONS = [["create","新建项目"],["update","修改项目"],["archive","归档项目"],
  ["restore","取消归档"],["delete","删除项目"],["move_set","调整项目集"],["reorder","调整顺序"],
  ["first_release","标记首版上线"]].map(function(o){ return { value:o[0], label:o[1] }; });
var PROJECT_STATUS_OPTIONS = [["active","进行中"],["done","已完成"],["hold","挂起"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var PROJECT_TEMPLATE_OPTIONS = [["blank","空白项目"],["standard","标准项目"],["test","测试项目"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var PROJECT_SET_ACTION_OPTIONS = [["create","新建项目集"],["update","修改项目集"],["delete","删除项目集"],
  ["reorder","调整顺序"]].map(function(o){ return { value:o[0], label:o[1] }; });
var COLUMN_ACTION_OPTIONS = [["create","新建看板列"],["update","修改看板列"],["order","调整顺序"],
  ["delete","删除看板列"]].map(function(o){ return { value:o[0], label:o[1] }; });
var COLUMN_RULE_OPTIONS = [["normal","正常计时"],["waiting","不计时"],["ended","结束计时"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var TRANSITION_ACTION_OPTIONS = [["save","设置流转规则"],["reset","恢复默认流转"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var TRANSITION_RULE_OPTIONS = [["allow","允许直接移动"],["reason","移动时填写原因"],["deny","禁止直接移动"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var MEMBER_ACTION_OPTIONS = [["role","调整空间角色"],["department","修改部门"],["company","修改公司"],
  ["job_title","修改岗位"],["remove","移出空间"]].map(function(o){ return { value:o[0], label:o[1] }; });
var MEMBER_ROLE_OPTIONS = [["owner","空间主"],["admin","管理员"],["member","成员"],["viewer","查看者"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var INVITE_ACTION_OPTIONS = [["create","生成邀请链接"],["revoke","撤销邀请链接"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var INVITE_ACCESS_OPTIONS = [["write","可参与"],["test","可测试"],["read","只读"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var SPACE_ACTION_OPTIONS = [["rename","修改空间名称"],["delete","删除空间"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var POLICY_ACTION_OPTIONS = [["release_access","发布维护权限"],["publication_access","人工标记发布权限"],
  ["bug_close_access","缺陷关闭权限"],["access_policy","档位能力配置"],["member_labels","成员标签字典"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var POLICY_LABEL_KIND_OPTIONS = [["role","职能"],["company","公司"],["department","部门"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var POLICY_LABEL_ACTION_OPTIONS = [["add","新增"],["remove","移除"],["replace","整份替换"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var ORDER_POSITION_OPTIONS = [["first","移到最前"],["last","移到最后"],["before","移到参照项之前"],["after","移到参照项之后"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
/* 批次8：自动化 / 报告订阅 / 空间推送 / 甘特分享，取值与服务端 normalize* 枚举一致 */
var AUTOMATION_ACTION_OPTIONS = [["rules","自动化规则"],["report","报告订阅"],["report_send","立即发送报告"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var REPORT_TYPE_OPTIONS = [["weekly","每周工作小结"],["version","版本报告"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var REPORT_CHANNEL_OPTIONS = [["inapp","仅站内"],["email","仅邮件"],["both","站内 + 邮件"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var NOTIFY_CHANNEL_OPTIONS = [["webhook","企业微信 / 钉钉 webhook"],["serverchan","Server 酱"],["pushplus","PushPlus"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var GANTT_SHARE_ACTION_OPTIONS = [["create","生成只读分享链接"],["revoke","停止分享"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
/* 批次9：工作项转风险 / 甘特基线 / 分支人工判定 / 发布准备 */
var RISK_FROM_TASK_KIND_OPTIONS = [["overdue","逾期"],["blocked","阻塞"],["stagnant","停滞"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var GANTT_BASELINE_ACTION_OPTIONS = [["capture","按当前计划重拍基线"],["clear","清除基线"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var BRANCH_OUTCOME_OPTIONS = [["done","已合并"],["canceled","已取消"],["ignored","忽略"],["clear","撤销判定"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var PREP_ACTION_OPTIONS = [["notify","推送提醒"],["receipt","登记回执"],["check","确认工作项"],["uncheck","撤销确认"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var PREP_SCOPE_OPTIONS = [["all","全部可见成员"],["owners","仅计划负责人"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var PREP_STATE_OPTIONS = [["ok","已确认"],["risk","有风险"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var PREP_CHANNEL_OPTIONS = [["in_app","站内"],["email","邮件"],["wecom","企微"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
/* 批次10：优先级显示配置 / 周补记 */
var PRIORITY_ACTION_OPTIONS = [["update","调整显示名或颜色"],["reset","恢复内置默认"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var CATCHUP_ACTION_OPTIONS = [["start","开始本周补记"],["decision","处理一条工作项或风险"],
  ["time","登记工时归属"],["no_other_risk","确认无其他风险"],["submit","提交本周补记"],
  ["undo","撤销提交（5 分钟内）"],["skip","跳过本周补记"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var CATCHUP_WORK_DECISION_OPTIONS = [["accept","确认完成"],["skip","跳过（不算工作项）"],
  ["answer","更新状态"],["edit","修订标题或备注"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var CATCHUP_RISK_DECISION_OPTIONS = [["confirm","已确认风险"],["record","记录交付物"],
  ["ignore","忽略"],["unblock","解除阻塞"],["clear","撤销处理"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var CATCHUP_ANSWER_OPTIONS = ["完成","进行中","阻塞","不是工作项"]
  .map(function(v){ return { value:v, label:v }; });
var WEEKDAY_OPTIONS = [1,2,3,4,5,6,7].map(function(n){
  return { value:n, label:"周" + "一二三四五六日".charAt(n - 1) };
});
var SEND_HOUR_OPTIONS = (function(){
  var arr = [];
  for(var h = 0; h < 24; h++) arr.push({ value:h, label:two(h) + ":00" });
  return arr;
})();
var WORK_START_OPTIONS = (function(){
  var arr = [];
  for(var h = 0; h < 24; h++) arr.push({ value:h, label:two(h) + ":00" });
  return arr;
})();
var WORK_END_OPTIONS = (function(){
  var arr = [];
  for(var h = 1; h <= 24; h++) arr.push({ value:h, label:two(h) + ":00" });
  return arr;
})();
var WORK_MAX_OPTIONS = (function(){
  var arr = [];
  for(var h = 1; h <= 24; h++) arr.push({ value:h, label:h + " 小时" });
  return arr;
})();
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
      d.startDate, d.dueDate, d.description, d.linkDemandId, d.taskEstimateMinutes, d.taskTestEstimateMinutes];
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
    demandHoldUntil: d.demandHoldUntil || "",
    demandDecisionDueDate: d.demandDecisionDueDate || "",
    demandHeld: typeof d.demandHeld === "boolean" ? d.demandHeld : null,
    demandReviewerName: d.demandReviewerName || "",
    demandCandidateVersionName: d.demandCandidateVersionName || "",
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
    /* manage_dependency：动作与已定位的依赖 */
    dependencyAction: d.dependencyAction || "",
    dependencyId: d.dependencyId || "",
    dependencyCurrentType: d.dependencyCurrentType || "",
    dependencyCurrentLagDays: typeof d.dependencyCurrentLagDays === "number" ? d.dependencyCurrentLagDays : null,
    commentTargetType: d.commentTargetType === "demand" ? "demand" : (d.commentTargetType === "task" ? "task" : ""),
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
    /* update_doc_body：写入方式；正文复用 content */
    docBodyMode: d.docBodyMode || "",
    /* create_doc / update_doc_body：正文来自上传文件时的来源留痕 */
    docSourceKind: d.docSourceKind || "",
    docSourceFiles: d.docSourceFiles || "",
    docSourceFileCount: typeof d.docSourceFileCount === "number" ? d.docSourceFileCount : 0,
    /* manage_doc：发布 / 状态 / 收藏 / 复制 / 回收站 / 换项目 / 历史版本 / 排序 */
    docAction: d.docAction || "",
    docStatus: d.docStatus || "",
    docCurrentStatus: d.docCurrentStatus || "",
    docPublished: typeof d.docPublished === "boolean" ? d.docPublished : null,
    docTrashed: !!d.docTrashed,
    docCopyTitle: d.docCopyTitle || "",
    docMoveProjectId: d.docMoveProjectId || "",
    docMoveProjectName: d.docMoveProjectName || "",
    docMoveProjectQuery: d.docMoveProjectQuery || "",
    docMoveProjectOptions: list(d.docMoveProjectOptions),
    docHistoryId: d.docHistoryId || "",
    docHistoryTitle: d.docHistoryTitle || "",
    docHistoryCandidates: list(d.docHistoryCandidates),
    docOrderPosition: d.docOrderPosition || "",
    docOrderAnchorId: d.docOrderAnchorId || "",
    docOrderAnchorTitle: d.docOrderAnchorTitle || "",
    docOrderAnchorQuery: d.docOrderAnchorQuery || "",
    docOrderAnchorCandidates: list(d.docOrderAnchorCandidates),
    /* manage_doc_share */
    shareAction: d.shareAction || "",
    shareDays: typeof d.shareDays === "number" ? d.shareDays : null,
    shareAllowCopy: typeof d.shareAllowCopy === "boolean" ? d.shareAllowCopy : null,
    shareWatermark: d.shareWatermark || "",
    shareMaxVisits: typeof d.shareMaxVisits === "number" ? d.shareMaxVisits : null,
    shareNotifyScope: d.shareNotifyScope || "",
    shareUserIds: list(d.shareUserIds),
    shareUserNames: list(d.shareUserNames),
    shareUserOptions: list(d.shareUserOptions),
    shareNote: d.shareNote || "",
    shareActive: typeof d.shareActive === "boolean" ? d.shareActive : null,
    /* manage_doc_comments */
    docCommentAction: d.docCommentAction || "",
    docCommentId: d.docCommentId || "",
    docCommentQuery: d.docCommentQuery || "",
    docCommentContent: d.docCommentContent || "",
    docEmoji: d.docEmoji || "",
    docCommentCandidates: list(d.docCommentCandidates),
    docMentionUserIds: list(d.docMentionUserIds),
    docMentionNames: list(d.docMentionNames),
    docMentionOptions: list(d.docMentionOptions),
    /* manage_doc_category */
    docCategoryAction: d.docCategoryAction || "",
    docCategoryTargetId: d.docCategoryTargetId || "",
    docCategoryTargetName: d.docCategoryTargetName || "",
    docCategoryNameValue: d.docCategoryNameValue || "",
    docCategoryParentId: d.docCategoryParentId || "",
    docCategoryParentQuery: d.docCategoryParentQuery || "",
    docCategoryParentOptions: list(d.docCategoryParentOptions),
    docCategoryVisibility: d.docCategoryVisibility || "",
    docCategoryMemberIds: list(d.docCategoryMemberIds),
    docCategoryMemberOptions: list(d.docCategoryMemberOptions),
    /* manage_doc_template */
    docTemplateAction: d.docTemplateAction || "",
    docTemplateId: d.docTemplateId || "",
    docTemplateName: d.docTemplateName || "",
    docTemplateQuery: d.docTemplateQuery || "",
    docTemplateType: d.docTemplateType || "",
    docTemplateFormat: d.docTemplateFormat || "",
    docTemplateContent: d.docTemplateContent || "",
    docTemplateCandidates: list(d.docTemplateCandidates),
    /* 批次5：用例 / 测试计划 / 用例集 / 目录 / 评论 */
    caseAction: d.caseAction || "",
    caseActionName: d.caseActionName || "",
    caseTargetIds: list(d.caseTargetIds),
    caseTargetTitles: list(d.caseTargetTitles),
    caseTargetQueries: list(d.caseTargetQueries),
    caseUnmatchedQueries: list(d.caseUnmatchedQueries),
    caseOrderIds: list(d.caseOrderIds),
    caseOrderPosition: d.caseOrderPosition || "",
    caseMoveModuleId: d.caseMoveModuleId || "",
    caseMoveModuleName: d.caseMoveModuleName || "",
    caseMoveModuleQuery: d.caseMoveModuleQuery || "",
    caseModuleAll: !!d.caseModuleAll,
    planAction: d.planAction || "",
    planActionName: d.planActionName || "",
    planTargetIds: list(d.planTargetIds),
    planTargetTitles: list(d.planTargetTitles),
    planTargetQueries: list(d.planTargetQueries),
    planUnmatchedQueries: list(d.planUnmatchedQueries),
    planBatchStatus: d.planBatchStatus || "",
    planBatchVersionId: d.planBatchVersionId || "",
    planBatchVersionName: d.planBatchVersionName || "",
    planBatchVersionQuery: d.planBatchVersionQuery || "",
    planBatchVersionOptions: list(d.planBatchVersionOptions),
    planRequired: typeof d.planRequired === "boolean" ? d.planRequired : null,
    planBatchReason: d.planBatchReason || "",
    planCaseQueries: list(d.planCaseQueries),
    planCaseIds: list(d.planCaseIds),
    planCaseTitles: list(d.planCaseTitles),
    planCaseUnmatched: list(d.planCaseUnmatched),
    planCaseCandidates: list(d.planCaseCandidates),
    caseSetAction: d.caseSetAction || "",
    caseSetActionName: d.caseSetActionName || "",
    caseSetId: d.caseSetId || "",
    caseSetName: d.caseSetName || "",
    caseSetQuery: d.caseSetQuery || "",
    caseSetCurrentName: d.caseSetCurrentName || "",
    caseSetKind: d.caseSetKind || "manual",
    caseSetVisibility: d.caseSetVisibility || "",
    caseSetMemberIds: list(d.caseSetMemberIds),
    caseSetMemberOptions: list(d.caseSetMemberOptions),
    caseSetNote: d.caseSetNote || "",
    caseSetParentId: d.caseSetParentId || "",
    caseSetParentName: d.caseSetParentName || "",
    caseSetParentQuery: d.caseSetParentQuery || "",
    caseSetParentOptions: list(d.caseSetParentOptions),
    caseSetCandidates: list(d.caseSetCandidates),
    caseSetCaseCount: typeof d.caseSetCaseCount === "number" ? d.caseSetCaseCount : 0,
    caseModuleAction: d.caseModuleAction || "",
    caseModuleActionName: d.caseModuleActionName || "",
    caseModuleNodeId: d.caseModuleNodeId || "",
    caseModuleNodeName: d.caseModuleNodeName || "",
    caseModuleNodeQuery: d.caseModuleNodeQuery || "",
    caseModuleParentId: d.caseModuleParentId || "",
    caseModuleParentName: d.caseModuleParentName || "",
    caseModuleParentQuery: d.caseModuleParentQuery || "",
    caseModuleTargetId: d.caseModuleTargetId || "",
    caseModuleTargetName: d.caseModuleTargetName || "",
    caseModuleTargetQuery: d.caseModuleTargetQuery || "",
    caseModuleOrderPosition: d.caseModuleOrderPosition || "",
    caseModuleCandidates: list(d.caseModuleCandidates),
    caseCommentAction: d.caseCommentAction || "",
    caseCommentActionName: d.caseCommentActionName || "",
    caseCommentId: d.caseCommentId == null ? "" : String(d.caseCommentId),
    caseCommentQuery: d.caseCommentQuery || "",
    caseCommentPreview: d.caseCommentPreview || "",
    caseCommentCandidates: list(d.caseCommentCandidates),
    /* 批次6：版本人员 / 评论 / 文档挂载 / 提测 / 交付说明 / 计划分享 */
    versionMemberAction: d.versionMemberAction || "",
    versionMemberActionName: d.versionMemberActionName || "",
    versionMemberId: d.versionMemberId || "",
    versionMemberName: d.versionMemberName || "",
    versionMemberQuery: d.versionMemberQuery || "",
    versionMemberIds: list(d.versionMemberIds),
    versionMemberNames: list(d.versionMemberNames),
    versionMemberOptions: list(d.versionMemberOptions),
    versionMemberAddOptions: list(d.versionMemberAddOptions),
    versionMemberCurrentCount: typeof d.versionMemberCurrentCount === "number" ? d.versionMemberCurrentCount : 0,
    versionCommentAction: d.versionCommentAction || "",
    versionCommentActionName: d.versionCommentActionName || "",
    versionCommentId: d.versionCommentId || "",
    versionCommentQuery: d.versionCommentQuery || "",
    versionCommentPreview: d.versionCommentPreview || "",
    versionCommentCandidates: list(d.versionCommentCandidates),
    versionDocAction: d.versionDocAction || "",
    versionDocActionName: d.versionDocActionName || "",
    versionDocId: d.versionDocId || "",
    versionDocQuery: d.versionDocQuery || "",
    versionDocTitle: d.versionDocTitle || "",
    versionDocCandidates: list(d.versionDocCandidates),
    versionSubmissionId: d.versionSubmissionId || "",
    versionSubmissionRound: typeof d.versionSubmissionRound === "number" ? d.versionSubmissionRound : null,
    versionSubmissionOptions: list(d.versionSubmissionOptions),
    versionSubmissionRecipientCount: typeof d.versionSubmissionRecipientCount === "number" ? d.versionSubmissionRecipientCount : 0,
    versionSubmissionReceivedCount: typeof d.versionSubmissionReceivedCount === "number" ? d.versionSubmissionReceivedCount : 0,
    deliveryNoteAction: d.deliveryNoteAction || "",
    deliveryNoteActionName: d.deliveryNoteActionName || "",
    deliveryNoteAudience: d.deliveryNoteAudience || "",
    deliveryNoteSupportContact: d.deliveryNoteSupportContact || "",
    deliveryNoteAcceptance: d.deliveryNoteAcceptance || "",
    deliveryNoteSummary: d.deliveryNoteSummary || "",
    deliveryNoteNote: d.deliveryNoteNote || "",
    deliveryNoteTone: d.deliveryNoteTone || "",
    deliveryNoteSnapshotId: d.deliveryNoteSnapshotId || "",
    deliveryNoteDocNo: d.deliveryNoteDocNo || "",
    deliveryNoteRevision: typeof d.deliveryNoteRevision === "number" ? d.deliveryNoteRevision : null,
    deliveryNoteSnapshotOptions: list(d.deliveryNoteSnapshotOptions),
    deliveryShareDays: typeof d.deliveryShareDays === "number" ? d.deliveryShareDays : null,
    deliveryShareAllowDownload: typeof d.deliveryShareAllowDownload === "boolean" ? d.deliveryShareAllowDownload : null,
    deliveryShareWatermark: d.deliveryShareWatermark || "",
    planShareAction: d.planShareAction || "",
    planShareActionName: d.planShareActionName || "",
    planShareUrl: d.planShareUrl || "",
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
    /* manage_branch：动作与可编辑字段；编辑时服务端只回目标值，当前值由选中分支后补取 */
    branchAction: d.branchAction || "",
    branchName: d.branchName || "",
    branchTargetBranch: d.branchTargetBranch || "",
    branchDeleteRemote: !!d.branchDeleteRemote,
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
    /* milestone_action：动作、原因与当前状态名称 */
    milestoneAction: d.milestoneAction || "",
    milestoneReason: d.milestoneReason || "",
    milestoneCurrentStatusName: d.milestoneCurrentStatusName || "",
    categoryAction: d.categoryAction || "",
    categoryTargetId: d.categoryTargetId || "",
    categoryTargetName: d.categoryTargetName || "",
    categoryNameValue: d.categoryNameValue || "",
    categoryParentId: d.categoryParentId || "",
    categoryParentQuery: d.categoryParentQuery || "",
    categoryTargetOptions: list(d.categoryTargetOptions),
    /* manage_category：删除的迁移目标 / 排序位置与同级参照 */
    categoryMoveTargetId: d.categoryMoveTargetId || "",
    categoryMoveTargetName: d.categoryMoveTargetName || "",
    categoryMoveTargetOptions: list(d.categoryMoveTargetOptions),
    categoryOrderPosition: d.categoryOrderPosition || "",
    categoryOrderAnchorId: d.categoryOrderAnchorId || "",
    categoryOrderAnchorName: d.categoryOrderAnchorName || "",
    categoryOrderAnchorOptions: list(d.categoryOrderAnchorOptions),
    categorySiblingCount: typeof d.categorySiblingCount === "number" ? d.categorySiblingCount : 0,
    /* 批次8：项目 / 项目集 / 看板列 / 流转矩阵 */
    projectAction: d.projectAction || "",
    projectId: d.projectId || "",
    projectQuery: d.projectQuery || "",
    projectTitle: d.projectTitle || "",
    projectCandidates: list(d.projectCandidates),
    projectNameValue: d.projectNameValue || "",
    projectDescription: d.projectDescription || "",
    projectObjective: d.projectObjective || "",
    projectOwnerUserId: d.projectOwnerUserId || "",
    projectSetId: d.projectSetId || "",
    projectSetName: d.projectSetName || "",
    projectSetQuery: d.projectSetQuery || "",
    projectSetOptions: list(d.projectSetOptions),
    projectStatus: d.projectStatus || "",
    projectTemplate: d.projectTemplate || "",
    projectPlannedStart: d.projectPlannedStart || "",
    projectPlannedEnd: d.projectPlannedEnd || "",
    projectArchived: typeof d.projectArchived === "boolean" ? d.projectArchived : null,
    projectDeleteConfirm: d.projectDeleteConfirm || "",
    projectOrderPosition: d.projectOrderPosition || "",
    projectOrderAnchorId: d.projectOrderAnchorId || "",
    projectOrderAnchorName: d.projectOrderAnchorName || "",
    projectOrderAnchorQuery: d.projectOrderAnchorQuery || "",
    projectOrderAnchorCandidates: list(d.projectOrderAnchorCandidates),
    projectFirstReleaseDate: d.projectFirstReleaseDate || "",
    setAction: d.setAction || "",
    setId: d.setId || "",
    setQuery: d.setQuery || "",
    setName: d.setName || "",
    setCandidates: list(d.setCandidates),
    setNameValue: d.setNameValue || "",
    setDescription: d.setDescription || "",
    setOwnerUserId: d.setOwnerUserId || "",
    setStatus: d.setStatus || "",
    setColor: d.setColor || "",
    setPlannedStart: d.setPlannedStart || "",
    setPlannedEnd: d.setPlannedEnd || "",
    setOrderPosition: d.setOrderPosition || "",
    setOrderAnchorId: d.setOrderAnchorId || "",
    setOrderAnchorName: d.setOrderAnchorName || "",
    setOrderAnchorQuery: d.setOrderAnchorQuery || "",
    setOrderAnchorCandidates: list(d.setOrderAnchorCandidates),
    columnAction: d.columnAction || "",
    columnId: d.columnId || "",
    columnQuery: d.columnQuery || "",
    columnCurrentName: d.columnCurrentName || "",
    columnCandidates: list(d.columnCandidates),
    columnNameValue: d.columnNameValue || "",
    columnColor: d.columnColor || "",
    columnRule: d.columnRule || "",
    columnOrderPosition: d.columnOrderPosition || "",
    columnOrderAnchorId: d.columnOrderAnchorId || "",
    columnOrderAnchorName: d.columnOrderAnchorName || "",
    columnOrderAnchorQuery: d.columnOrderAnchorQuery || "",
    columnOrderAnchorCandidates: list(d.columnOrderAnchorCandidates),
    transitionAction: d.transitionAction || "",
    transitionFromId: d.transitionFromId || "",
    transitionFromName: d.transitionFromName || "",
    transitionFromOptions: list(d.transitionFromOptions),
    transitionToId: d.transitionToId || "",
    transitionToName: d.transitionToName || "",
    transitionToOptions: list(d.transitionToOptions),
    transitionRule: d.transitionRule || "",
    memberAction: d.memberAction || "",
    memberActionName: d.memberActionName || "",
    memberUserId: d.memberUserId || "",
    memberQuery: d.memberQuery || "",
    memberName: d.memberName || "",
    memberUsername: d.memberUsername || "",
    memberCurrentRole: d.memberCurrentRole || "",
    memberSelf: !!d.memberSelf,
    memberCandidates: list(d.memberCandidates),
    memberOptions: list(d.memberOptions),
    memberUserIds: list(d.memberUserIds),
    memberNames: list(d.memberNames),
    memberUnresolvedQueries: list(d.memberUnresolvedQueries),
    memberRole: d.memberRole || "",
    memberCompany: typeof d.memberCompany === "string" ? d.memberCompany : null,
    memberJobTitle: typeof d.memberJobTitle === "string" ? d.memberJobTitle : null,
    memberDepartment: typeof d.memberDepartment === "string" ? d.memberDepartment : null,
    memberDeleteConfirm: d.memberDeleteConfirm || "",
    inviteAction: d.inviteAction || "",
    inviteActionName: d.inviteActionName || "",
    inviteEmail: d.inviteEmail || "",
    inviteQuery: d.inviteQuery || "",
    inviteTargetId: d.inviteTargetId || "",
    inviteTargetName: d.inviteTargetName || "",
    inviteCandidates: list(d.inviteCandidates),
    inviteGrantProjectIds: list(d.inviteGrantProjectIds),
    inviteGrantProjectNames: list(d.inviteGrantProjectNames),
    inviteGrantAccesses: list(d.inviteGrantAccesses),
    inviteGrantProjectOptions: list(d.inviteGrantProjectOptions),
    inviteUnresolvedGrants: list(d.inviteUnresolvedGrants),
    spaceAction: d.spaceAction || "",
    spaceActionName: d.spaceActionName || "",
    spaceName: d.spaceName || "",
    spaceCurrentName: d.spaceCurrentName || "",
    spaceDeleteConfirm: d.spaceDeleteConfirm || "",
    spacePersonal: !!d.spacePersonal,
    spaceSoleOwner: !!d.spaceSoleOwner,
    policyAction: d.policyAction || "",
    policyActionName: d.policyActionName || "",
    policyScopeOptions: list(d.policyScopeOptions),
    policyScopes: list(d.policyScopes),
    policyCurrentScopes: list(d.policyCurrentScopes),
    policyUnresolvedScopes: list(d.policyUnresolvedScopes),
    policyTier: d.policyTier || "",
    policyTierOptions: list(d.policyTierOptions),
    policyCapOptions: list(d.policyCapOptions),
    policyWriteCaps: list(d.policyWriteCaps),
    policyTestCaps: list(d.policyTestCaps),
    policyCurrentWriteCaps: list(d.policyCurrentWriteCaps),
    policyCurrentTestCaps: list(d.policyCurrentTestCaps),
    policyUnresolvedCaps: list(d.policyUnresolvedCaps),
    policyLabelKindOptions: list(d.policyLabelKindOptions),
    policyLabelKind: d.policyLabelKind || "",
    policyLabelAction: d.policyLabelAction || "",
    policyLabelValues: list(d.policyLabelValues),
    policyLabelCurrentValues: list(d.policyLabelCurrentValues),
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
    publicationScopeText: d.publicationScopeText || "",
    /* record_release：记录正式发布 */
    releaseResult: d.releaseResult || "",
    releaseEnvironment: d.releaseEnvironment || "production",
    releaseOperation: d.releaseOperation || "deploy",
    releaseOccurredAt: d.releaseOccurredAt || "",
    releaseTaskIds: list(d.releaseTaskIds),
    releaseTaskTitles: list(d.releaseTaskTitles),
    releaseTaskCount: typeof d.releaseTaskCount === "number" ? d.releaseTaskCount : 0,
    releaseCandidates: list(d.releaseCandidates),
    releaseNotes: d.releaseNotes || "",
    releaseFailureReason: d.releaseFailureReason || "",
    releaseDeviationReason: d.releaseDeviationReason || "",
    releaseNeedsDeviation: !!d.releaseNeedsDeviation,
    releaseWarnings: list(d.releaseWarnings),
    /* release_plan_action：发布计划收口 / 重开 / 删除 */
    releasePlanAction: d.releasePlanAction || "",
    releasePlanActionNote: d.releasePlanActionNote || "",
    /* demand_delivery_judge：人工交付判定 */
    deliveryAction: d.deliveryAction || "judge",
    deliveryStage: d.deliveryStage || "",
    deliveryStageName: d.deliveryStageName || "",
    deliveryEffectiveOn: d.deliveryEffectiveOn || "",
    deliveryNote: d.deliveryNote || "",
    deliveryRevision: typeof d.deliveryRevision === "number" ? d.deliveryRevision : null,
    /* task_lifecycle / copy_task / move_task_project */
    taskLifecycleAction: d.taskLifecycleAction || "",
    taskLifecycleReason: d.taskLifecycleReason || "",
    taskLifecycleNote: d.taskLifecycleNote || "",
    taskLifecycleForce: !!d.taskLifecycleForce,
    taskCopyTitle: d.taskCopyTitle || "",
    taskMoveProjectId: d.taskMoveProjectId || "",
    taskMoveProjectName: d.taskMoveProjectName || "",
    taskMoveProjectQuery: d.taskMoveProjectQuery || "",
    taskMoveProjectOptions: list(d.taskMoveProjectOptions),
    /* subtask_action */
    subtaskAction: d.subtaskAction || "",
    subtaskId: d.subtaskId == null ? "" : String(d.subtaskId),
    subtaskTitle: d.subtaskTitle || "",
    subtaskQuery: d.subtaskQuery || "",
    subtaskCandidates: list(d.subtaskCandidates),
    /* claim_test / timer_control */
    testClaimAction: d.testClaimAction || "",
    testerUserId: d.testerUserId || "",
    testerName: d.testerName || "",
    testerOptions: list(d.testerOptions),
    timerAction: d.timerAction || "",
    taskTimerRunning: typeof d.taskTimerRunning === "boolean" ? d.taskTimerRunning : null,
    /* manage_watchers */
    watcherAction: d.watcherAction === "remove" ? "remove" : (d.watcherAction === "add" ? "add" : ""),
    watcherTargetType: d.watcherTargetType || "",
    watcherTargetQuery: d.watcherTargetQuery || "",
    watcherTargetId: d.watcherTargetId || "",
    watcherTargetName: d.watcherTargetName || "",
    watcherTargetCandidates: list(d.watcherTargetCandidates),
    watcherUserId: d.watcherUserId || "",
    watcherUserName: d.watcherUserName || "",
    watcherMemberQuery: d.watcherMemberQuery || "",
    watcherUserOptions: list(d.watcherUserOptions),
    /* demand_trash / manage_demand_docs / reorder_demand */
    demandTrashAction: d.demandTrashAction || "",
    demandDocAction: d.demandDocAction || "",
    demandOrderPosition: d.demandOrderPosition || "",
    demandOrderAnchorId: d.demandOrderAnchorId || "",
    demandOrderAnchorTitle: d.demandOrderAnchorTitle || "",
    demandOrderAnchorQuery: d.demandOrderAnchorQuery || "",
    demandOrderAnchorCandidates: list(d.demandOrderAnchorCandidates),
    /* manage_comment */
    commentAction: d.commentAction || "",
    commentId: d.commentId == null ? "" : String(d.commentId),
    commentQuery: d.commentQuery || "",
    commentContent: d.commentContent || "",
    commentTargetTitle: d.commentTargetTitle || "",
    commentCandidates: list(d.commentCandidates),
    /* update_task：预估工时（分钟） */
    taskEstimateMinutes: typeof d.taskEstimateMinutes === "number" ? d.taskEstimateMinutes : null,
    taskTestEstimateMinutes: typeof d.taskTestEstimateMinutes === "number" ? d.taskTestEstimateMinutes : null,
    /* 批次8：个人资料 / 通知偏好 / 计时设置 */
    profileDisplayName: d.profileDisplayName || "",
    profileCurrentDisplayName: d.profileCurrentDisplayName || "",
    profileEmail: typeof d.profileEmail === "string" ? d.profileEmail : null,
    profileCurrentEmail: d.profileCurrentEmail || "",
    notifyPrefEventOptions: list(d.notifyPrefEventOptions),
    notifyPrefEventType: d.notifyPrefEventType || "",
    notifyPrefEventName: d.notifyPrefEventName || "",
    notifyPrefInApp: typeof d.notifyPrefInApp === "boolean" ? d.notifyPrefInApp : null,
    notifyPrefEmail: typeof d.notifyPrefEmail === "boolean" ? d.notifyPrefEmail : null,
    notifyPrefWecom: typeof d.notifyPrefWecom === "boolean" ? d.notifyPrefWecom : null,
    notifyPrefCurrentInApp: !!d.notifyPrefCurrentInApp,
    notifyPrefCurrentEmail: !!d.notifyPrefCurrentEmail,
    notifyPrefCurrentWecom: typeof d.notifyPrefCurrentWecom === "boolean" ? d.notifyPrefCurrentWecom : null,
    workStartHour: typeof d.workStartHour === "number" ? d.workStartHour : null,
    workEndHour: typeof d.workEndHour === "number" ? d.workEndHour : null,
    workMaxHours: typeof d.workMaxHours === "number" ? d.workMaxHours : null,
    workCurrentStartHour: typeof d.workCurrentStartHour === "number" ? d.workCurrentStartHour : 9,
    workCurrentEndHour: typeof d.workCurrentEndHour === "number" ? d.workCurrentEndHour : 18,
    workCurrentMaxHours: typeof d.workCurrentMaxHours === "number" ? d.workCurrentMaxHours : 8,
    /* 批次8：自动化规则 / 报告订阅 */
    automationAction: d.automationAction || "",
    automationActionName: d.automationActionName || "",
    automationRuleOptions: list(d.automationRuleOptions),
    automationRules: Object.assign({}, d.automationRules || {}),
    automationCurrentRules: Object.assign({}, d.automationCurrentRules || {}),
    automationOverdueDays: typeof d.automationOverdueDays === "number" ? d.automationOverdueDays : null,
    automationCurrentOverdueDays: typeof d.automationCurrentOverdueDays === "number" ? d.automationCurrentOverdueDays : null,
    reportType: d.reportType || "",
    reportTypeName: d.reportTypeName || "",
    reportTypeOptions: list(d.reportTypeOptions),
    reportEnabled: typeof d.reportEnabled === "boolean" ? d.reportEnabled : null,
    reportCurrentEnabled: !!d.reportCurrentEnabled,
    reportChannels: d.reportChannels || "",
    reportCurrentChannels: d.reportCurrentChannels || "",
    reportWeekday: typeof d.reportWeekday === "number" ? d.reportWeekday : null,
    reportCurrentWeekday: typeof d.reportCurrentWeekday === "number" ? d.reportCurrentWeekday : null,
    reportSendHour: typeof d.reportSendHour === "number" ? d.reportSendHour : null,
    reportCurrentSendHour: typeof d.reportCurrentSendHour === "number" ? d.reportCurrentSendHour : null,
    reportMailEnabled: typeof d.reportMailEnabled === "boolean" ? d.reportMailEnabled : true,
    reportVersionId: d.reportVersionId || "",
    reportVersionTitle: d.reportVersionTitle || "",
    reportVersionCandidates: list(d.reportVersionCandidates),
    /* 批次8：管理催办 */
    nudgeTaskIds: list(d.nudgeTaskIds),
    nudgeTaskTitles: list(d.nudgeTaskTitles),
    nudgeQueries: list(d.nudgeQueries),
    nudgeUnresolvedQueries: list(d.nudgeUnresolvedQueries),
    nudgeCandidates: list(d.nudgeCandidates),
    nudgeOverdueCount: typeof d.nudgeOverdueCount === "number" ? d.nudgeOverdueCount : 0,
    nudgeAll: !!d.nudgeAll,
    /* 批次8：空间推送开关 */
    notifyEnabled: typeof d.notifyEnabled === "boolean" ? d.notifyEnabled : null,
    notifyCurrentEnabled: !!d.notifyCurrentEnabled,
    notifyInAppEnabled: typeof d.notifyInAppEnabled === "boolean" ? d.notifyInAppEnabled : null,
    notifyCurrentInAppEnabled: !!d.notifyCurrentInAppEnabled,
    notifyChannel: d.notifyChannel || "",
    notifyCurrentChannel: d.notifyCurrentChannel || "",
    notifyChannelOptions: list(d.notifyChannelOptions),
    notifyConfigured: !!d.notifyConfigured,
    /* 批次8：甘特只读分享 */
    ganttShareAction: d.ganttShareAction || "",
    ganttShareActionName: d.ganttShareActionName || "",
    ganttShareActive: !!d.ganttShareActive,
    ganttShareExpiresAt: d.ganttShareExpiresAt || "",
    ganttShareUrl: d.ganttShareUrl || "",
    /* 批次9：工作项转风险 / 甘特基线 / 分支人工判定 / 发布准备 */
    riskKind: d.riskKind || "overdue",
    riskKindName: d.riskKindName || "",
    baselineAction: d.baselineAction || "",
    baselineActionName: d.baselineActionName || "",
    baselineCount: typeof d.baselineCount === "number" ? d.baselineCount : 0,
    baselineAt: d.baselineAt || "",
    branchOutcome: d.branchOutcome || "",
    branchOutcomeName: d.branchOutcomeName || "",
    branchOutcomeReason: d.branchOutcomeReason || "",
    branchOutcomeNote: d.branchOutcomeNote || "",
    branchQueries: list(d.branchQueries),
    branchOutcomeIds: list(d.branchOutcomeIds),
    branchOutcomeTitles: list(d.branchOutcomeTitles),
    branchUnmatchedQueries: list(d.branchUnmatchedQueries),
    branchOutcomeCandidates: list(d.branchOutcomeCandidates),
    prepAction: d.prepAction || "",
    prepActionName: d.prepActionName || "",
    prepScope: d.prepScope || "all",
    prepOnlyUnconfirmed: !!d.prepOnlyUnconfirmed,
    prepChannels: list(d.prepChannels),
    prepState: d.prepState || "",
    prepNote: d.prepNote || "",
    prepRecipientCount: typeof d.prepRecipientCount === "number" ? d.prepRecipientCount : null,
    prepUnconfirmedCount: typeof d.prepUnconfirmedCount === "number" ? d.prepUnconfirmedCount : null,
    prepEmailAvailable: typeof d.prepEmailAvailable === "boolean" ? d.prepEmailAvailable : null,
    prepTaskQuery: d.prepTaskQuery || "",
    prepTaskId: d.prepTaskId || "",
    prepTaskTitle: d.prepTaskTitle || "",
    prepTaskCandidates: list(d.prepTaskCandidates),
    prepMineTotal: typeof d.prepMineTotal === "number" ? d.prepMineTotal : 0,
    prepMinePending: typeof d.prepMinePending === "number" ? d.prepMinePending : 0,
    prepReceiptState: d.prepReceiptState || "",
    /* 批次10：优先级显示配置 / 周补记 */
    priorityAction: d.priorityAction || "",
    priorityActionName: d.priorityActionName || "",
    priorityCode: d.priorityCode || "",
    priorityName: d.priorityName || "",
    priorityColor: d.priorityColor || "",
    priorityCurrentName: d.priorityCurrentName || "",
    priorityCurrentColor: d.priorityCurrentColor || "",
    priorityRows: list(d.priorityRows),
    catchupAction: d.catchupAction || "",
    catchupActionName: d.catchupActionName || "",
    catchupWeek: d.catchupWeek || "",
    catchupWeekStart: d.catchupWeekStart || "",
    catchupWeekEnd: d.catchupWeekEnd || "",
    catchupStatus: d.catchupStatus || "",
    catchupStatusLabel: d.catchupStatusLabel || "",
    catchupDraftKey: d.catchupDraftKey || "",
    catchupDraftTitle: d.catchupDraftTitle || "",
    catchupKind: d.catchupKind || "",
    catchupDecision: d.catchupDecision || "",
    catchupDecisionName: d.catchupDecisionName || "",
    catchupAnswer: d.catchupAnswer || "",
    catchupTitle: d.catchupTitle || "",
    catchupNote: d.catchupNote || "",
    catchupDraftOptions: list(d.catchupDraftOptions),
    catchupUnmatchedQueries: list(d.catchupUnmatchedQueries),
    catchupTimeCells: list(d.catchupTimeCells),
    catchupTimeLabels: list(d.catchupTimeLabels),
    catchupNoOtherRiskValue: typeof d.catchupNoOtherRiskValue === "boolean" ? d.catchupNoOtherRiskValue : null,
    catchupPendingCount: typeof d.catchupPendingCount === "number" ? d.catchupPendingCount : 0,
    catchupTotalCount: typeof d.catchupTotalCount === "number" ? d.catchupTotalCount : 0,
    /* create_demand_tasks：为缺口需求逐条新建工作项 */
    demandTaskItems: list(d.demandTaskItems).map(function(it){
      return {
        demandId: it.demandId || "",
        demandTitle: it.demandTitle || "",
        title: it.title || "",
        selected: it.selected !== false,
        reqId: it.reqId || "",
        projectName: it.projectName || "",
        priority: it.priority || "",
        status: it.status || "",
        statusName: it.statusName || "",
        gaps: list(it.gaps),
        plannedStart: it.plannedStart || "",
        plannedEnd: it.plannedEnd || "",
        expectDate: it.expectDate || "",
        disabledReason: it.disabledReason || "",
        ownerUserId: it.ownerUserId || "",
        ownerName: it.ownerName || "",
        ownerReason: it.ownerReason || ""
      };
    }),
    demandTaskTotal: typeof d.demandTaskTotal === "number" ? d.demandTaskTotal : null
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
    || draft.action === "copy_test_plan" || draft.action === "manage_test_plan";
  var planDates = draft.action === "create_test_plan" || draft.action === "copy_test_plan"
    || draft.action === "manage_test_plan"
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
    priority: draft.action === "manage_test_case"
      ? (draft.caseAction === "batch_update" ? (draft.priority || "") : "")
      : (draft.priority || ""),
    startDate: draft.startDate || null,
    dueDate: draft.dueDate || null,
    targetDate: draft.action === "create_version" || draft.action === "update_version"
      ? (draft.targetDate || null)
      : (draft.action === "milestone_action" && draft.milestoneAction === "reschedule"
        ? (draft.milestoneTargetDate || null) : null),
    severity: draft.severity || "",
    boardColumn: draft.boardColumn || "backlog",
    fromDemand: !!draft.fromDemand,
    bindTask: draft.action === "create_demand" && !!draft.bindTask,
    bindTaskId: draft.action === "create_demand" && draft.bindTask ? (draft.bindTaskId || "") : "",
    taskId: draft.action === "update_task" || draft.action === "move_task" || draft.action === "add_subtask"
      || draft.action === "add_dependency" || (draft.action === "add_comment" && draft.commentTargetType === "task")
      || draft.action === "log_time" || draft.action === "task_lifecycle" || draft.action === "copy_task"
      || draft.action === "move_task_project" || draft.action === "subtask_action"
      || draft.action === "claim_test" || draft.action === "timer_control" || draft.action === "manage_dependency"
      || (draft.action === "manage_comment" && draft.commentTargetType === "task") ? (draft.taskId || "") : "",
    taskQuery: draft.taskQuery || "",
    demandQuery: draft.demandQuery || "",
    demandId: draft.fromDemand ? (draft.demandId || "") : (draft.action === "update_demand"
      || draft.action === "demand_trash" || draft.action === "manage_demand_docs" || draft.action === "reorder_demand"
      || (draft.action === "add_comment" && draft.commentTargetType === "demand")
      || (draft.action === "manage_comment" && draft.commentTargetType === "demand") ? (draft.demandId || "") : ""),
    dependsOnTaskId: draft.action === "add_dependency" || draft.action === "manage_dependency"
      ? (draft.dependsOnTaskId || "") : "",
    dependencyType: draft.action === "add_dependency" ? (draft.dependencyType || "FS")
      : draft.action === "manage_dependency" ? (draft.dependencyType || "") : "",
    lagDays: draft.action === "add_dependency" ? draft.lagDays
      : draft.action === "manage_dependency" ? draft.lagDays : null,
    commentTargetType: draft.action === "add_comment" || draft.action === "manage_comment"
      ? draft.commentTargetType : "",
    timeDate: draft.action === "log_time" ? (draft.timeDate || null) : null,
    minutes: draft.action === "log_time" ? draft.minutes : null,
    forUserId: draft.action === "log_time" ? (draft.forUserId || "") : "",
    timeNote: draft.action === "log_time" ? (draft.timeNote || "") : "",
    targetColumn: draft.action === "move_task" ? (draft.targetColumn || "") : "",
    reason: draft.action === "move_task" ? (draft.reason || "")
      : draft.action === "milestone_action" ? (draft.milestoneReason || "") : "",
    demandAction: draft.action === "demand_action" ? (draft.demandAction || "") : "",
    note: draft.action === "manage_branch" ? (draft.branchNote || "")
      : draft.action === "milestone_action" ? (draft.note || "")
      : draft.action === "demand_action" || draft.action === "move_task"
        || draft.action === "create_test_plan" || draft.action === "set_test_plan_status"
        || draft.action === "manage_test_plan"
        ? (draft.note || draft.reason || "") : "",
    ownerUserId: draft.action === "update_task" || draft.action === "create_task"
      || draft.action === "create_test_plan" || draft.action === "manage_test_plan"
      || draft.action === "assign_test_plan_cases"
      || draft.action === "batch_update_tasks" || draft.action === "create_demand_tasks"
      || draft.action === "save_release_plan" || draft.action === "save_milestone"
      || draft.action === "grant_project_access" || draft.action === "manage_branch"
      ? (draft.ownerUserId || "") : "",
    linkDemandId: draft.action === "update_task" ? (draft.linkDemandId || "") : "",
    linkDemandQuery: draft.action === "update_task" ? (draft.linkDemandQuery || "") : "",
    /* batch_update_tasks：一次调整多条工作项的公共字段 */
    taskIds: draft.action === "batch_update_tasks" ? list(draft.taskIds) : [],
    taskQueries: draft.action === "batch_update_tasks" ? list(draft.taskQueries) : [],
    demandIds: draft.action === "create_demand_tasks"
      ? (draft.demandTaskItems || []).filter(function(it){ return !it.disabledReason && it.selected !== false; })
        .map(function(it){ return it.demandId; }) : [],
    planCaseIds: (draft.action === "remove_test_plan_cases" || draft.action === "manage_test_plan")
      ? list(draft.planCaseIds) : [],
    planId: draft.planId || "",
    planTitle: draft.planTitle || "",
    planQuery: draft.planQuery || "",
    planStatus: draft.planStatus || "",
    /* update_doc：目标与待改字段 */
    docId: draft.action === "update_doc" || draft.action === "manage_demand_docs"
      || draft.action === "update_doc_body" || draft.action === "manage_doc"
      || draft.action === "manage_doc_share" || draft.action === "manage_doc_comments"
      ? (draft.docId || "") : "",
    docQuery: draft.action === "update_doc" || draft.action === "manage_demand_docs"
      || draft.action === "update_doc_body" || draft.action === "manage_doc"
      || draft.action === "manage_doc_share" || draft.action === "manage_doc_comments"
      ? (draft.docQuery || "") : "",
    categoryQuery: draft.action === "update_task" ? (draft.taskCategoryQuery || "")
      : draft.action === "update_doc" ? (draft.docCategoryQuery || "")
      : draft.action === "manage_doc_category" && !draft.docCategoryTargetId ? (draft.docCategoryQuery || "")
      : (draft.categoryQuery || ""),
    parentDocQuery: draft.action === "update_doc" ? (draft.docParentQuery || "") : "",
    parentDocId: draft.action === "update_doc" ? (draft.docParentId || "") : "",
    /* update_case：目标与字段 */
    caseId: draft.action === "update_case" || draft.action === "run_test_case"
      || draft.action === "file_case_defect" || draft.action === "manage_case_comment"
      ? (draft.caseId || "") : "",
    caseQuery: draft.action === "update_case" || draft.action === "run_test_case"
      || draft.action === "file_case_defect" || draft.action === "manage_case_comment"
      ? (draft.caseQuery || "") : "",
    precondition: (draft.action === "update_case" || draft.action === "create_test_case") ? (draft.precondition || "") : "",
    testData: (draft.action === "update_case" || draft.action === "create_test_case") ? (draft.testData || "") : "",
    caseType: (draft.action === "update_case" || draft.action === "create_test_case") ? (draft.caseType || "") : "",
    stage: (draft.action === "update_case" || draft.action === "create_test_case") ? (draft.stage || "") : "",
    moduleQuery: (draft.action === "update_case" || draft.action === "create_test_case") ? (draft.caseModuleQuery || "")
      : draft.action === "manage_test_case" ? (draft.caseMoveModuleQuery || "")
      : draft.action === "manage_test_module" ? (draft.caseModuleNodeQuery || "") : "",
    moduleId: (draft.action === "update_case" || draft.action === "create_test_case") ? (draft.caseModuleId || "")
      : draft.action === "manage_test_case" ? (draft.caseMoveModuleId || "")
      : draft.action === "manage_test_module" ? (draft.caseModuleNodeId || "") : "",
    steps: (draft.action === "update_case" || draft.action === "create_test_case") ? list(draft.steps) : null,
    /* update_version：目标与待改字段 */
    versionId: draft.action === "update_version" || draft.action === "update_version_scope"
      || draft.action === "backfill_version_demands" || draft.action === "save_release_plan"
      || draft.action === "version_action"
      ? (draft.versionId || "") : "",
    versionQuery: draft.action === "update_version" || draft.action === "update_version_scope"
      || draft.action === "backfill_version_demands" || draft.action === "save_release_plan"
      || draft.action === "version_action"
      || (draft.action === "manage_test_plan" && draft.planAction === "batch_version")
      ? (draft.action === "manage_test_plan" ? (draft.planBatchVersionQuery || "") : (draft.versionQuery || "")) : "",
    versionAction: draft.action === "update_version_scope" ? (draft.versionAction || "") : "",
    lifecycleAction: draft.action === "version_action" ? (draft.lifecycleAction || "") : "",
    versionLifecycleReason: draft.action === "version_action" ? (draft.versionLifecycleReason || "") : "",
    branchAction: draft.action === "manage_branch" ? (draft.branchAction || "") : "",
    name: draft.action === "manage_branch" ? (draft.branchName || "") : "",
    targetBranch: draft.action === "manage_branch" ? (draft.branchTargetBranch || "") : "",
    deleteRemote: draft.action === "manage_branch" ? (draft.branchDeleteRemote ? "true" : "false") : "",
    branchId: (draft.action === "set_branch_status" || draft.action === "manage_branch")
      ? (draft.branchId || "") : "",
    branchQuery: (draft.action === "set_branch_status" || draft.action === "manage_branch")
      ? (draft.branchQuery || "") : "",
    branchStatus: (draft.action === "set_branch_status" || draft.action === "manage_branch")
      ? (draft.branchStatus || "") : "",
    branchNote: (draft.action === "set_branch_status" || draft.action === "manage_branch")
      ? (draft.branchNote || "") : "",
    /* milestone_action / manage_category：续聊时把动作与目标带回，模型只改用户提到的部分 */
    milestoneAction: draft.action === "milestone_action" ? (draft.milestoneAction || "") : "",
    categoryAction: draft.action === "manage_category" ? (draft.categoryAction || "") : "",
    categoryId: draft.action === "manage_category" ? (draft.categoryTargetId || "") : "",
    targetQuery: draft.action === "manage_category" ? (draft.categoryMoveTargetName || "") : "",
    position: draft.action === "manage_category" ? (draft.categoryOrderPosition || "") : "",
    anchorQuery: draft.action === "manage_category" ? (draft.categoryOrderAnchorName || "") : "",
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
    milestoneQuery: draft.action === "save_milestone" || draft.action === "milestone_action"
      ? (draft.milestoneQuery || "") : "",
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
    riskId: draft.action === "save_risk" || draft.action === "delete_risk" ? (draft.riskId || "") : "",
    riskQuery: draft.action === "save_risk" || draft.action === "delete_risk" ? (draft.riskQuery || "") : "",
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
    publicationNote: draft.action === "publication_judge" ? (draft.publicationNote || "") : "",
    /* record_release */
    releaseResult: draft.action === "record_release" ? (draft.releaseResult || "") : "",
    releaseEnvironment: draft.action === "record_release" ? (draft.releaseEnvironment || "production") : "",
    releaseOperation: draft.action === "record_release" ? (draft.releaseOperation || "deploy") : "",
    releaseTaskIds: draft.action === "record_release" ? list(draft.releaseTaskIds) : [],
    releaseNotes: draft.action === "record_release" ? (draft.releaseNotes || "") : "",
    releaseFailureReason: draft.action === "record_release" ? (draft.releaseFailureReason || "") : "",
    releaseDeviationReason: draft.action === "record_release" ? (draft.releaseDeviationReason || "") : "",
    /* release_plan_action */
    releasePlanAction: draft.action === "release_plan_action" ? (draft.releasePlanAction || "") : "",
    releasePlanActionNote: draft.action === "release_plan_action" ? (draft.releasePlanActionNote || "") : "",
    /* demand_delivery_judge */
    deliveryAction: draft.action === "demand_delivery_judge" ? (draft.deliveryAction || "judge") : "",
    deliveryStage: draft.action === "demand_delivery_judge" ? (draft.deliveryStage || "") : "",
    deliveryEffectiveOn: draft.action === "demand_delivery_judge" ? (draft.deliveryEffectiveOn || null) : null,
    deliveryNote: draft.action === "demand_delivery_judge" ? (draft.deliveryNote || "") : "",
    deliveryRevision: draft.action === "demand_delivery_judge" ? draft.deliveryRevision : null,
    /* task_lifecycle / copy_task / move_task_project */
    taskLifecycleAction: draft.action === "task_lifecycle" ? (draft.taskLifecycleAction || "") : "",
    taskLifecycleReason: draft.action === "task_lifecycle" ? (draft.taskLifecycleReason || "") : "",
    taskLifecycleNote: draft.action === "task_lifecycle" ? (draft.taskLifecycleNote || "") : "",
    taskLifecycleForce: draft.action === "task_lifecycle" ? !!draft.taskLifecycleForce : false,
    taskCopyTitle: draft.action === "copy_task" ? (draft.taskCopyTitle || "") : "",
    taskMoveProjectId: draft.action === "move_task_project" ? (draft.taskMoveProjectId || "") : "",
    /* subtask_action / claim_test / timer_control */
    subtaskAction: draft.action === "subtask_action" ? (draft.subtaskAction || "") : "",
    subtaskId: draft.action === "subtask_action" ? (draft.subtaskId || "") : "",
    subtaskTitle: draft.action === "subtask_action" ? (draft.subtaskTitle || "") : "",
    testClaimAction: draft.action === "claim_test" ? (draft.testClaimAction || "") : "",
    testerUserId: draft.action === "claim_test" ? (draft.testerUserId || "") : "",
    timerAction: draft.action === "timer_control" ? (draft.timerAction || "") : "",
    /* manage_watchers */
    watcherAction: draft.action === "manage_watchers" ? (draft.watcherAction || "") : "",
    watcherTargetType: draft.action === "manage_watchers" ? (draft.watcherTargetType || "") : "",
    watcherTargetQuery: draft.action === "manage_watchers" ? (draft.watcherTargetId ? "" : (draft.watcherTargetQuery || "")) : "",
    watcherTargetId: draft.action === "manage_watchers" ? (draft.watcherTargetId || "") : "",
    watcherUserId: draft.action === "manage_watchers" ? (draft.watcherUserId || "") : "",
    /* update_task：预估工时按分钟回传，0 表示清空 */
    estimateMinutes: draft.action === "update_task" && typeof draft.taskEstimateMinutes === "number"
      ? draft.taskEstimateMinutes : null,
    testEstimateMinutes: draft.action === "update_task" && typeof draft.taskTestEstimateMinutes === "number"
      ? draft.taskTestEstimateMinutes : null,
    /* demand_action：冻结恢复日期 / 暂缓复核日期 */
    demandHoldUntil: draft.action === "demand_action" ? (draft.demandHoldUntil || null) : null,
    demandDecisionDueDate: draft.action === "demand_action" ? (draft.demandDecisionDueDate || null) : null,
    /* demand_trash / manage_demand_docs / reorder_demand */
    demandTrashAction: draft.action === "demand_trash" ? (draft.demandTrashAction || "") : "",
    demandDocAction: draft.action === "manage_demand_docs" ? (draft.demandDocAction || "") : "",
    demandOrderPosition: draft.action === "reorder_demand" ? (draft.demandOrderPosition || "") : "",
    demandOrderAnchorId: draft.action === "reorder_demand" ? (draft.demandOrderAnchorId || "") : "",
    demandOrderAnchorQuery: draft.action === "reorder_demand" && !draft.demandOrderAnchorId
      ? (draft.demandOrderAnchorQuery || "") : "",
    /* manage_comment */
    commentAction: draft.action === "manage_comment" || draft.action === "manage_case_comment"
      ? (draft.commentAction || draft.caseCommentAction || "") : "",
    commentId: draft.action === "manage_comment" || draft.action === "manage_case_comment"
      ? (draft.commentId || draft.caseCommentId || "") : "",
    commentQuery: draft.action === "manage_comment" && !draft.commentId ? (draft.commentQuery || "")
      : (draft.action === "manage_case_comment" && !draft.caseCommentId ? (draft.caseCommentQuery || "") : ""),
    commentContent: draft.action === "manage_comment" ? (draft.commentContent || "") : "",
    /* update_doc_body / manage_doc */
    docBodyMode: draft.action === "update_doc_body" ? (draft.docBodyMode || "") : "",
    docAction: draft.action === "manage_doc" ? (draft.docAction || "") : "",
    docStatus: draft.action === "manage_doc" ? (draft.docStatus || "") : "",
    docCopyTitle: draft.action === "manage_doc" ? (draft.docCopyTitle || "") : "",
    docMoveProjectId: draft.action === "manage_doc" ? (draft.docMoveProjectId || "") : "",
    docHistoryId: draft.action === "manage_doc" ? (draft.docHistoryId || "") : "",
    docOrderPosition: draft.action === "manage_doc" ? (draft.docOrderPosition || "") : "",
    docOrderAnchorId: draft.action === "manage_doc" ? (draft.docOrderAnchorId || "") : "",
    docOrderAnchorQuery: draft.action === "manage_doc" && !draft.docOrderAnchorId
      ? (draft.docOrderAnchorQuery || "") : "",
    /* manage_doc_share */
    shareAction: draft.action === "manage_doc_share" ? (draft.shareAction || "") : "",
    shareDays: draft.action === "manage_doc_share" ? draft.shareDays : null,
    shareAllowCopy: draft.action === "manage_doc_share" ? draft.shareAllowCopy : null,
    shareWatermark: draft.action === "manage_doc_share" ? (draft.shareWatermark || "") : "",
    shareMaxVisits: draft.action === "manage_doc_share" ? draft.shareMaxVisits : null,
    shareNotifyScope: draft.action === "manage_doc_share" ? (draft.shareNotifyScope || "") : "",
    shareUserIds: draft.action === "manage_doc_share" ? list(draft.shareUserIds) : [],
    shareNote: draft.action === "manage_doc_share" ? (draft.shareNote || "") : "",
    /* manage_doc_comments */
    docCommentAction: draft.action === "manage_doc_comments" ? (draft.docCommentAction || "") : "",
    docCommentId: draft.action === "manage_doc_comments" ? (draft.docCommentId || "") : "",
    docCommentQuery: draft.action === "manage_doc_comments" && !draft.docCommentId
      ? (draft.docCommentQuery || "") : "",
    docCommentContent: draft.action === "manage_doc_comments" ? (draft.docCommentContent || "") : "",
    docEmoji: draft.action === "manage_doc_comments" ? (draft.docEmoji || "") : "",
    docMentionUserIds: draft.action === "manage_doc_comments" ? list(draft.docMentionUserIds) : [],
    /* manage_doc_category */
    docCategoryAction: draft.action === "manage_doc_category" ? (draft.docCategoryAction || "") : "",
    docCategoryTargetId: draft.action === "manage_doc_category" ? (draft.docCategoryTargetId || "") : "",
    docCategoryNameValue: draft.action === "manage_doc_category" ? (draft.docCategoryNameValue || "") : "",
    docCategoryParentId: draft.action === "manage_doc_category" ? (draft.docCategoryParentId || "") : "",
    docCategoryParentQuery: draft.action === "manage_doc_category" && !draft.docCategoryParentId
      ? (draft.docCategoryParentQuery || "") : "",
    docCategoryVisibility: draft.action === "manage_doc_category" ? (draft.docCategoryVisibility || "") : "",
    docCategoryMemberIds: draft.action === "manage_doc_category" ? list(draft.docCategoryMemberIds) : [],
    /* manage_doc_template / create_doc */
    docTemplateAction: draft.action === "manage_doc_template" ? (draft.docTemplateAction || "") : "",
    docTemplateId: (draft.action === "manage_doc_template" || draft.action === "create_doc")
      ? (draft.docTemplateId || "") : "",
    docTemplateName: draft.action === "manage_doc_template" ? (draft.docTemplateName || "") : "",
    docTemplateQuery: (draft.action === "manage_doc_template" || draft.action === "create_doc")
      ? (draft.docTemplateQuery || "") : "",
    docTemplateType: draft.action === "manage_doc_template" ? (draft.docTemplateType || "") : "",
    docTemplateFormat: draft.action === "manage_doc_template" ? (draft.docTemplateFormat || "") : "",
    docTemplateContent: draft.action === "manage_doc_template" ? (draft.docTemplateContent || "") : "",
    /* 批次5：用例 / 计划 / 用例集 / 目录 / 评论 */
    caseAction: draft.action === "manage_test_case" ? (draft.caseAction || "") : "",
    caseQueries: draft.action === "manage_test_case" ? list(draft.caseTargetQueries)
      : (draft.action === "manage_case_set" ? list(draft.caseTargetQueries)
      : (draft.action === "manage_test_plan" ? list(draft.planCaseQueries) : [])),
    caseModuleAll: draft.action === "manage_test_case" ? !!draft.caseModuleAll : false,
    position: draft.action === "manage_test_case" ? (draft.caseOrderPosition || "")
      : ((draft.action === "manage_test_module" || draft.action === "manage_case_set")
      ? (draft.caseModuleOrderPosition || "") : ""),
    planAction: draft.action === "manage_test_plan" ? (draft.planAction || "") : "",
    planQueries: draft.action === "manage_test_plan" ? list(draft.planTargetQueries) : [],
    planBatchStatus: draft.action === "manage_test_plan" ? (draft.planBatchStatus || "") : "",
    required: draft.action === "manage_test_plan" ? draft.planRequired : null,
    caseSetAction: draft.action === "manage_case_set" ? (draft.caseSetAction || "") : "",
    caseSetId: draft.action === "manage_case_set" ? (draft.caseSetId || "") : "",
    caseSetQuery: draft.action === "manage_case_set" && !draft.caseSetId ? (draft.caseSetQuery || "") : "",
    name: draft.action === "manage_case_set" ? (draft.caseSetName || "")
      : (draft.action === "manage_test_module" ? (draft.title || "") : ""),
    kind: draft.action === "manage_case_set" ? (draft.caseSetKind || "manual") : "",
    visibility: draft.action === "manage_case_set" ? (draft.caseSetVisibility || "") : "",
    memberIds: draft.action === "manage_case_set" ? list(draft.caseSetMemberIds) : [],
    caseSetNote: draft.action === "manage_case_set" ? (draft.caseSetNote || "") : "",
    parentQuery: draft.action === "manage_case_set" ? (draft.caseSetParentQuery || "")
      : (draft.action === "manage_test_module" ? (draft.caseModuleParentQuery || "") : ""),
    caseSetParentId: draft.action === "manage_case_set" ? (draft.caseSetParentId || "") : "",
    caseModuleAction: draft.action === "manage_test_module" ? (draft.caseModuleAction || "") : "",
    moduleNameQuery: draft.action === "manage_test_module" ? (draft.caseModuleNodeQuery || "") : "",
    targetQuery: draft.action === "manage_test_module" ? (draft.caseModuleTargetQuery || "") : "",
    caseModuleTargetId: draft.action === "manage_test_module" ? (draft.caseModuleTargetId || "") : "",
    caseCommentAction: draft.action === "manage_case_comment" ? (draft.caseCommentAction || "") : "",
    caseCommentId: draft.action === "manage_case_comment" ? (draft.caseCommentId || "") : "",
    /* 批次6：版本人员 / 评论 / 文档挂载 / 提测 / 交付说明 / 计划分享 */
    versionId: draft.action === "manage_version_member" || draft.action === "manage_version_comment"
      || draft.action === "manage_version_docs" || draft.action === "receive_test_submission"
      || draft.action === "manage_delivery_note" || draft.action === "manage_release_plan_share"
      ? (draft.versionId || "") : "",
    versionQuery: draft.action === "manage_version_member" || draft.action === "manage_version_comment"
      || draft.action === "manage_version_docs" || draft.action === "receive_test_submission"
      || draft.action === "manage_delivery_note" || draft.action === "manage_release_plan_share"
      ? (draft.versionQuery || "") : "",
    versionMemberAction: draft.action === "manage_version_member" ? (draft.versionMemberAction || "") : "",
    versionMemberId: draft.action === "manage_version_member" ? (draft.versionMemberId || "") : "",
    versionMemberIds: draft.action === "manage_version_member" ? list(draft.versionMemberIds) : [],
    versionMemberQuery: draft.action === "manage_version_member" ? (draft.versionMemberQuery || "") : "",
    versionCommentAction: draft.action === "manage_version_comment" ? (draft.versionCommentAction || "") : "",
    versionCommentId: draft.action === "manage_version_comment" ? (draft.versionCommentId || "") : "",
    versionCommentQuery: draft.action === "manage_version_comment" && !draft.versionCommentId
      ? (draft.versionCommentQuery || "") : "",
    versionDocAction: draft.action === "manage_version_docs" ? (draft.versionDocAction || "") : "",
    versionDocId: draft.action === "manage_version_docs" ? (draft.versionDocId || "") : "",
    versionDocQuery: draft.action === "manage_version_docs" && !draft.versionDocId
      ? (draft.versionDocQuery || "") : "",
    versionSubmissionId: draft.action === "receive_test_submission" ? (draft.versionSubmissionId || "") : "",
    versionSubmissionRound: draft.action === "receive_test_submission" ? draft.versionSubmissionRound : null,
    deliveryNoteAction: draft.action === "manage_delivery_note" ? (draft.deliveryNoteAction || "") : "",
    deliveryNoteAudience: draft.action === "manage_delivery_note" ? (draft.deliveryNoteAudience || "") : "",
    deliveryNoteSupportContact: draft.action === "manage_delivery_note" ? (draft.deliveryNoteSupportContact || "") : "",
    deliveryNoteAcceptance: draft.action === "manage_delivery_note" ? (draft.deliveryNoteAcceptance || "") : "",
    deliveryNoteSummary: draft.action === "manage_delivery_note" ? (draft.deliveryNoteSummary || "") : "",
    deliveryNoteNote: draft.action === "manage_delivery_note" ? (draft.deliveryNoteNote || "") : "",
    deliveryNoteTone: draft.action === "manage_delivery_note" ? (draft.deliveryNoteTone || "") : "",
    deliveryNoteSnapshotId: draft.action === "manage_delivery_note" ? (draft.deliveryNoteSnapshotId || "") : "",
    deliveryNoteDocNo: draft.action === "manage_delivery_note" ? (draft.deliveryNoteDocNo || "") : "",
    deliveryNoteRevision: draft.action === "manage_delivery_note" ? draft.deliveryNoteRevision : null,
    deliveryShareDays: draft.action === "manage_delivery_note" ? draft.deliveryShareDays : null,
    deliveryShareAllowDownload: draft.action === "manage_delivery_note" ? draft.deliveryShareAllowDownload : null,
    deliveryShareWatermark: draft.action === "manage_delivery_note" ? (draft.deliveryShareWatermark || "") : "",
    planShareAction: draft.action === "manage_release_plan_share" ? (draft.planShareAction || "") : "",
    content: draft.action === "manage_version_comment" ? (draft.content || "") : (
      draft.action === "add_comment" || draft.action === "update_doc_body"
        || draft.action === "manage_case_comment" ? (draft.content || "") : ""),
    mentionUserIds: draft.action === "manage_version_comment" ? list(draft.mentionUserIds) : (
      draft.action === "add_comment" || draft.action === "manage_case_comment" ? list(draft.mentionUserIds) : []),
    /* 批次9：工作项转风险 / 甘特基线 / 分支人工判定 / 发布准备 */
    riskKind: draft.action === "risk_from_task" ? (draft.riskKind || "") : "",
    baselineAction: draft.action === "manage_gantt_baseline" ? (draft.baselineAction || "") : "",
    branchOutcome: draft.action === "branch_outcome" ? (draft.branchOutcome || "") : "",
    branchOutcomeReason: draft.action === "branch_outcome" ? (draft.branchOutcomeReason || "") : "",
    branchOutcomeNote: draft.action === "branch_outcome" ? (draft.branchOutcomeNote || "") : "",
    branchQueries: draft.action === "branch_outcome" ? list(draft.branchQueries) : [],
    branchOutcomeIds: draft.action === "branch_outcome" ? list(draft.branchOutcomeIds) : [],
    prepAction: draft.action === "manage_release_prep" ? (draft.prepAction || "") : "",
    prepScope: draft.action === "manage_release_prep" ? (draft.prepScope || "") : "",
    prepOnlyUnconfirmed: draft.action === "manage_release_prep" ? !!draft.prepOnlyUnconfirmed : false,
    prepChannels: draft.action === "manage_release_prep" ? list(draft.prepChannels) : [],
    prepState: draft.action === "manage_release_prep" ? (draft.prepState || "") : "",
    prepNote: draft.action === "manage_release_prep" ? (draft.prepNote || "") : "",
    releasePlanId: draft.action === "manage_release_prep" ? (draft.releasePlanId || "") : "",
    planQuery: draft.action === "manage_release_prep" ? (draft.releasePlanQuery || "") : "",
    /* 批次10：优先级显示配置 / 周补记 */
    priorityAction: draft.action === "manage_priorities" ? (draft.priorityAction || "") : "",
    priorityCode: draft.action === "manage_priorities" ? (draft.priorityCode || "") : "",
    priorityName: draft.action === "manage_priorities" ? (draft.priorityName || "") : "",
    priorityColor: draft.action === "manage_priorities" ? (draft.priorityColor || "") : "",
    catchupAction: draft.action === "manage_catchup" ? (draft.catchupAction || "") : "",
    catchupWeek: draft.action === "manage_catchup" ? (draft.catchupWeek || "") : "",
    catchupDraftKey: draft.action === "manage_catchup" ? (draft.catchupDraftKey || "") : "",
    catchupKind: draft.action === "manage_catchup" ? (draft.catchupKind || "") : "",
    catchupDecision: draft.action === "manage_catchup" ? (draft.catchupDecision || "") : "",
    catchupAnswer: draft.action === "manage_catchup" ? (draft.catchupAnswer || "") : "",
    catchupTitle: draft.action === "manage_catchup" ? (draft.catchupTitle || "") : "",
    catchupNote: draft.action === "manage_catchup" ? (draft.catchupNote || "") : "",
    catchupTimeCells: draft.action === "manage_catchup" ? list(draft.catchupTimeCells) : [],
    noOtherRiskValue: draft.action === "manage_catchup" ? draft.catchupNoOtherRiskValue : null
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
/* create_demand_tasks：每条缺口需求默认新建 1 个工作项，标题可改、可取消勾选 */
function createDemandTasksBody(){
  var items = draft.demandTaskItems || [];
  if(!items.length){
    return '<div class="ai-target"><div class="ai-target-meta">没有可新建工作项的需求，请先问「哪些需求缺少工作项」再勾选。</div></div>';
  }
  var ready = 0;
  var rows = items.map(function(it){
    var off = !!it.disabledReason;
    var checked = !off && it.selected !== false;
    if(checked) ready++;
    var meta = [it.projectName || "未知项目", it.priority || "",
      it.statusName || STATUS_NAME[it.status] || "", (it.gaps || []).join("、")].filter(Boolean).join(" · ");
    var dates = [];
    if(it.plannedStart) dates.push("开始 " + it.plannedStart);
    if(it.plannedEnd) dates.push("截止 " + it.plannedEnd);
    else if(it.expectDate) dates.push("期望 " + it.expectDate);
    return '<div class="ai-demand-row' + (off ? ' off' : '') + '">' +
      '<label class="ai-check ai-demand-main">' +
        '<input type="checkbox" data-ai-demand-task-select value="' + esc(it.demandId) + '"' +
          (checked ? ' checked' : '') + (off ? ' disabled' : '') + ' />' +
        '<span class="ai-demand-title">需求：' + esc(it.demandTitle || it.demandId) + '</span>' +
      '</label>' +
      (meta ? '<div class="ai-demand-meta">' + esc(meta) + '</div>' : "") +
      (off
        ? '<div class="ai-preview-warn">' + esc(it.disabledReason) + '</div>'
        : '<input class="ai-demand-input" maxlength="60" data-ai-demand-task-title data-ai-demand-id="' +
            esc(it.demandId) + '" value="' + esc(it.title || "") + '" placeholder="工作项标题" />' +
          '<div class="ai-demand-owner-row">' +
            '<select class="ai-demand-owner" data-ai-demand-task-owner data-ai-demand-id="' + esc(it.demandId) + '">' +
              optionsHTML(draft.ownerOptions, it.ownerUserId || "", "暂不指定负责人").html + '</select>' +
            (it.ownerReason ? '<span class="ai-demand-owner-reason">推荐依据：' + esc(it.ownerReason) + '</span>' : '') +
          '</div>' +
          (dates.length ? '<div class="ai-demand-meta">' + esc(dates.join(" · ")) + '</div>' : "") +
        '</div>');
  }).join("");
  var html = '<div class="ai-target"><div class="ai-target-meta">已勾选 ' + ready + ' / ' + items.length +
      ' 条需求；每条各新建 1 个工作项，单次最多 20 条</div>' +
    '<div class="ai-target-title">默认标题「实现：需求标题」，可逐条修改；取消勾选即跳过</div></div>' +
    '<div class="ai-demand-list">' + rows + '</div>' +
    '<label class="ai-field"><span>统一指定负责人 <em>选填</em></span><select data-ai-demand-task-owner-all>' +
      optionsHTML(draft.ownerOptions, "", "不改动，沿用每行选择").html + '</select></label>' +
    '<div class="ai-chips">' + chip("负责人预填自推荐，可逐行改选或清空；确认后写入") +
      chip("默认放入「待处理」列") +
      chip("逐条按项目写权限与需求状态复核，单条失败不影响其他") + '</div>';
  return html;
}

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

/* 上传文件生成文档：来源文件清单与正文预览（只读，确认时由服务端按草稿正文原样写入并记录来源） */
function draftDocSourceFiles(){
  try{
    var arr = JSON.parse(draft.docSourceFiles || "[]");
    return Array.isArray(arr) ? arr.filter(function(x){ return x && x.name; }) : [];
  }catch(e){ return []; }
}
function docFileSourceHTML(){
  if(draft.docSourceKind !== "ai_file") return "";
  var files = draftDocSourceFiles();
  var names = files.length
    ? files.map(function(f){
        var meta = f.chars ? " · " + Number(f.chars).toLocaleString("zh-CN") + " 字"
          + (f.truncated ? "（仅取前 12000 字）" : "") : "";
        return esc(f.name) + meta;
      }).join("、")
    : ((draft.docSourceFileCount || 1) + " 个上传文件");
  var body = String(draft.content || "");
  var html = '<div class="ai-target"><div class="ai-target-meta">正文来源 · 上传文件（确认后记录在文档里）</div>' +
    '<div class="ai-target-title">' + names + '</div></div>';
  if(body){
    var preview = body.length > 600 ? body.slice(0, 600) + "\n…" : body;
    html += '<div class="ai-field"><span>正文预览 <em>共 ' + body.length + ' 字，确认后按原文写入</em></span>' +
      '<pre class="ai-doc-src-preview">' + esc(preview) + '</pre></div>';
  }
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
  if(draft.docSourceKind === "ai_file"){
    html += docFileSourceHTML();
  } else if(draft.docTemplateName){
    html += '<div class="ai-target"><div class="ai-target-meta">套用模板</div>' +
      '<div class="ai-target-title">' + esc(draft.docTemplateName) + '</div></div>';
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
/* 工作项生命周期 / 检查项 / 认领测试 / 计时 / 关注人：枚举与服务端 normalize* 保持一致 */
var TASK_LIFECYCLE_OPTIONS = [{ value:"cancel", label:"取消工作项" }, { value:"uncancel", label:"恢复已取消工作项" },
  { value:"reopen", label:"取消完成" }, { value:"delete", label:"移入回收站" },
  { value:"restore", label:"从回收站恢复" }, { value:"purge", label:"彻底删除" }];
var CANCEL_REASON_OPTIONS = [{ value:"not_do", label:"不做" }, { value:"dup", label:"重复" },
  { value:"deferred", label:"延期" }, { value:"design", label:"设计如此" }];
var SUBTASK_ACTION_OPTIONS = [{ value:"done", label:"勾选完成" }, { value:"undone", label:"取消勾选" },
  { value:"rename", label:"重命名" }, { value:"delete", label:"删除" }];
var CLAIM_TEST_OPTIONS = [{ value:"claim", label:"我自己认领" }, { value:"assign", label:"指派给成员" },
  { value:"clear", label:"清空测试负责人" }];
var TIMER_OPTIONS = [{ value:"start", label:"开始计时" }, { value:"stop", label:"停止计时" }];
var WATCHER_ACTION_OPTIONS = [{ value:"add", label:"添加关注人" }, { value:"remove", label:"移出关注人" }];
var WATCHER_TARGET_TYPE_OPTIONS = [{ value:"task", label:"工作项" }, { value:"demand", label:"需求" },
  { value:"release_plan", label:"发布计划" }];
function minutesToHoursText(m){ return typeof m === "number" && m > 0 ? String(Math.round(m / 6) / 10) : ""; }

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

/* 工作项类卡片共用的目标块：未定时给候选下拉，已定时展示标题与项目 */
function aiTaskTargetHTML(meta){
  var html = "";
  if(!draft.taskId){
    if(!draft.taskCandidates.length){
      return '<div class="ai-target"><div class="ai-target-meta">没有在你可见的项目里找到匹配的工作项，换个标题关键词再说一次。</div></div>';
    }
    return '<label class="ai-field"><span>匹配到多个工作项，选一个</span><select data-ai-task>' +
      optionsHTML(draft.taskCandidates, "", "请选择工作项").html + '</select></label>';
  }
  html += '<div class="ai-target"><div class="ai-target-title">' + esc(draft.taskTitle || "工作项") + '</div>' +
    '<div class="ai-target-meta">' + esc(meta || (draft.projectName || "项目")) +
    (draft.currentColumnName ? ' · 当前在「' + esc(draft.currentColumnName) + '」' : "") + '</div></div>';
  return html;
}

/* task_lifecycle：取消 / 恢复 / 取消完成 / 回收站 */
function taskLifecycleBody(){
  var html = aiTaskTargetHTML();
  if(!draft.taskId) return html;
  var action = draft.taskLifecycleAction || "";
  html += '<label class="ai-field"><span>动作</span><select data-ai-task-lifecycle>' +
    optionsHTML(TASK_LIFECYCLE_OPTIONS, action, "请选择生命周期动作").html + '</select></label>';
  if(action === "cancel"){
    html += '<label class="ai-field"><span>取消原因 <em class="req">必填</em></span><select data-ai-lifecycle-reason>' +
      optionsHTML(CANCEL_REASON_OPTIONS, draft.taskLifecycleReason, "请选择取消原因").html + '</select></label>';
    html += '<label class="ai-field"><span>取消说明 <em class="req">必填</em></span>' +
      '<textarea maxlength="250" data-ai-lifecycle-note placeholder="写清为什么不做，恢复时要靠它判断">' +
      esc(draft.taskLifecycleNote || "") + '</textarea></label>';
  } else if(action === "uncancel"){
    html += '<label class="ai-field"><span>恢复说明 <em class="req">必填</em></span>' +
      '<textarea maxlength="250" data-ai-lifecycle-note placeholder="写清为什么捡回来">' +
      esc(draft.taskLifecycleNote || "") + '</textarea></label>';
  } else if(action === "reopen"){
    html += '<label class="ai-field"><span>取消完成原因 <em>选填</em></span>' +
      '<input maxlength="250" data-ai-lifecycle-note value="' + esc(draft.taskLifecycleNote || "") +
      '" placeholder="例如：验收发现遗漏" /></label>';
    html += '<label class="ai-check"><input type="checkbox" data-ai-lifecycle-force' +
      (draft.taskLifecycleForce ? " checked" : "") + ' /> 忽略未完成的检查项，强制取消完成</label>';
  } else if(action === "delete"){
    html += '<label class="ai-field"><span>删除说明 <em>选填</em></span>' +
      '<input maxlength="250" data-ai-lifecycle-note value="' + esc(draft.taskLifecycleNote || "") +
      '" placeholder="例如：重复录入" /></label>';
  } else if(action === "restore"){
    html += '<div class="foot-note">从回收站恢复到删除前所在列；保留期内可随时再次删除。</div>';
  } else if(action === "purge"){
    html += tpWarn("彻底删除后无法恢复，工作项与检查项、评论、工时记录一并清除。");
  }
  return html;
}

/* copy_task：复制到同项目「待处理」，新标题留空则自动加「（副本）」 */
function copyTaskBody(){
  var html = aiTaskTargetHTML();
  if(!draft.taskId) return html;
  html += '<label class="ai-field"><span>新标题 <em>选填</em></span>' +
    '<input maxlength="60" data-ai-copy-title value="' + esc(draft.taskCopyTitle || "") +
    '" placeholder="默认在原标题后加「（副本）」" /></label>';
  html += '<div class="foot-note">复制标题、描述、负责人、日期与分类等字段；不复制流转状态、进度、检查项与评论。</div>';
  return html;
}

/* move_task_project：换项目时需求 / 版本 / 分类关联会按服务端规则解除 */
function moveTaskProjectBody(){
  var html = aiTaskTargetHTML();
  if(!draft.taskId) return html;
  if(draft.taskMoveProjectOptions.length){
    html += '<label class="ai-field"><span>目标项目</span><select data-ai-move-project>' +
      optionsHTML(draft.taskMoveProjectOptions, draft.taskMoveProjectId, "请选择目标项目").html + '</select></label>';
  } else if(draft.taskMoveProjectQuery){
    html += '<div class="ai-target"><div class="ai-target-meta">没有匹配到可写项目：' +
      esc(draft.taskMoveProjectQuery) + '，换个名称再说一次。</div></div>';
  }
  html += tpWarn("换项目后，原项目的需求、版本与分类关联会解除；需要时请在目标项目重新关联。");
  return html;
}

/* subtask_action：勾选 / 取消勾选 / 重命名 / 删除检查项 */
function subtaskActionBody(){
  var html = aiTaskTargetHTML();
  if(!draft.taskId) return html;
  if(draft.subtaskCandidates.length){
    html += '<label class="ai-field"><span>检查项</span><select data-ai-subtask>' +
      optionsHTML(draft.subtaskCandidates, draft.subtaskId, "请选择检查项").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.subtaskQuery ? "没有唯一匹配到检查项：" + esc(draft.subtaskQuery) + "，换个名称或先在工作项里添加检查项。"
        : "该工作项还没有检查项，请先在工作项详情里添加。") + '</div></div>';
  }
  html += '<label class="ai-field"><span>动作</span><select data-ai-subtask-action>' +
    optionsHTML(SUBTASK_ACTION_OPTIONS, draft.subtaskAction, "请选择检查项动作").html + '</select></label>';
  if(draft.subtaskAction === "rename"){
    html += '<label class="ai-field"><span>新标题 <em class="req">必填</em></span>' +
      '<input maxlength="60" data-ai-subtask-title value="' + esc(draft.subtaskTitle || "") +
      '" placeholder="检查项的新名称" /></label>';
  }
  return html;
}

/* claim_test：认领 / 指派 / 清空测试负责人 */
function claimTestBody(){
  var html = aiTaskTargetHTML();
  if(!draft.taskId) return html;
  html += '<label class="ai-field"><span>动作</span><select data-ai-claim-action>' +
    optionsHTML(CLAIM_TEST_OPTIONS, draft.testClaimAction, "请选择测试负责人动作").html + '</select></label>';
  if(draft.testClaimAction === "assign"){
    if(draft.testerOptions.length){
      html += '<label class="ai-field"><span>测试负责人</span><select data-ai-tester>' +
        optionsHTML(draft.testerOptions, draft.testerUserId, "请选择成员").html + '</select></label>';
    } else {
      html += '<div class="ai-target"><div class="ai-target-meta">当前空间没有可指派的启用成员。</div></div>';
    }
  } else if(draft.testClaimAction === "claim"){
    html += '<div class="foot-note">认领要求工作项在「测试中」列，并由服务端校验测试权限。</div>';
  }
  return html;
}

/* timer_control：开始 / 停止自己的计时 */
function timerControlBody(){
  var html = aiTaskTargetHTML();
  if(!draft.taskId) return html;
  if(draft.taskTimerRunning === true) html += '<div class="foot-note">该工作项正在为你计时。</div>';
  else if(draft.taskTimerRunning === false) html += '<div class="foot-note">该工作项当前没有你的计时在跑。</div>';
  html += '<label class="ai-field"><span>动作</span><select data-ai-timer-action>' +
    optionsHTML(TIMER_OPTIONS, draft.timerAction, "请选择开始还是停止").html + '</select></label>';
  return html;
}

/* manage_watchers：代他人添加 / 移出工作项、需求或发布计划的关注者 */
function manageWatchersBody(){
  var html = "";
  var type = draft.watcherTargetType || "";
  if(draft.watcherTargetId){
    html += '<div class="ai-target"><div class="ai-target-meta">关注对象 · ' + esc(watchTypeLabel(type) || type) +
      '</div><div class="ai-target-title">' + esc(draft.watcherTargetName || draft.watcherTargetId) + '</div></div>';
  } else {
    html += '<label class="ai-field"><span>对象类型</span><select data-ai-watcher-type>' +
      optionsHTML(WATCHER_TARGET_TYPE_OPTIONS, type, "请选择关注对象类型").html + '</select></label>';
    if(draft.watcherTargetCandidates.length){
      html += '<label class="ai-field"><span>选择' + esc(watchTypeLabel(type) || "对象") + '</span><select data-ai-watcher-target>' +
        optionsHTML(draft.watcherTargetCandidates, "", "请选择").html + '</select></label>';
    } else {
      html += '<div class="ai-target"><div class="ai-target-meta">' +
        (draft.watcherTargetQuery ? "没有唯一匹配到" + esc(watchTypeLabel(type) || "对象") + "：" + esc(draft.watcherTargetQuery)
          : "请补充要添加 / 移出关注人的对象名称。") + '</div></div>';
    }
  }
  if(draft.watcherUserOptions.length){
    html += '<label class="ai-field"><span>成员</span><select data-ai-watcher-member>' +
      optionsHTML(draft.watcherUserOptions, draft.watcherUserId, "请选择成员").html + '</select></label>';
  } else if(draft.watcherMemberQuery){
    html += '<div class="ai-target"><div class="ai-target-meta">没有唯一匹配到成员：' +
      esc(draft.watcherMemberQuery) + '，换个姓名再说一次。</div></div>';
  }
  html += '<label class="ai-field"><span>动作</span><select data-ai-watcher-action>' +
    optionsHTML(WATCHER_ACTION_OPTIONS, draft.watcherAction, "请选择添加还是移出").html + '</select></label>';
  return html;
}

var DEMAND_TRASH_OPTIONS = [{ value:"delete", label:"移入回收站" }, { value:"undelete", label:"从回收站恢复" },
  { value:"purge", label:"彻底删除" }];
var DEMAND_DOC_ACTION_OPTIONS = [{ value:"attach", label:"关联文档" }, { value:"detach", label:"解除关联" }];
var DEMAND_ORDER_OPTIONS = [{ value:"first", label:"移到最前" }, { value:"last", label:"移到最后" },
  { value:"before", label:"移到某条之前" }, { value:"after", label:"移到某条之后" }];
var TASK_COMMENT_ACTION_OPTIONS = [{ value:"edit", label:"编辑评论" }, { value:"delete", label:"删除评论" }];
var DEMAND_COMMENT_ACTION_OPTIONS = [{ value:"resolve", label:"标记已解决" }, { value:"unresolve", label:"重新打开" },
  { value:"delete", label:"删除评论" }, { value:"to_task", label:"转为工作项" }];

/* demand_trash：删除 / 从回收站恢复 / 彻底删除；恢复与彻底删除只认回收站里的需求 */
function demandTrashBody(){
  var recycle = draft.demandTrashAction === "undelete" || draft.demandTrashAction === "purge";
  var html = "";
  if(draft.demandId){
    html += '<div class="ai-target"><div class="ai-target-title">' + esc(draft.demandTitle || "需求") + '</div>' +
      '<div class="ai-target-meta">' + (recycle
        ? "回收站" + (draft.projectName ? " · " + esc(draft.projectName) : "")
        : esc(draft.projectName || "") + (draft.demandStatusName ? " · " + esc(draft.demandStatusName) : "")) + '</div></div>';
  } else if(draft.demandCandidates.length){
    html += '<label class="ai-field"><span>' + (recycle ? "回收站里的需求" : "目标需求") + '</span>' +
      '<select data-ai-dt-demand>' + optionsHTML(draft.demandCandidates, "", "请选择需求").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">' + (recycle
      ? "回收站里没有匹配到需求；恢复 / 彻底删除只对已删除的需求生效，换个删除前的标题再说一次。"
      : "没有在你可见的项目里找到匹配的需求，换个标题关键词再说一次。") + '</div></div>';
  }
  html += '<label class="ai-field"><span>动作</span><select data-ai-dt-action>' +
    optionsHTML(DEMAND_TRASH_OPTIONS, draft.demandTrashAction, "请选择删除、恢复还是彻底删除").html + '</select></label>';
  if(draft.demandTrashAction === "delete"){
    html += '<label class="ai-field"><span>删除原因 <em>选填</em></span>' +
      '<input maxlength="200" data-ai-note value="' + esc(draft.note) + '" placeholder="例如：与 DR-12 重复" /></label>';
  } else if(draft.demandTrashAction === "purge"){
    html += tpWarn("彻底删除后无法恢复，需求关联、评论与统计数据一并清理。");
  } else if(draft.demandTrashAction === "undelete"){
    html += '<div class="foot-note">恢复到删除前的状态与项目；保留期内可随时再次删除。</div>';
  }
  return html;
}

/* manage_demand_docs：把同项目文档挂到需求上，或解除已关联的文档 */
function manageDemandDocsBody(){
  var html = "";
  if(draft.demandId){
    html += '<div class="ai-target"><div class="ai-target-title">' + esc(draft.demandTitle || "需求") + '</div>' +
      '<div class="ai-target-meta">' + esc(draft.projectName || "") +
      (draft.demandStatusName ? " · " + esc(draft.demandStatusName) : "") + '</div></div>';
  } else if(draft.demandCandidates.length){
    html += '<label class="ai-field"><span>目标需求</span><select data-ai-mdd-demand>' +
      optionsHTML(draft.demandCandidates, "", "请选择需求").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">没有在你可见的项目里找到匹配的需求，换个标题关键词再说一次。</div></div>';
  }
  html += '<label class="ai-field"><span>动作</span><select data-ai-mdd-action>' +
    optionsHTML(DEMAND_DOC_ACTION_OPTIONS, draft.demandDocAction, "请选择关联还是解除关联").html + '</select></label>';
  if(!draft.demandId) return html;
  if(draft.docId){
    html += '<div class="ai-target"><div class="ai-target-meta">需求文档</div>' +
      '<div class="ai-target-title">' + esc(draft.docTitle || "文档") + '</div></div>';
  } else if(draft.docCandidates.length){
    html += '<label class="ai-field"><span>目标文档</span><select data-ai-mdd-doc>' +
      optionsHTML(draft.docCandidates, "", "请选择文档").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.demandDocAction === "detach"
        ? "该需求下没有匹配到已关联文档；解除关联只针对已经挂在需求上的文档。"
        : "没有唯一匹配到同项目文档，换个标题关键词再说一次。") + '</div></div>';
  }
  return html;
}

/* reorder_demand：只调整同一状态列内的顺序，前后参照也必须是同列需求 */
function reorderDemandBody(){
  var html = "";
  if(draft.demandId){
    html += '<div class="ai-target"><div class="ai-target-title">' + esc(draft.demandTitle || "需求") + '</div>' +
      '<div class="ai-target-meta">' + esc(draft.projectName || "") +
      (draft.demandStatusName ? " · " + esc(draft.demandStatusName) : "") + '</div></div>';
  } else if(draft.demandCandidates.length){
    html += '<label class="ai-field"><span>要移动的需求</span><select data-ai-rd-demand>' +
      optionsHTML(draft.demandCandidates, "", "请选择需求").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">没有在你可见的项目里找到匹配的需求，换个标题关键词再说一次。</div></div>';
  }
  html += '<label class="ai-field"><span>移动位置</span><select data-ai-rd-position>' +
    optionsHTML(DEMAND_ORDER_OPTIONS, draft.demandOrderPosition, "请选择移到哪里").html + '</select></label>';
  if(draft.demandOrderPosition === "before" || draft.demandOrderPosition === "after"){
    if(draft.demandOrderAnchorId){
      html += '<div class="ai-target"><div class="ai-target-meta">参照需求</div>' +
        '<div class="ai-target-title">' + esc(draft.demandOrderAnchorTitle || "需求") + '</div></div>';
    } else if(draft.demandOrderAnchorCandidates.length){
      html += '<label class="ai-field"><span>参照需求</span><select data-ai-rd-anchor>' +
        optionsHTML(draft.demandOrderAnchorCandidates, "", "请选择参照需求").html + '</select></label>';
    } else {
      html += '<div class="ai-target"><div class="ai-target-meta">' +
        (draft.demandOrderAnchorQuery
          ? "同状态列里没有匹配到参照需求：" + esc(draft.demandOrderAnchorQuery) + "，换个标题再说一次。"
          : "请补充参照需求的标题；参照需求必须与要移动的需求在同一状态列。") + '</div></div>';
    }
  }
  return html;
}

/* manage_comment：工作项评论编辑 / 删除；需求评论解决 / 重新打开 / 删除 / 转工作项 */
function manageCommentBody(){
  var html = '<div class="ai-field-row"><label class="ai-field"><span>评论所属</span>' +
    '<select data-ai-comment-target-type>' +
    optionsHTML(COMMENT_TARGETS, draft.commentTargetType, "请选择工作项还是需求").html + '</select></label></div>';
  if(!draft.commentTargetType){
    return html + '<div class="foot-note">工作项评论可编辑或删除；需求评论可标记解决、重新打开、删除或转为工作项。</div>';
  }
  html += commentTargetBody();
  var acts = draft.commentTargetType === "demand" ? DEMAND_COMMENT_ACTION_OPTIONS : TASK_COMMENT_ACTION_OPTIONS;
  html += '<label class="ai-field"><span>动作</span><select data-ai-cm-action>' +
    optionsHTML(acts, draft.commentAction, "请选择评论动作").html + '</select></label>';
  var targetReady = draft.commentTargetType === "demand" ? !!draft.demandId : !!draft.taskId;
  if(!targetReady) return html;
  if(draft.commentId){
    html += '<div class="ai-target"><div class="ai-target-meta">目标评论</div>' +
      '<div class="ai-target-title">' + esc(ownerLabel(draft.commentCandidates, draft.commentId) || "评论") + '</div></div>';
  } else if(draft.commentCandidates.length){
    html += '<label class="ai-field"><span>目标评论</span><select data-ai-cm-comment>' +
      optionsHTML(draft.commentCandidates, "", "请选择评论").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.commentQuery ? "没有匹配到评论：" + esc(draft.commentQuery) + "，换个评论内容里的关键词再说一次。"
        : "请补充评论内容里的关键词，或直接从候选里选择。") + '</div></div>';
  }
  if(draft.commentAction === "edit"){
    html += '<label class="ai-field"><span>新的评论内容 <em class="req">必填</em></span>' +
      '<textarea maxlength="500" data-ai-cm-content placeholder="修改后的评论内容">' +
      esc(draft.commentContent || "") + '</textarea></label>';
  } else if(draft.commentAction === "delete"){
    html += tpWarn("删除后无法恢复" + (draft.commentTargetType === "demand" ? "；顶层评论会连同回复一起删除。" : "。"));
  } else if(draft.commentAction === "to_task"){
    html += '<div class="foot-note">按评论首句新建一条工作项，并把评论标记为已转任务。</div>';
  }
  return html;
}

/* ==================== 批次4：文档正文 / 管理 / 分享 / 评论 / 分类 / 模板 ==================== */

/* 文档类卡片共用目标块：未定时给候选下拉，已定时展示标题与项目 / 状态 */
function docTargetHTML(){
  if(draft.docId){
    var meta = [];
    if(draft.docTrashed) meta.push("回收站");
    else {
      if(draft.projectName) meta.push(draft.projectName);
      if(draft.docCurrentStatus) meta.push("状态 " + docStatusText(draft.docCurrentStatus));
      if(draft.docPublished === true) meta.push("已发布");
      else if(draft.docPublished === false) meta.push("草稿未发布");
    }
    return '<div class="ai-target"><div class="ai-target-title">' + esc(draft.docTitle || "文档") + '</div>' +
      (meta.length ? '<div class="ai-target-meta">' + esc(meta.join(" · ")) + '</div>' : "") + '</div>';
  }
  if(draft.docCandidates.length){
    return '<label class="ai-field"><span>' + (draft.docTrashed ? "回收站里的文档" : "目标文档") + '</span>' +
      '<select data-ai-doc>' + optionsHTML(draft.docCandidates, "", "请选择文档").html + '</select></label>';
  }
  return '<div class="ai-target"><div class="ai-target-meta">' + (draft.docTrashed
    ? "回收站里没有匹配到文档；恢复 / 彻底删除只对已删除的文档生效，换个删除前的标题再说一次。"
    : "没有找到匹配的文档，请补充文档标题关键词。") + '</div></div>';
}

function docStatusText(v){
  for(var i = 0; i < DOC_STATUS_OPTIONS.length; i++){
    if(DOC_STATUS_OPTIONS[i].value === v) return DOC_STATUS_OPTIONS[i].label;
  }
  return v ? String(v) : "";
}

/* update_doc_body：覆盖 / 追加 / 开头插入整篇正文；表格与快照文档由服务端拒绝 */
function updateDocBodyBody(){
  var html = docTargetHTML();
  if(!draft.docId) return html;
  html += '<label class="ai-field"><span>写入方式</span><select data-ai-doc-body-mode>' +
    optionsHTML(DOC_BODY_MODE_OPTIONS, draft.docBodyMode || "replace", "请选择写入方式").html + '</select></label>';
  if(draft.docSourceKind === "ai_file"){
    html += docFileSourceHTML();
    html += tpWarn("只支持 Markdown / HTML 文档；正文由上传文件直接生成并记录来源文件，覆盖会替换整篇正文，服务端按乐观锁校验最新版本。");
    return html;
  }
  html += '<label class="ai-field"><span>正文 <em class="req">必填</em></span>' +
    '<textarea maxlength="20000" rows="8" data-ai-doc-body placeholder="Markdown 或 HTML 正文">' +
    esc(draft.content || "") + '</textarea></label>';
  html += tpWarn("只支持 Markdown / HTML 文档；覆盖会替换整篇正文，服务端按乐观锁校验最新版本。");
  return html;
}

/* manage_doc：发布 / 状态 / 收藏 / 复制 / 回收站 / 换项目 / 历史版本 / 排序 */
function manageDocBody(){
  var html = docTargetHTML();
  if(!draft.docId) return html;
  html += '<label class="ai-field"><span>动作</span><select data-ai-md-action>' +
    optionsHTML(DOC_MANAGE_ACTION_OPTIONS, draft.docAction, "请选择文档动作").html + '</select></label>';
  var action = draft.docAction || "";
  if(action === "publish"){
    html += draft.docPublished === true
      ? '<div class="foot-note">该文档已发布，重复执行不会产生额外影响。</div>'
      : '<div class="foot-note">发布后按项目的可见范围对成员开放；草稿只对作者与空间管理员可见。</div>';
  } else if(action === "unpublish"){
    html += tpWarn("撤回发布后文档转回草稿，已有分享链接会同时失效。");
  } else if(action === "status"){
    html += '<label class="ai-field"><span>目标状态</span><select data-ai-md-status>' +
      optionsHTML(DOC_STATUS_OPTIONS, draft.docStatus, "请选择目标状态").html + '</select></label>';
  } else if(action === "favorite" || action === "unfavorite"){
    html += '<div class="foot-note">只影响你个人的「我的收藏」，不改文档内容与发布状态。</div>';
  } else if(action === "duplicate"){
    html += '<label class="ai-field"><span>新标题 <em>选填</em></span>' +
      '<input maxlength="100" data-ai-md-copy-title value="' + esc(draft.docCopyTitle || "") +
      '" placeholder="默认沿用原标题" /></label>';
    html += '<div class="foot-note">复制正文、分类与父级；不复制评论、历史版本与分享链接。</div>';
  } else if(action === "trash"){
    html += tpWarn("移入回收站后从文档列表消失，保留期内可在回收站恢复。");
  } else if(action === "restore"){
    html += '<div class="foot-note">从回收站恢复到删除前的分类与父级位置。</div>';
  } else if(action === "purge"){
    html += tpWarn("彻底删除后无法恢复，评论、历史版本与分享链接一并清除。");
  } else if(action === "move_project"){
    var opts = draft.docMoveProjectOptions.filter(function(o){ return !draft.reqId || o.value !== draft.reqId; });
    if(opts.length){
      html += '<label class="ai-field"><span>目标项目</span><select data-ai-md-project>' +
        optionsHTML(opts, draft.docMoveProjectId, "请选择目标项目").html + '</select></label>';
    } else {
      html += '<div class="ai-target"><div class="ai-target-meta">' +
        (draft.docMoveProjectQuery ? "没有匹配到可写项目：" + esc(draft.docMoveProjectQuery) + "，换个名称再说一次。"
          : "没有可迁移的其他项目。") + '</div></div>';
    }
    html += tpWarn("换项目后，原项目的分类与需求 / 工作项关联会按服务端规则解除。");
  } else if(action === "restore_version"){
    if(draft.docHistoryCandidates.length){
      html += '<label class="ai-field"><span>历史版本</span><select data-ai-md-history>' +
        optionsHTML(draft.docHistoryCandidates, draft.docHistoryId, "请选择历史版本").html + '</select></label>';
    } else {
      html += '<div class="ai-target"><div class="ai-target-meta">这篇文档还没有可恢复的历史版本。</div></div>';
    }
    html += '<div class="foot-note">恢复前会把当前正文再留一版快照，随时可以回退。</div>';
  } else if(action === "reorder"){
    html += '<label class="ai-field"><span>移动位置</span><select data-ai-md-position>' +
      optionsHTML(DOC_ORDER_OPTIONS, draft.docOrderPosition, "请选择移到哪里").html + '</select></label>';
    if(draft.docOrderPosition === "before" || draft.docOrderPosition === "after"){
      if(draft.docOrderAnchorCandidates.length){
        html += '<label class="ai-field"><span>参照文档</span><select data-ai-md-anchor>' +
          optionsHTML(draft.docOrderAnchorCandidates, draft.docOrderAnchorId, "请选择同级参照文档").html + '</select></label>';
      } else {
        html += '<div class="ai-target"><div class="ai-target-meta">' +
          (draft.docOrderAnchorQuery
            ? "同级里没有匹配到参照文档：" + esc(draft.docOrderAnchorQuery) + "，换个标题再说一次。"
            : "同级没有其他文档可作为参照。") + '</div></div>';
      }
    }
    html += '<div class="foot-note">只调整同一层级（同项目、同父文档）内的顺序。</div>';
  }
  return html;
}

/* manage_doc_share：生成 / 撤销只读分享链接，或通知成员查看 */
function manageDocShareBody(){
  var html = docTargetHTML();
  if(!draft.docId) return html;
  html += '<label class="ai-field"><span>分享动作</span><select data-ai-ds-action>' +
    optionsHTML(SHARE_ACTION_OPTIONS, draft.shareAction, "请选择分享动作").html + '</select></label>';
  if(draft.shareActive === true) html += '<div class="foot-note">当前已有分享链接；再次生成会重置旧链接。</div>';
  else if(draft.shareActive === false) html += '<div class="foot-note">当前没有分享链接。</div>';
  var action = draft.shareAction || "";
  if(action === "create"){
    html += '<div class="ai-field-row">' +
      '<label class="ai-field"><span>有效天数 <em>选填</em></span>' +
        '<input type="number" min="1" max="365" step="1" data-ai-ds-days value="' +
        esc(draft.shareDays == null ? "" : draft.shareDays) + '" placeholder="留空则长期有效" /></label>' +
      '<label class="ai-field"><span>访问上限 <em>选填</em></span>' +
        '<input type="number" min="1" max="100000" step="1" data-ai-ds-max-visits value="' +
        esc(draft.shareMaxVisits == null ? "" : draft.shareMaxVisits) + '" placeholder="不限" /></label></div>';
    html += '<label class="ai-check"><input type="checkbox" data-ai-ds-allow-copy' +
      (draft.shareAllowCopy === false ? "" : " checked") + ' /> 允许访客复制内容</label>';
    html += '<label class="ai-field"><span>水印文字 <em>选填</em></span>' +
      '<input maxlength="100" data-ai-ds-watermark value="' + esc(draft.shareWatermark || "") +
      '" placeholder="例如：仅限内部评审" /></label>';
    html += tpWarn("分享链接为只读且面向外部访客；密码需要登录后在文档里单独设置。");
  } else if(action === "revoke"){
    html += draft.shareActive === false
      ? tpWarn("当前没有分享链接，撤销可能不会产生变化。")
      : '<div class="foot-note">撤销后旧链接立即失效，文档本身与发布状态不受影响。</div>';
  } else if(action === "notify"){
    html += '<label class="ai-field"><span>通知范围</span><select data-ai-ds-scope>' +
      optionsHTML(SHARE_NOTIFY_SCOPE_OPTIONS, draft.shareNotifyScope, "请选择通知范围").html + '</select></label>';
    if(draft.shareNotifyScope === "users"){
      html += aiPeopleMultiFieldHTML("doc-share-users", '指定成员 <em>可多选</em>',
        draft.shareUserOptions, draft.shareUserIds, "未选择", "点击选择成员");
    }
    html += '<label class="ai-field"><span>通知说明 <em>选填</em></span>' +
      '<input maxlength="100" data-ai-ds-note value="' + esc(draft.shareNote || "") +
      '" placeholder="例如：本周评审新版接口文档" /></label>';
  }
  return html;
}

/* manage_doc_comments：发表 / 编辑 / 删除 / 解决 / 重新打开 / 表情 / 转工作项 */
function manageDocCommentsBody(){
  var html = docTargetHTML();
  if(!draft.docId) return html;
  html += '<label class="ai-field"><span>评论动作</span><select data-ai-dc-action>' +
    optionsHTML(DOC_COMMENT_ACTION_OPTIONS, draft.docCommentAction, "请选择评论动作").html + '</select></label>';
  var action = draft.docCommentAction || "";
  if(!action) return html;
  if(action === "create"){
    html += '<label class="ai-field"><span>评论正文 <em class="req">必填</em></span>' +
      '<textarea maxlength="1000" data-ai-dc-content placeholder="输入评论内容">' +
      esc(draft.docCommentContent || "") + '</textarea></label>';
    html += aiPeopleMultiFieldHTML("doc-mentions", '提醒成员 <em>选填，仅从可见成员选择</em>',
      draft.docMentionOptions, draft.docMentionUserIds, "不提醒", "点击选择成员");
    return html;
  }
  if(draft.docCommentId){
    html += '<div class="ai-target"><div class="ai-target-meta">目标评论</div>' +
      '<div class="ai-target-title">' + esc(ownerLabel(draft.docCommentCandidates, draft.docCommentId) || "评论") + '</div></div>';
  } else if(draft.docCommentCandidates.length){
    html += '<label class="ai-field"><span>目标评论</span><select data-ai-dc-comment>' +
      optionsHTML(draft.docCommentCandidates, "", "请选择评论").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.docCommentQuery ? "没有匹配到评论：" + esc(draft.docCommentQuery) + "，换个评论内容里的关键词再说一次。"
        : "请补充评论内容里的关键词，或直接从候选里选择。") + '</div></div>';
  }
  if(action === "edit"){
    html += '<label class="ai-field"><span>新的评论内容 <em class="req">必填</em></span>' +
      '<textarea maxlength="1000" data-ai-dc-content placeholder="修改后的评论内容">' +
      esc(draft.docCommentContent || "") + '</textarea></label>';
  } else if(action === "delete"){
    html += tpWarn("删除后无法恢复；顶层评论会连同回复一起删除。");
  } else if(action === "react"){
    html += '<label class="ai-field"><span>表情 <em class="req">必填</em></span>' +
      '<input maxlength="16" data-ai-dc-emoji value="' + esc(draft.docEmoji || "") +
      '" placeholder="例如 👍 或 🎉" /></label>';
  } else if(action === "to_task"){
    html += '<div class="foot-note">按评论首句在当前项目新建一条工作项，并把评论标记为已转任务。</div>';
  }
  return html;
}

/* manage_doc_category：新建 / 重命名 / 调整默认可见范围 / 删除分类 */
function manageDocCategoryBody(){
  var html = "";
  if(draft.reqId){
    html += '<div class="ai-target"><div class="ai-target-meta">所属项目</div>' +
      '<div class="ai-target-title">' + esc(draft.projectName || "当前项目") + '</div></div>';
  } else {
    var choices = tpMissingOptions("reqId");
    html += choices.length
      ? '<label class="ai-field"><span>所属项目</span><select data-ai-dcat-req>' +
        optionsHTML(choices, "", "请选择项目").html + '</select></label>'
      : '<div class="ai-target"><div class="ai-target-meta">没有可写项目。</div></div>';
  }
  html += '<label class="ai-field"><span>分类动作</span><select data-ai-dcat-action>' +
    optionsHTML(DOC_CATEGORY_ACTION_OPTIONS, draft.docCategoryAction, "请选择分类动作").html + '</select></label>';
  var action = draft.docCategoryAction || "";
  if(!action) return html;
  if(action === "create"){
    html += '<label class="ai-field"><span>分类名称 <em class="req">必填</em></span>' +
      '<input maxlength="50" data-ai-dcat-name value="' + esc(draft.docCategoryNameValue || "") +
      '" placeholder="例如：接口设计" /></label>';
    html += '<label class="ai-field"><span>上级分类 <em>选填</em></span><select data-ai-dcat-parent>' +
      optionsHTML(draft.docCategoryParentOptions, draft.docCategoryParentId, "不指定上级").html + '</select></label>';
    html += categoryVisibilityHTML();
    return html;
  }
  if(draft.docCategoryTargetId){
    html += '<div class="ai-target"><div class="ai-target-meta">目标分类</div>' +
      '<div class="ai-target-title">' + esc(draft.docCategoryTargetName || "分类") + '</div></div>';
  } else if(draft.docCategoryOptions.length){
    html += '<label class="ai-field"><span>目标分类</span><select data-ai-dcat-target>' +
      optionsHTML(draft.docCategoryOptions, "", "请选择分类").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.docCategoryQuery ? "没有唯一匹配到分类：" + esc(draft.docCategoryQuery) + "，换个名称再说一次。"
        : "当前项目还没有分类，先选择「新建分类」。") + '</div></div>';
  }
  if(action === "rename"){
    html += '<label class="ai-field"><span>分类新名称 <em class="req">必填</em></span>' +
      '<input maxlength="50" data-ai-dcat-name value="' + esc(draft.docCategoryNameValue || "") +
      '" placeholder="新的分类名称" /></label>';
  } else if(action === "visibility"){
    html += categoryVisibilityHTML();
  } else if(action === "delete"){
    html += tpWarn("只能删除空分类；分类下还有文档时会失败。");
  }
  return html;
}

function categoryVisibilityHTML(){
  var html = '<label class="ai-field"><span>默认可见范围</span><select data-ai-dcat-visibility>' +
    optionsHTML(VISIBILITY_OPTIONS, draft.docCategoryVisibility, "不修改").html + '</select></label>';
  if(draft.docCategoryVisibility === "members"){
    html += aiPeopleMultiFieldHTML("doc-category-members", '指定成员 <em>可多选</em>',
      draft.docCategoryMemberOptions, draft.docCategoryMemberIds, "未选择", "点击选择成员");
  }
  return html;
}

/* manage_doc_template：新建 / 更新 / 删除自定义模板；内置模板只读 */
function manageDocTemplateBody(){
  var html = '<label class="ai-field"><span>模板动作</span><select data-ai-dtpl-action>' +
    optionsHTML(DOC_TEMPLATE_ACTION_OPTIONS, draft.docTemplateAction, "请选择模板动作").html + '</select></label>';
  var action = draft.docTemplateAction || "";
  if(!action) return html;
  if(action === "delete"){
    if(draft.docTemplateCandidates.length){
      html += '<label class="ai-field"><span>目标模板</span><select data-ai-dtpl-target>' +
        optionsHTML(draft.docTemplateCandidates, draft.docTemplateId, "请选择自定义模板").html + '</select></label>';
    } else {
      html += '<div class="ai-target"><div class="ai-target-meta">没有自定义模板可删除；内置模板不能删除。</div></div>';
    }
    html += tpWarn("删除后无法恢复，已使用该模板创建的文档不受影响。");
    return html;
  }
  if(draft.docTemplateId && draft.docTemplateName){
    html += '<div class="ai-target"><div class="ai-target-meta">覆盖更新已有模板</div>' +
      '<div class="ai-target-title">' + esc(draft.docTemplateName) + '</div></div>';
  }
  html += '<label class="ai-field"><span>模板名称 <em class="req">必填</em></span>' +
    '<input maxlength="20" data-ai-dtpl-name value="' + esc(draft.docTemplateName || "") +
    '" placeholder="例如：技术方案骨架" /></label>';
  html += '<div class="ai-field-row">' +
    '<label class="ai-field"><span>文档类型</span><select data-ai-dtpl-type>' +
      optionsHTML(DOC_TYPE_OPTIONS, draft.docTemplateType, "默认需求文档").html + '</select></label>' +
    '<label class="ai-field"><span>正文格式</span><select data-ai-dtpl-format>' +
      optionsHTML(DOC_TEMPLATE_FORMAT_OPTIONS, draft.docTemplateFormat || "markdown", "Markdown").html + '</select></label>' +
    '</div>';
  html += '<label class="ai-field"><span>模板正文 <em class="req">必填</em></span>' +
    '<textarea maxlength="20000" rows="8" data-ai-dtpl-content placeholder="Markdown 或 HTML 正文骨架">' +
    esc(draft.docTemplateContent || "") + '</textarea></label>';
  return html;
}

/* ---- 批次5：用例 / 测试计划 / 用例集 / 目录 / 评论 ---- */
function manageProjectField(){
  var choices = tpMissingOptions("reqId");
  if(choices.length){
    return '<label class="ai-field"><span>所属项目</span><select data-ai-mng-req>' +
      optionsHTML(choices, draft.reqId, "请选择项目").html + '</select></label>';
  }
  return '<div class="ai-target"><div class="ai-target-meta">所属项目</div>' +
    '<div class="ai-target-title">' + esc(draft.projectName || "当前页面所属项目") + '</div></div>';
}

function aiTargetBlock(ids, titles, verb, unit){
  if(!(ids || []).length) return "";
  titles = titles || [];
  var names = titles.slice(0, 5).join("、") + (titles.length > 5 ? " 等" : "");
  return '<div class="ai-target"><div class="ai-target-meta">' + esc(verb + " " + ids.length + " " + unit) + '</div>' +
    '<div class="ai-target-title">' + esc(names) + '</div></div>';
}

function aiMultiPickField(attr, options, label, hint){
  return '<label class="ai-field"><span>' + esc(label) + '</span><select multiple size="' +
    Math.min(6, options.length) + '" data-ai-' + attr + '>' + optionsHTML(options, [], null).html + '</select>' +
    (hint ? '<div class="ai-draft-note">' + esc(hint) + '</div>' : "") + '</label>';
}

function manageCaseBody(){
  var html = manageProjectField();
  html += '<label class="ai-field"><span>用例动作</span><select data-ai-mtc-action>' +
    optionsHTML(CASE_MANAGE_ACTION_OPTIONS, draft.caseAction, "请选择用例动作").html + '</select></label>';
  var action = draft.caseAction || "";
  if(!action) return html;
  var single = action === "copy" || action === "delete";
  if(single){
    if(draft.caseId){
      html += '<div class="ai-target"><div class="ai-target-meta">目标用例' +
        (draft.caseMoveModuleName ? " · " + esc(draft.caseMoveModuleName) : "") + '</div>' +
        '<div class="ai-target-title">' + esc(draft.caseTitle || "测试用例") + '</div></div>';
    } else if(draft.caseCandidates.length){
      html += '<label class="ai-field"><span>目标用例</span><select data-ai-mtc-case>' +
        optionsHTML(draft.caseCandidates, "", "请选择测试用例").html + '</select></label>';
    } else {
      html += '<div class="ai-target"><div class="ai-target-meta">' +
        (draft.caseQuery ? "没有唯一匹配到「" + esc(draft.caseQuery) + "」，换个标题关键词或从候选中选择。"
          : "请补充用例标题关键词。") + '</div></div>';
    }
    if(action === "delete") html += tpWarn("删除会连带清理执行流水、计划圈选与证据，且无法撤销。");
    return html;
  }
  html += aiTargetBlock(draft.caseTargetIds, draft.caseTargetTitles,
    action === "batch_delete" ? "将删除" : (action === "batch_update" ? "将调整" : (action === "move" ? "将移动" : "将排序")), "条用例");
  if(draft.caseModuleAll && draft.caseMoveModuleName){
    html += '<div class="ai-chips">' + chip("目录「" + draft.caseMoveModuleName + "」下全部用例") + '</div>';
  }
  if((draft.caseUnmatchedQueries || []).length){
    html += tpWarn("没有唯一匹配到：" + draft.caseUnmatchedQueries.join("、") + "。请换更精确的标题，或从候选中选择。");
  }
  if(!(draft.caseTargetIds || []).length && draft.caseCandidates.length){
    html += aiMultiPickField("mtc-targets", draft.caseCandidates, "候选用例",
      "从候选中多选，确认前仍按项目与权限复核");
  }
  if(action === "batch_update"){
    var prios = optionsHTML([{ value:"", label:"不修改" }].concat(["P0", "P1", "P2", "P3"].map(function(p){
      return { value:p, label:(PRIO_LABEL[p] || p) };
    })), draft.priority, null);
    var mods = optionsHTML([{ value:"", label:"不修改" }].concat(draft.caseModuleOptions), draft.caseMoveModuleId, null);
    html += '<div class="ai-field-row">' +
        '<label class="ai-field"><span>优先级</span><select data-ai-mtc-priority>' + prios.html + '</select></label>' +
        '<label class="ai-field"><span>目标目录</span><select data-ai-mtc-module>' + mods.html + '</select></label>' +
      '</div>';
    if(draft.caseMoveModuleQuery && !draft.caseMoveModuleId){
      html += tpWarn("没有唯一匹配到目录：" + draft.caseMoveModuleQuery + "，请从列表选择。");
    }
  } else if(action === "move"){
    html += '<label class="ai-field"><span>目标目录</span><select data-ai-mtc-module>' +
      optionsHTML(draft.caseModuleOptions, draft.caseMoveModuleId, "请选择目标目录").html + '</select></label>';
    if(draft.caseMoveModuleQuery && !draft.caseMoveModuleId){
      html += tpWarn("没有唯一匹配到目录：" + draft.caseMoveModuleQuery + "，请从列表选择。");
    }
  } else if(action === "reorder"){
    html += '<label class="ai-field"><span>排序位置</span><select data-ai-mtc-position>' +
      optionsHTML([{ value:"first", label:"移到最前" }, { value:"last", label:"移到最后" }],
        draft.caseOrderPosition, "请选择位置").html + '</select></label>' +
      '<div class="ai-draft-desc">只调整同一目录内的顺序；跨目录请先用「移动」统一目录。</div>';
  } else if(action === "batch_delete"){
    html += tpWarn("删除会连带清理执行流水、计划圈选与证据，且无法撤销。");
  }
  return html;
}

function managePlanBody(){
  var html = manageProjectField();
  html += '<label class="ai-field"><span>计划动作</span><select data-ai-mtp-action>' +
    optionsHTML(TEST_PLAN_MANAGE_ACTION_OPTIONS, draft.planAction, "请选择计划动作").html + '</select></label>';
  var action = draft.planAction || "";
  if(!action) return html;
  var batch = action === "batch_status" || action === "batch_version" || action === "batch_delete";
  if(batch){
    html += aiTargetBlock(draft.planTargetIds, draft.planTargetTitles, "将处理", "个测试计划");
    if((draft.planUnmatchedQueries || []).length){
      html += tpWarn("没有唯一匹配到：" + draft.planUnmatchedQueries.join("、") + "。请换更精确的名称，或从候选中选择。");
    }
    if(!(draft.planTargetIds || []).length && draft.planCandidates.length){
      html += aiMultiPickField("mtp-targets", draft.planCandidates, "候选测试计划",
        "从候选中多选，确认前仍按项目与权限复核");
    }
    if(action === "batch_status"){
      html += '<label class="ai-field"><span>目标状态</span><select data-ai-mtp-status>' +
        optionsHTML(PLAN_STATUS, draft.planBatchStatus, "请选择状态").html + '</select></label>' +
        '<label class="ai-field"><span>回退原因 <em>从已完成回退时填写</em></span>' +
        '<input maxlength="500" data-ai-mtp-reason value="' + esc(draft.planBatchReason) + '" placeholder="说明为什么回退" /></label>';
    } else if(action === "batch_version"){
      html += '<label class="ai-field"><span>关联版本</span><select data-ai-mtp-version>' +
        optionsHTML(draft.planBatchVersionOptions, draft.planBatchVersionId, "请选择版本").html + '</select></label>';
      if(draft.planBatchVersionQuery && !draft.planBatchVersionId){
        html += tpWarn("没有唯一匹配到版本：" + draft.planBatchVersionQuery + "，请从列表选择。");
      }
    } else {
      html += tpWarn("删除计划会同时移除计划内的圈选用例与执行汇总，用例本体保留。");
    }
    return html;
  }
  if(draft.planId){
    var meta = [];
    if(draft.planCurrentStatusName) meta.push(draft.planCurrentStatusName);
    if(draft.planCaseCount != null) meta.push(draft.planCaseCount + " 条用例");
    if(draft.versionName) meta.push("版本 " + draft.versionName);
    html += '<div class="ai-target"><div class="ai-target-meta">测试计划' +
      (meta.length ? " · " + esc(meta.join(" · ")) : "") + '</div>' +
      '<div class="ai-target-title">' + esc(draft.planTitle || draft.planId) + '</div></div>';
  } else if(draft.planCandidates.length){
    html += '<label class="ai-field"><span>目标测试计划</span><select data-ai-mtp-plan>' +
      optionsHTML(draft.planCandidates, "", "请选择测试计划").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.planQuery ? "没有唯一匹配到「" + esc(draft.planQuery) + "」，换个名称关键词再说一次。"
        : "请补充测试计划名称关键词。") + '</div></div>';
  }
  if(action === "delete"){
    html += tpWarn("删除计划会同时移除计划内的圈选用例与执行汇总，用例本体保留。");
    return html;
  }
  if(action === "update"){
    html += '<label class="ai-field"><span>计划名称 <em>留空不修改</em></span>' +
      '<input maxlength="100" data-ai-mtp-title value="' + esc(draft.title) + '" placeholder="不修改" /></label>' +
      '<div class="ai-field-row">' +
        '<label class="ai-field"><span>计划开始 <em>选填</em></span>' +
          '<input type="date" data-ai-mtp-start value="' + esc(draft.plannedStart || "") + '" /></label>' +
        '<label class="ai-field"><span>计划结束 <em>选填</em></span>' +
          '<input type="date" data-ai-mtp-end value="' + esc(draft.plannedEnd || "") + '" /></label>' +
      '</div>' +
      '<label class="ai-field"><span>执行人</span><select data-ai-mtp-owner>' +
        optionsHTML(draft.ownerOptions, draft.ownerUserId, "不修改").html + '</select></label>' +
      '<label class="ai-field"><span>说明 <em>选填</em></span>' +
        '<input maxlength="500" data-ai-mtp-note value="' + esc(draft.note) + '" placeholder="计划目标或范围" /></label>';
    return html;
  }
  if(action === "set_required" || action === "add_cases" || action === "add_regression"){
    html += aiTargetBlock(draft.planCaseIds, draft.planCaseTitles,
      action === "set_required" ? "涉及计划内" : "将加入", "条用例");
    if((draft.planCaseUnmatched || []).length){
      html += tpWarn("计划内没有匹配到：" + draft.planCaseUnmatched.join("、") + "。请换更精确的标题。");
    }
    if(!(draft.planCaseIds || []).length && draft.planCaseCandidates.length){
      html += aiMultiPickField("mtp-cases", draft.planCaseCandidates, "计划内候选用例",
        "从候选中多选后再确认");
    }
    if(action === "set_required"){
      html += '<label class="ai-field"><span>发布必测</span><select data-ai-mtp-required>' +
        optionsHTML([{ value:"true", label:"标记为发布必测" }, { value:"false", label:"取消发布必测" }],
          draft.planRequired === true ? "true" : (draft.planRequired === false ? "false" : ""), "请选择").html +
        '</select></label>';
    } else {
      html += '<label class="ai-check"><input type="checkbox" data-ai-mtp-required-check' +
        (draft.planRequired === true ? " checked" : "") + ' /> 加入后标记为发布必测</label>';
    }
    return html;
  }
  return html;
}

function manageCaseSetBody(){
  var html = manageProjectField();
  html += '<label class="ai-field"><span>用例集动作</span><select data-ai-mcs-action>' +
    optionsHTML(CASE_SET_ACTION_OPTIONS, draft.caseSetAction, "请选择用例集动作").html + '</select></label>';
  var action = draft.caseSetAction || "";
  if(!action) return html;
  if(action !== "create"){
    if(draft.caseSetId){
      html += '<div class="ai-target"><div class="ai-target-meta">目标用例集' +
        (draft.caseSetCaseCount != null ? " · " + draft.caseSetCaseCount + " 条用例" : "") + '</div>' +
        '<div class="ai-target-title">' + esc(draft.caseSetCurrentName || draft.caseSetName || "用例集") + '</div></div>';
    } else if(draft.caseSetCandidates.length){
      html += '<label class="ai-field"><span>目标用例集</span><select data-ai-mcs-set>' +
        optionsHTML(draft.caseSetCandidates, "", "请选择用例集").html + '</select></label>';
    } else {
      html += '<div class="ai-target"><div class="ai-target-meta">' +
        (draft.caseSetQuery ? "没有唯一匹配到「" + esc(draft.caseSetQuery) + "」，换个名称关键词再说一次。"
          : "请补充用例集名称关键词。") + '</div></div>';
    }
  }
  if(action === "create" || action === "update"){
    html += '<label class="ai-field"><span>用例集名称 <em class="req">必填</em></span>' +
      '<input maxlength="50" data-ai-mcs-name value="' + esc(draft.caseSetName) + '" placeholder="例如：支付冒烟集" /></label>' +
      '<label class="ai-field"><span>可见范围</span><select data-ai-mcs-visibility>' +
        optionsHTML(VISIBILITY_OPTIONS, draft.caseSetVisibility, "默认团队共享").html + '</select></label>';
    if(draft.caseSetVisibility === "members"){
      html += aiPeopleMultiFieldHTML("case-set-members", '指定成员 <em>可多选</em>',
        draft.caseSetMemberOptions, draft.caseSetMemberIds, "未选择", "点击选择成员");
    }
    html += '<label class="ai-field"><span>父用例集 <em>选填</em></span><select data-ai-mcs-parent>' +
      optionsHTML(draft.caseSetParentOptions, draft.caseSetParentId, "不指定上级").html + '</select></label>' +
      '<label class="ai-field"><span>说明 <em>选填</em></span>' +
        '<input maxlength="500" data-ai-mcs-note value="' + esc(draft.caseSetNote) + '" placeholder="用途或范围" /></label>';
    if(draft.caseSetKind === "dynamic"){
      html += tpWarn("动态分组规则请在用例页设置，助手只支持手工分组。");
    } else {
      html += '<div class="ai-chips">' + chip("手工分组") + '</div>';
    }
    return html;
  }
  if(action === "delete"){
    return html + tpWarn("删除用例集会保留组内用例本体；整包删除才会连同用例一起删除。");
  }
  if(action === "delete_pack"){
    return html + tpWarn("整包删除会连同组内" +
      (draft.caseSetCaseCount != null ? " " + draft.caseSetCaseCount + " 条" : "") + "用例一起删除，无法撤销。");
  }
  if(action === "order"){
    return html + '<label class="ai-field"><span>排序位置</span><select data-ai-mcs-position>' +
      optionsHTML([{ value:"first", label:"移到最前" }, { value:"last", label:"移到最后" }],
        draft.caseModuleOrderPosition, "请选择位置").html + '</select></label>' +
      '<div class="ai-draft-desc">只调整同一上级下的顺序。</div>';
  }
  html += aiTargetBlock(draft.caseTargetIds, draft.caseTargetTitles,
    action === "add_members" ? "将加入" : "将移出", "条用例");
  if((draft.caseUnmatchedQueries || []).length){
    html += tpWarn("没有唯一匹配到：" + draft.caseUnmatchedQueries.join("、") + "。请换更精确的标题。");
  }
  if(!(draft.caseTargetIds || []).length && draft.caseCandidates.length){
    html += aiMultiPickField("mcs-cases", draft.caseCandidates, "候选用例",
      "从候选中多选后再确认");
  }
  return html;
}

function manageModuleBody(){
  var html = manageProjectField();
  html += '<label class="ai-field"><span>目录动作</span><select data-ai-mtm-action>' +
    optionsHTML(CASE_MODULE_ACTION_OPTIONS, draft.caseModuleAction, "请选择目录动作").html + '</select></label>';
  var action = draft.caseModuleAction || "";
  if(!action) return html;
  var create = action === "create";
  if(!create){
    if(draft.caseModuleNodeId){
      html += '<div class="ai-target"><div class="ai-target-meta">目标目录</div>' +
        '<div class="ai-target-title">' + esc(draft.caseModuleNodeName || draft.caseModuleNodeId) + '</div></div>';
    } else if(draft.caseModuleCandidates.length){
      html += '<label class="ai-field"><span>目标目录</span><select data-ai-mtm-node>' +
        optionsHTML(draft.caseModuleCandidates, "", "请选择目录").html + '</select></label>';
    } else {
      html += '<div class="ai-target"><div class="ai-target-meta">' +
        (draft.caseModuleNodeQuery ? "没有唯一匹配到「" + esc(draft.caseModuleNodeQuery) + "」，换个名称关键词再说一次。"
          : "请补充目录名称关键词。") + '</div></div>';
    }
  }
  if(create || action === "rename"){
    html += '<label class="ai-field"><span>目录名称 <em class="req">必填</em></span>' +
      '<input maxlength="50" data-ai-mtm-name value="' + esc(draft.title) + '" placeholder="例如：支付渠道" /></label>';
  }
  if(create || action === "move"){
    html += '<label class="ai-field"><span>' + (create ? "上级目录" : "新上级目录") + ' <em>选填</em></span>' +
      '<select data-ai-mtm-parent>' + optionsHTML(draft.caseModuleOptions, draft.caseModuleParentId,
        create ? "不指定上级" : "移到顶级").html + '</select></label>';
    if(draft.caseModuleParentQuery && !draft.caseModuleParentId){
      html += tpWarn("没有唯一匹配到上级目录：" + draft.caseModuleParentQuery + "，请从列表选择。");
    }
  }
  if(action === "delete"){
    html += '<label class="ai-field"><span>用例迁移到 <em>选填</em></span><select data-ai-mtm-target>' +
      optionsHTML(draft.caseModuleOptions, draft.caseModuleTargetId, "自动迁移").html + '</select></label>';
    if(draft.caseModuleTargetQuery && !draft.caseModuleTargetId){
      html += tpWarn("没有唯一匹配到迁移目标：" + draft.caseModuleTargetQuery + "，请从列表选择。");
    }
    html += tpWarn("仍有子目录时会被拒绝；请先移走或删除子目录。");
  }
  if(action === "order"){
    html += '<label class="ai-field"><span>排序位置</span><select data-ai-mtm-position>' +
      optionsHTML([{ value:"first", label:"移到最前" }, { value:"last", label:"移到最后" }],
        draft.caseModuleOrderPosition, "请选择位置").html + '</select></label>' +
      '<div class="ai-draft-desc">只调整同一上级下的顺序。</div>';
  }
  return html;
}

function manageCaseCommentBody(){
  var html = manageProjectField();
  if(draft.caseId){
    html += '<div class="ai-target"><div class="ai-target-meta">目标用例</div>' +
      '<div class="ai-target-title">' + esc(draft.caseTitle || "测试用例") + '</div></div>';
  } else if(draft.caseCandidates.length){
    html += '<label class="ai-field"><span>目标用例</span><select data-ai-mcc-case>' +
      optionsHTML(draft.caseCandidates, "", "请选择测试用例").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.caseQuery ? "没有唯一匹配到「" + esc(draft.caseQuery) + "」，换个标题关键词再说一次。"
        : "请补充用例标题关键词。") + '</div></div>';
  }
  html += '<label class="ai-field"><span>评论动作</span><select data-ai-mcc-action>' +
    optionsHTML(CASE_COMMENT_ACTION_OPTIONS, draft.caseCommentAction, "请选择评论动作").html + '</select></label>';
  var action = draft.caseCommentAction || "";
  if(!action) return html;
  if(action === "create"){
    html += '<label class="ai-field"><span>评论正文 <em class="req">必填</em></span>' +
      '<textarea maxlength="2000" data-ai-mcc-content placeholder="输入评论内容">' + esc(draft.content) + '</textarea></label>' +
      aiPeopleMultiFieldHTML("case-comment-mentions", '提醒成员 <em>选填</em>',
        draft.mentionOptions, draft.mentionUserIds, "不提醒", "点击选择成员");
    if((draft.mentionUserIds || []).length){
      html += '<div class="ai-chips">' + draft.mentionUserIds.map(function(id){
        return chip("@ " + ownerLabel(draft.mentionOptions, id));
      }).join("") + '</div>';
    }
    if((draft.mentionNames || []).length){
      html += tpWarn("没有唯一匹配的 @ 成员：" + draft.mentionNames.join("、") + "，请从成员中选择。");
    }
    return html;
  }
  if(draft.caseCommentId){
    html += '<div class="ai-target"><div class="ai-target-meta">目标评论</div>' +
      '<div class="ai-target-title">' + esc(draft.caseCommentPreview || draft.caseCommentId) + '</div></div>';
  } else if(draft.caseCommentCandidates.length){
    html += '<label class="ai-field"><span>目标评论</span><select data-ai-mcc-comment>' +
      optionsHTML(draft.caseCommentCandidates, "", "请选择评论").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.caseCommentQuery ? "没有唯一匹配到评论：「" + esc(draft.caseCommentQuery) + "」"
        : "该用例下还没有评论可删除。") + '</div></div>';
  }
  html += tpWarn("删除评论后无法恢复。");
  return html;
}

/* ==================== 批次6：版本人员 / 评论 / 文档挂载 / 提测 / 交付说明 / 计划分享 ==================== */

var VERSION_MEMBER_ACTION_OPTIONS = [{ value:"add", label:"添加相关人员" }, { value:"remove", label:"移出相关人员" },
  { value:"remind", label:"提醒当前相关人员" }];
var VERSION_COMMENT_ACTION_OPTIONS = [{ value:"create", label:"发表评论" }, { value:"edit", label:"编辑评论" },
  { value:"delete", label:"删除评论" }, { value:"resolve", label:"标记解决" }, { value:"unresolve", label:"重新打开" }];
var VERSION_DOC_ACTION_OPTIONS = [{ value:"link", label:"挂载文档" }, { value:"unlink", label:"解除挂载" }];
var DELIVERY_NOTE_ACTION_OPTIONS = [{ value:"save", label:"编辑人工层" }, { value:"snapshot", label:"冻结快照" },
  { value:"share", label:"生成分享链接" }, { value:"revoke", label:"撤销分享" }];
var DELIVERY_TONE_OPTIONS = [{ value:"customer", label:"客户版" }, { value:"management", label:"管理版" },
  { value:"internal", label:"内部版" }];
var PLAN_SHARE_ACTION_OPTIONS = [{ value:"create", label:"生成分享链接" }, { value:"revoke", label:"停止分享" }];

function aiVersionPickBlock(){
  if(draft.versionId){
    return '<div class="ai-target"><div class="ai-target-meta">目标版本' +
      (draft.versionCurrentStatus ? " · " + esc(versionStatusName(draft.versionCurrentStatus)) : "") + '</div>' +
      '<div class="ai-target-title">' + esc(draft.versionTitle || draft.versionId) + '</div></div>';
  }
  if((draft.versionCandidates || []).length){
    return '<label class="ai-field"><span>目标版本</span><select data-ai-vc-version>' +
      optionsHTML(draft.versionCandidates, "", "请选择版本").html + '</select></label>';
  }
  return '<div class="ai-target"><div class="ai-target-meta">' +
    (draft.versionQuery ? "没有唯一匹配到版本「" + esc(draft.versionQuery) + "」，换个名称关键词再说一次。"
      : "请补充版本名称关键词。") + '</div></div>';
}

function manageVersionMemberBody(){
  var html = manageProjectField();
  html += aiVersionPickBlock();
  html += '<label class="ai-field"><span>人员动作</span><select data-ai-vmm-action>' +
    optionsHTML(VERSION_MEMBER_ACTION_OPTIONS, draft.versionMemberAction, "请选择人员动作").html + '</select></label>';
  var action = draft.versionMemberAction || "";
  if(!action) return html;
  if(action === "add"){
    html += aiPeopleMultiFieldHTML("version-member-add", '加入成员 <em>可多选</em>',
      draft.versionMemberAddOptions, draft.versionMemberIds, "未选择", "点击选择成员");
    if((draft.versionMemberIds || []).length){
      html += '<div class="ai-chips">' + draft.versionMemberIds.map(function(id){
        return chip(ownerLabel(draft.versionMemberAddOptions, id));
      }).join("") + '</div>';
    }
    if((draft.versionMemberNames || []).length){
      html += tpWarn("没有唯一匹配的成员：" + draft.versionMemberNames.join("、") + "，请从成员中选择。");
    }
    return html;
  }
  if(action === "remove"){
    if(draft.versionMemberId){
      html += '<div class="ai-target"><div class="ai-target-meta">移出相关人员</div>' +
        '<div class="ai-target-title">' + esc(draft.versionMemberName || draft.versionMemberId) + '</div></div>';
    } else if((draft.versionMemberOptions || []).length){
      html += '<label class="ai-field"><span>移出成员</span><select data-ai-vmm-member>' +
        optionsHTML(draft.versionMemberOptions, "", "请选择成员").html + '</select></label>';
    } else {
      html += '<div class="ai-target"><div class="ai-target-meta">' +
        (draft.versionMemberQuery ? "手动名单里没有匹配到「" + esc(draft.versionMemberQuery) + "」"
          : "该版本还没有手动添加的相关人员。") + '</div></div>';
    }
    return html + tpWarn("负责人与测试收件人由版本与提测自动派生，不在手动名单内。");
  }
  html += '<div class="ai-target"><div class="ai-target-meta">提醒对象</div>' +
    '<div class="ai-target-title">当前相关人员（' + (draft.versionMemberCurrentCount || 0) + ' 人，不含自己）</div></div>';
  return html + tpWarn("只发站内与已配置的提醒渠道；相关人没有可提醒对象时会被拒绝。");
}

function manageVersionCommentBody(){
  var html = manageProjectField();
  html += aiVersionPickBlock();
  html += '<label class="ai-field"><span>评论动作</span><select data-ai-vcc-action>' +
    optionsHTML(VERSION_COMMENT_ACTION_OPTIONS, draft.versionCommentAction, "请选择评论动作").html + '</select></label>';
  var action = draft.versionCommentAction || "";
  if(!action) return html;
  if(action === "create" || action === "edit"){
    html += '<label class="ai-field"><span>评论正文 <em class="req">必填</em></span>' +
      '<textarea maxlength="1000" data-ai-vcc-content placeholder="输入评论内容">' + esc(draft.content) + '</textarea></label>' +
      aiPeopleMultiFieldHTML("version-comment-mentions", '提醒成员 <em>选填</em>',
        draft.mentionOptions, draft.mentionUserIds, "不提醒", "点击选择成员");
    if((draft.mentionNames || []).length){
      html += tpWarn("没有唯一匹配的 @ 成员：" + draft.mentionNames.join("、") + "，请从成员中选择。");
    }
    return html;
  }
  if(draft.versionCommentId){
    html += '<div class="ai-target"><div class="ai-target-meta">目标评论</div>' +
      '<div class="ai-target-title">' + esc(draft.versionCommentPreview || draft.versionCommentId) + '</div></div>';
  } else if((draft.versionCommentCandidates || []).length){
    html += '<label class="ai-field"><span>目标评论</span><select data-ai-vcc-comment>' +
      optionsHTML(draft.versionCommentCandidates, "", "请选择评论").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.versionCommentQuery ? "没有唯一匹配到评论：「" + esc(draft.versionCommentQuery) + "」"
        : "该版本下还没有匹配到评论。") + '</div></div>';
  }
  if(action === "delete") html += tpWarn("删除后无法恢复；顶层评论会连同回复一起删除。");
  return html;
}

function manageVersionDocsBody(){
  var html = manageProjectField();
  html += aiVersionPickBlock();
  html += '<label class="ai-field"><span>文档动作</span><select data-ai-vdc-action>' +
    optionsHTML(VERSION_DOC_ACTION_OPTIONS, draft.versionDocAction, "请选择文档动作").html + '</select></label>';
  if(!draft.versionDocAction) return html;
  if(draft.versionDocId){
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.versionDocAction === "unlink" ? "解除挂载" : "挂载文档") + '</div>' +
      '<div class="ai-target-title">' + esc(draft.versionDocTitle || draft.versionDocId) + '</div></div>';
  } else if((draft.versionDocCandidates || []).length){
    html += '<label class="ai-field"><span>目标文档</span><select data-ai-vdc-doc>' +
      optionsHTML(draft.versionDocCandidates, "", "请选择文档").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.versionDocQuery ? "没有匹配到文档「" + esc(draft.versionDocQuery) + "」"
        : "请补充文档标题关键词。") + ' 挂载只支持版本覆盖项目内可见的交付文档。</div></div>';
  }
  return html;
}

function receiveTestSubmissionBody(){
  var html = manageProjectField();
  html += aiVersionPickBlock();
  if(draft.versionSubmissionId){
    html += '<div class="ai-target"><div class="ai-target-meta">提测单' +
      (draft.versionSubmissionRound != null ? " · 第 " + draft.versionSubmissionRound + " 轮" : "") +
      (draft.versionSubmissionRecipientCount ? " · 已接收 " + draft.versionSubmissionReceivedCount
        + "/" + draft.versionSubmissionRecipientCount + " 人" : "") + '</div>' +
      '<div class="ai-target-title">接收后将把自己标记为本轮已接收</div></div>';
  } else if((draft.versionSubmissionOptions || []).length){
    html += '<label class="ai-field"><span>提测单</span><select data-ai-vts-submission>' +
      optionsHTML(draft.versionSubmissionOptions, "", "请选择提测单").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">该版本还没有可接收的提测记录，先在工作项页发起提测。</div></div>';
  }
  return html;
}

function manageDeliveryNoteBody(){
  var html = manageProjectField();
  html += aiVersionPickBlock();
  html += '<label class="ai-field"><span>交付说明动作</span><select data-ai-dln-action>' +
    optionsHTML(DELIVERY_NOTE_ACTION_OPTIONS, draft.deliveryNoteAction, "请选择动作").html + '</select></label>';
  var action = draft.deliveryNoteAction || "";
  if(!action) return html;
  if(action === "save"){
    html += '<div class="ai-field-row">' +
      '<label class="ai-field"><span>面向对象 <em>选填</em></span>' +
        '<input maxlength="120" data-ai-dln-audience value="' + esc(draft.deliveryNoteAudience) + '" placeholder="例如：业务方与客服" /></label>' +
      '<label class="ai-field"><span>支持联系方式 <em>选填</em></span>' +
        '<input maxlength="200" data-ai-dln-support value="' + esc(draft.deliveryNoteSupportContact) + '" placeholder="值班群或联系人" /></label></div>' +
      '<label class="ai-field"><span>语气</span><select data-ai-dln-tone>' +
        optionsHTML([{ value:"", label:"不修改" }].concat(DELIVERY_TONE_OPTIONS), draft.deliveryNoteTone, null).html + '</select></label>' +
      '<label class="ai-field"><span>交付摘要 <em>选填，不超过 2000 字</em></span>' +
        '<textarea maxlength="2000" data-ai-dln-summary placeholder="本次交付内容概述">' + esc(draft.deliveryNoteSummary) + '</textarea></label>' +
      '<label class="ai-field"><span>验收说明 <em>选填</em></span>' +
        '<textarea maxlength="1000" data-ai-dln-acceptance placeholder="验收方式与注意事项">' + esc(draft.deliveryNoteAcceptance) + '</textarea></label>' +
      '<label class="ai-field"><span>补充说明 <em>选填</em></span>' +
        '<textarea maxlength="2000" data-ai-dln-note placeholder="其他需要说明的内容">' + esc(draft.deliveryNoteNote) + '</textarea></label>' +
      '<div class="ai-draft-desc">数字与清单仍由系统实时派生，只保存你填写的文字层。</div>';
    return html;
  }
  if(action === "snapshot"){
    html += '<label class="ai-field"><span>快照语气</span><select data-ai-dln-tone>' +
      optionsHTML(DELIVERY_TONE_OPTIONS, draft.deliveryNoteTone || "customer", null).html + '</select></label>' +
      tpWarn("快照内容不可再改；客户版要求本版本已有确认成功的生产发布。");
    return html;
  }
  if((draft.deliveryNoteSnapshotOptions || []).length){
    html += '<label class="ai-field"><span>' + (action === "revoke" ? "要撤销分享的快照" : "分享哪份快照") +
      ' <em>' + (action === "revoke" ? "必选" : "不选则先冻结最新一份") + '</em></span><select data-ai-dln-snapshot>' +
      optionsHTML([{ value:"", label:action === "revoke" ? "请选择快照" : "自动冻结最新快照" }]
        .concat(draft.deliveryNoteSnapshotOptions), draft.deliveryNoteSnapshotId, null).html + '</select></label>';
  } else if(action === "revoke"){
    html += '<div class="ai-target"><div class="ai-target-meta">该版本还没有冻结过快照，没有可撤销的分享。</div></div>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">该版本还没有快照，生成链接时会先冻结一份最新快照。</div></div>';
  }
  if(action === "share"){
    html += '<div class="ai-field-row">' +
      '<label class="ai-field"><span>有效期（天）</span>' +
        '<input type="number" min="1" max="365" data-ai-dln-days value="' +
        (draft.deliveryShareDays == null ? "" : draft.deliveryShareDays) + '" placeholder="默认按系统设置" /></label>' +
      '<label class="ai-field"><span>水印文字 <em>选填</em></span>' +
        '<input maxlength="60" data-ai-dln-watermark value="' + esc(draft.deliveryShareWatermark) + '" /></label></div>' +
      '<label class="ai-check"><input type="checkbox" data-ai-dln-download' +
        (draft.deliveryShareAllowDownload === false ? "" : " checked") + ' /> 允许下载</label>' +
      tpWarn("访问密码与域名白名单需在交付说明页人工设置，助手不代设；内部版永不分享。");
  }
  return html;
}

function manageReleasePlanShareBody(){
  var html = manageProjectField();
  html += aiVersionPickBlock();
  if(!draft.versionId) return html;
  if(draft.planId){
    html += '<div class="ai-target"><div class="ai-target-meta">发布计划</div>' +
      '<div class="ai-target-title">' + esc(draft.planQuery || draft.planId) + '</div></div>';
    if(draft.planShareUrl){
      html += '<div class="foot-note">当前链接：' + esc(draft.planShareUrl) + '</div>';
    }
  } else if((draft.releasePlanCandidates || []).length){
    html += '<label class="ai-field"><span>发布计划</span><select data-ai-rps-plan>' +
      optionsHTML(draft.releasePlanCandidates, "", "请选择发布计划").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.planQuery ? "没有唯一匹配到发布计划「" + esc(draft.planQuery) + "」"
        : "请补充发布计划名称关键词。") + '</div></div>';
  }
  html += '<label class="ai-field"><span>分享动作</span><select data-ai-rps-action>' +
    optionsHTML(PLAN_SHARE_ACTION_OPTIONS, draft.planShareAction, "请选择分享动作").html + '</select></label>';
  if(draft.planShareAction === "revoke"){
    html += tpWarn("停止后旧链接立即失效；重新生成会得到新链接。");
  }
  return html;
}


var RELEASE_ENV_OPTIONS = [{ value:"production", label:"生产" }, { value:"staging", label:"预发" }, { value:"test", label:"测试" }];
var RELEASE_OP_OPTIONS = [{ value:"deploy", label:"部署" }, { value:"redeploy", label:"重新部署" }, { value:"rollback", label:"回滚" }];
var RPA_OPTIONS = [{ value:"complete", label:"按事实收口" }, { value:"reopen", label:"重开" }, { value:"delete", label:"删除" }];
var DELIVERY_ACTION_OPTIONS = [{ value:"judge", label:"补录/替换判定" }, { value:"revoke", label:"撤销判定" }];
var DELIVERY_STAGE_OPTIONS = [{ value:"donePending", label:"已完成待发布" }, { value:"delivered", label:"已交付" }];

/* record_release：记录一次正式发布事实；实际工作项默认取版本全部候选，执行时再按预览复核 */
function recordReleaseBody(){
  var html = "";
  html += '<div class="ai-target"><div class="ai-target-meta">' + esc(draft.projectName || "项目") +
    (draft.versionTitle ? " · " + esc(draft.versionTitle) : "") + '</div>' +
    (draft.releasePlanName ? '<div class="foot-note">发布计划：' + esc(draft.releasePlanName) + '</div>' : '') +
    '<div class="ai-target-title">' + (draft.releaseTaskCount || 0) + ' 个工作项参与本次发布</div></div>';
  if((draft.releaseTaskTitles || []).length){
    html += '<div class="foot-note">' + esc(draft.releaseTaskTitles.slice(0, 8).join("、")) +
      (draft.releaseTaskTitles.length > 8 ? " 等 " + draft.releaseTaskTitles.length + " 个" : "") + '</div>';
  } else {
    html += tpWarn("该版本下没有可记录发布的工作项，请确认版本范围。");
  }
  html += '<div class="ai-field-row">' +
    '<label class="ai-field"><span>发布结果 <em class="req">必填</em></span><select data-ai-release-result>' +
      optionsHTML(RELEASE_RESULT_OPTIONS, draft.releaseResult || "", "请选择成功或失败").html + '</select></label>' +
    '<label class="ai-field"><span>环境</span><select data-ai-release-env>' +
      optionsHTML(RELEASE_ENV_OPTIONS, draft.releaseEnvironment || "production", "请选择").html + '</select></label>' +
    '</div>';
  html += '<div class="ai-field-row">' +
    '<label class="ai-field"><span>操作</span><select data-ai-release-op>' +
      optionsHTML(RELEASE_OP_OPTIONS, draft.releaseOperation || "deploy", "请选择").html + '</select></label>' +
    '<label class="ai-field"><span>发布时间</span><input value="确认时以当前时间记录" disabled /></label></div>';
  if(draft.releaseResult === "failed"){
    html += '<label class="ai-field"><span>失败原因 <em class="req">必填</em></span>' +
      '<input maxlength="1000" data-ai-release-failure value="' + esc(draft.releaseFailureReason || "") +
      '" placeholder="例如：发布后接口 5xx 升高，已回滚" /></label>';
  }
  html += '<label class="ai-field"><span>发布说明</span>' +
    '<textarea maxlength="2000" data-ai-release-notes placeholder="例如：灰度 10% 观察 30 分钟后全量">' +
    esc(draft.releaseNotes || "") + '</textarea></label>';
  html += '<label class="ai-field"><span>未按计划发布的原因<em class="req">（有偏差时必填）</em></span>' +
    '<textarea maxlength="1000" data-ai-release-deviation placeholder="本次与计划或覆盖范围有偏差时填写">' +
    esc(draft.releaseDeviationReason || "") + '</textarea></label>';
  if((draft.releaseWarnings || []).length){
    html += tpWarn(draft.releaseWarnings.join("；"));
  }
  return html;
}

/* release_plan_action：收口 / 重开 / 删除发布计划 */
function releasePlanActionBody(){
  var html = "";
  html += '<label class="ai-field"><span>动作 <em class="req">必填</em></span><select data-ai-rpa-action>' +
    optionsHTML(RPA_OPTIONS, draft.releasePlanAction || "", "请选择收口/重开/删除").html + '</select></label>';
  if(!draft.versionId && (draft.versionCandidates || []).length){
    html += '<label class="ai-field"><span>版本</span><select data-ai-rpa-version>' +
      optionsHTML(draft.versionCandidates, "", "请选择版本").html + '</select></label>';
  }
  html += '<div class="ai-target"><div class="ai-target-meta">' + esc(draft.projectName || "项目") +
    (draft.versionTitle ? " · " + esc(draft.versionTitle) : "") + '</div>' +
    '<div class="ai-target-title">' + esc(draft.releasePlanName || "发布计划") + '</div>' +
    (draft.releasePlanCurrentStatus ? '<div class="foot-note">当前状态：' + esc(draft.releasePlanCurrentStatus) + '</div>' : '') +
    '</div>';
  if(!draft.releasePlanId && (draft.releasePlanCandidates || []).length){
    html += '<label class="ai-field"><span>发布计划</span><select data-ai-rpa-plan>' +
      optionsHTML(draft.releasePlanCandidates, "", "请选择发布计划").html + '</select></label>';
  } else if(!draft.releasePlanId){
    html += tpWarn("该版本下没有匹配到发布计划，请换更精确的计划名。");
  }
  html += '<label class="ai-field"><span>操作原因 <em class="req">必填</em></span>' +
    '<textarea maxlength="500" data-ai-rpa-note placeholder="例如：发布已全部完成，按事实收口">' +
    esc(draft.releasePlanActionNote || "") + '</textarea></label>';
  return html;
}

/* demand_delivery_judge：已通过未排期 / 已完成需求的人工交付判定补录 / 撤销 */
function demandDeliveryBody(){
  var html = "";
  if(!draft.demandId && (draft.demandCandidates || []).length){
    html += '<label class="ai-field"><span>需求</span><select data-ai-dd-demand>' +
      optionsHTML(draft.demandCandidates, "", "请选择需求").html + '</select></label>';
  }
  if(draft.demandId){
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.projectName ? esc(draft.projectName) + " · " : "") + esc(draft.demandStatusName || "已完成") + '需求</div>' +
      '<div class="ai-target-title">' + esc(draft.demandTitle || "") + '</div></div>';
  } else {
    html += tpWarn("还没有唯一匹配到需求，请换更精确的标题关键词。");
  }
  html += '<label class="ai-field"><span>动作</span><select data-ai-dd-action>' +
    optionsHTML(DELIVERY_ACTION_OPTIONS, draft.deliveryAction || "judge", "请选择").html + '</select></label>';
  if(draft.deliveryAction !== "revoke"){
    var stageOptions = draft.demandStatus === "pass"
      ? DELIVERY_STAGE_OPTIONS.filter(function(o){ return o.value === "delivered"; })
      : DELIVERY_STAGE_OPTIONS;
    html += '<label class="ai-field"><span>判定阶段 <em class="req">必填</em></span><select data-ai-dd-stage>' +
      optionsHTML(stageOptions, draft.deliveryStage || "", "请选择").html + '</select></label>';
  }
  html += '<label class="ai-field"><span>生效日期</span><input type="date" data-ai-dd-date max="' +
    publicationToday() + '" value="' + esc(draft.deliveryEffectiveOn || publicationToday()) + '" /></label>';
  html += '<label class="ai-field"><span>判定原因 <em class="req">必填</em></span>' +
    '<textarea maxlength="500" data-ai-dd-note placeholder="例如：线下已验收，补录交付日期">' +
    esc(draft.deliveryNote || "") + '</textarea></label>';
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
  API.getAllPages("/api/reminders/object-search", { objectType: type, q: q, _: Date.now() }).then(function(list){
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
  API.getAllPages("/api/reminders/object-search", { objectType: type, q: q, _: Date.now() }).then(function(list){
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

/* ---- 批次7：分支管理 / 里程碑动作 / 风险删除 / 分类删除排序 / 依赖管理 ---- */
function manageBranchBody(){
  var html = '<label class="ai-field"><span>分支操作</span><select data-ai-mb-action>' +
    optionsHTML(BRANCH_MANAGE_ACTION_OPTIONS, draft.branchAction, "请选择分支操作").html + '</select></label>';
  var action = draft.branchAction || "";
  if(!action) return html;
  if(action === "create"){
    var projects = writableProjects().map(function(p){ return { value:p.id, label:p.name }; });
    html += '<label class="ai-field"><span>所属项目 <em>选填</em></span><select data-ai-mb-req>' +
      optionsHTML(projects, draft.reqId, "空间级公共分支").html + '</select></label>' +
      '<label class="ai-field"><span>分支名 <em class="req">必填</em></span>' +
      '<input maxlength="80" data-ai-mb-name value="' + esc(draft.branchName) +
      '" placeholder="如 feature/login" /></label>' +
      '<div class="ai-field-row">' +
        '<label class="ai-field"><span>初始状态</span><select data-ai-mb-status>' +
          optionsHTML(BRANCH_STATUS_OPTIONS, draft.branchStatus || "dev", null).html + '</select></label>' +
        '<label class="ai-field"><span>目标分支 <em>选填</em></span>' +
          '<input maxlength="80" data-ai-mb-target value="' + esc(draft.branchTargetBranch) +
          '" placeholder="如 main" /></label>' +
      '</div>' +
      '<label class="ai-field"><span>负责人 <em>选填</em></span><select data-ai-owner>' +
        optionsHTML(draft.ownerOptions, draft.ownerUserId, "暂不指定").html + '</select></label>' +
      '<label class="ai-field"><span>备注 <em>选填</em></span>' +
        '<textarea maxlength="200" data-ai-mb-note placeholder="分支用途">' + esc(draft.branchNote) + '</textarea></label>';
    return html;
  }
  if(draft.branchId){
    html += '<div class="ai-target"><div class="ai-target-meta">目标分支' +
      (draft.projectName ? " · " + esc(draft.projectName) : "") + '</div>' +
      '<div class="ai-target-title">' + esc(draft.branchTitle || draft.branchName || "分支") + '</div></div>';
  } else if(draft.branchCandidates.length){
    html += '<label class="ai-field"><span>目标分支</span><select data-ai-mb-branch>' +
      optionsHTML(draft.branchCandidates, "", "请选择分支").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.branchQuery ? "没有匹配到分支：" + esc(draft.branchQuery) + "，换个名称再说一次。"
        : "请说明要操作的分支名称。") + '</div></div>';
    return html;
  }
  if(action === "delete"){
    html += '<label class="ai-check"><input type="checkbox" data-ai-mb-remote' +
      (draft.branchDeleteRemote ? " checked" : "") + ' /> 同时删除 GitLab 远程分支</label>' +
      tpWarn("删除会清理分支时间线并解除关联工作项，不可恢复；仅分支负责人、空间主或平台管理员可删除。勾选远程删除还受 GitLab 连接与保护分支规则约束。");
    return html;
  }
  if(!draft.branchId) return html;
  html += '<div class="ai-chips">' + chip("同步分支的名称与归属项目以仓库为准") + '</div>' +
    '<label class="ai-field"><span>分支名 <em>留空不改</em></span>' +
      '<input maxlength="80" data-ai-mb-name value="' + esc(draft.branchName) + '" placeholder="不修改" /></label>' +
    '<label class="ai-field"><span>目标分支 <em>留空不改</em></span>' +
      '<input maxlength="80" data-ai-mb-target value="' + esc(draft.branchTargetBranch) + '" placeholder="不修改" /></label>' +
    '<label class="ai-field"><span>负责人 <em>留空不改</em></span><select data-ai-owner>' +
      optionsHTML(draft.ownerOptions, draft.ownerUserId, "不修改").html + '</select></label>' +
    '<label class="ai-field"><span>备注 <em>留空不改</em></span>' +
      '<textarea maxlength="200" data-ai-mb-note placeholder="不修改">' + esc(draft.branchNote) + '</textarea></label>';
  return html;
}

function milestoneActionBody(){
  var html = "";
  var choices = tpMissingOptions("reqId");
  if(!draft.reqId && choices.length){
    html += '<label class="ai-field"><span>所属项目</span><select data-ai-ms-req>' +
      optionsHTML(choices, "", "请选择项目").html + '</select></label>';
  }else{
    html += '<div class="ai-target"><div class="ai-target-meta">所属项目</div><div class="ai-target-title">' +
      esc(draft.projectName || "当前页面所属项目") + '</div></div>';
  }
  if(!draft.milestoneId){
    if(draft.milestoneCandidates.length){
      html += '<label class="ai-field"><span>要操作的里程碑</span><select data-ai-mla-pick>' +
        optionsHTML(draft.milestoneCandidates, "", "请选择里程碑").html + '</select></label>';
    }else{
      html += '<div class="ai-target"><div class="ai-target-meta">' +
        (draft.milestoneQuery ? "没有匹配到里程碑：" + esc(draft.milestoneQuery) + "，换个名称再说一次。"
          : "请说明要操作的里程碑名称。") + '</div></div>';
      return html;
    }
  }else{
    html += '<div class="ai-target"><div class="ai-target-meta">目标里程碑' +
      (draft.milestoneCurrentStatusName ? " · " + esc(draft.milestoneCurrentStatusName) : "") + '</div>' +
      '<div class="ai-target-title">' + esc(draft.milestoneName || draft.milestoneQuery || "里程碑") + '</div>' +
      (draft.milestoneTargetDate ? '<div class="foot-note">当前目标日期 ' + esc(draft.milestoneTargetDate) + '</div>' : "") +
      '</div>';
  }
  var acts = optionsHTML(MILESTONE_ACTION_OPTIONS, draft.milestoneAction, "请选择动作");
  if(!acts.found) draft.milestoneAction = "";
  html += '<label class="ai-field"><span>动作</span><select data-ai-mla-action>' + acts.html + '</select></label>';
  if(draft.milestoneAction === "reschedule"){
    html += '<label class="ai-field"><span>新的目标日期 <em class="req">必填</em></span>' +
      '<input type="date" data-ai-mla-date value="' + esc(draft.milestoneTargetDate) + '" /></label>';
  }
  if(draft.milestoneAction === "reschedule" || draft.milestoneAction === "cancel" || draft.milestoneAction === "revoke"){
    html += '<label class="ai-field"><span>' +
      (draft.milestoneAction === "reschedule" ? "改期" : (draft.milestoneAction === "cancel" ? "取消" : "撤销")) +
      '原因 <em class="req">必填</em></span><textarea maxlength="500" data-ai-mla-reason placeholder="会写入里程碑记录">' +
      esc(draft.milestoneReason) + '</textarea></label>';
  }
  if(draft.milestoneAction === "achieve"){
    html += '<label class="ai-field"><span>达成备注 <em>选填</em></span>' +
      '<input maxlength="500" data-ai-mla-note value="' + esc(draft.note) + '" placeholder="例如 需求全部验收通过" /></label>';
  }
  return html;
}

function deleteRiskBody(){
  var html = "";
  var choices = tpMissingOptions("reqId");
  if(!draft.reqId && choices.length){
    html += '<label class="ai-field"><span>所属项目</span><select data-ai-risk-req>' +
      optionsHTML(choices, "", "请选择项目").html + '</select></label>';
  }else{
    html += '<div class="ai-target"><div class="ai-target-meta">所属项目</div><div class="ai-target-title">' +
      esc(draft.projectName || "当前页面所属项目") + '</div></div>';
  }
  if(draft.riskId){
    html += '<div class="ai-target"><div class="ai-target-meta">要删除的风险' +
      (draft.riskCurrentStatus ? " · " + esc(riskStatusName(draft.riskCurrentStatus)) : "") + '</div>' +
      '<div class="ai-target-title">' + esc(draft.riskTitle || "风险") + '</div></div>';
  }else if(draft.riskCandidates.length){
    html += '<label class="ai-field"><span>目标风险</span><select data-ai-risk-candidate>' +
      optionsHTML(draft.riskCandidates, "", "请选择风险").html + '</select></label>';
  }else{
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.riskQuery ? "没有匹配到风险：" + esc(draft.riskQuery) + "，换个关键词或改用「更新风险」。"
        : "请说明要删除的风险标题。") + '</div></div>';
  }
  html += tpWarn("删除不可恢复，风险的跟进记录会一并清理；只想结束跟进请改用更新状态为「已关闭」。");
  return html;
}

function manageCategoryBody(){
  var html = "";
  var choices = tpMissingOptions("reqId");
  if(!draft.reqId && choices.length){
    html += '<label class="ai-field"><span>所属项目</span><select data-ai-ms-req>' +
      optionsHTML(choices, "", "请选择项目").html + '</select></label>';
  }else{
    html += '<div class="ai-target"><div class="ai-target-meta">所属项目</div><div class="ai-target-title">' +
      esc(draft.projectName || "当前页面所属项目") + '</div></div>';
  }
  html += '<label class="ai-field"><span>分类操作</span><select data-ai-mcx-action>' +
    optionsHTML(CATEGORY_MANAGE_ACTION_OPTIONS, draft.categoryAction, "请选择分类操作").html + '</select></label>';
  if(!draft.categoryAction) return html;
  if(draft.categoryTargetId){
    html += '<div class="ai-target"><div class="ai-target-meta">目标分类</div>' +
      '<div class="ai-target-title">' + esc(draft.categoryTargetName || "分类") + '</div></div>';
  }else if(draft.categoryTargetOptions.length){
    html += '<label class="ai-field"><span>目标分类</span><select data-ai-mcx-target>' +
      optionsHTML(draft.categoryTargetOptions, "", "请选择分类").html + '</select></label>';
  }else{
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.categoryQuery ? "没有匹配到分类：" + esc(draft.categoryQuery) + "，换个名称再说一次。"
        : "请说明要操作的分类名称。") + '</div></div>';
    return html;
  }
  if(draft.categoryAction === "delete"){
    if(draft.categoryMoveTargetOptions.length){
      html += '<label class="ai-field"><span>内容迁移到 <em>选填</em></span><select data-ai-mcx-move>' +
        optionsHTML(draft.categoryMoveTargetOptions, draft.categoryMoveTargetId,
          "由系统选同项目其他分类").html + '</select></label>';
    }
    html += tpWarn("删除会把该分类下的工作项、需求、用例迁到目标分类；有子分类或被动态规则引用时会被拒绝。");
    return html;
  }
  html += '<label class="ai-field"><span>排序位置</span><select data-ai-mcx-position>' +
    optionsHTML(CATEGORY_ORDER_POSITION_OPTIONS, draft.categoryOrderPosition, "请选择排序位置").html + '</select></label>';
  if(draft.categoryOrderPosition === "before" || draft.categoryOrderPosition === "after"){
    if(draft.categoryOrderAnchorId){
      html += '<div class="ai-chips">' + chip("参照分类 " + (draft.categoryOrderAnchorName || draft.categoryOrderAnchorId)) + '</div>';
    }else if(draft.categoryOrderAnchorOptions.length){
      html += '<label class="ai-field"><span>同级参照分类</span><select data-ai-mcx-anchor>' +
        optionsHTML(draft.categoryOrderAnchorOptions, "", "请选择参照分类").html + '</select></label>';
    }else{
      html += tpWarn("没有可用的同级参照分类，请改为「移到最前 / 最后」或补充参照名称。");
    }
  }
  if(draft.categorySiblingCount){
    html += '<div class="ai-draft-note">该分类同级共 ' + draft.categorySiblingCount + ' 个，只调整同一级顺序。</div>';
  }
  return html;
}

function dependencyTypeText(v){
  if(v === "FS") return "FS · 完成后开始";
  if(v === "SS") return "SS · 同时开始";
  if(v === "FF") return "FF · 同时完成";
  if(v === "SF") return "SF · 完成后完成";
  return v || "";
}
function dependencyLagText(v){
  var d = Number(v);
  if(!isFinite(d) || d === 0) return "无滞后";
  return d > 0 ? "滞后 " + d + " 天" : "提前 " + (-d) + " 天";
}
function manageDependencyBody(){
  var html = relationTargetBody();
  if(!draft.dependsOnTaskId){
    if(!predecessorCandidates(draft).length){
      return html + '<div class="ai-target"><div class="ai-target-meta">没有找到匹配的前驱工作项，请补充前驱标题关键词。</div></div>';
    }
    html += '<label class="ai-field"><span>前驱工作项</span><select data-ai-depends-on>' +
      optionsHTML(predecessorCandidates(draft), "", "请选择前驱工作项").html + '</select></label>';
  }else{
    html += '<div class="ai-target"><div class="ai-target-meta">前驱工作项</div><div class="ai-target-title">' +
      esc(draft.dependsOnTaskTitle || draft.dependsOnTaskId) + '</div></div>';
  }
  var acts = optionsHTML(DEPENDENCY_MANAGE_ACTION_OPTIONS, draft.dependencyAction, "请选择依赖操作");
  if(!acts.found) draft.dependencyAction = "";
  html += '<label class="ai-field"><span>依赖操作</span><select data-ai-mdep-action>' + acts.html + '</select></label>';
  if(!draft.dependencyAction) return html;
  if(draft.dependencyAction === "delete"){
    return html + tpWarn("删除后甘特图上的这条连线与约束会消失，不影响两条工作项本身。");
  }
  if(!draft.dependencyId){
    return html + tpWarn("这两条工作项之间还没有依赖；如需新增请改用「新增依赖」。");
  }
  var typeValue = draft.dependencyCurrentType || draft.dependencyType || "FS";
  var lagValue = draft.dependencyCurrentLagDays != null ? draft.dependencyCurrentLagDays : draft.lagDays;
  html += '<div class="ai-field-row"><label class="ai-field"><span>依赖类型</span><select data-ai-dependency-type>' +
      optionsHTML(DEP_TYPES, typeValue, null).html + '</select></label>' +
      '<label class="ai-field"><span>间隔天数</span><input type="number" step="1" data-ai-lag-days value="' +
        esc(lagValue == null ? 0 : lagValue) + '" /></label></div>' +
    (draft.dependencyCurrentType ? '<div class="ai-draft-note">当前依赖：' + esc(dependencyTypeText(draft.dependencyCurrentType)) +
      '，' + esc(dependencyLagText(draft.dependencyCurrentLagDays)) + '</div>' : "");
  return html;
}

/* ---- 批次8：项目 / 项目集 / 看板列 / 流转矩阵 ---- */
/* 项目集下拉：create 默认未分组；pick 先选；keep 仅更新卡里用，未动时不提交 */
function projectSetOptionsHTML(selected, mode){
  var html = "";
  var ungroupChosen = selected === "" && (draft.projectSetTouched || (mode === "create" && !draft.projectSetName)
    || draft.projectSetName === "未分组");
  if(mode === "pick" && !draft.projectSetTouched && !selected){
    html += '<option value="" disabled selected>请选择项目集</option>';
  }
  if(mode === "keep"){
    html += '<option value="__keep__"' + (!ungroupChosen && !selected ? " selected" : "") + '>不修改项目集</option>';
  }
  html += '<option value="__none__"' + (ungroupChosen || (mode === "create" && !selected) ? " selected" : "") +
    '>未分组</option>';
  (draft.projectSetOptions || []).forEach(function(o){
    html += '<option value="' + esc(o.value) + '"' + (selected === o.value ? " selected" : "") + '>' +
      esc(o.label) + '</option>';
  });
  return html;
}

function projectTargetHTML(){
  if(draft.projectId){
    return '<div class="ai-target"><div class="ai-target-meta">目标项目' +
      (draft.projectArchived ? " · 已归档" : "") + '</div>' +
      '<div class="ai-target-title">' + esc(draft.projectTitle || "项目") + '</div></div>';
  }
  if(draft.projectCandidates.length){
    return '<label class="ai-field"><span>目标项目</span><select data-ai-pj-project>' +
      optionsHTML(draft.projectCandidates, "", "请选择项目").html + '</select></label>';
  }
  return '<div class="ai-target"><div class="ai-target-meta">' +
    (draft.projectQuery ? "没有匹配到项目：" + esc(draft.projectQuery) + "，换个名称再说一次。"
      : "请说明要操作的项目名称。") + '</div></div>';
}

function manageProjectBody(){
  var html = '<label class="ai-field"><span>项目操作</span><select data-ai-pj-action>' +
    optionsHTML(PROJECT_MANAGE_ACTION_OPTIONS, draft.projectAction, "请选择项目操作").html + '</select></label>';
  var action = draft.projectAction || "";
  if(!action) return html;
  if(action === "create"){
    html += '<label class="ai-field"><span>项目名称 <em class="req">必填</em></span>' +
      '<input maxlength="40" data-ai-pj-name value="' + esc(draft.projectNameValue) + '" placeholder="如 沙漏 2.0" /></label>' +
      '<label class="ai-field"><span>项目描述 <em>选填</em></span>' +
      '<textarea maxlength="1000" data-ai-pj-desc placeholder="一句话说明这个项目">' + esc(draft.projectDescription) + '</textarea></label>' +
      '<label class="ai-field"><span>项目目标 <em>选填</em></span>' +
      '<input maxlength="400" data-ai-pj-objective value="' + esc(draft.projectObjective) + '" placeholder="可衡量的结果" /></label>' +
      '<div class="ai-field-row">' +
        '<label class="ai-field"><span>负责人 <em>选填</em></span><select data-ai-pj-owner>' +
          optionsHTML(draft.ownerOptions, draft.projectOwnerUserId || draft.ownerUserId, "暂不指定").html + '</select></label>' +
        '<label class="ai-field"><span>状态</span><select data-ai-pj-status>' +
          optionsHTML(PROJECT_STATUS_OPTIONS, draft.projectStatus || "active", null).html + '</select></label>' +
      '</div>' +
      '<label class="ai-field"><span>所属项目集 <em>选填</em></span><select data-ai-pj-set>' +
        projectSetOptionsHTML(draft.projectSetId, "create") + '</select></label>' +
      '<div class="ai-field-row">' +
        '<label class="ai-field"><span>计划开始 <em>选填</em></span><input type="date" data-ai-pj-start value="' +
          esc(draft.projectPlannedStart) + '" /></label>' +
        '<label class="ai-field"><span>计划结束 <em>选填</em></span><input type="date" data-ai-pj-end value="' +
          esc(draft.projectPlannedEnd) + '" /></label>' +
      '</div>' +
      '<label class="ai-field"><span>初始模板</span><select data-ai-pj-template>' +
        optionsHTML(PROJECT_TEMPLATE_OPTIONS, draft.projectTemplate || "standard", null).html + '</select></label>';
    return html;
  }
  html += projectTargetHTML();
  if(!draft.projectId) return html;
  if(action === "delete"){
    html += tpWarn("删除项目会解绑其下工作项，并不可恢复地删除需求文档、版本、需求池与用例；仅空间主可执行。") +
      '<label class="ai-field"><span>输入项目全名确认 <em class="req">必填</em></span>' +
      '<input maxlength="40" data-ai-pj-confirm value="' + esc(draft.projectDeleteConfirm) +
      '" placeholder="' + esc(draft.projectTitle || "") + '" /></label>';
    return html;
  }
  if(action === "archive" || action === "restore"){
    return html + tpWarn(action === "archive"
      ? "归档只从默认视图隐藏，不删除任何数据。" : "取消归档后项目回到默认视图。");
  }
  if(action === "move_set"){
    return html + '<label class="ai-field"><span>目标项目集 <em class="req">必填</em></span><select data-ai-pj-set>' +
      projectSetOptionsHTML(draft.projectSetId, "pick") + '</select></label>' +
      tpWarn("选择「未分组」表示移出当前项目集；项目内数据与权限不变。");
  }
  if(action === "first_release"){
    return html + '<label class="ai-field"><span>首版上线日期 <em class="req">必填</em></span>' +
      '<input type="date" data-ai-pj-first-release value="' +
      esc(draft.projectFirstReleaseDate || publicationToday()) + '" /></label>' +
      tpWarn("该日期是阶段归组的统计口径锚点；重复标记等于调整口径，不会重算历史数据。");
  }
  if(action === "reorder"){
    html += '<label class="ai-field"><span>排序位置</span><select data-ai-pj-position>' +
      optionsHTML(ORDER_POSITION_OPTIONS, draft.projectOrderPosition, "请选择排序位置").html + '</select></label>';
    if(draft.projectOrderPosition === "before" || draft.projectOrderPosition === "after"){
      if(draft.projectOrderAnchorId){
        html += '<div class="ai-chips">' + chip("参照项目 " + (draft.projectOrderAnchorName || "")) + '</div>';
      } else if(draft.projectOrderAnchorCandidates.length){
        html += '<label class="ai-field"><span>参照项目</span><select data-ai-pj-anchor>' +
          optionsHTML(draft.projectOrderAnchorCandidates, "", "请选择参照项目").html + '</select></label>';
      } else {
        html += tpWarn("没有可用的参照项目，请改为「移到最前 / 最后」。");
      }
    }
    return html;
  }
  html += '<div class="ai-field-row">' +
      '<label class="ai-field"><span>新名称 <em>留空不改</em></span><input maxlength="40" data-ai-pj-name value="' +
        esc(draft.projectNameValue) + '" /></label>' +
      '<label class="ai-field"><span>状态 <em>留空不改</em></span><select data-ai-pj-status>' +
        optionsHTML(PROJECT_STATUS_OPTIONS, draft.projectStatus, "不修改").html + '</select></label>' +
    '</div>' +
    '<label class="ai-field"><span>项目描述 <em>留空不改</em></span><textarea maxlength="1000" data-ai-pj-desc>' +
      esc(draft.projectDescription) + '</textarea></label>' +
    '<label class="ai-field"><span>项目目标 <em>留空不改</em></span><input maxlength="400" data-ai-pj-objective value="' +
      esc(draft.projectObjective) + '" /></label>' +
    '<label class="ai-field"><span>负责人 <em>留空不改</em></span><select data-ai-pj-owner>' +
      optionsHTML(draft.ownerOptions, draft.projectOwnerUserId || draft.ownerUserId, "不修改").html + '</select></label>' +
    '<div class="ai-field-row">' +
      '<label class="ai-field"><span>计划开始 <em>留空不改</em></span><input type="date" data-ai-pj-start value="' +
        esc(draft.projectPlannedStart) + '" /></label>' +
      '<label class="ai-field"><span>计划结束 <em>留空不改</em></span><input type="date" data-ai-pj-end value="' +
        esc(draft.projectPlannedEnd) + '" /></label>' +
    '</div>' +
    '<div class="ai-draft-note">项目集请用「调整项目集」操作。</div>';
  return html;
}

function manageProjectSetBody(){
  var html = '<label class="ai-field"><span>项目集操作</span><select data-ai-pset-action>' +
    optionsHTML(PROJECT_SET_ACTION_OPTIONS, draft.setAction, "请选择项目集操作").html + '</select></label>';
  var action = draft.setAction || "";
  if(!action) return html;
  if(action === "create"){
    html += '<label class="ai-field"><span>项目集名称 <em class="req">必填</em></span>' +
      '<input maxlength="60" data-ai-pset-name value="' + esc(draft.setNameValue) + '" placeholder="如 2026 产品线" /></label>' +
      '<label class="ai-field"><span>说明 <em>选填</em></span>' +
      '<textarea maxlength="1000" data-ai-pset-desc>' + esc(draft.setDescription) + '</textarea></label>' +
      '<div class="ai-field-row">' +
        '<label class="ai-field"><span>负责人 <em>选填</em></span><select data-ai-pset-owner>' +
          optionsHTML(draft.ownerOptions, draft.setOwnerUserId || draft.ownerUserId, "暂不指定").html + '</select></label>' +
        '<label class="ai-field"><span>状态</span><select data-ai-pset-status>' +
          optionsHTML(PROJECT_STATUS_OPTIONS, draft.setStatus || "active", null).html + '</select></label>' +
      '</div>' +
      '<label class="ai-field"><span>标识色 <em>选填</em></span><input maxlength="7" data-ai-pset-color value="' +
        esc(draft.setColor) + '" placeholder="#3b82f6" /></label>' +
      '<div class="ai-field-row">' +
        '<label class="ai-field"><span>计划开始 <em>选填</em></span><input type="date" data-ai-pset-start value="' +
          esc(draft.setPlannedStart) + '" /></label>' +
        '<label class="ai-field"><span>计划结束 <em>选填</em></span><input type="date" data-ai-pset-end value="' +
          esc(draft.setPlannedEnd) + '" /></label>' +
      '</div>' +
      tpWarn("项目集只做归组与集级授权，不会改变项目本身的数据。");
    return html;
  }
  if(draft.setId){
    html += '<div class="ai-target"><div class="ai-target-meta">目标项目集</div>' +
      '<div class="ai-target-title">' + esc(draft.setName || "项目集") + '</div></div>';
  } else if(draft.setCandidates.length){
    html += '<label class="ai-field"><span>目标项目集</span><select data-ai-pset-target>' +
      optionsHTML(draft.setCandidates, "", "请选择项目集").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.setQuery ? "没有匹配到项目集：" + esc(draft.setQuery) + "，换个名称再说一次。"
        : "请说明要操作的项目集名称。") + '</div></div>';
    return html;
  }
  if(action === "delete"){
    return html + tpWarn("删除只解散归组：项目回到「未分组」，项目、工作项、需求与权限一律不动。");
  }
  if(action === "reorder"){
    html += '<label class="ai-field"><span>排序位置</span><select data-ai-pset-position>' +
      optionsHTML(ORDER_POSITION_OPTIONS, draft.setOrderPosition, "请选择排序位置").html + '</select></label>';
    if(draft.setOrderPosition === "before" || draft.setOrderPosition === "after"){
      if(draft.setOrderAnchorId){
        html += '<div class="ai-chips">' + chip("参照项目集 " + (draft.setOrderAnchorName || "")) + '</div>';
      } else if(draft.setOrderAnchorCandidates.length){
        html += '<label class="ai-field"><span>参照项目集</span><select data-ai-pset-anchor>' +
          optionsHTML(draft.setOrderAnchorCandidates, "", "请选择参照项目集").html + '</select></label>';
      } else {
        html += tpWarn("没有可用的参照项目集，请改为「移到最前 / 最后」。");
      }
    }
    return html;
  }
  html += '<div class="ai-field-row">' +
      '<label class="ai-field"><span>新名称 <em>留空不改</em></span><input maxlength="60" data-ai-pset-name value="' +
        esc(draft.setNameValue) + '" /></label>' +
      '<label class="ai-field"><span>状态 <em>留空不改</em></span><select data-ai-pset-status>' +
        optionsHTML(PROJECT_STATUS_OPTIONS, draft.setStatus, "不修改").html + '</select></label>' +
    '</div>' +
    '<label class="ai-field"><span>说明 <em>留空不改</em></span><textarea maxlength="1000" data-ai-pset-desc>' +
      esc(draft.setDescription) + '</textarea></label>' +
    '<label class="ai-field"><span>负责人 <em>留空不改</em></span><select data-ai-pset-owner>' +
      optionsHTML(draft.ownerOptions, draft.setOwnerUserId || draft.ownerUserId, "不修改").html + '</select></label>' +
    '<label class="ai-field"><span>标识色 <em>留空不改</em></span><input maxlength="7" data-ai-pset-color value="' +
      esc(draft.setColor) + '" placeholder="#3b82f6" /></label>' +
    '<div class="ai-field-row">' +
      '<label class="ai-field"><span>计划开始 <em>留空不改</em></span><input type="date" data-ai-pset-start value="' +
        esc(draft.setPlannedStart) + '" /></label>' +
      '<label class="ai-field"><span>计划结束 <em>留空不改</em></span><input type="date" data-ai-pset-end value="' +
        esc(draft.setPlannedEnd) + '" /></label>' +
    '</div>';
  return html;
}

function manageColumnBody(){
  var html = '<label class="ai-field"><span>看板列操作</span><select data-ai-col-action>' +
    optionsHTML(COLUMN_ACTION_OPTIONS, draft.columnAction, "请选择看板列操作").html + '</select></label>';
  var action = draft.columnAction || "";
  if(!action) return html;
  if(action === "create"){
    return html + '<label class="ai-field"><span>列名 <em class="req">必填</em></span>' +
      '<input maxlength="12" data-ai-col-name value="' + esc(draft.columnNameValue) +
      '" placeholder="如 待验证" /></label>' +
      '<div class="ai-field-row">' +
        '<label class="ai-field"><span>颜色 <em>选填</em></span><input maxlength="7" data-ai-col-color value="' +
          esc(draft.columnColor) + '" placeholder="#3b82f6" /></label>' +
        '<label class="ai-field"><span>计时规则</span><select data-ai-col-rule>' +
          optionsHTML(COLUMN_RULE_OPTIONS, draft.columnRule || "normal", null).html + '</select></label>' +
      '</div>' +
      tpWarn("看板列是空间级共享配置，所有项目都会使用。");
  }
  if(draft.columnId){
    html += '<div class="ai-target"><div class="ai-target-meta">目标看板列</div>' +
      '<div class="ai-target-title">' + esc(draft.columnCurrentName || "看板列") + '</div></div>';
  } else if(draft.columnCandidates.length){
    html += '<label class="ai-field"><span>目标看板列</span><select data-ai-col-column>' +
      optionsHTML(draft.columnCandidates, "", "请选择看板列").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.columnQuery ? "没有匹配到看板列：" + esc(draft.columnQuery) + "，换个名称再说一次。"
        : "请说明要操作的看板列名称。") + '</div></div>';
    return html;
  }
  if(action === "delete"){
    return html + tpWarn("删除后该列下的工作项会移到最靠前的其他列；内置列与「已完成」不可删除；仅空间主可执行。");
  }
  if(action === "order"){
    html += '<label class="ai-field"><span>排序位置</span><select data-ai-col-position>' +
      optionsHTML(ORDER_POSITION_OPTIONS, draft.columnOrderPosition, "请选择排序位置").html + '</select></label>';
    if(draft.columnOrderPosition === "before" || draft.columnOrderPosition === "after"){
      if(draft.columnOrderAnchorId){
        html += '<div class="ai-chips">' + chip("参照看板列 " + (draft.columnOrderAnchorName || "")) + '</div>';
      } else if(draft.columnOrderAnchorCandidates.length){
        html += '<label class="ai-field"><span>参照看板列</span><select data-ai-col-anchor>' +
          optionsHTML(draft.columnOrderAnchorCandidates, "", "请选择参照列").html + '</select></label>';
      } else {
        html += tpWarn("没有可用的参照列，请改为「移到最前 / 最后」。");
      }
    }
    return html;
  }
  html += '<div class="ai-field-row">' +
      '<label class="ai-field"><span>新列名 <em>留空不改</em></span><input maxlength="12" data-ai-col-name value="' +
        esc(draft.columnNameValue) + '" /></label>' +
      '<label class="ai-field"><span>颜色 <em>留空不改</em></span><input maxlength="7" data-ai-col-color value="' +
        esc(draft.columnColor) + '" placeholder="#3b82f6" /></label>' +
    '</div>' +
    '<label class="ai-field"><span>计时规则 <em>留空不改</em></span><select data-ai-col-rule>' +
      optionsHTML(COLUMN_RULE_OPTIONS, draft.columnRule, "不修改").html + '</select></label>' +
    tpWarn("看板列是空间级共享配置，修改后所有项目同步生效。");
  return html;
}

function manageTransitionBody(){
  var html = '<label class="ai-field"><span>流转操作</span><select data-ai-tr-action>' +
    optionsHTML(TRANSITION_ACTION_OPTIONS, draft.transitionAction, "请选择流转操作").html + '</select></label>';
  var action = draft.transitionAction || "";
  if(!action) return html;
  if(action === "reset"){
    return html + tpWarn("清除全部显式流转配置，回到默认规则；已有工作项不会移动。");
  }
  html += '<div class="ai-field-row">' +
      '<label class="ai-field"><span>来源列 <em class="req">必填</em></span><select data-ai-tr-from>' +
        optionsHTML(draft.transitionFromOptions, draft.transitionFromId, "请选择来源列").html + '</select></label>' +
      '<label class="ai-field"><span>目标列 <em class="req">必填</em></span><select data-ai-tr-to>' +
        optionsHTML(draft.transitionToOptions, draft.transitionToId, "请选择目标列").html + '</select></label>' +
    '</div>';
  if(draft.transitionFromId && draft.transitionToId){
    html += '<div class="ai-target"><div class="ai-flow">' +
      '<span class="ai-flow-from">' + esc(draft.transitionFromName || "来源列") + '</span>' +
      icon("right", 12) +
      '<span class="ai-flow-to">' + esc(draft.transitionToName || "目标列") + '</span></div></div>';
  }
  html += '<label class="ai-field"><span>流转规则 <em class="req">必填</em></span><select data-ai-tr-rule>' +
    optionsHTML(TRANSITION_RULE_OPTIONS, draft.transitionRule, "请选择规则").html + '</select></label>';
  if(draft.transitionFromId && draft.transitionFromId === draft.transitionToId){
    html += tpWarn("同列内是排序，不需要配置流转规则，请换一个目标列。");
  }
  return html;
}

function manageMemberBody(){
  var html = '<label class="ai-field"><span>成员操作</span><select data-ai-mem-action>' +
    optionsHTML(MEMBER_ACTION_OPTIONS, draft.memberAction, "请选择成员操作").html + '</select></label>';
  var action = draft.memberAction || "";
  if(!action) return html;
  var batch = (draft.memberUserIds || []).length > 0;
  if(batch){
    html += '<div class="ai-target"><div class="ai-target-meta">批量成员 · ' +
      (draft.memberUserIds || []).length + ' 位</div><div class="ai-chips">';
    (draft.memberNames || []).forEach(function(n){ html += chip(n); });
    html += '</div></div>';
    if((draft.memberUnresolvedQueries || []).length){
      html += tpWarn("没有唯一匹配到：" + esc(draft.memberUnresolvedQueries.join("、"))
        + "，请补一句完整姓名再说一次。");
    }
    if(action !== "role" && action !== "department"){
      html += tpWarn("批量操作只支持调整空间角色与部门；其他操作请一位一位来。");
      return html;
    }
  } else if(draft.memberUserId){
    html += '<div class="ai-target"><div class="ai-target-meta">目标成员</div>' +
      '<div class="ai-target-title">' + esc(draft.memberName || "成员") +
      (draft.memberUsername ? ' · ' + esc(draft.memberUsername) : '') +
      '</div></div>';
  } else if((draft.memberCandidates || []).length){
    html += '<label class="ai-field"><span>目标成员</span><select data-ai-mem-user>' +
      optionsHTML(draft.memberCandidates, "", "请选择成员").html + '</select></label>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">' +
      (draft.memberQuery ? "没有匹配到成员：" + esc(draft.memberQuery) + "，换个姓名或登录名再说一次。"
        : "请说明要操作的成员姓名或登录名。") + '</div></div>';
    return html;
  }
  if(action === "role"){
    html += '<label class="ai-field"><span>空间角色 <em class="req">必填</em></span><select data-ai-mem-role>' +
      optionsHTML(MEMBER_ROLE_OPTIONS, draft.memberRole, "请选择空间角色").html + '</select></label>' +
      tpWarn("仅空间主可授予空间主或管理员；最后一位空间主不能降级。");
    return html;
  }
  if(action === "remove"){
    html += '<label class="ai-field"><span>输入成员姓名确认 <em class="req">必填</em></span>' +
      '<input maxlength="40" data-ai-mem-confirm placeholder="' + esc(draft.memberName || "成员姓名") + '" /></label>' +
      tpWarn(draft.memberSelf
        ? "退出后你在本空间的项目权限、关注与提醒会被清除；唯一空间主不能退出。"
        : "移出后该成员在本空间的项目权限、关注与提醒会被清除；重新加入需再次邀请。");
    return html;
  }
  var label = action === "department" ? "部门" : (action === "company" ? "公司" : "岗位");
  var max = action === "company" ? 64 : 32;
  var current = action === "department" ? draft.memberDepartment
    : (action === "company" ? draft.memberCompany : draft.memberJobTitle);
  html += '<label class="ai-field"><span>' + label + ' <em>留空表示清除</em></span>' +
    '<input maxlength="' + max + '" data-ai-mem-value value="' + esc(current || "") +
    '" placeholder="新的' + label + '" /></label>';
  return html;
}

/* manage_invite：生成 / 撤销邀请链接；邀请码不在对话中回显 */
function manageInviteBody(){
  var html = '<label class="ai-field"><span>邀请操作</span><select data-ai-invite-action>' +
    optionsHTML(INVITE_ACTION_OPTIONS, draft.inviteAction, "请选择邀请操作").html + '</select></label>';
  var action = draft.inviteAction || "";
  if(!action) return html;
  if(action === "revoke"){
    if(draft.inviteTargetId){
      html += '<div class="ai-target"><div class="ai-target-meta">要撤销的邀请</div>' +
        '<div class="ai-target-title">' + esc(draft.inviteTargetName || "邀请链接") + '</div></div>';
    } else if((draft.inviteCandidates || []).length){
      html += '<label class="ai-field"><span>要撤销的邀请</span><select data-ai-invite-target>' +
        optionsHTML(draft.inviteCandidates, "", "请选择邀请").html + '</select></label>';
    } else {
      html += '<div class="ai-target"><div class="ai-target-meta">' +
        (draft.inviteQuery ? "没有匹配到邀请：" + esc(draft.inviteQuery) + "，换个受邀邮箱或邀请码再说一次。"
          : "当前没有可撤销的邀请链接。") + '</div></div>';
      return html;
    }
    html += tpWarn("撤销后该链接立即失效；已凭链接加入的成员不受影响。邀请码不会显示在对话里。");
    return html;
  }
  html += '<label class="ai-field"><span>受邀邮箱 <em>留空生成通用链接</em></span>' +
    '<input maxlength="254" data-ai-invite-email value="' + esc(draft.inviteEmail || "") +
    '" placeholder="可选：定向邀请到某个邮箱" /></label>';
  var ids = draft.inviteGrantProjectIds || [];
  var names = draft.inviteGrantProjectNames || [];
  var accs = draft.inviteGrantAccesses || [];
  if(ids.length){
    html += '<div class="ai-target"><div class="ai-target-meta">预分配 ' + ids.length + ' 个项目</div>' +
      '<div class="ai-chips">';
    ids.forEach(function(id, i){ html += chip(names[i] || id); });
    html += '</div></div>';
    ids.forEach(function(id, i){
      html += '<label class="ai-field"><span>' + esc(names[i] || id) + '</span>' +
        '<select data-ai-invite-access data-idx="' + i + '">' +
        optionsHTML(INVITE_ACCESS_OPTIONS, accs[i] || "write", "").html + '</select></label>';
    });
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">不预分配项目：加入后默认不参与任何项目，可在成员管理中再授权。</div></div>';
  }
  if((draft.inviteUnresolvedGrants || []).length){
    html += tpWarn("没有唯一匹配到项目：" + esc(draft.inviteUnresolvedGrants.join("、"))
      + "，请补充完整项目名，或去掉预分配。");
  }
  html += tpWarn("邀请链接 7 天内有效；邀请码只在空间设置的邀请列表显示，助手不回显。");
  return html;
}

/* manage_space：修改共享空间名称或删除空间 */
function manageSpaceBody(){
  var html = '<label class="ai-field"><span>空间操作</span><select data-ai-space-action>' +
    optionsHTML(SPACE_ACTION_OPTIONS, draft.spaceAction, "请选择空间操作").html + '</select></label>';
  var action = draft.spaceAction || "";
  if(!action) return html;
  html += '<div class="ai-target"><div class="ai-target-meta">当前共享空间</div>' +
    '<div class="ai-target-title">' + esc(draft.spaceCurrentName || "共享空间") + '</div></div>';
  if(draft.spacePersonal){
    html += tpWarn("当前是个人空间，不支持改名或删除。");
    return html;
  }
  if(action === "rename"){
    html += '<label class="ai-field"><span>新的空间名称 <em class="req">必填</em></span>' +
      '<input maxlength="20" data-ai-space-name value="' + esc(draft.spaceName || "") +
      '" placeholder="最多 20 字" /></label>';
    return html;
  }
  html += '<label class="ai-field"><span>输入空间名称确认 <em class="req">必填</em></span>' +
    '<input maxlength="40" data-ai-space-confirm value="' + esc(draft.spaceDeleteConfirm || "") +
    '" placeholder="' + esc(draft.spaceCurrentName || "当前空间名称") + '" /></label>' +
    tpWarn("删除后空间内项目、需求、工作项、测试与文档等将全部不可访问且不能恢复；仅空间主可删除。");
  return html;
}

/* manage_policy：空间权限策略与成员标签字典；仅空间主 / 管理员可执行 */
function managePolicyBody(){
  var html = '<label class="ai-field"><span>权限策略</span><select data-ai-policy-action>' +
    optionsHTML(POLICY_ACTION_OPTIONS, draft.policyAction, "请选择权限策略").html + '</select></label>';
  var action = draft.policyAction || "";
  if(!action) return html;
  if(action === "access_policy"){
    var tier = draft.policyTier || "write";
    draft.policyTier = tier;
    html += '<label class="ai-field"><span>档位</span><select data-ai-policy-tier>' +
      optionsHTML(draft.policyTierOptions || [], tier, "请选择档位").html + '</select></label>';
    var caps = tier === "test" ? (draft.policyTestCaps || []) : (draft.policyWriteCaps || []);
    html += '<div class="ai-field"><span>能力 <em>勾选后保存为该档位的最终能力</em></span>' +
      '<div class="ai-checks" data-ai-policy-caps-tier="' + esc(tier) + '">';
    (draft.policyCapOptions || []).forEach(function(o){
      var locked = o.value === "edit_workitem" && tier === "write";
      var checked = caps.indexOf(o.value) >= 0;
      html += '<label class="ai-check"><input type="checkbox" data-ai-policy-cap data-tier="' + esc(tier) +
        '" value="' + esc(o.value) + '"' + (checked || locked ? " checked" : "") + (locked ? " disabled" : "") +
        ' /><span>' + esc(o.label) + '</span></label>';
    });
    html += '</div></div>';
    if((draft.policyUnresolvedCaps || []).length){
      html += tpWarn("没有识别到能力：" + esc(draft.policyUnresolvedCaps.join("、")) + "，请重新描述或直接勾选。");
    }
    html += tpWarn("「可参与」必须保留「编辑工作项」；保存后对之后的权限判定生效，已打开页面重新进入时刷新。");
    return html;
  }
  if(action === "member_labels"){
    html += '<label class="ai-field"><span>标签类别</span><select data-ai-policy-label-kind>' +
      optionsHTML(draft.policyLabelKindOptions || POLICY_LABEL_KIND_OPTIONS, draft.policyLabelKind,
        "请选择类别").html + '</select></label>';
    if(!draft.policyLabelKind) return html;
    html += '<label class="ai-field"><span>动作</span><select data-ai-policy-label-action>' +
      optionsHTML(POLICY_LABEL_ACTION_OPTIONS, draft.policyLabelAction || "add", "请选择动作").html +
      '</select></label>';
    var current = draft.policyLabelCurrentValues || [];
    html += '<div class="ai-target"><div class="ai-target-meta">当前自定义字典</div><div class="ai-chips">' +
      (current.length ? current.map(function(v){ return chip(v); }).join("")
        : '<span class="ai-target-meta">（空）</span>') + '</div></div>';
    html += '<label class="ai-field"><span>标签值 <em>多个用顿号或逗号分隔</em></span>' +
      '<input maxlength="500" data-ai-policy-label-values value="' +
      esc((draft.policyLabelValues || []).join("、")) + '" placeholder="如：架构师、技术总监" /></label>';
    html += tpWarn("内置候选与成员资料里已有的标签仍会出现在候选列表；这里维护的是空间自定义字典。");
    return html;
  }
  var selected = draft.policyScopes || [];
  html += '<div class="ai-field"><span>可操作身份 <em>至少保留一项</em></span><div class="ai-checks">';
  (draft.policyScopeOptions || []).forEach(function(o){
    html += '<label class="ai-check"><input type="checkbox" data-ai-policy-scope value="' + esc(o.value) + '"' +
      (selected.indexOf(o.value) >= 0 ? " checked" : "") + ' /><span>' + esc(o.label) + '</span></label>';
  });
  html += '</div></div>';
  if((draft.policyUnresolvedScopes || []).length){
    html += tpWarn("没有识别到身份：" + esc(draft.policyUnresolvedScopes.join("、")) + "，请直接勾选。");
  }
  return html;
}

/* 批次8：个人资料 / 通知偏好 / 计时设置 / 自动化 / 催办 / 空间推送 / 甘特分享 */
function manageProfileBody(){
  var html = '<div class="ai-target"><div class="ai-target-meta">当前资料</div>' +
    '<div class="ai-target-title">' + esc(draft.profileCurrentDisplayName || "未设置显示名") + '</div>' +
    '<div class="ai-target-meta">' + esc(draft.profileCurrentEmail || "未绑定邮箱") + '</div></div>';
  html += '<label class="ai-field"><span>显示名 <em class="req">必填</em></span>' +
    '<input maxlength="32" data-ai-profile-name value="' + esc(draft.profileDisplayName || "") +
    '" placeholder="最多 32 字" /></label>';
  html += '<label class="ai-field"><span>邮箱 <em>留空表示清除</em></span>' +
    '<input maxlength="254" data-ai-profile-email value="' + esc(draft.profileEmail == null ? "" : draft.profileEmail) +
    '" placeholder="' + esc(draft.profileCurrentEmail || "例如 name@example.com") + '" /></label>';
  html += tpWarn("只改你自己的显示名与邮箱；头像、密码与访问令牌仍需到个人设置里手工修改。");
  return html;
}

function manageNotificationPrefsBody(){
  var html = '<label class="ai-field"><span>通知事件</span><select data-ai-np-event>' +
    optionsHTML(draft.notifyPrefEventOptions || [], draft.notifyPrefEventType, "请选择通知事件").html +
    '</select></label>';
  if(!draft.notifyPrefEventType) return html;
  var forced = draft.notifyPrefEventType === "scheduled_reminder";
  html += '<div class="ai-field"><span>接收渠道</span><div class="ai-checks">' +
    '<label class="ai-check"><input type="checkbox" data-ai-np-inapp' +
      (forced || draft.notifyPrefInApp ? " checked" : "") + (forced ? " disabled" : "") +
      ' /><span>站内' + (forced ? "（必收）" : "") + '</span></label>' +
    '<label class="ai-check"><input type="checkbox" data-ai-np-email' +
      (draft.notifyPrefEmail ? " checked" : "") + ' /><span>邮件</span></label>';
  if(draft.notifyPrefWecom != null){
    html += '<label class="ai-check"><input type="checkbox" data-ai-np-wecom' +
      (draft.notifyPrefWecom ? " checked" : "") + ' /><span>企业微信</span></label>';
  }
  html += '</div></div>';
  if(draft.notifyPrefWecom == null) html += '<div class="foot-note">该事件暂不支持企业微信推送。</div>';
  html += tpWarn("只影响你自己的提醒偏好；定时提醒的站内消息由调度直投，不能关闭。");
  return html;
}

function manageWorkHoursBody(){
  var current = two(draft.workCurrentStartHour) + ":00 – " + two(draft.workCurrentEndHour) + ":00";
  var html = '<div class="ai-target"><div class="ai-target-meta">当前设置</div>' +
    '<div class="ai-target-title">' + esc(current) + '，每天最多 ' + esc(draft.workCurrentMaxHours) +
    ' 小时</div></div>';
  html += '<div class="ai-field-row">' +
    '<label class="ai-field"><span>上班时间</span><select data-ai-work-start>' +
      optionsHTML(WORK_START_OPTIONS, draft.workStartHour, "").html + '</select></label>' +
    '<label class="ai-field"><span>下班时间</span><select data-ai-work-end>' +
      optionsHTML(WORK_END_OPTIONS, draft.workEndHour, "").html + '</select></label></div>';
  html += '<label class="ai-field"><span>每天最多计入</span><select data-ai-work-max>' +
    optionsHTML(WORK_MAX_OPTIONS, draft.workMaxHours, "").html + '</select></label>';
  html += tpWarn("只影响之后的计时折算，不改已记录的工时；下班时间必须晚于上班时间。");
  return html;
}

function manageAutomationBody(){
  var html = '<label class="ai-field"><span>自动化操作</span><select data-ai-auto-action>' +
    optionsHTML(AUTOMATION_ACTION_OPTIONS, draft.automationAction, "请选择自动化操作").html + '</select></label>';
  var action = draft.automationAction || "";
  if(!action) return html;
  if(action === "rules"){
    var options = draft.automationRuleOptions || [];
    if(!options.length){
      html += tpWarn("当前空间没有可调整的自动化规则，或你没有管理权限（仅空间主 / 管理员可改）。");
      return html;
    }
    html += '<div class="ai-field"><span>规则开关</span><div class="ai-checks">';
    options.forEach(function(o){
      var on = !draft.automationRules || draft.automationRules[o.value] !== false;
      html += '<label class="ai-check"><input type="checkbox" data-ai-auto-rule value="' + esc(o.value) + '"' +
        (on ? " checked" : "") + ' /><span>' + esc(o.label) + '</span></label>';
    });
    html += '</div></div>';
    html += '<label class="ai-field"><span>逾期提醒天数 <em>1–30 天</em></span>' +
      '<input type="number" min="1" max="30" step="1" data-ai-auto-days value="' +
      esc(draft.automationOverdueDays == null ? "" : draft.automationOverdueDays) + '" placeholder="1–30 天" /></label>';
    html += tpWarn("只保存与当前不同的规则；下一轮定时任务按新规则执行。逾期天数只在「逾期提醒」规则开启时生效。");
    return html;
  }
  html += '<label class="ai-field"><span>报告类型</span><select data-ai-report-type>' +
    optionsHTML(draft.reportTypeOptions || REPORT_TYPE_OPTIONS, draft.reportType, "请选择报告类型").html +
    '</select></label>';
  if(!draft.reportType) return html;
  if(action === "report_send"){
    if(draft.reportType === "version"){
      if(draft.reportVersionId){
        html += '<div class="ai-target"><div class="ai-target-meta">要发送的版本</div>' +
          '<div class="ai-target-title">' + esc(draft.reportVersionTitle || "") + '</div></div>';
      } else if((draft.reportVersionCandidates || []).length){
        html += '<label class="ai-field"><span>要发送的版本</span><select data-ai-report-version>' +
          optionsHTML(draft.reportVersionCandidates, "", "请选择版本").html + '</select></label>';
      } else {
        html += tpWarn("没有匹配到可发送的版本，请换个版本名或项目名，或改用周报。");
      }
    }
    html += tpWarn("立即按当前订阅配置发送给你自己；发送渠道与邮件配置沿用个人设置。");
    return html;
  }
  html += '<label class="ai-check"><input type="checkbox" data-ai-report-enabled' +
    (draft.reportEnabled ? " checked" : "") + ' /><span>开启该报告订阅</span></label>';
  html += '<label class="ai-field"><span>发送渠道</span><select data-ai-report-channels>' +
    optionsHTML(REPORT_CHANNEL_OPTIONS, draft.reportChannels || "inapp", "").html + '</select></label>';
  if(draft.reportType === "weekly"){
    html += '<div class="ai-field-row">' +
      '<label class="ai-field"><span>发送星期</span><select data-ai-report-weekday>' +
        optionsHTML(WEEKDAY_OPTIONS, draft.reportWeekday == null ? 5 : draft.reportWeekday, "").html +
        '</select></label>' +
      '<label class="ai-field"><span>发送时间</span><select data-ai-report-hour>' +
        optionsHTML(SEND_HOUR_OPTIONS, draft.reportSendHour == null ? 17 : draft.reportSendHour, "").html +
        '</select></label></div>';
  }
  if(draft.reportMailEnabled === false){
    html += tpWarn("SMTP 邮件未启用：选邮件渠道只会收到站内通知。");
  }
  html += tpWarn("报告只发给你自己；保存后按设定时间自动发送。");
  return html;
}

function managerNudgeBody(){
  if(draft.nudgeOverdueCount === 0){
    return tpWarn("当前没有逾期工作项可催办。");
  }
  var ids = draft.nudgeTaskIds || [], titles = draft.nudgeTaskTitles || [];
  var html = '<div class="ai-target"><div class="ai-target-meta">逾期工作项 · 已选 ' + ids.length + ' / ' +
    esc(draft.nudgeOverdueCount) + ' 个</div>';
  if(ids.length){
    html += '<div class="ai-chips">';
    ids.forEach(function(id, i){ html += chip(titles[i] || id); });
    html += '</div>';
  }
  html += '</div>';
  if((draft.nudgeUnresolvedQueries || []).length){
    html += tpWarn("没有唯一匹配到逾期工作项：" + esc(draft.nudgeUnresolvedQueries.join("、")) + "。");
    if((draft.nudgeCandidates || []).length){
      html += '<label class="ai-field"><span>补选工作项</span><select data-ai-nudge-task>' +
        optionsHTML(draft.nudgeCandidates, "", "选择后加入催办").html + '</select></label>';
    }
  } else if(draft.nudgeAll){
    html += tpWarn("你没有点名工作项，默认催办全部逾期项；只想催一部分时请直接说标题或负责人。");
  }
  html += tpWarn("催办会给负责人发提醒；6 小时内重复催办自动去重，一次最多 100 个。");
  return html;
}

function manageNotifyBody(){
  var html = '<div class="ai-target"><div class="ai-target-meta">当前推送设置</div>' +
    '<div class="ai-target-title">外部推送' + (draft.notifyCurrentEnabled ? "开启" : "关闭") +
    ' · 站内' + (draft.notifyCurrentInAppEnabled ? "开启" : "关闭") + ' · 渠道「' +
    esc(optionLabelOf(draft.notifyChannelOptions || NOTIFY_CHANNEL_OPTIONS, draft.notifyCurrentChannel, "")) +
    '」</div></div>';
  html += '<div class="ai-checks">' +
    '<label class="ai-check"><input type="checkbox" data-ai-notify-enabled' +
      (draft.notifyEnabled ? " checked" : "") + ' /><span>外部推送</span></label>' +
    '<label class="ai-check"><input type="checkbox" data-ai-notify-inapp' +
      (draft.notifyInAppEnabled ? " checked" : "") + ' /><span>站内推送</span></label></div>';
  html += '<label class="ai-field"><span>推送渠道</span><select data-ai-notify-channel>' +
    optionsHTML(draft.notifyChannelOptions || NOTIFY_CHANNEL_OPTIONS, draft.notifyChannel || "webhook", "").html +
    '</select></label>';
  if(!draft.notifyConfigured){
    html += tpWarn("推送地址与令牌尚未配置，只改开关不会真正发出；需到「空间设置 → 通知与集成」手工补齐后再开启。");
  }
  html += tpWarn("仅空间主可修改；只影响空间的外部推送与站内广播。");
  return html;
}

function manageGanttShareBody(){
  var html = '<label class="ai-field"><span>分享操作</span><select data-ai-gshare-action>' +
    optionsHTML(GANTT_SHARE_ACTION_OPTIONS, draft.ganttShareAction, "请选择分享操作").html + '</select></label>';
  if(draft.ganttShareActive){
    html += '<div class="ai-target"><div class="ai-target-meta">当前分享链接</div>' +
      '<div class="ai-target-title">' + esc(draft.ganttShareUrl || "已开启分享") + '</div>' +
      (draft.ganttShareExpiresAt ? '<div class="ai-target-meta">有效期至 ' + esc(draft.ganttShareExpiresAt) +
        '</div>' : "") + '</div>';
  } else {
    html += '<div class="ai-target"><div class="ai-target-meta">当前没有开启甘特分享。</div></div>';
  }
  if(draft.ganttShareAction === "revoke"){
    html += tpWarn("停止后旧链接立即失效；甘特数据与工作项不受影响。");
  } else if(draft.ganttShareAction === "create"){
    html += tpWarn("生成的是只读链接；重新生成会使旧链接失效，仅空间主可操作。");
  }
  return html;
}

/* 批次9：工作项转风险 / 甘特基线 / 分支人工判定 / 发布准备 */
function riskFromTaskKindLabel(v){
  for(var i = 0; i < RISK_FROM_TASK_KIND_OPTIONS.length; i++){
    if(RISK_FROM_TASK_KIND_OPTIONS[i].value === v) return RISK_FROM_TASK_KIND_OPTIONS[i].label;
  }
  return "逾期";
}
function riskFromTaskBody(){
  var kind = optionsHTML(RISK_FROM_TASK_KIND_OPTIONS, draft.riskKind, "请选择风险来源");
  if(!kind.found) draft.riskKind = "";
  var html = '<label class="ai-field"><span>风险来源</span><select data-ai-rft-kind>' + kind.html + '</select></label>';
  if(draft.taskId){
    html += '<div class="ai-target"><div class="ai-target-meta">工作项</div><div class="ai-target-title">' +
      esc(draft.taskTitle || draft.taskId) + '</div>' +
      (draft.projectName ? '<div class="ai-target-meta">' + esc(draft.projectName) + '</div>' : "") + '</div>';
  } else if((draft.taskCandidates || []).length){
    html += '<label class="ai-field"><span>要转为风险的工作项</span><select data-ai-rft-task>' +
      optionsHTML(draft.taskCandidates, "", "请选择工作项").html + '</select></label>';
  } else {
    html += tpWarn("没有找到匹配的工作项「" + (draft.taskQuery || "") + "」，换个标题关键词再说一次。");
  }
  html += tpWarn("风险台账会登记一条「" + riskFromTaskKindLabel(draft.riskKind) +
    "」风险；同一工作项已有未关闭风险时直接复用，不改工作项状态。");
  return html;
}

function ganttBaselineBody(){
  var act = optionsHTML(GANTT_BASELINE_ACTION_OPTIONS, draft.baselineAction, "请选择基线操作");
  if(!act.found) draft.baselineAction = "";
  var html = '<label class="ai-field"><span>基线操作</span><select data-ai-gb-action>' + act.html + '</select></label>';
  html += draft.baselineCount > 0
    ? '<div class="ai-target"><div class="ai-target-meta">当前基线</div><div class="ai-target-title">覆盖 ' +
        draft.baselineCount + ' 个工作项' + (draft.baselineAt ? ' · ' + esc(draft.baselineAt) : '') + '</div></div>'
    : '<div class="ai-target"><div class="ai-target-meta">当前还没有拍摄基线。</div></div>';
  if(draft.baselineAction === "clear"){
    html += tpWarn("清除后全空间共用的对照基线消失，工作项日期不受影响；仅空间主可操作。");
  } else if(draft.baselineAction === "capture"){
    html += tpWarn("按当前计划起止重拍，会整份覆盖旧基线；不改任何工作项日期，仅空间主/管理员可操作。");
  }
  return html;
}

function branchOutcomeBody(){
  var out = optionsHTML(BRANCH_OUTCOME_OPTIONS, draft.branchOutcome, "请选择判定结果");
  if(!out.found) draft.branchOutcome = "";
  var html = '<label class="ai-field"><span>人工判定</span><select data-ai-bo-outcome>' + out.html + '</select></label>';
  if((draft.branchOutcomeTitles || []).length){
    html += '<div class="ai-target"><div class="ai-target-meta">已定位分支（' + draft.branchOutcomeTitles.length + '）</div>';
    for(var i = 0; i < draft.branchOutcomeTitles.length; i++){
      html += '<div class="ai-target-title">' + esc(draft.branchOutcomeTitles[i]) + '</div>';
    }
    html += '</div>';
  }
  if((draft.branchUnmatchedQueries || []).length){
    html += tpWarn("没有唯一匹配到：" + draft.branchUnmatchedQueries.join("、") + "。");
  }
  if(!(draft.branchOutcomeIds || []).length && (draft.branchOutcomeCandidates || []).length){
    html += '<label class="ai-field"><span>匹配到多条分支，选一条</span><select data-ai-bo-candidate>' +
      optionsHTML(draft.branchOutcomeCandidates, "", "请选择分支").html + '</select></label>';
  } else if(!(draft.branchOutcomeIds || []).length && !(draft.branchOutcomeCandidates || []).length){
    html += tpWarn("还没有定位到分支「" + ((draft.branchQueries || []).join("、") || "") + "」，换个名称关键词或从分支页面再让我判定。");
  }
  if(draft.branchOutcome){
    var required = draft.branchOutcome === "canceled" || draft.branchOutcome === "ignored";
    html += '<label class="ai-field"><span>理由 ' + (required ? '<em class="req">必填</em>' : '<em>选填</em>') +
      '</span><input maxlength="32" data-ai-bo-reason value="' + esc(draft.branchOutcomeReason) +
      '" placeholder="' + (required ? "说明取消或忽略的原因" : "如：已合并到主线") + '" /></label>' +
      '<label class="ai-field"><span>备注 <em>选填</em></span><textarea maxlength="200" data-ai-bo-note placeholder="可选">' +
      esc(draft.branchOutcomeNote) + '</textarea></label>';
  }
  if(draft.branchOutcome === "clear"){
    html += tpWarn("撤销人工判定后，这些分支会立即按远程合并事实重算状态。");
  }
  return html;
}

function prepChannelChecked(v){
  return (draft.prepChannels || []).indexOf(v) >= 0;
}
function releasePrepBody(){
  if(!draft.releasePlanId){
    if((draft.releasePlanCandidates || []).length){
      return '<label class="ai-field"><span>发布计划</span><select data-ai-prep-plan>' +
        optionsHTML(draft.releasePlanCandidates, "", "请选择发布计划").html + '</select></label>';
    }
    return tpWarn("没有找到唯一的发布计划，请说明计划名称，或从发布计划页面再让我提醒 / 确认。");
  }
  var html = '<div class="ai-target"><div class="ai-target-title">' + esc(draft.releasePlanName || "发布计划") + '</div>' +
    (draft.projectName ? '<div class="ai-target-meta">' + esc(draft.projectName) + '</div>' : "") + '</div>';
  var act = optionsHTML(PREP_ACTION_OPTIONS, draft.prepAction, "请选择操作");
  if(!act.found) draft.prepAction = "";
  html += '<label class="ai-field"><span>操作</span><select data-ai-prep-action>' + act.html + '</select></label>';
  if(draft.prepAction === "notify"){
    var scope = optionsHTML(PREP_SCOPE_OPTIONS, draft.prepScope || "all", "请选择范围");
    if(!scope.found) draft.prepScope = "all";
    html += '<label class="ai-field"><span>提醒范围</span><select data-ai-prep-scope>' + scope.html + '</select></label>';
    html += '<div class="ai-field"><span>提醒渠道</span><div class="ai-checks">';
    for(var i = 0; i < PREP_CHANNEL_OPTIONS.length; i++){
      var ch = PREP_CHANNEL_OPTIONS[i];
      html += '<label class="ai-check"><input type="checkbox" data-ai-prep-channel value="' + ch.value + '"' +
        (prepChannelChecked(ch.value) ? ' checked' : '') + ' /> ' + ch.label + '</label>';
    }
    html += '</div></div>';
    html += '<label class="ai-check"><input type="checkbox" data-ai-prep-only-unconfirmed' +
      (draft.prepOnlyUnconfirmed ? ' checked' : '') + ' /> 只提醒还没确认的成员</label>';
    html += '<label class="ai-field"><span>补充说明 <em>选填</em></span><textarea maxlength="200" data-ai-prep-note placeholder="会附在固定事实句之后，不替换模板">' +
      esc(draft.prepNote || "") + '</textarea></label>';
    if(draft.prepRecipientCount != null){
      html += tpWarn("当前范围匹配 " + draft.prepRecipientCount + " 人" +
        (draft.prepUnconfirmedCount ? "，其中待确认事项 " + draft.prepUnconfirmedCount + " 项" : "") +
        (draft.prepEmailAvailable === false ? "；部分成员没有邮箱，邮件渠道会跳过他们" : "") + "。");
    }
  } else if(draft.prepAction === "receipt"){
    html += tpWarn(draft.prepReceiptState === "acked"
      ? "你已经回执过最近一次提醒，重复登记不会重复推送。"
      : "登记后推送记录中会显示你已读这条提醒。");
  } else if(draft.prepAction === "check" || draft.prepAction === "uncheck"){
    if(draft.prepTaskId){
      html += '<div class="ai-target"><div class="ai-target-meta">工作项</div><div class="ai-target-title">' +
        esc(draft.prepTaskTitle || draft.prepTaskId) + '</div></div>';
    } else if((draft.prepTaskCandidates || []).length){
      html += '<label class="ai-field"><span>我负责的工作项</span><select data-ai-prep-task>' +
        optionsHTML(draft.prepTaskCandidates, "", "请选择工作项").html + '</select></label>';
    } else {
      html += tpWarn("这个发布计划里没有你负责的工作项，无法逐项确认。");
    }
    if(draft.prepAction === "check"){
      var state = optionsHTML(PREP_STATE_OPTIONS, draft.prepState, "请选择确认结果");
      if(!state.found) draft.prepState = "";
      html += '<label class="ai-field"><span>确认结果</span><select data-ai-prep-state>' + state.html + '</select></label>';
    }
    if(draft.prepMineTotal || draft.prepMinePending){
      html += tpWarn("我的确认进度：待确认 " + (draft.prepMinePending || 0) + " / 共 " + (draft.prepMineTotal || 0) + " 项。");
    }
  }
  return html;
}

function managePrioritiesBody(){
  var act = optionsHTML(PRIORITY_ACTION_OPTIONS, draft.priorityAction, "请选择操作");
  if(!act.found) draft.priorityAction = "";
  var html = '<label class="ai-field"><span>操作</span><select data-ai-pri-action>' + act.html + '</select></label>';
  if(draft.priorityAction === "reset"){
    html += tpWarn("恢复后 P0–P3 的显示名与颜色全部回到内置默认；自定义配置会被删除。");
    return html;
  }
  if(draft.priorityAction !== "update") return html;
  if(!draft.priorityCode){
    if((draft.priorityRows || []).length){
      html += '<label class="ai-field"><span>优先级</span><select data-ai-pri-code>' +
        optionsHTML(draft.priorityRows, "", "请选择优先级").html + '</select></label>';
    } else {
      html += tpWarn("没有读取到优先级配置，稍后再试或到设置页调整。");
    }
    return html;
  }
  html += '<div class="ai-target"><div class="ai-target-meta">当前显示</div>' +
    '<div class="ai-target-title">' + esc(draft.priorityCode + " " + (draft.priorityCurrentName || "")) +
    ' · ' + esc(draft.priorityCurrentColor || "") + '</div></div>';
  html += '<label class="ai-field"><span>显示名 <em class="req">必填</em></span><input maxlength="12" data-ai-pri-name value="' +
    esc(draft.priorityName || draft.priorityCurrentName || "") + '" placeholder="最多 12 个字" /></label>';
  html += '<label class="ai-field"><span>颜色 <em>#RRGGBB</em></span><input maxlength="7" data-ai-pri-color value="' +
    esc(draft.priorityColor || draft.priorityCurrentColor || "") + '" placeholder="#RRGGBB" /></label>';
  html += tpWarn("仅影响显示，筛选、排序与导出口径不变；仅空间主/管理员可修改。");
  return html;
}

function catchupKindLabel(kind){
  return kind === "risk" ? "风险" : "工作项";
}
function manageCatchupBody(){
  var html = "";
  if(draft.catchupWeekStart){
    html += '<div class="ai-target"><div class="ai-target-meta">本周 ' + esc(draft.catchupWeekStart) +
      ' ~ ' + esc(draft.catchupWeekEnd || "") + ' · ' + esc(draft.catchupStatusLabel || "") + '</div>' +
      (draft.catchupTotalCount ? '<div class="ai-target-title">待处理 ' + draft.catchupPendingCount +
        ' / 共 ' + draft.catchupTotalCount + ' 条</div>' : "") + '</div>';
  }
  if((draft.catchupUnmatchedQueries || []).length){
    html += tpWarn("没有唯一匹配到：" + draft.catchupUnmatchedQueries.join("、") + "。");
  }
  var act = optionsHTML(CATCHUP_ACTION_OPTIONS, draft.catchupAction, "请选择操作");
  if(!act.found) draft.catchupAction = "";
  html += '<label class="ai-field"><span>操作</span><select data-ai-cu-action>' + act.html + '</select></label>';
  if(draft.catchupAction === "decision"){
    if(draft.catchupDraftKey){
      html += '<div class="ai-target"><div class="ai-target-meta">' + catchupKindLabel(draft.catchupKind) + '</div>' +
        '<div class="ai-target-title">' + esc(draft.catchupDraftTitle || draft.catchupDraftKey) + '</div></div>';
    } else if((draft.catchupDraftOptions || []).length){
      html += '<label class="ai-field"><span>要处理的条目</span><select data-ai-cu-target>' +
        optionsHTML(draft.catchupDraftOptions, "", "请选择工作项或风险").html + '</select></label>';
    } else {
      return html + tpWarn("本周没有可处理的工作项或风险。");
    }
    var decOpts = draft.catchupKind === "risk" ? CATCHUP_RISK_DECISION_OPTIONS : CATCHUP_WORK_DECISION_OPTIONS;
    var dec = optionsHTML(decOpts, draft.catchupDecision, "请选择处理方式");
    if(!dec.found) draft.catchupDecision = "";
    html += '<label class="ai-field"><span>处理方式</span><select data-ai-cu-decision>' + dec.html + '</select></label>';
    if(draft.catchupDecision === "answer"){
      var ans = optionsHTML(CATCHUP_ANSWER_OPTIONS, draft.catchupAnswer, "请选择状态");
      if(!ans.found) draft.catchupAnswer = "";
      html += '<label class="ai-field"><span>状态回答</span><select data-ai-cu-answer>' + ans.html + '</select></label>';
    }
    if(draft.catchupDecision === "edit"){
      html += '<label class="ai-field"><span>新标题 <em>选填</em></span><input maxlength="120" data-ai-cu-title value="' +
        esc(draft.catchupTitle || "") + '" placeholder="不填则保留原标题" /></label>' +
        '<label class="ai-field"><span>备注 <em>选填</em></span><textarea maxlength="500" data-ai-cu-note placeholder="会写入补记备注">' +
        esc(draft.catchupNote || "") + '</textarea></label>';
    }
    if(draft.catchupDecision === "clear"){
      html += tpWarn("撤销后这条回到待处理，需要重新确认。");
    }
  } else if(draft.catchupAction === "time"){
    if((draft.catchupTimeLabels || []).length){
      html += '<div class="ai-target"><div class="ai-target-meta">要登记的工时（' +
        draft.catchupTimeLabels.length + '）</div>';
      for(var i = 0; i < draft.catchupTimeLabels.length; i++){
        html += '<div class="ai-target-title">' + esc(draft.catchupTimeLabels[i]) + '</div>';
      }
      html += '</div>';
    } else {
      html += tpWarn("还没有给出要登记的工时，请说明项目、星期与分钟数。");
    }
    html += tpWarn("保存时会保留本周其他已有工时，只覆盖上面这几格。");
  } else if(draft.catchupAction === "no_other_risk"){
    html += '<label class="ai-field"><span>本周是否还有风险</span><select data-ai-cu-no-other-risk>' +
      '<option value=""' + (draft.catchupNoOtherRiskValue == null ? " selected" : "") + '>请选择</option>' +
      '<option value="true"' + (draft.catchupNoOtherRiskValue === true ? " selected" : "") + '>没有其他风险</option>' +
      '<option value="false"' + (draft.catchupNoOtherRiskValue === false ? " selected" : "") + '>还有风险</option>' +
      '</select></label>';
  } else if(draft.catchupAction === "submit"){
    html += tpWarn("提交后本周补记写入工时、解除阻塞并结转未处理项；5 分钟内可撤销。");
  } else if(draft.catchupAction === "undo"){
    html += tpWarn("只能撤销 5 分钟内的提交；超时后需要重新补记。");
  } else if(draft.catchupAction === "skip"){
    html += tpWarn("跳过后本周视为不补记，之后可以重新开始。");
  }
  return html;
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
        (draft.demandAction && STATUS_NAME[previewTargetStatus(draft)]
          ? icon("right", 12) + '<span class="ai-flow-to">' +
            esc(STATUS_NAME[previewTargetStatus(draft)]) + '</span>' : "") +
      '</div>' +
      (draft.demandHeld ? '<div class="foot-note">当前已冻结' +
        (draft.demandReviewerName ? " · 评审人 " + esc(draft.demandReviewerName) : "") + '</div>'
        : (draft.demandCandidateVersionName ? '<div class="foot-note">当前候选版本：' +
          esc(draft.demandCandidateVersionName) + '</div>' : "")) +
    '</div>';
  if(!draft.allowedActions.length){
    return html + '<div class="ai-draft-note">你在当前状态下没有可执行的流转。</div>';
  }
  var acts = optionsHTML(draft.allowedActions, draft.demandAction, "请选择动作");
  if(!acts.found) draft.demandAction = "";
  html += '<label class="ai-field"><span>流转动作</span><select data-ai-action>' + acts.html + '</select></label>';
  if(draft.demandAction === "plan" || draft.demandAction === "replan" || draft.demandAction === "candidate"){
    var keep = draft.demandAction === "candidate"
      ? "请选择版本"
      : (draft.versionId ? null : (draft.versionName ? "保持当前：" + draft.versionName : "不指定版本"));
    var vers = optionsHTML(draft.versions, draft.versionId, keep);
    if(!vers.found) draft.versionId = "";
    html += '<label class="ai-field"><span>' +
      (draft.demandAction === "candidate" ? "候选版本" : "目标版本") + '</span>' +
      '<select data-ai-version>' + vers.html + '</select></label>';
  }
  if(draft.demandAction === "hold"){
    html += '<label class="ai-field"><span>预计恢复日期 <em>选填</em></span>' +
      '<input type="date" data-ai-hold-until value="' + esc(draft.demandHoldUntil || "") + '" /></label>';
  }
  if(draft.demandAction === "defer"){
    html += '<label class="ai-field"><span>复核日期 <em class="req">必填</em></span>' +
      '<input type="date" data-ai-decision-due value="' + esc(draft.demandDecisionDueDate || "") + '" /></label>';
  }
  if(draft.demandAction === "unhold"){
    html += '<div class="foot-note">解冻后回到冻结前状态，排期与自动流转恢复。</div>';
  }
  if(draft.demandAction === "uncandidate"){
    html += '<div class="foot-note">只清空意向版本，不影响需求主状态。</div>';
  }
  if(draft.demandAction === "claim_review"){
    html += '<div class="foot-note">认领后由你评审；确认时由服务端复核项目写权限与待评审状态。</div>';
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
    '<div class="ai-field-row">' +
      '<label class="ai-field"><span>预估耗时 <em>小时，0 清空</em></span>' +
        '<input type="number" min="0" step="0.5" data-ai-update-estimate value="' + esc(minutesToHoursText(draft.taskEstimateMinutes)) +
        '" placeholder="不修改" /></label>' +
      '<label class="ai-field"><span>测试预估 <em>小时，0 清空</em></span>' +
        '<input type="number" min="0" step="0.5" data-ai-update-test-estimate value="' + esc(minutesToHoursText(draft.taskTestEstimateMinutes)) +
        '" placeholder="不修改" /></label>' +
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
    },
    "doc-share-users": {
      options: draft.shareUserOptions, ids: draft.shareUserIds || [], title: "通知成员",
      emptyText: "暂无可选成员",
      apply: function(ids){
        draft.shareUserIds = ids;
        missing = (missing || []).filter(function(m){ return m.field !== "shareUserIds"; });
      }
    },
    "doc-category-members": {
      options: draft.docCategoryMemberOptions, ids: draft.docCategoryMemberIds || [], title: "指定成员",
      emptyText: "暂无可选成员",
      apply: function(ids){
        draft.docCategoryMemberIds = ids;
        missing = (missing || []).filter(function(m){ return m.field !== "docCategoryMemberIds"; });
      }
    },
    "doc-mentions": {
      options: draft.docMentionOptions, ids: draft.docMentionUserIds || [], title: "提醒成员",
      emptyText: "暂无可选成员",
      apply: function(ids){
        draft.docMentionUserIds = ids;
        draft.docMentionNames = [];
        missing = (missing || []).filter(function(m){ return m.field !== "docMentionUserIds"; });
      }
    },
    "case-set-members": {
      options: draft.caseSetMemberOptions, ids: draft.caseSetMemberIds || [], title: "指定成员",
      emptyText: "暂无可选成员",
      apply: function(ids){
        draft.caseSetMemberIds = ids;
        missing = (missing || []).filter(function(m){ return m.field !== "caseSetMemberIds"; });
      }
    },
    "case-comment-mentions": {
      options: draft.mentionOptions, ids: draft.mentionUserIds || [], title: "提醒成员",
      emptyText: "暂无可选成员",
      apply: function(ids){
        draft.mentionUserIds = ids;
        draft.mentionNames = [];
        missing = (missing || []).filter(function(m){ return m.field !== "mentionUserIds"; });
      }
    },
    "version-member-add": {
      options: draft.versionMemberAddOptions, ids: draft.versionMemberIds || [], title: "加入成员",
      emptyText: "暂无可加入成员",
      apply: function(ids){
        draft.versionMemberIds = ids;
        draft.versionMemberNames = [];
        missing = (missing || []).filter(function(m){
          return m.field !== "versionMemberIds" && m.field !== "versionMemberNames";
        });
      }
    },
    "version-comment-mentions": {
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
  if(draft.action === "create_demand_tasks"){
    var dtReady = 0;
    (draft.demandTaskItems || []).forEach(function(it){
      if(!it.disabledReason && it.selected !== false) dtReady++;
    });
    return dtReady > 0 ? "确认新建 " + dtReady + " 个工作项" : "确认创建";
  }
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
  if(draft.action === "create_doc") return draft.docSourceKind === "ai_file" ? "确认生成文档" : "确认新建文档";
  if(draft.action === "save_risk") return draft.riskId ? "确认更新风险" : "确认登记风险";
  if(draft.action === "set_reminder") return "确认设置提醒";
  if(draft.action === "watch_object") return draft.watchAction === "unfollow" ? "确认取消关注" : "确认关注";
  if(draft.action === "publication_judge") return draft.publicationAction === "revoke" ? "确认撤销标记" : "确认标记";
  if(draft.action === "record_release") return "确认记录发布";
  if(draft.action === "release_plan_action"){
    if(draft.releasePlanAction === "complete") return "确认收口";
    if(draft.releasePlanAction === "reopen") return "确认重开";
    if(draft.releasePlanAction === "delete") return "确认删除";
    return "确认执行";
  }
  if(draft.action === "demand_delivery_judge") return draft.deliveryAction === "revoke" ? "确认撤销判定" : "确认判定";
  if(draft.action === "version_action"){
    if(draft.lifecycleAction === "start") return "确认开始";
    if(draft.lifecycleAction === "close") return "确认关闭";
    if(draft.lifecycleAction === "cancel") return "确认取消";
    return "确认执行";
  }
  if(draft.action === "set_branch_status") return "确认流转";
  if(draft.action === "task_lifecycle"){
    if(draft.taskLifecycleAction === "cancel") return "确认取消";
    if(draft.taskLifecycleAction === "uncancel") return "确认恢复";
    if(draft.taskLifecycleAction === "reopen") return "确认取消完成";
    if(draft.taskLifecycleAction === "delete") return "确认移入回收站";
    if(draft.taskLifecycleAction === "restore") return "确认恢复";
    if(draft.taskLifecycleAction === "purge") return "确认彻底删除";
    return "确认执行";
  }
  if(draft.action === "copy_task") return "确认复制";
  if(draft.action === "move_task_project") return "确认换项目";
  if(draft.action === "subtask_action") return draft.subtaskAction === "delete" ? "确认删除检查项" : "确认执行";
  if(draft.action === "claim_test") return draft.testClaimAction === "clear" ? "确认清空" : "确认";
  if(draft.action === "timer_control") return draft.timerAction === "stop" ? "确认停止计时" : "确认开始计时";
  if(draft.action === "manage_watchers") return draft.watcherAction === "remove" ? "确认移出关注人" : "确认添加关注人";
  if(draft.action === "demand_trash"){
    if(draft.demandTrashAction === "undelete") return "确认恢复";
    if(draft.demandTrashAction === "purge") return "确认彻底删除";
    return "确认移入回收站";
  }
  if(draft.action === "manage_demand_docs") return draft.demandDocAction === "detach" ? "确认解除关联" : "确认关联文档";
  if(draft.action === "reorder_demand") return "确认调整顺序";
  if(draft.action === "manage_comment"){
    if(draft.commentAction === "delete") return "确认删除评论";
    if(draft.commentAction === "resolve") return "确认标记解决";
    if(draft.commentAction === "unresolve") return "确认重新打开";
    if(draft.commentAction === "to_task") return "确认转为工作项";
    return "确认更新评论";
  }
  if(draft.action === "update_doc_body"){
    if(draft.docBodyMode === "append") return "确认追加正文";
    if(draft.docBodyMode === "prepend") return "确认插入正文";
    return "确认覆盖正文";
  }
  if(draft.action === "manage_doc"){
    if(draft.docAction === "publish") return "确认发布";
    if(draft.docAction === "unpublish") return "确认撤回发布";
    if(draft.docAction === "favorite") return "确认收藏";
    if(draft.docAction === "unfavorite") return "确认取消收藏";
    if(draft.docAction === "duplicate") return "确认复制文档";
    if(draft.docAction === "trash") return "确认移入回收站";
    if(draft.docAction === "restore") return "确认恢复";
    if(draft.docAction === "purge") return "确认彻底删除";
    if(draft.docAction === "move_project") return "确认更换项目";
    if(draft.docAction === "restore_version") return "确认恢复版本";
    if(draft.docAction === "reorder") return "确认调整顺序";
    return "确认执行";
  }
  if(draft.action === "manage_doc_share"){
    if(draft.shareAction === "revoke") return "确认撤销分享";
    if(draft.shareAction === "notify") return "确认通知成员";
    return "确认生成分享";
  }
  if(draft.action === "manage_doc_comments"){
    if(draft.docCommentAction === "delete") return "确认删除评论";
    if(draft.docCommentAction === "resolve") return "确认标记解决";
    if(draft.docCommentAction === "unresolve") return "确认重新打开";
    if(draft.docCommentAction === "to_task") return "确认转为工作项";
    if(draft.docCommentAction === "edit") return "确认更新评论";
    if(draft.docCommentAction === "react") return "确认添加表情";
    return "确认发表评论";
  }
  if(draft.action === "manage_doc_category"){
    if(draft.docCategoryAction === "delete") return "确认删除分类";
    if(draft.docCategoryAction === "rename") return "确认重命名";
    if(draft.docCategoryAction === "visibility") return "确认调整范围";
    return "确认新建分类";
  }
  if(draft.action === "manage_doc_template"){
    if(draft.docTemplateAction === "delete") return "确认删除模板";
    return draft.docTemplateId ? "确认更新模板" : "确认新建模板";
  }
  if(draft.action === "manage_test_case"){
    if(draft.caseAction === "copy") return "确认复制用例";
    if(draft.caseAction === "delete") return "确认删除用例";
    if(draft.caseAction === "batch_delete") return "确认批量删除";
    if(draft.caseAction === "batch_update") return "确认批量调整";
    if(draft.caseAction === "move") return "确认移动用例";
    if(draft.caseAction === "reorder") return "确认调整顺序";
  }
  if(draft.action === "manage_test_plan"){
    if(draft.planAction === "update") return "确认更新计划";
    if(draft.planAction === "delete") return "确认删除计划";
    if(draft.planAction === "batch_delete") return "确认批量删除";
    if(draft.planAction === "batch_status") return "确认流转";
    if(draft.planAction === "batch_version") return "确认关联版本";
    if(draft.planAction === "set_required") return "确认设置必测";
    if(draft.planAction === "add_cases" || draft.planAction === "add_regression") return "确认加入用例";
  }
  if(draft.action === "manage_case_set"){
    if(draft.caseSetAction === "create") return "确认新建用例集";
    if(draft.caseSetAction === "update") return "确认更新用例集";
    if(draft.caseSetAction === "delete") return "确认删除用例集";
    if(draft.caseSetAction === "delete_pack") return "确认整包删除";
    if(draft.caseSetAction === "order") return "确认调整顺序";
    if(draft.caseSetAction === "add_members") return "确认加入用例";
    if(draft.caseSetAction === "remove_members") return "确认移出用例";
  }
  if(draft.action === "manage_test_module"){
    if(draft.caseModuleAction === "create") return "确认新建目录";
    if(draft.caseModuleAction === "rename") return "确认重命名";
    if(draft.caseModuleAction === "move") return "确认移动目录";
    if(draft.caseModuleAction === "delete") return "确认删除目录";
    if(draft.caseModuleAction === "order") return "确认调整顺序";
  }
  if(draft.action === "manage_case_comment"){
    return draft.caseCommentAction === "delete" ? "确认删除评论" : "确认发表评论";
  }
  if(draft.action === "manage_version_member"){
    if(draft.versionMemberAction === "remove") return "确认移出相关人员";
    if(draft.versionMemberAction === "remind") return "确认发送提醒";
    return "确认添加相关人员";
  }
  if(draft.action === "manage_version_comment"){
    if(draft.versionCommentAction === "edit") return "确认更新评论";
    if(draft.versionCommentAction === "delete") return "确认删除评论";
    if(draft.versionCommentAction === "resolve") return "确认标记解决";
    if(draft.versionCommentAction === "unresolve") return "确认重新打开";
    return "确认发表评论";
  }
  if(draft.action === "manage_version_docs"){
    return draft.versionDocAction === "unlink" ? "确认解除挂载" : "确认挂载文档";
  }
  if(draft.action === "receive_test_submission") return "确认接收提测";
  if(draft.action === "manage_delivery_note"){
    if(draft.deliveryNoteAction === "snapshot") return "确认冻结快照";
    if(draft.deliveryNoteAction === "share") return "确认生成分享";
    if(draft.deliveryNoteAction === "revoke") return "确认撤销分享";
    return "确认保存交付说明";
  }
  if(draft.action === "manage_release_plan_share"){
    return draft.planShareAction === "revoke" ? "确认停止分享" : "确认生成分享";
  }
  if(draft.action === "manage_branch"){
    if(draft.branchAction === "create") return "确认新建分支";
    if(draft.branchAction === "delete") return "确认删除分支";
    return "确认更新分支";
  }
  if(draft.action === "milestone_action"){
    if(draft.milestoneAction === "reschedule") return "确认改期";
    if(draft.milestoneAction === "cancel") return "确认取消里程碑";
    if(draft.milestoneAction === "achieve") return "确认达成";
    if(draft.milestoneAction === "revoke") return "确认撤销达成";
    return "确认执行";
  }
  if(draft.action === "delete_risk") return "确认删除风险";
  if(draft.action === "manage_category") return draft.categoryAction === "delete" ? "确认删除分类" : "确认调整顺序";
  if(draft.action === "manage_dependency") return draft.dependencyAction === "delete" ? "确认删除依赖" : "确认更新依赖";
  if(draft.action === "manage_project"){
    if(draft.projectAction === "create") return "确认新建项目";
    if(draft.projectAction === "delete") return "确认删除项目";
    if(draft.projectAction === "archive") return "确认归档";
    if(draft.projectAction === "restore") return "确认取消归档";
    if(draft.projectAction === "move_set") return "确认调整项目集";
    if(draft.projectAction === "reorder") return "确认调整顺序";
    if(draft.projectAction === "first_release") return "确认标记首版上线";
    return "确认更新项目";
  }
  if(draft.action === "manage_project_set"){
    if(draft.setAction === "create") return "确认新建项目集";
    if(draft.setAction === "delete") return "确认删除项目集";
    if(draft.setAction === "reorder") return "确认调整顺序";
    return "确认更新项目集";
  }
  if(draft.action === "manage_column"){
    if(draft.columnAction === "create") return "确认新建看板列";
    if(draft.columnAction === "delete") return "确认删除看板列";
    if(draft.columnAction === "order") return "确认调整顺序";
    return "确认更新看板列";
  }
  if(draft.action === "manage_transition"){
    return draft.transitionAction === "reset" ? "确认恢复默认流转" : "确认保存流转规则";
  }
  if(draft.action === "manage_member"){
    if(draft.memberAction === "remove") return draft.memberSelf ? "确认退出空间" : "确认移出空间";
    if(draft.memberAction === "role") return "确认调整角色";
    if(draft.memberAction === "department") return "确认设置部门";
    if(draft.memberAction === "company") return "确认设置公司";
    if(draft.memberAction === "job_title") return "确认设置岗位";
    return "确认执行";
  }
  if(draft.action === "manage_invite"){
    return draft.inviteAction === "revoke" ? "确认撤销邀请" : "确认生成邀请";
  }
  if(draft.action === "manage_space"){
    if(draft.spaceAction === "delete") return "确认删除空间";
    return draft.spaceAction === "rename" ? "确认改名" : "确认执行";
  }
  if(draft.action === "manage_policy"){
    if(draft.policyAction === "access_policy") return "确认保存能力";
    if(draft.policyAction === "member_labels") return "确认保存字典";
    return draft.policyAction ? "确认保存权限" : "确认执行";
  }
  if(draft.action === "manage_profile") return "确认保存资料";
  if(draft.action === "manage_notification_prefs") return "确认保存偏好";
  if(draft.action === "manage_work_hours") return "确认保存计时";
  if(draft.action === "manage_automation"){
    if(draft.automationAction === "rules") return "确认保存规则";
    if(draft.automationAction === "report_send") return "确认立即发送";
    return "确认保存订阅";
  }
  if(draft.action === "manager_nudge") return "确认发起催办";
  if(draft.action === "manage_notify") return "确认保存推送";
  if(draft.action === "manage_gantt_share"){
    return draft.ganttShareAction === "revoke" ? "确认停止分享" : "确认生成分享";
  }
  if(draft.action === "manage_gantt_baseline"){
    return draft.baselineAction === "clear" ? "确认清除基线" : "确认重拍基线";
  }
  if(draft.action === "branch_outcome") return "确认人工判定";
  if(draft.action === "risk_from_task") return "确认登记风险";
  if(draft.action === "manage_release_prep"){
    if(draft.prepAction === "notify") return "确认发起提醒";
    if(draft.prepAction === "receipt") return "确认登记回执";
    if(draft.prepAction === "uncheck") return "确认撤销";
    return "确认标记";
  }
  if(draft.action === "manage_priorities"){
    return draft.priorityAction === "reset" ? "确认恢复默认" : "确认保存优先级";
  }
  if(draft.action === "manage_catchup"){
    if(draft.catchupAction === "start") return "确认开始补记";
    if(draft.catchupAction === "submit") return "确认提交补记";
    if(draft.catchupAction === "undo") return "确认撤销提交";
    if(draft.catchupAction === "skip") return "确认跳过本周";
    if(draft.catchupAction === "no_other_risk") return "确认风险状态";
    if(draft.catchupAction === "time") return "确认保存工时";
    return "确认记录补记";
  }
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
    : draft.action === "create_demand_tasks" ? createDemandTasksBody()
    : draft.action === "review_test_cases" ? reviewCasesBody()
    : draft.action === "save_milestone" ? milestoneBody()
    : draft.action === "save_category" ? categoryBody()
    : draft.action === "grant_project_access" ? grantAccessBody()
    : draft.action === "create_doc" ? createDocBody()
    : draft.action === "save_risk" ? riskBody()
    : draft.action === "set_reminder" ? reminderBody()
    : draft.action === "watch_object" ? watchBody()
    : draft.action === "publication_judge" ? publicationBody()
    : draft.action === "record_release" ? recordReleaseBody()
    : draft.action === "release_plan_action" ? releasePlanActionBody()
    : draft.action === "demand_delivery_judge" ? demandDeliveryBody()
    : draft.action === "version_action" ? versionActionBody()
    : draft.action === "set_branch_status" ? branchStatusBody()
    : draft.action === "task_lifecycle" ? taskLifecycleBody()
    : draft.action === "copy_task" ? copyTaskBody()
    : draft.action === "move_task_project" ? moveTaskProjectBody()
    : draft.action === "subtask_action" ? subtaskActionBody()
    : draft.action === "claim_test" ? claimTestBody()
    : draft.action === "timer_control" ? timerControlBody()
    : draft.action === "manage_watchers" ? manageWatchersBody()
    : draft.action === "demand_trash" ? demandTrashBody()
    : draft.action === "manage_demand_docs" ? manageDemandDocsBody()
    : draft.action === "reorder_demand" ? reorderDemandBody()
    : draft.action === "manage_comment" ? manageCommentBody()
    : draft.action === "update_doc_body" ? updateDocBodyBody()
    : draft.action === "manage_doc" ? manageDocBody()
    : draft.action === "manage_doc_share" ? manageDocShareBody()
    : draft.action === "manage_doc_comments" ? manageDocCommentsBody()
    : draft.action === "manage_doc_category" ? manageDocCategoryBody()
    : draft.action === "manage_doc_template" ? manageDocTemplateBody()
    : draft.action === "manage_test_case" ? manageCaseBody()
    : draft.action === "manage_test_plan" ? managePlanBody()
    : draft.action === "manage_case_set" ? manageCaseSetBody()
    : draft.action === "manage_test_module" ? manageModuleBody()
    : draft.action === "manage_case_comment" ? manageCaseCommentBody()
    : draft.action === "manage_version_member" ? manageVersionMemberBody()
    : draft.action === "manage_version_comment" ? manageVersionCommentBody()
    : draft.action === "manage_version_docs" ? manageVersionDocsBody()
    : draft.action === "receive_test_submission" ? receiveTestSubmissionBody()
    : draft.action === "manage_delivery_note" ? manageDeliveryNoteBody()
    : draft.action === "manage_release_plan_share" ? manageReleasePlanShareBody()
    : draft.action === "manage_branch" ? manageBranchBody()
    : draft.action === "milestone_action" ? milestoneActionBody()
    : draft.action === "delete_risk" ? deleteRiskBody()
    : draft.action === "manage_category" ? manageCategoryBody()
    : draft.action === "manage_dependency" ? manageDependencyBody()
    : draft.action === "manage_project" ? manageProjectBody()
    : draft.action === "manage_project_set" ? manageProjectSetBody()
    : draft.action === "manage_column" ? manageColumnBody()
    : draft.action === "manage_transition" ? manageTransitionBody()
    : draft.action === "manage_member" ? manageMemberBody()
    : draft.action === "manage_invite" ? manageInviteBody()
    : draft.action === "manage_space" ? manageSpaceBody()
    : draft.action === "manage_policy" ? managePolicyBody()
    : draft.action === "manage_profile" ? manageProfileBody()
    : draft.action === "manage_notification_prefs" ? manageNotificationPrefsBody()
    : draft.action === "manage_work_hours" ? manageWorkHoursBody()
    : draft.action === "manage_automation" ? manageAutomationBody()
    : draft.action === "manager_nudge" ? managerNudgeBody()
    : draft.action === "manage_notify" ? manageNotifyBody()
    : draft.action === "manage_gantt_share" ? manageGanttShareBody()
    : draft.action === "manage_gantt_baseline" ? ganttBaselineBody()
    : draft.action === "branch_outcome" ? branchOutcomeBody()
    : draft.action === "risk_from_task" ? riskFromTaskBody()
    : draft.action === "manage_release_prep" ? releasePrepBody()
    : draft.action === "manage_priorities" ? managePrioritiesBody()
    : draft.action === "manage_catchup" ? manageCatchupBody()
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
  autoLoadDraftOptions();
}

/* 批次7：卡片首次渲染时补拉下拉候选，避免只有「请说明…」一句话而没有出口 */
function autoLoadDraftOptions(){
  if(!draft) return;
  var reqId = draft.reqId || "";
  if(draft.action === "milestone_action"){
    if(!reqId || draft.milestoneId || (draft.milestoneCandidates || []).length) return;
    if(draft.milestoneOptionsReq === reqId) return;
    draft.milestoneOptionsReq = reqId;
    loadMilestoneOptions();
  } else if(draft.action === "delete_risk"){
    if(!reqId || draft.riskId || (draft.riskCandidates || []).length) return;
    if(draft.riskOptionsReq === reqId) return;
    draft.riskOptionsReq = reqId;
    loadRiskOptions();
  } else if(draft.action === "manage_category"){
    if(!reqId || !draft.categoryAction) return;
    if(draft.categoryOptionsReq === reqId) return;
    draft.categoryOptionsReq = reqId;
    loadManageCategoryOptions();
  } else if(draft.action === "manage_branch"){
    if(draft.branchAction === "create" || draft.branchId || (draft.branchCandidates || []).length) return;
    var key = reqId || "__all__";
    if(draft.branchOptionsReq === key) return;
    draft.branchOptionsReq = key;
    loadManageBranchOptions();
  }
}

function field(sel){ return els.draftSlot.querySelector(sel); }
function selectedValues(sel){
  return Array.prototype.slice.call(sel.selectedOptions || []).map(function(o){ return o.value; }).filter(Boolean);
}

function noteDraftUpdateInput(e){
  if(!draft) return;
  /* 邮箱留空是「清除」，只有用户亲手改过才提交，避免改显示名时把邮箱一并清掉 */
  var profEmailInput = e.target.closest("[data-ai-profile-email]");
  if(profEmailInput) profEmailInput.setAttribute("data-profile-touched", "1");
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
  /* 记录发布 */
  var rrResultEl = field("[data-ai-release-result]"); if(rrResultEl) draft.releaseResult = rrResultEl.value;
  var rrEnvEl = field("[data-ai-release-env]"); if(rrEnvEl) draft.releaseEnvironment = rrEnvEl.value;
  var rrOpEl = field("[data-ai-release-op]"); if(rrOpEl) draft.releaseOperation = rrOpEl.value;
  var rrFailEl = field("[data-ai-release-failure]"); if(rrFailEl) draft.releaseFailureReason = rrFailEl.value;
  var rrNotesEl = field("[data-ai-release-notes]"); if(rrNotesEl) draft.releaseNotes = rrNotesEl.value;
  var rrDevEl = field("[data-ai-release-deviation]"); if(rrDevEl) draft.releaseDeviationReason = rrDevEl.value;
  /* 发布计划动作 */
  var rpaActEl = field("[data-ai-rpa-action]"); if(rpaActEl) draft.releasePlanAction = rpaActEl.value;
  var rpaVersionEl = field("[data-ai-rpa-version]");
  if(rpaVersionEl){
    draft.versionId = rpaVersionEl.value;
    draft.versionTitle = rpaVersionEl.value ? ownerLabel(draft.versionCandidates, rpaVersionEl.value) : "";
  }
  var rpaPlanEl = field("[data-ai-rpa-plan]");
  if(rpaPlanEl){
    draft.releasePlanId = rpaPlanEl.value;
    draft.releasePlanName = rpaPlanEl.value ? ownerLabel(draft.releasePlanCandidates, rpaPlanEl.value) : "";
  }
  var rpaNoteEl = field("[data-ai-rpa-note]"); if(rpaNoteEl) draft.releasePlanActionNote = rpaNoteEl.value;
  /* 人工交付判定 */
  var ddActEl = field("[data-ai-dd-action]"); if(ddActEl) draft.deliveryAction = ddActEl.value;
  var ddDemandEl = field("[data-ai-dd-demand]");
  if(ddDemandEl){
    draft.demandId = ddDemandEl.value;
    draft.demandTitle = ddDemandEl.value ? ownerLabel(draft.demandCandidates, ddDemandEl.value) : "";
  }
  var ddStageEl = field("[data-ai-dd-stage]"); if(ddStageEl) draft.deliveryStage = ddStageEl.value;
  var ddDateEl = field("[data-ai-dd-date]"); if(ddDateEl) draft.deliveryEffectiveOn = ddDateEl.value;
  var ddNoteEl = field("[data-ai-dd-note]"); if(ddNoteEl) draft.deliveryNote = ddNoteEl.value;
  /* 工作项生命周期 / 复制 / 换项目 */
  var lcActEl = field("[data-ai-task-lifecycle]"); if(lcActEl) draft.taskLifecycleAction = lcActEl.value;
  var lcReasonEl = field("[data-ai-lifecycle-reason]"); if(lcReasonEl) draft.taskLifecycleReason = lcReasonEl.value;
  var lcNoteEl = field("[data-ai-lifecycle-note]"); if(lcNoteEl) draft.taskLifecycleNote = lcNoteEl.value;
  var lcForceEl = field("[data-ai-lifecycle-force]"); if(lcForceEl) draft.taskLifecycleForce = !!lcForceEl.checked;
  var copyTitleEl = field("[data-ai-copy-title]"); if(copyTitleEl) draft.taskCopyTitle = copyTitleEl.value;
  var moveProjEl = field("[data-ai-move-project]");
  if(moveProjEl){
    draft.taskMoveProjectId = moveProjEl.value;
    draft.taskMoveProjectName = moveProjEl.value ? ownerLabel(draft.taskMoveProjectOptions, moveProjEl.value) : "";
  }
  /* 检查项 / 测试负责人 / 计时 */
  var subActEl = field("[data-ai-subtask-action]"); if(subActEl) draft.subtaskAction = subActEl.value;
  var subSelEl = field("[data-ai-subtask]");
  if(subSelEl) draft.subtaskId = subSelEl.value;
  var subTitleEl = field("[data-ai-subtask-title]"); if(subTitleEl) draft.subtaskTitle = subTitleEl.value;
  var claimActEl = field("[data-ai-claim-action]"); if(claimActEl) draft.testClaimAction = claimActEl.value;
  var testerEl = field("[data-ai-tester]");
  if(testerEl){
    draft.testerUserId = testerEl.value;
    draft.testerName = testerEl.value ? ownerLabel(draft.testerOptions, testerEl.value) : "";
  }
  var timerActEl = field("[data-ai-timer-action]"); if(timerActEl) draft.timerAction = timerActEl.value;
  /* 关注人变更 */
  var watcherTypeEl = field("[data-ai-watcher-type]"); if(watcherTypeEl) draft.watcherTargetType = watcherTypeEl.value;
  var watcherTargetEl = field("[data-ai-watcher-target]");
  if(watcherTargetEl){
    draft.watcherTargetId = watcherTargetEl.value;
    draft.watcherTargetName = watcherTargetEl.value ? ownerLabel(draft.watcherTargetCandidates, watcherTargetEl.value) : "";
  }
  var watcherMemberEl = field("[data-ai-watcher-member]");
  if(watcherMemberEl){
    draft.watcherUserId = watcherMemberEl.value;
    draft.watcherUserName = watcherMemberEl.value ? ownerLabel(draft.watcherUserOptions, watcherMemberEl.value) : "";
  }
  var watcherActEl2 = field("[data-ai-watcher-action]"); if(watcherActEl2) draft.watcherAction = watcherActEl2.value;
  /* 需求回收站 / 文档关联 / 排序 / 评论管理 */
  var dtActEl = field("[data-ai-dt-action]"); if(dtActEl) draft.demandTrashAction = dtActEl.value;
  var dtDemandEl = field("[data-ai-dt-demand]");
  if(dtDemandEl){
    draft.demandId = dtDemandEl.value;
    draft.demandTitle = dtDemandEl.value ? ownerLabel(draft.demandCandidates, dtDemandEl.value) : "";
  }
  var mddActEl = field("[data-ai-mdd-action]"); if(mddActEl) draft.demandDocAction = mddActEl.value;
  var mddDemandEl = field("[data-ai-mdd-demand]");
  if(mddDemandEl){
    draft.demandId = mddDemandEl.value;
    draft.demandTitle = mddDemandEl.value ? ownerLabel(draft.demandCandidates, mddDemandEl.value) : "";
  }
  var mddDocEl = field("[data-ai-mdd-doc]");
  if(mddDocEl){
    draft.docId = mddDocEl.value;
    draft.docTitle = mddDocEl.value ? ownerLabel(draft.docCandidates, mddDocEl.value) : "";
  }
  var rdPosEl = field("[data-ai-rd-position]"); if(rdPosEl) draft.demandOrderPosition = rdPosEl.value;
  var rdDemandEl = field("[data-ai-rd-demand]");
  if(rdDemandEl){
    draft.demandId = rdDemandEl.value;
    draft.demandTitle = rdDemandEl.value ? ownerLabel(draft.demandCandidates, rdDemandEl.value) : "";
  }
  var rdAnchorEl = field("[data-ai-rd-anchor]");
  if(rdAnchorEl){
    draft.demandOrderAnchorId = rdAnchorEl.value;
    draft.demandOrderAnchorTitle = rdAnchorEl.value
      ? ownerLabel(draft.demandOrderAnchorCandidates, rdAnchorEl.value) : "";
  }
  var cmActEl = field("[data-ai-cm-action]"); if(cmActEl) draft.commentAction = cmActEl.value;
  var cmCommentEl = field("[data-ai-cm-comment]"); if(cmCommentEl) draft.commentId = cmCommentEl.value;
  var cmContentEl = field("[data-ai-cm-content]"); if(cmContentEl) draft.commentContent = cmContentEl.value;
  /* 文档正文 / 管理 / 分享 / 评论 / 分类 / 模板 */
  var dbModeEl = field("[data-ai-doc-body-mode]"); if(dbModeEl) draft.docBodyMode = dbModeEl.value;
  var dbEl = field("[data-ai-doc-body]"); if(dbEl) draft.content = dbEl.value;
  var mdActEl = field("[data-ai-md-action]"); if(mdActEl) draft.docAction = mdActEl.value;
  var mdStatusEl = field("[data-ai-md-status]"); if(mdStatusEl) draft.docStatus = mdStatusEl.value;
  var mdCopyEl = field("[data-ai-md-copy-title]"); if(mdCopyEl) draft.docCopyTitle = mdCopyEl.value;
  var mdProjEl = field("[data-ai-md-project]");
  if(mdProjEl){
    draft.docMoveProjectId = mdProjEl.value;
    draft.docMoveProjectName = mdProjEl.value ? ownerLabel(draft.docMoveProjectOptions, mdProjEl.value) : "";
  }
  var mdHistEl = field("[data-ai-md-history]");
  if(mdHistEl){
    draft.docHistoryId = mdHistEl.value;
    draft.docHistoryTitle = mdHistEl.value ? ownerLabel(draft.docHistoryCandidates, mdHistEl.value) : "";
  }
  var mdPosEl = field("[data-ai-md-position]"); if(mdPosEl) draft.docOrderPosition = mdPosEl.value;
  var mdAnchorEl = field("[data-ai-md-anchor]");
  if(mdAnchorEl){
    draft.docOrderAnchorId = mdAnchorEl.value;
    draft.docOrderAnchorTitle = mdAnchorEl.value ? ownerLabel(draft.docOrderAnchorCandidates, mdAnchorEl.value) : "";
  }
  var dsActEl = field("[data-ai-ds-action]"); if(dsActEl) draft.shareAction = dsActEl.value;
  var dsDaysEl = field("[data-ai-ds-days]");
  if(dsDaysEl) draft.shareDays = dsDaysEl.value === "" ? null : Number(dsDaysEl.value);
  var dsCopyEl = field("[data-ai-ds-allow-copy]"); if(dsCopyEl) draft.shareAllowCopy = !!dsCopyEl.checked;
  var dsWmEl = field("[data-ai-ds-watermark]"); if(dsWmEl) draft.shareWatermark = dsWmEl.value;
  var dsMaxEl = field("[data-ai-ds-max-visits]");
  if(dsMaxEl) draft.shareMaxVisits = dsMaxEl.value === "" ? null : Number(dsMaxEl.value);
  var dsScopeEl = field("[data-ai-ds-scope]"); if(dsScopeEl) draft.shareNotifyScope = dsScopeEl.value;
  var dsNoteEl = field("[data-ai-ds-note]"); if(dsNoteEl) draft.shareNote = dsNoteEl.value;
  var dcActEl = field("[data-ai-dc-action]"); if(dcActEl) draft.docCommentAction = dcActEl.value;
  var dcSelEl = field("[data-ai-dc-comment]"); if(dcSelEl) draft.docCommentId = dcSelEl.value;
  var dcContentEl = field("[data-ai-dc-content]"); if(dcContentEl) draft.docCommentContent = dcContentEl.value;
  var dcEmojiEl = field("[data-ai-dc-emoji]"); if(dcEmojiEl) draft.docEmoji = dcEmojiEl.value;
  var dcatActEl = field("[data-ai-dcat-action]"); if(dcatActEl) draft.docCategoryAction = dcatActEl.value;
  var dcatTargetEl = field("[data-ai-dcat-target]");
  if(dcatTargetEl){
    draft.docCategoryTargetId = dcatTargetEl.value;
    draft.docCategoryTargetName = dcatTargetEl.value ? ownerLabel(draft.docCategoryOptions, dcatTargetEl.value) : "";
  }
  var dcatNameEl = field("[data-ai-dcat-name]"); if(dcatNameEl) draft.docCategoryNameValue = dcatNameEl.value;
  var dcatParentEl = field("[data-ai-dcat-parent]"); if(dcatParentEl) draft.docCategoryParentId = dcatParentEl.value;
  var dcatVisEl = field("[data-ai-dcat-visibility]"); if(dcatVisEl) draft.docCategoryVisibility = dcatVisEl.value;
  var dtplActEl = field("[data-ai-dtpl-action]"); if(dtplActEl) draft.docTemplateAction = dtplActEl.value;
  var dtplTargetEl = field("[data-ai-dtpl-target]");
  if(dtplTargetEl){
    draft.docTemplateId = dtplTargetEl.value;
    draft.docTemplateName = dtplTargetEl.value ? ownerLabel(draft.docTemplateCandidates, dtplTargetEl.value) : "";
  }
  var dtplNameEl = field("[data-ai-dtpl-name]"); if(dtplNameEl) draft.docTemplateName = dtplNameEl.value;
  var dtplTypeEl = field("[data-ai-dtpl-type]"); if(dtplTypeEl) draft.docTemplateType = dtplTypeEl.value;
  var dtplFormatEl = field("[data-ai-dtpl-format]"); if(dtplFormatEl) draft.docTemplateFormat = dtplFormatEl.value;
  var dtplContentEl = field("[data-ai-dtpl-content]"); if(dtplContentEl) draft.docTemplateContent = dtplContentEl.value;
  /* 批次5：用例 / 测试计划 / 用例集 / 目录 / 评论 */
  var mngReqEl = field("[data-ai-mng-req]"); if(mngReqEl) draft.reqId = mngReqEl.value;
  var mtcActEl = field("[data-ai-mtc-action]"); if(mtcActEl) draft.caseAction = mtcActEl.value;
  var mtcCaseEl = field("[data-ai-mtc-case]");
  if(mtcCaseEl){
    draft.caseId = mtcCaseEl.value;
    draft.caseTitle = mtcCaseEl.value ? ownerLabel(draft.caseCandidates, mtcCaseEl.value) : "";
  }
  var mtcTargetsEl = field("[data-ai-mtc-targets]");
  if(mtcTargetsEl){
    draft.caseTargetIds = selectedValues(mtcTargetsEl);
    draft.caseTargetTitles = draft.caseTargetIds.map(function(id){ return ownerLabel(draft.caseCandidates, id); });
  }
  var mtcPrioEl = field("[data-ai-mtc-priority]"); if(mtcPrioEl) draft.priority = mtcPrioEl.value;
  var mtcModuleEl = field("[data-ai-mtc-module]");
  if(mtcModuleEl){
    draft.caseMoveModuleId = mtcModuleEl.value;
    draft.caseMoveModuleName = mtcModuleEl.value ? ownerLabel(draft.caseModuleOptions, mtcModuleEl.value) : "";
  }
  var mtcPosEl = field("[data-ai-mtc-position]"); if(mtcPosEl) draft.caseOrderPosition = mtcPosEl.value;
  var mtpActEl = field("[data-ai-mtp-action]"); if(mtpActEl) draft.planAction = mtpActEl.value;
  var mtpPlanEl = field("[data-ai-mtp-plan]");
  if(mtpPlanEl){
    draft.planId = mtpPlanEl.value;
    draft.planTitle = mtpPlanEl.value ? ownerLabel(draft.planCandidates, mtpPlanEl.value) : "";
  }
  var mtpTargetsEl = field("[data-ai-mtp-targets]");
  if(mtpTargetsEl){
    draft.planTargetIds = selectedValues(mtpTargetsEl);
    draft.planTargetTitles = draft.planTargetIds.map(function(id){ return ownerLabel(draft.planCandidates, id); });
  }
  var mtpStatusEl = field("[data-ai-mtp-status]"); if(mtpStatusEl) draft.planBatchStatus = mtpStatusEl.value;
  var mtpReasonEl = field("[data-ai-mtp-reason]"); if(mtpReasonEl) draft.planBatchReason = mtpReasonEl.value;
  var mtpVersionEl = field("[data-ai-mtp-version]");
  if(mtpVersionEl){
    draft.planBatchVersionId = mtpVersionEl.value;
    draft.planBatchVersionName = mtpVersionEl.value ? ownerLabel(draft.planBatchVersionOptions, mtpVersionEl.value) : "";
  }
  var mtpTitleEl = field("[data-ai-mtp-title]"); if(mtpTitleEl) draft.title = mtpTitleEl.value;
  var mtpStartEl = field("[data-ai-mtp-start]"); if(mtpStartEl) draft.plannedStart = mtpStartEl.value || null;
  var mtpEndEl = field("[data-ai-mtp-end]"); if(mtpEndEl) draft.plannedEnd = mtpEndEl.value || null;
  var mtpOwnerEl = field("[data-ai-mtp-owner]");
  if(mtpOwnerEl){
    draft.ownerUserId = mtpOwnerEl.value;
    draft.ownerName = mtpOwnerEl.value ? ownerLabel(draft.ownerOptions, mtpOwnerEl.value) : "";
  }
  var mtpNoteEl = field("[data-ai-mtp-note]"); if(mtpNoteEl) draft.note = mtpNoteEl.value;
  var mtpRequiredEl = field("[data-ai-mtp-required]");
  if(mtpRequiredEl) draft.planRequired = mtpRequiredEl.value === "" ? null : mtpRequiredEl.value === "true";
  var mtpRequiredChk = field("[data-ai-mtp-required-check]");
  if(mtpRequiredChk) draft.planRequired = !!mtpRequiredChk.checked;
  var mtpCasesEl = field("[data-ai-mtp-cases]");
  if(mtpCasesEl){
    draft.planCaseIds = selectedValues(mtpCasesEl);
    draft.planCaseTitles = draft.planCaseIds.map(function(id){ return ownerLabel(draft.planCaseCandidates, id); });
  }
  var mcsActEl = field("[data-ai-mcs-action]"); if(mcsActEl) draft.caseSetAction = mcsActEl.value;
  var mcsSetEl = field("[data-ai-mcs-set]");
  if(mcsSetEl){
    draft.caseSetId = mcsSetEl.value;
    draft.caseSetCurrentName = mcsSetEl.value ? ownerLabel(draft.caseSetCandidates, mcsSetEl.value) : "";
  }
  var mcsNameEl = field("[data-ai-mcs-name]"); if(mcsNameEl) draft.caseSetName = mcsNameEl.value;
  var mcsVisEl = field("[data-ai-mcs-visibility]"); if(mcsVisEl) draft.caseSetVisibility = mcsVisEl.value;
  var mcsParentEl = field("[data-ai-mcs-parent]");
  if(mcsParentEl){
    draft.caseSetParentId = mcsParentEl.value;
    draft.caseSetParentName = mcsParentEl.value ? ownerLabel(draft.caseSetParentOptions, mcsParentEl.value) : "";
  }
  var mcsNoteEl = field("[data-ai-mcs-note]"); if(mcsNoteEl) draft.caseSetNote = mcsNoteEl.value;
  var mcsPosEl = field("[data-ai-mcs-position]"); if(mcsPosEl) draft.caseModuleOrderPosition = mcsPosEl.value;
  var mcsCasesEl = field("[data-ai-mcs-cases]");
  if(mcsCasesEl){
    draft.caseTargetIds = selectedValues(mcsCasesEl);
    draft.caseTargetTitles = draft.caseTargetIds.map(function(id){ return ownerLabel(draft.caseCandidates, id); });
  }
  var mtmActEl = field("[data-ai-mtm-action]"); if(mtmActEl) draft.caseModuleAction = mtmActEl.value;
  var mtmNodeEl = field("[data-ai-mtm-node]");
  if(mtmNodeEl){
    draft.caseModuleNodeId = mtmNodeEl.value;
    draft.caseModuleNodeName = mtmNodeEl.value ? ownerLabel(draft.caseModuleCandidates, mtmNodeEl.value) : "";
  }
  var mtmNameEl = field("[data-ai-mtm-name]"); if(mtmNameEl) draft.title = mtmNameEl.value;
  var mtmParentEl = field("[data-ai-mtm-parent]");
  if(mtmParentEl){
    draft.caseModuleParentId = mtmParentEl.value;
    draft.caseModuleParentName = mtmParentEl.value ? ownerLabel(draft.caseModuleOptions, mtmParentEl.value) : "";
  }
  var mtmTargetEl = field("[data-ai-mtm-target]");
  if(mtmTargetEl){
    draft.caseModuleTargetId = mtmTargetEl.value;
    draft.caseModuleTargetName = mtmTargetEl.value ? ownerLabel(draft.caseModuleOptions, mtmTargetEl.value) : "";
  }
  var mtmPosEl = field("[data-ai-mtm-position]"); if(mtmPosEl) draft.caseModuleOrderPosition = mtmPosEl.value;
  var mccCaseEl = field("[data-ai-mcc-case]");
  if(mccCaseEl){
    draft.caseId = mccCaseEl.value;
    draft.caseTitle = mccCaseEl.value ? ownerLabel(draft.caseCandidates, mccCaseEl.value) : "";
  }
  var mccActEl = field("[data-ai-mcc-action]"); if(mccActEl) draft.caseCommentAction = mccActEl.value;
  var mccContentEl = field("[data-ai-mcc-content]"); if(mccContentEl) draft.content = mccContentEl.value;
  var mccCommentEl = field("[data-ai-mcc-comment]");
  if(mccCommentEl){
    draft.caseCommentId = mccCommentEl.value;
    draft.caseCommentPreview = mccCommentEl.value ? ownerLabel(draft.caseCommentCandidates, mccCommentEl.value) : "";
  }
  /* 批次6：版本人员 / 评论 / 文档挂载 / 提测 / 交付说明 / 计划分享 */
  var vcVersionEl = field("[data-ai-vc-version]");
  if(vcVersionEl){
    draft.versionId = vcVersionEl.value;
    draft.versionTitle = vcVersionEl.value ? ownerLabel(draft.versionCandidates, vcVersionEl.value) : "";
  }
  var vmmActEl = field("[data-ai-vmm-action]"); if(vmmActEl) draft.versionMemberAction = vmmActEl.value;
  var vmmMemberEl = field("[data-ai-vmm-member]");
  if(vmmMemberEl){
    draft.versionMemberId = vmmMemberEl.value;
    draft.versionMemberName = vmmMemberEl.value ? ownerLabel(draft.versionMemberOptions, vmmMemberEl.value) : "";
  }
  var vccActEl = field("[data-ai-vcc-action]"); if(vccActEl) draft.versionCommentAction = vccActEl.value;
  var vccContentEl = field("[data-ai-vcc-content]"); if(vccContentEl) draft.content = vccContentEl.value;
  var vccCommentEl = field("[data-ai-vcc-comment]");
  if(vccCommentEl){
    draft.versionCommentId = vccCommentEl.value;
    draft.versionCommentPreview = vccCommentEl.value
      ? ownerLabel(draft.versionCommentCandidates, vccCommentEl.value) : "";
  }
  var vdcActEl = field("[data-ai-vdc-action]"); if(vdcActEl) draft.versionDocAction = vdcActEl.value;
  var vdcDocEl = field("[data-ai-vdc-doc]");
  if(vdcDocEl){
    draft.versionDocId = vdcDocEl.value;
    draft.versionDocTitle = vdcDocEl.value ? ownerLabel(draft.versionDocCandidates, vdcDocEl.value) : "";
  }
  var vtsEl = field("[data-ai-vts-submission]");
  if(vtsEl){
    draft.versionSubmissionId = vtsEl.value;
    var sub = (draft.versionSubmissionOptions || []).filter(function(o){ return o.value === vtsEl.value; })[0];
    draft.versionSubmissionRound = sub && sub.round != null ? sub.round : null;
    draft.versionSubmissionRecipientCount = sub ? sub.recipientCount : null;
    draft.versionSubmissionReceivedCount = sub ? sub.receivedCount : null;
  }
  var dlnActEl = field("[data-ai-dln-action]"); if(dlnActEl) draft.deliveryNoteAction = dlnActEl.value;
  var dlnToneEl = field("[data-ai-dln-tone]");
  if(dlnToneEl && (dlnToneEl.value || draft.deliveryNoteAction === "save")) draft.deliveryNoteTone = dlnToneEl.value;
  var dlnAudEl = field("[data-ai-dln-audience]"); if(dlnAudEl) draft.deliveryNoteAudience = dlnAudEl.value;
  var dlnSupEl = field("[data-ai-dln-support]"); if(dlnSupEl) draft.deliveryNoteSupportContact = dlnSupEl.value;
  var dlnSumEl = field("[data-ai-dln-summary]"); if(dlnSumEl) draft.deliveryNoteSummary = dlnSumEl.value;
  var dlnAccEl = field("[data-ai-dln-acceptance]"); if(dlnAccEl) draft.deliveryNoteAcceptance = dlnAccEl.value;
  var dlnNoteEl = field("[data-ai-dln-note]"); if(dlnNoteEl) draft.deliveryNoteNote = dlnNoteEl.value;
  var dlnSnapEl = field("[data-ai-dln-snapshot]");
  if(dlnSnapEl){
    draft.deliveryNoteSnapshotId = dlnSnapEl.value;
    var snap = (draft.deliveryNoteSnapshotOptions || []).filter(function(o){ return o.value === dlnSnapEl.value; })[0];
    draft.deliveryNoteDocNo = snap ? snap.docNo : "";
  }
  var dlnDaysEl = field("[data-ai-dln-days]");
  if(dlnDaysEl) draft.deliveryShareDays = dlnDaysEl.value === "" ? null : Number(dlnDaysEl.value);
  var dlnWmEl = field("[data-ai-dln-watermark]"); if(dlnWmEl) draft.deliveryShareWatermark = dlnWmEl.value;
  var dlnDlEl = field("[data-ai-dln-download]"); if(dlnDlEl) draft.deliveryShareAllowDownload = !!dlnDlEl.checked;
  var rpsPlanEl = field("[data-ai-rps-plan]");
  if(rpsPlanEl){ draft.planId = rpsPlanEl.value; }
  var rpsActEl = field("[data-ai-rps-action]"); if(rpsActEl) draft.planShareAction = rpsActEl.value;
  /* demand_action：冻结的预计恢复日期 / 暂缓的复核日期 */
  var holdUntilEl = field("[data-ai-hold-until]"); if(holdUntilEl) draft.demandHoldUntil = holdUntilEl.value;
  var decisionDueEl = field("[data-ai-decision-due]"); if(decisionDueEl) draft.demandDecisionDueDate = decisionDueEl.value;
  /* update_task：预估工时按小时输入，转换为分钟回传 */
  var estEl = field("[data-ai-update-estimate]");
  if(estEl) draft.taskEstimateMinutes = estEl.value === "" ? null : Math.max(0, Math.round(Number(estEl.value) * 60));
  var testEstEl = field("[data-ai-update-test-estimate]");
  if(testEstEl) draft.taskTestEstimateMinutes = testEstEl.value === "" ? null : Math.max(0, Math.round(Number(testEstEl.value) * 60));
  /* 批次7：分支管理 / 里程碑动作 / 分类删除排序 / 依赖管理 */
  var mbActEl = field("[data-ai-mb-action]"); if(mbActEl) draft.branchAction = mbActEl.value;
  var mbReqEl = field("[data-ai-mb-req]"); if(mbReqEl) draft.reqId = mbReqEl.value;
  var mbNameEl = field("[data-ai-mb-name]"); if(mbNameEl) draft.branchName = mbNameEl.value;
  var mbStatusEl = field("[data-ai-mb-status]"); if(mbStatusEl) draft.branchStatus = mbStatusEl.value;
  var mbTargetEl = field("[data-ai-mb-target]"); if(mbTargetEl) draft.branchTargetBranch = mbTargetEl.value;
  var mbNoteEl = field("[data-ai-mb-note]"); if(mbNoteEl) draft.branchNote = mbNoteEl.value;
  var mbRemoteEl = field("[data-ai-mb-remote]"); if(mbRemoteEl) draft.branchDeleteRemote = !!mbRemoteEl.checked;
  var mbBranchEl = field("[data-ai-mb-branch]");
  if(mbBranchEl){
    draft.branchId = mbBranchEl.value;
    draft.branchTitle = mbBranchEl.value ? ownerLabel(draft.branchCandidates, mbBranchEl.value) : "";
  }
  var mlaPickEl = field("[data-ai-mla-pick]");
  if(mlaPickEl){
    draft.milestoneId = mlaPickEl.value;
    if(mlaPickEl.value && !draft.milestoneName) draft.milestoneName = ownerLabel(draft.milestoneCandidates, mlaPickEl.value);
  }
  var mlaActEl = field("[data-ai-mla-action]"); if(mlaActEl) draft.milestoneAction = mlaActEl.value;
  var mlaDateEl = field("[data-ai-mla-date]"); if(mlaDateEl) draft.milestoneTargetDate = mlaDateEl.value;
  var mlaReasonEl = field("[data-ai-mla-reason]"); if(mlaReasonEl) draft.milestoneReason = mlaReasonEl.value;
  var mlaNoteEl = field("[data-ai-mla-note]"); if(mlaNoteEl) draft.note = mlaNoteEl.value;
  var mcxActEl = field("[data-ai-mcx-action]"); if(mcxActEl) draft.categoryAction = mcxActEl.value;
  var mcxTargetEl = field("[data-ai-mcx-target]");
  if(mcxTargetEl){
    draft.categoryTargetId = mcxTargetEl.value;
    draft.categoryTargetName = mcxTargetEl.value ? ownerLabel(draft.categoryTargetOptions, mcxTargetEl.value) : "";
  }
  var mcxMoveEl = field("[data-ai-mcx-move]");
  if(mcxMoveEl){
    draft.categoryMoveTargetId = mcxMoveEl.value;
    draft.categoryMoveTargetName = mcxMoveEl.value ? ownerLabel(draft.categoryMoveTargetOptions, mcxMoveEl.value) : "";
  }
  var mcxPositionEl = field("[data-ai-mcx-position]"); if(mcxPositionEl) draft.categoryOrderPosition = mcxPositionEl.value;
  var mcxAnchorEl = field("[data-ai-mcx-anchor]");
  if(mcxAnchorEl){
    draft.categoryOrderAnchorId = mcxAnchorEl.value;
    draft.categoryOrderAnchorName = mcxAnchorEl.value ? ownerLabel(draft.categoryOrderAnchorOptions, mcxAnchorEl.value) : "";
  }
  var mdepActEl = field("[data-ai-mdep-action]"); if(mdepActEl) draft.dependencyAction = mdepActEl.value;
  /* 批次8：项目 / 项目集 / 看板列 / 流转矩阵 */
  var pjActEl = field("[data-ai-pj-action]"); if(pjActEl) draft.projectAction = pjActEl.value;
  var pjProjectEl = field("[data-ai-pj-project]");
  if(pjProjectEl){
    draft.projectId = pjProjectEl.value;
    draft.projectTitle = pjProjectEl.value ? ownerLabel(draft.projectCandidates, pjProjectEl.value) : "";
    draft.projectArchived = null;
  }
  var pjNameEl = field("[data-ai-pj-name]"); if(pjNameEl) draft.projectNameValue = pjNameEl.value;
  var pjDescEl = field("[data-ai-pj-desc]"); if(pjDescEl) draft.projectDescription = pjDescEl.value;
  var pjObjEl = field("[data-ai-pj-objective]"); if(pjObjEl) draft.projectObjective = pjObjEl.value;
  var pjOwnerEl = field("[data-ai-pj-owner]");
  if(pjOwnerEl){ draft.projectOwnerUserId = pjOwnerEl.value; draft.ownerUserId = pjOwnerEl.value; }
  var pjStatusEl = field("[data-ai-pj-status]"); if(pjStatusEl) draft.projectStatus = pjStatusEl.value;
  var pjTemplateEl = field("[data-ai-pj-template]"); if(pjTemplateEl) draft.projectTemplate = pjTemplateEl.value;
  var pjStartEl = field("[data-ai-pj-start]"); if(pjStartEl) draft.projectPlannedStart = pjStartEl.value;
  var pjEndEl = field("[data-ai-pj-end]"); if(pjEndEl) draft.projectPlannedEnd = pjEndEl.value;
  var pjConfirmEl = field("[data-ai-pj-confirm]"); if(pjConfirmEl) draft.projectDeleteConfirm = pjConfirmEl.value;
  var pjFirstEl = field("[data-ai-pj-first-release]");
  if(pjFirstEl) draft.projectFirstReleaseDate = pjFirstEl.value;
  var pjSetEl = field("[data-ai-pj-set]");
  if(pjSetEl){
    if(pjSetEl.value === "__keep__"){
      draft.projectSetTouched = false; draft.projectSetId = ""; draft.projectSetName = "";
    } else if(pjSetEl.value === "__none__"){
      draft.projectSetTouched = true; draft.projectSetId = ""; draft.projectSetName = "未分组";
    } else if(pjSetEl.value){
      draft.projectSetTouched = true; draft.projectSetId = pjSetEl.value;
      draft.projectSetName = ownerLabel(draft.projectSetOptions, pjSetEl.value);
    }
  }
  var pjPosEl = field("[data-ai-pj-position]"); if(pjPosEl) draft.projectOrderPosition = pjPosEl.value;
  var pjAnchorEl = field("[data-ai-pj-anchor]");
  if(pjAnchorEl){
    draft.projectOrderAnchorId = pjAnchorEl.value;
    draft.projectOrderAnchorName = pjAnchorEl.value
      ? ownerLabel(draft.projectOrderAnchorCandidates, pjAnchorEl.value) : "";
  }
  var psetActEl = field("[data-ai-pset-action]"); if(psetActEl) draft.setAction = psetActEl.value;
  var psetTargetEl = field("[data-ai-pset-target]");
  if(psetTargetEl){
    draft.setId = psetTargetEl.value;
    draft.setName = psetTargetEl.value ? ownerLabel(draft.setCandidates, psetTargetEl.value) : "";
  }
  var psetNameEl = field("[data-ai-pset-name]"); if(psetNameEl) draft.setNameValue = psetNameEl.value;
  var psetDescEl = field("[data-ai-pset-desc]"); if(psetDescEl) draft.setDescription = psetDescEl.value;
  var psetOwnerEl = field("[data-ai-pset-owner]");
  if(psetOwnerEl){ draft.setOwnerUserId = psetOwnerEl.value; draft.ownerUserId = psetOwnerEl.value; }
  var psetStatusEl = field("[data-ai-pset-status]"); if(psetStatusEl) draft.setStatus = psetStatusEl.value;
  var psetColorEl = field("[data-ai-pset-color]"); if(psetColorEl) draft.setColor = psetColorEl.value;
  var psetStartEl = field("[data-ai-pset-start]"); if(psetStartEl) draft.setPlannedStart = psetStartEl.value;
  var psetEndEl = field("[data-ai-pset-end]"); if(psetEndEl) draft.setPlannedEnd = psetEndEl.value;
  var psetPosEl = field("[data-ai-pset-position]"); if(psetPosEl) draft.setOrderPosition = psetPosEl.value;
  var psetAnchorEl = field("[data-ai-pset-anchor]");
  if(psetAnchorEl){
    draft.setOrderAnchorId = psetAnchorEl.value;
    draft.setOrderAnchorName = psetAnchorEl.value
      ? ownerLabel(draft.setOrderAnchorCandidates, psetAnchorEl.value) : "";
  }
  var colActEl = field("[data-ai-col-action]"); if(colActEl) draft.columnAction = colActEl.value;
  var colColumnEl = field("[data-ai-col-column]");
  if(colColumnEl){
    draft.columnId = colColumnEl.value;
    draft.columnCurrentName = colColumnEl.value ? ownerLabel(draft.columnCandidates, colColumnEl.value) : "";
  }
  var colNameEl = field("[data-ai-col-name]"); if(colNameEl) draft.columnNameValue = colNameEl.value;
  var colColorEl = field("[data-ai-col-color]"); if(colColorEl) draft.columnColor = colColorEl.value;
  var colRuleEl = field("[data-ai-col-rule]"); if(colRuleEl) draft.columnRule = colRuleEl.value;
  var colPosEl = field("[data-ai-col-position]"); if(colPosEl) draft.columnOrderPosition = colPosEl.value;
  var colAnchorEl = field("[data-ai-col-anchor]");
  if(colAnchorEl){
    draft.columnOrderAnchorId = colAnchorEl.value;
    draft.columnOrderAnchorName = colAnchorEl.value
      ? ownerLabel(draft.columnOrderAnchorCandidates, colAnchorEl.value) : "";
  }
  var trActEl = field("[data-ai-tr-action]"); if(trActEl) draft.transitionAction = trActEl.value;
  var trFromEl = field("[data-ai-tr-from]");
  if(trFromEl){
    draft.transitionFromId = trFromEl.value;
    draft.transitionFromName = trFromEl.value ? ownerLabel(draft.transitionFromOptions, trFromEl.value) : "";
  }
  var trToEl = field("[data-ai-tr-to]");
  if(trToEl){
    draft.transitionToId = trToEl.value;
    draft.transitionToName = trToEl.value ? ownerLabel(draft.transitionToOptions, trToEl.value) : "";
  }
  var trRuleEl = field("[data-ai-tr-rule]"); if(trRuleEl) draft.transitionRule = trRuleEl.value;
  var memActEl = field("[data-ai-mem-action]"); if(memActEl) draft.memberAction = memActEl.value;
  var memUserEl = field("[data-ai-mem-user]");
  if(memUserEl){
    draft.memberUserId = memUserEl.value;
    draft.memberName = memUserEl.value
      ? ownerLabel(draft.memberCandidates, memUserEl.value).replace(/（.*$/, "") : "";
  }
  var memRoleEl = field("[data-ai-mem-role]"); if(memRoleEl) draft.memberRole = memRoleEl.value;
  var memValueEl = field("[data-ai-mem-value]");
  if(memValueEl){
    var mv = memValueEl.value;
    if(draft.memberAction === "department") draft.memberDepartment = mv;
    else if(draft.memberAction === "company") draft.memberCompany = mv;
    else if(draft.memberAction === "job_title") draft.memberJobTitle = mv;
  }
  var memConfirmEl = field("[data-ai-mem-confirm]"); if(memConfirmEl) draft.memberDeleteConfirm = memConfirmEl.value;
  var invActEl = field("[data-ai-invite-action]"); if(invActEl) draft.inviteAction = invActEl.value;
  var invEmailEl = field("[data-ai-invite-email]"); if(invEmailEl) draft.inviteEmail = invEmailEl.value;
  var invTargetEl = field("[data-ai-invite-target]");
  if(invTargetEl){
    draft.inviteTargetId = invTargetEl.value;
    draft.inviteTargetName = invTargetEl.value
      ? ownerLabel(draft.inviteCandidates, invTargetEl.value) : "";
  }
  Array.prototype.slice.call(els.draftSlot.querySelectorAll("[data-ai-invite-access]")).forEach(function(el){
    var idx = parseInt(el.getAttribute("data-idx"), 10);
    if(idx >= 0){
      if(!draft.inviteGrantAccesses) draft.inviteGrantAccesses = [];
      draft.inviteGrantAccesses[idx] = el.value;
    }
  });
  var spActEl = field("[data-ai-space-action]"); if(spActEl) draft.spaceAction = spActEl.value;
  var spNameEl = field("[data-ai-space-name]"); if(spNameEl) draft.spaceName = spNameEl.value;
  var spConfirmEl = field("[data-ai-space-confirm]"); if(spConfirmEl) draft.spaceDeleteConfirm = spConfirmEl.value;
  var polActEl = field("[data-ai-policy-action]"); if(polActEl) draft.policyAction = polActEl.value;
  var polTierEl = field("[data-ai-policy-tier]");
  if(polTierEl) draft.policyTier = polTierEl.value;
  var scopeEls = els.draftSlot.querySelectorAll("[data-ai-policy-scope]");
  if(scopeEls.length){
    draft.policyScopes = Array.prototype.slice.call(scopeEls).filter(function(el){
      return el.checked;
    }).map(function(el){ return el.value; });
  }
  /* 勾选框属于哪个档位由渲染时打标，避免 change 前 input 先到、按新档位值误读旧勾选 */
  var capsBox = field("[data-ai-policy-caps-tier]");
  var capEls = els.draftSlot.querySelectorAll("[data-ai-policy-cap]");
  if(capsBox && capEls.length){
    var capTier = capsBox.getAttribute("data-ai-policy-caps-tier") || "write";
    var picked = Array.prototype.slice.call(capEls).filter(function(el){
      return el.checked;
    }).map(function(el){ return el.value; });
    /* 写入档必须保留「编辑工作项」，与后端校验保持一致 */
    if(capTier === "write" && picked.indexOf("edit_workitem") < 0) picked.push("edit_workitem");
    if(capTier === "test") draft.policyTestCaps = picked;
    else draft.policyWriteCaps = picked;
  }
  var polKindEl = field("[data-ai-policy-label-kind]"); if(polKindEl) draft.policyLabelKind = polKindEl.value;
  var polLabelActEl = field("[data-ai-policy-label-action]");
  if(polLabelActEl) draft.policyLabelAction = polLabelActEl.value;
  var polValuesEl = field("[data-ai-policy-label-values]");
  if(polValuesEl){
    draft.policyLabelValues = polValuesEl.value.split(/[,，、;；\n]/).map(function(s){
      return s.trim();
    }).filter(function(s){ return !!s; });
  }
  /* 批次8：个人资料 / 通知偏好 / 计时 / 自动化 / 催办 / 推送 / 甘特分享 */
  var profNameEl = field("[data-ai-profile-name]");
  if(profNameEl) draft.profileDisplayName = profNameEl.value;
  var profEmailEl = field("[data-ai-profile-email]");
  if(profEmailEl && profEmailEl.getAttribute("data-profile-touched") === "1"){
    draft.profileEmail = profEmailEl.value;
  }
  var npEventEl = field("[data-ai-np-event]"); if(npEventEl) draft.notifyPrefEventType = npEventEl.value;
  var npInAppEl = field("[data-ai-np-inapp]"); if(npInAppEl) draft.notifyPrefInApp = !!npInAppEl.checked;
  var npEmailEl = field("[data-ai-np-email]"); if(npEmailEl) draft.notifyPrefEmail = !!npEmailEl.checked;
  var npWecomEl = field("[data-ai-np-wecom]"); if(npWecomEl) draft.notifyPrefWecom = !!npWecomEl.checked;
  if(draft.action === "manage_notification_prefs" && draft.notifyPrefEventType === "scheduled_reminder"){
    draft.notifyPrefInApp = true;
  }
  var workStartEl = field("[data-ai-work-start]");
  if(workStartEl) draft.workStartHour = workStartEl.value === "" ? null : Number(workStartEl.value);
  var workEndEl = field("[data-ai-work-end]");
  if(workEndEl) draft.workEndHour = workEndEl.value === "" ? null : Number(workEndEl.value);
  var workMaxEl = field("[data-ai-work-max]");
  if(workMaxEl) draft.workMaxHours = workMaxEl.value === "" ? null : Number(workMaxEl.value);
  var autoActionEl = field("[data-ai-auto-action]"); if(autoActionEl) draft.automationAction = autoActionEl.value;
  var autoRuleEls = els.draftSlot.querySelectorAll("[data-ai-auto-rule]");
  if(autoRuleEls.length){
    var autoMap = {};
    Array.prototype.slice.call(autoRuleEls).forEach(function(el){ autoMap[el.value] = !!el.checked; });
    draft.automationRules = autoMap;
  }
  var autoDaysEl = field("[data-ai-auto-days]");
  if(autoDaysEl) draft.automationOverdueDays = autoDaysEl.value === "" ? null : Number(autoDaysEl.value);
  var reportTypeEl = field("[data-ai-report-type]"); if(reportTypeEl) draft.reportType = reportTypeEl.value;
  var reportEnabledEl = field("[data-ai-report-enabled]");
  if(reportEnabledEl) draft.reportEnabled = !!reportEnabledEl.checked;
  var reportChannelsEl = field("[data-ai-report-channels]");
  if(reportChannelsEl) draft.reportChannels = reportChannelsEl.value;
  var reportWeekdayEl = field("[data-ai-report-weekday]");
  if(reportWeekdayEl) draft.reportWeekday = reportWeekdayEl.value === "" ? null : Number(reportWeekdayEl.value);
  var reportHourEl = field("[data-ai-report-hour]");
  if(reportHourEl) draft.reportSendHour = reportHourEl.value === "" ? null : Number(reportHourEl.value);
  var reportVersionEl = field("[data-ai-report-version]");
  if(reportVersionEl){
    draft.reportVersionId = reportVersionEl.value;
    draft.reportVersionTitle = reportVersionEl.value
      ? ownerLabel(draft.reportVersionCandidates, reportVersionEl.value) : "";
  }
  var notifyEnabledEl = field("[data-ai-notify-enabled]");
  if(notifyEnabledEl) draft.notifyEnabled = !!notifyEnabledEl.checked;
  var notifyInAppEl = field("[data-ai-notify-inapp]");
  if(notifyInAppEl) draft.notifyInAppEnabled = !!notifyInAppEl.checked;
  var notifyChannelEl = field("[data-ai-notify-channel]");
  if(notifyChannelEl) draft.notifyChannel = notifyChannelEl.value;
  var gshareActionEl = field("[data-ai-gshare-action]");
  if(gshareActionEl) draft.ganttShareAction = gshareActionEl.value;
  /* 批次9：工作项转风险 / 甘特基线 / 分支人工判定 / 发布准备 */
  var rftKindEl = field("[data-ai-rft-kind]"); if(rftKindEl) draft.riskKind = rftKindEl.value;
  var rftTaskEl = field("[data-ai-rft-task]");
  if(rftTaskEl){ draft.taskId = rftTaskEl.value; draft.taskTitle = ownerLabel(draft.taskCandidates, rftTaskEl.value); }
  var gbActionEl = field("[data-ai-gb-action]"); if(gbActionEl) draft.baselineAction = gbActionEl.value;
  var boOutcomeEl = field("[data-ai-bo-outcome]"); if(boOutcomeEl) draft.branchOutcome = boOutcomeEl.value;
  var boCandEl = field("[data-ai-bo-candidate]");
  if(boCandEl){
    draft.branchOutcomeIds = boCandEl.value ? [boCandEl.value] : [];
    draft.branchOutcomeTitles = boCandEl.value
      ? [ownerLabel(draft.branchOutcomeCandidates, boCandEl.value)] : [];
  }
  var boReasonEl = field("[data-ai-bo-reason]"); if(boReasonEl) draft.branchOutcomeReason = boReasonEl.value;
  var boNoteEl = field("[data-ai-bo-note]"); if(boNoteEl) draft.branchOutcomeNote = boNoteEl.value;
  var prepPlanEl = field("[data-ai-prep-plan]");
  if(prepPlanEl && prepPlanEl.value){
    draft.releasePlanId = prepPlanEl.value;
    draft.releasePlanName = ownerLabel(draft.releasePlanCandidates, prepPlanEl.value);
  }
  var prepActEl = field("[data-ai-prep-action]"); if(prepActEl) draft.prepAction = prepActEl.value;
  var prepScopeEl = field("[data-ai-prep-scope]"); if(prepScopeEl) draft.prepScope = prepScopeEl.value;
  var prepTaskEl = field("[data-ai-prep-task]");
  if(prepTaskEl){ draft.prepTaskId = prepTaskEl.value; draft.prepTaskTitle = ownerLabel(draft.prepTaskCandidates, prepTaskEl.value); }
  var prepStateEl = field("[data-ai-prep-state]"); if(prepStateEl) draft.prepState = prepStateEl.value;
  var prepNoteEl = field("[data-ai-prep-note]"); if(prepNoteEl) draft.prepNote = prepNoteEl.value;
  var prepOnlyEl = field("[data-ai-prep-only-unconfirmed]");
  if(prepOnlyEl) draft.prepOnlyUnconfirmed = !!prepOnlyEl.checked;
  var prepChEls = els.draftSlot.querySelectorAll("[data-ai-prep-channel]");
  if(prepChEls.length){
    var prepChs = [];
    Array.prototype.slice.call(prepChEls).forEach(function(el){ if(el.checked) prepChs.push(el.value); });
    draft.prepChannels = prepChs;
  }
  /* 批次10：优先级显示配置 / 周补记 */
  var priActEl = field("[data-ai-pri-action]"); if(priActEl) draft.priorityAction = priActEl.value;
  var priCodeEl = field("[data-ai-pri-code]"); if(priCodeEl) draft.priorityCode = priCodeEl.value;
  var priNameEl = field("[data-ai-pri-name]"); if(priNameEl) draft.priorityName = priNameEl.value;
  var priColorEl = field("[data-ai-pri-color]"); if(priColorEl) draft.priorityColor = priColorEl.value;
  var cuActEl = field("[data-ai-cu-action]"); if(cuActEl) draft.catchupAction = cuActEl.value;
  var cuTargetEl = field("[data-ai-cu-target]");
  if(cuTargetEl){
    draft.catchupDraftKey = cuTargetEl.value;
    draft.catchupDraftTitle = cuTargetEl.value ? ownerLabel(draft.catchupDraftOptions, cuTargetEl.value) : "";
    if(cuTargetEl.value && cuTargetEl.value.indexOf("risk:") === 0) draft.catchupKind = "risk";
    else if(cuTargetEl.value) draft.catchupKind = "work";
  }
  var cuDecisionEl = field("[data-ai-cu-decision]"); if(cuDecisionEl) draft.catchupDecision = cuDecisionEl.value;
  var cuAnswerEl = field("[data-ai-cu-answer]"); if(cuAnswerEl) draft.catchupAnswer = cuAnswerEl.value;
  var cuTitleEl = field("[data-ai-cu-title]"); if(cuTitleEl) draft.catchupTitle = cuTitleEl.value;
  var cuNoteEl = field("[data-ai-cu-note]"); if(cuNoteEl) draft.catchupNote = cuNoteEl.value;
  var cuNoRiskEl = field("[data-ai-cu-no-other-risk]");
  if(cuNoRiskEl){
    draft.catchupNoOtherRiskValue = cuNoRiskEl.value === "true" ? true
      : (cuNoRiskEl.value === "false" ? false : null);
  }
  /* 缺口补齐：逐条勾选状态、可编辑标题与逐行负责人 */
  var dtSelects = els.draftSlot.querySelectorAll("[data-ai-demand-task-select]");
  var dtTitles = els.draftSlot.querySelectorAll("[data-ai-demand-task-title]");
  var dtOwners = els.draftSlot.querySelectorAll("[data-ai-demand-task-owner]");
  if(dtSelects.length || dtTitles.length || dtOwners.length){
    var dtChecks = {}, dtTitleMap = {}, dtOwnerMap = {};
    Array.prototype.slice.call(dtSelects).forEach(function(el){ dtChecks[el.value] = !!el.checked; });
    Array.prototype.slice.call(dtTitles).forEach(function(el){
      dtTitleMap[el.getAttribute("data-ai-demand-id") || ""] = el.value;
    });
    Array.prototype.slice.call(dtOwners).forEach(function(el){
      dtOwnerMap[el.getAttribute("data-ai-demand-id") || ""] = el.value;
    });
    (draft.demandTaskItems || []).forEach(function(it){
      if(Object.prototype.hasOwnProperty.call(dtChecks, it.demandId)) it.selected = dtChecks[it.demandId];
      if(Object.prototype.hasOwnProperty.call(dtTitleMap, it.demandId)) it.title = dtTitleMap[it.demandId];
      if(Object.prototype.hasOwnProperty.call(dtOwnerMap, it.demandId)){
        var nextOwner = dtOwnerMap[it.demandId] || "";
        if(nextOwner !== (it.ownerUserId || "")){
          it.ownerUserId = nextOwner;
          it.ownerName = nextOwner ? ownerLabel(draft.ownerOptions, nextOwner) : "";
          it.ownerReason = "";
        }
      }
    });
  }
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
  var demandTaskSel = e.target.closest("[data-ai-demand-task-select]");
  if(demandTaskSel){ readDraftInputs(); renderDraft(); return; }
  var demandTaskOwner = e.target.closest("[data-ai-demand-task-owner]");
  if(demandTaskOwner){ readDraftInputs(); renderDraft(); return; }
  var demandTaskOwnerAll = e.target.closest("[data-ai-demand-task-owner-all]");
  if(demandTaskOwnerAll){
    readDraftInputs();
    var bulkOwner = demandTaskOwnerAll.value || "";
    if(bulkOwner){
      var bulkName = ownerLabel(draft.ownerOptions, bulkOwner);
      (draft.demandTaskItems || []).forEach(function(it){
        if(it.disabledReason) return;
        it.ownerUserId = bulkOwner;
        it.ownerName = bulkName;
        it.ownerReason = "";
      });
    }
    renderDraft(); return;
  }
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
    if(draft.action === "milestone_action"){
      draft.milestoneId = ""; draft.milestoneName = ""; draft.milestoneCurrentStatusName = "";
      draft.milestoneTargetDate = ""; draft.milestoneRevision = null; draft.milestoneCandidates = [];
      if(draft.reqId) loadMilestoneOptions();
    }
    if(draft.action === "manage_category"){
      draft.categoryTargetId = ""; draft.categoryTargetName = "";
      draft.categoryMoveTargetId = ""; draft.categoryMoveTargetName = "";
      draft.categoryOrderAnchorId = ""; draft.categoryOrderAnchorName = "";
      draft.categoryTargetOptions = []; draft.categoryMoveTargetOptions = [];
      draft.categoryOrderAnchorOptions = []; draft.categorySiblingCount = null;
      if(draft.reqId) loadManageCategoryOptions();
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
    if(draft.action === "delete_risk" && draft.reqId) loadRiskOptions();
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
  /* 批次7：分支管理 / 里程碑动作 / 分类删除排序 / 依赖管理 */
  var mbActSel = e.target.closest("[data-ai-mb-action]");
  if(mbActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "branchAction" && m.field !== "branchId" && m.field !== "branchQuery" && m.field !== "name";
    });
    if(draft.branchAction !== "create") loadManageBranchOptions();
    renderDraft(); return;
  }
  var mbReqSel = e.target.closest("[data-ai-mb-req]");
  if(mbReqSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "reqId"; });
    renderDraft(); return;
  }
  var mbBranchSel = e.target.closest("[data-ai-mb-branch]");
  if(mbBranchSel){ pickManageBranch(mbBranchSel.value); return; }
  var mbRemoteChk = e.target.closest("[data-ai-mb-remote]");
  if(mbRemoteChk){ readDraftInputs(); syncDraftState(); return; }
  var mlaPickSel = e.target.closest("[data-ai-mla-pick]");
  if(mlaPickSel){ pickMilestoneAction(mlaPickSel.value); return; }
  var mlaActSel = e.target.closest("[data-ai-mla-action]");
  if(mlaActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "milestoneAction" && m.field !== "targetDate" && m.field !== "reason";
    });
    renderDraft(); return;
  }
  var mcxActSel = e.target.closest("[data-ai-mcx-action]");
  if(mcxActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "categoryAction" && m.field !== "categoryOrderPosition" && m.field !== "categoryOrderAnchorId";
    });
    if(draft.reqId) loadManageCategoryOptions();
    renderDraft(); return;
  }
  var mcxTargetSel = e.target.closest("[data-ai-mcx-target]");
  if(mcxTargetSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "categoryId"; });
    if(draft.reqId) loadManageCategoryOptions();
    renderDraft(); return;
  }
  var mcxMoveSel = e.target.closest("[data-ai-mcx-move]");
  if(mcxMoveSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "categoryMoveTargetId"; });
    renderDraft(); return;
  }
  var mcxPosSel = e.target.closest("[data-ai-mcx-position]");
  if(mcxPosSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "categoryOrderPosition" && m.field !== "categoryOrderAnchorId";
    });
    renderDraft(); return;
  }
  var mcxAnchorSel = e.target.closest("[data-ai-mcx-anchor]");
  if(mcxAnchorSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "categoryOrderAnchorId"; });
    renderDraft(); return;
  }
  var mdepActSel = e.target.closest("[data-ai-mdep-action]");
  if(mdepActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "dependencyAction" && m.field !== "dependencyId"; });
    renderDraft(); return;
  }
  /* 批次8：项目 / 项目集 / 看板列 / 流转矩阵 */
  var pjActSel = e.target.closest("[data-ai-pj-action]");
  if(pjActSel){
    readDraftInputs();
    draft.projectSetTouched = false;
    missing = (missing || []).filter(function(m){
      return m.field !== "projectAction" && m.field !== "projectId" && m.field !== "name"
        && m.field !== "confirmName" && m.field !== "position" && m.field !== "anchorQuery"
        && m.field !== "setName" && m.field !== "firstReleaseDate";
    });
    renderDraft(); return;
  }
  var pjProjectSel = e.target.closest("[data-ai-pj-project]");
  if(pjProjectSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "projectId"; });
    renderDraft(); return;
  }
  var pjPosSel = e.target.closest("[data-ai-pj-position]");
  if(pjPosSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "position" && m.field !== "anchorQuery"; });
    renderDraft(); return;
  }
  var pjAnchorSel = e.target.closest("[data-ai-pj-anchor]");
  if(pjAnchorSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "anchorQuery"; });
    renderDraft(); return;
  }
  var pjSetSel = e.target.closest("[data-ai-pj-set]");
  if(pjSetSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "setName"; });
    renderDraft(); return;
  }
  var pjPickedSel = e.target.closest("[data-ai-pj-owner], [data-ai-pj-status], [data-ai-pj-template]");
  if(pjPickedSel){ readDraftInputs(); renderDraft(); return; }
  var psetActSel = e.target.closest("[data-ai-pset-action]");
  if(psetActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "setAction" && m.field !== "setId" && m.field !== "name"
        && m.field !== "position" && m.field !== "anchorQuery";
    });
    renderDraft(); return;
  }
  var psetTargetSel = e.target.closest("[data-ai-pset-target]");
  if(psetTargetSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "setId"; });
    renderDraft(); return;
  }
  var psetPosSel = e.target.closest("[data-ai-pset-position]");
  if(psetPosSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "position" && m.field !== "anchorQuery"; });
    renderDraft(); return;
  }
  var psetAnchorSel = e.target.closest("[data-ai-pset-anchor]");
  if(psetAnchorSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "anchorQuery"; });
    renderDraft(); return;
  }
  var psetPickedSel = e.target.closest("[data-ai-pset-owner], [data-ai-pset-status]");
  if(psetPickedSel){ readDraftInputs(); renderDraft(); return; }
  var colActSel = e.target.closest("[data-ai-col-action]");
  if(colActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "columnAction" && m.field !== "columnId" && m.field !== "name"
        && m.field !== "position" && m.field !== "anchorQuery";
    });
    renderDraft(); return;
  }
  var colColumnSel = e.target.closest("[data-ai-col-column]");
  if(colColumnSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "columnId"; });
    renderDraft(); return;
  }
  var colPosSel = e.target.closest("[data-ai-col-position]");
  if(colPosSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "position" && m.field !== "anchorQuery"; });
    renderDraft(); return;
  }
  var colAnchorSel = e.target.closest("[data-ai-col-anchor]");
  if(colAnchorSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "anchorQuery"; });
    renderDraft(); return;
  }
  var colRuleSel = e.target.closest("[data-ai-col-rule]");
  if(colRuleSel){ readDraftInputs(); renderDraft(); return; }
  var trActSel = e.target.closest("[data-ai-tr-action]");
  if(trActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "transitionAction" && m.field !== "fromColumn" && m.field !== "toColumn" && m.field !== "rule";
    });
    renderDraft(); return;
  }
  var trFromSel = e.target.closest("[data-ai-tr-from], [data-ai-tr-to], [data-ai-tr-rule]");
  if(trFromSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "fromColumn" && m.field !== "toColumn" && m.field !== "rule";
    });
    renderDraft(); return;
  }
  var memActSel = e.target.closest("[data-ai-mem-action]");
  if(memActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "memberAction" && m.field !== "action" && m.field !== "role"
        && m.field !== "memberUserId" && m.field !== "memberQuery" && m.field !== "confirmName";
    });
    renderDraft(); return;
  }
  var memPickSel = e.target.closest("[data-ai-mem-user]");
  if(memPickSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "memberUserId"; });
    renderDraft(); return;
  }
  var memRoleSel = e.target.closest("[data-ai-mem-role]");
  if(memRoleSel){ readDraftInputs(); renderDraft(); return; }
  var invActSel = e.target.closest("[data-ai-invite-action]");
  if(invActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "inviteAction" && m.field !== "inviteQuery" && m.field !== "inviteGrants"
        && m.field !== "inviteEmail";
    });
    renderDraft(); return;
  }
  var invPickSel = e.target.closest("[data-ai-invite-target]");
  if(invPickSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "inviteQuery"; });
    renderDraft(); return;
  }
  var spActSel = e.target.closest("[data-ai-space-action]");
  if(spActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "spaceAction" && m.field !== "spaceName" && m.field !== "confirmName";
    });
    renderDraft(); return;
  }
  /* manage_policy：切策略 / 档位 / 标签类别会改变勾选项与表单结构 */
  var polActSel = e.target.closest("[data-ai-policy-action]");
  if(polActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "policyAction" && m.field !== "scopes" && m.field !== "capabilities"
        && m.field !== "writeCapabilities" && m.field !== "tier"
        && m.field !== "labelKind" && m.field !== "labelValues";
    });
    renderDraft(); return;
  }
  var polTierSel = e.target.closest("[data-ai-policy-tier]");
  if(polTierSel){
    /* 只切档位：此时勾选框仍是上一个档位的渲染结，不能拿来覆盖新档位的能力 */
    draft.policyTier = polTierSel.value;
    missing = (missing || []).filter(function(m){ return m.field !== "tier"; });
    renderDraft(); return;
  }
  var polScopeChk = e.target.closest("[data-ai-policy-scope]");
  if(polScopeChk){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "scopes"; });
    syncDraftState(); return;
  }
  var polCapChk = e.target.closest("[data-ai-policy-cap]");
  if(polCapChk){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "capabilities" && m.field !== "writeCapabilities";
    });
    syncDraftState(); return;
  }
  var polKindSel = e.target.closest("[data-ai-policy-label-kind]");
  if(polKindSel){
    readDraftInputs();
    draft.policyLabelValues = [];
    draft.policyLabelCurrentValues = [];
    missing = (missing || []).filter(function(m){
      return m.field !== "labelKind" && m.field !== "labelValues";
    });
    renderDraft(); return;
  }
  var polLabelActSel = e.target.closest("[data-ai-policy-label-action]");
  if(polLabelActSel){ readDraftInputs(); renderDraft(); return; }
  /* 批次8：个人资料邮箱改过才清除；通知事件 / 自动化动作 / 报告类型变化时补取当前值 */
  var profEmailEdit = e.target.closest("[data-ai-profile-email]");
  if(profEmailEdit){
    profEmailEdit.setAttribute("data-profile-touched", "1");
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "profileChange"; });
    syncDraftState(); return;
  }
  var npEventSel = e.target.closest("[data-ai-np-event]");
  if(npEventSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "eventType" && m.field !== "notifyPrefChange";
    });
    hydrateNotifyPrefEvent(); return;
  }
  var autoActSel = e.target.closest("[data-ai-auto-action]");
  if(autoActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "automationAction" && m.field !== "overdueDays" && m.field !== "reportType"
        && m.field !== "reportChange" && m.field !== "reportVersionId";
    });
    renderDraft(); return;
  }
  var reportTypeSel = e.target.closest("[data-ai-report-type]");
  if(reportTypeSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "reportType" && m.field !== "reportVersionId" && m.field !== "reportChange";
    });
    renderDraft();
    hydrateReportSubscription(); return;
  }
  var reportVersionSel = e.target.closest("[data-ai-report-version]");
  if(reportVersionSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "reportVersionId"; });
    renderDraft(); return;
  }
  var gshareActSel = e.target.closest("[data-ai-gshare-action]");
  if(gshareActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "shareAction"; });
    renderDraft(); return;
  }
  /* 批次9：工作项转风险 / 甘特基线 / 分支人工判定 / 发布准备 */
  var rftKindSel = e.target.closest("[data-ai-rft-kind]");
  if(rftKindSel){ readDraftInputs(); renderDraft(); return; }
  var rftTaskSel = e.target.closest("[data-ai-rft-task]");
  if(rftTaskSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "taskId"; });
    renderDraft(); return;
  }
  var gbActionSel = e.target.closest("[data-ai-gb-action]");
  if(gbActionSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "baselineAction"; });
    renderDraft(); return;
  }
  var boOutcomeSel = e.target.closest("[data-ai-bo-outcome]");
  if(boOutcomeSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "branchOutcome" && m.field !== "branchOutcomeReason"; });
    renderDraft(); return;
  }
  var boCandSel = e.target.closest("[data-ai-bo-candidate]");
  if(boCandSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "branchOutcomeIds"; });
    renderDraft(); return;
  }
  var prepPlanSel = e.target.closest("[data-ai-prep-plan]");
  if(prepPlanSel){ pickPrepPlan(prepPlanSel.value); return; }
  var prepActSel = e.target.closest("[data-ai-prep-action]");
  if(prepActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "prepAction" && m.field !== "prepState" && m.field !== "prepTaskId";
    });
    renderDraft(); return;
  }
  var prepScopeSel = e.target.closest("[data-ai-prep-scope]");
  if(prepScopeSel){ readDraftInputs(); renderDraft(); return; }
  var prepTaskSel = e.target.closest("[data-ai-prep-task]");
  if(prepTaskSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "prepTaskId"; });
    renderDraft(); return;
  }
  var prepStateSel = e.target.closest("[data-ai-prep-state]");
  if(prepStateSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "prepState"; });
    renderDraft(); return;
  }
  var prepToggleEl = e.target.closest("[data-ai-prep-channel], [data-ai-prep-only-unconfirmed]");
  if(prepToggleEl){
    /* 勾选变化不改变卡片结构，只同步本地草稿；重新预检时再算人数 */
    readDraftInputs(); syncDraftState(); return;
  }
  /* 批次10：优先级显示配置 / 周补记 */
  var priActSel = e.target.closest("[data-ai-pri-action]");
  if(priActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "priorityAction" && m.field !== "priorityCode"
        && m.field !== "priorityName" && m.field !== "priorityColor";
    });
    renderDraft(); return;
  }
  var priCodeSel = e.target.closest("[data-ai-pri-code]");
  if(priCodeSel){
    readDraftInputs();
    var priRow = null;
    for(var pi = 0; pi < (draft.priorityRows || []).length; pi++){
      if(draft.priorityRows[pi].value === draft.priorityCode){ priRow = draft.priorityRows[pi]; break; }
    }
    if(priRow){
      var priLabel = String(priRow.label || "").replace(/^P[0-3]\s*/, "");
      draft.priorityCurrentName = priLabel;
      draft.priorityName = priLabel;
    }
    missing = (missing || []).filter(function(m){
      return m.field !== "priorityCode" && m.field !== "priorityName";
    });
    renderDraft(); return;
  }
  var cuActSel = e.target.closest("[data-ai-cu-action]");
  if(cuActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "catchupAction" && m.field !== "catchupDecision"
        && m.field !== "catchupAnswer" && m.field !== "noOtherRiskValue";
    });
    renderDraft(); return;
  }
  var cuTargetSel = e.target.closest("[data-ai-cu-target]");
  if(cuTargetSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "draftKey" && m.field !== "decision" && m.field !== "answer";
    });
    renderDraft(); return;
  }
  var cuDecisionSel = e.target.closest("[data-ai-cu-decision]");
  if(cuDecisionSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "decision" && m.field !== "answer";
    });
    renderDraft(); return;
  }
  var cuAnswerSel = e.target.closest("[data-ai-cu-answer]");
  if(cuAnswerSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "answer"; });
    renderDraft(); return;
  }
  var cuNoRiskSel = e.target.closest("[data-ai-cu-no-other-risk]");
  if(cuNoRiskSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "noOtherRiskValue"; });
    renderDraft(); return;
  }
  var nudgePickSel = e.target.closest("[data-ai-nudge-task]");
  if(nudgePickSel){ pickNudgeTask(nudgePickSel.value); return; }
  var draftToggleEl = e.target.closest("[data-ai-auto-rule], [data-ai-report-enabled], " +
    "[data-ai-report-channels], [data-ai-report-weekday], [data-ai-report-hour], " +
    "[data-ai-notify-enabled], [data-ai-notify-inapp], [data-ai-notify-channel], " +
    "[data-ai-np-inapp], [data-ai-np-email], [data-ai-np-wecom]");
  if(draftToggleEl){ readDraftInputs(); syncDraftState(); return; }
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
  /* record_release：切结果后决定是否露出失败原因 */
  var rrResultSel = e.target.closest("[data-ai-release-result]");
  if(rrResultSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "releaseResult" && m.field !== "releaseFailureReason"; });
    renderDraft(); return;
  }
  /* release_plan_action：切动作 / 选版本 / 选计划 */
  var rpaActSel = e.target.closest("[data-ai-rpa-action]");
  if(rpaActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "releasePlanAction"; });
    renderDraft(); return;
  }
  var rpaVersionSel = e.target.closest("[data-ai-rpa-version]");
  if(rpaVersionSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "versionId"; });
    renderDraft(); return;
  }
  var rpaPlanSel = e.target.closest("[data-ai-rpa-plan]");
  if(rpaPlanSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "releasePlanId"; });
    renderDraft(); return;
  }
  /* demand_delivery_judge：切动作 / 选需求 */
  var ddActSel = e.target.closest("[data-ai-dd-action]");
  if(ddActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "deliveryAction"; });
    renderDraft(); return;
  }
  var ddDemandSel = e.target.closest("[data-ai-dd-demand]");
  if(ddDemandSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "demandId"; });
    renderDraft(); return;
  }
  /* 工作项生命周期 / 检查项 / 测试负责人 / 计时 / 关注人：切换动作会改变卡片结构 */
  var taskLcSel = e.target.closest("[data-ai-task-lifecycle]");
  if(taskLcSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "taskLifecycleAction" && m.field !== "taskLifecycleReason" && m.field !== "taskLifecycleNote";
    });
    renderDraft(); return;
  }
  var moveProjectSel = e.target.closest("[data-ai-move-project]");
  if(moveProjectSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "targetProjectId"; });
    renderDraft(); return;
  }
  var subtaskActionSel = e.target.closest("[data-ai-subtask-action]");
  if(subtaskActionSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "subtaskAction" && m.field !== "subtaskTitle"; });
    renderDraft(); return;
  }
  var subtaskSel = e.target.closest("[data-ai-subtask]");
  if(subtaskSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "subtaskId"; });
    renderDraft(); return;
  }
  var claimActionSel = e.target.closest("[data-ai-claim-action]");
  if(claimActionSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "testClaimAction" && m.field !== "testerUserId"; });
    renderDraft(); return;
  }
  var timerActionSel = e.target.closest("[data-ai-timer-action]");
  if(timerActionSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "timerAction"; });
    renderDraft(); return;
  }
  /* 关注人：换对象类型后旧候选不再可用，需要重新描述对象 */
  var watcherTypeSel = e.target.closest("[data-ai-watcher-type]");
  if(watcherTypeSel){
    readDraftInputs();
    draft.watcherTargetId = ""; draft.watcherTargetName = ""; draft.watcherTargetQuery = "";
    draft.watcherTargetCandidates = [];
    missing = (missing || []).filter(function(m){ return m.field !== "watcherTargetType" && m.field !== "watcherTargetId"; });
    renderDraft(); return;
  }
  var watcherTargetSel = e.target.closest("[data-ai-watcher-target]");
  if(watcherTargetSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "watcherTargetId"; });
    renderDraft(); return;
  }
  var watcherMemberSel = e.target.closest("[data-ai-watcher-member]");
  if(watcherMemberSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "watcherUserId"; });
    renderDraft(); return;
  }
  var watcherActSel = e.target.closest("[data-ai-watcher-action]");
  if(watcherActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "watcherAction"; });
    renderDraft(); return;
  }
  /* demand_trash：切换删除 / 恢复 / 彻底删除；跨「回收站」模式时旧候选不再成立 */
  var dtActSel = e.target.closest("[data-ai-dt-action]");
  if(dtActSel){
    var prevTrashAct = draft.demandTrashAction;
    readDraftInputs();
    var recycleNow = draft.demandTrashAction === "undelete" || draft.demandTrashAction === "purge";
    var recyclePrev = prevTrashAct === "undelete" || prevTrashAct === "purge";
    if(recycleNow !== recyclePrev){
      draft.demandId = ""; draft.demandTitle = ""; draft.demandCandidates = [];
    }
    missing = (missing || []).filter(function(m){ return m.field !== "demandTrashAction"; });
    renderDraft(); return;
  }
  var dtDemandSel = e.target.closest("[data-ai-dt-demand]");
  if(dtDemandSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "demandId"; });
    renderDraft(); return;
  }
  /* manage_demand_docs：换动作 / 换需求 / 选文档 */
  var mddActSel = e.target.closest("[data-ai-mdd-action]");
  if(mddActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "demandDocAction"; });
    renderDraft(); return;
  }
  var mddDemandSel = e.target.closest("[data-ai-mdd-demand]");
  if(mddDemandSel){
    readDraftInputs();
    draft.docId = ""; draft.docTitle = ""; draft.docCandidates = [];
    missing = (missing || []).filter(function(m){ return m.field !== "demandId" && m.field !== "docId"; });
    renderDraft(); return;
  }
  var mddDocSel = e.target.closest("[data-ai-mdd-doc]");
  if(mddDocSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "docId"; });
    renderDraft(); return;
  }
  /* reorder_demand：换位置 / 换需求 / 选参照 */
  var rdPosSel = e.target.closest("[data-ai-rd-position]");
  if(rdPosSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "demandOrderPosition" && m.field !== "demandOrderAnchorId"; });
    renderDraft(); return;
  }
  var rdDemandSel = e.target.closest("[data-ai-rd-demand]");
  if(rdDemandSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "demandId"; });
    renderDraft(); return;
  }
  var rdAnchorSel = e.target.closest("[data-ai-rd-anchor]");
  if(rdAnchorSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "demandOrderAnchorId"; });
    renderDraft(); return;
  }
  /* manage_comment：换动作 / 选评论 */
  var cmActSel = e.target.closest("[data-ai-cm-action]");
  if(cmActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "commentAction" && m.field !== "commentContent"; });
    renderDraft(); return;
  }
  var cmCommentSel = e.target.closest("[data-ai-cm-comment]");
  if(cmCommentSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "commentId"; });
    renderDraft(); return;
  }
  /* update_doc_body：切换写入方式 */
  var dbModeSel = e.target.closest("[data-ai-doc-body-mode]");
  if(dbModeSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "docBodyMode"; });
    renderDraft(); return;
  }
  /* manage_doc：切换动作 / 状态 / 目标项目 / 历史版本 / 位置 / 参照 */
  var mdActSel = e.target.closest("[data-ai-md-action]");
  if(mdActSel){
    var prevDocAct = draft.docAction;
    readDraftInputs();
    var recycleNow = draft.docAction === "restore" || draft.docAction === "purge";
    var recyclePrev = prevDocAct === "restore" || prevDocAct === "purge";
    if(recycleNow !== recyclePrev){
      draft.docId = ""; draft.docTitle = ""; draft.docCandidates = []; draft.docTrashed = recycleNow;
    }
    missing = (missing || []).filter(function(m){
      return m.field !== "docAction" && m.field !== "docStatus" && m.field !== "docCopyTitle"
        && m.field !== "docMoveProjectId" && m.field !== "docHistoryId"
        && m.field !== "docOrderPosition" && m.field !== "docOrderAnchorId";
    });
    renderDraft();
    if(draft.docId) loadManageDocActionCandidates();
    return;
  }
  var mdStatusSel = e.target.closest("[data-ai-md-status]");
  if(mdStatusSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "docStatus"; });
    renderDraft(); return;
  }
  var mdProjSel = e.target.closest("[data-ai-md-project]");
  if(mdProjSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "docMoveProjectId"; });
    renderDraft(); return;
  }
  var mdHistSel = e.target.closest("[data-ai-md-history]");
  if(mdHistSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "docHistoryId"; });
    renderDraft(); return;
  }
  var mdPosSel = e.target.closest("[data-ai-md-position]");
  if(mdPosSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "docOrderPosition" && m.field !== "docOrderAnchorId"; });
    renderDraft(); return;
  }
  var mdAnchorSel = e.target.closest("[data-ai-md-anchor]");
  if(mdAnchorSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "docOrderAnchorId"; });
    renderDraft(); return;
  }
  /* manage_doc_share：切换动作 / 通知范围 */
  var dsActSel = e.target.closest("[data-ai-ds-action]");
  if(dsActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "shareAction" && m.field !== "shareNotifyScope" && m.field !== "shareUserIds";
    });
    renderDraft(); return;
  }
  var dsScopeSel = e.target.closest("[data-ai-ds-scope]");
  if(dsScopeSel){
    readDraftInputs();
    if(draft.shareNotifyScope !== "users"){
      draft.shareUserIds = [];
      missing = (missing || []).filter(function(m){ return m.field !== "shareUserIds"; });
    }
    missing = (missing || []).filter(function(m){ return m.field !== "shareNotifyScope"; });
    renderDraft(); return;
  }
  /* manage_doc_comments：切换动作 / 选评论 */
  var dcActSel = e.target.closest("[data-ai-dc-action]");
  if(dcActSel){
    readDraftInputs();
    if(draft.docCommentAction === "create"){
      draft.docCommentId = "";
    } else if(draft.docId && !(draft.docCommentCandidates || []).length){
      var dcId = draft.docId;
      loadDocComments(dcId).then(function(out){
        if(!draft || draft.docId !== dcId || draft.action !== "manage_doc_comments") return;
        draft.docCommentCandidates = out;
        renderDraft();
      });
    }
    missing = (missing || []).filter(function(m){
      return m.field !== "docCommentAction" && m.field !== "docCommentContent" && m.field !== "docEmoji"
        && m.field !== "docCommentId";
    });
    renderDraft(); return;
  }
  var dcCommentSel = e.target.closest("[data-ai-dc-comment]");
  if(dcCommentSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "docCommentId"; });
    renderDraft(); return;
  }
  /* manage_doc_category：切项目 / 切动作 / 选分类 / 选上级 / 切可见范围 */
  var dcatReqSel = e.target.closest("[data-ai-dcat-req]");
  if(dcatReqSel){
    readDraftInputs();
    draft.reqId = dcatReqSel.value;
    draft.projectName = dcatReqSel.value ? ownerLabel(tpMissingOptions("reqId"), dcatReqSel.value) : "";
    draft.docCategoryTargetId = ""; draft.docCategoryTargetName = "";
    draft.docCategoryParentId = ""; draft.docCategoryParentOptions = []; draft.docCategoryOptions = [];
    missing = (missing || []).filter(function(m){
      return m.field !== "reqId" && m.field !== "docCategoryTargetId" && m.field !== "docCategoryParentId";
    });
    renderDraft();
    if(draft.reqId) loadDocCategoryOptions(draft.reqId);
    return;
  }
  var dcatActSel = e.target.closest("[data-ai-dcat-action]");
  if(dcatActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "docCategoryAction" && m.field !== "docCategoryNameValue"
        && m.field !== "docCategoryVisibility" && m.field !== "docCategoryMemberIds";
    });
    renderDraft(); return;
  }
  var dcatTargetSel = e.target.closest("[data-ai-dcat-target]");
  if(dcatTargetSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "docCategoryTargetId"; });
    renderDraft(); return;
  }
  var dcatParentSel = e.target.closest("[data-ai-dcat-parent]");
  if(dcatParentSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "docCategoryParentId"; });
    renderDraft(); return;
  }
  var dcatVisSel = e.target.closest("[data-ai-dcat-visibility]");
  if(dcatVisSel){
    readDraftInputs();
    if(draft.docCategoryVisibility !== "members"){
      draft.docCategoryMemberIds = [];
      missing = (missing || []).filter(function(m){ return m.field !== "docCategoryMemberIds"; });
    }
    missing = (missing || []).filter(function(m){ return m.field !== "docCategoryVisibility"; });
    renderDraft(); return;
  }
  /* manage_doc_template：切动作 / 选模板 / 切格式 */
  var dtplActSel = e.target.closest("[data-ai-dtpl-action]");
  if(dtplActSel){
    readDraftInputs();
    if(draft.docTemplateAction === "delete") draft.docTemplateId = "";
    missing = (missing || []).filter(function(m){
      return m.field !== "docTemplateAction" && m.field !== "docTemplateId" && m.field !== "docTemplateName"
        && m.field !== "docTemplateContent";
    });
    renderDraft(); return;
  }
  var dtplTargetSel = e.target.closest("[data-ai-dtpl-target]");
  if(dtplTargetSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "docTemplateId"; });
    renderDraft(); return;
  }
  var dtplFormatSel = e.target.closest("[data-ai-dtpl-format], [data-ai-dtpl-type]");
  if(dtplFormatSel){ readDraftInputs(); renderDraft(); return; }
  /* 批次5：用例 / 计划 / 用例集 / 目录 / 评论 */
  var mngReqSel = e.target.closest("[data-ai-mng-req]");
  if(mngReqSel){
    readDraftInputs();
    draft.projectName = mngReqSel.value ? ownerLabel(tpMissingOptions("reqId"), mngReqSel.value) : "";
    draft.caseId = ""; draft.caseTitle = ""; draft.caseCandidates = [];
    draft.caseTargetIds = []; draft.caseTargetTitles = [];
    draft.caseMoveModuleId = ""; draft.caseMoveModuleName = ""; draft.caseModuleOptions = [];
    draft.planId = ""; draft.planTitle = ""; draft.planCurrentStatus = ""; draft.planCurrentStatusName = "";
    draft.planCaseCount = null; draft.planTargetIds = []; draft.planTargetTitles = [];
    draft.planBatchVersionId = ""; draft.planBatchVersionName = ""; draft.planBatchVersionOptions = [];
    draft.planCaseIds = []; draft.planCaseTitles = []; draft.planCaseCandidates = [];
    draft.caseSetId = ""; draft.caseSetCurrentName = ""; draft.caseSetCandidates = [];
    draft.caseSetParentId = ""; draft.caseSetParentName = ""; draft.caseSetParentOptions = [];
    draft.caseModuleNodeId = ""; draft.caseModuleNodeName = ""; draft.caseModuleCandidates = [];
    draft.caseModuleParentId = ""; draft.caseModuleParentName = "";
    draft.caseModuleTargetId = ""; draft.caseModuleTargetName = "";
    draft.caseCommentId = ""; draft.caseCommentPreview = ""; draft.caseCommentCandidates = [];
    missing = (missing || []).filter(function(m){ return m.field !== "reqId"; });
    renderDraft();
    if(draft.reqId){
      if(draft.action === "manage_test_case" || draft.action === "manage_test_module") loadManageCaseModules(draft.reqId);
      if(draft.action === "manage_case_set") loadManageCaseSets(draft.reqId);
      if(draft.action === "manage_test_plan" && draft.planAction === "batch_version") loadPlanBatchVersions(draft.reqId);
    }
    return;
  }
  var mtcActSel = e.target.closest("[data-ai-mtc-action]");
  if(mtcActSel){
    readDraftInputs();
    draft.caseId = ""; draft.caseTitle = "";
    draft.caseTargetIds = []; draft.caseTargetTitles = [];
    draft.caseMoveModuleId = ""; draft.caseMoveModuleName = "";
    draft.caseOrderPosition = ""; draft.priority = "";
    missing = (missing || []).filter(function(m){
      return m.field !== "caseAction" && m.field !== "caseId" && m.field !== "caseTargetIds"
        && m.field !== "caseMoveModuleId" && m.field !== "caseOrderPosition";
    });
    renderDraft(); return;
  }
  var mtcCaseSel = e.target.closest("[data-ai-mtc-case], [data-ai-mcc-case]");
  if(mtcCaseSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "caseId"; });
    renderDraft();
    if(draft.action === "manage_case_comment" && mtcCaseSel.value
      && draft.caseCommentAction === "delete" && !(draft.caseCommentCandidates || []).length){
      loadCaseComments(mtcCaseSel.value);
    }
    return;
  }
  var mtcTargetsSel = e.target.closest("[data-ai-mtc-targets], [data-ai-mcs-cases]");
  if(mtcTargetsSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "caseTargetIds" && m.field !== "caseUnmatchedQueries";
    });
    renderDraft(); return;
  }
  var mtcPrioSel = e.target.closest("[data-ai-mtc-priority]");
  if(mtcPrioSel){ readDraftInputs(); renderDraft(); return; }
  var mtcModuleSel = e.target.closest("[data-ai-mtc-module]");
  if(mtcModuleSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "caseMoveModuleId"; });
    renderDraft(); return;
  }
  var mtcPosSel = e.target.closest("[data-ai-mtc-position]");
  if(mtcPosSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "caseOrderPosition"; });
    renderDraft(); return;
  }
  var mtpActSel = e.target.closest("[data-ai-mtp-action]");
  if(mtpActSel){
    readDraftInputs();
    draft.planTargetIds = []; draft.planTargetTitles = [];
    draft.planCaseIds = []; draft.planCaseTitles = [];
    draft.planBatchStatus = ""; draft.planBatchVersionId = ""; draft.planRequired = null;
    missing = (missing || []).filter(function(m){
      return m.field !== "planAction" && m.field !== "planTargetIds" && m.field !== "planCaseIds"
        && m.field !== "planBatchStatus" && m.field !== "planBatchVersionId" && m.field !== "planRequired";
    });
    renderDraft();
    if(draft.reqId && draft.planAction === "batch_version") loadPlanBatchVersions(draft.reqId);
    return;
  }
  var mtpPlanSel = e.target.closest("[data-ai-mtp-plan]");
  if(mtpPlanSel){ pickTestPlan(mtpPlanSel.value); return; }
  var mtpTargetsSel = e.target.closest("[data-ai-mtp-targets]");
  if(mtpTargetsSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "planTargetIds" && m.field !== "planUnmatchedQueries";
    });
    renderDraft(); return;
  }
  var mtpStatusSel = e.target.closest("[data-ai-mtp-status]");
  if(mtpStatusSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "planBatchStatus"; });
    renderDraft(); return;
  }
  var mtpReasonEl = e.target.closest("[data-ai-mtp-reason]");
  if(mtpReasonEl){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "planBatchReason"; });
    renderDraft(); return;
  }
  var mtpVersionSel = e.target.closest("[data-ai-mtp-version]");
  if(mtpVersionSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "planBatchVersionId"; });
    renderDraft(); return;
  }
  var mtpRequiredSel = e.target.closest("[data-ai-mtp-required]");
  if(mtpRequiredSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "planRequired"; });
    renderDraft(); return;
  }
  var mtpRequiredChk = e.target.closest("[data-ai-mtp-required-check]");
  if(mtpRequiredChk){ readDraftInputs(); syncDraftState(); return; }
  var mtpCasesSel = e.target.closest("[data-ai-mtp-cases]");
  if(mtpCasesSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "planCaseIds" && m.field !== "planCaseUnmatched";
    });
    renderDraft(); return;
  }
  var mcsActSel = e.target.closest("[data-ai-mcs-action]");
  if(mcsActSel){
    readDraftInputs();
    draft.caseSetId = ""; draft.caseSetCurrentName = "";
    draft.caseSetParentId = ""; draft.caseSetParentName = "";
    draft.caseTargetIds = []; draft.caseTargetTitles = [];
    draft.caseModuleOrderPosition = "";
    missing = (missing || []).filter(function(m){
      return m.field !== "caseSetAction" && m.field !== "caseSetId" && m.field !== "caseSetName"
        && m.field !== "caseSetParentId" && m.field !== "caseTargetIds" && m.field !== "caseModuleOrderPosition";
    });
    renderDraft(); return;
  }
  var mcsSetSel = e.target.closest("[data-ai-mcs-set]");
  if(mcsSetSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "caseSetId"; });
    renderDraft(); return;
  }
  var mcsVisSel = e.target.closest("[data-ai-mcs-visibility]");
  if(mcsVisSel){
    readDraftInputs();
    if(draft.caseSetVisibility !== "members"){
      draft.caseSetMemberIds = [];
      missing = (missing || []).filter(function(m){ return m.field !== "caseSetMemberIds"; });
    }
    renderDraft(); return;
  }
  var mcsParentSel = e.target.closest("[data-ai-mcs-parent]");
  if(mcsParentSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "caseSetParentId"; });
    renderDraft(); return;
  }
  var mcsPosSel = e.target.closest("[data-ai-mcs-position]");
  if(mcsPosSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "caseModuleOrderPosition"; });
    renderDraft(); return;
  }
  var mtmActSel = e.target.closest("[data-ai-mtm-action]");
  if(mtmActSel){
    readDraftInputs();
    draft.caseModuleNodeId = ""; draft.caseModuleNodeName = "";
    draft.caseModuleParentId = ""; draft.caseModuleParentName = "";
    draft.caseModuleTargetId = ""; draft.caseModuleTargetName = "";
    draft.caseModuleOrderPosition = "";
    missing = (missing || []).filter(function(m){
      return m.field !== "caseModuleAction" && m.field !== "caseModuleNodeId" && m.field !== "caseModuleParentId"
        && m.field !== "caseModuleTargetId" && m.field !== "caseModuleOrderPosition";
    });
    renderDraft(); return;
  }
  var mtmNodeSel = e.target.closest("[data-ai-mtm-node]");
  if(mtmNodeSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "caseModuleNodeId"; });
    renderDraft(); return;
  }
  var mtmParentSel = e.target.closest("[data-ai-mtm-parent]");
  if(mtmParentSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "caseModuleParentId"; });
    renderDraft(); return;
  }
  var mtmTargetSel = e.target.closest("[data-ai-mtm-target]");
  if(mtmTargetSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "caseModuleTargetId"; });
    renderDraft(); return;
  }
  var mtmPosSel = e.target.closest("[data-ai-mtm-position]");
  if(mtmPosSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "caseModuleOrderPosition"; });
    renderDraft(); return;
  }
  var mccActSel = e.target.closest("[data-ai-mcc-action]");
  if(mccActSel){
    readDraftInputs();
    if(draft.caseCommentAction === "create"){
      draft.caseCommentId = ""; draft.caseCommentPreview = "";
    } else if(draft.caseId && !(draft.caseCommentCandidates || []).length){
      loadCaseComments(draft.caseId);
    }
    missing = (missing || []).filter(function(m){
      return m.field !== "caseCommentAction" && m.field !== "content" && m.field !== "caseCommentId";
    });
    renderDraft(); return;
  }
  var mccContentEl = e.target.closest("[data-ai-mcc-content]");
  if(mccContentEl){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "content"; });
    renderDraft(); return;
  }
  var mccCommentSel = e.target.closest("[data-ai-mcc-comment]");
  if(mccCommentSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "caseCommentId"; });
    renderDraft(); return;
  }
  /* 批次6：换版本后旧候选（人员 / 评论 / 文档 / 提测 / 快照 / 计划）不再成立 */
  var vcVersionSel = e.target.closest("[data-ai-vc-version]");
  if(vcVersionSel){
    readDraftInputs();
    draft.versionMemberId = ""; draft.versionMemberName = ""; draft.versionMemberOptions = [];
    draft.versionCommentId = ""; draft.versionCommentPreview = ""; draft.versionCommentCandidates = [];
    draft.versionDocId = ""; draft.versionDocTitle = ""; draft.versionDocCandidates = [];
    draft.versionSubmissionId = ""; draft.versionSubmissionRound = null; draft.versionSubmissionOptions = [];
    draft.deliveryNoteSnapshotId = ""; draft.deliveryNoteDocNo = ""; draft.deliveryNoteSnapshotOptions = [];
    draft.planId = ""; draft.planShareUrl = ""; draft.releasePlanCandidates = [];
    missing = (missing || []).filter(function(m){
      return m.field !== "versionId" && m.field !== "versionMemberId" && m.field !== "versionCommentId"
        && m.field !== "versionDocId" && m.field !== "versionSubmissionId" && m.field !== "deliveryNoteSnapshotId"
        && m.field !== "planId";
    });
    renderDraft();
    reloadVersionDependents();
    return;
  }
  var vmmActSel = e.target.closest("[data-ai-vmm-action]");
  if(vmmActSel){
    readDraftInputs();
    draft.versionMemberId = ""; draft.versionMemberName = "";
    missing = (missing || []).filter(function(m){
      return m.field !== "versionMemberAction" && m.field !== "versionMemberId" && m.field !== "versionMemberIds";
    });
    renderDraft();
    reloadVersionDependents();
    return;
  }
  var vmmMemberSel = e.target.closest("[data-ai-vmm-member]");
  if(vmmMemberSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "versionMemberId"; });
    renderDraft(); return;
  }
  var vccActSel = e.target.closest("[data-ai-vcc-action]");
  if(vccActSel){
    readDraftInputs();
    if(draft.versionCommentAction === "create"){
      draft.versionCommentId = ""; draft.versionCommentPreview = "";
    }
    missing = (missing || []).filter(function(m){
      return m.field !== "versionCommentAction" && m.field !== "versionCommentId" && m.field !== "content";
    });
    renderDraft();
    reloadVersionDependents();
    return;
  }
  var vccCommentSel = e.target.closest("[data-ai-vcc-comment]");
  if(vccCommentSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "versionCommentId"; });
    renderDraft(); return;
  }
  var vccContentEl = e.target.closest("[data-ai-vcc-content]");
  if(vccContentEl){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "content"; });
    renderDraft(); return;
  }
  var vdcActSel = e.target.closest("[data-ai-vdc-action]");
  if(vdcActSel){
    readDraftInputs();
    draft.versionDocId = ""; draft.versionDocTitle = ""; draft.versionDocCandidates = [];
    missing = (missing || []).filter(function(m){
      return m.field !== "versionDocAction" && m.field !== "versionDocId";
    });
    renderDraft();
    reloadVersionDependents();
    return;
  }
  var vdcDocSel = e.target.closest("[data-ai-vdc-doc]");
  if(vdcDocSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "versionDocId"; });
    renderDraft(); return;
  }
  var vtsSel = e.target.closest("[data-ai-vts-submission]");
  if(vtsSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "versionSubmissionId"; });
    renderDraft(); return;
  }
  var dlnActSel = e.target.closest("[data-ai-dln-action]");
  if(dlnActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){
      return m.field !== "deliveryNoteAction" && m.field !== "deliveryNoteSummary" && m.field !== "deliveryNoteNote";
    });
    renderDraft();
    if(draft.deliveryNoteAction === "revoke" || draft.deliveryNoteAction === "share") reloadVersionDependents();
    return;
  }
  var dlnSnapSel = e.target.closest("[data-ai-dln-snapshot]");
  if(dlnSnapSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "deliveryNoteSnapshotId"; });
    renderDraft(); return;
  }
  var dlnToneSel = e.target.closest("[data-ai-dln-tone]");
  if(dlnToneSel){ readDraftInputs(); renderDraft(); return; }
  var dlnFieldEl = e.target.closest("[data-ai-dln-audience], [data-ai-dln-support], [data-ai-dln-summary], [data-ai-dln-acceptance], [data-ai-dln-note], [data-ai-dln-days], [data-ai-dln-watermark], [data-ai-dln-download]");
  if(dlnFieldEl){ readDraftInputs(); syncDraftState(); return; }
  var rpsPlanSel = e.target.closest("[data-ai-rps-plan]");
  if(rpsPlanSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "planId"; });
    renderDraft(); return;
  }
  var rpsActSel = e.target.closest("[data-ai-rps-action]");
  if(rpsActSel){
    readDraftInputs();
    missing = (missing || []).filter(function(m){ return m.field !== "planShareAction"; });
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
    /* manage_comment：换工作项后旧评论候选不再成立 */
    if(draft.action === "manage_comment"){
      draft.commentId = ""; draft.commentCandidates = []; draft.commentContent = "";
      missing = (missing || []).filter(function(m){ return m.field !== "commentId" && m.field !== "commentContent"; });
    }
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
    if(draft.action === "manage_comment"){
      draft.commentId = ""; draft.commentCandidates = []; draft.commentContent = "";
      missing = (missing || []).filter(function(m){ return m.field !== "commentId" && m.field !== "commentContent"; });
    }
    renderDraft(); return;
  }
  var commentType = e.target.closest("[data-ai-comment-target-type]");
  if(commentType){
    readDraftInputs(); draft.commentTargetType = commentType.value;
    draft.demandId = ""; draft.taskId = "";
    if(draft.action === "manage_comment"){
      draft.commentId = ""; draft.commentCandidates = []; draft.commentAction = ""; draft.commentContent = "";
      missing = (missing || []).filter(function(m){
        return m.field !== "commentAction" && m.field !== "commentId" && m.field !== "commentContent";
      });
    }
    renderDraft(); return;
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
    var acts = previewDemandActions(d, canWrite, canManage);
    draft.demandId = d.id;
    draft.demandTitle = d.title || (cand && cand.label) || "";
    draft.demandStatus = d.status;
    draft.demandStatusName = STATUS_NAME[d.status] || d.status || "";
    draft.demandCloseStage = d.closeStage || "";
    draft.demandHeld = !!d.held;
    draft.demandReviewerName = d.reviewerName || "";
    draft.projectName = "";
    draft.allowedActions = acts.map(function(a){ return { value: a, label: ACTION_NAME[a] }; });
    if(acts.indexOf(draft.demandAction) < 0) draft.demandAction = "";
    /* 版本列表随后补取；取到之前排期沿用当前版本，确认时由服务端校验 */
    draft.versions = [];
    draft.versionId = "";
    draft.versionName = d.versionName || "";
    missing = (missing || []).filter(function(m){ return m.field !== "demandId"; });
    renderDraft();
    if(acts.indexOf("plan") >= 0 || acts.indexOf("replan") >= 0 || acts.indexOf("candidate") >= 0){
      loadDemandVersions(d);
    }
  }).catch(function(ex){
    appendError((ex && ex.message) || "需求不存在或无权查看");
  });
}

/* 候选路径补取版本，口径与需求池排期弹窗一致：只列未发布版本；确认时服务端仍会复核 */
function loadDemandVersions(d){
  API.getAllPages("/api/versions", { reqId: d.reqId, includeCovering: 1 }).then(function(list){
    if(!draft || draft.demandId !== d.id) return;
    readDraftInputs();
    draft.versions = (list || []).filter(function(v){ return v.status !== "released" && !v.releasedAt; })
      .map(function(v){ return { value: v.id, label: v.name }; });
    var cur = draft.versions.some(function(v){ return v.value === d.versionId; });
    if(cur && !draft.versionId) draft.versionId = d.versionId;
    else if(draft.demandAction === "candidate" && !draft.versionId && d.candidateVersionId
      && draft.versions.some(function(v){ return v.value === d.candidateVersionId; })){
      draft.versionId = d.candidateVersionId;
    }
    renderDraft();
  }).catch(function(){ /* 版本取不到时仍可「保持当前」确认 */ });
}

/* 测试计划：改选项目后重取可排期版本；确认时服务端仍按项目范围复核 */
function loadPlanVersions(reqId){
  API.getAllPages("/api/versions", { reqId: reqId, includeCovering: 1 }).then(function(list){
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
  API.getAllPages("/api/test-plans", { reqId: reqId }).then(function(items){
    if(!draft || draft.action === "create_test_plan" || draft.reqId !== reqId) return;
    readDraftInputs();
    draft.planCandidates = list(items).map(function(p){ return { value: p.id, label: p.name }; });
    if(!draft.planCandidates.some(function(c){ return c.value === draft.planId; })) draft.planId = "";
    missing = (missing || []).filter(function(m){ return m.field !== "planId"; });
    renderDraft();
  }).catch(function(){ /* 取不到候选时仍可确认已选计划 */ });
}

/* 批次5：改项目后按新项目重取目录 / 用例集 / 版本候选；只为补展示，确认时服务端仍复核 */
function loadManageCaseModules(reqId){
  API.getAllPages("/api/test-modules", { reqId: reqId }, { parallel: true }).then(function(nodes){
    if(!draft || draft.reqId !== reqId
      || (draft.action !== "manage_test_case" && draft.action !== "manage_test_module")) return;
    readDraftInputs();
    var opts = (nodes || []).map(function(n){ return { value: n.id, label: n.name }; });
    draft.caseModuleOptions = opts;
    draft.caseModuleCandidates = opts;
    missing = (missing || []).filter(function(m){ return m.field !== "caseModuleId"; });
    renderDraft();
  }).catch(function(){ /* 取不到目录时仍可按已选值确认 */ });
}
function loadManageCaseSets(reqId){
  API.getAllPages("/api/case-sets", { reqId: reqId }).then(function(list){
    if(!draft || draft.reqId !== reqId || draft.action !== "manage_case_set") return;
    readDraftInputs();
    var opts = (list || []).map(function(s){ return { value: s.id, label: s.name }; });
    draft.caseSetCandidates = opts;
    draft.caseSetParentOptions = opts;
    missing = (missing || []).filter(function(m){ return m.field !== "caseSetId"; });
    renderDraft();
  }).catch(function(){ /* 取不到用例集时仍可新建 */ });
}
function loadPlanBatchVersions(reqId){
  API.getAllPages("/api/versions", { reqId: reqId, includeCovering: 1 }).then(function(list){
    if(!draft || draft.reqId !== reqId || draft.action !== "manage_test_plan") return;
    readDraftInputs();
    draft.planBatchVersionOptions = (list || []).filter(function(v){ return v.status !== "released" && !v.releasedAt; })
      .map(function(v){ return { value: v.id, label: v.name }; });
    if(!draft.planBatchVersionOptions.some(function(v){ return v.value === draft.planBatchVersionId; })){
      draft.planBatchVersionId = ""; draft.planBatchVersionName = "";
    }
    missing = (missing || []).filter(function(m){ return m.field !== "planBatchVersionId"; });
    renderDraft();
  }).catch(function(){ /* 取不到版本时仍可先不关联 */ });
}
function loadCaseComments(caseId){
  API.getAllPages("/api/test-cases/" + encodeURIComponent(caseId) + "/comments").then(function(items){
    if(!draft || draft.action !== "manage_case_comment" || draft.caseId !== caseId) return;
    readDraftInputs();
    draft.caseCommentCandidates = list(items).map(function(c){
      return { value: String(c.id), label: String(c.content || "").slice(0, 60) };
    });
    if(!draft.caseCommentCandidates.some(function(c){ return c.value === String(draft.caseCommentId); })){
      draft.caseCommentId = ""; draft.caseCommentPreview = "";
    }
    missing = (missing || []).filter(function(m){ return m.field !== "caseCommentId"; });
    renderDraft();
  }).catch(function(){ /* 取不到评论时仍可按关键词确认 */ });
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

/* 发布计划候选：选中后补齐计划名、版本与我的确认进度，确认时服务端再复核权限 */
function pickPrepPlan(id){
  if(!id) return;
  readDraftInputs();
  var cand = (draft.releasePlanCandidates || []).filter(function(c){ return c.value === id; })[0];
  draft.releasePlanId = id;
  draft.releasePlanName = cand ? cand.label : "";
  missing = (missing || []).filter(function(m){ return m.field !== "planId"; });
  renderDraft();
  API.get("/api/release-plans/" + encodeURIComponent(id) + "/prep/me").then(function(res){
    if(!draft || draft.releasePlanId !== id) return;
    res = res || {};
    var plan = res.plan || {};
    draft.releasePlanName = plan.versionNames || plan.planNo || draft.releasePlanName;
    draft.versionId = plan.versionId || draft.versionId;
    draft.reqId = plan.reqId || draft.reqId;
    draft.prepMineTotal = typeof res.totalMine === "number" ? res.totalMine : 0;
    draft.prepMinePending = typeof res.pendingMine === "number" ? res.pendingMine : 0;
    draft.prepReceiptState = res.receipt && res.receipt.ackedAt ? "acked" : "pending";
    draft.prepTaskCandidates = (res.items || []).map(function(it){
      return { value: it.id, label: it.title || it.id };
    });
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
function previewDemandActions(d, canWrite, canManage){
  var status = d.status, closeReason = d.closeReason, held = !!d.held;
  var out = [];
  if(status === "review"){
    if(canWrite){
      out.push("pass"); out.push("rej");
      var me = rt.currentUser && rt.currentUser.id;
      if(!d.reviewerUserId && d.createdBy !== me) out.push("claim_review");
    }
    if(canManage){
      out.push("candidate");
      if(d.candidateVersionId) out.push("uncandidate");
    }
  }
  else if(status === "pass"){ if(canWrite) out.push("unpass"); if(canManage) out.push("plan"); }
  else if(status === "plan"){ if(canManage){ out.push("replan"); out.push("unplan"); } }
  else if(status === "closed"){
    if(canManage) out.push("restore");
    if(canWrite && closeReason === "rej") out.push("reopen");
  }
  else if(status === "rej"){ if(canWrite) out.push("reopen"); }
  else if(status === "canceled"){ if(canManage) out.push("restore"); }
  if(canManage && status !== "done" && status !== "closed"){
    if(held) out.push("unhold");
    else {
      out.push("hold");
      if(status === "review" || status === "pass" || status === "plan") out.push("defer");
    }
  }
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
  if(draft.action === "subtask_action"){
    draft.subtaskId = ""; draft.subtaskCandidates = [];
  }
  missing = (missing || []).filter(function(m){ return m.field !== "taskId" && m.field !== "subtaskId"; });
  renderDraft();
  if(draft.action === "subtask_action") loadSubtasks(id);
}

/* 检查项动作：换工作项后按新工作项重取检查项候选；确认时服务端仍按最新状态复核 */
function loadSubtasks(taskId){
  API.getAllPages("/api/tasks/" + encodeURIComponent(taskId) + "/subtasks").then(function(items){
    if(!draft || draft.action !== "subtask_action" || draft.taskId !== taskId) return;
    readDraftInputs();
    draft.subtaskCandidates = list(items).map(function(s){
      return { value: String(s.id), label: (s.done ? "✓ " : "") + (s.title || s.id) };
    });
    if(!draft.subtaskCandidates.some(function(c){ return c.value === draft.subtaskId; })) draft.subtaskId = "";
    renderDraft();
  }).catch(function(){ /* 取不到候选时仍可重说一次检查项名称 */ });
}

/* 文档：候选跨项目检索，选中后按所属项目补分类 / 父文档 / 历史 / 同级 / 评论等候选 */
function flattenDocCats(nodes, out){
  list(nodes).forEach(function(n){
    if(!n) return;
    out.push({ value: n.id, label: n.name || n.id });
    flattenDocCats(n.children, out);
  });
  return out;
}
function docCategoryChoices(nodes, out, depth){
  list(nodes).forEach(function(n){
    if(!n) return;
    var label = (depth ? new Array(depth + 1).join("— ") : "") + (n.name || n.id);
    out.push({ value: n.id, label: label });
    docCategoryChoices(n.children, out, depth + 1);
  });
  return out;
}
function fetchDocCategories(scope){
  return API.getAllPages("/api/doc-categories").then(function(all){
    var out = [];
    list(all).forEach(function(n){
      if(!n || (n.reqId || "") !== scope) return;
      docCategoryChoices([n], out, 0);
    });
    return out;
  }).catch(function(){ return []; });
}
/* manage_doc_category：切项目后重取该项目的分类，上级候选排除目标自身 */
function loadDocCategoryOptions(reqId){
  if(!reqId) return;
  fetchDocCategories(reqId).then(function(out){
    if(!draft || draft.action !== "manage_doc_category" || draft.reqId !== reqId) return;
    draft.docCategoryOptions = out;
    var targetId = draft.docCategoryTargetId;
    draft.docCategoryParentOptions = out.filter(function(o){ return o.value !== targetId; });
    renderDraft();
  });
}
function loadDocHistory(id){
  return API.getAllPages("/api/req-docs/" + encodeURIComponent(id) + "/history")
    .then(function(items){
      return list(items).map(function(h){
        var parts = ["v" + (h.versionNo == null ? "?" : h.versionNo)];
        if(h.createdAt) parts.push(String(h.createdAt).replace("T", " ").slice(0, 16));
        if(h.savedBy) parts.push(h.savedBy);
        return { value: h.id, label: parts.join(" · ") };
      });
    }).catch(function(){ return []; });
}
function loadDocSiblings(doc, id){
  return API.getAllPages("/api/req-docs").then(function(items){
    return list(items).filter(function(x){
      return x && x.id !== id && (x.reqId || "") === (doc.reqId || "")
        && (x.parentId || "") === (doc.parentId || "");
    }).map(function(x){ return { value: x.id, label: x.title || x.id }; });
  }).catch(function(){ return []; });
}
function loadDocComments(id){
  return API.getAllPages("/api/req-docs/" + encodeURIComponent(id) + "/comments")
    .then(function(items){
      var out = [];
      function walk(items, depth){
        list(items).forEach(function(c){
          if(!c) return;
          var text = String(c.content || "").replace(/\s+/g, " ").trim();
          var label = (depth ? "↳ 回复 · " : "") + (c.userName ? c.userName + "：" : "") + (text || "（评论）");
          out.push({ value: c.id, label: label.length > 60 ? label.slice(0, 60) + "…" : label });
          walk(c.replies, depth + 1);
        });
      }
      walk(items, 0);
      return out;
    }).catch(function(){ return []; });
}
/* manage_doc：卡片内切换动作后按需补候选（换项目 / 历史版本 / 同级参照） */
function loadManageDocActionCandidates(){
  if(!draft || draft.action !== "manage_doc" || !draft.docId) return;
  var id = draft.docId, act = draft.docAction;
  function live(){ return !!draft && draft.docId === id && draft.docAction === act; }
  if(act === "move_project"){
    draft.docMoveProjectOptions = writableProjects()
      .filter(function(x){ return x.id !== draft.reqId; })
      .map(function(x){ return { value: x.id, label: x.name }; });
    renderDraft();
  } else if(act === "restore_version" && !(draft.docHistoryCandidates || []).length){
    loadDocHistory(id).then(function(out){
      if(live()){ draft.docHistoryCandidates = out; renderDraft(); }
    });
  } else if(act === "reorder" && !(draft.docOrderAnchorCandidates || []).length){
    API.get("/api/req-docs/" + encodeURIComponent(id)).then(function(doc){
      return loadDocSiblings(doc, id);
    }).then(function(out){
      if(live()){ draft.docOrderAnchorCandidates = out; renderDraft(); }
    }).catch(function(){ /* 取不到同级时仍可移到最前 / 最后 */ });
  }
}
function pickDoc(id){
  if(!id) return;
  readDraftInputs();
  var action = draft.action;
  if(["update_doc", "update_doc_body", "manage_doc", "manage_doc_share", "manage_doc_comments"].indexOf(action) < 0) return;
  draft.docId = id;
  draft.docQuery = "";
  missing = (missing || []).filter(function(m){ return m.field !== "docId"; });
  renderDraft();
  function live(){ return !!draft && draft.docId === id && draft.action === action; }
  API.get("/api/req-docs/" + encodeURIComponent(id)).then(function(doc){
    if(!live()) return;
    var scope = doc.reqId || "";
    draft.docTitle = doc.title || "";
    draft.reqId = scope;
    var p = writableProjects().filter(function(x){ return x.id === scope; })[0];
    draft.projectName = p ? p.name : "";
    if(!draft.docCurrentStatus) draft.docCurrentStatus = doc.status || "";
    draft.docPublished = !!doc.publishedAt;
    draft.docTrashed = !!doc.deletedAt;
    var jobs = [];
    if(action === "update_doc"){
      jobs.push(fetchDocCategories(scope).then(function(out){ if(live()) draft.docCategoryOptions = out; }));
      jobs.push(API.getAllPages("/api/req-docs").then(function(items){
        return list(items).filter(function(x){
          return x && x.id !== id && (x.reqId || "") === scope;
        }).map(function(x){ return { value: x.id, label: x.title || x.id }; });
      }).catch(function(){ return []; }).then(function(out){ if(live()) draft.docParentCandidates = out; }));
    }
    if(action === "manage_doc"){
      draft.docMoveProjectOptions = writableProjects()
        .filter(function(x){ return x.id !== scope; })
        .map(function(x){ return { value: x.id, label: x.name }; });
      if(draft.docAction === "restore_version"){
        jobs.push(loadDocHistory(id).then(function(out){ if(live()) draft.docHistoryCandidates = out; }));
      } else if(draft.docAction === "reorder"){
        jobs.push(loadDocSiblings(doc, id).then(function(out){ if(live()) draft.docOrderAnchorCandidates = out; }));
      }
    }
    if(action === "manage_doc_share"){
      jobs.push(API.get("/api/req-docs/" + encodeURIComponent(id) + "/share").then(function(s){
        if(live()) draft.shareActive = !!s;
      }).catch(function(){ /* 分享信息读取失败不影响生成 / 撤销 */ }));
    }
    if(action === "manage_doc_comments"){
      jobs.push(loadDocComments(id).then(function(out){ if(live()) draft.docCommentCandidates = out; }));
    }
    renderDraft();
    Promise.all(jobs).then(function(){ if(live()) renderDraft(); });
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
  if(draft.action === "delete_risk"){
    draft.riskTitle = ownerLabel(draft.riskCandidates, id) || draft.riskTitle || "";
    renderDraft();
    return;
  }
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

/* 版本候选补齐后，按动作补取该版本的人员 / 评论 / 文档 / 提测 / 快照 / 计划 */
function reloadVersionDependents(){
  if(!draft || !draft.versionId) return;
  var vid = draft.versionId, action = draft.action;
  var base = "/api/versions/" + encodeURIComponent(vid);
  function stale(){ return !draft || draft.action !== action || draft.versionId !== vid; }
  if(action === "manage_version_member"){
    if(draft.versionMemberAction === "remove" || draft.versionMemberAction === "remind"){
      API.getAllPagedGroups(base + "/members", {}, ["manual"]).then(function(rs){
        if(stale()) return;
        rs = rs || {};
        draft.versionMemberCurrentCount = rs.totalCount || 0;
        draft.versionMemberOptions = list(rs.manual).map(function(r){
          return { value: r.userId, label: r.userName || r.userId };
        });
        if(!draft.versionMemberId && draft.versionMemberQuery){
          var hit = draft.versionMemberOptions.filter(function(o){
            return o.label === draft.versionMemberQuery || o.label.indexOf(draft.versionMemberQuery) >= 0;
          });
          if(hit.length === 1) draft.versionMemberId = hit[0].value;
        }
        renderDraft();
      }).catch(function(){ /* 取不到名单时确认仍由服务端复核 */ });
    }
    return;
  }
  if(action === "manage_version_comment"){
    if(!draft.versionCommentAction || draft.versionCommentAction === "create") return;
    API.getAllPages(base + "/comments").then(function(items){
      if(stale()) return;
      draft.versionCommentCandidates = list(items).map(function(c){
        return { value: c.id, label: String(c.content || "").slice(0, 60) };
      });
      if(!draft.versionCommentId && draft.versionCommentQuery){
        var hit = items.filter(function(c){ return String(c.content || "").indexOf(draft.versionCommentQuery) >= 0; });
        if(hit.length === 1){ draft.versionCommentId = hit[0].id; draft.versionCommentPreview = hit[0].content; }
      }
      renderDraft();
    }).catch(function(){});
    return;
  }
  if(action === "manage_version_docs"){
    if(draft.versionDocAction === "unlink"){
      API.getAllPages(base + "/docs").then(function(rows){
        if(stale()) return;
        draft.versionDocCandidates = list(rows).filter(function(d){ return d.source === "manual"; })
          .map(function(d){ return { value: d.id, label: d.title || d.id }; });
        if(!draft.versionDocId && draft.versionDocQuery){
          var hit = draft.versionDocCandidates.filter(function(o){
            return o.label === draft.versionDocQuery || o.label.indexOf(draft.versionDocQuery) >= 0;
          });
          if(hit.length === 1) draft.versionDocId = hit[0].value;
        }
        renderDraft();
      }).catch(function(){});
    } else if(draft.versionDocAction === "link" && draft.versionDocQuery){
      API.getAllPages("/api/req-docs", { keyword: draft.versionDocQuery }).then(function(items){
        if(stale()) return;
        draft.versionDocCandidates = list(items).map(function(d){
          return { value: d.id, label: d.title || d.id };
        });
        if(draft.versionDocCandidates.length === 1) draft.versionDocId = draft.versionDocCandidates[0].value;
        renderDraft();
      }).catch(function(){});
    }
    return;
  }
  if(action === "receive_test_submission"){
    API.get(base + "/test-overview").then(function(ov){
      if(stale()) return;
      var rows = list(ov && ov.submissions);
      draft.versionSubmissionOptions = rows.map(function(r){
        return { value: r.id, round: r.roundNo, recipientCount: r.recipientCount, receivedCount: r.receivedCount,
          label: "第" + (r.roundNo == null ? "" : r.roundNo) + "轮 · " + (r.createdByName || "")
            + " · " + ((r.recipientCount || 0) - (r.receivedCount || 0)) + " 人待接收" };
      });
      if(!draft.versionSubmissionId){
        for(var i = 0; i < rows.length; i++){
          if(!rows[i].currentUserReceived){ draft.versionSubmissionId = rows[i].id; break; }
        }
        if(!draft.versionSubmissionId && rows.length) draft.versionSubmissionId = rows[0].id;
        var sub = rows.filter(function(r){ return r.id === draft.versionSubmissionId; })[0];
        if(sub){
          draft.versionSubmissionRound = sub.roundNo;
          draft.versionSubmissionRecipientCount = sub.recipientCount;
          draft.versionSubmissionReceivedCount = sub.receivedCount;
        }
      }
      renderDraft();
    }).catch(function(){});
    return;
  }
  if(action === "manage_delivery_note"){
    API.get(base + "/delivery-note").then(function(note){
      if(stale()) return;
      note = note || {};
      draft.deliveryNoteRevision = note.revision;
      draft.deliveryNoteSnapshotOptions = list(note.revisions).map(function(r){
        return { value: r.id, docNo: r.docNo, label: (r.docNo || "") + " · " + (r.tone || "") };
      });
      if(!draft.deliveryNoteSnapshotId && draft.deliveryNoteSnapshotOptions.length){
        draft.deliveryNoteSnapshotId = draft.deliveryNoteSnapshotOptions[0].value;
        draft.deliveryNoteDocNo = draft.deliveryNoteSnapshotOptions[0].docNo;
      }
      renderDraft();
    }).catch(function(){});
    return;
  }
  if(action === "manage_release_plan_share"){
    API.getAllPages(base + "/release-plans").then(function(rows){
      if(stale()) return;
      draft.releasePlanCandidates = list(rows).map(function(p){
        return { value: p.id, label: p.name || p.id };
      });
      if(!draft.planId && draft.planQuery){
        var hit = draft.releasePlanCandidates.filter(function(o){
          return o.label === draft.planQuery || o.label.indexOf(draft.planQuery) >= 0;
        });
        if(hit.length === 1) draft.planId = hit[0].value;
      }
      renderDraft();
    }).catch(function(){});
  }
}

/* set_branch_status：选候选后补取分支当前状态 */
function pickBranch(id){  if(!id) return;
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

/* manage_branch：选中分支后补齐当前名称 / 目标分支 / 备注 / 负责人，只改用户提到的字段 */
function pickManageBranch(id){
  if(!id) return;
  readDraftInputs();
  draft.branchId = id;
  draft.branchTitle = ownerLabel(draft.branchCandidates, id);
  missing = (missing || []).filter(function(m){ return m.field !== "branchId" && m.field !== "branchQuery"; });
  renderDraft();
  API.get("/api/branches/" + encodeURIComponent(id)).then(function(b){
    if(!draft || draft.action !== "manage_branch" || draft.branchId !== id) return;
    b = b || {};
    if(b.name) draft.branchName = b.name;
    draft.branchTargetBranch = b.targetBranch || "";
    draft.branchNote = b.note || "";
    if(b.ownerUserId){ draft.ownerUserId = b.ownerUserId; draft.ownerName = b.owner || ""; }
    if(b.status) draft.branchCurrentStatus = b.status;
    if(b.reqId && !draft.reqId) draft.reqId = b.reqId;
    renderDraft();
  }).catch(function(){ /* 取不到详情时仍可确认，服务端会复核 */ });
}

/* manage_branch：没有候选时按项目拉分支选项，方便直接下拉选择 */
function loadManageBranchOptions(){
  if(!draft || draft.action !== "manage_branch" || draft.branchAction === "create") return;
  if((draft.branchCandidates || []).length) return;
  var reqId = draft.reqId || "";
  draft.branchOptionsReq = reqId || "__all__";
  API.getAllPages("/api/branches/options", { project: reqId }).then(function(items){
    if(!draft || draft.action !== "manage_branch" || draft.branchAction === "create") return;
    if((draft.branchCandidates || []).length) return;
    draft.branchCandidates = list(items).map(function(b){
      return { value: b.id, label: b.name || b.id };
    });
    renderDraft();
  }).catch(function(){ /* 拉不到选项时仍可让用户重新描述分支名 */ });
}

function milestoneStatusLabel(status){
  if(status === "canceled") return "已取消";
  if(status === "achieved") return "已达成";
  if(status === "achieved_rolled_back") return "达成后回滚";
  if(status === "evidence_missing") return "缺少证据";
  if(status === "overdue") return "已逾期";
  if(status === "pending") return "进行中";
  return status || "";
}

/* milestone_action：选中里程碑后补齐当前状态与目标日期 */
function pickMilestoneAction(id){
  if(!id) return;
  readDraftInputs();
  draft.milestoneId = id;
  if(!draft.milestoneName) draft.milestoneName = ownerLabel(draft.milestoneCandidates, id);
  missing = (missing || []).filter(function(m){ return m.field !== "milestoneId" && m.field !== "milestoneQuery"; });
  renderDraft();
  API.get("/api/milestones/" + encodeURIComponent(id)).then(function(m){
    if(!draft || draft.action !== "milestone_action" || draft.milestoneId !== id) return;
    m = m || {};
    if(m.name) draft.milestoneName = m.name;
    draft.milestoneTargetDate = m.targetDate || "";
    draft.milestoneCurrentStatusName = milestoneStatusLabel(m.status);
    draft.milestoneRevision = typeof m.revision === "number" ? m.revision : null;
    if(m.reqId && !draft.reqId) draft.reqId = m.reqId;
    renderDraft();
  }).catch(function(){ /* 取不到时仍可确认，服务端会复核 */ });
}

/* milestone_action：选好项目后按项目拉里程碑选项 */
function loadMilestoneOptions(){
  if(!draft || draft.action !== "milestone_action" || !draft.reqId || draft.milestoneId) return;
  var reqId = draft.reqId;
  draft.milestoneOptionsReq = reqId;
  API.getAllPages("/api/milestones", { reqId: reqId }).then(function(rows){
    if(!draft || draft.action !== "milestone_action" || draft.reqId !== reqId || draft.milestoneId) return;
    draft.milestoneCandidates = list(rows).map(function(m){
      return { value: m.id, label: m.name || m.id };
    });
    renderDraft();
  }).catch(function(){ /* 拉不到选项时仍可让用户重新描述里程碑名 */ });
}

/* delete_risk：选好项目后按项目拉风险选项（分页接口，循环拉全） */
function fetchRiskOptionsAll(reqId){
  var all = [], off = 0, guard = 0, LIMIT = 100;
  function next(){
    return API.get("/api/project-risks", { reqId: reqId, offset: off, limit: LIMIT }).then(function(data){
      data = data || {};
      all = all.concat(data.items || []);
      off += LIMIT;
      guard++;
      if(data.hasMore && guard < 200) return next();
      return all;
    });
  }
  return next();
}
function loadRiskOptions(){
  if(!draft || draft.action !== "delete_risk" || !draft.reqId || draft.riskId) return;
  var reqId = draft.reqId;
  draft.riskOptionsReq = reqId;
  fetchRiskOptionsAll(reqId).then(function(rows){
    if(!draft || draft.action !== "delete_risk" || draft.reqId !== reqId || draft.riskId) return;
    draft.riskCandidates = list(rows).map(function(r){
      return { value: r.id, label: r.title || r.id };
    });
    renderDraft();
  }).catch(function(){ /* 拉不到选项时仍可让用户重新描述风险标题 */ });
}

/* manage_category：按项目重算目标 / 迁移目标 / 同级参照候选 */
function loadManageCategoryOptions(){
  if(!draft || draft.action !== "manage_category" || !draft.reqId) return;
  var reqId = draft.reqId, action = draft.action;
  draft.categoryOptionsReq = reqId;
  API.getAllPages("/api/categories", { project: reqId }).then(function(rows){
    if(!draft || draft.action !== action || draft.reqId !== reqId) return;
    var cats = list(rows);
    draft.categoryTargetOptions = cats.map(function(c){ return { value: c.id, label: c.name }; });
    var target = null;
    for(var i = 0; i < cats.length; i++){
      if(cats[i].id === draft.categoryTargetId){ target = cats[i]; break; }
    }
    if(target){
      var parentKey = target.parentId || "";
      var siblings = cats.filter(function(c){ return (c.parentId || "") === parentKey; });
      draft.categorySiblingCount = siblings.length;
      draft.categoryOrderAnchorOptions = siblings.filter(function(c){ return c.id !== target.id; })
        .map(function(c){ return { value: c.id, label: c.name }; });
    } else {
      draft.categorySiblingCount = null;
      draft.categoryOrderAnchorOptions = [];
    }
    draft.categoryMoveTargetOptions = cats.filter(function(c){ return c.id !== draft.categoryTargetId; })
      .map(function(c){ return { value: c.id, label: c.name }; });
    renderDraft();
  }).catch(function(){ /* 分类加载失败时仍可确认，服务端会校验 */ });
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
    API.getAllPages("/api/categories", { project: d.reqId }).then(function(cats){
      if(!draft || draft.action !== "update_demand" || draft.demandId !== id) return;
      draft.categoryOptions = list(cats).map(function(c){ return { value: c.id, label: c.name }; });
      renderDraft();
    }).catch(function(){ /* 分类加载失败不阻塞其它字段 */ });
  }).catch(function(ex){
    appendError((ex && ex.message) || "需求不存在或无权查看");
  });
}

/* 通知偏好：切事件后补取该事件的当前渠道，避免把上一事件的开关当成新事件的值 */
function hydrateNotifyPrefEvent(){
  if(!draft || draft.action !== "manage_notification_prefs" || !draft.notifyPrefEventType) return;
  var type = draft.notifyPrefEventType;
  API.get("/api/auth/notification-preferences").then(function(d){
    if(!draft || draft.action !== "manage_notification_prefs" || draft.notifyPrefEventType !== type) return;
    var items = (d && d.preferences) || [], hit = null;
    for(var i = 0; i < items.length; i++){
      if(items[i] && items[i].eventType === type){ hit = items[i]; break; }
    }
    if(!hit) hit = { inApp:true, email:false, wecom:null };
    draft.notifyPrefCurrentInApp = !!hit.inApp;
    draft.notifyPrefCurrentEmail = !!hit.email;
    draft.notifyPrefCurrentWecom = hit.wecom == null ? null : !!hit.wecom;
    draft.notifyPrefInApp = type === "scheduled_reminder" ? true : !!hit.inApp;
    draft.notifyPrefEmail = !!hit.email;
    draft.notifyPrefWecom = hit.wecom == null ? null : !!hit.wecom;
    missing = (missing || []).filter(function(m){ return m.field !== "notifyPrefChange"; });
    renderDraft();
  }).catch(function(){ /* 取不到时沿用草稿值，保存时服务端会复核 */ renderDraft(); });
}

/* 报告订阅：切周报 / 版本报告后补取该类型的当前订阅，默认从当前值开始改 */
function hydrateReportSubscription(){
  if(!draft || draft.action !== "manage_automation" || draft.automationAction !== "report") return;
  var type = draft.reportType;
  if(!type) return;
  API.get("/api/automation").then(function(d){
    if(!draft || draft.action !== "manage_automation" || draft.automationAction !== "report"
      || draft.reportType !== type) return;
    var reports = (d && d.reports) || {};
    var sub = reports[type] || {};
    draft.reportMailEnabled = reports.mailEnabled !== false;
    draft.reportCurrentEnabled = !!sub.enabled;
    draft.reportCurrentChannels = sub.channels || "inapp";
    if(type === "weekly"){
      draft.reportCurrentWeekday = sub.weekday == null ? 5 : Number(sub.weekday);
      draft.reportCurrentSendHour = sub.sendHour == null ? 17 : Number(sub.sendHour);
    }
    draft.reportEnabled = draft.reportCurrentEnabled;
    draft.reportChannels = draft.reportCurrentChannels;
    if(type === "weekly"){
      draft.reportWeekday = draft.reportCurrentWeekday;
      draft.reportSendHour = draft.reportCurrentSendHour;
    }
    missing = (missing || []).filter(function(m){ return m.field !== "reportChange"; });
    renderDraft();
  }).catch(function(){ /* 取不到时沿用草稿值，保存时服务端会复核 */ });
}

/* 催办：从候选补选一个逾期工作项，加入清单并清掉未匹配提示 */
function pickNudgeTask(id){
  if(!id || !draft || draft.action !== "manager_nudge") return;
  readDraftInputs();
  if((draft.nudgeTaskIds || []).indexOf(id) < 0){
    draft.nudgeTaskIds = (draft.nudgeTaskIds || []).concat([id]);
    draft.nudgeTaskTitles = (draft.nudgeTaskTitles || []).concat([ownerLabel(draft.nudgeCandidates, id)]);
  }
  draft.nudgeAll = false;
  draft.nudgeUnresolvedQueries = [];
  missing = (missing || []).filter(function(m){
    return m.field !== "nudgeQueries" && m.field !== "nudgeTaskIds";
  });
  renderDraft();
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
    else {
      if(draft.demandAction === "candidate" && !draft.versionId) need.push("候选版本");
      if(draft.demandAction === "defer" && !draft.demandDecisionDueDate) need.push("复核日期");
      if(NOTE_REQUIRED[draft.demandAction] && !(draft.note || "").trim()) need.push((ACTION_NAME[draft.demandAction] || "") + "原因");
    }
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
  } else if(draft.action === "create_demand_tasks"){
    var dtItems = draft.demandTaskItems || [];
    var dtReady = dtItems.filter(function(it){ return !it.disabledReason && it.selected !== false; }).length;
    if(!dtItems.length) need.push("可新建工作项的需求");
    else if(!dtReady) need.push("至少一条勾选的可新建需求");
    else if(dtReady > 20) need.push("单次不超过 20 条的勾选需求");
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
    if(draft.docSourceKind === "ai_file" && !(draft.content || "").trim()) need.push("上传文件正文");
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
  } else if(draft.action === "record_release"){
    if(!draft.versionId) need.push("版本");
    if(!draft.releaseResult) need.push("发布结果");
    if(!(draft.releaseTaskCount || (draft.releaseTaskIds || []).length)) need.push("实际发布工作项");
    if(draft.releaseResult === "failed" && !(draft.releaseFailureReason || "").trim()) need.push("失败原因");
    if(draft.releaseNeedsDeviation && !(draft.releaseDeviationReason || "").trim()) need.push("未按计划发布的原因");
  } else if(draft.action === "release_plan_action"){
    if(!draft.releasePlanAction) need.push("发布计划动作");
    if(!draft.versionId) need.push("版本");
    if(!draft.releasePlanId) need.push("发布计划");
    if(!(draft.releasePlanActionNote || "").trim()) need.push("操作原因");
  } else if(draft.action === "demand_delivery_judge"){
    if(!draft.demandId) need.push("需求");
    if(draft.deliveryAction !== "revoke" && !draft.deliveryStage) need.push("人工判定阶段");
    if(!(draft.deliveryNote || "").trim()) need.push("判定原因");
  } else if(draft.action === "set_branch_status"){
    if(!draft.branchId) need.push("目标分支");
    if(!draft.branchStatus) need.push("目标状态");
  } else if(draft.action === "task_lifecycle"){
    if(!draft.taskId) need.push("目标工作项");
    else if(!draft.taskLifecycleAction) need.push("生命周期动作");
    else if(draft.taskLifecycleAction === "cancel"){
      if(!draft.taskLifecycleReason) need.push("取消原因");
      if(!(draft.taskLifecycleNote || "").trim()) need.push("取消说明");
    } else if(draft.taskLifecycleAction === "uncancel" && !(draft.taskLifecycleNote || "").trim()){
      need.push("恢复说明");
    }
  } else if(draft.action === "copy_task"){
    if(!draft.taskId) need.push("要复制的工作项");
  } else if(draft.action === "move_task_project"){
    if(!draft.taskId) need.push("目标工作项");
    if(!draft.taskMoveProjectId) need.push("目标项目");
  } else if(draft.action === "subtask_action"){
    if(!draft.taskId) need.push("工作项");
    else if(!draft.subtaskAction) need.push("检查项动作");
    else if(!draft.subtaskId) need.push("检查项");
    else if(draft.subtaskAction === "rename" && !(draft.subtaskTitle || "").trim()) need.push("检查项新标题");
  } else if(draft.action === "claim_test"){
    if(!draft.taskId) need.push("目标工作项");
    else if(!draft.testClaimAction) need.push("测试负责人动作");
    else if(draft.testClaimAction === "assign" && !draft.testerUserId) need.push("测试负责人");
  } else if(draft.action === "timer_control"){
    if(!draft.taskId) need.push("目标工作项");
    if(!draft.timerAction) need.push("计时动作");
  } else if(draft.action === "manage_watchers"){
    if(!draft.watcherTargetType) need.push("关注对象类型");
    else if(!draft.watcherTargetId) need.push("关注对象");
    if(!draft.watcherUserId) need.push("成员");
    if(!draft.watcherAction) need.push("关注动作");
  } else if(draft.action === "demand_trash"){
    if(!draft.demandTrashAction) need.push("删除动作");
    else if(!draft.demandId) need.push("目标需求");
  } else if(draft.action === "manage_demand_docs"){
    if(!draft.demandDocAction) need.push("文档关联动作");
    else if(!draft.demandId) need.push("目标需求");
    else if(!draft.docId) need.push("目标文档");
  } else if(draft.action === "reorder_demand"){
    if(!draft.demandOrderPosition) need.push("移动位置");
    else if(!draft.demandId) need.push("要移动的需求");
    else if((draft.demandOrderPosition === "before" || draft.demandOrderPosition === "after")
      && !draft.demandOrderAnchorId) need.push("参照需求");
  } else if(draft.action === "manage_comment"){
    if(!draft.commentTargetType) need.push("评论所属对象");
    else if(draft.commentTargetType === "demand" ? !draft.demandId : !draft.taskId) need.push("评论目标");
    else if(!draft.commentAction) need.push("评论动作");
    else if(!draft.commentId) need.push("目标评论");
    else if(draft.commentAction === "edit" && !(draft.commentContent || "").trim()) need.push("新的评论内容");
  } else if(draft.action === "update_doc_body"){
    if(!draft.docId) need.push("目标文档");
    else if(!(draft.content || "").trim()) need.push("要写入的正文");
  } else if(draft.action === "manage_doc"){
    if(!draft.docId) need.push("目标文档");
    else if(!draft.docAction) need.push("文档动作");
    else if(draft.docAction === "status" && !draft.docStatus) need.push("目标状态");
    else if(draft.docAction === "move_project" && !draft.docMoveProjectId) need.push("目标项目");
    else if(draft.docAction === "restore_version" && !draft.docHistoryId) need.push("历史版本");
    else if(draft.docAction === "reorder"){
      if(!draft.docOrderPosition) need.push("移动位置");
      else if((draft.docOrderPosition === "before" || draft.docOrderPosition === "after")
        && !draft.docOrderAnchorId) need.push("参照文档");
    }
  } else if(draft.action === "manage_doc_share"){
    if(!draft.docId) need.push("目标文档");
    else if(!draft.shareAction) need.push("分享动作");
    else if(draft.shareAction === "notify"){
      if(!draft.shareNotifyScope) need.push("通知范围");
      else if(draft.shareNotifyScope === "users" && !(draft.shareUserIds || []).length) need.push("通知谁");
    }
  } else if(draft.action === "manage_doc_comments"){
    if(!draft.docId) need.push("目标文档");
    else if(!draft.docCommentAction) need.push("评论动作");
    else if(draft.docCommentAction === "create"){
      if(!(draft.docCommentContent || "").trim()) need.push("评论正文");
      if((draft.docMentionNames || []).length && !(draft.docMentionUserIds || []).length) need.push("要 @ 的成员");
    } else if(!draft.docCommentId){
      need.push("目标评论");
    } else if(draft.docCommentAction === "edit" && !(draft.docCommentContent || "").trim()){
      need.push("新的评论内容");
    } else if(draft.docCommentAction === "react" && !(draft.docEmoji || "").trim()){
      need.push("表情");
    }
  } else if(draft.action === "manage_doc_category"){
    if(!draft.docCategoryAction) need.push("分类动作");
    else if(draft.docCategoryAction === "create"){
      if(!draft.reqId) need.push("所属项目");
      if(!(draft.docCategoryNameValue || "").trim()) need.push("分类名称");
    } else {
      if(!draft.reqId) need.push("所属项目");
      if(!draft.docCategoryTargetId) need.push("目标分类");
      else if(draft.docCategoryAction === "rename" && !(draft.docCategoryNameValue || "").trim()) need.push("分类新名称");
      else if(draft.docCategoryAction === "visibility"){
        if(!draft.docCategoryVisibility) need.push("可见范围");
        else if(draft.docCategoryVisibility === "members"
          && !(draft.docCategoryMemberIds || []).length) need.push("指定成员");
      }
    }
  } else if(draft.action === "manage_doc_template"){
    if(!draft.docTemplateAction) need.push("模板动作");
    else if(draft.docTemplateAction === "delete"){
      if(!draft.docTemplateId) need.push("目标模板");
    } else {
      if(!(draft.docTemplateName || "").trim()) need.push("模板名称");
      if(!(draft.docTemplateContent || "").trim()) need.push("模板正文骨架");
    }
  } else if(draft.action === "manage_test_case"){
    if(!draft.reqId) need.push("所属项目");
    if(!draft.caseAction) need.push("用例动作");
    else if(draft.caseAction === "copy" || draft.caseAction === "delete"){
      if(!draft.caseId) need.push("目标用例");
    } else {
      if(!(draft.caseTargetIds || []).length && !draft.caseModuleAll) need.push("要处理的用例");
      if((draft.caseUnmatchedQueries || []).length) need.push("可唯一匹配的用例");
      if(draft.caseAction === "batch_update" && !draft.priority && !draft.caseMoveModuleId) need.push("至少一个要调整的字段");
      if(draft.caseAction === "move" && !draft.caseMoveModuleId) need.push("目标目录");
      if(draft.caseAction === "reorder" && !draft.caseOrderPosition) need.push("排序位置");
    }
  } else if(draft.action === "manage_test_plan"){
    if(!draft.reqId) need.push("所属项目");
    if(!draft.planAction) need.push("计划动作");
    else if(draft.planAction === "batch_status" || draft.planAction === "batch_version" || draft.planAction === "batch_delete"){
      if(!(draft.planTargetIds || []).length) need.push("目标测试计划");
      if((draft.planUnmatchedQueries || []).length) need.push("可唯一匹配的测试计划");
      if(draft.planAction === "batch_status" && !draft.planBatchStatus) need.push("目标状态");
      if(draft.planAction === "batch_version" && !draft.planBatchVersionId) need.push("关联版本");
    } else {
      if(!draft.planId) need.push("目标测试计划");
      else if(draft.planAction === "set_required"){
        if(!(draft.planCaseIds || []).length) need.push("计划内要调整的用例");
        if(draft.planRequired == null) need.push("是否发布必测");
        if((draft.planCaseUnmatched || []).length) need.push("可唯一匹配的用例");
      } else if(draft.planAction === "add_cases" || draft.planAction === "add_regression"){
        if(!(draft.planCaseIds || []).length) need.push("要加入计划的用例");
        if((draft.planCaseUnmatched || []).length) need.push("可唯一匹配的用例");
      }
    }
  } else if(draft.action === "manage_case_set"){
    if(!draft.reqId) need.push("所属项目");
    if(!draft.caseSetAction) need.push("用例集动作");
    else if(draft.caseSetAction === "create" || draft.caseSetAction === "update"){
      if(!draft.caseSetId && draft.caseSetAction === "update") need.push("目标用例集");
      if(!(draft.caseSetName || "").trim()) need.push("用例集名称");
      if(draft.caseSetVisibility === "members" && !(draft.caseSetMemberIds || []).length) need.push("指定成员");
    } else if(draft.caseSetAction === "order"){
      if(!draft.caseSetId) need.push("目标用例集");
      if(!draft.caseModuleOrderPosition) need.push("排序位置");
    } else if(draft.caseSetAction === "add_members" || draft.caseSetAction === "remove_members"){
      if(!draft.caseSetId) need.push("目标用例集");
      if(!(draft.caseTargetIds || []).length) need.push(draft.caseSetAction === "add_members" ? "要加入的用例" : "要移出的用例");
      if((draft.caseUnmatchedQueries || []).length) need.push("可唯一匹配的用例");
    } else if(!draft.caseSetId){
      need.push("目标用例集");
    }
  } else if(draft.action === "manage_test_module"){
    if(!draft.reqId) need.push("所属项目");
    if(!draft.caseModuleAction) need.push("目录动作");
    else if(draft.caseModuleAction === "create"){
      if(!(draft.title || "").trim()) need.push("目录名称");
    } else {
      if(!draft.caseModuleNodeId) need.push("目标目录");
      else if(draft.caseModuleAction === "rename" && !(draft.title || "").trim()) need.push("目录新名称");
      else if(draft.caseModuleAction === "order" && !draft.caseModuleOrderPosition) need.push("排序位置");
    }
  } else if(draft.action === "manage_case_comment"){
    if(!draft.reqId) need.push("所属项目");
    if(!draft.caseId) need.push("目标用例");
    if(!draft.caseCommentAction) need.push("评论动作");
    else if(draft.caseCommentAction === "create"){
      if(!(draft.content || "").trim()) need.push("评论正文");
      if((draft.mentionNames || []).length && !(draft.mentionUserIds || []).length) need.push("要 @ 的成员");
    } else if(!draft.caseCommentId){
      need.push("目标评论");
    }
  } else if(draft.action === "manage_version_member"){
    if(!draft.reqId) need.push("所属项目");
    if(!draft.versionId) need.push("目标版本");
    if(!draft.versionMemberAction) need.push("人员动作");
    else if(draft.versionMemberAction === "add"){
      if(!(draft.versionMemberIds || []).length && !(draft.versionMemberNames || []).length) need.push("加入成员");
      if((draft.versionMemberNames || []).length && !(draft.versionMemberIds || []).length) need.push("可唯一匹配的成员");
    } else if(draft.versionMemberAction === "remove" && !draft.versionMemberId){
      need.push("要移出的成员");
    }
  } else if(draft.action === "manage_version_comment"){
    if(!draft.reqId) need.push("所属项目");
    if(!draft.versionId) need.push("目标版本");
    if(!draft.versionCommentAction) need.push("评论动作");
    else if(draft.versionCommentAction === "create" || draft.versionCommentAction === "edit"){
      if(!(draft.content || "").trim()) need.push("评论正文");
      if((draft.mentionNames || []).length && !(draft.mentionUserIds || []).length) need.push("要 @ 的成员");
      if(draft.versionCommentAction === "edit" && !draft.versionCommentId) need.push("目标评论");
    } else if(!draft.versionCommentId){
      need.push("目标评论");
    }
  } else if(draft.action === "manage_version_docs"){
    if(!draft.reqId) need.push("所属项目");
    if(!draft.versionId) need.push("目标版本");
    if(!draft.versionDocAction) need.push("文档动作");
    else if(!draft.versionDocId) need.push("目标文档");
  } else if(draft.action === "receive_test_submission"){
    if(!draft.reqId) need.push("所属项目");
    if(!draft.versionId) need.push("目标版本");
    if(!draft.versionSubmissionId) need.push("提测单");
  } else if(draft.action === "manage_delivery_note"){
    if(!draft.reqId) need.push("所属项目");
    if(!draft.versionId) need.push("目标版本");
    if(!draft.deliveryNoteAction) need.push("交付说明动作");
    else if(draft.deliveryNoteAction === "revoke" && !draft.deliveryNoteSnapshotId) need.push("要撤销分享的快照");
  } else if(draft.action === "manage_release_plan_share"){
    if(!draft.reqId) need.push("所属项目");
    if(!draft.versionId) need.push("目标版本");
    if(!draft.planId) need.push("发布计划");
    if(!draft.planShareAction) need.push("分享动作");
  } else if(draft.action === "manage_branch"){
    if(!draft.branchAction) need.push("分支操作");
    else if(draft.branchAction === "create"){
      if(!(draft.branchName || "").trim()) need.push("分支名");
    } else if(!draft.branchId){
      need.push("目标分支");
    }
  } else if(draft.action === "milestone_action"){
    if(!draft.reqId) need.push("所属项目");
    else if(!draft.milestoneId) need.push("目标里程碑");
    else if(!draft.milestoneAction) need.push("里程碑动作");
    else if(draft.milestoneAction === "reschedule" && !draft.milestoneTargetDate) need.push("新的目标日期");
    else if((draft.milestoneAction === "reschedule" || draft.milestoneAction === "cancel"
      || draft.milestoneAction === "revoke") && !String(draft.milestoneReason || "").trim()) need.push("原因");
  } else if(draft.action === "delete_risk"){
    if(!draft.reqId) need.push("所属项目");
    else if(!draft.riskId) need.push("要删除的风险");
  } else if(draft.action === "manage_category"){
    if(!draft.reqId) need.push("所属项目");
    else if(!draft.categoryAction) need.push("分类操作");
    else if(!draft.categoryTargetId) need.push("目标分类");
    else if(draft.categoryAction === "reorder"){
      if(!draft.categoryOrderPosition) need.push("排序位置");
      else if((draft.categoryOrderPosition === "before" || draft.categoryOrderPosition === "after")
        && !draft.categoryOrderAnchorId) need.push("同级参照分类");
    }
  } else if(draft.action === "manage_dependency"){
    if(!draft.taskId) need.push("后继工作项");
    else if(!draft.dependsOnTaskId) need.push("前驱工作项");
    else if(!draft.dependencyAction) need.push("依赖操作");
    else if(!draft.dependencyId) need.push("已有依赖");
  } else if(draft.action === "manage_project"){
    if(!draft.projectAction) need.push("项目操作");
    else if(draft.projectAction === "create"){
      if(!String(draft.projectNameValue || "").trim()) need.push("项目名称");
    } else if(!draft.projectId){
      need.push("要操作的项目");
    } else if(draft.projectAction === "delete"){
      if(!String(draft.projectDeleteConfirm || "").trim()) need.push("项目全名确认");
      else if(draft.projectDeleteConfirm.trim() !== String(draft.projectTitle || "")) need.push("与项目名一致的全名");
    } else if(draft.projectAction === "reorder"){
      if(!draft.projectOrderPosition) need.push("排序位置");
      else if((draft.projectOrderPosition === "before" || draft.projectOrderPosition === "after")
        && !draft.projectOrderAnchorId) need.push("参照项目");
    } else if(draft.projectAction === "move_set"){
      if(!draft.projectSetTouched && !draft.projectSetId && draft.projectSetName !== "未分组") need.push("目标项目集");
    } else if(draft.projectAction === "first_release"){
      if(!draft.projectFirstReleaseDate) need.push("首版上线日期");
    } else if(draft.projectAction === "update"
      && !String(draft.projectNameValue || "").trim()
      && !String(draft.projectDescription || "").trim()
      && !String(draft.projectObjective || "").trim()
      && !draft.projectOwnerUserId && !draft.projectStatus
      && !draft.projectPlannedStart && !draft.projectPlannedEnd){
      need.push("至少一个要更新的字段");
    }
  } else if(draft.action === "manage_project_set"){
    if(!draft.setAction) need.push("项目集操作");
    else if(draft.setAction === "create"){
      if(!String(draft.setNameValue || "").trim()) need.push("项目集名称");
    } else if(!draft.setId){
      need.push("要操作的项目集");
    } else if(draft.setAction === "reorder"){
      if(!draft.setOrderPosition) need.push("排序位置");
      else if((draft.setOrderPosition === "before" || draft.setOrderPosition === "after")
        && !draft.setOrderAnchorId) need.push("参照项目集");
    } else if(draft.setAction === "update"
      && !String(draft.setNameValue || "").trim()
      && !String(draft.setDescription || "").trim()
      && !draft.setOwnerUserId && !draft.setStatus && !draft.setColor
      && !draft.setPlannedStart && !draft.setPlannedEnd){
      need.push("至少一个要更新的字段");
    }
  } else if(draft.action === "manage_column"){
    if(!draft.columnAction) need.push("看板列操作");
    else if(draft.columnAction === "create"){
      if(!String(draft.columnNameValue || "").trim()) need.push("列名");
    } else if(!draft.columnId){
      need.push("要操作的看板列");
    } else if(draft.columnAction === "order"){
      if(!draft.columnOrderPosition) need.push("排序位置");
      else if((draft.columnOrderPosition === "before" || draft.columnOrderPosition === "after")
        && !draft.columnOrderAnchorId) need.push("参照看板列");
    } else if(draft.columnAction === "update"
      && !String(draft.columnNameValue || "").trim() && !draft.columnColor && !draft.columnRule){
      need.push("至少一个要更新的字段");
    }
  } else if(draft.action === "manage_transition"){
    if(!draft.transitionAction) need.push("流转操作");
    else if(draft.transitionAction === "save"){
      if(!draft.transitionFromId) need.push("来源列");
      else if(!draft.transitionToId) need.push("目标列");
      else if(draft.transitionFromId === draft.transitionToId) need.push("不同的目标列");
      else if(!draft.transitionRule) need.push("流转规则");
    }
  } else if(draft.action === "manage_member"){
    if(!draft.memberAction) need.push("成员操作");
    else if((draft.memberUserIds || []).length > 0){
      if((draft.memberUnresolvedQueries || []).length) need.push("未匹配的成员");
      else if(draft.memberAction !== "role" && draft.memberAction !== "department") need.push("批量仅支持角色或部门");
      else if(draft.memberAction === "role" && !draft.memberRole) need.push("空间角色");
    } else if(!draft.memberUserId){
      need.push("要操作的成员");
    } else if(draft.memberAction === "role" && !draft.memberRole){
      need.push("空间角色");
    } else if(draft.memberAction === "remove"
      && String(draft.memberDeleteConfirm || "").trim() !== String(draft.memberName || "")){
      need.push("输入成员姓名确认");
    }
  } else if(draft.action === "manage_invite"){
    if(!draft.inviteAction) need.push("邀请操作");
    else if(draft.inviteAction === "revoke" && !draft.inviteTargetId) need.push("要撤销的邀请");
    else if(draft.inviteAction === "create" && (draft.inviteUnresolvedGrants || []).length){
      need.push("未匹配的预分配项目");
    }
  } else if(draft.action === "manage_space"){
    if(!draft.spaceAction) need.push("空间操作");
    else if(draft.spaceAction === "rename" && !String(draft.spaceName || "").trim()){
      need.push("新的空间名称");
    } else if(draft.spaceAction === "delete"
      && String(draft.spaceDeleteConfirm || "").trim() !== String(draft.spaceCurrentName || "")){
      need.push("输入空间名称确认");
    }
  } else if(draft.action === "manage_policy"){
    if(!draft.policyAction) need.push("权限策略");
    else if(draft.policyAction === "access_policy"){
      if((draft.policyUnresolvedCaps || []).length) need.push("可识别的能力");
      else if((draft.policyWriteCaps || []).indexOf("edit_workitem") < 0) need.push("「可参与」保留编辑工作项");
    } else if(draft.policyAction === "member_labels"){
      if(!draft.policyLabelKind) need.push("标签类别");
      else if(!(draft.policyLabelValues || []).length) need.push("标签值");
    } else if((draft.policyUnresolvedScopes || []).length){
      need.push("可识别的身份");
    } else if(!(draft.policyScopes || []).length){
      need.push("至少一个可操作身份");
    }
  } else if(draft.action === "manage_profile"){
    var profName = String(draft.profileDisplayName || "").trim();
    var profEmail = draft.profileEmail != null
      ? String(draft.profileEmail).trim() : String(draft.profileCurrentEmail || "").trim();
    var nameChanged = !!profName && profName !== String(draft.profileCurrentDisplayName || "").trim();
    var emailChanged = profEmail !== String(draft.profileCurrentEmail || "").trim();
    if(!profName) need.push("显示名");
    else if(!nameChanged && !emailChanged) need.push("要修改的内容");
  } else if(draft.action === "manage_notification_prefs"){
    if(!draft.notifyPrefEventType) need.push("通知事件");
    else {
      var sameWecom = draft.notifyPrefWecom == null
        ? draft.notifyPrefCurrentWecom == null
        : draft.notifyPrefCurrentWecom != null && !!draft.notifyPrefWecom === !!draft.notifyPrefCurrentWecom;
      var prefSame = !!draft.notifyPrefInApp === !!draft.notifyPrefCurrentInApp
        && !!draft.notifyPrefEmail === !!draft.notifyPrefCurrentEmail && sameWecom;
      if(prefSame) need.push("要调整的渠道");
    }
  } else if(draft.action === "manage_work_hours"){
    if(draft.workStartHour == null || draft.workStartHour < 0 || draft.workStartHour > 23) need.push("上班时间");
    else if(draft.workEndHour == null || draft.workEndHour < 1 || draft.workEndHour > 24) need.push("下班时间");
    else if(draft.workEndHour <= draft.workStartHour) need.push("晚于上班时间的下班时间");
    else if(draft.workMaxHours == null || draft.workMaxHours < 1 || draft.workMaxHours > 24) need.push("每天最多小时");
    else if(draft.workStartHour === draft.workCurrentStartHour && draft.workEndHour === draft.workCurrentEndHour
      && draft.workMaxHours === draft.workCurrentMaxHours) need.push("要调整的计时设置");
  } else if(draft.action === "manage_automation"){
    if(!draft.automationAction) need.push("自动化操作");
    else if(draft.automationAction === "rules"){
      if(draft.automationOverdueDays == null || draft.automationOverdueDays < 1
        || draft.automationOverdueDays > 30) need.push("逾期提醒天数");
      else {
        var anyRuleDiff = false, rulesNow = draft.automationRules || {};
        var rulesBefore = draft.automationCurrentRules || {};
        for(var ruleKey in rulesNow){
          if(!!rulesNow[ruleKey] !== !!rulesBefore[ruleKey]){ anyRuleDiff = true; break; }
        }
        var curDays = draft.automationCurrentOverdueDays == null ? 3 : draft.automationCurrentOverdueDays;
        if(!anyRuleDiff && draft.automationOverdueDays === curDays) need.push("要调整的规则");
      }
    } else if(!draft.reportType) need.push("报告类型");
    else if(draft.automationAction === "report_send"){
      if(draft.reportType === "version" && !draft.reportVersionId) need.push("要发送的版本");
    } else {
      if(draft.reportEnabled == null) need.push("订阅开关");
      if(!draft.reportChannels) need.push("发送渠道");
      if(draft.reportType === "weekly"){
        if(draft.reportWeekday == null) need.push("发送星期");
        if(draft.reportSendHour == null) need.push("发送时间");
      }
      if(!!draft.reportEnabled === !!draft.reportCurrentEnabled
        && String(draft.reportChannels || "") === String(draft.reportCurrentChannels || "")
        && (draft.reportType !== "weekly"
          || (draft.reportWeekday === draft.reportCurrentWeekday
            && draft.reportSendHour === draft.reportCurrentSendHour))){
        need.push("要调整的订阅内容");
      }
    }
  } else if(draft.action === "manager_nudge"){
    if(!(draft.nudgeTaskIds || []).length) need.push("逾期工作项");
    else if((draft.nudgeTaskIds || []).length > 100) need.push("最多 100 个工作项");
  } else if(draft.action === "manage_notify"){
    if(draft.notifyEnabled == null || draft.notifyInAppEnabled == null) need.push("推送开关");
    else if(!draft.notifyChannel) need.push("推送渠道");
    else if(!!draft.notifyEnabled === !!draft.notifyCurrentEnabled
      && !!draft.notifyInAppEnabled === !!draft.notifyCurrentInAppEnabled
      && String(draft.notifyChannel) === String(draft.notifyCurrentChannel || "")) need.push("要调整的推送设置");
  } else if(draft.action === "manage_gantt_share"){
    if(!draft.ganttShareAction) need.push("分享操作");
  } else if(draft.action === "manage_gantt_baseline"){
    if(!draft.baselineAction) need.push("基线操作");
  } else if(draft.action === "risk_from_task"){
    if(!draft.taskId) need.push("要转为风险的工作项");
    if(!draft.riskKind) need.push("风险来源");
  } else if(draft.action === "branch_outcome"){
    if(!draft.branchOutcome) need.push("人工判定结果");
    else if(!(draft.branchOutcomeIds || []).length) need.push("要判定的分支");
    else if((draft.branchOutcome === "canceled" || draft.branchOutcome === "ignored")
      && !String(draft.branchOutcomeReason || "").trim()){
      need.push("取消或忽略的理由");
    }
  } else if(draft.action === "manage_release_prep"){
    if(!draft.releasePlanId) need.push("发布计划");
    else if(!draft.prepAction) need.push("发布准备操作");
    else if(draft.prepAction === "check" || draft.prepAction === "uncheck"){
      if(!draft.prepTaskId) need.push("要确认的工作项");
      else if(draft.prepAction === "check" && !draft.prepState) need.push("确认结果");
    }
  } else if(draft.action === "manage_priorities"){
    if(!draft.priorityAction) need.push("优先级操作");
    else if(draft.priorityAction === "update"){
      if(!draft.priorityCode) need.push("优先级档位");
      else if(!String(draft.priorityName || "").trim()) need.push("新的显示名");
      else if(String(draft.priorityName || "").trim() === String(draft.priorityCurrentName || "").trim()
        && String(draft.priorityColor || "").toUpperCase() === String(draft.priorityCurrentColor || "").toUpperCase()){
        need.push("要调整的显示名或颜色");
      }
    }
  } else if(draft.action === "manage_catchup"){
    if(!draft.catchupAction) need.push("补记操作");
    else if(draft.catchupAction === "decision"){
      if(!draft.catchupDraftKey) need.push("补记对象");
      else if(!draft.catchupDecision) need.push("处理方式");
      else if(draft.catchupDecision === "answer" && !draft.catchupAnswer) need.push("当前状态");
    } else if(draft.catchupAction === "time" && !(draft.catchupTimeCells || []).length){
      need.push("工时归属");
    } else if(draft.catchupAction === "no_other_risk" && draft.catchupNoOtherRiskValue == null){
      need.push("是否确认无其他风险");
    }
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
  if(draft.action === "create_demand_tasks") return "确认后为每条勾选需求各新建 1 个工作项（默认放在待处理列，标题可改）；逐条复核可见范围、项目写权限与需求状态，单条失败不影响其他。";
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
  if(draft.action === "create_doc"){
    if(draft.docSourceKind === "ai_file"){
      return "确认后新建草稿文档，正文直接由上传文件生成并记录来源文件；分类与可见范围按所选保存。";
    }
    return "确认后在所属项目新建草稿文档，分类与可见范围按所选保存。";
  }
  if(draft.action === "save_risk") return draft.riskId
    ? "确认后更新该风险；标题、概率、影响与状态由服务端复核，关闭需写明说明。"
    : "确认后在所属项目登记一条风险；关联合规与复盘日期按所选保存。";
  if(draft.action === "version_action") return "确认后按版本当前状态开始 / 关闭 / 取消；关闭与取消需写明原因，已发布或已结束的版本不可操作。";
  if(draft.action === "set_reminder") return "确认后按所选时间提醒：站内必收；提醒他人默认再加邮件，对方需能查看该对象。";
  if(draft.action === "publication_judge") return "确认后写入或撤销「已发布（人工）」标记：只影响徽标与「发布态」筛选，不写正式发布记录，也不改统计与交付阶段。";
  if(draft.action === "record_release") return "确认后写入一条正式发布记录：成功且生产发布会计入发布事实；有检查阻断或范围偏差时必须写明原因。";
  if(draft.action === "release_plan_action") return "确认后按发布事实收口、重开或删除计划；服务端会复核计划状态与当前用户的发布管理权。";
  if(draft.action === "demand_delivery_judge") return "确认后写入或撤销人工交付判定：真实发布证据始终优先，撤销后回落到自动派生结果。";
  if(draft.action === "set_branch_status") return "确认后按分支流转规则切换状态并写入操作记录；说明选填（≤80 字）。";
  if(draft.action === "task_lifecycle"){
    if(draft.taskLifecycleAction === "cancel") return "确认后工作项进入「已取消」终态，退出完成率与逾期统计；恢复时凭说明判断是否捡回。";
    if(draft.taskLifecycleAction === "reopen") return "确认后回到完成前所在列，完成时间清空，并写入操作记录。";
    if(draft.taskLifecycleAction === "delete") return "确认后移入回收站，保留期内可在回收站恢复。";
    if(draft.taskLifecycleAction === "purge") return "确认后彻底删除，无法恢复。";
    return "确认后回到取消前所在列（列已删除则回第一个可执行列）。";
  }
  if(draft.action === "copy_task") return "确认后在同项目「待处理」复制一条新工作项，不带原工作项的流转状态、进度与评论。";
  if(draft.action === "move_task_project") return "确认后按目标项目的写权限复核并换项目；原项目的需求、版本与分类关联会解除。";
  if(draft.action === "subtask_action") return "确认后按检查项当前状态勾选 / 取消 / 重命名 / 删除，并复核工作项写权限。";
  if(draft.action === "claim_test") return "确认后由服务端复核测试权限；认领要求工作项在「测试中」列。";
  if(draft.action === "timer_control") return "确认后开始或停止你自己的工作项计时；已有计时在跑时会按服务端规则处理。";
  if(draft.action === "manage_watchers") return "确认后代他人添加或移出关注者；发布计划需要发布管理权限。";
  if(draft.action === "demand_trash"){
    if(draft.demandTrashAction === "undelete") return "确认后把需求恢复到删除前的状态与项目。";
    if(draft.demandTrashAction === "purge") return "确认后彻底删除，无法恢复。";
    return "确认后把需求移入回收站，保留期内可恢复，并写入需求操作记录。";
  }
  if(draft.action === "manage_demand_docs") return draft.demandDocAction === "detach"
    ? "确认后解除该文档与需求的关联，文档本身不会被删除。"
    : "确认后把文档关联到需求；要求文档与需求在同一项目且你有写权限。";
  if(draft.action === "reorder_demand") return "确认后按当前状态列内的完整顺序重排；只影响同一状态列。";
  if(draft.action === "manage_comment") return "确认后按服务端权限复核评论归属与操作权限；删除后无法恢复。";
  if(draft.action === "update_doc_body"){
    var docSubject = draft.docSourceKind === "ai_file" ? "上传文件生成的正文" : "正文";
    var docSourceMemo = draft.docSourceKind === "ai_file" ? "来源文件会一并记录。" : "";
    if(draft.docBodyMode === "append") return "确认后把" + docSubject
      + "追加到文档末尾；表格 / 快照文档与无写权限时会被拒绝，服务端按最新版本校验。" + docSourceMemo;
    if(draft.docBodyMode === "prepend") return "确认后把" + docSubject
      + "插入到文档开头；表格 / 快照文档与无写权限时会被拒绝，服务端按最新版本校验。" + docSourceMemo;
    return "确认后覆盖整篇正文；表格 / 快照文档与无写权限时会被拒绝，服务端按最新版本校验。" + docSourceMemo;
  }
  if(draft.action === "manage_doc"){
    if(draft.docAction === "trash") return "确认后把文档移入回收站，保留期内可在回收站恢复。";
    if(draft.docAction === "purge") return "确认后彻底删除，无法恢复；评论、历史版本与分享链接一并清除。";
    if(draft.docAction === "restore") return "确认后把文档恢复到删除前的分类与父级位置。";
    if(draft.docAction === "move_project") return "确认后按目标项目的写权限复核并迁移；原项目的分类与关联按服务端规则解除。";
    if(draft.docAction === "restore_version") return "确认前先给当前正文留一版快照，再把正文恢复为所选历史版本。";
    if(draft.docAction === "duplicate") return "确认后在同一项目复制一份新文档，不复制评论、历史版本与分享链接。";
    return "确认后按文档当前发布 / 收藏状态与写权限执行，并写入文档操作记录。";
  }
  if(draft.action === "manage_doc_share") return draft.shareAction === "notify"
    ? "确认后按所选范围站内通知成员；仅能 @ 到能查看该文档的成员。"
    : "确认后生成或撤销只读分享链接；链接密码需要登录后在文档里单独设置。";
  if(draft.action === "manage_doc_comments") return "确认后按文档可见与评论归属复核权限；删除评论后无法恢复，转工作项会在当前项目新建一条工作项。";
  if(draft.action === "manage_doc_category") return "确认后按项目文档管理权限保存分类；删除只允许空分类，默认可见范围只影响之后新建的文档。";
  if(draft.action === "manage_doc_template") return draft.docTemplateAction === "delete"
    ? "确认后删除自定义模板，无法恢复；已用该模板创建的文档不受影响。"
    : "确认后新建或覆盖更新自定义模板；内置模板不能被修改。";
  if(draft.action === "manage_test_case"){
    if(draft.caseAction === "delete" || draft.caseAction === "batch_delete") return "确认后删除用例，执行流水、计划圈选与证据一并清理，无法撤销。";
    if(draft.caseAction === "copy") return "确认后在同一项目复制一条用例，步骤与标签一并复制，执行结果不带。";
    if(draft.caseAction === "reorder") return "确认后只调整同一目录内的顺序；跨目录请先用「移动」统一目录。";
    return "确认后按项目写权限批量调整用例；不存在或无权限的条目会被跳过并回报。";
  }
  if(draft.action === "manage_test_plan"){
    if(draft.planAction === "batch_delete" || draft.planAction === "delete") return "确认后删除测试计划，计划内的圈选用例与执行汇总一并移除，用例本体保留。";
    if(draft.planAction === "batch_status") return "确认后按计划当前状态逐个流转；从已完成回退必须写明原因并留痕。";
    if(draft.planAction === "batch_version") return "确认后把所选计划关联到目标版本；版本需在当前项目且未发布。";
    if(draft.planAction === "set_required") return "确认后只调整计划内所选用例的发布必测标记。";
    if(draft.planAction === "add_cases" || draft.planAction === "add_regression") return "确认后把所选用例加入计划，已在计划内的会自动跳过。";
    return "确认后更新计划名称 / 排期 / 执行人 / 说明；留空字段保持原值。";
  }
  if(draft.action === "manage_case_set"){
    if(draft.caseSetAction === "delete_pack") return "确认后整包删除用例集及组内用例，无法撤销。";
    if(draft.caseSetAction === "delete") return "确认后删除用例集，组内用例本体保留。";
    if(draft.caseSetAction === "order") return "确认后只调整同一上级下的顺序。";
    if(draft.caseSetAction === "add_members" || draft.caseSetAction === "remove_members") return "确认后按服务端权限复核用例与用例集归属，再批量加入或移出。";
    return "确认后保存用例集名称、可见范围与上级；动态分组规则仍需在用例页设置。";
  }
  if(draft.action === "manage_test_module"){
    if(draft.caseModuleAction === "delete") return "确认后删除目录，目录下的用例会迁移到你指定或自动选择的目录；仍有子目录时会被拒绝。";
    if(draft.caseModuleAction === "order") return "确认后只调整同一上级下的顺序。";
    return "确认后按项目写权限新建 / 重命名 / 移动目录，并写入操作记录。";
  }
  if(draft.action === "manage_case_comment"){
    if(draft.caseCommentAction === "delete") return "确认后删除该用例下的一条评论，无法恢复。";
    return "确认后在用例下发表评论；仅提醒所选空间成员，不会自动解析或新增 @。";
  }
  if(draft.action === "manage_version_member"){
    if(draft.versionMemberAction === "remove") return "确认后仅从版本手动名单移出该成员；负责人与测试收件人不受影响。";
    if(draft.versionMemberAction === "remind") return "确认后向版本当前相关人员发送提醒；不在名单内或无权查看时会被拒绝。";
    return "确认后把所选成员加入版本手动名单；负责人与测试收件人仍由版本与提测自动派生。";
  }
  if(draft.action === "manage_version_comment"){
    if(draft.versionCommentAction === "delete") return "确认后删除该版本评论，无法恢复；顶层评论会连同回复一起删除。";
    if(draft.versionCommentAction === "edit") return "确认后更新评论正文；只能修改自己可编辑的评论。";
    if(draft.versionCommentAction === "resolve") return "确认后把该评论标记为已解决。";
    if(draft.versionCommentAction === "unresolve") return "确认后重新打开该评论。";
    return "确认后在版本下发表评论；仅提醒所选空间成员，不会自动解析或新增 @。";
  }
  if(draft.action === "manage_version_docs"){
    return draft.versionDocAction === "unlink"
      ? "确认后只解除该文档与版本的显式挂载；由需求排期或工作项引用派生的文档不受影响。"
      : "确认后把文档显式挂载到版本；要求文档在版本覆盖项目内且你有写权限。";
  }
  if(draft.action === "receive_test_submission") return "确认后把自己标记为本轮提测已接收；不在收件范围内时会被拒绝。";
  if(draft.action === "manage_delivery_note"){
    if(draft.deliveryNoteAction === "snapshot") return "确认后冻结当前交付说明为不可修改的快照；客户版要求本版本已有确认成功的生产发布。";
    if(draft.deliveryNoteAction === "share") return "确认后生成快照级只读分享链接；访问密码与域名白名单需人工设置，内部版永不分享。";
    if(draft.deliveryNoteAction === "revoke") return "确认后撤销该快照的分享链接，旧链接立即失效；快照本身保留。";
    return "确认后只保存你填写的文字层；数字与清单仍由系统实时派生。";
  }
  if(draft.action === "manage_release_plan_share"){
    return draft.planShareAction === "revoke"
      ? "确认后停止该发布计划的分享，旧链接立即失效；重新生成会得到新链接。"
      : "确认后生成发布计划只读分享链接；已停止分享时可重新生成。";
  }
  if(draft.action === "manage_branch"){
    if(draft.branchAction === "create") return "确认后在所选项目（留空为空间级公共分支）新建手工分支；同步分支的名称与归属项目以仓库为准。";
    if(draft.branchAction === "delete") return "确认后删除分支并清理时间线与关联；勾选同步删除远程还要求 GitLab 已连接且分支不受保护。";
    return "确认后更新分支名 / 目标分支 / 负责人 / 备注；同步分支不能改名或更换归属项目。";
  }
  if(draft.action === "milestone_action") return "确认后按里程碑当前状态改期 / 取消 / 达成 / 撤销达成；改期与取消需写明原因，达成类只适用于人工确认型里程碑。";
  if(draft.action === "delete_risk") return "确认后删除该风险及其跟进记录，无法恢复；只想结束跟进请改用更新状态为「已关闭」。";
  if(draft.action === "manage_category"){
    if(draft.categoryAction === "delete") return "确认后删除分类，工作项 / 需求 / 用例迁到同项目其他分类；有子分类或被动态规则引用时会被拒绝。";
    return "确认后只调整同一级分类的顺序；参照分类必须与目标同级。";
  }
  if(draft.action === "manage_dependency") return draft.dependencyAction === "delete"
    ? "确认后删除甘特图上的这条依赖连线，不影响两条工作项本身。"
    : "确认后更新依赖类型与间隔天数；两条工作项都需要有写权限。";
  if(draft.action === "manage_project"){
    if(draft.projectAction === "delete") return "确认后删除项目：工作项保留但解除关联，需求文档 / 版本 / 需求池 / 用例一并删除且不可恢复；仅空间主可执行。";
    if(draft.projectAction === "archive") return "确认后只从默认视图隐藏，不删除任何数据，可随时取消归档。";
    if(draft.projectAction === "restore") return "确认后项目回到默认视图，数据与权限不变。";
    if(draft.projectAction === "move_set") return "确认后只调整项目所属项目集，项目内数据与成员权限不变。";
    if(draft.projectAction === "first_release") return "确认后写入首版上线日期，作为阶段归组的统计口径；重复标记等于调整口径。";
    if(draft.projectAction === "reorder") return "确认后调整项目在列表中的顺序；仅空间主或管理员可执行。";
    return "确认后只更新填写的字段，留空字段保持不变；权限与名称唯一性由服务端复核。";
  }
  if(draft.action === "manage_project_set"){
    if(draft.setAction === "delete") return "确认后只解散归组：项目回到「未分组」，项目、工作项、需求与权限一律不动。";
    if(draft.setAction === "reorder") return "确认后调整项目集在列表中的顺序。";
    return "确认后保存项目集名称、说明、负责人、状态、颜色与计划日期；不改动项目本身的数据。";
  }
  if(draft.action === "manage_column"){
    if(draft.columnAction === "delete") return "确认后该列下的工作项会移到最靠前的其他列；内置列与「已完成」不可删除，仅空间主可执行。";
    if(draft.columnAction === "order") return "确认后只调整看板列顺序，所有项目共用这套列配置。";
    return "确认后保存看板列名称、颜色与计时规则，所有项目同步生效。";
  }
  if(draft.action === "manage_transition"){
    return draft.transitionAction === "reset"
      ? "确认后清除全部显式流转配置，回到默认规则；已有工作项不会移动。"
      : "确认后保存来源列到目标列的流转规则；只影响之后移动工作项时的校验。";
  }
  if(draft.action === "manage_member"){
    if(draft.memberAction === "remove") return "确认后该成员从本空间全部项目移除，项目权限、关注与提醒一并清除；仅空间主可移除空间主或管理员。";
    if(draft.memberAction === "role") return "确认后只调整空间角色，按项目配置的权限会保留；仅空间主可授予空间主或管理员，最后一位空间主不能降级。";
    return "确认后只修改该成员在本空间的公司 / 岗位 / 部门展示信息，不影响权限；留空表示清除。";
  }
  if(draft.action === "manage_invite"){
    return draft.inviteAction === "revoke"
      ? "确认后该邀请链接立即失效；已凭链接加入的成员不受影响。"
      : "确认后生成 7 天有效的邀请链接；邀请码只在空间设置的邀请列表显示，助手不回显。";
  }
  if(draft.action === "manage_space"){
    return draft.spaceAction === "delete"
      ? "确认后空间内项目、需求、工作项、测试与文档等全部不可访问且不能恢复；仅空间主可删除。"
      : "确认后修改共享空间名称，空间内数据与成员不受影响。";
  }
  if(draft.action === "manage_policy"){
    if(draft.policyAction === "access_policy") return "确认后替换该档位的全部能力；「可参与」保留编辑工作项，仅空间主 / 管理员可改。";
    if(draft.policyAction === "member_labels") return "确认后只维护空间自定义标签字典；内置职能与成员资料里已有的标签仍会出现在候选。";
    return "确认后替换该权限的可操作身份；对之后的权限判定生效，已打开页面重新进入时刷新。";
  }
  if(draft.action === "manage_profile") return "确认后只更新你自己的显示名与邮箱；留空邮箱表示清除。头像、密码与访问令牌仍需在个人设置里手工修改。";
  if(draft.action === "manage_notification_prefs") return "确认后只调整该事件对你的提醒渠道；定时提醒的站内消息不可关闭。";
  if(draft.action === "manage_work_hours") return "确认后更新你的计时时段与每日上限；只影响之后的计时折算，不改已记录工时。";
  if(draft.action === "manage_automation"){
    if(draft.automationAction === "rules") return "确认后只保存与当前不同的规则开关与逾期天数；下一轮定时任务按新规则执行。";
    if(draft.automationAction === "report_send") return "确认后立即按当前订阅配置发送报告给你自己；未启用邮件时只会收到站内通知。";
    return "确认后保存该报告的订阅开关、渠道与发送时间；报告只发给你自己。";
  }
  if(draft.action === "manager_nudge") return "确认后给所选逾期工作项的负责人发催办；6 小时内重复催办自动去重，一次最多 100 个。";
  if(draft.action === "manage_notify") return "确认后更新空间的外部推送与站内推送开关；推送地址与令牌仍需在设置页手工配置。";
  if(draft.action === "manage_gantt_share"){
    return draft.ganttShareAction === "revoke"
      ? "确认后停止甘特分享，旧链接立即失效；甘特数据不受影响。"
      : "确认后生成只读甘特分享链接，旧链接立即失效。";
  }
  if(draft.action === "manage_gantt_baseline"){
    return draft.baselineAction === "clear"
      ? "确认后清除全空间共用基线；工作项日期不受影响，之后可重新拍摄。"
      : "确认后按当前计划起止重拍基线并覆盖旧基线；不改任何工作项日期。";
  }
  if(draft.action === "risk_from_task") return "确认后把该工作项登记到项目风险台账；已有未关闭风险会复用，不改工作项状态。";
  if(draft.action === "branch_outcome"){
    if(draft.branchOutcome === "clear") return "确认后撤销人工判定，分支状态立即按远程合并事实重算。";
    return "确认后按人工判定覆盖分支状态；只处理点名的分支，并写入分支时间线。";
  }
  if(draft.action === "manage_release_prep"){
    if(draft.prepAction === "notify") return "确认后按范围与渠道提醒成员确认发布准备；30 秒内相同提醒自动去重。";
    if(draft.prepAction === "receipt") return "确认后只登记你自己的提醒回执，不会通知其他人。";
    if(draft.prepAction === "uncheck") return "确认后撤销你对所选工作项的发布准备确认。";
    return "确认后只更新你自己负责的工作项；计划范围变化时需要刷新后重试。";
  }
  if(draft.action === "manage_priorities"){
    if(draft.priorityAction === "reset") return "确认后 P0–P3 回到内置默认显示名与颜色；只影响显示，不改工作项的优先级字段。";
    return "确认后只调整该档位的显示名或颜色，筛选、排序与导出口径不变；仅空间主/管理员可修改。";
  }
  if(draft.action === "manage_catchup"){
    if(draft.catchupAction === "start") return "确认后创建本周补记草稿，列出本周工作项与尚未解除的风险。";
    if(draft.catchupAction === "time") return "确认后保存本周工时归属；保留其他已有工时，只覆盖点名的格子。";
    if(draft.catchupAction === "no_other_risk") return "确认后记录本周的风险判断，提交补记时一并生效。";
    if(draft.catchupAction === "submit") return "确认后写入工时、解除阻塞并结转未处理项；5 分钟内可撤销。";
    if(draft.catchupAction === "undo") return "确认后撤销 5 分钟内的提交，回到补记草稿。";
    if(draft.catchupAction === "skip") return "确认后本周标记为已跳过，之后可以重新开始。";
    return "确认后只处理这一条补记；提交前可以随时改动。";
  }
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
    if(draft.demandAction === "hold" && draft.demandHoldUntil) p.holdUntil = draft.demandHoldUntil;
    if(draft.demandAction === "defer" && draft.demandDecisionDueDate) p.decisionDueDate = draft.demandDecisionDueDate;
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
    if(typeof draft.taskEstimateMinutes === "number") p.estimateMinutes = draft.taskEstimateMinutes;
    if(typeof draft.taskTestEstimateMinutes === "number") p.testEstimateMinutes = draft.taskTestEstimateMinutes;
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
  } else if(draft.action === "create_demand_tasks"){
    p.demandTasks = (draft.demandTaskItems || []).filter(function(it){
      return !it.disabledReason && it.selected !== false;
    }).map(function(it){
      return { demandId: it.demandId, title: String(it.title || "").trim(), selected: true,
        ownerUserId: it.ownerUserId || "" };
    });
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
  } else if(draft.action === "record_release"){
    if(draft.versionId) p.versionId = draft.versionId;
    if(draft.reqId) p.reqId = draft.reqId;
    if(draft.releasePlanId) p.planId = draft.releasePlanId;
    p.releaseResult = draft.releaseResult;
    p.releaseEnvironment = draft.releaseEnvironment || "production";
    p.releaseOperation = draft.releaseOperation || "deploy";
    p.releaseTaskIds = list(draft.releaseTaskIds);
    p.releaseNotes = String(draft.releaseNotes || "").trim();
    p.releaseFailureReason = String(draft.releaseFailureReason || "").trim();
    p.releaseDeviationReason = String(draft.releaseDeviationReason || "").trim();
  } else if(draft.action === "release_plan_action"){
    if(draft.versionId) p.versionId = draft.versionId;
    if(draft.reqId) p.reqId = draft.reqId;
    p.releasePlanId = draft.releasePlanId;
    p.releasePlanAction = draft.releasePlanAction;
    p.releasePlanActionNote = String(draft.releasePlanActionNote || "").trim();
  } else if(draft.action === "demand_delivery_judge"){
    p.demandId = draft.demandId;
    p.deliveryAction = draft.deliveryAction || "judge";
    p.deliveryStage = draft.deliveryStage || "";
    p.deliveryEffectiveOn = draft.deliveryEffectiveOn || null;
    p.deliveryNote = String(draft.deliveryNote || "").trim();
    p.deliveryRevision = draft.deliveryRevision;
  } else if(draft.action === "set_branch_status"){
    if(draft.reqId) p.reqId = draft.reqId;
    p.branchId = draft.branchId;
    p.branchStatus = draft.branchStatus;
    if((draft.branchNote || "").trim()) p.branchNote = draft.branchNote.trim();
  } else if(draft.action === "task_lifecycle"){
    p.taskId = draft.taskId;
    if(draft.taskLifecycleAction) p.taskLifecycleAction = draft.taskLifecycleAction;
    if(draft.taskLifecycleReason) p.taskLifecycleReason = draft.taskLifecycleReason;
    if((draft.taskLifecycleNote || "").trim()) p.taskLifecycleNote = String(draft.taskLifecycleNote).trim();
    if(draft.taskLifecycleForce) p.taskForce = true;
  } else if(draft.action === "copy_task"){
    p.taskId = draft.taskId;
    if((draft.taskCopyTitle || "").trim()) p.taskCopyTitle = String(draft.taskCopyTitle).trim();
  } else if(draft.action === "move_task_project"){
    p.taskId = draft.taskId;
    p.targetProjectId = draft.taskMoveProjectId;
  } else if(draft.action === "subtask_action"){
    p.taskId = draft.taskId;
    if(draft.subtaskAction) p.subtaskAction = draft.subtaskAction;
    if(draft.subtaskId) p.subtaskId = isNaN(Number(draft.subtaskId)) ? draft.subtaskId : Number(draft.subtaskId);
    if((draft.subtaskTitle || "").trim()) p.subtaskTitle = String(draft.subtaskTitle).trim();
  } else if(draft.action === "claim_test"){
    p.taskId = draft.taskId;
    if(draft.testClaimAction) p.testClaimAction = draft.testClaimAction;
    if(draft.testerUserId) p.testerUserId = draft.testerUserId;
  } else if(draft.action === "timer_control"){
    p.taskId = draft.taskId;
    if(draft.timerAction) p.timerAction = draft.timerAction;
  } else if(draft.action === "manage_watchers"){
    if(draft.watcherAction) p.watcherAction = draft.watcherAction;
    if(draft.watcherTargetType) p.watcherTargetType = draft.watcherTargetType;
    if(draft.watcherTargetId) p.watcherTargetId = draft.watcherTargetId;
    if(draft.watcherUserId) p.watcherUserId = draft.watcherUserId;
  } else if(draft.action === "demand_trash"){
    p.demandId = draft.demandId;
    p.demandTrashAction = draft.demandTrashAction;
    if((draft.note || "").trim()) p.note = draft.note.trim();
  } else if(draft.action === "manage_demand_docs"){
    p.demandId = draft.demandId;
    p.docId = draft.docId;
    p.demandDocAction = draft.demandDocAction;
  } else if(draft.action === "reorder_demand"){
    p.demandId = draft.demandId;
    p.demandOrderPosition = draft.demandOrderPosition;
    if((draft.demandOrderPosition === "before" || draft.demandOrderPosition === "after")
      && draft.demandOrderAnchorId) p.demandOrderAnchorId = draft.demandOrderAnchorId;
  } else if(draft.action === "manage_comment"){
    p.commentTargetType = draft.commentTargetType;
    if(draft.commentTargetType === "demand") p.demandId = draft.demandId; else p.taskId = draft.taskId;
    p.commentAction = draft.commentAction;
    p.commentId = draft.commentId;
    if(draft.commentAction === "edit" && (draft.commentContent || "").trim()) p.commentContent = draft.commentContent.trim();
  } else if(draft.action === "update_doc_body"){
    p.docId = draft.docId;
    p.docBodyMode = draft.docBodyMode || "replace";
    p.content = String(draft.content || "").trim();
  } else if(draft.action === "manage_doc"){
    p.docId = draft.docId;
    p.docAction = draft.docAction;
    if(draft.docStatus) p.docStatus = draft.docStatus;
    if((draft.docCopyTitle || "").trim()) p.docCopyTitle = draft.docCopyTitle.trim();
    if(draft.docMoveProjectId) p.docMoveProjectId = draft.docMoveProjectId;
    if(draft.docHistoryId) p.docHistoryId = draft.docHistoryId;
    if(draft.docOrderPosition) p.docOrderPosition = draft.docOrderPosition;
    if((draft.docOrderPosition === "before" || draft.docOrderPosition === "after") && draft.docOrderAnchorId){
      p.docOrderAnchorId = draft.docOrderAnchorId;
    }
  } else if(draft.action === "manage_doc_share"){
    p.docId = draft.docId;
    p.shareAction = draft.shareAction;
    if(draft.shareAction === "create"){
      if(draft.shareDays != null) p.shareDays = draft.shareDays;
      p.shareAllowCopy = draft.shareAllowCopy !== false;
      if((draft.shareWatermark || "").trim()) p.shareWatermark = draft.shareWatermark.trim();
      if(draft.shareMaxVisits != null) p.shareMaxVisits = draft.shareMaxVisits;
    }
    if(draft.shareAction === "notify"){
      p.shareNotifyScope = draft.shareNotifyScope;
      if(draft.shareNotifyScope === "users") p.shareUserIds = list(draft.shareUserIds);
      if((draft.shareNote || "").trim()) p.shareNote = draft.shareNote.trim();
    }
  } else if(draft.action === "manage_doc_comments"){
    p.docId = draft.docId;
    p.docCommentAction = draft.docCommentAction;
    if(draft.docCommentAction !== "create" && draft.docCommentId) p.docCommentId = draft.docCommentId;
    if((draft.docCommentContent || "").trim()) p.docCommentContent = draft.docCommentContent.trim();
    if(draft.docCommentAction === "react" && (draft.docEmoji || "").trim()) p.docEmoji = draft.docEmoji.trim();
    if(draft.docCommentAction === "create" && (draft.docMentionUserIds || []).length){
      p.docMentionUserIds = draft.docMentionUserIds.slice();
    }
  } else if(draft.action === "manage_doc_category"){
    if(draft.reqId) p.reqId = draft.reqId;
    p.docCategoryAction = draft.docCategoryAction;
    if((draft.docCategoryNameValue || "").trim()) p.docCategoryNameValue = draft.docCategoryNameValue.trim();
    if(draft.docCategoryAction && draft.docCategoryAction !== "create" && draft.docCategoryTargetId){
      p.docCategoryTargetId = draft.docCategoryTargetId;
    }
    if(draft.docCategoryAction === "create" && draft.docCategoryParentId) p.docCategoryParentId = draft.docCategoryParentId;
    if((draft.docCategoryAction === "create" || draft.docCategoryAction === "visibility")
      && draft.docCategoryVisibility){
      p.docCategoryVisibility = draft.docCategoryVisibility;
      if(draft.docCategoryVisibility === "members") p.docCategoryMemberIds = list(draft.docCategoryMemberIds);
    }
  } else if(draft.action === "manage_doc_template"){
    p.docTemplateAction = draft.docTemplateAction;
    if(draft.docTemplateAction === "delete"){
      if(draft.docTemplateId) p.docTemplateId = draft.docTemplateId;
    } else {
      if(draft.docTemplateId) p.docTemplateId = draft.docTemplateId;
      p.docTemplateName = String(draft.docTemplateName || "").trim();
      if(draft.docTemplateType) p.docTemplateType = draft.docTemplateType;
      p.docTemplateFormat = draft.docTemplateFormat || "markdown";
      p.docTemplateContent = String(draft.docTemplateContent || "").trim();
    }
  } else if(draft.action === "manage_test_case"){
    p.reqId = draft.reqId;
    p.caseAction = draft.caseAction;
    if(draft.caseAction === "copy" || draft.caseAction === "delete"){
      p.caseId = draft.caseId;
    } else {
      p.caseTargetIds = list(draft.caseTargetIds);
      if(draft.caseAction === "batch_update" && draft.priority) p.priority = draft.priority;
      if((draft.caseAction === "batch_update" || draft.caseAction === "move") && draft.caseMoveModuleId){
        p.caseMoveModuleId = draft.caseMoveModuleId;
      }
      if(draft.caseAction === "reorder"){
        p.caseOrderPosition = draft.caseOrderPosition;
        p.caseOrderIds = list(draft.caseTargetIds);
      }
    }
  } else if(draft.action === "manage_test_plan"){
    p.reqId = draft.reqId;
    p.planAction = draft.planAction;
    if(draft.planAction === "batch_status" || draft.planAction === "batch_version" || draft.planAction === "batch_delete"){
      p.planTargetIds = list(draft.planTargetIds);
      if(draft.planAction === "batch_status"){
        p.planBatchStatus = draft.planBatchStatus;
        if((draft.planBatchReason || "").trim()) p.planBatchReason = draft.planBatchReason.trim();
      }
      if(draft.planAction === "batch_version" && draft.planBatchVersionId) p.planBatchVersionId = draft.planBatchVersionId;
    } else {
      p.planId = draft.planId;
      if(draft.planAction === "update"){
        if((draft.title || "").trim()) p.title = draft.title.trim();
        if(draft.plannedStart) p.plannedStart = draft.plannedStart;
        if(draft.plannedEnd) p.plannedEnd = draft.plannedEnd;
        if(draft.ownerUserId) p.ownerUserId = draft.ownerUserId;
        if((draft.note || "").trim()) p.note = draft.note.trim();
      } else if(draft.planAction === "set_required"){
        p.planCaseIds = list(draft.planCaseIds);
        if(draft.planRequired != null) p.planRequired = draft.planRequired;
      } else if(draft.planAction === "add_cases" || draft.planAction === "add_regression"){
        p.planCaseIds = list(draft.planCaseIds);
        if(draft.planRequired != null) p.planRequired = draft.planRequired;
      }
    }
  } else if(draft.action === "manage_case_set"){
    p.reqId = draft.reqId;
    p.caseSetAction = draft.caseSetAction;
    if(draft.caseSetAction === "create" || draft.caseSetAction === "update"){
      if(draft.caseSetAction === "update") p.caseSetId = draft.caseSetId;
      p.caseSetName = String(draft.caseSetName || "").trim();
      p.caseSetKind = "manual";
      if(draft.caseSetVisibility){
        p.caseSetVisibility = draft.caseSetVisibility;
        if(draft.caseSetVisibility === "members") p.caseSetMemberIds = list(draft.caseSetMemberIds);
      }
      if(draft.caseSetParentId) p.caseSetParentId = draft.caseSetParentId;
      if((draft.caseSetNote || "").trim()) p.caseSetNote = draft.caseSetNote.trim();
    } else {
      p.caseSetId = draft.caseSetId;
      if(draft.caseSetAction === "order") p.caseModuleOrderPosition = draft.caseModuleOrderPosition;
      if(draft.caseSetAction === "add_members" || draft.caseSetAction === "remove_members"){
        p.caseTargetIds = list(draft.caseTargetIds);
      }
    }
  } else if(draft.action === "manage_test_module"){
    p.reqId = draft.reqId;
    p.caseModuleAction = draft.caseModuleAction;
    if(draft.caseModuleAction === "create"){
      p.caseModuleNodeName = String(draft.title || "").trim();
      if(draft.caseModuleParentId) p.caseModuleParentId = draft.caseModuleParentId;
    } else if(draft.caseModuleAction === "rename"){
      p.caseModuleNodeId = draft.caseModuleNodeId;
      p.caseModuleNodeName = String(draft.title || "").trim();
    } else if(draft.caseModuleAction === "move"){
      p.caseModuleNodeId = draft.caseModuleNodeId;
      p.caseModuleParentId = draft.caseModuleParentId || "";
    } else if(draft.caseModuleAction === "delete"){
      p.caseModuleNodeId = draft.caseModuleNodeId;
      if(draft.caseModuleTargetId) p.caseModuleTargetId = draft.caseModuleTargetId;
    } else if(draft.caseModuleAction === "order"){
      p.caseModuleNodeId = draft.caseModuleNodeId;
      p.caseModuleOrderPosition = draft.caseModuleOrderPosition;
    }
  } else if(draft.action === "manage_case_comment"){
    p.reqId = draft.reqId;
    p.caseId = draft.caseId;
    p.caseCommentAction = draft.caseCommentAction;
    if(draft.caseCommentAction === "create"){
      p.content = String(draft.content || "").trim();
      if((draft.mentionUserIds || []).length) p.mentionUserIds = list(draft.mentionUserIds);
    } else if(draft.caseCommentId){
      p.caseCommentId = Number(draft.caseCommentId);
    }
  } else if(draft.action === "manage_version_member"){
    p.reqId = draft.reqId;
    p.versionId = draft.versionId;
    p.versionMemberAction = draft.versionMemberAction;
    if(draft.versionMemberAction === "add") p.versionMemberIds = list(draft.versionMemberIds);
    if(draft.versionMemberAction === "remove" && draft.versionMemberId) p.versionMemberId = draft.versionMemberId;
  } else if(draft.action === "manage_version_comment"){
    p.reqId = draft.reqId;
    p.versionId = draft.versionId;
    p.versionCommentAction = draft.versionCommentAction;
    if(draft.versionCommentAction === "create" || draft.versionCommentAction === "edit"){
      p.content = String(draft.content || "").trim();
      if((draft.mentionUserIds || []).length) p.mentionUserIds = list(draft.mentionUserIds);
      if(draft.versionCommentAction === "edit" && draft.versionCommentId){
        p.versionCommentId = draft.versionCommentId;
      }
    } else if(draft.versionCommentId){
      p.versionCommentId = draft.versionCommentId;
    }
  } else if(draft.action === "manage_version_docs"){
    p.reqId = draft.reqId;
    p.versionId = draft.versionId;
    p.versionDocAction = draft.versionDocAction;
    p.versionDocId = draft.versionDocId;
  } else if(draft.action === "receive_test_submission"){
    p.reqId = draft.reqId;
    p.versionId = draft.versionId;
    p.versionSubmissionId = draft.versionSubmissionId;
    if(draft.versionSubmissionRound != null) p.versionSubmissionRound = draft.versionSubmissionRound;
  } else if(draft.action === "manage_delivery_note"){
    p.reqId = draft.reqId;
    p.versionId = draft.versionId;
    p.deliveryNoteAction = draft.deliveryNoteAction;
    if(draft.deliveryNoteRevision != null) p.deliveryNoteRevision = draft.deliveryNoteRevision;
    if(draft.deliveryNoteTone) p.deliveryNoteTone = draft.deliveryNoteTone;
    if((draft.deliveryNoteAudience || "").trim()) p.deliveryNoteAudience = draft.deliveryNoteAudience.trim();
    if((draft.deliveryNoteSupportContact || "").trim()) p.deliveryNoteSupportContact = draft.deliveryNoteSupportContact.trim();
    if((draft.deliveryNoteSummary || "").trim()) p.deliveryNoteSummary = draft.deliveryNoteSummary.trim();
    if((draft.deliveryNoteAcceptance || "").trim()) p.deliveryNoteAcceptance = draft.deliveryNoteAcceptance.trim();
    if((draft.deliveryNoteNote || "").trim()) p.deliveryNoteNote = draft.deliveryNoteNote.trim();
    if(draft.deliveryNoteSnapshotId) p.deliveryNoteSnapshotId = draft.deliveryNoteSnapshotId;
    if(draft.deliveryNoteAction === "share"){
      if(draft.deliveryShareDays != null) p.deliveryShareDays = draft.deliveryShareDays;
      p.deliveryShareAllowDownload = draft.deliveryShareAllowDownload !== false;
      if((draft.deliveryShareWatermark || "").trim()) p.deliveryShareWatermark = draft.deliveryShareWatermark.trim();
    }
  } else if(draft.action === "manage_release_plan_share"){
    p.reqId = draft.reqId;
    p.versionId = draft.versionId;
    p.planId = draft.planId;
    p.planShareAction = draft.planShareAction;
  } else if(draft.action === "manage_branch"){
    p.branchAction = draft.branchAction;
    if(draft.branchAction === "create"){
      if(draft.reqId) p.reqId = draft.reqId;
      p.branchName = String(draft.branchName || "").trim();
      if(draft.branchStatus) p.branchStatus = draft.branchStatus;
      if(String(draft.branchTargetBranch || "").trim()) p.branchTargetBranch = draft.branchTargetBranch.trim();
      if(draft.ownerUserId) p.ownerUserId = draft.ownerUserId;
      if(String(draft.branchNote || "").trim()) p.note = draft.branchNote.trim();
    } else {
      p.branchId = draft.branchId;
      if(draft.branchAction === "delete"){
        p.branchDeleteRemote = !!draft.branchDeleteRemote;
      } else {
        if(String(draft.branchName || "").trim()) p.branchName = draft.branchName.trim();
        if(String(draft.branchTargetBranch || "").trim()) p.branchTargetBranch = draft.branchTargetBranch.trim();
        if(draft.ownerUserId) p.ownerUserId = draft.ownerUserId;
        if(String(draft.branchNote || "").trim()) p.note = draft.branchNote.trim();
      }
    }
  } else if(draft.action === "milestone_action"){
    p.milestoneId = draft.milestoneId;
    p.milestoneAction = draft.milestoneAction;
    if(String(draft.milestoneReason || "").trim()) p.milestoneReason = draft.milestoneReason.trim();
    if(draft.milestoneAction === "reschedule" && draft.milestoneTargetDate) p.targetDate = draft.milestoneTargetDate;
    if(draft.milestoneAction === "achieve" && String(draft.note || "").trim()) p.note = draft.note.trim();
  } else if(draft.action === "delete_risk"){
    if(draft.reqId) p.reqId = draft.reqId;
    p.riskId = draft.riskId;
  } else if(draft.action === "manage_category"){
    p.reqId = draft.reqId;
    p.categoryAction = draft.categoryAction;
    p.categoryId = draft.categoryTargetId;
    if(draft.categoryAction === "delete"){
      if(draft.categoryMoveTargetId) p.categoryMoveTargetId = draft.categoryMoveTargetId;
    } else {
      p.categoryOrderPosition = draft.categoryOrderPosition;
      if(draft.categoryOrderAnchorId) p.categoryOrderAnchorId = draft.categoryOrderAnchorId;
    }
  } else if(draft.action === "manage_dependency"){
    p.taskId = draft.taskId;
    p.dependsOnTaskId = draft.dependsOnTaskId;
    p.dependencyAction = draft.dependencyAction;
    if(draft.dependencyId) p.dependencyId = draft.dependencyId;
    if(draft.dependencyAction === "update"){
      p.dependencyType = draft.dependencyType || draft.dependencyCurrentType || "FS";
      var lagPick = draft.lagDays != null ? draft.lagDays : draft.dependencyCurrentLagDays;
      p.lagDays = lagPick == null ? 0 : Number(lagPick);
    }
  } else if(draft.action === "manage_project"){
    p.projectAction = draft.projectAction;
    if(draft.projectAction === "create"){
      p.projectName = String(draft.projectNameValue || "").trim();
      if(String(draft.projectDescription || "").trim()) p.projectDescription = draft.projectDescription.trim();
      if(String(draft.projectObjective || "").trim()) p.projectObjective = draft.projectObjective.trim();
      if(draft.projectOwnerUserId) p.projectOwnerUserId = draft.projectOwnerUserId;
      if(draft.projectStatus) p.projectStatus = draft.projectStatus;
      if(draft.projectTemplate) p.projectTemplate = draft.projectTemplate;
      if(draft.projectPlannedStart) p.plannedStart = draft.projectPlannedStart;
      if(draft.projectPlannedEnd) p.plannedEnd = draft.projectPlannedEnd;
      if(draft.projectSetTouched || draft.projectSetId) p.projectSetId = draft.projectSetId || "";
      return p;
    }
    p.projectId = draft.projectId;
    if(draft.projectAction === "delete"){
      p.projectDeleteConfirm = String(draft.projectDeleteConfirm || "").trim();
    } else if(draft.projectAction === "reorder"){
      p.projectOrderPosition = draft.projectOrderPosition;
      if(draft.projectOrderAnchorId) p.projectOrderAnchorId = draft.projectOrderAnchorId;
    } else if(draft.projectAction === "move_set"){
      if(draft.projectSetTouched || draft.projectSetId) p.projectSetId = draft.projectSetId || "";
    } else if(draft.projectAction === "first_release"){
      p.firstReleaseDate = draft.projectFirstReleaseDate;
    } else if(draft.projectAction === "update"){
      if(String(draft.projectNameValue || "").trim()) p.projectName = draft.projectNameValue.trim();
      if(String(draft.projectDescription || "").trim()) p.projectDescription = draft.projectDescription.trim();
      if(String(draft.projectObjective || "").trim()) p.projectObjective = draft.projectObjective.trim();
      if(draft.projectOwnerUserId) p.projectOwnerUserId = draft.projectOwnerUserId;
      if(draft.projectStatus) p.projectStatus = draft.projectStatus;
      if(draft.projectPlannedStart) p.plannedStart = draft.projectPlannedStart;
      if(draft.projectPlannedEnd) p.plannedEnd = draft.projectPlannedEnd;
    }
  } else if(draft.action === "manage_project_set"){
    p.setAction = draft.setAction;
    if(draft.setAction === "create"){
      p.setName = String(draft.setNameValue || "").trim();
      if(String(draft.setDescription || "").trim()) p.setDescription = draft.setDescription.trim();
      if(draft.setOwnerUserId) p.setOwnerUserId = draft.setOwnerUserId;
      if(draft.setStatus) p.setStatus = draft.setStatus;
      if(String(draft.setColor || "").trim()) p.setColor = draft.setColor.trim();
      if(draft.setPlannedStart) p.setPlannedStart = draft.setPlannedStart;
      if(draft.setPlannedEnd) p.setPlannedEnd = draft.setPlannedEnd;
      return p;
    }
    p.setId = draft.setId;
    if(draft.setAction === "reorder"){
      p.setOrderPosition = draft.setOrderPosition;
      if(draft.setOrderAnchorId) p.setOrderAnchorId = draft.setOrderAnchorId;
    } else if(draft.setAction === "update"){
      if(String(draft.setNameValue || "").trim()) p.setName = draft.setNameValue.trim();
      if(String(draft.setDescription || "").trim()) p.setDescription = draft.setDescription.trim();
      if(draft.setOwnerUserId) p.setOwnerUserId = draft.setOwnerUserId;
      if(draft.setStatus) p.setStatus = draft.setStatus;
      if(String(draft.setColor || "").trim()) p.setColor = draft.setColor.trim();
      if(draft.setPlannedStart) p.setPlannedStart = draft.setPlannedStart;
      if(draft.setPlannedEnd) p.setPlannedEnd = draft.setPlannedEnd;
    }
  } else if(draft.action === "manage_column"){
    p.columnAction = draft.columnAction;
    if(draft.columnAction === "create"){
      p.columnName = String(draft.columnNameValue || "").trim();
      if(String(draft.columnColor || "").trim()) p.columnColor = draft.columnColor.trim();
      if(draft.columnRule) p.columnRule = draft.columnRule;
      return p;
    }
    p.columnId = draft.columnId;
    if(draft.columnAction === "order"){
      p.columnOrderPosition = draft.columnOrderPosition;
      if(draft.columnOrderAnchorId) p.columnOrderAnchorId = draft.columnOrderAnchorId;
    } else if(draft.columnAction === "update"){
      if(String(draft.columnNameValue || "").trim()) p.columnName = draft.columnNameValue.trim();
      if(String(draft.columnColor || "").trim()) p.columnColor = draft.columnColor.trim();
      if(draft.columnRule) p.columnRule = draft.columnRule;
    }
  } else if(draft.action === "manage_transition"){
    p.transitionAction = draft.transitionAction;
    if(draft.transitionAction === "save"){
      p.transitionFrom = draft.transitionFromId;
      p.transitionTo = draft.transitionToId;
      if(draft.transitionRule) p.transitionRule = draft.transitionRule;
    }
  } else if(draft.action === "manage_member"){
    p.memberAction = draft.memberAction;
    if((draft.memberUserIds || []).length){
      p.memberUserIds = draft.memberUserIds.slice();
    } else if(draft.memberUserId){
      p.memberUserId = draft.memberUserId;
    }
    if(draft.memberAction === "role" && draft.memberRole) p.memberRole = draft.memberRole;
    if(draft.memberAction === "department") p.memberDepartment = draft.memberDepartment || "";
    if(draft.memberAction === "company") p.memberCompany = draft.memberCompany || "";
    if(draft.memberAction === "job_title") p.memberJobTitle = draft.memberJobTitle || "";
    if(draft.memberAction === "remove") p.memberDeleteConfirm = draft.memberDeleteConfirm || "";
  } else if(draft.action === "manage_invite"){
    p.inviteAction = draft.inviteAction;
    if(draft.inviteAction === "revoke"){
      p.inviteQuery = draft.inviteTargetId || draft.inviteQuery || "";
    } else {
      if(String(draft.inviteEmail || "").trim()) p.inviteEmail = draft.inviteEmail.trim();
      if((draft.inviteGrantProjectIds || []).length){
        p.inviteGrantProjectIds = draft.inviteGrantProjectIds.slice();
        p.inviteGrantAccesses = (draft.inviteGrantAccesses || []).slice();
      }
    }
  } else if(draft.action === "manage_space"){
    p.spaceAction = draft.spaceAction;
    if(draft.spaceAction === "rename") p.spaceName = String(draft.spaceName || "").trim();
    if(draft.spaceAction === "delete") p.spaceDeleteConfirm = String(draft.spaceDeleteConfirm || "").trim();
  } else if(draft.action === "manage_policy"){
    p.policyAction = draft.policyAction;
    if(draft.policyAction === "access_policy"){
      /* 两档都发完整结果，避免只改一档时另一档被当成清空 */
      var writeCaps = (draft.policyWriteCaps || []).slice();
      if(writeCaps.indexOf("edit_workitem") < 0) writeCaps.push("edit_workitem");
      p.policyWriteCaps = writeCaps;
      p.policyTestCaps = (draft.policyTestCaps || []).slice();
    } else if(draft.policyAction === "member_labels"){
      p.policyLabelKind = draft.policyLabelKind;
      p.policyLabelAction = draft.policyLabelAction || "add";
      p.policyLabelValues = (draft.policyLabelValues || []).slice();
    } else {
      p.policyScopes = (draft.policyScopes || []).slice();
    }
  } else if(draft.action === "manage_profile"){
    p.profileDisplayName = String(draft.profileDisplayName || "").trim();
    if(draft.profileEmail != null) p.profileEmail = String(draft.profileEmail).trim();
  } else if(draft.action === "manage_notification_prefs"){
    p.notifyPrefEventType = draft.notifyPrefEventType;
    p.notifyPrefInApp = !!draft.notifyPrefInApp;
    p.notifyPrefEmail = !!draft.notifyPrefEmail;
    if(draft.notifyPrefWecom != null) p.notifyPrefWecom = !!draft.notifyPrefWecom;
  } else if(draft.action === "manage_work_hours"){
    p.workStartHour = draft.workStartHour;
    p.workEndHour = draft.workEndHour;
    p.workMaxHours = draft.workMaxHours;
  } else if(draft.action === "manage_automation"){
    p.automationAction = draft.automationAction;
    if(draft.automationAction === "rules"){
      p.automationRules = Object.assign({}, draft.automationRules || {});
      if(draft.automationOverdueDays != null) p.automationOverdueDays = draft.automationOverdueDays;
    } else {
      p.reportType = draft.reportType;
      if(draft.automationAction === "report_send"){
        if(draft.reportType === "version" && draft.reportVersionId) p.reportVersionId = draft.reportVersionId;
      } else {
        p.reportEnabled = !!draft.reportEnabled;
        p.reportChannels = draft.reportChannels;
        if(draft.reportType === "weekly"){
          p.reportWeekday = draft.reportWeekday;
          p.reportSendHour = draft.reportSendHour;
        }
      }
    }
  } else if(draft.action === "manager_nudge"){
    p.nudgeTaskIds = (draft.nudgeTaskIds || []).slice();
  } else if(draft.action === "manage_notify"){
    p.notifyEnabled = !!draft.notifyEnabled;
    p.notifyInAppEnabled = !!draft.notifyInAppEnabled;
    p.notifyChannel = draft.notifyChannel;
  } else if(draft.action === "manage_gantt_share"){
    p.ganttShareAction = draft.ganttShareAction;
  } else if(draft.action === "manage_gantt_baseline"){
    p.baselineAction = draft.baselineAction;
  } else if(draft.action === "risk_from_task"){
    p.taskId = draft.taskId;
    p.riskFromTaskKind = draft.riskKind;
  } else if(draft.action === "branch_outcome"){
    p.branchOutcome = draft.branchOutcome;
    p.branchOutcomeIds = (draft.branchOutcomeIds || []).slice();
    p.branchOutcomeReason = String(draft.branchOutcomeReason || "").trim();
    p.branchOutcomeNote = String(draft.branchOutcomeNote || "").trim();
  } else if(draft.action === "manage_release_prep"){
    if(draft.releasePlanId) p.planId = draft.releasePlanId;
    p.prepAction = draft.prepAction;
    if(draft.prepAction === "notify"){
      p.prepScope = draft.prepScope || "all";
      p.prepOnlyUnconfirmed = !!draft.prepOnlyUnconfirmed;
      p.prepChannels = (draft.prepChannels || []).slice();
      if(String(draft.prepNote || "").trim()) p.prepNote = String(draft.prepNote).trim();
    } else if(draft.prepAction === "check" || draft.prepAction === "uncheck"){
      if(draft.prepTaskId) p.prepTaskId = draft.prepTaskId;
      if(draft.prepAction === "check" && draft.prepState) p.prepState = draft.prepState;
      if(String(draft.prepNote || "").trim()) p.prepNote = String(draft.prepNote).trim();
    }
  } else if(draft.action === "manage_priorities"){
    p.priorityAction = draft.priorityAction;
    if(draft.priorityAction === "update"){
      p.priorityCode = draft.priorityCode;
      p.priorityName = String(draft.priorityName || "").trim();
      p.priorityColor = draft.priorityColor;
    }
  } else if(draft.action === "manage_catchup"){
    p.catchupAction = draft.catchupAction;
    if(draft.catchupWeek) p.catchupWeek = draft.catchupWeek;
    if(draft.catchupAction === "decision"){
      p.catchupDraftKey = draft.catchupDraftKey;
      p.catchupKind = draft.catchupKind;
      p.catchupDecision = draft.catchupDecision;
      if(draft.catchupDecision === "answer") p.catchupAnswer = draft.catchupAnswer;
      if(String(draft.catchupTitle || "").trim()) p.catchupTitle = String(draft.catchupTitle).trim();
      if(String(draft.catchupNote || "").trim()) p.catchupNote = String(draft.catchupNote).trim();
    } else if(draft.catchupAction === "time"){
      p.catchupTimeCells = (draft.catchupTimeCells || []).slice();
    } else if(draft.catchupAction === "no_other_risk" && draft.catchupNoOtherRiskValue != null){
      p.noOtherRiskValue = draft.catchupNoOtherRiskValue;
    }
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
  var policyAction = action === "manage_policy" ? draft.policyAction : "";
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
    afterConfirm(action, res, policyAction);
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

function afterConfirm(action, res, policyAction){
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
      : res.href.indexOf("#/projects") === 0 ? "打开项目"
      : res.href.indexOf("#/project?id=") === 0 ? "打开项目"
      : res.href.indexOf("#/settings") === 0 ? "打开设置"
      : res.href.indexOf("#/catchup") === 0 ? "打开补记"
      : res.href.indexOf("#/testcases") === 0
        ? (action === "update_case" || action === "manage_test_case" || action === "manage_case_set"
          || action === "manage_test_module" || action === "manage_case_comment" ? "打开用例" : "打开测试计划")
      : res.href.indexOf("#/testplans") === 0 ? "打开测试计划"
      : res.href.indexOf("#/gantt") === 0 ? "打开甘特图" : "查看结果";
    links.push({ label: hrefLabel, href: res.href });
  }
  if(res.demandId && (!res.href || res.href.indexOf("#/demands") !== 0)){
    links.push({ label: "查看需求", href: "#/demands?demand=" + encodeURIComponent(res.demandId) });
  } else if(res.taskId && !res.href){
    links.push({ label: "打开工作项", href: "#/board?task=" + encodeURIComponent(res.taskId) });
  }
  appendBot((res.title ? "「" + res.title + "」" : "") + msg, links);
  var botEl = els && els.msgs && els.msgs.lastElementChild;
  if(action === "create_demand_tasks" && res.items && res.items.length > 1){
    appendTaskList(botEl, res.items.map(function(it){
      return { title: it.title || "", projectName: "已新建", columnName: it.statusName || "", href: it.href || "" };
    }));
  }
  try{ afterConfirmLedger(botEl, res); }catch(e){ /* 台账条显示失败不影响写入结果提示 */ }
  var successText = {
    create_task: "已创建工作项", create_demand: "需求已提交", demand_action: "需求已更新",
    move_task: "工作项已移动", update_task: "工作项已更新", update_demand: "需求已更新",
    update_doc: "文档已更新", update_case: "用例已更新", update_version: "版本已更新",
    add_subtask: "子任务已新增", add_dependency: "依赖已新增", add_comment: "评论已发表", log_time: "工时已记录",
    create_version: "版本已创建",
    create_test_plan: "已新建测试计划", set_test_plan_status: "计划状态已更新",
    add_test_plan_cases: "用例已带入", assign_test_plan_cases: "用例已分派",
    remove_test_plan_cases: "用例已移出", copy_test_plan: "计划已复制",
    batch_update_tasks: "工作项已批量调整", create_demand_tasks: "工作项已批量新建",
    update_version_scope: "版本范围已调整", backfill_version_demands: "需求已补齐",
    attach_version_demands: "需求已关联到版本", attach_demand_tasks: "工作项已补进版本",
    attach_version_cases: "用例已带入测试计划",
    set_reminder: "提醒已设置", watch_object: "关注状态已更新",
    task_lifecycle: "工作项状态已更新", copy_task: "工作项已复制",
    move_task_project: "工作项已换项目", subtask_action: "检查项已更新",
    claim_test: "测试负责人已更新", timer_control: "计时状态已更新", manage_watchers: "关注人已更新",
    demand_trash: "需求回收站操作已完成", manage_demand_docs: "需求文档关联已更新",
    reorder_demand: "需求顺序已调整", manage_comment: "评论已更新",
    update_doc_body: "文档正文已更新", manage_doc: "文档操作已完成",
    manage_doc_share: "文档分享已更新", manage_doc_comments: "文档评论已更新",
    manage_doc_category: "文档分类已更新", manage_doc_template: "文档模板已更新",
    manage_test_case: "用例操作已完成", manage_test_plan: "测试计划操作已完成",
    manage_case_set: "用例集操作已完成", manage_test_module: "用例目录操作已完成",
    manage_case_comment: "用例评论操作已完成",
    manage_version_member: "版本相关人员已更新", manage_version_comment: "版本评论操作已完成",
    manage_version_docs: "版本文档挂载已更新", receive_test_submission: "提测已接收",
    manage_delivery_note: "交付说明操作已完成", manage_release_plan_share: "发布计划分享已更新",
    manage_branch: "分支操作已完成", milestone_action: "里程碑动作已执行",
    delete_risk: "风险已删除", manage_category: "分类操作已完成",
    manage_dependency: "工作项依赖已更新",
    manage_project: "项目操作已完成", manage_project_set: "项目集操作已完成",
    manage_column: "看板列操作已完成", manage_transition: "流转规则已更新",
    manage_member: "成员操作已完成", manage_invite: "邀请操作已完成",
    manage_space: "空间设置已更新", manage_policy: "权限策略已更新",
    manage_profile: "个人资料已更新", manage_notification_prefs: "通知偏好已更新",
    manage_work_hours: "计时设置已更新", manage_automation: "自动化设置已更新",
    manager_nudge: "催办已发起", manage_notify: "空间推送设置已更新",
    manage_gantt_share: "甘特分享已更新",
    manage_gantt_baseline: "甘特基线已更新",
    branch_outcome: "分支判定已更新",
    risk_from_task: "风险已登记",
    manage_release_prep: "发布准备已更新",
    manage_priorities: "优先级设置已更新", manage_catchup: "补记操作已完成"
  };
  toast(successText[action] || "已完成", "fs");
  if(res.demandId) refreshDemands(res.demandId);
  if(res.taskId || action === "create_task" || action === "create_demand_tasks") loadBoard({ silent: true });
  if(action === "create_task" || action === "create_demand_tasks") loadReqs();
  if(action === "add_dependency") refreshGanttIfOpen();
  if(action === "manage_dependency") refreshGanttIfOpen();
  if(action === "manage_branch" || action === "branch_outcome"){
    var bmv = viewModule("branches");
    if(bmv && typeof bmv.loadBranches === "function") bmv.loadBranches(true);
  }
  if(action === "manage_gantt_baseline") refreshGanttIfOpen();
  if(action === "manage_catchup" && activeView === "catchup"){
    var cuv = viewModule("catchup");
    if(cuv && typeof cuv.reloadCatchup === "function") cuv.reloadCatchup();
  }
  if(action === "risk_from_task" && activeView === "riskregister"){
    var rkfv = viewModule("riskregister");
    if(rkfv && typeof rkfv.loadRiskRegister === "function") rkfv.loadRiskRegister({ silent: true });
  }
  if(action === "delete_risk" && activeView === "riskregister"){
    var rkv = viewModule("riskregister");
    if(rkv && typeof rkv.loadRiskRegister === "function") rkv.loadRiskRegister({ silent: true });
  }
  if(action === "milestone_action" || action === "manage_category") loadBoard({ silent: true });
  if(action === "manage_project" || action === "manage_project_set") loadReqs();
  if((action === "manage_column" || action === "manage_transition") && activeView === "settings"){
    loadView("settings").then(function(m){
      if(m && typeof m.setSettingsTab === "function") m.setSettingsTab("workflow");
    });
  }
  if(action === "manage_member" && activeView === "settings"){
    loadView("settings").then(function(m){
      if(m && typeof m.setSettingsTab === "function") m.setSettingsTab("members");
    });
  }
  if((action === "manage_invite" || action === "manage_space") && activeView === "settings"){
    loadView("settings").then(function(m){
      if(m && typeof m.setSettingsTab === "function"){
        m.setSettingsTab(action === "manage_invite" ? "members" : "space");
      }
    });
  }
  if(action === "manage_policy" && activeView === "settings"){
    loadView("settings").then(function(m){
      if(!m || typeof m.setSettingsTab !== "function") return;
      if(policyAction === "access_policy"){ m.setSettingsTab("visibility"); return; }
      if(policyAction === "member_labels"){
        m.setSettingsTab("members");
        try{ window.dispatchEvent(new CustomEvent("ds:member-label-options-changed")); }catch(e){ /* 非浏览器环境 */ }
        return;
      }
      m.setSettingsTab("workflow");
      var sub = document.querySelector('#set-workflow [data-wf-tab="'
        + (policyAction === "bug_close_access" ? "bug-close" : "release") + '"]');
      if(sub) sub.click();
    });
  }
  /* 个人资料/计时改动会落在 rt.currentUser 上：先取一份最新的 me 再重绘个人设置页，
     否则页面仍显示旧显示名/时段，用户会以为没保存成功 */
  if(action === "manage_profile" || action === "manage_work_hours"){
    API.get("/api/auth/me").then(function(u){
      if(u) rt.currentUser = u;
      if(activeView === "profile"){
        loadView("profile").then(function(m){
          if(m && typeof m.enterProfileView === "function") m.enterProfileView();
        });
      }
    }).catch(function(){
      if(activeView !== "profile") return;
      loadView("profile").then(function(m){
        if(m && typeof m.enterProfileView === "function") m.enterProfileView();
      });
    });
  }
  if(action === "manage_notification_prefs" && activeView === "profile"){
    loadView("profile").then(function(m){
      if(m && typeof m.enterProfileView === "function") m.enterProfileView();
    });
  }
  if(action === "manage_automation" && activeView === "settings"){
    loadView("settings").then(function(m){
      if(m && typeof m.setSettingsTab === "function") m.setSettingsTab("integration");
    });
  }
  if(action === "manage_notify" && activeView === "settings"){
    loadView("settings").then(function(m){
      if(m && typeof m.setSettingsTab === "function") m.setSettingsTab("space");
    });
  }
  if(action === "manager_nudge" && activeView === "risks"){
    var nv = viewModule("risks");
    if(nv && typeof nv.loadRisks === "function") nv.loadRisks({ silent: true });
  }
  /* 版本页操作完成后就地刷新，避免页签仍显示调整前的范围/需求/测试数据 */
  if(activeView === "version" && (
    action === "update_version_scope" || action === "backfill_version_demands"
    || action === "attach_version_demands" || action === "attach_demand_tasks"
    || action === "attach_version_cases"
    || action === "manage_version_member" || action === "manage_version_comment"
    || action === "manage_version_docs" || action === "receive_test_submission"
    || action === "manage_delivery_note" || action === "manage_release_plan_share"
    || action === "manage_release_prep")){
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
    if(step.result && step.result.ledgerId){
      meta += '<div class="ai-undo-bar" data-ledger-bar data-ledger-id="' + esc(step.result.ledgerId) + '">'
        + '<span class="ai-undo-msg">已记入 <b>AI 操作台账</b>，可查看变更或撤销。</span>'
        + '<span class="ai-undo-acts"><button type="button" data-ledger-toggle>查看变更</button>'
        + '<button type="button" class="ai-undo-btn" data-ledger-undo>撤销这一步</button></span></div>';
    }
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
    var acts = previewDemandActions(d, canWrite, !!d.canSchedule);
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
  API.getAllPages("/api/versions", { reqId: d.reqId, includeCovering: 1 }).then(function(list){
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

function refreshAfterUndo(detail){
  try{ loadReqs(); }catch(e){ /* noop */ }
  try{ if(activeView === "board") loadBoard({ silent: true }); }catch(e){ /* noop */ }
  try{ refreshDemands(detail && detail.objectId ? detail.objectId : ""); }catch(e){ /* noop */ }
  try{
    var m = viewModule(activeView);
    if(m && typeof m.reload === "function") m.reload();
    if(activeView === "demands" && m && typeof m.refreshDemandsInline === "function") m.refreshDemandsInline();
  }catch(e){ /* noop */ }
  try{ window.dispatchEvent(new CustomEvent("ds:refresh-mine")); }catch(e){ /* noop */ }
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
  /* 通知中心：左侧「全部 / 未读 / 提及我 / 到期事项」是页面内状态，
     不带过去问「我漏了什么」就只能得到全空间口径 */
  if(activeView === "messages"){
    var msgTab = rt.alertTab === "due" ? "到期事项"
      : (rt.noticeFilter === "unread" ? "未读" : (rt.noticeFilter === "mention" ? "提及我" : "全部"));
    ctx.filters = "通知中心 · " + msgTab;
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

/* ==================== 需求判已交付 · 补录工作项发布 ====================
   需求人工判定为「已交付」保存成功后，由需求页调起这里：
   先在面板给出提示，用户点「去确认」才出现勾选+原因表单，确认后才批量调
   /api/tasks/publication-judgement/batch。只补人工标记（徽标与发布态筛选），
   不写正式发布记录、不改需求交付派生；真实发布来源只引导去补录发布记录。 */

var PUB_FOLLOW_STATE_TEXT = {
  effective: { text:"生产生效", cls:"tag-success", title:"来自正式生产发布记录" },
  partial: { text:"生产部分生效", cls:"tag-neutral", title:"来自正式生产发布记录" },
  rolled_back: { text:"生产已回滚", cls:"tag-neutral", title:"来自正式生产发布记录" },
  unknown: { text:"生产覆盖未知", cls:"tag-neutral", title:"来自正式生产发布记录" }
};

function pubBadgeHTML(task){
  if(task && task.manualPublished === true){
    return '<span class="tag tag-neutral" title="人工补录的历史发布事实，不代表当前生产生效">已发布（人工）</span>';
  }
  var meta = PUB_FOLLOW_STATE_TEXT[task && task.publicationState]
    || { text:"未发布", cls:"ghost", title:"尚无正式发布记录，也未人工标记" };
  return '<span class="tag ' + esc(meta.cls) + '" title="' + esc(meta.title) + '">' + esc(meta.text) + '</span>';
}

function pubHeadHTML(mark, title){
  return '<div class="ai-draft-head"><span class="ai-pub-ico" aria-hidden="true">' + esc(mark) + '</span>'
    + '<span>' + esc(title) + '</span>'
    + '<button class="ai-icon-btn" type="button" data-ai-pf-close aria-label="关闭">' + icon("close", 14) + '</button></div>';
}

function normalizePubFollow(data){
  var tasks = Array.isArray(data && data.tasks) ? data.tasks : [];
  var doneTasks = tasks.filter(function(t){
    return t && !t.deletedAt && t.boardColumn === "done";
  });
  var source = data && data.source === "release" ? "release" : "manual";
  var st = {
    demandId: (data && data.demandId) || "",
    demandTitle: (data && data.demandTitle) || "",
    reqId: (data && data.reqId) || "",
    versionId: (data && data.versionId) || "",
    source: source,
    totalCount: tasks.length,
    doneCount: doneTasks.length,
    view: "prompt",
    rawCount: 0,
    skippedNoPerm: 0,
    formalOkCount: 0,
    cand: [],
    releaseMissing: [],
    selected: {},
    effectiveOn: publicationToday(),
    note: "",
    markedIds: [],
    markedTitles: [],
    markedCount: 0,
    busy: false,
    errorNote: false
  };
  function lackFormal(t){
    return t.publicationState !== "effective" && t.publicationState !== "partial";
  }
  if(source === "release"){
    st.releaseMissing = doneTasks.filter(lackFormal);
    if(!st.releaseMissing.length) return null;
    st.formalOkCount = doneTasks.length - st.releaseMissing.length;
    st.view = "release";
    return st;
  }
  var needMark = doneTasks.filter(function(t){
    return lackFormal(t) && t.manualPublished !== true;
  });
  st.rawCount = needMark.length;
  if(!st.rawCount) return null;
  var judgeable = needMark.filter(function(t){ return t.canJudgePublication === true; });
  if(!judgeable.length){ st.view = "noperm"; return st; }
  st.skippedNoPerm = st.rawCount - judgeable.length;
  if(judgeable.length > 100){ st.view = "toolarge"; return st; }
  st.cand = judgeable;
  judgeable.forEach(function(t){ st.selected[t.id] = true; });
  return st;
}

function openPublicationFollowUp(data){
  if(!enabled) return;
  if(!els) initAssistant();
  if(!els) return;
  var st = normalizePubFollow(data);
  if(!st) return;
  pubFollow = st;
  openPanel();
  renderPubFollow();
}

function clearPubFollow(){
  pubFollow = null;
  if(!els) return;
  els.pubFollowSlot.hidden = true;
  els.pubFollowSlot.innerHTML = "";
}

function renderPubFollow(){
  if(!pubFollow){ clearPubFollow(); return; }
  var slot = els.pubFollowSlot;
  slot.hidden = false;
  slot.innerHTML = pubFollowHTML(pubFollow);
  slot.scrollTop = 0;
}

function pubFollowSelected(){
  if(!pubFollow) return [];
  return pubFollow.cand.filter(function(t){ return pubFollow.selected[t.id] !== false; });
}

function pubFollowHTML(st){
  var html = '<div class="ai-draft-card ai-pub-card" data-pf-view="' + esc(st.view) + '">';
  if(st.view === "prompt"){
    var cand = st.cand;
    return html
      + pubHeadHTML("!", "是否同步补录工作项发布？")
      + '<div class="ai-target">'
        + '<div class="ai-target-title">' + esc(st.demandTitle || "本需求") + '</div>'
        + '<div class="ai-target-meta">关联 ' + st.totalCount + ' 个工作项 · 已完成 ' + st.doneCount + ' 项 · '
          + '<b>待补录 ' + cand.length + ' 项</b>（未发布 / 已回滚 / 覆盖未知，且尚未人工标记）</div>'
      + '</div>'
      + '<div class="ai-pub-list">'
        + cand.map(function(t){
            return '<div class="ai-pub-row"><input type="checkbox" disabled aria-hidden="true">'
              + '<span class="nm" title="' + esc(t.title) + '">' + esc(t.title) + '</span>' + pubBadgeHTML(t) + '</div>';
          }).join("")
      + '</div>'
      + (st.skippedNoPerm > 0
        ? '<div class="ai-draft-note">另有 ' + st.skippedNoPerm + ' 项你无「人工标记工作项发布」权限，不会纳入本次标记。</div>'
        : '')
      + '<div class="ai-draft-note">将标记为「已发布（人工）」：只影响徽标与发布态筛选，不写正式发布记录，也不改变需求交付派生结果。</div>'
      + '<div class="ai-draft-foot">'
        + '<button class="btn sm" type="button" data-ai-pf-dismiss>暂不处理</button>'
        + '<button class="btn sm primary" type="button" data-ai-pf-to-confirm>去确认（' + cand.length + ' 项）</button>'
      + '</div></div>';
  }
  if(st.view === "confirm"){
    var picked = pubFollowSelected().length;
    return html
      + pubHeadHTML("✓", "批量标记工作项发布")
      + '<div class="ai-target">'
        + '<div class="ai-target-title">' + esc(st.demandTitle || "本需求") + '</div>'
        + '<div class="ai-target-meta">来自人工交付判定 · 待补录 ' + st.cand.length + ' 项 · 已选 '
          + '<b id="aiPfSelCount">' + picked + '</b> / ' + st.cand.length + ' 项</div>'
      + '</div>'
      + '<div class="ai-field"><span>待标记工作项（可取消勾选）</span>'
        + '<div class="ai-pub-list is-checkable">'
        + st.cand.map(function(t){
            var on = st.selected[t.id] !== false;
            return '<label class="ai-pub-row' + (on ? '' : ' is-off') + '"><input type="checkbox" data-ai-pf-pick="'
              + esc(t.id) + '"' + (on ? ' checked' : '') + '><span class="nm" title="' + esc(t.title) + '">'
              + esc(t.title) + '</span>' + pubBadgeHTML(t) + '</label>';
          }).join("")
        + '</div></div>'
      + '<label class="ai-field"><span>生效日期</span><input type="date" id="aiPfDate" value="'
        + esc(st.effectiveOn) + '" max="' + esc(publicationToday()) + '"></label>'
      + '<label class="ai-field"><span>标记原因 <em class="req">必填</em></span>'
        + '<textarea id="aiPfNote" maxlength="500"' + (st.errorNote ? ' class="ai-pub-err"' : '')
        + ' placeholder="例如：需求人工判定已交付，补录历史工作项发布事实">' + esc(st.note) + '</textarea></label>'
      + '<div class="ai-draft-note">动作：标记为「已发布（人工）」。只补徽标与发布态筛选，不写正式发布记录；之后可逐条撤销。</div>'
      + '<div class="ai-draft-foot">'
        + '<button class="btn sm" type="button" data-ai-pf-preview>预览变更</button>'
        + '<button class="btn sm" type="button" data-ai-pf-dismiss>放弃</button>'
        + '<button class="btn sm primary" id="aiPfConfirm" type="button" data-ai-pf-submit'
          + (picked && !st.busy ? '' : ' disabled') + '>'
          + esc(st.busy ? "标记中…" : (picked ? "确认标记（" + picked + " 项）" : "确认标记")) + '</button>'
      + '</div></div>';
  }
  if(st.view === "done"){
    return html
      + pubHeadHTML("✓", "执行成功")
      + '<div class="ai-target">'
        + '<div class="ai-target-title">已把 ' + st.markedCount + ' 个工作项标记为「已发布（人工）」</div>'
        + '<div class="ai-target-meta">' + esc(st.demandTitle || "") + '</div>'
      + '</div>'
      + '<ul class="ai-pub-done">' + st.markedTitles.map(function(title){
          return '<li>' + esc(title) + '</li>';
        }).join("") + '</ul>'
      + '<div class="ai-draft-note">只影响徽标与「发布态」筛选，未写正式发布记录，未改变需求交付派生结果；台账已记录，可随时撤销。</div>'
      + '<div class="ai-draft-foot">'
        + '<button class="btn sm" type="button" data-ai-pf-open-board>打开看板</button>'
        + '<button class="btn sm" type="button" data-ai-pf-undo' + (st.busy ? ' disabled' : '') + '>'
          + esc(st.busy ? "撤销中…" : "撤销本次标记") + '</button>'
      + '</div></div>';
  }
  if(st.view === "release"){
    return html
      + pubHeadHTML("i", "不建议人工标记")
      + '<div class="ai-target">'
        + '<div class="ai-target-title">' + esc(st.demandTitle || "本需求") + '</div>'
        + '<div class="ai-target-meta">需求已由正式生产发布交付：关联 ' + st.totalCount + ' 个工作项中 '
          + st.formalOkCount + ' 项已由正式发布记录派生为生效。</div>'
      + '</div>'
      + '<div class="ai-pub-list">'
        + st.releaseMissing.map(function(t){
            return '<div class="ai-pub-row"><input type="checkbox" disabled aria-hidden="true">'
              + '<span class="nm" title="' + esc(t.title) + '">' + esc(t.title) + '</span>' + pubBadgeHTML(t) + '</div>';
          }).join("")
      + '</div>'
      + '<div class="ai-draft-note">来源为正式生产发布：应补齐发布记录而不是打人工徽标，否则会出现「需求已交付但工作项无发布证据」的假一致。</div>'
      + '<div class="ai-pub-warn">这 ' + st.releaseMissing.length + ' 项缺有效正式发布记录，是否去版本发布页补录本次发布？</div>'
      + '<div class="ai-draft-foot">'
        + '<button class="btn sm" type="button" data-ai-pf-dismiss>暂不处理</button>'
        + '<button class="btn sm primary" type="button" data-ai-pf-go-release>去补录发布记录（' + st.releaseMissing.length + ' 项）</button>'
      + '</div></div>';
  }
  if(st.view === "noperm"){
    return html
      + pubHeadHTML("!", "暂不能一键补录")
      + '<div class="ai-pub-plain">本需求还有 <b>' + st.rawCount + ' 个</b>关联工作项未发布，但当前空间未开放「人工标记工作项发布」，或你没有该权限。<br>'
        + '未生成一键标记卡；可联系空间管理员在「设置 → 工作流 → 发布权限」开启，或直接在交付页签查看缺证据清单。</div>'
      + '<div class="ai-draft-foot"><button class="btn sm" type="button" data-ai-pf-dismiss>知道了</button></div>'
      + '</div>';
  }
  return html
    + pubHeadHTML("!", "待补录工作项过多")
    + '<div class="ai-pub-plain">待补录共 <b>' + st.rawCount + ' 项</b>，超过单次 100 条上限；未生成一键确认卡，请先在需求的交付页签收窄范围或分批处理。</div>'
    + '<div class="ai-draft-foot"><button class="btn sm" type="button" data-ai-pf-dismiss>知道了</button></div>'
    + '</div>';
}

function refreshPubConfirmState(){
  if(!pubFollow || !els) return;
  var n = pubFollowSelected().length;
  var cnt = els.pubFollowSlot.querySelector("#aiPfSelCount");
  if(cnt) cnt.textContent = String(n);
  var btn = els.pubFollowSlot.querySelector("[data-ai-pf-submit]");
  if(btn){
    btn.disabled = !n || pubFollow.busy;
    btn.textContent = pubFollow.busy ? "标记中…" : (n ? "确认标记（" + n + " 项）" : "确认标记");
  }
}

function pubFollowGoConfirm(){
  if(!pubFollow || pubFollow.view !== "prompt" || pubFollow.busy) return;
  pubFollow.view = "confirm";
  pubFollow.effectiveOn = pubFollow.effectiveOn || publicationToday();
  renderPubFollow();
}

function previewPubFollow(){
  if(!pubFollow) return;
  var picked = pubFollowSelected();
  if(!picked.length){ toast("还没有勾选任何工作项", "warn"); return; }
  toast("将标记 " + picked.length + " 项：" + picked.map(function(t){ return t.title; }).join("、"), "fs");
}

function submitPubFollow(btn){
  if(!pubFollow || pubFollow.busy || pubFollow.view !== "confirm") return;
  var dateEl = els.pubFollowSlot.querySelector("#aiPfDate");
  var noteEl = els.pubFollowSlot.querySelector("#aiPfNote");
  var date = String(pubFollow.effectiveOn || (dateEl ? dateEl.value : "") || "").trim();
  var note = String(pubFollow.note || (noteEl ? noteEl.value : "") || "").trim();
  pubFollow.effectiveOn = date;
  pubFollow.note = note;
  if(!date){ toast("请选择标记生效日期", "warn"); if(dateEl) dateEl.focus(); return; }
  if(date > publicationToday()){ toast("生效日期不能晚于今天", "warn"); if(dateEl) dateEl.focus(); return; }
  if(!note){
    pubFollow.errorNote = true;
    renderPubFollow();
    var nextNote = els.pubFollowSlot.querySelector("#aiPfNote");
    if(nextNote) nextNote.focus();
    toast("请填写标记原因", "warn");
    return;
  }
  var picked = pubFollowSelected();
  if(!picked.length){ toast("至少选择 1 个待标记工作项", "warn"); return; }
  var st = pubFollow;
  var ids = picked.map(function(t){ return t.id; });
  st.busy = true;
  if(btn){ btn.disabled = true; btn.textContent = "标记中…"; }
  API.post("/api/tasks/publication-judgement/batch", { taskIds: ids, effectiveOn: date, note: note })
    .then(function(res){
      if(pubFollow !== st) return;
      st.busy = false;
      st.markedIds = ids.slice();
      st.markedTitles = picked.map(function(t){ return t.title; });
      st.markedCount = (res && typeof res.marked === "number") ? res.marked : ids.length;
      st.view = "done";
      renderPubFollow();
      toast("已标记 " + st.markedCount + " 个工作项为「已发布（人工）」", "fs");
      refreshDemandAfterPubFollow(st.demandId);
    }).catch(function(ex){
      if(pubFollow !== st) return;
      st.busy = false;
      refreshPubConfirmState();
      toast(ex.message || "批量标记失败", "bad");
    });
}

function undoPubFollow(){
  if(!pubFollow || pubFollow.busy || pubFollow.view !== "done") return;
  var st = pubFollow;
  if(!st.markedIds || !st.markedIds.length) return;
  UI.showPrompt({ title:"撤销本次标记", desc:"撤销后这些工作项恢复为原发布状态；正式发布记录不受影响，历史记录保留。",
    label:"撤销原因（必填）", required:true, maxLength:500, okText:"撤销标记" }).then(function(note){
    if(note === null) return;
    if(!note.trim()){ toast("请填写撤销原因", "warn"); return; }
    if(pubFollow !== st || st.busy) return;
    st.busy = true;
    renderPubFollow();
    API.post("/api/tasks/publication-judgement/batch/revoke", { taskIds: st.markedIds, note: note.trim() })
      .then(function(res){
        if(pubFollow !== st) return;
        st.busy = false;
        var n = (res && typeof res.revoked === "number") ? res.revoked : st.markedIds.length;
        clearPubFollow();
        toast("已撤销 " + n + " 项人工标记", "fs");
        refreshDemandAfterPubFollow(st.demandId);
      }).catch(function(ex){
        if(pubFollow !== st) return;
        st.busy = false;
        renderPubFollow();
        toast(ex.message || "撤销标记失败", "bad");
      });
  });
}

function closePubFollow(){
  if(!pubFollow){ clearPubFollow(); return; }
  if(pubFollow.view === "prompt" || pubFollow.view === "confirm" || pubFollow.view === "release"){
    dismissPubFollow();
    return;
  }
  clearPubFollow();
}

function dismissPubFollow(){
  if(!pubFollow) return;
  var view = pubFollow.view;
  clearPubFollow();
  if(view === "prompt" || view === "confirm"){
    appendNote("已选择暂不处理，不会写入任何工作项。之后可在需求交付页签或直接对我说“把本需求未发布的工作项标为已发布”。");
  } else if(view === "release"){
    appendNote("已选择暂不处理。之后可在版本发布页补录正式发布记录。");
  }
}

function refreshDemandAfterPubFollow(demandId){
  loadView("demands").then(function(m){
    if(!m || !demandId) return;
    if(typeof m.refreshDemandDetailIfOpen === "function") m.refreshDemandDetailIfOpen(demandId);
  }).catch(function(){ /* 刷新失败不影响已完成的标记结果 */ });
}

function gotoPubRelease(){
  if(!pubFollow) return;
  var reqId = pubFollow.reqId;
  var versionId = pubFollow.versionId;
  if(!reqId || !versionId){
    toast("该需求未关联目标版本，请先在需求详情绑定版本后再补录发布记录", "warn");
    return;
  }
  closePanel();
  showView("version").then(function(){ return loadView("version"); }).then(function(m){
    if(m && typeof m.openVersionDetail === "function") m.openVersionDetail(reqId, versionId, "releases");
  }).catch(function(){ /* 版本页加载失败时停留在当前页 */ });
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
  if(view === "project" && params.id){
    showProjectCockpit(params.id).then(function(){ closePanel(); });
    return;
  }
  if(view === "board" && params.task){
    /* 工作项抽屉是全局浮层：就地打开，不切走当前视图 */
    openTaskById(params.task);
    closePanel();
    return;
  }
  if(view === "demands" && params.demand){
    closePanel();
    /* 需求详情同理：抽屉挂在 body 上，就地打开后可继续留在原页面；loadView 保证样式已加载 */
    loadView("demands").then(function(m){
      if(m && m.openDemandDetailById) m.openDemandDetailById(params.demand);
    }).catch(function(){ /* 加载失败时保持当前页 */ });
    return;
  }
  if(view === "board" && params.new === "1"){
    showView("board").then(function(){ openTaskDrawer("backlog"); closePanel(); });
    return;
  }
  if(view === "board" && params.newTask === "1"){
    showView("board").then(function(){ openTaskDrawer("backlog"); closePanel(); });
    return;
  }
  if(view === "testcases" && params.newCase === "1"){
    try{ history.replaceState(null, "", window.location.pathname + window.location.search + "#/testcases?new=1"); }catch(e){ /* noop */ }
    showView("testcases").then(function(){ closePanel(); });
    return;
  }
  if(view === "testcases" && params.action === "defect"){
    showView("testcases").then(function(){ return loadView("testcases"); }).then(function(m){
      if(m && typeof m.setTcMode === "function") m.setTcMode("defects");
      closePanel();
    });
    return;
  }
  if(view === "version" && params.releaseNote === "1"){
    var vq = [];
    if(params.id) vq.push("id=" + encodeURIComponent(params.id));
    if(params.reqId) vq.push("reqId=" + encodeURIComponent(params.reqId));
    vq.push("releaseNote=1");
    try{ history.replaceState(null, "", window.location.pathname + window.location.search + "#/version?" + vq.join("&")); }catch(e){ /* noop */ }
    showView("version").then(function(){
      setTimeout(function(){
        var noteBtn = document.querySelector('#view-version [data-vd-tool="note"]');
        if(noteBtn) noteBtn.click();
      }, 140);
      closePanel();
    });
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
  openPublicationFollowUp, dockAssistant, undockAssistant, isAssistantDocked, focusAssistantInput, isAssistantBusy };

/* 模块求值即初始化：各调用方（静态视图 / 动态 import）都假定拿到导出时面板已就绪。
   预览稿把模块全部打进单文件，由 main 显式初始化，这里不重复执行。 */
if(typeof document !== "undefined" && !(typeof window !== "undefined" && window.__HG_MODULES__)){
  if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", initAssistant, { once: true });
  else initAssistant();
}
