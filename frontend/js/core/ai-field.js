/* core/ai-field.js · 字段级草稿与新建表单 AI 补全
 *
 * 权限与边界（改之前先读）：
 *   1. 只发送当前表单里的标题与描述；结果只写入表单，不自动保存；
 *   2. 采用、替换、追加都由用户点；生成失败不留下半截内容；
 *   3. 写权限与限流由服务端校验，前端隐藏按钮只是体验优化；
 *   4. 按钮在运行时注入，不改表单模板，避免和正在改抽屉的批次互相踩。
 */
import { API } from "./api.js";
import { rt } from "./state.js";
import { esc, toast } from "./ui.js";

var DRAFT = {
  acceptance: {
    label: "验收标准",
    endpoint: "/api/ai/drafts/acceptance",
    missing: "先选择所属项目并填写需求标题"
  },
  taskDone: {
    label: "完成标准",
    endpoint: "/api/ai/drafts/task-done",
    missing: "先选择所属项目并填写工作项标题"
  }
};
var FORM = { endpoint: "/api/ai/drafts/form", label: "AI 补全" };

var observer = null;
var layerObserver = null;
var scanTimer = null;
var cfgPromise = null;
var readyState = null;
var cfgStatus = "";

/* ==================== 初始化 ==================== */

function initAiFields(){
  if(observer) return;
  observer = new MutationObserver(scheduleScan);
  observer.observe(document.body, { childList: true, subtree: true });
  layerObserver = new MutationObserver(function(muts){
    for(var i = 0; i < muts.length; i++){
      var t = muts[i].target;
      if(t.id === "dAccept"){ markButtons(); continue; }
      /* 需求弹窗加 open，任务抽屉加 on：两种打开方式都要清掉上一次的结果 */
      var opened = t.classList && (t.classList.contains("open") || t.classList.contains("on"));
      if(opened) resetFields();
      else markButtons();
    }
  });
  document.addEventListener("click", onClick, true);
  document.addEventListener("change", function(e){
    if(!e.target) return;
    if(e.target.id === "iItemType") resetFormPanels();
    else if(["dReq", "dTitle", "iReq", "iTitle"].indexOf(e.target.id) >= 0) pruneFormStale();
  }, true);
  document.addEventListener("input", function(e){
    if(e.target && ["dReq", "dTitle", "iReq", "iTitle"].indexOf(e.target.id) >= 0) pruneFormStale();
  }, true);
  scheduleScan();
  probeConfig();
}

function scheduleScan(){
  if(scanTimer) return;
  scanTimer = setTimeout(function(){
    scanTimer = null;
    scan();
  }, 50);
}

function scan(){
  var accept = document.getElementById("dAccept");
  if(accept){
    var field = accept.closest(".field");
    var label = field && field.querySelector('label[for="dAccept"]');
    inject(field, label, "acceptance");
  }
  var desc = document.getElementById("iDesc");
  if(taskDescEditable()){
    var box = desc.closest(".field");
    var prev = desc.previousElementSibling;
    var lab = prev && prev.classList && prev.classList.contains("field-label")
      ? prev : (box && box.querySelector(".field-label"));
    inject(box, lab, "taskDone");
  }
  markButtons();
  watchLayers();
  pruneStale();
  injectForm();
  pruneFormStale();
}

/* 面板归属生成时的那条需求 / 工作项；抽屉不关直接切换对象时把它清掉 */
function pruneStale(){
  document.querySelectorAll("[data-ai-field]").forEach(function(field){
    if(field.getAttribute("data-ai-busy") === "1" || field.__aiTarget === undefined) return;
    var kind = field.getAttribute("data-ai-field");
    if(field.__aiTarget !== targetKey(kind)) resetField(field);
  });
}

function targetKey(kind){
  return kind === "acceptance"
    ? value("dReq") + "|" + value("dTitle")
    : value("iReq") + "|" + value("iTitle");
}

/* 弹窗 / 抽屉每次打开都从干净状态开始：上一次生成的面板不该跟着换一条需求/工作项 */
function watchLayers(){
  if(!layerObserver) return;
  ["dlgDemand", "taskDrawer"].forEach(function(id){
    var el = document.getElementById(id);
    if(!el || el.__aiLayerWatched) return;
    el.__aiLayerWatched = true;
    layerObserver.observe(el, { attributes: true, attributeFilter: ["class"] });
  });
  var accept = document.getElementById("dAccept");
  if(accept && !accept.__aiAttrWatched){
    accept.__aiAttrWatched = true;
    layerObserver.observe(accept, { attributes: true, attributeFilter: ["disabled"] });
  }
  /* 只读项目是异步判定的，类一加上就要把按钮收回去 */
  var drawer = document.getElementById("taskDrawer");
  var inner = drawer && drawer.querySelector(".drawer");
  if(inner && !inner.__aiReadonlyWatched){
    inner.__aiReadonlyWatched = true;
    layerObserver.observe(inner, { attributes: true, attributeFilter: ["class"] });
  }
}

