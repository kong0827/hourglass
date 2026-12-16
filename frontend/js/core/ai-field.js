/* core/ai-field.js · 字段级草稿与新建表单 AI 补全
 *
 * 权限与边界（改之前先读）：
 *   1. 只发送当前表单里的标题与描述；结果只写入表单，不自动保存；
 *   2. 采用、替换、追加都由用户点；生成失败不留下半截内容；
 *   3. 写权限与限流由服务端校验，前端隐藏按钮只是体验优化；
 *   4. 按钮在运行时注入，不改表单模板，避免和正在改抽屉的批次互相踩。
 */
import { API } from "./api.js";
import { aiReqBoxHTML, aiReqValue, bindAiReq } from "./ai-req.js";
import { icon } from "./icons.js";
import { rt } from "./state.js";
import { esc, toast } from "./ui.js";
import { saveShelfDraft, openShelf } from "./ai-trust.js";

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

/* 需求抽屉右上角的 AI 图标与浮层面板：与字段级面板共用配置探测与限流口径，
   区别是所有结果都先回面板，空表直填、已填先 diff */
var dstate = null;
var D_INTENT = "/api/ai/drafts/demand-intent";
var D_QUICK = [
  { k: "fill", n: "一句话填表", h: "项目 / 标题 / 优先级 / 日期" },
  { k: "desc", n: "写需求描述", h: "按标题与项目生成草稿" },
  { k: "accept", n: "补验收标准", h: "成功 / 失败 / 异常" }
];
var D_KIND = ["新功能", "体验优化", "缺陷", "其他"];
var D_LABEL = {
  title: "标题", description: "需求描述", acceptance: "验收标准", itemKind: "需求类型",
  priority: "优先级", expectDate: "期望交付", source: "需求来源", category: "分类"
};

/* 工作项抽屉：同一套浮层面板，只换字段与快捷入口 */
var tstate = null;
var T_INTENT = "/api/ai/drafts/task-intent";
var T_QUICK = [
  { k: "fill", n: "一句话填写", h: "标题 / 描述 / 优先级 / 日期" },
  { k: "desc", n: "写工作项描述", h: "按标题与项目生成草稿" },
  { k: "done", n: "补完成标准", h: "追加到描述末尾" }
];
var T_LABEL = { title: "标题", description: "工作项描述", priority: "优先级", dueDate: "计划完成" };

/* ==================== 初始化 ==================== */

