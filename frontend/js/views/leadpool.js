/* views/leadpool · 业务线索池：收件、查重提示、转需求 / 关联已有需求、合并、不采纳、注册申请审批 */

import { API } from "../core/api.js";
import { $ } from "../core/dom.js";
import { icon } from "../core/icons.js";
import { setReturnOrigin, showView } from "../core/router.js";
import { canEditReq, projectOptionsHTML, reqNameById, roleReadOnly, rt } from "../core/state.js";
import { UI, esc, toast, copyToClipboard } from "../core/ui.js";
import { demandNoText, fmtTs } from "../lib/format.js";
import { loadReqs } from "./board.js";

var PAGE = 20;
var LOG_PAGE = 20;
var DEM_PICK_PAGE = 10;
var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

var LEAD_TABS = [
  ["triage", "待梳理"],
  ["converted", "已转需求"],
  ["merged", "已合并"],
  ["rejected", "不采纳"],
  ["all", "全部"],
  ["mine", "我的线索"]
];
var REG_STATUS_TABS = [
  ["pending", "待审批"],
  ["approved", "已通过"],
  ["rejected", "已拒绝"],
  ["all", "全部"]
];
var SOURCE_TYPES = ["内部", "销售", "客服", "实施", "公开提交", "其他"];
var ITEM_KINDS = ["新功能", "体验优化", "缺陷", "其他"];
var PRIORITY_OPTS = [["P0", "紧急"], ["P1", "高"], ["P2", "中"], ["P3", "低"]];
var REJECT_REASONS = ["不在规划范围", "与已有需求重复", "收益不明确", "信息不足待补充", "其他"];

var STATUS_LABEL = { triage: "待梳理", converted: "已转需求", merged: "已合并", rejected: "不采纳" };
var STATUS_TAG = { triage: "tag-primary", converted: "tag-success", merged: "tag-info", rejected: "tag-neutral" };
var REG_LABEL = { pending: "待审批", approved: "已通过", rejected: "已拒绝" };
var REG_TAG = { pending: "tag-warning", approved: "tag-success", rejected: "tag-neutral" };
var DEMAND_STATUS = {
  review: "待评审", pass: "已通过", plan: "已排期", done: "已完成",
  closed: "已关闭", rej: "已关闭", canceled: "已关闭", cancelled: "已关闭"
};

var tab = "triage";
var q = "";
var source = "";
var rows = [];
var total = 0;
var loading = false;
var loadingMore = false;
var listSeq = 0;
var summary = null;

var selected = {};

var regStatus = "pending";
var regRows = [];
var regTotal = 0;
var regLoading = false;
var regLoadingMore = false;
var regSeq = 0;

var searchTimer = null;

var detailLayer = null;
var detailLead = null;
var detailLogs = [];
var detailLogTotal = 0;
var detailLogLoading = false;
var detailSeq = 0;

var approvingRegs = {};

var bound = false;

/* ---------- 基础判定与格式化 ---------- */

function isPrivileged(){
  var r = rt.currentWs && rt.currentWs.myRole;
  return r === "owner" || r === "admin";
}
function writable(){ return !roleReadOnly(); }
function wsId(){
  return (rt.currentWs && rt.currentWs.id) || window.CURRENT_WORKSPACE || "";
}
function intakeUrl(){
  var id = wsId();
  if(!id) return "";
  return window.location.origin + API.appBase + "/intake.html?ws=" + encodeURIComponent(id);
}
function statusLabelOf(st){ return STATUS_LABEL[st] || st || ""; }
function statusTagHTML(st, label){
  return '<span class="tag ' + (STATUS_TAG[st] || "tag-neutral") + '">' + esc(label || statusLabelOf(st)) + '</span>';
}
function regTagHTML(st, label){
  return '<span class="tag ' + (REG_TAG[st] || "tag-neutral") + '">' + esc(label || REG_LABEL[st] || st || "") + '</span>';
}
function demandStatusOf(d){ return (d && (d.statusLabel || DEMAND_STATUS[d.status])) || (d && d.status) || ""; }
function writableProjects(){
  var all = (rt.reqList || []).filter(function(r){ return r && r.id && canEditReq(r.id); });
  var active = all.filter(function(r){ return !r.archivedAt; });
  return active.length ? active : all;
}
function rowById(id){
  for(var i = 0; i < rows.length; i++){ if(rows[i].id === id) return rows[i]; }
  return null;
}
function regById(id){
  for(var i = 0; i < regRows.length; i++){ if(regRows[i].id === id) return regRows[i]; }
  return null;
}
function mountModal(layer, focusSel){
  document.body.appendChild(layer);
  layer.__uiOnClose = function(){
    setTimeout(function(){ if(layer.parentNode) layer.parentNode.removeChild(layer); }, 0);
  };
  UI.openModal(layer, focusSel);
}
/* 校验失败时标红字段并在输入后自动清除，与公开收集页保持一致 */
function markFieldInvalid(input, on){
  if(!input) return;
  var f = input.closest ? input.closest(".field") : null;
  if(f) f.classList.toggle("invalid", !!on);
  if(on) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
}
function clearInvalidOnInput(input, errEl){
  if(!input) return;
  input.addEventListener("input", function(){
    markFieldInvalid(input, false);
    if(errEl) errEl.hidden = true;
  });
}

/* ---------- 入口 ---------- */

function enterLeadPoolView(opts){
  var nw = document.getElementById("newWrap");
  if(nw) nw.hidden = true;
  ensureShell();
  /* 从「记一条 → 去线索池」等入口进来时落到待梳理并清空筛选，保证刚记下的线索立即可见 */
  if(opts && opts.tab === "triage"){
    tab = "triage";
    q = "";
    source = "";
    selected = {};
    var sEl = $("lpSearch");
    if(sEl) sEl.value = "";
    var srcEl = $("lpSource");
    if(srcEl) srcEl.value = "";
    UI.markFiltered(srcEl, true);
  }
  if(tab === "registrations" && !isPrivileged()) tab = "triage";
  UI.markFiltered($("lpSource"), !source);
  renderTabs();
  renderRegTabs();
  syncBulk();
  loadSummary();
  if(tab === "registrations") loadRegistrations(true);
  else loadLeads(true);
}

