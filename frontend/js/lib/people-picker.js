/* lib/people-picker · 分配人员浮层：按公司分组 + 主岗位 / 兼岗，搜索 / 键盘 / 加载 / 失败 / 历史不可选。
   公司与岗位只是展示属性，不参与鉴权与候选口径；复用 UI.openPop 定位与移动端底部浮层。 */
import { UI, esc } from "../core/ui.js";
import { icon } from "../core/icons.js";
import { API } from "../core/api.js";
import { rt } from "../core/state.js";
import { avatarHTML } from "./format.js";
import { companyColor, companyNameOf } from "./company.js";
import { effectiveMemberRole, memberRoleTitles, loadProjectMembers } from "./member-labels.js";
import { peopleGroupMode } from "./people-prefs.js";

/* 拼音词库约 64KB，只在人员浮层打开后才需要：按需加载，输入字母时若还没就绪则加载完重绘一次 */
var pinyinInitialsFn = null, pinyinLoading = null;
function ensurePinyin(){
  if(pinyinInitialsFn) return Promise.resolve(pinyinInitialsFn);
  if(!pinyinLoading){
    pinyinLoading = import("./pinyin.js").then(function(m){
      pinyinInitialsFn = m.pinyinInitials;
      return pinyinInitialsFn;
    }, function(){
      pinyinLoading = null;
      return null;
    });
  }
  return pinyinLoading;
}

var SHEET_QUERY = "(max-width:700px)";
function isSheetMode(){ return window.matchMedia(SHEET_QUERY).matches; }

/* 把任意成员对象（项目花名册 / 空间成员）映射为浮层候选：role 为主岗位，secondary 为兼岗。 */
export function memberToOption(m){
  var role = effectiveMemberRole(m);
  return {
    id: m && (m.userId || m.id) || "",
    name: m && (m.displayName || m.username || m.userId || m.id) || "",
    company: companyNameOf(m),
    dept: String(m && (m.department || m.dept) || "").trim(),
    role: role,
    secondary: memberRoleTitles(m).filter(function(t){ return t !== role; })
  };
}
export function roleText(o){ return (o && o.role) || "未设岗位"; }
/* 副标题只拼接有值的字段，避免出现「未标注公司 · 未设部门 · 岗位」这类占位噪声 */
export function optionSubText(o){
  var bits = [];
  if(o && o.company) bits.push(o.company);
  if(o && o.dept) bits.push(o.dept);
  bits.push(roleText(o));
  return bits.join(" · ");
}

/* 多选清单与单人浮层共用的人员行：第一行姓名 + 岗位/兼岗，第二行公司 · 部门。
   extraHTML 用于「我」标记、权限标签等调用方自己的小徽标。 */
export function peopleNameHTML(o, extraHTML){
  var meta = '<span class="role' + (o && o.role ? "" : " unset") + '">' + esc(roleText(o)) + '</span>';
  ((o && o.secondary) || []).forEach(function(s){ meta += '<span class="pp-side">兼 ' + esc(s) + '</span>'; });
  return '<span class="pp-opt-name"><span class="nm">' + esc((o && o.name) || "") + '</span>'
    + (extraHTML || "") + meta + '</span>';
}
export function peopleSubHTML(o){
  var company = (o && o.company) || "";
  var dept = (o && o.dept) || "";
  var dot = company ? companyColor(company) : "transparent";
  return '<span class="pp-opt-sub"><i style="background:' + dot + '"></i>'
    + esc((company || "未标注公司") + " · " + (dept || "未设部门")) + '</span>';
}

/* 表单里的「人员字段」按钮内容：头像 + 姓名 + 公司·部门·岗位副标题 + 下拉箭头。
   o.textOnly 表示历史「非成员」姓名（无账号绑定）；o.subText 覆盖副标题（候选加载中 / 已不在范围）；emptySub 覆盖空值的操作提示。 */
