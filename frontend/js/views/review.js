/* views/review · 周回顾与 AI 周报 */

import { API } from "../core/api.js";
import { $, doneCountEl, pendingCount, pendingList, progCountEl, reviewHoursEl, reviewPendingBox } from "../core/dom.js";
import { icon } from "../core/icons.js";
import { catNameById, catTag, currentRole, progressOf, projectGroups, projectOptionsHTML, reqNameById, rt, state, setNameById, tagChip } from "../core/state.js";
import { mountSingleScope } from "../core/project-scope-selector.js";
import { activeView, showView } from "../core/router.js";
import { openTaskById } from "../core/task-actions.js";
import { UI, copyToClipboard, esc, toast } from "../core/ui.js";
import { setPageError } from "../core/utils.js";
import { avatarHTML, COLUMNS, PRIORITIES, colName, dayDiff, dayKey, fmtMD, fmtMinute, fmtMinutesShort, fmtShortMD, mdLite, parseDate, priName, priTagHTML, taskPublicationHTML, weekdayCN } from "../lib/format.js";
import { caliberMarkHTML, initCaliberHelp, registerHelp } from "../lib/caliber-help.js";
import { loadReqs, pending } from "./board.js";
import { openLogTable, openTaskTable } from "./manager-shared.js";
import { aiRunTeamDraft, closeDetailDrawer, currentTeamReportText, renderTeamError, renderTeamLoading, renderTeamReview, teamHasEvents } from "./review-team.js";
import { aiBtnBusy, aiErrMsg, aiUsageText } from "./requirements.js";

registerHelp({
  "review.onTime": {
    title:"按期率",
    rows:[
      ["怎么算", "本周期完成的工作项里，完成日期不晚于计划截止日的占比。", "ok"],
      ["分母", "只算设置了截止日期的完成项；没设截止日期的完成项不计入分母，也不记为延期。", "info"],
      ["全部没截止日", "分母为 0 时卡片显示 0%，摘要会注明「完成项均未设置截止日期」，不代表全部延期。", "warn"]
    ]
  }
});
initCaliberHelp();

