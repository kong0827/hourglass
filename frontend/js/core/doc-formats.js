/* core/doc-formats · 新建文档格式启停：空间统一配置（workspace.doc_formats_json）
 *
 * 只决定「新建文档」入口能选择哪些正文格式，不改已存在文档的格式与数据。
 * 默认 Markdown 与表格开启、富文本（Univer）关闭；空间主 / 管理员可改。
 * 读取失败或未配置时按默认值处理，不阻塞新建入口。
 */

import { API } from "./api.js";
import { rt } from "./state.js";

var EVENT = "ds:docformats";

export var DOC_FORMATS = [
  { key: "markdown", label: "Markdown 文档", hint: "保存为 .md，阅读与老阅读都能直接编辑", defaultEnabled: true },
  { key: "sheet", label: "表格（Excel）", hint: "像 Excel 一样编辑，支持多工作表与单元格批注", defaultEnabled: true },
  { key: "univer", label: "富文本（Univer，旧格式）", hint: "旧版富文本编辑器；只为兼容存量开启，新建不建议使用", defaultEnabled: false }
];

function defOf(key){
  for(var i = 0; i < DOC_FORMATS.length; i++){
    if(DOC_FORMATS[i].key === key) return DOC_FORMATS[i];
  }
  return null;
}
function defaultEnabled(key){
  var def = defOf(key);
  return !!(def && def.defaultEnabled);
}
function notify(){
  try{ window.dispatchEvent(new CustomEvent(EVENT, { detail: { dto: globalDto } })); }catch(e){ /* 无 window 时忽略 */ }
}

var globalWsId = "";
var globalDto = null;
var globalPromise = null;

/** 新建入口当前是否提供该格式；未加载时按默认值（univer=false）。 */
export function docFormatEnabled(key){
  var rows = globalDto && globalDto.formats;
  if(rows){
    for(var i = 0; i < rows.length; i++){
      if(rows[i] && rows[i].key === key) return rows[i].enabled !== false;
    }
  }
  return defaultEnabled(key);
}
/** 新建入口可用的格式（保持 Markdown / 表格 / 富文本顺序，名称取空间配置）。 */
export function docCreatableFormats(){
  return DOC_FORMATS.filter(function(f){ return docFormatEnabled(f.key); }).map(function(f){
    return { key: f.key, label: docFormatLabel(f.key), hint: f.hint, defaultEnabled: f.defaultEnabled };
  });
}
export function docFormatLabel(key){
  var rows = globalDto && globalDto.formats;
  if(rows){
    for(var i = 0; i < rows.length; i++){
      if(rows[i] && rows[i].key === key && rows[i].label) return rows[i].label;
    }
  }
  var def = defOf(key);
  return def ? def.label : key;
}
export function docFormatHint(key){
  var def = defOf(key);
  return def ? def.hint : "";
}
function applyDto(dto){
  globalDto = dto || null;
  notify();
}
/**
 * 拉取当前空间配置；同一空间只请求一次，force 用于设置页保存后刷新。
 * 失败不阻断页面：新建入口回落到默认值。
 */
export function loadDocFormats(force){
  var wsId = rt.currentWs && rt.currentWs.id;
  if(!wsId) return Promise.resolve(null);
  if(!force && globalWsId === wsId){
    if(globalDto) return Promise.resolve(globalDto);
    if(globalPromise) return globalPromise;
  }
  globalWsId = wsId;
  var p = API.get("/api/workspace-doc-formats").then(function(dto){
    if(globalWsId !== wsId) return null;
    globalPromise = null;
    applyDto(dto);
    return globalDto;
  }).catch(function(ex){
    if(globalWsId === wsId){ globalPromise = null; globalWsId = ""; }
    throw ex;
  });
  globalPromise = p;
  return p;
}

