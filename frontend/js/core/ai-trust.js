/* core/ai-trust.js · Stage 0 信任层前端
 * 上下文依据 chips / 草稿架 / 结果卡统一工具与下一步 / 写入撤销 / 操作台账与指标 / 会话服务端备份
 * 依赖 assistant.js 通过 initAiTrust 注入打开面板、跳转与当前上下文回调，避免循环引用。
 */

import { API } from "./api.js";
import { icon } from "./icons.js";
import { UI, copyToClipboard, esc, toast } from "./ui.js";
import { rt } from "./state.js";

var bridge = {
  openPanel: function(){},
  openAssistantWith: function(){},
  closePanel: function(){},
  goHref: function(href){
    if(href) window.location.hash = String(href).replace(/^#/, "");
  },
  currentContext: function(){ return {}; },
  refreshAfterUndo: function(){}
};

var SOURCE_LABEL = {
  assistant: "助手回答", field: "字段生成", form: "表单补全", doc: "文档起草",
  demand: "需求起草", task: "工作项起草", version: "版本起草", case: "用例起草",
  brief: "今日简报", triage: "失败分诊",
  testrequest: "提测起草", shelf: "草稿架", manual: "人工保存"
};
var ACTION_LABEL = {
  update_task: "更新工作项", update_demand: "更新需求", update_doc: "更新文档",
  update_case: "更新用例", update_version: "更新版本"
};
var ACTION_OPTIONS = [
  ["update_task", "更新工作项"], ["update_demand", "更新需求"], ["update_doc", "更新文档"],
  ["update_case", "更新用例"], ["update_version", "更新版本"]
];
var LEDGER_STATUS_LABEL = { applied: "已生效", undone: "已撤销", failed: "失败" };

function nowMs(){ return Date.now(); }
function str(v){ return v == null ? "" : String(v); }
function trim(v){ return str(v).replace(/\s+/g, " ").trim(); }
function pct(v){
  var n = Number(v || 0);
  if(!isFinite(n)) n = 0;
  return Math.round(n * 100) + "%";
}
function shortText(text, max){
  var t = trim(text);
  if(t.length <= max) return t;
  return t.slice(0, max) + "…";
}
function safeJSON(raw, fallback){
  try{ return JSON.parse(raw); }catch(e){ return fallback; }
}

/* ==================== 当前对象与上下文依据 ==================== */

function resolveObject(ctx){
  ctx = ctx || {};
  if(ctx.taskId) return { objectType: "task", objectId: String(ctx.taskId), projectId: str(ctx.projectId) };
  if(ctx.demandId) return { objectType: "demand", objectId: String(ctx.demandId), projectId: str(ctx.projectId) };
  if(ctx.docId) return { objectType: "doc", objectId: String(ctx.docId), projectId: str(ctx.projectId) };
  if(ctx.testPlanId) return { objectType: "testplan", objectId: String(ctx.testPlanId), projectId: str(ctx.projectId) };
  if(ctx.versionId) return { objectType: "version", objectId: String(ctx.versionId), projectId: str(ctx.projectId) };
  return null;
}

function excludedStoreKey(){
  var u = (rt.currentUser && rt.currentUser.id) || "anon";
  var w = (rt.currentWs && rt.currentWs.id) || window.CURRENT_WORKSPACE || "none";
  return "hg.ai.ctxExcluded.v1:" + u + ":" + w;
}
function readExcluded(){
  var obj = safeJSON((function(){ try{ return localStorage.getItem(excludedStoreKey()); }catch(e){ return null; } })(), {});
  return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {};
}
function writeExcluded(map){
  try{ localStorage.setItem(excludedStoreKey(), JSON.stringify(map)); }catch(e){ /* 受限环境忽略 */ }
}
function chipExcludedKey(objectKey, chipKey){ return objectKey + "|" + chipKey; }

var ctxState = { key: "", object: null, data: null, seq: 0, previewOpen: false };

function ctxBarEl(){
  var bar = document.getElementById("aiCtxBar");
  if(bar) return bar;
  var panel = document.getElementById("aiPanel");
  if(!panel) return null;
  var body = panel.querySelector("#aiBody");
  bar = document.createElement("div");
  bar.className = "ai-ctx-bar";
  bar.id = "aiCtxBar";
  bar.hidden = true;
  if(body && body.parentNode === panel) panel.insertBefore(bar, body);
  else panel.appendChild(bar);
  return bar;
}

function includedChips(){
  var data = ctxState.data;
  if(!data || !Array.isArray(data.chips)) return [];
  var ex = readExcluded();
  var key = ctxState.key || (data.objectType + ":" + (data.object && data.object.id || ""));
  return data.chips.filter(function(ch){
    return ch && ch.included !== false && !ex[chipExcludedKey(key, ch.key)];
  });
}

function renderCtxBar(){
  var bar = ctxBarEl();
  if(!bar) return;
  var data = ctxState.data;
  if(!data || !Array.isArray(data.chips) || !data.chips.length){
    bar.hidden = true;
    bar.innerHTML = "";
    return;
  }
  var obj = data.object || {};
  var ex = readExcluded();
  var key = ctxState.key;
  var onCount = includedChips().length;
  var offCount = data.chips.length - onCount;
  var chipsHTML = data.chips.map(function(ch){
    var off = !!ex[chipExcludedKey(key, ch.key)] || ch.included === false;
    return '<button type="button" class="ai-ctx-chip' + (off ? " is-off" : "") + '" data-ctx-toggle="' + esc(ch.key) + '"'
      + ' aria-pressed="' + (off ? "false" : "true") + '" title="' + (off ? "点击带入这条依据" : "点击关掉，不随问题发送") + '">'
      + '<span class="ck">' + esc(ch.label || ch.key) + '</span>'
      + '<span class="cv">' + esc(shortText(ch.value, 26)) + '</span>'
      + '<span class="cx" aria-hidden="true">' + (off ? "＋" : "×") + '</span>'
      + '</button>';
  }).join("");
  var included = includedChips();
  var previewHTML = "";
  if(ctxState.previewOpen){
    var lines = packetLines(included).map(function(line){ return "· " + line; }).join("\n");
    if(!lines) lines = "（没有带入任何对象依据）";
    previewHTML = '<div class="ai-ctx-preview"><b>将随问题发送给模型的内容</b>'
      + esc(lines)
      + '<div class="muted" style="margin-top:5px">' + esc(data.sendingNote || "以上依据会随问题发送给模型；关掉的依据不会发送，且正文只发送摘要。") + '</div></div>';
  }
  bar.hidden = false;
  bar.innerHTML =
    '<div class="ai-ctx-head">'
      + '<span class="ai-ctx-ic">' + icon("note", 13) + '</span>'
      + '<span class="ai-ctx-title">当前依据</span>'
      + '<span class="ai-ctx-count' + (onCount ? "" : " is-zero") + '">' + (onCount ? "带入 " + onCount + " 项" : "未带入依据") + '</span>'
      + '<span class="ai-ctx-sp"></span>'
      + (offCount ? '<button type="button" class="ai-ctx-link" data-ctx-reset>全部恢复</button>' : '')
      + '<button type="button" class="ai-ctx-link" data-ctx-preview aria-expanded="' + (ctxState.previewOpen ? "true" : "false") + '">' + (ctxState.previewOpen ? "收起发送内容" : "发送内容") + '</button>'
    + '</div>'
    + '<div class="ai-ctx-chips">' + chipsHTML + '</div>'
    + previewHTML;
}

function syncContext(context, opts){
  var obj = resolveObject(context);
  if(!obj){
    ctxState.seq++;
    ctxState.object = null;
    ctxState.data = null;
    ctxState.key = "";
    ctxState.previewOpen = false;
    renderCtxBar();
    return Promise.resolve(null);
  }
  var key = obj.objectType + ":" + obj.objectId;
  if(ctxState.key !== key) ctxState.previewOpen = false;
  if((!opts || !opts.force) && ctxState.key === key && ctxState.data){
    renderCtxBar();
    return Promise.resolve(ctxState.data);
  }
  var seq = ++ctxState.seq;
  ctxState.key = key;
  ctxState.object = obj;
  if(!ctxState.data || ctxState.data.__key !== key) ctxState.data = null;
  renderCtxBar();
  return API.get("/api/ai/context", { objectType: obj.objectType, objectId: obj.objectId }).then(function(data){
    if(seq !== ctxState.seq) return null;
    if(!data || !data.object || !Array.isArray(data.chips)){
      ctxState.data = null;
      renderCtxBar();
      return null;
    }
    try{ Object.defineProperty(data, "__key", { value: key, enumerable: false }); }
    catch(e){ data.__key = key; }
    ctxState.data = data;
    renderCtxBar();
    return data;
  }).catch(function(){
    if(seq !== ctxState.seq) return null;
    var cur = ctxState.data;
    if(!cur || cur.__key !== key) ctxState.data = null;
    renderCtxBar();
    return null;
  });
}

function packetLines(chips){
  return (chips || []).map(function(ch){
    return (ch.label || ch.key) + "：" + ch.value;
  }).slice(0, 12);
}

function packetFor(context){
  var obj = resolveObject(context);
  if(!obj || !ctxState.data) return [];
  var key = obj.objectType + ":" + obj.objectId;
  if(ctxState.data.__key !== key) return [];
  return packetLines(includedChips());
}

function toggleCtxChip(chipKey){
  if(!ctxState.data) return;
  var ex = readExcluded();
  var k = chipExcludedKey(ctxState.key, chipKey);
  if(ex[k]) delete ex[k]; else ex[k] = 1;
  writeExcluded(ex);
  renderCtxBar();
  try{ window.dispatchEvent(new CustomEvent("ds:ai-context-change")); }catch(e){ /* noop */ }
}

function resetCtxChips(){
  if(!ctxState.data) return;
  var ex = readExcluded();
  Object.keys(ex).forEach(function(k){
    if(k.indexOf(ctxState.key + "|") === 0) delete ex[k];
  });
  writeExcluded(ex);
  renderCtxBar();
  try{ window.dispatchEvent(new CustomEvent("ds:ai-context-change")); }catch(e){ /* noop */ }
}

/* ==================== 草稿架 ==================== */

function shelfObjectFromPayload(payload){
  payload = payload || {};
  if(payload.objectType && payload.objectId != null){
    return { objectType: str(payload.objectType) || "general", objectId: str(payload.objectId), projectId: str(payload.projectId) };
  }
  var obj = resolveObject(bridge.currentContext());
  if(obj) return obj;
  return { objectType: str(payload.objectType) || "general", objectId: str(payload.objectId), projectId: str(payload.projectId) };
}

function saveShelfDraft(payload){
  payload = payload || {};
  var content = str(payload.content);
  if(!content.trim()) return Promise.reject(new Error("草稿内容不能为空"));
  var obj = shelfObjectFromPayload(payload);
  var body = {
    objectType: payload.objectType || obj.objectType || "general",
    objectId: str(payload.objectId != null ? payload.objectId : obj.objectId),
    field: payload.field || "draft",
    title: payload.title || "",
    content: content,
    projectId: payload.projectId || obj.projectId || "",
    source: payload.source || "assistant",
    model: payload.model || "",
    durationMs: payload.durationMs || 0,
    promptTokens: payload.promptTokens || 0,
    completionTokens: payload.completionTokens || 0,
    meta: payload.meta || {}
  };
  return API.post("/api/ai/shelf", body).then(function(detail){
    try{ window.dispatchEvent(new CustomEvent("ds:ai-shelf-saved", { detail: detail })); }catch(e){ /* noop */ }
    return detail;
  });
}

var shelf = {
  layer: null, status: "active", scope: null, scopeTitle: "", paneTab: "content",
  offset: 0, limit: 20, total: 0, items: [], selectedId: "", detail: null,
  listSeq: 0, detailSeq: 0, busy: false
};

function openShelf(opts){
  opts = opts || {};
  shelf.scope = (opts.objectType && opts.objectId != null)
    ? { objectType: opts.objectType, objectId: str(opts.objectId) } : null;
  shelf.scopeTitle = opts.title || "";
  shelf.status = opts.status === "deleted" ? "deleted" : "active";
  shelf.paneTab = "content";
  shelf.offset = 0;
  shelf.items = [];
  shelf.total = 0;
  shelf.selectedId = "";
  shelf.detail = null;
  if(shelf.layer){
    shelf.layer.querySelector(".sheet.ai-shelf").innerHTML = shelfShellInner();
    loadShelfList(true);
    return;
  }
  var layer = document.createElement("div");
  layer.className = "modal-layer ai-shelf-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-label", "AI 草稿架");
  layer.innerHTML = '<div class="sheet ai-shelf">' + shelfShellInner() + '</div>';
  document.body.appendChild(layer);
  shelf.layer = layer;
  layer.__uiOnClose = function(){
    if(shelf.layer === layer) shelf.layer = null;
    if(layer.parentNode) layer.parentNode.removeChild(layer);
  };
  layer.addEventListener("click", onShelfClick);
  UI.openModal(layer, "[data-shelf-close]");
  loadShelfList(true);
}

