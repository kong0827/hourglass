/* views/release-feed · 只读发布记录（#/release-feed）
   回答「最近发布了什么」：按天汇总近 N 天成功的生产发布，带需求摘要与交付报告入口。
   复用跨项目版本清单与版本发布记录接口，不额外维护一套发布事实。 */

import { API } from "../core/api.js";
import { showView } from "../core/router.js";
import { rt } from "../core/state.js";
import { UI, esc, toast } from "../core/ui.js";
import { fmtReleaseTime, releaseNoText } from "../lib/format.js";
import { loadReqs } from "./board.js";

var host = null, seq = 0, loading = false;
var versions = [], feed = [], loaded = false;
var state = { days:30, project:"all", q:"" };
var RANGES = [[7, "近 7 天"], [30, "近 30 天"], [90, "近 90 天"]];
var OP = { deploy:"发布", publish:"发布", redeploy:"重部署" };

function pad2(n){ return (n < 10 ? "0" : "") + n; }
function parseTime(s){
  if(!s) return 0;
  var d = new Date(s);
  return isNaN(d.getTime()) ? 0 : d.getTime();
}
function projectById(id){
  for(var i = 0; i < (rt.reqList || []).length; i++) if(rt.reqList[i].id === id) return rt.reqList[i];
  return null;
}
function projectName(id){
  var p = projectById(id);
  return (p && p.name) || id || "";
}
function projectOptions(){
  var seen = {}, out = [];
  versions.forEach(function(v){
    ((v.coverageProjects && v.coverageProjects.length) ? v.coverageProjects : [{ projectId:v.reqId, projectName:v.projectName }])
      .forEach(function(c){
        var id = c.projectId || c.id;
        if(!id || seen[id]) return;
        seen[id] = 1;
        out.push({ id:id, name:c.projectName || projectName(id) });
      });
  });
  (rt.reqList || []).forEach(function(p){
    if(!p || p.archivedAt || p.containerKind || seen[p.id]) return;
    seen[p.id] = 1;
    out.push({ id:p.id, name:p.name || p.id });
  });
  return out.sort(function(a, b){ return String(a.name).localeCompare(String(b.name), "zh-Hans-CN"); });
}
function demandKey(d){
  return d.demandId || d.demandNo || d.demandTitle || "";
}
function demandsOf(items){
  var seen = {}, out = [];
  (items || []).forEach(function(i){
    var key = demandKey(i);
    if(!key || seen[key]) return;
    seen[key] = 1;
    out.push({ id:i.demandId || "", title:i.demandTitle || (i.demandNo ? "需求 " + i.demandNo : "未命名需求") });
  });
  return out;
}
function feedRowOf(v, r){
  if(!r || r.environment !== "production" || r.result !== "success") return null;
  var op = r.operation || "deploy";
  if(op !== "deploy" && op !== "redeploy" && op !== "publish") return null;
  var at = r.occurredAt || r.recordedAt;
  var ts = parseTime(at);
  /* 一次拉满 90 天，时间范围切换在本地过滤，不再重复请求 */
  if(!ts || ts < Date.now() - 90 * 86400000) return null;
  var ids = (r.releaseProjectIds && r.releaseProjectIds.length) ? r.releaseProjectIds : (v.reqId ? [v.reqId] : []);
  var names = ids.map(projectName).filter(Boolean);
  if(!names.length){
    names = ((v.coverageProjects || []).map(function(c){ return c.projectName || projectName(c.projectId); })).filter(Boolean);
  }
  if(!names.length && v.projectName) names = [v.projectName];
  return {
    record:r, version:v, at:at, ts:ts, op:op, projectIds:ids, names:names,
    demands:demandsOf(r.items)
  };
}
function filteredFeed(){
  var q = state.q.trim().toLowerCase();
  var cutoff = Date.now() - state.days * 86400000;
  return feed.filter(function(row){
    if(row.ts < cutoff) return false;
    if(state.project !== "all" && row.projectIds.indexOf(state.project) < 0) return false;
    if(!q) return true;
    var text = [releaseNoText(row.record.releaseNo), row.version.versionName, row.version.projectName,
      row.names.join(" "), row.demands.map(function(d){ return d.title; }).join(" "),
      row.record.executorName || ""].join(" ").toLowerCase();
    return text.indexOf(q) >= 0;
  });
}
function summaryHTML(rows){
  var verIds = {}, demandIds = {}, projIds = {};
  rows.forEach(function(row){
    verIds[row.version.versionId] = 1;
    row.projectIds.forEach(function(id){ projIds[id] = 1; });
    row.demands.forEach(function(d){ demandIds[d.id || d.title] = 1; });
  });
  return '近 ' + state.days + ' 天 · <b>' + rows.length + '</b> 次生产发布 · <b>'
    + Object.keys(verIds).length + '</b> 个版本 · <b>' + Object.keys(demandIds).length
    + '</b> 条需求 · <b>' + Object.keys(projIds).length + '</b> 个项目';
}

