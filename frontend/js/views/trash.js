/* views/trash · 工作项回收站：筛选、分页、批量恢复、详情与空间主彻底删除 */

import { API } from "../core/api.js";
import { APP_LIMITS } from "../core/app-limits.js";
import { $ } from "../core/dom.js";
import { catNameById, memberNameById, rt } from "../core/state.js";
import { UI, esc, toast } from "../core/ui.js";
import { bindRetry } from "../core/utils.js";
import { CAT_DEFAULT_COLOR, colMeta, colName, fmtTs, itemNoText } from "../lib/format.js";
import { loadBoard, loadReqs } from "./board.js";

var tr = { q: "", reqId: "", deletedBy: "", days: "", offset: 0, limit: 20,
  items: [], total: 0, loading: false, selected: {}, expanded: {} };
var tv = {};
var optionsWs = "";
var bound = false;
var loadSeq = 0;

function isOwner(){
  return !!(rt.currentWs && rt.currentWs.myRole === "owner");
}
function reqName(t){
  if(t.reqName) return t.reqName;
  if(!t.reqId) return "未关联项目";
  var hit = (rt.reqList || []).filter(function(r){ return r && r.id === t.reqId; })[0];
  return (hit && hit.name) || "已删除项目";
}
function listParams(offset){
  return {
    q: tr.q || null,
    reqId: tr.reqId || null,
    deletedBy: tr.deletedBy || null,
    days: tr.days || null,
    offset: offset,
    limit: tr.limit
  };
}
function hasFilter(){
  return !!(tr.q || tr.reqId || tr.deletedBy || tr.days);
}

export function loadTrashPage(opts){
  opts = opts || {};
  var seq = ++loadSeq;
  tr.loading = true;
  var append = !!opts.append;
  var offset = append ? tr.offset : 0;
  if(!append) tr.offset = 0;
  if(!append && !opts.silent){
    tv.list.innerHTML = UI.skeletonRows(5);
  }
  API.get("/api/trash", listParams(offset)).then(function(page){
    if(seq !== loadSeq) return;
    tr.loading = false;
    var items = (page && page.items) || [];
    tr.total = Number(page && page.total) || 0;
    if(append) tr.items = tr.items.concat(items);
    else tr.items = items;
    tr.offset = tr.items.length;
    pruneSelection();
    render();
    loadOptions();
  }).catch(function(ex){
    if(seq !== loadSeq) return;
    tr.loading = false;
    tv.list.innerHTML = UI.errorState(ex.message || "回收站加载失败");
    bindRetry(tv.list, function(){ loadTrashPage(); });
  });
}

function pruneSelection(){
  var alive = {};
  tr.items.forEach(function(t){ alive[t.id] = 1; });
  Object.keys(tr.selected).forEach(function(id){ if(!alive[id]) delete tr.selected[id]; });
}

function selectedIds(){
  return Object.keys(tr.selected).filter(function(id){ return tr.selected[id]; });
}

function statusChip(t){
  var meta = colMeta(t.boardColumn);
  var color = meta ? meta.color : CAT_DEFAULT_COLOR;
  return '<span class="tag tag-cat tv-status" style="--tag-c:' + esc(color) + '">'
    + '<span class="dot" aria-hidden="true"></span>' + esc(colName(t.boardColumn) || "未设置状态") + '</span>';
}

function detailHTML(t){
  var parts = [];
  if(t.description){
    parts.push('<div class="tv-desc">' + esc(t.description) + '</div>');
  }
  var meta = [];
  meta.push(t.owner ? "负责人 " + t.owner : "未指派负责人");
  if(t.dueDate) meta.push("截止 " + t.dueDate);
  var cat = catNameById(t.categoryId);
  if(cat) meta.push("分类 " + cat);
  var versions = Array.isArray(t.versionNames) ? t.versionNames.filter(Boolean) : [];
  if(versions.length) meta.push("计划版本 " + versions.join("、"));
  parts.push('<div class="tv-detail-meta">' + esc(meta.join(" · ")) + '</div>');
  var audit = "删除人 " + (t.deletedBy || memberNameById(t.deletedByUserId) || "—")
    + " · 删除于 " + fmtTs(t.deletedAt);
  if(t.deleteReason) audit += " · 原因 " + t.deleteReason;
  parts.push('<div class="tv-detail-audit">' + esc(audit) + '</div>');
  return '<div class="tv-detail">' + parts.join("") + '</div>';
}

