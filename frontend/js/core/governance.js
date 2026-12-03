/* core/governance · 关联治理：缺口清单、规则/模型归因、批量写入与撤销
   零模型也能用：清单与候选由规则产出，模型只复核排序；写入一律人工确认。 */

import { API } from "./api.js";
import { renderFilterChips, saveViewState } from "./filters-ui.js";
import { icon } from "./icons.js";
import { showView } from "./router.js";
import { openTaskById } from "./task-actions.js";
import { rt, state } from "./state.js";
import { UI, esc, toast, toastAction } from "./ui.js";
import { typeName } from "../lib/format.js";

var KINDS = [
  { key: "task_unlinked", label: "工作项无需求", icon: "alert",
    hint: "工作项还没有关联需求；选中后可生成归因建议，确认后才写入。" },
  { key: "demand_no_task", label: "需求无工作项", icon: "alertCircle",
    hint: "需求还没有拆出工作项；打开需求详情，可从同项目的未关联工作项里挑选。" },
  { key: "demand_no_doc", label: "需求无文档", icon: "docW",
    hint: "需求还没有关联文档；打开需求详情的「关联」页添加。" }
];
var LOW_CONFIDENCE = 0.6;

var gov = {
  kind: "task_unlinked",
  projectId: "",
  includeIgnored: false,
  counts: {},
  rows: [],
  selected: {},
  loading: false,
  seq: 0,
  page: 1,
  pageSize: 30,
  total: 0,
  scan: null,
  scanBusy: false
};
var projectsPending = false;

function kindMeta(key){
  for(var i = 0; i < KINDS.length; i++) if(KINDS[i].key === key) return KINDS[i];
  return KINDS[0];
}
function pct(v){
  var n = Number(v);
  if(!isFinite(n)) return "";
  return Math.round(n * 100) + "%";
}
function countOf(key){
  var v = gov.counts ? gov.counts[key] : null;
  return v == null ? 0 : Number(v) || 0;
}
function selectedIds(){
  return gov.rows.filter(function(r){ return gov.selected[r.id] && !r.ignored; }).map(function(r){ return r.id; });
}
function selectedIgnoredIds(){
  return gov.rows.filter(function(r){ return gov.selected[r.id] && r.ignored; }).map(function(r){ return r.id; });
}
function shortTime(v){
  var s = String(v || "");
  return s ? s.slice(0, 16) : "—";
}

/* ==================== 设置页：治理清单 ==================== */

function enterGovernance(){
  var body = document.getElementById("govBody");
  if(!body) return;
  if(!body.__govWired){
    body.__govWired = true;
    body.addEventListener("click", onGovClick);
    body.addEventListener("change", onGovChange);
  }
  ensureProjects();
  render();
  loadOverview();
  loadScanState();
}

function loadScanState(){
  API.get("/api/governance/scan").then(function(s){
    gov.scan = s || null;
    render();
  }).catch(function(){
    gov.scan = null;
  });
}

function scanTotal(s){
  var counts = (s && s.lastCounts) || {};
  return Object.keys(counts).reduce(function(n, k){ return n + (Number(counts[k]) || 0); }, 0);
}

function scanHTML(){
  var s = gov.scan;
  if(!s) return "";
  var on = !!s.enabled;
  var total = scanTotal(s);
  var chip = '<button class="gov-scan-chip' + (on ? " on" : "") + '" type="button"' +
    (s.canManage ? ' data-gov-scan-toggle title="点击' + (on ? "关闭" : "开启") + '每周一 09:00 的关联治理扫描"' : ' disabled title="仅空间主或管理员可配置周扫"') +
    '>' + icon("refresh", 13) + '周扫 周一 09:00 · ' + (on ? "开" : "关") + '</button>';
  var note = s.lastRunAt
    ? ('上次扫描 ' + esc(s.lastRunAt) + (total ? " · " + total + " 项" : " · 无缺口"))
    : "尚未扫描";
  var now = s.canManage
    ? '<button class="btn sm" type="button" data-gov-scan-now title="按当前可见范围立即重新统计">' +
      icon("refresh", 14) + '立即扫描</button>'
    : '';
  return '<div class="gov-scan">' + chip + '<span class="gov-scan-note">' + note + '</span>' + now + '</div>';
}