/* ---------- 渲染 ---------- */

function dayKey(s){
  var d = new Date(s);
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}
function dayLabel(key){
  var parts = key.split("-");
  return parts.length === 3 ? parts[1] + "-" + parts[2] : key;
}
function weekday(key){
  var d = new Date(key + "T00:00:00");
  return isNaN(d.getTime()) ? "" : ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()];
}
function timeHM(s){
  var d = new Date(s);
  return isNaN(d.getTime()) ? "" : pad2(d.getHours()) + ":" + pad2(d.getMinutes());
}
function rowHTML(row){
  var r = row.record, v = row.version;
  var no = releaseNoText(r.releaseNo) || ("REL-" + String(r.id || "").slice(-6));
  var demands = row.demands;
  var demandHTML = demands.length
    ? '<span class="rf-demand-n">' + demands.length + ' 条需求</span><span class="rf-demand-t">'
      + esc(demands.slice(0, 2).map(function(d){ return d.title; }).join("、"))
      + (demands.length > 2 ? " 等" : "") + '</span>'
    : '<span class="rf-demand-n muted">未登记上线需求</span>';
  return '<article class="rf-row">'
    + '<div class="rf-time mono">' + esc(timeHM(row.at)) + '</div>'
    + '<div class="rf-main">'
    + '<div class="rf-title"><button class="link-btn rf-vname" type="button" data-rf-version="' + esc(v.versionId) + '" title="打开版本详情">'
      + esc(v.versionName || "未命名版本") + '</button>'
      + '<span class="tag tag-success">生产成功</span>'
      + '<span class="rf-op">' + esc(OP[row.op] || "发布") + '</span></div>'
    + '<div class="rf-meta"><span class="mono">' + esc(no) + '</span>'
      + (r.executorName ? '<span>执行人 ' + esc(r.executorName) + '</span>' : "")
      + (row.names.length ? '<span class="rf-projects" title="' + esc(row.names.join("、")) + '">' + esc(row.names.slice(0, 3).join("、"))
        + (row.names.length > 3 ? " +" + (row.names.length - 3) : "") + '</span>' : "")
      + '</div>'
    + '<div class="rf-demands">' + demandHTML + '</div>'
    + '</div>'
    + '<div class="rf-acts">'
    + '<button class="btn sm soft" type="button" data-rf-delivery="' + esc(v.versionId) + '" data-rf-release="' + esc(r.id) + '">交付报告</button>'
    + '<button class="btn sm ghost" type="button" data-rf-version="' + esc(v.versionId) + '">版本</button>'
    + '</div></article>';
}
function feedHTML(rows){
  if(!rows.length){
    if(!versions.length){
      return '<div class="rf-empty-state"><b>还没有可看的版本</b><p>先在项目集里新建版本并记录一次生产发布，这里会按天汇总。</p>'
        + '<div class="rf-empty-state-acts"><button class="btn sm primary" type="button" data-rf-overview>打开版本总览</button></div></div>';
    }
    if(!feed.some(function(row){ return row.ts >= Date.now() - state.days * 86400000; })){
      return '<div class="rf-empty-state"><b>近 ' + state.days + ' 天没有成功的生产发布</b>'
        + '<p>换一个更长的时间范围，或去版本总览看看待发布的版本。</p>'
        + '<div class="rf-empty-state-acts"><button class="btn sm" type="button" data-rf-days="90">看近 90 天</button>'
        + '<button class="btn sm" type="button" data-rf-record>记录一次发布</button>'
        + '<button class="btn sm ghost" type="button" data-rf-overview>版本总览</button></div></div>';
    }
    return '<div class="rf-empty-state"><b>没有匹配的发布</b><p>调整项目或搜索词后重试。</p>'
      + '<div class="rf-empty-state-acts"><button class="btn sm" type="button" data-rf-reset>清除筛选</button></div></div>';
  }
  var groups = [], byKey = {};
  rows.forEach(function(row){
    var key = dayKey(row.at);
    if(!byKey[key]){ byKey[key] = []; groups.push(key); }
    byKey[key].push(row);
  });
  return groups.map(function(key){
    var list = byKey[key].sort(function(a, b){ return b.ts - a.ts; });
    return '<section class="rf-day">'
      + '<div class="rf-day-side"><b>' + esc(dayLabel(key)) + '</b><span>' + esc(weekday(key)) + '</span><em>' + list.length + ' 次</em></div>'
      + '<div class="rf-day-body">' + list.map(rowHTML).join("") + '</div></section>';
  }).join("");
}
function toolbarHTML(){
  var ranges = '<div class="rf-range" role="group" aria-label="时间范围">' + RANGES.map(function(x){
    return '<button type="button" data-rf-days="' + x[0] + '"' + (state.days === x[0] ? ' class="on"' : "")
      + ' aria-pressed="' + (state.days === x[0]) + '">' + x[1] + '</button>';
  }).join("") + '</div>';
  var opts = '<option value="all">全部项目</option>' + projectOptions().map(function(p){
    return '<option value="' + esc(p.id) + '"' + (state.project === p.id ? " selected" : "") + '>' + esc(p.name) + '</option>';
  }).join("");
  return '<div class="page-toolbar rf-toolbar">' + ranges
    + '<select class="mini-select" data-rf-project aria-label="按项目筛选">' + opts + '</select>'
    + '<span class="spacer"></span>'
    + '<div class="rf-search"><input class="inp" type="search" data-rf-q value="' + esc(state.q)
    + '" placeholder="搜索版本、记录号或需求" aria-label="搜索发布记录"></div>'
    + '<button class="btn sm" type="button" data-rf-refresh title="刷新">刷新</button>'
    + '<button class="btn sm primary" type="button" data-rf-record>记录一次发布</button>'
    + '</div>';
}
function pageHTML(){
  return '<div class="rf-page">' + toolbarHTML()
    + '<div class="rf-summary" id="rfSummary"></div>'
    + '<div class="rf-feed" id="rfFeed">' + UI.skeletonRows(4) + '</div></div>';
}
function paint(){
  var summary = document.getElementById("rfSummary");
  var box = document.getElementById("rfFeed");
  if(!summary || !box) return;
  var rows = filteredFeed();
  summary.innerHTML = summaryHTML(rows);
  box.innerHTML = feedHTML(rows);
}