function closeShelf(){
  var layer = shelf.layer;
  if(!layer) return;
  UI.closeModal(layer);
  /* __uiOnClose 兜底清理，防止外部直接移除节点时残留引用 */
  if(layer.parentNode) layer.parentNode.removeChild(layer);
  if(shelf.layer === layer) shelf.layer = null;
}

function shelfShellInner(){
  var scopeLabel = shelf.scope
    ? (shelf.scopeTitle || (shelf.scope.objectType + " · " + (shelf.scope.objectId || "全部")))
    : "";
  return '<div class="shelf-head">'
      + '<div class="shelf-head-tx">'
        + '<div class="shelf-title">AI 草稿架<span class="pill">服务端保存</span></div>'
        + '<div class="shelf-sub">字段补全、文档起草、简报与回答都能存到这里；关掉面板后仍可恢复、对比版本或删除。</div>'
      + '</div>'
      + '<div class="shelf-tabs">'
        + '<button type="button" data-shelf-status="active"' + (shelf.status === "active" ? ' class="on"' : '') + '>可用草稿</button>'
        + '<button type="button" data-shelf-status="deleted"' + (shelf.status === "deleted" ? ' class="on"' : '') + '>已删除</button>'
      + '</div>'
      + '<button type="button" class="shelf-x" data-shelf-close aria-label="关闭草稿架">' + icon("close", 16) + '</button>'
    + '</div>'
    + (shelf.scope ? '<div class="shelf-scope"><span>只看当前对象：' + esc(scopeLabel) + '</span><button type="button" data-shelf-scope-clear>看全部对象</button></div>' : '')
    + '<div class="shelf-body">'
      + '<div class="draft-list" id="shelfList"></div>'
      + '<div class="draft-pane" id="shelfPane"></div>'
    + '</div>'
    + '<div class="shelf-foot"><span>仅本人可见 · 删除后可在「已删除」里恢复</span><button type="button" data-shelf-close>关闭</button></div>';
}

function sourceLabel(s){ return SOURCE_LABEL[s] || s || "AI"; }

