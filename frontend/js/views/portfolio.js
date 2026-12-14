/* views/portfolio · 组合概览（结论条 → 关注清单 → 交付时间线 → 项目区） */

import { API } from "../core/api.js";
import { $ } from "../core/dom.js";
import * as listPrefs from "../core/list-preferences.js";
import { showProjectCockpit, showView } from "../core/router.js";
import { mountSingleScope } from "../core/project-scope-selector.js";
import { projectOptionsHTML, projectRefsEnriched, reqNameById, reqSetId } from "../core/state.js";
import { dueState, roleReadOnly, rt, setNameById, setSortOf } from "../core/state.js";
import { loadView } from "../core/view-loader.js";
import { updateBrand } from "../core/filters.js";
import { UI, copyToClipboard, esc, toast } from "../core/ui.js";
import { avatarHTML, fmtShortMD, parseDate } from "../lib/format.js";
import { openMilestoneDetail } from "../lib/milestone-ui.js";
import { icon } from "../core/icons.js";
import { fullscreenButtonHTML } from "../core/fullscreen.js";
import { downloadCsv, fmtDeviationPct, fmtHours, openTaskTable, trendCountDeltaText, trendDeltaClass, trendDeviationDeltaClass, trendDeviationDeltaText, trendSigned } from "./manager-shared.js";
import { aiReqBoxHTML, aiReqValue, bindAiReq } from "../core/ai-req.js";
var cache = null, seq = 0;
var roadmapCache = null, roadmapSeq = 0;
var riskCache = null, riskSeq = 0;
/* 角色化范围：默认看全部可见项目；项目负责人可切到「我负责的」聚焦自己的项目 */
var pfMineOnly = false;
var pfSetId = "";   /* ""=全部项目；否则只看一个项目集，作为项目集详情页 */
var pfProjectId = "";
function pfScopeActive(){ return !!(pfSetId || pfProjectId || pfMineOnly); }
/* 交付时间线的三个视图开关：默认时间轴、看 8 周、全部节点 */
var pfSpan = 8, pfRmMode = "timeline", pfKeyOnly = false;
/* 关注清单筛选：all / overdue / node / workload / blocked / risk */
var pfFilter = "all";
var aiBusy = false, aiTimer = null;
/* 本次组合分析的补充要求：参与缓存键，重新生成沿用，不落库 */
var pfAiInstruction = "";
var aiCache = {};
function enterPortfolioView(){ pfSetId = ""; pfProjectId = ""; syncPortfolioPageHead(); listPrefs.load("portfolio").then(function(){ loadPortfolio(); }); }
function loadPortfolio(opts){
  opts = opts || {};
  var body = $("portfolioBody");
  if(!body) return;
  var current = ++seq;
  if(!opts.silent) body.innerHTML = UI.skeletonCards(3);
  API.get("/api/manager/portfolio").then(function(data){
    if(current !== seq) return;
    cache = data;
    renderPortfolio();
  }).catch(function(ex){
    if(current !== seq) return;
    body.innerHTML = UI.errorState(ex.message);
  });
  loadRoadmap(pfSpan);
  loadRiskBrief();
}
/* 风险登记只取未关闭：失败只少一行关注，不影响其他区块 */
function loadRiskBrief(){
  var current = ++riskSeq;
  API.get("/api/project-risks", { status: "active" }).then(function(data){
    if(current !== riskSeq) return;
    riskCache = data;
    paintVerdictAndAttention();
  }).catch(function(){
    if(current !== riskSeq) return;
    riskCache = null;
    paintVerdictAndAttention();
  });
}
/* 组合时间线单独取：失败只收起时间线，不影响关注清单与项目区 */
function loadRoadmap(weeks){
  var current = ++roadmapSeq;
  API.get("/api/manager/roadmap", { weeks: weeks || pfSpan }).then(function(data){
    if(current !== roadmapSeq) return;
    roadmapCache = data;
    paintVerdictAndAttention();
    paintTimeline();
  }).catch(function(){
    if(current !== roadmapSeq) return;
    roadmapCache = null;
    paintVerdictAndAttention();
    paintTimeline();
  });
}
function paintVerdictAndAttention(){
  var v = document.getElementById("pfVerdict");
  if(v) v.innerHTML = verdictHTML();
  var a = document.getElementById("pfAttention");
  if(a) a.innerHTML = attentionHTML();
}
function paintTimeline(){
  var box = document.getElementById("pfTimeline");
  if(box) box.innerHTML = timelineHTML();
}
function mondayIso(today){
  var parts = String(today || "").substring(0, 10).split("-").map(Number);
  var d = parts.length === 3 ? new Date(parts[0], parts[1] - 1, parts[2]) : new Date();
  var day = d.getDay() || 7;
  d.setDate(d.getDate() - day + 1);
  function pad(n){ return n < 10 ? "0" + n : String(n); }
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
function shiftDays(iso, days){
  var parts = String(iso || "").substring(0, 10).split("-").map(Number);
  var d = parts.length === 3 ? new Date(parts[0], parts[1] - 1, parts[2]) : new Date();
  d.setDate(d.getDate() + days);
  function pad(n){ return n < 10 ? "0" + n : String(n); }
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
function isoDay(value){ return String(value || "").substring(0, 10); }
function daysBetween(fromIso, toIso){
  var a = isoDay(fromIso), b = isoDay(toIso);
  if(a.length < 10 || b.length < 10) return 0;
  function utc(s){
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
  }
  var diff = Math.round((utc(b) - utc(a)) / 86400000);
  return isNaN(diff) ? 0 : diff;
}
function pfToday(){ return cache ? isoDay(cache.today) : ""; }
function reqById(reqId){
  for(var i = 0; i < (rt.reqList || []).length; i++) if(rt.reqList[i].id === reqId) return rt.reqList[i];
  return null;
}
/* 旧构建的 portfolio 接口不带 setId，项目列表已带；缺字段时用列表补齐 */
function pfProjects(){
  return ((cache && cache.projects) || []).map(function(p){
    if(p.setId !== undefined) return p;
    var r = reqById(p.reqId);
    return r ? Object.assign({}, p, { setId: r.setId || null }) : p;
  });
}
function pfSetProjects(){
  var all = pfProjects();
  var rows = pfProjectId ? all.filter(function(p){ return p.reqId === pfProjectId; })
    : pfSetId ? all.filter(function(p){ return p.setId === pfSetId; }) : all;
  if(pfMineOnly){
    var me = rt.currentUser && rt.currentUser.id;
    var mine = {};
    (rt.reqList || []).forEach(function(r){
      if(me && r.ownerUserId && String(r.ownerUserId) === String(me)) mine[r.id] = 1;
    });
    rows = rows.filter(function(p){ return mine[p.reqId]; });
  }
  return rows;
}
function pfProjectIds(){
  var map = {};
  pfSetProjects().forEach(function(p){ map[p.reqId] = 1; });
  return map;
}
function scopedTasks(){
  if(!pfScopeActive()) return (cache.tasks || []);
  var ids = pfProjectIds();
  return (cache.tasks || []).filter(function(t){ return ids[t.reqId]; });
}
function tasksFor(reqId, metric){
  var ids = pfScopeActive() ? pfProjectIds() : null;
  var rows = (cache.tasks || []).filter(function(t){
    if(reqId) return t.reqId === reqId;
    return !ids || ids[t.reqId];
  });
  if(metric === "backlog" || metric === "doing" || metric === "ended" || metric === "done") return rows.filter(function(t){ return statusBucketOf(t) === metric; });
  if(metric === "overdue") return rows.filter(function(t){ return dueState(t).kind === "over"; });
  if(metric === "blocked") return rows.filter(function(t){ return t.boardColumn !== "done" && t.blocked; });
  if(metric === "weekDone"){
    var from = shiftDays(pfToday(), -6);
    return rows.filter(function(t){ return t.boardColumn === "done" && t.completedAt && isoDay(t.completedAt) >= from; });
  }
  return rows;
}
function statusBucketOf(t){
  if(t.boardColumn === "done") return "done";
  var rule = t.processingRule;
  if(rule === "ended") return "ended";
  return t.boardColumn === "backlog" ? "backlog" : "doing";
}
/* ---------- 关注数据：全部按当前项目集 / 我负责的范围收窄 ---------- */
function pfOverdue(){
  return scopedTasks().filter(function(t){ return dueState(t).kind === "over"; })
    .sort(function(a, b){
      var da = isoDay(a.dueDate), db = isoDay(b.dueDate);
      if(da !== db) return da < db ? -1 : 1;
      return String(a.title || "").localeCompare(String(b.title || ""), "zh-CN");
    });
}
function pfBlocked(){
  return scopedTasks().filter(function(t){
    return t.boardColumn !== "done" && t.boardColumn !== "canceled" && t.blocked;
  }).sort(function(a, b){ return String(a.dueDate || "").localeCompare(String(b.dueDate || "")); });
}
function pfUndoneCount(){
  return scopedTasks().filter(function(t){ return t.boardColumn !== "done" && t.boardColumn !== "canceled"; }).length;
}
/* 交付节点：roadmap 已含目标日已过的未交付版本 / 里程碑；再按范围过滤 */
function pfNodes(){
  if(!roadmapCache) return [];
  var ids = pfScopeActive() ? pfProjectIds() : null;
  var today = pfToday();
  var soonTo = shiftDays(today, 7);
  return (roadmapCache.entries || []).filter(function(e){
    return e.targetDate && (!ids || ids[e.reqId]);
  }).map(function(e){
    var day = isoDay(e.targetDate);
    var published = e.type === "version" && Number(e.progressPct) >= 100;
    return Object.assign({}, e, {
      day: day,
      past: day < today && !published,
      dueSoon: day > today && day <= soonTo
    });
  }).sort(function(a, b){ return a.day < b.day ? -1 : (a.day > b.day ? 1 : 0); });
}
/* 超载成员按人去重：同一人在多个项目超载只算 1 人，明细保留涉及项目 */
function pfOverloads(){
  var map = {}, list = [];
  pfSetProjects().forEach(function(p){
    (p.memberLoad || []).forEach(function(m){
      if(!m.overloaded) return;
      var key = m.key || m.name;
      var hit = map[key];
      if(!hit){
        hit = map[key] = { key:key, name:m.name || "未命名成员", loadPct:0, remainingMinutes:0, taskCount:0, projects:[] };
        list.push(hit);
      }
      hit.loadPct = Math.max(hit.loadPct, Number(m.loadPct) || 0);
      hit.remainingMinutes += Number(m.remainingMinutes) || 0;
      hit.taskCount += Number(m.taskCount) || 0;
      hit.projects.push({ name:p.name, loadPct:Number(m.loadPct) || 0 });
    });
  });
  list.sort(function(a, b){ return b.loadPct - a.loadPct; });
  return list;
}
function pfRisks(){
  var rows = (riskCache && riskCache.items) || [];
  if(pfScopeActive()){
    var ids = pfProjectIds();
    rows = rows.filter(function(r){ return ids[r.reqId]; });
  }
  return rows.slice().sort(function(a, b){
    var pa = (a.high ? 2 : 0) + (a.reviewOverdue ? 1 : 0), pb = (b.high ? 2 : 0) + (b.reviewOverdue ? 1 : 0);
    if(pa !== pb) return pb - pa;
    return String(a.reviewDate || "").localeCompare(String(b.reviewDate || ""));
  });
}
/* 近 7 天完成：优先用后端给的滚动窗口，缺字段时前端按 completedAt 回算 */
function pfScoped(){ return !!(pfScopeActive()); }
function pfWeekDone(){
  var k = (cache && cache.kpis) || {};
  if(!pfScoped() && typeof k.weekCompleted === "number") return k.weekCompleted;
  var from = shiftDays(pfToday(), -6);
  return scopedTasks().filter(function(t){
    return t.boardColumn === "done" && t.completedAt && isoDay(t.completedAt) >= from;
  }).length;
}
function pfWeekDonePrev(){
  var k = (cache && cache.kpis) || {};
  if(!pfScoped() && typeof k.weekCompletedPrev === "number") return k.weekCompletedPrev;
  var from = shiftDays(pfToday(), -13), before = shiftDays(pfToday(), -6);
  return scopedTasks().filter(function(t){
    if(t.boardColumn !== "done" || !t.completedAt) return false;
    var day = isoDay(t.completedAt);
    return day >= from && day < before;
  }).length;
}
function pfWeekMinutes(){
  var k = (cache && cache.kpis) || {};
  if(!pfScoped() && typeof k.weekWorkMinutes === "number") return k.weekWorkMinutes;
  var byTask = (cache && cache.weekWorkByTask) || {};
  var sum = 0;
  scopedTasks().forEach(function(t){ sum += Number(byTask[t.id]) || 0; });
  return sum;
}
function projectNameOf(task){
  var p = pfProjects().filter(function(x){ return x.reqId === task.reqId; })[0];
  return p ? p.name : (reqById(task.reqId) || {}).name || "未归属项目";
}
/* ---------- 健康趋势 / 环比 ---------- */
function round1(v){ return Math.round(v * 10) / 10; }
/* 全部项目直接用后端按工作区快照算好的 trend；按项目集 / 单项目 / 我负责的收窄时，
   用各项目卡上的 trend 汇总（完成项预估值与实际值按分钟相加后再算偏差，避免平均的偏差） */
function pfTrend(){
  if(!cache) return null;
  if(!pfScopeActive()) return cache.trend || null;
  var rows = pfSetProjects().filter(function(p){ return p && p.trend; });
  if(!rows.length) return null;
  var agg = {
    days: rows[0].trend.days || 7, since: rows[0].trend.since || "",
    overdueNow:0, overduePrev:0, blockedNow:0, blockedPrev:0,
    completedNow:0, completedPrev:0,
    completedEstimateNow:0, completedActualNow:0, completedEstimatePrev:0, completedActualPrev:0
  };
  rows.forEach(function(p){
    var t = p.trend;
    agg.overdueNow += Number(t.overdueNow) || 0;
    agg.overduePrev += Number(t.overduePrev) || 0;
    agg.blockedNow += Number(t.blockedNow) || 0;
    agg.blockedPrev += Number(t.blockedPrev) || 0;
    agg.completedNow += Number(t.completedNow) || 0;
    agg.completedPrev += Number(t.completedPrev) || 0;
    agg.completedEstimateNow += Number(t.completedEstimateNow) || 0;
    agg.completedActualNow += Number(t.completedActualNow) || 0;
    agg.completedEstimatePrev += Number(t.completedEstimatePrev) || 0;
    agg.completedActualPrev += Number(t.completedActualPrev) || 0;
  });
  agg.overdueDelta = agg.overdueNow - agg.overduePrev;
  agg.blockedDelta = agg.blockedNow - agg.blockedPrev;
  agg.completedDelta = agg.completedNow - agg.completedPrev;
  agg.deviationPctNow = agg.completedEstimateNow
    ? round1((agg.completedActualNow - agg.completedEstimateNow) * 100 / agg.completedEstimateNow) : null;
  agg.deviationPctPrev = agg.completedEstimatePrev
    ? round1((agg.completedActualPrev - agg.completedEstimatePrev) * 100 / agg.completedEstimatePrev) : null;
  agg.deviationDelta = agg.deviationPctNow === null || agg.deviationPctPrev === null
    ? null : round1(agg.deviationPctNow - agg.deviationPctPrev);
  return agg;
}
function trendItemHTML(kind, label, value, deltaText, deltaCls, foot, title, asButton){
  var inner = '<span class="hg-trend-label">' + esc(label) + '</span>'
    + '<span class="hg-trend-main"><b>' + esc(String(value)) + '</b><em class="' + deltaCls + '">' + esc(deltaText) + '</em></span>'
    + '<small class="hg-trend-foot">' + esc(foot) + '</small>';
  if(asButton){
    return '<button class="hg-trend-item" type="button" data-pf-drill="' + esc(kind) + '" title="' + esc(title || label + " · 查看明细") + '">' + inner + '</button>';
  }
  return '<div class="hg-trend-item">' + inner + '</div>';
}
function verdictTrendHTML(){
  var t = pfTrend();
  if(!t) return "";
  var since = t.since ? "（" + fmtShortMD(parseDate(t.since)) + "）" : "";
  var od = Number(t.overdueDelta) || 0, bd = Number(t.blockedDelta) || 0;
  var devNow = t.deviationPctNow, devPrev = t.deviationPctPrev, devDelta = t.deviationDelta;
  var overdueNow = Number(t.overdueNow) || 0, overduePrev = Number(t.overduePrev) || 0;
  var blockedNow = Number(t.blockedNow) || 0, blockedPrev = Number(t.blockedPrev) || 0;
  var devFoot;
  if(devNow !== null && devNow !== undefined && devPrev !== null && devPrev !== undefined){
    devFoot = "前 7 天 " + fmtDeviationPct(devPrev) + " · 近 7 天完成 " + (Number(t.completedNow) || 0) + " 项";
  }else if(devNow !== null && devNow !== undefined){
    devFoot = "前 7 天无完成项 · 近 7 天完成 " + (Number(t.completedNow) || 0) + " 项";
  }else if(devPrev !== null && devPrev !== undefined){
    devFoot = "近 7 天无完成项 · 前 7 天 " + fmtDeviationPct(devPrev);
  }else{
    devFoot = "近 14 天没有带预估的完成项";
  }
  return '<div class="hg-trend-strip" role="group" aria-label="近 7 天健康趋势">'
    + '<div class="hg-trend-head"><b>近 7 天趋势</b><span>对比 7 天前' + since + ' · 点击查看明细</span></div>'
    + '<div class="hg-trend-grid">'
    + trendItemHTML("overdue", "逾期工作项", overdueNow, trendCountDeltaText(od), trendDeltaClass(od, "bad"),
        "7 天前 " + overduePrev, "逾期 " + overdueNow + " 项，7 天前 " + overduePrev + " 项 · 查看明细", true)
    + trendItemHTML("blocked", "被阻塞", blockedNow, trendCountDeltaText(bd), trendDeltaClass(bd, "warn"),
        "7 天前 " + blockedPrev, "被阻塞 " + blockedNow + " 项，7 天前 " + blockedPrev + " 项 · 查看明细", true)
    + trendItemHTML("week", "工时偏差", devNow === null || devNow === undefined ? "—" : fmtDeviationPct(devNow),
        trendDeviationDeltaText(devDelta), trendDeviationDeltaClass(devDelta), devFoot,
        "工时偏差 =（实际−预估）÷预估，取各窗口内完成的工作项 · 查看近 7 天完成明细", true)
    + '</div></div>';
}
/* ---------- 结论条 ---------- */
function verdictHTML(){
  if(!cache) return "";
  var tasks = scopedTasks();
  var overdue = pfOverdue(), blocked = pfBlocked(), over = pfOverloads(), risks = pfRisks(), nodes = pfNodes();
  var past = nodes.filter(function(n){ return n.past; });
  var due = nodes.filter(function(n){ return n.dueSoon; });
  var undone = pfUndoneCount();
  var overduePct = undone ? Math.round(overdue.length * 100 / undone) : 0;
  var high = risks.filter(function(r){ return r.high; }).length;
  var late = risks.filter(function(r){ return r.reviewOverdue; }).length;
  var weekDone = pfWeekDone(), weekDonePrev = pfWeekDonePrev(), minutes = pfWeekMinutes();
  var worstDays = 0;
  overdue.forEach(function(t){ worstDays = Math.max(worstDays, Math.abs(dueState(t).n || 0)); });
  var tone = overdue.length > undone * 0.25 ? "is-bad"
    : ((overdue.length || past.length || due.length || over.length || blocked.length || risks.length) ? "is-warn" : "");
  var say;
  if(!tasks.length && !nodes.length){
    say = "这个范围里还没有工作项或已排期的交付节点；先在项目里建工作项、给版本补目标日，这里才会有结论。";
  }else{
    say = "近 7 天完成 <b>" + weekDone + " 项</b>、计时 <b>" + fmtHours(minutes) + "</b>；"
      + (overdue.length
          ? "仍有 <b>" + overdue.length + " 项逾期</b>（占未完成 " + overduePct + "%，最久 " + worstDays + " 天），"
          : "没有逾期工作项，")
      + (past.length ? "<b>" + past.length + " 个交付节点</b>已过目标日未交付，" : "交付节点都还没过期，")
      + (due.length ? "未来 7 天还有 <b>" + due.length + " 个</b>要交付。" : "未来 7 天没有要交付的节点。");
  }
  function stat(kind, label, value, foot, cls, tone2){
    return '<button class="pf-vstat ' + (cls || "") + '" type="button" data-pf-drill="' + kind + '" title="' + esc(label) + ' · 查看明细">'
      + '<span>' + esc(label) + '</span><b class="' + (tone2 || "") + '">' + value + '</b><small>' + esc(foot) + '</small></button>';
  }
  return '<section class="pf-verdict ' + tone + '" id="pfVerdictBox">'
    + '<div class="pf-v-head">'
    + '<span class="pf-v-ico" aria-hidden="true">' + icon("stats", 16) + '</span>'
    + '<div class="pf-v-say">' + say + '</div>'
    + '<div class="pf-v-actions"><button class="btn sm" type="button" data-pf-ai>' + icon("ai", 13) + ' AI 分析</button></div>'
    + '</div>'
    + '<div class="pf-v-strip">'
    + stat("overdue", "逾期工作项", overdue.length, overdue.length ? "占未完成 " + overduePct + "% · 最久 " + worstDays + " 天" : "没有逾期", overdue.length ? "danger" : "", overdue.length ? "danger" : "")
    + stat("node-past", "交付节点已过期", past.length, due.length ? "7 天内还有 " + due.length + " 个" : "未来 7 天无交付", past.length ? "danger" : "", past.length ? "danger" : "")
    + stat("workload", "全周期超载", over.length, over.length ? "按人去重 · 最高 " + over[0].loadPct + "%" : "没有全周期超载", over.length ? "warn" : "", over.length ? "warn" : "")
    + stat("blocked", "被阻塞", blocked.length, blocked.length ? "仍处于被阻塞状态" : "没有被阻塞", blocked.length ? "warn" : "", blocked.length ? "warn" : "")
    + stat("risk", "未关闭风险", risks.length, risks.length ? (high ? "高风险 " + high : "按复盘日期排") + (late ? " · 复盘逾期 " + late : "") : "没有未关闭风险", late ? "danger" : (risks.length ? "warn" : ""), late ? "danger" : "")
    + stat("week", "近 7 天完成", weekDone, "前 7 天 " + weekDonePrev + " 项 · 计时 " + fmtHours(minutes), "", "")
    + '</div>'
    + verdictTrendHTML()
    + '<div class="pf-v-note">'
    + '<span>负载口径：全周期 = 未完成工时 ÷ 到各自最晚截止日的可用产能；成员负载页默认按本周看计时。</span>'
    + '<button class="btn sm ghost" type="button" data-pf-week>去成员负载按本周查看' + icon("chevronRight", 12) + '</button>'
    + '</div></section>';
}
/* ---------- 关注清单 ---------- */
function attRows(){
  var overdue = pfOverdue(), blocked = pfBlocked(), over = pfOverloads(), risks = pfRisks(), nodes = pfNodes();
  var past = nodes.filter(function(n){ return n.past; });
  var due = nodes.filter(function(n){ return n.dueSoon; });
  function titles(list){ return list.slice(0, 2).map(function(t){ return t.title; }).join("、"); }
  var overdueDays = overdue.length ? Math.abs(dueState(overdue[0]).n || 0) : 0;
  var rows = [
    { kind:"overdue", group:"overdue", tone: overdue.length ? "danger" : "", title:"逾期工作项", count: overdue.length,
      sub: overdue.length ? titles(overdue) : "没有逾期工作项",
      note: overdue.length ? "最早 " + fmtShortMD(parseDate(overdue[0].dueDate)) + " · 最久 " + overdueDays + " 天" : "—" },
    { kind:"node-past", group:"node", tone: past.length ? "danger" : "", title:"交付节点已过期", count: past.length,
      sub: past.length ? past.slice(0, 2).map(function(n){ return n.title; }).join("、") : "没有已过期的交付节点",
      note: past.length ? "最早目标日 " + fmtShortMD(parseDate(past[0].day)) : "—" },
    { kind:"node-due", group:"node", tone: due.length ? "warn" : "", title:"7 天内要交付", count: due.length,
      sub: due.length ? due.slice(0, 2).map(function(n){ return n.title; }).join("、") : "未来 7 天没有要交付的节点",
      note: due.length ? "最早 " + fmtShortMD(parseDate(due[0].day)) : "—" },
    { kind:"workload", group:"workload", tone: over.length ? "warn" : "", title:"全周期超载成员", count: over.length,
      sub: over.length ? over.slice(0, 3).map(function(m){ return m.name; }).join("、") + (over.length > 3 ? " 等" : "") : "成员负载正常",
      note: over.length ? "最高 " + over[0].loadPct + "% · 剩余 " + fmtHours(over[0].remainingMinutes) : "—" },
    { kind:"blocked", group:"blocked", tone: blocked.length ? "warn" : "", title:"被阻塞工作项", count: blocked.length,
      sub: blocked.length ? titles(blocked) : "没有被阻塞工作项",
      note: blocked.length ? "分布在 " + countProjects(blocked) + " 个项目" : "—" },
    { kind:"risk", group:"risk", tone: risks.some(function(r){ return r.reviewOverdue; }) ? "danger" : (risks.length ? "warn" : ""), title:"未关闭风险", count: risks.length,
      sub: risks.length ? titles(risks) : "没有未关闭的风险",
      note: risks.length ? (risks.filter(function(r){ return r.high; }).length ? "高风险 " + risks.filter(function(r){ return r.high; }).length : "按复盘日期排") : "—" }
  ];
  return rows;
}
function countProjects(tasks){
  var map = {};
  tasks.forEach(function(t){ map[t.reqId] = 1; });
  return Object.keys(map).length;
}
function attentionHTML(){
  if(!cache) return "";
  var rows = attRows();
  var total = rows.reduce(function(s, r){ return s + r.count; }, 0);
  var groups = { all: total, overdue:0, node:0, workload:0, blocked:0, risk:0 };
  rows.forEach(function(r){ groups[r.group] += r.count; });
  var chips = [["all", "全部"], ["overdue", "逾期"], ["node", "交付"], ["workload", "超载"], ["blocked", "被阻塞"], ["risk", "风险"]]
    .map(function(c){
      return '<button class="pf-at-chip" type="button" data-pf-filter="' + c[0] + '" aria-pressed="' + (pfFilter === c[0]) + '">'
        + esc(c[1]) + ' <b>' + groups[c[0]] + '</b></button>';
    }).join("");
  var visible = rows.filter(function(r){ return pfFilter === "all" || r.group === pfFilter; });
  var body = visible.map(function(r){
    return '<div class="pf-at-row is-clickable" role="button" tabindex="0" data-pf-drill="' + r.kind + '" aria-label="' + esc(r.title) + '，查看明细">'
      + '<span class="pf-at-dot ' + r.tone + '" aria-hidden="true"></span>'
      + '<div class="pf-at-main"><span class="pf-at-title">' + esc(r.title) + '</span><span class="pf-at-sub">' + esc(r.sub) + '</span></div>'
      + '<span class="pf-at-count' + (r.count ? "" : " zero") + '">' + r.count + '</span>'
      + '<span class="pf-at-note">' + esc(r.note) + '</span>'
      + '<span class="pf-at-act"><span class="btn sm">查看明细</span></span>'
      + '</div>';
  }).join("");
  return '<section class="manager-panel" id="pfAttentionBox">'
    + '<div class="manager-panel-head"><b>关注清单</b><span>按逾期 → 交付 → 负载 → 被阻塞 → 风险排序；点行看明细，不在这里修改</span></div>'
    + '<div class="pf-at-tools">' + chips + '</div>'
    + '<div class="pf-at-head"><span></span><span>事项</span><span>数量</span><span>说明</span><span></span></div>'
    + (body || '<p class="pf-at-foot">该类型下没有事项。</p>')
    + '<p class="pf-at-foot">共 ' + total + ' 项关注：逾期 ' + groups.overdue + ' · 交付 ' + groups.node + ' · 超载 ' + groups.workload
      + ' · 被阻塞 ' + groups.blocked + ' · 风险 ' + groups.risk + '。交付节点取自版本与里程碑的目标日。</p>'
    + '</section>';
}
/* ---------- 交付时间线 ---------- */
function pfWeeks(){
  var start = mondayIso(pfToday());
  var weeks = [];
  for(var i = 0; i < pfSpan; i++){
    var from = shiftDays(start, i * 7), to = shiftDays(from, 6);
    weeks.push({ from:from, to:to, label:fmtShortMD(parseDate(from)) + "–" + fmtShortMD(parseDate(to)) });
  }
  return weeks;
}
function pfTimelineMeta(){
  var nodes = pfNodes();
  if(!pfKeyOnly) return nodes;
  return nodes.filter(function(n){ return n.type === "version" || n.keyMilestone; });
}
function pfHistoryWeeks(nodes){
  var monday = mondayIso(pfToday());
  var earliest = "";
  nodes.forEach(function(n){ if(n.past && (!earliest || n.day < earliest)) earliest = n.day; });
  if(!earliest) return 1;
  var weeks = Math.ceil(daysBetween(earliest, monday) / 7);
  return Math.max(1, Math.min(4, weeks));
}
function nodeOpenAttrs(n){
  return ' data-rm-type="' + esc(n.type) + '" data-rm-id="' + esc(n.id) + '" data-rm-req="' + esc(n.reqId || "") + '"';
}
function nodeTitleAttr(n){
  return esc((n.projectName || "") + " · " + n.title + " · 目标 " + n.day);
}
function timelineHTML(){
  if(!cache) return "";
  var nodes = pfTimelineMeta();
  var projects = pfSetProjects();
  var today = pfToday();
  var head = '<div class="manager-panel-head"><b>交付时间线</b><span>'
    + (roadmapCache ? "未来 " + pfSpan + " 周 · 版本与里程碑按目标日落位 · 共 " + nodes.length + " 个节点" : "加载中…")
    + '</span></div>';
  if(!roadmapCache){
    return '<section class="manager-panel" id="pfTimelineBox">' + head + '<p class="pf-tl-note">正在汇总版本与里程碑…</p></section>';
  }
  var tools = '<div class="pf-tl-tools">'
    + '<div class="seg mini"><button type="button" data-pf-rm="timeline" aria-pressed="' + (pfRmMode === "timeline") + '">时间轴</button>'
    + '<button type="button" data-pf-rm="weeks" aria-pressed="' + (pfRmMode === "weeks") + '">周列</button></div>'
    + '<div class="seg mini"><button type="button" data-pf-span="8" aria-pressed="' + (pfSpan === 8) + '">8 周</button>'
    + '<button type="button" data-pf-span="12" aria-pressed="' + (pfSpan === 12) + '">12 周</button></div>'
    + '<button class="pf-at-chip" type="button" data-pf-keyonly aria-pressed="' + pfKeyOnly + '">只看关键节点</button>'
    + '<span class="pf-spacer"></span>'
    + '<span class="pf-note">' + (pfRmMode === "timeline" ? "蓝线为今日；历史带只放已过目标日的节点" : "首列为已过期节点，按目标周依次排列") + '</span>'
    + '</div>';
  if(!nodes.length){
    return '<section class="manager-panel" id="pfTimelineBox">' + head + tools
      + '<p class="pf-tl-note">未来 ' + pfSpan + ' 周没有已排目标日的版本或里程碑；可以在版本页补目标日，里程碑在项目驾驶舱维护。</p></section>';
  }
  var body = pfRmMode === "weeks" ? tlWeeksHTML(nodes) : tlPlotHTML(nodes, projects, today);
  var legend = '<div class="pf-tl-legend">'
    + '<span><i class="lg-bar"></i>版本（宽度为计划周期）</span>'
    + '<span><i class="lg-bar over"></i>逾期未交付</span>'
    + '<span><i class="lg-ms"></i>关键里程碑</span>'
    + '<span><i class="lg-ms open"></i>里程碑</span>'
    + '<span><i class="lg-today"></i>今日</span>'
    + '</div>';
  return '<section class="manager-panel" id="pfTimelineBox">' + head + tools + body + legend + '</section>';
}
function tlPlotHTML(nodes, projects, today){
  var byReq = {};
  nodes.forEach(function(n){ (byReq[n.reqId] = byReq[n.reqId] || []).push(n); });
  var lanes = projects.filter(function(p){ return byReq[p.reqId] && byReq[p.reqId].length; });
  if(!lanes.length) return '<p class="pf-tl-note">当前范围内没有带目标日的交付节点。</p>';
  var hist = pfHistoryWeeks(nodes);
  var total = hist + pfSpan;
  var winFrom = shiftDays(mondayIso(today), -hist * 7);
  var spanDays = total * 7;
  function pct(day){
    var v = daysBetween(winFrom, day) * 100 / spanDays;
    return Math.max(0, Math.min(100, v));
  }
  var todayPct = hist * 100 / total;
  var weeks = pfWeeks();
  var headCells = '<div class="pf-tl-wk is-hist" style="grid-column:span ' + hist + '"><b>近 ' + hist + ' 周</b><span>'
    + fmtShortMD(parseDate(winFrom)) + "–" + fmtShortMD(parseDate(shiftDays(mondayIso(today), -1))) + '</span></div>'
    + weeks.map(function(w, i){
        return '<div class="pf-tl-wk' + (i === 0 ? " is-current" : "") + '"><b>' + (i === 0 ? "本周" : "第 " + (i + 1) + " 周") + '</b><span>' + esc(w.label) + '</span></div>';
      }).join("");
  var gridlines = "";
  for(var g = 1; g < total; g++) gridlines += '<span class="pf-tl-gl' + (g <= hist ? " hist" : "") + '" style="left:' + (g * 100 / total) + '%"></span>';
  var lanesHTML = lanes.map(function(p){
    var items = byReq[p.reqId].map(function(n){
      var end = pct(n.day);
      if(n.type === "version"){
        var start = n.startDate ? pct(isoDay(n.startDate)) : Math.max(0, end - 1.2);
        var width = Math.max(1.2, end - start);
        return { n:n, a:start, b:start + width, kind:"bar", width:width };
      }
      return { n:n, a:end, b:end + (pfSpan > 8 ? 1.6 : 2.4), kind:"ms" };
    }).sort(function(x, y){ return x.a - y.a; });
    var limits = [-1, -1];
    items.forEach(function(it){
      var row = it.a >= limits[0] ? 0 : (it.a >= limits[1] ? 1 : 0);
      limits[row] = it.b;
      it.row = row;
    });
    var plotted = items.map(function(it){
      var style = 'left:' + it.a + '%;';
      if(it.kind === "bar"){
        style += 'width:' + it.width + '%;';
        return '<div class="pf-tl-item" style="' + style + 'top:' + (it.row === 0 ? "30%" : "72%") + '">'
          + '<button class="pf-tl-bar' + (it.n.past ? " is-over" : "") + '" type="button"' + nodeOpenAttrs(it.n) + ' title="' + nodeTitleAttr(it.n) + '">'
          + '<i style="width:' + (Number(it.n.progressPct) || 0) + '%"></i>'
          + '<em>' + esc(it.n.title) + '</em><small>' + (Number(it.n.progressPct) || 0) + '%</small>'
          + '</button></div>';
      }
      return '<div class="pf-tl-item" style="' + style + 'top:' + (it.row === 0 ? "30%" : "72%") + '">'
        + '<button class="pf-tl-ms' + (it.n.keyMilestone ? " key" : "") + (it.n.past ? " over" : "") + '" type="button"' + nodeOpenAttrs(it.n) + ' title="' + nodeTitleAttr(it.n) + '" aria-label="' + nodeTitleAttr(it.n) + '"></button>'
        + '<span class="pf-tl-ms-label" style="left:10px">' + esc(it.n.title) + '</span></div>';
    }).join("");
    return '<div class="pf-tl-lane">'
      + '<div class="pf-tl-pname"><b title="' + esc(p.name) + '">' + esc(p.name) + '</b><span>' + (p.progressPct || 0) + '% · ' + byReq[p.reqId].length + ' 个节点</span></div>'
      + '<div class="pf-tl-track">' + gridlines + plotted
      + '<span class="pf-tl-today" style="left:' + todayPct + '%"></span>'
      + '</div></div>';
  }).join("");
  return '<div class="pf-tl-scroll"><div class="pf-tl-inner" style="--tl-label:148px">'
    + '<div class="pf-tl-head"><div class="pf-tl-head-label">项目 · ' + lanes.length + '</div>'
    + '<div class="pf-tl-weeks" style="grid-template-columns:repeat(' + total + ',1fr)">' + headCells + '</div></div>'
    + lanesHTML + '</div></div>'
    + '<p class="pf-tl-note">历史带按最早未交付节点回推，最多 4 周；条上的百分比是版本内已完成工作项占比。</p>';
}
function tlWeeksHTML(nodes){
  var weeks = pfWeeks();
  var past = nodes.filter(function(n){ return n.past; });
  function item(n){
    var kind = n.type === "version" ? "版本" : (n.keyMilestone ? "关键里程碑" : "里程碑");
    return '<button class="pf-wk-item' + (n.type === "milestone" ? " is-milestone" : "") + (n.past ? " is-over" : "") + '" type="button"' + nodeOpenAttrs(n) + ' title="' + nodeTitleAttr(n) + '">'
      + '<span class="pf-wk-kind">' + kind + (n.past ? " · 已逾期" : "") + '</span>'
      + '<b>' + esc(n.title) + '</b>'
      + '<small>' + esc(n.projectName || "未归属项目") + ' · ' + fmtShortMD(parseDate(n.day))
      + (n.type === "version" ? " · " + (Number(n.progressPct) || 0) + "%" : "") + '</small></button>';
  }
  var cols = "";
  if(past.length){
    cols += '<div class="pf-wk-col is-past"><div class="pf-wk-head"><b>已过期 · ' + past.length + '</b><span>目标日早于今天</span></div>'
      + '<div class="pf-wk-body">' + past.map(item).join("") + '</div></div>';
  }
  cols += weeks.map(function(w, i){
    var from = w.from, to = w.to;
    var rows = nodes.filter(function(n){ return !n.past && n.day >= from && n.day <= to; });
    return '<div class="pf-wk-col' + (i === 0 ? " is-current" : "") + '"><div class="pf-wk-head"><b>' + (i === 0 ? "本周" : "第 " + (i + 1) + " 周") + '</b><span>' + esc(w.label) + '</span></div>'
      + '<div class="pf-wk-body">' + (rows.length ? rows.map(item).join("") : '<p class="pf-wk-none">—</p>') + '</div></div>';
  }).join("");
  var colCount = weeks.length + (past.length ? 1 : 0);
  return '<div class="pf-wk-grid" style="grid-template-columns:repeat(' + colCount + ',minmax(150px,1fr))">' + cols + '</div>';
}
/* ---------- 项目区（卡片 / 列表沿用原结构） ---------- */
/* 跨项目汇总按项目集归组：与项目列表同一层级，未分组固定最后 */
function groupedBySet(projects){
  if(!projects.some(function(p){ return p.setId; })) return null;
  var buckets = {}, keys = [];
  projects.forEach(function(p){
    var k = p.setId || "";
    if(!buckets[k]){ buckets[k] = []; keys.push(k); }
    buckets[k].push(p);
  });
  keys.sort(function(a, b){
    if(!a) return 1;
    if(!b) return -1;
    return setSortOf(a) - setSortOf(b) || String(setNameById(a)).localeCompare(String(setNameById(b)), "zh-CN");
  });
  return keys.map(function(k){ return { key:k, name:k ? (setNameById(k) || "项目集") : "未分组", rows:buckets[k] }; });
}
function setObjById(id){
  if(!id) return null;
  var sets = rt.projectSets || [];
  for(var i = 0; i < sets.length; i++) if(sets[i].id === id) return sets[i];
  return null;
}
function setGroupSummary(rows){
  var total = 0, done = 0, overdue = 0, weighted = 0, attention = 0;
  rows.forEach(function(p){
    var t = Number(p.total) || 0;
    total += t;
    done += Number(p.done) || 0;
    overdue += Number(p.overdue) || 0;
    weighted += (Number(p.progressPct) || 0) * t;
    if(p.health && p.health !== "green") attention++;
  });
  return { total:total, done:done, overdue:overdue, attention:attention, pct: total ? Math.round(weighted / total) : 0 };
}
/* 卡片视图的集分组头：与项目列表同款集头，身份色只投到文件夹图标；
   汇总按工作项数加权，逾期 / 需关注一眼可见，不用逐张卡去数 */
function setGroupHeadHTML(group){
  var set = setObjById(group.key);
  var agg = setGroupSummary(group.rows);
  var color = set && /^#[0-9a-f]{6}$/i.test(String(set.color || "")) ? String(set.color) : "";
  return '<div class="req-set-head proj-set-head pf-set-group' + (group.key ? "" : " is-ungrouped") + '"' + (color ? ' style="--set:' + color + '"' : "") + '>'
    + '<span class="req-set-title"><span class="req-set-ico" aria-hidden="true">' + icon("folder", 14) + '</span><b>' + esc(group.name) + '</b></span>'
    + '<span class="req-set-meta">' + group.rows.length + ' 个项目 · ' + agg.total + ' 工作项 · ' + agg.done + ' 完成</span>'
    + (agg.overdue ? '<span class="risk-chip overdue">逾期 ' + agg.overdue + '</span>' : "")
    + (agg.attention ? '<span class="tag tag-warning">' + agg.attention + ' 需关注</span>' : "")
    + '<span class="progress mini req-set-progress" title="集内项目按工作项数加权的完成度"><span class="bar"><i style="width:' + agg.pct + '%"></i></span><span class="pv">' + agg.pct + '%</span></span>'
    + '</div>';
}
/* 项目负责人取项目列表里的负责人；portfolio 接口不带该字段，列表未加载时先留空 */
function pfOwnerName(p){
  var r = reqById(p.reqId);
  if(!r || !r.ownerUserId) return "";
  var hit = (rt.wsMembersCache || []).filter(function(m){ return m.userId === r.ownerUserId; })[0];
  return hit ? (hit.displayName || hit.username || "") : (r.ownerName || "");
}
function cardTrendHTML(p){
  var t = p && p.trend;
  if(!t) return "";
  var od = Number(t.overdueDelta) || 0, bd = Number(t.blockedDelta) || 0;
  function item(label, text, cls){
    return '<span class="pf-ct-item"><i>' + esc(label) + '</i><b class="' + cls + '">' + esc(text) + '</b></span>';
  }
  return '<div class="pf-card-trend" title="对比 7 天前' + (t.since ? "（" + esc(t.since) + "）" : "") + '">'
    + '<span class="pf-ct-label">较 7 天前</span>'
    + item("逾期", od ? trendSigned(od) : "持平", trendDeltaClass(od, "bad"))
    + item("阻塞", bd ? trendSigned(bd) : "持平", trendDeltaClass(bd, "warn"))
    + item("偏差", trendDeviationDeltaText(t.deviationDelta), trendDeviationDeltaClass(t.deviationDelta))
    + '</div>';
}
function projectCard(p, grouped){
  var owner = pfOwnerName(p);
  var empty = !Number(p.total);
  var displayName = p.status === "done" ? "已交付" : (p.status === "hold" ? "已搁置" : (empty ? "未开始" : ""));
  var healthName = empty ? (displayName || "未开始") : (p.health === "green" ? "正常" : (p.health === "red" ? "风险" : "需关注"));
  var tagCls = empty ? "ghost" : (p.health === "green" ? "tag-success" : (p.health === "red" ? "tag-danger" : "tag-warning"));
  var alerts = p.status === "done"
    ? '<div class="pf-card-alerts"><span>已交付</span><span>负载 0</span></div>'
    : '<div class="pf-card-alerts">'
      + (p.overdue ? '<b class="over">' + p.overdue + ' 逾期</b>' : '<span>无逾期</span>')
      + (p.overloadedMembers ? '<span>' + p.overloadedMembers + ' 人超载</span>'
        : (p.stagnantDays >= 7 && p.health !== "green" ? '<span>停滞 ' + p.stagnantDays + ' 天</span>' : '<span>负载正常</span>'))
      + '</div>';
  /* 环色按原型：常规与「需关注」都用主色，健康度转红（逾期与停滞叠加）才转橙，已交付用绿色 */
  var ringTone = (p.status === "done" || Number(p.progressPct) >= 100) ? "done"
    : (p.health === "red" ? "warn" : "normal");
  var main = empty
    ? '<div class="manager-project-main pf-card-main is-empty"><span class="pf-empty-ring" aria-hidden="true">' + icon("plus", 16) + '</span>'
      + '<div class="pf-card-cap"><b>暂无工作项</b><span>建工作项后显示完成度</span></div></div>'
    : '<div class="manager-project-main pf-card-main">'
      + '<button type="button" class="manager-ring ' + ringTone + '" style="--p:' + p.progressPct + '" data-project-drill="' + esc(p.reqId) + '" data-metric="all" title="查看该项目全部工作项" aria-label="' + esc(p.name) + ' 完成率 ' + p.progressPct + '%，查看工作项明细"></button>'
      + '<div class="pf-card-cap"><b>' + p.progressPct + '%</b><span>整体完成</span></div>'
      + alerts + '</div>';
  var stats = empty ? ""
    : '<div class="pf-card-stats">'
      + [["doing","进行中",p.doing],["backlog","待处理",p.backlog],["blocked","被阻塞",p.blocked],["done","完成",p.done]].map(function(x){
        return '<button type="button" data-project-drill="' + esc(p.reqId) + '" data-metric="' + x[0] + '" title="查看' + x[1] + '工作项">' + esc(x[1]) + ' ' + (Number(x[2]) || 0) + '</button>';
      }).join("") + '</div>';
  return '<article class="manager-project-card pf-card' + (empty ? " is-empty" : "") + '">'
    + '<div class="manager-project-head">'
    + '<button class="manager-project-name" type="button" data-open-project="' + esc(p.reqId) + '">' + esc(p.name) + '</button>'
    + '<span class="tag ' + tagCls + '">' + esc(healthName) + '</span>'
    + (!grouped && p.setId ? '<span class="tag ghost" title="所属项目集">' + esc(setNameById(p.setId) || "项目集") + '</span>' : '')
    + (owner ? '<span class="pf-card-owner" title="项目负责人">' + esc(owner) + '</span>' : '') + '</div>'
    + main + stats + (empty ? "" : cardTrendHTML(p)) + '</article>';
}
function statusName(st){
  return { active:"进行中", done:"已交付", hold:"已搁置" }[st] || st || "—";
}
/* 健康度徽标：0 工作项不算「正常」，已搁置不与健康度混排，避免把无人推进的项目当健康 */
function projectHealthMeta(p){
  if(!Number(p.total)){
    return { name: p.status === "hold" ? "已搁置" : (p.status === "done" ? "已交付" : "无工作项"), cls: "ghost" };
  }
  if(p.status === "hold") return { name: "已搁置", cls: "ghost" };
  if(p.health === "green") return { name: "正常", cls: "tag-success" };
  if(p.health === "red") return { name: "风险", cls: "tag-danger" };
  return { name: "需关注", cls: "tag-warning" };
}
function pfCell(p, key){
  if(key === "name"){
    return '<td><button class="manager-project-name" type="button" data-open-project="' + esc(p.reqId) + '" title="打开项目驾驶舱">' + esc(p.name) + '</button></td>';
  }
  if(key === "status") return '<td><span class="tag ghost">' + esc(statusName(p.status)) + '</span></td>';
  if(key === "health"){
    var hMeta = projectHealthMeta(p);
    return '<td><span class="tag ' + hMeta.cls + '">' + esc(hMeta.name) + '</span></td>';
  }
  if(key === "progress"){
    return '<td class="num"><span class="progress mini" style="min-width:70px"><span class="bar"><i style="width:' +
      Math.max(0, Math.min(100, p.progressPct || 0)) + '%"></i></span><span class="pv">' + (p.progressPct || 0) + '%</span></span></td>';
  }
  if(key === "weekWorkMinutes") return '<td class="num">' + fmtHours(p.weekWorkMinutes) + '</td>';
  if(key === "members"){
    return '<td><span class="manager-avatars">' + (p.members || []).slice(0, 4).map(function(name){ return avatarHTML(name, "sm"); }).join("") + '</span></td>';
  }
  if(key === "backlog" || key === "doing" || key === "done" || key === "overdue"){
    var v = p[key] || 0;
    var cls = (key === "overdue" && v) ? "over" : "";
    return '<td class="num"><button type="button" class="' + cls + '" style="font:inherit;color:inherit" data-project-drill="' + esc(p.reqId) + '" data-metric="' + key + '" title="查看工作项明细"><b>' + v + '</b></button></td>';
  }
  return '<td class="num">' + (p[key] === null || p[key] === undefined ? "—" : p[key]) + '</td>';
}
function projectTable(projects){
  var cols = listPrefs.columns("portfolio"), labels = listPrefs.labels("portfolio");
  var groups = pfSetId ? null : groupedBySet(projects);
  var body = groups
    ? groups.map(function(g){
        return '<tr class="pf-set-row"><td colspan="' + cols.length + '">' + esc(g.name) + ' · ' + g.rows.length + ' 个项目</td></tr>'
          + g.rows.map(function(p){ return '<tr>' + cols.map(function(key){ return pfCell(p, key); }).join("") + '</tr>'; }).join("");
      }).join("")
    : projects.map(function(p){
        return '<tr>' + cols.map(function(key){ return pfCell(p, key); }).join("") + '</tr>';
      }).join("");
  return '<section class="manager-panel"><div class="tbl-wrap"><table class="manager-tbl"><thead><tr>'
    + cols.map(function(key){ return '<th' + (["total","backlog","doing","done","overdue","blocked","progress","weekCompleted","weekWorkMinutes"].indexOf(key) !== -1 ? ' class="num"' : "") + '>' + esc(labels[key]) + '</th>'; }).join("")
    + '</tr></thead><tbody>' + body + '</tbody></table></div></section>';
}
function pfSetOptions(){
  var chosen = pfProjectId || ((pfSetId ? "set:" : "") + pfSetId);
  var opts = '<option value="all">全部项目</option>';
  (rt.projectSets || []).slice().sort(function(a, b){ return (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0); }).forEach(function(s){
    opts += '<option value="set:' + esc(s.id) + '"' + (chosen === "set:" + s.id ? " selected" : "") + '>项目集 · ' + esc(s.name) + '</option>';
  });
  return opts + projectOptionsHTML(projectRefsEnriched(pfProjects().map(function(p){ return { id:p.reqId, name:p.name }; })), chosen.indexOf("set:") === 0 ? "" : chosen);
}
function cardAreaHTML(projects){
  var groups = pfSetId ? null : groupedBySet(projects);
  if(!groups) return '<div class="manager-project-grid" id="portfolioProjects">' + projects.map(function(p){ return projectCard(p, pfScopeActive()); }).join("") + '</div>';
  return '<div class="pf-set-groups">' + groups.map(function(g){
    return '<section class="pf-set-block">' + setGroupHeadHTML(g)
      + '<div class="manager-project-grid">' + g.rows.map(function(p){ return projectCard(p, true); }).join("") + '</div></section>';
  }).join("") + '</div>';
}
function projectsHTML(projects){
  var mode = listPrefs.viewMode("portfolio");
  var seg = '<div class="seg mini">'
    + '<button type="button" data-pf-mode="card" aria-pressed="' + (mode === "card") + '">卡片</button>'
    + '<button type="button" data-pf-mode="table" aria-pressed="' + (mode === "table") + '">列表</button>'
    + '</div>'
    + '<button class="btn sm" type="button" id="btnPortfolioColumns"' + (mode === "table" ? "" : " hidden") + '>显示字段</button>';
  var empty = UI.emptyState({icon:"folder", title:pfMineOnly ? "没有你负责的项目" : "还没有项目", text:pfMineOnly ? "切回「全部可见」，或把项目负责人改成你。" : "先在空间里创建项目并归入工作项。"});
  return '<section class="pf-projects">'
    + '<div class="pf-viewbar"><select class="sel sm pf-scope" data-pf-set aria-label="选择项目范围">' + pfSetOptions() + '</select>'
    + '<div class="seg mini pf-mine-seg"><button type="button" data-pf-mine="all" aria-pressed="' + (!pfMineOnly) + '">全部可见</button>'
    + '<button type="button" data-pf-mine="mine" aria-pressed="' + pfMineOnly + '">我负责的</button></div>' + seg
    + (mode === "table" ? "" : '<div class="manager-legend"><span><i class="manager-light green"></i>正常</span><span><i class="manager-light orange"></i>有逾期或超载</span><span><i class="manager-light red"></i>逾期与停滞叠加</span></div>')
    + '<span class="pf-spacer" aria-hidden="true"></span>'
    + '<span class="pf-note">' + (mode === "table" ? "" : "风险按「逾期 / 停滞 / 超载」三项判定，文字与颜色同时给出") + '</span>'
    + fullscreenButtonHTML() + '</div>'
    + (mode === "table" ? (projects.length ? projectTable(projects) : empty) : (projects.length ? cardAreaHTML(projects) : empty))
    + '</section>';
}
/* 页头与项目列表同一套位置：标题 + pill、范围副标题、右侧三个动作 */
function syncPortfolioPageHead(){
  var setName = pfSetId ? (setNameById(pfSetId) || "项目集") : pfProjectId ? (reqNameById(pfProjectId) || "项目") : "组合概览";
  rt.portfolioSetName = pfSetId ? setName : "";
  var t = $("pageTitleText");
  if(t) t.textContent = setName;
  var pill = $("pagePill");
  if(pill){
    pill.hidden = false;
    pill.textContent = pfProjectId ? "项目" : pfSetId ? "项目集" : ((rt.projectSets || []).length + " 个集");
  }
  updateBrand();
  var sub = $("pageSub");
  if(sub && cache){
    var projects = pfSetProjects();
    var attention = projects.filter(function(p){ return p.health && p.health !== "green"; }).length;
    var overdue = scopedTasks().filter(function(t){ return dueState(t).kind === "over"; }).length;
    var nodes = pfNodes();
    var past = nodes.filter(function(n){ return n.past; }).length;
    var due = nodes.filter(function(n){ return n.dueSoon; }).length;
    sub.textContent = (projects.length ? projects.length + " 个项目 · " + (attention ? attention + " 个需关注" : "全部正常")
        : (pfMineOnly ? "没有你负责的项目" : "还没有项目"))
      + (pfMineOnly ? " · 只看我负责的" : "")
      + (projects.length ? " · 未完成 " + pfUndoneCount() + " 项（逾期 " + overdue + "）" : "")
      + (roadmapCache ? " · " + nodes.length + " 个交付节点（已过期 " + past + " · 7 天内 " + due + "）" : "")
      + " · 数据截至 " + fmtShortMD(parseDate(cache.today));
  }
  var acts = $("pageActions");
  if(acts){
    var html = (pfSetId ? '<button class="btn" type="button" data-pf-all>查看全部项目</button>' : "")
      + '<button class="btn" type="button" data-portfolio-export>导出周报</button>'
      + (roleReadOnly() ? '' : '<button class="btn primary" type="button" data-pf-new>新建项目</button>');
    if(acts.dataset.pfActs !== html){
      acts.dataset.pfActs = html;
      acts.innerHTML = html;
    }
    acts.hidden = false;
  }
  var nw = $("newWrap");
  if(nw) nw.hidden = true;
}
function renderPortfolio(){
  if(!cache) return;
  var projects = pfSetProjects();
  syncPortfolioPageHead();
  $("portfolioBody").innerHTML = '<div id="pfVerdict">' + verdictHTML() + '</div>'
    + '<div id="pfAttention">' + attentionHTML() + '</div>'
    + '<div id="pfTimeline">' + timelineHTML() + '</div>'
    + projectsHTML(projects);
  var scope = $("portfolioBody").querySelector("[data-pf-set]");
  if(scope) mountSingleScope(scope, {
    allValue:"all", setPrefix:"set:", projects:function(){
      return pfProjects().map(function(p){ return { id:p.reqId, name:p.name, setId:reqSetId(p.reqId) }; });
    }
  });
}
/* ---------- 导出 ---------- */
function exportPortfolio(){
  if(!cache) return;
  var projects = pfSetProjects();
  var setName = pfProjectId ? (reqNameById(pfProjectId) || "项目") : pfSetId ? (setNameById(pfSetId) || "项目集") : "全部项目";
  var rows = [["项目周报 · " + setName, cache.today], [], ["项目","状态","健康度","总工作项","待处理","进行中","执行结束","已完成","逾期","被阻塞","完成率","近 7 天完成","近 7 天工时(分钟)","预估(分钟)","实际(分钟)","超载人数","连续无完成天数"]];
  projects.forEach(function(p){
    rows.push([p.name,p.status,p.health,p.total,p.backlog,p.doing,p.ended || 0,p.done,p.overdue,p.blocked,p.progressPct + "%",p.weekCompleted,p.weekWorkMinutes,p.estimateMinutes,p.actualMinutes,p.overloadedMembers,p.stagnantDays]);
  });
  var overdue = pfOverdue(), blocked = pfBlocked(), over = pfOverloads(), risks = pfRisks(), nodes = pfNodes();
  var past = nodes.filter(function(n){ return n.past; }), due = nodes.filter(function(n){ return n.dueSoon; });
  rows.push([], ["关注汇总", "数量"], ["逾期工作项", overdue.length], ["被阻塞", blocked.length],
    ["超载成员（按人去重）", over.length], ["交付节点已过期", past.length], ["7 天内交付节点", due.length], ["未关闭风险", risks.length],
    ["近 7 天完成", pfWeekDone()], ["前 7 天完成", pfWeekDonePrev()], ["近 7 天工时(小时)", fmtHours(pfWeekMinutes())]);
  var trend = pfTrend();
  if(trend){
    rows.push(["逾期较 7 天前(当前/7天前)", trend.overdueNow + " / " + trend.overduePrev],
      ["被阻塞较 7 天前(当前/7天前)", trend.blockedNow + " / " + trend.blockedPrev],
      ["工时偏差较前 7 天(当前/前7天)", "当前 " + fmtDeviationPct(trend.deviationPctNow) + " / 前 7 天 " + fmtDeviationPct(trend.deviationPctPrev) + "（" + trendDeviationDeltaText(trend.deviationDelta) + "）"]);
  }
  if(over.length){
    rows.push([], ["超载成员", "涉及项目", "最高负载", "剩余工时(小时)"]);
    over.forEach(function(m){ rows.push([m.name, m.projects.map(function(x){ return x.name + " " + x.loadPct + "%"; }).join(" / "), m.loadPct + "%", fmtHours(m.remainingMinutes)]); });
  }
  if(risks.length){
    rows.push([], ["风险登记", "概率 × 影响"], ["标题","项目","概率","影响","负责人","复盘日期","状态"]);
    risks.forEach(function(r){
      rows.push([r.title, r.projectName || "", r.probability, r.impact, r.ownerName || "", r.reviewDate || "", r.status]);
    });
  }
  if(roadmapCache){
    rows.push([], ["交付时间线", roadmapCache.from + " ~ " + roadmapCache.to], ["类型","名称","项目","目标日","状态","逾期"]);
    nodes.forEach(function(e){
      rows.push([e.type === "version" ? "版本" : "里程碑", e.title, e.projectName || "", e.day || "",
        e.status, e.past ? "是" : ""]);
    });
  }
  downloadCsv("项目周报-" + setName + "-" + cache.today + ".csv", rows);
  toast("已导出项目周报", "fs");
}
/* ---------- 下钻 ---------- */
function openSheet(title, desc, bodyHTML, wire){
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.__uiOnClose = function(){ setTimeout(function(){ layer.remove(); }, 0); };
  layer.innerHTML = '<div class="sheet manager-drill-sheet"><div class="sheet-head"><div style="flex:1;min-width:0">'
    + '<h2>' + esc(title) + '</h2><div class="desc">' + esc(desc) + '</div></div>'
    + '<button class="icon-btn sm" type="button" data-pf-close aria-label="关闭">' + icon("close", 15) + '</button></div>'
    + '<div class="sheet-body">' + bodyHTML + '</div></div>';
  document.body.appendChild(layer);
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-pf-close]")){ UI.closeModal(layer); return; }
    if(wire) wire(e, layer);
  });
  UI.openModal(layer);
  return layer;
}
function openNodeEntry(type, id, reqId){
  if(type === "version"){
    loadView("version").then(function(m){ m.openVersionDetail(reqId, id); });
  }else{
    API.get("/api/milestones/" + encodeURIComponent(id)).then(function(ms){
      openMilestoneDetail(ms, { canWrite:false });
    }).catch(function(ex){ toast(ex.message || "打开里程碑失败", "bad"); });
  }
}
function openNodesSheet(title, list, desc){
  var rows = list.map(function(n){
    var kind = n.type === "version" ? "版本" : (n.keyMilestone ? "关键里程碑" : "里程碑");
    var state = n.past ? '<span class="risk-chip overdue">逾期 ' + daysBetween(n.day, pfToday()) + ' 天</span>'
      : (n.dueSoon ? '<span class="tag tag-warning">7 天内</span>' : '<span class="tag ghost">' + esc(kind) + '</span>');
    return '<tr data-node-idx="' + esc(n.type + "|" + n.id + "|" + (n.reqId || "")) + '" title="打开详情">'
      + '<td><b>' + esc(n.title) + '</b><div class="pf-drill-sub">' + esc(kind) + (n.type === "version" ? " · 进度 " + (Number(n.progressPct) || 0) + "%" : "") + '</div></td>'
      + '<td>' + esc(n.projectName || "未归属项目") + '</td>'
      + '<td class="num">' + esc(fmtShortMD(parseDate(n.day))) + '</td>'
      + '<td>' + state + '</td></tr>';
  }).join("");
  var body = '<div class="tbl-wrap"><table class="manager-tbl pf-drill-tbl"><thead><tr><th>节点</th><th>项目</th><th class="num">目标日</th><th>状态</th></tr></thead><tbody>'
    + (rows || '<tr><td colspan="4" class="manager-empty-cell">该口径下暂无交付节点</td></tr>') + '</tbody></table></div>';
  openSheet(title + " · " + list.length, desc, body, function(e){
    var tr = e.target.closest("[data-node-idx]");
    if(!tr) return;
    var parts = tr.dataset.nodeIdx.split("|");
    openNodeEntry(parts[0], parts[1], parts[2]);
  });
}
function openOverloadSheet(){
  var list = pfOverloads();
  var rows = list.map(function(m){
    return '<tr><td>' + avatarHTML(m.name, "sm") + esc(m.name) + '</td>'
      + '<td>' + m.projects.map(function(p){ return esc(p.name) + " <b>" + p.loadPct + "%</b>"; }).join(" · ") + '</td>'
      + '<td class="num">' + m.loadPct + '%</td>'
      + '<td class="num">' + fmtHours(m.remainingMinutes) + '</td>'
      + '<td class="num">' + m.taskCount + '</td></tr>';
  }).join("");
  var body = '<div class="tbl-wrap"><table class="manager-tbl pf-drill-tbl"><thead><tr><th>成员</th><th>涉及项目（项目内负载）</th><th class="num">最高负载</th><th class="num">剩余</th><th class="num">在途</th></tr></thead><tbody>'
    + (rows || '<tr><td colspan="5" class="manager-empty-cell">没有超载成员</td></tr>') + '</tbody></table></div>'
    + '<div class="pf-ai-foot"><span class="pf-spacer"></span>'
    + '<button class="btn sm" type="button" data-pf-goto-workload>进入成员负载调整' + icon("stats", 13) + '</button></div>'
    + '<p class="pf-at-foot">全周期负载 = 未完成工时 ÷ 到各自最晚截止日的可用产能；同一人在多个项目超载这里只算 1 人。</p>';
  openSheet("全周期超载成员 · " + list.length, "按人去重；点下方按钮进入成员负载做调整", body, function(e){
    if(e.target.closest("[data-pf-goto-workload]")) showView("workload");
  });
}
function openRiskSheet(){
  var list = pfRisks();
  var rows = list.map(function(r){
    return '<tr data-risk-id="' + esc(r.id) + '" data-risk-req="' + esc(r.reqId || "") + '" title="打开风险登记">'
      + '<td><b>' + esc(r.title) + '</b>' + (r.reviewOverdue ? ' <span class="risk-chip overdue">复盘逾期</span>' : "") + '</td>'
      + '<td>' + esc(r.projectName || "未归属项目") + '</td>'
      + '<td>' + esc((r.probability || "—") + " × " + (r.impact || "—")) + '</td>'
      + '<td class="num">' + esc(r.reviewDate ? fmtShortMD(parseDate(r.reviewDate)) : "—") + '</td>'
      + '<td>' + esc(r.status === "monitoring" ? "跟进中" : "待处理") + '</td></tr>';
  }).join("");
  var body = '<div class="tbl-wrap"><table class="manager-tbl pf-drill-tbl"><thead><tr><th>风险</th><th>项目</th><th>概率 × 影响</th><th class="num">复盘日</th><th>状态</th></tr></thead><tbody>'
    + (rows || '<tr><td colspan="5" class="manager-empty-cell">没有未关闭的风险</td></tr>') + '</tbody></table></div>';
  openSheet("未关闭风险 · " + list.length, "按高风险与复盘逾期优先排序；点行进入风险登记", body, function(e){
    var tr = e.target.closest("[data-risk-id]");
    if(!tr) return;
    rt.riskRegisterReqId = tr.dataset.riskReq || "";
    rt.riskOpenRiskId = tr.dataset.riskId;
    showView("riskregister");
  });
}
function openDrill(kind){
  if(kind === "overdue"){
    var overdue = pfOverdue();
    openTaskTable("逾期工作项 · " + overdue.length, overdue, "按截止日从早到晚 · 点工作项行打开详情");
  }else if(kind === "blocked"){
    var blocked = pfBlocked();
    openTaskTable("被阻塞工作项 · " + blocked.length, blocked, "仍处于被阻塞状态 · 点工作项行打开详情");
  }else if(kind === "node-past"){
    openNodesSheet("已过期交付节点", pfNodes().filter(function(n){ return n.past; }), "目标日已过、仍未发布 / 未达成");
  }else if(kind === "node-due"){
    openNodesSheet("7 天内要交付", pfNodes().filter(function(n){ return n.dueSoon; }), "未来 7 天内目标日的版本与里程碑");
  }else if(kind === "workload"){
    openOverloadSheet();
  }else if(kind === "risk"){
    openRiskSheet();
  }else if(kind === "week"){
    var from = shiftDays(pfToday(), -6);
    var rows = scopedTasks().filter(function(t){
      return t.boardColumn === "done" && t.completedAt && isoDay(t.completedAt) >= from;
    });
    openTaskTable("近 7 天完成 · " + rows.length, rows, "按完成时间倒序 · 点工作项行打开详情");
  }
}
/* ---------- AI 分析 ---------- */
function aiKey(){
  return [window.CURRENT_WORKSPACE || "", pfSetId || "", pfMineOnly ? 1 : 0, pfSpan, pfAiInstruction].join("#");
}
function aiReportHTML(text){
  return String(text || "").split("\n").map(function(line){
    var m = /^#{1,3}\s+(.*)$/.exec(line.trim());
    if(m) return '<span class="rp-h">' + esc(m[1]) + '</span>';
    return line.trim() ? '<p>' + esc(line) + '</p>' : "";
  }).join("");
}
function aiUsageText(u){
  if(!u) return "";
  var who = u.sourceLabel ? u.sourceLabel + " · " : "";
  return who + (u.model || "模型") + " · " + (u.totalTokens || 0) + " tokens";
}
function openAiSheet(){
  var body = '<div class="pf-ai-req" id="pfAiReq"></div>'
    + '<div class="pf-ai-meta" id="pfAiMeta"></div><div class="pf-ai-body" id="pfAiBody"></div>'
    + '<div class="pf-ai-foot"><span class="pf-spacer"></span>'
    + '<button class="btn sm" type="button" data-pf-ai-copy hidden>' + icon("copy", 13) + ' 复制</button>'
    + '<button class="btn sm primary" type="button" data-pf-ai-run>' + icon("ai", 13) + ' 生成分析</button></div>';
  var layer = openSheet("组合 AI 分析 · 近 7 天", "只读：模型只引用服务端算好的数字，不改任何数据", body, function(e){
    if(e.target.closest("[data-pf-ai-run]")) aiRun(layer);
    if(e.target.closest("[data-pf-ai-copy]")){
      var hit = aiCache[aiKey()];
      if(hit && hit.report) copyToClipboard(hit.report, "已复制 AI 分析");
    }
  });
  var reqRoot = layer.querySelector("#pfAiReq");
  reqRoot.innerHTML = aiReqBoxHTML(pfAiInstruction, {
    chips:["结论更短，只留关键决定", "风险写得具体一点", "建议动作落到人", "突出交付节点风险"],
    hint:"只调整结构与侧重 · 留空直接生成",
    placeholder:"例如：结论更短；风险按项目写清楚",
    goLabel:"按要求生成"
  });
  bindAiReq(reqRoot, function(){ aiRun(layer); });
  var cached = aiCache[aiKey()];
  if(cached) renderAi(layer, cached); else aiRun(layer);
}
function renderAi(layer, r){
  var body = layer.querySelector("#pfAiBody");
  var meta = layer.querySelector("#pfAiMeta");
  var copy = layer.querySelector("[data-pf-ai-copy]");
  var run = layer.querySelector("[data-pf-ai-run]");
  if(!body) return;
  body.innerHTML = aiReportHTML(r.report);
  var s = r.source || {};
  meta.textContent = "基于 " + (s.projects || 0) + " 个项目 · 未完成 " + (s.undone || 0) + " 项 · 逾期 " + (s.overdue || 0)
    + " · 交付节点 " + (s.nodes || 0) + "（已过期 " + (s.overdueNodes || 0) + "）· 超载 " + (s.overloaded || 0) + " 人"
    + (s.truncated ? " · 明细有截断" : "") + " · " + aiUsageText(r.usage);
  if(copy) copy.hidden = false;
  if(run) run.innerHTML = icon("refresh", 13) + " 重新生成";
  var go = layer.querySelector("#pfAiReq [data-ai-req-go]");
  if(go) go.textContent = "重新生成";
  run.disabled = false;
}
function aiRun(layer){
  if(aiBusy) return;
  var body = layer.querySelector("#pfAiBody"), meta = layer.querySelector("#pfAiMeta");
  var run = layer.querySelector("[data-pf-ai-run]"), copy = layer.querySelector("[data-pf-ai-copy]");
  var requirement = aiReqValue(layer.querySelector("#pfAiReq"));
  pfAiInstruction = requirement;
  var key = aiKey();
  var payload = { weeks: pfSpan };
  if(requirement) payload.instruction = requirement;
  aiBusy = true;
  run.disabled = true;
  run.innerHTML = icon("refresh", 13) + " 生成中…";
  if(copy) copy.hidden = true;
  body.innerHTML = '<div class="pf-ai-empty">正在汇总组合数据并生成分析…</div>' + UI.skeletonRows(4);
  var startedAt = Date.now();
  function tick(){
    var sec = Math.floor((Date.now() - startedAt) / 1000);
    meta.textContent = sec < 1 ? "正在分析…（通常需要 10–30 秒）" : "正在分析…已等待 " + sec + " 秒，通常需要 10–30 秒";
  }
  tick();
  if(aiTimer) clearInterval(aiTimer);
  aiTimer = setInterval(tick, 1000);
  API.post("/api/ai/portfolio/summary", payload).then(function(r){
    aiCache[key] = r;
    if(layer.isConnected) renderAi(layer, r);
  }).catch(function(ex){
    if(!layer.isConnected) return;
    body.innerHTML = '<div class="pf-ai-err">' + esc(ex.message || "生成失败，请重试") + '</div>'
      + '<p class="pf-ai-empty">若提示 AI 配置不完整，请到「个人设置 → AI 设置」填好模型与 API Key。</p>';
    meta.textContent = "";
    run.disabled = false;
    run.innerHTML = icon("ai", 13) + " 重新生成";
  }).then(function(){
    aiBusy = false;
    if(aiTimer){ clearInterval(aiTimer); aiTimer = null; }
  });
}
/* ---------- 事件 ---------- */
function onClick(e){
  var mine = e.target.closest("[data-pf-mine]");
  if(mine){
    var only = mine.dataset.pfMine === "mine";
    if(only === pfMineOnly) return;
    pfMineOnly = only;
    if(cache) renderPortfolio();
    return;
  }
  var filter = e.target.closest("[data-pf-filter]");
  if(filter){
    pfFilter = filter.dataset.pfFilter || "all";
    paintVerdictAndAttention();
    return;
  }
  if(e.target.closest("[data-pf-ai]")){ openAiSheet(); return; }
  var rmMode = e.target.closest("[data-pf-rm]");
  if(rmMode){
    var m = rmMode.dataset.pfRm;
    if(m === pfRmMode) return;
    pfRmMode = m;
    paintTimeline();
    return;
  }
  var span = e.target.closest("[data-pf-span]");
  if(span){
    var n = Number(span.dataset.pfSpan) || 8;
    if(n === pfSpan) return;
    pfSpan = n;
    paintTimeline();
    loadRoadmap(pfSpan);
    return;
  }
  var keyOnly = e.target.closest("[data-pf-keyonly]");
  if(keyOnly){
    pfKeyOnly = !pfKeyOnly;
    paintTimeline();
    return;
  }
  if(e.target.closest("[data-pf-week]")){ showView("workload"); return; }
  var drill = e.target.closest("[data-pf-drill]");
  if(drill){ openDrill(drill.dataset.pfDrill); return; }
  var rm = e.target.closest("[data-rm-type]");
  if(rm){ openNodeEntry(rm.dataset.rmType, rm.dataset.rmId, rm.dataset.rmReq); return; }
  var pfMode = e.target.closest("[data-pf-mode]");
  if(pfMode){
    var mode = pfMode.dataset.pfMode;
    if(mode === listPrefs.viewMode("portfolio")) return;
    listPrefs.setViewMode("portfolio", mode).then(function(){ renderPortfolio(); })
      .catch(function(ex){ toast(ex.message || "切换失败", "bad"); });
    return;
  }
  if(e.target.closest("#btnPortfolioColumns")){
    listPrefs.openColumnSettings("portfolio", renderPortfolio);
    return;
  }
  if(e.target.closest("[data-empty-action]")){ loadPortfolio(); return; }
  var open = e.target.closest("[data-open-project]");
  if(open){ showProjectCockpit(open.dataset.openProject); return; }
  var prodDrill = e.target.closest("[data-project-drill]");
  if(prodDrill){
    var p = pfSetProjects().filter(function(x){ return x.reqId === prodDrill.dataset.projectDrill; })[0];
    var metric = prodDrill.dataset.metric;
    var names = {all:"全部工作项",backlog:"待处理",doing:"进行中",ended:"执行结束",done:"已完成",blocked:"被阻塞",overdue:"逾期"};
    openTaskTable((p ? p.name : "项目") + " · " + names[metric], tasksFor(prodDrill.dataset.projectDrill, metric));
    return;
  }
}
if($("portfolioBody")) $("portfolioBody").addEventListener("click", onClick);
/* 行是 div[role=button]，补键盘回车 / 空格 */
if($("portfolioBody")) $("portfolioBody").addEventListener("keydown", function(e){
  if(e.key !== "Enter" && e.key !== " ") return;
  var row = e.target.closest("[data-pf-drill]");
  if(!row) return;
  e.preventDefault();
  openDrill(row.dataset.pfDrill);
});
/* 页头动作在 router 的公共容器里，切页会清空内容，监听留在容器上 */
if($("pageActions")) $("pageActions").addEventListener("click", function(e){
  if(e.target.closest("[data-pf-new]")){
    showView("projects").then(function(){ return loadView("projects"); }).then(function(m){ m.openProjectDialog(null); });
    return;
  }
  if(e.target.closest("[data-pf-all]")){
    pfSetId = "";
    if(cache) renderPortfolio();
    else loadPortfolio();
    return;
  }
  if(e.target.closest("[data-portfolio-export]")){ exportPortfolio(); }
});
if($("portfolioBody")) $("portfolioBody").addEventListener("change", function(e){
  var sel = e.target.closest("[data-pf-set]");
  if(!sel) return;
  var scope = sel.value || "all";
  pfSetId = scope.indexOf("set:") === 0 ? scope.slice(4) : "";
  pfProjectId = scope !== "all" && !pfSetId ? scope : "";
  pfFilter = "all";
  syncPortfolioPageHead();
  if(cache) renderPortfolio();
});
if($("portfolioBody")) $("portfolioBody").addEventListener("click", function(e){
  var sel = e.target.closest("[data-scope-trigger]");
  if(sel && sel.parentNode){
    var native = sel.parentNode.querySelector("[data-pf-set]");
    if(native && !native.__scopeMounted) mountSingleScope(native, {
      allValue:"all", setPrefix:"set:", projects:function(){
        return pfProjects().map(function(p){ return { id:p.reqId, name:p.name, setId:reqSetId(p.reqId) }; });
      }
    });
  }
});
/* 项目集与项目列表并行加载：若本页先渲染，集名 / 身份色取不到，等列表落地后再补一次 */
window.addEventListener("ds:reqs-loaded", function(){
  if(document.body.dataset.view !== "portfolio" || !cache) return;
  renderPortfolio();
});

/* 助手桥：组合概览页的「分析」诉求直接打开本页 AI 分析浮层 */
function openPortfolioAi(){
  openAiSheet();
}

export { enterPortfolioView, loadPortfolio, openPortfolioAi };