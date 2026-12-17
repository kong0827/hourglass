/* views/riskregister · 风险登记：轻量闭环（登记、跟进、关闭），不做评分公式与审批流。 */

import { API } from "../core/api.js";
import { $ } from "../core/dom.js";
import { activeView, showView } from "../core/router.js";
import { hashParam } from "../core/task-actions.js";
import { readAiPref, openAssistantLazy } from "../core/ai-entry.js";
import { copyDeepLink, deepLink, deepLinkHash } from "../core/deep-link.js";
import { scopeBarHTML, scopeChipHTML } from "../core/scope-chip-bar.js";
import { rt } from "../core/state.js";
import { UI, esc, toast, toastAction } from "../core/ui.js";
import { avatarHTML } from "../lib/format.js";
import { fullscreenButtonHTML } from "../core/fullscreen.js";
import { memberToOption, openPeoplePicker, peopleFieldHTML } from "../lib/people-picker.js";
import { icon } from "../core/icons.js";
import { downloadCsv, fmtDate } from "./manager-shared.js";

var cache = null, seq = 0;
var filter = { status: "active", reqId: "", q: "" };
var optionsCache = {};
var pendingOpenId = "";
var activeRiskId = "", riskHashCurrent = null, activeRiskLayer = null;
/* AI 主动建议：后端按规则扫描未登记风险的高风险工作项，用户点击才生成草稿 */
var aiRiskState = { seq: 0, scope: "", loading: false, loaded: false, error: "", items: [], total: 0, paused: false };
var aiRiskDismissed = {};
var STATUS_META = {
  open: { name: "待处理", cls: "open" },
  monitoring: { name: "跟进中", cls: "monitoring" },
  closed: { name: "已关闭", cls: "closed" }
};
var LEVEL_NAME = { low: "低", medium: "中", high: "高" };
var SOURCE_NAME = { manual: "手工登记", overdue: "逾期转入", blocked: "被阻塞转入", stagnant: "停滞转入" };