function ensureShell(){
  if(bound) return;
  var page = $("leadPoolPage");
  if(!page) return;
  bound = true;
  page.dataset.lpReady = "1";

  var tabsEl = $("lpTabs");
  if(tabsEl) tabsEl.addEventListener("click", function(e){
    var b = e.target.closest("[data-lp-tab]");
    if(!b) return;
    setTab(b.dataset.lpTab);
  });
  var regTabsEl = $("lpRegTabs");
  if(regTabsEl) regTabsEl.addEventListener("click", function(e){
    var b = e.target.closest("[data-lp-reg-status]");
    if(!b) return;
    if(regStatus === b.dataset.lpRegStatus) return;
    regStatus = b.dataset.lpRegStatus;
    renderRegTabs();
    loadRegistrations(true);
  });
  var srcEl = $("lpSource");
  if(srcEl) srcEl.addEventListener("change", function(){
    source = srcEl.value || "";
    UI.markFiltered(srcEl, !source);
    if(tab !== "registrations") loadLeads(true);
  });
  var searchEl = $("lpSearch");
  if(searchEl) searchEl.addEventListener("input", function(){
    if(searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(function(){
      var next = String(searchEl.value || "").trim();
      if(next === q) return;
      q = next;
      if(tab !== "registrations") loadLeads(true);
    }, 260);
  });
  var refreshEl = $("lpRefresh");
  if(refreshEl) refreshEl.addEventListener("click", function(){
    loadSummary();
    if(tab === "registrations") loadRegistrations(true);
    else loadLeads(true);
  });
  var copyEl = $("lpCopyLink");
  if(copyEl) copyEl.addEventListener("click", openIntakeLinkModal);
  var newEl = $("lpNew");
  if(newEl) newEl.addEventListener("click", function(){ openCreateLeadModal(); });
  var body = $("lpBody");
  if(body){
    body.addEventListener("click", onBodyClick);
    body.addEventListener("change", onBodyChange);
  }
  var selAll = $("lpSelAll");
  if(selAll) selAll.addEventListener("change", function(){
    var on = !!selAll.checked;
    rows.forEach(function(r){
      if(r.status !== "triage") return;
      if(on) selected[r.id] = true; else delete selected[r.id];
    });
    renderBody();
  });
  var clr = $("lpBulkClear");
  if(clr) clr.addEventListener("click", function(){
    selected = {};
    renderBody();
  });
  var mergeBtn = $("lpBulkMerge");
  if(mergeBtn) mergeBtn.addEventListener("click", function(){
    var ids = selectedTriageIds();
    if(ids.length < 2){ toast("至少选择两条待梳理线索再合并", "warn"); return; }
    openMergeModal(ids);
  });
  var more = $("lpMore");
  if(more) more.addEventListener("click", function(){
    if(tab === "registrations") loadMoreRegs();
    else loadMoreLeads();
  });
}

function selectedTriageIds(){
  return Object.keys(selected).filter(function(id){
    var r = rowById(id);
    return r && r.status === "triage";
  });
}

/* ---------- 页签 / 计数 ---------- */

function renderTabs(){
  var el = $("lpTabs");
  if(!el) return;
  var s = summary || {};
  var counts = { triage: s.triage, converted: s.converted, merged: s.merged, rejected: s.rejected, all: s.all, mine: s.mine };
  var html = LEAD_TABS.map(function(t){
    var key = t[0];
    var on = tab === key;
    var cnt = counts[key];
    return '<button class="lp-tab' + (on ? " on" : "") + '" type="button" role="tab" aria-selected="' + (on ? "true" : "false") + '" data-lp-tab="' + key + '">'
      + esc(t[1])
      + (cnt != null ? '<span class="lp-tab-cnt">' + esc(String(cnt)) + '</span>' : "")
      + '</button>';
  }).join("");
  if(isPrivileged()){
    var pending = s.pendingRegistrations || 0;
    var onReg = tab === "registrations";
    html += '<button class="lp-tab' + (onReg ? " on" : "") + '" type="button" role="tab" aria-selected="' + (onReg ? "true" : "false") + '" data-lp-tab="registrations">注册申请'
      + (pending > 0 ? '<span class="lp-tab-cnt is-hot">' + esc(String(pending)) + '</span>' : "")
      + '</button>';
  }
  el.innerHTML = html;
  var today = $("lpToday");
  if(today) today.textContent = s.today != null ? ("今日新增 " + s.today) : "";
  var page = $("leadPoolPage");
  if(page) page.classList.toggle("is-reg", tab === "registrations");
}

function renderRegTabs(){
  var el = $("lpRegTabs");
  if(el){
    el.innerHTML = REG_STATUS_TABS.map(function(t){
      var on = regStatus === t[0];
      return '<button type="button" role="tab" class="' + (on ? "on" : "") + '" aria-selected="' + (on ? "true" : "false") + '" data-lp-reg-status="' + t[0] + '">' + esc(t[1]) + '</button>';
    }).join("");
  }
  var bar = $("lpRegBar");
  if(bar) bar.hidden = tab !== "registrations";
}

function setTab(next){
  if(next === "registrations" && !isPrivileged()) return;
  if(!next) return;
  tab = next;
  selected = {};
  renderTabs();
  renderRegTabs();
  syncBulk();
  if(tab === "registrations") loadRegistrations(true);
  else loadLeads(true);
}

function loadSummary(){
  return API.get("/api/leads/summary").then(function(s){
    summary = s || {};
    renderTabs();
  }).catch(function(){ /* 计数失败不挡列表 */ });
}

function refreshAll(){
  loadSummary();
  if(tab === "registrations") loadRegistrations(true);
  else loadLeads(true);
}

function refreshAfterChange(leadId){
  loadSummary();
  if(tab !== "registrations") loadLeads(true);
  if(detailLayer && detailLead && detailLead.id === leadId){
    openLeadById(leadId);
  }
}

/* ---------- 线索列表 ---------- */

function leadParams(offset){
  var p = { offset: offset, limit: PAGE };
  if(q) p.q = q;
  if(source) p.sourceType = source;
  if(tab === "mine") p.mine = true;
  else if(tab !== "all" && tab !== "registrations") p.status = tab;
  return p;
}

function loadLeads(reset){
  if(reset){
    rows = [];
    total = 0;
    selected = {};
    loading = true;
    loadingMore = false;
    renderBody();
  }
  var seq = ++listSeq;
  var offset = reset ? 0 : rows.length;
  if(!reset){
    loadingMore = true;
    syncFoot();
  }
  return API.get("/api/leads", leadParams(offset)).then(function(page){
    if(seq !== listSeq) return;
    var items = (page && page.items) || [];
    if(reset){
      rows = items;
      loading = false;
    }else{
      rows = rows.concat(items);
      loadingMore = false;
    }
    total = page && page.total != null ? page.total : rows.length;
    renderBody();
  }).catch(function(ex){
    if(seq !== listSeq) return;
    if(reset){
      loading = false;
      var body = $("lpBody");
      if(body) body.innerHTML = UI.errorState((ex && ex.message) || "网络异常，请稍后重试");
    }else{
      loadingMore = false;
      toast((ex && ex.message) || "加载更多失败，请稍后重试", "bad");
    }
    syncFoot();
  });
}

function loadMoreLeads(){
  if(loadingMore || loading || rows.length >= total) return;
  loadLeads(false);
}

function metaHTML(lead){
  var parts = [];
  if(lead.customer) parts.push('<span><span class="lp-meta-k">客户</span><b title="' + esc(lead.customer) + '">' + esc(lead.customer) + '</b></span>');
  if(lead.scene) parts.push('<span><span class="lp-meta-k">场景</span><b title="' + esc(lead.scene) + '">' + esc(lead.scene) + '</b></span>');
  var whom = lead.submitterName || lead.submitterEmail || "";
  if(whom){
    parts.push('<span><span class="lp-meta-k">提交人</span><b>' + esc(whom) + (lead.submitterRole ? " · " + esc(lead.submitterRole) : "") + '</b></span>');
  }
  if(lead.sourceName) parts.push('<span><span class="lp-meta-k">来源</span><b title="' + esc(lead.sourceName) + '">' + esc(lead.sourceName) + '</b></span>');
  if(lead.createdAt) parts.push('<span>' + esc(fmtTs(lead.createdAt)) + '</span>');
  return parts.length ? '<div class="lp-meta">' + parts.join("") + '</div>' : "";
}

function linksHTML(lead){
  var chips = [];
  if(lead.linkedDemand){
    var d = lead.linkedDemand;
    chips.push('<button class="lp-link-chip" type="button" data-lp-act="demand" data-id="' + esc(lead.id) + '" title="打开该线索关联的需求"><span>→ ' + esc(d.code || "需求") + (d.statusLabel ? " · " + esc(d.statusLabel) : "") + '</span></button>');
  }else if(lead.status === "converted"){
    chips.push('<span class="lp-link-chip is-plain"><span>已转需求</span></span>');
  }
  if(lead.mergedInto){
    var m = lead.mergedInto;
    chips.push('<button class="lp-link-chip is-info" type="button" data-lp-act="lead" data-id="' + esc(lead.id) + '" title="打开合并到的目标线索：' + esc(m.title || "") + '"><span>已合并至 ' + esc(m.code || "线索") + ' · ' + esc(m.title || "") + '</span></button>');
  }
  if(lead.status === "rejected" && lead.rejectReason){
    chips.push('<span class="lp-link-chip is-warn"><span>不采纳：' + esc(lead.rejectReason) + '</span></span>');
  }
  if(lead.status === "triage" && lead.similar && lead.similar.length){
    chips.push('<button class="lp-link-chip is-warn" type="button" data-lp-open="' + esc(lead.id) + '" title="查看相似的需求或线索"><span>疑似相似 ' + lead.similar.length + ' 条</span></button>');
  }
  return chips.length ? '<div class="lp-links">' + chips.join("") + '</div>' : "";
}

function actsHTML(lead){
  if(!(lead.status === "triage" && writable())) return "";
  return '<div class="lp-acts">'
    + '<button class="btn sm" type="button" data-lp-act="convert" data-id="' + esc(lead.id) + '" title="转成新需求或关联已有需求">转需求</button>'
    + '<button class="btn sm ghost" type="button" data-lp-act="reject" data-id="' + esc(lead.id) + '">不采纳</button>'
    + '</div>';
}

function leadRowHTML(lead){
  var st = lead.status || "triage";
  var canCheck = tab === "triage" && writable() && st === "triage";
  var checked = !!selected[lead.id];
  var h = '<div class="lp-row lp-st-' + esc(st) + (canCheck ? "" : " no-check") + (checked ? " is-sel" : "") + '" data-lp-id="' + esc(lead.id) + '">';
  if(canCheck){
    h += '<label class="lp-check" title="选择用于合并"><input type="checkbox" data-lp-check="' + esc(lead.id) + '"' + (checked ? " checked" : "") + ' aria-label="选择线索 ' + esc(lead.leadCode || lead.title || "") + '"></label>';
  }
  h += '<div class="lp-main">';
  h += '<div class="lp-row-head">'
    + '<span class="lp-code">' + esc(lead.leadCode || "线索") + '</span>'
    + '<button class="lp-title" type="button" data-lp-open="' + esc(lead.id) + '" title="打开线索详情：' + esc(lead.title || "") + '">' + esc(lead.title || "（未命名线索）") + '</button>'
    + statusTagHTML(st, lead.statusLabel)
    + (lead.sourceType ? '<span class="tag ghost">' + esc(lead.sourceType) + '</span>' : "")
    + '</div>';
  if(lead.description) h += '<div class="lp-desc">' + esc(lead.description) + '</div>';
  h += metaHTML(lead);
  h += linksHTML(lead);
  h += '</div>';
  h += actsHTML(lead);
  h += '</div>';
  return h;
}

function emptyForTab(){
  var filtered = !!(q || source);
  if(filtered){
    return UI.emptyState({
      icon: "search",
      title: "没有符合条件的线索",
      text: "换个关键词，或清空搜索与来源筛选后再看。",
      actionLabel: "清空筛选",
      actionCmd: "clear-filter"
    });
  }
  if(tab === "triage"){
    if(!writable()){
      return UI.emptyState({
        icon: "inbox",
        title: "待梳理线索已清空",
        text: "当前账号是只读的查看者；可以把收集链接发给业务方，提交的线索会出现在这里等待有权限的同事处理。",
        actionLabel: "复制收集链接",
        actionCmd: "copy-link"
      });
    }
    return UI.emptyState({
      icon: "inbox",
      title: "待梳理线索已清空",
      text: "业务方通过收集链接提交、或同事登记的零散诉求会出现在这里；逐条查重后转需求、合并或标为不采纳。",
      actionLabel: "登记线索",
      actionCmd: "new-lead",
      actionKind: "primary"
    });
  }
  if(tab === "mine"){
    return UI.emptyState({
      icon: "inbox",
      title: "你还没有登记过线索",
      text: "点「登记线索」随手记下一条；别人提交的线索不在这里。",
      actionLabel: "登记线索",
      actionCmd: "new-lead",
      actionKind: "primary"
    });
  }
  if(tab === "all"){
    if(!writable()){
      return UI.emptyState({
        icon: "inbox",
        title: "这里还没有线索",
        text: "无论是内部登记的，还是通过公开收集页提交的线索，都会汇总在这里。",
        actionLabel: "复制收集链接",
        actionCmd: "copy-link"
      });
    }
    return UI.emptyState({
      icon: "inbox",
      title: "这里还没有线索",
      text: "无论是内部登记的，还是通过公开收集页提交的线索，都会汇总在这里。",
      actionLabel: "登记线索",
      actionCmd: "new-lead",
      actionKind: "primary"
    });
  }
  var EMPTY_DEST = {
    converted: "把待梳理线索转为新需求或关联已有需求后，对应线索会出现在这里。",
    merged: "合并重复线索后，被合并的线索会出现在这里，并指向保留的目标线索。",
    rejected: "标为不采纳的线索会出现在这里，并保留不采纳原因。"
  };
  return UI.emptyState({
    icon: "inbox",
    title: "这里还没有线索",
    text: EMPTY_DEST[tab] || "处理后进入这个分类的线索会出现在这里。",
    actionLabel: "查看待梳理",
    actionCmd: "go-triage"
  });
}

function bindEmpty(body){
  UI.bindEmptyCmd(body, {
    "new-lead": function(){ openCreateLeadModal(); },
    "go-triage": function(){ setTab("triage"); },
    "clear-filter": function(){
      q = "";
      source = "";
      var s = $("lpSearch");
      if(s) s.value = "";
      var src = $("lpSource");
      if(src){ src.value = ""; UI.markFiltered(src, true); }
      loadLeads(true);
    },
    "copy-link": function(){ openIntakeLinkModal(); }
  });
}

function syncBulk(){
  var bar = $("lpBulk");
  if(!bar) return;
  var triageRows = rows.filter(function(r){ return r.status === "triage"; });
  /* 没有可勾选的待梳理行（加载中 / 空态 / 无可见待梳理）时不占一条工具栏 */
  var show = tab === "triage" && writable() && triageRows.length > 0;
  bar.hidden = !show;
  if(!show) return;
  var selCount = triageRows.filter(function(r){ return !!selected[r.id]; }).length;
  var cnt = $("lpSelCount");
  if(cnt) cnt.innerHTML = '已选 <b>' + selCount + '</b> 条';
  var all = $("lpSelAll");
  if(all){
    all.disabled = triageRows.length === 0;
    all.checked = triageRows.length > 0 && selCount === triageRows.length;
    all.indeterminate = selCount > 0 && selCount < triageRows.length;
  }
  var clr = $("lpBulkClear");
  if(clr) clr.disabled = selCount === 0;
  var mb = $("lpBulkMerge");
  if(mb) mb.disabled = selCount < 2;
}

function syncFoot(){
  var foot = $("lpFoot");
  if(!foot) return;
  var regMode = tab === "registrations";
  var shown = regMode ? regRows.length : rows.length;
  var tot = regMode ? regTotal : total;
  if(!tot && !shown){ foot.hidden = true; return; }
  foot.hidden = false;
  var count = $("lpCount");
  if(count) count.textContent = "共 " + tot + " 条" + (shown < tot ? "，已显示 " + shown + " 条" : "");
  var more = $("lpMore");
  if(more){
    var busy = regMode ? regLoadingMore : loadingMore;
    more.hidden = shown >= tot;
    more.disabled = busy;
    more.textContent = busy ? "加载中…" : "加载更多";
  }
}

function renderBody(){
  var body = $("lpBody");
  if(!body) return;
  if(tab === "registrations"){ renderRegistrations(); return; }
  if(loading && !rows.length){
    body.innerHTML = UI.skeletonRows(5);
    syncFoot();
    syncBulk();
    return;
  }
  if(!rows.length){
    body.innerHTML = emptyForTab();
    bindEmpty(body);
    syncFoot();
    syncBulk();
    return;
  }
  body.innerHTML = '<div class="lp-list">' + rows.map(leadRowHTML).join("") + '</div>';
  syncFoot();
  syncBulk();
}

function onBodyChange(e){
  var cb = e.target && e.target.closest ? e.target.closest("[data-lp-check]") : null;
  if(!cb) return;
  var id = cb.dataset.lpCheck;
  if(cb.checked) selected[id] = true; else delete selected[id];
  var row = cb.closest(".lp-row");
  if(row) row.classList.toggle("is-sel", !!cb.checked);
  syncBulk();
}

function onBodyClick(e){
  if(e.target.closest("[data-empty-action]")){
    if(tab === "registrations") loadRegistrations(true);
    else loadLeads(true);
    return;
  }
  var open = e.target.closest("[data-lp-open]");
  if(open){ openLeadById(open.dataset.lpOpen); return; }
  var act = e.target.closest("[data-lp-act]");
  if(act){
    var a = act.dataset.lpAct;
    var leadId = act.dataset.id;
    if(a === "convert") withLead(leadId, function(lead){ openConvertModal(lead, "new"); });
    else if(a === "reject") withLead(leadId, function(lead){ openRejectModal(lead); });
    else if(a === "demand") withLead(leadId, function(lead){
      var did = lead.linkedDemandId || (lead.linkedDemand && lead.linkedDemand.id);
      if(did) jumpDemand(did, lead); else toast("这条线索还没有关联需求", "warn");
    });
    else if(a === "lead") withLead(leadId, function(lead){
      if(lead.mergedIntoId) openLeadById(lead.mergedIntoId);
    });
    return;
  }
  var approve = e.target.closest("[data-reg-approve]");
  if(approve){ approveRegistration(regById(approve.dataset.regApprove)); return; }
  var reject = e.target.closest("[data-reg-reject]");
  if(reject){ openRegRejectModal(regById(reject.dataset.regReject)); return; }
  var regLead = e.target.closest("[data-reg-lead]");
  if(regLead){ openLeadById(regLead.dataset.regLead); return; }
}

function withLead(id, fn){
  var lead = rowById(id);
  if(lead){ fn(lead); return; }
  API.get("/api/leads/" + encodeURIComponent(id)).then(fn).catch(function(ex){
    toast((ex && ex.message) || "读取线索失败", "bad");
  });
}

/* ---------- 跨视图跳转 ---------- */

/* 线索 → 需求：记下返回入口（左下角「返回 线索 XS-xxx」），回来时重开这条线索的详情 */
function jumpDemand(demandId, lead){
  if(!demandId) return;
  if(lead && lead.id){
    setReturnOrigin({
      view: "leadpool",
      label: "线索 " + (lead.leadCode || lead.title || ""),
      restore: function(){ openLeadById(lead.id); }
    });
  }
  /* 从线索详情里跳走时先收起抽屉，避免回来后叠两层；返回入口会按 id 重开 */
  if(detailLayer) UI.closeModal(detailLayer);
  showView("demands").then(function(m){
    if(m && m.openDemandDetailById) return m.openDemandDetailById(demandId);
    return import("./demands.js").then(function(mod){
      if(mod && mod.openDemandDetailById) return mod.openDemandDetailById(demandId);
    });
  }).catch(function(){
    toast("无法打开需求详情，请稍后重试", "bad");
  });
}

/* ---------- 详情抽屉 ---------- */

function openLeadById(id){
  if(!id) return Promise.resolve();
  var seq = ++detailSeq;
  return API.get("/api/leads/" + encodeURIComponent(id)).then(function(lead){
    if(seq !== detailSeq) return;
    detailLead = lead;
    renderDetail(lead);
    loadDetailLogs(lead.id, true);
  }).catch(function(ex){
    if(seq !== detailSeq) return;
    toast((ex && ex.message) || "读取线索详情失败", "bad");
  });
}

function similarHTML(lead){
  var list = lead.similar || [];
  if(!list.length){
    return '<p class="lp-sim-empty">没有发现相似的需求或待梳理线索。</p>';
  }
  return '<div class="lp-sim">' + list.map(function(s){
    var isDemand = s.kind === "demand";
    var bits = [];
    if(s.stateLabel) bits.push(s.stateLabel);
    if(s.note) bits.push(s.note);
    return '<button class="lp-sim-row" type="button" data-lp-sim="' + esc(isDemand ? "demand" : "lead") + '" data-id="' + esc(s.id || "") + '" title="打开' + (isDemand ? "需求" : "线索") + '">'
      + '<span class="lp-sim-kind">' + (isDemand ? "相似需求" : "相似线索") + '</span>'
      + '<span class="lp-sim-title">' + esc((s.code || "") + " · " + (s.title || "")) + '</span>'
      + '<span class="lp-sim-state">' + esc(bits.join(" · ")) + '</span>'
      + '</button>';
  }).join("") + '</div>';
}

function destHTML(lead){
  if(lead.status === "converted"){
    if(lead.linkedDemand){
      var d = lead.linkedDemand;
      return '<div class="lp-dest is-converted">'
        + '<div class="lp-dest-card"><b>已转为需求 ' + esc(d.code || "") + ' · ' + esc(d.statusLabel || demandStatusOf(d)) + '</b>'
        + '<small>' + esc(d.title || "") + '</small></div>'
        + '<button class="btn sm primary" type="button" data-lp-open-demand="' + esc(d.id || "") + '">打开需求</button>'
        + '</div>';
    }
    return '<div class="lp-hintbox">这条线索已转为需求；当前账号看不到对应需求（可能所在项目未对你开放）。</div>';
  }
  if(lead.status === "merged"){
    if(lead.mergedInto){
      var m = lead.mergedInto;
      return '<div class="lp-dest">'
        + '<div class="lp-dest-card"><b>已合并至 ' + esc(m.code || "") + ' · ' + esc(m.statusLabel || statusLabelOf(m.status)) + '</b>'
        + '<small>' + esc(m.title || "") + '</small></div>'
        + '<button class="btn sm" type="button" data-lp-open-lead="' + esc(m.id || "") + '">打开目标线索</button>'
        + '</div>';
    }
    return '<div class="lp-hintbox">这条线索已合并到其它线索。</div>';
  }
  if(lead.status === "rejected"){
    return '<div class="lp-dest is-warn">'
      + '<div class="lp-dest-card"><b>不采纳：' + esc(lead.rejectReason || "未填写原因") + '</b>'
      + (lead.rejectNote ? '<small>' + esc(lead.rejectNote) + '</small>' : "")
      + '</div></div>';
  }
  if(writable()){
    return '<div class="lp-hintbox">这条线索还在待梳理：先看下面的<b>相似条目</b>避免重复；重复的可以合并，明确的<b>转为需求</b>或<b>关联已有需求</b>，暂时不做的标为不采纳。</div>';
  }
  return '<div class="lp-hintbox">这条线索还在待梳理，等待有权限的同事处理。</div>';
}

function factsHTML(lead){
  var items = [];
  var st = lead.sourceType || "";
  var srcLine = st + (lead.sourceName ? (st ? " · " : "") + lead.sourceName : "");
  items.push(["来源", srcLine || "—"]);
  items.push(["客户 / 提出方", lead.customer || "—"]);
  items.push(["提交人", lead.submitterName || "—"]);
  if(lead.submitterEmail) items.push(["提交人邮箱", lead.submitterEmail]);
  if(lead.submitterRole) items.push(["提交人角色", lead.submitterRole]);
  if(lead.scene) items.push(["使用场景", lead.scene, true]);
  items.push(["提交时间", lead.createdAt ? fmtTs(lead.createdAt) : "—"]);
  if(lead.updatedAt) items.push(["最近处理", fmtTs(lead.updatedAt)]);
  return '<div class="lp-facts">' + items.map(function(it){
    return '<div' + (it[2] ? ' class="is-wide"' : "") + '><dt>' + esc(it[0]) + '</dt><dd>' + esc(it[1]) + '</dd></div>';
  }).join("") + '</div>';
}

function detailHTML(lead){
  var st = lead.status || "triage";
  var h = '<div class="sheet lp-sheet" role="document">';
  h += '<div class="drawer-head lp-detail-head">'
    + '<div class="lp-detail-head-main">'
    +   '<div class="lp-detail-codepill"><span class="lp-code">' + esc(lead.leadCode || "线索") + '</span>' + statusTagHTML(st, lead.statusLabel) + '</div>'
    +   '<h2 id="lpDetailTitle">' + esc(lead.title || "（未命名线索）") + '</h2>'
    + '</div>'
    + '<button class="icon-btn sm" type="button" data-lp-detail-x aria-label="关闭">' + icon("close", 15) + '</button>'
    + '</div>';
  h += '<div class="drawer-body lp-detail-body">';
  h += '<div class="lp-sec"><div class="lp-sec-t">去向</div>' + destHTML(lead) + '</div>';
  if(lead.description){
    h += '<div class="lp-sec"><div class="lp-sec-t">描述</div><div class="lp-pre">' + esc(lead.description) + '</div></div>';
  }
  if(st === "triage"){
    h += '<div class="lp-sec"><div class="lp-sec-t">查重提示</div>' + similarHTML(lead) + '</div>';
  }
  h += '<div class="lp-sec"><div class="lp-sec-t">基本信息</div>' + factsHTML(lead) + '</div>';
  h += '<div class="lp-sec"><div class="lp-sec-t">处理记录</div>'
    + '<div class="lp-logs" id="lpLogs"><p class="lp-dem-note">加载中…</p></div>'
    + '<button class="btn ghost sm lp-logs-more" type="button" id="lpLogsMore" hidden>加载更多记录</button>'
    + '</div>';
  h += '</div>';
  if(st === "triage" && writable()){
    h += '<div class="drawer-foot lp-detail-foot">'
      + '<button class="btn ghost" type="button" data-lp-detail-act="reject">不采纳</button>'
      + '<span class="lp-foot-sp"></span>'
      + '<button class="btn" type="button" data-lp-detail-act="link">关联已有需求</button>'
      + '<button class="btn primary" type="button" data-lp-detail-act="convert">转为需求</button>'
      + '</div>';
  }
  h += '</div>';
  return h;
}

function renderDetail(lead){
  if(detailLayer){ UI.closeModal(detailLayer); detailLayer = null; }
  detailLogs = [];
  detailLogTotal = 0;
  detailLogLoading = false;
  var layer = document.createElement("div");
  layer.className = "modal-layer side lp-detail-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-labelledby", "lpDetailTitle");
  layer.innerHTML = detailHTML(lead);
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-lp-detail-x]")){ UI.closeModal(layer); return; }
    var sim = e.target.closest("[data-lp-sim]");
    if(sim){
      var sid = sim.dataset.id;
      if(!sid) return;
      if(sim.dataset.lpSim === "demand"){
        jumpDemand(sid, detailLead || lead);
      }else{
        UI.closeModal(layer);
        openLeadById(sid);
      }
      return;
    }
    var act = e.target.closest("[data-lp-detail-act]");
    if(act){
      if(!detailLead) return;
      var a = act.dataset.lpDetailAct;
      if(a === "convert") openConvertModal(detailLead, "new");
      else if(a === "link") openConvertModal(detailLead, "link");
      else if(a === "reject") openRejectModal(detailLead);
      return;
    }
    var od = e.target.closest("[data-lp-open-demand]");
    if(od){ jumpDemand(od.dataset.lpOpenDemand, detailLead || lead); return; }
    var ol = e.target.closest("[data-lp-open-lead]");
    if(ol){
      var target = ol.dataset.lpOpenLead;
      if(!target) return;
      UI.closeModal(layer);
      openLeadById(target);
      return;
    }
    if(e.target.closest("#lpLogsMore")){
      if(detailLead) loadDetailLogs(detailLead.id, false);
    }
  });
  layer.__uiOnClose = function(){
    if(detailLayer === layer){
      detailLayer = null;
      detailLead = null;
      detailLogs = [];
      detailLogTotal = 0;
    }
    setTimeout(function(){ if(layer.parentNode) layer.parentNode.removeChild(layer); }, 0);
  };
  detailLayer = layer;
  mountModal(layer, "[data-lp-detail-x]");
}

