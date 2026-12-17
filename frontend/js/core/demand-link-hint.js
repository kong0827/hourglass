/* core/demand-link-hint.js · 工作项抽屉的「推荐关联需求」
 *
 * 边界（改之前先读）：
 *   1. 只读、只提示：不写库、不阻断提交，用户点一下才会把需求带进表单；
 *   2. 打分在后端完成（与关联治理同一口径），前端只负责触发与展示；
 *   3. 运行时注入，不改 task-drawer 的静态模板；
 *   4. 新建态与「编辑未关联需求的工作项」都推荐；已有选择、只读态不打扰；
 *   5. 没有匹配候选时给「新建需求」出口：预填工作项标题，建好自动选中。
 */
import { API } from "./api.js";
import { esc, toast } from "./ui.js";
import { demandNoText } from "../lib/format.js";
import { get as aiCap, ready as aiReady } from "./ai-actions.js";

var STYLE_ID = "demand-link-hint-style";
var DEBOUNCE_TITLE = 700;
var DEBOUNCE_DESC = 1400;
var MIN_CHARS = 3;
var MAX_DESC = 300;
var STATUS_TEXT = { review: "待评审", pass: "已通过", plan: "已排期", done: "已完成", closed: "已关闭" };
var state = {
  booted: false,
  timer: null,
  seq: 0,
  key: "",
  items: [],
  dirty: false,
  applying: false,
  aiBusy: false,
  aiError: "",
  aiCapBound: false,
  observer: null,
  demandObserver: null
};

function $(id) { return document.getElementById(id); }

function initDemandLinkHint() {
  if (state.booted) return;
  state.booted = true;
  ensureStyle();
  document.addEventListener("input", onInput, true);
  document.addEventListener("change", onChange, true);
  document.addEventListener("click", onClick, true);
  document.addEventListener("ds:view-change", reset);
  observeDrawer();
  observeDemandSelect();
}

/* ==================== 触发条件 ==================== */

function drawerOpen() {
  var drawer = $("taskDrawer");
  return !!(drawer && drawer.classList.contains("on"));
}

function els() {
  return { title: $("iTitle"), desc: $("iDesc"), req: $("iReq"), sel: $("iDemand"), hint: $("iDemandHint") };
}

function eligible() {
  if (!drawerOpen()) return false;
  var e = els();
  if (!e.title || !e.sel || !e.req) return false;
  if (e.sel.disabled) return false; // 只读态改不了关联，不提示
  if (e.sel.getAttribute("data-ready") !== "1") return false; // 候选就绪后再查，避免点进加载中的下拉
  if ((e.sel.value || "") !== "") return false; // 新建手选或编辑态原有需求：都不再推荐
  if (!String(e.req.value || "")) return false; // 未选项目时后端也没有候选口径
  return String(e.title.value || "").trim().replace(/\s+/g, "").length >= MIN_CHARS;
}

function onInput(e) {
  var t = e.target;
  if (!t) return;
  if (t.id === "iTitle") {
    state.dirty = false;
    schedule(DEBOUNCE_TITLE);
    return;
  }
  if (t.id === "iDesc" || (t.closest && t.closest("#iDesc"))) schedule(DEBOUNCE_DESC);
}

function onChange(e) {
  var t = e.target;
  if (!t || !t.id) return;
  if (t.id === "iReq") {
    state.dirty = false;
    schedule(200);
    return;
  }
  if (t.id === "iDemand" && !state.applying) {
    /* 用户自己挑过（含「不关联」）就不再弹推荐，直到标题或项目变化 */
    state.dirty = true;
    hide();
  }
}

function schedule(delay) {
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = null;
  }
  if (!eligible() || state.dirty) {
    hide();
    return;
  }
  state.timer = setTimeout(function () {
    state.timer = null;
    run();
  }, delay || DEBOUNCE_TITLE);
}

function readDesc() {
  var el = $("iDesc");
  if (!el) return "";
  return String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, MAX_DESC);
}

function run() {
  if (!eligible() || state.dirty) {
    hide();
    return;
  }
  var e = els();
  var payload = {
    projectId: e.req.value,
    title: String(e.title.value || "").trim(),
    description: readDesc()
  };
  var key = payload.projectId + "|" + payload.title + "|" + payload.description.slice(0, 120);
  if (key === state.key) return;
  var seq = ++state.seq;
  API.get("/api/demands/link-suggestions", payload).then(function (res) {
    if (seq !== state.seq || !eligible() || state.dirty) return;
    state.key = key;
    state.items = (res && res.items) || [];
    render();
  }).catch(function () {
    /* 推荐失败就当没有：不能因为查推荐打扰正在建单的人 */
    if (seq === state.seq) hide();
  });
}

