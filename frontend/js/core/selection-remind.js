/* core/selection-remind · 任意选中即提醒
 * 在打了 data-remind-scope 的容器（描述、评论正文）里选中文字，贴选区弹出「提醒」浮条；
 * 点击后带着锚点打开提醒弹层：评论 = 这条评论，正文/描述 = 选中的文字。
 * 容器属性：data-remind-scope data-obj-type data-obj-id data-obj-title [data-scope-label]
 *          评论容器再加 data-anchor-kind="comment" data-anchor-ref="{commentId}"。 */

import { icon } from "./icons.js";

var pill = null;
var pillCtx = null;
var bound = false;
var scheduled = 0;

function collapse(s) {
  return String(s == null ? "" : s).replace(/[\s\u00a0\u3000]+/g, " ").trim();
}

function hasReminderModal() {
  return !!document.querySelector(".reminder-layer");
}

function hidePill() {
  if (pill) pill.hidden = true;
  pillCtx = null;
}

function ensurePill() {
  if (pill && pill.isConnected) return pill;
  var b = document.createElement("button");
  b.type = "button";
  b.className = "btn sm soft sel-remind-pill";
  b.hidden = true;
  b.setAttribute("aria-label", "提醒我这段内容");
  b.title = "到点提醒我看这一段";
  b.innerHTML = icon("bell", 13) + '<span>提醒</span>';
  /* 保住选区：mousedown 在浮条上不抢焦点、不清选区 */
  b.addEventListener("mousedown", function (e) { e.preventDefault(); });
  b.addEventListener("click", function (e) {
    e.preventDefault();
    e.stopPropagation();
    var ctx = pillCtx;
    hidePill();
    var sel = window.getSelection();
    if (sel && sel.removeAllRanges) { try { sel.removeAllRanges(); } catch (err) { /* noop */ } }
    if (!ctx) return;
    import("./reminders.js").then(function (m) {
      m.openReminderModal({
        objectType: ctx.objectType,
        objectId: ctx.objectId,
        objectTitle: ctx.objectTitle,
        anchor: ctx.anchor
      });
    }).catch(function () { /* 模块加载失败时保持安静，不打断阅读 */ });
  });
  document.body.appendChild(b);
  pill = b;
  return pill;
}

function scopeOfRange(range) {
  var node = range.commonAncestorContainer;
  var el = node && node.nodeType === 1 ? node : (node && node.parentElement);
  if (!el || !el.closest) return null;
  return el.closest("[data-remind-scope]");
}

function selectionInside(el) {
  if (!el) return false;
  var sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
  var range = sel.getRangeAt(0);
  if (!range || range.collapsed) return false;
  return el.contains(range.startContainer) && el.contains(range.endContainer);
}

function checkSelection() {
  scheduled = 0;
  if (hasReminderModal()) { hidePill(); return; }
  var sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) { hidePill(); return; }
  var range = sel.getRangeAt(0);
  if (!range || range.collapsed) { hidePill(); return; }
  if (pill && pill.contains(range.commonAncestorContainer)) return;
  /* 编辑态（可编辑正文、输入框）交给编辑器自己处理 */
  var commonEl = range.commonAncestorContainer.nodeType === 1
    ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
  if (commonEl && commonEl.closest) {
    if (commonEl.closest('[contenteditable="true"], input, textarea, [data-remind-skip], .reminder-layer, .rrd-sel-bubble')) {
      hidePill();
      return;
    }
  }
  var scope = scopeOfRange(range);
  if (!scope || scope.hasAttribute("data-remind-skip")) { hidePill(); return; }
  if (!scope.contains(range.startContainer) || !scope.contains(range.endContainer)) { hidePill(); return; }
  var objectType = scope.getAttribute("data-obj-type") || "";
  var objectId = scope.getAttribute("data-obj-id") || "";
  if (!objectType || !objectId) { hidePill(); return; }
  var quote = collapse(sel.toString());
  if (quote.length < 2) { hidePill(); return; }
  if (quote.length > 500) quote = quote.slice(0, 500);
  var kind = scope.getAttribute("data-anchor-kind") || "";
  var ref = scope.getAttribute("data-anchor-ref") || "";
  var scopeLabel = scope.getAttribute("data-scope-label") || "";
  var anchor;
  if (kind === "comment" && ref) {
    /* 评论正文：提醒锚定到这条评论；锚点卡展示整条评论，服务端也按评论表重算整段快照 */
    var full = collapse(scope.textContent);
    if (full.length > 500) full = full.slice(0, 500);
    anchor = { kind: "comment", ref: ref, quote: full || quote, label: scopeLabel || "评论" };
  } else {
    anchor = { kind: "text", quote: quote, label: (scopeLabel || "正文") + " · 选中文字" };
  }
  var rect = range.getBoundingClientRect();
  if (!rect || (!rect.width && !rect.height)) {
    var rects = range.getClientRects();
    rect = rects && rects.length ? rects[0] : null;
  }
  if (!rect) { hidePill(); return; }
  var p = ensurePill();
  pillCtx = {
    objectType: objectType,
    objectId: objectId,
    objectTitle: scope.getAttribute("data-obj-title") || "",
    anchor: anchor
  };
  p.hidden = false;
  p.classList.remove("is-below");
  var pw = p.offsetWidth || 72;
  var ph = p.offsetHeight || 28;
  var vw = window.innerWidth || document.documentElement.clientWidth || 1280;
  var left = rect.left + rect.width / 2;
  left = Math.max(pw / 2 + 8, Math.min(vw - pw / 2 - 8, left));
  var top = rect.top - ph - 9;
  if (top < 8) {
    top = rect.bottom + 9;
    p.classList.add("is-below");
  }
  p.style.left = Math.round(left) + "px";
  p.style.top = Math.round(top) + "px";
}

function scheduleCheck(delay) {
  if (scheduled) return;
  scheduled = setTimeout(checkSelection, delay == null ? 0 : delay);
}

function onMouseUp(e) {
  if (e && e.button === 2) return;
  if (e && e.target && pill && pill.contains(e.target)) return;
  scheduleCheck(0);
}

function onKeyUp(e) {
  if (!e) return;
  if (e.key === "Escape") { hidePill(); return; }
  if (e.shiftKey || e.key === "Shift") scheduleCheck(0);
}

function bind() {
  if (bound) return;
  bound = true;
  document.addEventListener("mouseup", onMouseUp, true);
  document.addEventListener("keyup", onKeyUp, true);
  document.addEventListener("mousedown", function (e) {
    if (pill && !pill.hidden && e.target && pill.contains(e.target)) return;
    hidePill();
  }, true);
  window.addEventListener("scroll", hidePill, true);
  window.addEventListener("resize", hidePill, true);
  window.addEventListener("hashchange", hidePill, true);
}

bind();

export { hidePill as hideSelectionRemind, selectionInside };