function loadDetailLogs(leadId, reset){
  if(!leadId) return;
  if(reset){
    detailLogs = [];
    detailLogTotal = 0;
    detailLogLoading = false;
  }
  if(detailLogLoading) return;
  var offset = reset ? 0 : detailLogs.length;
  detailLogLoading = true;
  renderDetailLogs(true);
  var seq = detailSeq;
  API.get("/api/leads/" + encodeURIComponent(leadId) + "/logs", { offset: offset, limit: LOG_PAGE }).then(function(page){
    if(seq !== detailSeq) return;
    var items = (page && page.items) || [];
    detailLogs = reset ? items : detailLogs.concat(items);
    detailLogTotal = page && page.total != null ? page.total : detailLogs.length;
    detailLogLoading = false;
    renderDetailLogs(false);
  }).catch(function(ex){
    if(seq !== detailSeq) return;
    detailLogLoading = false;
    var box = detailLayer && detailLayer.querySelector("#lpLogs");
    if(box && !detailLogs.length) box.innerHTML = '<p class="lp-dem-note is-bad">' + esc((ex && ex.message) || "处理记录加载失败") + '</p>';
    var more = detailLayer && detailLayer.querySelector("#lpLogsMore");
    if(more) more.hidden = true;
  });
}

function renderDetailLogs(busy){
  if(!detailLayer) return;
  var box = detailLayer.querySelector("#lpLogs");
  var more = detailLayer.querySelector("#lpLogsMore");
  if(!box) return;
  if(busy && !detailLogs.length){
    box.innerHTML = '<p class="lp-dem-note">加载中…</p>';
  }else if(!detailLogs.length){
    box.innerHTML = '<p class="lp-dem-note">暂无处理记录</p>';
  }else{
    box.innerHTML = detailLogs.map(function(l){
      return '<div class="lp-log">'
        + '<span class="lp-log-dot" aria-hidden="true"></span>'
        + '<div class="lp-log-main">'
        +   '<div class="lp-log-head"><b>' + esc(l.actionLabel || "记录") + '</b>'
        +     '<span class="lp-log-at">' + esc(fmtTs(l.createdAt)) + '</span></div>'
        +   (l.detail ? '<div class="lp-log-detail">' + esc(l.detail) + '</div>' : "")
        + '</div></div>';
    }).join("");
  }
  if(more){
    more.hidden = !!busy || detailLogs.length >= detailLogTotal;
    more.disabled = !!busy;
    more.textContent = busy ? "加载中…" : "加载更多记录";
  }
}