export function peopleFieldHTML(o, emptyLabel, emptySub){
  if(!o || (!o.id && !o.name)){
    return '<span class="avatar none" aria-hidden="true">' + icon("user", 15) + '</span>' +
      '<span class="pf-main"><span class="pf-name"><span class="nm">' + esc(emptyLabel || "未指派") + '</span></span>' +
      '<span class="pf-sub">' + esc(emptySub || "点击选择成员") + '</span></span>' +
      '<span class="pf-chev" aria-hidden="true">' + icon("caretDown", 14) + '</span>';
  }
  var subText = o.subText ? o.subText : (o.textOnly ? "非成员 · 手动填写" : optionSubText(o));
  var dot = o.company ? companyColor(o.company) : "transparent";
  return avatarHTML(o.name) +
    '<span class="pf-main"><span class="pf-name"><span class="nm">' + esc(o.name) + '</span></span>' +
    '<span class="pf-sub"><i style="background:' + dot + '"></i>' + esc(subText) + '</span></span>' +
    '<span class="pf-chev" aria-hidden="true">' + icon("caretDown", 14) + '</span>';
}

function groupsOf(list){
  var map = Object.create(null), groups = [];
  list.forEach(function(o){
    var label = o.company || "未标注公司";
    if(!map[label]){ map[label] = { label:label, items:[] }; groups.push(map[label]); }
    map[label].items.push(o);
  });
  groups.sort(function(a, b){
    if(a.label === b.label) return 0;
    if(a.label === "未标注公司") return 1;
    if(b.label === "未标注公司") return -1;
    return a.label.localeCompare(b.label, "zh");
  });
  return groups;
}

var activeEl = null;
function recSourceText(source){
  if(source === "demand_reviewer") return "当前需求的评审人";
  if(source === "demand_creator") return "当前需求的创建人";
  if(source === "category_history") return "同分类历史工作项";
  if(source === "project_history") return "同项目历史工作项";
  if(source === "similar_demand") return "相似需求的评审人 / 创建人";
  if(source === "workload") return "暂无历史匹配，按当前负载兜底";
  return "";
}
/* cfg: { anchor, title, options, currentId, currentName, allowClear, clearLabel, foot,
          loading, error, onRetry, unavailable:{id,name}, onPick(option|null),
          multi, selectedIds, onConfirm(ids[]),
          rec:{ params:{ role, title, projectId, categoryId, excludeId } } }
   multi=true 时行内显示复选框，点行只切换勾选，底部「确定」回传按候选顺序排列的 ids。
   rec 给出时按后端 /api/people/suggestions 的推荐结果置顶「AI 推荐」分组并展示理由（可多位，
   其他成员仍在下方可选）；失败静默退回普通列表。role 见接口契约：owner/reviewer/executor/watcher。
   返回 { el, refresh(partial), close }；refresh 用于花名册异步就绪后原地刷新。 */