function syncRiskHash(){
  if(activeView !== "riskregister") return;
  var h = deepLinkHash("riskregister", {
    project: filter.reqId,
    status: filter.status === "active" ? "" : filter.status,
    q: String(filter.q || "").trim(),
    risk: activeRiskId
  });
  riskHashCurrent = h;
  if(String(window.location.hash || "") === h) return;
  try{ history.replaceState(null, "", window.location.pathname + window.location.search + h); }
  catch(e){ /* file:// 等受限环境：仅状态生效 */ }
}
function applyHashParams(){
  riskHashCurrent = String(window.location.hash || "");
  var st = hashParam("status") || "active";
  if(st !== "active" && st !== "closed" && st !== "all") st = "active";
  filter.reqId = hashParam("project") || "";
  filter.status = st;
  filter.q = hashParam("q") || "";
  activeRiskId = hashParam("risk") || "";
  pendingOpenId = activeRiskId;
}
function enterRiskRegisterView(){
  var hasExplicit = rt.riskRegisterReqId !== undefined || !!rt.riskOpenRiskId;
  if(hasExplicit){
    if(rt.riskRegisterReqId !== undefined){
      filter.reqId = rt.riskRegisterReqId || "";
      delete rt.riskRegisterReqId;
    }
    filter.status = "active";
    filter.q = "";
    activeRiskId = "";
    if(rt.riskOpenRiskId){
      activeRiskId = rt.riskOpenRiskId;
      pendingOpenId = rt.riskOpenRiskId;
      delete rt.riskOpenRiskId;
    }else{
      pendingOpenId = "";
    }
  }else if(String(window.location.hash || "").indexOf("?") !== -1){
    applyHashParams();
  }
  syncRiskHash();
  loadRiskRegister({ refreshAi: true });
}
function refreshFromHash(){
  if(activeView !== "riskregister") return;
  var h = String(window.location.hash || "");
  if(h === riskHashCurrent) return;
  applyHashParams();
  if(activeRiskLayer && activeRiskId !== (activeRiskLayer.__riskId || "")){
    UI.closeModal(activeRiskLayer);
  }
  loadRiskRegister({ refreshAi: true });
}
/* 组合概览 / 项目驾驶舱下钻：带项目范围打开风险登记，指定 id 时再直接打开这一条 */
function openRiskRegister(scope){
  if(scope && Object.prototype.hasOwnProperty.call(scope, "reqId")) filter.reqId = scope.reqId || "";
  if(scope && scope.openId){ pendingOpenId = scope.openId; activeRiskId = scope.openId; }
  showView("riskregister");
}
function openRiskFormClosed(id){
  if(id && activeRiskId !== id) return;
  activeRiskId = "";
  syncRiskHash();
}
function openRiskById(id){
  return API.get("/api/project-risks/" + encodeURIComponent(id)).then(function(risk){
    if(!risk || !risk.id) return;
    activeRiskId = risk.id;
    syncRiskHash();
    openRiskForm(risk);
  }).catch(function(){
    if(activeRiskId === id){ activeRiskId = ""; syncRiskHash(); }
  });
}
function loadRiskRegister(opts){
  opts = opts || {};
  var body = $("riskRegisterBody");
  if(!body) return;
  var current = ++seq;
  var append = !!opts.append && !!cache;
  var qText = filter.q.trim();
  var params = { status: filter.status, reqId: filter.reqId || "", offset: append ? ((cache.items || []).length) : 0, limit: 20 };
  if(!opts.silent && !append) body.innerHTML = UI.skeletonCards(2);
  var request = qText ? fetchRiskPages(params) : API.get("/api/project-risks", params);
  request.then(function(data){
    if(current !== seq) return;
    data = data || {};
    if(append){
      cache = Object.assign({}, cache, data, { items: (cache.items || []).concat(data.items || []) });
    }else{
      cache = data;
    }
    renderRiskRegister();
    if(!append) ensureAiRiskSuggestions(!!opts.refreshAi);
    var openId = pendingOpenId;
    pendingOpenId = "";
    if(openId){
      var hit = ((cache && cache.items) || []).filter(function(r){ return r.id === openId; })[0];
      if(hit){
        activeRiskId = hit.id;
        syncRiskHash();
        openRiskForm(hit);
      }else{
        openRiskById(openId);
      }
    }
  }).catch(function(ex){
    if(current === seq) body.innerHTML = UI.errorState(ex.message);
  });
}
/* 搜索在本地按已加载行过滤；有关键词时先把整个筛选范围拉全，避免只搜到首页 */
function fetchRiskPages(params){
  var first = null, all = [], off = 0, guard = 0, LIMIT = 100;
  function next(){
    return API.get("/api/project-risks", Object.assign({}, params, { offset: off, limit: LIMIT })).then(function(d){
      d = d || {};
      if(!first) first = d;
      all = all.concat(d.items || []);
      off += LIMIT;
      guard++;
      if(d.hasMore && guard < 200) return next();
      return Object.assign({}, first, { items: all, total: all.length, offset: 0, limit: LIMIT, hasMore: false });
    });
  }
  return next();
}
function projectOptions(){
  return (rt.reqList || []).slice().sort(function(a, b){ return String(a.name).localeCompare(String(b.name), "zh-Hans-CN"); });
}
function projectNameOf(reqId){
  var hit = (rt.reqList || []).filter(function(r){ return r.id === reqId; })[0];
  return hit ? hit.name : reqId;
}
function aiRiskScopeKey(){ return filter.reqId || "*"; }
function fetchAiRiskSuggestions(reqId){
  var LIMIT = 50, off = 0, guard = 0, wanted = reqId || "";
  var matched = [], matchedTotal = 0, paused = false, total = 0;
  function next(){
    return API.get("/api/ai/insights", { kind:"risk_suggestion", offset: off, limit: LIMIT }).then(function(d){
      d = d || {};
      paused = !!d.paused;
      total = Number(d.total) || total;
      var page = Array.isArray(d.items) ? d.items : [];
      page.forEach(function(it){
        if(!it || it.kind !== "risk_suggestion") return;
        if(wanted && it.projectId !== wanted) return;
        matchedTotal++;
        if(matched.length < 5) matched.push(it);
      });
      off += LIMIT;
      guard++;
      var stop = !d.hasMore || !page.length || guard >= 40;
      if(!stop && (wanted || matched.length < 5)) return next();
      return { items:matched, total: wanted ? matchedTotal : (total || matchedTotal), paused:paused };
    });
  }
  return next();
}
function loadAiRiskSuggestions(force){
  if(filter.status === "closed") return;
  var scope = aiRiskScopeKey();
  if(aiRiskDismissed[scope]) return;
  if(aiRiskState.scope !== scope){
    aiRiskState.items = [];
    aiRiskState.total = 0;
    aiRiskState.paused = false;
    aiRiskState.loaded = false;
  }
  var current = ++aiRiskState.seq;
  aiRiskState.scope = scope;
  aiRiskState.loading = true;
  aiRiskState.error = "";
  paintRiskAiCard();
  fetchAiRiskSuggestions(filter.reqId).then(function(res){
    if(current !== aiRiskState.seq) return;
    aiRiskState.loading = false;
    aiRiskState.loaded = true;
    aiRiskState.items = res.items || [];
    aiRiskState.total = res.total || 0;
    aiRiskState.paused = !!res.paused;
    paintRiskAiCard();
  }).catch(function(ex){
    if(current !== aiRiskState.seq) return;
    aiRiskState.loading = false;
    aiRiskState.loaded = true;
    aiRiskState.items = [];
    aiRiskState.total = 0;
    aiRiskState.error = ex && ex.message || "加载风险建议失败";
    paintRiskAiCard();
  });
}
function ensureAiRiskSuggestions(force){
  if(filter.status === "closed") return;
  var scope = aiRiskScopeKey();
  if(aiRiskDismissed[scope]) return;
  if(force || !aiRiskState.loaded || aiRiskState.scope !== scope || aiRiskState.error){
    loadAiRiskSuggestions(force || aiRiskState.scope !== scope);
  }
}
function aiRiskCardHTML(){
  if(filter.status === "closed") return "";
  var scope = aiRiskScopeKey();
  if(aiRiskDismissed[scope]) return "";
  if(!aiRiskState.loaded || aiRiskState.paused || aiRiskState.error || !aiRiskState.items.length) return "";
  var items = aiRiskState.items;
  var scopeLabel = filter.reqId ? "项目 " + projectNameOf(filter.reqId) : "全部项目";
  var aiOn = readAiPref();
  var cardsHTML = items.map(function(it){
    var ev = Array.isArray(it.evidence)
      ? it.evidence.filter(function(x){ return x && String(x).indexOf("尚未登记") === -1; }).slice(0, 3) : [];
    var meta = [];
    if(it.projectName) meta.push('<b>' + esc(it.projectName) + '</b>');
    if(it.summary) meta.push('<span>' + esc(it.summary) + '</span>');
    if(ev.length) meta.push('<span>' + esc(ev.join(" · ")) + '</span>');
    return '<div class="ai-advice-item" data-rk-ai-item="' + esc(it.key) + '">'
      + '<div class="ai-advice-item-main">'
      + '<span class="ai-advice-item-title">' + esc(it.title || "建议登记风险") + '</span>'
      + '<div class="ai-advice-item-meta">' + meta.join("") + '</div>'
      + '</div>'
      + '<div class="ai-advice-item-acts">'
      + '<button class="btn sm primary" type="button" data-rk-ai-register="' + esc(it.key) + '">登记风险</button>'
      + '<button class="btn sm ghost" type="button" data-rk-ai-ignore="' + esc(it.key) + '">忽略</button>'
      + '</div></div>';
  }).join("");
  return '<section class="ai-advice" data-rk-ai-card aria-label="风险登记建议">'
    + '<div class="ai-advice-head"><span class="ai-advice-badge"><span class="spark" aria-hidden="true">✦</span>风险登记建议</span>'
    + '<span class="tag tag-ghost">规则扫描 · 只读</span>'
    + '<span class="ai-advice-meta">' + esc(scopeLabel) + ' · 发现 ' + aiRiskState.total + ' 条未登记风险的高风险工作项'
    + (aiRiskState.total > items.length ? '（展示前 ' + items.length + ' 条）' : '') + '</span>'
    + '<span class="ai-advice-sp"></span>'
    + '<button class="icon-btn xs" type="button" data-rk-ai-dismiss aria-label="收起本次建议" title="收起本次建议">' + icon("close", 12) + '</button></div>'
    + '<div class="ai-advice-body">'
    + '<div class="ai-advice-list">' + cardsHTML + '</div>'
    + '<div class="ai-advice-acts">'
    + (aiOn
        ? '<button class="btn sm" type="button" data-rk-ai-draft><span class="spark" aria-hidden="true">✦</span> 让 AI 生成应对草稿</button>'
        : '')
    + '<span class="ai-advice-foot">按「阻塞或 P0/P1 逾期且尚未登记未关闭风险」规则扫描；登记会打开预填表单，由你确认后提交。</span>'
    + '</div>'
    + (!aiOn
        ? '<div class="ai-advice-degraded">' + icon("alert", 13)
          + '<span>AI 助手尚未开启：在「个人设置 → AI 设置」配置后可用；当前仍可按规则建议登记风险。</span></div>'
        : '')
    + '</div></section>';
}
function paintRiskAiCard(){
  var box = document.getElementById("riskAiAdvice");
  if(!box) return;
  var html = aiRiskCardHTML();
  box.innerHTML = html;
  box.hidden = !html;
}
function aiRiskByKey(key){
  for(var i = 0; i < aiRiskState.items.length; i++) if(aiRiskState.items[i].key === key) return aiRiskState.items[i];
  return null;
}
function aiRiskPrefillForm(key){
  var it = aiRiskByKey(key);
  if(!it) return;
  if(!projectOptions().some(function(p){ return p.id === it.projectId; })){
    toast("该项目不在当前可见项目范围，无法登记", "warn");
    return;
  }
  var sug = it.suggestion || {};
  var severe = it.impact === "high" || /P1/.test(String(sug.priority || ""));
  var desc = [];
  if(sug.description) desc.push(String(sug.description));
  else if(it.summary) desc.push(String(it.summary));
  if(Array.isArray(it.evidence) && it.evidence.length) desc.push("依据：" + it.evidence.join("；"));
  openRiskForm({
    reqId: it.projectId,
    title: sug.title || it.title || "",
    description: desc.filter(Boolean).join("\n\n"),
    probability: severe ? "high" : "medium",
    impact: severe ? "high" : "medium",
    status: "open",
    taskId: it.targetId || ""
  });
}
function ignoreAiRisk(key){
  var it = aiRiskByKey(key);
  if(!it) return;
  var idx = aiRiskState.items.indexOf(it), scope = aiRiskState.scope;
  var restoreLocal = function(){
    if(aiRiskState.scope !== scope || aiRiskByKey(key)) return;
    aiRiskState.items.splice(Math.min(idx, aiRiskState.items.length), 0, it);
    aiRiskState.total += 1;
    paintRiskAiCard();
  };
  aiRiskState.items = aiRiskState.items.filter(function(x){ return x.key !== key; });
  aiRiskState.total = Math.max(0, aiRiskState.total - 1);
  paintRiskAiCard();
  API.post("/api/ai/insights/action/ignore", { insightKey: key }).then(function(){
    toastAction("已忽略这条建议", "撤销", function(){
      API.post("/api/ai/insights/action/restore", { insightKey: key }).then(function(){
        restoreLocal();
        toast("已恢复这条建议", "fs");
      }).catch(function(ex){
        toast(ex && ex.message || "撤销失败，请稍后重试", "warn");
      });
    }, "fs", 10000);
  }).catch(function(ex){
    restoreLocal();
    toast(ex && ex.message ? ex.message + "；已恢复该条建议" : "忽略失败，已恢复该条建议", "warn");
  });
}
function removeAiRiskByTask(taskId){
  if(!taskId || !aiRiskState.items.length) return;
  var before = aiRiskState.items.length;
  aiRiskState.items = aiRiskState.items.filter(function(it){
    return !(it.targetType === "task" && it.targetId === taskId);
  });
  if(aiRiskState.items.length !== before){
    aiRiskState.total = Math.max(0, aiRiskState.total - (before - aiRiskState.items.length));
    paintRiskAiCard();
  }
}
function aiRiskDraftPrompt(){
  var items = aiRiskState.items;
  if(!items.length) return "";
  var scopeLabel = filter.reqId ? "项目 " + projectNameOf(filter.reqId) : "全部项目";
  var lines = items.slice(0, 5).map(function(it, i){
    var ev = Array.isArray(it.evidence) ? it.evidence.join("；") : "";
    var sug = it.suggestion || {};
    return (i + 1) + ". " + (it.title || "") + "（项目 " + (it.projectName || "") + "）"
      + (it.summary ? "；" + it.summary : "")
      + (ev ? "；依据：" + ev : "")
      + (sug.description ? "；规则草稿：" + String(sug.description).replace(/\n/g, " ") : "");
  });
  return "请为沙漏中以下尚未登记风险的高风险工作项生成风险登记与应对草稿：" + scopeLabel
    + "，共 " + items.length + " 条。\n" + lines.join("\n")
    + "\n请为每条给出：建议的风险标题与描述、概率 × 影响建议、具体应对措施（可执行、可验证）、复盘节奏。"
    + "\n只输出建议草稿供人工确认：不要创建或修改任何对象，不要编造未列出的对象、数字或人名。";
}
function riskMatchesQ(r, q){
  if(!q) return true;
  return [r.title, r.projectName, r.ownerName, r.description, r.response].some(function(v){
    return String(v || "").toLowerCase().indexOf(q) >= 0;
  });
}
function filteredItems(){
  /* 状态与项目范围由服务端按同一把尺子过滤，KPI 计数不受当前状态页签影响 */
  var q = filter.q.trim().toLowerCase();
  var rows = (cache && cache.items) || [];
  if(!q) return rows;
  return rows.filter(function(r){ return riskMatchesQ(r, q); });
}
function flagHTML(r){
  var flags = [];
  if(r.high) flags.push('<span class="rk-flag danger">高风险</span>');
  if(r.reviewOverdue) flags.push('<span class="rk-flag danger">复盘逾期</span>');
  else if(r.dueSoon) flags.push('<span class="rk-flag warn">7 天内复盘</span>');
  if(r.stale) flags.push('<span class="rk-flag mute">14 天未更新</span>');
  if(r.source && r.source !== "manual"){
    var src = { overdue: "逾期转入", blocked: "被阻塞转入", stagnant: "停滞转入" }[r.source] || r.source;
    flags.push('<span class="rk-flag source">' + esc(src) + '</span>');
  }
  return flags.join("");
}
function statusTag(r){
  var meta = STATUS_META[r.status] || STATUS_META.open;
  return '<span class="rk-status ' + meta.cls + '">' + esc(meta.name) + '</span>';
}
function reviewText(r){
  if(!r.reviewDate) return '<span class="muted">未排复盘</span>';
  var cls = r.reviewOverdue ? " is-over" : (r.dueSoon ? " is-soon" : "");
  return '<span class="rk-review' + cls + '">' + esc(fmtDate(r.reviewDate)) + '</span>';
}
function rowHTML(r){
  return '<div class="rk-row">'
    + '<button class="rk-row-main" type="button" data-rk-open="' + esc(r.id) + '" aria-label="编辑风险 ' + esc(r.title) + '">'
    + '<span class="rk-main"><span class="rk-title">' + esc(r.title) + '</span>'
    + '<span class="rk-flags">' + flagHTML(r) + '</span>'
    + '<span class="rk-meta">' + esc(r.projectName || projectNameOf(r.reqId))
    + (r.versionName ? ' · ' + esc(r.versionName) : "")
    + (r.demandTitle ? ' · 需求：' + esc(r.demandTitle) : "")
    + (r.taskTitle ? ' · 工作项：' + esc(r.taskTitle) : "") + '</span></span>'
    + '<span class="rk-owner">' + avatarHTML(r.ownerName || "未", "sm") + esc(r.ownerName || "未指派") + '</span>'
    + '<span class="rk-level" title="概率 × 影响">' + esc(LEVEL_NAME[r.probability] || r.probability) + ' × ' + esc(LEVEL_NAME[r.impact] || r.impact) + '</span>'
    + '<span class="rk-review-cell">' + reviewText(r) + '</span>'
    + statusTag(r)
    + '</button>'
    + '<span class="rk-actions">'
    + '<button class="btn sm ghost" type="button" data-rk-copy="' + esc(r.id) + '" title="复制风险链接" aria-label="复制风险链接">' + icon("link", 12) + '</button>'
    + (r.status === "closed" ? "" : '<button class="btn sm ghost" type="button" data-rk-close="' + esc(r.id) + '">关闭</button>') + '</span>'
    + '</div>';
}
function kpiCard(label, value, hint, tone){
  return '<div class="rk-kpi' + (tone ? ' ' + tone : "") + '"><span>' + esc(label) + '</span><b>' + value + '</b><small>' + esc(hint || "") + '</small></div>';
}
function listHTML(rows){
  return rows.length
    ? '<div class="rk-list">' + rows.map(rowHTML).join("") + '</div>'
    : UI.emptyState({
        icon: "shield",
        title: filter.q ? "没有匹配的风险" : (filter.status === "closed" ? "还没有已关闭的风险" : "当前没有未关闭的风险"),
        text: filter.q ? "换个关键词，或清空搜索。" : "从「逾期与阻塞」一键转入，或点右上角「新建风险」登记一条。"
      });
}
function renderRiskRegister(){
  var body = $("riskRegisterBody");
  if(!body || !cache) return;
  var counts = cache.counts || {};
  var rows = filteredItems();
  var projOpts = '<option value="">全部项目</option>' + projectOptions().map(function(p){
    return '<option value="' + esc(p.id) + '"' + (filter.reqId === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>';
  }).join("");
  var aiCard = aiRiskCardHTML();
  var html = '<div class="manager-kpis rk-kpis">'
    + kpiCard("未关闭", counts.active || 0, "待处理 " + (counts.open || 0) + " · 跟进中 " + (counts.monitoring || 0), "")
    + kpiCard("高风险", counts.high || 0, "概率与影响都为高", counts.high ? "danger" : "")
    + kpiCard("复盘逾期", counts.reviewOverdue || 0, "复盘日已过且未关闭", counts.reviewOverdue ? "danger" : "")
    + kpiCard("长期未更新", counts.stale || 0, "超过 14 天没有更新", counts.stale ? "warn" : "")
    + '</div>'
    + '<div class="manager-toolbar rk-toolbar">'
    + '<div class="seg mini rk-status-seg">'
    + ['active:未关闭', 'closed:已关闭', 'all:全部'].map(function(spec){
        var parts = spec.split(":");
        return '<button type="button" data-rk-status="' + parts[0] + '" aria-pressed="' + (filter.status === parts[0]) + '">' + parts[1] + '</button>';
      }).join("")
    + '</div>'
    + '<select class="sel sm rk-project" data-rk-project aria-label="按项目筛选">' + projOpts + '</select>'
    + '<input class="input sm rk-q" type="search" data-rk-q value="' + esc(filter.q) + '" placeholder="搜索标题、项目、负责人" aria-label="搜索风险">'
    + '<span class="rk-spacer"></span>'
    + '<button class="btn sm" type="button" data-rk-export>导出</button>'
    + '<button class="btn sm primary" type="button" data-rk-new>新建风险</button>'
    + fullscreenButtonHTML()
    + '</div>'
    + (filter.reqId ? scopeBarHTML({
        cls:"rk-scope",
        chips:[scopeChipHTML({ kind:"项目", text: projectNameOf(filter.reqId), attrs:"data-rk-scope-proj", title:"取消项目范围，查看全部项目风险" })],
        actions:'<button class="btn sm ghost" type="button" data-rk-scope-reset>清空范围</button>'
      }) : "")
    + '<div id="riskAiAdvice"' + (aiCard ? '' : ' hidden') + '>' + aiCard + '</div>'
    + listHTML(rows)
    + (cache.hasMore && !filter.q.trim()
        ? '<div class="rk-more"><button class="btn sm" type="button" data-rk-more>加载更多（已显示 '
          + rows.length + ' / 共 ' + (cache.total || 0) + ' 条）</button></div>'
        : "");
  body.innerHTML = html;
}
function ensureOptions(reqId){
  if(optionsCache[reqId]) return Promise.resolve(optionsCache[reqId]);
  var all = { versions: [], demands: [] }, off = 0, guard = 0, LIMIT = 100;
  function next(){
    return API.get("/api/project-risks/options", { reqId: reqId, offset: off, limit: LIMIT }).then(function(data){
      data = data || {};
      all.versions = all.versions.concat(data.versions || []);
      all.demands = all.demands.concat(data.demands || []);
      var vt = Number(data.versionTotal || 0) || 0;
      var dt = Number(data.demandTotal || 0) || 0;
      off += LIMIT;
      guard++;
      if(off < Math.max(vt, dt) && guard < 100) return next();
      return all;
    });
  }
  return next().then(function(data){
    optionsCache[reqId] = data;
    return data;
  }).catch(function(){ return { versions: [], demands: [] }; });
}
function optionsHTML(list, selected, placeholder){
  return '<option value="">' + esc(placeholder) + '</option>' + (list || []).map(function(item){
    return '<option value="' + esc(item.id) + '"' + (item.id === selected ? ' selected' : '') + '>' + esc(item.name || item.title) + '</option>';
  }).join("");
}
function openRiskForm(risk){
  var isEdit = !!(risk && risk.id);
  var projects = projectOptions();
  if(!projects.length){
    toast("还没有可见项目，先创建项目", "bad");
    return;
  }
  var memberList = rt.wsMembersCache || [];
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };
  var riskIdForHash = risk && risk.id || "";
  if(riskIdForHash){
    activeRiskLayer = layer;
    layer.__riskId = riskIdForHash;
    var baseOnClose = layer.__uiOnClose;
    layer.__uiOnClose = function(){
      baseOnClose();
      if(activeRiskLayer === layer) activeRiskLayer = null;
      openRiskFormClosed(riskIdForHash);
    };
  }
  var current = risk || { reqId: filter.reqId || projects[0].id, probability: "medium", impact: "medium", status: "open" };
  layer.innerHTML = '<div class="sheet rk-sheet"><div class="sheet-head"><div style="flex:1;min-width:0">'
    + '<h2>' + (isEdit ? "编辑风险" : "新建风险") + '</h2>'
    + '<p class="rk-sheet-sub">概率与影响都选「高」即标为高风险；复盘日用于提醒，不做自动流转。</p></div>'
    + (isEdit ? '<button class="icon-btn sm" type="button" data-rk-form-copy title="复制风险链接" aria-label="复制风险链接">' + icon("link", 14) + '</button>' : '')
    + '<button class="icon-btn sm" type="button" data-rk-cancel aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body"><div class="rk-form">'
    + '<label class="rk-field rk-span2"><span>标题</span><input class="input" data-rk-f="title" maxlength="200" value="' + esc(current.title || "") + '" placeholder="一句话说清风险或问题"></label>'
    + '<label class="rk-field"><span>所属项目</span><select class="select" data-rk-f="reqId" data-rk-project-form>' + projects.map(function(p){
        return '<option value="' + esc(p.id) + '"' + (p.id === current.reqId ? ' selected' : '') + '>' + esc(p.name) + '</option>';
      }).join("") + '</select></label>'
    + '<label class="rk-field"><span>关联版本</span><select class="select" data-rk-f="versionId"></select></label>'
    + '<label class="rk-field"><span>关联需求</span><select class="select" data-rk-f="demandId"></select></label>'
    + '<div class="rk-field"><span>负责人</span>'
      + '<button type="button" class="people-field' + (ownerOpt(current.ownerUserId) ? "" : " is-empty") + '" data-rk-owner-btn aria-haspopup="dialog" aria-expanded="false" aria-label="负责人">'
      + peopleFieldHTML(ownerOpt(current.ownerUserId) || (current.ownerUserId ? { id:current.ownerUserId, name:current.ownerUserId, subText:"原负责人 · 已不在候选范围" } : null), "未指派")
      + '</button>'
      + '<input type="hidden" data-rk-f="ownerUserId" value="' + esc(ownerOpt(current.ownerUserId) ? ownerOpt(current.ownerUserId).id : (current.ownerUserId || "")) + '">'
    + '</div>'
    + '<label class="rk-field"><span>概率</span><select class="select" data-rk-f="probability">' + levelOptions(current.probability) + '</select></label>'
    + '<label class="rk-field"><span>影响</span><select class="select" data-rk-f="impact">' + levelOptions(current.impact) + '</select></label>'
    + '<label class="rk-field"><span>复盘日期</span><input class="input" type="date" data-rk-f="reviewDate" value="' + esc(current.reviewDate || "") + '"></label>'
    + '<label class="rk-field"><span>状态</span><select class="select" data-rk-f="status">'
    + ['open:待处理', 'monitoring:跟进中', 'closed:已关闭'].map(function(spec){
        var parts = spec.split(":");
        return '<option value="' + parts[0] + '"' + (parts[0] === (current.status || "open") ? ' selected' : '') + '>' + parts[1] + '</option>';
      }).join("") + '</select></label>'
    + '<label class="rk-field rk-span2"><span>描述与影响</span><textarea class="textarea" rows="3" data-rk-f="description" maxlength="4000">' + esc(current.description || "") + '</textarea></label>'
    + '<label class="rk-field rk-span2"><span>应对措施</span><textarea class="textarea" rows="3" data-rk-f="response" maxlength="4000">' + esc(current.response || "") + '</textarea></label>'
    + '<label class="rk-field rk-span2"><span>关闭说明 <em>关闭时必填</em></span><textarea class="textarea" rows="2" data-rk-f="closeNote" maxlength="1000">' + esc(current.closeNote || "") + '</textarea></label>'
    + '</div></div>'
    + '<div class="sheet-foot"><span class="rk-form-hint" data-rk-hint></span>'
    + '<button class="btn" type="button" data-rk-cancel>取消</button>'
    + '<button class="btn primary" type="button" data-rk-save>' + (isEdit ? "保存" : "创建") + '</button></div></div>';
  document.body.appendChild(layer);
  UI.openModal(layer, "[data-rk-f=title]");

  function ownerOpt(id){
    if(!id) return null;
    return memberList.map(memberToOption).filter(function(o){ return o.id === id; })[0] || null;
  }
  function openOwnerPicker(anchor){
    var hidden = layer.querySelector('[data-rk-f="ownerUserId"]');
    if(!hidden) return;
    var chosen = hidden.value || "", m = ownerOpt(chosen);
    openPeoplePicker({
      anchor:anchor, title:"负责人",
      options:memberList.map(memberToOption), currentId:m ? m.id : "", currentName:m ? m.name : chosen,
      unavailable:(chosen && !m) ? { id:chosen, name:chosen } : null,
      allowClear:true, clearLabel:"未指派",
      rec:{ params:{ role:"owner",
        title:(layer.querySelector('[data-rk-f="title"]') || {}).value || "",
        projectId:formReq.value || "", categoryId:"" } },
      foot:"<b>岗位</b> = 空间默认岗位；负责人仅用于跟进与展示，不改变项目权限。",
      onPick:function(o){
        hidden.value = o ? o.id : "";
        anchor.innerHTML = peopleFieldHTML(o || null, "未指派");
        anchor.classList.toggle("is-empty", !o);
      }
    });
  }
  var formReq = layer.querySelector("[data-rk-project-form]");
  function refreshOptions(){
    var reqId = formReq.value;
    ensureOptions(reqId).then(function(data){
      if(!layer.isConnected) return;
      var vSel = layer.querySelector('[data-rk-f="versionId"]');
      var dSel = layer.querySelector('[data-rk-f="demandId"]');
      if(vSel) vSel.innerHTML = optionsHTML(data.versions, current.versionId, "不关联版本");
      if(dSel) dSel.innerHTML = optionsHTML(data.demands, current.demandId, "不关联需求");
    });
  }
  refreshOptions();
  formReq.addEventListener("change", function(){
    current.versionId = "";
    current.demandId = "";
    current.taskId = "";
    refreshOptions();
  });
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-rk-cancel]")){ UI.closeModal(layer); return; }
    if(e.target.closest("[data-rk-form-copy]")){
      copyDeepLink(deepLink("riskregister", { project: current.reqId, risk: current.id }), "已复制风险链接");
      return;
    }
    var ownerBtn = e.target.closest("[data-rk-owner-btn]");
    if(ownerBtn){ openOwnerPicker(ownerBtn); return; }
    if(e.target.closest("[data-rk-save]")) saveRiskForm(layer, current, isEdit);
  });
}
function levelOptions(selected){
  return ['low:低', 'medium:中', 'high:高'].map(function(spec){
    var parts = spec.split(":");
    return '<option value="' + parts[0] + '"' + (parts[0] === selected ? ' selected' : '') + '>' + parts[1] + '</option>';
  }).join("");
}
function saveRiskForm(layer, current, isEdit){
  var get = function(name){
    var el = layer.querySelector('[data-rk-f="' + name + '"]');
    return el ? el.value : "";
  };
  var body = {
    reqId: get("reqId"),
    title: get("title").trim(),
    description: get("description").trim(),
    versionId: get("versionId") || null,
    demandId: get("demandId") || null,
    ownerUserId: get("ownerUserId") || null,
    probability: get("probability"),
    impact: get("impact"),
    reviewDate: get("reviewDate") || null,
    status: get("status"),
    closeNote: get("closeNote").trim() || null,
    taskId: current.taskId || null
  };
  if(!body.title){ showFormHint(layer, "请填写风险标题"); return; }
  if(body.status === "closed" && !body.closeNote){ showFormHint(layer, "关闭风险时请填写关闭说明"); return; }
  if(isEdit) body.revision = current.revision;
  var pending = isEdit
    ? API.put("/api/project-risks/" + encodeURIComponent(current.id), body)
    : API.post("/api/project-risks", body);
  pending.then(function(created){
    UI.closeModal(layer);
    optionsCache[body.reqId] = optionsCache[body.reqId] || null;
    /* 新建后把页签切到新条目所在状态并清掉搜索，避免「登记成功却看不到」 */
    if(!isEdit){
      filter.status = body.status === "closed" ? "closed" : "active";
      filter.q = "";
    }
    if(!isEdit && created && created.id){
      toastAction("风险已登记", "查看风险", function(){
        activeRiskId = created.id;
        syncRiskHash();
        openRiskForm(created);
      }, "ok", 10000);
    } else {
      toast(isEdit ? "风险已更新" : "风险已登记", "ok");
    }
    syncRiskHash();
    loadRiskRegister({ silent: true, refreshAi: true });
  }).catch(function(ex){
    showFormHint(layer, ex.message || "保存失败");
  });
}
function showFormHint(layer, text){
  var hint = layer.querySelector("[data-rk-hint]");
  if(hint) hint.textContent = text;
}
function openCloseForm(risk){
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };
  layer.innerHTML = '<div class="sheet rk-sheet rk-sheet-sm"><div class="sheet-head"><div style="flex:1;min-width:0">'
    + '<h2>关闭风险</h2><p class="rk-sheet-sub">' + esc(risk.title) + '</p></div>'
    + '<button class="icon-btn sm" type="button" data-rk-cancel aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body"><label class="rk-field"><span>关闭说明</span><textarea class="textarea" rows="3" data-rk-close-note maxlength="1000" placeholder="写清结论：已解决、已规避，还是转为遗留问题"></textarea></label></div>'
    + '<div class="sheet-foot"><span class="rk-form-hint" data-rk-hint></span>'
    + '<button class="btn" type="button" data-rk-cancel>取消</button>'
    + '<button class="btn primary" type="button" data-rk-close-save>确认关闭</button></div></div>';
  document.body.appendChild(layer);
  UI.openModal(layer, "[data-rk-close-note]");
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-rk-cancel]")){ UI.closeModal(layer); return; }
    if(!e.target.closest("[data-rk-close-save]")) return;
    var note = layer.querySelector("[data-rk-close-note]").value.trim();
    if(!note){ showFormHint(layer, "请填写关闭说明"); return; }
    API.put("/api/project-risks/" + encodeURIComponent(risk.id), {
      reqId: risk.reqId, title: risk.title, description: risk.description,
      versionId: risk.versionId || null, demandId: risk.demandId || null,
      ownerUserId: risk.ownerUserId || null, probability: risk.probability, impact: risk.impact,
      reviewDate: risk.reviewDate || null, status: "closed", closeNote: note,
      taskId: risk.taskId || null, revision: risk.revision
    }).then(function(){
      UI.closeModal(layer);
      toast("风险已关闭", "ok");
      removeAiRiskByTask(risk.taskId);
      loadRiskRegister({ silent: true });
    }).catch(function(ex){ showFormHint(layer, ex.message || "关闭失败"); });
  });
}
function exportRisks(){
  if(!cache) return;
  var params = { status: filter.status, reqId: filter.reqId || "" };
  var q = filter.q.trim().toLowerCase();
  var all = [], off = 0, guard = 0, LIMIT = 100, today = cache.today || "";
  /* 导出必须全量：逐页拉满再按当前关键词过滤，避免只导出已加载的首页 */
  function next(){
    return API.get("/api/project-risks", Object.assign({}, params, { offset: off, limit: LIMIT })).then(function(d){
      d = d || {};
      if(!today) today = d.today || "";
      all = all.concat(d.items || []);
      off += LIMIT;
      guard++;
      if(d.hasMore && guard < 200) return next();
      return { items: all, today: today };
    });
  }
  next().then(function(res){
    var rows = [["风险登记 · " + (filter.status === "closed" ? "已关闭" : (filter.status === "all" ? "全部" : "未关闭"))], [],
      ["标题", "项目", "版本", "需求", "工作项", "概率", "影响", "负责人", "复盘日期", "状态", "来源", "描述", "应对措施", "关闭说明", "创建时间", "更新时间"]];
    (res.items || []).filter(function(r){ return riskMatchesQ(r, q); }).forEach(function(r){
      rows.push([r.title, r.projectName || "", r.versionName || "", r.demandTitle || "", r.taskTitle || "",
        LEVEL_NAME[r.probability] || r.probability, LEVEL_NAME[r.impact] || r.impact, r.ownerName || "",
        r.reviewDate || "", (STATUS_META[r.status] || {}).name || r.status, SOURCE_NAME[r.source] || r.source || "",
        r.description || "", r.response || "", r.closeNote || "", r.createdAt || "", r.updatedAt || ""]);
    });
    downloadCsv("风险登记-" + (res.today || "") + ".csv", rows);
    toast("已导出风险登记", "fs");
  }).catch(function(ex){
    toast(ex.message || "导出失败", "bad");
  });
}
function onClick(e){
  if(e.target.closest("[data-rk-ai-dismiss]")){
    var dismissedScope = aiRiskScopeKey();
    aiRiskDismissed[dismissedScope] = true;
    paintRiskAiCard();
    toastAction("已收起本次风险建议", "撤销", function(){
      delete aiRiskDismissed[dismissedScope];
      paintRiskAiCard();
    }, "fs", 10000);
    return;
  }
  var rkAiRegister = e.target.closest("[data-rk-ai-register]");
  if(rkAiRegister){ aiRiskPrefillForm(rkAiRegister.dataset.rkAiRegister); return; }
  var rkAiIgnore = e.target.closest("[data-rk-ai-ignore]");
  if(rkAiIgnore){ ignoreAiRisk(rkAiIgnore.dataset.rkAiIgnore); return; }
  var rkAiDraft = e.target.closest("[data-rk-ai-draft]");
  if(rkAiDraft){
    if(!readAiPref()){ toast("AI 助手尚未开启：在「个人设置 → AI 设置」配置后可用", "warn"); return; }
    var rkPrompt = aiRiskDraftPrompt();
    if(!rkPrompt) return;
    openAssistantLazy(rkPrompt, { send:true }).catch(function(ex){ toast(ex && ex.message || "打开 AI 助手失败", "bad"); });
    return;
  }
  if(e.target.closest("[data-rk-scope-proj]") || e.target.closest("[data-rk-scope-reset]")){
    filter.reqId = "";
    syncRiskHash();
    loadRiskRegister();
    return;
  }
  var statusBtn = e.target.closest("[data-rk-status]");
  if(statusBtn){
    if(filter.status === statusBtn.dataset.rkStatus) return;
    filter.status = statusBtn.dataset.rkStatus;
    syncRiskHash();
    loadRiskRegister();
    return;
  }
  var newBtn = e.target.closest("[data-rk-new]");
  if(newBtn){ openRiskForm(null); return; }
  var moreBtn = e.target.closest("[data-rk-more]");
  if(moreBtn){ loadRiskRegister({ append: true, silent: true }); return; }
  var exportBtn = e.target.closest("[data-rk-export]");
  if(exportBtn){ exportRisks(); return; }
  var copyBtn = e.target.closest("[data-rk-copy]");
  if(copyBtn){
    var copyId = copyBtn.dataset.rkCopy;
    var copyHit = ((cache && cache.items) || []).filter(function(r){ return r.id === copyId; })[0];
    if(copyHit) copyDeepLink(deepLink("riskregister", { project: copyHit.reqId, risk: copyHit.id }), "已复制风险链接");
    return;
  }
  var closeBtn = e.target.closest("[data-rk-close]");
  if(closeBtn){
    var closeHit = ((cache && cache.items) || []).filter(function(r){ return r.id === closeBtn.dataset.rkClose; })[0];
    if(closeHit) openCloseForm(closeHit);
    return;
  }
  var openBtn = e.target.closest("[data-rk-open]");
  if(openBtn){
    var hit = ((cache && cache.items) || []).filter(function(r){ return r.id === openBtn.dataset.rkOpen; })[0];
    if(hit){
      activeRiskId = hit.id;
      syncRiskHash();
      openRiskForm(hit);
    }
  }
}
function onChange(e){
  var proj = e.target.closest("[data-rk-project]");
  if(proj){
    filter.reqId = proj.value;
    syncRiskHash();
    loadRiskRegister();
    return;
  }
  var q = e.target.closest("[data-rk-q]");
  if(q){
    filter.q = q.value;
    syncRiskHash();
    renderRiskRegister();
    /* 整页重绘后把焦点和光标还给搜索框，否则每敲一个字都会失焦 */
    var again = $("riskRegisterBody") && $("riskRegisterBody").querySelector("[data-rk-q]");
    if(again){
      again.focus();
      if(again.setSelectionRange) again.setSelectionRange(again.value.length, again.value.length);
    }
  }
}
var body = $("riskRegisterBody");
if(body){
  body.addEventListener("click", onClick);
  body.addEventListener("change", onChange);
  body.addEventListener("input", onChange);
}

/* 助手上下文：项目筛选收窄时把范围带给助手，登记风险才能落到「这个项目」 */
function aiContext(){
  return filter.reqId ? { projectId: filter.reqId } : {};
}
export { enterRiskRegisterView, loadRiskRegister, openRiskRegister, openRiskForm, refreshFromHash, aiContext };