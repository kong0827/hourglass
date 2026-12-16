/* core/doc-tabs · 文档页签：空间统一基线 + 本机覆盖
 *
 * 三层：内置默认 → 空间统一配置（workspace.doc_tabs_json，空间主/管理员可改）
 * → 本机覆盖（只存「再隐藏」与「改名」，不能把空间已隐藏的页签重新打开）。
 * 本机覆盖存 ds.docTabs.v2；旧版 ds.docTabs.v1 是绝对偏好，首次读取时迁移。
 * 两条硬约束不变：至少留一个页签、阅读/老阅读至少留一个（共用阅读壳）。
 * 页签配置只影响「文档」页的展示方式页签条，不改各页签的数据口径与权限。
 */

import { API } from "./api.js";
import { rt } from "./state.js";
import { esc, toast } from "./ui.js";

var KEY = "ds.docTabs.v1";
var OVERRIDE_KEY = "ds.docTabs.v2";
var LABEL_MAX = 8;
var EVENT = "ds:doctabs";

export var DOC_TABS = [
  { key: "read", label: "老阅读", hint: "旧版阅读器：按段落阅读，评论与划线都在正文里", defaultShow: false },
  { key: "newread", label: "阅读", hint: "Markdown 文档的所见即所得阅读，点正文即可修改" },
  { key: "tree", label: "列表", hint: "按分类树浏览全部文档" },
  { key: "kanban", label: "看板", hint: "按状态分栏浏览文档" },
  { key: "feed", label: "动态", hint: "最近创建与更新的文档" },
  { key: "mine", label: "我的", hint: "我负责、我关注与最近访问" },
  { key: "involved", label: "参与", hint: "跨文档汇总我评论过、被 @ 或回复过的讨论" }
];
/* 改名前的内置名称：已保存的空间配置 / 本机覆盖里出现旧名时按「未改名」处理，自动升级到新名称 */
var LEGACY_LABELS = { read: "阅读", newread: "新阅读" };
function upgradedLabel(key, label){
  var lb = normalizeLabel(label);
  return lb && lb === LEGACY_LABELS[key] ? "" : lb;
}

function defOf(key){
  for(var i = 0; i < DOC_TABS.length; i++){
    if(DOC_TABS[i].key === key) return DOC_TABS[i];
  }
  return null;
}
/* 名称去掉控制字符与多余空白；超长按字符截断，空名称回落到原名 */
function normalizeLabel(s){
  s = String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if(!s) return "";
  var chars = Array.from(s);
  return chars.length > LABEL_MAX ? chars.slice(0, LABEL_MAX).join("") : s;
}
function notify(){
  var p = docTabPrefs();
  try{ window.dispatchEvent(new CustomEvent(EVENT, { detail: { prefs: p, global: globalRaw } })); }catch(e){ /* 无 window 时忽略 */ }
}

/* ==================== 空间统一基线 ==================== */
var globalWsId = "";
var globalTabs = null;
var globalRaw = null;
var globalPromise = null;
/* 空间基线：全局配置缺项/未加载时回落到内置默认 */
export function docTabBaselinePrefs(){
  var out = {};
  DOC_TABS.forEach(function(t){
    var g = globalTabs && globalTabs[t.key];
    out[t.key] = {
      show: g ? g.show : t.defaultShow !== false,
      label: (g && g.label) || t.label
    };
  });
  return out;
}
function applyGlobalDto(dto){
  globalRaw = dto || null;
  globalTabs = null;
  if(dto && dto.tabs){
    var map = {};
    DOC_TABS.forEach(function(t){ map[t.key] = { show: true, label: t.label }; });
    dto.tabs.forEach(function(t){
      var def = t && defOf(t.key);
      if(!def) return;
      var lb = upgradedLabel(t.key, t.label) || def.label;
      map[t.key] = { show: t.visible !== false, label: lb };
    });
    globalTabs = map;
  }
  notify();
}
/**
 * 拉取当前空间统一配置；同一空间只请求一次，force 用于设置页保存后刷新。
 * 失败时不阻断页面：个人页签回落到内置默认。
 */