/* ---------- 公开收集链接 ---------- */

function openIntakeLinkModal(){
  var url = intakeUrl();
  if(!url){ toast("还没有选择空间，稍后再试", "warn"); return; }
  var layer = document.createElement("div");
  layer.className = "modal-layer lp-modal";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.innerHTML = '<div class="sheet" role="document">'
    + '<div class="sheet-head"><div class="lp-sheet-head-main"><h2>公开线索收集页</h2>'
    + '<div class="desc">发给业务方或客户，未登录也能提交线索，并可同时申请开通账号</div></div>'
    + '<button class="icon-btn sm" type="button" data-lp-x aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body">'
    +   '<div class="lp-link-box">'
    +     '<input id="lpIntakeUrl" type="text" readonly value="' + esc(url) + '" aria-label="线索收集链接">'
    +     '<button class="btn sm primary" type="button" id="lpIntakeCopy">复制链接</button>'
    +   '</div>'
    +   '<ol class="lp-link-steps">'
    +     '<li>把链接发给业务方、销售、客服或客户，<b>无需登录</b>即可填写线索。</li>'
    +     '<li>对方可以勾选「<b>同时申请开通账号</b>」，申请会进入本页「<b>注册申请</b>」页签。</li>'
    +     '<li>空间主 / 管理员审批通过后，系统自动生成账号与<b>初始密码</b>，并发送到申请邮箱。</li>'
    +   '</ol>'
    + '</div>'
    + '<div class="sheet-foot">'
    +   '<button class="btn" type="button" id="lpIntakeOpen">在新窗口打开</button>'
    +   '<span class="lp-foot-sp"></span>'
    +   '<button class="btn primary" type="button" data-lp-x>完成</button>'
    + '</div>'
    + '</div>';
  mountModal(layer, "[data-lp-x]");
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-lp-x]")){ UI.closeModal(layer); return; }
    if(e.target.closest("#lpIntakeCopy")){ copyToClipboard(url, "已复制线索收集链接"); return; }
    if(e.target.closest("#lpIntakeOpen")){ window.open(url, "_blank", "noopener"); }
  });
}

/* ---------- 登记线索 ---------- */

