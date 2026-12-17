/* core/reminders · 对象级定时提醒：创建/编辑弹窗与公共工具 */

import { API } from "./api.js";
import { $ } from "./dom.js";
import { icon } from "./icons.js";
import { UI, esc, toast } from "./ui.js";
import { createAttachKit, uploadAttachment, attachmentChipHTML, openAttachment, downloadUrl } from "./attach-kit.js";
import { APP_LIMITS, maxSizeLabel } from "./app-limits.js";
import { avatarHTML } from "../lib/format.js";
import { peopleNameHTML, peopleSubHTML } from "../lib/people-picker.js";

var TYPE_NAME = { personal: "个人", demand: "需求", task: "工作项", doc: "文档", version: "版本", test_plan: "测试计划", release_plan: "发布计划" };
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

/* 规则值由后端定义：weekly:1@09:00 / due:1@09:00 / expect:3@09:00。
   前端只做展示与拼装，真正的时间由服务端按对象当前日期重算。 */
function parseRuleValue(raw) {
  var text = String(raw == null ? "" : raw);
  var m = /^weekly:([1-7])@(\d{1,2}):(\d{2})$/.exec(text);
  if (m) return { mode: "weekly", weekday: Number(m[1]), days: 0, hour: Number(m[2]), minute: Number(m[3]) };
  m = /^(due|expect):(\d{1,2})@(\d{1,2}):(\d{2})$/.exec(text);
  if (m) return { mode: m[1], weekday: 0, days: Number(m[2]), hour: Number(m[3]), minute: Number(m[4]) };
  return null;
}

function isoDay(value) {
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value == null ? "" : value));
  return m ? m[1] + "-" + m[2] + "-" + m[3] : null;
}

function shortDay(iso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!m) return "";
  var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return m[2] + "-" + m[3] + " " + WEEKDAYS[d.getDay()];
}

function clockOf(hour, minute) {
  return pad(hour) + ":" + pad(minute);
}

function weekdayOfToday() {
  return ((new Date().getDay() + 6) % 7) + 1;
}

/* 与人员选择浮层同一行式：头像 + 姓名 + 岗位，副行公司 · 部门；不可选时注明原因 */
function candidateRow(c) {
  var reason = c.disabled ? (c.reason || "无权查看该对象") : "";
  var o = {
    name: c.name || c.userId,
    company: c.company,
    dept: c.department,
    role: c.role
  };
  return '<label class="rm-member' + (c.disabled ? " is-disabled" : "") + '"' + (c.me ? ' data-me="1"' : "") + '>'
    + '<input type="checkbox" value="' + esc(c.userId) + '"' + (c.disabled ? " disabled" : "") + ' />'
    + avatarHTML(o.name)
    + '<span class="pp-opt-main">'
    + peopleNameHTML(o, c.me ? '<em class="rm-me">我</em>' : "")
    + peopleSubHTML(o)
    + '</span>'
    + (reason ? '<span class="rm-member-why">' + esc(reason) + '</span>' : "")
    + '</label>';
}

function anchorKindTag(kind) {
  if (kind === "comment") return "评论";
  if (kind === "cell") return "表格单元格";
  if (kind === "text") return "文字选区";
  if (kind === "field") return "字段";
  return "位置";
}

function anchorCardHTML(anchor, personal, isEdit, objectType) {
  if (personal) return "";
  if (!anchor || !anchor.kind) {
    var who = typeName(objectType) || "对象";
    return '<div class="anchor-card plain" data-rm-anchor-plain>' +
      '<div class="ac-top"><span class="ac-pin">' + icon("bell", 12) + '</span>' +
      '<span class="ac-label">整个' + esc(who) + ' · 未指定具体位置</span></div>' +
      '<div class="ac-quote">在评论或正文里拖选文字、或点评论下的「提醒」，可以精确到某一段内容。</div>' +
    '</div>';
  }
  var kind = anchor.kind;
  var kindIcon = kind === "comment" ? "comment" : kind === "cell" ? "table" : "note";
  var label = anchor.label || anchorKindTag(kind);
  var quote = String(anchor.quote || "");
  if (quote.length > 500) quote = quote.slice(0, 500);
  var stale = anchor.stale ? '<div class="ac-stale">原评论已删除，到点通知与打开定位会回退到对象顶部</div>' : "";
  var note = isEdit
    ? '<div class="ac-note">位置与引用在创建后不可修改；到点通知会带上对象、位置与引用，点开直接定位到原处。</div>'
    : '<div class="ac-note">到点通知会带上对象、位置与引用，点开直接定位到原处。</div>';
  return '<div class="anchor-card" data-rm-anchor-card data-rm-anchor-kind="' + esc(kind) + '">' +
    '<div class="ac-top"><span class="ac-pin">' + icon(kindIcon, 12) + '</span>' +
    '<span class="ac-label">' + esc(label) + '</span>' +
    '<span class="ac-where">' + esc(anchorKindTag(kind)) + ' · 打开时定位到这里</span></div>' +
    (quote ? '<div class="ac-quote"><mark>' + esc(quote) + '</mark></div>' : "") +
    stale + note +
  '</div>';
}