function rowHTML(t){
  var rem = Number(t.remainDays);
  if(isNaN(rem)) rem = 0;
  var no = itemNoText(t.itemNo);
  return '<article class="tv-row" data-tv-id="' + esc(t.id) + '">'
    + '<label class="tv-check"><input type="checkbox" data-tv-check="' + esc(t.id) + '"'
      + (tr.selected[t.id] ? " checked" : "")
      + ' aria-label="选择工作项：' + esc(t.title) + '" /></label>'
    + '<div class="tv-main">'
      + '<div class="tv-head">'
        + (no ? '<span class="tv-no">' + esc(no) + '</span>' : "")
        + '<span class="tv-title">' + esc(t.title || "未命名工作项") + '</span>'
        + statusChip(t)
      + '</div>'
      + '<div class="tv-meta">'
        + '<span>' + esc(reqName(t)) + '</span>'
        + '<span>删除人 ' + esc(t.deletedBy || memberNameById(t.deletedByUserId) || "—") + '</span>'
        + '<span>删除于 ' + esc(fmtTs(t.deletedAt)) + '</span>'
        + '<span class="tv-rem' + (rem <= 3 ? " urgent" : "") + '">'
          + (rem <= 0 ? "今天将自动清理" : (rem <= 3 ? "剩余 " + rem + " 天，即将清理" : "剩余 " + rem + " 天"))
        + '</span>'
      + '</div>'
      + (t.deleteReason ? '<div class="tv-reason"><span>原因</span>' + esc(t.deleteReason) + '</div>' : "")
      + (tr.expanded[t.id] ? detailHTML(t) : "")
    + '</div>'
    + '<div class="tv-acts">'
      + '<button class="btn sm" type="button" data-tv-restore="' + esc(t.id) + '">恢复</button>'
      + '<button class="btn sm ghost" type="button" data-tv-detail="' + esc(t.id) + '" aria-expanded="'
        + (tr.expanded[t.id] ? "true" : "false") + '">' + (tr.expanded[t.id] ? "收起" : "详情") + '</button>'
      + (isOwner()
        ? '<button class="btn sm danger" type="button" data-tv-purge="' + esc(t.id) + '">彻底删除</button>'
        : "")
    + '</div>'
    + '</article>';
}

function render(){
  tv.meta.textContent = "回收站 · 共 " + tr.total + " 项" + (hasFilter() ? "（已筛选）" : "");
  tv.clear.hidden = !hasFilter();
  if(!tr.items.length){
    tv.list.innerHTML = UI.emptyState({
      icon: "trash",
      title: hasFilter() ? "没有符合条件的已删除工作项" : "回收站是空的",
      text: hasFilter()
        ? "换个关键词，或清空项目 / 删除人 / 时间筛选后再试。"
        : "删除的工作项会在这里保留 " + APP_LIMITS.trashRetainDays + " 天，之后自动清理。"
    });
  }else{
    tv.list.innerHTML = tr.items.map(rowHTML).join("");
  }
  tv.more.hidden = tr.items.length >= tr.total;
  renderBulk();
}

function renderBulk(){
  var ids = selectedIds();
  tv.bulk.hidden = !ids.length;
  if(!ids.length) return;
  tv.selCount.textContent = String(ids.length);
  var all = tr.items.length > 0 && tr.items.every(function(t){ return !!tr.selected[t.id]; });
  tv.selAll.checked = all;
  tv.selAll.indeterminate = !all && ids.length > 0;
}

function refreshOutside(){
  loadBoard({ animate: false });
  loadReqs();
}

function dropItem(id){
  tr.items = tr.items.filter(function(t){ return t.id !== id; });
  tr.total = Math.max(0, tr.total - 1);
  delete tr.selected[id];
  delete tr.expanded[id];
  tr.offset = tr.items.length;
}

function restoreOne(id){
  var t = tr.items.filter(function(x){ return x.id === id; })[0];
  var title = t ? t.title : "";
  API.post("/api/tasks/" + encodeURIComponent(id) + "/restore", {}).then(function(){
    dropItem(id);
    if(!tr.items.length && tr.total > 0){
      loadTrashPage({ silent: true });
    }else{
      render();
    }
    toast("已恢复「" + (title || "") + "」", "fs");
    refreshOutside();
  }).catch(function(ex){
    toast(ex.message || "恢复失败", "bad");
  });
}