function openCreateLeadModal(){
  if(!writable()){ toast("当前账号是只读的查看者，不能登记线索", "warn"); return; }
  var layer = document.createElement("div");
  layer.className = "modal-layer lp-modal";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.innerHTML = '<form class="sheet" novalidate role="document">'
    + '<div class="sheet-head"><div class="lp-sheet-head-main"><h2>登记线索</h2>'
    + '<div class="desc">随手记下业务方或同事反馈的诉求，稍后在待梳理里查重、转需求</div></div>'
    + '<button class="icon-btn sm" type="button" data-lp-x aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body"><div class="lp-form">'
    +   '<div class="field"><label for="lpNewTitle">线索标题 <span class="req">*</span></label>'
    +     '<input id="lpNewTitle" type="text" maxlength="120" placeholder="一句话说清诉求，例如：导出的验收单希望能批量打印" autocomplete="off"></div>'
    +   '<div class="field"><label for="lpNewDesc">描述</label>'
    +     '<textarea id="lpNewDesc" maxlength="4000" placeholder="现象、期望效果、出现频率……写清楚方便后续判断"></textarea></div>'
    +   '<div class="field"><label for="lpNewScene">使用场景</label>'
    +     '<input id="lpNewScene" type="text" maxlength="200" placeholder="在什么功能或流程里遇到的问题" autocomplete="off"></div>'
    +   '<div class="lp-form-row">'
    +     '<div class="field"><label for="lpNewSource">来源类型</label><select id="lpNewSource">'
    +       SOURCE_TYPES.map(function(s){ return '<option value="' + esc(s) + '"' + (s === "内部" ? " selected" : "") + '>' + esc(s) + '</option>'; }).join("")
    +     '</select></div>'
    +     '<div class="field"><label for="lpNewSourceName">来源人</label>'
    +       '<input id="lpNewSourceName" type="text" maxlength="64" placeholder="如：销售-王五 / 客户张总" autocomplete="off"></div>'
    +   '</div>'
    +   '<div class="lp-form-row">'
    +     '<div class="field"><label for="lpNewCustomer">客户 / 提出方</label>'
    +       '<input id="lpNewCustomer" type="text" maxlength="120" placeholder="客户名或提出方团队" autocomplete="off"></div>'
    +     '<div class="field"><label for="lpNewSubmitter">提交人</label>'
    +       '<input id="lpNewSubmitter" type="text" maxlength="64" placeholder="默认当前用户" autocomplete="off"></div>'
    +   '</div>'
    +   '<div class="lp-form-row">'
    +     '<div class="field"><label for="lpNewEmail">邮箱</label>'
    +       '<input id="lpNewEmail" type="email" maxlength="254" placeholder="选填，用于回告处理结果" autocomplete="off"></div>'
    +     '<div class="field"><label for="lpNewRole">提交人角色</label>'
    +       '<input id="lpNewRole" type="text" maxlength="64" placeholder="如：客户 / 销售 / 客服" autocomplete="off"></div>'
    +   '</div>'
    +   '<p class="lp-error-msg" id="lpNewErr" hidden></p>'
    + '</div></div>'
    + '<div class="sheet-foot"><button class="btn" type="button" data-lp-x>取消</button>'
    + '<button class="btn primary" type="submit" id="lpNewOk">登记线索</button></div>'
    + '</form>';
  mountModal(layer, "#lpNewTitle");
  var form = layer.querySelector("form");
  function submit(){
    var btn = layer.querySelector("#lpNewOk");
    if(!btn || btn.disabled) return;
    var err = layer.querySelector("#lpNewErr");
    function fail(msg){ if(err){ err.textContent = msg; err.hidden = false; } }
    if(err) err.hidden = true;
    function val(id){ var el = layer.querySelector("#" + id); return el ? String(el.value || "").trim() : ""; }
    var title = val("lpNewTitle");
    if(!title){ markFieldInvalid(layer.querySelector("#lpNewTitle"), true); fail("请填写线索标题"); try{ layer.querySelector("#lpNewTitle").focus(); }catch(e){} return; }
    var emailEl = layer.querySelector("#lpNewEmail");
    var email = val("lpNewEmail");
    if(email && !EMAIL_RE.test(email)){
      markFieldInvalid(emailEl, true); fail("邮箱格式不正确");
      try{ emailEl.focus(); }catch(e){}
      return;
    }
    var payload = {
      title: title,
      description: val("lpNewDesc"),
      scene: val("lpNewScene"),
      sourceType: val("lpNewSource"),
      sourceName: val("lpNewSourceName"),
      customer: val("lpNewCustomer"),
      submitterName: val("lpNewSubmitter"),
      submitterEmail: email,
      submitterRole: val("lpNewRole")
    };
    btn.disabled = true;
    btn.classList.add("loading");
    API.post("/api/leads", payload).then(function(created){
      UI.closeModal(layer);
      toast("已登记线索 " + ((created && created.leadCode) || ""), "ok");
      loadSummary();
      if(tab !== "triage") setTab("triage");
      else loadLeads(true);
      if(created && created.id) openLeadById(created.id);
    }).catch(function(ex){
      btn.disabled = false;
      btn.classList.remove("loading");
      fail((ex && ex.message) || "登记失败，请稍后重试");
    });
  }
  form.addEventListener("submit", function(e){ e.preventDefault(); submit(); });
  UI.setModalSubmit(layer, submit);
  clearInvalidOnInput(layer.querySelector("#lpNewTitle"), layer.querySelector("#lpNewErr"));
  clearInvalidOnInput(layer.querySelector("#lpNewEmail"), layer.querySelector("#lpNewErr"));
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-lp-x]")){ UI.closeModal(layer); }
  });
}

/* ---------- 转需求 / 关联已有需求 ---------- */

