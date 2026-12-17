/* views/reminders · 定时提醒：我设置的 / 提醒我的 */

import { API } from "../core/api.js";
import { $ } from "../core/dom.js";
import { icon } from "../core/icons.js";
import { attachmentChipHTML, openAttachment, downloadUrl } from "../core/attach-kit.js";
import { emitChanged, fmtDateTime, objectHref, openReminderModal, typeName, PERSONAL } from "../core/reminders.js";
import { UI, esc, toast } from "../core/ui.js";

var STORE_SCOPE = "ds.reminderScope";
var STORE_STATUS = "ds.reminderStatus";
var STORE_TYPE = "ds.reminderType";
var STORE_RECENT = "ds.reminderRecent";
var RECENT_OPTIONS = [7, 14, 30, 60, 90];
var PAGE = 20;
var statusCache = "scheduled";
var scopeCache = "created";
var typeCache = "";
/* 已提醒默认只看近 30 天；all=全部历史，其他为预设天数 */
var recentCache = 30;
var rowsCache = [];
var totalCache = 0;
var loadingMore = false;
try {
  scopeCache = localStorage.getItem(STORE_SCOPE) === "received" ? "received" : "created";
  statusCache = localStorage.getItem(STORE_STATUS) || "scheduled";
  typeCache = localStorage.getItem(STORE_TYPE) || "";
  var savedRecent = localStorage.getItem(STORE_RECENT);
  recentCache = savedRecent === "all" ? "all"
    : (RECENT_OPTIONS.indexOf(Number(savedRecent)) >= 0 ? Number(savedRecent) : 30);
} catch (e) { /* 受限环境用默认 */ }

var STATUS_LABEL = { scheduled: "待提醒", sent: "已提醒", canceled: "已取消" };
var STATUS_TABS = [
  ["scheduled", "待提醒"],
  ["sent", "已提醒"],
  ["canceled", "已取消"],
  ["all", "全部"]
];
var TYPE_TABS = [
  ["", "全部"],
  ["personal", "个人"],
  ["demand", "需求"],
  ["task", "工作项"],
  ["doc", "文档"],
  ["version", "版本"],
  ["test_plan", "测试计划"]
];
var typesLoaded = false;

function renderTypeTabs(sec) {
  if (!sec) return;
  var box = sec.querySelector(".reminder-type");
  if (!box) return;
  box.innerHTML = TYPE_TABS.map(function (t) {
    return '<button type="button" class="rm-type" data-rm-type="' + t[0] + '">' + t[1] + '</button>';
  }).join("");
  box.querySelectorAll("[data-rm-type]").forEach(function (b) {
    b.addEventListener("click", function () {
      if ((typeCache || "") === (b.dataset.rmType || "")) return;
      typeCache = b.dataset.rmType || "";
      try { localStorage.setItem(STORE_TYPE, typeCache); } catch (e) { /* noop */ }
      loadReminders();
    });
  });
}

/* 类型页签由服务端注册的类型生成；拉取失败就沿用内置列表，不影响使用 */
function loadTypes() {
  if (typesLoaded) return Promise.resolve();
  return API.get("/api/reminders/types", { _: Date.now() }).then(function (list) {
    if (!list || !list.length) return;
    TYPE_TABS = [["", "全部"]].concat(list.map(function (t) { return [t.type, t.label]; }));
    typesLoaded = true;
    var known = TYPE_TABS.some(function (t) { return t[0] === (typeCache || ""); });
    if (!known) {
      typeCache = "";
      try { localStorage.setItem(STORE_TYPE, ""); } catch (e) { /* noop */ }
    }
    var sec = $("view-reminders");
    if (sec && sec.dataset.ready === "1") {
      renderTypeTabs(sec);
      syncTabs();
    }
  }).catch(function () { /* 服务端类型不可用时用内置页签 */ });
}