function restoreSelected(){
  var ids = selectedIds();
  if(!ids.length) return;
  tv.restoreSel.disabled = true;
  UI.syncBusy(true);
  var restored = 0, failed = 0;
  var chain = Promise.resolve();
  ids.forEach(function(id){
    chain = chain.then(function(){
      return API.post("/api/tasks/" + encodeURIComponent(id) + "/restore", {})
        .then(function(){ restored++; })
        .catch(function(){ failed++; });
    });
  });
  chain.then(function(){
    UI.syncBusy(false);
    tv.restoreSel.disabled = false;
    tr.selected = {};
    loadTrashPage({ silent: true });
    refreshOutside();
    if(!restored){
      toast("恢复失败：" + failed + " 项均未恢复", "bad");
      return;
    }
    toast("已恢复 " + restored + " 项" + (failed ? "，" + failed + " 项失败" : ""), failed ? "warn" : "fs");
  });
}

function purgeOne(id){
  if(!isOwner()){ toast("仅空间主可彻底删除工作项", "warn"); return; }
  var t = tr.items.filter(function(x){ return x.id === id; })[0];
  var title = t ? t.title : "";
  UI.showConfirm({
    title: "彻底删除",
    msg: "彻底删除后不可恢复（含子任务、附件、评论与工时记录），确定删除「" + esc(title || "") + "」？",
    okText: "彻底删除"
  }).then(function(ok){
    if(!ok) return;
    API.del("/api/tasks/" + encodeURIComponent(id) + "/purge").then(function(){
      dropItem(id);
      if(!tr.items.length && tr.total > 0) loadTrashPage({ silent: true });
      else render();
      toast("已彻底删除", "fs");
    }).catch(function(ex){
      toast(ex.message || "删除失败", "bad");
    });
  });
}

function loadOptions(){
  var ws = rt.currentWs && rt.currentWs.id;
  if(!ws || optionsWs === ws) return;
  optionsWs = ws;
  loadReqs().then(function(){
    var rows = (rt.reqList || []).filter(function(r){ return r && r.id; });
    tv.project.innerHTML = '<option value="">全部项目</option>' + rows.map(function(r){
      return '<option value="' + esc(r.id) + '">' + esc(r.name || r.id) + '</option>';
    }).join("");
    tv.project.value = tr.reqId || "";
  }).catch(function(){ /* 项目候选失败不挡筛选 */ });
  paintDeleters();
}

function ensureDeleterOption(id){
  if(!id) return null;
  var opt = Array.prototype.filter.call(tv.deleter.options, function(o){ return o.value === id; })[0];
  if(!opt){
    var me = rt.currentUser || {};
    opt = document.createElement("option");
    opt.value = id;
    opt.textContent = "我（" + (me.displayName || me.username || id) + "）";
    tv.deleter.appendChild(opt);
  }
  return opt;
}

function syncMineChip(){
  var me = rt.currentUser && rt.currentUser.id;
  var on = !!(me && tr.deletedBy === me);
  if(tv.mine) tv.mine.setAttribute("aria-pressed", on ? "true" : "false");
  if(tv.mine) tv.mine.classList.toggle("on", on);
}

function paintDeleters(){
  var members = (rt.wsMembersCache || []).slice();
  function fill(list){
    var rows = list.filter(function(m){ return m && m.userId; }).map(function(m){
      return { value: m.userId, label: m.displayName || m.username || m.userId };
    });
    tv.deleter.innerHTML = '<option value="">全部删除人</option>' + rows.map(function(o){
      return '<option value="' + esc(o.value) + '">' + esc(o.label) + '</option>';
    }).join("");
    ensureDeleterOption(tr.deletedBy);
    tv.deleter.value = tr.deletedBy || "";
  }
  if(members.length){ fill(members); return; }
  var ws = rt.currentWs;
  if(!ws || ws.type !== "shared"){
    fill(rt.currentUser ? [{ userId: rt.currentUser.id, displayName: rt.currentUser.displayName || rt.currentUser.username }] : []);
    return;
  }
  API.getAllPages("/api/workspaces/" + encodeURIComponent(ws.id) + "/members").then(function(list){
    fill(list || []);
  }).catch(function(){ fill(members); });
}