export function loadDocTabsGlobal(force){
  var wsId = rt.currentWs && rt.currentWs.id;
  if(!wsId) return Promise.resolve(null);
  if(!force && globalWsId === wsId){
    if(globalRaw) return Promise.resolve(globalRaw);
    if(globalPromise) return globalPromise;
  }
  globalWsId = wsId;
  var p = API.get("/api/workspace-doc-tabs").then(function(dto){
    if(globalWsId !== wsId) return null;
    globalPromise = null;
    applyGlobalDto(dto);
    return globalRaw;
  }).catch(function(ex){
    if(globalWsId === wsId){ globalPromise = null; globalWsId = ""; }
    throw ex;
  });
  globalPromise = p;
  return p;
}

/* ==================== 本机覆盖（ds.docTabs.v2） ==================== */
function readJson(key){
  try{ return JSON.parse(localStorage.getItem(key) || "null"); }catch(e){ return null; }
}
/* 旧版存的是绝对偏好（show + label）；迁移成只记「隐藏」与「与内置名不同」的覆盖 */
function migrateLegacyPrefs(){
  var cur = null;
  try{ cur = localStorage.getItem(OVERRIDE_KEY); }catch(e){ return; }
  if(cur !== null) return;
  var legacy = readJson(KEY);
  var out = {};
  if(legacy && typeof legacy === "object"){
    DOC_TABS.forEach(function(t){
      var p = legacy[t.key];
      if(!p || typeof p !== "object") return;
      var o = {};
      if(p.show === false) o.show = false;
      var lb = upgradedLabel(t.key, p.label);
      if(lb && lb !== t.label) o.label = lb;
      if(o.show === false || o.label) out[t.key] = o;
    });
  }
  try{ localStorage.setItem(OVERRIDE_KEY, JSON.stringify(out)); }catch(e){ /* 受限环境只改本次会话 */ }
}
function personalOverrides(){
  migrateLegacyPrefs();
  var raw = readJson(OVERRIDE_KEY);
  var out = {};
  DOC_TABS.forEach(function(t){
    var p = raw && typeof raw === "object" ? raw[t.key] : null;
    if(!p || typeof p !== "object") return;
    var o = {};
    if(p.show === false) o.show = false;
    var lb = upgradedLabel(t.key, p.label);
    if(lb) o.label = lb;
    if(o.show === false || o.label) out[t.key] = o;
  });
  return out;
}
function writeOverrides(o){
  try{ localStorage.setItem(OVERRIDE_KEY, JSON.stringify(o)); }catch(e){ /* 受限环境只改本次会话 */ }
  notify();
}
/* 脏数据与两条硬约束的兜底：只回落到空间基线里可见的页签，不越权打开空间隐藏项 */
function enforce(p){
  var base = docTabBaselinePrefs();
  var any = false, reading = false;
  DOC_TABS.forEach(function(t){
    if(p[t.key].show) any = true;
    if((t.key === "read" || t.key === "newread") && p[t.key].show) reading = true;
  });
  if(!any){
    DOC_TABS.forEach(function(t){ p[t.key].show = base[t.key].show; });
  }
  if(!reading){
    if(base.read.show) p.read.show = true;
    else if(base.newread.show) p.newread.show = true;
  }
  return p;
}
export function docTabPrefs(){
  var base = docTabBaselinePrefs();
  var ov = personalOverrides();
  var out = {};
  DOC_TABS.forEach(function(t){
    var o = ov[t.key] || {};
    out[t.key] = {
      show: base[t.key].show && o.show !== false,
      label: o.label || base[t.key].label
    };
  });
  return enforce(out);
}
export function docTabVisible(key){
  var p = docTabPrefs();
  return !!(p[key] && p[key].show);
}
export function docTabLabel(key){
  var p = docTabPrefs();
  return (p[key] && p[key].label) || (defOf(key) || {}).label || key;
}
/**
 * mode 已隐藏时按其语义回落：阅读/老阅读先找另一个阅读页签，
 * 再退到可见的阅读入口（优先「阅读」），最后退到第一个可见页签。
 */
export function resolveDocTab(mode){
  var p = docTabPrefs();
  if(p[mode] && p[mode].show) return mode;
  if(mode === "read" || mode === "newread"){
    var other = mode === "read" ? "newread" : "read";
    if(p[other].show) return other;
  }
  if(p.newread.show) return "newread";
  if(p.read.show) return "read";
  for(var i = 0; i < DOC_TABS.length; i++){
    if(p[DOC_TABS[i].key].show) return DOC_TABS[i].key;
  }
  return "read";
}
/**
 * 改本机覆盖：{show, label}。返回 {ok, reason, prefs}。
 * 空间已隐藏的页签不能再打开（reason=global）；关掉最后一个页签或最后一个阅读页签时拒绝。
 */
