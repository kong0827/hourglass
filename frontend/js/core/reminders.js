/* core/reminders · 对象级定时提醒：创建/编辑弹窗与公共工具 */

import { API } from "./api.js";
import { $ } from "./dom.js";
import { icon } from "./icons.js";
import { UI, esc, toast } from "./ui.js";

var TYPE_NAME = { demand: "需求", task: "工作项", doc: "文档" };
var QUICK_MINUTES = [30, 120, 24 * 60];
var WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

function pad(n) { return n < 10 ? "0" + n : String(n); }

function toInputValue(date) {
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate())
    + "T" + pad(date.getHours()) + ":" + pad(date.getMinutes());
}

/* 与后端 parseFireAt 对齐的快捷项；只生成绝对时间，提交时统一走 yyyy-MM-dd HH:mm */
function quickOptions() {
  var now = new Date();
  var in30 = new Date(now.getTime() + QUICK_MINUTES[0] * 60000);
  var in2h = new Date(now.getTime() + QUICK_MINUTES[1] * 60000);
  var tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0, 0);
  var nextMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 0, 0, 0);
  var add = ((8 - nextMonday.getDay()) % 7) || 7;
  nextMonday.setDate(nextMonday.getDate() + add);
  return [
    { label: "30 分钟后", value: toInputValue(in30) },
    { label: "2 小时后", value: toInputValue(in2h) },
    { label: "明天 9:00", value: toInputValue(tomorrow) },
    { label: "下周一 9:00", value: toInputValue(nextMonday) }
  ];
}

function parseInputValue(value) {
  if (!value) return null;
  var parts = String(value).split("T");
  if (parts.length !== 2) return null;
  var d = parts[0].split("-");
  var t = parts[1].split(":");
  if (d.length < 3 || t.length < 2) return null;
  return new Date(Number(d[0]), Number(d[1]) - 1, Number(d[2]), Number(t[0]), Number(t[1]), 0, 0);
}

function fmtDateTime(value) {
  if (!value) return "";
  var date = typeof value === "string" ? new Date(value.indexOf("T") === -1 ? value.replace(" ", "T") : value) : value;
  if (isNaN(date.getTime())) return String(value);
  var now = new Date();
  var sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate();
  var tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  var isTomorrow = date.getFullYear() === tomorrow.getFullYear() && date.getMonth() === tomorrow.getMonth()
    && date.getDate() === tomorrow.getDate();
  var clock = pad(date.getHours()) + ":" + pad(date.getMinutes());
  if (sameDay) return "今天 " + clock;
  if (isTomorrow) return "明天 " + clock;
  return (date.getMonth() + 1) + "-" + pad(date.getDate()) + " " + WEEKDAYS[date.getDay()] + " " + clock;
}

function typeName(type) {
  return TYPE_NAME[type] || type || "";
}

function objectHref(item) {
  if (item && item.href) return item.href;
  if (!item || !item.objectType || !item.objectId) return "";
  var href = "#/go?kind=" + encodeURIComponent(item.objectType) + "&id=" + encodeURIComponent(item.objectId);
  if (window.CURRENT_WORKSPACE) href += "&ws=" + encodeURIComponent(window.CURRENT_WORKSPACE);
  return href;
}

function emitChanged(detail) {
  try {
    window.dispatchEvent(new CustomEvent("ds:reminder-changed", { detail: detail || {} }));
  } catch (e) { /* noop */ }
}

function closeLayer(layer) {
  UI.closeModal(layer);
  setTimeout(function () {
    if (layer && layer.parentNode) layer.parentNode.removeChild(layer);
  }, 220);
}

function candidateRow(c) {
  var reason = c.disabled ? (c.reason || "无权查看该对象") : "";
  return '<label class="rm-member' + (c.disabled ? " is-disabled" : "") + '"' + (c.me ? ' data-me="1"' : "") + '>'
    + '<input type="checkbox" value="' + esc(c.userId) + '"' + (c.disabled ? " disabled" : "") + ' />'
    + '<span class="rm-member-name">' + esc(c.name || c.userId) + (c.me ? '<em>我</em>' : "") + '</span>'
    + (reason ? '<span class="rm-member-why">' + esc(reason) + '</span>' : "")
    + '</label>';
}

/**
 * 打开提醒弹窗。
 * opts: { objectType, objectId, objectTitle, reqId, reminder?, onSaved? }
 * reminder 存在时是编辑：只允许改时间和备注。
 */