/**
 * 打开提醒弹窗。
 * opts: { objectType, objectId, objectTitle, anchor?, reminder?, onSaved? } 对象提醒；
 *       anchor: { kind: comment|text|cell, ref?, quote?, label? }，评论/正文选中或表格单元格时带上；
 *       { personal: true, title?, onSaved? } 个人提醒（不关联对象，只提醒自己）。
 * reminder 存在时是编辑：可改时间、备注与收件人（目标与锚点不可改）。
 */
function openReminderModal(opts) {
  opts = opts || {};
  var edit = opts.reminder || null;
  var personal = !!opts.personal || (edit != null && edit.objectType === PERSONAL);
  var objectType = edit ? edit.objectType : (personal ? PERSONAL : opts.objectType);
  var objectId = edit ? edit.objectId : opts.objectId;
  var objectTitle = edit ? edit.objectTitle : (opts.title || opts.objectTitle);
  /* 编辑时锚点只读（取自已保存的提醒）；新建时取调用方传入的锚点 */
  var anchor = personal ? null : (edit ? (edit.anchor || null) : (opts.anchor || null));
  if (anchor && !anchor.kind) anchor = null;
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
  var defaultTime = edit && edit.fireAt
    ? String(edit.fireAt).replace(" ", "T").slice(0, 16)
    : (opts.fireAt ? String(opts.fireAt).replace(" ", "T").slice(0, 16) : quick[1].value);
  var editRule = edit ? parseRuleValue(edit.repeatRule) : null;
  var canExpect = !personal && (objectType === "demand" || !!opts.expectDate
    || (editRule != null && editRule.mode === "expect"));
  var initialMode = editRule ? editRule.mode : "once";
  if (initialMode === "expect" && !canExpect) initialMode = "due";
  var modeChips = [
    { key: "once", label: "一次" },
    { key: "weekly", label: "每周重复" }
  ];
  if (!personal) {
    modeChips.push({ key: "due", label: "截止前" });
    if (canExpect) modeChips.push({ key: "expect", label: "期望交付前" });
  }
  var weekdayHTML = [1, 2, 3, 4, 5, 6, 7].map(function (n) {
    return '<option value="' + n + '"' + (n === (editRule && editRule.weekday ? editRule.weekday : weekdayOfToday()) ? " selected" : "") + '>'
      + WEEKDAYS[n % 7] + '</option>';
  }).join("");
  var daysHTML = [0, 1, 2, 3, 5, 7].map(function (n) {
    var label = n === 0 ? "当天" : "提前 " + n + " 天";
    return '<option value="' + n + '"' + (n === (editRule && editRule.days != null ? editRule.days : 1) ? " selected" : "") + '>'
      + label + '</option>';
  }).join("");
  var ruleTime = editRule ? clockOf(editRule.hour, editRule.minute) : "09:00";
  layer.innerHTML =
    '<form class="sheet reminder-sheet" novalidate>' +
      '<div class="sheet-head"><div class="reminder-head-main">' +
        '<h2 id="' + titleId + '">' + (edit ? "修改提醒" : (personal ? "新建个人提醒" : "设置提醒")) + '</h2>' +
        '<div class="desc">' + (personal ? "只提醒你自己 · 不关联需求或工作项"
          : esc(typeName(objectType)) + '：' + esc(objectTitle || objectId)) + '</div>' +
      '</div><button class="icon-btn sm" type="button" data-rm-x aria-label="关闭">' + icon("close", 15) + '</button></div>' +
      '<div class="sheet-body"><div class="reminder-form">' +
        anchorCardHTML(anchor, personal, !!edit, objectType) +
        (edit || personal ? '' : '<div class="reminder-existing" data-rm-existing hidden></div>') +
        (personal && !edit ? '<div class="field"><label>提醒什么</label>' +
          '<input type="text" data-rm-title maxlength="120" value="' + esc(opts.title || "") + '" placeholder="例如：给客户回电话" required />' +
        '</div>' : '') +
        '<div class="field"><label>什么时候提醒</label>' +
          '<div class="reminder-quick rm-mode-row">' + modeChips.map(function (m) {
            return '<button type="button" class="rm-chip' + (m.key === initialMode ? " on" : "") + '" data-rm-mode="' + m.key + '">' + m.label + '</button>';
          }).join("") + '</div>' +
          '<div class="rm-pane" data-rm-pane="once"' + (initialMode === "once" ? "" : " hidden") + '>' +
            '<div class="reminder-quick">' + quick.map(function (q, i) {
              return '<button type="button" class="rm-chip" data-rm-quick="' + i + '">' + q.label + '</button>';
            }).join("") + '</div>' +
            '<input type="datetime-local" data-rm-time value="' + esc(defaultTime) + '" />' +
            '<span class="foot-note">一次提醒；到点后站内必达，可另行关闭邮件。</span>' +
          '</div>' +
          '<div class="rm-pane" data-rm-pane="rule"' + (initialMode === "once" ? " hidden" : "") + '>' +
            '<div class="rm-rule-row">' +
              '<select data-rm-weekday' + (initialMode === "weekly" ? "" : " hidden") + '>' + weekdayHTML + '</select>' +
              '<select data-rm-days' + (initialMode === "weekly" ? " hidden" : "") + '>' + daysHTML + '</select>' +
              '<span>时间</span>' +
              '<input type="time" data-rm-rule-time value="' + esc(ruleTime) + '" />' +
            '</div>' +
            '<span class="foot-note" data-rm-rule-note></span>' +
          '</div>' +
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
  UI.openModal(layer, "[data-rm-time], [data-rm-rule-time]");

  var form = layer.querySelector("form");
  var timeInput = layer.querySelector("[data-rm-time]");
  var noteInput = layer.querySelector("[data-rm-note]");
  var titleInput = layer.querySelector("[data-rm-title]");
  var hint = layer.querySelector("[data-rm-hint]");
  var membersBox = layer.querySelector("[data-rm-members]");
  var submit = form.querySelector('[type="submit"]');
  var oncePane = layer.querySelector('[data-rm-pane="once"]');
  var rulePane = layer.querySelector('[data-rm-pane="rule"]');
  var weekdaySel = layer.querySelector("[data-rm-weekday]");
  var daysSel = layer.querySelector("[data-rm-days]");
  var ruleTimeInput = layer.querySelector("[data-rm-rule-time]");
  var ruleNote = layer.querySelector("[data-rm-rule-note]");
  var currentMode = initialMode;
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

  function isoOfDate(d) {
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function updateRuleNote() {
    if (!ruleNote) return;
    if (currentMode === "weekly") {
      ruleNote.textContent = "每周固定时间提醒，直到对象完成、日期失效或手动取消。";
      return;
    }
    var isExpect = currentMode === "expect";
    var base = isoDay(isExpect ? opts.expectDate : opts.dueDate);
    if (!base) {
      ruleNote.textContent = "按对象当前的" + (isExpect ? "期望交付" : "截止") + "日期计算；日期调整后提醒会跟着移动，未设置日期时无法保存。";
      return;
    }
    var parts = base.split("-");
    var day = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    day.setDate(day.getDate() - Number(daysSel.value || 0));
    var clock = ruleTimeInput.value || "09:00";
    var when = shortDay(isoOfDate(day)) + " " + clock;
    var fire = new Date(day.getFullYear(), day.getMonth(), day.getDate(),
      Number(clock.split(":")[0] || 9), Number(clock.split(":")[1] || 0), 0, 0);
    if (fire.getTime() < Date.now() + 60000) {
      ruleNote.textContent = "按 " + shortDay(base) + " 算出的 " + when + " 已过，请改用「每周重复」或选择更早的天数。";
    } else {
      ruleNote.textContent = (isExpect ? "期望交付 " : "截止 ") + shortDay(base) + "，将在 " + when + " 提醒。";
    }
  }

  function setMode(mode) {
    currentMode = mode;
    layer.querySelectorAll("[data-rm-mode]").forEach(function (b) {
      b.classList.toggle("on", b.dataset.rmMode === mode);
    });
    var once = mode === "once";
    oncePane.hidden = !once;
    rulePane.hidden = once;
    weekdaySel.hidden = mode !== "weekly";
    daysSel.hidden = mode === "weekly";
    hint.textContent = "";
    updateRuleNote();
  }

  layer.querySelectorAll("[data-rm-mode]").forEach(function (btn) {
    btn.addEventListener("click", function () { setMode(btn.dataset.rmMode); });
  });
  layer.querySelectorAll("[data-rm-quick]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var q = quick[Number(btn.dataset.rmQuick)];
      if (q) timeInput.value = q.value;
      layer.querySelectorAll(".rm-pane .rm-chip").forEach(function (b) { b.classList.toggle("on", b === btn); });
      hint.textContent = "";
    });
  });
  timeInput.addEventListener("change", function () {
    oncePane.querySelectorAll(".rm-chip").forEach(function (b) { b.classList.remove("on"); });
  });
  [weekdaySel, daysSel, ruleTimeInput].forEach(function (el) {
    el.addEventListener("change", updateRuleNote);
  });
  updateRuleNote();

  function initRecipients() {
    API.getAllPages("/api/reminders/candidates", { objectType: objectType, objectId: objectId }).then(function (list) {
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
    var baseHint;
    if (personal) {
      baseHint = "只提醒你自己";
    } else {
      var names = (edit.recipients || []).map(function (r) { return r.userName || r.userId; });
      baseHint = names.length ? "当前提醒：" + names.join("、") : "仅提醒自己";
    }
    hint.textContent = edit.repeatLabel ? edit.repeatLabel + " · " + baseHint : baseHint;
  }
  if (!personal) initRecipients();
  if (!edit && !personal) showExisting();

  /* 同一对象可能已有别人（或自己之前）设过提醒：先列出来，避免重复设一条一模一样的 */
  function showExisting() {
    var box = layer.querySelector("[data-rm-existing]");
    if (!box) return;
    API.get("/api/reminders/object", {
      objectType: objectType, objectId: objectId, status: "scheduled", offset: 0, limit: 3, _: Date.now()
    }).then(function (page) {
      var rows = (page && page.items) || [];
      var total = page && typeof page.total === "number" ? page.total : rows.length;
      if (!total) { box.hidden = true; return; }
      var shown = rows.slice(0, 3).map(function (r) { return fmtDateTime(r.fireAt); });
      var more = total > shown.length ? "等 " + total + " 条" : "";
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
    var when = view && view.repeatLabel
      ? view.repeatLabel + "（首次 " + fmtDateTime(view.fireAt) + "）"
      : fmtDateTime(view.fireAt);
    if (failed) {
      toast((edit ? "提醒已更新" : "提醒已设置") + "，" + failed + " 个附件上传失败，可稍后编辑补传", "warn");
    } else {
      toast(edit ? "提醒已更新" : "已设置提醒：" + when, "ok");
    }
    if (typeof opts.onSaved === "function") opts.onSaved(view);
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (busy) return;
    var fireAt = null;
    var repeatRule = null;
    if (currentMode === "once") {
      var when = parseInputValue(timeInput.value);
      if (!when) { toast("请选择提醒时间", "warn"); try { timeInput.focus(); } catch (err) { /* noop */ } return; }
      if (when.getTime() < Date.now() + 60000) {
        toast("提醒时间需要晚于当前时间至少 1 分钟", "warn");
        try { timeInput.focus(); } catch (err) { /* noop */ }
        return;
      }
      fireAt = when.getFullYear() + "-" + pad(when.getMonth() + 1) + "-" + pad(when.getDate())
        + " " + pad(when.getHours()) + ":" + pad(when.getMinutes());
    } else {
      var hm = String(ruleTimeInput.value || "").split(":");
      if (hm.length !== 2 || hm[0] === "" || hm[1] === "") {
        toast("请选择提醒时间", "warn");
        try { ruleTimeInput.focus(); } catch (err) { /* noop */ }
        return;
      }
      var clock = pad(Number(hm[0])) + ":" + pad(Number(hm[1]));
      repeatRule = currentMode === "weekly"
        ? "weekly:" + Number(weekdaySel.value) + "@" + clock
        : currentMode + ":" + Number(daysSel.value) + "@" + clock;
    }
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
      var body = {
        note: note,
        recipientIds: collectRecipientIds()
      };
      /* 改回一次性时传空串，服务端会清掉重复规则 */
      if (repeatRule) body.repeatRule = repeatRule;
      else {
        body.fireAt = fireAt;
        body.repeatRule = "";
      }
      req = API.patch("/api/reminders/" + encodeURIComponent(edit.id), body);
    } else if (personal) {
      var pbody = { objectType: PERSONAL, title: title, note: note };
      if (repeatRule) pbody.repeatRule = repeatRule;
      else pbody.fireAt = fireAt;
      req = API.post("/api/reminders", pbody);
    } else {
      var obody = {
        objectType: objectType,
        objectId: objectId,
        recipientIds: collectRecipientIds(),
        note: note
      };
      if (anchor) {
        obody.anchor = anchor.kind === "comment"
          ? { kind: "comment", ref: anchor.ref }
          : { kind: anchor.kind, ref: anchor.ref, quote: anchor.quote };
      }
      if (repeatRule) obody.repeatRule = repeatRule;
      else obody.fireAt = fireAt;
      req = API.post("/api/reminders", obody);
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

/* 临期建议：打开对象时问一句「要不要明天 9:00 提醒你跟进」。
   服务端只在临期/逾期且本人还没有提醒时返回建议；本次会话里点过「不用了」的对象不再问。
   建议条带插在调用方给的容器里，页面重绘时容器被替换即自动失效。 */
var skippedSuggest = {};
/* 页面重绘频繁（筛选、页签切换）时复用最近一次建议，避免每次重绘都请求并闪烁；
   设过提醒 / 点过不用了会清掉缓存，过期的 fireAt 也可能已过点，所以只缓存几分钟。 */
var suggestCache = {};
var SUGGEST_TTL = 5 * 60 * 1000;
function offerReminderSuggestion(box, opts) {
  if (!box) return;
  opts = opts || {};
  var type = opts.objectType, id = opts.objectId;
  var key = type + ":" + id;
  box.hidden = true;
  box.innerHTML = "";
  if (box.__rsCleanup) { box.__rsCleanup(); box.__rsCleanup = null; }
  if (!type || !id || skippedSuggest[key]) return;
  var cached = suggestCache[key];
  if (cached && Date.now() - cached.at < SUGGEST_TTL) {
    if (cached.res && box.isConnected) renderSuggestion(cached.res);
    return;
  }
  var seq = (box.__rsSeq || 0) + 1;
  box.__rsSeq = seq;
  API.get("/api/reminders/suggestion?objectType=" + encodeURIComponent(type)
    + "&objectId=" + encodeURIComponent(id)).then(function (res) {
    if (box.__rsSeq !== seq || !box.isConnected) return;
    var hit = !!(res && res.suggest);
    suggestCache[key] = { at: Date.now(), res: hit ? res : null };
    if (!hit) return;
    renderSuggestion(res);
  }).catch(function () { /* 建议是增强项：失败不打扰 */ });

  function renderSuggestion(res) {
    var fireLabel = fmtDateTime(res.fireAt);
    box.innerHTML = '<span class="rsg-ico" aria-hidden="true">' + icon("bell", 14) + '</span>'
      + '<span class="rsg-text">这个' + esc(typeName(res.objectType || type)) + ' '
      + esc(res.reason || "快到期了") + '，要不要 ' + esc(fireLabel) + ' 提醒你跟进？</span>'
      + '<span class="rsg-acts">'
      + '<button class="btn sm primary" type="button" data-rs-take>设为提醒</button>'
      + '<button class="btn sm ghost" type="button" data-rs-skip>不用了</button>'
      + '</span>';
    box.hidden = false;
    box.onclick = function (e) {
      if (e.target.closest("[data-rs-take]")) {
        delete suggestCache[key];
        box.hidden = true;
        openReminderModal({
          objectType: res.objectType || type,
          objectId: res.objectId || id,
          objectTitle: res.title,
          fireAt: res.fireAt,
          note: res.note,
          dueDate: opts.dueDate || null,
          expectDate: opts.expectDate || null,
          onSaved: opts.onSaved
        });
        return;
      }
      if (e.target.closest("[data-rs-skip]")) {
        delete suggestCache[key];
        skippedSuggest[key] = true;
        box.hidden = true;
        box.innerHTML = "";
      }
    };
    /* 通过工具条或 AI 设过提醒后，建议条带立即收起，避免看着像还没设 */
    function onChanged(ev) {
      /* 容器被重绘替换后自己摘掉监听，不在 window 上越积越多 */
      if (!box.isConnected) { window.removeEventListener("ds:reminder-changed", onChanged); return; }
      var r = ev && ev.detail && ev.detail.reminder;
      if (r && (r.objectType || type) === (res.objectType || type)
        && (r.objectId || id) === (res.objectId || id)) {
        delete suggestCache[key];
        box.hidden = true;
        box.innerHTML = "";
      }
    }
    window.addEventListener("ds:reminder-changed", onChanged);
    box.__rsCleanup = function () { window.removeEventListener("ds:reminder-changed", onChanged); };
  }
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

export { openReminderModal, bindReminderButton, offerReminderSuggestion, fmtDateTime, typeName, objectHref, emitChanged, aiMentionAsk, PERSONAL };