/* 周期粒度：周 / 月 / 区间。默认周，与历史行为一致；区间为空时由服务端取上一周 */
var REVIEW_PERIOD_KEY = "ds.reviewPeriod";
var REVIEW_RANGE_KEY = "ds.reviewRange";
var reviewPeriod = (function(){
  try{
    var v = localStorage.getItem(REVIEW_PERIOD_KEY);
    return ["week","month","range"].indexOf(v) >= 0 ? v : "week";
  }catch(e){ return "week"; }
})();
var reviewRange = (function(){
  try{
    var p = JSON.parse(localStorage.getItem(REVIEW_RANGE_KEY) || "null");
    return p && p.from && p.to ? {from:p.from, to:p.to} : {from:"", to:""};
  }catch(e){ return {from:"", to:""}; }
})();
function periodMinOffset(){ return reviewPeriod === "month" ? -24 : -52; }
function reviewRangeText(d){
  return d.rangeLabel || (fmtMD(parseDate(d.weekStart)) + " — " + fmtMD(parseDate(d.weekEnd)));
}
/* 周期参数：周用 weekOffset，月用 offset，区间用起止日期；与服务端 ReviewPeriod 同口径 */
function periodQuery(d){
  var period = (d && d.period) || reviewPeriod;
  if(period === "month") return {period:"month", offset:(d && d.offset) || 0};
  if(period === "range") return {period:"range", from:d && d.weekStart, to:d && d.weekEnd};
  return {period:"week", weekOffset:d ? d.offset : null};
}
/* 项目维度回顾：选择单个项目时，统计、列表、工时与 AI 周报都只取该项目 */
var REVIEW_REQ_KEY = "ds.reviewReq";
var reviewReqId = (function(){
  try{ return localStorage.getItem(REVIEW_REQ_KEY) || ""; }catch(e){ return ""; }
})();
var reviewReqSetIds = [];
function reviewSetId(){ return reviewReqId.indexOf("set:") === 0 ? reviewReqId.slice(4) : ""; }
function reviewProjects(){
  return (rt.reqList || []).filter(function(r){ return (!r.workspaceId || !rt.currentWs || r.workspaceId === rt.currentWs.id) && (!r.archivedAt || r.id === reviewReqId); });
}
function reviewSetProjects(){
  return reviewSetId() ? reviewProjects().filter(function(r){ return r.setId === reviewSetId() && !r.archivedAt; }) : [];
}
function syncReviewSetIds(){ reviewReqSetIds = reviewSetProjects().map(function(r){ return r.id; }); }
function mountReviewScope(){
  var sel = $("reviewReq");
  if(!sel) return;
  if(sel.__scopeSelector){ sel.__scopeSelector.sync(); return; }
  sel.__scopeSelector = mountSingleScope(sel, { mode:"single", allValue:"", setPrefix:"set:", projects:reviewProjects, title:"选择项目范围" });
}
/* 回顾范围：团队看全空间，我只看自己负责的工作项；团队口径仅空间负责人/管理员可用 */
var REVIEW_SCOPE_KEY = "ds.reviewScope";
var REVIEW_ROLE_KEY = "ds.reviewRole";
var reviewRole = (function(){
  try{
    var v = localStorage.getItem(REVIEW_ROLE_KEY) || "all";
    return ["all","dev","test","pm","design","lead"].indexOf(v) >= 0 ? v : "all";
  }catch(e){ return "all"; }
})();
var reviewScope = (function(){
  try{ return localStorage.getItem(REVIEW_SCOPE_KEY) === "me" ? "me" : "team"; }catch(e){ return "team"; }
})();
var lastTeamData = null;
var reviewCopyBlocked = "";
function setReviewCopyable(ok, reason){
  reviewCopyBlocked = ok ? "" : (reason || "当前没有可复制的回顾");
  var b = $("btnCopy");
  if(!b) return;
  b.disabled = !ok;
  if(ok) b.removeAttribute("title");
  else b.title = reviewCopyBlocked;
}
function canReviewTeam(){
  var role = currentRole();
  return role === "owner" || role === "admin";
}
function reviewParams(off){
  var p = {};
  if(reviewScope === "team" && canReviewTeam()){
    p.scope = "team";
    if(reviewRole && reviewRole !== "all") p.role = reviewRole;
  }else{
    /* 个人口径：周回顾只算「我负责的工作项」，由服务端按负责人收敛 */
    p.mine = 1;
  }
  p.period = reviewPeriod;
  if(reviewPeriod === "week"){
    if(off !== undefined && off !== null) p.weekOffset = off;
  }else if(reviewPeriod === "month"){
    if(off !== undefined && off !== null) p.offset = off;
  }else{
    if(reviewRange.from) p.from = reviewRange.from;
    if(reviewRange.to) p.to = reviewRange.to;
  }
  if(reviewReqId) p.reqId = reviewReqId;
  return p;
}
function applyWeekHeader(d){
  $("reviewTitle").textContent = (d.label || "该周期") + (d.reqName ? " · " + d.reqName : "");
  $("weekLabel").textContent = reviewRangeText(d);
  $("weekPrev").disabled = reviewPeriod === "range" || (Number(d.offset) || 0) <= periodMinOffset();
  $("weekNext").disabled = reviewPeriod === "range" || (Number(d.offset) || 0) >= 0;
  var prev = $("weekPrev"), next = $("weekNext");
  var prevLabel = reviewPeriod === "month" ? "上个月" : (reviewPeriod === "range" ? "区间不支持向前翻" : "上一周");
  var nextLabel = reviewPeriod === "month" ? "下个月" : (reviewPeriod === "range" ? "区间不支持向后翻" : "下一周");
  if(prev) prev.setAttribute("aria-label", prevLabel);
  if(next) next.setAttribute("aria-label", nextLabel);
}
function applyReviewPeriodUI(){
  var seg = $("reviewPeriodSeg");
  if(seg){
    seg.querySelectorAll("[data-review-period]").forEach(function(b){
      b.setAttribute("aria-pressed", String(b.dataset.reviewPeriod === reviewPeriod));
    });
  }
  var box = $("reviewRangeBox");
  if(box) box.hidden = reviewPeriod !== "range";
  if($("reviewRangeFrom") && reviewRange.from) $("reviewRangeFrom").value = reviewRange.from;
  if($("reviewRangeTo") && reviewRange.to) $("reviewRangeTo").value = reviewRange.to;
}
function localISODate(offsetDays){
  var d = new Date();
  d.setDate(d.getDate() + (offsetDays || 0));
  function p(n){ return n < 10 ? "0" + n : "" + n; }
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}
function setReviewPeriod(period){
  if(["week","month","range"].indexOf(period) < 0 || period === reviewPeriod){ applyReviewPeriodUI(); return; }
  reviewPeriod = period;
  try{ localStorage.setItem(REVIEW_PERIOD_KEY, period); }catch(e){ /* 受限环境忽略 */ }
  if(period === "range" && (!reviewRange.from || !reviewRange.to)){
    reviewRange = {from:localISODate(-7), to:localISODate(-1)};
    try{ localStorage.setItem(REVIEW_RANGE_KEY, JSON.stringify(reviewRange)); }catch(e){ /* 忽略 */ }
  }
  rt.reviewTarget = null;
  applyReviewPeriodUI();
  fetchReview(null);
}
function setReviewRange(from, to){
  if(!from || !to) return;
  if(from > to){ toast("开始日期不能晚于结束日期", "warn"); return; }
  reviewRange = {from:from, to:to};
  try{ localStorage.setItem(REVIEW_RANGE_KEY, JSON.stringify(reviewRange)); }catch(e){ /* 忽略 */ }
  rt.reviewTarget = null;
  fetchReview(null);
}
function applyReviewScopeUI(){
  var team = reviewScope === "team" && canReviewTeam();
  if(reviewScope === "team" && !team) reviewScope = "me";
  var seg = $("reviewScopeSeg");
  if(seg){
    seg.hidden = !canReviewTeam();
    seg.querySelectorAll("[data-review-scope]").forEach(function(b){
      b.setAttribute("aria-pressed", String(b.dataset.reviewScope === reviewScope));
    });
  }
  var roleWrap = $("reviewRoleWrap");
  if(roleWrap) roleWrap.hidden = !team;
  var note = $("reviewScopeNote");
  if(note){
    note.hidden = false;
    note.textContent = team ? "事件与快照分开统计 · 周界按空间时区" : "只看我负责的工作项";
  }
  var tv = $("reviewTeamView"), pv = $("reviewPersonalView");
  if(tv) tv.hidden = !team;
  if(pv) pv.hidden = team;
  /* 团队视图收起时，统计明细抽屉不能留在个人视图上 */
  if(!team) closeDetailDrawer(false);
  var copyBtn = $("btnCopy");
  if(copyBtn && copyBtn.parentNode) copyBtn.parentNode.hidden = false;
  var plain = document.querySelector('#copyMenu [data-copy="plain"]');
  if(plain) plain.textContent = team ? "复制团队周报（纯文本）" : "复制总结（纯文本）";
  var aiItem = $("copyAiItem");
  if(aiItem) aiItem.hidden = team;
}
function setReviewScope(scope){
  scope = scope === "team" ? "team" : "me";
  if(scope === "team" && !canReviewTeam()) return;
  if(scope === reviewScope){ applyReviewScopeUI(); return; }
  /* 切换范围保留当前周期：先按旧范围取正在看的那个周期 */
  var keepWeek = rt.reviewTarget;
  if(keepWeek === null){
    keepWeek = isTeamScope()
      ? (lastTeamData ? lastTeamData.offset : null)
      : (state.reviewData ? state.reviewData.offset : null);
  }
  reviewScope = scope;
  try{ localStorage.setItem(REVIEW_SCOPE_KEY, scope); }catch(e){ /* 受限环境忽略 */ }
  rt.reviewTarget = null;
  applyReviewScopeUI();
  fetchReview(keepWeek);
}
function renderReviewReqOptions(){
  var sel = $("reviewReq");
  if(!sel) return;
  /* 项目列表还没加载完时不能把已保存的项目清掉，否则刷新后会退回「全部项目」 */
  syncReviewSetIds();
  var exists = reviewProjects().some(function(r){ return String(r.id) === reviewReqId; });
  if(reviewReqId && rt.reqsLoaded && (reviewSetId() ? !reviewReqSetIds.length : !exists)) reviewReqId = "";
  var setHTML = projectGroups(reviewProjects()).filter(function(g){ return !!g.set; }).map(function(g){
    return '<option value="' + esc("set:" + g.set.id) + '"' + (reviewReqId === "set:" + g.set.id ? " selected" : "") + '>项目集 · ' + esc(g.set.name) + '</option>';
  }).join("");
  sel.innerHTML = '<option value="">全部项目</option>' + setHTML + projectOptionsHTML(reviewProjects(), reviewReqId);
  if(reviewReqId && !exists && !reviewSetId()){
    /* 列表里暂时没有（尚未加载完）：补一个占位项，保持选中态与请求范围一致 */
    var opt = document.createElement("option");
    opt.value = reviewReqId;
    opt.textContent = "已选项目";
    sel.appendChild(opt);
  }
  sel.value = reviewReqId;
  mountReviewScope();
}
function isTeamScope(){
  return reviewScope === "team" && canReviewTeam();
}
function setReviewLoading(){
  setReviewCopyable(false, "正在加载周回顾");
  if(isTeamScope()){ renderTeamLoading(); return; }
  $("summaryText").innerHTML = "加载中…";
  $("statGrid").innerHTML = '<div class="skel skel-stat"></div><div class="skel skel-stat"></div>' +
    '<div class="skel skel-stat"></div><div class="skel skel-stat"></div>';
  if(reviewHoursEl) reviewHoursEl.innerHTML = '<div class="skel skel-stat"></div><div class="skel skel-stat"></div><div class="skel skel-stat"></div>';
  if(reviewPendingBox) reviewPendingBox.hidden = true;
  $("progList").innerHTML = UI.skeletonRows(3);
  $("reqDist").innerHTML = UI.skeletonRows(3);
  $("doneList").innerHTML = UI.skeletonRows(4);
}
function mergeReviewValues(values){
  var present = values.filter(function(v){ return v !== undefined && v !== null; });
  if(!present.length) return values[values.length - 1];
  values = present;
  if(values.every(function(v){ return Array.isArray(v) && v.every(function(x){ return typeof x === "number"; }); })){
    var length = values.reduce(function(max,a){ return Math.max(max,a.length); },0), sums = [];
    for(var i = 0; i < length; i++) sums.push(values.reduce(function(sum,a){ return sum + (Number(a[i]) || 0); },0));
    return sums;
  }
  if(values.some(function(v){ return Array.isArray(v); })){
    var keyed = [], plain = [], byKey = {};
    values.forEach(function(list){ (list || []).forEach(function(row){
      if(!row || typeof row !== "object"){ if(plain.indexOf(row) === -1) plain.push(row); return; }
      var key = row.id || row.key || row.userId || row.reqId || row.taskId || row.name || row.date || "";
      if(!key){ if(plain.indexOf(row) === -1) plain.push(row); return; }
      if(!byKey[key]){ byKey[key] = Object.assign({}, row); keyed.push(byKey[key]); }
      else byKey[key] = mergeReviewValues([byKey[key], row]);
    }); });
    return keyed.concat(plain);
  }
  if(values.every(function(v){ return v && typeof v === "object"; })){
    var out = {}, keys = [];
    values.forEach(function(v){ Object.keys(v).forEach(function(k){ if(keys.indexOf(k) === -1) keys.push(k); }); });
    keys.forEach(function(k){ out[k] = mergeReviewValues(values.map(function(v){ return v[k]; })); });
    return out;
  }
  if(values.every(function(v){ return typeof v === "number"; })) return values.reduce(function(a, b){ return a + b; }, 0);
  return values[values.length - 1];
}
function recalcReviewRates(d){
  var s = d.stats || {};
  s.late = Math.max(0, (Number(s.withDue) || 0) - (Number(s.onTime) || 0));
  s.onTimeRate = s.withDue ? Math.round((Number(s.onTime) || 0) * 100 / s.withDue) : 0;
  var p = d.pace || {};
  p.utilization = p.capacityMinutes ? Math.min(999, Math.round((Number(p.minutes) || 0) * 100 / p.capacityMinutes)) : 0;
  p.onTimeRate = p.withDue ? Math.round((Number(p.onTime) || 0) * 100 / p.withDue) : 0;
  p.dueRate = p.dueTotal ? Math.round((Number(p.dueOnTime) || 0) * 100 / p.dueTotal) : 0;
  if(d.tests) d.tests.passRate = d.tests.runs ? Math.round((Number(d.tests.passed) || 0) * 100 / d.tests.runs) : 0;
  if(d.quality){
    d.quality.passRate = d.quality.runs ? Math.round((Number((d.quality.results || {}).passed) || 0) * 100 / d.quality.runs) : 0;
  }
  (d.reqDist || []).forEach(function(r){ r.progressPct = r.taskCount ? Math.round((Number(r.doneCount) || 0) * 100 / r.taskCount) : 0; });
}
function mergeReviewTeamMembers(parts){
  var map = Object.create(null), out = [];
  parts.forEach(function(p){
    (p.members || []).forEach(function(row){
      if(!row || !row.userId) return;
      if(!map[row.userId]){ map[row.userId] = Object.assign({}, row); out.push(map[row.userId]); return; }
      var target = map[row.userId];
      ["created","started","done","open","minutes","overdue","blocked","docs","testDefects"].forEach(function(k){
        if(row[k] != null) target[k] = (Number(target[k]) || 0) + (Number(row[k]) || 0);
      });
      target.load = Math.max(Number(target.load) || 0, Number(row.load) || 0);
    });
  });
  out.forEach(function(row){
    var runs = 0, passed = 0;
    parts.forEach(function(p){
      var hit = (p.members || []).filter(function(x){ return x.userId === row.userId; })[0];
      if(!hit || !(Number(hit.testRuns) >= 0)) return;
      var n = Number(hit.testRuns) || 0;
      runs += n;
      passed += n * (Number(hit.testPassRate) || 0) / 100;
    });
    row.testRuns = runs || -1;
    row.testPassRate = runs ? Math.round(passed * 100 / runs) : 0;
    row.unlogged = !row.minutes && (row.done > 0 || row.started > 0);
  });
  return out;
}
function mergeReviewQuality(parts){
  var map = Object.create(null), out = [];
  parts.forEach(function(p){
    (((p.quality || {}).members) || []).forEach(function(row){
      if(!row || !row.userId) return;
      if(!map[row.userId]){ map[row.userId] = Object.assign({}, row); out.push(map[row.userId]); return; }
      var target = map[row.userId];
      ["runs","newCases","defects"].forEach(function(k){
        if(row[k] != null) target[k] = (Number(target[k]) || 0) + (Number(row[k]) || 0);
      });
    });
  });
  out.forEach(function(row){
    var runs = 0, passed = 0;
    parts.forEach(function(p){
      var hit = (((p.quality || {}).members) || []).filter(function(x){ return x.userId === row.userId; })[0];
      if(!hit) return;
      var n = Number(hit.runs) || 0;
      runs += n;
      passed += n * (Number(hit.passRate) || 0) / 100;
    });
    row.passRate = runs ? Math.round(passed * 100 / runs) : 0;
  });
  return out;
}
function mergeReviewData(parts){
  var out = mergeReviewValues(parts);
  ["weekOffset","offset","period","weekStart","weekEnd","label","prevLabel","prevStart","prevEnd","rangeLabel","scope","role"].forEach(function(k){ if(parts[0] && parts[0][k] !== undefined) out[k] = parts[0][k]; });
  if(out.pace && parts[0] && parts[0].pace) out.pace.capacityMinutes = parts[0].pace.capacityMinutes;
  if(parts.some(function(p){ return p.members && p.members.some(function(m){ return m && m.userId; }); })) out.members = mergeReviewTeamMembers(parts);
  if(out.quality){
    out.quality.members = mergeReviewQuality(parts);
    out.quality.participants = out.quality.members.length;
    (out.quality.plans || []).forEach(function(plan){
      plan.progress = plan.total ? Math.round((Number(plan.passed) || 0) * 100 / plan.total) : 0;
    });
  }
  if(!parts[0].scope && out.stats) out.stats.members = 1;
  recalcReviewRates(out);
  return out;
}
function fetchReviewData(off, team){
  var params = reviewParams(off);
  if(team) params.scope = "team";
  var ids = reviewSetProjects().map(function(r){ return r.id; });
  if(!ids.length){
    /* 项目集成员尚未加载时先取全量，列表到位后 enterReviewView 会按成员重取 */
    if(reviewSetId()) delete params.reqId;
    return API.get("/api/review", params);
  }
  return Promise.all(ids.map(function(id){ return API.get("/api/review", Object.assign({}, params, { reqId:id })); }))
    .then(function(parts){
      var out = mergeReviewData(parts);
      out.reqId = reviewReqId;
      out.reqName = "项目集 · " + (setNameById(reviewSetId()) || reviewSetId());
      return out;
    });
}
function teamResultData(d){
  /* 团队详情接口只认单项目；项目集下不把 set: 下传，明细入口另行拦截 */
  if(reviewSetId()) d.reqId = "";
  return d;
}
var reviewTeamEl = $("reviewTeamView");
if(reviewTeamEl) reviewTeamEl.addEventListener("click",function(e){
  if(reviewSetId() && e.target.closest("[data-rvd]")){
    e.preventDefault(); e.stopPropagation();
    toast("项目集范围暂不支持团队明细抽屉，请选择单个项目查看", "warn");
  }
},true);
function fetchReview(weekOffset){
  var team = isTeamScope();
  setReviewLoading();
  var seq = ++rt.reviewSeq;
  rt.reviewTarget = weekOffset === undefined ? null : weekOffset;
  fetchReviewData(weekOffset, team).then(function(d){
    if(seq !== rt.reviewSeq) return;
    rt.reviewTarget = d.offset;
    if(team){
      lastTeamData = teamResultData(d);
      applyWeekHeader(d);
      renderTeamReview(d);
      setReviewCopyable(teamHasEvents(d), "该周没有可复制的团队事件");
    }else{
      state.reviewData = d;
      renderReview(d);
      setReviewCopyable(true);
    }
  }).catch(function(ex){
    if(seq !== rt.reviewSeq) return;
    if(team){
      renderTeamError((ex && ex.message) || "网络异常");
      setReviewCopyable(false, "团队回顾加载失败，恢复后可复制");
      return;
    }
    rt.reviewTarget = null;
    setPageError(ex, ["summaryText","progList","reqDist","doneList"], function(){ enterReviewView(); });
    setReviewCopyable(false, "周回顾加载失败，恢复后可复制");
  });
}
function enterReviewView(){
  applyReviewScopeUI();
  applyReviewPeriodUI();
  renderReviewReqOptions();
  loadReqs().then(function(){
    if(activeView !== "review") return;
    var before = reviewReqId;
    renderReviewReqOptions();
    /* 本地记住的项目已被删除/不可见：第一次请求可能 404，列表到位后回到全部项目 */
    if(before !== reviewReqId || (before && reviewSetId())) fetchReview(null);
  });
  fetchReview(null);
}
function navPeriod(delta){
  if(reviewPeriod === "range") return;
  var team = isTeamScope();
  var base = rt.reviewTarget !== null ? rt.reviewTarget
    : (team ? (lastTeamData ? lastTeamData.offset : -1)
            : (state.reviewData ? state.reviewData.offset : -1));
  var off = Math.max(periodMinOffset(), Math.min(0, (Number(base) || 0) + delta));
  if(off === base) return;
  /* 先记下目标周期：响应回来前连点，以目标周期为基准继续翻，不会两次都落在同一周期 */
  rt.reviewTarget = off;
  setReviewLoading();
  var seq = ++rt.reviewSeq;
  fetchReviewData(off, team).then(function(d){
    if(seq !== rt.reviewSeq) return;
    rt.reviewTarget = d.offset;
    if(team){
      lastTeamData = teamResultData(d);
      applyWeekHeader(d);
      renderTeamReview(d);
      setReviewCopyable(teamHasEvents(d), "该周期没有可复制的团队事件");
    }else{
      state.reviewData = d;
      renderReview(d);
      setReviewCopyable(true);
    }
  }).catch(function(ex){
    if(seq !== rt.reviewSeq) return;
    if(team){
      rt.reviewTarget = lastTeamData ? lastTeamData.offset : null;
      if(lastTeamData){
        applyWeekHeader(lastTeamData);
        renderTeamReview(lastTeamData);
        setReviewCopyable(teamHasEvents(lastTeamData), "该周期没有可复制的团队事件");
      }else{
        renderTeamError((ex && ex.message) || "网络异常");
        setReviewCopyable(false, "团队回顾加载失败，恢复后可复制");
      }
    }else{
      rt.reviewTarget = state.reviewData ? state.reviewData.offset : null;
      /* 骨架屏已覆盖内容：有上一周期数据就恢复，否则给可重试的错误态 */
      if(state.reviewData){
        renderReview(state.reviewData);
        setReviewCopyable(true);
      }else{
        setPageError(ex, ["summaryText","progList","reqDist","doneList"], function(){ enterReviewView(); });
        setReviewCopyable(false, "周回顾加载失败，恢复后可复制");
      }
    }
    toast("加载失败：" + (ex.message || "网络异常"), "bad");
  });
}
function changeReviewReq(){
  var sel = $("reviewReq");
  reviewReqId = sel ? (sel.value || "") : "";
  syncReviewSetIds();
  try{ localStorage.setItem(REVIEW_REQ_KEY, reviewReqId); }catch(e){ /* 受限环境忽略 */ }
  /* 切项目后重新自动定位该项目最近有记录的周，避免停在一个空周 */
  fetchReview(null);
}
function buildSummary(d){
  var list = d.completed || [];
  var n = list.length;
  var label = esc(d.label || "该周期");
  var scope = d.reqName ? ("项目「<b>" + esc(d.reqName) + "</b>」 · ") : "";
  var rangeTxt = fmtMD(parseDate(d.weekStart)) + " — " + fmtMD(parseDate(d.weekEnd));
  var progTasks = d.progressTasks || [];
  if(!n && !progTasks.length && !d.doing && !d.backlog && !d.ended){
    return scope + label + "（" + rangeTxt + "）你暂无工作记录。把卡片拖入「已完成」列会自动记录完成时间；在工作项里填上进度，回顾里就能看到这一周你做了什么。";
  }
  var parts = [];
  if(n){
    var rate = d.stats.onTimeRate;
    var withDue = d.stats.withDue || 0;
    var p0 = list.filter(function(t){ return t.priority === "P0"; }).length;
    var rateTxt = (withDue === 0)
      ? "，完成项均未设置截止日期"
      : "，按期完成率 <b>" + rate + "%</b>" + (rate < 100 ? "（延期 " + d.stats.late + " 项）" : "，全部按期完成");
    parts.push(scope + "<b>" + label + "（" + rangeTxt + "）</b>你完成 <b>" + n + "</b> 项工作项" + rateTxt +
      (p0 ? "，其中" + esc(priName("P0")) + " <b>" + p0 + "</b> 项。" : "。"));
  }else{
    parts.push(scope + "<b>" + label + "（" + rangeTxt + "）</b>你没有已完成的工作项记录。");
  }
  if(n){
    var items = list.slice(0, 12).map(function(t){
      var late = t.completedAt && t.dueDate && dayKey(t.completedAt) > dayKey(t.dueDate);
      var dt = t.completedAt ? (fmtMD(parseDate(t.completedAt)) + " " + weekdayCN(parseDate(t.completedAt))) : "";
      return "· " + esc(t.title) + "（" + esc(catNameById(t.categoryId)) + " · " + esc(t.owner) +
        (dt ? " · " + dt : "") + (late ? " · <span class='up'>延期</span>" : "") + "）";
    });
    parts.push("完成的工作：" + (list.length > 1 ? "<br>" : "") + items.join("<br>") +
      (list.length > 12 ? "<br>…等共 " + n + " 项" : ""));
  }
  if(progTasks.length){
    var pl = progTasks.slice(0, 8).map(function(t){
      return "· " + esc(t.title) + "（" + progressOf(t) + "%" +
        (t.boardColumn === "done" ? " · 已完成" : " · " + esc(colName(t.boardColumn))) +
        (t.note ? " · " + esc(t.note) : "") + "）";
    });
    parts.push("进行中的工作（" + progTasks.length + " 项）：" + (progTasks.length > 1 ? "<br>" : "") +
      pl.join("<br>") + (progTasks.length > 8 ? "<br>…等" : ""));
  }
  if(d.doing || d.backlog || d.ended){
    parts.push("当前看板：进行中 <b>" + d.doing + "</b> 项、待处理 <b>" + d.backlog + "</b> 项" +
      (d.ended ? "、执行结束 <b>" + d.ended + "</b> 项" : "") +
      (progTasks.length ? "，详细进度见下方「进行中」。" : "。"));
  }
  var c = d.counts || {over:0, today:0};
  if(d.openP0 || c.over){
    parts.push("需关注：" + (d.openP0 ? "<b>" + d.openP0 + "</b> 项 " + esc(priName("P0")) + " 未关闭" : "") +
      (c.over ? (d.openP0 ? "，" : "") + "<b>" + c.over + "</b> 项已逾期" : "") +
      (c.today ? "、<b>" + c.today + "</b> 项今日到期" : "") + "，建议优先处理。");
  }
  return parts.join("<br><br>");
}
function summaryPlain(d){
  var el = document.createElement("div");
  el.innerHTML = buildSummary(d).replace(/<br\s*\/?>/gi, "\n");
  return el.textContent || "";
}
/* ==================== 完成透视 ==================== */
var REVIEW_PIVOT_KEY = "ds.reviewPivot";
/* 个人回顾只统计我负责的工作项，「成员」维度恒为一行，不再提供 */
var PIVOT_DIMS = [["reqId", "项目"], ["priority", "优先级"], ["column", "状态"]];
var reviewPivot = (function(){
  try{
    var p = JSON.parse(localStorage.getItem(REVIEW_PIVOT_KEY) || "null");
    var ok = {};
    PIVOT_DIMS.forEach(function(d){ ok[d[0]] = 1; });
    if(p && ok[p.row] && ok[p.col] && p.row !== p.col) return {row:p.row, col:p.col};
  }catch(e){ /* 受限环境忽略 */ }
  return {row:"reqId", col:"priority"};
})();
var reviewPivotState = null;
function pivotDimLabel(dim){
  for(var i = 0; i < PIVOT_DIMS.length; i++) if(PIVOT_DIMS[i][0] === dim) return PIVOT_DIMS[i][1];
  return dim;
}
function pivotValue(t, dim){
  if(dim === "reqId") return t.reqId ? (reqNameById(t.reqId) || "未归类") : "未归类";
  if(dim === "priority") return t.priority ? priName(t.priority) : "未设置";
  if(dim === "column") return colName(t.boardColumn) || "未设置";
  return "—";
}
function pivotOrder(dim){
  if(dim === "priority"){
    /* 透视轴存的是显示名，排序要先映射回 P0–P3，否则「高」会排到「中」后面 */
    var names = PRIORITIES.map(function(code){ return priName(code); });
    return function(a, b){
      var ai = names.indexOf(a), bi = names.indexOf(b);
      return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    };
  }
  if(dim === "column"){
    return function(a, b){
      var ai = -1, bi = -1;
      COLUMNS.forEach(function(c, i){ if(c.name === a) ai = i; if(c.name === b) bi = i; });
      return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    };
  }
  return function(a, b){ return String(a).localeCompare(String(b), "zh-CN"); };
}
function fillPivotOptions(sel, value){
  if(!sel) return;
  if(!sel.options.length){
    sel.innerHTML = PIVOT_DIMS.map(function(d){ return '<option value="' + d[0] + '">' + esc(d[1]) + '</option>'; }).join("");
  }
  sel.value = value;
}
function renderReviewPivot(d){
  var box = $("reviewPivot"), rowSel = $("reviewPivotRow"), colSel = $("reviewPivotCol");
  if(!box || !rowSel || !colSel) return;
  fillPivotOptions(rowSel, reviewPivot.row);
  fillPivotOptions(colSel, reviewPivot.col);
  var list = (d && d.completed) || [];
  if(!list.length){
    box.innerHTML = UI.colEmpty("该周期没有已完成的工作项，暂无可透视数据");
    return;
  }
  var rows = [], cols = [], cells = {}, rowMap = {}, colMap = {};
  list.forEach(function(t){
    var r = pivotValue(t, reviewPivot.row), c = pivotValue(t, reviewPivot.col);
    if(rows.indexOf(r) < 0) rows.push(r);
    if(cols.indexOf(c) < 0) cols.push(c);
    var key = r + "\u0000" + c;
    (cells[key] = cells[key] || []).push(t);
    (rowMap[r] = rowMap[r] || []).push(t);
    (colMap[c] = colMap[c] || []).push(t);
  });
  rows.sort(pivotOrder(reviewPivot.row));
  cols.sort(pivotOrder(reviewPivot.col));
  reviewPivotState = { cells: cells, rows: rowMap, cols: colMap, all: list,
    rowDim: pivotDimLabel(reviewPivot.row), colDim: pivotDimLabel(reviewPivot.col) };
  function link(html, enabled, attrs){
    return enabled ? '<button class="manager-cell-link" type="button" ' + attrs + '>' + html + '</button>'
      : '<span title="该口径下暂无工作项">—</span>';
  }
  var head = '<tr><th>' + esc(pivotDimLabel(reviewPivot.row)) + ' \\ ' + esc(pivotDimLabel(reviewPivot.col)) + '</th>' +
    cols.map(function(c){
      var n = (colMap[c] || []).length;
      return '<th class="num">' + link(esc(c), n, 'data-rvp-col="' + esc(c) + '"') + '</th>';
    }).join("") +
    '<th class="num">合计</th></tr>';
  var body = rows.map(function(r){
    var rowList = rowMap[r] || [];
    var cellsHTML = cols.map(function(c){
      var n = (cells[r + "\u0000" + c] || []).length;
      return '<td class="num">' + link(String(n), n, 'data-rvp-row="' + esc(r) + '" data-rvp-col="' + esc(c) + '"') + '</td>';
    }).join("");
    return '<tr><td>' + link('<b>' + esc(r) + '</b>', rowList.length, 'data-rvp-row="' + esc(r) + '"') + '</td>' + cellsHTML +
      '<td class="num">' + link('<b>' + rowList.length + '</b>', rowList.length, 'data-rvp-row="' + esc(r) + '"') + '</td></tr>';
  }).join("");
  var foot = '<tr><td><b>合计</b></td>' +
    cols.map(function(c){
      var n = (colMap[c] || []).length;
      return '<td class="num">' + link('<b>' + n + '</b>', n, 'data-rvp-col="' + esc(c) + '"') + '</td>';
    }).join("") +
    '<td class="num">' + link('<b>' + list.length + '</b>', list.length, 'data-rvp-all="1"') + '</td></tr>';
  box.innerHTML = '<table class="manager-tbl pivot-tbl"><thead>' + head + '</thead><tbody>' + body + foot + '</tbody></table>';
}
function onReviewPivotChange(which){
  var rowSel = $("reviewPivotRow"), colSel = $("reviewPivotCol");
  if(!rowSel || !colSel) return;
  if(rowSel.value === colSel.value){
    var pick = null;
    for(var i = 0; i < PIVOT_DIMS.length; i++){
      if(PIVOT_DIMS[i][0] !== rowSel.value){ pick = PIVOT_DIMS[i][0]; break; }
    }
    if(pick){ if(which === "row") colSel.value = pick; else rowSel.value = pick; }
  }
  reviewPivot.row = rowSel.value;
  reviewPivot.col = colSel.value;
  try{ localStorage.setItem(REVIEW_PIVOT_KEY, JSON.stringify(reviewPivot)); }catch(e){ /* 忽略 */ }
  renderReviewPivot(state.reviewData);
}
if($("reviewPivotRow")) $("reviewPivotRow").addEventListener("change", function(){ onReviewPivotChange("row"); });
if($("reviewPivotCol")) $("reviewPivotCol").addEventListener("change", function(){ onReviewPivotChange("col"); });
if($("reviewPivot")) $("reviewPivot").addEventListener("click", function(e){
  var b = e.target.closest("[data-rvp-row],[data-rvp-col],[data-rvp-all]");
  if(!b || !reviewPivotState) return;
  var r = b.dataset.rvpRow || "", c = b.dataset.rvpCol || "", tasks, title;
  if(b.hasAttribute("data-rvp-all")){ tasks = reviewPivotState.all; title = "全部"; }
  else if(r && c){ tasks = reviewPivotState.cells[r + "\u0000" + c] || []; title = r + " × " + c; }
  else if(r){ tasks = reviewPivotState.rows[r] || []; title = r; }
  else { tasks = reviewPivotState.cols[c] || []; title = c; }
  if(!tasks.length){ toast("该口径下暂无工作项", "warn"); return; }
  openTaskTable("周回顾透视 · " + title, tasks,
    reviewPivotState.rowDim + " × " + reviewPivotState.colDim + " · 共 " + tasks.length + " 项 · 点击工作项行打开详情");
});