/* ==================== 注入与渲染 ==================== */

function boxOf(create) {
  var box = document.querySelector("[data-demand-link-hint]");
  if (box || !create) return box;
  var hint = $("iDemandHint");
  if (!hint || !hint.parentNode) return null;
  box = document.createElement("div");
  box.className = "demand-link-hint";
  box.setAttribute("data-demand-link-hint", "");
  box.setAttribute("role", "status");
  box.setAttribute("aria-live", "polite");
  box.hidden = true;
  hint.parentNode.insertBefore(box, hint.nextSibling);
  return box;
}

function hide() {
  var box = boxOf(false);
  if (box) {
    box.hidden = true;
    box.innerHTML = "";
  }
}

function readDraftDesc() {
  var el = $("iDesc");
  if (!el) return "";
  return String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 4000);
}

function render() {
  var box = boxOf(true);
  if (!box) return;
  if (!state.items.length) {
    var cfgLink = /配置|AI|Key|密钥|模型|额度|能力/.test(state.aiError || "")
      ? ' <a href="#/profile" target="_blank" rel="noopener">去 AI 设置</a>' : "";
    box.innerHTML = '<div class="dlh-head"><b>暂无匹配需求</b><span>同项目没有在办需求与当前标题相近</span></div>'
      + '<div class="dlh-empty"><span>可用 AI 起草一条新需求，或手动新建；建好会自动选入表单，保存工作项后生效。</span>'
      + '<button class="btn soft xs dlh-ai' + (state.aiBusy ? " loading" : "") + '" type="button" data-dlh-ai'
      + (state.aiBusy ? ' disabled aria-busy="true"' : '') + '>'
      + '<span>' + (state.aiBusy ? "AI 起草中…" : "AI 起草并选用") + '</span></button>'
      + '<button class="btn ghost xs" type="button" data-dlh-new>手动新建</button></div>'
      + (state.aiError ? '<div class="dlh-ai-err">' + esc(state.aiError) + cfgLink + '</div>' : '');
    box.hidden = false;
    decorateAi();
    return;
  }
  var rows = state.items.map(function (it) {
    var no = demandNoText(it.itemNo);
    var meta = [STATUS_TEXT[it.status] || it.status || "", it.reason || "",
      it.lowConfidence ? "建议核对" : ""].filter(Boolean).join(" · ");
    return '<li><button class="dlh-row" type="button" data-dlh-id="' + esc(it.id || "") + '"'
      + ' data-dlh-title="' + esc(it.title || "") + '" data-dlh-status="' + esc(it.status || "") + '">'
      + '<span class="dlh-main"><span class="dlh-title">'
      + (no ? '<i class="dlh-no">' + esc(no) + "</i> " : "") + esc(it.title || "") + "</span>"
      + '<span class="dlh-meta">' + esc(meta) + "</span></span>"
      + '<span class="dlh-pick" title="填入下方「关联需求」，保存工作项后生效">选用</span></button></li>';
  }).join("");
  box.innerHTML = '<div class="dlh-head"><b>推荐关联需求</b>'
    + '<span>按标题与描述的字面相似度，仅供参考；点「选用」只填入表单，保存工作项后才会建立关联</span></div>'
    + '<ul class="dlh-list">' + rows + "</ul>";
  box.hidden = false;
}

function decorateAi() {
  var box = boxOf(false);
  var b = box && box.querySelector("[data-dlh-ai]");
  if (!b || state.aiBusy) return;
  if (!state.aiCapBound) {
    state.aiCapBound = true;
    aiReady(function () {
      var bx = boxOf(false);
      if (bx && bx.querySelector("[data-dlh-ai]")) decorateAi();
    });
  }
  var cap = aiCap("demand.from_task");
  if (!cap) return;
  var off = cap.available === false;
  b.classList.toggle("is-off", off);
  if (off) {
    var reason = cap.unavailableReason || "AI 当前不可用，请先在个人设置中开通";
    b.setAttribute("aria-disabled", "true");
    b.title = reason;
  } else {
    b.removeAttribute("aria-disabled");
    var qh = cap.dailyLimit != null && cap.remainingToday != null
      ? "（今日剩余 " + cap.remainingToday + " 次）" : "";
    b.title = "用 AI 根据当前工作项起草一条需求，打开新建表单确认后创建并选入本工作项，保存后生效" + qh;
  }
}