function resetFields(){
  document.querySelectorAll("[data-ai-field]").forEach(resetField);
  resetFormPanels();
  markButtons();
}

function resetField(field){
  field.__aiSeq = (field.__aiSeq || 0) + 1;
  delete field.__aiTarget;
  field.removeAttribute("data-ai-busy");
  var panel = field.querySelector(".ai-field-panel");
  if(panel) panel.remove();
  var btn = field.querySelector("[data-ai-field-btn]");
  if(btn){ btn.disabled = false; btn.textContent = "AI 生成"; }
}

function inject(field, label, kind){
  if(!field || !label || field.querySelector("[data-ai-field-btn]")) return;
  field.setAttribute("data-ai-field", kind);
  var btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ai-field-btn";
  btn.setAttribute("data-ai-field-btn", kind);
  btn.textContent = "AI 生成";
  btn.title = "把当前标题与描述发送到你配置的模型服务，只生成草稿，不会自动保存";
  label.appendChild(btn);
}

/* ==================== 配置就绪 ==================== */

function probeConfig(){
  if(cfgPromise) return cfgPromise;
  /* 不长期缓存：用户刚在设置里配好 Key 切回来，按钮要能立刻恢复可用 */
  cfgPromise = API.get("/api/ai/config").then(function(view){
    readyState = isReady(view);
    cfgStatus = (view && view.status) || "";
    markButtons();
    return readyState;
  }).catch(function(){
    /* 取不到配置不挡用户：让请求本身给出服务端文案 */
    return null;
  }).then(function(v){
    cfgPromise = null;
    return v;
  });
  return cfgPromise;
}

function isReady(v){
  if(!v || !v.enabled) return false;
  if(v.source === "team" || v.source === "workspace") return true;
  if(v.source !== "personal" || v.keyBroken) return false;
  return (v.hasKey || v.provider === "ollama") && text(v.baseUrl) !== "" && text(v.model) !== "";
}

function markButtons(){
  var off = readyState === false;
  var accept = document.getElementById("dAccept");
  var drawer = document.getElementById("taskDrawer");
  var createCtx = formContext();
  document.querySelectorAll("[data-ai-field-btn]").forEach(function(btn){
    var kind = btn.getAttribute("data-ai-field-btn");
    /* 只读标记在抽屉内部的 .drawer 上，不在 #taskDrawer 本身 */
    var ro = kind === "acceptance"
      ? !!(accept && accept.disabled)
      : !!(drawer && drawer.querySelector(".drawer.readonly"));
    btn.hidden = ro || !!createCtx;
    btn.classList.toggle("is-off", off);
    btn.title = off
      ? "还没有可用的 AI：先在「个人设置 → AI 设置」里配置"
      : "把当前标题与描述发送到你配置的模型服务，只生成草稿，不会自动保存";
    btn.setAttribute("aria-disabled", off ? "true" : "false");
  });
  var formBtn = document.querySelector("[data-ai-form-btn]");
  if(formBtn){
    var ro = createCtx && createCtx.readOnly;
    formBtn.hidden = !createCtx || !!ro;
    formBtn.classList.toggle("is-off", off);
    formBtn.title = off
      ? "还没有可用的 AI：先在「个人设置 → AI 设置」里配置"
      : "根据当前标题与内容生成表单草稿，不会自动保存";
    formBtn.setAttribute("aria-disabled", off ? "true" : "false");
  }
}

/* ==================== 点击分发 ==================== */

function onClick(e){
  var formBtn = e.target.closest && e.target.closest("[data-ai-form-btn]");
  if(formBtn){
    e.preventDefault();
    e.stopPropagation();
    onFormGenerate(formBtn);
    return;
  }
  var formAct = e.target.closest && e.target.closest("[data-ai-form-act]");
  if(formAct){
    e.preventDefault();
    e.stopPropagation();
    onFormAction(formAct);
    return;
  }
  var btn = e.target.closest && e.target.closest("[data-ai-field-btn]");
  if(btn){
    e.preventDefault();
    e.stopPropagation();
    onGenerate(btn);
    return;
  }
  var retry = e.target.closest && e.target.closest("[data-ai-field-retry]");
  if(retry){
    e.preventDefault();
    var rp = retry.closest(".ai-field-panel");
    var rf = rp && rp.closest(".field");
    if(rf) runRequest(rf, rp.__kind, collect(rp.__kind));
    return;
  }
  var close = e.target.closest && e.target.closest("[data-ai-field-close]");
  if(close){
    e.preventDefault();
    var cp = close.closest(".ai-field-panel");
    if(cp) cp.remove();
    return;
  }
  var act = e.target.closest && e.target.closest("[data-ai-field-act]");
  if(act){
    e.preventDefault();
    applyAction(act);
  }
  var del = e.target.closest && e.target.closest("[data-ai-field-remove]");
  if(del){
    e.preventDefault();
    var row = del.closest(".ai-field-item");
    if(row) row.remove();
    return;
  }
  var add = e.target.closest && e.target.closest("[data-ai-field-add]");
  if(add){
    e.preventDefault();
    var list = add.parentNode.querySelector(".ai-field-list");
    if(!list) return;
    var li = document.createElement("li");
    li.className = "ai-field-item";
    li.innerHTML = itemInputHtml("", list.children.length);
    list.appendChild(li);
    var inp = li.querySelector(".ai-field-item-input");
    if(inp) inp.focus();
  }
}