function loadShelfList(reset){
  if(!shelf.layer) return;
  if(reset){
    shelf.offset = 0;
    shelf.items = [];
    shelf.selectedId = "";
    shelf.detail = null;
  }
  var seq = ++shelf.listSeq;
  var listEl = shelf.layer.querySelector("#shelfList");
  if(!listEl) return;
  if(reset){
    listEl.innerHTML = '<div class="shelf-loading">正在读取草稿…</div>';
    renderShelfPane(true);
  } else {
    var more = listEl.querySelector("[data-shelf-more]");
    if(more){ more.disabled = true; more.textContent = "加载中…"; }
  }
  var params = { status: shelf.status, offset: shelf.offset, limit: shelf.limit };
  if(shelf.scope){
    params.objectType = shelf.scope.objectType;
    if(shelf.scope.objectId) params.objectId = shelf.scope.objectId;
  }
  API.get("/api/ai/shelf", params).then(function(data){
    if(seq !== shelf.listSeq || !shelf.layer) return;
    var items = (data && data.items) || [];
    shelf.total = data && typeof data.total === "number" ? data.total : (shelf.items.length + items.length);
    shelf.items = reset ? items : shelf.items.concat(items);
    shelf.offset = shelf.items.length;
    renderShelfList();
    if(reset){
      if(shelf.items.length){
        var keep = shelf.items.some(function(it){ return it.id === shelf.selectedId; });
        if(!keep) shelf.selectedId = shelf.items[0].id;
        loadShelfDetail(shelf.selectedId);
      } else {
        shelf.detail = null;
        renderShelfPane();
      }
    }
  }).catch(function(err){
    if(seq !== shelf.listSeq || !shelf.layer) return;
    listEl.innerHTML = '<div class="draft-empty">草稿架加载失败：' + esc(err && err.message || "请稍后重试") + '</div>';
    renderShelfPane();
  });
}

function renderShelfList(){
  if(!shelf.layer) return;
  var listEl = shelf.layer.querySelector("#shelfList");
  if(!listEl) return;
  if(!shelf.items.length){
    listEl.innerHTML = '<div class="draft-empty">' + (shelf.status === "deleted"
      ? "没有已删除的草稿。"
      : "还没有草稿。字段旁点「AI 起草」，或在助手回答下点「存入草稿架」，生成物就会留在这里。") + '</div>';
    return;
  }
  var html = shelf.items.map(function(it){
    var on = it.id === shelf.selectedId;
    var verCls = "di-ver" + (it.adopted ? " is-adopted" : "");
    return '<button type="button" class="draft-item' + (on ? " on" : "") + '" data-shelf-id="' + esc(it.id) + '">'
      + '<span class="di-title">' + esc(it.title || shortText(it.excerpt || "未命名草稿", 40)) + '</span>'
      + '<span class="di-meta">'
        + '<span class="' + verCls + '">v' + esc(it.version || 1) + (it.adopted ? " · 已采纳" : "") + '</span>'
        + (it.status === "deleted" ? '<span class="di-ver is-deleted">已删除</span>' : '')
        + '<span>' + esc(sourceLabel(it.source)) + '</span>'
        + '<span>' + esc(it.updatedAt || it.createdAt || "") + '</span>'
      + '</span>'
    + '</button>';
  }).join("");
  if(shelf.items.length < shelf.total){
    html += '<button type="button" class="draft-more" data-shelf-more>加载更多（' + shelf.items.length + ' / ' + shelf.total + '</button>';
  }
  listEl.innerHTML = html;
}

function loadShelfDetail(id){
  if(!id || !shelf.layer) return;
  shelf.selectedId = id;
  shelf.detail = null;
  shelf.paneTab = "content";
  renderShelfList();
  renderShelfPane(true);
  var seq = ++shelf.detailSeq;
  API.get("/api/ai/shelf/" + encodeURIComponent(id)).then(function(d){
    if(seq !== shelf.detailSeq || !shelf.layer || shelf.selectedId !== id) return;
    shelf.detail = d;
    renderShelfPane();
    renderShelfList();
  }).catch(function(err){
    if(seq !== shelf.detailSeq || !shelf.layer) return;
    var pane = shelf.layer.querySelector("#shelfPane");
    if(pane) pane.innerHTML = '<div class="dp-empty">打开草稿失败：' + esc(err && err.message || "请稍后重试") + '</div>';
  });
}

function renderShelfPane(loading){
  if(!shelf.layer) return;
  var pane = shelf.layer.querySelector("#shelfPane");
  if(!pane) return;
  if(loading){
    pane.innerHTML = '<div class="dp-empty">正在打开草稿…</div>';
    return;
  }
  if(!shelf.selectedId){
    pane.innerHTML = '<div class="dp-empty">左侧还没有草稿，选一份查看正文、对比历史版本或插入当前编辑处。</div>';
    return;
  }
  var d = shelf.detail;
  if(!d){
    pane.innerHTML = '<div class="dp-empty">这份草稿暂时打不开，请刷新草稿架重试。</div>';
    return;
  }
  var versions = d.versions || [];
  var metaBits = [
    sourceLabel(d.source),
    d.model ? "模型 " + d.model : "",
    d.objectType ? ("对象 " + d.objectType + (d.objectId ? " · " + d.objectId : "")) : "",
    d.field ? "用途 " + d.field : "",
    "更新于 " + (d.updatedAt || d.createdAt || "")
  ].filter(Boolean);
  var bodyHTML;
  if(shelf.paneTab === "versions"){
    bodyHTML = '<div class="dp-versions">' + (versions.length ? versions.map(function(v){
      var on = v.id === d.id;
      var st = v.status === "deleted" ? "已删除" : (v.adopted ? "已采纳" : (v.source ? sourceLabel(v.source) : "可用"));
      return '<button type="button" class="dp-ver-row' + (on ? " on" : "") + '" data-shelf-ver="' + esc(v.id) + '">'
        + '<span class="vno">v' + esc(v.version || 1) + '</span>'
        + '<span class="vsnip">' + esc(v.excerpt || "") + '</span>'
        + '<span class="vst">' + esc(st) + (v.createdAt ? " · " + esc(v.createdAt) : "") + '</span>'
        + '</button>';
    }).join("") : '<div class="dp-empty">还没有历史版本。</div>') + '</div>';
  } else {
    bodyHTML = '<div class="dp-body">' + esc(d.content || "") + '</div>';
  }
  var isDeleted = d.status === "deleted";
  var foot = '<div class="dp-foot">';
  if(isDeleted){
    foot += '<button type="button" class="primary" data-shelf-restore>恢复草稿</button>';
    foot += '<button type="button" data-shelf-copy>复制正文</button>';
    foot += '<span class="sp"></span>';
  } else {
    foot += '<button type="button" class="primary" data-shelf-insert>插入到当前编辑处</button>';
    foot += '<button type="button" data-shelf-copy>复制</button>';
    foot += '<button type="button" class="' + (d.adopted ? "on" : "") + '" data-shelf-adopt>' + (d.adopted ? "已采纳" : "标记采纳") + '</button>';
    foot += '<button type="button" class="' + (d.feedback === "helpful" ? "on" : "") + '" data-shelf-fb="helpful" title="这份草稿有帮助">有用</button>';
    foot += '<button type="button" class="' + (d.feedback === "unhelpful" ? "on" : "") + '" data-shelf-fb="unhelpful" title="这份草稿还需要改">没用</button>';
    foot += '<span class="sp"></span>';
    if(versions.filter(function(v){ return v.status !== "deleted"; }).length > 1){
      foot += '<button type="button" class="danger" data-shelf-delete-all>删除整组</button>';
    }
    foot += '<button type="button" class="danger" data-shelf-delete>删除</button>';
  }
  foot += '</div>';
  pane.innerHTML =
    '<div class="dp-head">'
      + '<div class="dp-tx">'
        + '<div class="dp-title">' + esc(d.title || "未命名草稿") + '</div>'
        + '<div class="dp-meta">' + metaBits.map(function(x){ return '<span>' + esc(x) + '</span>'; }).join("")
          + '<span class="di-ver' + (d.adopted ? " is-adopted" : "") + '">v' + esc(d.version || 1) + '</span>'
          + (isDeleted ? '<span class="di-ver is-deleted">已删除</span>' : '')
        + '</div>'
      + '</div>'
      + '<div class="dp-tabs">'
        + '<button type="button" data-shelf-tab="content"' + (shelf.paneTab === "content" ? ' class="on"' : '') + '>正文</button>'
        + '<button type="button" data-shelf-tab="versions"' + (shelf.paneTab === "versions" ? ' class="on"' : '') + '>版本 ' + versions.length + '</button>'
      + '</div>'
    + '</div>'
    + bodyHTML
    + foot;
}