export function openPeoplePicker(cfg){
  if(activeEl && UI.popOpen(activeEl)){ UI.closeAllPops(); return null; }
  var anchor = cfg.anchor;
  if(!anchor) return null;
  var multi = !!cfg.multi;
  var selected = Object.create(null);
  (cfg.selectedIds || []).forEach(function(id){ if(id) selected[id] = true; });
  var cur = {
    title: cfg.title || "选择成员", options: cfg.options || [], currentId: cfg.currentId || "",
    currentName: cfg.currentName || "", allowClear: !!cfg.allowClear, clearLabel: cfg.clearLabel || "未分配",
    foot: cfg.foot, loading: !!cfg.loading, error: cfg.error || "", unavailable: cfg.unavailable || null,
    emptyText: cfg.emptyText || ""
  };
  var query = "";
  var rec = { items: [], loading: !!cfg.rec, seq: 0 };
  var groupMode = cfg.group === "flat" || cfg.group === "company" ? cfg.group : peopleGroupMode();
  var el = document.createElement("div");
  el.className = "menu search-picker people-picker" + (multi ? " is-multi" : "");
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", cur.title);
  var listId = "pp-list-" + Math.random().toString(36).slice(2, 8);
  var footHTML = multi
    ? '<div class="search-picker-foot pp-multi-foot"><b data-pp-count aria-live="polite">已选 0 人</b>' +
        '<span class="pp-foot-actions"><button class="btn sm ghost" type="button" data-pp-cancel>取消</button>' +
        '<button class="btn sm primary" type="button" data-pp-ok>确定</button></span></div>'
    : '<div class="search-picker-foot">' + (cur.foot || '<b>岗位</b> = 本项目有效岗位，兼岗另列；公司 / 部门仅展示。') + '</div>';
  el.innerHTML =
    '<div class="search-picker-head">' +
      '<div class="search-picker-search">' + icon("search", 15) +
        '<input type="text" placeholder="搜索姓名 / 公司 / 部门 / 岗位，支持拼音首字母" aria-label="搜索成员" role="combobox" aria-expanded="true" aria-controls="' + listId + '" autocomplete="off" spellcheck="false">' +
        '<button class="pp-clear-search" type="button" aria-label="清除搜索" hidden>' + icon("close", 12) + '</button>' +
      '</div>' +
      '<div class="search-picker-tools"><span class="pp-count" aria-live="polite"></span></div>' +
    '</div>' +
    '<div class="search-picker-results" id="' + listId + '" role="listbox" aria-label="' + esc(cur.title) + '"></div>' +
    footHTML;
  var input = el.querySelector("input");
  var clearSearchBtn = el.querySelector(".pp-clear-search");
  var results = el.querySelector(".search-picker-results");
  var count = el.querySelector(".pp-count");

  /* 文本命中姓名 / 公司 / 部门 / 岗位；纯字母查询再按拼音首字母命中（如 ltt → 刘恬恬、sh → 上海总部） */
  function matches(o){
    var q = query.trim().toLowerCase();
    if(!q) return true;
    var hay = [o.name, o.company, o.dept, o.role, (o.secondary || []).join(" ")].join(" ");
    if(hay.toLowerCase().indexOf(q) !== -1) return true;
    if(/[\u4e00-\u9fff]/.test(q)) return false;
    if(!pinyinInitialsFn) return false;
    var py = pinyinInitialsFn(hay);
    return py.indexOf(q.replace(/\s+/g, "")) !== -1;
  }
  function optionHTML(o, grouped){
    var on = multi ? !!selected[o.id] : cur.currentId === o.id;
    var tail = multi
      ? '<span class="pp-box' + (on ? " on" : "") + '" aria-hidden="true">' + (on ? icon("check", 11) : "") + '</span>'
      : (on ? '<span class="pp-check">' + icon("check", 14) + '当前</span>' : '');
    /* 筛选里的「未指派」「失效值」等并非真实成员：只显示名称，不编造公司/部门 */
    if(o.plain){
      return '<button class="pp-opt plain' + (on ? " selected" : "") + '" type="button" role="option" aria-selected="' + on + '" data-pick="' + esc(o.id) + '">' +
        '<span class="pp-opt-main"><span class="pp-opt-name"><span class="nm">' + esc(o.name) + '</span></span></span>' +
        tail + '</button>';
    }
    var meta = '<span class="role' + (o.role ? "" : " unset") + '">' + esc(roleText(o)) + '</span>';
    (o.secondary || []).forEach(function(s){ meta += '<span class="pp-side">兼 ' + esc(s) + '</span>'; });
    /* 负责人浮层带项目负载（驾驶舱同源）；测试负责人等共用候选时不传 loadText */
    if(o.loadText) meta += '<span class="pp-load' + (o.overloaded ? " over" : "") + '">' + esc(o.loadText) + '</span>';
    var why = "";
    if(o.rec){
      var reason = o.rec.reason || recSourceText(o.rec.source);
      why = '<span class="pp-why' + (o.rec.lowConfidence ? " weak" : "") + '"' +
        (reason ? ' title="' + esc(reason) + '"' : '') + '>' +
        (o.rec.lowConfidence ? '<em class="sp-weak">建议核对</em>' : '') +
        (reason ? '<span>' + esc(reason) + '</span>' : '') + '</span>';
    }
    /* 标准两行：第一行姓名 + 岗位/兼岗，第二行部门（分组时）或公司·部门（平铺时） */
    var place = grouped ? (o.dept || "未设部门") : ((o.company || "未标注公司") + " · " + (o.dept || "未设部门"));
    var dot = o.company ? companyColor(o.company) : "transparent";
    return '<button class="pp-opt' + (on ? " selected" : "") + '" type="button" role="option" aria-selected="' + on + '" data-pick="' + esc(o.id) + '">' +
      avatarHTML(o.name) +
      '<span class="pp-opt-main"><span class="pp-opt-name"><span class="nm">' + esc(o.name) + '</span>' + meta + '</span>' +
      '<span class="pp-opt-sub"><i style="background:' + dot + '"></i>' + esc(place) + '</span>' + why + '</span>' +
      tail + '</button>';
  }
  function render(){
    clearSearchBtn.hidden = !query;
    if(cur.loading){
      count.innerHTML = '<span class="pp-title">' + esc(cur.title) + '</span>正在确认本项目可指派成员…';
      var sk = "";
      for(var i = 0; i < 4; i++) sk += '<div class="pp-skel"><span class="av"></span><span class="ln"></span><span class="ln short"></span></div>';
      results.innerHTML = '<div class="pp-loading">' + sk + '</div><div class="pp-loading-note"><span class="spin"></span>候选来自本项目花名册，稍候…</div>';
      return;
    }
    if(cur.error){
      count.innerHTML = '<span class="pp-title">' + esc(cur.title) + '</span>候选加载失败';
      results.innerHTML = '<div class="pp-error">候选加载失败：' + esc(cur.error.message || cur.error || "网络异常") +
        '<br><button class="btn sm" type="button" data-retry>重试</button></div>';
      return;
    }
    var filtered = cur.options.filter(matches);
    var searching = !!query.trim();
    var recAll = recOptions();
    var recIds = Object.create(null);
    recAll.forEach(function(o){ recIds[o.id] = true; });
    var recShown = searching ? [] : recAll;
    var baseFiltered = searching ? filtered : filtered.filter(function(o){ return !recIds[o.id]; });
    var plainOpts = baseFiltered.filter(function(o){ return o.plain; });
    var groups = groupsOf(baseFiltered.filter(function(o){ return !o.plain; }));
    var html = "";
    if(!multi && cur.unavailable && cur.unavailable.id){
      html += '<button class="pp-opt" type="button" role="option" aria-selected="true" disabled data-pick="__retained__">' +
        avatarHTML(cur.unavailable.name || cur.currentName || cur.unavailable.id) +
        '<span class="pp-opt-main"><span class="pp-opt-name"><span class="nm">' + esc(cur.unavailable.name || cur.currentName || cur.unavailable.id) + '</span><span class="pp-side">当前不可选</span></span>' +
        '<span class="pp-opt-meta"><span class="role unset">已不在本项目候选范围</span></span></span>' +
        '<span class="pp-check">' + icon("check", 14) + '当前</span></button>' +
        '<div class="pp-retained-note">' + icon("alert", 12) + '<span>保留当前负责人；重新指派请另选成员。</span></div>';
    }
    if(multi && selectedCount() && !query.trim()){
      html += '<button class="pp-clear" type="button" role="option" aria-selected="false" data-pick="__clear_multi__">' +
        '<span class="avatar none" aria-hidden="true">' + icon("user", 15) + '</span><span>清空已选（' + selectedCount() + ' 人）</span></button>';
    }else if(!multi && cur.allowClear && !query.trim()){
      var noneOn = !cur.currentId;
      html += '<button class="pp-clear' + (noneOn ? " selected" : "") + '" type="button" role="option" aria-selected="' + noneOn + '" data-pick="">' +
        '<span class="avatar none" aria-hidden="true">' + icon("user", 15) + '</span><span>' + esc(cur.clearLabel) + '</span>' +
        (noneOn ? '<span class="pp-check" style="margin-left:auto">' + icon("check", 14) + '当前</span>' : '') + '</button>';
    }
    if(!searching && rec.loading && !recShown.length){
      html += '<div class="pp-rec-loading"><span class="spin"></span><span>正在按关联性与负载生成推荐…</span></div>';
    }
    if(recShown.length){
      html += '<div class="pp-group pp-group-rec" role="presentation"><i></i>AI 推荐' +
        '<span class="n">' + recShown.length + ' 人</span></div>' +
        '<div class="pp-rec-note">按关联性与当前负载推荐，仅供参考；其他成员仍可在下方选择</div>';
      recShown.forEach(function(o){ html += optionHTML(o, true); });
    }
    if(groupMode === "flat"){
      baseFiltered.forEach(function(o){ html += optionHTML(o, false); });
    }else{
      plainOpts.forEach(function(o){ html += optionHTML(o, false); });
      groups.forEach(function(g){
        var un = g.label === "未标注公司";
        html += '<div class="pp-group' + (un ? " unassigned" : "") + '" role="presentation"><i style="background:' + (un ? "transparent" : companyColor(g.label)) + '"></i>' +
          esc(g.label) + '<span class="n">' + g.items.length + ' 人</span></div>';
        g.items.forEach(function(o){ html += optionHTML(o, true); });
      });
    }
    if(!filtered.length){
      html = query.trim()
        ? '<div class="pp-empty">没有匹配「' + esc(query.trim()) + '」的成员<br><button class="btn sm" type="button" data-clearq>清除搜索</button></div>'
        : '<div class="pp-empty">' + esc(cur.emptyText || "暂无可选成员") + '</div>';
    }
    results.innerHTML = html;
    paintCount(groupsOf(filtered.filter(function(o){ return !o.plain; })).length);
  }
  function recOptions(){
    var out = [];
    (rec.items || []).forEach(function(c){
      if(!c || !c.userId) return;
      var base = null;
      for(var i = 0; i < cur.options.length; i++){
        if(cur.options[i] && cur.options[i].id === c.userId){ base = cur.options[i]; break; }
      }
      if(!base) return;
      var copy = { rec: c };
      Object.keys(base).forEach(function(k){ copy[k] = base[k]; });
      out.push(copy);
    });
    return out;
  }
  function loadRec(){
    if(!cfg.rec) return;
    var p = cfg.rec.params || {};
    var params = {};
    ["role", "title", "projectId", "categoryId", "excludeId"].forEach(function(k){
      if(p[k] != null && String(p[k]).trim() !== "") params[k] = String(p[k]);
    });
    var seq = ++rec.seq;
    rec.loading = true;
    API.get("/api/people/suggestions", params).then(function(data){
      if(seq !== rec.seq || !UI.popOpen(el)) return;
      rec.loading = false;
      rec.items = Array.isArray(data) ? data : [];
      render();
      reposition();
    }).catch(function(){
      if(seq !== rec.seq || !UI.popOpen(el)) return;
      rec.loading = false;
      rec.items = [];
      render();
      reposition();
    });
  }
  function selectedCount(){
    var n = 0;
    for(var id in selected) if(selected[id]) n++;
    return n;
  }
  function selectedIds(){
    var out = [];
    cur.options.forEach(function(o){ if(selected[o.id]) out.push(o.id); });
    return out;
  }
  function paintCount(companyN){
    var foot = el.querySelector("[data-pp-count]");
    if(multi){
      var n = selectedCount();
      count.innerHTML = '<span class="pp-title">' + esc(cur.title) + '</span>' +
        (query.trim() ? '匹配 ' + cur.options.filter(matches).length + ' 人' : (n ? '已选 ' + n + ' 人' : '可多选'));
      if(foot) foot.textContent = "已选 " + n + " 人";
      /* 清空入口随勾选增删保留在原位，行内人数要同步，否则会停留在上一次的数量 */
      var clearRow = results.querySelector('[data-pick="__clear_multi__"]');
      if(clearRow){
        var label = clearRow.querySelector("span:last-child");
        if(label) label.textContent = "清空已选（" + n + " 人）";
      }
      var ok = el.querySelector("[data-pp-ok]");
      if(ok) ok.disabled = false;
      return;
    }
    count.innerHTML = '<span class="pp-title">' + esc(cur.title) + '</span>' +
      (query.trim() ? '匹配 ' + filteredLength() + ' 人'
        : cur.options.length + ' 位可指派' + (groupMode === "flat" ? "" : ' · ' + (companyN || 0) + ' 家公司'));
  }
  function filteredLength(){ return cur.options.filter(matches).length; }
  /* 与 UI.openPop 同一套定位：刷新内容后高度变化时原地重排，移动端走底部浮层。 */
  function reposition(){
    if(isSheetMode()){
      el.style.left = "12px"; el.style.right = "12px"; el.style.top = "auto"; el.style.bottom = "12px"; el.style.width = "auto";
      return;
    }
    var r = anchor.getBoundingClientRect();
    if(!r.width && !r.height) return; /* 锚点被隐藏：保持原位，避免重排贴到左上角 */
    var w = el.offsetWidth, h = el.offsetHeight;
    var left = Math.max(12, Math.min(r.left, window.innerWidth - w - 12));
    var top = r.bottom + 6;
    if(top + h > window.innerHeight - 12) top = r.top - h - 6;
    /* 锚点在滚动过的弹窗里可能落在视口外：上下都夹回可视区，避免浮层被放到屏幕外看不见 */
    top = Math.max(12, Math.min(top, window.innerHeight - h - 12));
    el.style.left = left + "px"; el.style.top = top + "px"; el.style.right = "auto"; el.style.bottom = "auto";
  }
  function optionButtons(){ return Array.prototype.slice.call(results.querySelectorAll(".pp-opt:not([disabled]),.pp-clear")); }
  function rowButton(id){
    var list = results.querySelectorAll("[data-pick]");
    for(var i = 0; i < list.length; i++) if(list[i].dataset.pick === id) return list[i];
    return null;
  }
  function paintRow(btn, on){
    if(!btn) return;
    btn.classList.toggle("selected", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
    var box = btn.querySelector(".pp-box");
    if(box){ box.classList.toggle("on", on); box.innerHTML = on ? icon("check", 11) : ""; }
  }
  function pick(id){
    if(id === "__retained__") return;
    if(multi){
      if(id === "__clear_multi__"){ selected = Object.create(null); render(); return; }
      var hit = cur.options.filter(function(x){ return x.id === id; })[0];
      if(!hit) return;
      if(selected[id]) delete selected[id]; else selected[id] = true;
      paintRow(rowButton(id), !!selected[id]);
      paintCount();
      /* 清空入口随已选数出现/消失，数量变化时重绘一次列表区（保持搜索词与滚动位置） */
      var hadClear = !!results.querySelector('[data-pick="__clear_multi__"]');
      var needClear = selectedCount() > 0 && !query.trim();
      if(hadClear !== needClear){
        var top = results.scrollTop;
        render();
        results.scrollTop = top;
      }
      return;
    }
    var o = id ? cur.options.filter(function(x){ return x.id === id; })[0] : null;
    if(id && !o) return;
    UI.closeAllPops();
    if(cfg.onPick) cfg.onPick(o || null);
  }
  input.addEventListener("input", function(){
    query = input.value;
    render();
    if(query.trim() && !pinyinInitialsFn && !/[\u4e00-\u9fff]/.test(query.trim())){
      ensurePinyin().then(function(fn){
        if(fn && UI.popOpen(el) && query === input.value) render();
      });
    }
  });
  clearSearchBtn.addEventListener("click", function(){ input.value = ""; query = ""; render(); input.focus(); });
  el.addEventListener("click", function(e){
    if(e.target.closest("[data-pp-cancel]")){ UI.closeAllPops(); return; }
    if(e.target.closest("[data-pp-ok]")){
      var ids = selectedIds();
      UI.closeAllPops();
      if(cfg.onConfirm) cfg.onConfirm(ids);
    }
  });
  results.addEventListener("click", function(e){
    if(e.target.closest("[data-retry]")){ if(cfg.onRetry) cfg.onRetry(); return; }
    if(e.target.closest("[data-clearq]")){ input.value = ""; query = ""; render(); input.focus(); return; }
    var b = e.target.closest("[data-pick]");
    if(b && !b.disabled) pick(b.dataset.pick);
  });
  el.addEventListener("keydown", function(e){
    if(e.key === "Tab"){
      var focusable = Array.prototype.slice.call(el.querySelectorAll('input:not([disabled]),button:not([disabled])')).filter(function(n){ return n.offsetParent !== null; });
      if(!focusable.length){ e.preventDefault(); return; }
      var first = focusable[0], last = focusable[focusable.length - 1];
      if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
      else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
      return;
    }
    if(e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End"){
      var buttons = optionButtons();
      if(!buttons.length) return;
      e.preventDefault();
      var index = buttons.indexOf(document.activeElement);
      var next;
      if(e.key === "Home") next = 0;
      else if(e.key === "End") next = buttons.length - 1;
      else if(e.key === "ArrowDown") next = index < 0 ? 0 : (index + 1) % buttons.length;
      else next = index <= 0 ? buttons.length - 1 : index - 1;
      buttons[next].focus();
    }
  });
  activeEl = el;
  UI.openPop(el, anchor, {
    align: "left", width: Math.min(344, window.innerWidth - 24), sheet: true,
    onClose: function(){ if(activeEl === el) activeEl = null; el.remove(); }
  });
  render();
  loadRec();
  /* 打开后再预取拼音词库：用户开始输入首字母前就绪，不占首屏 */
  ensurePinyin();
  setTimeout(function(){ if(UI.popOpen(el)) input.focus(); }, 40);
  return {
    el: el,
    refresh: function(partial){
      if(!UI.popOpen(el)) return;
      Object.keys(partial || {}).forEach(function(k){
        if(k === "selectedIds"){
          selected = Object.create(null);
          (partial.selectedIds || []).forEach(function(id){ if(id) selected[id] = true; });
          return;
        }
        cur[k] = partial[k];
      });
      render(); reposition();
    },
    close: function(){ if(UI.popOpen(el)) UI.closeAllPops(); }
  };
}
/* ---------- AI 草稿确认弹窗的处理人候选 ----------
   候选口径与任务抽屉一致：项目花名册剔除只读成员，空间级草稿退回空间成员；当前账号始终在首位。
   这里只负责选择与回填，创建时仍由服务端校验账号并兜底默认负责人。 */
export function defaultDraftOwnerOptions(){
  var me = rt.currentUser;
  if(!me || !me.id) return [];
  var hit = (rt.wsMembersCache || []).filter(function(m){ return m && m.userId === me.id; })[0];
  var base = hit ? memberToOption(hit) : null;
  return [{
    id: me.id,
    name: (base && base.name) || me.displayName || me.username || me.id,
    company: base ? base.company : "",
    dept: base ? base.dept : "",
    role: base ? base.role : "",
    secondary: base ? base.secondary : [],
    sub: "我"
  }];
}
export function loadDraftOwnerOptions(reqId){
  var ws = rt.currentWs, out = defaultDraftOwnerOptions(), seen = Object.create(null);
  if(out[0]) seen[out[0].id] = true;
  if(!ws || ws.type !== "shared") return Promise.resolve(out);
  var members = reqId
    ? loadProjectMembers(ws.id, reqId).then(function(data){ return (data && data.members) || []; })
    : Promise.resolve(rt.wsMembersCache || []);
  return members.then(function(list){
    (list || []).forEach(function(m){
      if(!m || m.role === "viewer" || m.access === "none") return;
      var o = memberToOption(m);
      if(!o.id || seen[o.id]) return;
      seen[o.id] = true;
      out.push({ id: o.id, name: o.name, company: o.company, dept: o.dept, role: o.role, secondary: o.secondary, sub: optionSubText(o) });
    });
    return out;
  }).catch(function(){ return out; });
}
export function draftOwnerOptionsHTML(options, selectedId){
  var list = options || [];
  if(!list.length) return '<option value="">未指派</option>';
  var sel = selectedId == null ? "" : String(selectedId);
  return list.map(function(o){
    return '<option value="' + esc(o.id) + '" data-name="' + esc(o.name) + '"'
      + ' data-company="' + esc(o.company || "") + '" data-dept="' + esc(o.dept || "") + '"'
      + ' data-role="' + esc(o.role || "") + '" data-secondary="' + esc((o.secondary || []).join("|")) + '"'
      + ' title="' + esc(o.name + " · " + optionSubText(o)) + '"'
      + (String(o.id) === sel ? " selected" : "") + '>' + esc(o.name) + '</option>';
  }).join("");
}
function draftOptionById(sel, id){
  var opt = null;
  for(var i = 0; i < sel.options.length; i++){ if(String(sel.options[i].value) === String(id)){ opt = sel.options[i]; break; } }
  if(!opt || !opt.value) return null;
  return {
    id: opt.value,
    name: opt.dataset.name || opt.textContent || "",
    company: opt.dataset.company || "",
    dept: opt.dataset.dept || "",
    role: opt.dataset.role || "",
    secondary: opt.dataset.secondary ? opt.dataset.secondary.split("|") : []
  };
}
function draftOwnerButton(sel){
  return sel && sel.parentNode ? sel.parentNode.querySelector('[data-owner-btn="' + sel.getAttribute("data-owner") + '"]') : null;
}
/* 隐藏 select 仍是取值来源；按钮只负责展示姓名 + 公司·部门·岗位 */
export function syncDraftOwnerField(sel){
  var btn = draftOwnerButton(sel);
  if(!btn) return;
  var opt = sel.value ? draftOptionById(sel, sel.value) : null;
  btn.innerHTML = peopleFieldHTML(opt, "未指派", "点击选择成员");
  btn.classList.toggle("is-empty", !opt);
  btn.setAttribute("aria-label", opt ? ("处理人：" + opt.name + "，点击修改") : "处理人：未指派，点击选择成员");
}
export function draftOwnerFieldHTML(options, selectedId, idx){
  var list = options || [], sel = selectedId == null ? "" : String(selectedId);
  var opt = list.filter(function(o){ return String(o.id) === sel; })[0] || list[0] || null;
  return '<button type="button" class="people-field ai-owner-field' + (opt ? "" : " is-empty") + '" data-owner-btn="' + esc(idx) + '"'
    + ' aria-haspopup="dialog" aria-expanded="false" aria-label="处理人" title="处理人，默认是你；创建后仍可在详情里修改">'
    + peopleFieldHTML(opt, "未指派", "点击选择成员") + '</button>';
}
/* 候选择异步就绪后原地补全：保留用户已选的成员，找不到时回落到第一位 */
export function fillDraftOwnerSelects(root, options){
  if(!root) return;
  root.querySelectorAll("select[data-owner]").forEach(function(sel){
    var cur = sel.value;
    sel.innerHTML = draftOwnerOptionsHTML(options, cur || (options && options[0] && options[0].id));
    syncDraftOwnerField(sel);
  });
}
export function openDraftOwnerPicker(sel){
  var btn = draftOwnerButton(sel);
  if(!sel || !btn) return null;
  var list = Array.prototype.map.call(sel.options, function(op){
    return op.value ? draftOptionById(sel, op.value) : null;
  }).filter(Boolean);
  var cur = sel.value ? draftOptionById(sel, sel.value) : null;
  return openPeoplePicker({
    anchor:btn, title:"处理人",
    options:list, currentId:sel.value || "", currentName:cur ? cur.name : "",
    allowClear:true, clearLabel:"未指派",
    emptyText:"暂无可指派成员",
    foot:"候选与工作项负责人一致；创建后仍可在详情里修改处理人。",
    onPick:function(o){
      sel.value = o ? o.id : "";
      syncDraftOwnerField(sel);
    }
  });
}
export function readDraftOwner(item){
  var sel = item && item.querySelector("select[data-owner]");
  if(!sel) return { owner: "", ownerUserId: "" };
  var opt = sel.options[sel.selectedIndex];
  return {
    owner: opt ? (opt.dataset.name || opt.textContent || "") : "",
    ownerUserId: sel.value || ""
  };
}