function toggleScan(){
  if(!gov.scan || !gov.scan.canManage || gov.scanBusy) return;
  var next = !gov.scan.enabled;
  gov.scanBusy = true;
  API.post("/api/governance/scan/toggle", { enabled: next }).then(function(s){
    gov.scanBusy = false;
    gov.scan = s || gov.scan;
    render();
    toast(next ? "已开启每周一 09:00 关联治理扫描" : "已关闭关联治理周扫", "fs");
  }).catch(function(ex){
    gov.scanBusy = false;
    toast(ex.message || "设置失败", "bad");
  });
}

function scanNow(){
  if(gov.scanBusy) return;
  gov.scanBusy = true;
  API.post("/api/governance/scan/run").then(function(s){
    gov.scanBusy = false;
    gov.scan = s || gov.scan;
    render();
    var n = scanTotal(gov.scan);
    toast(n ? ("扫描完成：共 " + n + " 项待处理") : "扫描完成：当前没有关联缺口", n ? "warn" : "fs");
    return loadOverview();
  }).catch(function(ex){
    gov.scanBusy = false;
    toast(ex.message || "扫描失败", "bad");
  });
}

function exportList(){
  var params = { kind: gov.kind };
  if(gov.projectId) params.projectId = gov.projectId;
  if(gov.includeIgnored) params.includeIgnored = "true";
  API.download("/api/governance/export", params, "governance-" + gov.kind + ".csv").then(function(){
    toast("已开始下载清单", "fs");
  }).catch(function(ex){
    toast(ex.message || "导出失败", "bad");
  });
}

function ensureProjects(){
  if(rt.reqsLoaded || projectsPending) return;
  projectsPending = true;
  import("../views/board.js").then(function(m){
    return m.loadReqs();
  }).catch(function(){
    projectsPending = false;
  });
}

function projectOptionsHTML(){
  var list = (rt.reqList || []).slice();
  list.sort(function(a, b){ return String(a.name || "").localeCompare(String(b.name || ""), "zh"); });
  return list.map(function(p){
    return '<option value="' + esc(p.id) + '"' + (gov.projectId === p.id ? " selected" : "") + '>' +
      esc(p.name || p.id) + '</option>';
  }).join("");
}

function batchBarHTML(){
  var picked = selectedIds().length;
  var restore = gov.includeIgnored;
  var html = '';
  if(gov.kind === "task_unlinked" && !restore){
    html += '<button class="btn sm primary" type="button" data-gov-suggest' + (picked ? "" : " disabled") + '>' +
      icon("ai", 14) + '生成归因建议' + (picked ? '<span class="gov-picked">' + picked + '</span>' : '') + '</button>';
  }
  if(restore){
    html += '<button class="btn sm" type="button" data-gov-restore-batch' + (picked ? "" : " disabled") + '>恢复选中' +
      (picked ? '<span class="gov-picked">' + picked + '</span>' : '') + '</button>';
  }else{
    html += '<button class="btn sm ghost" type="button" data-gov-ignore-batch' + (picked ? "" : " disabled") + '>忽略选中' +
      (picked ? '<span class="gov-picked">' + picked + '</span>' : '') + '</button>';
  }
  return html;
}

function render(){
  var body = document.getElementById("govBody");
  if(!body) return;
  var meta = kindMeta(gov.kind);
  var tabs = KINDS.map(function(k){
    var on = k.key === gov.kind;
    return '<button class="gov-tab' + (on ? " on" : "") + '" type="button" role="tab" aria-selected="' + on +
      '" data-gov-kind="' + k.key + '">' + icon(k.icon, 14) +
      '<span>' + k.label + '</span><span class="gov-n" data-gov-n="' + k.key + '">' + countOf(k.key) + '</span></button>';
  }).join("");
  body.innerHTML =
    '<div class="gov-head">' +
      '<div class="gov-head-row"><h3>关联治理</h3>' + scanHTML() + '</div>' +
      '<p class="gov-sub">找出「工作项没有需求 / 需求没有工作项 / 需求没有文档」三类缺口。规则匹配优先，模型只做复核，写入前逐项确认。</p>' +
    '</div>' +
    '<div class="gov-tabs" role="tablist" aria-label="治理类型">' + tabs + '</div>' +
    '<div class="gov-bar">' +
      '<label class="gov-field"><span>项目</span><select data-gov-project aria-label="按项目筛选治理清单">' +
        '<option value="">全部项目</option>' + projectOptionsHTML() + '</select></label>' +
      '<label class="gov-toggle"><input type="checkbox" data-gov-ignored' + (gov.includeIgnored ? " checked" : "") + '> 显示已忽略</label>' +
      '<span class="gov-spacer"></span>' +
      '<span class="gov-hint" data-gov-hint>' + esc(meta.hint) + '</span>' +
      '<button class="btn sm" type="button" data-gov-refresh>' + icon("refresh", 14) + '刷新</button>' +
      '<button class="btn sm" type="button" data-gov-export title="导出当前筛选的清单">' + icon("download", 14) + '导出清单</button>' +
      (gov.kind === "task_unlinked"
        ? '<button class="btn sm ghost" type="button" data-gov-golist title="把未关联需求条件带到工作项列表">去列表查看</button>'
        : '') +
      batchBarHTML() +
    '</div>' +
    '<div class="gov-list" data-gov-list></div>';
  renderRows();
}

