/* core/reminders · 对象级定时提醒：创建/编辑弹窗与公共工具 */

import { API } from "./api.js";
import { $ } from "./dom.js";
import { icon } from "./icons.js";
import { UI, esc, toast } from "./ui.js";
import { createAttachKit, uploadAttachment, attachmentChipHTML, openAttachment, downloadUrl } from "./attach-kit.js";
import { APP_LIMITS, maxSizeLabel } from "./app-limits.js";

var TYPE_NAME = { personal: "个人", demand: "需求", task: "工作项", doc: "文档", version: "版本", test_plan: "测试计划" };
var PERSONAL = "personal";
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

function typeName(type, item) {
  if (item && item.objectTypeLabel) return item.objectTypeLabel;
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
 * opts: { objectType, objectId, objectTitle, reminder?, onSaved? } 对象提醒；
 *       { personal: true, title?, onSaved? } 个人提醒（不关联对象，只提醒自己）。
 * reminder 存在时是编辑：可改时间、备注与收件人（目标不可改）。
 */
function openReminderModal(opts) {
  opts = opts || {};
  var edit = opts.reminder || null;
  var personal = !!opts.personal || (edit != null && edit.objectType === PERSONAL);
  var objectType = edit ? edit.objectType : (personal ? PERSONAL : opts.objectType);
  var objectId = edit ? edit.objectId : opts.objectId;
  var objectTitle = edit ? edit.objectTitle : (opts.title || opts.objectTitle);
  if (!personal && (!objectType || !objectId)) {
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
        '<h2 id="' + titleId + '">' + (edit ? "修改提醒" : (personal ? "新建个人提醒" : "设置提醒")) + '</h2>' +
        '<div class="desc">' + (personal ? "只提醒你自己 · 不关联需求或工作项"
          : esc(typeName(objectType)) + '：' + esc(objectTitle || objectId)) + '</div>' +
      '</div><button class="icon-btn sm" type="button" data-rm-x aria-label="关闭">' + icon("close", 15) + '</button></div>' +
      '<div class="sheet-body"><div class="reminder-form">' +
        (edit || personal ? '' : '<div class="reminder-existing" data-rm-existing hidden></div>') +
        (personal && !edit ? '<div class="field"><label>提醒什么</label>' +
          '<input type="text" data-rm-title maxlength="120" value="' + esc(opts.title || "") + '" placeholder="例如：给客户回电话" required />' +
        '</div>' : '') +
        '<div class="field"><label>什么时候提醒</label>' +
          '<div class="reminder-quick">' + quick.map(function (q, i) {
            return '<button type="button" class="rm-chip" data-rm-quick="' + i + '">' + q.label + '</button>';
          }).join("") + '</div>' +
          '<input type="datetime-local" data-rm-time value="' + esc(defaultTime) + '" required />' +
          '<span class="foot-note">一次提醒；到点后站内必达，可另行关闭邮件。</span>' +
        '</div>' +
        (personal ? '' : '<div class="field" data-rm-recipient-field>' +
          '<label>提醒谁</label>' +
          '<div class="reminder-members" data-rm-members><div class="foot-note">加载成员…</div></div>' +
          '<span class="foot-note">不选只提醒自己；别人被点名时默认同时发邮件。看不到该对象的成员不可选。</span>' +
        '</div>') +
        '<div class="field"><label>备注（可选）</label>' +
          '<input type="text" data-rm-note maxlength="200" value="' + esc(edit ? (edit.note || "") : (opts.note || "")) + '" placeholder="例如：到点检查这里有没有更新" />' +
        '</div>' +
        '<div class="field"><label>附件（可选）</label>' +
          '<div class="rm-atts" data-rm-atts hidden></div>' +
          '<div data-rm-attach></div>' +
          '<span class="foot-note">图片、文档、压缩包等；单个不超过 ' + esc(maxSizeLabel()) + '，一次最多 ' + APP_LIMITS.uploadMaxFiles + ' 个。收件人也能查看这些附件。</span>' +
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
  var titleInput = layer.querySelector("[data-rm-title]");
  var hint = layer.querySelector("[data-rm-hint]");
  var membersBox = layer.querySelector("[data-rm-members]");
  var submit = form.querySelector('[type="submit"]');
  var busy = false;
  var closed = false;
  var existingAtts = edit && edit.attachments ? edit.attachments.slice() : [];
  var attsBox = layer.querySelector("[data-rm-atts]");
  var kit = createAttachKit({
    mount: layer.querySelector("[data-rm-attach]"),
    label: "点击选择附件",
    hint: "截图 / 文档 / 压缩包，单个 ≤" + maxSizeLabel() + "，最多 " + APP_LIMITS.uploadMaxFiles + " 个",
    paste: true
  });

  function renderExistingAtts() {
    if (!existingAtts.length) {
      attsBox.hidden = true;
      attsBox.innerHTML = "";
      return;
    }
    attsBox.hidden = false;
    attsBox.innerHTML = existingAtts.map(function (a) {
      return attachmentChipHTML(a, { removable: true });
    }).join("");
  }
  renderExistingAtts();

  attsBox.addEventListener("click", function (e) {
    var open = e.target.closest("[data-att-open]");
    if (open) {
      e.preventDefault();
      var att = existingAtts.filter(function (a) { return a.id === open.dataset.attOpen; })[0];
      if (att) openAttachment(att);
      return;
    }
    var dl = e.target.closest("[data-att-download]");
    if (dl) {
      e.preventDefault();
      window.open(downloadUrl(dl.dataset.attDownload), "_blank", "noopener");
      return;
    }
    var del = e.target.closest("[data-att-del]");
    if (!del) return;
    var id = del.dataset.attDel;
    API.del("/api/attachments/" + encodeURIComponent(id)).then(function () {
      existingAtts = existingAtts.filter(function (a) { return a.id !== id; });
      renderExistingAtts();
      toast("附件已删除", "fs");
    }).catch(function (ex) { toast(ex.message || "删除失败", "warn"); });
  });

  function close() {
    if (closed) return;
    closed = true;
    if (kit) kit.destroy();
    closeLayer(layer);
  }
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

  function initRecipients() {
    API.get("/api/reminders/candidates", { objectType: objectType, objectId: objectId }).then(function (list) {
      var rows = (list || []).map(candidateRow).join("");
      membersBox.innerHTML = rows || '<div class="foot-note">没有可选成员</div>';
      var wantIds = edit ? (edit.recipients || []).map(function (r) { return r.userId; }) : null;
      membersBox.querySelectorAll('input[type="checkbox"]').forEach(function (cb) {
        if (cb.disabled) return;
        if (wantIds) {
          if (wantIds.indexOf(cb.value) >= 0) cb.checked = true;
        } else if (cb.closest('[data-me="1"]')) {
          cb.checked = true;
        }
      });
      if (edit) {
        var total = (edit.recipients || []).length;
        var sel = membersBox.querySelectorAll('input[type="checkbox"]:checked').length;
        if (total && sel < total) {
          hint.textContent = "有 " + (total - sel) + " 人已失去查看权限，保存后不再提醒";
        }
      }
    }).catch(function (ex) {
      membersBox.innerHTML = '<div class="foot-note">成员加载失败：' + esc(ex.message || "未知错误") + '</div>';
    });
  }

  function collectRecipientIds() {
    var ids = [];
    if (!membersBox) return ids;
    membersBox.querySelectorAll('input[type="checkbox"]:checked').forEach(function (cb) { ids.push(cb.value); });
    return ids;
  }

  if (edit) {
    if (personal) {
      hint.textContent = "只提醒你自己";
    } else {
      var names = (edit.recipients || []).map(function (r) { return r.userName || r.userId; });
      hint.textContent = names.length ? "当前提醒：" + names.join("、") : "仅提醒自己";
    }
  }
  if (!personal) initRecipients();
  if (!edit && !personal) showExisting();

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

  function uploadPending(reminderId) {
    var files = kit ? kit.files() : [];
    var failed = 0;
    var chain = Promise.resolve();
    files.forEach(function (f) {
      chain = chain.then(function () {
        return uploadAttachment("/api/reminders/" + encodeURIComponent(reminderId) + "/attachments", f)
          .catch(function () { failed++; });
      });
    });
    return chain.then(function () { return failed; });
  }

  function finish(view, failed) {
    busy = false;
    close();
    emitChanged({ reminder: view, created: !edit });
    if (failed) {
      toast((edit ? "提醒已更新" : "提醒已设置") + "，" + failed + " 个附件上传失败，可稍后编辑补传", "warn");
    } else {
      toast(edit ? "提醒已更新" : "已设置提醒：" + fmtDateTime(view.fireAt), "ok");
    }
    if (typeof opts.onSaved === "function") opts.onSaved(view);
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
    var title = titleInput ? (titleInput.value || "").trim() : "";
    if (titleInput && !title) {
      toast("请填写提醒内容", "warn");
      try { titleInput.focus(); } catch (err) { /* noop */ }
      return;
    }
    busy = true;
    submit.disabled = true;
    submit.textContent = edit ? "保存中…" : "设置中…";
    var req;
    if (edit) {
      req = API.patch("/api/reminders/" + encodeURIComponent(edit.id), {
        fireAt: fireAt,
        note: note,
        recipientIds: collectRecipientIds()
      });
    } else if (personal) {
      req = API.post("/api/reminders", {
        objectType: PERSONAL,
        title: title,
        fireAt: fireAt,
        note: note
      });
    } else {
      req = API.post("/api/reminders", {
        objectType: objectType,
        objectId: objectId,
        fireAt: fireAt,
        recipientIds: collectRecipientIds(),
        note: note
      });
    }
    req.then(function (view) {
      var files = kit ? kit.files() : [];
      if (!files.length) {
        finish(view, 0);
        return;
      }
      submit.textContent = "上传附件…";
      uploadPending(view.id).then(function (failed) { finish(view, failed); });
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

export { openReminderModal, bindReminderButton, fmtDateTime, typeName, objectHref, emitChanged, aiMentionAsk, PERSONAL };