function initAiFields(){
  if(observer) return;
  if(!window.__aiFieldShelfBound){
    window.__aiFieldShelfBound = true;
    window.addEventListener("ds:ai-shelf-insert", onShelfInsert);
  }
  observer = new MutationObserver(scheduleScan);
  observer.observe(document.body, { childList: true, subtree: true });
  layerObserver = new MutationObserver(function(muts){
    for(var i = 0; i < muts.length; i++){
      var t = muts[i].target;
      if(t.id === "dAccept"){ markButtons(); continue; }
      /* 需求弹窗加 open，任务抽屉加 on：两种打开方式都要清掉上一次的结果 */
      var opened = t.classList && (t.classList.contains("open") || t.classList.contains("on"));
      if(opened){
        resetFields(); resetDrawerAis();
        if(t.id === "dlgDemand" || t.id === "taskDrawer" || t.id === "dlgNewReqDoc" || t.id === "dlgVersion" || t.id === "dlgCase") probeConfig();
      }
      else if(t.id === "dlgDemand") resetDemandAi();
      else if(t.id === "taskDrawer") resetTaskAi();
      else if(t.id === "dlgNewReqDoc") resetDrawerAi("doc");
      else if(t.id === "dlgVersion") resetDrawerAi("version");
      else if(t.id === "dlgCase") resetDrawerAi("case");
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
    if(e.target && e.target.getAttribute && e.target.getAttribute("data-demand-input") !== null) updateDemandCount();
    if(e.target && e.target.getAttribute && e.target.getAttribute("data-task-input") !== null) updateTaskCount();
    var daiKind = e.target && e.target.getAttribute && e.target.getAttribute("data-dai-input");
    if(daiKind) updateDaiCount(daiKind);
  }, true);
  document.addEventListener("keydown", function(e){
    if(!e.target) return;
    if(e.target.getAttribute && e.target.getAttribute("data-demand-input") !== null
      && e.key === "Enter" && !e.shiftKey){
      e.preventDefault();
      sendDemandText();
      return;
    }
    if(e.target.getAttribute && e.target.getAttribute("data-task-input") !== null
      && e.key === "Enter" && !e.shiftKey){
      e.preventDefault();
      sendTaskText();
      return;
    }
    var daiInput = e.target.getAttribute && e.target.getAttribute("data-dai-input");
    if(daiInput && e.key === "Enter" && !e.shiftKey){
      e.preventDefault();
      sendDrawerText(daiInput);
      return;
    }
    if(e.key === "Escape" && e.target.closest && e.target.closest(".ai-drawer-pop")){
      var dPop = e.target.closest(".ai-drawer-pop");
      e.preventDefault();
      e.stopPropagation();
      closeDrawerPop(dPop.getAttribute("data-dai-kind"), true);
      return;
    }
    if(e.key === "Escape" && tstate && !tstate.pop.hidden && e.target.closest
      && e.target.closest(".ai-task-pop")){
      e.preventDefault();
      closeTaskPop(true);
      return;
    }
    if(e.key === "Escape" && dstate && !dstate.pop.hidden && e.target.closest
      && !e.target.closest(".ai-task-pop") && e.target.closest(".ai-demand-pop")){
      e.preventDefault();
      closeDemandPop(true);
    }
  }, true);
  scheduleScan();
}

function scheduleScan(){
  if(scanTimer) return;
  scanTimer = setTimeout(function(){
    scanTimer = null;
    scan();
  }, 50);
}

function scan(){
  injectDrawerEntries();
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
  injectDemandEntry();
  injectTaskEntry();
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
  ["dlgDemand", "taskDrawer", "dlgNewReqDoc", "dlgVersion", "dlgCase"].forEach(function(id){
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
  resetDemandAi();
  resetTaskAi();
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
  var entry = document.querySelector("[data-ai-demand-entry]");
  if(entry){
    entry.classList.toggle("is-off", off);
    entry.title = off
      ? "还没有可用的 AI：先在「个人设置 → AI 设置」里配置"
      : "问沙漏：一句话填表、写描述、补验收标准";
    entry.setAttribute("aria-disabled", off ? "true" : "false");
  }
  var taskEntry = document.querySelector("[data-ai-task-entry]");
  if(taskEntry){
    var taskRo = taskReadOnly();
    taskEntry.hidden = taskRo;
    taskEntry.classList.toggle("is-off", off);
    taskEntry.title = off
      ? "还没有可用的 AI：先在「个人设置 → AI 设置」里配置"
      : "问沙漏：一句话填写、写描述、补完成标准";
    taskEntry.setAttribute("aria-disabled", off ? "true" : "false");
  }
  markDrawerEntries();
}

/* ==================== 点击分发 ==================== */

function onClick(e){
  var t = e.target;
  DAI_KINDS.forEach(function(kind){
    var s = daiStates[kind];
    if(s && !s.pop.hidden && !s.applying && t && t.closest
      && !t.closest(".ai-drawer-pop") && !t.closest('[data-ai-drawer-entry="' + kind + '"]')){
      closeDrawerPop(kind);
    }
  });
  if(dstate && !dstate.pop.hidden && !dstate.applying && t && t.closest
    && !t.closest(".ai-task-pop") && !t.closest(".ai-demand-pop") && !t.closest("[data-ai-demand-entry]")){
    closeDemandPop();
  }
  if(tstate && !tstate.pop.hidden && !tstate.applying && t && t.closest
    && !t.closest(".ai-task-pop") && !t.closest("[data-ai-task-entry]")){
    closeTaskPop();
  }
  var shelfBtn = t && t.closest && t.closest("[data-ai-shelf-open]");
  if(shelfBtn){
    e.preventDefault();
    e.stopPropagation();
    openShelfForCurrent();
    return;
  }
  var dentry = t && t.closest && t.closest("[data-ai-drawer-entry]");
  if(dentry){
    e.preventDefault();
    e.stopPropagation();
    toggleDrawerPop(dentry.getAttribute("data-ai-drawer-entry"));
    return;
  }
  var dclose = t && t.closest && t.closest("[data-dai-close]");
  if(dclose){
    e.preventDefault();
    e.stopPropagation();
    var dcloseKind = dclose.closest(".ai-drawer-pop").getAttribute("data-dai-kind");
    closeDrawerPop(dcloseKind, true);
    return;
  }
  var dquick = t && t.closest && t.closest("[data-dai-quick]");
  if(dquick){
    var dquickKind = dquick.closest(".ai-drawer-pop").getAttribute("data-dai-kind");
    var dquickKey = dquick.getAttribute("data-dai-quick");
    if(!dquickKey) return;
    e.preventDefault();
    e.stopPropagation();
    runDrawerQuick(dquickKind, dquickKey);
    return;
  }
  var dsend = t && t.closest && t.closest("[data-dai-send]");
  if(dsend){
    e.preventDefault();
    e.stopPropagation();
    sendDrawerText(dsend.closest(".ai-drawer-pop").getAttribute("data-dai-kind"));
    return;
  }
  var dact = t && t.closest && t.closest("[data-dai-act]");
  if(dact){
    e.preventDefault();
    e.stopPropagation();
    onDrawerAct(dact);
    return;
  }
  var tentry = t && t.closest && t.closest("[data-ai-task-entry]");
  if(tentry){
    e.preventDefault();
    e.stopPropagation();
    toggleTaskPop();
    return;
  }
  var tclose = t && t.closest && t.closest("[data-task-close]");
  if(tclose){
    e.preventDefault();
    e.stopPropagation();
    closeTaskPop(true);
    return;
  }
  var tquick = t && t.closest && t.closest("[data-task-quick]");
  if(tquick){
    e.preventDefault();
    e.stopPropagation();
    runTaskQuick(tquick.getAttribute("data-task-quick"));
    return;
  }
  var tsend = t && t.closest && t.closest("[data-task-send]");
  if(tsend){
    e.preventDefault();
    e.stopPropagation();
    sendTaskText();
    return;
  }
  var tact = t && t.closest && t.closest("[data-task-act]");
  if(tact){
    e.preventDefault();
    e.stopPropagation();
    onTaskAct(tact);
    return;
  }
  var dentry = t && t.closest && t.closest("[data-ai-demand-entry]");
  if(dentry){
    e.preventDefault();
    e.stopPropagation();
    toggleDemandPop();
    return;
  }
  var dclose = t && t.closest && t.closest("[data-demand-close]");
  if(dclose){
    e.preventDefault();
    e.stopPropagation();
    closeDemandPop(true);
    return;
  }
  var dquick = t && t.closest && t.closest("[data-demand-quick]");
  if(dquick){
    e.preventDefault();
    e.stopPropagation();
    runDemandQuick(dquick.getAttribute("data-demand-quick"));
    return;
  }
  var dsend = t && t.closest && t.closest("[data-demand-send]");
  if(dsend){
    e.preventDefault();
    e.stopPropagation();
    sendDemandText();
    return;
  }
  var dact = t && t.closest && t.closest("[data-demand-act]");
  if(dact){
    e.preventDefault();
    e.stopPropagation();
    onDemandAct(dact);
    return;
  }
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
  /* 从按钮重新发起视为新一轮：不沿用上一次的补充要求 */
  field.__aiInstruction = "";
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
  var requirement = field.__aiInstruction || "";
  if(requirement) payload = Object.assign({}, payload, { instruction: requirement });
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
    + '<div class="ai-field-req" data-ai-field-req></div>'
    + '<div class="ai-field-acts">' + actions(kind) + '</div>'
    + '<p class="ai-field-tip">条目可以直接改、删或再加一条，采用时以面板里的内容为准；仍需你点保存。</p>';
  renderFieldReq(field, kind, panel);
  saveFieldShelf(kind, panel, items.map(function(s, i){ return (i + 1) + ". " + s; }).join("\n"),
    (payload && payload.title) || "", "field", "ai-field:" + kind);
}

/* 补充要求：只调整条目的角度、数量与措辞；留空即原样重跑 */
function renderFieldReq(field, kind, panel){
  var root = panel.querySelector("[data-ai-field-req]");
  if(!root) return;
  root.innerHTML = aiReqBoxHTML(field.__aiInstruction || "", {
    chips: ["更具体、可核对", "控制在 5 条以内", "补齐异常与边界", "去掉主观描述"],
    hint: "留空即原样重跑 · Enter 提交",
    placeholder: "例如：每条都要能判断通过/不通过"
  });
  bindAiReq(root, function(v){
    field.__aiInstruction = v;
    runRequest(field, kind, collect(kind));
  });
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
    + '<button class="btn sm ghost" type="button" data-ai-shelf-open title="查看已保存的 AI 草稿">草稿架</button>'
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
    var reqRoot = panel.querySelector("[data-ai-field-req]");
    if(reqRoot) field.__aiInstruction = aiReqValue(reqRoot);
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
  markShelfAdopted(panel);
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
  /* 从按钮重新发起视为新一轮：不沿用上一次的补充要求 */
  ctx.host.__aiFormInstruction = "";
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
      existingReproSteps: ctx.existingReproSteps,
      instruction: ctx.host.__aiFormInstruction || null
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
    + '<div class="ai-field-req" data-ai-form-req></div>'
    + '<div class="ai-field-acts"><button class="btn sm primary" type="button" data-ai-form-act="all">采用空字段</button>'
      + '<button class="btn sm ghost" type="button" data-ai-form-act="again">重新生成</button>'
      + '<button class="btn sm ghost" type="button" data-ai-shelf-open title="查看已保存的 AI 草稿">草稿架</button>'
      + '<button class="btn sm ghost" type="button" data-ai-form-act="close">关闭</button></div>'
    + '<p class="ai-field-tip">草稿可以直接修改；采用只写入当前表单，仍需你点保存。</p>';
  renderFormReq(panel, ctx);
  filled.forEach(function(f){
    var fm = formFields(ctx.entityType).filter(function(x){ return x.key === f.key; })[0] || f;
    saveFieldShelf(ctx.mode === "demand" ? "acceptance" : "task", panel, res[f.key],
      ctx.title || "", "form", "ai-form:" + fm.target);
  });
}

/* 补充要求：只调整字段写法与重点；留空即原样重跑 */
function renderFormReq(panel, ctx){
  var root = panel.querySelector("[data-ai-form-req]");
  if(!root) return;
  root.innerHTML = aiReqBoxHTML(ctx.host.__aiFormInstruction || "", {
    chips: ["描述更具体", "补齐异常与边界", "验收标准可核对", "去掉主观描述"],
    hint: "留空即原样重跑 · Enter 提交",
    placeholder: "例如：验收标准每条都要能判断通过/不通过"
  });
  bindAiReq(root, function(v){
    ctx.host.__aiFormInstruction = v;
    runFormRequest(ctx);
  });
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
    if(ctx){
      var reqRoot = panel.querySelector("[data-ai-form-req]");
      if(reqRoot) ctx.host.__aiFormInstruction = aiReqValue(reqRoot);
      runFormRequest(ctx);
    }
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
    if(applied){ markShelfAdopted(panel); toast("已写入 " + applied + " 个空字段，记得保存", "fs"); }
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
      markShelfAdopted(panel);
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

/* ==================== 需求抽屉 AI 面板 ====================
   入口是抽屉右上角一个图标，默认收起；面板浮在表单上，不挤压主体。
   一句话解析与快捷生成都只回草稿：空表单直接填，已填内容先给旧值→新值确认。
   权限与限流仍由服务端判定，这里只做体验。 */

function injectDemandEntry(){
  var dlg = id("dlgDemand");
  var head = dlg && dlg.querySelector(".panel-head");
  if(!head) return;
  head.classList.add("ai-demand-host");
  if(head.querySelector("[data-ai-demand-entry]")) return;
  var entry = document.createElement("button");
  entry.type = "button";
  entry.className = "ai-demand-entry";
  entry.setAttribute("data-ai-demand-entry", "1");
  entry.setAttribute("aria-label", "问沙漏");
  entry.setAttribute("aria-haspopup", "dialog");
  entry.setAttribute("aria-expanded", "false");
  entry.title = "问沙漏：一句话填表、写描述、补验收标准";
  entry.innerHTML = icon("ai", 16);
  var close = head.querySelector("#dlgDemandX");
  head.insertBefore(entry, close || null);
}

function demandAiState(){
  var dlg = id("dlgDemand");
  var head = dlg && dlg.querySelector(".panel-head");
  if(!head) return null;
  if(dstate && document.body.contains(dstate.pop) && dstate.pop.parentNode === dlg) return dstate;
  /* 面板挂在弹层上而不是表单里：侧滑表单的 .sheet / .sheet-body 都有滚动，绝对定位会被裁掉 */
  var pop = dlg.querySelector(".ai-demand-pop");
  if(!pop){
    pop = document.createElement("div");
    pop.className = "ai-demand-pop";
    pop.hidden = true;
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "问沙漏");
    pop.innerHTML = demandPopHTML();
    dlg.appendChild(pop);
  }
  dstate = {
    pop: pop,
    chat: pop.querySelector("[data-demand-chat]"),
    input: pop.querySelector("[data-demand-input]"),
    send: pop.querySelector("[data-demand-send]"),
    status: pop.querySelector("[data-demand-status]"),
    quick: pop.querySelector("[data-demand-quick]"),
    seq: dstate ? dstate.seq : 0,
    busy: false, pending: null, last: null, applying: false
  };
  return dstate;
}

function demandPopHTML(){
  var quick = D_QUICK.map(function(q){
    return '<button type="button" class="ai-demand-chip" data-demand-quick="' + q.k
      + '" title="' + esc(q.h) + '"><b>' + esc(q.n) + '</b><span>' + esc(q.h) + '</span></button>';
  }).join("");
  return '<div class="ai-demand-pop-head">'
    + '<span class="ai-demand-brand">' + icon("ai", 15) + '问沙漏</span>'
    + '<span class="ai-demand-status" data-demand-status aria-live="polite"></span>'
    + '<button class="ai-ctx-link" type="button" data-ai-shelf-open title="查看已保存的 AI 草稿">草稿架</button>'
    + '<button class="icon-btn sm" type="button" data-demand-close aria-label="收起">'
    + '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>'
    + '</button></div>'
    + '<div class="ai-demand-quick" data-demand-quick>' + quick + '</div>'
    + '<div class="ai-demand-chat" data-demand-chat aria-live="polite"></div>'
    + '<div class="ai-demand-compose">'
    + '<textarea rows="2" maxlength="500" data-demand-input aria-label="一句话需求"'
    + ' placeholder="一句话说明要什么，例如：给财务做一个扫码登录，P1，月底前上线"></textarea>'
    + '<div class="ai-demand-compose-foot"><span class="ai-demand-count" data-demand-count>0/500</span>'
    + '<button class="btn sm primary" type="button" data-demand-send>发送</button></div>'
    + '</div>'
    + '<p class="ai-demand-tip">AI 只填写表单，不会保存；已填内容会先对比再写入。</p>';
}

function toggleDemandPop(){
  var st = demandAiState();
  if(!st) return;
  if(st.pop.hidden) openDemandPop(); else closeDemandPop();
}

function openDemandPop(){
  var st = demandAiState();
  if(!st) return;
  st.pop.hidden = false;
  var entry = document.querySelector("[data-ai-demand-entry]");
  if(entry) entry.setAttribute("aria-expanded", "true");
  updateDemandCount();
  try{ st.input.focus(); }catch(e){ /* noop */ }
}

function closeDemandPop(focusEntry){
  if(!dstate) return;
  dstate.pop.hidden = true;
  var entry = document.querySelector("[data-ai-demand-entry]");
  if(entry){
    entry.setAttribute("aria-expanded", "false");
    if(focusEntry){ try{ entry.focus(); }catch(e){ /* noop */ } }
  }
}

function resetDemandAi(){
  if(!dstate) return;
  dstate.seq++;
  dstate.pending = null;
  dstate.last = null;
  dstate.chat.innerHTML = "";
  dstate.input.value = "";
  updateDemandCount();
  demandSetBusy(false);
  closeDemandPop();
}

function updateDemandCount(){
  if(!dstate || !dstate.input) return;
  var el = dstate.pop.querySelector("[data-demand-count]");
  if(el) el.textContent = String(dstate.input.value || "").length + "/500";
}

function demandSetBusy(b){
  if(!dstate) return;
  dstate.busy = !!b;
  dstate.pop.classList.toggle("is-busy", !!b);
  dstate.status.textContent = b ? "思考中…" : "";
  dstate.send.disabled = !!b;
  dstate.quick.querySelectorAll("button").forEach(function(btn){ btn.disabled = !!b; });
}

function drawerPushMsg(st, html, user){
  if(!st) return null;
  var el = document.createElement("div");
  el.className = "ai-demand-msg " + (user ? "is-user" : "is-ai");
  el.innerHTML = html;
  st.chat.appendChild(el);
  var card = el.querySelector("[data-demand-card],[data-task-card],[data-dai-card]");
  if(card){
    /* 差异卡常比聊天区高：对齐卡片顶部，否则一眼看到的是脚注和末尾字段 */
    var chat = st.chat;
    var top = chat.scrollTop + card.getBoundingClientRect().top - chat.getBoundingClientRect().top - 8;
    chat.scrollTop = Math.max(0, Math.min(top, chat.scrollHeight - chat.clientHeight));
  }else{
    st.chat.scrollTop = st.chat.scrollHeight;
  }
  return el;
}

function demandPushMsg(html, user){
  return drawerPushMsg(demandAiState(), html, user);
}

function demandPushUser(t){ return demandPushMsg(demandBubble(t), true); }
function demandPushAi(html){ return demandPushMsg(html, false); }

function demandBubble(t){
  return '<div class="ai-demand-bubble">' + esc(t) + '</div>';
}

function demandLoading(t){
  return demandPushAi('<div class="ai-demand-loading"><i></i>' + esc(t || "正在解析…") + '</div>');
}

function clearDemandCards(){
  if(!dstate) return;
  dstate.chat.querySelectorAll("[data-demand-card]").forEach(function(c){ c.remove(); });
  dstate.pending = null;
}

function demandCanRun(){
  var st = demandAiState();
  if(!st) return null;
  if(st.busy) return null;
  if(!value("dReq")){
    toast("先选择所属项目，再让 AI 填写", "warn");
    return null;
  }
  return st;
}

function demandRun(opts){
  var st = demandCanRun();
  if(!st) return;
  clearDemandCards();
  if(opts.user) demandPushUser(opts.user);
  var loading = demandLoading(opts.loading);
  st.last = opts.retry || null;
  demandSetBusy(true);
  var seq = ++st.seq;
  probeConfig().then(function(ready){
    if(seq !== st.seq) return null;
    if(ready === false){
      loading.remove();
      demandPushAi(demandNotReadyHTML());
      return null;
    }
    return opts.request().then(function(res){
      if(seq !== st.seq) return;
      loading.remove();
      opts.onResult(res);
    }).catch(function(ex){
      if(seq !== st.seq) return;
      loading.remove();
      demandPushAi(demandErrorHTML(ex));
    });
  }).then(function(){
    if(seq === st.seq) demandSetBusy(false);
  });
}

function demandErrorHTML(ex){
  var msg = (ex && ex.message) || "生成失败，请稍后重试";
  var link = /配置|AI|Key|密钥|模型|额度/.test(msg)
    ? ' <a href="#/profile" target="_blank" rel="noopener">去 AI 设置</a>' : "";
  return '<div class="ai-demand-bubble is-error">' + esc(msg) + link
    + '<div class="ai-demand-mini-acts"><button type="button" class="link-btn" data-demand-act="retry">重试</button></div></div>';
}

function demandNotReadyHTML(){
  return '<div class="ai-demand-bubble is-error">'
    + esc(cfgStatus || "请先在「个人设置 → AI 设置」里配置模型与 Key，或联系平台管理员开通团队 AI。")
    + '<a href="#/profile" target="_blank" rel="noopener">去 AI 设置</a></div>';
}

function sendDemandText(){
  var st = demandCanRun();
  if(!st) return;
  var txt = String(st.input.value || "").trim();
  if(!txt){
    toast("先一句话描述需求", "warn");
    try{ st.input.focus(); }catch(e){ /* noop */ }
    return;
  }
  runDemandIntent(txt);
}

function runDemandIntent(txt){
  var st = demandCanRun();
  if(!st) return;
  var projectId = value("dReq");
  var payload = {
    projectId: projectId,
    text: txt,
    title: value("dTitle"),
    description: plain(demandDescEditable(), 2000),
    acceptText: value("dAccept"),
    itemKind: value("dKind"),
    priority: demandPriority(),
    expectDate: value("dExpect"),
    source: value("dSource"),
    categoryName: demandCategoryName().slice(0, 40)
  };
  var blank = demandFormBlank();
  st.input.value = "";
  updateDemandCount();
  demandRun({
    user: txt,
    loading: "正在解析这句话…",
    retry: function(){ runDemandIntent(txt); },
    request: function(){ return API.post(D_INTENT, payload); },
    onResult: function(res){
      if(res && res.note) demandPushAi(demandBubble(res.note));
      var parsed = demandIntentChanges(res);
      demandPresent(parsed.changes, blank, parsed.locked);
    }
  });
}

function demandIntentChanges(res){
  var out = [], locked = [];
  if(!res) return { changes: out, locked: locked };
  addDemandChange(out, locked, "title", res.title);
  addDemandChange(out, locked, "description", res.description);
  addDemandChange(out, locked, "acceptance", res.acceptance);
  addDemandChange(out, locked, "itemKind", res.itemKind, function(v){ return D_KIND.indexOf(v) >= 0; });
  addDemandChange(out, locked, "priority", res.priority, function(v){ return /^P[0-3]$/.test(v); });
  addDemandChange(out, locked, "expectDate", res.expectDate, isIsoDate);
  addDemandChange(out, locked, "source", res.source);
  if(res.categoryId && demandCategoryOption(res.categoryId)){
    addDemandChange(out, locked, "category", res.categoryId);
  }
  return { changes: out, locked: locked };
}

function addDemandChange(out, locked, key, next, valid){
  next = text(next);
  if(!next) return;
  if(valid && !valid(next)) return;
  if(key === "title" || key === "source" || key === "description" || key === "acceptance"){
    var limit = key === "source" ? 40 : (key === "title" ? 80 : 2000);
    if(next.length > limit) next = next.slice(0, limit);
  }
  if(demandFieldLocked(key)){
    if(locked && locked.indexOf(D_LABEL[key]) < 0) locked.push(D_LABEL[key]);
    return;
  }
  var old = demandValue(key);
  if(text(old) === next) return;
  out.push({ key: key, label: D_LABEL[key], old: demandDisplay(key), next: next, snap: null });
}

function demandPresent(changes, direct, locked){
  if(!changes || !changes.length){
    demandPushAi(demandBubble("和现在的内容一致，没有要改的地方。"));
    if(locked && locked.length) demandPushAi(demandBubble("这些字段当前已锁定，未写入：" + locked.join("、")));
    return;
  }
  var shelfPanel = (dstate && (dstate.__shelfPanel || (dstate.__shelfPanel = {}))) || null;
  if(shelfPanel) saveFieldShelf("demand", shelfPanel, intentDraftText(changes), value("dTitle"), "demand", "ai-intent:demand");
  if(direct){
    var applied = [];
    changes.forEach(function(ch){
      ch.snap = demandSnapshot(ch.key);
      if(applyDemandChange(ch)){ applied.push(ch); flashDemandField(ch.key); }
    });
    if(!applied.length){
      demandPushAi(demandBubble("这些字段暂时写不进去，稍后再试。"));
      return;
    }
    if(dstate) dstate.pending = { mode: "applied", changes: applied };
    if(shelfPanel) markShelfAdopted(shelfPanel);
    demandPushAi(demandCardHTML(applied, "applied"));
    toast("已按 AI 填写 " + applied.length + " 项，记得保存", "fs");
  }else{
    if(dstate) dstate.pending = { mode: "diff", changes: changes };
    demandPushAi(demandCardHTML(changes, "diff"));
  }
  if(locked && locked.length) demandPushAi(demandBubble("这些字段当前已锁定，未写入：" + locked.join("、")));
}

function drawerCardHTML(changes, mode, attr){
  var a = attr || "demand";
  var rows = changes.map(function(ch){
    var nextShow = ch.nextText || ch.next;
    return '<div class="ai-demand-row" data-' + a + '-row="' + ch.key + '">'
      + '<div class="ai-demand-row-head"><span class="lab">' + esc(ch.label) + '</span>'
      + (mode === "applied"
          ? '<button type="button" class="link-btn" data-' + a + '-act="undo-one" data-' + a + '-key="' + ch.key + '">撤销</button>'
          : "")
      + '</div>'
      + (mode === "diff"
          ? '<div class="ai-demand-old" title="' + esc(ch.old) + '">' + esc(demandShort(ch.old, 90) || "空") + '</div>'
          : "")
      + '<div class="ai-demand-new" title="' + esc(nextShow) + '">' + esc(demandShort(nextShow, 180)) + '</div>'
      + '</div>';
  }).join("");
  var foot = mode === "diff"
    ? '<div class="ai-demand-card-foot"><span class="note">确认后写入表单，不会自动保存</span>'
      + '<button class="btn sm primary" type="button" data-' + a + '-act="apply">确认写入</button>'
      + '<button class="btn sm ghost" type="button" data-' + a + '-act="discard">取消</button></div>'
    : '<div class="ai-demand-card-foot"><span class="note">已写入表单，仍需点「保存 / 提交评审」</span>'
      + '<button class="btn sm" type="button" data-' + a + '-act="undo-all">全部撤销</button></div>';
  return '<div class="ai-demand-card" data-' + a + '-card data-mode="' + mode + '">'
    + '<div class="ai-demand-card-head"><b>'
    + (mode === "diff" ? "和现有内容有差异" : "已填写 " + changes.length + " 项")
    + '</b><span>' + (mode === "diff" ? "确认前不会覆盖" : "可逐项撤销") + '</span></div>'
    + rows + foot + '</div>';
}

function demandCardHTML(changes, mode){
  return drawerCardHTML(changes, mode, "demand");
}

function demandShort(s, n){
  var t = String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n) + "…" : t;
}

function onDemandAct(btn){
  var act = btn.getAttribute("data-demand-act");
  var st = dstate;
  if(!st) return;
  if(act === "retry"){
    if(typeof st.last === "function") st.last();
    return;
  }
  var pending = st.pending;
  if(!pending) return;
  if(act === "discard"){
    st.pending = null;
    var card = btn.closest("[data-demand-card]");
    if(card) card.remove();
    demandPushAi(demandBubble("已取消，没有写入。"));
    return;
  }
  if(act === "apply"){
    var applied = [], failed = [];
    pending.changes.forEach(function(ch){
      ch.snap = demandSnapshot(ch.key);
      if(applyDemandChange(ch)){ applied.push(ch); flashDemandField(ch.key); }
      else failed.push(ch.label);
    });
    if(!applied.length){
      demandPushAi(demandBubble("没有写入成功，稍后再试或先进入描述编辑态。"));
      return;
    }
    pending.mode = "applied";
    pending.changes = applied;
    if(st.__shelfPanel) markShelfAdopted(st.__shelfPanel);
    var oldCard = btn.closest("[data-demand-card]");
    if(oldCard){
      var wrap = document.createElement("div");
      wrap.innerHTML = demandCardHTML(applied, "applied");
      oldCard.parentNode.replaceChild(wrap.firstChild, oldCard);
    }
    toast("已写入 " + applied.length + " 项，记得保存", "fs");
    if(failed.length) demandPushAi(demandBubble("未写入：" + failed.join("、")));
    return;
  }
  if(act === "undo-all"){
    pending.changes.forEach(restoreDemandChange);
    st.pending = null;
    var allCard = btn.closest("[data-demand-card]");
    if(allCard) allCard.remove();
    demandPushAi(demandBubble("已撤销 AI 的填写。"));
    return;
  }
  if(act === "undo-one"){
    var key = btn.getAttribute("data-demand-key");
    var ch = null;
    pending.changes.forEach(function(x){ if(x.key === key) ch = x; });
    if(!ch) return;
    restoreDemandChange(ch);
    pending.changes = pending.changes.filter(function(x){ return x.key !== key; });
    var row = btn.closest("[data-demand-row]");
    if(row) row.remove();
    if(!pending.changes.length){
      st.pending = null;
      var oneCard = btn.closest("[data-demand-card]");
      if(oneCard) oneCard.remove();
      demandPushAi(demandBubble("已撤销 AI 的填写。"));
    }
  }
}

function runDemandQuick(kind){
  var st = demandCanRun();
  if(!st) return;
  if(kind === "fill"){
    var typed = String(st.input.value || "").trim();
    if(typed){ runDemandIntent(typed); return; }
    var title = value("dTitle");
    if(title){ runDemandIntent(title); return; }
    toast("先一句话描述需求，或写上标题", "warn");
    try{ st.input.focus(); }catch(e){ /* noop */ }
    return;
  }
  if(kind === "desc"){ runDemandDesc(); return; }
  if(kind === "accept"){ runDemandAccept(); }
}

function runDemandDesc(){
  var st = demandCanRun();
  if(!st) return;
  var title = value("dTitle");
  if(!title){
    toast("先填写需求标题，再让 AI 写描述", "warn");
    focusDemandField("dTitle");
    return;
  }
  var projectId = value("dReq");
  var desc = plain(demandDescEditable(), 2000);
  demandRun({
    user: "按当前标题与项目写需求描述",
    loading: "正在生成需求描述…",
    retry: runDemandDesc,
    request: function(){
      return API.post(FORM.endpoint, {
        projectId: projectId, entityType: "demand", title: title,
        description: desc, existingDescription: desc,
        existingAcceptance: value("dAccept"), existingReproSteps: ""
      });
    },
    onResult: function(res){
      if(res && res.note) demandPushAi(demandBubble(res.note));
      var next = text(res && res.description);
      if(!next){
        demandPushAi(demandBubble("这次没有生成描述，可以补充一点背景再试。"));
        return;
      }
      demandPresent([{ key: "description", label: D_LABEL.description, old: desc, next: next, snap: null }], !desc);
    }
  });
}

function runDemandAccept(){
  var st = demandCanRun();
  if(!st) return;
  var title = value("dTitle");
  if(!title){
    toast("先填写需求标题，再让 AI 补验收标准", "warn");
    focusDemandField("dTitle");
    return;
  }
  var projectId = value("dReq");
  var desc = plain(demandDescEditable(), 2000);
  var oldAccept = value("dAccept");
  demandRun({
    user: "补几条可核对的验收标准",
    loading: "正在生成验收标准…",
    retry: runDemandAccept,
    request: function(){
      return API.post(DRAFT.acceptance.endpoint, {
        projectId: projectId, title: title, description: desc, existing: oldAccept.slice(0, 2000)
      });
    },
    onResult: function(res){
      if(res && res.note) demandPushAi(demandBubble(res.note));
      var items = (res && res.items) || [];
      if(!items.length){
        demandPushAi(demandBubble("这次没有生成验收标准，可以补充一点背景再试。"));
        return;
      }
      var next = items.map(function(s, i){ return (i + 1) + ". " + s; }).join("\n");
      demandPresent([{ key: "acceptance", label: D_LABEL.acceptance, old: oldAccept, next: next, snap: null }], !oldAccept);
    }
  });
}

function demandFieldLocked(key){
  if(key === "title") return !!(id("dTitle") && id("dTitle").disabled);
  if(key === "description") return !demandDescEditable();
  if(key === "acceptance") return !!(id("dAccept") && id("dAccept").disabled);
  if(key === "itemKind") return !!(id("dKind") && id("dKind").disabled);
  if(key === "priority"){
    var seg = id("segDemandPri");
    var btn = seg && seg.querySelector("[data-dpri]");
    return !btn || !!btn.disabled;
  }
  if(key === "expectDate") return !!(id("dExpect") && id("dExpect").disabled);
  if(key === "source") return !!(id("dSource") && id("dSource").disabled);
  if(key === "category") return !!(id("dCategory") && id("dCategory").disabled);
  return false;
}

function demandValue(key){
  if(key === "description") return plain(demandDescEditable(), 2000);
  if(key === "priority") return demandPriority();
  if(key === "category"){
    var sel = id("dCategory");
    return sel ? String(sel.value || "") : "";
  }
  var map = { title: "dTitle", acceptance: "dAccept", itemKind: "dKind", expectDate: "dExpect", source: "dSource" };
  return value(map[key]);
}

function demandDisplay(key){
  if(key === "category"){
    var sel = id("dCategory");
    if(!sel || !sel.value) return "未分类";
    var opt = sel.options[sel.selectedIndex];
    return opt ? String(opt.textContent || "").trim() : "";
  }
  return demandValue(key);
}

function demandPriority(){
  var seg = id("segDemandPri");
  if(seg){
    var pressed = seg.querySelector('[data-dpri][aria-pressed="true"]');
    if(pressed) return pressed.getAttribute("data-dpri");
    var codes = ["P0", "P1", "P2", "P3"];
    for(var i = 0; i < codes.length; i++){
      var b = seg.querySelector('[data-dpri="' + codes[i] + '"]');
      if(b && new RegExp("(^|\\s)" + codes[i].toLowerCase() + "(\\s|$)").test(b.className)) return codes[i];
    }
  }
  return "P2";
}

function demandCategoryName(){
  var sel = id("dCategory");
  if(!sel || !sel.value) return "";
  var opt = sel.options[sel.selectedIndex];
  return opt ? String(opt.textContent || "").trim() : "";
}

function demandCategoryOption(catId){
  var sel = id("dCategory");
  if(!sel) return null;
  for(var i = 0; i < sel.options.length; i++){
    if(sel.options[i].value === catId) return sel.options[i];
  }
  return null;
}

function demandFormBlank(){
  return !value("dTitle")
    && !plain(demandDescEditable(), 1)
    && !value("dAccept")
    && !value("dSource")
    && !value("dProposed")
    && !value("dExpect");
}

function isIsoDate(v){
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if(!m) return false;
  var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if(y < 2000 || y > 2100) return false;
  var dt = new Date(y, mo - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d;
}

function demandSnapshot(key){
  if(key === "description") return demandDescSnapshot();
  return demandValue(key);
}

function demandDescSnapshot(){
  var ed = demandDescEditable();
  if(!ed) return null;
  return ed.tagName === "TEXTAREA"
    ? { tag: "TEXTAREA", value: String(ed.value || ""), html: "" }
    : { tag: "DIV", value: "", html: ed.innerHTML || "" };
}

function applyDemandChange(ch){
  if(!ch) return false;
  if(ch.key === "description"){
    if(!writeDescription({ mode: "demand" }, ch.next, "replace")) return false;
  }else if(ch.key === "priority"){
    if(!demandSetPriority(ch.next)) return false;
  }else if(ch.key === "category"){
    if(!demandCategoryOption(ch.next)) return false;
    setDemandValue(id("dCategory"), ch.next);
  }else{
    var map = { title: "dTitle", acceptance: "dAccept", itemKind: "dKind", expectDate: "dExpect", source: "dSource" };
    var el = id(map[ch.key]);
    if(!el) return false;
    setDemandValue(el, ch.next);
  }
  if(ch.key === "title"){
    var field = id("fDemandTitle");
    if(field) field.classList.remove("invalid");
  }
  return true;
}

function restoreDemandChange(ch){
  if(!ch) return;
  if(ch.key === "description"){
    demandRestoreDesc(ch.snap);
  }else if(ch.key === "priority"){
    demandSetPriority(ch.snap || "P2");
  }else{
    var map = { title: "dTitle", acceptance: "dAccept", itemKind: "dKind", expectDate: "dExpect", source: "dSource", category: "dCategory" };
    setDemandValue(id(map[ch.key]), ch.snap == null ? "" : ch.snap);
  }
  flashDemandField(ch.key);
}

function demandRestoreDesc(snap){
  var ed = demandDescEditable();
  if(!ed || !snap) return;
  if(ed.tagName === "TEXTAREA"){
    ed.value = snap.value;
  }else{
    ed.focus();
    var ok = false;
    try{
      var sel = window.getSelection();
      var range = document.createRange();
      range.selectNodeContents(ed);
      sel.removeAllRanges();
      sel.addRange(range);
      ok = document.execCommand("insertHTML", false, snap.html || "");
    }catch(e){ ok = false; }
    if(!ok) ed.innerHTML = snap.html || "";
  }
  ed.dispatchEvent(new Event("input", { bubbles: true }));
}

function setDemandValue(el, v){
  if(!el) return;
  el.value = v;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function demandSetPriority(code){
  var seg = id("segDemandPri");
  var btn = seg && seg.querySelector('[data-dpri="' + code + '"]');
  if(!btn || btn.disabled) return false;
  /* 点击会触发表单自己的分段控件监听；标记一下，避免被当成“点了面板外”而收起 */
  if(dstate) dstate.applying = true;
  try{ btn.click(); }
  catch(e){ return false; }
  finally{ if(dstate) dstate.applying = false; }
  return true;
}

function flashDemandField(key){
  var map = { title: "dTitle", acceptance: "dAccept", itemKind: "dKind", expectDate: "dExpect",
    source: "dSource", category: "dCategory", priority: "segDemandPri" };
  var el = key === "description" ? demandDescEditable() : id(map[key]);
  var box = el && el.closest ? el.closest(".field") : null;
  if(!box) return;
  box.classList.remove("ai-demand-flash");
  void box.offsetWidth;
  box.classList.add("ai-demand-flash");
  setTimeout(function(){ box.classList.remove("ai-demand-flash"); }, 1400);
}

function focusDemandField(idName){
  var el = id(idName);
  if(!el || el.disabled) return;
  try{ el.focus(); }catch(e){ /* noop */ }
  var box = el.closest && el.closest(".field");
  if(box){
    box.classList.add("invalid");
    setTimeout(function(){ box.classList.remove("invalid"); }, 1600);
  }
}

/* ==================== 工作项抽屉 AI 面板 ====================
   和需求抽屉同一套浮层：入口在头部工具区（关闭按钮左侧），默认收起。
   面板挂在抽屉层上，避免被表单滚动区裁掉。空表单直接填，已填先 diff。 */

function injectTaskEntry(){
  var layer = id("taskDrawer");
  var head = layer && layer.querySelector(".drawer-head .head-tools");
  if(!head) return;
  if(head.querySelector("[data-ai-task-entry]")) return;
  var entry = document.createElement("button");
  entry.type = "button";
  entry.className = "ai-demand-entry";
  entry.setAttribute("data-ai-task-entry", "1");
  entry.setAttribute("aria-label", "问沙漏");
  entry.setAttribute("aria-haspopup", "dialog");
  entry.setAttribute("aria-expanded", "false");
  entry.title = "问沙漏：一句话填写、写描述、补完成标准";
  entry.innerHTML = icon("ai", 16);
  var close = head.querySelector("#btnCloseTask");
  head.insertBefore(entry, close || null);
}

function taskReadOnly(){
  var layer = id("taskDrawer");
  var drawer = layer && layer.querySelector(".drawer");
  return !!(drawer && drawer.classList.contains("readonly"));
}

function taskAiState(){
  var layer = id("taskDrawer");
  if(!layer) return null;
  if(tstate && document.body.contains(tstate.pop) && tstate.pop.parentNode === layer) return tstate;
  var pop = layer.querySelector(".ai-task-pop");
  if(!pop){
    pop = document.createElement("div");
    pop.className = "ai-demand-pop ai-task-pop";
    pop.hidden = true;
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "问沙漏");
    pop.innerHTML = taskPopHTML();
    layer.appendChild(pop);
  }
  tstate = {
    pop: pop,
    chat: pop.querySelector("[data-task-chat]"),
    input: pop.querySelector("[data-task-input]"),
    send: pop.querySelector("[data-task-send]"),
    status: pop.querySelector("[data-task-status]"),
    quick: pop.querySelector("[data-task-quick]"),
    seq: tstate ? tstate.seq : 0,
    busy: false, pending: null, last: null, applying: false
  };
  return tstate;
}

function taskPopHTML(){
  var quick = T_QUICK.map(function(q){
    return '<button type="button" class="ai-demand-chip" data-task-quick="' + q.k
      + '" title="' + esc(q.h) + '"><b>' + esc(q.n) + '</b><span>' + esc(q.h) + '</span></button>';
  }).join("");
  return '<div class="ai-demand-pop-head">'
    + '<span class="ai-demand-brand">' + icon("ai", 15) + '问沙漏</span>'
    + '<span class="ai-demand-status" data-task-status aria-live="polite"></span>'
    + '<button class="ai-ctx-link" type="button" data-ai-shelf-open title="查看已保存的 AI 草稿">草稿架</button>'
    + '<button class="icon-btn sm" type="button" data-task-close aria-label="收起">'
    + '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>'
    + '</button></div>'
    + '<div class="ai-demand-quick" data-task-quick>' + quick + '</div>'
    + '<div class="ai-demand-chat" data-task-chat aria-live="polite"></div>'
    + '<div class="ai-demand-compose">'
    + '<textarea rows="2" maxlength="500" data-task-input aria-label="一句话工作项"'
    + ' placeholder="一句话描述工作项，例如：修复登录超时，P1，2026-12-31 前完成"></textarea>'
    + '<div class="ai-demand-compose-foot"><span class="ai-demand-count" data-task-count>0/500</span>'
    + '<button class="btn sm primary" type="button" data-task-send>发送</button></div>'
    + '</div>'
    + '<p class="ai-demand-tip">AI 只填写表单，不会保存；已填内容会先对比再写入。</p>';
}

function toggleTaskPop(){
  var st = taskAiState();
  if(!st) return;
  if(st.pop.hidden) openTaskPop(); else closeTaskPop();
}

function openTaskPop(){
  var st = taskAiState();
  if(!st) return;
  st.pop.hidden = false;
  var entry = document.querySelector("[data-ai-task-entry]");
  if(entry) entry.setAttribute("aria-expanded", "true");
  updateTaskCount();
  try{ st.input.focus(); }catch(e){ /* noop */ }
}

function closeTaskPop(focusEntry){
  if(!tstate) return;
  tstate.pop.hidden = true;
  var entry = document.querySelector("[data-ai-task-entry]");
  if(entry){
    entry.setAttribute("aria-expanded", "false");
    if(focusEntry){ try{ entry.focus(); }catch(e){ /* noop */ } }
  }
}

function resetTaskAi(){
  if(!tstate) return;
  tstate.seq++;
  tstate.pending = null;
  tstate.last = null;
  tstate.chat.innerHTML = "";
  tstate.input.value = "";
  updateTaskCount();
  taskSetBusy(false);
  closeTaskPop();
}

function updateTaskCount(){
  if(!tstate || !tstate.input) return;
  var el = tstate.pop.querySelector("[data-task-count]");
  if(el) el.textContent = String(tstate.input.value || "").length + "/500";
}

function taskSetBusy(b){
  if(!tstate) return;
  tstate.busy = !!b;
  tstate.pop.classList.toggle("is-busy", !!b);
  tstate.status.textContent = b ? "思考中…" : "";
  tstate.send.disabled = !!b;
  tstate.quick.querySelectorAll("button").forEach(function(btn){ btn.disabled = !!b; });
}

function taskPushMsg(html, user){
  return drawerPushMsg(taskAiState(), html, user);
}

function taskPushUser(t){ return taskPushMsg(taskBubble(t), true); }
function taskPushAi(html){ return taskPushMsg(html, false); }

function taskBubble(t){
  return '<div class="ai-demand-bubble">' + esc(t) + '</div>';
}

function taskLoading(t){
  return taskPushAi('<div class="ai-demand-loading"><i></i>' + esc(t || "正在解析…") + '</div>');
}

function clearTaskCards(){
  if(!tstate) return;
  tstate.chat.querySelectorAll("[data-task-card]").forEach(function(c){ c.remove(); });
  tstate.pending = null;
}

function taskCanRun(){
  var st = taskAiState();
  if(!st) return null;
  if(st.busy) return null;
  if(taskReadOnly()){
    toast("这个工作项是只读的，先进入编辑态再让 AI 填写", "warn");
    return null;
  }
  if(!value("iReq")){
    toast("先选择所属项目，再让 AI 填写", "warn");
    return null;
  }
  return st;
}

function taskRun(opts){
  var st = taskCanRun();
  if(!st) return;
  clearTaskCards();
  if(opts.user) taskPushUser(opts.user);
  var loading = taskLoading(opts.loading);
  st.last = opts.retry || null;
  taskSetBusy(true);
  var seq = ++st.seq;
  probeConfig().then(function(ready){
    if(seq !== st.seq) return null;
    if(ready === false){
      loading.remove();
      taskPushAi(taskNotReadyHTML());
      return null;
    }
    return opts.request().then(function(res){
      if(seq !== st.seq) return;
      loading.remove();
      opts.onResult(res);
    }).catch(function(ex){
      if(seq !== st.seq) return;
      loading.remove();
      taskPushAi(taskErrorHTML(ex));
    });
  }).then(function(){
    if(seq === st.seq) taskSetBusy(false);
  });
}

function taskErrorHTML(ex){
  var msg = (ex && ex.message) || "生成失败，请稍后重试";
  var link = /配置|AI|Key|密钥|模型|额度/.test(msg)
    ? ' <a href="#/profile" target="_blank" rel="noopener">去 AI 设置</a>' : "";
  return '<div class="ai-demand-bubble is-error">' + esc(msg) + link
    + '<div class="ai-demand-mini-acts"><button type="button" class="link-btn" data-task-act="retry">重试</button></div></div>';
}

function taskNotReadyHTML(){
  return '<div class="ai-demand-bubble is-error">'
    + esc(cfgStatus || "请先在「个人设置 → AI 设置」里配置模型与 Key，或联系平台管理员开通团队 AI。")
    + '<a href="#/profile" target="_blank" rel="noopener">去 AI 设置</a></div>';
}

function sendTaskText(){
  var st = taskCanRun();
  if(!st) return;
  var txt = String(st.input.value || "").trim();
  if(!txt){
    toast("先一句话描述这个工作项", "warn");
    try{ st.input.focus(); }catch(e){ /* noop */ }
    return;
  }
  runTaskIntent(txt);
}

function runTaskIntent(txt){
  var st = taskCanRun();
  if(!st) return;
  var payload = {
    projectId: value("iReq"),
    text: txt,
    title: value("iTitle").slice(0, 60),
    description: taskDescriptionText(2000),
    priority: taskPriority(),
    dueDate: value("iDue")
  };
  var blank = taskFormBlank();
  st.input.value = "";
  updateTaskCount();
  taskRun({
    user: txt,
    loading: "正在解析这句话…",
    retry: function(){ runTaskIntent(txt); },
    request: function(){ return API.post(T_INTENT, payload); },
    onResult: function(res){
      if(res && res.note) taskPushAi(taskBubble(res.note));
      var parsed = taskIntentChanges(res);
      taskPresent(parsed.changes, blank, parsed.locked);
    }
  });
}

function taskIntentChanges(res){
  var out = [], locked = [];
  if(!res) return { changes: out, locked: locked };
  addTaskChange(out, locked, "title", res.title, 60);
  addTaskChange(out, locked, "description", res.description, 2000);
  addTaskChange(out, locked, "priority", res.priority, 8, function(v){ return /^P[0-3]$/.test(v); });
  addTaskChange(out, locked, "dueDate", res.dueDate, 10, isIsoDate);
  return { changes: out, locked: locked };
}

function addTaskChange(out, locked, key, next, limit, valid){
  next = text(next);
  if(!next) return;
  if(valid && !valid(next)) return;
  if(next.length > limit) next = next.slice(0, limit);
  if(taskFieldLocked(key)){
    if(locked && locked.indexOf(T_LABEL[key]) < 0) locked.push(T_LABEL[key]);
    return;
  }
  var old = taskValue(key);
  if(text(old) === next) return;
  out.push({ key: key, label: T_LABEL[key], old: taskDisplay(key), next: next, snap: null });
}

function taskPresent(changes, direct, locked){
  if(!changes || !changes.length){
    taskPushAi(taskBubble("和现在的内容一致，没有要改的地方。"));
    if(locked && locked.length) taskPushAi(taskBubble("这些字段当前已锁定，未写入：" + locked.join("、")));
    return;
  }
  var shelfPanel = (tstate && (tstate.__shelfPanel || (tstate.__shelfPanel = {}))) || null;
  if(shelfPanel) saveFieldShelf("task", shelfPanel, intentDraftText(changes), value("iTitle"), "task", "ai-intent:task");
  if(direct){
    var applied = [];
    changes.forEach(function(ch){
      ch.snap = taskSnapshot(ch.key);
      if(applyTaskChange(ch)){ applied.push(ch); flashTaskField(ch.key); }
    });
    if(!applied.length){
      taskPushAi(taskBubble("这些字段暂时写不进去，稍后再试。"));
      return;
    }
    if(tstate) tstate.pending = { mode: "applied", changes: applied };
    if(shelfPanel) markShelfAdopted(shelfPanel);
    taskPushAi(drawerCardHTML(applied, "applied", "task"));
    toast("已按 AI 填写 " + applied.length + " 项，记得保存", "fs");
  }else{
    if(tstate) tstate.pending = { mode: "diff", changes: changes };
    taskPushAi(drawerCardHTML(changes, "diff", "task"));
  }
  if(locked && locked.length) taskPushAi(taskBubble("这些字段当前已锁定，未写入：" + locked.join("、")));
}

function onTaskAct(btn){
  var act = btn.getAttribute("data-task-act");
  var st = tstate;
  if(!st) return;
  if(act === "retry"){
    if(typeof st.last === "function") st.last();
    return;
  }
  var pending = st.pending;
  if(!pending) return;
  if(act === "discard"){
    st.pending = null;
    var card = btn.closest("[data-task-card]");
    if(card) card.remove();
    taskPushAi(taskBubble("已取消，没有写入。"));
    return;
  }
  if(act === "apply"){
    var applied = [], failed = [];
    pending.changes.forEach(function(ch){
      ch.snap = taskSnapshot(ch.key);
      if(applyTaskChange(ch)){ applied.push(ch); flashTaskField(ch.key); }
      else failed.push(ch.label);
    });
    if(!applied.length){
      taskPushAi(taskBubble("没有写入成功，稍后再试或先进入描述编辑态。"));
      return;
    }
    pending.mode = "applied";
    pending.changes = applied;
    if(st.__shelfPanel) markShelfAdopted(st.__shelfPanel);
    var oldCard = btn.closest("[data-task-card]");
    if(oldCard){
      var wrap = document.createElement("div");
      wrap.innerHTML = drawerCardHTML(applied, "applied", "task");
      oldCard.parentNode.replaceChild(wrap.firstChild, oldCard);
    }
    toast("已写入 " + applied.length + " 项，记得保存", "fs");
    if(failed.length) taskPushAi(taskBubble("未写入：" + failed.join("、")));
    return;
  }
  if(act === "undo-all"){
    pending.changes.forEach(restoreTaskChange);
    st.pending = null;
    var allCard = btn.closest("[data-task-card]");
    if(allCard) allCard.remove();
    taskPushAi(taskBubble("已撤销 AI 的填写。"));
    return;
  }
  if(act === "undo-one"){
    var key = btn.getAttribute("data-task-key");
    var ch = null;
    pending.changes.forEach(function(x){ if(x.key === key) ch = x; });
    if(!ch) return;
    restoreTaskChange(ch);
    pending.changes = pending.changes.filter(function(x){ return x.key !== key; });
    var row = btn.closest("[data-task-row]");
    if(row) row.remove();
    if(!pending.changes.length){
      st.pending = null;
      var oneCard = btn.closest("[data-task-card]");
      if(oneCard) oneCard.remove();
      taskPushAi(taskBubble("已撤销 AI 的填写。"));
    }
  }
}

function runTaskQuick(kind){
  var st = taskCanRun();
  if(!st) return;
  if(kind === "fill"){
    var typed = String(st.input.value || "").trim();
    if(typed){ runTaskIntent(typed); return; }
    var title = value("iTitle");
    if(title){ runTaskIntent(title); return; }
    toast("先一句话描述工作项，或写上标题", "warn");
    try{ st.input.focus(); }catch(e){ /* noop */ }
    return;
  }
  if(kind === "desc"){ runTaskDesc(); return; }
  if(kind === "done"){ runTaskDone(); }
}

function runTaskDesc(){
  var st = taskCanRun();
  if(!st) return;
  var title = value("iTitle");
  if(!title){
    toast("先填写工作项标题，再让 AI 写描述", "warn");
    focusTaskField("title");
    return;
  }
  var projectId = value("iReq");
  var desc = taskDescriptionText(2000);
  var bug = value("iItemType") === "bug";
  taskRun({
    user: "按当前标题与项目写工作项描述",
    loading: "正在生成工作项描述…",
    retry: runTaskDesc,
    request: function(){
      return API.post(FORM.endpoint, {
        projectId: projectId, entityType: bug ? "bug" : "task", title: title,
        description: desc, existingDescription: desc,
        existingAcceptance: "", existingReproSteps: bug ? value("iReproSteps") : ""
      });
    },
    onResult: function(res){
      if(res && res.note) taskPushAi(taskBubble(res.note));
      var next = text(res && res.description);
      if(!next){
        taskPushAi(taskBubble("这次没有生成描述，可以补充一点背景再试。"));
        return;
      }
      taskPresent([{ key: "description", label: T_LABEL.description, old: desc, next: next, snap: null }], !desc);
    }
  });
}

function runTaskDone(){
  var st = taskCanRun();
  if(!st) return;
  var title = value("iTitle");
  if(!title){
    toast("先填写工作项标题，再让 AI 补完成标准", "warn");
    focusTaskField("title");
    return;
  }
  var projectId = value("iReq");
  var desc = taskDescriptionText(2000);
  taskRun({
    user: "补几条可核对的完成标准",
    loading: "正在生成完成标准…",
    retry: runTaskDone,
    request: function(){
      return API.post(DRAFT.taskDone.endpoint, {
        projectId: projectId, title: title, description: desc
      });
    },
    onResult: function(res){
      if(res && res.note) taskPushAi(taskBubble(res.note));
      var items = (res && res.items) || [];
      if(!items.length){
        taskPushAi(taskBubble("这次没有生成完成标准，可以补充一点背景再试。"));
        return;
      }
      var block = "完成标准\n" + items.map(function(s, i){ return (i + 1) + ". " + s; }).join("\n");
      var next = desc ? desc.replace(/\s+$/, "") + "\n\n" + block : block;
      if(next.length > 2000){
        toast("合并后超过 2000 字，先精简现有描述", "warn");
        return;
      }
      taskPresent([{ key: "description", label: T_LABEL.description, old: desc, next: next, snap: null }], !desc);
    }
  });
}

function taskFieldLocked(key){
  if(key === "title") return !!(id("iTitle") && id("iTitle").disabled);
  if(key === "description") return !taskDescEditable();
  if(key === "priority"){
    var seg = id("segPri");
    var btn = seg && seg.querySelector("[data-fpri]");
    return !btn || !!btn.disabled;
  }
  if(key === "dueDate") return !!(id("iDue") && id("iDue").disabled);
  return false;
}

function taskValue(key){
  if(key === "description") return taskDescriptionText(2000);
  if(key === "priority") return taskPriority();
  if(key === "dueDate") return value("iDue");
  return value("iTitle");
}

function taskDisplay(key){
  return taskValue(key);
}

function taskPriority(){
  var seg = id("segPri");
  if(seg){
    var pressed = seg.querySelector('[data-fpri][aria-pressed="true"]');
    if(pressed) return pressed.getAttribute("data-fpri");
    var codes = ["P0", "P1", "P2", "P3"];
    for(var i = 0; i < codes.length; i++){
      var b = seg.querySelector('[data-fpri="' + codes[i] + '"]');
      if(b && new RegExp("(^|\\s)" + codes[i].toLowerCase() + "(\\s|$)").test(b.className)) return codes[i];
    }
  }
  return rt.formPri || "P2";
}

function taskFormBlank(){
  return !value("iTitle")
    && !taskDescriptionText(1)
    && !value("iDue")
    && !value("iStart");
}

function taskSnapshot(key){
  if(key === "description") return taskDescSnapshot();
  return taskValue(key);
}

function taskDescSnapshot(){
  var ed = taskDescEditable();
  if(!ed) return null;
  return ed.tagName === "TEXTAREA"
    ? { tag: "TEXTAREA", value: String(ed.value || ""), html: "" }
    : { tag: "DIV", value: "", html: ed.innerHTML || "" };
}

function applyTaskChange(ch){
  if(!ch) return false;
  if(ch.key === "description"){
    if(!writeDescription({ mode: "task" }, ch.next, "replace")) return false;
  }else if(ch.key === "priority"){
    if(!taskSetPriority(ch.next)) return false;
  }else{
    var el = id(ch.key === "dueDate" ? "iDue" : "iTitle");
    if(!el) return false;
    setTaskValue(el, ch.next);
  }
  if(ch.key === "title"){
    var wrap = id("fTitle");
    if(wrap) wrap.classList.remove("invalid");
  }
  return true;
}

function restoreTaskChange(ch){
  if(!ch) return;
  if(ch.key === "description"){
    taskRestoreDesc(ch.snap);
  }else if(ch.key === "priority"){
    taskSetPriority(ch.snap || "P2");
  }else{
    setTaskValue(id(ch.key === "dueDate" ? "iDue" : "iTitle"), ch.snap == null ? "" : ch.snap);
  }
  flashTaskField(ch.key);
}

function taskRestoreDesc(snap){
  var ed = taskDescEditable();
  if(!ed || !snap) return;
  if(ed.tagName === "TEXTAREA"){
    ed.value = snap.value;
  }else{
    ed.focus();
    var ok = false;
    try{
      var sel = window.getSelection();
      var range = document.createRange();
      range.selectNodeContents(ed);
      sel.removeAllRanges();
      sel.addRange(range);
      ok = document.execCommand("insertHTML", false, snap.html || "");
    }catch(e){ ok = false; }
    if(!ok) ed.innerHTML = snap.html || "";
  }
  ed.dispatchEvent(new Event("input", { bubbles: true }));
}

function setTaskValue(el, v){
  if(!el) return;
  el.value = v;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function taskSetPriority(code){
  var seg = id("segPri");
  var btn = seg && seg.querySelector('[data-fpri="' + code + '"]');
  if(!btn || btn.disabled) return false;
  /* 点击会触发抽屉自己的分段控件监听；标记一下，避免被当成“点了面板外”而收起 */
  if(tstate) tstate.applying = true;
  try{ btn.click(); }
  catch(e){ return false; }
  finally{ if(tstate) tstate.applying = false; }
  return true;
}

function flashTaskField(key){
  var box = null;
  if(key === "title"){
    box = id("fTitle");
  }else if(key === "priority"){
    var seg = id("segPri");
    box = seg && (seg.closest(".classify") || seg);
  }else{
    var el = key === "description" ? taskDescEditable() : id("iDue");
    box = el && el.closest ? (el.closest(".field") || el) : null;
  }
  if(!box) return;
  box.classList.remove("ai-demand-flash");
  void box.offsetWidth;
  box.classList.add("ai-demand-flash");
  setTimeout(function(){ box.classList.remove("ai-demand-flash"); }, 1400);
}

function focusTaskField(key){
  var el = id(key === "title" ? "iTitle" : (key === "dueDate" ? "iDue" : ""));
  if(el && !el.disabled){ try{ el.focus(); }catch(e){ /* noop */ } }
  if(key === "title"){
    var wrap = id("fTitle");
    if(wrap){
      wrap.classList.add("invalid");
      setTimeout(function(){ wrap.classList.remove("invalid"); }, 1600);
    }
  }
  flashTaskField(key);
}

/* ==================== 文档 / 版本 / 用例抽屉 AI 面板 ====================
   与需求、工作项同一套浮层：入口在抽屉头部（关闭按钮左侧），面板挂在抽屉层上。
   一句话解析与正文草稿都先回面板；空表单直填，已填先 diff。 */

var DAI = {
  doc: {
    label: "文档",
    entryTitle: "问沙漏：一句话填文档信息",
    intent: "/api/ai/drafts/doc-intent",
    placeholder: "一句话说清要写什么文档，例如：回款对账技术方案，放在财务项目",
    tip: "AI 只填写表单，不会创建文档；已有内容会先对比再写入。",
    emptyTip: "先一句话描述这篇文档",
    saveTip: "记得点「新建」",
    quick: [
      { k: "fill", n: "一句话填写", h: "名称 / 分类 / 类型 / 可见范围" },
      { k: "title", n: "起个名称", h: "按这句话生成文档名" }
    ]
  },
  version: {
    label: "版本",
    entryTitle: "问沙漏：一句话填版本信息、润色说明",
    intent: "/api/ai/drafts/version-intent",
    placeholder: "一句话说明这一版，例如：12 月做回款对账，12-08 开始、12-31 发布",
    tip: "AI 只填写表单，不会保存；日期只在你明确给出时填写。",
    emptyTip: "先一句话说明这一版",
    saveTip: "记得保存",
    quick: [
      { k: "fill", n: "一句话填写", h: "名称 / 起止 / 说明" },
      { k: "polish", n: "润色说明", h: "表达更清晰，去掉口语化" },
      { k: "shorten", n: "缩写说明", h: "压成更短的一段" },
      { k: "expand", n: "扩写说明", h: "补充范围与判断口径" }
    ]
  },
  case: {
    label: "用例",
    entryTitle: "问沙漏：一句话写用例、生成步骤",
    intent: "/api/ai/drafts/case-intent",
    placeholder: "一句话描述要验证什么，例如：验证回款汇总能按月生成并导出",
    tip: "AI 只填写表单，不会保存；已有步骤会先给对照再替换。",
    emptyTip: "先一句话描述要验证什么",
    saveTip: "记得保存",
    quick: [
      { k: "fill", n: "一句话写用例", h: "标题 / 优先级 / 类型 / 标签" },
      { k: "steps", n: "生成步骤", h: "按标题与前置条件补步骤" },
      { k: "pre", n: "补前置条件", h: "按标题补数据与环境要求" }
    ]
  }
};

var DAI_LABEL = {
  doc: { title: "文档名称", category: "分类", docType: "文档类型", visibility: "可见范围" },
  version: { name: "版本名称", description: "版本说明", startDate: "计划开始", targetDate: "目标发布" },
  case: {
    title: "用例标题", priority: "优先级", caseType: "用例类型", stage: "适用阶段",
    tags: "标签", precondition: "前置条件", steps: "步骤"
  }
};
var DAI_DOC_TYPES = ["requirement", "technical", "acceptance", "other"];
var DAI_VIS_NAME = { team: "团队共享", members: "指定成员", personal: "仅自己" };
var DAI_KINDS = ["doc", "version", "case"];
var daiStates = { doc: null, version: null, case: null };

function injectDrawerEntries(){
  injectDrawerEntry("doc", id("dlgNewReqDoc"), "#dlgNewReqDocX");
  injectDrawerEntry("version", id("dlgVersion"), "#dlgVersionX");
  injectCaseEntry();
}

function injectDrawerEntry(kind, layer, closeSel){
  var head = layer && layer.querySelector(".panel-head");
  if(!head) return;
  head.classList.add("ai-demand-host");
  if(head.querySelector('[data-ai-drawer-entry="' + kind + '"]')) return;
  var entry = drawerEntryButton(kind);
  var close = head.querySelector(closeSel);
  head.insertBefore(entry, close || null);
}

function injectCaseEntry(){
  var layer = id("dlgCase");
  var acts = layer && layer.querySelector(".case-edit-acts");
  if(!acts || acts.querySelector('[data-ai-drawer-entry="case"]')) return;
  acts.insertBefore(drawerEntryButton("case"), acts.firstChild);
}

function drawerEntryButton(kind){
  var entry = document.createElement("button");
  entry.type = "button";
  entry.className = "ai-demand-entry";
  entry.setAttribute("data-ai-drawer-entry", kind);
  entry.setAttribute("aria-label", "问沙漏");
  entry.setAttribute("aria-haspopup", "dialog");
  entry.setAttribute("aria-expanded", "false");
  entry.title = DAI[kind].entryTitle;
  entry.innerHTML = icon("ai", 16);
  return entry;
}

function markDrawerEntries(){
  var off = readyState === false;
  DAI_KINDS.forEach(function(kind){
    var btn = document.querySelector('[data-ai-drawer-entry="' + kind + '"]');
    if(!btn) return;
    btn.hidden = daiEntryHidden(kind);
    btn.classList.toggle("is-off", off);
    btn.title = off
      ? "还没有可用的 AI：先在「个人设置 → AI 设置」里配置"
      : DAI[kind].entryTitle;
    btn.setAttribute("aria-disabled", off ? "true" : "false");
  });
}

function daiEntryHidden(kind){
  if(kind !== "case") return false;
  var title = id("cTitle");
  return !!(title && title.disabled);
}

function daiLayer(kind){
  return id(kind === "doc" ? "dlgNewReqDoc" : (kind === "version" ? "dlgVersion" : "dlgCase"));
}

function daiState(kind){
  var layer = daiLayer(kind);
  if(!layer) return null;
  var st = daiStates[kind];
  if(st && document.body.contains(st.pop) && st.pop.parentNode === layer) return st;
  var pop = layer.querySelector(".ai-drawer-pop.is-" + kind);
  if(!pop){
    pop = document.createElement("div");
    pop.className = "ai-demand-pop ai-drawer-pop is-" + kind;
    pop.hidden = true;
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "问沙漏 · " + DAI[kind].label);
    pop.setAttribute("data-dai-kind", kind);
    pop.innerHTML = daiPopHTML(kind);
    layer.appendChild(pop);
  }
  st = {
    kind: kind,
    pop: pop,
    chat: pop.querySelector("[data-dai-chat]"),
    input: pop.querySelector("[data-dai-input]"),
    send: pop.querySelector("[data-dai-send]"),
    status: pop.querySelector("[data-dai-status]"),
    quick: pop.querySelector("[data-dai-quick]"),
    seq: daiStates[kind] ? daiStates[kind].seq : 0,
    busy: false, pending: null, last: null, applying: false
  };
  daiStates[kind] = st;
  return st;
}

function daiPopHTML(kind){
  var cfg = DAI[kind];
  var quick = cfg.quick.map(function(q){
    return '<button type="button" class="ai-demand-chip" data-dai-quick="' + q.k
      + '" title="' + esc(q.h) + '"><b>' + esc(q.n) + '</b><span>' + esc(q.h) + '</span></button>';
  }).join("");
  return '<div class="ai-demand-pop-head">'
    + '<span class="ai-demand-brand">' + icon("ai", 15) + '问沙漏</span>'
    + '<span class="ai-demand-status" data-dai-status aria-live="polite"></span>'
    + '<button class="ai-ctx-link" type="button" data-ai-shelf-open title="查看已保存的 AI 草稿">草稿架</button>'
    + '<button class="icon-btn sm" type="button" data-dai-close aria-label="收起">'
    + '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>'
    + '</button></div>'
    + '<div class="ai-demand-quick" data-dai-quick>' + quick + '</div>'
    + '<div class="ai-demand-chat" data-dai-chat aria-live="polite"></div>'
    + '<div class="ai-demand-compose">'
    + '<textarea rows="2" maxlength="500" data-dai-input="' + kind + '" aria-label="一句话' + esc(cfg.label) + '"'
    + ' placeholder="' + esc(cfg.placeholder) + '"></textarea>'
    + '<div class="ai-demand-compose-foot"><span class="ai-demand-count" data-dai-count>0/500</span>'
    + '<button class="btn sm primary" type="button" data-dai-send>发送</button></div>'
    + '</div>'
    + '<p class="ai-demand-tip">' + esc(cfg.tip) + '</p>';
}

function toggleDrawerPop(kind){
  var st = daiState(kind);
  if(!st) return;
  if(st.pop.hidden) openDrawerPop(kind); else closeDrawerPop(kind);
}

function openDrawerPop(kind){
  var st = daiState(kind);
  if(!st) return;
  st.pop.hidden = false;
  var entry = document.querySelector('[data-ai-drawer-entry="' + kind + '"]');
  if(entry) entry.setAttribute("aria-expanded", "true");
  updateDaiCount(kind);
  try{ st.input.focus(); }catch(e){ /* noop */ }
}

function closeDrawerPop(kind, focusEntry){
  var st = daiStates[kind];
  if(!st) return;
  st.pop.hidden = true;
  var entry = document.querySelector('[data-ai-drawer-entry="' + kind + '"]');
  if(entry){
    entry.setAttribute("aria-expanded", "false");
    if(focusEntry){ try{ entry.focus(); }catch(e){ /* noop */ } }
  }
}

function resetDrawerAi(kind){
  var st = daiStates[kind];
  if(!st) return;
  st.seq++;
  st.pending = null;
  st.last = null;
  st.chat.innerHTML = "";
  st.input.value = "";
  updateDaiCount(kind);
  daiSetBusy(kind, false);
  closeDrawerPop(kind);
}

function resetDrawerAis(){
  DAI_KINDS.forEach(resetDrawerAi);
}

function updateDaiCount(kind){
  var st = daiStates[kind];
  if(!st || !st.input) return;
  var el = st.pop.querySelector("[data-dai-count]");
  if(el) el.textContent = String(st.input.value || "").length + "/500";
}

function daiSetBusy(kind, b){
  var st = daiStates[kind];
  if(!st) return;
  st.busy = !!b;
  st.pop.classList.toggle("is-busy", !!b);
  st.status.textContent = b ? "思考中…" : "";
  st.send.disabled = !!b;
  st.quick.querySelectorAll("button").forEach(function(btn){ btn.disabled = !!b; });
}

function daiPushMsg(kind, html, user){
  return drawerPushMsg(daiState(kind), html, user);
}

function daiPushUser(kind, t){ return daiPushMsg(kind, daiBubble(t), true); }
function daiPushAi(kind, html){ return daiPushMsg(kind, html, false); }

function daiBubble(t){
  return '<div class="ai-demand-bubble">' + esc(t) + '</div>';
}

function daiLoading(kind, t){
  return daiPushAi(kind, '<div class="ai-demand-loading"><i></i>' + esc(t || "正在解析…") + '</div>');
}

function clearDaiCards(kind){
  var st = daiStates[kind];
  if(!st) return;
  st.chat.querySelectorAll("[data-dai-card]").forEach(function(c){ c.remove(); });
  st.pending = null;
}

function daiReadOnly(kind){
  if(kind === "case"){
    var title = id("cTitle");
    return !!(title && title.disabled);
  }
  return false;
}

function daiProjectId(kind){
  if(kind === "doc") return value("newReqDocProject");
  if(kind === "version") return String(rt.phaseReqId || "");
  var ctx = id("caseFormCtx");
  return (ctx && ctx.dataset && ctx.dataset.req) || "";
}

function daiProjectHint(kind){
  if(kind === "doc") return "先在「归属」里选择一个项目；空间级文档请手动填写";
  if(kind === "version") return "先选择项目，再新建版本";
  return "先选择项目，再新建用例";
}

function daiCanRun(kind){
  var st = daiState(kind);
  if(!st) return null;
  if(st.busy) return null;
  if(daiReadOnly(kind)){
    toast("这个用例只读，先进入编辑态再让 AI 填写", "warn");
    return null;
  }
  if(!daiProjectId(kind)){
    toast(daiProjectHint(kind), "warn");
    daiFocus(kind, "project");
    return null;
  }
  return st;
}

function daiRun(kind, opts){
  var st = daiCanRun(kind);
  if(!st) return;
  clearDaiCards(kind);
  if(opts.user) daiPushUser(kind, opts.user);
  var loading = daiLoading(kind, opts.loading);
  st.last = opts.retry || null;
  daiSetBusy(kind, true);
  var seq = ++st.seq;
  probeConfig().then(function(ready){
    if(seq !== st.seq) return null;
    if(ready === false){
      loading.remove();
      daiPushAi(kind, daiNotReadyHTML());
      return null;
    }
    return opts.request().then(function(res){
      if(seq !== st.seq) return;
      loading.remove();
      opts.onResult(res);
    }).catch(function(ex){
      if(seq !== st.seq) return;
      loading.remove();
      daiPushAi(kind, daiErrorHTML(ex));
    });
  }).then(function(){
    if(seq === st.seq) daiSetBusy(kind, false);
  });
}

function daiErrorHTML(ex){
  var msg = (ex && ex.message) || "生成失败，请稍后重试";
  var link = /配置|AI|Key|密钥|模型|额度/.test(msg)
    ? ' <a href="#/profile" target="_blank" rel="noopener">去 AI 设置</a>' : "";
  return '<div class="ai-demand-bubble is-error">' + esc(msg) + link
    + '<div class="ai-demand-mini-acts"><button type="button" class="link-btn" data-dai-act="retry">重试</button></div></div>';
}

function daiNotReadyHTML(){
  return '<div class="ai-demand-bubble is-error">'
    + esc(cfgStatus || "请先在「个人设置 → AI 设置」里配置模型与 Key，或联系平台管理员开通团队 AI。")
    + '<a href="#/profile" target="_blank" rel="noopener">去 AI 设置</a></div>';
}

function sendDrawerText(kind){
  var st = daiCanRun(kind);
  if(!st) return;
  var txt = String(st.input.value || "").trim();
  if(!txt){
    toast(DAI[kind].emptyTip, "warn");
    try{ st.input.focus(); }catch(e){ /* noop */ }
    return;
  }
  runDrawerIntent(kind, txt, "");
}

function runDrawerIntent(kind, txt, onlyKey){
  var st = daiCanRun(kind);
  if(!st) return;
  var payload = daiIntentPayload(kind, txt);
  var direct = onlyKey ? !daiValue(kind, onlyKey) : daiBlank(kind);
  st.input.value = "";
  updateDaiCount(kind);
  daiRun(kind, {
    user: txt,
    loading: "正在解析这句话…",
    retry: function(){ runDrawerIntent(kind, txt, onlyKey); },
    request: function(){ return API.post(DAI[kind].intent, payload); },
    onResult: function(res){
      if(res && res.note) daiPushAi(kind, daiBubble(res.note));
      var parsed = daiIntentChanges(kind, res);
      var changes = parsed.changes;
      if(onlyKey){
        changes = changes.filter(function(ch){ return ch.key === onlyKey; });
        if(!changes.length){
          daiPushAi(kind, daiBubble("这句话里没有能填「" + DAI_LABEL[kind][onlyKey] + "」的内容，补充一点细节再试。"));
          return;
        }
      }
      daiPresent(kind, changes, direct, parsed.locked);
    }
  });
}

function daiIntentPayload(kind, txt){
  if(kind === "doc"){
    return {
      projectId: daiProjectId("doc"),
      text: txt,
      title: value("newReqDocTitle"),
      categoryName: daiOptionText("newReqDocCategory", value("newReqDocCategory")),
      docType: value("newReqDocType"),
      visibility: daiDocVisibility()
    };
  }
  if(kind === "version"){
    return {
      projectId: daiProjectId("version"),
      text: txt,
      name: value("vName"),
      description: value("vDesc"),
      startDate: value("vStart"),
      targetDate: value("vTarget")
    };
  }
  return {
    projectId: daiProjectId("case"),
    text: txt,
    title: value("cTitle"),
    priority: value("cPri"),
    caseType: value("cCaseType"),
    stage: value("cStage"),
    tags: value("cTags"),
    precondition: value("cPrecondition")
  };
}

function daiIntentChanges(kind, res){
  var out = [], locked = [];
  if(!res) return { changes: out, locked: locked };
  if(kind === "doc"){
    daiAdd(out, locked, "doc", "title", res.title, 100);
    if(res.categoryId && daiOptionExists("newReqDocCategory", res.categoryId)){
      daiAdd(out, locked, "doc", "category", res.categoryId, 32,
        function(v){ return daiOptionExists("newReqDocCategory", v); },
        res.categoryName || daiOptionText("newReqDocCategory", res.categoryId));
    }
    if(res.docType && DAI_DOC_TYPES.indexOf(res.docType) >= 0){
      daiAdd(out, locked, "doc", "docType", res.docType, 16,
        function(v){ return DAI_DOC_TYPES.indexOf(v) >= 0; },
        daiOptionText("newReqDocType", res.docType));
    }
    if(res.visibility === "team" || res.visibility === "personal"){
      daiAdd(out, locked, "doc", "visibility", res.visibility, 16, null, DAI_VIS_NAME[res.visibility]);
    }
  }else if(kind === "version"){
    daiAdd(out, locked, "version", "name", res.name, 40);
    daiAdd(out, locked, "version", "description", res.description, 500);
    daiAdd(out, locked, "version", "startDate", res.startDate, 10, isIsoDate);
    daiAdd(out, locked, "version", "targetDate", res.targetDate, 10, isIsoDate);
  }else{
    daiAdd(out, locked, "case", "title", res.title, 100);
    daiAdd(out, locked, "case", "priority", res.priority, 8, function(v){ return /^P[0-3]$/.test(v); });
    daiAdd(out, locked, "case", "caseType", res.caseType, 16,
      function(v){ return !!daiOptionText("cCaseType", v); },
      daiOptionText("cCaseType", res.caseType));
    daiAdd(out, locked, "case", "stage", res.stage, 16,
      function(v){ return !!daiOptionText("cStage", v); },
      daiOptionText("cStage", res.stage));
    daiAdd(out, locked, "case", "tags", res.tags, 160);
    daiAdd(out, locked, "case", "precondition", res.precondition, 1000);
  }
  return { changes: out, locked: locked };
}

function daiAdd(out, locked, kind, key, raw, limit, valid, nextText){
  var next = text(raw);
  if(!next) return;
  if(valid && !valid(next)) return;
  if(limit && next.length > limit) next = next.slice(0, limit);
  if(daiFieldLocked(kind, key)){
    var lab = DAI_LABEL[kind][key];
    if(locked.indexOf(lab) < 0) locked.push(lab);
    return;
  }
  var old = daiValue(kind, key);
  if(text(old) === next) return;
  out.push({
    key: key, label: DAI_LABEL[kind][key], old: daiDisplay(kind, key),
    next: next, nextText: nextText || "", snap: null
  });
}

function daiPresent(kind, changes, direct, locked){
  if(!changes || !changes.length){
    daiPushAi(kind, daiBubble("和现在的内容一致，没有要改的地方。"));
    if(locked && locked.length) daiPushAi(kind, daiBubble("这些字段当前已锁定，未写入：" + locked.join("、")));
    return;
  }
  var shelfPanel = (daiStates[kind] && (daiStates[kind].__shelfPanel || (daiStates[kind].__shelfPanel = {}))) || null;
  if(shelfPanel) saveFieldShelf(kind, shelfPanel, intentDraftText(changes), daiShelfTitle(kind), kind, "ai-intent:" + kind);
  if(direct){
    var applied = [];
    /* 先统一抓快照再写入：分类切换会重置可见范围等副作用，逐项抓会把旧值算错 */
    changes.forEach(function(ch){ ch.snap = daiSnapshot(kind, ch.key); });
    changes.forEach(function(ch){
      if(daiApplyChange(kind, ch)){ applied.push(ch); daiFlash(kind, ch.key); }
    });
    if(!applied.length){
      daiPushAi(kind, daiBubble("这些字段暂时写不进去，稍后再试。"));
      return;
    }
    var st = daiState(kind);
    if(st) st.pending = { mode: "applied", changes: applied };
    if(shelfPanel) markShelfAdopted(shelfPanel);
    daiPushAi(kind, drawerCardHTML(applied, "applied", "dai"));
    toast("已按 AI 填写 " + applied.length + " 项，" + DAI[kind].saveTip, "fs");
  }else{
    var st2 = daiState(kind);
    if(st2) st2.pending = { mode: "diff", changes: changes };
    daiPushAi(kind, drawerCardHTML(changes, "diff", "dai"));
  }
  if(locked && locked.length) daiPushAi(kind, daiBubble("这些字段当前已锁定，未写入：" + locked.join("、")));
}

function onDrawerAct(btn){
  var act = btn.getAttribute("data-dai-act");
  var pop = btn.closest(".ai-drawer-pop");
  var kind = pop ? pop.getAttribute("data-dai-kind") : "";
  var st = kind ? daiStates[kind] : null;
  if(!st) return;
  if(act === "retry"){
    if(typeof st.last === "function") st.last();
    return;
  }
  var pending = st.pending;
  if(!pending) return;
  if(act === "discard"){
    st.pending = null;
    var card = btn.closest("[data-dai-card]");
    if(card) card.remove();
    daiPushAi(kind, daiBubble("已取消，没有写入。"));
    return;
  }
  if(act === "apply"){
    var applied = [], failed = [];
    /* 先统一抓快照再写入，避免分类切换重置可见范围等副作用污染撤销值 */
    pending.changes.forEach(function(ch){ ch.snap = daiSnapshot(kind, ch.key); });
    pending.changes.forEach(function(ch){
      if(daiApplyChange(kind, ch)){ applied.push(ch); daiFlash(kind, ch.key); }
      else failed.push(ch.label);
    });
    if(!applied.length){
      daiPushAi(kind, daiBubble("没有写入成功，稍后再试。"));
      return;
    }
    pending.mode = "applied";
    pending.changes = applied;
    if(st.__shelfPanel) markShelfAdopted(st.__shelfPanel);
    var oldCard = btn.closest("[data-dai-card]");
    if(oldCard){
      var wrap = document.createElement("div");
      wrap.innerHTML = drawerCardHTML(applied, "applied", "dai");
      oldCard.parentNode.replaceChild(wrap.firstChild, oldCard);
    }
    toast("已写入 " + applied.length + " 项，" + DAI[kind].saveTip, "fs");
    if(failed.length) daiPushAi(kind, daiBubble("未写入：" + failed.join("、")));
    return;
  }
  if(act === "undo-all"){
    pending.changes.forEach(function(ch){ daiRestoreChange(kind, ch); });
    st.pending = null;
    var allCard = btn.closest("[data-dai-card]");
    if(allCard) allCard.remove();
    daiPushAi(kind, daiBubble("已撤销 AI 的填写。"));
    return;
  }
  if(act === "undo-one"){
    var key = btn.getAttribute("data-dai-key");
    var ch = null;
    pending.changes.forEach(function(x){ if(x.key === key) ch = x; });
    if(!ch) return;
    daiRestoreChange(kind, ch);
    pending.changes = pending.changes.filter(function(x){ return x.key !== key; });
    var row = btn.closest("[data-dai-row]");
    if(row) row.remove();
    if(!pending.changes.length){
      st.pending = null;
      var oneCard = btn.closest("[data-dai-card]");
      if(oneCard) oneCard.remove();
      daiPushAi(kind, daiBubble("已撤销 AI 的填写。"));
    }
  }
}

function runDrawerQuick(kind, k){
  var st = daiCanRun(kind);
  if(!st) return;
  var typed = String(st.input.value || "").trim();
  if(kind === "doc"){
    if(k === "title"){
      var seed = typed || value("newReqDocTitle");
      if(!seed){
        toast("先一句话描述，再让 AI 起名称", "warn");
        try{ st.input.focus(); }catch(e){ /* noop */ }
        return;
      }
      runDrawerIntent("doc", typed || ("按现有名称完善：" + seed), "title");
      return;
    }
    runIntentOrHint("doc", typed, value("newReqDocTitle"));
    return;
  }
  if(kind === "version"){
    if(k === "polish" || k === "shorten" || k === "expand"){ runVersionDesc(k); return; }
    runIntentOrHint("version", typed, value("vName"));
    return;
  }
  if(k === "steps"){ runCaseSteps(); return; }
  if(k === "pre"){ runCasePre(typed); return; }
  runIntentOrHint("case", typed, value("cTitle"));
}

function runIntentOrHint(kind, typed, current){
  var seed = typed || current;
  if(!seed){
    var st = daiState(kind);
    toast(DAI[kind].emptyTip, "warn");
    if(st){ try{ st.input.focus(); }catch(e){ /* noop */ } }
    return;
  }
  runDrawerIntent(kind, seed, "");
}

function runVersionDesc(action){
  var st = daiCanRun("version");
  if(!st) return;
  var name = value("vName");
  if(!name){
    toast("先填写版本名称，再让 AI 改写说明", "warn");
    daiFocus("version", "name");
    return;
  }
  var current = value("vDesc");
  if(!current){
    toast("先写一两句版本说明，再让 AI 润色或精简", "warn");
    daiFocus("version", "description");
    return;
  }
  var labels = { polish: "润色版本说明", shorten: "缩写版本说明", expand: "扩写版本说明" };
  var projectId = daiProjectId("version");
  daiRun("version", {
    user: labels[action] || "改写版本说明",
    loading: "正在改写版本说明…",
    retry: function(){ runVersionDesc(action); },
    request: function(){
      return API.post("/api/ai/drafts/version-desc", {
        projectId: projectId, name: name, action: action, current: current
      });
    },
    onResult: function(res){
      if(res && res.note) daiPushAi("version", daiBubble(res.note));
      var next = text(res && res.description);
      if(!next){
        daiPushAi("version", daiBubble("这次没有生成版本说明，补充一点范围再试。"));
        return;
      }
      daiPresent("version", [{
        key: "description", label: DAI_LABEL.version.description,
        old: current, next: next, snap: null
      }], false, []);
    }
  });
}

function runCaseSteps(){
  var st = daiCanRun("case");
  if(!st) return;
  var title = value("cTitle");
  if(!title){
    toast("先填写用例标题，再让 AI 生成步骤", "warn");
    daiFocus("case", "title");
    return;
  }
  var projectId = daiProjectId("case");
  var existing = daiCaseSteps();
  var filled = existing.filter(function(r){ return r.action || r.expected; });
  daiRun("case", {
    user: filled.length ? "按标题补充步骤" : "按标题生成执行步骤",
    loading: "正在生成步骤…",
    retry: runCaseSteps,
    request: function(){
      var existingText = filled.map(function(r, i){
        return (i + 1) + ". " + r.action + (r.expected ? "\n预期：" + r.expected : "");
      }).join("\n");
      return API.post("/api/ai/drafts/case-steps", {
        projectId: projectId, title: title, precondition: value("cPrecondition"),
        existing: existingText.slice(0, 2000),
        count: Math.max(1, Math.min(8, 8 - filled.length))
      });
    },
    onResult: function(res){
      if(res && res.note) daiPushAi("case", daiBubble(res.note));
      var steps = (res && res.steps) || [];
      steps = steps.filter(function(s){ return s && text(s.action); })
        .map(function(s){ return { action: text(s.action), expected: text(s.expected) }; });
      if(!steps.length){
        daiPushAi("case", daiBubble("这次没有生成步骤，补充一点测试范围再试。"));
        return;
      }
      daiPresent("case", [{
        key: "steps", label: DAI_LABEL.case.steps,
        old: daiStepsSummary(filled), next: daiStepsSummary(steps),
        rows: steps, snap: null
      }], !filled.length, []);
    }
  });
}

function runCasePre(typed){
  var title = value("cTitle");
  var seed = typed || title;
  if(!seed){
    toast("先一句话描述这条用例，再让 AI 补前置条件", "warn");
    daiFocus("case", "title");
    return;
  }
  runDrawerIntent("case", typed || ("补几条可核对的前置条件：" + title), "precondition");
}

function daiBlank(kind){
  if(kind === "doc"){
    var type = value("newReqDocType");
    return !value("newReqDocTitle") && !value("newReqDocCategory")
      && daiDocVisibility() === "team" && (!type || type === "requirement");
  }
  if(kind === "version"){
    return !value("vName") && !value("vDesc") && !value("vStart") && !value("vTarget");
  }
  var filled = daiCaseSteps().filter(function(r){ return r.action || r.expected; });
  return !value("cTitle") && !value("cTags") && !value("cPrecondition") && !filled.length;
}

function daiFieldLocked(kind, key){
  if(kind === "doc"){
    if(key === "title") return !!(id("newReqDocTitle") && id("newReqDocTitle").disabled);
    if(key === "category") return !!(id("newReqDocCategory") && id("newReqDocCategory").disabled);
    if(key === "docType") return !!(id("newReqDocType") && id("newReqDocType").disabled);
    return false;
  }
  if(kind === "version"){
    if(key === "name") return !!(id("vName") && id("vName").disabled);
    if(key === "description") return !!(id("vDesc") && id("vDesc").disabled);
    return !!(id(key === "startDate" ? "vStart" : "vTarget") || {}).disabled;
  }
  if(key === "title") return !!(id("cTitle") && id("cTitle").disabled);
  if(key === "tags") return !!(id("cTags") && id("cTags").disabled);
  if(key === "precondition") return !!(id("cPrecondition") && id("cPrecondition").disabled);
  if(key === "steps"){
    var ta = id("tcSteps") && id("tcSteps").querySelector("textarea");
    return !!(ta && ta.disabled);
  }
  var segId = key === "priority" ? "cPriSeg" : (key === "caseType" ? "cCaseTypeSeg" : "cStageSeg");
  var attr = key === "priority" ? "data-pri" : (key === "caseType" ? "data-case-type" : "data-stage");
  var seg = id(segId);
  var btn = seg && seg.querySelector("[" + attr + "]");
  return !!(btn && btn.disabled);
}

function daiValue(kind, key){
  if(kind === "doc"){
    if(key === "title") return value("newReqDocTitle");
    if(key === "category") return value("newReqDocCategory");
    if(key === "docType") return value("newReqDocType");
    return daiDocVisibility();
  }
  if(kind === "version"){
    if(key === "name") return value("vName");
    if(key === "description") return value("vDesc");
    return value(key === "startDate" ? "vStart" : "vTarget");
  }
  if(key === "title") return value("cTitle");
  if(key === "priority") return value("cPri");
  if(key === "caseType") return value("cCaseType");
  if(key === "stage") return value("cStage");
  if(key === "tags") return value("cTags");
  if(key === "precondition") return value("cPrecondition");
  return daiStepsSummary(daiCaseSteps().filter(function(r){ return r.action || r.expected; }));
}

function daiDisplay(kind, key){
  if(kind === "doc"){
    if(key === "category") return daiOptionText("newReqDocCategory", daiValue(kind, key));
    if(key === "docType") return daiOptionText("newReqDocType", daiValue(kind, key));
    if(key === "visibility") return DAI_VIS_NAME[daiValue(kind, key)] || "";
    return daiValue(kind, key);
  }
  if(kind === "version") return daiValue(kind, key);
  if(key === "caseType") return daiOptionText("cCaseType", daiValue(kind, key));
  if(key === "stage") return daiOptionText("cStage", daiValue(kind, key));
  if(key === "priority") return daiValue(kind, key) || "不设置";
  return daiValue(kind, key);
}

function daiSnapshot(kind, key){
  if(kind === "case" && key === "steps") return daiCaseSteps();
  return daiValue(kind, key);
}

function daiApplyChange(kind, ch){
  if(!ch) return false;
  if(kind === "doc"){
    if(ch.key === "title") return daiSetInput("newReqDocTitle", ch.next);
    if(ch.key === "category"){
      var ok = daiSetSelect("newReqDocCategory", ch.next);
      setTimeout(function(){
        var proj = id("newReqDocProject");
        if(proj && proj.__scopeSelector) proj.__scopeSelector.sync();
      }, 0);
      return ok;
    }
    if(ch.key === "docType") return daiSetSelect("newReqDocType", ch.next);
    return daiSetRadio("newReqDocVis", "newDocVis", ch.next);
  }
  if(kind === "version"){
    var idMap = { name: "vName", description: "vDesc", startDate: "vStart", targetDate: "vTarget" };
    return daiSetInput(idMap[ch.key], ch.next);
  }
  if(ch.key === "title") return daiSetInput("cTitle", ch.next);
  if(ch.key === "tags") return daiSetInput("cTags", ch.next);
  if(ch.key === "precondition"){
    var okPre = daiSetInput("cPrecondition", ch.next);
    var more = id("caseMore");
    if(okPre && more) more.open = true;
    return okPre;
  }
  if(ch.key === "steps") return daiWriteCaseSteps(ch.rows || []);
  if(ch.key === "priority") return daiSegClick("cPriSeg", "data-pri", ch.next);
  if(ch.key === "caseType") return daiSegClick("cCaseTypeSeg", "data-case-type", ch.next);
  return daiSegClick("cStageSeg", "data-stage", ch.next);
}

function daiRestoreChange(kind, ch){
  if(!ch) return;
  if(kind === "case" && ch.key === "steps"){
    daiWriteCaseSteps(ch.snap || []);
    daiFlash(kind, ch.key);
    return;
  }
  daiApplyChange(kind, { key: ch.key, next: ch.snap == null ? "" : ch.snap });
  daiFlash(kind, ch.key);
}

function daiSetInput(elId, v){
  var el = id(elId);
  if(!el) return false;
  el.value = v;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}

function daiSetSelect(elId, v){
  var el = id(elId);
  if(!el) return false;
  if(!daiOptionExists(elId, v)) return false;
  el.value = v;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

function daiSetRadio(rootId, name, v){
  var root = id(rootId);
  if(!root) return false;
  var input = root.querySelector('input[name="' + name + '"][value="' + v + '"]');
  if(!input || input.disabled) return false;
  if(!input.checked){
    input.checked = true;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
  return true;
}

function daiSegClick(segId, attr, v){
  var seg = id(segId);
  if(!seg) return false;
  var btn = seg.querySelector("[" + attr + '="' + v + '"]');
  if(!btn || btn.disabled) return false;
  var applied = false;
  DAI_KINDS.forEach(function(kind){
    var st = daiStates[kind];
    if(st) st.applying = true;
  });
  try{ btn.click(); applied = true; }
  catch(e){ applied = false; }
  finally{
    DAI_KINDS.forEach(function(kind){
      var st = daiStates[kind];
      if(st) st.applying = false;
    });
  }
  return applied;
}

function daiCaseSteps(){
  var box = id("tcSteps");
  var rows = [];
  if(!box) return rows;
  box.querySelectorAll(".tc-step-row").forEach(function(row){
    var tas = row.querySelectorAll("textarea");
    rows.push({ action: tas[0] ? String(tas[0].value || "").trim() : "",
      expected: tas[1] ? String(tas[1].value || "").trim() : "" });
  });
  return rows;
}

function daiWriteCaseSteps(rows){
  var box = id("tcSteps");
  if(!box) return false;
  rows = rows || [];
  box.innerHTML = rows.length ? rows.map(function(s, i){
    return '<div class="tc-step-row">'
      + '<span class="tc-step-no">' + (i + 1) + '</span>'
      + '<textarea rows="1" maxlength="200" placeholder="操作步骤（必填）" aria-label="步骤 ' + (i + 1) + ' 操作">' + esc(s.action || "") + '</textarea>'
      + '<textarea rows="1" maxlength="500" placeholder="预期结果（选填）" aria-label="步骤 ' + (i + 1) + ' 预期">' + esc(s.expected || "") + '</textarea>'
      + '<span class="tc-step-acts">'
      + '<button class="icon-btn sm" type="button" data-step-add="' + i + '" title="在下方插入新步骤" aria-label="在步骤 ' + (i + 1) + ' 下方插入新步骤">' + icon("plus", 14) + '</button>'
      + '<button class="icon-btn sm" type="button" data-step-up="' + i + '" title="上移" aria-label="上移步骤 ' + (i + 1) + '"' + (i === 0 ? " disabled" : "") + '>' + icon("up", 14) + '</button>'
      + '<button class="icon-btn sm" type="button" data-step-down="' + i + '" title="下移" aria-label="下移步骤 ' + (i + 1) + '"' + (i === rows.length - 1 ? " disabled" : "") + '>' + icon("down", 14) + '</button>'
      + '<button class="icon-btn sm danger" type="button" data-step-del="' + i + '" title="删除该步骤" aria-label="删除步骤 ' + (i + 1) + '">' + icon("trash", 14) + '</button>'
      + '</span>'
      + '</div>';
  }).join("") : '<p class="foot-note">还没有步骤</p>';
  var count = id("caseStepCount");
  if(count) count.textContent = rows.length + " 行";
  return true;
}

function daiStepsSummary(rows){
  if(!rows || !rows.length) return "";
  return rows.map(function(r, i){
    return (i + 1) + ". " + r.action + (r.expected ? " → " + r.expected : "");
  }).join("；");
}

function daiDocVisibility(){
  var el = document.querySelector('#newReqDocVis input[name="newDocVis"]:checked');
  return el ? el.value : "team";
}

function daiOptionText(selId, v){
  var sel = id(selId);
  if(!sel || !v) return "";
  for(var i = 0; i < sel.options.length; i++){
    if(sel.options[i].value === v) return String(sel.options[i].textContent || "").trim();
  }
  return "";
}

function daiOptionExists(selId, v){
  var sel = id(selId);
  if(!sel) return false;
  for(var i = 0; i < sel.options.length; i++){
    if(sel.options[i].value === v) return true;
  }
  return false;
}

function daiFlash(kind, key){
  var box = null;
  if(kind === "doc"){
    if(key === "title") box = id("newReqDocTitle") && id("newReqDocTitle").closest(".nd-sec");
    else if(key === "category") box = id("newReqDocCatField");
    else if(key === "docType") box = id("newReqDocType") && id("newReqDocType").closest(".reqdoc-dlg-field");
    else box = id("newReqDocVisField");
  }else if(kind === "version"){
    if(key === "name") box = id("fVerName");
    else if(key === "description") box = id("vDesc") && id("vDesc").closest(".field");
    else box = id(key === "startDate" ? "vStart" : "vTarget") && id(key === "startDate" ? "vStart" : "vTarget").closest(".field");
  }else if(key === "title"){
    box = id("fCaseTitle");
  }else if(key === "priority" || key === "caseType" || key === "stage"){
    var segId = key === "priority" ? "cPriSeg" : (key === "caseType" ? "cCaseTypeSeg" : "cStageSeg");
    var seg = id(segId);
    box = seg && seg.closest(".cf-attr");
  }else if(key === "steps"){
    box = id("tcSteps");
  }else{
    var el = id(key === "tags" ? "cTags" : "cPrecondition");
    box = el && el.closest(".field");
  }
  if(!box) return;
  box.classList.remove("ai-demand-flash");
  void box.offsetWidth;
  box.classList.add("ai-demand-flash");
  setTimeout(function(){ box.classList.remove("ai-demand-flash"); }, 1400);
}

function daiFocus(kind, key){
  var el = null;
  if(kind === "doc"){
    if(key === "project"){
      var proj = id("newReqDocProject");
      el = (proj && proj.__scopeSelector && proj.__scopeSelector.trigger) || proj;
    }else if(key === "title"){
      el = id("newReqDocTitle");
    }
  }else if(kind === "version"){
    el = id(key === "name" ? "vName" : "vDesc");
  }else{
    el = id("cTitle");
  }
  if(el && !el.disabled){ try{ el.focus(); }catch(e){ /* noop */ } }
  if(key !== "project") daiFlash(kind, key);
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

/* ==================== 草稿架：结果保存与恢复 ==================== */

function aiFieldObject(kind){
  if(kind === "demand" || kind === "acceptance"){
    var dlg = id("dlgDemand");
    return {
      objectType: "demand",
      objectId: (dlg && dlg.dataset && dlg.dataset.aiDemand) || "",
      projectId: value("dReq")
    };
  }
  if(kind === "doc" || kind === "version" || kind === "case"){
    var layers = { doc: "dlgNewReqDoc", version: "dlgVersion", case: "dlgCase" };
    var layer = id(layers[kind]);
    return {
      objectType: kind,
      objectId: (layer && layer.dataset && layer.dataset.aiObject) || "",
      projectId: daiProjectId(kind)
    };
  }
  return {
    objectType: "task",
    objectId: rt.editingId ? String(rt.editingId) : "",
    projectId: value("iReq")
  };
}

function daiShelfTitle(kind){
  if(kind === "doc") return value("newReqDocTitle");
  if(kind === "version") return value("vName");
  return value("cTitle");
}

function saveFieldShelf(kind, panel, content, title, source, field){
  content = String(content || "").trim();
  if(!panel || !content) return;
  panel.__shelfSeen = panel.__shelfSeen || {};
  var key = (field || "") + "\n" + content;
  if(panel.__shelfSeen[key]) return;
  panel.__shelfSeen[key] = true;
  var o = aiFieldObject(kind);
  panel.__shelfIds = panel.__shelfIds || [];
  saveShelfDraft({
    objectType: o.objectType, objectId: o.objectId, projectId: o.projectId,
    field: field || ("ai-field:" + kind), title: title || "", content: content,
    source: source || "field"
  }).then(function(d){
    if(!d || !d.id) return;
    panel.__shelfIds.push(d.id);
    panel.__shelfId = panel.__shelfId || d.id;
    if(panel.__shelfAdopted){
      API.post("/api/ai/shelf/" + encodeURIComponent(d.id) + "/feedback", { adopted: true }).catch(function(){ /* noop */ });
    }else if(panel.__shelfAdoptedPending){
      markShelfAdopted(panel);
    }
  }).catch(function(){ /* 草稿架保存失败不打断主流程 */ });
}

function markShelfAdopted(panel){
  if(!panel) return;
  var ids = panel.__shelfIds || [];
  if(!ids.length){ panel.__shelfAdoptedPending = true; return; }
  if(panel.__shelfAdopted) return;
  panel.__shelfAdopted = true;
  panel.__shelfAdoptedPending = false;
  ids.forEach(function(sid){
    API.post("/api/ai/shelf/" + encodeURIComponent(sid) + "/feedback", { adopted: true }).catch(function(){ /* noop */ });
  });
}

function intentDraftText(changes){
  return (changes || []).map(function(ch){
    if(ch.rows && ch.rows.length){
      return "【" + ch.label + "】\n" + ch.rows.map(function(r, i){
        return (i + 1) + ". " + r.action + (r.expected ? " → " + r.expected : "");
      }).join("\n");
    }
    return "【" + ch.label + "】\n" + (ch.nextText || ch.next || "");
  }).join("\n\n");
}

function openShelfForCurrent(){
  var kind = "";
  var anchor = document.activeElement && document.activeElement.closest
    ? document.activeElement.closest(".ai-field-panel,.ai-form-panel,.ai-demand-pop") : null;
  if(anchor){
    if(anchor.classList.contains("ai-form-panel")){
      var ctxF = formContext();
      kind = ctxF ? (ctxF.mode === "demand" ? "demand" : "task") : "task";
    }else if(anchor.classList.contains("ai-field-panel")){
      kind = anchor.__kind === "acceptance" ? "acceptance" : "task";
    }else{
      kind = anchor.getAttribute("data-dai-kind") || "demand";
    }
  }
  if(!kind){
    if(id("dlgDemand") && id("dlgDemand").classList.contains("open")) kind = "demand";
    else if(id("dlgNewReqDoc") && id("dlgNewReqDoc").classList.contains("open")) kind = "doc";
    else if(id("dlgVersion") && id("dlgVersion").classList.contains("open")) kind = "version";
    else if(id("dlgCase") && id("dlgCase").classList.contains("open")) kind = "case";
    else kind = "task";
  }
  var o = aiFieldObject(kind);
  var opts = {};
  if(o.objectId){
    var title = kind === "demand" || kind === "acceptance" ? value("dTitle")
      : (kind === "doc" || kind === "version" || kind === "case" ? daiShelfTitle(kind) : value("iTitle"));
    opts = { objectType: o.objectType, objectId: o.objectId, title: title };
  }
  openShelf(opts);
}

function insertFieldText(ta, content){
  var prev = String(ta.value || "");
  var next = prev.trim() ? prev.replace(/\s+$/, "") + "\n" + content : content;
  if(next.length > 2000) next = next.slice(0, 2000);
  ta.value = next;
  ta.dispatchEvent(new Event("input", { bubbles: true }));
  try{ ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }catch(e){ /* noop */ }
}

function insertDescriptionContent(mode, content){
  var ed = mode === "demand" ? demandDescEditable() : taskDescEditable();
  var has = !!plain(ed, 1);
  return writeDescription({ mode: mode }, content, has ? "append" : "replace");
}

function onShelfInsert(ev){
  var d = ev && ev.detail;
  if(!d || d.handled) return;
  var content = String(d.content || "").trim();
  if(!content) return;
  var field = String(d.field || "");
  var objType = String(d.objectType || "general");
  var demandOpen = !!(id("dlgDemand") && id("dlgDemand").classList.contains("open"));
  var taskOpen = !!(id("taskDrawer") && id("taskDrawer").classList.contains("on"));
  if(demandOpen && (objType === "demand" || objType === "general" || !objType)){
    var formCtx = formContext();
    if(/repro|复现/.test(field)) return;
    if(/acceptance|验收/.test(field)){
      var ta = id("dAccept");
      if(ta && !ta.disabled){
        insertFieldText(ta, content);
        d.handled = true;
        toast("已从草稿架恢复到验收标准", "fs");
        return;
      }
    }
    if(insertDescriptionContent("demand", content)){
      d.handled = true;
      toast("已从草稿架恢复到需求描述", "fs");
      return;
    }
  }
  if(taskOpen && (objType === "task" || objType === "bug" || objType === "general" || !objType)){
    if(/repro|复现/.test(field)){
      var ta2 = id("iReproSteps");
      if(ta2 && !ta2.disabled){
        insertFieldText(ta2, content);
        d.handled = true;
        toast("已从草稿架恢复到复现步骤", "fs");
        return;
      }
    }
    if(/completion|完成标准|taskdone/i.test(field)){
      if(appendDescriptionHtml({ mode: "task" }, textToHtml(content))){
        d.handled = true;
        toast("已从草稿架恢复到描述末尾", "fs");
        return;
      }
    }
    if(insertDescriptionContent("task", content)){
      d.handled = true;
      toast("已从草稿架恢复到工作项描述", "fs");
      return;
    }
  }
  if(objType === "doc" || /doc/.test(field)){
    if(/title|标题/i.test(field) && id("newReqDocTitle") && !id("newReqDocTitle").disabled){
      insertFieldText(id("newReqDocTitle"), content.split(/\n/)[0].slice(0, 100));
      d.handled = true;
      toast("已从草稿架恢复到文档名称", "fs");
      return;
    }
  }
  if(objType === "version" || /version/.test(field)){
    if(/desc|说明/.test(field) && id("vDesc") && !id("vDesc").disabled){
      insertFieldText(id("vDesc"), content);
      d.handled = true;
      toast("已从草稿架恢复到版本说明", "fs");
      return;
    }
  }
}

/* ==================== 助手页能力桥 ====================
   右下角助手只负责把能力 id 交回页面；这里复用已有的字段草稿与抽屉 AI 链路，
   配额、就绪检查、草稿对比与采纳都走各自原有流程，不另开口子。 */
function runPageCapability(capId){
  if(capId === "field.acceptance") return triggerFieldDraft("acceptance");
  if(capId === "field.task_done") return triggerFieldDraft("taskDone");
  if(capId === "case.steps"){
    runCaseSteps();
    return true;
  }
  return false;
}

/* 草稿按钮由 scan() 注入：目标表单没打开或只读时按钮不存在，返回 false 让调用方给出提示。
   编辑器可能晚于表单打开才就绪，注入前先等一小会儿，仍没有就自己补一次注入并触发。 */
function triggerFieldDraft(kind, attempt){
  attempt = attempt || 0;
  var hostId = kind === "acceptance" ? "dAccept" : "iDesc";
  var host = document.getElementById(hostId);
  var field = host && host.closest(".field");
  var btn = field && field.querySelector("[data-ai-field-btn]");
  if((!field || !btn) && attempt < 25){
    setTimeout(function(){ triggerFieldDraft(kind, attempt + 1); }, 80);
    return true;
  }
  if(!field) return false;
  if(field.getAttribute("data-ai-busy") === "1") return true;
  if(btn && !btn.disabled){
    btn.click();
    return true;
  }
  var label = kind === "acceptance"
    ? field.querySelector('label[for="dAccept"]')
    : (field.querySelector(".field-label") || field.previousElementSibling);
  inject(field, label, kind);
  btn = field.querySelector("[data-ai-field-btn]");
  if(btn && !btn.disabled){
    btn.click();
    return true;
  }
  field.setAttribute("data-ai-field", kind);
  var payload = collect(kind);
  if(!payload.projectId || !payload.title){
    toast(DRAFT[kind].missing, "warn");
    return true;
  }
  runRequest(field, kind, payload);
  return true;
}

export { initAiFields, runPageCapability };