function openConvertModal(lead, mode){
  if(!lead) return;
  if(!writable()){ toast("当前账号是只读的查看者，不能处理线索", "warn"); return; }
  var curMode = mode === "link" ? "link" : "new";
  var projects = rt.reqsLoaded ? writableProjects() : [];
  var projectsReady = !!rt.reqsLoaded;
  var projectsError = false;
  var projectsLoading = false;
  var layer = document.createElement("div");
  layer.className = "modal-layer lp-modal";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  var canNew = projects.length > 0;
  if(curMode === "new" && projectsReady && !canNew) curMode = "link";
  function projectPaneHTML(){
    if(projectsError){
      return '<div class="lp-hintbox">项目列表加载失败，暂时不能新建需求。'
        + '<button type="button" class="link-btn" data-conv-retry-reqs>重试</button>'
        + '，或改选「关联已有需求」。</div>';
    }
    if(!projectsReady){
      return '<div class="lp-hintbox">正在加载可选项目…</div>';
    }
    if(!projects.length){
      return '<div class="lp-hintbox">当前没有可写项目，不能新建需求；可以先「关联已有需求」，或联系项目负责人开通写权限。</div>';
    }
    var defaultReq = (rt.demandReqId && canEditReq(rt.demandReqId) && projects.some(function(p){ return p.id === rt.demandReqId; }))
      ? rt.demandReqId : (projects[0] ? projects[0].id : "");
    return '<div class="field"><label for="lpConvReq">所属项目 <span class="req">*</span></label>'
      + '<select id="lpConvReq">' + projectOptionsHTML(projects, defaultReq) + '</select></div>';
  }
  layer.innerHTML = '<form class="sheet" novalidate role="document">'
    + '<div class="sheet-head"><div class="lp-sheet-head-main"><h2>处理线索 ' + esc(lead.leadCode || "") + '</h2>'
    + '<div class="desc">' + esc(lead.title || "") + '</div></div>'
    + '<button class="icon-btn sm" type="button" data-lp-x aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body"><div class="lp-form">'
    +   '<div class="lp-mode" role="tablist" aria-label="处理方式">'
    +     '<button type="button" role="tab" id="lpConvModeNew" data-conv-mode="new" class="' + (curMode === "new" ? "on" : "") + '" aria-selected="' + (curMode === "new" ? "true" : "false") + '">转为新需求</button>'
    +     '<button type="button" role="tab" id="lpConvModeLink" data-conv-mode="link" class="' + (curMode === "link" ? "on" : "") + '" aria-selected="' + (curMode === "link" ? "true" : "false") + '">关联已有需求</button>'
    +   '</div>'
    +   '<div class="lp-pane" data-conv-pane="new"' + (curMode === "new" ? "" : " hidden") + '>'
    +     '<div id="lpConvReqSlot">' + projectPaneHTML() + '</div>'
    +     '<div class="field"><label for="lpConvTitle">需求标题 <span class="req">*</span></label>'
    +       '<input id="lpConvTitle" type="text" maxlength="120" value="' + esc(lead.title || "") + '" autocomplete="off"></div>'
    +     '<div class="lp-form-row">'
    +       '<div class="field"><label for="lpConvKind">需求类型</label><select id="lpConvKind">'
    +         ITEM_KINDS.map(function(k, i){ return '<option value="' + esc(k) + '"' + (i === 0 ? " selected" : "") + '>' + esc(k) + '</option>'; }).join("")
    +       '</select></div>'
    +       '<div class="field"><label for="lpConvPri">优先级</label><select id="lpConvPri">'
    +         PRIORITY_OPTS.map(function(p){ return '<option value="' + esc(p[0]) + '"' + (p[0] === "P2" ? " selected" : "") + '>' + esc(p[0] + " · " + p[1]) + '</option>'; }).join("")
    +       '</select></div>'
    +     '</div>'
    +     '<div class="field"><label for="lpConvAccept">验收标准（可选）</label>'
    +       '<textarea id="lpConvAccept" maxlength="2000" placeholder="怎么算做完，例如：可按筛选结果批量打印，打印版式含客户名"></textarea></div>'
    +     '<div class="field"><label for="lpConvDesc">需求描述（可选）</label>'
    +       '<textarea id="lpConvDesc" maxlength="20000" placeholder="留空则自动带入线索描述与提交人信息"></textarea></div>'
    +   '</div>'
    +   '<div class="lp-pane" data-conv-pane="link"' + (curMode === "link" ? "" : " hidden") + '>'
    +     '<div class="field"><label for="lpConvDemQ">选择已有需求 <span class="req">*</span></label>'
    +       '<div class="lp-dem-search">' + icon("search", 14)
    +         '<input id="lpConvDemQ" type="search" placeholder="搜索需求标题或编号" autocomplete="off" aria-label="搜索已有需求"></div></div>'
    +     '<div class="lp-dem-results" id="lpConvDemResults"><p class="lp-dem-note">正在加载…</p></div>'
    +     '<p class="lp-dem-note">线索会关联到选中的需求，并记入该需求的处理记录；已关闭的需求不可选。</p>'
    +   '</div>'
    +   '<label class="lp-checkline"><input type="checkbox" id="lpConvNotify" checked> 回告提交人<small>处理结果会通知到线索提交人（留下邮箱时同时发邮件）</small></label>'
    +   '<p class="lp-error-msg" id="lpConvErr" hidden></p>'
    + '</div></div>'
    + '<div class="sheet-foot"><button class="btn" type="button" data-lp-x>取消</button>'
    + '<button class="btn primary" type="submit" id="lpConvOk">' + (curMode === "link" ? "关联需求" : "转为需求") + '</button></div>'
    + '</form>';
  mountModal(layer, "[data-lp-x]");
  var closed = false;
  var prevOnClose = layer.__uiOnClose;
  layer.__uiOnClose = function(){ closed = true; if(prevOnClose) prevOnClose(); };

  function syncNewMode(){
    var mNew = layer.querySelector("#lpConvModeNew");
    if(!mNew) return;
    var block = projectsReady && !projectsError && !projects.length;
    mNew.disabled = !!block;
    if(block) mNew.title = "当前没有可写项目，不能新建需求";
    else mNew.removeAttribute("title");
  }
  function renderProjectSlot(){
    var slot = layer.querySelector("#lpConvReqSlot");
    if(slot) slot.innerHTML = projectPaneHTML();
  }
  function loadProjects(){
    if(projectsLoading) return;
    projectsLoading = true;
    projectsError = false;
    renderProjectSlot();
    Promise.resolve(loadReqs()).then(function(){
      if(closed) return;
      projectsLoading = false;
      if(rt.reqsError && !rt.reqsLoaded){
        projectsError = true;
        projectsReady = false;
        renderProjectSlot();
        return;
      }
      projectsError = false;
      projectsReady = true;
      projects = writableProjects();
      syncNewMode();
      renderProjectSlot();
      if(!projects.length && curMode === "new"){
        setMode("link");
        toast("当前没有可写项目，已切到「关联已有需求」", "warn");
      }
    });
  }

  var demLoaded = false;
  var demLoading = false;
  var demLoadingMore = false;
  var demSeq = 0;
  var demTimer = null;
  var linkSelId = "";
  var linkDemands = [];
  var linkTotal = 0;

  function renderLinkDemands(){
    var box = layer.querySelector("#lpConvDemResults");
    if(!box) return;
    if(demLoading && !linkDemands.length){ box.innerHTML = '<p class="lp-dem-note">正在加载…</p>'; return; }
    if(!linkDemands.length){ box.innerHTML = '<p class="lp-dem-note">没有找到匹配的需求，换个关键词试试。</p>'; return; }
    var rest = Math.max(0, linkTotal - linkDemands.length);
    var html = linkDemands.map(function(d){
      return '<label class="lp-pick"><input type="radio" name="lpConvDem" value="' + esc(d.id) + '"' + (linkSelId === d.id ? " checked" : "") + '>'
        + '<span class="lp-pick-main"><b>' + esc(d.title || "未命名需求") + '</b>'
        + '<small>' + esc([demandNoText(d.demandNo), demandStatusOf(d), d.reqId ? (reqNameById(d.reqId) || "") : ""].filter(Boolean).join(" · ")) + '</small></span></label>';
    }).join("");
    if(rest > 0 || demLoadingMore){
      html += '<button type="button" class="btn sm lp-dem-more" id="lpConvDemMore"' + (demLoadingMore ? " disabled" : "") + '>'
        + (demLoadingMore ? "加载中…" : "加载更多匹配（还有 " + rest + " 条）") + '</button>';
    }else if(linkDemands.length >= DEM_PICK_PAGE){
      html += '<p class="lp-dem-note lp-dem-more">已显示全部匹配</p>';
    }
    box.innerHTML = html;
  }
  function loadLinkDemands(more){
    if(more && (demLoading || demLoadingMore)) return;
    var qEl = layer.querySelector("#lpConvDemQ");
    var kw = qEl ? String(qEl.value || "").trim() : "";
    var offset = more ? linkDemands.length : 0;
    var seq = ++demSeq;
    if(more){
      demLoadingMore = true;
    }else{
      demLoading = true;
      demLoadingMore = false;
      demLoaded = false;
      linkSelId = "";
      linkDemands = [];
      linkTotal = 0;
      var box = layer.querySelector("#lpConvDemResults");
      if(box) box.innerHTML = '<p class="lp-dem-note">正在加载…</p>';
    }
    renderLinkDemands();
    API.get("/api/demands", { q: kw, statuses: "review,pass,plan,done", offset: offset, limit: DEM_PICK_PAGE }).then(function(page){
      if(seq !== demSeq || closed) return;
      var items = (page && page.items) || [];
      demLoading = false;
      demLoadingMore = false;
      demLoaded = true;
      if(more){
        var seen = {};
        linkDemands.forEach(function(d){ seen[d.id] = true; });
        items.forEach(function(d){
          if(d && d.id && !seen[d.id]){ seen[d.id] = true; linkDemands.push(d); }
        });
      }else{
        linkDemands = items;
      }
      linkTotal = (page && typeof page.total === "number") ? page.total : linkDemands.length;
      if(linkTotal < linkDemands.length) linkTotal = linkDemands.length;
      renderLinkDemands();
    }).catch(function(ex){
      if(seq !== demSeq || closed) return;
      demLoading = false;
      demLoadingMore = false;
      var msg = (ex && ex.message) || "加载需求失败，请稍后重试";
      if(more){
        toast(msg, "bad");
        renderLinkDemands();
      }else{
        var box2 = layer.querySelector("#lpConvDemResults");
        if(box2) box2.innerHTML = '<p class="lp-dem-note is-bad">' + esc(msg)
          + ' <button type="button" class="link-btn" data-conv-retry-dem>重试</button></p>';
      }
    });
  }
  function setMode(next){
    var want = next === "link" ? "link" : "new";
    if(want === "new"){
      var mNew = layer.querySelector("#lpConvModeNew");
      if(mNew && mNew.disabled){
        toast("当前没有可写项目，不能新建需求；可关联已有需求", "warn");
        return;
      }
    }
    curMode = want;
    layer.querySelectorAll("[data-conv-mode]").forEach(function(b){
      var on = b.dataset.convMode === curMode;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    layer.querySelectorAll("[data-conv-pane]").forEach(function(p){
      p.hidden = p.dataset.convPane !== curMode;
    });
    var ok = layer.querySelector("#lpConvOk");
    if(ok) ok.textContent = curMode === "link" ? "关联需求" : "转为需求";
    if(curMode === "link" && !demLoaded && !demLoading) loadLinkDemands();
  }
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-lp-x]")){ UI.closeModal(layer); return; }
    if(e.target.closest("[data-conv-retry-reqs]")){ loadProjects(); return; }
    if(e.target.closest("[data-conv-retry-dem]")){ loadLinkDemands(); return; }
    if(e.target.closest("#lpConvDemMore")){ loadLinkDemands(true); return; }
    var mb = e.target.closest("[data-conv-mode]");
    if(mb){ setMode(mb.dataset.convMode); }
  });
  layer.addEventListener("change", function(e){
    var radio = e.target.closest('input[name="lpConvDem"]');
    if(radio){ linkSelId = radio.value || ""; }
    if(e.target && e.target.id === "lpConvReq"){ markFieldInvalid(e.target, false); var er = layer.querySelector("#lpConvErr"); if(er) er.hidden = true; }
  });
  layer.addEventListener("input", function(e){
    if(e.target && e.target.id === "lpConvDemQ"){
      if(demTimer) clearTimeout(demTimer);
      demTimer = setTimeout(function(){ loadLinkDemands(); }, 250);
    }
  });
  syncNewMode();
  if(!projectsReady) loadProjects();
  if(curMode === "link") loadLinkDemands();

  var form = layer.querySelector("form");
  function submit(){
    var btn = layer.querySelector("#lpConvOk");
    if(!btn || btn.disabled) return;
    var err = layer.querySelector("#lpConvErr");
    function fail(msg){ if(err){ err.textContent = msg; err.hidden = false; } }
    if(err) err.hidden = true;
    var notify = !!layer.querySelector("#lpConvNotify").checked;
    var payload;
    if(curMode === "link"){
      if(!linkSelId){ fail("请先选择要关联的需求"); return; }
      payload = { demandId: linkSelId, notify: notify };
    }else{
      if(projectsError){ fail("项目列表加载失败，请先点「重试」"); return; }
      if(!projectsReady){ fail("正在加载可选项目，请稍候"); return; }
      if(!projects.length){ fail("当前没有可写项目，无法新建需求；可改用「关联已有需求」"); return; }
      var reqEl = layer.querySelector("#lpConvReq");
      var reqId = reqEl ? reqEl.value : "";
      var title = String((layer.querySelector("#lpConvTitle") || {}).value || "").trim();
      if(!reqId){ markFieldInvalid(reqEl, true); fail("请选择所属项目"); return; }
      if(!title){ markFieldInvalid(layer.querySelector("#lpConvTitle"), true); fail("请填写需求标题"); return; }
      payload = {
        reqId: reqId,
        title: title,
        itemKind: (layer.querySelector("#lpConvKind") || {}).value || "新功能",
        priority: (layer.querySelector("#lpConvPri") || {}).value || "P2",
        acceptText: String((layer.querySelector("#lpConvAccept") || {}).value || "").trim(),
        notify: notify
      };
      var desc = String((layer.querySelector("#lpConvDesc") || {}).value || "").trim();
      if(desc) payload.description = desc;
    }
    btn.disabled = true;
    btn.classList.add("loading");
    API.post("/api/leads/" + encodeURIComponent(lead.id) + "/convert", payload).then(function(updated){
      var wasLink = curMode === "link";
      UI.closeModal(layer);
      var code = updated && updated.linkedDemand ? updated.linkedDemand.code : "";
      toast(wasLink ? ("已关联到需求 " + (code || "")) : ("已转为需求 " + (code || "")), "ok");
      refreshAfterChange(lead.id);
    }).catch(function(ex){
      btn.disabled = false;
      btn.classList.remove("loading");
      fail((ex && ex.message) || "处理失败，请稍后重试");
      if(ex && ex.code === 409) refreshAfterChange(lead.id);
    });
  }
  form.addEventListener("submit", function(e){ e.preventDefault(); submit(); });
  UI.setModalSubmit(layer, submit);
  clearInvalidOnInput(layer.querySelector("#lpConvTitle"), layer.querySelector("#lpConvErr"));
}

/* ---------- 不采纳 ---------- */