function onGenerate(btn){
  var kind = btn.getAttribute("data-ai-field-btn");
  var field = btn.closest(".field");
  if(!field || field.getAttribute("data-ai-busy") === "1") return;
  var payload = collect(kind);
  if(!payload.projectId || !payload.title){
    toast(DRAFT[kind].missing, "warn");
    return;
  }
  runRequest(field, kind, payload);
}

function collect(kind){
  if(kind === "acceptance"){
    return {
      projectId: value("dReq"),
      title: value("dTitle"),
      description: plain(demandDescEditable(), 2000),
      /* 已经写过验收标准时发过去，避免追加出一堆重复条目 */
      existing: value("dAccept").slice(0, 2000)
    };
  }
  return {
    projectId: value("iReq"),
    title: value("iTitle"),
    description: taskDescriptionText(2000)
  };
}

/* ==================== 请求与渲染 ==================== */

function runRequest(field, kind, payload){
  var seq = (field.__aiSeq || 0) + 1;
  field.__aiSeq = seq;
  field.__aiTarget = targetKey(kind);
  field.setAttribute("data-ai-busy", "1");
  var btn = field.querySelector("[data-ai-field-btn]");
  if(btn){ btn.disabled = true; btn.textContent = "生成中…"; }
  var panel = panelFor(field);
  panel.className = "ai-field-panel";
  panel.innerHTML = '<div class="ai-field-head"><b>' + esc("正在生成" + DRAFT[kind].label)
    + '</b><span>通常 5–15 秒</span></div>'
    + '<div class="ai-field-loading">读取标题与描述，生成可核对的条目…</div>';

  probeConfig().then(function(ready){
    if(seq !== field.__aiSeq || !document.body.contains(field)) return;
    if(ready === false){ notReady(field); return; }
    return API.post(DRAFT[kind].endpoint, payload).then(function(res){
      if(seq !== field.__aiSeq || !document.body.contains(field)) return;
      renderResult(field, kind, res, payload);
    }).catch(function(ex){
      if(seq !== field.__aiSeq || !document.body.contains(field)) return;
      renderError(field, kind, payload, ex);
    });
  }).then(function(){
    if(seq !== field.__aiSeq) return;
    resetBusy(field);
  });
}

function renderResult(field, kind, res, payload){
  var items = (res && res.items) || [];
  var panel = panelFor(field);
  panel.__kind = kind;
  panel.__payload = payload;
  panel.innerHTML = '<div class="ai-field-head"><b>' + esc("AI 生成 " + items.length + " 条" + DRAFT[kind].label)
    + '</b><span>' + esc(usageText(res && res.usage)) + '</span></div>'
    + '<ul class="ai-field-list">' + items.map(function(s, i){
        return '<li class="ai-field-item">' + itemInputHtml(s, i) + '</li>';
      }).join("") + '</ul>'
    + '<button type="button" class="ai-field-add" data-ai-field-add>＋ 加一条</button>'
    + (res && res.note ? '<p class="ai-field-note">' + esc(res.note) + '</p>' : "")
    + '<div class="ai-field-acts">' + actions(kind) + '</div>'
    + '<p class="ai-field-tip">条目可以直接改、删或再加一条，采用时以面板里的内容为准；仍需你点保存。</p>';
}

function itemInputHtml(s, i){
  return '<input type="text" class="ai-field-item-input" maxlength="120" value="' + esc(s)
    + '" placeholder="写一条可核对的内容" aria-label="第 ' + (i + 1) + ' 条">'
    + '<button type="button" class="ai-field-item-del" data-ai-field-remove title="删除这条" aria-label="删除第 ' + (i + 1) + ' 条">×</button>';
}

function actions(kind){
  var adopt = kind === "taskDone"
    ? '<button class="btn sm primary" type="button" data-ai-field-act="insert">插入到描述末尾</button>'
    : (value("dAccept").trim()
        ? '<button class="btn sm primary" type="button" data-ai-field-act="replace">替换现有内容</button>'
          + '<button class="btn sm" type="button" data-ai-field-act="append">追加到末尾</button>'
        : '<button class="btn sm primary" type="button" data-ai-field-act="replace">采用</button>');
  return adopt
    + '<button class="btn sm ghost" type="button" data-ai-field-act="again">重新生成</button>'
    + '<button class="btn sm ghost" type="button" data-ai-field-close>关闭</button>';
}