function renderRows(){
  var list = document.querySelector("#govBody [data-gov-list]");
  if(!list) return;
  if(gov.loading){
    list.innerHTML = UI.skeletonRows(6);
    return;
  }
  if(!gov.rows.length){
    list.innerHTML = '<div class="gov-empty">' + icon("checkCircle", 22) +
      '<div><b>' + (gov.includeIgnored ? "没有符合条件的记录" : "这里没有待处理项") + '</b>' +
      '<p>' + esc(gov.includeIgnored ? "换个项目或类型看看。" : "保持这个节奏，关联缺口已清空。") + '</p></div></div>';
    return;
  }
  var isTask = gov.kind === "task_unlinked";
  var total = gov.total == null ? gov.rows.length : gov.total;
  var head = '<div class="gov-row gov-row-head" role="row">' +
    '<span class="gov-cbx"></span>' +
    '<span class="gov-name">' + (isTask ? "工作项" : "需求") + '</span>' +
    '<span class="gov-proj">项目</span>' +
    '<span class="gov-status">状态</span>' +
    '<span class="gov-owner">负责人</span>' +
    '<span class="gov-time">更新</span>' +
    '<span class="gov-acts"></span></div>';
  list.innerHTML = head + gov.rows.map(rowHTML).join("") + pagerHTML(total);
}

function pagerHTML(total){
  if(!total) return "";
  var pages = Math.max(1, Math.ceil(total / gov.pageSize));
  return '<div class="gov-pager"><span>共 ' + total + ' 条 · 第 ' + gov.page + ' / ' + pages + ' 页</span>' +
    '<div class="gov-pager-acts">' +
      '<button class="btn xs" type="button" data-gov-page="' + (gov.page - 1) + '"' + (gov.page <= 1 ? " disabled" : "") + '>上一页</button>' +
      '<button class="btn xs" type="button" data-gov-page="' + (gov.page + 1) + '"' + (gov.page >= pages ? " disabled" : "") + '>下一页</button>' +
    '</div></div>';
}

function rowHTML(r){
  var isTask = gov.kind === "task_unlinked";
  var checked = !!gov.selected[r.id];
  var label = isTask ? String(r.itemType || "").trim() : "";
  var typeChip = label && typeName(label) !== label
    ? '<span class="gov-type">' + esc(typeName(label)) + '</span>'
    : (label ? '<span class="gov-type">' + esc(label) + '</span>' : "");
  var no = r.demandNo ? '<span class="gov-no">' + esc(r.demandNo) + '</span>' : "";
  var acts;
  if(r.ignored){
    acts = '<button class="btn xs" type="button" data-gov-unignore="' + esc(r.id) + '">恢复提示</button>';
  }else{
    acts = (isTask ? '<button class="btn xs" type="button" data-gov-attr="' + esc(r.id) + '">' + icon("ai", 13) + 'AI 归因</button>' : '') +
      '<button class="btn xs ghost" type="button" data-gov-ignore="' + esc(r.id) + '">忽略</button>';
  }
  return '<div class="gov-row' + (r.ignored ? " is-ignored" : "") + '" role="row" data-gov-row="' + esc(r.id) + '">' +
    '<span class="gov-cbx"><input type="checkbox" data-gov-check="' + esc(r.id) + '"' + (checked ? " checked" : "") +
      ' aria-label="选择：' + esc(r.title) + '"></span>' +
    '<span class="gov-name"><button class="gov-link" type="button" data-gov-open="' + esc(r.id) + '">' + esc(r.title) + '</button>' +
      no + typeChip + (r.ignored ? '<span class="gov-ignored-tag">已忽略</span>' : '') + '</span>' +
    '<span class="gov-proj" title="' + esc(r.projectName || "") + '">' + esc(r.projectName || "—") + '</span>' +
    '<span class="gov-status">' + esc(r.status || "—") + '</span>' +
    '<span class="gov-owner">' + esc(r.owner || "—") + '</span>' +
    '<span class="gov-time">' + esc(shortTime(r.updatedAt)) + '</span>' +
    '<span class="gov-acts">' + acts + '</span></div>';
}