function openRejectModal(lead){
  if(!lead) return;
  if(!writable()){ toast("当前账号是只读的查看者，不能处理线索", "warn"); return; }
  var layer = document.createElement("div");
  layer.className = "modal-layer lp-modal";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.innerHTML = '<form class="sheet xs" novalidate role="document">'
    + '<div class="sheet-head"><div class="lp-sheet-head-main"><h2>不采纳 ' + esc(lead.leadCode || "") + '</h2>'
    + '<div class="desc">' + esc(lead.title || "") + '</div></div>'
    + '<button class="icon-btn sm" type="button" data-lp-x aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body"><div class="lp-form">'
    +   '<div class="field"><label for="lpRejReason">不采纳原因</label><select id="lpRejReason">'
    +     REJECT_REASONS.map(function(r){ return '<option value="' + esc(r) + '">' + esc(r) + '</option>'; }).join("")
    +   '</select></div>'
    +   '<div class="field" id="lpRejOtherField" hidden><label for="lpRejOther">补充原因 <span class="req">*</span></label>'
    +     '<input id="lpRejOther" type="text" maxlength="40" placeholder="用一句话说明不采纳的原因" autocomplete="off"></div>'
    +   '<div class="field"><label for="lpRejNote">说明（可选）</label>'
    +     '<textarea id="lpRejNote" maxlength="500" placeholder="会写进回告，告诉提交人后续可以怎么跟进"></textarea></div>'
    +   '<label class="lp-checkline"><input type="checkbox" id="lpRejNotify" checked> 回告提交人<small>留下邮箱时同时发邮件；未配置邮件时只发站内通知</small></label>'
    +   '<p class="lp-error-msg" id="lpRejErr" hidden></p>'
    + '</div></div>'
    + '<div class="sheet-foot"><button class="btn" type="button" data-lp-x>取消</button>'
    + '<button class="btn danger-solid" type="submit" id="lpRejOk">确认不采纳</button></div>'
    + '</form>';
  mountModal(layer, "[data-lp-x]");
  var reasonEl = layer.querySelector("#lpRejReason");
  var otherField = layer.querySelector("#lpRejOtherField");
  reasonEl.addEventListener("change", function(){
    otherField.hidden = reasonEl.value !== "其他";
    if(!otherField.hidden) try{ layer.querySelector("#lpRejOther").focus(); }catch(e){}
  });
  var form = layer.querySelector("form");
  function submit(){
    var btn = layer.querySelector("#lpRejOk");
    if(!btn || btn.disabled) return;
    var err = layer.querySelector("#lpRejErr");
    function fail(msg){ if(err){ err.textContent = msg; err.hidden = false; } }
    if(err) err.hidden = true;
    var reason = reasonEl.value || "";
    if(reason === "其他"){
      reason = String((layer.querySelector("#lpRejOther") || {}).value || "").trim();
      if(!reason){ markFieldInvalid(layer.querySelector("#lpRejOther"), true); fail("请填写不采纳原因"); return; }
    }
    var note = String((layer.querySelector("#lpRejNote") || {}).value || "").trim();
    var notify = !!layer.querySelector("#lpRejNotify").checked;
    btn.disabled = true;
    btn.classList.add("loading");
    API.post("/api/leads/" + encodeURIComponent(lead.id) + "/reject", { reason: reason, note: note, notify: notify }).then(function(){
      UI.closeModal(layer);
      toast("已标为不采纳", "ok");
      refreshAfterChange(lead.id);
    }).catch(function(ex){
      btn.disabled = false;
      btn.classList.remove("loading");
      fail((ex && ex.message) || "操作失败，请稍后重试");
      if(ex && ex.code === 409) refreshAfterChange(lead.id);
    });
  }
  form.addEventListener("submit", function(e){ e.preventDefault(); submit(); });
  UI.setModalSubmit(layer, submit);
  clearInvalidOnInput(layer.querySelector("#lpRejOther"), layer.querySelector("#lpRejErr"));
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-lp-x]")){ UI.closeModal(layer); }
  });
}

/* ---------- 批量合并 ---------- */

function mergeMetaLine(lead){
  var bits = [];
  if(lead.customer) bits.push("客户 " + lead.customer);
  if(lead.submitterName) bits.push("提交人 " + lead.submitterName);
  if(lead.createdAt) bits.push(fmtTs(lead.createdAt));
  if(lead.sourceType) bits.push(lead.sourceType);
  return bits.join(" · ");
}

function openMergeModal(ids){
  var leads = (ids || []).map(rowById).filter(Boolean).filter(function(l){ return l.status === "triage"; });
  if(leads.length < 2){ toast("至少选择两条待梳理线索再合并", "warn"); return; }
  var layer = document.createElement("div");
  layer.className = "modal-layer lp-modal";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.innerHTML = '<form class="sheet" novalidate role="document">'
    + '<div class="sheet-head"><div class="lp-sheet-head-main"><h2>合并重复线索</h2>'
    + '<div class="desc">选一条作为保留的目标线索，其余所选线索会标为「已合并」并指向它</div></div>'
    + '<button class="icon-btn sm" type="button" data-lp-x aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body"><div class="lp-form">'
    +   '<div class="lp-field-label lp-sec-t">保留哪一条作为目标线索</div>'
    +   '<div class="lp-pick-list">'
    +     leads.map(function(l, i){
          return '<label class="lp-pick"><input type="radio" name="lpMergeTarget" value="' + esc(l.id) + '"' + (i === 0 ? " checked" : "") + '>'
            + '<span class="lp-pick-main"><b>' + esc((l.leadCode || "") + " · " + (l.title || "")) + '</b>'
            + '<small>' + esc(mergeMetaLine(l) || "—") + '</small></span></label>';
        }).join("")
    +   '</div>'
    +   '<p class="lp-dem-note" id="lpMergeNote">将把其余 ' + (leads.length - 1) + ' 条线索合并到所选目标。</p>'
    +   '<label class="lp-checkline"><input type="checkbox" id="lpMergeNotify" checked> 回告被合并线索的提交人<small>告诉他们线索已合并、后续由产品统一跟进</small></label>'
    +   '<p class="lp-error-msg" id="lpMergeErr" hidden></p>'
    + '</div></div>'
    + '<div class="sheet-foot"><button class="btn" type="button" data-lp-x>取消</button>'
    + '<button class="btn primary" type="submit" id="lpMergeOk">确认合并</button></div>'
    + '</form>';
  mountModal(layer, "[data-lp-x]");
  var form = layer.querySelector("form");
  form.addEventListener("change", function(e){
    var radio = e.target.closest('input[name="lpMergeTarget"]');
    if(radio){
      var note = layer.querySelector("#lpMergeNote");
      if(note) note.textContent = "将把其余 " + (leads.length - 1) + " 条线索合并到所选目标。";
    }
  });
  function submit(){
    var btn = layer.querySelector("#lpMergeOk");
    if(!btn || btn.disabled) return;
    var err = layer.querySelector("#lpMergeErr");
    function fail(msg){ if(err){ err.textContent = msg; err.hidden = false; } }
    if(err) err.hidden = true;
    var checked = layer.querySelector('input[name="lpMergeTarget"]:checked');
    var targetId = checked ? checked.value : "";
    if(!targetId){ fail("请选择合并到的目标线索"); return; }
    var sourceIds = leads.map(function(l){ return l.id; }).filter(function(id){ return id !== targetId; });
    if(!sourceIds.length){ fail("至少保留一条待合并的线索"); return; }
    var notify = !!layer.querySelector("#lpMergeNotify").checked;
    btn.disabled = true;
    btn.classList.add("loading");
    API.post("/api/leads/merge", { targetId: targetId, sourceIds: sourceIds, notify: notify }).then(function(res){
      UI.closeModal(layer);
      var merged = res && res.merged != null ? res.merged : sourceIds.length;
      var code = res && res.target ? res.target.leadCode : "";
      toast("已将 " + merged + " 条线索合并到 " + (code || "目标线索"), "ok");
      selected = {};
      loadSummary();
      loadLeads(true);
    }).catch(function(ex){
      btn.disabled = false;
      btn.classList.remove("loading");
      fail((ex && ex.message) || "合并失败，请稍后重试");
      if(ex && ex.code === 409){ loadSummary(); loadLeads(true); }
    });
  }
  form.addEventListener("submit", function(e){ e.preventDefault(); submit(); });
  UI.setModalSubmit(layer, submit);
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-lp-x]")){ UI.closeModal(layer); }
  });
}

/* ---------- 注册申请（空间主 / 管理员） ---------- */

function loadRegistrations(reset){
  if(!isPrivileged()) return Promise.resolve();
  if(reset){
    regRows = [];
    regTotal = 0;
    regLoading = true;
    regLoadingMore = false;
    renderRegistrations();
  }
  var seq = ++regSeq;
  var offset = reset ? 0 : regRows.length;
  if(!reset){
    regLoadingMore = true;
    syncFoot();
  }
  return API.get("/api/leads/registrations", {
    status: regStatus === "all" ? "all" : regStatus,
    offset: offset,
    limit: PAGE
  }).then(function(page){
    if(seq !== regSeq) return;
    var items = (page && page.items) || [];
    if(reset){
      regRows = items;
      regLoading = false;
    }else{
      regRows = regRows.concat(items);
      regLoadingMore = false;
    }
    regTotal = page && page.total != null ? page.total : regRows.length;
    renderRegistrations();
  }).catch(function(ex){
    if(seq !== regSeq) return;
    regLoading = false;
    if(reset){
      var body = $("lpBody");
      if(body) body.innerHTML = UI.errorState((ex && ex.message) || "网络异常，请稍后重试");
    }else{
      regLoadingMore = false;
      toast((ex && ex.message) || "加载更多失败，请稍后重试", "bad");
    }
    syncFoot();
  });
}

function loadMoreRegs(){
  if(regLoadingMore || regLoading || regRows.length >= regTotal) return;
  loadRegistrations(false);
}

