/* core/ai-actions.js · AI 能力注册表客户端
 *
 * 唯一事实来源是 GET /api/ai/capabilities：能力 id、适用页面、写权限、限额都由服务端算。
 * 这里只做三件事：
 *   1. 首次用到（菜单/按钮/引导）时加载并缓存；切换空间会整页刷新，缓存随页面重置；
 *   2. 按页面上下文渲染菜单（不可用项置灰，点击给出原因，不放行请求）；
 *   3. 让静态菜单按钮（编辑页）在能力到达后同步置灰 / 隐藏。
 * 取不到注册表时（旧后端 / 网络异常）调用方用 fallback 静态渲染，现有入口不消失。
 */
import { API } from "./api.js";
import { icon } from "./icons.js";
import { esc, toast } from "./ui.js";

var cache = null;
var inflight = null;
var waiters = [];
var interceptBound = false;

export function load(force){
  if(cache && !force) return Promise.resolve(cache);
  if(inflight) return inflight;
  inflight = API.get("/api/ai/capabilities").then(function(v){
    cache = v || null;
    return cache;
  }).catch(function(){
    return cache;
  }).then(function(v){
    inflight = null;
    flush();
    return v;
  });
  return inflight;
}

/* 注册表到达后回调；失败也会回调 null，调用方据此回退静态菜单 */
export function ready(cb){
  if(cache){ cb(cache); return; }
  waiters.push(cb);
  load();
}

function flush(){
  var list = waiters;
  waiters = [];
  list.forEach(function(cb){
    try{ cb(cache); }catch(e){ /* 单个页面回调失败不影响其它页面 */ }
  });
}

export function snapshot(){
  return cache;
}

export function get(id){
  if(!cache || !cache.capabilities) return null;
  for(var i = 0; i < cache.capabilities.length; i++){
    if(cache.capabilities[i].id === id) return cache.capabilities[i];
  }
  return null;
}

export function isOff(id){
  var c = get(id);
  return !!(c && c.available === false);
}

/* 启动：只挂一次捕获阶段的点击拦截；注册表由 ready()/load() 消费方按需触发 */
export function initAiActions(){
  if(!interceptBound){
    interceptBound = true;
    document.addEventListener("click", interceptOff, true);
  }
}

/* 按上下文渲染菜单项。opts:
 *   acts      能力 id → 页面动作值，如 { "reqdoc.testcases": "cases" }
 *   actAttr   动作属性名，默认 data-ai-act；阅读页传 data-rrd-ai-act 保持既有委托
 *   canWrite  当前目标是否可写；false 时过滤掉写类能力
 *   hasProject 目标是否归属项目；false 时过滤掉 requireProject 的能力
 *   titles    覆盖 title 文案，可选
 *   fallback  注册表未到时使用的静态项 [{id, act, label, title, when}] */
export function menuHtml(context, opts){
  opts = opts || {};
  var actAttr = opts.actAttr || "data-ai-act";
  var acts = opts.acts || {};
  var rows = null;

  if(cache && cache.capabilities){
    rows = capsFor(context, opts).map(function(c){
      var act = acts[c.id];
      if(act == null) return null;
      return {
        id: c.id, act: act, label: c.name,
        off: c.available === false, reason: c.unavailableReason || "",
        title: (opts.titles && opts.titles[c.id]) || c.summary || c.name,
        quota: quotaHint(c)
      };
    }).filter(Boolean);
    /* 注册表存在但没有命中上下文时，宁可退回静态入口也不让菜单变空 */
    if(!rows.length && opts.fallback) rows = fallbackRows(opts.fallback);
  }else{
    rows = fallbackRows(opts.fallback || []);
  }
  return rows.map(function(r){ return itemHtml(r, actAttr); }).join("");
}

/* 让已有静态按钮跟随能力状态：隐藏越权项、置灰不可用项、补额度提示 */
export function apply(root, opts){
  if(!root) return;
  opts = opts || {};
  ready(function(){
    decorate(root, opts);
    if(opts.onDone) opts.onDone();
  });
}

function decorate(root, opts){
  var nodes = root.querySelectorAll("[data-ai-cap]");
  Array.prototype.forEach.call(nodes, function(el){
    var c = get(el.getAttribute("data-ai-cap"));
    if(!c) return;
    el.hidden = !!((c.requiresProject && opts.hasProject === false)
      || (c.requiresWrite && opts.canWrite === false));
    var off = c.available === false;
    el.classList.toggle("is-off", off);
    if(off){
      el.setAttribute("data-ai-off", c.unavailableReason || "当前不可用");
      el.setAttribute("aria-disabled", "true");
    }else{
      el.removeAttribute("data-ai-off");
      el.removeAttribute("aria-disabled");
    }
    if(!el.hidden){
      var title = (opts.titles && opts.titles[c.id]) || c.summary || c.name;
      el.title = off ? (c.unavailableReason || "当前不可用") : title + quotaHint(c);
    }
  });
}

function capsFor(context, opts){  return (cache.capabilities || []).filter(function(c){
    if(!c.contexts || c.contexts.indexOf(context) < 0) return false;
    if(c.requiresWrite && opts.canWrite === false) return false;
    if(c.requiresProject && opts.hasProject === false) return false;
    return true;
  });
}

function fallbackRows(list){
  return list.filter(function(r){ return r.when !== false; }).map(function(r){
    return { id: r.id, act: r.act, label: r.label, off: false, reason: "",
      title: r.title || r.label, quota: "" };
  });
}

function itemHtml(r, actAttr){
  var title = r.off ? (r.reason || "当前不可用") : (r.title + r.quota);
  return '<button class="menu-item' + (r.off ? " is-off" : "") + '" type="button" '
    + actAttr + '="' + esc(r.act) + '" data-ai-cap="' + esc(r.id) + '"'
    + (r.off ? ' data-ai-off="' + esc(r.reason || "当前不可用") + '" aria-disabled="true"' : "")
    + ' title="' + esc(title) + '">' + icon("ai", 14) + esc(r.label) + '</button>';
}

function quotaHint(c){
  if(c.dailyLimit == null || c.remainingToday == null) return "";
  return "（今日剩余 " + c.remainingToday + " 次）";
}

function interceptOff(e){
  var el = e.target && e.target.closest && e.target.closest("[data-ai-cap][data-ai-off]");
  if(!el) return;
  e.preventDefault();
  e.stopPropagation();
  toast(el.getAttribute("data-ai-off") || "这个 AI 能力当前不可用", "warn");
}