export function setDocTabPref(key, patch){
  var def = defOf(key);
  var base = docTabBaselinePrefs();
  var ov = personalOverrides();
  if(!def) return { ok: false, reason: "unknown", prefs: docTabPrefs() };
  if(patch && patch.show !== undefined){
    if(patch.show){
      if(!base[key].show) return { ok: false, reason: "global", prefs: docTabPrefs() };
      if(ov[key]) delete ov[key].show;
    }else{
      var others = 0, readingLeft = false;
      DOC_TABS.forEach(function(t){
        if(t.key === key) return;
        if(!base[t.key].show || (ov[t.key] && ov[t.key].show === false)) return;
        others++;
        if(t.key === "read" || t.key === "newread") readingLeft = true;
      });
      if(!others) return { ok: false, reason: "last", prefs: docTabPrefs() };
      if((key === "read" || key === "newread") && !readingLeft) return { ok: false, reason: "reading", prefs: docTabPrefs() };
      ov[key] = ov[key] || {};
      ov[key].show = false;
    }
  }
  if(patch && patch.label !== undefined){
    var lb = normalizeLabel(patch.label);
    ov[key] = ov[key] || {};
    if(!lb || lb === base[key].label) delete ov[key].label;
    else ov[key].label = lb;
  }
  DOC_TABS.forEach(function(t){
    var o = ov[t.key];
    if(o && !o.label && o.show !== false) delete ov[t.key];
  });
  writeOverrides(ov);
  return { ok: true, prefs: docTabPrefs() };
}
/* 本机覆盖全部清空，回到空间统一基线 */
export function resetDocTabs(){
  writeOverrides({});
  return docTabPrefs();
}

/* ==================== 个人设置 · 外观 → 文档页签 ==================== */
var renameTimer = null;
function rowState(key){
  var p = docTabPrefs();
  var base = docTabBaselinePrefs();
  var ov = personalOverrides();
  var globalHidden = !base[key].show;
  var readingOther = key === "read" ? p.newread.show : (key === "newread" ? p.read.show : false);
  return {
    show: p[key].show,
    value: (ov[key] && ov[key].label) || "",
    placeholder: base[key].label,
    globalHidden: globalHidden,
    lockShow: globalHidden || ((key === "read" || key === "newread") && !readingOther),
    stateText: globalHidden ? "空间已隐藏"
      : (!p[key].show ? "已隐藏"
        : (otherHides(key, p) ? "仅剩的阅读页签" : "显示"))
  };
}
function otherHides(key, p){
  if(key !== "read" && key !== "newread") return false;
  var other = key === "read" ? "newread" : "read";
  return !p[other].show;
}
function syncRows(){
  var box = document.getElementById("meDocTabsList");
  if(!box) return;
  for(var i = 0; i < DOC_TABS.length; i++){
    var key = DOC_TABS[i].key;
    var row = box.querySelector('[data-doctab-row="' + key + '"]');
    if(!row) continue;
    var st = rowState(key);
    var sw = row.querySelector('[data-doctab-field="show"]');
    var input = row.querySelector('[data-doctab-field="label"]');
    var state = row.querySelector(".doc-tab-state");
    if(sw){
      sw.checked = st.show;
      sw.disabled = st.lockShow;
      sw.closest(".sw").classList.toggle("doc-tab-locked", st.lockShow);
    }
    if(input){
      if(document.activeElement !== input) input.value = st.value;
      input.placeholder = st.placeholder;
      input.disabled = st.globalHidden;
    }
    if(state) state.textContent = st.stateText;
  }
}
function buildRows(box){
  box.innerHTML = DOC_TABS.map(function(t){
    return '<div class="ss-row doc-tab-row" data-doctab-row="' + t.key + '">'
      + '<div class="ss-lb">' + t.label + '<small>' + t.hint + '</small></div>'
      + '<div class="ss-ctl">'
      +   '<input class="doc-tab-name" type="text" maxlength="' + LABEL_MAX + '" data-doctab-field="label"'
      +     ' aria-label="' + t.label + '页签名称，留空沿用空间名称" />'
      +   '<label class="sw" title="在文档页签条里显示这个页签">'
      +     '<input type="checkbox" role="switch" data-doctab-field="show"'
      +       ' aria-label="显示' + t.label + '页签" />'
      +   '</label>'
      +   '<span class="doc-tab-state" role="status" aria-live="polite"></span>'
      + '</div>'
      + '</div>';
  }).join("");
}
export function mountDocTabSettings(){
  var box = document.getElementById("meDocTabsList");
  if(!box) return;
  if(!box.__wired){
    box.__wired = true;
    box.addEventListener("change", function(e){
      var el = e.target;
      var field = el && el.getAttribute("data-doctab-field");
      var row = el && el.closest("[data-doctab-row]");
      if(!field || !row) return;
      var key = row.getAttribute("data-doctab-row");
      if(field === "show"){
        var res = setDocTabPref(key, { show: !!el.checked });
        if(!res.ok){
          el.checked = true;
          syncRows();
          return;
        }
      }else{
        setDocTabPref(key, { label: normalizeLabel(el.value) });
      }
      syncRows();
    });
    box.addEventListener("input", function(e){
      var el = e.target;
      if(!el || el.getAttribute("data-doctab-field") !== "label") return;
      var row = el.closest("[data-doctab-row]");
      if(!row) return;
      var key = row.getAttribute("data-doctab-row");
      var value = normalizeLabel(el.value);
      clearTimeout(renameTimer);
      renameTimer = setTimeout(function(){
        setDocTabPref(key, { label: value });
        syncRows();
      }, 260);
    });
    var reset = document.getElementById("meDocTabsReset");
    if(reset){
      reset.addEventListener("click", function(){
        resetDocTabs();
        syncRows();
      });
    }
    window.addEventListener(EVENT, syncRows);
  }
  buildRows(box);
  syncRows();
  loadDocTabsGlobal().catch(function(){ /* 读不到空间配置就用内置默认 */ });
}

