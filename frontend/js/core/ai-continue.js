/* 核心 · 描述续写（屏7）
 *
 * 停顿 1.2s 或 Ctrl/⌘+Space 时向 /api/ai/describe/continue 要一句续写，在光标处显示灰字 +
 * 「采纳 / 放弃」条；输入变化即丢弃旧草稿，采纳只插入编辑器、不自动保存。
 * 未配置 / 失败静默不出条；IME 组合态不触发。
 * 另带零模型模板补全：验收标准里已有的句子作为 chip，点一下插入光标处。
 */

import { API } from "./api.js";
import { esc } from "./ui.js";

var PAUSE_MS = 1200;
var MAX_PER_MIN = 12;
var rate = { at: 0, count: 0 };

function takeRate() {
  var now = Date.now();
  if (now - rate.at > 60000) { rate.at = now; rate.count = 0; }
  if (rate.count >= MAX_PER_MIN) return false;
  rate.count += 1;
  return true;
}

function textOf(node) {
  return node ? String(node.textContent || "").replace(/\u00a0/g, " ").replace(/\u200b/g, "") : "";
}

function caretRangeIn(st) {
  var sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  var r = sel.getRangeAt(0);
  if (!st.area.contains(r.startContainer)) return null;
  return r.cloneRange();
}

function contextOf(st) {
  var r = caretRangeIn(st) || (st.lastRange && st.area.contains(st.lastRange.startContainer) ? st.lastRange.cloneRange() : null);
  if (!r) return null;
  r.collapse(false);
  var before = document.createRange();
  before.selectNodeContents(st.area);
  before.setEnd(r.endContainer, r.endOffset);
  var after = document.createRange();
  after.selectNodeContents(st.area);
  after.setStart(r.endContainer, r.endOffset);
  return { before: String(before.toString()), after: String(after.toString()), range: r.cloneRange() };
}

function removeGhost(st) {
  if (st.ghost) {
    var g = st.ghost;
    var parent = g.parentNode;
    try { g.remove(); } catch (e) { /* noop */ }
    if (parent && parent.normalize) { try { parent.normalize(); } catch (e) { /* noop */ } }
    st.ghost = null;
  }
}

function clearUi(st) {
  removeGhost(st);
  if (st.bar && st.bar.parentNode) st.bar.parentNode.removeChild(st.bar);
  st.bar = null;
  if (st.tpl && st.tpl.parentNode) st.tpl.parentNode.removeChild(st.tpl);
  st.tpl = null;
  st.text = "";
  st.range = null;
}

function mountOf(st) {
  return st.mount && st.mount.isConnected ? st.mount : (st.area.parentNode || null);
}

function placeGhost(st, text) {
  var range = st.range ? st.range.cloneRange() : caretRangeIn(st);
  if (!range) return false;
  range.collapse(false);
  var span = document.createElement("span");
  span.className = "ai-cont-ghost";
  span.setAttribute("contenteditable", "false");
  /* 编辑器自带 span 颜色规则，灰字样式同时走内联，确保任何编辑器主题下都可见。
     颜色写具体值：主题里没有 --text-4，--plum-soft 在浅色根节点上是循环引用，
     用 var() 会变成无效值而继承正文颜色，灰字就消失了 */
  span.style.cssText = "color:#98A2B3;"
    + "background:linear-gradient(90deg,rgba(122,90,248,.06),rgba(122,90,248,.02));border-radius:4px;"
    + "font-style:normal;white-space:pre-wrap;pointer-events:none;";
  span.textContent = text;
  try { range.insertNode(span); } catch (e) { return false; }
  st.ghost = span;
  st.range = range.cloneRange();
  return true;
}

function renderBar(st) {
  var mount = mountOf(st);
  if (!mount) return;
  var bar = document.createElement("div");
  bar.className = "ai-cont-bar";
  bar.setAttribute("role", "status");
  bar.innerHTML = '<span>✦ AI 续写 · ' + st.text.length + ' 字 · 不自动保存</span>'
    + '<span class="kbd">Ctrl</span><span class="kbd">Space</span><span>重新触发</span>'
    + '<span class="ai-cont-act">'
    + '<button class="btn sm primary" type="button" data-cont-adopt>采纳</button>'
    + '<button class="btn sm ghost" type="button" data-cont-drop>放弃</button>'
    + '</span>';
  mount.appendChild(bar);
  st.bar = bar;
}

function renderTemplates(st) {
  if (!st.templates || !st.templates.length || !st.bar) return;
  var mount = mountOf(st);
  if (!mount) return;
  var card = document.createElement("div");
  card.className = "ai-cont-tpl";
  card.innerHTML = '<div class="t">零模型先行：历史模板补全</div><div class="chips">'
    + st.templates.slice(0, 6).map(function (t, i) {
        return '<button class="chip-i" type="button" data-cont-tpl="' + i + '" title="' + esc(t.text) + '">' + esc(t.label) + '</button>';
      }).join("")
    + '</div>';
  mount.appendChild(card);
  st.tpl = card;
}