function ensureShell() {
  var sec = $("view-reminders");
  if (!sec || sec.dataset.ready === "1") return sec;
  sec.dataset.ready = "1";
  sec.innerHTML =
    '<div class="reminder-page">' +
      '<div class="reminder-toolbar">' +
        '<div class="reminder-scope" role="tablist" aria-label="提醒范围">' +
          '<button type="button" class="rm-scope" data-rm-scope="created">我设置的</button>' +
          '<button type="button" class="rm-scope" data-rm-scope="received">提醒我的</button>' +
        '</div>' +
        '<div class="reminder-status" role="tablist" aria-label="提醒状态">' +
          STATUS_TABS.map(function (s) {
            return '<button type="button" class="rm-status" data-rm-status="' + s[0] + '">' + s[1] + '</button>';
          }).join("") +
        '</div>' +
        '<span class="reminder-recent" hidden>' +
          '<select data-rm-recent aria-label="已提醒时间范围">' +
            '<option value="7">近 7 天</option>' +
            '<option value="14">近 14 天</option>' +
            '<option value="30">近 30 天</option>' +
            '<option value="60">近 60 天</option>' +
            '<option value="90">近 90 天</option>' +
            '<option value="all">全部</option>' +
          '</select>' +
        '</span>' +
        '<div class="reminder-type" role="tablist" aria-label="对象类型"></div>' +
        '<button type="button" class="btn ghost rm-refresh" title="刷新">' + icon("refresh", 14) + '<span>刷新</span></button>' +
        '<button type="button" class="btn sm primary rm-new">' + icon("plus", 13) + '<span>新建提醒</span></button>' +
      '</div>' +
      '<div class="reminder-body" data-rm-body><div class="foot-note">加载中…</div></div>' +
      '<div class="reminder-foot" data-rm-foot hidden>' +
        '<span class="rm-count" data-rm-count></span>' +
        '<button type="button" class="btn ghost sm" data-rm-more>加载更多</button>' +
      '</div>' +
    '</div>';
  renderTypeTabs(sec);
  sec.querySelectorAll(".reminder-scope [data-rm-scope]").forEach(function (b) {
    b.addEventListener("click", function () {
      if (scopeCache === b.dataset.rmScope) return;
      scopeCache = b.dataset.rmScope;
      try { localStorage.setItem(STORE_SCOPE, scopeCache); } catch (e) { /* noop */ }
      loadReminders();
    });
  });
  sec.querySelectorAll(".reminder-status [data-rm-status]").forEach(function (b) {
    b.addEventListener("click", function () {
      if (statusCache === b.dataset.rmStatus) return;
      statusCache = b.dataset.rmStatus;
      try { localStorage.setItem(STORE_STATUS, statusCache); } catch (e) { /* noop */ }
      loadReminders();
    });
  });
  var recentSel = sec.querySelector(".reminder-recent [data-rm-recent]");
  if (recentSel) recentSel.addEventListener("change", function () {
    var val = recentSel.value === "all" ? "all" : Number(recentSel.value);
    if (recentCache === val) return;
    recentCache = val;
    try { localStorage.setItem(STORE_RECENT, String(val)); } catch (e) { /* noop */ }
    loadReminders();
  });
  var add = sec.querySelector(".rm-new");
  if (add) add.addEventListener("click", function () {
    openReminderModal({ personal: true, onSaved: function () { loadReminders(); } });
  });
  var refresh = sec.querySelector(".rm-refresh");
  if (refresh) refresh.addEventListener("click", function () { loadReminders(); });
  var more = sec.querySelector("[data-rm-more]");
  if (more) more.addEventListener("click", loadMore);
  var bodyEl = sec.querySelector("[data-rm-body]");
  if (bodyEl) bodyEl.addEventListener("click", function (e) {
    var open = e.target.closest("[data-att-open]");
    if (open) {
      e.preventDefault();
      var att = findAttachment(open.dataset.attOpen);
      if (att) openAttachment(att);
      return;
    }
    var dl = e.target.closest("[data-att-download]");
    if (dl) {
      e.preventDefault();
      window.open(downloadUrl(dl.dataset.attDownload), "_blank", "noopener");
    }
  });
  return sec;
}

function findAttachment(id) {
  for (var i = 0; i < rowsCache.length; i++) {
    var list = rowsCache[i].attachments || [];
    for (var j = 0; j < list.length; j++) {
      if (list[j].id === id) return list[j];
    }
  }
  return null;
}