/* ==================== 交互 ==================== */

function onClick(e) {
  var pick = e.target.closest && e.target.closest("[data-dlh-id]");
  if (pick) {
    e.preventDefault();
    pickDemand(pick.getAttribute("data-dlh-id"), pick.getAttribute("data-dlh-title"));
    return;
  }
  if (e.target.closest && e.target.closest("[data-dlh-new]")) {
    e.preventDefault();
    createDemand();
    return;
  }
  if (e.target.closest && e.target.closest("[data-dlh-ai]")) {
    e.preventDefault();
    startAiCreateDemand();
  }
}

function pickDemand(id, title) {
  if (!id) return;
  var e = els();
  applySelection({ id: id, title: title || "", status: "", reqId: e.req ? e.req.value : "" });
  state.dirty = true;
  state.items = [];
  hide();
}

/* 下拉由 demands 模块异步填充：没就绪时先等，就绪后缺选项就补一条再选中 */
function applySelection(info, tries) {
  tries = tries || 0;
  var e = els();
  if (!e.sel || !drawerOpen()) return;
  if (e.sel.getAttribute("data-ready") !== "1") {
    if (tries < 20) setTimeout(function () { applySelection(info, tries + 1); }, 150);
    else toast("需求列表还没加载好，请稍后在下拉里选择", "warn");
    return;
  }
  if (!optionOf(e.sel, info.id)) {
    var opt = document.createElement("option");
    opt.value = info.id;
    opt.textContent = (info.title || info.id)
      + (STATUS_TEXT[info.status] ? "（" + STATUS_TEXT[info.status] + "）" : "");
    if (info.reqId) opt.setAttribute("data-req", info.reqId);
    if (info.status) opt.setAttribute("data-status", info.status);
    e.sel.appendChild(opt);
  }
  state.applying = true;
  e.sel.value = info.id;
  e.sel.dispatchEvent(new Event("change", { bubbles: true }));
  state.applying = false;
  toast("已选入关联需求，保存工作项后生效", "fs");
}

function optionOf(sel, id) {
  for (var i = 0; i < sel.options.length; i++) {
    if (sel.options[i].value === id) return sel.options[i];
  }
  return null;
}

function startAiCreateDemand() {
  if (state.aiBusy) return;
  var e = els();
  if (!e.title || !e.req) return;
  var title = String(e.title.value || "").trim();
  var reqId = String(e.req.value || "");
  if (!reqId) { toast("先选择所属项目，再让 AI 起草需求", "warn"); return; }
  if (!title) { toast("先填写工作项标题，再让 AI 起草需求", "warn"); return; }
  var cap = aiCap("demand.from_task");
  if (cap && cap.available === false) {
    toast(cap.unavailableReason || "这个 AI 能力当前不可用", "warn");
    return;
  }
  state.aiBusy = true;
  state.aiError = "";
  render();
  API.post("/api/ai/drafts/demand-from-task", {
    projectId: reqId,
    title: title,
    description: readDraftDesc(),
    hint: ""
  }).then(function (res) {
    state.aiBusy = false;
    if (!drawerOpen()) return;
    var now = els();
    if (!now.title || !now.req || String(now.title.value || "").trim() !== title || String(now.req.value || "") !== reqId) {
      state.aiError = "工作项标题或项目已变化，已丢弃这次 AI 草稿，请重新发起";
      render();
      return;
    }
    if (!res || !res.title) {
      state.aiError = "AI 没有起草出可用的需求内容，请稍后重试";
      render();
      return;
    }
    import("../views/demands.js").then(function (m) {
      m.openNewDemand({
        reqId: reqId,
        title: res.title || title,
        description: res.description || "",
        acceptText: res.acceptance || "",
        itemKind: res.itemKind || "",
        priority: res.priority || "",
        categoryId: res.categoryId || "",
        categoryName: res.categoryName || "",
        aiFromTask: true,
        aiNote: res.note || "",
        onCreated: function (id, meta) {
          state.key = "";
          pickDemand(id, (meta && meta.title) || res.title || title);
        }
      });
    }).catch(function () {
      toast("打不开新建需求，请到需求池新建", "warn");
    });
  }).catch(function (ex) {
    state.aiBusy = false;
    if (!drawerOpen()) return;
    state.aiError = (ex && ex.message) || "AI 起草失败，请稍后重试";
    render();
  });
}

