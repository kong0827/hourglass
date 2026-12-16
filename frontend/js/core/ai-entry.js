/* core/ai-entry · AI 入口（右下角悬浮球 / 页级与页头「问沙漏」）与按需加载
   首屏只挂这几颗轻量入口，assistant.js（约 850KB 原始 / 178KB gzip）在首次点击 AI 入口、
   或由需要它的视图/模块 import 时才拉取；入口 DOM 与显隐条件集中在这里，
   assistant.js 初始化后调用 adoptAssistant 接管打开/收起动作。 */

import { icon } from "./icons.js";
import { activeView } from "./router.js";

var PREF_KEY = "ds.aiAssistant";

export function readAiPref(){
  try{ return localStorage.getItem(PREF_KEY) !== "off"; }catch(e){ return true; }
}

/* 有业务对象上下文、但页级操作区常为空的页面：补一个页头「问沙漏」，与悬浮球共用面板。
   非对象页（设置 / 个人 / 消息等）不再单独加图标，交给全局悬浮球。 */
var HEADER_ENTRY_VIEWS = { project:1, version:1, release:1, record:1, delivery:1, "plan-wizard":1,
  testcases:1, branches:1, riskregister:1, review:1, report:1 };

var st = {
  enabled: readAiPref(),
  wired: false,
  handlers: null,
  loading: null,
  mod: null,
  headerTimer: null
};

function hasHandlers(){
  return !!(st.handlers && st.handlers.openPanel);
}

/* assistant.js 初始化时调用：接管打开/收起动作（入口显隐仍由本模块统一处理） */
export function adoptAssistant(handlers){
  st.handlers = {
    openPanel: handlers && handlers.openPanel,
    toggle: handlers && handlers.toggle,
    openAssistantWith: handlers && handlers.openAssistantWith,
    closeAssistant: handlers && handlers.closeAssistant,
    setEnabled: handlers && handlers.setEnabled
  };
}

export function isAssistantLoaded(){ return hasHandlers(); }

export function ensureAssistant(){
  if(hasHandlers()) return Promise.resolve(st.mod);
  if(st.loading) return st.loading;
  st.loading = import("./assistant.js").then(function(m){
    if(m && typeof m.initAssistant === "function") m.initAssistant();
    st.mod = m;
    return m;
  }).catch(function(err){
    st.loading = null;
    throw err;
  });
  return st.loading;
}

function runAction(mode, prefill, opts){
  if(hasHandlers()){
    var h = st.handlers;
    if(mode === "toggle"){ if(h.toggle) h.toggle(); else if(h.openPanel) h.openPanel(); }
    else if(mode === "openWith"){ if(h.openAssistantWith) h.openAssistantWith(prefill || "", opts); }
    else if(h.openPanel) h.openPanel();
    return;
  }
  ensureAssistant().then(function(m){
    if(mode === "toggle") m.toggleAssistant();
    else if(mode === "open") m.openAssistantWith("");
    else m.openAssistantWith(prefill || "", opts);
  }).catch(function(){});
}

export function openAssistantLazy(prefill, opts){
  if(hasHandlers() && st.handlers.openAssistantWith){
    st.handlers.openAssistantWith(prefill || "", opts);
    return Promise.resolve();
  }
  return ensureAssistant().then(function(m){ m.openAssistantWith(prefill || "", opts); });
}

export function closeAssistantLazy(){
  if(hasHandlers() && st.handlers.closeAssistant) st.handlers.closeAssistant();
}

/* ==================== 入口 DOM ==================== */

function ensureFab(){
  if(typeof document === "undefined" || !document.body) return null;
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
  return fab;
}

function ensurePageEntry(){
  var bar = document.getElementById("pageActions");
  if(!bar) return;
  var old = bar.querySelector("[data-ai-page-entry]");
  if(!st.enabled || bar.hidden || !bar.children.length){
    if(old && old.parentNode) old.parentNode.removeChild(old);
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

function scheduleHeaderEntry(){
  if(st.headerTimer) return;
  st.headerTimer = setTimeout(function(){
    st.headerTimer = null;
    ensureHeaderEntry();
  }, 40);
}

function ensureHeaderEntry(){
  var acts = document.querySelector(".ph-acts");
  if(!acts) return;
  var old = acts.querySelector("[data-ai-header-entry]");
  var bar = document.getElementById("pageActions");
  var hasPageActions = !!(bar && !bar.hidden && bar.children.length);
  var want = st.enabled && !!HEADER_ENTRY_VIEWS[activeView] && !hasPageActions
    && document.body.dataset.layout !== "mobile";
  if(!want){
    if(old && old.parentNode) old.parentNode.removeChild(old);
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

function syncEntriesDom(){
  if(typeof document === "undefined" || !document.body) return;
  var fab = ensureFab();
  if(fab) fab.hidden = !st.enabled;
  var mi = document.getElementById("newMenuAi");
  if(mi) mi.hidden = !st.enabled;
  var tab = document.getElementById("tabAi");
  if(tab) tab.hidden = !st.enabled;
  ensurePageEntry();
  ensureHeaderEntry();
}

export function syncAiEntries(){
  syncEntriesDom();
}

/* 偏好写在这一个地方：个人设置（assistant 未加载）与 assistant 自己的开关都走这里，
   已加载的 assistant 通过 setEnabled 回调同步内存里的开关，避免两处状态打架 */
export function setAiEntryEnabled(on, fromAssistant){
  on = !!on;
  var changed = st.enabled !== on;
  st.enabled = on;
  try{ localStorage.setItem(PREF_KEY, on ? "on" : "off"); }catch(e){ /* 受限环境忽略 */ }
  syncEntriesDom();
  if(!fromAssistant && changed && st.handlers && typeof st.handlers.setEnabled === "function"){
    st.handlers.setEnabled(on);
  }
}

export function wireAiEntry(){
  if(st.wired){ syncEntriesDom(); return; }
  st.wired = true;
  ensureFab();
  syncEntriesDom();
  document.addEventListener("click", onDocClick);
  /* 手机底部导航「问沙漏」页签：和 FAB 一样只开合面板，不切路由 */
  window.addEventListener("ds:ai-toggle", function(){
    if(!st.enabled) return;
    runAction("toggle");
  });
  var bar = document.getElementById("pageActions");
  if(bar){
    new MutationObserver(function(){
      ensurePageEntry();
      scheduleHeaderEntry();
    }).observe(bar, { childList: true, attributes: true, attributeFilter: ["hidden"] });
  }
  window.addEventListener("ds:view-change", scheduleHeaderEntry);
}

function onDocClick(e){
  var t = e.target;
  if(!t || !t.closest) return;
  if(t.closest("#aiFab")){
    if(!st.enabled) return;
    e.preventDefault();
    runAction("toggle");
    return;
  }
  if(t.closest("[data-ai-page-entry]") || t.closest("[data-ai-header-entry]") || t.closest("[data-ai-open]")){
    if(!st.enabled) return;
    e.preventDefault();
    runAction("open");
  }
}
