/* core/env-dict · 环境字典：执行环境 / 发现环境 / 工作项环境共用的候选来源。
   候选 = 本机最近使用（localStorage）+ 空间共享候选（服务端）+ 内置常用预设；
   输入框仍允许自由输入；输入候选里没有的新值时，浮层底部可「＋ 新增」到空间候选。 */

import { attachCombo } from "./combo.js";
import { API } from "./api.js";
import { rt } from "./state.js";
import { toast } from "./ui.js";

var LIST_ID = "envDictList";
var STORE_KEY = "hg-env-recents";
var MAX_RECENTS = 12;
var MAX_VALUE = 120;

/* 常用预设：浏览器 / 版本 / 设备口径，覆盖桌面与移动主流组合。
   这些是内置建议，不写入服务端字典，也不可在设置页删除。 */
var PRESETS = [
  "Chrome 最新版 / Windows 11",
  "Chrome 最新版 / macOS",
  "Edge 最新版 / Windows 11",
  "Safari 最新版 / macOS",
  "Firefox 最新版 / Windows 11",
  "Chrome / Android 14",
  "Safari / iOS 17",
  "微信内置浏览器 / iOS",
  "微信内置浏览器 / Android",
  "测试环境 staging",
  "预发布环境 pre",
  "生产环境 prod"
];

/* 当前空间的服务端候选；切换空间后按新空间重新加载 */
var serverOptions = [];
var serverWsId = "";
var loading = null;

function currentWsId(){
  return (rt.currentWs && rt.currentWs.id) || "";
}

function readRecents(){
  try{
    var raw = localStorage.getItem(STORE_KEY);
    var arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter(function(x){ return typeof x === "string" && x.trim(); }) : [];
  }catch(e){ return []; }
}
function writeRecents(list){
  try{ localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(0, MAX_RECENTS))); }catch(e){ /* 隐私模式等场景忽略 */ }
}

function ensureDatalist(){
  var dl = document.getElementById(LIST_ID);
  if(!dl){
    dl = document.createElement("datalist");
    dl.id = LIST_ID;
    document.body.appendChild(dl);
  }
  return dl;
}

/* 最近使用在前，空间候选其次，内置预设补最后，去重 */
function populate(){
  var dl = ensureDatalist();
  var seen = Object.create(null);
  var vals = [];
  var shared = serverWsId && serverWsId === currentWsId() ? serverOptions : [];
  readRecents().concat(shared, PRESETS).forEach(function(v){
    v = String(v || "").trim();
    if(!v || seen[v]) return;
    seen[v] = 1;
    vals.push(v);
  });
  dl.innerHTML = vals.map(function(v){
    return '<option value="' + v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;") + '"></option>';
  }).join("");
}

/** 拉取当前空间共享候选；同一空间已加载过就直接复用，force 时重取。 */
function loadOptions(force){
  var wsId = currentWsId();
  if(!wsId){
    serverOptions = []; serverWsId = ""; populate();
    return Promise.resolve([]);
  }
  if(!force && serverWsId === wsId) return Promise.resolve(serverOptions);
  if(loading && loading.wsId === wsId) return loading.promise;
  var promise = API.get("/api/workspaces/" + encodeURIComponent(wsId) + "/env-options").then(function(list){
    serverOptions = Array.isArray(list) ? list.filter(function(x){ return typeof x === "string" && x.trim(); }) : [];
    serverWsId = wsId;
    populate();
    return serverOptions;
  }).catch(function(){
    /* 接口失败不阻塞自由输入：退回最近使用 + 内置预设 */
    serverOptions = []; serverWsId = wsId; populate();
    return [];
  }).then(function(list){
    if(loading && loading.promise === promise) loading = null;
    return list;
  });
  loading = { wsId:wsId, promise:promise };
  return promise;
}

/** 记录一次实际使用的环境值到本机最近使用，刷新候选 */
function recordEnv(value){
  var v = String(value || "").trim();
  if(!v) return;
  var list = readRecents().filter(function(x){ return x !== v; });
  list.unshift(v);
  writeRecents(list);
  populate();
}

/** 把输入值加入空间共享候选；成功后刷新候选，失败给出提示。 */
function addOption(value){
  var wsId = currentWsId();
  var name = String(value || "").replace(/\s+/g, " ").trim().slice(0, MAX_VALUE);
  if(!wsId || !name) return Promise.resolve([]);
  recordEnv(name);
  return API.post("/api/workspaces/" + encodeURIComponent(wsId) + "/env-options", { name:name }).then(function(list){
    if(currentWsId() === wsId){
      serverOptions = Array.isArray(list) ? list : serverOptions;
      serverWsId = wsId;
      populate();
    }
    toast("已加入空间候选「" + name + "」", "fs");
    window.dispatchEvent(new CustomEvent("ds:env-options-changed", { detail:{ workspaceId:wsId, name:name } }));
    return serverOptions;
  }).catch(function(ex){
    toast(ex && ex.message ? ex.message : "加入空间候选失败", "warn");
    throw ex;
  });
}

/** 给环境输入框挂上共享候选（自由输入仍允许）；返回 combo 句柄 */
function attachEnvDict(input){
  if(!input) return null;
  populate();
  loadOptions(false);
  input.setAttribute("list", LIST_ID);
  return attachCombo(input, { chevron:true, onCreate:addOption });
}

/* 设置页删除候选后通知各输入框刷新；force 表示服务端字典已变，需要重取。 */
window.addEventListener("ds:env-options-changed", function(e){
  var detail = (e && e.detail) || {};
  if(detail.workspaceId && detail.workspaceId !== currentWsId()) return;
  if(detail.force) loadOptions(true);
  else populate();
});

export { PRESETS, recordEnv, attachEnvDict, populate as refreshEnvDict };