function loadOverview(opts){
  var seq = ++gov.seq;
  gov.loading = true;
  renderRows();
  var params = { kind: gov.kind, page: gov.page, pageSize: gov.pageSize };
  if(gov.projectId) params.projectId = gov.projectId;
  if(gov.includeIgnored) params.includeIgnored = "true";
  return API.get("/api/governance/overview", params).then(function(data){
    if(seq !== gov.seq) return;
    gov.loading = false;
    gov.counts = (data && data.counts) || {};
    gov.rows = (data && data.rows) || [];
    gov.total = data && data.total != null ? data.total : gov.rows.length;
    gov.page = data && data.page ? data.page : gov.page;
    gov.pageSize = data && data.pageSize ? data.pageSize : gov.pageSize;
    pruneSelection();
    render();
    if(opts && opts.scanToast){
      var sum = 0;
      Object.keys(gov.counts).forEach(function(k){ sum += Number(gov.counts[k]) || 0; });
      toast(sum ? ("扫描完成：共 " + sum + " 项待处理") : "扫描完成：当前没有关联缺口", sum ? "warn" : "fs");
    }
  }).catch(function(ex){
    if(seq !== gov.seq) return;
    gov.loading = false;
    var list = document.querySelector("#govBody [data-gov-list]");
    if(list) list.innerHTML = UI.errorState(ex.message || "治理清单加载失败");
  });
}

function pruneSelection(){
  var keep = {};
  gov.rows.forEach(function(r){ if(gov.selected[r.id]) keep[r.id] = true; });
  gov.selected = keep;
}

function onGovChange(e){
  if(e.target.closest("[data-gov-project]")){
    gov.projectId = e.target.value || "";
    gov.selected = {};
    gov.page = 1;
    render();
    loadOverview();
    return;
  }
  if(e.target.closest("[data-gov-ignored]")){
    gov.includeIgnored = !!e.target.checked;
    gov.selected = {};
    gov.page = 1;
    render();
    loadOverview();
    return;
  }
  if(e.target.closest("[data-gov-check]")){
    var id = e.target.closest("[data-gov-check]").dataset.govCheck;
    if(e.target.checked) gov.selected[id] = true; else delete gov.selected[id];
    render();
  }
}

function onGovClick(e){
  var kindBtn = e.target.closest("[data-gov-kind]");
  if(kindBtn){
    var k = kindBtn.dataset.govKind;
    if(k !== gov.kind){
      gov.kind = k;
      gov.selected = {};
      gov.page = 1;
      render();
      loadOverview();
    }
    return;
  }
  if(e.target.closest("[data-gov-refresh]")){ loadOverview(); return; }
  if(e.target.closest("[data-gov-export]")){ exportList(); return; }
  if(e.target.closest("[data-gov-scan-toggle]")){ toggleScan(); return; }
  if(e.target.closest("[data-gov-scan-now]")){ scanNow(); return; }
  var pageBtn = e.target.closest("[data-gov-page]");
  if(pageBtn){
    if(pageBtn.disabled) return;
    var p = parseInt(pageBtn.dataset.govPage, 10);
    if(!isFinite(p) || p < 1 || p === gov.page) return;
    gov.page = p;
    gov.selected = {};
    loadOverview();
    return;
  }
  if(e.target.closest("[data-gov-golist]")){ goUnlinkedList(); return; }
  var open = e.target.closest("[data-gov-open]");
  if(open){ openRow(open.dataset.govOpen); return; }
  var attr = e.target.closest("[data-gov-attr]");
  if(attr){ openTaskAttribution(attr.dataset.govAttr, { onApplied: loadOverview }); return; }
  if(e.target.closest("[data-gov-suggest]")){
    var ids = selectedIds();
    if(!ids.length){ toast("请先勾选要归因的工作项", "warn"); return; }
    if(ids.length > 20){ toast("一次最多为 20 个工作项生成建议，请减少勾选", "warn"); return; }
    openTaskAttribution(ids, { onApplied: loadOverview });
    return;
  }
  var ignore = e.target.closest("[data-gov-ignore]");
  if(ignore){ ignoreRows([ignore.dataset.govIgnore], true); return; }
  var unignore = e.target.closest("[data-gov-unignore]");
  if(unignore){ ignoreRows([unignore.dataset.govUnignore], false); return; }
  if(e.target.closest("[data-gov-ignore-batch]")){
    var pick = selectedIds();
    if(!pick.length){ toast("请先勾选要忽略的项", "warn"); return; }
    ignoreRows(pick, true);
    return;
  }
  if(e.target.closest("[data-gov-restore-batch]")){
    var back = selectedIgnoredIds();
    if(!back.length){ toast("请先勾选要恢复的项", "warn"); return; }
    ignoreRows(back, false);
    return;
  }
}