function renderError(field, kind, payload, ex){
  var panel = panelFor(field);
  panel.className = "ai-field-panel is-error";
  panel.__kind = kind;
  panel.__payload = payload;
  var msg = (ex && ex.message) || "生成失败，请稍后重试";
  /* 弹窗不会随 hash 跳转关闭，新标签打开才看得到设置页 */
  var link = /配置|AI|Key|密钥|模型|额度/.test(msg)
    ? ' <a href="#/profile" target="_blank" rel="noopener">去 AI 设置</a>' : "";
  panel.innerHTML = '<div class="ai-field-head"><b>生成失败</b></div>'
    + '<p class="ai-field-msg">' + esc(msg) + link + '</p>'
    + '<div class="ai-field-acts"><button class="btn sm" type="button" data-ai-field-retry>重试</button>'
    + '<button class="btn sm ghost" type="button" data-ai-field-close>关闭</button></div>';
}

function notReady(field){
  var panel = panelFor(field);
  panel.className = "ai-field-panel is-error";
  panel.innerHTML = '<div class="ai-field-head"><b>还没有可用的 AI</b></div>'
    + '<p class="ai-field-msg">' + esc(cfgStatus || "请先在「个人设置 → AI 设置」里配置模型与 Key，"
    + "或联系平台管理员开通团队 AI。") + '<a href="#/profile" target="_blank" rel="noopener">去 AI 设置</a></p>'
    + '<div class="ai-field-acts"><button class="btn sm ghost" type="button" data-ai-field-close>关闭</button></div>';
  resetBusy(field);
}

/* ==================== 采用 ==================== */

function applyAction(act){
  var panel = act.closest(".ai-field-panel");
  var field = panel && panel.closest(".field");
  if(!panel || !field) return;
  var kind = panel.__kind;
  var items = [];
  /* 以面板里当前内容为准：用户可能改过、删过或加过条目 */
  panel.querySelectorAll(".ai-field-item-input").forEach(function(inp){
    var v = String(inp.value || "").trim();
    if(v) items.push(v);
  });
  if(!items.length){
    toast("面板里没有非空条目，写一条再采用", "warn");
    return;
  }
  var how = act.getAttribute("data-ai-field-act");

  if(how === "again"){
    runRequest(field, kind, collect(kind));
    return;
  }
  if(kind === "taskDone"){
    if(!insertIntoDescription(field, items)){
      toast("先进入编辑态再插入", "warn");
      return;
    }
    toast("已插入描述末尾，记得保存", "fs");
  }else{
    var ta = document.getElementById("dAccept");
    if(!ta) return;
    var lines = numberLines(items);
    var next = how === "append" && ta.value.trim()
      ? ta.value.replace(/\s+$/, "") + "\n" + lines
      : lines;
    /* 直接赋 value 不受 maxlength 限制，超了会在保存时才报错 */
    if(next.length > 2000){
      toast("合并后超过 2000 字，先精简现有内容或改用替换", "warn");
      return;
    }
    ta.value = next;
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    try{ ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }catch(e){ /* noop */ }
    toast(how === "append" ? "已追加到验收标准末尾" : "已写入验收标准", "fs");
  }
  panel.remove();
}

function insertIntoDescription(field, items){
  var ed = field.querySelector(".sun-editor-editable");
  if(!ed) return false;
  ed.focus();
  try{
    var sel = window.getSelection();
    var range = document.createRange();
    range.selectNodeContents(ed);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }catch(e){ /* 选区失败就退回追加 */ }
  var html = items.map(function(s){ return "<p>• " + esc(s) + "</p>"; }).join("");
  var ok = false;
  try{ ok = document.execCommand("insertHTML", false, html); }catch(e){ ok = false; }
  if(!ok) ed.insertAdjacentHTML("beforeend", html);
  ed.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}

/* ==================== 新建表单 AI 补全 ==================== */

function formContext(){
  var dlg = id("dlgDemand"), drawer = id("taskDrawer");
  if(dlg && dlg.classList.contains("open") && dlg.dataset.aiMode === "create" && demandDescReady()){
    var demandDesc = plain(demandDescEditable(), 2000);
    return {
      host: id("fDemandTitle"), mode: "demand", entityType: "demand",
      projectId: value("dReq"), title: value("dTitle"), description: demandDesc,
      existingDescription: demandDesc, existingAcceptance: value("dAccept"), existingReproSteps: "",
      readOnly: !!(id("dReq") && id("dReq").disabled)
    };
  }
  if(drawer && drawer.classList.contains("on") && !rt.editingId){
    var taskDesc = taskDescriptionText(2000);
    var bug = value("iItemType") === "bug";
    var root = drawer.querySelector(".drawer");
    return {
      host: id("fTitle"), mode: "task", entityType: bug ? "bug" : "task",
      projectId: value("iReq"), title: value("iTitle"), description: taskDesc,
      existingDescription: taskDesc, existingAcceptance: "",
      existingReproSteps: bug ? value("iReproSteps") : "",
      readOnly: !!(root && root.classList.contains("readonly"))
    };
  }
  return null;
}

