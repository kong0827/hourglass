/* core/ai-stage2.js · Stage 2 洞察收件箱前端
 * 我的工作：主动发现（版本就绪 / 重复缺陷 / 风险登记建议 / 评审停留催办）
 * 忽略、稍后、转任务、恢复与防打扰偏好；由我的工作视图按需动态加载。
 */

import { API } from "./api.js";
import { icon } from "./icons.js";
import { esc, toast, toastAction } from "./ui.js";

var PAGE_SIZE = 10;
var INBOX_STORE_KEY = "hg.aiInboxCollapsed.v1";
var KIND_ORDER = ["version_readiness", "duplicate_defects", "risk_suggestion", "review_stale"];
var KIND_LABEL = {
  version_readiness: "版本就绪",
  duplicate_defects: "重复缺陷",
  risk_suggestion: "风险建议",
  review_stale: "评审停留"
};

var inp = {
  active: false,
  data: null,
  items: [],
  total: 0,
  hasMore: false,
  counts: {},
  hidden: {},
  prefs: {},
  kind: "",
  fetchedKind: "",
  fetchedAt: 0,
  loading: false,
  loadingMore: false,
  error: "",
  seq: 0,
  promise: null,
  busyKey: "",
  prefsOpen: false,
  prefsDraft: null,
  convertKey: "",
  convertDraft: null,
  receipts: {},
  lastAction: null,
  lastConverted: null,
  collapsed: safeGet(INBOX_STORE_KEY) !== "0",
  expanded: {}
};

function str(v){ return v == null ? "" : String(v); }
function num(v){ var n = Number(v); return isFinite(n) ? n : 0; }
function clamp(n, lo, hi){ return Math.max(lo, Math.min(hi, n)); }
function safeGet(key){
  try{ return localStorage.getItem(key); }catch(e){ return null; }
}
function safeSet(key, val){
  try{ localStorage.setItem(key, val); }catch(e){ /* 受限环境忽略 */ }
}

