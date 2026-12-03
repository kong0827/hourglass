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
import { UI, esc, toast } from "./ui.js";
import { projectOptionsHTML, projectRefsEnriched, rt } from "./state.js";
import { loadView, viewModule } from "./view-loader.js";
import { openTaskById } from "./task-actions.js";
import { openTaskDrawer } from "./task-drawer.js";
import { loadBoard, loadReqs } from "../views/board.js";
import { refreshGanttIfOpen } from "../views/calendar.js";
import { initAiFields } from "./ai-field.js";
import { openAttPreview } from "./att-preview.js";

var MAX_HISTORY = 8;
/* 图片附件：最多 3 张；超过 1400px 或 900KB 才缩放重编码，避免截图文字被压糊 */
var MAX_IMAGES = 3;
var MAX_IMAGE_BYTES = 8 * 1024 * 1024;
var IMAGE_EDGE = 1400;
var IMAGE_KEEP_BYTES = 900 * 1024;
var ACTION_INTENTS = { create_task: 1, create_demand: 1, demand_action: 1, move_task: 1, update_task: 1,
  update_demand: 1, update_doc: 1, update_case: 1, update_version: 1,
  add_subtask: 1, add_dependency: 1, add_comment: 1, log_time: 1, clarify: 1 };
var TYPE_LABEL = { story: "故事", task: "任务", bug: "缺陷", epic: "史诗" };
var PRIO_LABEL = { P0: "P0 紧急", P1: "P1 高", P2: "P2 中", P3: "P3 低" };
var SEVERITIES = [["blocker", "阻断"], ["critical", "严重"], ["major", "一般"], ["minor", "轻微"]];
var ROLE_LABEL = { owner: "空间主", admin: "管理员", member: "成员", viewer: "查看者（只读）" };