function onShelfClick(e){
  if(!shelf.layer) return;
  var t = e.target;
  if(t === shelf.layer){ UI.closeModal(shelf.layer); return; }
  if(t.closest("[data-shelf-close]")){ closeShelf(); return; }
  var statusBtn = t.closest("[data-shelf-status]");
  if(statusBtn){
    var st = statusBtn.getAttribute("data-shelf-status") === "deleted" ? "deleted" : "active";
    if(st !== shelf.status){
      shelf.status = st;
      shelf.layer.querySelector(".sheet.ai-shelf").innerHTML = shelfShellInner();
      loadShelfList(true);
    }
    return;
  }
  if(t.closest("[data-shelf-scope-clear]")){
    shelf.scope = null;
    shelf.scopeTitle = "";
    shelf.layer.querySelector(".sheet.ai-shelf").innerHTML = shelfShellInner();
    loadShelfList(true);
    return;
  }
  var itemBtn = t.closest("[data-shelf-id]");
  if(itemBtn){
    var id = itemBtn.getAttribute("data-shelf-id");
    if(id && id !== shelf.selectedId) loadShelfDetail(id);
    return;
  }
  if(t.closest("[data-shelf-more]")){ loadShelfList(false); return; }
  var tabBtn = t.closest("[data-shelf-tab]");
  if(tabBtn){
    shelf.paneTab = tabBtn.getAttribute("data-shelf-tab") === "versions" ? "versions" : "content";
    renderShelfPane();
    return;
  }
  var verBtn = t.closest("[data-shelf-ver]");
  if(verBtn){
    var vid = verBtn.getAttribute("data-shelf-ver");
    if(vid && shelf.detail && vid !== shelf.detail.id) loadShelfDetail(vid);
    return;
  }
  if(shelf.busy) return;
  var d = shelf.detail;
  if(!d) return;
  if(t.closest("[data-shelf-copy]")){
    copyToClipboard(d.content || "", "已复制草稿内容");
    return;
  }
  if(t.closest("[data-shelf-insert]")){
    insertShelfContent(d);
    return;
  }
  var fbBtn = t.closest("[data-shelf-fb]");
  if(fbBtn){
    var fb = fbBtn.getAttribute("data-shelf-fb");
    shelf.busy = true;
    API.post("/api/ai/shelf/" + encodeURIComponent(d.id) + "/feedback", {
      feedback: d.feedback === fb ? "" : fb
    }).then(function(res){
      shelf.busy = false;
      if(res){ shelf.detail = res; updateShelfItem(res); renderShelfPane(); renderShelfList(); }
      toast("已记录草稿反馈", "fs");
    }).catch(function(err){
      shelf.busy = false;
      toast(err && err.message || "反馈失败", "warn");
    });
    return;
  }
  if(t.closest("[data-shelf-adopt]")){
    shelf.busy = true;
    API.post("/api/ai/shelf/" + encodeURIComponent(d.id) + "/feedback", { adopted: !d.adopted }).then(function(res){
      shelf.busy = false;
      if(res){ shelf.detail = res; updateShelfItem(res); renderShelfPane(); renderShelfList(); }
      toast(d.adopted ? "已取消采纳标记" : "已标记为采纳", "fs");
    }).catch(function(err){
      shelf.busy = false;
      toast(err && err.message || "操作失败", "warn");
    });
    return;
  }
  if(t.closest("[data-shelf-restore]")){
    shelf.busy = true;
    API.post("/api/ai/shelf/" + encodeURIComponent(d.id) + "/restore", {}).then(function(){
      shelf.busy = false;
      toast("草稿已恢复", "fs");
      loadShelfList(true);
    }).catch(function(err){
      shelf.busy = false;
      toast(err && err.message || "恢复失败", "warn");
    });
    return;
  }
  var delBtn = t.closest("[data-shelf-delete]");
  var delAllBtn = t.closest("[data-shelf-delete-all]");
  if(delBtn || delAllBtn){
    var all = !!delAllBtn;
    shelf.busy = true;
    UI.showConfirm({
      title: all ? "删除整组草稿？" : "删除这份草稿？",
      msg: all ? "同组的所有版本都会移到「已删除」，之后仍可恢复；不会影响已经写入对象的内容。"
        : "这份草稿会移到「已删除」，之后仍可恢复；不会影响已经写入对象的内容。",
      okText: "删除", cancelText: "取消", danger: true
    }).then(function(ok){
      if(!ok){ shelf.busy = false; return; }
      API.del("/api/ai/shelf/" + encodeURIComponent(d.id), all ? { all: "true" } : null).then(function(){
        shelf.busy = false;
        toast(all ? "整组草稿已删除" : "草稿已删除", "fs");
        loadShelfList(true);
      }).catch(function(err){
        shelf.busy = false;
        toast(err && err.message || "删除失败", "warn");
      });
    });
  }
}

function updateShelfItem(res){
  if(!res || !res.id) return;
  shelf.items.forEach(function(it){
    if(it.id === res.id){
      if(res.title) it.title = res.title;
      if(res.version) it.version = res.version;
      it.status = res.status || it.status;
      it.adopted = !!res.adopted;
      it.feedback = res.feedback || "";
      it.updatedAt = res.updatedAt || it.updatedAt;
    }
  });
}

function insertShelfContent(item){
  if(!item || !item.content) return;
  var detail = {
    item: item,
    content: item.content,
    field: item.field || "",
    objectType: item.objectType || "",
    objectId: item.objectId || "",
    handled: false
  };
  try{ window.dispatchEvent(new CustomEvent("ds:ai-shelf-insert", { detail: detail })); }catch(e){ /* noop */ }
  if(detail.handled){
    toast("已插入到当前编辑处", "fs");
  } else {
    copyToClipboard(item.content, "已复制草稿内容，可粘贴到对应位置");
  }
}

/* ==================== 结果卡：草稿架 / 反馈 / 下一步动作 ==================== */

var nextActionsCache = {};

function fetchNextActions(obj){
  var key = obj && obj.objectType ? (obj.objectType + ":" + obj.objectId) : "none";
  if(!nextActionsCache[key]){
    var params = {};
    if(obj && obj.objectType){ params.objectType = obj.objectType; params.objectId = obj.objectId; }
    nextActionsCache[key] = API.get("/api/ai/next-actions", params).then(function(data){
      return data || { actions: [] };
    }).catch(function(){
      delete nextActionsCache[key];
      return { actions: [] };
    });
  }
  return nextActionsCache[key];
}

var NEXT_CHEV = '<svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5 6 7.5l3-3"/></svg>';

function nextContextText(obj){
  if(!obj || !obj.objectType) return "";
  var map = { demand:"需求", task:"工作项", case:"用例", defect:"缺陷", version:"版本", doc:"文档", reminder:"提醒", release_note:"发布记录", project:"项目" };
  var type = map[obj.objectType] || obj.objectType;
  var id = obj.objectId || obj.itemNo || "";
  return type + (id ? " " + id : "");
}

function closeAllNextMenus(except){
  document.querySelectorAll(".ai-next-actions .nmore-wrap").forEach(function(w){
    if(w === except) return;
    var menu = w.querySelector(".nmenu");
    var btn = w.querySelector("[data-ai-next-more]");
    if(menu && !menu.hidden){
      menu.hidden = true;
      if(btn) btn.setAttribute("aria-expanded", "false");
    }
  });
}