function openRow(id){
  if(gov.kind === "task_unlinked"){
    openTaskById(id);
    return;
  }
  import("../views/demands.js").then(function(m){
    if(m && m.openDemandDetailById) m.openDemandDetailById(id);
  }).catch(function(){
    toast("需求详情加载失败", "bad");
  });
}

function goUnlinkedList(){
  state.unlinked = true;
  saveViewState();
  showView("list");
  renderFilterChips();
  toast("已按「未关联需求」筛选工作项列表", "fs");
}

/* ==================== 忽略 / 恢复 ==================== */

function ignoreRows(ids, ignored){
  if(!ids || !ids.length) return;
  var ask = ignored
    ? UI.showPrompt({
        title: ids.length > 1 ? "忽略 " + ids.length + " 项提示" : "忽略此提示",
        desc: "忽略后不再计入清单缺口，可在「显示已忽略」里恢复。",
        label: "原因（可选，仅留痕）",
        placeholder: "例如：历史数据、暂不处理",
        multiline: true,
        okText: "忽略"
      })
    : Promise.resolve("");
  ask.then(function(reason){
    if(reason === null) return;
    UI.syncBusy(true);
    var failed = 0;
    var chain = Promise.resolve();
    ids.forEach(function(id){
      chain = chain.then(function(){
        return API.post("/api/governance/ignore", {
          kind: gov.kind, targetId: id, ignored: ignored, reason: reason || null
        }).catch(function(){ failed++; });
      });
    });
    chain.then(function(){
      UI.syncBusy(false);
      if(failed) toast((ignored ? "已忽略 " : "已恢复 ") + (ids.length - failed) + " 项，" + failed + " 项失败", "warn");
      else toast(ignored ? (ids.length > 1 ? "已忽略 " + ids.length + " 项" : "已忽略，可在「显示已忽略」里恢复") : "已恢复提示", "fs");
      loadOverview();
    });
  });
}

/* ==================== 归因建议弹窗 ==================== */

function openTaskAttribution(taskId, opts){
  var ids = Array.isArray(taskId) ? taskId.filter(Boolean) : [taskId].filter(Boolean);
  openAttributionDialog(ids, opts || {});
}

function openAttributionDialog(ids, opts){
  if(!ids.length){ toast("请先选择工作项", "warn"); return; }
  ids = ids.slice(0, 20);
  var layer = document.createElement("div");
  layer.className = "modal-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-label", "关联归因建议");
  layer.innerHTML =
    '<div class="sheet md gov-attr-sheet">' +
      '<div class="sheet-head"><div style="flex:1 1 auto;min-width:0">' +
        '<h2>关联归因建议</h2>' +
        '<div class="desc">规则按标题与摘要匹配同项目的在办需求；模型可用时会复核排序。<b>不会自动写入</b>，确认后才会关联。</div>' +
      '</div><button class="icon-btn sm" type="button" data-gov-attr-x aria-label="关闭">' + icon("close", 15) + '</button></div>' +
      '<div class="sheet-body" data-gov-attr-body>' +
        '<div class="gov-attr-loading">' + icon("ai", 16) + '<span>正在生成建议…（规则匹配' + (ids.length > 1 ? " + 模型复核" : " + 模型复核") + '）</span></div>' +
      '</div>' +
      '<div class="sheet-foot"><span class="hint" data-gov-attr-hint>勾选要关联的需求后再确认</span>' +
        '<button class="btn" type="button" data-gov-attr-x>取消</button>' +
        '<button class="btn primary" type="button" data-gov-attr-apply disabled>确认关联</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(layer);
  UI.openModal(layer, "[data-gov-attr-x]");

  var attr = { items: [], ownerFor: {} };
  layer.addEventListener("click", function(e){
    if(e.target.closest("[data-gov-attr-x]")){ UI.closeModal(layer); return; }
    if(e.target.closest("[data-gov-attr-apply]")){ applyAttribution(layer, attr, opts); return; }
  });
  layer.addEventListener("change", function(e){
    if(e.target.closest("[data-gov-cand], [data-gov-owner]")) syncAttrFoot(layer);
  });

  API.post("/api/governance/suggest", { taskIds: ids }).then(function(res){
    if(!layer.isConnected) return;
    attr.items = (res && res.items) || [];
    attr.ownerFor = {};
    attr.items.forEach(function(it){
      if(it.owner && it.owner.userId) attr.ownerFor[it.taskId] = it.owner;
    });
    renderAttrBody(layer, res, attr);
  }).catch(function(ex){
    if(!layer.isConnected) return;
    var body = layer.querySelector("[data-gov-attr-body]");
    if(body) body.innerHTML = '<div class="gov-attr-error">' + icon("alertCircle", 18) +
      '<div><b>建议生成失败</b><p>' + esc(ex.message || "请稍后重试") + '</p></div></div>';
  });
}

