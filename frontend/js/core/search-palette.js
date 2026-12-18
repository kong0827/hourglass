/* core/search-palette · 全局搜索（Cmd/Ctrl+K）：项目 / 分支 / 工作项 / 文档 / 需求 / 用例一次聚合 */

import { API } from "./api.js";
import { $, taskDrawer } from "./dom.js";
import { COLUMNS } from "../lib/format.js";
import { showProjectCockpit, showView } from "./router.js";
import { reqSetId, rt, setNameById } from "./state.js";
import { openTaskById } from "./task-actions.js";
import { clearRecentVisits, recentVisits, recordRecentVisit } from "./recent-visits.js";
import { emitChanged } from "./reminders.js";
import { tryCloseTaskDrawer } from "./task-drawer.js";
import { UI, esc, toast } from "./ui.js";

var TYPE_META = {
  project: { label: "项目", icon: "项" },
  branch:  { label: "分支", icon: "分" },
  task:    { label: "工作项", icon: "任" },
  doc:     { label: "文档", icon: "文" },
  attachment: { label: "附件", icon: "附" },
  demand:  { label: "需求", icon: "需" },
  case:    { label: "用例", icon: "测" }
};
var TYPE_ORDER = { project:0, branch:1, task:2, doc:3, attachment:4, demand:5, case:6 };
/* 附件跳转按所属对象走：task/demand/doc/case 与各自实体的打开方式一致 */
var ATTACH_TARGET = { task: "任务", demand: "需求", doc: "文档", case: "用例" };
var BRANCH_STATUS = { dev:"开发中", testing:"待测试", merging:"待合并", released:"已发布" };
var DOC_TYPE = { requirement: "需求文档", technical: "技术方案", acceptance: "测试验收" };
var DEMAND_STATUS = { review: "待评审", pass: "已通过", plan: "已排期", done: "已完成", closed: "已关闭", rej: "已拒绝", canceled: "已取消", cancelled: "已取消" };
var CASE_STATUS = { passed: "通过", failed: "失败", blocked: "阻塞" };
var PROJECT_STATUS = { active: "进行中", done: "已完成", hold: "已搁置" };
var TASK_SCOPE_LABEL = { mine: "我负责", blocked: "仅被阻塞", overdue: "已逾期" };
/* 状态取值跨实体，按类型切换候选；未选类型时状态不可用，避免「已通过」被拿去筛工作项 */
var STATUS_OPTIONS = {
  project: [["active", "进行中"], ["done", "已完成"], ["hold", "已搁置"]],
  doc: [["draft", "草稿"], ["active", "进行中"], ["done", "已完成"]],
  demand: [["review", "待评审"], ["pass", "已通过"], ["plan", "已排期"], ["done", "已完成"], ["closed", "已关闭"], ["rej", "已拒绝"], ["canceled", "已取消"]],
  case: [["untested", "未执行"], ["passed", "通过"], ["failed", "失败"], ["blocked", "阻塞"], ["skipped", "跳过"]]
};

var inputEl, resultsEl, scopeEl, filtersEl;
var typeEl, projectEl, versionEl, statusEl, ownerEl, fromEl, toEl, clearBtn, saveBtn, quickEl;
var taskScope = "";
var modeEls, modeRowEl, captureWrap, parseBarEl, capPreviewEl, capExamplesEl, capSuccessEl, capClearEl, capTargetEl;
var footSearchEl, footCaptureEl, capSaveEl;
var captureMode = false;
/* 记一条的落点：reminder=定时提醒（默认）/ lead=业务线索（记入线索池待梳理） */
var capTarget = "reminder";
var CAP_EXAMPLES = {
  reminder: [
    ["提醒我", "明天下午三点提醒我问张三要测试报告"],
    ["提醒同事", "下周一 9 点提醒张三看支付回调文档"],
    ["不写时间", "记一条 把发布检查清单补完"]
  ],
  lead: [
    ["客户诉求", "客户反馈导出报表超过 5 万行会超时，希望支持分批导出"],
    ["销售线索", "销售反馈客户希望按项目集查看工时汇总"],
    ["内部建议", "建议需求评审支持一键催办"]
  ]
};
var capBusy = false;
var timer = null;
var seq = 0;
var hits = [];
var ragSeq = 0;
var ragState = null;
var hitsMore = false;
var loadingMore = false;
var active = -1;
var recent = [];
var saved = [];
var projects = [];
var versions = [];
var members = [];
var optionsWs = "";
var RECENT_MAX = 5;

function wsId(){ return (rt.currentWs && rt.currentWs.id) || "none"; }
function userId(){ return (rt.currentUser && rt.currentUser.id) || "anon"; }
function wsName(){ return (rt.currentWs && rt.currentWs.name) || ""; }
/* 最近搜索必须按账号隔离：同一浏览器切换账号后不能看到上一个人的搜索历史 */
function recentKey(){ return "ds.search.recent:" + userId() + ":" + wsId(); }

function loadRecent(){
  recent = [];
  try{
    /* 旧 key 只按空间存，可能泄露其他账号的搜索历史，升级后清掉 */
    localStorage.removeItem("ds.search.recent:" + wsId());
    var raw = localStorage.getItem(recentKey());
    var rows = raw ? JSON.parse(raw) : [];
    if(Array.isArray(rows)) recent = rows.filter(function(x){ return x && x.q; }).slice(0, RECENT_MAX);
  }catch(e){ recent = []; }
}
function saveRecent(){
  try{ localStorage.setItem(recentKey(), JSON.stringify(recent)); }catch(e){ /* 存不下就不记 */ }
}
function remember(q, h){
  q = String(q || "").trim();
  if(!q) return;
  var meta = TYPE_META[h.type] ? TYPE_META[h.type].label : "结果";
  if(h.title) meta += " · " + h.title;
  recent = recent.filter(function(x){ return x.q !== q; });
  recent.unshift({ q: q, meta: meta });
  if(recent.length > RECENT_MAX) recent = recent.slice(0, RECENT_MAX);
  saveRecent();
}

/* ---------- 结构化范围 ---------- */
function filtersFromEls(){
  return {
    type: typeEl ? typeEl.value : "",
    reqId: projectEl ? projectEl.value : "",
    versionId: versionEl ? versionEl.value : "",
    status: statusEl ? statusEl.value : "",
    owner: ownerEl ? ownerEl.value : "",
    from: fromEl ? fromEl.value : "",
    to: toEl ? toEl.value : "",
    taskScope: taskScope
  };
}
function hasScope(f){
  f = f || filtersFromEls();
  return !!(f.type || f.reqId || f.versionId || f.status || f.owner || f.from || f.to || f.taskScope);
}
var PER = 6;