function injectForm(){
  var ctx = formContext();
  var btn = document.querySelector("[data-ai-form-btn]");
  if(!ctx || !ctx.host){
    if(btn) btn.remove();
    return;
  }
  if(btn && btn.closest("[data-ai-form-host]") !== ctx.host){
    btn.remove();
    btn = null;
  }
  if(btn) return;
  ctx.host.setAttribute("data-ai-form-host", "1");
  btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ai-field-btn ai-form-btn";
  btn.setAttribute("data-ai-form-btn", "1");
  btn.textContent = FORM.label;
  var row = ctx.host.querySelector(".title-row");
  var label = ctx.host.querySelector('label[for="dTitle"]');
  (row || label || ctx.host).appendChild(btn);
  markButtons();
}

function formPanel(host){
  var panel = host.querySelector(".ai-form-panel");
  if(!panel){
    panel = document.createElement("div");
    panel.className = "ai-field-panel ai-form-panel";
    host.appendChild(panel);
  }
  return panel;
}

function resetFormPanels(){
  document.querySelectorAll(".ai-form-panel").forEach(function(panel){
    var host = panel.closest("[data-ai-form-host]");
    if(host){ host.__aiFormSeq = (host.__aiFormSeq || 0) + 1; resetFormButton(host); }
    panel.remove();
  });
}

function resetFormButton(host){
  var btn = host.querySelector("[data-ai-form-btn]");
  if(btn){ btn.disabled = false; btn.textContent = FORM.label; }
}

function pruneFormStale(){
  var ctx = formContext();
  document.querySelectorAll(".ai-form-panel").forEach(function(panel){
    var host = panel.closest("[data-ai-form-host]");
    if(!ctx || !host || host !== ctx.host || (panel.__target && panel.__target !== formTargetKey(ctx))){
      if(host){ host.__aiFormSeq = (host.__aiFormSeq || 0) + 1; resetFormButton(host); }
      panel.remove();
    }
  });
}

function formTargetKey(ctx){
  return [ctx.mode, ctx.entityType, ctx.projectId, ctx.title].join("|");
}

function onFormGenerate(){
  var ctx = formContext();
  if(!ctx || !ctx.host || ctx.readOnly) return;
  /* 项目和标题分开提示，并对准缺失的那个字段：合并成一句会让人以为项目没选上 */
  var gap = !ctx.projectId ? "project" : (!ctx.title ? "title" : "");
  if(gap){
    var noun = ctx.mode === "demand" ? "需求" : (ctx.entityType === "bug" ? "缺陷" : "工作项");
    toast(gap === "project" ? "先选择所属项目，再让 AI 补全" : "先填写" + noun + "标题，再让 AI 补全", "warn");
    focusFormGap(ctx, gap);
    return;
  }
  runFormRequest(ctx);
}

function focusFormGap(ctx, gap){
  var demand = ctx.mode === "demand";
  if(gap === "project"){
    var sel = id(demand ? "dReq" : "iReq");
    var picker = sel && sel.__scopeSelector;
    if(picker && picker.trigger && !picker.trigger.hidden && !picker.trigger.disabled){
      try{ picker.trigger.focus(); }catch(e){ /* noop */ }
      return;
    }
    if(sel && !sel.disabled){ try{ sel.focus(); }catch(e){ /* noop */ } }
    return;
  }
  var input = id(demand ? "dTitle" : "iTitle");
  if(!input || input.disabled) return;
  /* 需求表单已有 input 监听会清掉 invalid；工作项只在保存前标记，这里不驻留错误态 */
  if(demand){
    var field = input.closest(".field");
    if(field) field.classList.add("invalid");
  }
  try{ input.focus(); }catch(e){ /* noop */ }
}

