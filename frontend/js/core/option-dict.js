/* core/option-dict · 空间级字段候选：文档类型 / 用例类型 / 适用阶段 / 缺陷严重度 / 需求类型。
   固定预设在前（不落库、不可删），空间自定义在后；新增值只做候选建议，不参与鉴权。
   已落库的自定义值不会被清理候选影响（展示时按原值回落）。 */

import { API } from "./api.js";
import { rt } from "./state.js";
import { UI, toast, esc } from "./ui.js";

var MAX_VALUE = 12;

var KIND_META = {
  doc_type: {
    label: "文档类型",
    presets: [["requirement", "需求文档"], ["technical", "技术方案"], ["acceptance", "测试验收"], ["other", "其他"]],
    example: "产品规划"
  },
  case_type: {
    label: "用例类型",
    presets: [["functional", "功能"], ["api", "接口"], ["perf", "性能"], ["security", "安全"], ["compat", "兼容"], ["usability", "易用"]],
    example: "自动化"
  },
  case_stage: {
    label: "适用阶段",
    presets: [["smoke", "冒烟"], ["regress", "回归"], ["accept", "验收"], ["system", "系统"]],
    example: "上线前"
  },
  severity: {
    label: "缺陷严重度",
    presets: [["blocker", "阻断"], ["critical", "严重"], ["major", "一般"], ["minor", "轻微"]],
    example: "提示"
  },
  demand_kind: {
    label: "需求类型",
    presets: [["新功能", "新功能"], ["体验优化", "体验优化"], ["缺陷", "缺陷"], ["其他", "其他"]],
    example: "合规改造"
  }
};

/* 当前空间的服务端候选；切换空间后按新空间重新加载 */
var server = {};
var serverWsId = "";
var loading = null;
var bound = [];

function currentWsId(){
  return (rt.currentWs && rt.currentWs.id) || "";
}

function sanitize(map){
  var out = {};
  Object.keys(KIND_META).forEach(function(kind){
    var list = map && Array.isArray(map[kind]) ? map[kind] : [];
    out[kind] = list.filter(function(x){ return typeof x === "string" && x.trim(); });
  });
  return out;
}

function notify(){
  refreshBound();
  window.dispatchEvent(new CustomEvent("ds:options-changed", { detail:{ workspaceId: currentWsId() } }));
}

function ensureLoaded(force){
  var wsId = currentWsId();
  if(!wsId){
    server = {}; serverWsId = "";
    return Promise.resolve(server);
  }
  if(!force && serverWsId === wsId) return Promise.resolve(server);
  if(loading && loading.wsId === wsId) return loading.promise;
  var promise = API.get("/api/workspaces/" + encodeURIComponent(wsId) + "/options").then(function(map){
    server = sanitize(map);
    serverWsId = wsId;
    notify();
    return server;
  }).catch(function(){
    /* 接口失败不阻塞使用：退回内置预设 */
    server = {}; serverWsId = wsId; notify();
    return server;
  }).then(function(map){
    if(loading && loading.promise === promise) loading = null;
    return map;
  });
  loading = { wsId:wsId, promise:promise };
  return promise;
}

function custom(kind){
  return serverWsId === currentWsId() && Array.isArray(server[kind]) ? server[kind] : [];
}

/** 合并预设与空间自定义；同名或同值只保留一条。 */
function options(kind){
  var meta = KIND_META[kind];
  if(!meta) return [];
  if(currentWsId() && serverWsId !== currentWsId() && !(loading && loading.wsId === currentWsId())){
    ensureLoaded(false);
  }
  var out = [], seenValue = Object.create(null), seenLabel = Object.create(null);
  meta.presets.forEach(function(p){
    seenValue[p[0]] = 1; seenLabel[p[1]] = 1;
    out.push({ value:p[0], label:p[1] });
  });
  custom(kind).forEach(function(name){
    if(seenValue[name] || seenLabel[name]) return;
    seenValue[name] = 1; seenLabel[name] = 1;
    out.push({ value:name, label:name });
  });
  return out;
}

function pairs(kind){
  return options(kind).map(function(o){ return [o.value, o.label]; });
}

