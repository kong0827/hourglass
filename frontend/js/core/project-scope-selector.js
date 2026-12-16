/* core/project-scope-selector · 项目集 / 项目统一范围选择器 */

import { icon } from "./icons.js";
import { showView } from "./router.js";
import { projectAccess, projectGroups, rt } from "./state.js";
import { UI, esc } from "./ui.js";

function normalizeText(v){ return String(v == null ? "" : v).trim().toLowerCase(); }
function includes(arr, id){ return (arr || []).indexOf(id) !== -1; }
function unique(arr){
  var out = [];
  (arr || []).forEach(function(v){ if(v != null && v !== "" && !includes(out, v)) out.push(v); });
  return out;
}
function safeColor(color){
  return /^#[0-9a-f]{6}$/i.test(String(color || "")) ? color : "#98A2B3";
}
function projectRows(projects){
  return (projects || []).map(function(p){
    var out = {};
    for(var k in p) out[k] = p[k];
    if(out.access == null) out.access = projectAccess(out.id);
    if(out.archived == null) out.archived = !!out.archivedAt;
    return out;
  });
}
function groupsOf(rows){ return projectGroups(rows); }
function setKey(g){ return g.set ? g.set.id : "__loose"; }
function selectable(p, opts){
  return !p.archived && !(opts.isProjectDisabled && opts.isProjectDisabled(p));
}
function coverage(value, rows, opts){
  if(value.kind === "all") return rows.filter(function(p){ return selectable(p, opts); }).length;
  var ids = (value.projects || []).slice();
  (value.sets || []).forEach(function(sid){
    rows.forEach(function(p){ if(p.setId === sid && selectable(p, opts)) ids.push(p.id); });
  });
  return unique(ids).length;
}
function canonicalMulti(value, rows, opts){
  var out = { kind:"scope", all:!!value.all, sets:unique(value.sets), projects:unique(value.projects) };
  if(out.all){ out.sets = []; out.projects = []; return out; }
  groupsOf(rows).forEach(function(g){
    if(!g.set) return;
    var eligible = g.rows.filter(function(p){ return selectable(p, opts); });
    if(!eligible.length || !eligible.every(function(p){ return includes(out.projects, p.id); })) return;
    out.sets.push(g.set.id);
    out.projects = out.projects.filter(function(id){
      return !eligible.some(function(p){ return p.id === id; });
    });
  });
  out.sets = unique(out.sets);
  out.projects = unique(out.projects);
  return out;
}
function expandedProjects(value, rows, opts){
  var v = canonicalMulti(value, rows, opts);
  if(v.all) return [];
  var ids = v.projects.slice();
  v.sets.forEach(function(sid){
    rows.forEach(function(p){ if(p.setId === sid && selectable(p, opts)) ids.push(p.id); });
  });
  return unique(ids);
}
function projectName(id, rows){
  for(var i = 0; i < rows.length; i++) if(rows[i].id === id) return rows[i].name;
  return id || "";
}
function setName(id, rows){
  var groups = groupsOf(rows);
  for(var i = 0; i < groups.length; i++) if(groups[i].set && groups[i].set.id === id) return groups[i].set.name;
  return id || "";
}
function singleLabel(value, rows){
  var list = projectRows(rows || []);
  if(!value) return "请选择项目";
  if(value.kind === "all") return "全部项目";
  if(value.kind === "set"){
    var n = list.filter(function(p){ return p.setId === value.id && !p.archived; }).length;
    return "项目集 · " + setName(value.id, list) + (n ? " · " + n + " 个项目" : "");
  }
  return projectName(value.id, list) || "请选择项目";
}
function multiLabel(value, rows, opts){
  var v = canonicalMulti(value, rows, opts);
  if(v.all) return "全部项目";
  var n = coverage(v, rows, opts);
  if(!n) return "项目范围";
  if(v.sets.length === 1 && !v.projects.length) return setName(v.sets[0], rows) + " · " + n + " 个项目";
  if(!v.sets.length && v.projects.length === 1) return projectName(v.projects[0], rows);
  return "项目范围 · " + n + " 个项目";
}
function ownerLabel(value, rows){ return value ? (projectName(value, rows) || "请选择项目") : "请选择项目"; }
function mark(text, q){
  var s = String(text == null ? "" : text);
  var i = q ? s.toLowerCase().indexOf(q) : -1;
  if(i < 0) return esc(s);
  return esc(s.slice(0, i)) + "<mark>" + esc(s.slice(i, i + q.length)) + "</mark>" + esc(s.slice(i + q.length));
}
function marker(kind, checked){
  return '<span class="scope-marker ' + kind + '" aria-checked="' + checked + '" aria-hidden="true">' +
    (checked === "true" ? icon("check", 11) : (checked === "mixed" ? icon("minus", 11) : "")) + "</span>";
}
function rowTags(p, owner, reason){
  var tags = [];
  if(p.containerKind) tags.push('<span class="scope-tag">公共</span>');
  if(p.accessTier === "test"){
    tags.push('<span class="scope-tag" title="你的项目权限为可测试档，不能编辑工作项">可测试</span>');
  }else if(p.access === "read" || p.access === "none"){
    tags.push('<span class="scope-tag">' + (owner ? "只读" : "只读") + "</span>");
  }
  if(reason && reason !== "只读" && reason !== "已归档") tags.push('<span class="scope-tag">' + esc(reason) + "</span>");
  if(p.archived) tags.push('<span class="scope-tag warn">已归档</span>');
  return tags.join("");
}
function emptyState(opts){
  if(opts.dataState === "loading") return '<div class="scope-state"><b>项目列表加载中…</b></div>';
  if(opts.dataState === "error") return '<div class="scope-state error"><b>项目列表加载失败</b>' + esc(opts.errorText || "网络异常，请重试。") +
    '<button class="btn sm" type="button" data-scope-retry>重试</button></div>';
  return '<div class="scope-state"><b>还没有可选项目</b>先创建项目并归入项目集，这里就能按范围查看。' +
    (opts.emptyAction ? '<br><button class="btn sm" type="button" data-scope-empty>' + esc(opts.emptyAction.label) + "</button>" : "") + "</div>";
}
function noSearch(){
  return '<div class="scope-state"><b>没有匹配的项目</b>试试项目集名称，或清除搜索。<br><button class="btn sm ghost" type="button" data-scope-clear-search>清除搜索</button></div>';
}