function syncTabs() {
  var sec = $("view-reminders");
  if (!sec) return;
  /* 只扫工具条里的页签：列表行也带 data-rm-status，通配会把行的状态串到页签上 */
  sec.querySelectorAll(".reminder-scope [data-rm-scope]").forEach(function (b) {
    b.classList.toggle("on", b.dataset.rmScope === scopeCache);
    b.setAttribute("aria-selected", b.dataset.rmScope === scopeCache ? "true" : "false");
  });
  sec.querySelectorAll(".reminder-status [data-rm-status]").forEach(function (b) {
    b.classList.toggle("on", b.dataset.rmStatus === statusCache);
    b.setAttribute("aria-selected", b.dataset.rmStatus === statusCache ? "true" : "false");
  });
  sec.querySelectorAll(".reminder-type [data-rm-type]").forEach(function (b) {
    var on = (b.dataset.rmType || "") === (typeCache || "");
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  /* 只有「已提醒」需要时间窗；待提醒是未来队列，已取消是终态 */
  var recentBox = sec.querySelector(".reminder-recent");
  if (recentBox) {
    recentBox.hidden = statusCache !== "sent";
    var recentSel = recentBox.querySelector("[data-rm-recent]");
    if (recentSel && recentSel.value !== String(recentCache)) recentSel.value = String(recentCache);
  }
}

function dayKey(value) {
  var d = new Date(String(value).replace(" ", "T"));
  if (isNaN(d.getTime())) return "";
  return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
}

function dayLabel(value) {
  var d = new Date(String(value).replace(" ", "T"));
  if (isNaN(d.getTime())) return "时间待定";
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  var diff = Math.round((target - today) / 86400000);
  if (diff === 0) return "今天";
  if (diff === 1) return "明天";
  if (diff === -1) return "昨天";
  return (d.getMonth() + 1) + " 月 " + d.getDate() + " 日";
}

function recipientText(r) {
  var names = (r.recipients || []).map(function (p) { return p.userName || p.userId; });
  return names.length ? names.join("、") : "仅提醒我";
}

function deliverNote(r) {
  var skipped = (r.recipients || []).filter(function (p) { return p.deliverStatus === "skipped"; });
  if (skipped.length) {
    return skipped.map(function (p) { return (p.userName || p.userId) + " 已失去查看权限，未送达"; }).join("；");
  }
  var failed = (r.recipients || []).filter(function (p) { return p.deliverStatus === "failed"; });
  if (failed.length) return failed.length + " 人投递失败，系统会继续重试";
  return "";
}

function anchorLineHTML(r) {
  var a = r.anchor;
  if (!a || !a.kind) return "";
  var kindIcon = a.kind === "comment" ? "comment" : a.kind === "cell" ? "table" : "note";
  var label = a.label || (a.kind === "comment" ? "评论" : a.kind === "cell" ? "表格单元格" : "文字选区");
  var quote = String(a.quote || "");
  return '<div class="rm-anchor' + (a.stale ? " is-stale" : "") + '">' +
      '<span class="pin" aria-hidden="true">' + icon(kindIcon, 12) + '</span>' +
      '<span class="lab">' + esc(label) + '</span>' +
      (a.stale ? '<span class="rm-anchor-stale">原评论已删除</span>' : "") +
      (quote ? '<span class="q" title="' + esc(quote) + '">“' + esc(quote) + '”</span>' : "") +
    '</div>';
}

function rowHTML(r) {
  var href = r.href || objectHref(r);
  var isCreator = !!r.creator;
  var anchored = !!(r.anchor && r.anchor.kind);
  var acts = "";
  if (r.status === "scheduled") {
    if (r.canEdit) acts += '<button type="button" class="btn ghost sm" data-rm-act="edit">编辑</button>';
    if (r.canCancel) acts += '<button type="button" class="btn ghost sm" data-rm-act="cancel">取消</button>';
    if (!isCreator && r.canRemoveSelf) acts += '<button type="button" class="btn ghost sm" data-rm-act="remove">不再提醒我</button>';
  } else if (r.status === "sent") {
    acts += '<button type="button" class="btn ghost sm" data-rm-act="again">再提醒</button>';
  }
  /* 锚定提醒的主操作：直接走服务端 href（已带 r=），打开后定位到原处 */
  if (anchored && href && r.objectType !== PERSONAL) {
    acts += '<a class="btn sm primary rm-open-locate" href="' + esc(href) + '" title="打开并定位到提醒的位置">打开定位</a>';
  }
  var sub = r.note ? '<div class="rm-note">' + esc(r.note) + '</div>' : "";
  var atts = r.attachments || [];
  if (atts.length) {
    sub += '<div class="rm-atts">' + atts.map(function (a) {
      return attachmentChipHTML(a, {});
    }).join("") + '</div>';
  }
  var people = isCreator
    ? "提醒：" + esc(recipientText(r))
    : "来自 " + esc(r.creatorName || r.creatorId || "同事");
  var when = r.status === "sent" && r.sentAt ? "已于 " + fmtDateTime(r.sentAt) + " 提醒"
    : (r.status === "canceled" ? "已取消" : fmtDateTime(r.fireAt));
  if (r.status === "scheduled" && r.repeatLabel) when = r.repeatLabel + " · 下次 " + fmtDateTime(r.fireAt);
  var label = typeName(r.objectType, r);
  var inner = '<span class="rm-kind">' + esc(label) + '</span>' + esc(r.objectTitle || r.objectId || "提醒");
  /* 个人提醒没有可跳转的对象，用普通文本，不做成点了没反应的链接 */
  var main = href
    ? '<a class="rm-title" href="' + esc(href) + '" title="打开' + esc(label) + '">' + inner + '</a>'
    : '<span class="rm-title is-plain">' + inner + '</span>';
  return '<article class="rm-row" data-rm-id="' + esc(r.id) + '" data-rm-status="' + esc(r.status) + '">' +
      '<div class="rm-when"><b>' + esc(when) + '</b><small>' + esc(people) + '</small></div>' +
      '<div class="rm-main">' + main + anchorLineHTML(r) + sub +
        (deliverNote(r) ? '<div class="rm-warn">' + esc(deliverNote(r)) + '</div>' : "") +
      '</div>' +
      '<div class="rm-acts">' + acts + '</div>' +
    '</article>';
}

function render(list) {
  var body = $("view-reminders") ? $("view-reminders").querySelector("[data-rm-body]") : null;
  if (!body) return;
  if (!list || !list.length) {
    body.innerHTML = '<div class="reminder-empty">' +
      '<div class="rm-empty-ic">' + icon("bell", 22) + '</div>' +
      '<h3>' + (statusCache === "scheduled" ? "没有待提醒" : "没有符合条件的提醒") + '</h3>' +
      '<p>在需求、工作项、文档、版本、测试计划或发布计划上点「提醒」，也可以点右上角「新建提醒」记一条个人提醒。</p>' +
      '</div>';
    return;
  }
  var groups = [];
  var byKey = {};
  list.forEach(function (r) {
    /* 已提醒按实际发出时间分组，标题也必须取同一个时间，否则跨天提醒会落在「昨天」组下 */
    var at = r.status === "sent" ? (r.sentAt || r.fireAt) : r.fireAt;
    var key = r.status === "sent" || r.status === "scheduled" ? dayKey(at) : "canceled";
    if (!byKey[key]) {
      byKey[key] = { label: key === "canceled" ? "已取消" : dayLabel(at), rows: [] };
      groups.push(byKey[key]);
    }
    byKey[key].rows.push(r);
  });
  body.innerHTML = groups.map(function (g) {
    return '<section class="rm-group"><div class="rm-group-head">' + esc(g.label)
      + '<span>' + g.rows.length + '</span></div>' + g.rows.map(rowHTML).join("") + '</section>';
  }).join("");
  body.querySelectorAll("[data-rm-act]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var row = btn.closest("[data-rm-id]");
      var item = rowsCache.filter(function (r) { return r.id === row.dataset.rmId; })[0];
      if (!item) return;
      var act = btn.dataset.rmAct;
      if (act === "edit") {
        openReminderModal({
          reminder: item,
          onSaved: function () { loadReminders(); }
        });
      } else if (act === "again") {
        if (item.objectType === PERSONAL) {
          openReminderModal({
            personal: true,
            title: item.objectTitle,
            note: item.note,
            onSaved: function () { loadReminders(); }
          });
        } else {
          openReminderModal({
            objectType: item.objectType,
            objectId: item.objectId,
            objectTitle: item.objectTitle,
            reqId: item.reqId,
            /* 原评论已删的锚点无法再次落库：退回对象级提醒，位置由用户重新选择 */
            anchor: item.anchor && item.anchor.kind && !item.anchor.stale ? item.anchor : null,
            onSaved: function () { loadReminders(); }
          });
        }
      } else if (act === "cancel") {
        UI.showConfirm({
          title: "取消这条提醒？",
          msg: "取消后到点不会再提醒" + (recipientText(item) === "仅提醒我" ? "你" : "任何人") + "。",
          okText: "取消提醒",
          cancelText: "保留",
          danger: true
        }).then(function (yes) {
          if (!yes) return;
          API.del("/api/reminders/" + encodeURIComponent(item.id)).then(function () {
            toast("提醒已取消", "fs");
            emitChanged({ id: item.id, canceled: true });
            loadReminders();
          }).catch(function (ex) { toast(ex.message || "取消失败", "warn"); });
        });
      } else if (act === "remove") {
        UI.showConfirm({
          title: "不再提醒你？",
          msg: "移除后这条提醒不会再提醒你，其他收件人不受影响；如需恢复，可由设置人重新添加你。",
          okText: "不再提醒我",
          cancelText: "继续提醒",
          danger: true
        }).then(function (yes) {
          if (!yes) return;
          API.del("/api/reminders/" + encodeURIComponent(item.id)).then(function () {
            toast("已不再提醒你", "fs");
            loadReminders();
          }).catch(function (ex) { toast(ex.message || "操作失败", "warn"); });
        });
      }
    });
  });
}