function runFormRequest(ctx){
  var host = ctx.host;
  var seq = (host.__aiFormSeq || 0) + 1;
  host.__aiFormSeq = seq;
  var panel = formPanel(host);
  panel.__target = formTargetKey(ctx);
  panel.__kind = "form";
  panel.innerHTML = '<div class="ai-field-head"><b>正在 AI 补全表单</b><span>通常 5–15 秒</span></div>'
    + '<div class="ai-field-loading">读取标题与已有内容，生成可核对的草稿…</div>';
  var btn = host.querySelector("[data-ai-form-btn]");
  if(btn){ btn.disabled = true; btn.textContent = "生成中…"; }

  probeConfig().then(function(ready){
    if(!formRequestCurrent(host, seq, panel.__target)) return;
    if(ready === false){ formNotReady(panel); return; }
    return API.post(FORM.endpoint, {
      projectId: ctx.projectId,
      entityType: ctx.entityType,
      title: ctx.title,
      description: ctx.description,
      existingDescription: ctx.existingDescription,
      existingAcceptance: ctx.existingAcceptance,
      existingReproSteps: ctx.existingReproSteps
    }).then(function(res){
      if(!formRequestCurrent(host, seq, panel.__target)) return;
      renderFormResult(panel, ctx, res);
    }).catch(function(ex){
      if(!formRequestCurrent(host, seq, panel.__target)) return;
      renderFormError(panel, ctx, ex);
    });
  }).then(function(){
    if(seq !== host.__aiFormSeq) return;
    if(btn){ btn.disabled = false; btn.textContent = FORM.label; }
    markButtons();
  });
}

function formRequestCurrent(host, seq, target){
  var ctx = formContext();
  return seq === host.__aiFormSeq && document.body.contains(host)
    && !!ctx && ctx.host === host && formTargetKey(ctx) === target;
}

function formFields(entityType){
  var fields = [
    { key: "description", label: entityType === "demand" ? "需求描述" : "问题描述", target: "description" }
  ];
  if(entityType === "demand") fields.push({ key: "acceptance", label: "验收标准", target: "dAccept" });
  if(entityType === "bug") fields.push({ key: "reproSteps", label: "复现步骤", target: "iReproSteps" });
  if(entityType !== "demand") fields.push({ key: "completion", label: "完成标准", target: "description" });
  return fields;
}

function renderFormResult(panel, ctx, res){
  var fields = formFields(ctx.entityType);
  var filled = fields.filter(function(f){ return String(res && res[f.key] || "").trim(); });
  var sections = filled.map(function(f){
    var existing = f.key === "completion" ? false : formExisting(ctx, f.key);
    return '<section class="ai-form-field" data-ai-form-field="' + f.key + '">'
      + '<div class="ai-form-field-head"><b>' + esc(f.label) + '</b><span>' + (existing ? "可选择替换或追加" : "采用后写入表单") + '</span></div>'
      + '<textarea class="ai-form-draft" rows="5" maxlength="2000" aria-label="' + esc(f.label + "草稿") + '">' + esc(res[f.key]) + '</textarea>'
      + '<div class="ai-field-acts">' + formFieldActions(f.key, existing) + '</div></section>';
  }).join("");
  panel.__ctx = ctx;
  panel.__result = res;
  panel.innerHTML = '<div class="ai-field-head"><b>AI 补全 ' + filled.length + ' 项</b>'
      + '<span>' + esc(usageText(res && res.usage)) + '</span></div>'
    + (res && res.note ? '<p class="ai-field-note">' + esc(res.note) + '</p>' : "")
    + sections
    + '<div class="ai-field-acts"><button class="btn sm primary" type="button" data-ai-form-act="all">采用空字段</button>'
      + '<button class="btn sm ghost" type="button" data-ai-form-act="again">重新生成</button>'
      + '<button class="btn sm ghost" type="button" data-ai-form-act="close">关闭</button></div>'
    + '<p class="ai-field-tip">草稿可以直接修改；采用只写入当前表单，仍需你点保存。</p>';
}

function formFieldActions(key, existing){
  var adopt = key === "completion"
    ? '<button class="btn sm primary" type="button" data-ai-form-act="apply" data-ai-form-key="' + key + '">插入描述末尾</button>'
    : existing
      ? '<button class="btn sm primary" type="button" data-ai-form-act="apply" data-ai-form-key="' + key + '" data-ai-form-how="replace">替换现有内容</button>'
        + '<button class="btn sm" type="button" data-ai-form-act="apply" data-ai-form-key="' + key + '" data-ai-form-how="append">追加到末尾</button>'
      : '<button class="btn sm primary" type="button" data-ai-form-act="apply" data-ai-form-key="' + key + '" data-ai-form-how="replace">采用</button>';
  return adopt;
}

function formExisting(ctx, key){
  if(key === "description" || key === "completion") return !!taskOrDemandDescriptionText(ctx, 1);
  if(key === "acceptance") return !!value("dAccept");
  if(key === "reproSteps") return !!value("iReproSteps");
  return false;
}

function renderFormError(panel, ctx, ex){
  var msg = (ex && ex.message) || "生成失败，请稍后重试";
  var link = /配置|AI|Key|密钥|模型|额度/.test(msg)
    ? ' <a href="#/profile" target="_blank" rel="noopener">去 AI 设置</a>' : "";
  panel.__ctx = ctx;
  panel.innerHTML = '<div class="ai-field-head"><b>生成失败</b></div>'
    + '<p class="ai-field-msg">' + esc(msg) + link + '</p>'
    + '<div class="ai-field-acts"><button class="btn sm" type="button" data-ai-form-act="retry">重试</button>'
    + '<button class="btn sm ghost" type="button" data-ai-form-act="close">关闭</button></div>';
}