function createDemand() {
  var e = els();
  if (!e.title) return;
  var title = String(e.title.value || "").trim();
  var reqId = String(e.req ? e.req.value : "");
  if (!reqId) {
    toast("先选择所属项目，再新建需求", "warn");
    return;
  }
  import("../views/demands.js").then(function (m) {
    m.openNewDemand({
      title: title,
      reqId: reqId,
      onCreated: function (id, meta) {
        state.key = "";
        pickDemand(id, (meta && meta.title) || title);
      }
    });
  }).catch(function () {
    toast("打不开新建需求，请到需求池新建", "warn");
  });
}

/* ==================== 生命周期 ==================== */

function observeDrawer() {
  var drawer = $("taskDrawer");
  if (!drawer || !window.MutationObserver) return;
  state.observer = new MutationObserver(function () {
    if (drawer.classList.contains("on")) {
      /* 新建页重新打开时按已填好的标题再查一次 */
      if (eligible()) schedule(300);
    } else {
      reset();
    }
  });
  state.observer.observe(drawer, { attributes: true, attributeFilter: ["class"] });
}

/* 编辑态标题/项目由代码回填、不触发 input：等需求候选就绪（data-ready）后再查一次 */
function observeDemandSelect() {
  var sel = $("iDemand");
  if (!sel || !window.MutationObserver) return;
  state.demandObserver = new MutationObserver(function () {
    if (eligible()) schedule(200);
    else hide();
  });
  state.demandObserver.observe(sel, { attributes: true, attributeFilter: ["data-ready", "disabled"] });
}

function reset() {
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = null;
  }
  state.seq++;
  state.key = "";
  state.items = [];
  state.dirty = false;
  state.applying = false;
  state.aiBusy = false;
  state.aiError = "";
  hide();
}

/* ==================== 样式（注入避免改公共 CSS） ==================== */

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  var st = document.createElement("style");
  st.id = STYLE_ID;
  st.textContent =
    '.demand-link-hint{margin:8px 0 4px;padding:10px 12px;border:1px solid var(--border,#E4E7EC);'
    + 'border-radius:10px;background:var(--surface-2,#F2F4F7);}'
    + '.demand-link-hint[hidden]{display:none;}'
    + '.dlh-head{display:flex;align-items:baseline;gap:8px;font-size:12px;line-height:18px;color:var(--text-3,#667085);}'
    + '.dlh-head b{font-size:12px;font-weight:650;color:var(--text-2,#475467);white-space:nowrap;}'
    + '.dlh-head span{flex:1;min-width:0;}'
    + '.dlh-list{list-style:none;margin:6px 0 0;padding:0;display:flex;flex-direction:column;gap:6px;}'
    + '.dlh-row{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:1px solid var(--border,#E4E7EC);'
    + 'border-radius:8px;background:var(--surface,#fff);padding:6px 8px;font:inherit;color:inherit;cursor:pointer;}'
    + '.dlh-row:hover{border-color:var(--border-strong,#D0D5DD);background:var(--surface-2,#F8FAFC);}'
    + '.dlh-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px;}'
    + '.dlh-title{font-size:12px;line-height:18px;color:var(--text,#101828);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
    + '.dlh-no{font-family:var(--mono,ui-monospace,Menlo,monospace);color:var(--text-3,#667085);font-style:normal;}'
    + '.dlh-meta{font-size:11px;line-height:16px;color:var(--text-3,#667085);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
    + '.dlh-pick{flex:none;font-size:11px;line-height:16px;color:var(--info,#3370ff);}'
    + '.dlh-empty{display:flex;align-items:center;gap:8px;margin-top:6px;flex-wrap:wrap;}'
    + '.dlh-empty span{flex:1;min-width:0;font-size:11px;line-height:16px;color:var(--text-3,#667085);}'
    + '.dlh-empty .btn{margin-top:0;white-space:nowrap;}'
    + '.dlh-ai.is-off{background:var(--surface-sunken,#F2F4F7);border-color:var(--border,#E4E7EC);color:var(--text-3,#667085);}'
    + '.dlh-ai-err{margin-top:6px;font-size:11px;line-height:16px;color:var(--danger-fg,#cf1322);}'
    + '.dlh-ai-err a{color:var(--primary-fg,#3370ff);text-decoration:underline;text-underline-offset:2px;margin-left:2px;white-space:nowrap;}';
  document.head.appendChild(st);
}

export { initDemandLinkHint };
