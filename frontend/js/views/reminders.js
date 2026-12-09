/* views/reminders · 我的提醒：我设置的 / 提醒我的 */

import { API } from "../core/api.js";
import { $ } from "../core/dom.js";
import { icon } from "../core/icons.js";
import { emitChanged, fmtDateTime, objectHref, openReminderModal, typeName } from "../core/reminders.js";
import { UI, esc, toast } from "../core/ui.js";

var STORE_SCOPE = "ds.reminderScope";
var STORE_STATUS = "ds.reminderStatus";
var statusCache = "scheduled";
var scopeCache = "created";
var rowsCache = [];
try {
  scopeCache = localStorage.getItem(STORE_SCOPE) === "received" ? "received" : "created";
  statusCache = localStorage.getItem(STORE_STATUS) || "scheduled";
} catch (e) { /* 受限环境用默认 */ }

var STATUS_LABEL = { scheduled: "待提醒", sent: "已提醒", canceled: "已取消" };
var STATUS_TABS = [
  ["scheduled", "待提醒"],
  ["sent", "已提醒"],
  ["canceled", "已取消"],
  ["all", "全部"]
];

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
        '<button type="button" class="btn ghost rm-refresh" title="刷新">' + icon("refresh", 14) + '<span>刷新</span></button>' +
      '</div>' +
      '<div class="reminder-body" data-rm-body><div class="foot-note">加载中…</div></div>' +
    '</div>';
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
  var refresh = sec.querySelector(".rm-refresh");
  if (refresh) refresh.addEventListener("click", function () { loadReminders(true); });
  return sec;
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

function rowHTML(r) {
  var href = r.href || objectHref(r);
  var isCreator = !!r.creator;
  var acts = "";
  if (r.status === "scheduled") {
    if (r.canEdit) acts += '<button type="button" class="btn ghost sm" data-rm-act="edit">改时间</button>';
    if (r.canCancel) acts += '<button type="button" class="btn ghost sm" data-rm-act="cancel">取消</button>';
    if (!isCreator && r.canRemoveSelf) acts += '<button type="button" class="btn ghost sm" data-rm-act="remove">不再提醒我</button>';
  }
  var sub = r.note ? '<div class="rm-note">' + esc(r.note) + '</div>' : "";
  var people = isCreator
    ? "提醒：" + esc(recipientText(r))
    : "来自 " + esc(r.creatorName || r.creatorId || "同事");
  var when = r.status === "sent" && r.sentAt ? "已于 " + fmtDateTime(r.sentAt) + " 提醒"
    : (r.status === "canceled" ? "已取消" : fmtDateTime(r.fireAt));
  return '<article class="rm-row" data-rm-id="' + esc(r.id) + '" data-rm-status="' + esc(r.status) + '">' +
      '<div class="rm-when"><b>' + esc(when) + '</b><small>' + esc(people) + '</small></div>' +
      '<div class="rm-main">' +
        '<a class="rm-title" href="' + esc(href) + '" title="打开' + esc(typeName(r.objectType)) + '">' +
          '<span class="rm-kind">' + esc(typeName(r.objectType)) + '</span>' + esc(r.objectTitle || r.objectId) +
        '</a>' + sub +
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
      '<p>在需求、工作项或文档上点「提醒」，或直接对 AI 助手说「两小时后提醒我看看这条需求」。</p>' +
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
        API.del("/api/reminders/" + encodeURIComponent(item.id)).then(function () {
          toast("已不再提醒你", "fs");
          loadReminders();
        }).catch(function (ex) { toast(ex.message || "操作失败", "warn"); });
      }
    });
  });
}

function loadReminders(force) {
  var sec = ensureShell();
  if (!sec) return;
  syncTabs();
  var body = sec.querySelector("[data-rm-body]");
  if (body && !rowsCache.length) body.innerHTML = '<div class="foot-note">加载中…</div>';
  return API.get("/api/reminders", { scope: scopeCache, status: statusCache, _: force ? Date.now() : "" })
    .then(function (list) {
      rowsCache = list || [];
      render(rowsCache);
    })
    .catch(function (ex) {
      rowsCache = [];
      if (body) body.innerHTML = '<div class="reminder-empty"><h3>提醒加载失败</h3><p>'
        + esc(ex.message || "未知错误") + '</p></div>';
    });
}

function enterRemindersView() {
  ensureShell();
  syncTabs();
  return loadReminders();
}

/* 其他页面取消/新增提醒后，若「我的提醒」正开着就自助刷新 */
window.addEventListener("ds:reminder-changed", function () {
  if (document.body.dataset.view === "reminders") loadReminders();
});

export { enterRemindersView };