function renderNextActionsInto(container, obj){
  if(!container) return;
  fetchNextActions(obj).then(function(data){
    if(!container.isConnected) return;
    var acts = (data && data.actions) || [];
    if(!acts.length) return;
    container.__aiNextActs = acts;
    var ctxText = nextContextText(obj);
    var primary = acts.slice(0, 2);
    var more = acts.slice(2);
    var html = '<span class="ai-next-label">下一步</span>';
    if(ctxText) html += '<span class="nxt-ctx" title="' + esc(ctxText) + '">' + esc(ctxText) + '</span>';
    html += primary.map(function(a){
      var idx = acts.indexOf(a);
      return '<button type="button" class="nbtn' + (a.draft ? "" : " plain") + '" data-ai-next-idx="' + idx + '"'
        + ' data-ai-next-href="' + esc(a.href || "") + '" data-ai-next-key="' + esc(a.key || "") + '"'
        + ' title="' + esc(a.hint || a.reason || "") + '">' + esc(a.label || a.key) + '</button>';
    }).join("");
    if(more.length){
      html += '<span class="nmore-wrap"><button type="button" class="nmore" data-ai-next-more aria-expanded="false">更多 ' + NEXT_CHEV + '</button>'
        + '<span class="nmenu" hidden>' + more.map(function(a){
          var idx = acts.indexOf(a);
          var why = a.reason || (a.draft ? "AI · 草稿" : "");
          return '<button type="button" data-ai-next-idx="' + idx + '" data-ai-next-href="' + esc(a.href || "") + '" data-ai-next-key="' + esc(a.key || "") + '">'
            + '<span>' + esc(a.label || a.key) + '</span>' + (why ? '<span class="mwhy">' + esc(why) + '</span>' : "") + '</button>';
        }).join("") + '</span></span>';
    }
    container.innerHTML = html;
    container.hidden = false;
  });
}

function decorateResultCard(el, meta){
  if(!el || el.__aiTrustDecorated) return;
  el.__aiTrustDecorated = true;
  meta = meta || {};
  el.dataset.aiResultMeta = JSON.stringify({ intent: meta.intent || "", queryType: meta.queryType || "" });
  var tools = document.createElement("div");
  tools.className = "ai-result-tools";
  tools.innerHTML = '<button type="button" data-ai-save-shelf>存入草稿架</button>'
    + '<button type="button" data-ai-result-fb="up">有用</button>'
    + '<button type="button" data-ai-result-fb="down">没用</button>'
    + '<button type="button" data-ai-open-shelf>草稿架</button>';
  var actions = el.querySelector(".ai-actions");
  if(actions && actions.parentNode === el) el.insertBefore(tools, actions);
  else el.appendChild(tools);
  var next = document.createElement("div");
  next.className = "ai-next-actions";
  next.hidden = true;
  el.appendChild(next);
  renderNextActionsInto(next, resolveObject(bridge.currentContext()));
}

function botTextOf(el){
  var md = el && el.querySelector(".ai-md");
  return md ? (md.innerText || md.textContent || "").trim() : "";
}
function botQuestionOf(el){
  var prev = el && el.previousElementSibling;
  while(prev){
    if(prev.classList && prev.classList.contains("user")){
      var t = prev.querySelector(".ai-msg-text");
      return t ? (t.textContent || "").trim() : "";
    }
    prev = prev.previousElementSibling;
  }
  return "";
}
function botMetaOf(el){
  return safeJSON(el && el.dataset.aiResultMeta || "{}", {}) || {};
}

function ensureBotShelf(el){
  if(!el) return Promise.reject(new Error("找不到结果卡"));
  if(el.__shelfPromise) return el.__shelfPromise;
  var text = botTextOf(el);
  if(!text) return Promise.reject(new Error("这条回答没有可保存的正文"));
  var meta = botMetaOf(el);
  var q = botQuestionOf(el);
  var obj = resolveObject(bridge.currentContext());
  el.__shelfPromise = saveShelfDraft({
    objectType: obj ? obj.objectType : "general",
    objectId: obj ? obj.objectId : "",
    projectId: obj ? obj.projectId : "",
    field: "assistant:" + (meta.intent || "answer"),
    title: q ? shortText(q, 40) : shortText(text, 40),
    content: text,
    source: "assistant",
    meta: { intent: meta.intent || "", queryType: meta.queryType || "" }
  }).then(function(detail){
    el.__shelfId = detail.id;
    var btn = el.querySelector("[data-ai-save-shelf]");
    if(btn){ btn.disabled = true; btn.textContent = "已存入草稿架"; btn.classList.add("on"); }
    return detail;
  }).catch(function(err){
    el.__shelfPromise = null;
    throw err;
  });
  return el.__shelfPromise;
}

/* ==================== 写入台账与撤销 ==================== */

function afterConfirmLedger(el, res){
  if(!el || !res || !res.ledgerId) return;
  if(el.querySelector("[data-ledger-bar]")) return;
  var bar = document.createElement("div");
  bar.className = "ai-undo-bar";
  bar.setAttribute("data-ledger-bar", "");
  bar.setAttribute("data-ledger-id", res.ledgerId);
  bar.innerHTML = '<span class="ai-undo-msg">已写入并记入 <b>AI 操作台账</b>，确认后可撤销。</span>'
    + '<span class="ai-undo-acts">'
      + '<button type="button" data-ledger-toggle>查看变更</button>'
      + '<button type="button" class="ai-undo-btn" data-ledger-undo>撤销这次写入</button>'
    + '</span>';
  var anchor = el.querySelector(".ai-result-tools") || el.querySelector(".ai-actions");
  if(anchor && anchor.parentNode === el) el.insertBefore(bar, anchor);
  else el.appendChild(bar);
}

function ledgerDiffHTML(diff){
  if(!diff || !diff.length) return '<div class="d-empty">这次写入没有字段级差异记录。</div>';
  return diff.map(function(x){
    var label = x.label || ACTION_LABEL[x.field] || x.field || "字段";
    var before = x.before == null || x.before === "" ? "（空）" : str(x.before);
    var after = x.after == null || x.after === "" ? "（空）" : str(x.after);
    return '<div class="d-row"><span class="d-k">' + esc(label) + '</span><span>'
      + '<span class="d-b">' + esc(before) + '</span> → <span class="d-a">' + esc(after) + '</span>'
      + '</span></div>';
  }).join("");
}

function toggleLedgerDiff(btn){
  var bar = btn.closest("[data-ledger-bar]");
  if(!bar) return;
  var id = bar.getAttribute("data-ledger-id");
  var existing = bar.querySelector(".ai-undo-diff");
  if(existing){
    existing.parentNode.removeChild(existing);
    btn.textContent = "查看变更";
    return;
  }
  btn.disabled = true;
  btn.textContent = "读取中…";
  API.get("/api/ai/ledger/" + encodeURIComponent(id)).then(function(d){
    btn.disabled = false;
    btn.textContent = "收起变更";
    var box = document.createElement("div");
    box.className = "ai-undo-diff";
    box.innerHTML = ledgerDiffHTML((d && d.diff) || []);
    bar.appendChild(box);
  }).catch(function(err){
    btn.disabled = false;
    btn.textContent = "查看变更";
    toast(err && err.message || "读取台账失败", "warn");
  });
}

function undoLedger(id){
  if(!id) return Promise.resolve(null);
  return UI.showConfirm({
    title: "撤销这次 AI 写入？",
    msg: "将按写入前快照恢复改动字段。若对象在写入后又被修改过，服务端会拒绝撤销，避免覆盖你的新改动。",
    okText: "确认撤销", cancelText: "先不撤销", danger: true
  }).then(function(ok){
    if(!ok) return null;
    return API.post("/api/ai/ledger/" + encodeURIComponent(id) + "/undo", {}).then(function(d){
      toast("已撤销，字段已恢复到写入前", "fs");
      try{ window.dispatchEvent(new CustomEvent("ds:ai-ledger-undone", { detail: d || {} })); }catch(e){ /* noop */ }
      if(bridge.refreshAfterUndo){ try{ bridge.refreshAfterUndo(d || {}); }catch(e){ /* noop */ } }
      return d;
    }).catch(function(err){
      toast(err && err.message || "撤销失败，可能对象已被修改", "warn");
      throw err;
    });
  });
}