/* ---------- 数据 ---------- */

function mapLimit(items, limit, fn){
  var out = new Array(items.length), next = 0;
  function worker(){
    if(next >= items.length) return Promise.resolve();
    var i = next++;
    return Promise.resolve(fn(items[i], i)).then(function(r){ out[i] = r; }, function(){ out[i] = []; }).then(worker);
  }
  var workers = [];
  for(var i = 0; i < Math.min(limit, items.length); i++) workers.push(worker());
  return Promise.all(workers).then(function(){ return out; });
}
function loadFeed(){
  if(loading) return Promise.resolve();
  loading = true;
  var current = ++seq;
  host = document.getElementById("releaseFeedBody");
  if(!host) { loading = false; return Promise.resolve(); }
  host.innerHTML = '<div class="rf-page">' + UI.skeletonRows(6) + '</div>';
  return loadReqs().catch(function(){ return null; }).then(function(){
    return API.getAllPages("/api/versions/cross-project");
  }).then(function(rows){
    if(current !== seq) return null;
    versions = rows || [];
    return mapLimit(versions, 8, function(v){
      return API.getAllPages("/api/versions/" + encodeURIComponent(v.versionId) + "/release-records").catch(function(){ return []; });
    }).then(function(lists){
      if(current !== seq) return;
      var out = [];
      versions.forEach(function(v, i){
        (lists[i] || []).forEach(function(r){
          var row = feedRowOf(v, r);
          if(row) out.push(row);
        });
      });
      out.sort(function(a, b){ return b.ts - a.ts; });
      feed = out;
      loaded = true;
      loading = false;
      if(document.body.dataset.view !== "release-feed") return;
      host.innerHTML = pageHTML();
      paint();
    });
  }).catch(function(ex){
    if(current !== seq) return;
    loading = false;
    host.innerHTML = '<div class="rf-page">' + UI.errorState(ex && ex.message || "发布记录加载失败") + '</div>';
  });
}