var els = null;
var boot = null;
var bootPromise = null;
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
  /* 移动端 AI 入口收进顶栏「新建」菜单（#newMenuAi），与桌面 FAB 共用开关 */
  var mi = document.getElementById("newMenuAi");
  if (mi) mi.hidden = !enabled;
  if(!els) return;
  els.fab.hidden = !enabled;
  if(!enabled && open) closePanel();
  var bar = document.getElementById("pageActions");
  if(bar) ensurePageEntry(bar);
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
  document.addEventListener("ds:view-change", function(){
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
  fab.setAttribute("aria-label", "AI 助手");
  fab.setAttribute("aria-expanded", "false");
  fab.setAttribute("aria-controls", "aiPanel");
  fab.innerHTML = icon("ai", 22);

  var panel = document.createElement("section");
  panel.className = "ai-panel";
  panel.id = "aiPanel";
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "false");
  panel.setAttribute("aria-label", "AI 助手");
  panel.innerHTML =
    '<header class="ai-head">' +
      '<span class="ai-head-ic">' + icon("ai", 17) + '</span>' +
      '<div class="ai-head-txt">' +
        '<div class="ai-head-title">AI 助手</div>' +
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
    var fb = e.target.closest("[data-ai-fb]");
    if(fb){ sendFeedback(fb); return; }
    var link = e.target.closest("[data-ai-href]");
    if(link){ e.preventDefault(); goHref(link.getAttribute("data-ai-href")); return; }
    var capBtn = e.target.closest("[data-ai-capability]");
    if(capBtn){
      runCapability(capBtn.getAttribute("data-ai-capability"), {
        docId: capBtn.getAttribute("data-ai-cap-doc") || "",
        demandId: capBtn.getAttribute("data-ai-cap-demand") || ""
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
    if(e.key !== "Enter" && e.key !== " ") return;
    var image = e.target.closest("[data-ai-att-preview], [data-ai-msg-preview]");
    if(image){ e.preventDefault(); image.click(); }
  });
}

function openPanel(){
  if(open) return;
  open = true;
  els.panel.hidden = false;
  els.fab.setAttribute("aria-expanded", "true");
  document.body.classList.add("ai-open");
  restoreHistory();
  loadBootstrap();
  /* 渲染库按需加载：开面板就预取，首条回答不必等两个脚本串行下载 */
  ensureMarkdown();
  setTimeout(function(){
    try{ els.input.focus(); }catch(e){ /* noop */ }
  }, 30);
}

function closePanel(){
  if(!open) return;
  open = false;
  els.panel.hidden = true;
  els.fab.setAttribute("aria-expanded", "false");
  document.body.classList.remove("ai-open");
  toggleHistory(false);
  if(els.panel.contains(document.activeElement)){
    try{ els.fab.focus({preventScroll:true}); }catch(e){ /* noop */ }
  }
}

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
  if(v === "version") return ["这个版本进度到哪了？", "现在能发了吗？"];
  if(v === "project") return ["这个项目健康度怎么样？", "哪些需求还没排期？"];
  if(v === "delivery" || v === "release") return ["发布还缺什么？", "这个版本进度到哪了？"];
  if(v === "demands") return ["哪些需求没排期？", "最近改了什么？"];
  if(v === "workload") return ["谁最忙？", "哪个项目风险最高？"];
  if(v === "analysis") return ["最近改了什么？", "哪个项目风险最高？"];
  if(v === "risks") return ["我手头还有哪些没完成的工作项？", "谁最忙？"];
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
    asOf: res.asOf
  });
  /* 查询结果只渲染、不写进 history：标题和指标不能随下一轮对话发给模型 */
  if(res.intent === "query"){
    if(res.facts && res.facts.length) appendFacts(bot, res.facts);
    if(res.tasks && res.tasks.length) appendTaskList(bot, res.tasks);
  }
  if(res.uiAction) appendCapability(bot, res.uiAction);
  if(res.executed) afterConfirm(res.executed.kind === "demand" ? "demand_action" : "update_task", res.executed);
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
        ' data-ai-cap-demand="' + esc(params.demandId || "") + '">开始</button>' +
    '</div>';
  container.appendChild(card);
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
  var docId = params.docId;
  if(!docId && activeView === "requirements"){
    var rm = viewModule("requirements");
    if(rm && rm.aiContextDoc) docId = rm.aiContextDoc();
  }
  if(!docId){ appendError("当前页没有打开的需求文档，请先打开文档，或从文档页右上角的 AI 菜单操作。"); return; }
  closePanel();
  loadView("requirements").then(function(m){
    if(m && m.runDocAiCapability) m.runDocAiCapability(capId, docId);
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
  if(meta.sourceLabel || meta.asOf){
    var prov = document.createElement("div");
    prov.className = "ai-provenance";
    prov.textContent = (meta.asOf ? "数据截至 " + meta.asOf : "")
      + (meta.sourceLabel ? (meta.asOf ? " · " : "") + "来源：" + meta.sourceLabel : "");
    el.appendChild(prov);
  }
  scrollBottom();
  return el;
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
  container.insertBefore(wrap, links || null);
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
    b.innerHTML = '<span class="ai-result-title">' + (t.blocked ? '<em class="ai-result-flag">阻塞</em>' : "") + esc(t.title || "") + '</span>'
      + (meta ? '<span class="ai-result-meta">' + esc(meta) + '</span>' : "");
    wrap.appendChild(b);
  });
  if(!wrap.childNodes.length) return;
  var links = container.querySelector(".ai-links");
  container.insertBefore(wrap, links || null);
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
  update_version: "待确认的版本更新",
  add_subtask: "待确认的子任务", add_dependency: "待确认的工作项依赖",
  add_comment: "待确认的评论", log_time: "待确认的工时记录", create_version: "待确认的版本",
  create_test_plan: "待确认的测试计划", set_test_plan_status: "待确认的计划状态流转",
  add_test_plan_cases: "待确认的带入用例", assign_test_plan_cases: "待确认的用例分派" };
var DEP_TYPES = [{ value:"FS", label:"FS · 完成后开始" }, { value:"SS", label:"SS · 同时开始" },
  { value:"FF", label:"FF · 同时完成" }, { value:"SF", label:"SF · 完成后完成" }];