/* ==================== 空间设置 · 文档页签（全空间统一） ==================== */
var spaceWidgetBusy = false;
var spaceWidgetDirty = false;
function spaceCanManage(){
  return !!(globalRaw && globalRaw.canManage);
}
function spaceRowsHTML(){
  var can = spaceCanManage();
  return (globalRaw && globalRaw.tabs ? globalRaw.tabs : []).map(function(t){
    var def = defOf(t.key) || { label: t.defaultLabel || t.key, hint: "" };
    var defLabel = upgradedLabel(t.key, t.defaultLabel) || def.label;
    var label = upgradedLabel(t.key, t.label) || defLabel;
    var value = label && label !== defLabel ? label : "";
    return '<div class="ss-row doc-tab-row" data-doctab-global="' + esc(t.key) + '">'
      + '<div class="ss-lb">' + esc(defLabel) + '<small>' + esc(def.hint) + '</small></div>'
      + '<div class="ss-ctl">'
      +   '<input class="doc-tab-name" type="text" maxlength="' + LABEL_MAX + '" data-doctab-field="label"'
      +     ' placeholder="' + esc(defLabel) + '"'
      +     ' aria-label="' + esc(defLabel + '页签名称，留空恢复原名') + '"'
      +     (value ? ' value="' + esc(value) + '"' : "")
      +     (can ? "" : " disabled") + ' />'
      +   '<label class="sw" title="在文档页签条里显示这个页签">'
      +     '<input type="checkbox" role="switch" data-doctab-field="show"'
      +       (t.visible !== false ? " checked" : "") + (can ? "" : " disabled")
      +       ' aria-label="显示' + esc(defLabel) + '页签" />'
      +   '</label>'
      +   '<span class="doc-tab-state" role="status" aria-live="polite"></span>'
      + '</div></div>';
  }).join("");
}
function renderSpaceDocTabs(){
  var box = document.getElementById("setDocTabsList");
  if(!box) return;
  spaceWidgetDirty = false;
  if(!globalRaw){
    box.innerHTML = '<div class="foot-note">加载中…</div>';
    syncSpaceControls();
    return;
  }
  box.innerHTML = spaceRowsHTML();
  syncSpaceControls();
}
/* 只更新状态文案与按钮可用态，不重建列表，避免保存中把输入框里的草稿冲掉 */
function syncSpaceControls(){
  var stateEl = document.getElementById("docTabsState");
  var can = spaceCanManage();
  if(stateEl){
    if(!globalRaw) stateEl.textContent = "";
    else if(!can) stateEl.textContent = "仅空间主、管理员可修改";
    else if(spaceWidgetDirty) stateEl.textContent = "改动尚未保存";
    else stateEl.textContent = "保存后对全部成员生效；个人仍可在此基础上再隐藏或改名";
  }
  var save = document.getElementById("btnDocTabsSave");
  var reset = document.getElementById("btnDocTabsReset");
  if(save){ save.disabled = !can || spaceWidgetBusy; save.hidden = !can; }
  if(reset){ reset.disabled = !can || spaceWidgetBusy; reset.hidden = !can; }
}
function collectSpaceDocTabs(){
  var box = document.getElementById("setDocTabsList");
  var out = [];
  if(!box) return out;
  Array.prototype.forEach.call(box.querySelectorAll("[data-doctab-global]"), function(row){
    var input = row.querySelector('[data-doctab-field="label"]');
    var sw = row.querySelector('[data-doctab-field="show"]');
    out.push({
      key: row.getAttribute("data-doctab-global"),
      label: normalizeLabel(input && input.value) || null,
      visible: !!(sw && sw.checked)
    });
  });
  return out;
}
function saveSpaceDocTabs(opts){
  var silent = !!(opts && opts.silent);
  if(!rt.currentWs || !spaceCanManage()) return Promise.resolve(false);
  if(spaceWidgetBusy) return Promise.resolve(false);
  var tabs = collectSpaceDocTabs();
  if(!tabs.length) return Promise.resolve(false);
  spaceWidgetBusy = true;
  syncSpaceControls();
  return API.put("/api/workspace-doc-tabs", { tabs: tabs }).then(function(dto){
    spaceWidgetBusy = false;
    spaceWidgetDirty = false;
    applyGlobalDto(dto);
    renderSpaceDocTabs();
    if(!silent) toast("文档页签已保存", "fs");
    return true;
  }, function(ex){
    spaceWidgetBusy = false;
    syncSpaceControls();
    if(!silent) toast(ex.message || "保存失败", "bad");
    throw ex;
  });
}
function resetSpaceDocTabs(){
  if(!rt.currentWs || spaceWidgetBusy || !spaceCanManage()) return;
  spaceWidgetBusy = true;
  syncSpaceControls();
  API.post("/api/workspace-doc-tabs/reset").then(function(dto){
    spaceWidgetBusy = false;
    applyGlobalDto(dto);
    renderSpaceDocTabs();
    toast("已恢复默认页签", "fs");
  }).catch(function(ex){
    spaceWidgetBusy = false;
    syncSpaceControls();
    toast(ex.message || "恢复失败", "bad");
  });
}
/** 设置页右上角「保存更改」用：有未保存编辑时才保存 */
export function docTabsDirty(){ return spaceWidgetDirty; }
/** 返回 Promise：成功 resolve(true)，校验或接口失败 reject(Error) */
export function saveDocTabs(opts){ return saveSpaceDocTabs(opts); }
/** 放弃面板里的未保存编辑，回到已生效配置 */
export function discardDocTabsEdits(){
  if(spaceWidgetBusy) return;
  renderSpaceDocTabs();
}
export function mountSpaceDocTabSettings(){
  var box = document.getElementById("setDocTabsList");
  if(!box) return;
  if(!box.__wired){
    box.__wired = true;
    box.addEventListener("input", function(e){
      var el = e.target;
      if(!el || el.getAttribute("data-doctab-field") !== "label") return;
      spaceWidgetDirty = true;
      syncSpaceControls();
    });
    box.addEventListener("change", function(e){
      var el = e.target;
      if(!el || el.getAttribute("data-doctab-field") !== "show") return;
      spaceWidgetDirty = true;
      syncSpaceControls();
    });
    window.addEventListener(EVENT, function(){
      if(spaceWidgetDirty) return;
      if(document.activeElement && box.contains(document.activeElement)) return;
      renderSpaceDocTabs();
    });
    var save = document.getElementById("btnDocTabsSave");
    if(save) save.addEventListener("click", function(){ saveSpaceDocTabs().catch(function(){ /* 失败已 toast，保留草稿 */ }); });
    var reset = document.getElementById("btnDocTabsReset");
    if(reset) reset.addEventListener("click", resetSpaceDocTabs);
  }
  renderSpaceDocTabs();
  loadDocTabsGlobal().then(function(){
    renderSpaceDocTabs();
  }).catch(function(ex){
    var stateEl = document.getElementById("docTabsState");
    if(stateEl) stateEl.textContent = "加载失败：" + (ex.message || "网络异常");
  });
}