function setHash(h){
  try{ history.replaceState(null, "", window.location.pathname + window.location.search + h); }
  catch(e){ try{ window.location.hash = String(h).replace(/^#/, ""); }catch(err){ /* noop */ } }
}

/* 版本 / 文档只有整页形态，跳转前记下来源，详情页的「返回」胶囊可一键回到原页（如我的工作） */
function markLeavingOrigin(r, targetView){
  var from = r.activeView;
  if(!from || from === targetView) return;
  r.setReturnOrigin({
    view: from,
    label: (r.VIEWS[from] && r.VIEWS[from].title) || "上一页"
  });
}

function navHref(href){
  if(!href) return;
  var raw = String(href).replace(/^#\//, "");
  var qi = raw.indexOf("?");
  var view = qi >= 0 ? raw.slice(0, qi) : raw;
  var query = qi >= 0 ? raw.slice(qi + 1) : "";
  var params = {};
  query.split("&").forEach(function(p){
    if(!p) return;
    var kv = p.split("=");
    params[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || "");
  });
  import("./router.js").then(function(r){
    if(view === "board" && params.task){
      /* 任务抽屉是全局浮层：就地打开，不切走「我的工作」 */
      import("./task-actions.js").then(function(a){
        if(a && a.openTaskById) a.openTaskById(params.task);
        else r.showView("board");
      }).catch(function(){ r.showView("board"); });
      return;
    }
    if(view === "demands" && params.demand){
      /* 洞察卡片在「我的工作」里：就地打开需求详情抽屉，不切走视图，处理完还能继续看其他条目；
         走 loadView 而非直接 import，确保首次就地打开时需求模块样式也一并加载 */
      import("./view-loader.js").then(function(v){
        return v.loadView("demands");
      }).then(function(m){
        if(m.openDemandDetailById) m.openDemandDetailById(params.demand);
      }).catch(function(){ /* 抽屉打开失败时保持当前页 */ });
      return;
    }
    if(view === "version" && params.id){
      markLeavingOrigin(r, "version");
      setHash("#/" + raw);
      r.showView("version");
      return;
    }
    if(view === "requirements" && params.doc){
      markLeavingOrigin(r, "requirements");
      setHash("#/" + raw);
      r.showView("requirements");
      return;
    }
    r.showView(view);
  }).catch(function(){ /* 路由不可用时保持当前页 */ });
}

function openTaskDetail(taskId, href){
  var fallback = function(){ navHref(href || (taskId ? "#/board?task=" + encodeURIComponent(taskId) : "")); };
  if(!taskId){ fallback(); return; }
  import("./task-actions.js").then(function(a){
    if(a && a.openTaskById) a.openTaskById(taskId);
    else fallback();
  }).catch(fallback);
}

/* ==================== 宿主挂载 ==================== */

function inboxHost(){
  var host = document.getElementById("mineInsightInbox");
  if(host) return host;
  var brief = document.getElementById("mineBrief");
  if(!brief || !brief.parentNode) return null;
  host = document.createElement("div");
  host.id = "mineInsightInbox";
  brief.parentNode.insertBefore(host, brief.nextSibling);
  return host;
}

/* ==================== 渲染 ==================== */

function prefsToDraft(prefs){
  var p = prefs || {};
  return {
    enabled: p.enabled !== false,
    minConfidence: p.minConfidence == null ? "0.55" : String(p.minConfidence),
    dailyLimit: p.dailyLimit == null ? "5" : String(p.dailyLimit),
    snoozeDays: p.snoozeDays == null ? "3" : String(p.snoozeDays),
    quietStart: p.quietStart == null ? "" : str(p.quietStart),
    quietEnd: p.quietEnd == null ? "" : str(p.quietEnd)
  };
}

function prefsBlock(){
  var draft = inp.prefsDraft || prefsToDraft(inp.prefs);
  inp.prefsDraft = draft;
  return '<div class="ai-inbox-prefs">'
    + '<div class="ai-inbox-prefs-head"><h4>收件箱与防打扰设置</h4>'
      + '<span class="muted">只影响主动发现与简报推送的打扰方式，不改业务数据</span></div>'
    + '<label class="ai-inbox-check"><input type="checkbox" data-inbox-pref="enabled"' + (draft.enabled ? " checked" : "") + ' /> 启用洞察收件箱（默认只进本页，不直接推送通知）</label>'
    + '<div class="ai-inbox-pref-grid">'
      + '<label class="ai-inbox-field"><span>最低置信度</span><input type="number" min="0.30" max="0.95" step="0.05" data-inbox-pref="minConfidence" value="' + esc(draft.minConfidence) + '" /></label>'
      + '<label class="ai-inbox-field"><span>每日提醒上限</span><input type="number" min="1" max="20" step="1" data-inbox-pref="dailyLimit" value="' + esc(draft.dailyLimit) + '" /></label>'
      + '<label class="ai-inbox-field"><span>稍后天数</span><input type="number" min="1" max="30" step="1" data-inbox-pref="snoozeDays" value="' + esc(draft.snoozeDays) + '" /></label>'
      + '<label class="ai-inbox-field"><span>静默开始</span><input type="time" data-inbox-pref="quietStart" value="' + esc(draft.quietStart) + '" /></label>'
      + '<label class="ai-inbox-field"><span>静默结束</span><input type="time" data-inbox-pref="quietEnd" value="' + esc(draft.quietEnd) + '" /></label>'
    + '</div>'
    + '<div class="ai-inbox-foot-row">'
      + '<span class="muted">静默时段留空表示不启用；低置信度、重复与已忽略的条目不会重复提醒</span>'
      + '<span class="sp"></span>'
      + '<button class="ai-mini-btn" type="button" data-inbox-prefs-cancel>取消</button>'
      + '<button class="ai-mini-btn primary" type="button" data-inbox-prefs-save>保存设置</button>'
    + '</div>'
    + '</div>';
}

function convertPanelHTML(it){
  var d = inp.convertDraft || {};
  var sug = it.suggestion || {};
  var pri = d.priority || sug.priority || "P2";
  var busy = inp.busyKey === it.key;
  return '<div class="ai-inbox-cv">'
    + '<div class="ai-inbox-cv-head">转为工作项 · 将创建到「' + esc(it.projectName || "当前项目") + '」的待办列</div>'
    + '<label class="ai-inbox-field"><span>标题</span>'
      + '<input type="text" maxlength="60" data-inbox-cv="title" value="' + esc(d.title || sug.title || it.title || "") + '" /></label>'
    + '<div class="ai-inbox-cv-row">'
      + '<label class="ai-inbox-field"><span>优先级</span><select data-inbox-cv="priority">'
        + ["P0","P1","P2","P3"].map(function(p){
          return '<option value="' + p + '"' + (p === pri ? " selected" : "") + '>' + p + '</option>';
        }).join("")
      + '</select></label>'
      + '<label class="ai-inbox-field"><span>截止日期</span>'
        + '<input type="date" data-inbox-cv="dueDate" value="' + esc(d.dueDate || sug.dueDate || "") + '" /></label>'
    + '</div>'
    + '<div class="ai-inbox-foot-row">'
      + '<span class="muted">创建前不会写入；创建后会记入 AI 台账，并在本页直接查看任务详情</span>'
      + '<span class="sp"></span>'
      + '<button class="ai-mini-btn" type="button" data-inbox-cv-cancel>取消</button>'
      + '<button class="ai-mini-btn primary" type="button" data-inbox-cv-confirm' + (busy ? " disabled" : "") + '>'
        + (busy ? "正在创建…" : "创建任务") + '</button>'
    + '</div>'
    + '</div>';
}

function receiptHTML(it, rc){
  var key = str(it.key);
  var kAttr = esc(key);
  var meta = [];
  if(rc.projectName) meta.push("创建到「" + rc.projectName + "」待办列");
  if(rc.priority) meta.push("优先级 " + rc.priority);
  if(rc.dueDate) meta.push("截止 " + rc.dueDate);
  return '<article class="ai-inbox-item is-done" data-inbox-item="' + kAttr + '" data-inbox-receipt="' + kAttr + '">'
    + '<div class="ai-inbox-top">'
      + '<span class="ai-pill">' + esc(it.kindName || KIND_LABEL[it.kind] || "主动发现") + '</span>'
      + '<span class="ai-pill good">' + icon("checkCircle", 12) + ' 已转为任务</span>'
      + (it.projectName ? '<span class="ai-inbox-proj">' + esc(it.projectName) + '</span>' : '')
    + '</div>'
    + '<div class="ai-inbox-receipt">'
      + '<div class="ai-inbox-receipt-title">已创建任务：<b>' + esc(rc.taskTitle || "未命名任务") + '</b></div>'
      + (meta.length ? '<div class="ai-inbox-receipt-meta">' + esc(meta.join(" · ")) + '</div>' : '')
      + '<div class="ai-inbox-receipt-actions">'
        + '<button class="ai-mini-btn primary" type="button" data-inbox-open-task="' + esc(rc.taskId || "") + '" data-inbox-open-href="' + esc(rc.href || "") + '">查看任务详情</button>'
        + '<button class="ai-mini-btn" type="button" data-inbox-receipt-close="' + kAttr + '">关闭回执</button>'
      + '</div>'
    + '</div>'
    + '<div class="ai-inbox-receipt-src">来源洞察：' + esc(it.title || "洞察")
      + (it.summary ? ' · ' + esc(it.summary) : '') + '</div>'
    + '</article>';
}

function itemHTML(it){
  var key = str(it.key);
  if(inp.receipts[key]) return receiptHTML(it, inp.receipts[key]);
  var kAttr = esc(key);
  var impactCls = it.impact === "high" ? "warn" : (it.impact === "medium" ? "info" : "");
  var confPct = clamp(Math.round(num(it.confidence) * 100), 0, 100);
  var ev = Array.isArray(it.evidence) ? it.evidence : [];
  var busy = inp.busyKey === key;
  var expanded = !!inp.expanded[key];
  var html = '<article class="ai-inbox-item' + (expanded ? '' : ' is-collapsed') + '" data-inbox-item="' + kAttr + '">'
    + '<div class="ai-inbox-top">'
      + '<span class="ai-pill">' + esc(it.kindName || KIND_LABEL[it.kind] || "主动发现") + '</span>'
      + '<span class="ai-pill ' + impactCls + '">' + esc(it.impactLabel || "影响待评估") + '</span>'
      + '<span class="ai-inbox-conf" title="基于数据完整度与匹配强度计算的规则置信度">'
        + '<span class="ai-inbox-track"><span class="ai-inbox-fill" style="width:' + confPct + '%"></span></span>'
        + '置信度 ' + confPct + '%</span>'
      + (it.projectName ? '<span class="ai-inbox-proj">' + esc(it.projectName) + '</span>' : '')
      + '<button class="ai-inbox-fold" type="button" data-inbox-fold="' + kAttr + '"'
        + ' aria-expanded="' + (expanded ? "true" : "false") + '"'
        + ' aria-label="' + (expanded ? "收起详情" : "展开详情") + '"'
        + ' title="' + (expanded ? "收起" : "展开") + '">'
        + icon(expanded ? "chevronDown" : "chevronRight", 14) + '</button>'
    + '</div>'
    + '<button class="ai-inbox-title" type="button" data-inbox-href="' + esc(it.href || "") + '">' + esc(it.title || "洞察") + '</button>'
    + (it.summary ? '<p class="ai-inbox-summary">' + esc(it.summary) + '</p>' : '')
    + '<div class="ai-inbox-detail"' + (expanded ? '' : ' hidden') + '>'
      + (ev.length ? '<div class="ai-inbox-ev"><span class="ai-inbox-ev-label">依据</span><ul>'
          + ev.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join("")
          + '</ul></div>' : '')
      + (it.nudgeScript ? '<div class="ai-inbox-script">'
          + '<div class="ai-inbox-script-head"><span>催办话术</span>'
            + '<button class="ai-link-btn" type="button" data-inbox-copy="' + kAttr + '">复制话术</button></div>'
          + '<p>' + esc(it.nudgeScript) + '</p></div>' : '')
      + '<div class="ai-inbox-actions">'
        + '<button class="ai-mini-btn primary" type="button" data-inbox-convert="' + kAttr + '"' + (busy ? " disabled" : "") + '>转为任务</button>'
        + '<button class="ai-mini-btn" type="button" data-inbox-snooze="' + kAttr + '"' + (busy ? " disabled" : "") + '>稍后 ' + num(inp.prefs.snoozeDays || 3) + ' 天</button>'
        + '<button class="ai-mini-btn" type="button" data-inbox-ignore="' + kAttr + '"' + (busy ? " disabled" : "") + '>忽略</button>'
      + '</div>'
      + (inp.convertKey === key ? convertPanelHTML(it) : '')
    + '</div>'
    + '</article>';
  return html;
}

function chipsHTML(){
  var counts = inp.counts || {};
  var all = 0;
  KIND_ORDER.forEach(function(k){ all += num(counts[k]); });
  var list = [{ k: "", label: "全部", n: all }].concat(KIND_ORDER.map(function(k){
    return { k: k, label: KIND_LABEL[k], n: num(counts[k]) };
  }));
  var cur = inp.kind || "";
  return '<div class="ai-inbox-chips" role="group" aria-label="洞察类型">'
    + list.map(function(c){
      var on = cur === c.k;
      return '<button type="button" class="ai-inbox-chip' + (on ? " on" : "") + '" data-inbox-kind="' + c.k + '" aria-pressed="' + (on ? "true" : "false") + '">'
        + esc(c.label) + ' <b>' + c.n + '</b></button>';
    }).join("")
    + '</div>';
}

function hiddenLineHTML(){
  var h = inp.hidden || {};
  var bits = [];
  if(num(h.lowConfidence)) bits.push("低置信度 " + num(h.lowConfidence));
  if(num(h.ignored)) bits.push("已忽略 " + num(h.ignored));
  if(num(h.snoozed)) bits.push("稍后提醒 " + num(h.snoozed));
  var shownReceipts = 0;
  for(var rk in inp.receipts){
    if(Object.prototype.hasOwnProperty.call(inp.receipts, rk)) shownReceipts++;
  }
  var hiddenConverted = Math.max(0, num(h.converted) - shownReceipts);
  if(hiddenConverted) bits.push("已转任务 " + hiddenConverted);
  if(!bits.length) return "";
  return '<div class="ai-inbox-hidden">已隐藏：' + esc(bits.join(" · ")) + '</div>';
}

function bodyHTML(d){
  var paused = d.paused || inp.prefs.enabled === false;
  var items = inp.items || [];
  var out = "";
  if(inp.prefsOpen) out += prefsBlock();
  if(inp.lastConverted && !inp.receipts[str(inp.lastConverted.key)]){
    var lc = inp.lastConverted;
    out += '<div class="ai-inbox-banner good"><span>' + icon("checkCircle", 13) + ' 已创建任务：<b>'
      + esc(lc.taskTitle || "未命名任务") + '</b>'
      + (lc.projectName ? ' · 已放入「' + esc(lc.projectName) + '」待办列' : '') + '</span><span class="sp"></span>'
      + '<button class="ai-link-btn" type="button" data-inbox-open-task="' + esc(lc.taskId || "") + '" data-inbox-open-href="' + esc(lc.href || "") + '">查看任务</button>'
      + '<button class="ai-link-btn" type="button" data-inbox-dismiss-done>关闭</button></div>';
  }
  if(inp.lastAction){
    out += '<div class="ai-inbox-banner"><span>' + esc(inp.lastAction.label || "已处理") + '</span>'
      + '<span class="sp"></span>'
      + '<button class="ai-link-btn" type="button" data-inbox-undo>撤销</button>'
      + '<button class="ai-link-btn" type="button" data-inbox-dismiss-action>关闭</button></div>';
  }
  if(paused){
    out += '<div class="ai-inbox-body"><div class="ai-inbox-empty">'
      + '<b>洞察收件箱已暂停</b><span>' + esc(d.summaryText || "可在设置中重新开启。") + '</span>'
      + '<button class="ai-mini-btn primary" type="button" data-inbox-enable>开启收件箱</button>'
      + '</div></div>';
    return out;
  }
  out += '<div class="ai-inbox-body">'
    + chipsHTML()
    + hiddenLineHTML();
  if(!items.length){
    out += '<div class="ai-inbox-empty">'
      + (inp.kind ? '<span>这个分类下暂时没有需要处理的主动发现。</span>'
        : '<b>暂时没有需要你处理的主动发现</b><span>系统会继续按可见项目扫描版本就绪、重复缺陷、风险登记与评审停留；默认只进收件箱，不直接推通知。</span>')
      + '</div>';
  } else {
    out += '<div class="ai-inbox-list">' + items.map(itemHTML).join("") + '</div>';
    if(inp.hasMore){
      out += '<div class="ai-inbox-more"><span class="muted">已显示 ' + activeLoadedCount() + ' / 共 ' + num(inp.total) + ' 条</span>'
        + '<button class="ai-mini-btn" type="button" data-inbox-more' + (inp.loadingMore ? " disabled" : "") + '>'
        + (inp.loadingMore ? "加载中…" : "加载更多") + '</button></div>';
    } else if(items.length > PAGE_SIZE){
      out += '<div class="ai-inbox-more"><span class="muted">共 ' + num(inp.total) + ' 条，已全部显示</span></div>';
    }
  }
  out += '</div>';
  out += '<div class="ai-inbox-foot-row ai-inbox-foot">'
    + '<span>' + esc(d.basis || "本地规则扫描你可见的项目，不调用外部模型；默认只进收件箱") + '</span>'
    + '</div>';
  return out;
}

function renderInbox(){
  var host = inboxHost();
  if(!host) return;
  if(!inp.active){ host.innerHTML = ""; return; }
  var head = '<span class="ai-brief-ic" aria-hidden="true">' + icon("ai", 15) + '</span>';
  if(!inp.data){
    if(inp.loading){
      host.innerHTML = '<div class="ai-brief-card ai-inbox-card"><div class="ai-brief-head">' + head
        + '<div class="ai-brief-tx"><div class="ai-brief-title">洞察收件箱</div>'
        + '<div class="ai-brief-sub">正在扫描可关联的版本、缺陷、风险与评审…</div></div></div></div>';
      return;
    }
    host.innerHTML = '<div class="ai-brief-card ai-inbox-card"><div class="ai-brief-head">' + head
      + '<div class="ai-brief-tx"><div class="ai-brief-title">洞察收件箱</div>'
      + '<div class="ai-brief-sub">' + esc(inp.error || "洞察暂时没有加载出来") + '</div></div>'
      + '<div class="ai-brief-actions"><button class="ai-mini-btn primary" type="button" data-inbox-refresh>重试</button></div>'
      + '</div></div>';
    return;
  }
  var d = inp.data;
  var paused = d.paused || inp.prefs.enabled === false;
  var collapsed = !!inp.collapsed;
  var title = '洞察收件箱 <span class="ai-pill">规则发现</span>'
    + (paused ? ' <span class="ai-pill warn">已暂停</span>' : '');
  if(!paused && num(inp.total) > 0) title += ' <span class="ai-pill info">共 ' + num(inp.total) + ' 条</span>';
  var subBits = [];
  if(d.date) subBits.push(d.date);
  if(d.generatedAt) subBits.push("生成于 " + d.generatedAt);
  if(paused && d.summaryText) subBits.push(d.summaryText);
  else if(!paused) subBits.push("按影响与置信度排序，只进收件箱不直接推通知");
  host.innerHTML = '<div class="ai-brief-card ai-inbox-card">'
    + '<div class="ai-brief-head' + (paused ? ' is-plain' : '') + '">' + head
      + '<div class="ai-brief-tx">'
        + '<div class="ai-brief-title">' + title + '</div>'
        + '<div class="ai-brief-sub">' + esc(subBits.join(" · ")) + '</div>'
      + '</div>'
      + '<div class="ai-brief-actions">'
        + '<button class="ai-mini-btn" type="button" data-inbox-toggle>' + (collapsed ? "展开" : "收起") + '</button>'
        + (paused ? '<button class="ai-mini-btn primary" type="button" data-inbox-enable>开启收件箱</button>' : '')
        + '<button class="ai-mini-btn" type="button" data-inbox-refresh>刷新</button>'
        + '<button class="ai-mini-btn" type="button" data-inbox-prefs-toggle>设置</button>'
      + '</div>'
    + '</div>'
    + '<div class="ai-inbox-collapsible"' + (collapsed ? ' hidden' : '') + '>'
      + bodyHTML(d)
    + '</div>'
    + '</div>';
}

/* ==================== 数据 ==================== */

function fetchInsights(reset, more){
  if(!inp.active) return Promise.resolve(null);
  if(inp.loading || inp.loadingMore) return inp.promise || Promise.resolve(null);
  var kind = inp.kind || "";
  if(!more && !reset && inp.data && inp.fetchedKind === kind && Date.now() - inp.fetchedAt < 60000){
    renderInbox();
    return Promise.resolve(inp.data);
  }
  var offset = more ? activeLoadedCount() : 0;
  inp.loading = !more;
  inp.loadingMore = !!more;
  inp.error = "";
  if(!inp.data || more) renderInbox();
  var seq = ++inp.seq;
  var query = { offset: offset, limit: PAGE_SIZE };
  if(kind) query.kind = kind;
  inp.promise = API.get("/api/ai/insights", query).then(function(d){
    if(seq !== inp.seq) return d;
    inp.loading = false;
    inp.loadingMore = false;
    var page = d && Array.isArray(d.items) ? d.items : [];
    if(more){
      var seen = {};
      inp.items.forEach(function(x){ seen[str(x.key)] = 1; });
      page.forEach(function(x){ if(!seen[str(x.key)]) inp.items.push(x); });
    } else {
      inp.items = page.slice();
      /* 已转任务的服务端不再返回，清掉对应原地回执，由上方的回执横幅继续提供入口 */
      var present = {};
      page.forEach(function(x){ present[str(x.key)] = 1; });
      Object.keys(inp.receipts).forEach(function(rk){ if(!present[rk]) delete inp.receipts[rk]; });
    }
    if(d){
      inp.data = d;
      inp.total = num(d.total);
      inp.hasMore = !!d.hasMore;
      inp.counts = d.counts || {};
      inp.hidden = d.hidden || {};
      inp.prefs = d.prefs || {};
    }
    inp.fetchedAt = Date.now();
    inp.fetchedKind = kind;
    renderInbox();
    return d;
  }).catch(function(err){
    if(seq !== inp.seq) return null;
    inp.loading = false;
    inp.loadingMore = false;
    inp.error = (err && err.message) || "网络异常，请稍后重试";
    renderInbox();
    return null;
  });
  return inp.promise;
}

function findItem(key){
  for(var i = 0; i < inp.items.length; i++){
    if(str(inp.items[i].key) === key) return inp.items[i];
  }
  return null;
}

function activeLoadedCount(){
  var n = 0;
  for(var i = 0; i < inp.items.length; i++){
    if(!inp.receipts[str(inp.items[i].key)]) n++;
  }
  return n;
}

function syncItemRemoved(it){
  var key = str(it.key);
  inp.items = inp.items.filter(function(x){ return str(x.key) !== key; });
  inp.total = Math.max(0, num(inp.total) - 1);
  inp.counts = inp.counts || {};
  var kind = str(it.kind);
  if(inp.counts[kind] != null) inp.counts[kind] = Math.max(0, num(inp.counts[kind]) - 1);
}

function postAction(action, body, onOk){
  var key = str(body && body.insightKey);
  inp.busyKey = key;
  renderInbox();
  return API.post("/api/ai/insights/action/" + action, body).then(function(res){
    inp.busyKey = "";
    if(typeof onOk === "function") onOk(res || {});
  }).catch(function(err){
    inp.busyKey = "";
    toast((err && err.message) || "操作失败，请稍后重试", "warn");
    renderInbox();
  });
}

function handleIgnore(it){
  var label = "已忽略：" + (it.title || "这条洞察");
  postAction("ignore", { insightKey: it.key }, function(){
    syncItemRemoved(it);
    inp.hidden = inp.hidden || {};
    inp.hidden.ignored = num(inp.hidden.ignored) + 1;
    var act = { key: it.key, action: "ignore", label: label };
    inp.lastAction = act;
    if(inp.convertKey === it.key){ inp.convertKey = ""; inp.convertDraft = null; }
    renderInbox();
    toastAction("已忽略：" + (it.title || "这条洞察"), "撤销", function(){ handleUndo(act); }, "fs", 10000);
    fetchInsights(true);
  });
}

function handleSnooze(it){
  var days = clamp(parseInt(inp.prefs.snoozeDays, 10) || 3, 1, 30);
  var label = "已稍后 " + days + " 天：" + (it.title || "这条洞察");
  postAction("snooze", { insightKey: it.key, days: days }, function(res){
    syncItemRemoved(it);
    inp.hidden = inp.hidden || {};
    inp.hidden.snoozed = num(inp.hidden.snoozed) + 1;
    var act = { key: it.key, action: "snooze", label: label + (res.snoozeUntil ? "（" + res.snoozeUntil + " 后再提醒）" : "") };
    inp.lastAction = act;
    if(inp.convertKey === it.key){ inp.convertKey = ""; inp.convertDraft = null; }
    renderInbox();
    toastAction("已稍后 " + days + " 天" + (res.snoozeUntil ? "，" + res.snoozeUntil + " 后再提醒" : ""), "撤销", function(){ handleUndo(act); }, "fs", 10000);
    fetchInsights(true);
  });
}

function handleConvertConfirm(it){
  var d = inp.convertDraft || {};
  var body = {
    insightKey: it.key,
    task: {
      title: str(d.title).trim(),
      priority: d.priority || "P2"
    }
  };
  if(!body.task.title){
    toast("请填写任务标题", "warn");
    return;
  }
  if(d.dueDate) body.task.dueDate = d.dueDate;
  postAction("convert", body, function(res){
    var key = str(it.key);
    var rc = {
      key: key,
      taskId: res.taskId || "",
      taskTitle: res.taskTitle || body.task.title,
      href: res.href || "",
      projectName: it.projectName || "",
      priority: body.task.priority,
      dueDate: body.task.dueDate || ""
    };
    inp.receipts[key] = rc;
    inp.total = Math.max(0, num(inp.total) - 1);
    inp.counts = inp.counts || {};
    if(inp.counts[it.kind] != null) inp.counts[it.kind] = Math.max(0, num(inp.counts[it.kind]) - 1);
    inp.hidden = inp.hidden || {};
    inp.hidden.converted = num(inp.hidden.converted) + 1;
    inp.convertKey = "";
    inp.convertDraft = null;
    inp.lastConverted = rc;
    renderInbox();
    toastAction("已创建任务：" + (rc.taskTitle || "未命名任务"), "查看任务", function(){
      openTaskDetail(rc.taskId, rc.href);
    }, "fs", 12000);
  });
}

function restoreInsight(act){
  if(!act) return;
  postAction("restore", { insightKey: act.key }, function(){
    if(inp.lastAction && inp.lastAction.key === act.key) inp.lastAction = null;
    toast("已恢复这条洞察", "fs");
    fetchInsights(true);
  });
}

function handleUndo(act){
  restoreInsight(act || inp.lastAction);
}

function savePrefs(){
  var d = inp.prefsDraft || prefsToDraft(inp.prefs);
  var body = {
    enabled: !!d.enabled,
    minConfidence: Number(d.minConfidence),
    dailyLimit: parseInt(d.dailyLimit, 10),
    snoozeDays: parseInt(d.snoozeDays, 10),
    quietStart: str(d.quietStart).trim(),
    quietEnd: str(d.quietEnd).trim()
  };
  if(!(body.minConfidence >= 0.3 && body.minConfidence <= 0.95)){
    toast("最低置信度需在 0.30–0.95 之间", "warn");
    return;
  }
  if(!(body.dailyLimit >= 1 && body.dailyLimit <= 20)){
    toast("每日提醒上限需在 1–20 之间", "warn");
    return;
  }
  if(!(body.snoozeDays >= 1 && body.snoozeDays <= 30)){
    toast("稍后天数需在 1–30 之间", "warn");
    return;
  }
  if((!!body.quietStart) !== (!!body.quietEnd)){
    toast("静默时段需同时填写开始与结束时间，或都留空关闭", "warn");
    return;
  }
  if(body.quietStart && body.quietStart === body.quietEnd){
    toast("静默时段的开始与结束时间不能相同", "warn");
    return;
  }
  API.post("/api/ai/insights/prefs", body).then(function(){
    toast("收件箱设置已保存", "fs");
    inp.prefsOpen = false;
    inp.prefsDraft = null;
    fetchInsights(true);
  }).catch(function(err){
    toast((err && err.message) || "保存失败，请稍后重试", "warn");
  });
}

function enableInbox(){
  API.post("/api/ai/insights/prefs", { enabled: true }).then(function(){
    toast("已开启洞察收件箱", "fs");
    inp.prefsOpen = false;
    inp.prefsDraft = null;
    fetchInsights(true);
  }).catch(function(err){
    toast((err && err.message) || "开启失败，请稍后重试", "warn");
  });
}

/* ==================== 事件 ==================== */

function copyText(text){
  function fallback(){
    try{
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      toast("已复制催办话术", "fs");
    }catch(e){
      toast("复制失败，请手动选择文字", "warn");
    }
  }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(function(){
      toast("已复制催办话术", "fs");
    }).catch(fallback);
  } else {
    fallback();
  }
}

function onClick(e){
  var btn;
  if((btn = e.target.closest("[data-inbox-kind]"))){
    var k = btn.getAttribute("data-inbox-kind") || "";
    if(k === (inp.kind || "")) return;
    inp.kind = k;
    inp.convertKey = "";
    inp.convertDraft = null;
    inp.lastAction = null;
    fetchInsights(true);
    return;
  }
  if(e.target.closest("[data-inbox-toggle]")){
    inp.collapsed = !inp.collapsed;
    safeSet(INBOX_STORE_KEY, inp.collapsed ? "1" : "0");
    renderInbox();
    return;
  }
  if((btn = e.target.closest("[data-inbox-fold]"))){
    var fk = btn.getAttribute("data-inbox-fold");
    inp.expanded[fk] = !inp.expanded[fk];
    renderInbox();
    return;
  }
  if(e.target.closest("[data-inbox-refresh]")){
    fetchInsights(true);
    return;
  }
  if(e.target.closest("[data-inbox-prefs-toggle]")){
    inp.prefsOpen = !inp.prefsOpen;
    if(inp.prefsOpen && inp.collapsed){
      inp.collapsed = false;
      safeSet(INBOX_STORE_KEY, "0");
    }
    inp.prefsDraft = inp.prefsOpen ? prefsToDraft(inp.prefs) : null;
    renderInbox();
    return;
  }
  if(e.target.closest("[data-inbox-prefs-cancel]")){
    inp.prefsOpen = false;
    inp.prefsDraft = null;
    renderInbox();
    return;
  }
  if(e.target.closest("[data-inbox-prefs-save]")){
    savePrefs();
    return;
  }
  if(e.target.closest("[data-inbox-enable]")){
    enableInbox();
    return;
  }
  if((btn = e.target.closest("[data-inbox-more]"))){
    fetchInsights(false, true);
    return;
  }
  if((btn = e.target.closest("[data-inbox-convert]"))){
    var ck = btn.getAttribute("data-inbox-convert");
    var cit = findItem(ck);
    if(!cit) return;
    if(inp.convertKey === ck){
      inp.convertKey = "";
      inp.convertDraft = null;
    } else {
      var sug = cit.suggestion || {};
      inp.convertKey = ck;
      inp.convertDraft = {
        title: sug.title || cit.title || "",
        priority: sug.priority || "P2",
        dueDate: sug.dueDate || ""
      };
    }
    renderInbox();
    return;
  }
  if(e.target.closest("[data-inbox-cv-cancel]")){
    inp.convertKey = "";
    inp.convertDraft = null;
    renderInbox();
    return;
  }
  if(e.target.closest("[data-inbox-cv-confirm]")){
    var cvIt = findItem(inp.convertKey);
    if(cvIt) handleConvertConfirm(cvIt);
    return;
  }
  if((btn = e.target.closest("[data-inbox-ignore]"))){
    var iit = findItem(btn.getAttribute("data-inbox-ignore"));
    if(iit) handleIgnore(iit);
    return;
  }
  if((btn = e.target.closest("[data-inbox-snooze]"))){
    var sit = findItem(btn.getAttribute("data-inbox-snooze"));
    if(sit) handleSnooze(sit);
    return;
  }
  if(e.target.closest("[data-inbox-undo]")){
    handleUndo();
    return;
  }
  if(e.target.closest("[data-inbox-dismiss-action]")){
    inp.lastAction = null;
    renderInbox();
    return;
  }
  if(e.target.closest("[data-inbox-dismiss-done]")){
    inp.lastConverted = null;
    renderInbox();
    return;
  }
  if((btn = e.target.closest("[data-inbox-open-task]"))){
    openTaskDetail(btn.getAttribute("data-inbox-open-task"), btn.getAttribute("data-inbox-open-href") || "");
    return;
  }
  if((btn = e.target.closest("[data-inbox-receipt-close]"))){
    var rk = btn.getAttribute("data-inbox-receipt-close");
    delete inp.receipts[rk];
    inp.items = inp.items.filter(function(x){ return str(x.key) !== rk; });
    if(inp.lastConverted && str(inp.lastConverted.key) === rk) inp.lastConverted = null;
    renderInbox();
    return;
  }
  if((btn = e.target.closest("[data-inbox-href]"))){
    navHref(btn.getAttribute("data-inbox-href"));
    return;
  }
  if((btn = e.target.closest("[data-inbox-copy]"))){
    var copyIt = findItem(btn.getAttribute("data-inbox-copy"));
    if(copyIt && copyIt.nudgeScript) copyText(str(copyIt.nudgeScript));
    return;
  }
}

function onFieldChange(e){
  var pref = e.target.closest("[data-inbox-pref]");
  if(pref){
    if(!inp.prefsDraft) inp.prefsDraft = prefsToDraft(inp.prefs);
    var pk = pref.getAttribute("data-inbox-pref");
    inp.prefsDraft[pk] = pref.type === "checkbox" ? !!pref.checked : pref.value;
    return;
  }
  var cv = e.target.closest("[data-inbox-cv]");
  if(cv){
    if(!inp.convertDraft) inp.convertDraft = {};
    inp.convertDraft[cv.getAttribute("data-inbox-cv")] = cv.value;
  }
}

/* ==================== 挂载 ==================== */

function mountMineInbox(opts){
  opts = opts || {};
  if(opts.team){
    inp.active = false;
    var oldHost = document.getElementById("mineInsightInbox");
    if(oldHost) oldHost.innerHTML = "";
    return;
  }
  var host = inboxHost();
  if(!host) return;
  inp.active = true;
  if(!host.__aiInboxBound){
    host.__aiInboxBound = true;
    host.addEventListener("click", onClick);
    host.addEventListener("input", onFieldChange);
    host.addEventListener("change", onFieldChange);
  }
  fetchInsights(!!opts.force);
}

export {
  mountMineInbox
};