var COMMENT_TARGETS = [{ value:"demand", label:"需求" }, { value:"task", label:"工作项" }];
var PLAN_STATUS = [{ value:"draft", label:"草稿" }, { value:"running", label:"进行中" }, { value:"done", label:"已完成" }];
/* 用例类型 / 适用阶段：与服务端 normalizeCaseType / normalizeCaseStage 枚举保持一致 */
var CASE_TYPE_OPTIONS = [["functional","功能"],["api","接口"],["perf","性能"],["security","安全"],["compat","兼容"],["usability","易用"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
var CASE_STAGE_OPTIONS = [["smoke","冒烟"],["regress","回归"],["accept","验收"],["system","系统"]]
  .map(function(o){ return { value:o[0], label:o[1] }; });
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
    reqIdFromStep: typeof d.reqIdFromStep === "number" ? d.reqIdFromStep : null
  };
}

/* 回传给下一轮对话的上一版草稿：只带服务端 DTO 认识的字段；需求/工作项标题不回传，避免进提示词。
   拆分草稿的标题默认取自需求标题，同样不回传，只带需求 ID 让服务端重新解析 */
function copyDraft(){
  var ownTitle = (draft.action === "create_task" && !draft.fromDemand) || draft.action === "create_demand"
    || draft.action === "update_demand" || draft.action === "update_doc" || draft.action === "update_case"
    || draft.action === "update_version" || draft.action === "add_subtask"
    || draft.action === "create_version" || draft.action === "create_test_plan";
  var planDates = draft.action === "create_test_plan" || draft.action === "update_demand" || draft.action === "demand_action";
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
      || draft.action === "create_test_plan" || draft.action === "assign_test_plan_cases" ? (draft.ownerUserId || "") : "",
    linkDemandId: draft.action === "update_task" ? (draft.linkDemandId || "") : "",
    linkDemandQuery: draft.action === "update_task" ? (draft.linkDemandQuery || "") : "",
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
    caseId: draft.action === "update_case" ? (draft.caseId || "") : "",
    caseQuery: draft.action === "update_case" ? (draft.caseQuery || "") : "",
    precondition: draft.action === "update_case" ? (draft.precondition || "") : "",
    testData: draft.action === "update_case" ? (draft.testData || "") : "",
    caseType: draft.action === "update_case" ? (draft.caseType || "") : "",
    stage: draft.action === "update_case" ? (draft.stage || "") : "",
    moduleQuery: draft.action === "update_case" ? (draft.caseModuleQuery || "") : "",
    moduleId: draft.action === "update_case" ? (draft.caseModuleId || "") : "",
    steps: draft.action === "update_case" ? list(draft.steps) : null,
    /* update_version：目标与待改字段 */
    versionId: draft.action === "update_version" ? (draft.versionId || "") : "",
    versionQuery: draft.action === "update_version" ? (draft.versionQuery || "") : "",
    /* update_demand：分类 / 提出日期 / WSJF / 评审人 */
    proposedDate: draft.action === "update_demand" ? (draft.proposedDate || null) : null,
    reviewerUserId: draft.action === "update_demand" ? (draft.reviewerUserId || "") : "",
    reviewerQuery: draft.action === "update_demand" ? (draft.reviewerQuery || "") : "",
    wsjfBusiness: draft.action === "update_demand" ? draft.wsjfBusiness : null,
    wsjfUrgency: draft.action === "update_demand" ? draft.wsjfUrgency : null,
    wsjfRisk: draft.action === "update_demand" ? draft.wsjfRisk : null,
    wsjfEffort: draft.action === "update_demand" ? draft.wsjfEffort : null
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
    '<label class="ai-field"><span>提醒成员 <em>选填，仅从空间成员选择</em></span><select multiple size="3" data-ai-mentions>' +
      optionsHTML(draft.mentionOptions, draft.mentionUserIds, null).html + '</select></label>' +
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
    : draft.action === "update_version" ? updateVersionBody()
    : draft.action === "add_subtask" ? addSubtaskBody()
    : draft.action === "add_dependency" ? addDependencyBody()
    : draft.action === "add_comment" ? addCommentBody()
    : draft.action === "log_time" ? logTimeBody()
    : draft.action === "create_version" ? versionBody()
    : (draft.action === "create_test_plan" || draft.action === "set_test_plan_status"
      || draft.action === "add_test_plan_cases" || draft.action === "assign_test_plan_cases") ? testPlanBody()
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
  var mentions = field("[data-ai-mentions]");
  if(mentions){
    draft.mentionUserIds = Array.prototype.slice.call(mentions.selectedOptions).map(function(o){ return o.value; });
    var mentionChips = field("[data-ai-mention-chips]");
    if(mentionChips) mentionChips.innerHTML = draft.mentionUserIds.map(function(id){ return chip("@ " + ownerLabel(draft.mentionOptions, id)); }).join("");
    if(draft.mentionUserIds.length){
      draft.mentionNames = [];
      missing = (missing || []).filter(function(m){ return m.field !== "mentionUserIds"; });
    }
  }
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
  API.get("/api/versions", { reqId: d.reqId }).then(function(list){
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
  API.get("/api/versions", { reqId: reqId }).then(function(list){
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

function pickVersionUpdate(id){
  if(!id) return;
  var cand = draft.versionCandidates.filter(function(c){ return c.value === id; })[0];
  readDraftInputs();
  draft.versionId = id;
  draft.versionTitle = cand ? cand.label : "";
  missing = (missing || []).filter(function(m){ return m.field !== "versionId"; });
  renderDraft();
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
    || draft.action === "assign_test_plan_cases"){
    if(draft.planId) p.planId = draft.planId;
    if(draft.action === "set_test_plan_status"){
      if(draft.planStatus) p.planStatus = draft.planStatus;
      if(draft.note) p.note = String(draft.note).trim();
    }
    if(draft.action === "assign_test_plan_cases" && draft.ownerUserId) p.ownerUserId = draft.ownerUserId;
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
    add_test_plan_cases: "用例已带入", assign_test_plan_cases: "用例已分派"
  };
  toast(successText[action] || "已完成", "fs");
  if(res.demandId) refreshDemands(res.demandId);
  if(res.taskId || action === "create_task") loadBoard({ silent: true });
  if(action === "create_task") loadReqs();
  if(action === "add_dependency") refreshGanttIfOpen();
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
  return (step.action === "create_task" || step.action === "create_demand" || step.action === "create_version")
    && !d.reqId && !d.fromDemand && !d.bindTask
    && typeof d.reqIdFromStep !== "number" && typeof d.demandIdFromStep !== "number";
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
          (step.result.kind === "demand" ? "查看需求" : "打开工作项") + '</button>' : "";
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
  var queueBtn = '<button class="btn sm" type="button" data-ai-plan-queue>后台执行</button>';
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
  API.get("/api/versions", { reqId: d.reqId }).then(function(list){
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
    var edit = { index: Number(k) };
    for(var f in fields){
      if(!Object.prototype.hasOwnProperty.call(fields, f)) continue;
      /* 清空字段不传空串：由 clearFields 表达，避免日期解析或默认值把空串变成新值 */
      if(!fields[f] && !Array.isArray(fields[f]) && f !== "lagDays") continue;
      if(f === "minutes" && validMinutes(fields[f]) == null) continue;
      edit[f] = fields[f];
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
  if(activeView === "version" && q.id) ctx.versionId = q.id;
  if((activeView === "delivery" || activeView === "release") && q.versionId) ctx.versionId = q.versionId;
  if(activeView === "project" && rt.managerProjectId) ctx.projectId = rt.managerProjectId;
  if(activeView === "demands" && rt.demandReqId) ctx.projectId = rt.demandReqId;
  if(!ctx.projectId && q.reqId && (activeView === "version" || activeView === "requirements")){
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
   路由切页会先清空 #pageActions 再渲染，因此用 MutationObserver 在页面动作渲染好后补一个「问 AI」。 */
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
  b.innerHTML = icon("ai", 15) + '<span>问 AI</span>';
  bar.appendChild(b);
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

/* 从工作项抽屉等入口打开：带一句预填提示，焦点落在输入框；发送仍由用户确认 */
function openAssistantWith(prefill){
  if(!enabled) return;
  openPanel();
  if(prefill && els && !els.input.value){
    els.input.value = prefill;
    els.input.dispatchEvent(new Event("input"));
  }
  setTimeout(function(){
    try{ els.input.focus(); }catch(e){ /* noop */ }
  }, 60);
}

/* 供 AI 引导等外部模块收起面板：面板已收起时是空操作 */
function closeAssistant(){ closePanel(); }

export { initAssistant, isAssistantEnabled, setAssistantEnabled, toggleAssistant, openAssistantWith, closeAssistant };