function queryParams(q, offset){
  var f = filtersFromEls();
  var p = { q: q, limit: PER };
  ["type", "reqId", "versionId", "status", "owner", "from", "to", "taskScope"].forEach(function(k){
    if(f[k]) p[k] = f[k];
  });
  if(offset > 0) p.offset = offset;
  return p;
}
function fillSelect(sel, rows, placeholder, keep){
  if(!sel) return;
  var html = '<option value="">' + esc(placeholder) + '</option>' + rows.map(function(o){
    return '<option value="' + esc(o.value) + '">' + esc(o.label) + '</option>';
  }).join("");
  sel.innerHTML = html;
  if(keep && rows.some(function(o){ return o.value === keep; })) sel.value = keep;
}
function syncStatusOptions(type, keep){
  if(!statusEl) return;
  var rows = type === "task"
    ? COLUMNS.map(function(c){ return { value: c.id, label: c.name }; })
    : type ? (STATUS_OPTIONS[type] || []).map(function(o){ return { value: o[0], label: o[1] }; }) : [];
  var usable = rows.length > 0;
  statusEl.disabled = !usable;
  fillSelect(statusEl, rows, usable ? "全部状态" : (type ? "全部状态" : "先选类型"), keep);
}
/* 项目/版本/负责人候选只拉一次；项目下拉用于把「3 步内定位」缩到项目范围 */
function loadProjects(){
  return API.getAllPages("/api/reqs").then(function(list){
    projects = (list || []).filter(function(r){ return r && r.id; })
      .map(function(r){ return { value: r.id, label: r.name || r.id }; });
    fillSelect(projectEl, projects, "全部项目", projectEl ? projectEl.value : "");
  }).catch(function(){ /* 项目候选失败不挡搜索 */ });
}
function loadMembers(){
  var ws = rt.currentWs;
  members = (rt.wsMembersCache || []).slice();
  if(members.length) { paintMembers(); return Promise.resolve(); }
  if(!ws || ws.type !== "shared"){
    members = rt.currentUser ? [{ userId: rt.currentUser.id, displayName: rt.currentUser.displayName || rt.currentUser.username }] : [];
    paintMembers();
    return Promise.resolve();
  }
  return API.getAllPages("/api/workspaces/" + encodeURIComponent(ws.id) + "/members").then(function(list){
    members = list || [];
    paintMembers();
  }).catch(function(){ paintMembers(); });
}
function paintMembers(){
  fillSelect(ownerEl, members.filter(function(m){ return m && m.userId; }).map(function(m){
    return { value: m.userId, label: m.displayName || m.username || m.userId };
  }), "全部负责人", ownerEl ? ownerEl.value : "");
}
var versionSeq = 0;
function loadVersions(reqId, keep){
  var my = ++versionSeq;
  versions = [];
  if(versionEl) versionEl.disabled = true;
  fillSelect(versionEl, [], "全部版本");
  if(!reqId) return Promise.resolve();
  /* 覆盖该项目的集级版本也可以作为搜索过滤条件 */
  return API.getAllPages("/api/versions", { reqId: reqId, includeCovering: 1 }).then(function(list){
    if(my !== versionSeq) return;
    versions = (list || []).filter(function(v){ return v && v.id; }).map(function(v){
      return { value: v.id, label: v.name || v.id };
    });
    fillSelect(versionEl, versions, "全部版本", keep || "");
    if(versionEl) versionEl.disabled = versions.length === 0;
  }).catch(function(){ if(my === versionSeq && versionEl) versionEl.disabled = true; });
}
function ensureOptions(){
  var ws = wsId();
  if(optionsWs === ws) return Promise.resolve();
  optionsWs = ws;
  projects = [];
  versions = [];
  versionSeq++;
  fillSelect(projectEl, [], "全部项目");
  fillSelect(versionEl, [], "全部版本");
  if(versionEl) versionEl.disabled = true;
  syncStatusOptions(typeEl ? typeEl.value : "", "");
  return Promise.all([loadProjects(), loadMembers()]);
}
function updateFilterUI(){
  if(clearBtn) clearBtn.hidden = !hasScope();
  if(saveBtn) saveBtn.disabled = false;
}
/* 快捷范围与类型下拉同源：选中「我负责 / 仅阻塞 / 已逾期」会自动切到工作项 */
function syncQuickChips(){
  if(!quickEl) return;
  Array.prototype.slice.call(quickEl.querySelectorAll("[data-task-scope]")).forEach(function(b){
    var on = b.getAttribute("data-task-scope") === taskScope;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
}
function setTaskScope(next){
  taskScope = next || "";
  syncQuickChips();
  updateFilterUI();
}
function resetFilters(){
  [typeEl, projectEl, versionEl, statusEl, ownerEl, fromEl, toEl].forEach(function(el){ if(el) el.value = ""; });
  versionSeq++;
  if(versionEl) versionEl.disabled = true;
  fillSelect(versionEl, [], "全部版本");
  syncStatusOptions("", "");
  setTaskScope("");
  updateFilterUI();
}
function filterSummary(f){
  var parts = [];
  if(f.type && TYPE_META[f.type]) parts.push(TYPE_META[f.type].label);
  if(f.reqId){
    var p = projects.filter(function(o){ return o.value === f.reqId; })[0];
    parts.push(p ? p.label : f.reqId);
  }
  if(f.versionId){
    var v = versions.filter(function(o){ return o.value === f.versionId; })[0];
    parts.push(v ? v.label : f.versionId);
  }
  if(f.status){
    var label = "";
    var rows = f.type === "task" ? COLUMNS.map(function(c){ return [c.id, c.name]; }) : (STATUS_OPTIONS[f.type] || []);
    rows.forEach(function(o){ if(o[0] === f.status) label = o[1]; });
    parts.push(label || f.status);
  }
  if(f.owner){
    var m = members.filter(function(x){ return x.userId === f.owner; })[0];
    parts.push(m ? (m.displayName || m.username || m.userId) : f.owner);
  }
  if(f.from || f.to) parts.push((f.from || "…") + " 至 " + (f.to || "…"));
  if(f.taskScope && TASK_SCOPE_LABEL[f.taskScope]) parts.push(TASK_SCOPE_LABEL[f.taskScope]);
  return parts;
}

/* ---------- 保存的搜索（复用 /api/views，scope=search） ---------- */
function viewParams(v){
  var p = v && v.params;
  if(typeof p === "string"){
    try{ p = JSON.parse(p); }catch(e){ return null; }
  }
  return p && typeof p === "object" && !Array.isArray(p) ? p : null;
}
function loadSaved(){
  return API.get("/api/views").then(function(list){
    saved = (list || []).map(function(v){
      var p = viewParams(v);
      return p && p.scope === "search" ? { id: v.id, name: v.name, p: p } : null;
    }).filter(Boolean);
    if(!hits.length) renderIdle();
  }).catch(function(){ saved = []; });
}
function saveSearch(){
  var f = filtersFromEls();
  var q = inputEl ? String(inputEl.value || "").trim() : "";
  if(!q && !hasScope(f)){ toast("先输入关键词或选择筛选条件", "warn"); return; }
  var params = { scope: "search" };
  if(q) params.q = q;
  ["type", "reqId", "versionId", "status", "owner", "from", "to", "taskScope"].forEach(function(k){ if(f[k]) params[k] = f[k]; });
  var parts = filterSummary(f);
  var suggest = q || parts.join(" ") || "搜索";
  UI.showPrompt({
    title: "保存搜索", desc: "保存后可在「保存的搜索」里一键复用",
    label: "名称", value: suggest.slice(0, 20), maxLength: 20, required: true
  }).then(function(name){
    if(!name) return;
    API.post("/api/views", { name: name, params: JSON.stringify(params) }).then(function(){
      toast("已保存搜索「" + name + "」", "fs");
      loadSaved();
    }).catch(function(ex){ toast(ex.message || "保存失败", "bad"); });
  });
}
function applySaved(item){
  if(!item || !item.p) return;
  var p = item.p;
  if(timer){ clearTimeout(timer); timer = null; }
  if(inputEl) inputEl.value = p.q || "";
  if(typeEl) typeEl.value = p.type || "";
  syncStatusOptions(typeEl ? typeEl.value : "", p.status || "");
  if(projectEl) projectEl.value = p.reqId || "";
  if(ownerEl) ownerEl.value = p.owner || "";
  if(fromEl) fromEl.value = p.from || "";
  if(toEl) toEl.value = p.to || "";
  setTaskScope(p.taskScope || "");
  updateFilterUI();
  /* 版本下拉是异步加载的：等候选就位再查，否则第一次查询会丢掉版本条件 */
  Promise.resolve(loadVersions(projectEl ? projectEl.value : "", p.versionId || "")).then(function(){
    updateFilterUI();
    query(p.q || "");
  });
}
function deleteSaved(id){
  if(!id) return;
  API.del("/api/views/" + encodeURIComponent(id)).then(function(){
    saved = saved.filter(function(s){ return s.id !== id; });
    toast("已删除保存的搜索", "fs");
    renderIdle();
  }).catch(function(ex){ toast(ex.message || "删除失败", "bad"); });
}

function branchMeta(h){
  var parts = [BRANCH_STATUS[h.status] || "分支"];
  var v = h.versionName || (h.versions && h.versions[0] && h.versions[0].name) || "";
  if(v) parts.push(v);
  if(h.owner) parts.push(h.owner);
  return parts.join(" · ");
}

function metaText(h){
  if(h.type === "branch") return branchMeta(h);
  if(h.type === "project"){
    /* 项目命中带上项目集，跨项目同名时能分清归属 */
    return [setNameById(reqSetId(h.id)), PROJECT_STATUS[h.status] || "项目"].filter(Boolean).join(" · ");
  }
  var parts = [];
  /* 章节命中：正文标题做主标题，文档名并入 meta，一眼看出命中在哪一篇的哪一节 */
  if(h.type === "doc" && h.section) parts.push(h.title);
  if(h.reqName) parts.push(h.reqName);
  if(h.type === "doc" && h.extra) parts.push(DOC_TYPE[h.extra] || h.extra);
  if(h.type === "case" && h.extra) parts.push(h.extra);
  if(h.type === "task" && h.extra) parts.push(h.extra);
  if(h.type === "demand" && h.extra) parts.push(h.extra);
  if(h.type === "demand") parts.push(DEMAND_STATUS[h.status] || "");
  if(h.type === "case") parts.push(CASE_STATUS[h.status] || "未执行");
  if(h.type === "doc") parts.push(h.status === "published" ? "已发布" : "草稿");
  if(h.type === "attachment"){
    var tk = ATTACH_TARGET[h.targetKind] || "所属";
    parts.push(h.targetTitle ? tk + "《" + h.targetTitle + "》" : tk);
  }
  return parts.filter(Boolean).join(" · ");
}

function scopeMessage(){
  var name = wsName();
  return name
    ? "只在「" + name + "」内搜索；切换空间后在对应空间内查找"
    : "只在当前空间内搜索；切换空间后在对应空间内查找";
}

/* 文档 brief 来自 Markdown：表格片段会带出「| --- |」这类结构符号，
   摘要里只保留可读文字，分隔符换成间隔点 */
function readableSnippet(snippet){
  if(String(snippet).indexOf("|") < 0) return snippet;
  return snippet.replace(/\s*\|\s*/g, " · ")
    .replace(/(?:·\s*)?-{3,}(?:\s*·)?/g, " ")
    .replace(/(\s*·\s*)+/g, " · ")
    .replace(/^\s*·\s*|\s*·\s*$/g, "")
    .replace(/\s{2,}/g, " ").trim();
}

/* 先分段转义再包 mark：关键词含 & < > 等字符时也不会破坏转义或注入标签 */
function highlightHTML(text, q){
  text = String(text == null ? "" : text);
  var kw = String(q || "").trim();
  if(!kw) return esc(text);
  var lower = text.toLowerCase(), needle = kw.toLowerCase();
  var out = "", i = 0;
  for(;;){
    var idx = lower.indexOf(needle, i);
    if(idx < 0){ out += esc(text.slice(i)); break; }
    out += esc(text.slice(i, idx)) + "<mark>" + esc(text.slice(idx, idx + kw.length)) + "</mark>";
    i = idx + kw.length;
  }
  return out;
}
function snippetHTML(snippet, q){
  return highlightHTML(readableSnippet(snippet), q);
}

function idleHTML(){
  var html = "";
  var visits = recentVisits();
  if(visits.length){
    html += '<div class="palette-recent-head"><span>最近访问</span>'
      + '<button type="button" class="palette-clear" data-visit-clear>清除</button></div>';
    visits.forEach(function(v, i){
      var vm = TYPE_META[v.type] || { label: "访问", icon: "•" };
      html += '<button class="palette-item palette-visit" type="button" data-visit="' + i + '">'
        + '<span class="palette-ic" aria-hidden="true">' + vm.icon + '</span>'
        + '<span class="palette-body"><span class="palette-title">' + esc(v.title) + '</span>'
        + '<span class="palette-meta">' + esc(v.meta || vm.label) + '</span></span>'
        + '</button>';
    });
  }
  if(recent.length){
    html += '<div class="palette-recent-head"><span>最近搜索</span>'
      + '<button type="button" class="palette-clear" data-recent-clear>清除</button></div>';
    recent.forEach(function(r, i){
      html += '<button class="palette-recent" type="button" data-recent="' + i + '">'
        + '<span class="palette-recent-ic" aria-hidden="true">'
        + '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="10" cy="10" r="7"/><path d="M10 6.4V10l2.6 1.8"/></svg>'
        + '</span>'
        + '<span class="palette-body"><span class="palette-title">' + esc(r.q) + '</span>'
        + '<span class="palette-meta">' + esc(r.meta || "搜索") + '</span></span>'
        + '</button>';
    });
  }else{
    /* 最近搜索为空但已有最近访问时，这块提示会像压在一段内容下面的空态，先不显示 */
    if(!visits.length && !saved.length){
      html += '<div class="palette-empty">输入关键词，或先按类型 / 项目 / 状态收窄范围</div>';
    }
  }
  if(saved.length){
    html += '<div class="palette-saved-head"><span>保存的搜索</span><span>' + saved.length + '</span></div>';
    saved.forEach(function(s, i){
      var meta = filterSummary(s.p).join(" · ");
      if(s.p.q) meta = "“" + s.p.q + "”" + (meta ? " · " + meta : "");
      html += '<div class="palette-saved">'
        + '<button class="palette-saved-open" type="button" data-saved="' + i + '">'
        + '<span class="palette-saved-ic" aria-hidden="true">'
        + '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h10v14l-5-3-5 3z"/></svg>'
        + '</span>'
        + '<span class="palette-body"><span class="palette-title">' + esc(s.name) + '</span>'
        + '<span class="palette-meta">' + esc(meta || "全部内容") + '</span></span>'
        + '</button>'
        + '<button class="palette-saved-del" type="button" data-saved-del="' + i + '" title="删除「' + esc(s.name) + '」" aria-label="删除保存的搜索">×</button>'
        + '</div>';
    });
  }
  html += '<button class="palette-ask-ai" type="button" data-ask-ai>✦ 问问沙漏</button>';
  html += '<button class="palette-ask-ai palette-ask-rag" type="button" data-rag-ask>✦ AI 语义检索并回答</button>';
  html += renderRag();
  html += '<div class="palette-scope-note">' + esc(scopeMessage()) + '</div>';
  return html;
}

function renderIdle(){
  active = -1;
  resultsEl.innerHTML = idleHTML();
}

function render(){
  if(!hits.length){
    if(ragState){
      resultsEl.innerHTML = renderRag()
        + '<button class="palette-ask-ai" type="button" data-ask-ai>✦ 问问沙漏</button>';
    } else {
      resultsEl.innerHTML = '<div class="palette-empty">没有找到匹配内容，换个关键词试试</div>'
        + '<button class="palette-ask-ai" type="button" data-ask-ai>✦ 问问沙漏</button>'
        + '<button class="palette-ask-ai palette-ask-rag" type="button" data-rag-ask>✦ AI 语义检索并回答</button>';
    }
    active = -1;
    return;
  }
  var kw = inputEl ? String(inputEl.value || "").trim() : "";
  var html = "";
  var lastType = "";
  hits.forEach(function(h, i){
    if(h.type !== lastType){
      lastType = h.type;
      var gm = TYPE_META[h.type] || { label: "结果", icon: "•" };
      html += '<div class="palette-group">' + gm.label + '</div>';
    }
    var m = TYPE_META[h.type] || { label: "结果", icon: "•" };
    var hitTitle = (h.type === "doc" && h.section) ? h.section : (h.title || "未命名");
    var why = (h.matchFields && h.matchFields.length)
      ? '<span class="palette-why">命中 ' + h.matchFields.map(esc).join(" · ") + '</span>'
      : "";
    html += '<button class="palette-item' + (i === active ? " on" : "") + '" type="button" role="option"'
      + ' aria-selected="' + (i === active ? "true" : "false") + '" data-hit="' + i + '">'
      + '<span class="palette-ic">' + m.icon + '</span>'
      + '<span class="palette-body"><span class="palette-title">' + highlightHTML(hitTitle, kw) + '</span>'
      + '<span class="palette-meta">' + esc(metaText(h)) + '</span>'
      + why
      + (h.snippet ? '<span class="palette-snippet">' + snippetHTML(h.snippet, kw) + '</span>' : '')
      + '</span>'
      + '</button>';
  });
  html += renderMore();
  html += '<button class="palette-ask-ai" type="button" data-ask-ai>✦ 问问沙漏</button>';
  html += '<button class="palette-ask-ai palette-ask-rag" type="button" data-rag-ask>✦ AI 语义检索并回答</button>';
  html += renderRag();
  resultsEl.innerHTML = html;
}

/* ---------- AI 语义检索兜底：带引用的知识库问答（⌘K） ---------- */
function renderRag(){
  if(!ragState) return "";
  var s = ragState;
  if(s.loading){
    return '<section class="palette-rag" aria-live="polite"><div class="palette-rag-head">✦ 语义检索</div>'
      + '<p class="palette-rag-hint">正在检索当前空间里有权限查看的文档、需求、工作项与用例…</p></section>';
  }
  if(s.error){
    return '<section class="palette-rag"><div class="palette-rag-head">✦ 语义检索</div>'
      + '<p class="palette-rag-hint is-bad">' + esc(s.error) + '</p>'
      + '<button type="button" class="palette-rag-retry" data-rag-ask>重试</button></section>';
  }
  var d = s.data || {};
  var cites = d.citations || [];
  var modeLabel = d.mode === "rag" ? "AI 回答（带引用）" : d.mode === "extractive" ? "本地检索摘要" : d.mode === "empty" ? "没有命中" : "语义检索";
  var tag = d.degraded && d.degradedReason ? '<span class="palette-rag-tag">' + esc(d.degradedReason) + '</span>'
    : (d.sourceLabel ? '<span class="palette-rag-tag">' + esc(d.sourceLabel) + '</span>' : '');
  var html = '<section class="palette-rag" aria-live="polite">'
    + '<div class="palette-rag-head"><span>✦ ' + esc(modeLabel) + '</span>' + tag + '</div>';
  if(d.answer){
    html += '<div class="palette-rag-answer">' + esc(d.answer).replace(/\n/g, "<br>") + '</div>';
  }
  if(cites.length){
    html += '<div class="palette-rag-src">引用 ' + cites.length + ' 条 · 点击打开出处</div>';
    cites.forEach(function(c, i){
      var m = TYPE_META[c.objectType] || { label: "来源", icon: "•" };
      html += '<button type="button" class="palette-cite" data-rag-cite="' + i + '">'
        + '<span class="palette-ic">' + m.icon + '</span>'
        + '<span class="palette-body"><span class="palette-title">[' + esc(c.index || (i + 1)) + '] ' + esc(c.title || "未命名") + '</span>'
        + '<span class="palette-meta">' + esc(m.label) + '</span>'
        + (c.snippet ? '<span class="palette-snippet">' + esc(c.snippet) + '</span>' : '')
        + '</span></button>';
    });
  }
  html += '<p class="palette-rag-foot">只检索你有权限查看的内容；回答仅基于上述资料，请点开原文核对。</p></section>';
  return html;
}
function askRag(){
  var q = inputEl ? String(inputEl.value || "").trim() : "";
  if(!q){ toast("先输入要问的问题或关键词", "warn"); return; }
  /* 输入防抖还没触发时抢点：取消待发的普通搜索，避免它回来把回答清掉 */
  if(timer){ clearTimeout(timer); timer = null; }
  seq++;
  var my = ++ragSeq;
  ragState = { q: q, loading: true, data: null, error: null };
  render();
  API.post("/api/ai/knowledge/ask", { q: q, limit: 5 }).then(function(d){
    if(my !== ragSeq) return;
    ragState = { q: q, loading: false, data: d || {}, error: null };
    render();
  }).catch(function(ex){
    if(my !== ragSeq) return;
    ragState = { q: q, loading: false, data: null, error: (ex && ex.message) || "语义检索失败，请稍后重试" };
    render();
  });
}
function openCitation(i){
  var d = ragState && ragState.data;
  var c = d && d.citations && d.citations[i];
  if(!c) return;
  var h = { type: c.objectType, id: c.id || c.objectId, title: c.title, reqId: c.projectId,
    targetKind: c.objectType, head: null };
  rememberVisit(h);
  close();
  openHitTarget(h);
}

function renderMore(){
  if(!hitsMore) return "";
  return '<div class="palette-more"><button type="button" data-more' + (loadingMore ? " disabled" : "") + '>'
    + (loadingMore ? "加载中…" : "加载更多") + '</button></div>';
}

function move(delta){
  if(!hits.length) return;
  active = (active + delta + hits.length) % hits.length;
  render();
  var on = resultsEl.querySelector(".palette-item.on");
  if(on) on.scrollIntoView({ block: "nearest" });
}

function branchHits(kw){
  return API.get("/api/branches", { q: kw, limit: 4 }).then(function(page){
    var rows = (page && page.items) || [];
    return rows.map(function(b){
      return {
        type: "branch",
        id: b.id,
        title: b.name,
        status: b.status,
        owner: b.owner || "",
        versions: b.versions || [],
        projects: b.projects || [],
        versionName: (b.versions && b.versions[0] && b.versions[0].name) || ""
      };
    });
  });
}

function query(value, append){
  var kw = String(value || "").trim();
  var f = filtersFromEls();
  if(!kw && !hasScope(f)){
    seq++;
    hits = [];
    hitsMore = false;
    loadingMore = false;
    active = -1;
    renderIdle();
    return;
  }
  var my = ++seq;
  var offset = append ? hits.length : 0;
  if(!append){
    ragSeq++;
    ragState = null;
    hits = [];
    hitsMore = false;
    loadingMore = false;
    active = -1;
    resultsEl.innerHTML = '<div class="palette-empty">搜索中…</div>';
  } else {
    loadingMore = true;
    render();
  }
  var err = null;
  var main = API.get("/api/search", queryParams(kw, offset)).catch(function(ex){ err = err || ex; return []; });
  /* 分支接口只支持关键词：一旦收了类型/项目/状态等范围就不再混入分支，避免出现「筛选后仍有分支」的错觉 */
  var branchable = kw && !f.type && !f.reqId && !f.versionId && !f.status && !f.owner && !f.from && !f.to && !f.taskScope;
  var br = (branchable && !append) ? branchHits(kw).catch(function(ex){ err = err || ex; return []; }) : Promise.resolve([]);
  Promise.all([main, br]).then(function(res){
    if(my !== seq) return;
    var rows = (res[0] || []).concat(res[1] || []);
    if(err && !rows.length) throw err;
    rows = rows.filter(function(h){ return h && TYPE_META[h.type]; });
    rows.sort(function(a, b){
      var da = TYPE_ORDER[a.type] == null ? 9 : TYPE_ORDER[a.type];
      var db = TYPE_ORDER[b.type] == null ? 9 : TYPE_ORDER[b.type];
      return da - db;
    });
    var pageLen = rows.length;
    if(append){
      /* 续取期间数据可能有增删：按「类型+id」去重，避免同一条出现两次 */
      var seen = {};
      hits.forEach(function(h){ seen[h.type + ":" + h.id + ":" + (h.head == null ? "" : h.head)] = 1; });
      rows = rows.filter(function(h){
        var k = h.type + ":" + h.id + ":" + (h.head == null ? "" : h.head);
        if(seen[k]) return false;
        seen[k] = 1;
        return true;
      });
      rows = hits.concat(rows);
    } else {
      active = rows.length ? 0 : -1;
    }
    hits = rows;
    loadingMore = false;
    /* 分页只在单一类型下开放：混合类型时 offset 会按类型各自偏移，拼起来没有稳定语义 */
    hitsMore = !!f.type && pageLen >= PER;
    render();
  }).catch(function(ex){
    if(my !== seq) return;
    loadingMore = false;
    if(append){
      render();
      toast(ex.message || "加载失败，请稍后重试", "bad");
      return;
    }
    hits = [];
    hitsMore = false;
    active = -1;
    resultsEl.innerHTML = '<div class="palette-empty">' + esc(ex.message || "搜索失败，请稍后重试") + '</div>';
  });
}

function loadMore(){
  if(loadingMore || !hitsMore) return;
  query(inputEl ? inputEl.value : "", true);
}

/* ---------- 快速记录：一句话 → 个人提醒 ----------
   识别放在前端：时间/接收人写错了当场可见，不用先存一条再改；
   真正落库仍走 /api/reminders 的 personal 类型，与「定时提醒」共用一套数据。 */
var CN_NUM = { "一":1,"二":2,"三":3,"四":4,"五":5,"六":6,"七":7,"八":8,"九":9,"十":10,"十一":11,"十二":12 };
function capPad(n){ return (n < 10 ? "0" : "") + n; }
function capNum(s){ return /^\d+$/.test(s) ? parseInt(s, 10) : (CN_NUM[s] || 9); }
function capStartOfDay(d){ return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function capDayLabel(d){
  var a = capStartOfDay(new Date());
  var b = capStartOfDay(d);
  var diff = Math.round((b - a) / 86400000);
  if(diff === 0) return "今天";
  if(diff === 1) return "明天";
  if(diff === 2) return "后天";
  return (d.getMonth() + 1) + " 月 " + d.getDate() + " 日";
}
function capNextMonday(now){
  var d = capStartOfDay(now);
  var add = (8 - d.getDay()) % 7;
  if(add === 0) add = 7;
  d.setDate(d.getDate() + add);
  return d;
}
function parseCapture(text){
  var t = String(text || "").trim();
  var now = new Date();
  var when = null, timeLabel = "", matched = "";

  var m = t.match(/(今天|今晚|今早|明天|明晚|明早|后天|下周一)(上午|下午|晚上)?\s*(\d{1,2}|十[一二]?|[一二三四五六七八九])\s*[点时](半)?/);
  if(m){
    matched = m[0];
    var base = capStartOfDay(now);
    var dayWord = m[1], period = m[2];
    if(dayWord === "明天" || dayWord === "明晚" || dayWord === "明早") base.setDate(base.getDate() + 1);
    else if(dayWord === "后天") base.setDate(base.getDate() + 2);
    else if(dayWord === "下周一") base = capNextMonday(now);
    if(!period){
      if(dayWord === "今晚" || dayWord === "明晚") period = "晚上";
      else if(dayWord === "今早" || dayWord === "明早") period = "上午";
    }
    var h = capNum(m[3]);
    if((period === "下午" || period === "晚上") && h < 12) h += 12;
    if(period === "上午" && h === 12) h = 0;
    base.setHours(h, m[4] ? 30 : 0, 0, 0);
    /* 说的是已经过去的时间点（今天上午九点，现在下午）就顺延到明天，别存一条点不响的提醒 */
    if(base.getTime() <= now.getTime() + 60000) base.setDate(base.getDate() + 1);
    when = base;
    timeLabel = capDayLabel(base) + " " + capPad(h) + ":" + capPad(base.getMinutes());
  } else if(/两小时后|2\s*小时后/.test(t)){
    matched = (t.match(/两小时后|2\s*小时后/) || [""])[0];
    when = new Date(now.getTime() + 2 * 3600 * 1000);
    timeLabel = capDayLabel(when) + " " + capPad(when.getHours()) + ":" + capPad(when.getMinutes());
  } else {
    when = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 18, 0, 0, 0);
    if(when.getTime() <= now.getTime() + 60000) when.setDate(when.getDate() + 1);
    timeLabel = capDayLabel(when) + " 18:00（默认）";
  }

  var who = "我";
  var whoMatch = t.match(/提醒(?:一下)?([\u4e00-\u9fa5]{2,3}?)(?=看|问|要|去|把|收|查|回|确认|处理|明天|今天|后天|下周一|今早|今晚|明早|明晚|$|[，,。])/);
  if(/提醒我/.test(t)) who = "我";
  else if(whoMatch) who = whoMatch[1];

  var title = t;
  if(matched) title = title.replace(matched, "");
  title = title.replace(/^(记一条|记一下|待办[:：]?)\s*/, "");
  title = title.replace(/提醒我(一下)?/, "");
  if(whoMatch) title = title.replace(whoMatch[0], "");
  title = title.replace(/^[，,。；;：:\s]+|[，,。；;：:\s]+$/g, "").replace(/\s+/g, " ");
  if(!title) title = "（未命名提醒）";
  return { timeLabel: timeLabel, who: who, title: title, when: when };
}
function capFireAt(d){
  return d.getFullYear() + "-" + capPad(d.getMonth() + 1) + "-" + capPad(d.getDate())
    + " " + capPad(d.getHours()) + ":" + capPad(d.getMinutes());
}
function leadTitleOf(text){
  var first = String(text || "").split(/\r?\n/)[0].trim() || String(text || "").trim();
  return first.length > 120 ? first.slice(0, 120) : first;
}
function renderCapExamples(){
  if(!capExamplesEl) return;
  var list = CAP_EXAMPLES[capTarget] || CAP_EXAMPLES.reminder;
  capExamplesEl.innerHTML = '<span>试试：</span>' + list.map(function(pair){
    return '<button class="ex" type="button" data-ex="' + esc(pair[1]) + '">' + esc(pair[0]) + '</button>';
  }).join("");
}
function syncCapTarget(){
  if(capTargetEl){
    capTargetEl.querySelectorAll("[data-cap-target]").forEach(function(b){
      b.setAttribute("aria-pressed", b.getAttribute("data-cap-target") === capTarget ? "true" : "false");
    });
  }
  if(inputEl && captureMode){
    inputEl.placeholder = capTarget === "lead" ? "记一条线索：客户诉求、改进建议…" : "记一条，或搜需求、工作项、文档…";
  }
  renderCapExamples();
}
function renderCapture(){
  if(!captureMode || !parseBarEl || !capPreviewEl) return;
  var text = inputEl ? String(inputEl.value || "").trim() : "";
  var isLead = capTarget === "lead";
  if(!text){
    parseBarEl.innerHTML = '<span class="parse-label">识别结果</span><span class="parse-chip muted">输入一句话</span>';
    capPreviewEl.innerHTML = isLead
      ? '回车登记为「业务线索」，进入线索池待梳理；之后可转为需求或关联已有需求。'
      : '回车保存到「定时提醒」；不写时间默认今天 18:00。';
    return;
  }
  if(isLead){
    var lt = leadTitleOf(text);
    parseBarEl.innerHTML = '<span class="parse-label">识别为</span>'
      + '<span class="parse-chip">业务线索</span>'
      + '<span class="parse-chip muted">待梳理</span>';
    capPreviewEl.innerHTML = '将登记为线索：<b>' + esc(lt) + '</b>'
      + (text.length > lt.length ? '<span class="cap-more">（超出 120 字，完整原文一并存入补充说明）</span>' : '');
    return;
  }
  var r = parseCapture(text);
  parseBarEl.innerHTML = '<span class="parse-label">识别为</span>'
    + '<span class="parse-chip">个人提醒</span>'
    + '<span class="parse-chip">' + esc(r.timeLabel) + '</span>'
    + '<span class="parse-chip">提醒 ' + esc(r.who) + '</span>'
    + '<span class="parse-chip muted">站内</span>';
  capPreviewEl.innerHTML = '将保存为：<b>' + esc(r.title) + '</b>';
}
function resetCaptureSuccess(){
  if(capSuccessEl){ capSuccessEl.hidden = true; capSuccessEl.innerHTML = ""; }
  if(parseBarEl) parseBarEl.hidden = false;
  if(capPreviewEl) capPreviewEl.hidden = false;
  if(capExamplesEl) capExamplesEl.hidden = false;
  if(capTargetEl) capTargetEl.hidden = false;
  if(modeRowEl) modeRowEl.hidden = false;
  var dlg = $("dlgSearch");
  if(dlg) dlg.classList.remove("cap-done");
  var row = inputEl && inputEl.closest ? inputEl.closest(".palette-input") : null;
  if(row) row.style.display = "";
  if(captureMode && footCaptureEl) footCaptureEl.hidden = false;
  if(capClearEl) capClearEl.hidden = !captureMode;
}
function showCaptureSuccess(r){
  if(!capSuccessEl) return;
  if(r && r.target === "lead"){
    capSuccessEl.innerHTML =
      '<div class="success-ic" aria-hidden="true">'
        + '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m4 12 5 5L20 6"/></svg>'
      + '</div>'
      + '<h2>记下线索 ' + esc(r.code || "") + '</h2>'
      + '<p class="cap-success-title">' + esc(r.title) + '</p>'
      + '<div class="cap-success-meta">'
        + '<span class="parse-chip">业务线索</span>'
        + '<span class="parse-chip muted">待梳理</span>'
      + '</div>'
      + '<div class="cap-success-acts">'
        + '<button class="btn primary sm" type="button" data-cap-go="leadpool">去线索池</button>'
        + '<button class="btn sm" type="button" data-cap-again>再记一条</button>'
      + '</div>';
  }else{
    capSuccessEl.innerHTML =
      '<div class="success-ic" aria-hidden="true">'
        + '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m4 12 5 5L20 6"/></svg>'
      + '</div>'
      + '<h2>记下了</h2>'
      + '<p class="cap-success-title">' + esc(r.title) + '</p>'
      + '<div class="cap-success-meta">'
        + '<span class="parse-chip">' + esc(r.timeLabel) + '</span>'
        + '<span class="parse-chip">提醒 ' + esc(r.who) + '</span>'
        + '<span class="parse-chip muted">站内</span>'
      + '</div>'
      + '<div class="cap-success-acts">'
        + '<button class="btn primary sm" type="button" data-cap-go>去定时提醒</button>'
        + '<button class="btn sm" type="button" data-cap-again>再记一条</button>'
      + '</div>';
  }
  capSuccessEl.hidden = false;
  if(parseBarEl) parseBarEl.hidden = true;
  if(capPreviewEl) capPreviewEl.hidden = true;
  if(capExamplesEl) capExamplesEl.hidden = true;
  if(capTargetEl) capTargetEl.hidden = true;
  if(footCaptureEl) footCaptureEl.hidden = true;
  if(capClearEl) capClearEl.hidden = true;
  /* 成功态是独立的结果卡：模式行也收起，否则卡片上方残留「记一条 / 搜索」显得没收干净 */
  if(modeRowEl) modeRowEl.hidden = true;
  var dlg = $("dlgSearch");
  if(dlg) dlg.classList.add("cap-done");
  var row = inputEl && inputEl.closest ? inputEl.closest(".palette-input") : null;
  if(row) row.style.display = "none";
  /* 输入行被收起后焦点会落回 body：移到「再记一条」，回车可以接着记 */
  var againBtn = capSuccessEl.querySelector("[data-cap-again]");
  if(againBtn){ try{ againBtn.focus(); }catch(e){ /* noop */ } }
}
function resetCapture(){
  resetCaptureSuccess();
  if(inputEl) inputEl.value = "";
  renderCapture();
  try{ inputEl.focus(); }catch(e){ /* noop */ }
}
function saveCapture(again){
  if(capBusy) return;
  var text = inputEl ? String(inputEl.value || "").trim() : "";
  if(!text){ toast("先写点什么，再保存", "warn"); try{ inputEl.focus(); }catch(e){ /* noop */ } return; }
  var target = capTarget;
  if(target === "lead"){
    var title = leadTitleOf(text);
    var desc = "";
    if(text.length > title.length){
      var nl = text.indexOf("\n");
      if(nl >= 0) desc = text.slice(nl + 1).trim();
      /* 超长单行被截断时，完整原文放进补充说明，避免后半句丢失 */
      if(!desc && text.length > 120) desc = text;
    }
    capBusy = true;
    if(capSaveEl) capSaveEl.disabled = true;
    API.post("/api/leads", { title: title, description: desc, sourceType: "内部" }).then(function(lead){
      capBusy = false;
      if(capSaveEl) capSaveEl.disabled = false;
      var code = (lead && lead.leadCode) || "XS";
      toast("已记下线索 " + code + "：" + title, "ok");
      if(again){ resetCapture(); return; }
      showCaptureSuccess({ target: "lead", code: code, title: title });
    }).catch(function(ex){
      capBusy = false;
      if(capSaveEl) capSaveEl.disabled = false;
      toast(ex.message || "登记线索失败，请稍后重试", "bad");
    });
    return;
  }
  var r = parseCapture(text);
  if(r.title === "（未命名提醒）"){
    toast("再补一句要提醒什么", "warn");
    try{ inputEl.focus(); }catch(e){ /* noop */ }
    return;
  }
  capBusy = true;
  if(capSaveEl) capSaveEl.disabled = true;
  API.post("/api/reminders", {
    objectType: "personal",
    title: r.title,
    fireAt: capFireAt(r.when),
    note: ""
  }).then(function(view){
    capBusy = false;
    if(capSaveEl) capSaveEl.disabled = false;
    try{ emitChanged({ reminder: view, created: true }); }catch(e){ /* 页面没开也照常记 */ }
    toast("已记下：" + r.title + " · " + r.timeLabel.replace("（默认）", ""), "ok");
    if(again){ resetCapture(); return; }
    showCaptureSuccess(r);
  }).catch(function(ex){
    capBusy = false;
    if(capSaveEl) capSaveEl.disabled = false;
    toast(ex.message || "保存失败，请稍后重试", "bad");
  });
}
function setMode(mode){
  var next = mode === "capture";
  captureMode = next;
  if(modeEls) modeEls.forEach(function(b){
    var on = b.getAttribute("data-pmode") === (next ? "capture" : "search");
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  if(filtersEl) filtersEl.hidden = next;
  if(captureWrap) captureWrap.hidden = !next;
  if(resultsEl) resultsEl.hidden = next;
  if(footSearchEl) footSearchEl.hidden = next;
  if(footCaptureEl) footCaptureEl.hidden = !next;
  if(capClearEl) capClearEl.hidden = !next;
  if(inputEl) inputEl.placeholder = next ? "记一条，或搜需求、工作项、文档…" : "搜索项目、工作项、文档、需求、用例";
  resetCaptureSuccess();
  if(next){
    syncCapTarget();
    renderCapture();
  } else if(inputEl && String(inputEl.value || "").trim()){
    query(inputEl.value);
  } else {
    renderIdle();
  }
}

function setScope(){
  if(!scopeEl) return;
  var name = wsName();
  scopeEl.textContent = name ? "仅当前空间 · " + name : "仅当前空间";
  scopeEl.title = scopeMessage();
}

function open(mode){
  var m = $("dlgSearch");
  if(!m) return;
  var target = mode === "capture" ? "capture" : "search";
  /* 抽屉和搜索都是整页浮层：先把抽屉收掉，避免搜索叠在抽屉上、关掉后不知回到哪。
     有未保存改动时不静默丢弃，让用户先处理再搜。 */
  if(taskDrawer && taskDrawer.classList.contains("on")){
    if(rt.formDirty){ toast("工作项抽屉有未保存的改动，先保存或关闭再打开", "warn"); return; }
    tryCloseTaskDrawer();
  }
  // 丢弃上次未触发的防抖与在途查询，避免旧结果覆盖重新打开后的「最近搜索」
  if(timer){ clearTimeout(timer); timer = null; }
  seq++;
  inputEl.value = "";
  hits = [];
  ragSeq++;
  ragState = null;
  active = -1;
  resetFilters();
  loadRecent();
  setScope();
  setMode(target);
  if(target === "search"){
    renderIdle();
    Promise.all([ensureOptions(), loadSaved()]).then(function(){
      if(!captureMode && !hits.length) renderIdle();
    });
  }
  /* 通知面板等浮层可能正开着：先收起，避免面板层级更高把搜索/记录整个盖住 */
  UI.closeAllPops();
  UI.openModal(m, "#paletteInput");
  setTimeout(function(){ try{ inputEl.focus(); }catch(e){ /* noop */ } }, 30);
}

function close(){
  var m = $("dlgSearch");
  if(m) UI.closeModal(m);
}

/* 从搜索打开的实体也记最近访问：标题优先用文档本身，章节命中不覆盖文档名 */
function rememberVisit(h){
  var m = TYPE_META[h.type] || { label: "访问" };
  recordRecentVisit({
    type: h.type, id: h.id,
    title: h.title || h.section || m.label,
    meta: metaText(h) || m.label,
    reqId: h.reqId || "",
    targetKind: h.targetKind || "",
    head: h.head == null ? null : h.head
  });
}
function openHit(h){
  if(!h) return;
  remember(inputEl ? inputEl.value : "", h);
  rememberVisit(h);
  close();
  openHitTarget(h);
}
function openHitTarget(h){
  if(!h) return;
  if(h.type === "task"){
    openTaskById(h.id);
    return;
  }
  if(h.type === "project"){
    showProjectCockpit(h.id);
    return;
  }
  if(h.type === "branch"){
    import("../views/branches.js").then(function(mod){ mod.openBranchById(h.id); });
    return;
  }
  if(h.type === "doc"){
    import("../views/requirements.js").then(function(mod){
      if(h.head != null && mod.openReqDocSection) mod.openReqDocSection(h.id, h.head);
      else mod.openReqDocAndJump(h.id);
    });
    return;
  }
  if(h.type === "attachment"){
    /* 附件不直接下载：跳到所属对象，附件列表仍走原有权限与下载链路 */
    if(h.targetKind === "task"){
      openTaskById(h.id);
      return;
    }
    if(h.targetKind === "demand"){
      showView("demands").then(function(){
        if(window.location.hash.indexOf("demands") < 0) return;
        import("../views/demands.js").then(function(mod){ mod.openDemandDetailById(h.id); });
      });
      return;
    }
    if(h.targetKind === "doc"){
      import("../views/requirements.js").then(function(mod){ mod.openReqDocAndJump(h.id); });
      return;
    }
    if(h.targetKind === "case"){
      showView("testcases").then(function(){
        import("../views/testcases.js").then(function(mod){ mod.openCaseInProject(h.reqId, h.id); });
      });
    }
    return;
  }
  if(h.type === "demand"){
    showView("demands").then(function(){
      if(window.location.hash.indexOf("demands") < 0) return;
      import("../views/demands.js").then(function(mod){ mod.openDemandDetailById(h.id); });
    });
    return;
  }
  if(h.type === "case"){
    showView("testcases").then(function(){
      import("../views/testcases.js").then(function(mod){ mod.openCaseInProject(h.reqId, h.id); });
    });
  }
}

function openVisit(i){
  var v = recentVisits()[i];
  if(!v) return;
  openHit({ type: v.type, id: v.id, title: v.title, meta: v.meta, reqId: v.reqId,
    targetKind: v.targetKind, head: v.head });
}

function useRecent(i){
  var r = recent[i];
  if(!r) return;
  if(timer){ clearTimeout(timer); timer = null; }
  inputEl.value = r.q;
  try{ inputEl.focus(); }catch(e){ /* noop */ }
  query(r.q);
}

function init(){
  inputEl = $("paletteInput");
  resultsEl = $("paletteResults");
  scopeEl = $("paletteScope");
  filtersEl = $("paletteFilters");
  typeEl = $("pfType");
  projectEl = $("pfProject");
  versionEl = $("pfVersion");
  statusEl = $("pfStatus");
  ownerEl = $("pfOwner");
  fromEl = $("pfFrom");
  toEl = $("pfTo");
  clearBtn = $("pfClear");
  saveBtn = $("pfSave");
  quickEl = $("pfQuick");
  modeRowEl = $("paletteModes");
  modeEls = Array.prototype.slice.call(document.querySelectorAll("#paletteModes [data-pmode]"));
  captureWrap = $("paletteCapture");
  parseBarEl = $("parseBar");
  capPreviewEl = $("capPreview");
  capExamplesEl = $("capExamples");
  capSuccessEl = $("capSuccess");
  capClearEl = $("capClear");
  capTargetEl = $("capTarget");
  footSearchEl = $("paletteFootSearch");
  footCaptureEl = $("paletteFootCapture");
  capSaveEl = $("capSave");
  if(!inputEl || !resultsEl) return;

  modeEls.forEach(function(b){
    b.addEventListener("click", function(){
      var next = b.getAttribute("data-pmode");
      if((next === "capture") === captureMode) return;
      setMode(next);
      try{ inputEl.focus(); }catch(e){ /* noop */ }
    });
  });
  if(modeRowEl) modeRowEl.addEventListener("click", function(e){
    if(!e.target.closest("[data-ask-ai]")) return;
    close();
    import("./assistant.js").then(function(m){
      if(!m.isAssistantEnabled()){ toast("问沙漏已在个人设置中关闭", "warn"); return; }
      m.openAssistantWith("", { send: false });
    }).catch(function(){ /* 助手按需加载失败：保留搜索关闭即可 */ });
  });
  if(capTargetEl) capTargetEl.addEventListener("click", function(e){
    var b = e.target.closest("[data-cap-target]");
    if(!b) return;
    var next = b.getAttribute("data-cap-target");
    if(next === capTarget) return;
    capTarget = next;
    syncCapTarget();
    renderCapture();
    try{ inputEl.focus(); }catch(err){ /* noop */ }
  });
  if(capSaveEl) capSaveEl.addEventListener("click", function(){ saveCapture(false); });
  if(capClearEl) capClearEl.addEventListener("click", function(){ resetCapture(); });
  if(capExamplesEl) capExamplesEl.addEventListener("click", function(e){
    var ex = e.target.closest("[data-ex]");
    if(!ex) return;
    inputEl.value = ex.getAttribute("data-ex") || "";
    renderCapture();
    try{ inputEl.focus(); }catch(err){ /* noop */ }
  });
  if(capSuccessEl) capSuccessEl.addEventListener("click", function(e){
    if(e.target.closest("[data-cap-again]")){ resetCapture(); return; }
    var goBtn = e.target.closest("[data-cap-go]");
    if(goBtn){
      var target = goBtn.getAttribute("data-cap-go");
      close();
      if(target === "leadpool") showView("leadpool", { tab: "triage" });
      else showView("reminders");
    }
  });
  inputEl.addEventListener("input", function(){
    if(timer){ clearTimeout(timer); timer = null; }
    if(captureMode){ renderCapture(); return; }
    var value = inputEl.value;
    timer = setTimeout(function(){ query(value); }, 220);
  });
  function runFilters(){
    updateFilterUI();
    if(timer){ clearTimeout(timer); timer = null; }
    query(inputEl.value);
  }
  if(typeEl) typeEl.addEventListener("change", function(){
    /* 快捷范围只对工作项有意义：切到别的类型时收起，避免「我负责」看起来也在筛文档 */
    if(typeEl.value && typeEl.value !== "task" && taskScope) setTaskScope("");
    syncStatusOptions(typeEl.value, "");
    runFilters();
  });
  if(projectEl) projectEl.addEventListener("change", function(){
    loadVersions(projectEl.value, "");
    runFilters();
  });
  [versionEl, statusEl, ownerEl, fromEl, toEl].forEach(function(el){
    if(el) el.addEventListener("change", runFilters);
  });
  if(clearBtn) clearBtn.addEventListener("click", function(){
    resetFilters();
    if(timer){ clearTimeout(timer); timer = null; }
    (inputEl.value.trim() ? query(inputEl.value) : renderIdle());
    try{ inputEl.focus(); }catch(err){ /* noop */ }
  });
  if(saveBtn) saveBtn.addEventListener("click", saveSearch);
  if(quickEl) quickEl.addEventListener("click", function(e){
    var chip = e.target.closest("[data-task-scope]");
    if(!chip) return;
    var next = chip.getAttribute("data-task-scope");
    if(taskScope === next) next = "";
    setTaskScope(next);
    /* 选了「我负责 / 仅阻塞 / 已逾期」就是按工作项找，类型跟着切过去 */
    if(next && typeEl && typeEl.value !== "task"){
      typeEl.value = "task";
      syncStatusOptions("task", statusEl ? statusEl.value : "");
    }
    if(timer){ clearTimeout(timer); timer = null; }
    query(inputEl.value);
    try{ inputEl.focus(); }catch(err){ /* noop */ }
  });
  inputEl.addEventListener("keydown", function(e){
    if(e.isComposing || e.keyCode === 229) return;
    if(captureMode){
      if(e.key === "Enter"){ e.preventDefault(); saveCapture(e.metaKey || e.ctrlKey); return; }
      if(e.key === "Escape"){ e.preventDefault(); e.stopPropagation(); close(); }
      return;
    }
    if(e.key === "ArrowDown"){ e.preventDefault(); move(1); return; }
    if(e.key === "ArrowUp"){ e.preventDefault(); move(-1); return; }
    if(e.key === "Enter"){
      e.preventDefault();
      if(active >= 0 && hits[active]) openHit(hits[active]);
      return;
    }
    /* 搜索面板是最顶层：Esc 只收自己，别再让全局快捷键把下层弹窗/抽屉一起关掉 */
    if(e.key === "Escape"){ e.preventDefault(); e.stopPropagation(); close(); }
  });
  resultsEl.addEventListener("click", function(e){
    var more = e.target.closest("[data-more]");
    if(more){ loadMore(); return; }
    var askRagBtn = e.target.closest("[data-rag-ask]");
    if(askRagBtn){ askRag(); return; }
    var cite = e.target.closest("[data-rag-cite]");
    if(cite){ openCitation(Number(cite.getAttribute("data-rag-cite"))); return; }
    var askAi = e.target.closest("[data-ask-ai]");
    if(askAi){
      var kw = inputEl ? String(inputEl.value || "").trim() : "";
      close();
      import("./assistant.js").then(function(m){
        if(!m.isAssistantEnabled()){ toast("问沙漏已在个人设置中关闭", "warn"); return; }
        m.openAssistantWith(kw, { send: !!kw });
      }).catch(function(){ /* 助手按需加载失败：保留搜索关闭即可 */ });
      return;
    }
    var vc = e.target.closest("[data-visit-clear]");
    if(vc){
      clearRecentVisits();
      renderIdle();
      try{ inputEl.focus(); }catch(err){ /* noop */ }
      return;
    }
    var vi = e.target.closest("[data-visit]");
    if(vi){ openVisit(Number(vi.getAttribute("data-visit"))); return; }
    var rc = e.target.closest("[data-recent-clear]");
    if(rc){
      recent = [];
      saveRecent();
      renderIdle();
      try{ inputEl.focus(); }catch(err){ /* noop */ }
      return;
    }
    var re = e.target.closest("[data-recent]");
    if(re){ useRecent(Number(re.getAttribute("data-recent"))); return; }
    var sd = e.target.closest("[data-saved-del]");
    if(sd){
      e.stopPropagation();
      var dead = saved[Number(sd.getAttribute("data-saved-del"))];
      if(dead) deleteSaved(dead.id);
      return;
    }
    var sv = e.target.closest("[data-saved]");
    if(sv){ applySaved(saved[Number(sv.getAttribute("data-saved"))]); return; }
    var btn = e.target.closest("[data-hit]");
    if(!btn) return;
    var hit = hits[Number(btn.dataset.hit)];
    openHit(hit);
  });
  resultsEl.addEventListener("mousemove", function(e){
    var btn = e.target.closest("[data-hit]");
    if(!btn) return;
    var idx = Number(btn.dataset.hit);
    if(idx === active) return;
    active = idx;
    resultsEl.querySelectorAll(".palette-item").forEach(function(el){
      var on = Number(el.dataset.hit) === active;
      el.classList.toggle("on", on);
      el.setAttribute("aria-selected", on ? "true" : "false");
    });
  });
}

function openCapturePalette(){ open("capture"); }

export { init, open as openSearchPalette, openCapturePalette };