function formNotReady(panel){
  panel.innerHTML = '<div class="ai-field-head"><b>还没有可用的 AI</b></div>'
    + '<p class="ai-field-msg">' + esc(cfgStatus || "请先在「个人设置 → AI 设置」里配置模型与 Key，或联系平台管理员开通团队 AI。")
    + '<a href="#/profile" target="_blank" rel="noopener">去 AI 设置</a></p>'
    + '<div class="ai-field-acts"><button class="btn sm ghost" type="button" data-ai-form-act="close">关闭</button></div>';
}

function onFormAction(act){
  var panel = act.closest(".ai-form-panel");
  if(!panel) return;
  var how = act.getAttribute("data-ai-form-act");
  if(how === "close"){ panel.remove(); return; }
  if(how === "again" || how === "retry"){
    var ctx = formContext();
    if(ctx) runFormRequest(ctx);
    return;
  }
  if(how === "all"){
    var ctxAll = panel.__ctx;
    var sections = Array.prototype.slice.call(panel.querySelectorAll("[data-ai-form-field]"));
    var descriptionWasEmpty = !taskOrDemandDescriptionText(ctxAll, 1);
    var applied = 0;
    sections.forEach(function(section){
      var key = section.getAttribute("data-ai-form-field");
      if(key === "completion" ? !descriptionWasEmpty : formExisting(ctxAll, key)) return;
      var ta = section.querySelector(".ai-form-draft");
      if(ta && String(ta.value || "").trim()
        && applyFormDraft(panel, ctxAll, key, key === "completion" ? "append" : "replace", ta.value, true)){
        applied++;
        section.remove();
      }
    });
    if(applied) toast("已写入 " + applied + " 个空字段，记得保存", "fs");
    else toast("没有可采用的空字段；已有内容请逐项选择替换或追加", "warn");
    if(!panel.querySelector("[data-ai-form-field]")) panel.remove();
    return;
  }
  if(how === "apply"){
    var key = act.getAttribute("data-ai-form-key");
    var section = act.closest("[data-ai-form-field]");
    var input = section && section.querySelector(".ai-form-draft");
    var text = input ? String(input.value || "").trim() : "";
    if(!text){ toast("草稿不能为空", "warn"); return; }
    if(applyFormDraft(panel, panel.__ctx, key, act.getAttribute("data-ai-form-how") || "replace", text)){
      if(section) section.remove();
    }
  }
}

function applyFormDraft(panel, ctx, key, how, text, quiet){
  if(!ctx) return false;
  if(key === "description"){
    if(!writeDescription(ctx, text, how)){
      toast("先进入编辑态再写入描述", "warn");
      return false;
    }
    if(!quiet) toast(how === "append" ? "已追加到描述末尾，记得保存" : "已写入描述，记得保存", "fs");
    return true;
  }
  if(key === "completion"){
    var html = "<p><strong>完成标准</strong></p>" + text.split(/\n+/).map(function(line){
      return "<p>• " + esc(line.trim()) + "</p>";
    }).filter(function(s){ return s !== "<p>• </p>"; }).join("");
    if(!appendDescriptionHtml(ctx, html)){
      toast("先进入编辑态再插入完成标准", "warn");
      return false;
    }
    if(!quiet) toast("已插入完成标准，记得保存", "fs");
    return true;
  }
  var ta = id(key === "acceptance" ? "dAccept" : "iReproSteps");
  if(!ta) return false;
  var next = how === "append" && ta.value.trim()
    ? ta.value.replace(/\s+$/, "") + "\n" + text.trim()
    : text.trim();
  if(next.length > 2000){
    toast("合并后超过 2000 字，先精简现有内容或改用替换", "warn");
    return false;
  }
  ta.value = next;
  ta.dispatchEvent(new Event("input", { bubbles: true }));
  try{ ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }catch(e){ /* noop */ }
  if(!quiet) toast(how === "append" ? "已追加到末尾，记得保存" : "已写入表单，记得保存", "fs");
  return true;
}

function descriptionEditable(ctx){
  return ctx.mode === "demand" ? demandDescEditable() : taskDescEditable();
}

/* 需求描述已升级为 SunEditor：dDesc 是隐藏 textarea，真实内容在相邻 .sun-editor 里；
   编辑器未加载（降级回 textarea）时退回 textarea 本身 */
function demandDescEditable(){
  var host = id("dDesc");
  if(!host) return null;
  var box = host.nextElementSibling;
  if(box && box.classList && box.classList.contains("sun-editor")){
    var ed = box.querySelector(".sun-editor-editable");
    if(ed) return ed;
  }
  return host;
}