function markUndoBar(bar, detail){
  if(!bar) return;
  bar.classList.add("is-undone");
  var msg = bar.querySelector(".ai-undo-msg");
  if(msg) msg.innerHTML = "已撤销，字段已恢复到写入前。";
  var acts = bar.querySelector(".ai-undo-acts");
  if(acts) acts.innerHTML = '<button type="button" data-ledger-toggle>查看变更</button>';
  if(detail && detail.restoredFields && detail.restoredFields.length){
    var box = document.createElement("div");
    box.className = "ai-undo-diff";
    box.innerHTML = ledgerDiffHTML(detail.diff || []);
    bar.appendChild(box);
    var toggle = bar.querySelector("[data-ledger-toggle]");
    if(toggle){
      /* 已展开时按钮状态同步：再次点击收起 */
      toggle.textContent = "收起变更";
    }
  }
}

/* ==================== 管理端/个人 AI 操作台账面板 ==================== */

var ledgerState = {
  root: null, filter: { userId: "", projectId: "", action: "", status: "" },
  offset: 0, limit: 10, total: 0, items: [], options: null,
  openId: "", details: {}, seq: 0, metricsSeq: 0, busy: false, days: 7
};

function actionLabel(k){
  return ACTION_LABEL[k] || str(k) || "AI 写入";
}
function ledgerStatusClass(st){
  return st === "undone" ? "undone" : (st === "failed" ? "failed" : "ok");
}
function ledgerStatusLabel(st){
  return LEDGER_STATUS_LABEL[st] || st || "已生效";
}