function regRowHTML(reg){
  var st = reg.status || "pending";
  var h = '<div class="lp-reg-row" data-reg-row="' + esc(reg.id) + '">'
    + '<div class="lp-reg-main">'
    +   '<div class="lp-reg-head">'
    +     '<span class="lp-reg-name">' + esc(reg.name || "未填写姓名") + '</span>'
    +     '<span class="lp-reg-mail">' + esc(reg.email || "") + '</span>'
    +     regTagHTML(st, reg.statusLabel)
    +   '</div>';
  if(reg.note) h += '<div class="lp-reg-note-body">' + esc(reg.note) + '</div>';
  var meta = [];
  if(reg.createdAt) meta.push('<span>申请于 ' + esc(fmtTs(reg.createdAt)) + '</span>');
  if(reg.leadId && reg.leadCode) meta.push('<button class="link-btn" type="button" data-reg-lead="' + esc(reg.leadId) + '" title="打开随申请提交的线索">关联线索 ' + esc(reg.leadCode) + '</button>');
  if(st === "approved" && reg.username) meta.push('<span>登录名 <b>' + esc(reg.username) + '</b></span>');
  if(reg.handleNote) meta.push('<span>处理说明：' + esc(reg.handleNote) + '</span>');
  if(meta.length) h += '<div class="lp-reg-meta">' + meta.join("") + '</div>';
  h += '</div>';
  if(st === "pending" && isPrivileged()){
    h += '<div class="lp-reg-acts">'
      + '<button class="btn sm primary" type="button" data-reg-approve="' + esc(reg.id) + '">通过</button>'
      + '<button class="btn sm ghost" type="button" data-reg-reject="' + esc(reg.id) + '">拒绝</button>'
      + '</div>';
  }else{
    var right = [];
    if(reg.handledByName) right.push(esc(reg.handledByName) + (reg.handledAt ? " · " + esc(fmtTs(reg.handledAt)) : ""));
    if(st === "approved") right.push(reg.mailSent ? "账号邮件已发送" : "邮件未发送");
    h += '<div class="lp-reg-handled">' + (right.length ? right.join("<br>") : "") + '</div>';
  }
  return h + '</div>';
}

function renderRegistrations(){
  var body = $("lpBody");
  if(!body) return;
  if(regLoading && !regRows.length){
    body.innerHTML = UI.skeletonRows(4);
    syncFoot();
    return;
  }
  if(!regRows.length){
    var stLabel = REG_LABEL[regStatus] || "";
    body.innerHTML = UI.emptyState({
      icon: "user",
      title: regStatus === "pending" ? "没有待审批的注册申请" : ("没有" + (regStatus === "all" ? "" : stLabel) + "的注册申请"),
      text: "把线索收集链接发给业务方：他们提交线索时可以勾选「同时申请开通账号」，申请会出现在这里；审批通过后账号与初始密码自动发到申请邮箱。",
      actionLabel: "复制收集链接",
      actionCmd: "copy-link"
    });
    UI.bindEmptyCmd(body, { "copy-link": openIntakeLinkModal });
    syncFoot();
    return;
  }
  body.innerHTML = '<div class="lp-list">' + regRows.map(regRowHTML).join("") + '</div>';
  syncFoot();
}

function approveRegistration(reg){
  if(!reg) return;
  if(approvingRegs[reg.id]){ toast("该申请正在审批中，请稍候", "warn"); return; }
  UI.showConfirm({
    title: "通过注册申请",
    msg: "将为 <b>" + esc(reg.name || "") + "</b>（" + esc(reg.email || "") + "）开通账号并加入当前空间。"
      + (reg.leadId ? "申请随线索 " + esc(reg.leadCode || "") + " 一并提交。" : "")
      + "若该邮箱还没有账号，系统会生成一个初始密码并把账号信息发送到该邮箱。",
    okText: "通过并开通",
    cancelText: "取消",
    danger: false
  }).then(function(ok){
    if(!ok) return;
    if(approvingRegs[reg.id]) return;
    approvingRegs[reg.id] = true;
    API.post("/api/leads/registrations/" + encodeURIComponent(reg.id) + "/approve", {}).then(function(res){
      delete approvingRegs[reg.id];
      showApproveResult(res);
      loadSummary();
      loadRegistrations(true);
    }).catch(function(ex){
      delete approvingRegs[reg.id];
      toast((ex && ex.message) || "审批失败，请稍后重试", "bad");
      loadSummary();
      loadRegistrations(true);
    });
  });
}

function showApproveResult(res){
  res = res || {};
  var reg = res.registration || {};
  var mailSent = !!res.mailSent;
  var pwd = res.initialPassword || "";
  var username = res.username || reg.username || "";
  var layer = document.createElement("div");
  layer.className = "modal-layer lp-modal";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  var body = '<div class="lp-result">'
    + '<div class="lp-result-lead">'
    +   '<span class="lp-ok-ic' + (mailSent ? "" : " is-warn") + '">' + icon(mailSent ? "check" : "alert", 18) + '</span>'
    +   '<div><b>' + (res.newAccount ? "账号已开通" : "已加入空间") + '</b>'
    +   '<small>' + esc(reg.name || "") + (username ? ' · ' + esc(username) : "") + (reg.email ? ' · ' + esc(reg.email) : "") + '</small></div>'
    + '</div>';
  if(res.newAccount){
    body += '<div class="lp-facts">'
      + '<div><dt>登录名</dt><dd>' + esc(username) + '</dd></div>'
      + '<div><dt>申请邮箱</dt><dd>' + esc(reg.email || "") + '</dd></div>'
      + '</div>';
  }
  if(pwd){
    body += '<div><div class="lp-sec-t lp-pwd-cap">初始密码（仅显示一次）</div>'
      + '<div class="lp-pwd-box"><code id="lpInitPwd">' + esc(pwd) + '</code>'
      + '<button class="btn sm" type="button" id="lpInitPwdCopy">复制</button></div></div>';
  }
  if(mailSent){
    body += '<p class="lp-result-note">账号信息已发送到 ' + esc(reg.email || "申请邮箱") + '，申请人可直接用'
      + (res.newAccount ? '登录名与初始密码' : '原账号与密码') + '登录，登录后可在个人设置里修改密码。</p>';
  }else if(pwd){
    body += '<p class="lp-result-note is-warn">当前未配置邮件发送（SMTP），账号信息没有发出。请先复制上面的初始密码，当面或通过其他方式告知申请人。</p>';
  }else{
    body += '<p class="lp-result-note">未自动发送邮件：这是已有账号，申请人可直接用原密码登录。</p>';
  }
  body += '</div>';
  layer.innerHTML = '<div class="sheet xs" role="document">'
    + '<div class="sheet-head"><div class="lp-sheet-head-main"><h2>审批结果</h2></div>'
    + '<button class="icon-btn sm" type="button" data-lp-x aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body">' + body + '</div>'
    + '<div class="sheet-foot"><span class="lp-foot-sp"></span><button class="btn primary" type="button" data-lp-x>知道了</button></div>'
    + '</div>';
  mountModal(layer, "[data-lp-x]");
  /* 一次性初始密码：Esc / 点遮罩不直接关闭，避免还没复制就丢掉密码；关闭请走按钮 */
  if(pwd) UI.setModalCloseGuard(layer, function(){ toast("请先复制初始密码，或点「知道了」关闭", "warn"); });
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-lp-x]")){ UI.closeModal(layer); return; }
    if(e.target.closest("#lpInitPwdCopy")){ if(pwd) copyToClipboard(pwd, "已复制初始密码"); }
  });
}

function openRegRejectModal(reg){
  if(!reg) return;
  var layer = document.createElement("div");
  layer.className = "modal-layer lp-modal";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.innerHTML = '<form class="sheet xs" novalidate role="document">'
    + '<div class="sheet-head"><div class="lp-sheet-head-main"><h2>拒绝注册申请</h2>'
    + '<div class="desc">' + esc(reg.name || "") + ' · ' + esc(reg.email || "") + '</div></div>'
    + '<button class="icon-btn sm" type="button" data-lp-x aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body"><div class="lp-form">'
    +   '<div class="field"><label for="lpRegRejNote">拒绝说明（可选）</label>'
    +     '<textarea id="lpRegRejNote" maxlength="500" placeholder="会写进回告邮件，例如：暂不对接外部账号，请通过线索收集页继续反馈"></textarea></div>'
    +   '<label class="lp-checkline"><input type="checkbox" id="lpRegRejNotify" checked> 邮件告知申请人<small>未配置邮件（SMTP）时不会发出，仅站内留痕</small></label>'
    +   '<p class="lp-error-msg" id="lpRegRejErr" hidden></p>'
    + '</div></div>'
    + '<div class="sheet-foot"><button class="btn" type="button" data-lp-x>取消</button>'
    + '<button class="btn danger-solid" type="submit" id="lpRegRejOk">确认拒绝</button></div>'
    + '</form>';
  mountModal(layer, "[data-lp-x]");
  var form = layer.querySelector("form");
  function submit(){
    var btn = layer.querySelector("#lpRegRejOk");
    if(!btn || btn.disabled) return;
    var err = layer.querySelector("#lpRegRejErr");
    function fail(msg){ if(err){ err.textContent = msg; err.hidden = false; } }
    if(err) err.hidden = true;
    var note = String((layer.querySelector("#lpRegRejNote") || {}).value || "").trim();
    var notify = !!layer.querySelector("#lpRegRejNotify").checked;
    btn.disabled = true;
    btn.classList.add("loading");
    API.post("/api/leads/registrations/" + encodeURIComponent(reg.id) + "/reject", { note: note, notify: notify }).then(function(out){
      UI.closeModal(layer);
      var sent = out && out.mailSent;
      toast(sent ? "已拒绝申请，并已邮件告知申请人" : "已拒绝申请", "ok");
      loadSummary();
      loadRegistrations(true);
    }).catch(function(ex){
      btn.disabled = false;
      btn.classList.remove("loading");
      fail((ex && ex.message) || "操作失败，请稍后重试");
      if(ex && ex.code === 409){ loadSummary(); loadRegistrations(true); }
    });
  }
  form.addEventListener("submit", function(e){ e.preventDefault(); submit(); });
  UI.setModalSubmit(layer, submit);
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-lp-x]")){ UI.closeModal(layer); }
  });
}

/* 登记线索弹窗也作为「记一条 → 业务线索」等入口的统一别名 */
var openNewLead = openCreateLeadModal;

export { enterLeadPoolView, openLeadById, openNewLead };