function openProjectScope(anchor, options){
  var opts = options || {};
  var rows = projectRows(opts.projects || []);
  var groups = groupsOf(rows);
  function dataState(){
    if(opts.dataState) return typeof opts.dataState === "function" ? opts.dataState() : opts.dataState;
    if(rows.length) return "normal";
    if(rt.reqsError) return "error";
    if(!rt.reqsLoaded) return "loading";
    return "normal";
  }
  function refreshRows(){
    rows = projectRows(opts.projects || []);
    groups = groupsOf(rows);
    render();
  }
  var mode = opts.mode === "multi" || opts.mode === "owner" ? opts.mode : "single";
  var value = mode === "multi" ? canonicalMulti(opts.value || {}, rows, opts) : (opts.value || null);
  var draft = mode === "multi" ? JSON.parse(JSON.stringify(value)) : value;
  var q = "", folded = {}, lastFocus = null;
  function projectsOnly(){ return typeof opts.projectsOnly === "function" ? !!opts.projectsOnly() : !!opts.projectsOnly; }
  function titleText(){ return typeof opts.title === "function" ? opts.title() : opts.title; }
  var el = document.createElement("div");
  el.className = "menu scope-picker";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", titleText() || (mode === "owner" ? "选择项目" : "选择项目范围"));
  el.tabIndex = -1;

  function groupState(g){
    if(draft.all) return "true";
    if(g.set && draft.sets.length && includes(draft.sets, g.set.id)) return "true";
    /* 勾选态按整组算，不受搜索过滤影响：否则搜出已选子集会误显示为「全选」 */
    var eligible = (g.all || g.rows).filter(function(p){ return selectable(p, opts); });
    var hit = eligible.filter(function(p){ return includes(draft.projects, p.id); }).length;
    if(!eligible.length || !hit) return "false";
    return hit === eligible.length ? "true" : "mixed";
  }
  function isIncluded(p, g){
    return !!(draft.all || (g && g.set && includes(draft.sets, g.set.id)));
  }
  function filteredGroups(){
    var out = [];
    groups.forEach(function(g){
      var setHit = !!q && normalizeText(g.set ? g.set.name : "未分组").indexOf(q) !== -1;
      var visible = g.rows.filter(function(p){
        if(!q || setHit || normalizeText(p.name).indexOf(q) !== -1) return true;
        if(mode === "multi") return isIncluded(p, g) || includes(draft.projects, p.id);
        if(mode === "owner") return value === p.id;
        return value && value.kind === "project" && value.id === p.id;
      });
      if(visible.length) out.push({ set:g.set, rows:visible, all:g.rows });
    });
    return out;
  }
  function allRow(){
    if(mode === "owner" || projectsOnly() || (q && "全部项目".indexOf(q) === -1)) return "";
    var on = mode === "multi" ? !!draft.all : !!(value && value.kind === "all");
    return '<button class="scope-all" type="button" role="' + (mode === "multi" ? "checkbox" : "radio") + '" aria-checked="' + on + '" data-scope-all>' +
      marker(mode === "multi" ? "check" : "radio", String(on)) + "<span>全部项目</span>" +
      '<span class="scope-meta">' + rows.filter(function(p){ return selectable(p, opts); }).length + " 个项目</span></button>";
  }
  function groupHTML(g){
    var key = setKey(g), open = !!q || !folded[key];
    var name = g.set ? g.set.name : "未分组";
    var setOn = mode === "single" && value && value.kind === "set" && g.set && value.id === g.set.id;
    var st = mode === "multi" ? groupState(g) : String(!!setOn);
    var head = '<div class="scope-set-row' + (g.set ? "" : " bare") + '">' +
      '<button class="scope-fold' + (open ? " open" : "") + '" type="button" data-scope-fold="' + esc(key) + '" aria-expanded="' + open + '" aria-label="' + (open ? "折叠" : "展开") + esc(name) + '">' + icon("down", 12) + "</button>" +
      '<i class="scope-set-dot" style="background:' + esc(safeColor(g.set && g.set.color)) + '"></i>' +
      '<span class="scope-set-name">' + mark(name, q) + '</span><span class="scope-meta">' + g.all.length + " 个项目</span>";
    if(mode === "single" && !projectsOnly() && g.set) head += '<button class="scope-marker radio" type="button" role="radio" aria-checked="' + setOn + '" data-scope-setgroup="' + esc(g.set.id) + '" aria-label="选择项目集 ' + esc(name) + '"></button>';
    if(mode === "multi" && g.set) head += '<button class="scope-marker check" type="button" role="checkbox" aria-checked="' + st + '" data-scope-setgroup="' + esc(g.set.id) + '" aria-label="选择整个' + esc(name) + '"' + (draft.all ? " disabled" : "") + ">" + (st === "true" ? icon("check", 11) : (st === "mixed" ? icon("minus", 11) : "")) + "</button>";
    head += "</div>";
    var body = g.rows.map(function(p){
      var included = mode === "multi" && isIncluded(p, g);
      var on = mode === "multi" ? included || includes(draft.projects, p.id)
        : mode === "owner" ? value === p.id : !!(value && value.kind === "project" && value.id === p.id);
      /* 是否可选只由宿主传入的 isProjectDisabled 决定：新建缺陷等场景按「提交缺陷」判定，
         其余换项目场景仍按「编辑工作项」判定；不再在这里按 access 硬编码 */
      var reason = p.archived ? "已归档" : (opts.isProjectDisabled && opts.isProjectDisabled(p) ? (mode === "owner" ? "只读" : "当前不可选") : "");
      var disabled = !!p.archived || !!reason || included || (opts.isProjectDisabled && opts.isProjectDisabled(p));
      var attr = mode === "multi" ? "data-scope-project" : (mode === "owner" ? "data-scope-owner" : "data-scope-project");
      return '<button class="scope-opt' + (disabled ? " is-disabled" : "") + (included && !p.archived ? " included" : "") + '" type="button" role="' + (mode === "multi" ? "checkbox" : "radio") + '" aria-checked="' + on + '" ' + attr + '="' + esc(p.id) + '"' + (disabled ? " disabled" : "") + ' title="' + esc((included ? "已随项目集包含：" : "") + (reason ? reason + "：" : "") + (g.set ? g.set.name + " / " : "") + p.name) + '">' +
        marker(mode === "multi" ? "check" : "radio", String(on)) +
        '<span class="scope-opt-name"><span class="txt">' + mark(p.name, q) + "</span>" + rowTags(p, mode === "owner", reason) + "</span>" +
        (p.count == null ? "" : '<span class="scope-meta">' + esc(p.count) + "</span>") + "</button>";
    }).join("");
    return '<div class="scope-set">' + head + '<div class="scope-set-body"' + (open ? "" : " hidden") + ">" + body + "</div></div>";
  }
  function footer(){
    if(mode === "owner") return '<span class="scope-foot-hint">项目集仅用于分组；业务对象必须落到唯一项目。</span>';
    if(mode === "multi"){
      var covered = coverage(draft, rows, opts);
      return '<span class="scope-foot-hint">' + (covered ? "已覆盖 <b>" + covered + "</b> 个项目" : "未选择具体项目，默认显示全部可见项目") + "</span>" +
        '<button class="btn sm" type="button" data-scope-clear' + (covered ? "" : " disabled") + ">清空</button>";
    }
    return '<span class="scope-foot-hint">当前：' + esc(singleLabel(value, rows)) + "</span>" +
      (projectsOnly() ? "" : '<button class="btn sm" type="button" data-scope-reset>重置为全部</button>');
  }
  function render(focusSearch){
    var active = el.contains(document.activeElement) ? document.activeElement : null;
    var focusIndex = active && active.tagName === "BUTTON"
      ? Array.prototype.indexOf.call(el.querySelectorAll("button:not(:disabled)"), active) : -1;
    var wasSearch = !!(active && active.matches("[data-scope-search]"));
    var input = el.querySelector("[data-scope-search]");
    /* 回填必须用输入框当前原文：用上一轮的 q 会把刚敲的字吞掉，搜索永远只剩最后一个字符 */
    var oldQ = input ? input.value : q;
    var selStart = input ? input.selectionStart : null;
    var selEnd = input ? input.selectionEnd : null;
    if(input) q = normalizeText(input.value);
    var gs = filteredGroups();
    var body = "", ds = dataState();
    if(isSheet()) el.setAttribute("aria-modal", "true"); else el.removeAttribute("aria-modal");
    if(ds !== "normal") body = emptyState(Object.assign({}, opts, { dataState:ds }));
    else if(!rows.length && !q){
      if(mode === "owner" && opts.allowNone) body += '<button class="scope-all" type="button" role="radio" aria-checked="' + !value + '" data-scope-none>' + marker("radio", String(!value)) + "<span>无项目</span></button>";
      body += emptyState(Object.assign({}, opts, { dataState:"empty" }));
    } else{
      body = allRow();
      if(mode === "owner" && opts.allowNone){
        body += '<button class="scope-all" type="button" role="radio" aria-checked="' + !value + '" data-scope-none>' + marker("radio", String(!value)) + "<span>无项目</span></button>";
      }
      body += gs.map(groupHTML).join("");
      if(!body) body = noSearch();
    }
    var sub = mode === "owner" ? "仅显示可写入项目" : groups.filter(function(g){ return !!g.set; }).length + " 个项目集 · " + rows.length + " 个项目";
    el.innerHTML = '<div class="scope-picker-head"><span class="scope-title">' + esc(titleText() || (mode === "owner" ? "选择项目" : "选择项目范围")) + '</span><span class="scope-meta">' + esc(sub) + '</span>' +
      '<button class="scope-close" type="button" data-scope-close aria-label="关闭">' + icon("close", 14) + "</button></div>" +
      '<label class="scope-search">' + icon("search", 14) + '<input type="search" data-scope-search value="' + esc(oldQ) + '" placeholder="' + (mode === "owner" ? "搜索项目…" : "搜索项目集或项目…") + '" aria-label="' + (mode === "owner" ? "搜索项目" : "搜索项目集或项目") + '" autocomplete="off"></label>' +
      '<div class="scope-picker-body">' + body + '</div><div class="scope-picker-foot">' + footer() + '<button class="btn sm primary scope-done" type="button" data-scope-done>完成</button></div>';
    if(wasSearch){
      var search = el.querySelector("[data-scope-search]");
      if(search){
        search.focus();
        /* 保留光标位置：强制跳到末尾会让中间改字没法用 */
        try{
          var len = search.value.length;
          search.setSelectionRange(selStart == null ? len : Math.min(selStart, len), selEnd == null ? len : Math.min(selEnd, len));
        }catch(err){}
      }
    }else if(focusSearch){
      setTimeout(function(){ var i = el.querySelector("[data-scope-search]"); if(i) i.focus(); }, 0);
    }else if(focusIndex >= 0){
      var buttons = el.querySelectorAll("button:not(:disabled)");
      if(buttons[focusIndex]) buttons[focusIndex].focus();
    }
  }
  function isSheet(){ return window.matchMedia("(max-width:700px)").matches; }
  function emit(force){
    if(mode === "multi" && isSheet() && !force) return;
    var next = mode === "multi" ? draft : value;
    if(opts.onChange) opts.onChange(next, { mode:mode, projects:rows, close:close });
  }
  function close(){
    if(!UI.popOpen(el)) return;
    UI.closeAllPops();
  }
  function chooseProject(id){
    var p = rows.filter(function(r){ return r.id === id; })[0];
    if(!p || p.archived || (opts.isProjectDisabled && opts.isProjectDisabled(p))) return;
    if(mode === "owner"){
      value = id;
      render(); emit(); close();
    }else if(mode === "single"){
      value = { kind:"project", id:id };
      render(); emit(); close();
    }else if(!draft.all){
      if(draft.projects.indexOf(id) !== -1) draft.projects.splice(draft.projects.indexOf(id), 1);
      else draft.projects.push(id);
      draft = canonicalMulti(draft, rows, opts);
      render(); emit();
    }
  }
  function chooseSet(id){
    var g = groups.filter(function(x){ return x.set && x.set.id === id; })[0];
    if(!g) return;
    if(mode === "single"){
      value = { kind:"set", id:id };
      render(); emit(); close();
      return;
    }
    if(draft.all) return;
    if(includes(draft.sets, id)) draft.sets.splice(draft.sets.indexOf(id), 1);
    else{
      draft.sets.push(id);
      g.rows.forEach(function(p){ if(selectable(p, opts)) draft.projects = draft.projects.filter(function(x){ return x !== p.id; }); });
    }
    draft = canonicalMulti(draft, rows, opts);
    render(); emit();
  }
  el.addEventListener("input", function(e){
    /* IME 组合中不重建 DOM：innerHTML 重绘会打断中文输入法的候选窗口 */
    if(e.target.matches("[data-scope-search]") && !e.isComposing) render(false);
  });
  el.addEventListener("compositionend", function(e){
    if(e.target.matches("[data-scope-search]")) render(false);
  });
  el.addEventListener("click", function(e){
    var b = e.target.closest("button");
    if(!b || b.disabled) return;
    if(b.hasAttribute("data-scope-done")){
      if(mode === "multi" && isSheet()) emit(true);
      close(); return;
    }
    if(b.hasAttribute("data-scope-close")){ close(); return; }
    if(b.hasAttribute("data-scope-retry")){
      if(opts.onRetry) opts.onRetry();
      else window.dispatchEvent(new CustomEvent("ds:retry-reqs"));
      return;
    }
    if(b.hasAttribute("data-scope-empty")){ close(); if(opts.emptyAction && opts.emptyAction.onClick) opts.emptyAction.onClick(); return; }
    if(b.hasAttribute("data-scope-clear-search")){
      q = ""; var input = el.querySelector("[data-scope-search]"); if(input) input.value = "";
      render(true); return;
    }
    if(b.hasAttribute("data-scope-fold")){
      var key = b.dataset.scopeFold;
      folded[key] = !folded[key]; render(); var next = el.querySelector('[data-scope-fold="' + key + '"]'); if(next) next.focus();
      return;
    }
    if(b.hasAttribute("data-scope-all")){
      if(mode === "multi"){ draft.all = !draft.all; draft.sets = []; draft.projects = []; }
      else value = { kind:"all" };
      render(); emit(); if(mode === "single") close(); return;
    }
    if(b.hasAttribute("data-scope-none")){ value = null; render(); emit(); close(); return; }
    if(b.hasAttribute("data-scope-clear")){ draft = { kind:"scope", all:false, sets:[], projects:[] }; render(); emit(); return; }
    if(b.hasAttribute("data-scope-reset")){ value = { kind:"all" }; render(); emit(); close(); return; }
    if(b.hasAttribute("data-scope-setgroup")){ chooseSet(b.dataset.scopeSetgroup); return; }
    if(b.hasAttribute("data-scope-owner")){ chooseProject(b.dataset.scopeOwner); return; }
    if(b.hasAttribute("data-scope-project")){
      var gs = filteredGroups();
      for(var i = 0; i < gs.length; i++){
        if(gs[i].rows.some(function(p){ return p.id === b.dataset.scopeProject; })){ chooseProject(b.dataset.scopeProject); return; }
      }
    }
  });
  el.addEventListener("keydown", function(e){
    if(e.key === "Tab" && isSheet()){
      var focusable = Array.prototype.filter.call(el.querySelectorAll("button:not(:disabled),input:not(:disabled)"), function(node){ return !node.hidden && node.offsetParent !== null; });
      if(focusable.length){
        var first = focusable[0], last = focusable[focusable.length - 1];
        if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
        else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
      }
      return;
    }
    if((e.key === "ArrowLeft" || e.key === "ArrowRight") && e.target.matches("[data-scope-fold]")){
      e.preventDefault();
      var foldKey = e.target.dataset.scopeFold;
      folded[foldKey] = e.key === "ArrowLeft";
      render();
      var foldBtn = el.querySelector('[data-scope-fold="' + foldKey + '"]');
      if(foldBtn) foldBtn.focus();
      return;
    }
    if(e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    if(e.target.matches("input")) return;
    var buttons = Array.prototype.filter.call(el.querySelectorAll("button:not(:disabled)"), function(b){ return !b.hidden && b.offsetParent !== null; });
    if(!buttons.length) return;
    e.preventDefault();
    var i = buttons.indexOf(document.activeElement);
    if(e.key === "Home") i = 0;
    else if(e.key === "End") i = buttons.length - 1;
    else if(e.key === "ArrowDown") i = i < buttons.length - 1 ? i + 1 : 0;
    else i = i > 0 ? i - 1 : buttons.length - 1;
    buttons[i].focus();
  });
  function onReqState(){ if(UI.popOpen(el)) refreshRows(); }
  window.addEventListener("ds:reqs-loaded", onReqState);
  window.addEventListener("ds:reqs-error", onReqState);
  render(true);
  UI.openPop(el, anchor, { align:opts.align || "left", width:opts.width || 364, sheet:true, onClose:function(){
    window.removeEventListener("ds:reqs-loaded", onReqState);
    window.removeEventListener("ds:reqs-error", onReqState);
    el.remove();
  } });
  return {
    close:close,
    setValue:function(next){
      if(mode === "multi") draft = canonicalMulti(next || {}, rows, opts); else value = next;
      render();
    },
    getValue:function(){ return mode === "multi" ? draft : value; },
    element:el
  };
}

function singleFromNative(v, opts){
  var allValue = opts.allValue !== undefined ? opts.allValue : "__all";
  var setPrefix = opts.setPrefix !== undefined ? opts.setPrefix : "__set:";
  if(v === allValue || v === "__all") return { kind:"all" };
  if(v.indexOf(setPrefix) === 0) return { kind:"set", id:v.slice(setPrefix.length) };
  if(!v) return opts.allowNone ? null : { kind:"all" };
  return { kind:"project", id:v };
}
function singleToNative(value, opts){
  if(!value) return opts.noneValue || "";
  if(value.kind === "all") return opts.allValue !== undefined ? opts.allValue : "__all";
  if(value.kind === "set") return (opts.setPrefix !== undefined ? opts.setPrefix : "__set:") + value.id;
  return value.id;
}
function mountSingleScope(select, options){
  if(!select || select.__scopeMounted) return null;
  var opts = options || {};
  var trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "scope-trigger" + (opts.className ? " " + opts.className : "");
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-label", select.getAttribute("aria-label") || "选择项目范围");
  trigger.dataset.scopeTrigger = "1";
  select.parentNode.insertBefore(trigger, select.nextSibling);
  select.__scopeMounted = true;
  select.dataset.scopeNative = "1";
  function projects(){ return opts.projects ? opts.projects() : (rt.reqList || []); }
  function currentValue(){
    var value = opts.fromNative ? opts.fromNative(select.value) : singleFromNative(select.value, opts);
    return opts.mode === "owner"
      ? (typeof value === "string" ? value : (value && value.kind === "project" ? value.id : ""))
      : value;
  }
  function sync(){
    var value = currentValue();
    var rows = projectRows(projects());
    var text = opts.mode === "owner" ? ownerLabel(value, rows) : singleLabel(value, rows);
    trigger.innerHTML = '<span class="scope-trigger-icon">' + icon(opts.mode === "owner" ? "folder" : "layers", 14) + "</span>" +
      '<span class="scope-trigger-value">' + esc(text) + '</span><span class="caret"></span>';
    trigger.classList.toggle("placeholder", text === "请选择项目");
    trigger.disabled = !!select.disabled;
    trigger.hidden = !!select.hidden;
  }
  var scopeObserver = null;
  if(window.MutationObserver){
    scopeObserver = new MutationObserver(function(){ if(select.isConnected) sync(); });
    scopeObserver.observe(select, { attributes:true, attributeFilter:["hidden", "disabled"] });
  }
  function onReqsLoaded(){
    /* 宿主视图重渲染（innerHTML 重建）后旧 select 已脱离文档：
       自摘监听与观察器，避免每次重渲染都累积一份死监听 */
    if(!select.isConnected){
      window.removeEventListener("ds:reqs-loaded", onReqsLoaded);
      if(scopeObserver) scopeObserver.disconnect();
      return;
    }
    sync();
  }
  window.addEventListener("ds:reqs-loaded", onReqsLoaded);
  trigger.addEventListener("click", function(){
    openProjectScope(trigger, {
      mode:opts.mode || "single", value:currentValue(), projects:projects(), allowNone:opts.allowNone,
      isProjectDisabled:opts.isProjectDisabled, title:opts.title, width:opts.width,
      emptyAction:opts.emptyAction || (opts.mode === "owner" ? null : {
        label:"新建项目", onClick:function(){ showView("project"); }
      }),
      onChange:function(next, meta){
        var native = opts.toNative ? opts.toNative(next)
          : opts.mode === "owner" ? (next || "") : singleToNative(next, opts);
        function liveSelect(){ return select.isConnected ? select : (select.id && document.getElementById(select.id)) || select; }
        function write(target){
          if(native && !Array.from(target.options).some(function(option){ return option.value === native; })){
            var option = document.createElement("option");
            option.value = native;
            option.textContent = next && next.kind === "set"
              ? "项目集 · " + setName(next.id, meta && meta.projects || [])
              : projectName(native, meta && meta.projects || []);
            target.appendChild(option);
          }
          if(target.value !== native) target.value = native;
        }
        write(select);
        var target = liveSelect();
        if(target !== select) write(target);
        target.dispatchEvent(new Event("input", { bubbles:true }));
        target = liveSelect();
        if(target !== select) write(target);
        target.dispatchEvent(new Event("change", { bubbles:true }));
        sync();
      }
    });
  });
  sync();
  return {
    trigger:trigger,
    sync:sync,
    refresh:function(){ window.removeEventListener("ds:reqs-loaded", onReqsLoaded); select.__scopeMounted = false; trigger.remove(); return mountSingleScope(select, opts); }
  };
}

function mountMultiScope(select, options){
  if(!select || select.__scopeMultiMounted) return null;
  var opts = options || {};
  var trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "scope-trigger" + (opts.className ? " " + opts.className : "");
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-label", select.getAttribute("aria-label") || "选择项目范围");
  trigger.dataset.scopeTrigger = "1";
  select.parentNode.insertBefore(trigger, select.nextSibling);
  select.__scopeMultiMounted = true;
  select.dataset.scopeNative = "1";
  function currentMode(){ return typeof opts.mode === "function" ? opts.mode() : (opts.mode || "multi"); }
  function projects(){ return opts.projects ? opts.projects() : (rt.reqList || []); }
  function currentValue(){ return opts.value ? opts.value() : { all:true, sets:[], projects:[] }; }
  function sync(){
    var rows = projects();
    var multi = currentMode() === "multi";
    var selected = currentValue();
    var text = multi ? multiLabel(selected, rows, opts)
      : singleLabel(typeof selected === "string" ? { kind:"project", id:selected } : selected, rows);
    trigger.innerHTML = '<span class="scope-trigger-icon">' + icon("layers", 14) + "</span>" +
      '<span class="scope-trigger-value">' + esc(text) + '</span><span class="caret"></span>';
    trigger.disabled = !!select.disabled;
    trigger.hidden = !!select.hidden;
  }
  var scopeObserver = null;
  if(window.MutationObserver){
    scopeObserver = new MutationObserver(function(){ if(select.isConnected) sync(); });
    scopeObserver.observe(select, { attributes:true, attributeFilter:["hidden", "disabled"] });
  }
  function onReqsLoaded(){
    /* 宿主视图重渲染（innerHTML 重建）后旧 select 已脱离文档：
       自摘监听与观察器，避免每次重渲染都累积一份死监听 */
    if(!select.isConnected){
      window.removeEventListener("ds:reqs-loaded", onReqsLoaded);
      if(scopeObserver) scopeObserver.disconnect();
      return;
    }
    sync();
  }
  window.addEventListener("ds:reqs-loaded", onReqsLoaded);
  trigger.addEventListener("click", function(){
    openProjectScope(trigger, {
      mode:currentMode(), value:currentValue(), projects:projects(), isProjectDisabled:opts.isProjectDisabled,
      projectsOnly:opts.projectsOnly, title:opts.title, width:opts.width,
      emptyAction:opts.emptyAction || { label:"新建项目", onClick:function(){ showView("project"); } },
      onChange:function(next){
        if(opts.onChange) opts.onChange(next);
        sync();
      }
    });
  });
  sync();
  var mounted = {
    trigger:trigger,
    sync:sync,
    getValue:currentValue,
    refresh:function(){ window.removeEventListener("ds:reqs-loaded", onReqsLoaded); select.__scopeMultiMounted = false; trigger.remove(); return mountMultiScope(select, opts); }
  };
  select.__scopeMulti = mounted;
  return mounted;
}

export { canonicalMulti, expandedProjects, mountMultiScope, mountSingleScope, multiLabel, openProjectScope, singleFromNative, singleLabel, singleToNative };
