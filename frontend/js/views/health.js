/* views/health · 链路体检：需求 → 工作项 → 用例 → 测试计划 → 发布证据
   只读核对缺口，不修改任何对象。AI 只在用户点击后打开助手草拟处理建议，
   页面上展示的每个数字都来自 /api/chain-health 的实时汇总。 */

import { API } from "../core/api.js";
import { openAssistantLazy, readAiPref } from "../core/ai-entry.js";
import { icon } from "../core/icons.js";
import { activeView, setReturnOrigin, showView } from "../core/router.js";
import { rt } from "../core/state.js";
import { UI, esc, toast } from "../core/ui.js";
import { colName, demandNoText, itemNoText, priName } from "../lib/format.js";
import { loadReqs } from "./board.js";
import { downloadCsv } from "./manager-shared.js";

var CATS = [
  { key:"no-task", label:"需求无工作项", short:"需求", sub:"需求已进入评审或开发，但还没有关联工作项",
    tone:"var(--warning)", tag:"tag-warning", where:"demand", field:"noTask", idField:"demandId" },
  { key:"no-case", label:"工作项无用例", short:"工作项", sub:"已开始或已完成的工作项没有关联用例",
    tone:"var(--info)", tag:"tag-info", where:"task", field:"noCase", idField:"taskId" },
  { key:"no-plan", label:"用例不在计划", short:"用例", sub:"与本次变更相关，但没有进入任何非草稿测试计划",
    tone:"var(--plum)", tag:"tag-plum", where:"case", field:"noPlan", idField:"caseId" },
  { key:"no-evidence", label:"发布无测试证据", short:"发布", sub:"已发布且有成功的生产发布，但发布快照没有测试证据",
    tone:"var(--danger)", tag:"tag-danger", where:"version", field:"noEvidence", idField:"versionId" }
];
var CAT_BY_KEY = {};
CATS.forEach(function(c){ CAT_BY_KEY[c.key] = c; });

var DEMAND_STATUS = { review:"待评审", pass:"已通过", plan:"已排期", done:"已完成", closed:"已关闭" };
var CASE_STATUS = { passed:"通过", failed:"失败", blocked:"阻塞", skipped:"跳过", untested:"未执行" };

var hs = {
  reqId:"", versionId:"", reqName:"", versionName:"",
  data:null, error:"", loading:false, seq:0,
  cat:"all", rows:{}, hasMore:{}, sel:{},
  versions:[], versionSeq:0,
  wired:false
};