function renderAttrBody(layer, res, attr){
  var body = layer.querySelector("[data-gov-attr-body]");
  if(!body) return;
  var items = attr.items;
  if(!items.length){
    body.innerHTML = '<div class="gov-attr-empty">' + icon("checkCircle", 20) +
      '<div><b>没有需要归因的工作项</b><p>所选工作项已关联需求，或没有所属项目。</p></div></div>';
    return;
  }
  var note = "";
  if(res && res.degraded){
    note = '<div class="gov-attr-note">' + icon("infoCircle", 14) + '<span>' +
      esc(res.degradedReason || "模型不可用，已按规则排序，请人工判断。") + '</span></div>';
  }else if(res && res.modelUsed){
    note = '<div class="gov-attr-note ok">' + icon("ai", 14) + '<span>已用模型复核候选排序与置信度。</span></div>';
  }
  var picked = {};
  items.forEach(function(it){
    var top = null;
    (it.candidates || []).some(function(c){ if(!c.lowConfidence){ top = c; return true; } return false; });
    picked[it.taskId] = top ? top.demandId : "";
  });
  attr.defaultPick = picked;
  body.innerHTML = note + items.map(function(it){ return attrItemHTML(it, picked[it.taskId]); }).join("");
  syncAttrFoot(layer);
}

function attrItemHTML(it, chosen){
  var cands = it.candidates || [];
  var rows = "";
  if(cands.length){
    rows += '<label class="gov-cand is-skip"><input type="radio" name="gc-' + esc(it.taskId) + '" data-gov-cand data-gov-task="' + esc(it.taskId) + '" value=""' +
      (chosen ? "" : " checked") + '><span class="gov-cand-main"><span class="gov-cand-t">保持未关联 / 稍后处理</span></span></label>';
    cands.forEach(function(c){
      var on = chosen && chosen === c.demandId;
      rows += '<label class="gov-cand' + (c.lowConfidence ? " low" : "") + '">' +
        '<input type="radio" name="gc-' + esc(it.taskId) + '" data-gov-cand data-gov-task="' + esc(it.taskId) +
          '" data-gov-demand="' + esc(c.demandId) + '" value="' + esc(c.demandId) + '"' + (on ? " checked" : "") + '>' +
        '<span class="gov-cand-main"><span class="gov-cand-t">' +
          (c.demandNo ? '<i class="gov-no">' + esc(c.demandNo) + '</i> ' : '') + esc(c.title) + '</span>' +
          '<span class="gov-cand-r">' + esc(c.reason || "") + '</span></span>' +
        '<span class="gov-conf' + (c.lowConfidence ? " low" : "") + '" title="' +
          (c.lowConfidence ? "低置信度，默认不勾选" : "置信度") + '">' + pct(c.confidence) + '</span></label>';
    });
  }else{
    rows = '<p class="gov-cand-none">同项目没有在办需求可比对；可能要先建需求，或补全工作项标题。</p>';
  }
  var owner = "";
  if(it.owner && it.owner.userId){
    owner = '<label class="gov-owner"><input type="checkbox" data-gov-owner="' + esc(it.taskId) + '">' +
      '<span>同时把负责人改为 <b>' + esc(it.owner.name || "") + '</b></span>' +
      '<span class="gov-conf' + (it.owner.confidence < LOW_CONFIDENCE ? " low" : "") + '">' + pct(it.owner.confidence) + '</span>' +
      '<span class="gov-owner-r">' + esc(it.owner.reason || "") + '</span></label>';
  }
  return '<div class="gov-attr-item" data-gov-attr-item="' + esc(it.taskId) + '">' +
    '<div class="gov-attr-head"><b>' + esc(it.title) + '</b>' +
      '<span class="gov-attr-proj">' + esc(it.projectName || "—") + '</span></div>' +
    '<div class="gov-cands">' + rows + '</div>' + owner + '</div>';
}