/* 下钻：统计卡 / 成员 / 分类 / 项目都打开同一份明细表，行再进详情 */
function reviewWeekText(d){
  return fmtMD(parseDate(d.weekStart)) + " — " + fmtMD(parseDate(d.weekEnd));
}
function reviewCompleted(d){
  return (d && d.completed) || [];
}
function reviewLate(t){
  return !!(t.completedAt && t.dueDate && dayKey(t.completedAt) > dayKey(t.dueDate));
}
function openReviewTasks(title, tasks, note){
  var d = state.reviewData || {};
  if(!tasks || !tasks.length){ toast("该口径下暂无工作项", "warn"); return; }
  openTaskTable(title, tasks,
    (d.label || "该周期") + "（" + reviewWeekText(d) + "）" + (note ? " · " + note : "") + " · 共 " + tasks.length + " 项");
}
function onReviewTaskRow(e){
  var row = e.target.closest("[data-review-task]");
  if(row) openTaskById(row.dataset.reviewTask);
}
/* 工时卡下钻：走 /api/review/hour-logs，与卡片同口径，支持任意历史周 */
function openReviewHours(kind){
  var d = state.reviewData;
  if(!d) return;
  var mine = kind === "mine";
  var params = Object.assign({ reqId:d.reqId || null, mine:mine ? 1 : null, limit:100 }, periodQuery(d));
  var ids = reviewSetId() ? reviewReqSetIds.slice() : [d.reqId || null];
  function logsPage(offset){
    var sources = ids.map(function(id){ return { id:id, rows:[], loaded:0, total:0, totalMinutes:0, done:false }; });
    async function fill(){
      while(sources.some(function(s){ return !s.done; }) && !sources.every(function(s){ return s.done || s.rows.length >= (offset || 0) + 100; })){
        await Promise.all(sources.filter(function(s){ return !s.done; }).map(function(s){
          return API.get("/api/review/hour-logs", Object.assign({}, params, { reqId:s.id, offset:s.loaded })).then(function(page){
            s.rows = s.rows.concat((page && page.items) || []);
            s.loaded += ((page && page.items) || []).length;
            s.total = Number(page && page.total) || 0;
            s.totalMinutes = Number(page && page.totalMinutes) || 0;
            s.done = !(page && page.hasMore);
          });
        }));
      }
    }
    return fill().then(function(){
      var seen = {}, items = [];
      sources.forEach(function(s){ s.rows.forEach(function(row){ if(!seen[row.id]){ seen[row.id] = 1; items.push(row); } }); });
      /* 与服务端 ORDER BY started_at DESC, id DESC 同口径：合并各项目前缀后再切页，排序键不一致会重行/漏行 */
      items.sort(function(a, b){ return String(b.startedAt || b.date || "").localeCompare(String(a.startedAt || a.date || "")) || (Number(b.id) - Number(a.id)); });
      return { items:items.slice(offset || 0, (offset || 0) + 100), total:sources.reduce(function(n, s){ return n + s.total; }, 0), totalMinutes:sources.reduce(function(n, s){ return n + s.totalMinutes; }, 0), hasMore:sources.some(function(s){ return !s.done; }) };
    });
  }
  logsPage(0).then(function(page){
    var rows = (page && page.items) || [];
    if(!rows.length){ toast(mine ? "该周期你没有任何计时记录" : "该周期暂无计时记录", "warn"); return; }
    var scopeText = (d.reqName ? "项目「" + d.reqName + "」" : (mine ? "全部项目" : "全空间")) + (mine ? " · 我的" : "");
    var pager = {
      total: page.total,
      hasMore: page.hasMore,
      fetch: function(offset){
        return logsPage(offset);
      }
    };
    openLogTable(mine ? "周回顾 · 计时明细 · 我的" : "周回顾 · 计时明细", rows,
      (d.label || "该周期") + "（" + reviewWeekText(d) + "）· " + scopeText
        + " · 共 " + page.total + " 条 · 合计 " + fmtMinutesShort(page.totalMinutes) + " · 点击记录行打开工作项",
      { showMember: !mine, pager: pager });
  }).catch(function(ex){ toast(ex.message || "计时明细加载失败", "bad"); });
}
if(reviewHoursEl) reviewHoursEl.addEventListener("click", function(e){
  var b = e.target.closest("[data-review-hours]");
  if(b) openReviewHours(b.dataset.reviewHours);
});
if($("doneList")) $("doneList").addEventListener("click", onReviewTaskRow);
if($("progList")) $("progList").addEventListener("click", onReviewTaskRow);
if($("pendingList")) $("pendingList").addEventListener("click", onReviewTaskRow);
if($("reqDist")) $("reqDist").addEventListener("click", function(e){
  var row = e.target.closest("[data-review-req]");
  if(!row) return;
  rt.managerProjectId = row.dataset.reviewReq;
  showView("project");
});
if($("statGrid")) $("statGrid").addEventListener("click", function(e){
  var b = e.target.closest("[data-review-stat]");
  if(!b) return;
  var d = state.reviewData;
  if(!d) return;
  var list = reviewCompleted(d);
  var kind = b.dataset.reviewStat;
  if(kind === "doing"){ openReviewTasks("周回顾 · 进行中", d.progressTasks || [], "本周期内已开工未完成"); return; }
  if(kind === "late"){ openReviewTasks("周回顾 · 延期完成", list.filter(reviewLate), "完成时间晚于截止日期"); return; }
  if(kind === "rate"){
    openReviewTasks("周回顾 · 按期率", list.filter(function(t){ return !!t.dueDate; }),
      "分母为设置截止日期的完成项");
    return;
  }
  openReviewTasks("周回顾 · 完成", list);
});
function distHTML(list, colorOf, valueOf, attrsOf){
  if(!list || !list.length) return UI.colEmpty("暂无数据");
  var max = 1;
  list.forEach(function(x){ if(x.count > max) max = x.count; });
  return list.map(function(x){
    var attrs = attrsOf ? attrsOf(x) : "";
    var tag = attrs ? "button" : "div";
    return "<" + tag + (tag === "button" ? ' type="button"' : "") + ' class="dist-row' + (attrs ? " clickable" : "") + '"' +
      (attrs ? " " + attrs : "") + ">" +
      '<span class="lb">' + esc(x.name) + '</span>' +
      '<span class="bar"><i style="width:' + Math.round(x.count/max*100) + '%;background:' + colorOf(x) + '"></i></span>' +
      '<span class="vl">' + valueOf(x) + '</span></' + tag + '>';
  }).join("");
}
function renderReview(d){
  $("reviewTitle").textContent = (d.label || "该周期") + (d.reqName ? " · " + d.reqName : "");
  $("weekLabel").textContent = reviewRangeText(d);
  $("weekPrev").disabled = reviewPeriod === "range" || (Number(d.offset) || 0) <= periodMinOffset();
  $("weekNext").disabled = reviewPeriod === "range" || (Number(d.offset) || 0) >= 0;
  var weekWord = d.label || "该周期";
  if($("donePanelTitle")) $("donePanelTitle").textContent = weekWord + "完成";
  /* 折叠态用两行截断；连续 <br> 折叠成单行、且结尾不留 <br>，否则 clamp 的省略号会单独占一行 */
  $("summaryText").innerHTML = buildSummary(d).replace(/(<br\s*\/?>)+$/, "").replace(/(?:<br\s*\/?>){2,}/g, "<br>");

  var s = d.stats;
  var overN = (d.counts && d.counts.over) || 0;
  /* 个人回顾：所有卡片都只算我负责的工作项；「逾期」明细在「逾期与阻塞」，这里只报数不跳转 */
  /* 0 值不带状态色：没有完成项时按期率的分母为 0，0% 不是「预警」而是「还没数据」 */
  var doingN = (d.progressTasks || []).length;
  var stats = [
    {k:"完成", v:s.done, u:"项", cls:"", drill:"done"},
    {k:"按期率", v:s.onTimeRate, u:"%", cls:(!s.done ? "" : (s.onTimeRate < 60 ? "warn" : "good")), drill:"rate", help:"review.onTime"},
    {k:"延期", v:s.late, u:"项", cls:(s.late > 0 ? "warn" : ""), drill:"late"},
    {k:"逾期", v:overN, u:"项", cls:(overN > 0 ? "bad" : "")},
    {k:"进行中", v:doingN, u:"项", cls:(doingN > 0 ? "info" : ""), drill:"doing"}
  ];
  $("statGrid").innerHTML = stats.map(function(x){
    var inner = '<div class="k">' + x.k + '</div><div class="v">' + x.v + '<small>' + x.u + '</small></div>';
    var card = x.drill
      ? '<button class="stat clickable ' + x.cls + '" type="button" data-review-stat="' + x.drill + '" title="查看明细" aria-label="' + x.k + '：查看明细">' + inner + '</button>'
      : '<div class="stat ' + x.cls + '">' + inner + '</div>';
    return x.help
      ? '<div class="stat-wrap">' + card + caliberMarkHTML(x.help, false, "查看「" + x.k + "」口径") + '</div>'
      : card;
  }).join("");

  renderReviewPivot(d);

  /* N-5：工时区；个人回顾只展示「我的」本周计时（累计工时在分析页） */
  if(reviewHoursEl){
    var w = d.workMinutes || {};
    if($("reviewHoursScope")) $("reviewHoursScope").textContent = weekWord + " · 我的";
    (function(){
      /* 周期与范围已写在面板右上（#reviewHoursScope），卡内只标指标名，避免同一口径出现两遍 */
      var x = {k:"计时", v:fmtMinutesShort(w.mineWeek || 0), min:(w.mineWeek || 0), scope:"mine"};
      var inner = '<div class="k">' + x.k + '</div><div class="v">' + x.v + '</div>';
      /* 该周期没有计时时点开必然是空表，不做入口 */
      reviewHoursEl.innerHTML = !x.min
        ? '<div class="stat" title="' + weekWord + '暂无计时记录">' + inner + '</div>'
        : '<button class="stat clickable" type="button" data-review-hours="' + x.scope + '" title="查看' + weekWord + '计时明细">' + inner + '</button>';
    })();
  }
  /* O-10：进度 100% 但未入已完成列的任务单独成组，不静默漏统计 */
  var pending = d.pendingDone || [];
  if(reviewPendingBox){
    reviewPendingBox.hidden = pending.length === 0;
    if(pendingCount) pendingCount.textContent = pending.length ? ("共 " + pending.length + " 项") : "";
    if(pendingList){
      pendingList.innerHTML = pending.map(function(t){
        return '<div class="done-item clickable" data-review-task="' + esc(t.id) + '" title="打开工作项详情">' + avatarHTML(t.owner) +
          '<span class="di-main">' +
            '<span class="di-t">' + esc(t.title) + '</span>' +
            '<span class="di-m">' + priTagHTML(t.priority) + '' +
              catTag(t.categoryId) + '<span>' + esc(t.owner) + '</span>' + taskPublicationHTML(t) + '</span>' +
          '</span>' +
          '<span class="di-d">' + esc(colName(t.boardColumn)) + ' · 进度 ' + progressOf(t) + '%</span>' +
        '</div>';
      }).join("");
    }
  }

  var list = d.completed || [];
  $("doneList").innerHTML = list.length ? list.map(function(t){
    /* completedAt 可能为空（历史数据 / 异常恢复）：那就显示「完成时间未记录」，不能让渲染崩掉 */
    var doneAt = t.completedAt ? parseDate(t.completedAt) : null;
    var due = t.dueDate ? parseDate(t.dueDate) : null;
    var late = !!(doneAt && due && dayKey(t.completedAt) > dayKey(t.dueDate));
    var n = late ? dayDiff(doneAt, due) : 0;
    var badge = late ? ("延期 " + n + " 天") : ((doneAt && due) ? "按期" : "—");
    var badgeKind = late ? "warning" : ((doneAt && due) ? "success" : "ghost");
    return '<div class="done-item clickable" data-review-task="' + esc(t.id) + '" title="打开工作项详情">' +
      '<span class="meta full">' + icon("check", 15) + '</span>' +
      '<span class="di-main">' +
        '<span class="di-t">' + esc(t.title) + '</span>' +
        '<span class="di-m">' + priTagHTML(t.priority) + '' +
          catTag(t.categoryId) + '<span>' + esc(t.owner) + '</span>' + taskPublicationHTML(t) + '</span>' +
      '</span>' +
      '<span class="di-d">' + (doneAt ? (esc(fmtShortMD(doneAt)) + " " + weekdayCN(doneAt)) : "完成时间未记录") + '</span>' +
      '<span class="tag tag-' + badgeKind + '">' + badge + '</span>' +
    '</div>';
  }).join("") : UI.colEmpty("该周期没有已完成的工作项");
  if(doneCountEl) doneCountEl.textContent = list.length ? ("共 " + list.length + " 项") : "";

  var progTasks = d.progressTasks || [];
  $("progList").innerHTML = progTasks.length ? progTasks.map(function(t){
    return '<div class="done-item clickable" data-review-task="' + esc(t.id) + '" title="打开工作项详情">' + avatarHTML(t.owner) +
      '<span class="di-main">' +
        '<span class="di-t">' + esc(t.title) + '</span>' +
        '<span class="di-m">' + priTagHTML(t.priority) + '' +
          catTag(t.categoryId) + (t.reqId ? tagChip(reqNameById(t.reqId)) : '') +
          '<span>进度 ' + progressOf(t) + '%</span>' + taskPublicationHTML(t) + '</span>' +
        (t.note ? '<span class="di-note">备注：' + esc(t.note) + '</span>' : '') +
      '</span>' +
      '<span class="di-d">' + esc(colName(t.boardColumn)) + '</span>' +
    '</div>';
  }).join("") : UI.colEmpty("当前没有进行中的工作项（把工作项拖到「进行中」列即可）");
  if(progCountEl) progCountEl.textContent = progTasks.length ? ("共 " + progTasks.length + " 项") : "";

  var reqDist = d.reqDist || [];
  $("reqDist").innerHTML = reqDist.length
    ? distHTML(reqDist.map(function(r){ return {name:r.name, count:r.progressPct, extra:r}; }),
        function(r){ return r.extra.status === "done" ? "var(--success)" : "var(--primary)"; },
        function(r){ return r.count + "% · " + r.extra.doneCount + "/" + r.extra.taskCount; },
        function(r){ return r.extra.id ? 'data-review-req="' + esc(r.extra.id) + '"' : ""; })
    : UI.colEmpty("暂无项目");

  /* AI 周报跟着「当前这一周」走：有缓存还原，没有则空态（函数定义在下方，靠声明提升） */
  syncAiReport(d);
}
$("weekPrev").addEventListener("click", function(){ navPeriod(-1); });
$("weekNext").addEventListener("click", function(){
  if(reviewPeriod === "range") return;
  if(state.reviewData && (Number(state.reviewData.offset) || 0) >= 0) return;
  navPeriod(1);
});
if($("reviewPeriodSeg")) $("reviewPeriodSeg").addEventListener("click", function(e){
  var b = e.target.closest("[data-review-period]");
  if(b) setReviewPeriod(b.dataset.reviewPeriod);
});
if($("reviewRangeFrom")) $("reviewRangeFrom").addEventListener("change", function(){
  setReviewRange($("reviewRangeFrom").value, $("reviewRangeTo") ? $("reviewRangeTo").value : "");
});
if($("reviewRangeTo")) $("reviewRangeTo").addEventListener("change", function(){
  setReviewRange($("reviewRangeFrom") ? $("reviewRangeFrom").value : "", $("reviewRangeTo").value);
});
if($("reviewReq")) $("reviewReq").addEventListener("change", changeReviewReq);
if($("reviewScopeSeg")) $("reviewScopeSeg").addEventListener("click", function(e){
  var b = e.target.closest("[data-review-scope]");
  if(b) setReviewScope(b.dataset.reviewScope);
});
if($("reviewRole")){
  $("reviewRole").value = reviewRole;
  $("reviewRole").addEventListener("change", function(){
    reviewRole = $("reviewRole").value || "all";
    try{ localStorage.setItem(REVIEW_ROLE_KEY, reviewRole); }catch(e){ /* 受限环境忽略 */ }
    /* 角色只筛选成员/质量/文档明细，团队汇总由服务端保持不变；重新取数避免前端拼口径 */
    fetchReview(rt.reviewTarget);
  });
}
/* 团队视图里的「看我的回顾 / 重试 / 刷新」由本控制器统一取数 */
window.addEventListener("ds:review-scope", function(e){
  if(e.detail && e.detail.scope) setReviewScope(e.detail.scope);
});
window.addEventListener("ds:review-refresh", function(){
  if(activeView === "review") fetchReview(rt.reviewTarget);
});
function copyReviewPlain(){
  if(reviewCopyBlocked){ toast(reviewCopyBlocked, "warn"); return; }
  if(isTeamScope()){
    var teamText = currentTeamReportText();
    if(!teamText){ toast("团队周报还没加载完成", "warn"); return; }
    copyToClipboard(teamText, "已复制团队周报", "复制失败，请手动选择文本");
    return;
  }
  var d = state.reviewData;
  if(!d){ toast("回顾还没加载完成", "warn"); return; }
  var progTasks = d.progressTasks || [];
  var doneTasks = d.completed || [];
  /* 复制口径与页面一致：先「进行中」（已开工未完成），再「本周 / 上周 / 该周期完成」，
     标题随所选周变化，与页面区块一致。 */
  var weekWord = d.label || "该周期";
  var text = "沙漏 · " + (d.reqName ? "项目「" + d.reqName + "」· " : "") + (d.label || "") + "工作回顾（" + d.weekStart + " — " + d.weekEnd + "）\n\n"
    + summaryPlain(d) + "\n\n"
    + "进行中（" + progTasks.length + " 项）：\n"
    + (progTasks.length ? progTasks.map(function(t){
        var rn = t.reqId ? reqNameById(t.reqId) : null;
        return "· " + colName(t.boardColumn) + "　" + t.title + "　" + progressOf(t) + "%"
          + (rn ? "（" + rn + "）" : "") + (t.note ? "　备注：" + t.note : "");
      }).join("\n") : "（当前没有进行中的工作项）")
    + "\n\n" + weekWord + "完成（" + doneTasks.length + " 项）：\n"
    + (doneTasks.length ? doneTasks.map(function(t){
        return "· [" + t.priority + "][" + catNameById(t.categoryId) + "] " + t.title + " — " + t.owner
          + (t.completedAt ? "（" + fmtMinute(t.completedAt) + "）" : "（完成时间未记录）");
      }).join("\n") : "（" + weekWord + "没有完成的工作项）");
  copyToClipboard(text, "已复制本周总结", "复制失败，请手动选择文本");
}
function copyReviewAi(){
  var d = state.reviewData;
  var hit = d ? aiReportCache[aiKey(d)] : null;
  if(!hit || !hit.report){ toast("先点「生成周报」", "warn"); return; }
  copyToClipboard(hit.report, "已复制周报", "复制失败，请手动选择文本");
}
(function wireCopyMenu(){
  var btn = $("btnCopy"), menu = $("copyMenu");
  if(!btn || !menu) return;
  btn.addEventListener("click", function(){
    if(UI.popOpen(menu)){ UI.closeAllPops(); return; }
    UI.openPop(menu, btn, {align:"right"});
  });
  menu.addEventListener("click", function(e){
    var b = e.target.closest("[data-copy]");
    if(!b || b.disabled) return;
    UI.closeAllPops();
    if(b.dataset.copy === "ai") copyReviewAi(); else copyReviewPlain();
  });
})();
(function wireSummaryToggle(){
  var panel = $("summaryPanel"), head = $("summaryToggle"), hint = $("summaryToggleHint");
  if(!panel || !head) return;
  function toggle(){
    var collapsed = panel.classList.toggle("collapsed");
    head.setAttribute("aria-expanded", collapsed ? "false" : "true");
    if(hint) hint.textContent = collapsed ? "展开" : "收起";
  }
  head.addEventListener("click", toggle);
  head.addEventListener("keydown", function(e){
    if(e.key === "Enter" || e.key === " "){ e.preventDefault(); toggle(); }
  });
})();
var aiReportCache = {};
var aiReportBusy = false;
var aiReportTimer = null;
function aiKey(d){
  var period = (d && d.period) || "week";
  var range = period === "range" && d ? (d.weekStart || "") + "~" + (d.weekEnd || "") : "";
  return String(window.CURRENT_WORKSPACE || "") + "#" + ((d && d.reqId) || "") + "#" + period + "#" +
    (d ? d.offset : -1) + "#" + range;
}
function aiReportIdle(){
  var body = $("reviewAiBody");
  if(!body) return;
  body.hidden = true;
  body.innerHTML = "";
  $("reviewAiUsage").textContent = "";
  $("btnAiReportCopy").hidden = true;
  var aiItem0 = $("copyAiItem");
  if(aiItem0){ aiItem0.disabled = true; aiItem0.textContent = "复制 AI 周报（尚未生成）"; }
  $("reviewAiHint").hidden = false;
  $("reviewAiMeta").textContent = "用你自己的模型额度";
}
function syncAiReport(d){
  if(!d || !$("reviewAiBody")) return;
  var hit = aiReportCache[aiKey(d)];
  if(hit) renderAiReport(hit); else aiReportIdle();
}
function reportHTML(text){
  return String(text || "").split("\n").map(function(line){
    var m = /^#{1,3}\s+(.*)$/.exec(line);
    return m ? ('<span class="rp-h">' + esc(m[1]) + '</span>') : esc(line);
  }).join("\n");
}
function renderAiReport(r){
  var body = $("reviewAiBody");
  body.hidden = false;
  body.innerHTML = reportHTML(r.report);
  $("reviewAiHint").hidden = true;
  $("btnAiReportCopy").hidden = false;
  var aiItem = $("copyAiItem");
  if(aiItem){ aiItem.disabled = false; aiItem.textContent = "复制 AI 周报（纯文本）"; }
  $("reviewAiMeta").textContent = (r.label || "该周期") + "（" + (r.weekStart || "") + " — " + (r.weekEnd || "") + "）";
  var s = r.source || {};
  var based = "基于 " + (s.completed || 0) + " 项完成 / " + (s.progress || 0) + " 项进行中";
  if(s.pendingDone) based += " / " + s.pendingDone + " 项待确认完成";
  if(s.truncated) based += "（工作项太多，只取了前若干条）";
  $("reviewAiUsage").textContent = based + " · " + aiUsageText(r.usage);
}
function runAiReport(){
  var d = state.reviewData;
  if(!d || aiReportBusy) return;
  if(String(d.reqId || "").indexOf("set:") === 0){
    toast("AI 周报暂只支持单个项目，请选择具体项目后重试", "warn");
    return;
  }
  var btn = $("btnAiReport");
  var noteEl = $("reviewAiNote");
  var body = $("reviewAiBody");
  var week = d.weekOffset;
  var req = d.reqId || "";
  aiReportBusy = true;
  aiBtnBusy(btn, true, "生成中…");
  var startedAt = Date.now();
  var setMeta = function(){
    var sec = Math.floor((Date.now() - startedAt) / 1000);
    $("reviewAiMeta").textContent = sec < 1
      ? "正在写…（通常需要 10–30 秒）"
      : "正在写…已等待 " + sec + " 秒，通常需要 10–30 秒";
  };
  setMeta();
  if(aiReportTimer) clearInterval(aiReportTimer);
  aiReportTimer = setInterval(setMeta, 1000);
  $("reviewAiHint").hidden = true;
  $("btnAiReportCopy").hidden = true;
  body.hidden = false;
  body.innerHTML = '<div class="rp-loading">' + UI.skeletonRows(4) + '</div>';
  $("reviewAiUsage").textContent = "";
  API.post("/api/ai/review/polish", {
    weekOffset: week,
    reqId: req || null,
    note: noteEl ? String(noteEl.value || "").trim() : ""
  }).then(function(r){
    aiReportCache[aiKey(d)] = r;
    /* 生成过程中可能已经翻到别的周/别的项目：存进缓存就好，不要覆盖当前界面 */
    if(state.reviewData && state.reviewData.weekOffset === week && (state.reviewData.reqId || "") === req) renderAiReport(r);
  }).catch(function(ex){
    if(state.reviewData && state.reviewData.weekOffset === week && (state.reviewData.reqId || "") === req){
      body.hidden = true;
      $("reviewAiHint").hidden = false;
      $("reviewAiMeta").textContent = "生成失败";
    }
    toast(aiErrMsg(ex && ex.message), "bad");
  }).then(function(){
    if(aiReportTimer){ clearInterval(aiReportTimer); aiReportTimer = null; }
    aiReportBusy = false;
    aiBtnBusy(btn, false);
  });
}
if($("btnAiReport")) $("btnAiReport").addEventListener("click", runAiReport);
if($("btnAiReportCopy")) $("btnAiReportCopy").addEventListener("click", function(){
  var d = state.reviewData;
  var hit = d ? aiReportCache[aiKey(d)] : null;
  if(!hit || !hit.report){ toast("先点「生成周报」", "warn"); return; }
  copyToClipboard(hit.report, "已复制周报", "复制失败，请手动选择文本");
});