function mountLedgerPanel(root){
  root = root || document.getElementById("aiLedgerPanel");
  if(!root) return;
  ledgerState.root = root;
  if(!root.__ledgerBound){
    root.__ledgerBound = true;
    root.addEventListener("click", onLedgerPanelClick);
    root.addEventListener("change", onLedgerPanelChange);
  }
  if(!root.querySelector(".ai-ledger-panel")){
    root.innerHTML = '<div class="ai-ledger-panel">'
      + '<div class="ai-ledger-kpis" id="aiLedgerKpis"><div class="ai-ledger-kpi"><div class="k-label">正在统计</div><div class="k-val">—</div></div></div>'
      + '<div class="ai-ledger-filters">'
        + '<select data-ledger-filter="userId" aria-label="按成员筛选"><option value="">全部成员</option></select>'
        + '<select data-ledger-filter="projectId" aria-label="按项目筛选"><option value="">全部项目</option></select>'
        + '<select data-ledger-filter="action" aria-label="按动作筛选"><option value="">全部动作</option>'
          + ACTION_OPTIONS.map(function(o){ return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join("")
        + '</select>'
        + '<select data-ledger-filter="status" aria-label="按状态筛选"><option value="">全部状态</option>'
          + '<option value="applied">已生效</option><option value="undone">已撤销</option><option value="failed">失败</option>'
        + '</select>'
        + '<span class="sp"></span>'
        + '<button class="btn sm" type="button" data-ledger-refresh>刷新</button>'
      + '</div>'
      + '<div class="ai-ledger-list" id="aiLedgerList"><div class="ai-ledger-empty">正在读取 AI 操作台账…</div></div>'
    + '</div>';
  }
  loadLedgerMetrics();
  loadLedgerList(true);
}

function loadLedgerMetrics(){
  if(!ledgerState.root) return;
  var seq = ++ledgerState.metricsSeq;
  API.get("/api/ai/metrics", { days: ledgerState.days }).then(function(m){
    if(seq !== ledgerState.metricsSeq || !ledgerState.root) return;
    var box = ledgerState.root.querySelector("#aiLedgerKpis");
    if(!box) return;
    m = m || {};
    var drafts = m.drafts || {};
    var ledger = m.ledger || {};
    var repeat = m.repeatEntry || {};
    var failure = m.failure || {};
    var cards = [
      { label: "草稿采纳率", val: pct(drafts.adoptionRate), note: "已采纳 " + (drafts.adopted || 0) + " / " + (drafts.total || 0) + " 份草稿" },
      { label: "省下重复录入", val: (repeat.estimatedMinutesSaved || 0) + " 分钟", note: "按每份采纳草稿约 " + (repeat.unitMinutes || 3) + " 分钟估算" },
      { label: "AI 失败率", val: pct(failure.failureRate), note: "模型调用失败 " + (failure.aiCallFailures || 0) + " / " + (failure.aiCalls || 0) + " · 写入失败 " + (failure.writeFailures || 0) },
      { label: "AI 写入", val: (ledger.total || 0) + " 次", note: "已生效 " + (ledger.applied || 0) + " · 已撤销 " + (ledger.undone || 0) + " · 失败 " + (ledger.failed || 0) }
    ];
    box.innerHTML = cards.map(function(c){
      return '<div class="ai-ledger-kpi"><div class="k-label">' + esc(c.label) + '</div>'
        + '<div class="k-val">' + esc(c.val) + '</div>'
        + '<div class="k-note">' + esc(c.note) + '</div></div>';
    }).join("") + '<div class="k-note" style="grid-column:1/-1">统计近 ' + esc(m.windowDays || ledgerState.days)
      + ' 天本空间内你的 AI 草稿与写入；省时按份数估算，不是实测计时。</div>';
  }).catch(function(){
    if(seq !== ledgerState.metricsSeq || !ledgerState.root) return;
    var box = ledgerState.root.querySelector("#aiLedgerKpis");
    if(box) box.innerHTML = '<div class="ai-ledger-kpi"><div class="k-label">指标暂不可用</div><div class="k-note">台账接口加载失败，稍后刷新重试。</div></div>';
  });
}

function fillLedgerFilterOptions(){
  if(!ledgerState.root) return;
  var opts = ledgerState.options;
  var uSel = ledgerState.root.querySelector('[data-ledger-filter="userId"]');
  var pSel = ledgerState.root.querySelector('[data-ledger-filter="projectId"]');
  if(uSel){
    if(!opts || !opts.users){
      uSel.hidden = true;
    } else {
      uSel.hidden = false;
      uSel.innerHTML = '<option value="">全部成员</option>' + opts.users.map(function(u){
        return '<option value="' + esc(u.id) + '"' + (u.id === ledgerState.filter.userId ? " selected" : "") + '>' + esc(u.name || u.id) + '</option>';
      }).join("");
    }
  }
  if(pSel){
    if(!opts || !opts.projects){
      pSel.hidden = true;
    } else {
      pSel.hidden = false;
      pSel.innerHTML = '<option value="">全部项目</option>' + opts.projects.map(function(p){
        return '<option value="' + esc(p.id) + '"' + (p.id === ledgerState.filter.projectId ? " selected" : "") + '>' + esc(p.name || p.id) + '</option>';
      }).join("");
    }
  }
}

function loadLedgerList(reset){
  if(!ledgerState.root) return;
  var listEl = ledgerState.root.querySelector("#aiLedgerList");
  if(!listEl) return;
  if(reset){
    ledgerState.offset = 0;
    ledgerState.items = [];
    ledgerState.openId = "";
  }
  var seq = ++ledgerState.seq;
  if(reset) listEl.innerHTML = '<div class="ai-ledger-empty">正在读取 AI 操作台账…</div>';
  else {
    var more = listEl.querySelector("[data-ledger-more]");
    if(more){ more.disabled = true; more.textContent = "加载中…"; }
  }
  API.get("/api/ai/ledger", {
    userId: ledgerState.filter.userId,
    projectId: ledgerState.filter.projectId,
    action: ledgerState.filter.action,
    status: ledgerState.filter.status,
    offset: ledgerState.offset,
    limit: ledgerState.limit
  }).then(function(data){
    if(seq !== ledgerState.seq || !ledgerState.root) return;
    data = data || {};
    ledgerState.total = data.total || 0;
    ledgerState.items = reset ? (data.items || []) : ledgerState.items.concat(data.items || []);
    ledgerState.offset = ledgerState.items.length;
    if(data.options) ledgerState.options = data.options;
    fillLedgerFilterOptions();
    renderLedgerList();
  }).catch(function(err){
    if(seq !== ledgerState.seq || !ledgerState.root) return;
    listEl.innerHTML = '<div class="ai-ledger-empty">台账加载失败：' + esc(err && err.message || "请稍后重试") + '</div>';
  });
}

function renderLedgerList(){
  if(!ledgerState.root) return;
  var listEl = ledgerState.root.querySelector("#aiLedgerList");
  if(!listEl) return;
  if(!ledgerState.items.length){
    listEl.innerHTML = '<div class="ai-ledger-empty">还没有 AI 写操作记录。每次在助手确认写入后，这里都会留一条可追溯的台账。</div>';
    return;
  }
  var html = ledgerState.items.map(function(it){
    var open = it.id === ledgerState.openId;
    var diffCount = (it.diff || []).length;
    var third = [];
    if(it.createdAt) third.push(it.createdAt);
    if(diffCount) third.push("改动 " + diffCount + " 个字段");
    if(it.undoable && it.status === "applied") third.push("可撤销");
    if(it.status === "undone" && it.undoneAt) third.push("撤销于 " + it.undoneAt);
    var who = it.userName || it.userId || "";
    var scope = it.projectName ? " · " + it.projectName : "";
    var row = '<div class="ai-ledger-row' + (open ? " is-open" : "") + '" data-ledger-row="' + esc(it.id) + '">'
      + '<button type="button" class="ai-ledger-main" data-ledger-open="' + esc(it.id) + '" aria-expanded="' + (open ? "true" : "false") + '">'
        + '<span class="ai-ledger-tx">'
          + '<span class="ai-ledger-t1"><b>' + esc(it.actionName || actionLabel(it.action)) + '</b>'
            + '<span class="who">' + esc(who) + esc(scope) + '</span></span>'
          + '<span class="ai-ledger-t2">' + esc(it.summary || "") + (it.targetTitle ? ' · ' + esc(it.targetTitle) : '') + '</span>'
          + '<span class="ai-ledger-t3">' + esc(third.join(" · ")) + '</span>'
        + '</span>'
        + '<span class="ai-ledger-badge ' + ledgerStatusClass(it.status) + '">' + esc(ledgerStatusLabel(it.status)) + '</span>'
      + '</button>';
    if(open) row += ledgerDetailHTML(it);
    row += '</div>';
    return row;
  }).join("");
  if(ledgerState.items.length < ledgerState.total){
    html += '<button type="button" class="ai-ledger-more" data-ledger-more>加载更多（' + ledgerState.items.length + ' / ' + ledgerState.total + '）</button>';
  }
  listEl.innerHTML = html;
}

function ledgerDetailHTML(it){
  var d = ledgerState.details[it.id];
  if(!d){
    return '<div class="ai-ledger-detail"><div class="d-block"><div class="d-box">正在读取详情…</div></div></div>';
  }
  var diff = d.diff || it.diff || [];
  var rows = diff.length ? diff.map(function(x){
    return '<div class="d-line"><span class="k">' + esc(x.label || x.field || "字段") + '</span>'
      + '<span><span class="rem">' + esc(x.before == null || x.before === "" ? "（空）" : x.before) + '</span>'
      + ' → <span class="add">' + esc(x.after == null || x.after === "" ? "（空）" : x.after) + '</span></span></div>';
  }).join("") : '<div class="d-box">没有字段级差异（可能不是低风险字段更新）。</div>';
  var meta = [];
  if(d.requestId) meta.push("请求 " + d.requestId);
  if(d.source) meta.push("来源 " + d.source);
  if(d.targetType || d.targetId) meta.push("对象 " + (d.targetType || "") + " · " + (d.targetId || ""));
  if(d.undoneAt) meta.push("撤销于 " + d.undoneAt);
  if(d.errorMessage) meta.push("失败原因 " + d.errorMessage);
  if(d.undoable === false && d.undoReason && d.status === "applied") meta.push("不可撤销：" + d.undoReason);
  var acts = '';
  if(d.status === "applied" && d.undoable){
    acts = '<div class="d-acts"><button class="btn sm danger" type="button" data-ledger-undo-panel="' + esc(d.id) + '">撤销这次写入</button></div>';
  }
  return '<div class="ai-ledger-detail">'
    + '<div class="d-block"><h6>变更内容</h6><div class="d-box">' + rows + '</div></div>'
    + '<div class="d-block"><h6>摘要</h6><div class="d-box">' + esc(d.summary || it.summary || "") + '</div></div>'
    + acts
    + (meta.length ? '<div class="d-meta">' + esc(meta.join(" · ")) + '</div>' : '')
    + '</div>';
}

function openLedgerRow(id){
  var wasOpen = ledgerState.openId === id;
  ledgerState.openId = wasOpen ? "" : id;
  renderLedgerList();
  if(wasOpen) return;
  if(ledgerState.details[id]) return;
  API.get("/api/ai/ledger/" + encodeURIComponent(id)).then(function(d){
    if(!d) return;
    ledgerState.details[id] = d;
    if(ledgerState.openId === id) renderLedgerList();
  }).catch(function(err){
    toast(err && err.message || "读取台账详情失败", "warn");
    ledgerState.openId = "";
    renderLedgerList();
  });
}

function onLedgerPanelClick(e){
  var t = e.target;
  if(t.closest("[data-ledger-refresh]")){
    loadLedgerMetrics();
    loadLedgerList(true);
    return;
  }
  if(t.closest("[data-ledger-more]")){ loadLedgerList(false); return; }
  var openBtn = t.closest("[data-ledger-open]");
  if(openBtn){ openLedgerRow(openBtn.getAttribute("data-ledger-open")); return; }
  var undoBtn = t.closest("[data-ledger-undo-panel]");
  if(undoBtn){
    if(ledgerState.busy) return;
    var id = undoBtn.getAttribute("data-ledger-undo-panel");
    ledgerState.busy = true;
    undoBtn.disabled = true;
    undoLedger(id).then(function(d){
      ledgerState.busy = false;
      if(!d) { undoBtn.disabled = false; return; }
      ledgerState.details[id] = Object.assign({}, ledgerState.details[id] || {}, d || {}, { status: "undone" });
      loadLedgerMetrics();
      loadLedgerList(true);
    }).catch(function(){
      ledgerState.busy = false;
      undoBtn.disabled = false;
    });
  }
}

function onLedgerPanelChange(e){
  var sel = e.target.closest("[data-ledger-filter]");
  if(!sel) return;
  var key = sel.getAttribute("data-ledger-filter");
  if(!(key in ledgerState.filter)) return;
  ledgerState.filter[key] = sel.value || "";
  loadLedgerList(true);
}

/* ==================== 会话服务端备份 ==================== */

var sessionTimers = {};
var sessionMap = {};

function sessionMapKey(){
  var u = (rt.currentUser && rt.currentUser.id) || "anon";
  var w = (rt.currentWs && rt.currentWs.id) || window.CURRENT_WORKSPACE || "none";
  return "hg.ai.sessionMap.v1:" + u + ":" + w;
}
function readSessionMap(){
  sessionMap = safeJSON((function(){ try{ return localStorage.getItem(sessionMapKey()); }catch(e){ return null; } })(), {});
  if(!sessionMap || typeof sessionMap !== "object") sessionMap = {};
  return sessionMap;
}
function writeSessionMap(){
  try{ localStorage.setItem(sessionMapKey(), JSON.stringify(sessionMap)); }catch(e){ /* noop */ }
}

function saveServerSession(entry){
  if(!entry || !entry.id || !Array.isArray(entry.messages) || !entry.messages.length) return;
  if(sessionTimers[entry.id]) clearTimeout(sessionTimers[entry.id]);
  var snapshot = {
    localId: entry.id,
    title: str(entry.title),
    messages: entry.messages.map(function(m){
      return { role: m.role, content: str(m.content).slice(0, 2000), localOnly: !!m.localOnly };
    })
  };
  sessionTimers[entry.id] = setTimeout(function(){
    delete sessionTimers[entry.id];
    if(!snapshot.messages.length) return;
    var map = readSessionMap();
    var serverId = map[snapshot.localId] || "";
    var body = { title: snapshot.title, messages: snapshot.messages };
    var req = serverId
      ? API.put("/api/ai/sessions/" + encodeURIComponent(serverId), body)
      : API.post("/api/ai/sessions", body);
    req.then(function(d){
      if(d && d.id && !serverId){
        var m2 = readSessionMap();
        m2[snapshot.localId] = d.id;
        sessionMap = m2;
        writeSessionMap();
      }
    }).catch(function(){ /* 离线或旧服务端：本机历史仍可用 */ });
  }, 900);
}

function deleteServerSessions(localIds){
  if(!localIds || !localIds.length) return;
  var map = readSessionMap();
  var changed = false;
  localIds.forEach(function(lid){
    if(map[lid]){
      var sid = map[lid];
      delete map[lid];
      changed = true;
      API.del("/api/ai/sessions/" + encodeURIComponent(sid)).catch(function(){ /* 已不存在忽略 */ });
    }
  });
  if(changed){ sessionMap = map; writeSessionMap(); }
}

function latestServerSession(){
  return API.get("/api/ai/sessions", { offset: 0, limit: 1 }).then(function(data){
    var first = data && data.items && data.items[0];
    if(!first || !first.id) return null;
    return API.get("/api/ai/sessions/" + encodeURIComponent(first.id));
  }).catch(function(){ return null; });
}

/* ==================== 全局事件与初始化 ==================== */

function onDocClick(e){
  var t = e.target;
  if(!t || !t.closest) return;
  if(!t.closest(".nmore-wrap")) closeAllNextMenus();
  var nextMore = t.closest("[data-ai-next-more]");
  if(nextMore){
    var wrap = nextMore.closest(".nmore-wrap");
    var menu = wrap && wrap.querySelector(".nmenu");
    if(menu){
      var willOpen = menu.hidden;
      closeAllNextMenus(wrap);
      menu.hidden = !willOpen;
      nextMore.setAttribute("aria-expanded", willOpen ? "true" : "false");
    }
    return;
  }
  var ctxChip = t.closest("[data-ctx-toggle]");
  if(ctxChip){ toggleCtxChip(ctxChip.getAttribute("data-ctx-toggle")); return; }
  if(t.closest("[data-ctx-preview]")){
    ctxState.previewOpen = !ctxState.previewOpen;
    renderCtxBar();
    return;
  }
  if(t.closest("[data-ctx-reset]")){ resetCtxChips(); return; }
  if(t.closest("[data-ai-open-shelf]")){
    openShelf();
    return;
  }
  if(t.closest("[data-ai-save-shelf]")){
    var card = t.closest(".ai-msg");
    if(!card) return;
    ensureBotShelf(card).then(function(){
      toast("已存入草稿架", "fs");
    }).catch(function(err){
      toast(err && err.message || "保存失败", "warn");
    });
    return;
  }
  var resFb = t.closest("[data-ai-result-fb]");
  if(resFb){
    var card2 = t.closest(".ai-msg");
    if(!card2) return;
    var kind = resFb.getAttribute("data-ai-result-fb");
    ensureBotShelf(card2).then(function(detail){
      return API.post("/api/ai/shelf/" + encodeURIComponent(detail.id) + "/feedback",
        kind === "up" ? { adopted: true, feedback: "helpful" } : { adopted: false, feedback: "unhelpful" }
      ).then(function(){
        card2.querySelectorAll("[data-ai-result-fb]").forEach(function(b){ b.classList.remove("on"); });
        resFb.classList.add("on");
        toast(kind === "up" ? "已标记为有用，并计入 AI 采纳" : "已记录反馈", "fs");
      });
    }).catch(function(err){
      toast(err && err.message || "反馈失败", "warn");
    });
    return;
  }
  var nextBtn = t.closest("[data-ai-next-href]");
  if(nextBtn){
    var href = nextBtn.getAttribute("data-ai-next-href") || "";
    var key = nextBtn.getAttribute("data-ai-next-key") || "";
    var box = nextBtn.closest(".ai-next-actions");
    var idx = parseInt(nextBtn.getAttribute("data-ai-next-idx"), 10);
    var action = box && box.__aiNextActs && !isNaN(idx) ? box.__aiNextActs[idx] : null;
    var obj = resolveObject(bridge.currentContext());
    /* 先问业务模块是否接管（如拆解任务、排期弹窗）；未接管则按 href 跳转 */
    var ev = new CustomEvent("ds:ai-next-act", {
      cancelable: true,
      detail: {
        action: action || { key: key, href: href },
        key: key,
        act: action ? (action.act || "") : "",
        href: href || (action && action.href) || "",
        object: obj
      }
    });
    var handled = !window.dispatchEvent(ev);
    closeAllNextMenus();
    if(handled) return;
    if(href){
      try{ bridge.closePanel(); }catch(err){ /* noop */ }
      bridge.goHref(href);
    }
    return;
  }
  var toggleBtn = t.closest("[data-ledger-toggle]");
  if(toggleBtn){ toggleLedgerDiff(toggleBtn); return; }
  var undoBtn = t.closest("[data-ledger-undo]");
  if(undoBtn){
    var bar = undoBtn.closest("[data-ledger-bar]");
    if(!bar || bar.classList.contains("is-undone")) return;
    var lid = bar.getAttribute("data-ledger-id");
    undoBtn.disabled = true;
    undoBtn.textContent = "撤销中…";
    var toggle = bar.querySelector("[data-ledger-toggle]");
    if(toggle) toggle.disabled = true;
    undoLedger(lid).then(function(d){
      if(!d){
        undoBtn.disabled = false;
        undoBtn.textContent = "撤销这次写入";
        if(toggle) toggle.disabled = false;
        return;
      }
      markUndoBar(bar, d);
    }).catch(function(){
      undoBtn.disabled = false;
      undoBtn.textContent = "撤销这次写入";
      if(toggle) toggle.disabled = false;
    });
  }
}

var docBound = false;

function initAiTrust(opts){
  if(opts){
    if(typeof opts.openPanel === "function") bridge.openPanel = opts.openPanel;
    if(typeof opts.openAssistantWith === "function") bridge.openAssistantWith = opts.openAssistantWith;
    if(typeof opts.closePanel === "function") bridge.closePanel = opts.closePanel;
    if(typeof opts.goHref === "function") bridge.goHref = opts.goHref;
    if(typeof opts.currentContext === "function") bridge.currentContext = opts.currentContext;
    if(typeof opts.refreshAfterUndo === "function") bridge.refreshAfterUndo = opts.refreshAfterUndo;
  }
  if(!docBound){
    docBound = true;
    document.addEventListener("click", onDocClick);
    window.addEventListener("ds:view-change", function(){
      try{ syncContext(bridge.currentContext()); }catch(e){ /* noop */ }
    });
    window.addEventListener("ds:ai-context-change", function(){
      try{ syncContext(bridge.currentContext()); }catch(e){ /* noop */ }
    });
  }
  readSessionMap();
}

function resetAiTrustState(){
  ctxState.data = null;
  ctxState.key = "";
  ctxState.object = null;
  ctxState.previewOpen = false;
  nextActionsCache = {};
}

export {
  initAiTrust, resolveObject, syncContext, packetFor, resetAiTrustState,
  saveShelfDraft, openShelf, closeShelf,
  decorateResultCard, afterConfirmLedger, mountLedgerPanel,
  saveServerSession, deleteServerSessions, latestServerSession
};
