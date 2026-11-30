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
import { initAiFields } from "./ai-field.js";

var MAX_HISTORY = 8;
var ACTION_INTENTS = { create_task: 1, create_demand: 1, demand_action: 1, move_task: 1, clarify: 1 };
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
var planEdits = {};
var busy = false;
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
    messages: msgs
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
  persistSession();
  sessionId = "";
  history = [];
  transcript = [];
  clearDraft();
  partialEl = null;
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
  if(busy){
    toast("等当前回答结束后再切换会话", "warn");
    return;
  }
  chatSeq++;
  if(abortCtrl){ try{ abortCtrl.abort(); }catch(e){ /* noop */ } }
  abortCtrl = null;
  clearDraft();
  partialEl = null;
  /* 先把当前这段收起来，再换成选中的会话 */
  persistSession();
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
  try{ localStorage.removeItem(storeKey()); }catch(e){ /* 受限环境忽略 */ }
  sessionId = "";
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
      '<textarea id="aiInput" rows="1" maxlength="2000" placeholder="问问题，或直接让我建工作项、提需求…"></textarea>' +
      '<button class="ai-send" id="aiSend" type="submit" aria-label="发送">' + icon("up", 16) + '</button>' +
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
    if(e.target.closest("[data-ai-plan-discard]")){ clearDraft(); return; }
    if(e.target.closest("[data-ai-plan-confirm]")){ executePlan(); return; }
    if(e.target.closest("[data-ai-plan-retry]")){ executePlan(); return; }
    var planRebindEl = e.target.closest("[data-ai-plan-rebind]");
    if(planRebindEl){ planRebindByEl(planRebindEl); return; }
    if(e.target.closest("[data-ai-discard]")){ clearDraft(); return; }
    if(e.target.closest("[data-ai-rebind]")){ rebindTask(); return; }
    if(e.target.closest("[data-ai-confirm]")){ confirmDraft(); }
  });
  els.draftSlot.addEventListener("input", function(e){
    if(planState) onPlanEdit(e); else syncDraftState();
  });
  els.draftSlot.addEventListener("change", function(e){
    if(planState) onPlanChange(e); else onDraftChange(e);
  });
  els.form.addEventListener("submit", function(e){
    e.preventDefault();
    if(busy){ stop(); return; }
    send(els.input.value);
  });
  els.input.addEventListener("input", autoGrow);
  els.input.addEventListener("keydown", function(e){
    /* 手机软键盘的回车更适合换行；桌面回车直接发送 */
    if(e.key === "Enter" && !e.shiftKey && !e.isComposing && document.documentElement.dataset.layout !== "mobile"){
      e.preventDefault();
      if(!busy) send(els.input.value);
    }
  });
  els.panel.addEventListener("keydown", function(e){
    if(e.key === "Escape" && open){ e.stopPropagation(); closePanel(); }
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
  t.style.height = Math.min(120, t.scrollHeight || 38) + "px";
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
  if(!text || busy) return;
  if(text.length > 2000) text = text.slice(0, 2000);
  els.welcome.hidden = true;
  appendUser(text);
  transcript.push({ role: "user", content: text });
  history.push({ role: "user", content: text });
  trimHistory();
  els.input.value = "";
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
      if(!res.ok || ct.indexOf("text/event-stream") < 0) throw { fallback: true };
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
      if(!gotChunk) throw { fallback: true };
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
      appendError((ex && ex.message) || "助手暂时不可用，请稍后重试", true);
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
    applyPlanDefaults();
    renderPlan();
  } else if(res.requestId && res.draft){
    planState = null;
    planRequestId = "";
    planEdits = {};
    planRunning = false;
    missing = res.missing || [];
    draft = normalizeDraft(res.draft);
    requestId = res.requestId;
    renderDraft();
  } else if(ACTION_INTENTS[res.intent] && !draft && !question){
    /* 模型想执行操作却没给可用草稿：只提示补充，不凭空造卡片 */
    appendNote("请把要操作的对象（工作项或需求标题）和所属项目再说具体一点。");
  }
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

function appendUser(text){
  var el = document.createElement("div");
  el.className = "ai-msg user";
  el.textContent = text;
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
  demand_action: "待确认的需求流转", move_task: "待确认的工作项流转" };

function list(v){ return Array.isArray(v) ? v.slice() : []; }

function normalizeDraft(d){
  var action = CARD_TITLE[d.action] ? d.action : "create_task";
  return {
    action: action,
    title: d.title || "",
    description: d.description || "",
    itemType: TYPE_LABEL[d.itemType] ? d.itemType : "task",
    reqId: d.reqId || "",
    projectName: d.projectName || "",
    priority: d.priority || "",
    startDate: d.startDate || "",
    dueDate: d.dueDate || "",
    severity: d.severity || "",
    boardColumn: d.boardColumn || "backlog",
    fromDemand: !!d.fromDemand,
    itemKind: ITEM_KINDS.indexOf(d.itemKind) >= 0 ? d.itemKind : "新功能",
    source: d.source || "",
    expectDate: d.expectDate || "",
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
    bindTask: !!d.bindTask,
    bindTaskId: d.bindTaskId || "",
    bindTaskTitle: d.bindTaskTitle || "",
    currentColumn: d.currentColumn || "",
    currentColumnName: d.currentColumnName || "",
    targetColumn: d.targetColumn || "",
    reason: d.reason || "",
    allowedActions: list(d.allowedActions),
    versions: list(d.versions),
    columns: list(d.columns),
    demandCandidates: list(d.demandCandidates),
    taskCandidates: list(d.taskCandidates),
    /* 计划内依赖：服务端注入前序步骤结果，前端只用于展示依赖与勾选级联 */
    demandIdFromStep: typeof d.demandIdFromStep === "number" ? d.demandIdFromStep : null,
    taskIdFromStep: typeof d.taskIdFromStep === "number" ? d.taskIdFromStep : null,
    reqIdFromStep: typeof d.reqIdFromStep === "number" ? d.reqIdFromStep : null
  };
}

/* 回传给下一轮对话的上一版草稿：只带服务端 DTO 认识的字段；需求/工作项标题不回传，避免进提示词。
   拆分草稿的标题默认取自需求标题，同样不回传，只带需求 ID 让服务端重新解析 */
function copyDraft(){
  var ownTitle = (draft.action === "create_task" && !draft.fromDemand) || draft.action === "create_demand";
  return {
    action: draft.action,
    title: ownTitle ? (draft.title || "") : "",
    description: draft.description || "",
    itemType: draft.itemType || "task",
    reqId: draft.reqId || "",
    priority: draft.priority || "",
    startDate: draft.startDate || null,
    dueDate: draft.dueDate || null,
    severity: draft.severity || "",
    boardColumn: draft.boardColumn || "backlog",
    fromDemand: !!draft.fromDemand,
    demandId: draft.fromDemand ? (draft.demandId || "") : "",
    bindTask: draft.action === "create_demand" && !!draft.bindTask,
    bindTaskId: draft.action === "create_demand" && draft.bindTask ? (draft.bindTaskId || "") : ""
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
    var on = o.value === selected;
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
    '<div class="ai-chips">' +
      chip(TYPE_LABEL[draft.itemType] || "任务") +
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
  return "确认创建";
}

function renderDraft(){
  if(!draft || !requestId){ clearDraft(); return; }
  var body = draft.action === "create_demand" ? createDemandBody()
    : draft.action === "demand_action" ? demandActionBody()
    : draft.action === "move_task" ? moveTaskBody()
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
      '<div class="ai-draft-foot">' +
        '<button class="btn sm" type="button" data-ai-discard>放弃</button>' +
        '<button class="btn sm primary" type="button" data-ai-confirm>' + esc(confirmLabel()) + '</button>' +
      '</div>' +
    '</div>';
  syncDraftState();
}

function field(sel){ return els.draftSlot.querySelector(sel); }

function readDraftInputs(){
  if(!draft) return;
  var t = field("[data-ai-title]"), r = field("[data-ai-req]"), s = field("[data-ai-sev]"),
      k = field("[data-ai-kind]"), n = field("[data-ai-note]"), v = field("[data-ai-version]");
  if(t) draft.title = t.value;
  if(r) draft.reqId = r.value;
  if(s) draft.severity = s.value;
  if(k) draft.itemKind = k.value;
  if(v) draft.versionId = v.value;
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
  var dm = e.target.closest("[data-ai-demand]");
  if(dm){ pickDemand(dm.value); return; }
  var bt = e.target.closest("[data-ai-bind]");
  if(bt){ pickBindTask(bt.value); return; }
  var tk = e.target.closest("[data-ai-task]");
  if(tk){ pickTask(tk.value); return; }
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

function draftNeeds(){
  var need = [];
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
  }
  return need;
}

function readyHint(){
  if(draft.action === "create_demand") return "确认后提交到需求池「待评审」；评审、排期仍按项目权限进行。";
  if(draft.action === "demand_action") return "确认后按你的权限与需求最新状态执行，并写入需求操作记录。";
  if(draft.action === "move_task") return "确认后按看板流转规则移动（不会强制越过规则），并写入工作项操作记录。";
  if(draft.fromDemand) return "确认后在需求所在项目创建到「待处理」并关联该需求；已排期需求的版本会自动继承。";
  return "确认后创建到「待处理」列；负责人、版本等可在工作项里继续补充。";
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

function clearDraft(){
  draft = null;
  requestId = "";
  missing = [];
  planState = null;
  planRequestId = "";
  planEdits = {};
  planRunning = false;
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
  if(btn){ btn.disabled = true; btn.textContent = "执行中…"; }

  API.post("/api/ai/assistant/tasks/confirm", confirmPayload()).then(function(res){
    res = res || {};
    clearDraft();
    afterConfirm(action, res);
    if(splitFrom) refreshDemands(splitFrom);
  }).catch(function(ex){
    if(btn){ btn.disabled = false; btn.textContent = label; }
    appendError((ex && ex.message) || "执行失败，请稍后重试");
    /* 无权或目标不存在时草稿已不可能成功，直接作废；其余（缺原因、状态已变）保留让用户改 */
    if(ex && (ex.code === 403 || ex.code === 404)) clearDraft();
    else syncDraftState();
  });
}

function afterConfirm(action, res){
  var msg = res.message || "已完成。";
  if(res.kind === "demand"){
    var link = res.demandId ? [{ label: "查看需求", href: "#/demands?demand=" + encodeURIComponent(res.demandId) }] : [];
    if(res.taskId) link.push({ label: "打开工作项", href: "#/board?task=" + encodeURIComponent(res.taskId) });
    appendBot((res.title ? "「" + res.title + "」" : "") + msg, link);
    toast(action === "create_demand" ? "需求已提交" : "需求已更新", "fs");
    refreshDemands(res.demandId);
    if(res.taskId) loadBoard({ silent: true });
    return;
  }
  var href = res.taskId ? "#/board?task=" + encodeURIComponent(res.taskId) : "";
  appendBot((res.title ? "「" + res.title + "」" : "") + msg, href ? [{ label: "打开工作项", href: href }] : []);
  toast(action === "move_task" ? "工作项已移动" : "已创建工作项", "fs");
  loadBoard({ silent: true });
  if(action === "create_task") loadReqs();
  if(action === "move_task" && res.taskId && rt.editingId === res.taskId){
    appendNote("工作项抽屉里显示的状态可能已过期，重新打开即可看到最新状态。");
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
  return { title: p.title || "执行计划", summary: p.summary || "", steps: steps, lastSummary: "" };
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
  if(opts.length) return opts;
  return fld === "demandId" ? step.draft.demandCandidates : step.draft.taskCandidates;
}

function planNeedsProject(step){
  var d = step.draft;
  return (step.action === "create_task" || step.action === "create_demand")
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
  }
  return need;
}

function planMissingHint(step){
  for(var i = 0; i < (step.missing || []).length; i++){
    if(step.missing[i].hint) return step.missing[i].hint;
  }
  return "";
}

function planSelect(step, field, options, placeholder){
  var d = step.draft;
  var cur = d[field] == null ? "" : String(d[field]);
  var found = !cur;
  var html = ['<option value="">' + esc(placeholder) + '</option>'];
  for(var i = 0; i < options.length; i++){
    var o = options[i];
    var on = o.value === cur;
    if(on) found = true;
    html.push('<option value="' + esc(o.value) + '"' + (on ? " selected" : "") +
      (o.hint ? ' title="' + esc(o.hint) + '"' : "") + '>' + esc(o.label) + '</option>');
  }
  if(!found) d[field] = "";
  return '<select data-ai-plan-edit="' + field + '" data-ai-plan-index="' + step.index + '">' + html.join("") + '</select>';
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
    }
    var cols = d.columns.filter(function(c){ return !d.currentColumn || c.value !== d.currentColumn; });
    if(cols.length){
      html += '<label class="ai-field"><span>移到</span>' + planSelect(step, "targetColumn", cols, "请选择目标列") + '</label>';
    }
    html += '<label class="ai-field"><span>说明 <em>选填，部分流转规则要求填写</em></span>' +
        '<textarea maxlength="500" data-ai-plan-edit="note" data-ai-plan-index="' + idx + '"' +
          ' placeholder="会写入工作项的操作记录">' + esc(d.reason) + '</textarea></label>';
  }
  return html;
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
  var lock = blockedByDep || running || planRunning || step.status === "ok";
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
  } else if(step.status === "ok"){
    var href = step.result && step.result.href
      ? '<button class="ai-rebind" type="button" data-ai-href="' + esc(step.result.href) + '">' +
          (step.result.kind === "demand" ? "查看需求" : "打开工作项") + '</button>' : "";
    meta += '<div class="ai-plan-msg ok">' + esc(step.statusText || "已完成") + href + '</div>';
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
  if(planRunning){
    return '<button class="btn sm primary" type="button" disabled>执行中…</button>';
  }
  if(failed > 0){
    return '<button class="btn sm" type="button" data-ai-plan-discard>关闭</button>' +
      '<button class="btn sm primary" type="button" data-ai-plan-retry>重新执行未完成步骤</button>';
  }
  if(done === total){
    return '<button class="btn sm primary" type="button" data-ai-plan-discard>完成</button>';
  }
  return '<button class="btn sm" type="button" data-ai-plan-discard>放弃</button>' +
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
  var hint = field("[data-ai-plan-hint]");
  if(hint){
    if(planRunning) hint.textContent = "正在按顺序执行；每步独立校验权限与状态，失败会停止后续步骤。";
    else if(needs.length) hint.textContent = "还需要补充 —— " + needs.join("；");
    else if(planState.lastSummary) hint.textContent = planState.lastSummary;
    else hint.textContent = "确认后按顺序执行，每步独立校验；失败即停止后续，已完成的步骤不会回滚。";
  }
}

function onPlanChange(e){
  var cb = e.target.closest("[data-ai-plan-check]");
  if(cb){
    if(!planState || planRunning) return;
    var step = planStepByIndex(Number(cb.getAttribute("data-ai-plan-check")));
    if(step && step.status !== "ok"){ step.checked = cb.checked; renderPlan(); }
    return;
  }
  onPlanEdit(e);
}

/* 目标补选只记相对服务端草稿的差异；项目 / 目标列的预选值必须一直随确认提交 */
function planRecordEdit(step, f, val){
  var d = step.draft;
  var orig = (f === "note" && step.action === "move_task" ? d.reason : d[f]) || "";
  var bucket = planEdits[step.index] || (planEdits[step.index] = {});
  var keepDefault = f === "reqId" && step.reqIdPrefilled && val;
  if(!val && (f === "reqId" || f === "demandId" || f === "taskId")) delete bucket[f];
  else if(String(val) === String(orig) && !keepDefault) delete bucket[f];
  else bucket[f] = val;
}

function onPlanEdit(e){
  var el = e.target.closest("[data-ai-plan-edit]");
  if(!el || !planState || planRunning) return;
  var step = planStepByIndex(Number(el.getAttribute("data-ai-plan-index")));
  if(!step || step.status === "ok") return;
  var f = el.getAttribute("data-ai-plan-edit");
  var val = el.value;
  planRecordEdit(step, f, val);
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

function executePlan(){
  if(!planState || !planRequestId || planRunning) return;
  var eff = planEffective(), skip = [], running = 0;
  for(var i = 0; i < planState.steps.length; i++){
    var s = planState.steps[i];
    if(!eff[s.index] || s.status === "ok") skip.push(s.index);
    else s.status = "running";
    if(s.status === "running") running++;
  }
  if(!running){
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
      /* 日期清空后不传空串：服务端按 LocalDate 解析，空串会直接 400 */
      if(!fields[f] && (f === "expectDate" || f === "plannedStart" || f === "plannedEnd")) continue;
      edit[f] = fields[f];
    }
    if(Object.keys(edit).length > 1) steps.push(edit);
  }
  planRunning = true;
  renderPlan();
  API.post("/api/ai/assistant/plans/confirm", { requestId: planRequestId, skip: skip, steps: steps })
    .then(function(res){
      planRunning = false;
      applyPlanResults(res || {});
    })
    .catch(function(ex){
      planRunning = false;
      if(planState){
        for(var i = 0; i < planState.steps.length; i++){
          if(planState.steps[i].status === "running") planState.steps[i].status = "";
        }
        renderPlan();
      }
      if(ex && ex.code === 404){
        appendError("计划已过期，请重新描述一次要做的操作");
        clearDraft();
        return;
      }
      appendError((ex && ex.message) || "执行失败，请稍后重试");
    });
}

function applyPlanResults(res){
  var results = res.results || [], touchedDemand = false;
  for(var i = 0; i < results.length; i++){
    var r = results[i];
    var step = planStepByIndex(typeof r.index === "number" ? r.index : -1);
    if(!step) continue;
    step.status = r.status === "ok" ? "ok" : r.status === "failed" ? "failed" : "skipped";
    step.statusText = r.message || "";
    step.result = r;
    if(r.status === "ok" && r.kind === "demand") touchedDemand = true;
  }
  planState.lastSummary = res.summary || "";
  renderPlan();
  if(res.summary) appendNote(res.summary);
  toast(res.failed ? "有步骤未完成，按提示处理后可重试" : "计划已执行完成", res.failed ? "warn" : "fs");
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

export { initAssistant, isAssistantEnabled, setAssistantEnabled, toggleAssistant };