/* 描述字段就绪 = SunEditor 已挂载，或加载失败降级为可见 textarea。
   加载途中 dDesc 是隐藏空 textarea：此时写草稿会被挂载流程清空，AI 入口不能先放出来 */
function demandDescReady(){
  var host = id("dDesc");
  if(!host) return false;
  var box = host.nextElementSibling;
  if(box && box.classList && box.classList.contains("sun-editor")) return true;
  return host.style.display !== "none";
}

function taskDescEditable(){
  var host = id("iDesc");
  return host && host.parentElement ? host.parentElement.querySelector(".sun-editor-editable") : null;
}

function taskDescriptionText(limit){
  return plain(taskDescEditable(), limit);
}

function taskOrDemandDescriptionText(ctx, limit){
  return ctx.mode === "demand" ? plain(demandDescEditable(), limit) : taskDescriptionText(limit);
}

function writeDescription(ctx, text, how){
  var ed = descriptionEditable(ctx);
  if(!ed) return false;
  /* 编辑器加载失败降级回 textarea 时走 value 写入 */
  if(ed.tagName === "TEXTAREA") return writeDescriptionTextarea(ed, text, how);
  var html = textToHtml(text);
  if(how === "append") return appendDescriptionHtml(ctx, html);
  ed.focus();
  var ok = false;
  try{
    var sel = window.getSelection();
    var range = document.createRange();
    range.selectNodeContents(ed);
    sel.removeAllRanges();
    sel.addRange(range);
    ok = document.execCommand("insertHTML", false, html);
  }catch(e){ ok = false; }
  if(!ok) ed.innerHTML = html;
  ed.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}

function appendDescriptionHtml(ctx, html){
  var ed = descriptionEditable(ctx);
  if(!ed) return false;
  if(ed.tagName === "TEXTAREA"){
    var tmp = document.createElement("div");
    tmp.innerHTML = html;
    return writeDescriptionTextarea(ed, tmp.textContent || "", "append");
  }
  var hasContent = !!plain(ed, 1);
  if(plain(ed, 2001).length + htmlTextLength(html) > 2000){
    toast("合并后超过 2000 字，先精简现有内容或改用替换", "warn");
    return false;
  }
  ed.focus();
  var ok = false;
  try{
    var sel = window.getSelection();
    var range = document.createRange();
    range.selectNodeContents(ed);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    ok = document.execCommand("insertHTML", false, (hasContent ? "<p><br></p>" : "") + html);
  }catch(e){ ok = false; }
  if(!ok) ed.insertAdjacentHTML("beforeend", (hasContent ? "<p><br></p>" : "") + html);
  ed.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}

function textToHtml(text){
  return String(text || "").split(/\n/).map(function(line){
    return line.trim() ? "<p>" + esc(line.trim()) + "</p>" : "<p><br></p>";
  }).join("");
}

function writeDescriptionTextarea(ta, text, how){
  var next = how === "append" && ta.value.trim()
    ? ta.value.replace(/\s+$/, "") + "\n" + text
    : text;
  if(next.length > 2000){
    toast("合并后超过 2000 字，先精简现有内容或改用替换", "warn");
    return false;
  }
  ta.value = next;
  ta.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}

function htmlTextLength(html){
  return String(html || "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").length;
}

/* ==================== 小工具 ==================== */

function panelFor(field){
  var panel = field.querySelector(".ai-field-panel");
  if(!panel){
    panel = document.createElement("div");
    panel.className = "ai-field-panel";
    field.appendChild(panel);
  }
  return panel;
}

function resetBusy(field){
  field.removeAttribute("data-ai-busy");
  var btn = field.querySelector("[data-ai-field-btn]");
  if(btn){ btn.disabled = false; btn.textContent = "AI 生成"; }
  markButtons();
}

function numberLines(items){
  return items.map(function(s, i){ return (i + 1) + ". " + s; }).join("\n");
}

function usageText(u){
  if(!u) return "";
  return (u.totalTokens || 0) + " tokens · " + (u.sourceLabel || "我的额度");
}

function id(x){
  return typeof x === "string" ? document.getElementById(x) : x;
}

function value(x){
  var el = id(x);
  return el ? String(el.value || "").trim() : "";
}

function plain(x, max){
  var el = id(x);
  if(!el) return "";
  /* textarea/input 的 textContent 是初始默认值不是当前输入，必须读 value */
  var raw = (el.tagName === "TEXTAREA" || el.tagName === "INPUT")
    ? String(el.value || "")
    : String(el.innerText || el.textContent || "");
  var t = raw.replace(/\n{2,}/g, "\n").trim();
  return t.length > max ? t.slice(0, max) : t;
}

function text(s){
  return s == null ? "" : String(s).trim();
}

export { initAiFields };