function syncAttrFoot(layer){
  var n = 0;
  layer.querySelectorAll("input[data-gov-cand]:checked").forEach(function(i){ if(i.dataset.govDemand) n++; });
  var owners = layer.querySelectorAll("input[data-gov-owner]:checked").length;
  var hint = layer.querySelector("[data-gov-attr-hint]");
  if(hint){
    hint.innerHTML = n
      ? ("将关联 <b>" + n + "</b> 项" + (owners ? ("，并调整 <b>" + owners + "</b> 个负责人") : ""))
      : "勾选要关联的需求后再确认";
  }
  var btn = layer.querySelector("[data-gov-attr-apply]");
  if(btn) btn.disabled = n === 0;
}

function applyAttribution(layer, attr, opts){
  var items = {};
  layer.querySelectorAll("input[data-gov-cand]:checked").forEach(function(inp){
    var tid = inp.dataset.govTask, did = inp.dataset.govDemand;
    if(!tid || !did) return;
    var row = { taskId: tid, demandId: did };
    var ow = layer.querySelector('input[data-gov-owner="' + tid + '"]');
    if(ow && ow.checked && attr.ownerFor[tid]){
      row.ownerUserId = attr.ownerFor[tid].userId;
      row.ownerName = attr.ownerFor[tid].name;
    }
    items[tid] = row;
  });
  var list = Object.keys(items).map(function(k){ return items[k]; });
  if(!list.length){ toast("还没有选择要关联的需求", "warn"); return; }
  var btn = layer.querySelector("[data-gov-attr-apply]");
  if(btn){ btn.disabled = true; btn.textContent = "写入中…"; }
  API.post("/api/governance/apply", { items: list }).then(function(r){
    UI.closeModal(layer);
    notifyApplied(r, opts);
  }).catch(function(ex){
    if(btn){ btn.disabled = false; btn.textContent = "确认关联"; }
    toast(ex.message || "写入失败", "bad");
  });
}

function notifyApplied(r, opts){
  var updated = r && r.updated ? r.updated : 0;
  var failed = r && r.failed ? r.failed.length : 0;
  if(updated){
    var msg = "已关联 " + updated + " 项工作项" + (r.batchNo ? "（批次 " + r.batchNo + "）" : "");
    if(failed) toast(msg + "，" + failed + " 项失败", "warn");
    else toastAction(msg, "撤销", function(){ undoBatch(r.batchId); }, "fs", 9000);
  }else{
    toast(failed ? "没有写入成功，请查看提示后重试" : "没有需要写入的项", "warn");
  }
  if(opts && opts.onApplied) opts.onApplied();
}

function undoBatch(batchId){
  if(!batchId){ toast("缺少批次号，无法撤销", "warn"); return; }
  API.post("/api/governance/undo", { batchId: batchId }).then(function(r){
    var restored = r && r.restored ? r.restored : 0;
    var skipped = r && r.skipped ? r.skipped.length : 0;
    if(restored && !skipped) toast("已撤销 " + restored + " 项", "fs");
    else if(restored) toast("已撤销 " + restored + " 项，" + skipped + " 项已被他人修改未撤销", "warn");
    else toast(skipped ? "没有可撤销的项：已被他人修改" : "没有可撤销的项", "warn");
    if(gov.rows.length || gov.counts) loadOverview();
  }).catch(function(ex){
    toast(ex.message || "撤销失败", "bad");
  });
}

/* ==================== 需求详情：关联与覆盖 ==================== */

function mountDemandGovernance(layer, d, opts){
  var box = layer.querySelector("#demGovernance");
  if(!box || !d) return;
  box.hidden = false;
  box.innerHTML = '<div class="read-card-head"><h3>关联治理</h3></div>' +
    '<div class="gov-dem-body" data-gov-dem-body><div class="gov-dem-loading">' + icon("refresh", 14) + ' 加载中…</div></div>';
  API.get("/api/governance/demand/" + encodeURIComponent(d.id)).then(function(v){
    if(!layer.isConnected) return;
    renderDemandGovernance(layer, box, d, v, opts || {});
  }).catch(function(ex){
    if(!layer.isConnected) return;
    var body = box.querySelector("[data-gov-dem-body]");
    if(body) body.innerHTML = '<p class="foot-note">' + esc(ex.message || "关联治理加载失败") + '</p>';
  });
}