function openReminderModal(opts) {
  opts = opts || {};
  var edit = opts.reminder || null;
  var objectType = edit ? edit.objectType : opts.objectType;
  var objectId = edit ? edit.objectId : opts.objectId;
  var objectTitle = edit ? edit.objectTitle : opts.objectTitle;
  if (!objectType || !objectId) {
    toast("缺少提醒对象", "warn");
    return;
  }
  var layer = document.createElement("div");
  layer.className = "modal-layer reminder-layer";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  var titleId = "reminderDlgTitle" + Date.now();
  layer.setAttribute("aria-labelledby", titleId);
  var quick = quickOptions();
  var defaultTime = edit && edit.fireAt ? String(edit.fireAt).replace(" ", "T").slice(0, 16) : quick[1].value;
  layer.innerHTML =
    '<form class="sheet reminder-sheet" novalidate>' +
      '<div class="sheet-head"><div class="reminder-head-main">' +
        '<h2 id="' + titleId + '">' + (edit ? "修改提醒" : "设置提醒") + '</h2>' +
        '<div class="desc">' + esc(typeName(objectType)) + '：' + esc(objectTitle || objectId) + '</div>' +
      '</div><button class="icon-btn sm" type="button" data-rm-x aria-label="关闭">' + icon("close", 15) + '</button></div>' +
      '<div class="sheet-body"><div class="reminder-form">' +
        (edit ? '' : '<div class="reminder-existing" data-rm-existing hidden></div>') +
        '<div class="field"><label>什么时候提醒</label>' +
          '<div class="reminder-quick">' + quick.map(function (q, i) {
            return '<button type="button" class="rm-chip" data-rm-quick="' + i + '">' + q.label + '</button>';
          }).join("") + '</div>' +
          '<input type="datetime-local" data-rm-time value="' + esc(defaultTime) + '" required />' +
          '<span class="foot-note">一次提醒；到点后站内必达，可另行关闭邮件。</span>' +
        '</div>' +
        '<div class="field" data-rm-recipient-field>' +
          '<label>提醒谁</label>' +
          '<div class="reminder-members" data-rm-members><div class="foot-note">加载成员…</div></div>' +
          '<span class="foot-note">不选只提醒自己；别人被点名时默认同时发邮件。看不到该对象的成员不可选。</span>' +
        '</div>' +
        '<div class="field"><label>备注（可选）</label>' +
          '<input type="text" data-rm-note maxlength="200" value="' + esc(edit ? (edit.note || "") : "") + '" placeholder="例如：到点检查这里有没有更新" />' +
        '</div>' +
      '</div></div>' +
      '<div class="sheet-foot"><span class="hint" data-rm-hint></span>' +
        '<button class="btn" type="button" data-rm-cancel>取消</button>' +
        '<button class="btn primary" type="submit">' + (edit ? "保存" : "设置提醒") + '</button>' +
      '</div>' +
    '</form>';
  document.body.appendChild(layer);
  UI.openModal(layer, "[data-rm-time]");

  var form = layer.querySelector("form");
  var timeInput = layer.querySelector("[data-rm-time]");
  var noteInput = layer.querySelector("[data-rm-note]");
  var hint = layer.querySelector("[data-rm-hint]");
  var membersBox = layer.querySelector("[data-rm-members]");
  var submit = form.querySelector('[type="submit"]');
  var busy = false;

  function close() { closeLayer(layer); }
  layer.__uiOnClose = close;
  layer.querySelector("[data-rm-x]").addEventListener("click", close);
  layer.querySelector("[data-rm-cancel]").addEventListener("click", close);
  layer.querySelectorAll("[data-rm-quick]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var q = quick[Number(btn.dataset.rmQuick)];
      if (q) timeInput.value = q.value;
      layer.querySelectorAll(".rm-chip").forEach(function (b) { b.classList.toggle("on", b === btn); });
      hint.textContent = "";
    });
  });
  timeInput.addEventListener("change", function () {
    layer.querySelectorAll(".rm-chip").forEach(function (b) { b.classList.remove("on"); });
  });

  if (edit) {
    var field = layer.querySelector("[data-rm-recipient-field]");
    if (field) field.hidden = true;
    var names = (edit.recipients || []).map(function (r) { return r.userName || r.userId; });
    hint.textContent = names.length ? "已提醒：" + names.join("、") : "仅提醒自己";
  } else {
    API.get("/api/reminders/candidates", { objectType: objectType, objectId: objectId }).then(function (list) {
      var rows = (list || []).map(candidateRow).join("");
      membersBox.innerHTML = rows || '<div class="foot-note">没有可选成员</div>';
      var me = membersBox.querySelector('[data-me="1"] input');
      if (me && !me.disabled) me.checked = true;
    }).catch(function (ex) {
      membersBox.innerHTML = '<div class="foot-note">成员加载失败：' + esc(ex.message || "未知错误") + '</div>';
    });
    showExisting();
  }

  /* 同一对象可能已有别人（或自己之前）设过提醒：先列出来，避免重复设一条一模一样的 */
  function showExisting() {
    var box = layer.querySelector("[data-rm-existing]");
    if (!box) return;
    API.get("/api/reminders/object", {
      objectType: objectType, objectId: objectId, status: "scheduled", _: Date.now()
    }).then(function (list) {
      var rows = list || [];
      if (!rows.length) { box.hidden = true; return; }
      var shown = rows.slice(0, 3).map(function (r) { return fmtDateTime(r.fireAt); });
      var more = rows.length > shown.length ? "等 " + rows.length + " 条" : "";
      box.innerHTML = '<span class="rm-existing-label">' + icon("bell", 13) + '已有待提醒</span>'
        + '<span class="rm-existing-time">' + esc(shown.join("、") + more) + '</span>';
      box.hidden = false;
    }).catch(function () { box.hidden = true; });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (busy) return;
    var when = parseInputValue(timeInput.value);
    if (!when) { toast("请选择提醒时间", "warn"); try { timeInput.focus(); } catch (err) { /* noop */ } return; }
    if (when.getTime() < Date.now() + 60000) {
      toast("提醒时间需要晚于当前时间至少 1 分钟", "warn");
      try { timeInput.focus(); } catch (err) { /* noop */ }
      return;
    }
    var fireAt = when.getFullYear() + "-" + pad(when.getMonth() + 1) + "-" + pad(when.getDate())
      + " " + pad(when.getHours()) + ":" + pad(when.getMinutes());
    var note = (noteInput.value || "").trim();
    busy = true;
    submit.disabled = true;
    submit.textContent = edit ? "保存中…" : "设置中…";
    var req;
    if (edit) {
      req = API.patch("/api/reminders/" + encodeURIComponent(edit.id), { fireAt: fireAt, note: note });
    } else {
      var ids = [];
      membersBox.querySelectorAll('input[type="checkbox"]:checked').forEach(function (cb) { ids.push(cb.value); });
      req = API.post("/api/reminders", {
        objectType: objectType,
        objectId: objectId,
        fireAt: fireAt,
        recipientIds: ids,
        note: note
      });
    }
    req.then(function (view) {
      busy = false;
      close();
      emitChanged({ reminder: view, created: !edit });
      toast(edit ? "提醒已更新" : "已设置提醒：" + fmtDateTime(fireAt), "ok");
      if (typeof opts.onSaved === "function") opts.onSaved(view);
    }).catch(function (ex) {
      busy = false;
      submit.disabled = false;
      submit.textContent = edit ? "保存" : "设置提醒";
      hint.textContent = "";
      toast((edit ? "保存失败：" : "设置失败：") + (ex.message || "未知错误"), "warn");
    });
  });
}

/* 对象工具条上的提醒按钮：传入当前按钮所在对象，点开后走统一弹窗 */
function bindReminderButton(btn, getTarget) {
  if (!btn) return;
  btn.addEventListener("click", function (e) {
    e.preventDefault();
    var target = typeof getTarget === "function" ? getTarget() : getTarget;
    if (!target || !target.objectId) { toast("暂时拿不到提醒对象", "warn"); return; }
    openReminderModal(target);
  });
}

/* 评论里写「@AI助手 两小时后提醒我」：识别这个提及，返回去掉提及后的指令。
   不含提及返回 null；只有提及没有指令返回空串。 */
var AI_MENTION_RE = /(^|[\s，,。；;：:])@AI\s*助手(?![A-Za-z0-9_])/i;
function aiMentionAsk(text) {
  var s = String(text == null ? "" : text);
  var m = s.match(AI_MENTION_RE);
  if (!m) return null;
  return (s.slice(0, m.index) + m[1] + s.slice(m.index + m[0].length))
    .replace(/([，,。；;：:])\1+/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/^[，,。；;：:\s]+/, "")
    .trim();
}

export { openReminderModal, bindReminderButton, fmtDateTime, typeName, objectHref, emitChanged, aiMentionAsk };