/** 提示输入并加入空间候选；返回选中的值（取消返回空串）。 */
function promptAdd(kind){
  var meta = KIND_META[kind];
  if(!meta) return Promise.resolve("");
  return UI.showPrompt({
    title: "新增" + meta.label,
    desc: "新增后立即选中；只影响本空间的候选，不改变已有数据。",
    label: meta.label + "名称",
    placeholder: "例如：" + meta.example,
    maxLength: MAX_VALUE, required: true, okText: "新增"
  }).then(function(name){
    name = String(name || "").replace(/\s+/g, " ").trim().slice(0, MAX_VALUE);
    if(!name) return "";
    return add(kind, name);
  });
}

function add(kind, name){
  var wsId = currentWsId();
  if(!wsId) return Promise.resolve("");
  var exists = options(kind).some(function(o){ return o.value === name || o.label === name; });
  if(exists){
    toast("「" + name + "」已在候选中", "warn");
    return Promise.resolve(name);
  }
  return API.post("/api/workspaces/" + encodeURIComponent(wsId) + "/options", { kind:kind, name:name }).then(function(map){
    if(currentWsId() === wsId){
      server = sanitize(map);
      serverWsId = wsId;
      notify();
    }
    toast("已新增" + KIND_META[kind].label + "候选「" + name + "」", "fs");
    return name;
  }).catch(function(ex){
    toast(ex && ex.message ? ex.message : "新增候选失败", "warn");
    throw ex;
  });
}

function renderSelect(el, kind, cfg){
  cfg = cfg || {};
  var state = el.__optState || (el.__optState = { kind:kind, cfg:cfg, value:el.value || "" });
  state.kind = kind; state.cfg = cfg;
  /* 以当前 DOM 值为准；「＋ 新增…」被选中时回落到上一次的有效值 */
  var cur = el.value && el.value !== "__add__" ? el.value : (state.value || "");
  state.value = cur;
  var list = options(kind);
  var html = "";
  if(cfg.emptyLabel !== undefined){
    html += '<option value="">' + esc(cfg.emptyLabel) + '</option>';
  }
  list.forEach(function(o){
    html += '<option value="' + esc(o.value) + '">' + esc(o.label) + '</option>';
  });
  var known = list.some(function(o){ return o.value === cur; });
  if(cur && !known){
    html += '<option value="' + esc(cur) + '">' + esc(cur) + '</option>';
  }
  html += '<option value="__add__">＋ 新增…</option>';
  el.innerHTML = html;
  el.value = cur;
  if(el.value !== cur){
    el.value = "";
    state.value = "";
  }
}

/** 给原生 select 挂上空间候选与「＋ 新增…」；可重复调用更新配置。 */
function decorateSelect(el, kind, cfg){
  if(!el || !KIND_META[kind]) return;
  if(!el.__optState){
    el.__optState = { kind:kind, cfg:cfg || {}, value:el.value || "" };
    el.addEventListener("change", function(){
      var st = el.__optState;
      if(el.value !== "__add__"){
        st.value = el.value;
        return;
      }
      var prev = st.value || "";
      el.value = prev;
      promptAdd(st.kind).then(function(name){
        if(!name) return;
        renderSelect(el, st.kind, st.cfg);
        el.value = name;
        st.value = name;
        el.dispatchEvent(new Event("change", { bubbles:true }));
      }).catch(function(){ /* 失败提示已在 add 内给出 */ });
    });
    bound.push({ el:el, kind:kind });
  }
  if(cfg && cfg.value !== undefined){
    el.__optState.value = cfg.value;
    el.value = cfg.value;
  }
  if(cfg) el.__optState.cfg = cfg;
  renderSelect(el, kind, cfg);
}

function refreshBound(){
  bound = bound.filter(function(item){ return document.body.contains(item.el); });
  bound.forEach(function(item){
    renderSelect(item.el, item.kind, item.el.__optState.cfg);
  });
}

function init(){
  if(currentWsId()){
    ensureLoaded(false);
    return;
  }
  /* 登录/空间恢复可能晚于入口初始化：稍后补拉一次，各控件也会在渲染时惰性触发 */
  setTimeout(function(){ if(currentWsId()) ensureLoaded(false); }, 1200);
}

window.addEventListener("ds:options-changed", function(e){
  var detail = (e && e.detail) || {};
  if(detail.workspaceId && detail.workspaceId !== currentWsId()) return;
  /* 设置页删除候选后重取一次，保证各已打开的下拉同步 */
  if(detail.force) ensureLoaded(true);
});

export { KIND_META, init, options, pairs, promptAdd, decorateSelect, refreshBound, add as addOption };