/* ==================== 空间设置 · 新建文档格式 ==================== */
var widgetBusy = false;
var widgetDirty = false;
function canManage(){
  return !!(globalDto && globalDto.canManage);
}
function stateText(key, enabled){
  if(!enabled) return "已关闭";
  return key === "univer" ? "旧格式 · 已开启" : "新建入口可选";
}
function escAttr(v){
  return String(v == null ? "" : v)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function rowsHTML(){
  var can = canManage();
  var use = globalDto && globalDto.formats && globalDto.formats.length ? globalDto.formats : DOC_FORMATS.map(function(f){
    return { key: f.key, label: f.label, enabled: defaultEnabled(f.key) };
  });
  return use.map(function(row){
    var def = defOf(row.key) || { label: row.label, hint: "" };
    var enabled = row.enabled !== false;
    /* 可编辑时空值代表「用默认名」，故把默认名放在 placeholder；
       只读成员直接看到生效的名称，而不是一个看似没填的框 */
    var custom = row.label && row.label !== def.label ? row.label : "";
    var shown = can ? custom : (row.label || def.label);
    var ph = can ? "显示名称（留空用默认）" : "";
    return '<div class="ss-row doc-format-row" data-docformat="' + row.key + '">'
      + '<div class="ss-lb">' + def.label + '<small>' + def.hint + '</small></div>'
      + '<div class="ss-ctl">'
      +   '<input class="input" type="text" maxlength="20" data-docformat-field="label"'
      +     ' style="width:200px" value="' + escAttr(shown) + '" placeholder="' + ph + '"'
      +     ' title="新建文档下拉里显示的名字"' + (can ? "" : " disabled")
      +     ' aria-label="' + escAttr(def.label) + '在新建入口的显示名称" />'
      +   '<label class="sw" title="新建文档时提供该格式">'
      +     '<input type="checkbox" role="switch" data-docformat-field="enabled"'
      +       (enabled ? " checked" : "") + (can ? "" : " disabled")
      +       ' aria-label="新建文档提供' + escAttr(def.label) + '" />'
      +   '</label>'
      +   '<span class="doc-tab-state" role="status" aria-live="polite">' + stateText(row.key, enabled) + '</span>'
      + '</div></div>';
  }).join("");
}
function render(){
  var box = document.getElementById("setDocFormatsList");
  if(!box) return;
  widgetDirty = false;
  if(!globalDto){
    box.innerHTML = '<div class="foot-note">加载中…</div>';
    syncControls();
    return;
  }
  box.innerHTML = rowsHTML();
  syncControls();
}
/* 只更新状态文案与按钮可用态，不重建列表，避免保存中把输入框里的草稿冲掉 */
function syncControls(){
  var stateEl = document.getElementById("docFormatsState");
  var can = canManage();
  if(stateEl){
    if(!globalDto) stateEl.textContent = "";
    else if(!can) stateEl.textContent = "仅空间主、管理员可修改";
    else if(widgetDirty) stateEl.textContent = "改动尚未保存";
    else stateEl.textContent = "保存后对全部成员生效；富文本（Univer）默认关闭";
  }
  var save = document.getElementById("btnDocFormatsSave");
  var reset = document.getElementById("btnDocFormatsReset");
  if(save){ save.disabled = !can || widgetBusy; save.hidden = !can; }
  if(reset){ reset.disabled = !can || widgetBusy; reset.hidden = !can; }
}
function collect(){
  var box = document.getElementById("setDocFormatsList");
  var out = [];
  if(!box) return out;
  Array.prototype.forEach.call(box.querySelectorAll("[data-docformat]"), function(row){
    var sw = row.querySelector('[data-docformat-field="enabled"]');
    var name = row.querySelector('[data-docformat-field="label"]');
    out.push({
      key: row.getAttribute("data-docformat"),
      label: name ? String(name.value || "").trim() : "",
      enabled: !!(sw && sw.checked)
    });
  });
  return out;
}
function save(opts){
  var silent = !!(opts && opts.silent);
  if(!rt.currentWs || !canManage()) return Promise.resolve(false);
  if(widgetBusy) return Promise.resolve(false);
  var formats = collect();
  if(!formats.length) return Promise.resolve(false);
  if(!formats.some(function(f){ return f.enabled; })){
    var msg = "至少要保留一种新建文档格式，否则没人能新建文档";
    var stateEl = document.getElementById("docFormatsState");
    if(stateEl) stateEl.textContent = "至少要保留一种新建文档格式";
    if(!silent) toastMsg(msg, true);
    return Promise.reject(new Error(msg));
  }
  widgetBusy = true;
  syncControls();
  return API.put("/api/workspace-doc-formats", { formats: formats }).then(function(dto){
    widgetBusy = false;
    widgetDirty = false;
    applyDto(dto);
    render();
    if(!silent) toastMsg("新建文档格式已保存");
    return true;
  }, function(ex){
    widgetBusy = false;
    syncControls();
    if(!silent) toastMsg(ex.message || "保存失败", true);
    throw ex;
  });
}
function reset(){
  if(!rt.currentWs || widgetBusy || !canManage()) return;
  widgetBusy = true;
  syncControls();
  API.post("/api/workspace-doc-formats/reset").then(function(dto){
    widgetBusy = false;
    applyDto(dto);
    render();
    toastMsg("已恢复默认格式");
  }).catch(function(ex){
    widgetBusy = false;
    syncControls();
    toastMsg(ex.message || "恢复失败", true);
  });
}
/** 设置页右上角「保存更改」用：有未保存编辑时才保存 */
export function docFormatsDirty(){ return widgetDirty; }
/** 返回 Promise：成功 resolve(true)，校验或接口失败 reject(Error) */
export function saveDocFormats(opts){ return save(opts); }
/** 放弃面板里的未保存编辑，回到已生效配置 */
export function discardDocFormatsEdits(){
  if(widgetBusy) return;
  render();
}
/* 与 core/ui 解耦：设置页本来就有 toast，这里按需动态取，避免顶层循环依赖 */
function toastMsg(text, bad){
  import("./ui.js").then(function(m){
    if(m && typeof m.toast === "function") m.toast(text, bad ? "bad" : "fs");
  }).catch(function(){ /* 无 UI 环境只保留状态文本 */ });
}
function syncRowStates(){
  var box = document.getElementById("setDocFormatsList");
  if(!box) return;
  Array.prototype.forEach.call(box.querySelectorAll("[data-docformat]"), function(row){
    var key = row.getAttribute("data-docformat");
    var sw = row.querySelector('[data-docformat-field="enabled"]');
    var state = row.querySelector(".doc-tab-state");
    if(state) state.textContent = stateText(key, !!(sw && sw.checked));
  });
}
export function mountSpaceDocFormatSettings(){
  var box = document.getElementById("setDocFormatsList");
  if(!box) return;
  if(!box.__wired){
    box.__wired = true;
    box.addEventListener("change", function(e){
      var el = e.target;
      if(!el || el.getAttribute("data-docformat-field") !== "enabled") return;
      syncRowStates();
      widgetDirty = true;
      syncControls();
    });
    box.addEventListener("input", function(e){
      var el = e.target;
      if(!el || el.getAttribute("data-docformat-field") !== "label") return;
      widgetDirty = true;
      syncControls();
    });
    window.addEventListener(EVENT, function(){
      if(widgetDirty) return;
      if(document.activeElement && box.contains(document.activeElement)) return;
      render();
    });
    var saveBtn = document.getElementById("btnDocFormatsSave");
    if(saveBtn) saveBtn.addEventListener("click", function(){ save().catch(function(){ /* 失败已 toast，保留草稿 */ }); });
    var resetBtn = document.getElementById("btnDocFormatsReset");
    if(resetBtn) resetBtn.addEventListener("click", reset);
  }
  render();
  loadDocFormats().then(function(){
    render();
  }).catch(function(ex){
    var stateEl = document.getElementById("docFormatsState");
    if(stateEl) stateEl.textContent = "加载失败：" + (ex.message || "网络异常");
  });
}