function insertPlain(st, text) {
  if (!text) return;
  st.applying = true;
  try {
    try { st.area.focus({ preventScroll: true }); } catch (e) { try { st.area.focus(); } catch (e2) { /* noop */ } }
    var sel = window.getSelection();
    if (st.range && st.area.contains(st.range.startContainer)) {
      sel.removeAllRanges();
      sel.addRange(st.range.cloneRange());
    }
    var ok = false;
    try { ok = document.execCommand("insertText", false, text); } catch (e) { ok = false; }
    if (!ok) {
      var r = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
      if (!r) {
        r = document.createRange();
        r.selectNodeContents(st.area);
        r.collapse(false);
      }
      r.deleteContents();
      var node = document.createTextNode(text);
      r.insertNode(node);
      r.setStartAfter(node);
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
      try { st.area.dispatchEvent(new Event("input", { bubbles: true })); } catch (e) { /* noop */ }
    }
  } finally {
    setTimeout(function () { st.applying = false; }, 0);
  }
}

function requestContinuation(st) {
  if (st.destroyed || st.composing) return;
  var ctx = contextOf(st);
  if (!ctx) return;
  st.lastRange = ctx.range;
  var draftLen = (ctx.before + ctx.after).replace(/\s/g, "").length;
  if (draftLen < 4) return;
  if (!takeRate()) return;
  var my = ++st.seq;
  var before = ctx.before.length > 1500 ? ctx.before.slice(ctx.before.length - 1500) : ctx.before;
  var after = ctx.after.slice(0, 300);
  API.post("/api/ai/describe/continue", {
    kind: st.kind, id: st.id, field: st.field, before: before, after: after
  }).then(function (res) {
    if (st.destroyed || my !== st.seq) return;
    var text = res && res.continuation ? String(res.continuation) : "";
    if (!text) return; /* 静默：没话可说就不出条 */
    st.text = text;
    st.range = ctx.range;
    if (!placeGhost(st, text)) return;
    renderBar(st);
    renderTemplates(st);
  }).catch(function () { /* 静默降级：不打断输入 */ });
}

function bindEvents(st) {
  var area = st.area;
  st.onInput = function () {
    if (st.applying) { st.seq += 1; return; }
    st.seq += 1;
    clearUi(st);
    var r = caretRangeIn(st);
    if (r) st.lastRange = r.cloneRange();
    schedule(st);
  };
  st.onCompositionStart = function () { st.composing = true; st.seq += 1; clearUi(st); if (st.timer) { clearTimeout(st.timer); st.timer = null; } };
  st.onCompositionEnd = function () { st.composing = false; schedule(st); };
  st.onKeydown = function (e) {
    if (e.key === " " && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      st.seq += 1;
      clearUi(st);
      if (st.timer) { clearTimeout(st.timer); st.timer = null; }
      requestContinuation(st);
      return;
    }
    if (e.key === "Escape" && (st.bar || st.tpl)) {
      st.seq += 1;
      clearUi(st);
    }
  };
  st.onSelect = function () {
    var r = caretRangeIn(st);
    if (r) st.lastRange = r.cloneRange();
  };
  area.addEventListener("input", st.onInput);
  area.addEventListener("compositionstart", st.onCompositionStart);
  area.addEventListener("compositionend", st.onCompositionEnd);
  area.addEventListener("keydown", st.onKeydown);
  area.addEventListener("keyup", st.onSelect);
  area.addEventListener("mouseup", st.onSelect);
}

function schedule(st) {
  if (st.timer) clearTimeout(st.timer);
  st.timer = setTimeout(function () {
    st.timer = null;
    requestContinuation(st);
  }, PAUSE_MS);
}

function handleClick(st, e) {
  var t = e.target;
  if (t.closest("[data-cont-adopt]")) {
    e.preventDefault();
    if (!st.text) return;
    var text = st.text;
    var range = st.range;
    clearUi(st);
    st.range = range;
    st.seq += 1;
    insertPlain(st, text);
    return;
  }
  if (t.closest("[data-cont-drop]")) {
    e.preventDefault();
    st.seq += 1;
    clearUi(st);
    return;
  }
  var chip = t.closest("[data-cont-tpl]");
  if (chip) {
    e.preventDefault();
    var idx = Number(chip.getAttribute("data-cont-tpl"));
    var tpl = st.templates && st.templates[idx];
    if (!tpl) return;
    if (!st.range) {
      var r = caretRangeIn(st);
      st.range = r ? r.cloneRange() : (st.lastRange ? st.lastRange.cloneRange() : null);
    }
    insertPlain(st, tpl.text);
  }
}

/* 无编辑器的纯文本域也可用：area 换成 textarea/input 时退化为不做灰字，只保留快捷键续写条 */
export function attachContinuation(opts) {
  if (!opts || !opts.area) return function () {};
  var st = {
    area: opts.area, mount: opts.mount || null, kind: opts.kind, id: opts.id, field: opts.field,
    templates: (opts.templates || []).filter(function (t) { return t && t.text; }),
    timer: null, seq: 0, ghost: null, bar: null, tpl: null, text: "", range: null,
    lastRange: null, composing: false, applying: false, destroyed: false
  };
  bindEvents(st);
  var mount = mountOf(st);
  st.onClick = function (e) { handleClick(st, e); };
  if (mount) mount.addEventListener("click", st.onClick);
  st.detach = function () {
    if (st.destroyed) return;
    st.destroyed = true;
    if (st.timer) clearTimeout(st.timer);
    clearUi(st);
    var area = st.area;
    area.removeEventListener("input", st.onInput);
    area.removeEventListener("compositionstart", st.onCompositionStart);
    area.removeEventListener("compositionend", st.onCompositionEnd);
    area.removeEventListener("keydown", st.onKeydown);
    area.removeEventListener("keyup", st.onSelect);
    area.removeEventListener("mouseup", st.onSelect);
    if (mount && mount.isConnected) mount.removeEventListener("click", st.onClick);
  };
  return st.detach;
}