/* ---------- 周期回顾 AI 对话：整体总结 + 按人总结，可继续追问调整 ---------- */
var rvAi = null;

function currentReviewData(){
  return isTeamScope() ? lastTeamData : state.reviewData;
}
function rvAiMd(text){
  var lines = String(text || "").split("\n");
  var html = "", inList = false;
  function closeList(){ if(inList){ html += "</ul>"; inList = false; } }
  lines.forEach(function(line){
    var h = /^(#{1,4})\s+(.*)$/.exec(line);
    if(h){ closeList(); var lv = Math.min(4, h[1].length + 1); html += "<h" + lv + ">" + mdLite(h[2]) + "</h" + lv + ">"; return; }
    var li = /^\s*[-*]\s+(.*)$/.exec(line);
    if(li){ if(!inList){ html += "<ul>"; inList = true; } html += "<li>" + mdLite(li[1]) + "</li>"; return; }
    closeList();
    if(line.trim()) html += "<p>" + mdLite(line) + "</p>";
  });
  closeList();
  return html;
}
function rvAiPayload(message){
  var d = currentReviewData() || {};
  var team = isTeamScope();
  var p = {
    scope: team ? "team" : "me",
    role: team ? reviewRole : null,
    memberUserId: rvAi && rvAi.memberUserId ? rvAi.memberUserId : null,
    message: message || "",
    history: ((rvAi && rvAi.messages) || []).slice(-8).map(function(m){
      return { role: m.role, content: m.text };
    })
  };
  /* 重试时最后一条用户消息同时在本轮 message 里，历史里去掉，避免重复两遍 */
  if(message && p.history.length){
    var last = p.history[p.history.length - 1];
    if(last.role === "user" && last.content === message) p.history.pop();
  }
  p.period = d.period || reviewPeriod;
  p.offset = d.offset;
  p.weekOffset = d.offset;
  if(p.period === "range"){ p.from = d.weekStart; p.to = d.weekEnd; }
  p.reqId = d.reqId || null;
  return p;
}
function rvAiDefaultSuggestions(){
  return rvAi && rvAi.memberUserId
    ? ["再简短些", "重点说风险和阻塞", "列出在手任务", "给下一步建议"]
    : ["再简短些", "按人展开", "只看风险与阻塞", "测试和发布推进怎么样", "给下周的建议"];
}
function rvAiMessageHTML(m){
  if(m.role === "user"){
    return '<div class="rv-ai-msg user"><div class="rv-ai-bubble">' + esc(m.text) + "</div></div>";
  }
  if(m.error){
    return '<div class="rv-ai-msg bot"><div class="rv-ai-bubble err">' + esc(m.text) +
      ' <button class="rv-link" type="button" data-rv-ai-retry>重试</button></div></div>';
  }
  return '<div class="rv-ai-msg bot"><div class="rv-ai-bubble md">' + rvAiMd(m.text) + "</div></div>";
}
function renderReviewChat(){
  if(!rvAi || !rvAi.layer || !rvAi.layer.isConnected) return;
  var log = rvAi.layer.querySelector("[data-rv-ai-log]");
  if(!log) return;
  var html = rvAi.messages.map(rvAiMessageHTML).join("");
  if(rvAi.busy){
    html += '<div class="rv-ai-msg bot"><div class="rv-ai-bubble rv-ai-typing">' +
      '<i></i><i></i><i></i><span>正在读取本期事实并组织语言…</span></div></div>';
  }
  log.innerHTML = html;
  log.scrollTop = log.scrollHeight;
  var chips = rvAi.layer.querySelector("[data-rv-ai-chips]");
  var list = (rvAi.suggestions && rvAi.suggestions.length) ? rvAi.suggestions : rvAiDefaultSuggestions();
  if(chips){
    chips.innerHTML = list.map(function(s){
      return '<button class="rv-chip" type="button" data-rv-ai-chip="' + esc(s) + '"' +
        (rvAi.busy ? " disabled" : "") + ">" + esc(s) + "</button>";
    }).join("");
  }
  var send = rvAi.layer.querySelector("[data-rv-ai-send]");
  if(send) send.disabled = !!rvAi.busy;
  var input = rvAi.layer.querySelector("[data-rv-ai-input]");
  if(input) input.disabled = !!rvAi.busy;
  var meta = rvAi.layer.querySelector("[data-rv-ai-meta]");
  if(meta) meta.textContent = rvAi.meta || "事实由系统按周期统计，AI 只负责组织语言；发出前请过目。";
  var sub = rvAi.layer.querySelector("[data-rv-ai-sub]");
  if(sub){
    sub.textContent = [rvAi.memberName ? "成员：" + rvAi.memberName : "",
      rvAi.label || "", rvAi.rangeLabel || ""].filter(Boolean).join(" · ");
  }
}
function reviewChatSend(text, pushUser){
  if(!rvAi || rvAi.busy) return;
  var msg = String(text == null ? "" : text).trim();
  var payload = rvAiPayload(msg);
  var seq = ++rvAi.seq;
  rvAi.busy = true;
  rvAi.error = "";
  if(pushUser){
    rvAi.messages.push({
      role: "user",
      text: msg || (rvAi.memberUserId ? ("总结 " + (rvAi.memberName || "这个成员") + " 本期") : "总结本期")
    });
  }
  renderReviewChat();
  API.post("/api/ai/review/chat", payload).then(function(r){
    if(!rvAi || seq !== rvAi.seq) return;
    rvAi.busy = false;
    if(r && r.memberName) rvAi.memberName = r.memberName;
    if(r && r.label){ rvAi.label = r.label; rvAi.rangeLabel = r.rangeLabel || ((r.weekStart || "") + " — " + (r.weekEnd || "")); }
    rvAi.suggestions = (r && r.suggestions) || [];
    rvAi.meta = (r && r.usage) ? aiUsageText(r.usage) : "";
    rvAi.messages.push({ role: "assistant", text: (r && r.reply) || "AI 没有返回内容，请重试一次。" });
    renderReviewChat();
  }).catch(function(ex){
    if(!rvAi || seq !== rvAi.seq) return;
    rvAi.busy = false;
    rvAi.retryText = msg;
    rvAi.messages.push({ role: "assistant", text: "生成失败：" + ((ex && ex.message) || "网络异常") + "。", error: true });
    renderReviewChat();
  });
}
function openReviewChat(opts){
  opts = opts || {};
  var d = currentReviewData();
  if(!d){ toast("回顾还没加载完成，请稍后再试", "warn"); return; }
  if(String(d.reqId || "").indexOf("set:") === 0){
    toast("AI 复盘暂只支持单个项目，请选择具体项目后重试", "warn");
    return;
  }
  if(rvAi && rvAi.layer && rvAi.layer.isConnected) UI.closeModal(rvAi.layer);
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-label", "AI 复盘");
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };
  layer.innerHTML = '<div class="sheet rv-ai-sheet">' +
    '<div class="sheet-head rv-ai-head">' +
      '<span class="rv-ai-ic" aria-hidden="true">✦</span>' +
      '<div class="rv-ai-title"><h2>AI 复盘</h2><div class="desc" data-rv-ai-sub></div></div>' +
      '<button class="icon-btn sm" type="button" data-rv-ai-close aria-label="关闭">' +
        '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>' +
      "</button></div>" +
    '<div class="sheet-body rv-ai-body" data-rv-ai-log></div>' +
    '<div class="rv-ai-foot">' +
      '<div class="rv-ai-chips" data-rv-ai-chips></div>' +
      '<div class="rv-ai-compose">' +
        '<textarea data-rv-ai-input rows="1" placeholder="继续追问，例如：只看风险；按人展开；再简短些" aria-label="追问内容"></textarea>' +
        '<button class="btn sm primary" type="button" data-rv-ai-send>发送</button>' +
      "</div>" +
      '<div class="rv-ai-meta" data-rv-ai-meta></div>' +
    "</div></div>";
  document.body.appendChild(layer);
  rvAi = {
    layer: layer,
    memberUserId: opts.mode === "member" ? (opts.userId || "") : "",
    memberName: opts.name || "",
    messages: [],
    suggestions: [],
    busy: false,
    seq: 0,
    meta: "",
    label: d.label || "",
    rangeLabel: d.rangeLabel || ((d.weekStart || "") + " — " + (d.weekEnd || ""))
  };
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-rv-ai-close]")){ UI.closeModal(layer); return; }
    if(e.target.closest("[data-rv-ai-retry]")){
      if(!rvAi || rvAi.busy) return;
      if(rvAi.messages.length && rvAi.messages[rvAi.messages.length - 1].error) rvAi.messages.pop();
      reviewChatSend(rvAi.retryText || "", false);
      return;
    }
    var chip = e.target.closest("[data-rv-ai-chip]");
    if(chip){ reviewChatSend(chip.dataset.rvAiChip, true); return; }
    if(e.target.closest("[data-rv-ai-send]")){
      var input = layer.querySelector("[data-rv-ai-input]");
      var text = input ? String(input.value || "").trim() : "";
      if(!text || !rvAi || rvAi.busy) return;
      if(input) input.value = "";
      reviewChatSend(text, true);
    }
  });
  layer.addEventListener("keydown", function(e){
    if(e.key === "Enter" && !e.shiftKey && e.target.closest("[data-rv-ai-input]")){
      e.preventDefault();
      layer.querySelector("[data-rv-ai-send]").click();
    }
  });
  UI.openModal(layer);
  renderReviewChat();
  var input = layer.querySelector("[data-rv-ai-input]");
  if(input) setTimeout(function(){ try{ input.focus({ preventScroll: true }); }catch(e){ /* noop */ } }, 60);
  reviewChatSend("", true);
}
if($("btnReviewAi")) $("btnReviewAi").addEventListener("click", function(){ openReviewChat({}); });
window.addEventListener("ds:review-ai", function(e){
  var detail = (e && e.detail) || {};
  if(detail.mode === "member" && detail.userId) openReviewChat(detail);
});

/* 助手桥：把报表能力落到当前页已有的 AI 生成流程，弹窗、进度与用量仍走原链路 */
function aiReviewScope(){
  return isTeamScope() ? "team" : "me";
}
function aiRunWeeklyReport(attempt){
  attempt = attempt || 0;
  if(!state.reviewData){
    /* 助手卡片常在刚切页时点击：等周回顾数据就绪再跑 */
    if(attempt < 20){ setTimeout(function(){ aiRunWeeklyReport(attempt + 1); }, 500); return; }
    toast("周回顾还没加载完成，请稍后再试", "warn");
    return;
  }
  if(aiReportBusy) return;
  runAiReport();
}

export { distHTML, enterReviewView, aiReviewScope, aiRunWeeklyReport, aiRunTeamDraft };
