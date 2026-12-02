/* core/filters · 统一筛选参数（看板 / 列表 / 日历 / 甘特共用） */

import { brandSub } from "./dom.js";
import { reloadFilteredViews, toggleIn } from "./filters-ui.js";
import { VIEWS, activeView } from "./router.js";
import { rt, state, totalTaskCount } from "./state.js";

function esc(s){
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

var FILTER_KEYS = [
  { k: "q", kind: "text" },
  { k: "owners", kind: "list", s: "owners" },
  { k: "testOwners", kind: "list", s: "testOwners" },
  { k: "pris", kind: "list", s: "pris" },
  { k: "cats", kind: "list", s: "cats" },
  { k: "reqs", kind: "list", s: "reqs" },
  { k: "tags", kind: "list", s: "tags" },
  { k: "types", kind: "list", s: "types" },
  { k: "versions", kind: "list", s: "versions" },
  { k: "columns", kind: "list", s: "columns" },
  { k: "completion", kind: "text" },
  { k: "pubState", kind: "text" },
  { k: "due", kind: "text" },
  { k: "noDue", kind: "bool" },
  { k: "dueFrom", kind: "text" },
  { k: "dueTo", kind: "text" },
  { k: "startFrom", kind: "text" },
  { k: "startTo", kind: "text" },
  { k: "focus", kind: "bool" },
  { k: "blocked", kind: "bool" },
  { k: "unlinked", kind: "bool" },
  { k: "doneScope", kind: "text", always: true }
];
function filterSource(key){
  for(var i = 0; i < FILTER_KEYS.length; i++){
    if(FILTER_KEYS[i].k === key) return FILTER_KEYS[i];
  }
  return null;
}
function filterParams(extra){
  var p = {};
  FILTER_KEYS.forEach(function(f){
    var v = state[f.s || f.k];
    if(f.kind === "list") p[f.k] = (v && v.length) ? v.slice() : null;
    else if(f.kind === "bool") p[f.k] = v ? true : null;
    else if(f.always) p[f.k] = v;
    else p[f.k] = v || null;
  });
  if(extra){
    for(var k in extra) if(Object.prototype.hasOwnProperty.call(extra, k)) p[k] = extra[k];
  }
  return p;
}
function currentFilterParams(){
  var p = {};
  FILTER_KEYS.forEach(function(f){
    var v = state[f.s || f.k];
    if(f.kind === "list") p[f.k] = (v || []).slice();
    else if(f.kind === "bool") p[f.k] = !!v;
    else if(f.always) p[f.k] = v;
    /* 空值不写成 ""：视图参数按枚举白名单校验，空串会被判为非法值 */
    else p[f.k] = v || null;
  });
  p.reqSets = (state.reqSets || []).slice();
  p.reqAll = !!state.reqAll;
  return p;
}
function toggleFilterValue(key, value){
  var f = filterSource(key);
  var arr = state[(f && f.s) || key];
  if(!Array.isArray(arr)) return;
  toggleIn(arr, value);
  reloadFilteredViews();
}
function setFilterValue(key, value){
  state[key] = (state[key] === value) ? null : value;
  reloadFilteredViews();
}
function boardParams(extra){ return filterParams(extra); }
function routeHasId(){
  var h = (location.hash || "").replace(/^#\/?/, "");
  var qi = h.indexOf("?");
  return qi >= 0 && /(^|&)id=/.test(h.slice(qi + 1));
}
function updateBrand(){
  if(!brandSub) return;
  var wsName = rt.currentWs ? rt.currentWs.name : "";
  var viewMeta = VIEWS[activeView] || {};
  /* 深页统一面包屑「空间 / 组 / 当前页」：组段可点回对应列表页，页面名由页面标题承载。
     版本详情 / 项目驾驶舱 / 发布工作台 / 交付报告 / 文档历史五个深页共用一套格式 */
  var CRUMB_OF = {
    project:    { group:"项目", view:"projects",     page:"驾驶舱" },
    portfolio:  { group:"项目", view:"projects",    page:"组合概览" },
    version:    { group:"版本", view:"phase",        page:"详情" },
    release:    { group:"发布计划", view:"release",      page:"" },
    delivery:   { group:"版本", view:"phase",        page:"交付报告" },
    dochistory: { group:"文档", view:"requirements", page:"历史" }
  };
  var crumb = CRUMB_OF[activeView];
  if(crumb){
    /* 版本页把项目名放进面包屑第三段（原型「空间 / 版本 / 资金通」），发布/交付子页仍用页名；
       项目集选中某个集时第三段换成集名，与原型「空间 / 项目集 / 外接产品线」一致 */
    var pageName = (activeView === "phase" && rt.phaseProjectName) ? rt.phaseProjectName
      : (activeView === "portfolio" && rt.portfolioSetName) ? rt.portfolioSetName
      : (activeView === "version" && !routeHasId()) ? "选择版本"
      : crumb.page;
    var segs = [];
    if(wsName) segs.push('<span title="' + esc(wsName) + '">' + esc(wsName) + '</span>');
    /* page 为空的深页（如发布计划）只占两段：空间 / 页面名，组名不再可点回别的列表 */
    if(pageName){
      segs.push('<button type="button" class="crumb-link" data-crumb-view="' + crumb.view + '" title="返回' + esc(crumb.group) + '列表">' + esc(crumb.group) + '</button>');
      segs.push('<span title="' + esc(pageName) + '">' + esc(pageName) + '</span>');
    }else{
      segs.push('<span title="' + esc(crumb.group) + '">' + esc(crumb.group) + '</span>');
    }
    brandSub.classList.add("breadcrumb");
    brandSub.title = (wsName ? wsName + " / " : "") + crumb.group + (pageName ? " / " + pageName : "");
    brandSub.innerHTML = segs.join('<span class="sep">/</span>');
    return;
  }
  /* 版本列表按范围做中段（原型「空间 / 全部项目 / 版本」），与深页「空间 / 版本 / 项目名」区分 */
  if(activeView === "phase" && rt.phaseListScope){
    var listSegs = [];
    if(wsName) listSegs.push('<span title="' + esc(wsName) + '">' + esc(wsName) + '</span>');
    listSegs.push('<span title="' + esc(rt.phaseListScope) + '">' + esc(rt.phaseListScope) + '</span>');
    listSegs.push('<span>版本</span>');
    brandSub.classList.add("breadcrumb");
    brandSub.title = (wsName ? wsName + " / " : "") + rt.phaseListScope + " / 版本";
    brandSub.innerHTML = listSegs.join('<span class="sep">/</span>');
    return;
  }
  var parts = [];
  if(wsName) parts.push(wsName);
  if(!wsName) parts.push(viewMeta.title || activeView);
  /* 面包屑固定「空间 / 当前页」两段：页面副标题不再承载说明文案 */
  if(wsName && viewMeta.title && viewMeta.title !== wsName) parts.push(viewMeta.title);
  /* 版本页第三段用当前项目名，与原型「空间 / 版本 / 资金通」一致 */
  if(activeView === "phase" && rt.phaseProjectName) parts.push(rt.phaseProjectName);
  if(activeView === "board" && state.board){
    var doing = state.board.columns.doing ? state.board.columns.doing.total : 0;
    var doingText = doing + " 项进行中 · 共 " + totalTaskCount() + " 项";
    if(parts.length) parts[parts.length - 1] += " · " + doingText;
    else parts.push(doingText);
  }
  brandSub.classList.add("breadcrumb");
  /* 每段都带 title：被省略号截断时悬停可看全文；分隔符悬停显示完整路径 */
  brandSub.title = parts.join(" / ");
  brandSub.innerHTML = parts.map(function(p, i, arr){
    return '<span title="' + esc(p) + '">' + esc(p) + '</span>' + (i < arr.length - 1 ? '<span class="sep">/</span>' : '');
  }).join("");
}
/* 面包屑可点击段：当前只用于驾驶舱返回项目列表 */
if(brandSub) brandSub.addEventListener("click", function(e){
  var b = e.target.closest("[data-crumb-view]");
  if(!b) return;
  window.dispatchEvent(new CustomEvent("ds:route-go", { detail:{ view:b.dataset.crumbView } }));
});

/* 列状态工作页从看板进入时沿用通用筛选语境：
   状态列与完成情况属于目标页自身维度，不随筛选带过去（否则会和被点的列冲突）。 */
var WORKPAGE_SCOPE_KEYS = ["q", "owners", "testOwners", "pris", "cats", "reqs", "tags", "types", "versions",
  "due", "noDue", "blocked", "unlinked", "focus", "dueFrom", "dueTo", "startFrom", "startTo", "pubState"];
function workpageScopeQuery(){
  var parts = [];
  WORKPAGE_SCOPE_KEYS.forEach(function(k){
    var v = state[k];
    if(Array.isArray(v)){
      if(v.length) parts.push(k + "=" + encodeURIComponent(v.join(",")));
      return;
    }
    if(v === true) parts.push(k + "=1");
    else if(typeof v === "string" && v) parts.push(k + "=" + encodeURIComponent(v));
  });
  return parts.join("&");
}

export { boardParams, currentFilterParams, filterParams, setFilterValue, toggleFilterValue, updateBrand, workpageScopeQuery };