function reload(){
  tr.offset = 0;
  loadTrashPage();
}

function bind(){
  if(bound) return;
  bound = true;
  tv.meta = $("trashMeta");
  tv.list = $("trashViewList");
  tv.more = $("trashMore");
  tv.moreBtn = $("trashMoreBtn");
  tv.bulk = $("trashBulkBar");
  tv.selCount = $("trashSelCount");
  tv.selAll = $("trashSelAll");
  tv.restoreSel = $("trashRestoreSel");
  tv.clear = $("trashClear");
  tv.q = $("trashQ");
  tv.project = $("trashProject");
  tv.deleter = $("trashDeleter");
  tv.days = $("trashDays");
  tv.mine = $("trashMineChip");
  if(!tv.list) return;
  syncMineChip();

  var qTimer = null;
  tv.q.addEventListener("input", function(){
    if(qTimer) clearTimeout(qTimer);
    qTimer = setTimeout(function(){
      tr.q = String(tv.q.value || "").trim();
      reload();
    }, 260);
  });
  [tv.project, tv.deleter, tv.days].forEach(function(el){
    el.addEventListener("change", function(){
      tr.reqId = tv.project.value || "";
      tr.deletedBy = tv.deleter.value || "";
      tr.days = tv.days.value || "";
      syncMineChip();
      reload();
    });
  });
  if(tv.mine){
    tv.mine.addEventListener("click", function(){
      var me = rt.currentUser && rt.currentUser.id;
      var on = !!(me && tr.deletedBy === me);
      if(on){
        tr.deletedBy = "";
        tv.deleter.value = "";
      }else{
        tr.deletedBy = me || "";
        ensureDeleterOption(tr.deletedBy);
        tv.deleter.value = tr.deletedBy;
      }
      syncMineChip();
      reload();
    });
  }
  tv.clear.addEventListener("click", function(){
    tr.q = ""; tr.reqId = ""; tr.deletedBy = ""; tr.days = "";
    tv.q.value = ""; tv.project.value = ""; tv.deleter.value = ""; tv.days.value = "";
    syncMineChip();
    reload();
    try{ tv.q.focus(); }catch(e){ /* noop */ }
  });
  tv.moreBtn.addEventListener("click", function(){
    tv.moreBtn.disabled = true;
    var seq = loadSeq;
    var done = function(){ tv.moreBtn.disabled = false; };
    API.get("/api/trash", listParams(tr.offset)).then(function(page){
      done();
      if(seq !== loadSeq) return;
      var items = (page && page.items) || [];
      tr.total = Number(page && page.total) || tr.total;
      tr.items = tr.items.concat(items);
      tr.offset = tr.items.length;
      render();
    }).catch(function(ex){
      done();
      if(seq !== loadSeq) return;
      toast(ex.message || "加载失败", "bad");
    });
  });
  tv.list.addEventListener("change", function(e){
    var cb = e.target.closest("[data-tv-check]");
    if(!cb) return;
    var id = cb.getAttribute("data-tv-check");
    if(cb.checked) tr.selected[id] = true; else delete tr.selected[id];
    renderBulk();
  });
  tv.list.addEventListener("click", function(e){
    var rs = e.target.closest("[data-tv-restore]");
    if(rs){ restoreOne(rs.getAttribute("data-tv-restore")); return; }
    var pg = e.target.closest("[data-tv-purge]");
    if(pg){ purgeOne(pg.getAttribute("data-tv-purge")); return; }
    var dt = e.target.closest("[data-tv-detail]");
    if(dt){
      var id = dt.getAttribute("data-tv-detail");
      if(tr.expanded[id]) delete tr.expanded[id]; else tr.expanded[id] = true;
      render();
    }
  });
  tv.selAll.addEventListener("change", function(){
    tr.items.forEach(function(t){
      if(tv.selAll.checked) tr.selected[t.id] = true; else delete tr.selected[t.id];
    });
    render();
  });
  tv.restoreSel.addEventListener("click", restoreSelected);
}

export function enterTrashView(){
  bind();
  loadTrashPage({ silent: true });
  loadOptions();
}