function syncFoot() {
  var sec = $("view-reminders");
  if (!sec) return;
  var foot = sec.querySelector("[data-rm-foot]");
  var count = sec.querySelector("[data-rm-count]");
  var more = sec.querySelector("[data-rm-more]");
  if (!foot) return;
  if (!rowsCache.length) { foot.hidden = true; return; }
  foot.hidden = false;
  if (count) {
    count.textContent = "共 " + totalCache + " 条" + (rowsCache.length < totalCache ? "，已显示 " + rowsCache.length : "");
  }
  if (more) {
    more.hidden = rowsCache.length >= totalCache;
    more.disabled = false;
    more.textContent = "加载更多";
  }
}

function fetchPage(offset, reset) {
  var sec = ensureShell();
  if (!sec) return;
  var body = sec.querySelector("[data-rm-body]");
  var moreBtn = sec.querySelector("[data-rm-more]");
  if (reset) {
    if (!rowsCache.length && body) body.innerHTML = '<div class="foot-note">加载中…</div>';
  } else {
    loadingMore = true;
    if (moreBtn) { moreBtn.disabled = true; moreBtn.textContent = "加载中…"; }
  }
  return API.get("/api/reminders", {
    scope: scopeCache,
    status: statusCache,
    objectType: typeCache,
    recent: statusCache === "sent" && recentCache !== "all" ? recentCache : undefined,
    offset: offset,
    limit: PAGE,
    _: Date.now()
  }).then(function (page) {
    var items = (page && page.items) || [];
    totalCache = page && typeof page.total === "number" ? page.total : items.length;
    rowsCache = reset ? items : rowsCache.concat(items);
    loadingMore = false;
    render(rowsCache);
    syncFoot();
  }).catch(function (ex) {
    loadingMore = false;
    if (reset || !rowsCache.length) {
      rowsCache = [];
      totalCache = 0;
      if (body) {
        body.innerHTML = '<div class="reminder-empty"><h3>提醒加载失败</h3><p>'
          + esc(ex.message || "未知错误") + '</p></div>';
      }
      syncFoot();
      return;
    }
    /* 加载更多失败：保留已渲染列表，只在页脚提示重试 */
    toast("加载更多失败：" + (ex.message || "未知错误"), "warn");
    syncFoot();
    if (moreBtn) moreBtn.textContent = "加载失败，点击重试";
  });
}

function loadMore() {
  if (loadingMore || rowsCache.length >= totalCache) return;
  fetchPage(rowsCache.length, false);
}

function loadReminders() {
  var sec = ensureShell();
  if (!sec) return;
  syncTabs();
  return fetchPage(0, true);
}

function enterRemindersView() {
  ensureShell();
  syncTabs();
  /* 提醒页只保留工具条里一个主操作「新建提醒」；页头通用「新建」会把两个 primary 并排 */
  var nw = document.getElementById("newWrap");
  if (nw) nw.hidden = true;
  return loadTypes().then(function () { return loadReminders(); });
}

/* 其他页面取消/新增提醒后，若「定时提醒」正开着就自助刷新 */
window.addEventListener("ds:reminder-changed", function () {
  if (document.body.dataset.view === "reminders") loadReminders();
});

export { enterRemindersView };
