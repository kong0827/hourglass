/* views/risks · 逾期、阻塞与停滞：三组纵向清单 + 右侧「今天先做」 */

import { API } from "../core/api.js";
import { $ } from "../core/dom.js";
import { showView } from "../core/router.js";
import { rt } from "../core/state.js";
import { openTaskById } from "../core/task-actions.js";
import { UI, esc, toast } from "../core/ui.js";
import { avatarHTML } from "../lib/format.js";
import { fullscreenButtonHTML } from "../core/fullscreen.js";
import { icon } from "../core/icons.js";
import { daysBetween, downloadCsv, fmtDate } from "./manager-shared.js";

var cache = null, seq = 0, sending = false;
var filter = { scope:"all", owner:"", q:"", sort:"urgent", sortDir:"desc" };
var RISK_SORT_DEFAULT_DIR = { urgent:"desc", due:"asc" };
function riskSortDir(){ return filter.sortDir === "asc" || filter.sortDir === "desc" ? filter.sortDir : (RISK_SORT_DEFAULT_DIR[filter.sort] || "asc"); }
var extra = { overdue:[], blocked:[], stagnant:[] };
var moreLoading = {};
var qTimer = null;
var KIND_META = {
  overdue: { title:"逾期", cls:"overdue" },
  blocked: { title:"被阻塞", cls:"blocked" },
  stagnant:{ title:"7 天未动", cls:"stagnant" }
};
function enterRisksView(){ loadRisks(); }
function riskParams(){
  var p = {};
  if(filter.scope === "mine") p.scope = "mine";
  if(filter.owner) p.owner = filter.owner;
  if(filter.q) p.q = filter.q;
  if(filter.sort && filter.sort !== "urgent") p.sort = filter.sort;
  if(filter.sortDir === "asc" || filter.sortDir === "desc") p.sortDir = filter.sortDir;
  return p;
}
function resetExtras(){
  extra = { overdue:[], blocked:[], stagnant:[] };
  moreLoading = {};
}
function loadRisks(opts){
  opts = opts || {};
  var body = $("risksBody");
  if(!body) return;
  var current = ++seq;
  if(!opts.silent && !opts.reload) body.innerHTML = UI.skeletonCards(3);
  API.get("/api/manager/risks", riskParams()).then(function(data){
    if(current !== seq) return;
    cache = data || {};
    resetExtras();
    if(opts.reload) renderRiskLists();
    else renderRisks();
  }).catch(function(ex){
    if(current !== seq) return;
    if(opts.reload){ toast(ex.message || "加载失败", "bad"); renderRiskLists(); }
    else body.innerHTML = UI.errorState(ex.message);
  });
}
function reloadRiskLists(){ loadRisks({ reload:true }); }
function riskText(t, kind, today){
  if(kind === "overdue") return "逾期 " + Math.max(1, daysBetween(t.dueDate, today)) + " 天";
  if(kind === "stagnant") return "停滞 " + daysBetween(t.updatedAt, today) + " 天";
  return t.blockedReason || "等待解除阻塞";
}
function canManage(){ return !!(rt.currentWs && (rt.currentWs.myRole === "owner" || rt.currentWs.myRole === "admin")); }
function severity(t, kind, today){
  if(kind === "overdue") return Math.max(1, daysBetween(t.dueDate, today));
  if(kind === "stagnant") return daysBetween(t.updatedAt, today);
  return 1;
}
function riskOwners(){
  if(cache && Array.isArray(cache.owners)) return cache.owners;
  var seen = {}, out = [];
  ["overdue","blocked","stagnant"].forEach(function(k){
    rowsOf(k).forEach(function(t){
      if(t.owner && !seen[t.owner]){ seen[t.owner] = 1; out.push(t.owner); }
    });
  });
  return out.sort(function(a, b){ return a.localeCompare(b, "zh-Hans-CN"); });
}
function meName(){
  var u = rt.currentUser || {};
  return u.displayName || u.name || u.username || "";
}
function rowsOf(kind){
  var base = (cache && cache[kind]) || [];
  var more = extra[kind] || [];
  return more.length ? base.concat(more) : base;
}
function kindCount(kind){
  if(cache && cache.counts && typeof cache.counts[kind] === "number") return cache.counts[kind];
  return rowsOf(kind).length;
}
function groupMeta(kind, rows){
  var count = kindCount(kind);
  if(!count) return "";
  if(kind === "overdue"){
    var max = cache && cache.stats ? Number(cache.stats.overdueMaxDays) || 0 : 0;
    if(!max){
      rows.forEach(function(t){ max = Math.max(max, Math.max(1, daysBetween(t.dueDate, cache.today))); });
    }
    return count + " 项 · 最久 " + max + " 天";
  }
  if(kind === "blocked") return count + " 项 · 等待外部";
  return count + " 项";
}
function riskRowHTML(t, kind){
  var stateCls = kind === "overdue" ? " over" : (kind === "blocked" ? " warn" : " mute");
  /* 行主体仍是「打开工作项」；右侧单独给「转风险」，两者不能套按钮，所以用 div 包一层 */
  return '<div class="risk-row-wrap">' +
    '<button class="risk-row" type="button" data-risk-open="' + esc(t.id) + '">' +
      '<span class="risk-row-title">' + esc(t.title) + '</span>' +
      '<span class="risk-row-proj">' + esc(t.reqName || "未归类") + '</span>' +
      '<span class="risk-row-owner">' + avatarHTML(t.owner || "未", "sm") + esc(t.owner || "未指派") + '</span>' +
      '<span class="risk-row-state' + stateCls + '" title="' + esc(riskText(t, kind, cache.today)) + '">' + esc(riskText(t, kind, cache.today)) + '</span>' +
      '<span class="risk-row-chev" aria-hidden="true">' + icon("chevronRight", 14) + '</span>' +
    '</button>' +
    (t.reqId ? '<button class="risk-convert" type="button" data-risk-convert="' + esc(t.id) + '" data-risk-kind="' + esc(kind) + '" title="登记为风险并跟踪闭环">' +
      icon("shield", 12) + '<span>转风险</span></button>' : '') +
  '</div>';
}
function riskGroupHTML(kind){
  var rows = rowsOf(kind);
  var meta = KIND_META[kind];
  var total = kindCount(kind);
  var more = "";
  if(rows.length < total){
    more = '<div class="risk-more"><button class="btn sm block" type="button" data-risk-more="' + kind + '"'
      + (moreLoading[kind] ? ' disabled' : '') + '>'
      + (moreLoading[kind] ? '加载中…' : '加载更多（已加载 ' + rows.length + ' / 共 ' + total + ' 项）')
      + '</button></div>';
  }
  return '<section class="risk-group">' +
    '<header class="risk-group-head">' +
      '<span class="risk-dot ' + meta.cls + '"></span>' +
      '<b>' + meta.title + '</b>' +
      '<span class="risk-group-meta">' + esc(groupMeta(kind, rows)) + '</span>' +
    '</header>' +
    (rows.length ? '<div class="risk-rows">' + rows.map(function(t){ return riskRowHTML(t, kind); }).join("") + more + '</div>'
      : '<div class="risk-empty">暂无' + meta.title + '工作项</div>') +
  '</section>';
}
/* 右侧「今天先做」：服务端按当前筛选给出前 3 项（逾期优先、越久越靠前，再补阻塞与停滞） */
function todayTop(){
  var list = [];
  ["overdue","blocked","stagnant"].forEach(function(kind){
    rowsOf(kind).forEach(function(t){ list.push({ t:t, kind:kind, sev:severity(t, kind, cache.today) }); });
  });
  var seen = {};
  return list.filter(function(x){
    if(seen[x.t.id]) return false;
    seen[x.t.id] = 1;
    return true;
  }).sort(function(a, b){
    var rank = { overdue:0, blocked:1, stagnant:2 };
    return rank[a.kind] - rank[b.kind] || b.sev - a.sev;
  }).slice(0, 3);
}
function railTop(){
  if(cache && Array.isArray(cache.todayTop)){
    return cache.todayTop.map(function(x){ return { t:x.task || {}, kind:x.kind || "overdue" }; });
  }
  return todayTop();
}
function railHTML(){
  var top = railTop();
  return '<aside class="risk-rail">' +
    '<section class="risk-rail-card">' +
      '<h4>今天先做这 ' + top.length + ' 件</h4>' +
      '<p class="risk-rail-sub">按逾期天数与下游影响排序</p>' +
      (top.length ? '<ol class="risk-todo">' + top.map(function(x, i){
        return '<li><span class="risk-todo-n">' + (i + 1) + '</span>' +
          '<span class="risk-todo-main"><button type="button" data-risk-open="' + esc(x.t.id) + '">' + esc(x.t.title) + '</button>' +
          '<span>' + esc(riskText(x.t, x.kind, cache.today)) + ' · ' + esc(x.t.reqName || "未归类") + ' · ' + esc(x.t.owner || "未指派") + '</span></span></li>';
      }).join("") + '</ol>' : '<p class="risk-rail-empty">当前没有需要优先处理的工作项。</p>') +
    '</section>' +
    '<div class="risk-rail-note">' + icon("clock", 13) + '<span>每天 18:30 自动刷新快照</span></div>' +
  '</aside>';
}
function renderRiskLists(){
  var main = $("riskMain");
  if(main) main.innerHTML = riskGroupHTML("overdue") + riskGroupHTML("blocked") + riskGroupHTML("stagnant");
  var rail = $("riskRail");
  if(rail) rail.innerHTML = railHTML();
  syncFilterUi();
}
function syncFilterUi(){
  var totals = cache && cache.totals;
  var all = totals && totals.all ? Number(totals.all.overdue) || 0 : 0;
  var mine = totals && totals.mine ? Number(totals.mine.overdue) || 0 : 0;
  if(!totals){
    all = (cache && cache.overdue || []).length;
    var me = meName();
    (cache && cache.overdue || []).forEach(function(t){ if(me && t.owner === me) mine++; });
  }
  var allBtn = $("riskScopeAll"), mineBtn = $("riskScopeMine");
  if(allBtn){ allBtn.textContent = "全部项目 " + all; allBtn.setAttribute("aria-pressed", filter.scope === "all" ? "true" : "false"); }
  if(mineBtn){ mineBtn.textContent = "我负责 " + mine; mineBtn.setAttribute("aria-pressed", filter.scope === "mine" ? "true" : "false"); }
  var body = $("risksBody");
  if(body){
    var sortSel = body.querySelector("[data-risk-sort]");
    if(sortSel && sortSel.value !== filter.sort) sortSel.value = filter.sort;
    var dirBtn = body.querySelector("[data-risk-sortdir]");
    if(dirBtn){
      var dir = riskSortDir();
      dirBtn.textContent = dir === "desc" ? "↓" : "↑";
      dirBtn.title = dir === "desc" ? "当前降序，点击切换为升序" : "当前升序，点击切换为降序";
    }
  }
}
function renderRisks(){
  var today = cache.today, over = cache.overloaded || [];
  var overdueN = cache.totals && cache.totals.all ? Number(cache.totals.all.overdue) || 0 : (cache.overdue || []).length;
  var nudgeAll = canManage()
    ? '<button class="btn sm" type="button" data-nudge-all ' + (overdueN ? '' : 'disabled') + '>' + icon("bell", 13) + '催办逾期 ' + overdueN + '</button>'
    : '';
  var owners = riskOwners();
  var ownerOpts = owners.map(function(n){
    return '<option value="' + esc(n) + '"' + (filter.owner === n ? ' selected' : '') + '>' + esc(n) + '</option>';
  }).join("");
  if(filter.owner && owners.indexOf(filter.owner) === -1){
    ownerOpts = '<option value="' + esc(filter.owner) + '" selected>' + esc(filter.owner) + '</option>' + ownerOpts;
  }
  $("risksBody").innerHTML =
    /* 页头 h1 已经是「逾期与阻塞」：这里只留快照时间，不重复同名标题 */
    '<div class="manager-toolbar risk-toolbar"><div>' +
      '<span class="risk-sub">当前快照 · 更新于 ' + esc(fmtDate(today)) + '</span></div>' +
      '<div class="manager-actions">' +
        '<button class="btn sm ghost" type="button" data-risk-register>' + icon("shield", 13) + '风险登记</button>' +
        '<button class="btn sm" type="button" data-risk-export>导出清单</button>' +
        nudgeAll + fullscreenButtonHTML() +
      '</div></div>' +
    '<div class="risk-banner">' + icon("info", 14) +
      '<span>催办会向负责人发送站内通知与已配置的外部推送，不生成新任务，也不改变状态。</span>' +
    '</div>' +
    (over.length ? '<button type="button" class="manager-overload-note" data-risk-overload title="查看成员负载"><b>' + over.length + ' 位成员超载</b><span>' + over.map(function(m){
      var gap = m.capacityGapMinutes != null ? Number(m.capacityGapMinutes) || 0 : 0;
      return esc(m.name) + ' ' + m.loadPct + '%（剩余 ' + Math.round(m.remainingMinutes/60*10)/10 + 'h' + (gap < 0 ? '，缺口 ' + Math.round(-gap/60*10)/10 + 'h' : '') + '）';
    }).join(' · ') + '</span></button>' : '') +
    '<div class="risk-filter">' +
      '<span class="seg mini" role="group" aria-label="范围">' +
        '<button type="button" id="riskScopeAll" data-risk-scope="all" aria-pressed="' + (filter.scope === "all") + '">全部项目 ' + overdueN + '</button>' +
        '<button type="button" id="riskScopeMine" data-risk-scope="mine" aria-pressed="' + (filter.scope === "mine") + '">我负责 0</button>' +
      '</span>' +
      '<select class="mini-select" data-risk-owner aria-label="负责人">' +
        '<option value="">全部负责人</option>' + ownerOpts +
      '</select>' +
      '<label class="risk-search">' + icon("search", 13) + '<input type="search" data-risk-q placeholder="搜索工作项标题" aria-label="搜索工作项标题" value="' + esc(filter.q) + '"></label>' +
      '<select class="mini-select" data-risk-sort aria-label="排序">' +
        '<option value="urgent"' + (filter.sort === "urgent" ? ' selected' : '') + '>按紧迫度排序</option>' +
        '<option value="due"' + (filter.sort === "due" ? ' selected' : '') + '>按截止日期排序</option>' +
      '</select>' +
      '<button class="btn sm ghost smart-sort-dir" type="button" data-risk-sortdir aria-label="切换排序方向" title="' + (riskSortDir() === "desc" ? "当前降序，点击切换为升序" : "当前升序，点击切换为降序") + '">' + (riskSortDir() === "desc" ? "↓" : "↑") + '</button>' +
    '</div>' +
    '<div class="risk-layout"><div id="riskMain"></div><div id="riskRail"></div></div>';
  syncFilterUi();
  renderRiskLists();
}
function riskTasksPage(kind, params, offset, limit){
  var query = Object.assign({}, params || {}, { type:kind, offset:offset || 0, limit:limit || 20 });
  return API.get("/api/manager/risks/tasks", query).then(function(page){
    return { items:(page && page.items) || [], total:(page && page.total) || 0, hasMore:!!(page && page.hasMore) };
  });
}
/* 导出 / 催办需要完整清单：按当前筛选或全量逐页拉完，避免只导出首屏 20 条 */
function fetchAllRiskTasks(kind, filtered){
  var params = filtered ? riskParams() : {};
  var all = [];
  function next(offset){
    return riskTasksPage(kind, params, offset, 100).then(function(page){
      all = all.concat(page.items);
      if(page.hasMore && page.items.length) return next(offset + page.items.length);
      return all;
    });
  }
  return next(0);
}
function loadMoreRisk(kind){
  if(moreLoading[kind]) return;
  var loaded = rowsOf(kind).length, total = kindCount(kind);
  if(loaded >= total) return;
  moreLoading[kind] = true;
  var current = seq;
  renderRiskLists();
  riskTasksPage(kind, riskParams(), loaded, 20).then(function(page){
    if(current !== seq){ moreLoading[kind] = false; return; }
    moreLoading[kind] = false;
    var base = extra[kind] || (extra[kind] = []);
    var seen = {};
    (cache[kind] || []).forEach(function(t){ seen[t.id] = 1; });
    base.forEach(function(t){ seen[t.id] = 1; });
    page.items.forEach(function(t){ if(t && !seen[t.id]){ seen[t.id] = 1; base.push(t); } });
    if(cache.counts && typeof page.total === "number") cache.counts[kind] = page.total;
    renderRiskLists();
  }).catch(function(ex){
    if(current !== seq){ moreLoading[kind] = false; return; }
    moreLoading[kind] = false;
    renderRiskLists();
    toast(ex.message || "加载更多失败", "bad");
  });
}
function exportRisks(){
  if(!cache) return;
  var today = cache.today;
  var kinds = ["overdue","blocked","stagnant"];
  Promise.all(kinds.map(function(kind){
    return fetchAllRiskTasks(kind, true).then(function(items){ return { kind:kind, items:items }; });
  })).then(function(results){
    var rows = [["逾期与阻塞", today], [], ["类型","工作项","项目","负责人","状态","截止日期","优先级"]];
    results.forEach(function(r){
      r.items.forEach(function(t){
        rows.push([KIND_META[r.kind].title, t.title, t.reqName || "", t.owner || "", riskText(t, r.kind, today), t.dueDate || "", t.priority || ""]);
      });
    });
    downloadCsv("逾期与阻塞-" + today + ".csv", rows);
    toast("已导出清单", "fs");
  }).catch(function(ex){ toast(ex.message || "导出失败", "bad"); });
}
function postBatches(ids){
  var batches=[];for(var i=0;i<ids.length;i+=100)batches.push(ids.slice(i,i+100));
  var sent=0,skipped=0,deduped=0,failed=0;
  return batches.reduce(function(p,batch){return p.then(function(){return API.post("/api/manager/nudges",{taskIds:batch}).then(function(r){sent+=r.sent||0;skipped+=r.skipped||0;deduped+=r.deduped||0;failed+=r.failed||0;});});},Promise.resolve())
    .then(function(){return {sent:sent,skipped:skipped,deduped:deduped,failed:failed};});
}
/* 从逾期 / 阻塞 / 停滞信号一键登记：服务端按工作项去重，已有未关闭风险时直接返回原条目 */
function convertRisk(btn){
  if(!btn || btn.disabled) return;
  var taskId = btn.dataset.riskConvert, kind = btn.dataset.riskKind;
  var origin = btn.innerHTML;
  btn.disabled = true;
  btn.textContent = "登记中…";
  API.post("/api/project-risks/from-task/" + encodeURIComponent(taskId) + "?kind=" + encodeURIComponent(kind), {})
    .then(function(r){
      if(r && r.created === false){
        btn.textContent = "已有风险";
        toast("该工作项已有未关闭风险，可在「风险登记」继续跟进", "warn");
      }else{
        btn.textContent = "已转风险";
        toast("已登记为风险，可在「风险登记」补充应对与复盘日", "ok");
      }
    }).catch(function(ex){
      btn.disabled = false;
      btn.innerHTML = origin;
      toast(ex.message || "转风险失败", "bad");
    });
}
function nudge(ids){
  if(!canManage()){toast("仅空间主或管理员可发起催办","warn");return;}
  if(sending||!ids.length)return;sending=true;
  postBatches(ids).then(function(r){
    var msg="已催办 "+r.sent+" 项";
    if(r.deduped)msg+="，"+r.deduped+" 项 6 小时内已催办过";
    if(r.skipped)msg+="，"+r.skipped+" 项跳过（未指派、不可见、已取消或已完成）";
    if(r.failed)msg+="，"+r.failed+" 项写入失败";
    toast(msg,(r.sent&&!r.failed)?"fs":"warn");
  })
    .catch(function(ex){toast(ex.message||"催办失败","bad");}).then(function(){sending=false;});
}
if($("risksBody"))$("risksBody").addEventListener("click",function(e){
  if(e.target.closest("[data-empty-action]")){loadRisks();return;}
  if(e.target.closest("[data-risk-overload]")){showView("workload");return;}
  if(e.target.closest("[data-risk-register]")){showView("riskregister");return;}
  var convert = e.target.closest("[data-risk-convert]");
  if(convert){convertRisk(convert);return;}
  if(e.target.closest("[data-risk-export]")){exportRisks();return;}
  var more = e.target.closest("[data-risk-more]");
  if(more){loadMoreRisk(more.dataset.riskMore);return;}
  var scope=e.target.closest("[data-risk-scope]");
  if(scope){filter.scope=scope.dataset.riskScope;reloadRiskLists();return;}
  if(e.target.closest("[data-risk-sortdir]")){filter.sortDir=riskSortDir()==="desc"?"asc":"desc";reloadRiskLists();return;}
  if(e.target.closest("[data-nudge-all]")){
    var ids=(cache.overdue||[]).map(function(t){return t.id;});
    var overdueN = cache.totals && cache.totals.all ? Number(cache.totals.all.overdue) || 0 : ids.length;
    if(!overdueN) return;
    UI.showConfirm({title:"催办逾期",msg:"将向这些逾期工作项的负责人发送站内通知，共 <b>"+overdueN+"</b> 项。是否继续？",okText:"发送催办",danger:false}).then(function(ok){
      if(!ok) return;
      fetchAllRiskTasks("overdue", false).then(function(items){
        nudge(items.map(function(t){ return t.id; }));
      }).catch(function(ex){ toast(ex.message || "读取逾期清单失败", "bad"); });
    });return;
  }
  var open=e.target.closest("[data-risk-open]");if(open)openTaskById(open.dataset.riskOpen);
});
if($("risksBody"))$("risksBody").addEventListener("change",function(e){
  var owner=e.target.closest("[data-risk-owner]");
  if(owner){filter.owner=owner.value;reloadRiskLists();return;}
  var sort=e.target.closest("[data-risk-sort]");
  if(sort){filter.sort=sort.value;filter.sortDir=RISK_SORT_DEFAULT_DIR[filter.sort]||"asc";reloadRiskLists();}
});
if($("risksBody"))$("risksBody").addEventListener("input",function(e){
  var q=e.target.closest("[data-risk-q]");
  if(!q) return;
  filter.q = q.value.trim();
  if(qTimer) clearTimeout(qTimer);
  qTimer = setTimeout(function(){ qTimer = null; reloadRiskLists(); }, 250);
});

export { enterRisksView, loadRisks };