function renderDemandGovernance(layer, box, d, v, opts){
  box.innerHTML = '<div class="read-card-head"><h3>关联治理</h3>' +
    '<span class="foot-note">缺口与建议</span></div><div class="gov-dem-body" data-gov-dem-body></div>';
  var body = box.querySelector("[data-gov-dem-body]");
  var taskCount = v.taskCount || 0, docCount = v.docCount || 0;
  var tips = [];
  if(docCount === 0) tips.push("还没有关联文档，可在下方「关联文档」里添加。");
  if(taskCount === 0) tips.push("还没有关联工作项，可在「交付」页拆分为工作项。");
  var facts = '<div class="gov-dem-facts">' +
    '<span class="gov-dem-fact"><b>' + taskCount + '</b><span>关联工作项</span></span>' +
    '<span class="gov-dem-fact"><b>' + docCount + '</b><span>关联文档</span></span></div>';
  var sugs = v.suggestions || [];
  var canWrite = opts.writable !== false;
  var sugHTML = "";
  if(sugs.length){
    sugHTML = '<div class="gov-dem-sug">' +
      '<div class="gov-dem-sug-head"><span>同项目还有 ' + sugs.length + ' 个未关联工作项，可能属于本需求</span>' +
        (canWrite ? '<button class="btn sm primary" type="button" data-gov-dem-apply>关联选中</button>' : '') + '</div>' +
      '<div class="gov-dem-sug-list">' + sugs.map(function(s){
        return '<label class="gov-dem-sug-row">' +
          '<input type="checkbox" data-gov-dem-check="' + esc(s.taskId) + '"' +
            (s.lowConfidence ? "" : " checked") + (canWrite ? "" : " disabled") + '>' +
          '<span class="gov-dem-sug-t">' + esc(s.title) + '</span>' +
          '<span class="gov-dem-sug-meta">' + esc(s.owner || "未指派") +
            '<span class="gov-conf' + (s.lowConfidence ? " low" : "") + '">' + pct(s.confidence) + '</span></span>' +
          '</label>';
      }).join("") + '</div>' +
      '<p class="gov-dem-sug-foot">置信度低于 ' + pct(LOW_CONFIDENCE) + ' 的默认不勾选' +
        (canWrite ? '；勾选后点「关联选中」写入，可撤销。' : '；你没有该项目的写权限，只能查看建议。') + '</p>' +
      '</div>';
  }else if(v.projectId && !["done", "closed", "rej", "canceled"].includes(v.status)){
    sugHTML = '<p class="gov-dem-tip">同项目暂未找到标题相近的未关联工作项。</p>';
  }
  body.innerHTML = facts +
    (tips.length ? '<ul class="gov-dem-tips">' + tips.map(function(t){ return '<li>' + esc(t) + '</li>'; }).join("") + '</ul>' : '') +
    sugHTML;
  var applyBtn = body.querySelector("[data-gov-dem-apply]");
  if(applyBtn) applyBtn.addEventListener("click", function(){ applyDemandLinks(layer, body, d, v, opts); });
}

function applyDemandLinks(layer, body, d, v, opts){
  var ids = [];
  body.querySelectorAll("[data-gov-dem-check]:checked").forEach(function(cb){ ids.push(cb.dataset.govDemCheck); });
  if(!ids.length){ toast("请先勾选要关联的工作项", "warn"); return; }
  var items = ids.map(function(id){ return { taskId: id, demandId: v.demandId }; });
  var btn = body.querySelector("[data-gov-dem-apply]");
  if(btn){ btn.disabled = true; btn.textContent = "写入中…"; }
  API.post("/api/governance/apply", { items: items }).then(function(r){
    notifyApplied(r, null);
    if(opts && opts.onApplied) opts.onApplied();
    mountDemandGovernance(layer, d, opts);
  }).catch(function(ex){
    if(btn){ btn.disabled = false; btn.textContent = "关联选中"; }
    toast(ex.message || "写入失败", "bad");
  });
}

if(typeof window !== "undefined"){
  window.addEventListener("ds:reqs-loaded", function(){
    projectsPending = false;
    var pane = document.getElementById("set-governance");
    if(pane && !pane.hidden && document.body.dataset.view === "settings") render();
  });
}

export { enterGovernance, mountDemandGovernance, openTaskAttribution };