export function enterReleaseFeedView(){
  host = document.getElementById("releaseFeedBody");
  if(!host) return Promise.resolve();
  if(loaded){
    host.innerHTML = pageHTML();
    paint();
    return Promise.resolve();
  }
  return loadFeed() || Promise.resolve();
}

/* ---------- 交互 ---------- */

function openVersion(v){
  var h = "#/version?id=" + encodeURIComponent(v.versionId) + (v.reqId ? "&reqId=" + encodeURIComponent(v.reqId) : "") + "&from=release-feed";
  try{ history.pushState(null, "", h); }
  catch(e){ window.location.hash = h; }
  showView("version");
}
function openDelivery(versionId, releaseId){
  var h = "#/delivery?versionId=" + encodeURIComponent(versionId) + (releaseId ? "&releaseId=" + encodeURIComponent(releaseId) : "");
  try{ history.pushState(null, "", h); }
  catch(e){ window.location.hash = h; }
  showView("delivery");
}
function resetFilters(){
  state.project = "all";
  state.q = "";
  host.innerHTML = pageHTML();
  paint();
}
function setDays(days){
  state.days = days;
  if(days > 90 || days < 1) state.days = 30;
  host.innerHTML = pageHTML();
  paint();
}

function onClick(e){
  if(document.body.dataset.view !== "release-feed" || !host || !host.contains(e.target)) return;
  var d = e.target.closest("[data-rf-days]");
  if(d){ setDays(Number(d.dataset.rfDays) || 30); return; }
  if(e.target.closest("[data-rf-refresh]")){ loaded = false; loadFeed(); return; }
  if(e.target.closest("[data-rf-record]")){ showView("record"); return; }
  if(e.target.closest("[data-rf-overview]")){ showView("set-versions"); return; }
  if(e.target.closest("[data-rf-reset]")){ resetFilters(); return; }
  var ver = e.target.closest("[data-rf-version]");
  if(ver){
    var hit = versions.filter(function(v){ return v.versionId === ver.dataset.rfVersion; })[0];
    if(hit) openVersion(hit);
    else toast("版本已不可见，请刷新", "warn");
    return;
  }
  var dl = e.target.closest("[data-rf-delivery]");
  if(dl){ openDelivery(dl.dataset.rfDelivery, dl.dataset.rfRelease); return; }
}
function onChange(e){
  if(document.body.dataset.view !== "release-feed" || !host || !host.contains(e.target)) return;
  if(e.target.matches("[data-rf-project]")){
    state.project = e.target.value;
    paint();
  }
}
function onInput(e){
  if(document.body.dataset.view !== "release-feed" || !host || !host.contains(e.target)) return;
  if(e.target.matches("[data-rf-q]")){
    state.q = e.target.value;
    paint();
    var input = host.querySelector("[data-rf-q]");
    if(input){
      input.focus();
      try{ input.setSelectionRange(input.value.length, input.value.length); }catch(err){ /* search 类型可能不支持 */ }
    }
  }
}

if(typeof document !== "undefined"){
  document.addEventListener("click", onClick);
  document.addEventListener("change", onChange);
  document.addEventListener("input", onInput);
  window.addEventListener("ds:delivery-changed", function(){
    if(document.body.dataset.view === "release-feed"){ loaded = false; loadFeed(); }
  });
}