function $id(id){ return document.getElementById(id); }
function bodyEl(){ return $id("healthBody"); }
function alive(seq){ return seq === hs.seq && activeView === "health"; }
function cut(s, n){
  s = String(s || "");
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}
function hashQuery(){
  var raw = String(window.location.hash || "").replace(/^#\/?/, "");
  var qi = raw.indexOf("?");
  var p = new URLSearchParams(qi >= 0 ? raw.substring(qi + 1) : "");
  return { reqId: p.get("reqId") || "", versionId: p.get("versionId") || "" };
}
function writeHash(replace){
  var parts = [];
  if(hs.reqId) parts.push("reqId=" + encodeURIComponent(hs.reqId));
  if(hs.versionId) parts.push("versionId=" + encodeURIComponent(hs.versionId));
  var h = "#/health" + (parts.length ? "?" + parts.join("&") : "");
  try{
    if(replace) history.replaceState(null, "", h);
    else history.pushState(null, "", h);
  }catch(e){ try{ window.location.hash = h; }catch(e2){ /* noop */ } }
}
function projectList(){
  var list = (rt.reqList || []).filter(function(r){ return !r.archivedAt || r.id === hs.reqId; });
  if(hs.reqId && !list.some(function(r){ return r.id === hs.reqId; })){
    list = list.concat([{ id:hs.reqId, name:hs.reqName || hs.reqId }]);
  }
  return list;
}
function projectName(id){
  for(var i = 0; i < (rt.reqList || []).length; i++){
    if(rt.reqList[i].id === id) return rt.reqList[i].name || id;
  }
  return hs.reqId === id ? (hs.reqName || id) : (id || "");
}
function scopeLabel(d){
  if(!d) return "";
  return d.scope === "version" ? ("版本「" + (d.versionName || d.versionId) + "」") : ("项目「" + (d.reqName || d.reqId) + "」");
}

/* ---------------- 进入与加载 ---------------- */

function enterHealthView(){
  var body = bodyEl();
  if(!body) return;
  if(!hs.wired){ wire(); hs.wired = true; }
  var q = hashQuery();
  var reqId = q.reqId || "";
  var versionId = q.versionId || "";
  /* 从版本页 / 项目页直接进来时可能没带参数：退回当前项目上下文，不默认全空间 */
  if(!reqId && !versionId) reqId = rt.phaseReqId || "";
  if(!reqId && !versionId && (rt.reqList || []).length){
    reqId = rt.reqList.filter(function(r){ return !r.archivedAt; })[0].id || "";
  }
  hs.reqId = reqId;
  hs.versionId = versionId;
  hs.cat = "all";
  hs.sel = {};
  hs.data = null;
  hs.error = "";
  hs.rows = {};
  hs.hasMore = {};
  syncHead(null);
  if(!reqId && !versionId){
    body.innerHTML = UI.skeletonCards(2);
    ensureProjects().then(function(){
      if(activeView !== "health") return;
      if(!hs.reqId && (rt.reqList || []).length){
        hs.reqId = rt.reqList.filter(function(r){ return !r.archivedAt; })[0].id || "";
      }
      if(!hs.reqId){ renderNoProject(); return; }
      loadAll();
    });
    return;
  }
  loadAll();
}

function ensureProjects(){
  if(rt.reqsLoaded) return Promise.resolve();
  return loadReqs().catch(function(){ return null; });
}

function loadAll(){
  var body = bodyEl();
  if(!body) return;
  var seq = ++hs.seq;
  hs.loading = true;
  body.innerHTML = '<div class="ch-page"><div class="panel">' + UI.skeletonRows(5)
    + '<p class="foot-note">正在核对需求、工作项、用例、测试计划与发布证据…</p></div></div>';
  ensureProjects().then(function(){
    if(!alive(seq)) return null;
    loadVersions();
    return API.get("/api/chain-health", { reqId: hs.reqId, versionId: hs.versionId });
  }).then(function(d){
    if(!alive(seq) || !d) return;
    hs.loading = false;
    hs.error = "";
    hs.data = d;
    hs.reqId = d.reqId || hs.reqId;
    hs.reqName = d.reqName || projectName(hs.reqId);
    hs.versionId = d.versionId || "";
    hs.versionName = d.versionName || "";
    hs.rows = {};
    hs.hasMore = {};
    CATS.forEach(function(c){
      hs.rows[c.key] = (d[c.field] || []).slice();
      hs.hasMore[c.key] = !!(d.hasMore && d.hasMore[c.key]);
    });
    hs.sel = {};
    writeHash(true);
    render();
    syncHead(d);
    if(d.versionId && !(hs.versions || []).some(function(v){ return v.id === d.versionId; })) loadVersions(true);
  }).catch(function(ex){
    if(!alive(seq)) return;
    hs.loading = false;
    hs.data = null;
    hs.error = ex && ex.message ? ex.message : "链路体检加载失败";
    render();
    syncHead(null);
  });
}

function loadVersions(force){
  if(!hs.reqId) return;
  var seq = ++hs.versionSeq;
  API.getAllPages("/api/versions", { reqId: hs.reqId, includeCovering: 1 }).then(function(list){
    if(seq !== hs.versionSeq || activeView !== "health") return;
    hs.versions = (list || []).slice();
    if(hs.versionId && !hs.versions.some(function(v){ return v.id === hs.versionId; })){
      hs.versions.push({ id:hs.versionId, name:hs.versionName || hs.versionId });
    }
    if(hs.data) render();
  }).catch(function(){
    if(seq !== hs.versionSeq) return;
    if(force) hs.versions = [];
  });
}

function syncHead(d){
  var title = $id("pageTitleText");
  if(title) title.textContent = d ? ((d.reqName || projectName(hs.reqId) || "链路体检") + " · 链路体检") : "链路体检";
  var pill = $id("pagePill");
  if(pill){
    pill.hidden = false;
    pill.textContent = d && d.scope === "version" && d.versionStatus === "released" ? "已发布" : "只读";
  }
  var sub = $id("pageSub");
  if(sub){
    if(!d){ sub.textContent = "沿需求 → 工作项 → 用例 → 测试计划 → 发布证据逐段核对缺口"; }
    else{
      var t = d.totals || {};
      sub.textContent = (t.demands || 0) + " 需求 · " + (t.tasks || 0) + " 工作项 · "
        + (t.cases || 0) + " 用例 · " + (t.releasedVersions || 0) + " 个已发布版本"
        + " · 数据截至 " + (d.checkedAt || "—");
    }
  }
  var inline = $id("pageInlineMeta");
  if(inline){ inline.textContent = ""; inline.hidden = true; }
  var acts = $id("pageActions");
  if(acts){ acts.hidden = true; acts.innerHTML = ""; }
  var nw = $id("newWrap");
  if(nw) nw.hidden = true;
}

/* ---------------- 渲染 ---------------- */

function renderNoProject(){
  var body = bodyEl();
  if(!body) return;
  syncHead(null);
  body.innerHTML = '<div class="ch-page"><section class="panel">'
    + '<div class="ch-empty">' + icon("projects", 34)
    + '<b>还没有可体检的项目</b>'
    + '<p>链路体检按项目范围只读汇总；先在项目里建立需求与工作项，再回来体检。</p></div></section></div>';
}

function toolbarHTML(d){
  var projects = projectList();
  var currentProject = d ? d.reqId : hs.reqId;
  var projectOpts = projects.map(function(r){
    return '<option value="' + esc(r.id) + '"' + (r.id === currentProject ? " selected" : "") + '>'
      + esc(cut(r.name || r.id, 30)) + '</option>';
  }).join("");
  var versions = hs.versions || [];
  var currentVersion = d ? (d.versionId || "") : hs.versionId;
  var versionOpts = '<option value=""' + (!currentVersion ? " selected" : "") + '>全部版本（项目级）</option>'
    + versions.map(function(v){
      return '<option value="' + esc(v.id) + '"' + (v.id === currentVersion ? " selected" : "") + '>'
        + esc(cut(v.name || v.id, 26)) + (v.status === "released" ? " · 已发布" : "") + '</option>';
    }).join("");
  return '<div class="ch-toolbar">'
    + '<label class="ch-field">项目<select data-ch-project aria-label="选择项目">' + projectOpts + '</select></label>'
    + '<label class="ch-field">范围<select data-ch-version aria-label="选择版本范围">' + versionOpts + '</select></label>'
    + '<span class="ch-stamp">' + (d && d.checkedAt ? "数据截至 " + esc(d.checkedAt) : "尚未体检") + '</span>'
    + '<span class="sp"></span>'
    + '<button class="btn sm ghost" type="button" data-ch-recheck' + (hs.loading ? " disabled" : "") + '>'
    + icon("refresh", 14) + ' 重新体检</button>'
    + '<button class="btn sm" type="button" data-ch-export' + (d ? "" : " disabled") + '>'
    + icon("download", 14) + ' 导出清单</button></div>';
}

function insightHTML(d){
  if(!d){
    return '<section class="ch-insight"><div class="ch-insight-head">'
      + '<span class="ch-badge"><span class="spark">✦</span>链路体检结论</span>'
      + '<span class="tag tag-plum">只读汇总</span><span class="ch-insight-meta">正在汇总…</span></div>'
      + '<div class="ch-insight-body">' + UI.skeletonRows(3) + '</div></section>';
  }
  var gaps = d.totalGaps || 0;
  var counts = d.counts || {};
  var complete = d.completeness == null ? 100 : d.completeness;
  var parts = [];
  if(counts["no-task"]) parts.push(counts["no-task"] + " 条需求没拆工作项");
  if(counts["no-case"]) parts.push(counts["no-case"] + " 个工作项没挂用例");
  if(counts["no-plan"]) parts.push(counts["no-plan"] + " 条用例不在任何计划");
  if(counts["no-evidence"]) parts.push(counts["no-evidence"] + " 个发布范围没有测试证据");
  var reason = gaps
    ? "覆盖链完整度 " + complete + "%。" + parts.join("，") + "。建议先补需求拆解与工作项用例，再处理计划与发布证据。"
    : "需求都有工作项、工作项都挂了用例、用例都在计划内、发布范围都有测试证据。";
  var verdictTag = gaps
    ? '<span class="tag ' + (counts["no-evidence"] || counts["no-task"] ? "tag-warning" : "tag-plum") + '">' + gaps + ' 条待补</span>'
    : '<span class="tag tag-success">0 条待补</span>';
  var acts = '<button class="btn sm ghost" type="button" data-ch-recheck">' + icon("refresh", 14) + ' 重新体检</button>'
    + '<button class="btn sm ghost" type="button" data-ch-export">' + icon("download", 14) + ' 导出清单</button>';
  if(readAiPref() && gaps){
    acts = '<button class="btn sm" type="button" data-ch-ai-all><span class="spark" aria-hidden="true">✦</span> 按类生成处理草稿</button>' + acts;
  }
  var notes = (d.notes || []).map(function(n){ return esc(n); }).join("<br>");
  return '<section class="ch-insight" aria-label="链路体检结论">'
    + '<div class="ch-insight-head">'
    + '<span class="ch-badge"><span class="spark" aria-hidden="true">✦</span>链路体检结论</span>'
    + '<span class="tag tag-plum">规则汇总 · 只读</span>'
    + '<span class="ch-insight-meta"><span>范围：' + esc(scopeLabel(d)) + '</span><span>·</span><span>数据截至 '
    + esc(d.checkedAt || "—") + '</span></span></div>'
    + '<div class="ch-insight-body">'
    + '<div class="ch-verdict">覆盖链完整度 ' + complete + '% ' + verdictTag
    + (gaps ? '<span class="tag ghost">4 类缺口</span>' : "") + '</div>'
    + '<p class="ch-reason">' + esc(reason) + '</p>'
    + '<div class="ch-acts">' + acts + '</div>'
    + (notes ? '<p class="ch-note">' + notes + '</p>' : "")
    + (!readAiPref() && gaps
      ? '<div class="ch-degraded">' + icon("alert", 13)
        + '<span>AI 助手尚未开启，当前只提供规则缺口与明细；在「个人设置 → AI 设置」开启后可生成处理草稿。</span></div>'
      : "")
    + '</div></section>';
}

function catCount(d, key){
  if(!d) return 0;
  if(key === "all") return d.totalGaps || 0;
  return (d.counts || {})[key] || 0;
}

function sideHTML(d){
  var buttons = [{ key:"all", label:"全部缺口", short:"全部", tone:"var(--text-3)" }].concat(CATS).map(function(c){
    var on = hs.cat === c.key;
    var n = catCount(d, c.key);
    return '<button class="ch-cat' + (on ? " on" : "") + '" type="button" data-ch-cat="' + c.key
      + '" aria-pressed="' + (on ? "true" : "false") + '">'
      + '<span class="sw" style="background:' + c.tone + '"></span>' + esc(c.label)
      + '<span class="n">' + n + '</span></button>';
  }).join("");
  return '<aside class="ch-side" aria-label="缺口分类">' + buttons
    + '<p class="ch-side-note">计数来自服务端实时汇总；每类首屏 20 条，展开后按类分页。</p></aside>';
}

function rowKey(cat, id){ return cat + "|" + id; }
function itemByKey(key){
  if(!hs.data) return null;
  var bar = key.indexOf("|");
  var cat = key.substring(0, bar), id = key.substring(bar + 1);
  var meta = CAT_BY_KEY[cat];
  if(!meta) return null;
  var rows = hs.rows[cat] || [];
  for(var i = 0; i < rows.length; i++){
    if(rows[i][meta.idField] === id) return { cat:cat, meta:meta, row:rows[i] };
  }
  return null;
}
function selectionItems(){
  var out = [];
  Object.keys(hs.sel).forEach(function(k){
    if(!hs.sel[k]) return;
    var item = itemByKey(k);
    if(item) out.push(item);
  });
  return out;
}
function selectableKeys(cat){
  var meta = CAT_BY_KEY[cat];
  if(!meta || cat === "no-evidence") return [];
  return (hs.rows[cat] || []).map(function(r){ return rowKey(cat, r[meta.idField]); });
}

function groupActHTML(cat){
  if(cat === "no-task"){
    return '<button class="btn sm ghost" type="button" data-ch-cat-ai="no-task">'
      + '<span class="spark" aria-hidden="true">✦</span> 生成拆解草稿</button>';
  }
  if(cat === "no-case"){
    return '<button class="btn sm ghost" type="button" data-ch-cat-ai="no-case">'
      + '<span class="spark" aria-hidden="true">✦</span> 生成用例草稿</button>';
  }
  return "";
}

function taskStatusTag(status){
  var tone = status === "done" ? "tag-success" : "tag-primary";
  return '<span class="tag ' + tone + '">' + esc(colName(status)) + '</span>';
}

function rowHTML(cat, r){
  var meta = CAT_BY_KEY[cat];
  var id = r[meta.idField];
  var key = rowKey(cat, id);
  var check = '<input type="checkbox" aria-label="选择该缺口" data-ch-sel="' + esc(key) + '"'
    + (hs.sel[key] ? " checked" : "") + '>';
  if(cat === "no-task"){
    return '<div class="ch-row">' + check
      + '<div class="ch-row-main"><div class="ch-row-title">' + esc(r.title || "未命名需求")
      + (r.demandNo ? '<span class="code">' + esc(demandNoText(r.demandNo)) + '</span>' : "")
      + (r.itemKind ? '<span class="tag ghost">' + esc(r.itemKind) + '</span>' : "")
      + '<span class="tag tag-neutral">' + esc(DEMAND_STATUS[r.status] || r.status || "—") + '</span></div>'
      + '<div class="ch-row-meta"><span>' + esc(r.projectName || "") + '</span>'
      + '<span class="sep">·</span><span>负责人 ' + esc(r.ownerName || "未指派") + '</span>'
      + (r.createdAt ? '<span class="sep">·</span><span>' + esc(r.createdAt) + ' 创建</span>' : "")
      + (r.priority ? '<span class="sep">·</span><span>' + esc(priName(r.priority)) + '</span>' : "")
      + '</div></div>'
      + '<div class="ch-row-acts"><button class="btn sm ghost" type="button" data-ch-row-ai="no-task" data-ch-row-id="'
      + esc(id) + '"><span class="spark" aria-hidden="true">✦</span> 拆解草稿</button></div></div>';
  }
  if(cat === "no-case"){
    return '<div class="ch-row">' + check
      + '<div class="ch-row-main"><div class="ch-row-title">' + esc(r.title || "未命名工作项")
      + (r.itemNo ? '<span class="code">' + esc(itemNoText(r.itemNo)) + '</span>' : "")
      + taskStatusTag(r.boardColumn)
      + (r.priority ? '<span class="tag ghost">' + esc(priName(r.priority)) + '</span>' : "") + '</div>'
      + '<div class="ch-row-meta"><span>' + esc(r.projectName || "") + '</span>'
      + (r.moduleName ? '<span class="sep">·</span><span>' + esc(r.moduleName) + '</span>' : "")
      + '<span class="sep">·</span><span>负责人 ' + esc(r.ownerName || "未指派") + '</span>'
      + (r.demandTitle ? '<span class="sep">·</span><span>需求「' + esc(cut(r.demandTitle, 24)) + '」</span>' : "")
      + (r.updatedAt ? '<span class="sep">·</span><span>' + esc(r.updatedAt) + ' 更新</span>' : "")
      + '</div></div>'
      + '<div class="ch-row-acts"><button class="btn sm ghost" type="button" data-ch-row-ai="no-case" data-ch-row-id="'
      + esc(id) + '"><span class="spark" aria-hidden="true">✦</span> 用例草稿</button></div></div>';
  }
  if(cat === "no-plan"){
    return '<div class="ch-row">' + check
      + '<div class="ch-row-main"><div class="ch-row-title">' + esc(r.title || "未命名用例")
      + (r.caseNo ? '<span class="code">' + esc(r.caseNo) + '</span>' : "")
      + (r.priority ? '<span class="tag tag-neutral">' + esc(priName(r.priority)) + '</span>' : "")
      + (num(r.failedCount) ? '<span class="tag tag-warning">近 90 天失败 ' + num(r.failedCount) + ' 次</span>' : "") + '</div>'
      + '<div class="ch-row-meta"><span>' + esc(r.projectName || "") + '</span>'
      + (r.moduleName ? '<span class="sep">·</span><span>' + esc(r.moduleName) + '</span>' : "")
      + (r.demandTitle ? '<span class="sep">·</span><span>需求「' + esc(cut(r.demandTitle, 24)) + '」</span>' : "")
      + '<span class="sep">·</span><span>' + (r.lastRunAt ? "上次执行 " + esc(r.lastRunAt) : "从未执行") + '</span>'
      + '</div></div>'
      + '<div class="ch-row-acts"><button class="btn sm ghost" type="button" data-ch-open-case="'
      + esc(id) + '" data-ch-open-req="' + esc(r.reqId || "") + '">查看用例</button></div></div>';
  }
  /* 发布无证据：不提供选择，直接回到版本事实页核对 */
  return '<div class="ch-row"><span></span>'
    + '<div class="ch-row-main"><div class="ch-row-title">' + esc(r.versionName || "未命名版本")
    + (num(r.taskCount) ? '<span class="tag tag-neutral">' + num(r.taskCount) + ' 个工作项</span>' : "")
    + (num(r.planCount) ? '<span class="tag ghost">' + num(r.planCount) + ' 个测试计划</span>' : "") + '</div>'
    + '<div class="ch-row-meta"><span>' + esc(r.projectName || "") + '</span>'
    + (r.releasedAt ? '<span class="sep">·</span><span>' + esc(r.releasedAt) + ' 已发布</span>' : "")
    + '<span class="sep">·</span><span>' + esc(r.reason || "发布快照缺少测试证据") + '</span>'
    + '</div></div>'
    + '<div class="ch-row-acts"><button class="btn sm ghost" type="button" data-ch-open-version="'
    + esc(id) + '" data-ch-open-req="' + esc(r.reqId || "") + '">查看版本</button></div></div>';
}

function num(v){ return Number(v) || 0; }

function groupHTML(cat){
  var meta = CAT_BY_KEY[cat];
  var rows = hs.rows[cat] || [];
  var total = catCount(hs.data, cat);
  var keys = selectableKeys(cat);
  var selected = keys.filter(function(k){ return hs.sel[k]; }).length;
  var allOn = keys.length > 0 && selected === keys.length;
  var head = '<div class="ch-group-head">'
    + (keys.length
      ? '<input type="checkbox" aria-label="全选本类缺口" data-ch-all="' + cat + '"'
        + (allOn ? " checked" : "") + (selected && !allOn ? ' data-indeterminate="1"' : "") + '>'
      : '<span style="width:20px"></span>')
    + '<b>' + esc(meta.label) + '</b>'
    + '<span class="tag ' + meta.tag + '">' + total + ' 条' + (rows.length < total ? " · 已载入 " + rows.length : "") + '</span>'
    + '<span class="sub">' + esc(meta.sub) + '</span><span class="sp"></span>'
    + groupActHTML(cat) + '</div>';
  if(!rows.length){
    return '<section class="ch-group">' + head
      + '<div class="ch-empty">' + icon("checkCircle", 26) + '<b>这一类没有缺口</b>'
      + '<p>当前范围里没有需要补的“' + esc(meta.label) + '”。</p></div></section>';
  }
  var more = hs.hasMore[cat]
    ? '<div class="ch-more"><button class="btn sm ghost" type="button" data-ch-more="' + cat
      + '">加载更多（已载入 ' + rows.length + ' / ' + total + '）</button></div>'
    : "";
  return '<section class="ch-group" data-ch-group="' + cat + '">' + head
    + rows.map(function(r){ return rowHTML(cat, r); }).join("") + more + '</section>';
}

function bulkHTML(){
  var items = selectionItems();
  if(!items.length) return "";
  var kinds = {};
  items.forEach(function(it){ kinds[it.cat] = (kinds[it.cat] || 0) + 1; });
  var label = [];
  if(kinds["no-task"]) label.push("需求 " + kinds["no-task"]);
  if(kinds["no-case"]) label.push("工作项 " + kinds["no-case"]);
  if(kinds["no-plan"]) label.push("用例 " + kinds["no-plan"]);
  return '<div class="ch-bulk" data-ch-bulk>'
    + '<span class="sel">已选 ' + items.length + ' 项</span>'
    + '<span class="tag ghost">' + esc(label.join(" · ")) + '</span>'
    + '<span class="sp"></span>'
    + (readAiPref()
      ? '<button class="btn sm ghost" type="button" data-ch-ai-sel><span class="spark" aria-hidden="true">✦</span> 为选中项生成处理草稿</button>'
      : "")
    + '<button class="btn sm ghost" type="button" data-ch-sel-clear">清空选择</button></div>';
}

function mainHTML(d){
  if(!d){
    return hs.error ? '<section class="panel">' + UI.errorState(hs.error) + '</section>' : UI.skeletonRows(4);
  }
  if(!d.totalGaps){
    return '<section class="panel"><div class="ch-empty">' + icon("checkCircle", 34)
      + '<b>链路完整，没有发现缺口</b>'
      + '<p>最近体检 ' + esc(d.checkedAt || "—") + ' · 需求、工作项、用例、计划与发布证据五段都对得上。<br>'
      + '体检只读汇总，不影响需求、工作项与用例状态。</p>'
      + '<div class="ch-acts" style="justify-content:center">'
      + '<button class="btn sm ghost" type="button" data-ch-recheck">' + icon("refresh", 14) + ' 重新体检</button>'
      + '</div></div></section>';
  }
  var cats = hs.cat === "all" ? CATS.map(function(c){ return c.key; })
    : CATS.filter(function(c){ return c.key === hs.cat; }).map(function(c){ return c.key; });
  var groups = cats.map(groupHTML).join("");
  return bulkHTML() + groups;
}

function render(){
  var body = bodyEl();
  if(!body) return;
  var d = hs.data;
  if(!d && !hs.error && hs.loading){
    body.innerHTML = '<div class="ch-page"><div class="panel">' + UI.skeletonRows(5)
      + '<p class="foot-note">正在核对需求、工作项、用例、测试计划与发布证据…</p></div></div>';
    return;
  }
  body.innerHTML = '<div class="ch-page">' + toolbarHTML(d) + insightHTML(d)
    + (d && !d.totalGaps ? mainHTML(d)
      : '<div class="ch-grid">' + sideHTML(d) + '<div class="ch-main" data-ch-main>'
        + (hs.error ? '<section class="panel">' + UI.errorState(hs.error) + '</section>' : mainHTML(d))
        + '</div></div>')
    + '</div>';
  syncSelUI();
}

function syncSelUI(){
  var body = bodyEl();
  if(!body) return;
  var items = selectionItems();
  body.querySelectorAll("[data-ch-sel]").forEach(function(box){
    var k = box.getAttribute("data-ch-sel");
    box.checked = !!hs.sel[k];
  });
  body.querySelectorAll("[data-ch-all]").forEach(function(box){
    var cat = box.getAttribute("data-ch-all");
    var keys = selectableKeys(cat);
    var selected = keys.filter(function(k){ return hs.sel[k]; }).length;
    box.checked = keys.length > 0 && selected === keys.length;
    box.indeterminate = selected > 0 && selected < keys.length;
  });
  var main = body.querySelector("[data-ch-main]");
  if(!main) return;
  var old = main.querySelector("[data-ch-bulk]");
  if(old) old.remove();
  if(items.length){
    main.insertAdjacentHTML("afterbegin", bulkHTML());
  }
}

function refreshGroupCounts(){
  var body = bodyEl();
  if(!body || !hs.data) return;
  body.querySelectorAll("[data-ch-cat]").forEach(function(btn){
    var key = btn.getAttribute("data-ch-cat");
    var n = catCount(hs.data, key);
    var el = btn.querySelector(".n");
    if(el) el.textContent = n;
  });
}

/* ---------------- 交互 ---------------- */

function renderIfScoped(){
  if(hs.data){
    hs.sel = {};
    hs.rows = {};
    hs.hasMore = {};
    hs.cat = "all";
    loadAll();
  }
}

function onProjectChange(select){
  var id = select.value;
  if(!id || id === hs.reqId) return;
  hs.reqId = id;
  hs.versionId = "";
  hs.versions = [];
  hs.data = null;
  hs.sel = {};
  writeHash(false);
  loadAll();
}

function onVersionChange(select){
  var id = select.value || "";
  if(id === hs.versionId) return;
  hs.versionId = id;
  hs.sel = {};
  writeHash(false);
  loadAll();
}

function applyCat(cat){
  if(hs.cat === cat) return;
  hs.cat = cat;
  hs.sel = {};
  render();
}

function toggleGroup(cat, on){
  var keys = selectableKeys(cat);
  keys.forEach(function(k){ if(on) hs.sel[k] = true; else delete hs.sel[k]; });
  syncSelUI();
}

function loadMore(cat, btn){
  if(!hs.data || !hs.hasMore[cat]) return;
  var meta = CAT_BY_KEY[cat];
  var offset = (hs.rows[cat] || []).length;
  btn.disabled = true;
  API.get("/api/chain-health/gaps", {
    cat: cat, reqId: hs.data.reqId, versionId: hs.data.versionId || "",
    offset: offset, limit: 20
  }).then(function(page){
    if(!hs.data) return;
    var rows = (page && page.rows) || [];
    hs.rows[cat] = (hs.rows[cat] || []).concat(rows);
    hs.hasMore[cat] = !!(page && page.hasMore);
    var host = bodyEl().querySelector('[data-ch-group="' + cat + '"]');
    if(host){
      var group = groupHTML(cat);
      var tmp = document.createElement("div");
      tmp.innerHTML = group;
      host.parentNode.replaceChild(tmp.firstChild, host);
      syncSelUI();
    }
  }).catch(function(ex){
    toast(ex && ex.message ? ex.message : "加载更多失败", "bad");
    btn.disabled = false;
  });
}

function assistantPromptFor(kind, row){
  var project = hs.reqName || projectName(hs.reqId);
  if(kind === "no-task"){
    return "请为沙漏项目「" + project + "」的需求「" + (row.title || "") + "」"
      + (row.demandNo ? "（" + demandNoText(row.demandNo) + "）" : "") + "生成工作项拆解草稿。"
      + "当前事实：类型 " + (row.itemKind || "未标注") + "，状态 " + (DEMAND_STATUS[row.status] || row.status || "未标注")
      + "，负责人 " + (row.ownerName || "未指派") + "。"
      + "请按「前端 / 后端 / 数据 / 测试 / 上线检查」列出建议工作项，每项给出目标与验收要点，并标注建议优先级。"
      + "只输出草稿供人工确认：不要创建或修改任何对象，不要编造需求里没有的内容、链接或人名。";
  }
  if(kind === "no-case"){
    return "请为沙漏项目「" + project + "」的工作项「" + (row.title || "") + "」"
      + (row.itemNo ? "（" + itemNoText(row.itemNo) + "）" : "") + "生成测试用例草稿。"
      + "当前事实：状态 " + colName(row.boardColumn) + "，模块 " + (row.moduleName || "未归档")
      + "，负责人 " + (row.ownerName || "未指派")
      + (row.demandTitle ? "，关联需求「" + row.demandTitle + "」" : "") + "。"
      + "请覆盖正常、异常与边界，每条写清前置条件、步骤、预期结果与建议优先级。"
      + "只输出草稿供人工确认：不要创建或修改任何对象，不要编造接口、字段、测试数据或人名。";
  }
  return "";
}

function healthPromptAll(d){
  var lines = [];
  CATS.forEach(function(c){
    var rows = hs.rows[c.key] || [];
    if(!rows.length) return;
    var head = c.label + "（" + catCount(d, c.key) + " 条，以下列首屏 " + Math.min(rows.length, 8) + " 条）：";
    var list = rows.slice(0, 8).map(function(r, i){
      if(c.key === "no-task") return (i + 1) + ". 需求「" + (r.title || "") + "」 · " + (DEMAND_STATUS[r.status] || r.status || "") + " · " + (r.ownerName || "未指派");
      if(c.key === "no-case") return (i + 1) + ". 工作项「" + (r.title || "") + "」 · " + colName(r.boardColumn) + " · " + (r.moduleName || "未归档");
      if(c.key === "no-plan") return (i + 1) + ". 用例「" + (r.title || "") + "」 · " + (r.priority || "") + " · " + (r.moduleName || "未归档");
      return (i + 1) + ". 版本「" + (r.versionName || "") + "」 · " + (r.reason || "");
    });
    if(catCount(d, c.key) > list.length) list.push("（其余 " + (catCount(d, c.key) - list.length) + " 条未列出）");
    lines.push(head + "\n" + list.join("\n"));
  });
  return "请基于沙漏的链路体检结果，为" + scopeLabel(d) + "生成一份处理草稿。\n"
    + "覆盖链完整度 " + (d.completeness == null ? 100 : d.completeness) + "%，共 " + (d.totalGaps || 0) + " 条待补。\n"
    + lines.join("\n\n")
    + "\n请按「先补哪一段、由谁做、做完后如何验证」给出排序建议，并指出可以合并处理的同类项。"
    + "只输出建议草稿供人工确认：不要创建或修改任何需求、工作项、用例或计划，不要编造未列出的对象、数字或人名。";
}

function selectionPrompt(items){
  var lines = items.slice(0, 20).map(function(it, i){
    var r = it.row;
    if(it.cat === "no-task") return (i + 1) + ". [需求] " + (r.title || "") + " · " + (DEMAND_STATUS[r.status] || r.status || "") + " · " + (r.ownerName || "未指派");
    if(it.cat === "no-case") return (i + 1) + ". [工作项] " + (r.title || "") + " · " + colName(r.boardColumn) + " · " + (r.moduleName || "未归档");
    return (i + 1) + ". [用例] " + (r.title || "") + " · " + (r.priority || "") + " · " + (r.moduleName || "未归档");
  });
  return "请为沙漏中以下链路缺口生成处理草稿：" + scopeLabel(hs.data) + "，共选中 " + items.length + " 项。\n"
    + lines.join("\n")
    + (items.length > lines.length ? "\n（其余 " + (items.length - lines.length) + " 项未列出）" : "")
    + "\n按对象类型分别给出：需求 → 建议拆解的工作项；工作项 → 建议补充的用例；用例 → 建议加入的测试计划与必测判断。"
    + "只输出草稿供人工确认：不要创建或修改任何对象，不要编造未列出的字段或人名。";
}

function openAI(prompt){
  if(!readAiPref()){
    toast("AI 助手尚未开启：在「个人设置 → AI 设置」配置后可用", "warn");
    return;
  }
  openAssistantLazy(prompt, { send: true })
    .catch(function(ex){ toast(ex && ex.message || "打开 AI 助手失败", "bad"); });
}

function openCase(reqId, caseId){
  if(!caseId) return;
  try{ history.pushState(null, "", "#/testcases"); }catch(e){ window.location.hash = "#/testcases"; }
  setReturnOrigin({ view:"health", label:"链路体检" });
  showView("testcases");
  import("./testcases.js").then(function(m){
    if(!m) return;
    if(reqId) m.setTcProject(reqId);
    m.setTcMode("cases");
    return m.openCaseInProject(reqId, caseId);
  }).catch(function(){ toast("用例详情打开失败，请到测试页查看", "warn"); });
}

function openVersion(reqId, versionId){
  if(!versionId) return;
  var h = "#/version?id=" + encodeURIComponent(versionId)
    + (reqId ? "&reqId=" + encodeURIComponent(reqId) : "")
    + "&tab=releases";
  try{ history.pushState(null, "", h); }catch(e){ window.location.hash = h; }
  setReturnOrigin({ view:"health", label:"链路体检" });
  showView("version");
}

function exportAll(){
  if(!hs.data){ toast("还没有体检结果", "warn"); return; }
  var d = hs.data;
  var out = [];
  function add(cat, rows){
    var meta = CAT_BY_KEY[cat];
    rows.forEach(function(r){
      if(cat === "no-task"){
        out.push(["需求无工作项", demandNoText(r.demandNo), r.title || "", r.projectName || "",
          DEMAND_STATUS[r.status] || r.status || "", r.ownerName || "", r.createdAt || ""]);
      }else if(cat === "no-case"){
        out.push(["工作项无用例", itemNoText(r.itemNo), r.title || "", r.projectName || "",
          colName(r.boardColumn) + (r.moduleName ? " · " + r.moduleName : ""), r.ownerName || "",
          (r.demandTitle ? "需求：" + r.demandTitle + " · " : "") + (r.updatedAt || "")]);
      }else if(cat === "no-plan"){
        out.push(["用例不在计划", r.caseNo || "", r.title || "", r.projectName || "",
          (r.priority ? priName(r.priority) : "") + (r.failedCount ? " · 近90天失败 " + r.failedCount : ""),
          "", (r.lastRunAt ? "上次执行 " + r.lastRunAt : "从未执行")]);
      }else{
        out.push(["发布无测试证据", "", r.versionName || "", r.projectName || "",
          (r.taskCount || 0) + " 个工作项 · " + (r.planCount || 0) + " 个计划", "",
          (r.releasedAt || "") + " · " + (r.reason || "")]);
      }
    });
  }
  var pending = CATS.map(function(c){
    var acc = [];
    var offset = 0;
    function loop(){
      return API.get("/api/chain-health/gaps", {
        cat:c.key, reqId:d.reqId, versionId:d.versionId || "", offset:offset, limit:100
      }).then(function(page){
        var rows = (page && page.rows) || [];
        acc = acc.concat(rows);
        offset += rows.length;
        if(page && page.hasMore && rows.length && offset < 1000) return loop();
        add(c.key, acc);
      }).catch(function(){ add(c.key, hs.rows[c.key] || []); });
    }
    return loop();
  });
  Promise.all(pending).then(function(){
    var name = d.scope === "version" ? (d.versionName || "版本") : (d.reqName || "项目");
    var day = String(new Date().toISOString()).slice(0, 10);
    downloadCsv("链路体检-" + name + "-" + day + ".csv", [["缺口类型","编号","标题","项目","状态 / 模块","负责人","时间 / 说明"]].concat(out));
    toast("已导出 " + out.length + " 条缺口", "ok");
  });
}

function wire(){
  var body = bodyEl();
  if(!body) return;
  body.addEventListener("change", function(e){
    var project = e.target.closest("[data-ch-project]");
    if(project){ onProjectChange(project); return; }
    var version = e.target.closest("[data-ch-version]");
    if(version){ onVersionChange(version); return; }
    var all = e.target.closest("[data-ch-all]");
    if(all){ toggleGroup(all.getAttribute("data-ch-all"), all.checked); return; }
    var sel = e.target.closest("[data-ch-sel]");
    if(sel){
      var key = sel.getAttribute("data-ch-sel");
      if(sel.checked) hs.sel[key] = true; else delete hs.sel[key];
      syncSelUI();
      return;
    }
  });
  body.addEventListener("click", function(e){
    var cat = e.target.closest("[data-ch-cat]");
    if(cat){ applyCat(cat.getAttribute("data-ch-cat")); return; }
    if(e.target.closest("[data-ch-recheck]")){
      hs.data = null;
      hs.error = "";
      loadAll();
      return;
    }
    if(e.target.closest("[data-ch-export]")){ exportAll(); return; }
    if(e.target.closest("[data-ch-sel-clear]")){ hs.sel = {}; syncSelUI(); return; }
    if(e.target.closest("[data-ch-ai-all]")){ openAI(healthPromptAll(hs.data)); return; }
    if(e.target.closest("[data-ch-ai-sel]")){
      var items = selectionItems();
      if(!items.length){ toast("先勾选要处理的缺口", "warn"); return; }
      openAI(selectionPrompt(items));
      return;
    }
    var rowAI = e.target.closest("[data-ch-row-ai]");
    if(rowAI){
      var kind = rowAI.getAttribute("data-ch-row-ai");
      var id = rowAI.getAttribute("data-ch-row-id");
      var item = itemByKey(rowKey(kind, id));
      if(item) openAI(assistantPromptFor(kind, item.row));
      return;
    }
    var catAI = e.target.closest("[data-ch-cat-ai]");
    if(catAI){
      var ck = catAI.getAttribute("data-ch-cat-ai");
      var rows = hs.rows[ck] || [];
      if(!rows.length){ toast("这一类还没有可用明细，先加载更多", "warn"); return; }
      var lines = rows.slice(0, 10).map(function(r, i){
        return (i + 1) + ". " + (ck === "no-task" ? "需求" : "工作项") + "「" + (r.title || "") + "」";
      });
      openAI("请为" + scopeLabel(hs.data) + "的下列" + (ck === "no-task" ? "需求" : "工作项")
        + "批量生成" + (ck === "no-task" ? "工作项拆解" : "测试用例") + "草稿：\n" + lines.join("\n")
        + (catCount(hs.data, ck) > lines.length ? "\n（其余 " + (catCount(hs.data, ck) - lines.length) + " 条未列出）" : "")
        + "\n每项给出目标、关键步骤与验收要点。只输出草稿供人工确认：不要创建或修改任何对象，不要编造未列出的字段或人名。");
      return;
    }
    var more = e.target.closest("[data-ch-more]");
    if(more){ loadMore(more.getAttribute("data-ch-more"), more); return; }
    var openCaseBtn = e.target.closest("[data-ch-open-case]");
    if(openCaseBtn){
      openCase(openCaseBtn.getAttribute("data-ch-open-req"), openCaseBtn.getAttribute("data-ch-open-case"));
      return;
    }
    var openVer = e.target.closest("[data-ch-open-version]");
    if(openVer){
      openVersion(openVer.getAttribute("data-ch-open-req"), openVer.getAttribute("data-ch-open-version"));
      return;
    }
    if(e.target.closest("[data-empty-action]")){
      hs.data = null;
      hs.error = "";
      loadAll();
    }
  });
}

/* popstate：同页改 ?reqId / ?versionId 时按新范围重取 */
function refreshFromHash(){
  var q = hashQuery();
  var reqId = q.reqId || "";
  var versionId = q.versionId || "";
  if(reqId === hs.reqId && versionId === hs.versionId) return;
  hs.reqId = reqId || hs.reqId;
  hs.versionId = versionId;
  hs.data = null;
  hs.error = "";
  hs.sel = {};
  hs.cat = "all";
  loadAll();
}

export { enterHealthView, refreshFromHash };
