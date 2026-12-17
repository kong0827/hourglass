/* core/anchor-locate · 提醒锚点解析与「打开即定位」
 * 只做前端定位与临时高亮：不写库、不改正文；下一次定位前清掉旧的高亮。
 * 高亮使用固定定位的覆盖层绘制选区矩形，避免在可编辑阅读器（Vditor）正文里插入节点被自动保存写回。 */

import { API } from "./api.js";
import { toast } from "./ui.js";

var HIGHLIGHT_MS = 2000;
var POLL_STEP = 120;
var POLL_TIMEOUT = 6000;
var overlayEl = null;
var flashEl = null;
var flashTimer = 0;
var overlayTimer = 0;
var locateSeq = 0;

function collapse(s) {
  return String(s == null ? "" : s).replace(/[\s\u00a0\u3000]+/g, " ").trim();
}

function isVisible(el) {
  if (!el || !el.isConnected) return false;
  var rects = el.getClientRects();
  return !!(rects && rects.length);
}

function clearAnchorHighlight() {
  locateSeq++;
  if (flashTimer) { clearTimeout(flashTimer); flashTimer = 0; }
  if (overlayTimer) { clearTimeout(overlayTimer); overlayTimer = 0; }
  if (flashEl) {
    try { flashEl.classList.remove("hg-anchor-flash"); } catch (e) { /* noop */ }
    flashEl = null;
  }
  if (overlayEl && overlayEl.parentNode) overlayEl.parentNode.removeChild(overlayEl);
  overlayEl = null;
  var old = document.querySelectorAll(".hg-anchor-flash");
  for (var i = 0; i < old.length; i++) old[i].classList.remove("hg-anchor-flash");
}

function flashElement(el, opts) {
  if (!el) return false;
  flashElementCleanupOnly();
  try {
    el.scrollIntoView({ block: "center", inline: "nearest" });
  } catch (e) {
    try { el.scrollIntoView(); } catch (e2) { /* noop */ }
  }
  el.classList.remove("hg-anchor-flash");
  void el.offsetWidth;
  el.classList.add("hg-anchor-flash");
  flashEl = el;
  if (opts && opts.scrollCell) {
    /* 表格单元格：给外框画一圈定位环，避免整行背景变化干扰阅读 */
    el.classList.add("hg-anchor-cell");
  }
  flashTimer = setTimeout(function () {
    flashTimer = 0;
    if (flashEl) {
      try { flashEl.classList.remove("hg-anchor-flash", "hg-anchor-cell"); } catch (e) { /* noop */ }
      flashEl = null;
    }
  }, HIGHLIGHT_MS);
  return true;
}

function flashElementCleanupOnly() {
  if (flashEl) {
    try { flashEl.classList.remove("hg-anchor-flash", "hg-anchor-cell"); } catch (e) { /* noop */ }
    flashEl = null;
  }
}

function ensureOverlay() {
  if (overlayEl && overlayEl.isConnected) return overlayEl;
  var o = document.createElement("div");
  o.className = "hg-anchor-overlay";
  o.setAttribute("aria-hidden", "true");
  document.body.appendChild(o);
  overlayEl = o;
  return o;
}

function drawOverlayForRange(range) {
  if (!range) return false;
  var rects = range.getClientRects();
  if (!rects || !rects.length) {
    var b = range.getBoundingClientRect();
    rects = b && (b.width || b.height) ? [b] : [];
  }
  if (!rects.length) return false;
  var o = ensureOverlay();
  o.innerHTML = "";
  for (var i = 0; i < rects.length; i++) {
    var r = rects[i];
    if (!r || (!r.width && !r.height)) continue;
    if (r.bottom < 0 || r.top > window.innerHeight) continue;
    var box = document.createElement("div");
    box.className = "hg-anchor-mark";
    box.style.left = Math.round(r.left) + "px";
    box.style.top = Math.round(r.top) + "px";
    box.style.width = Math.max(1, Math.round(r.width)) + "px";
    box.style.height = Math.max(1, Math.round(r.height)) + "px";
    o.appendChild(box);
  }
  if (!o.childNodes.length) {
    if (o.parentNode) o.parentNode.removeChild(o);
    overlayEl = null;
    return false;
  }
  if (overlayTimer) clearTimeout(overlayTimer);
  overlayTimer = setTimeout(function () {
    overlayTimer = 0;
    if (overlayEl && overlayEl.parentNode) overlayEl.parentNode.removeChild(overlayEl);
    overlayEl = null;
  }, HIGHLIGHT_MS);
  return true;
}

function findScrollParent(el) {
  var p = el;
  while (p && p !== document.body && p !== document.documentElement) {
    if (p.nodeType === 1) {
      var style = window.getComputedStyle(p);
      var oy = style.overflowY;
      if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight + 4) return p;
    }
    p = p.parentNode;
  }
  return null;
}

function scrollTopFor(type, opts) {
  var sel = (opts && opts.topSelector) || null;
  if (!sel) {
    if (type === "task") sel = "#drawerBody";
    else if (type === "demand") sel = "#demandDetailBody";
    else if (type === "doc") sel = "#reqDocReaderBody";
    else if (type === "version") sel = "#versionBody";
  }
  var el = sel ? document.querySelector(sel) : null;
  if (el) {
    var sp = findScrollParent(el);
    if (sp) {
      try { sp.scrollTo({ top: 0, behavior: "smooth" }); } catch (e) { sp.scrollTop = 0; }
      return;
    }
  }
  var root = opts && opts.root ? (typeof opts.root === "string" ? document.querySelector(opts.root) : opts.root) : null;
  if (root) {
    var sp2 = findScrollParent(root);
    if (sp2) { try { sp2.scrollTo({ top: 0, behavior: "smooth" }); } catch (e2) { sp2.scrollTop = 0; } }
  }
}

/* 评论节点按对象类型找：各类型评论 ID 来自不同表，可能撞号；
   data-cid 在设置页成员选项上也用过，必须限定在工作项抽屉里 */
function commentIdOf(el, type) {
  if (!el) return "";
  if (type === "task") return el.getAttribute("data-cid") || "";
  if (type === "demand") return el.getAttribute("data-dem-comment-id") || "";
  if (type === "doc") return el.getAttribute("data-rrd-comment-id") || el.getAttribute("data-comment-id") || "";
  if (type === "version") return el.getAttribute("data-vd-cmt-id") || "";
  return el.getAttribute("data-comment-id") || el.getAttribute("data-rrd-comment-id")
    || el.getAttribute("data-vd-cmt-id") || el.getAttribute("data-dem-comment-id")
    || el.getAttribute("data-cid") || "";
}
function commentSelector(type, scoped) {
  if (type === "task") return scoped ? "[data-cid]" : "#drawerBody [data-cid]";
  if (type === "demand") return "[data-dem-comment-id]";
  if (type === "doc") return "[data-rrd-comment-id],[data-comment-id]";
  if (type === "version") return "[data-vd-cmt-id]";
  return "[data-comment-id],[data-rrd-comment-id],[data-vd-cmt-id],[data-dem-comment-id]"
    + (scoped ? ",[data-cid]" : ",#drawerBody [data-cid]");
}
function matchCommentEl(root, type, ref) {
  var val = String(ref == null ? "" : ref);
  if (!val) return null;
  var base = root || document;
  var nodes;
  try { nodes = base.querySelectorAll(commentSelector(type || "", base !== document)); }
  catch (e) { return null; }
  for (var j = 0; j < nodes.length; j++) {
    if (String(commentIdOf(nodes[j], type || "")) === val && isVisible(nodes[j])) return nodes[j];
  }
  return null;
}
function commentEl(ref, type) {
  return matchCommentEl(document, type, ref);
}

function rootOf(type, opts) {
  var root = opts && opts.root;
  if (root) return typeof root === "string" ? document.querySelector(root) : root;
  if (type === "task") return document.querySelector("#readDesc");
  if (type === "demand") return document.querySelector("#demandDescView") || document.querySelector("#demandAcceptView");
  if (type === "doc") return document.querySelector("#reqDocReaderBody");
  return document.querySelector("[data-anchor-text-scope]");
}

/* 阅读正文文本节点索引；跳过工具条、隐藏副本与辅助标注 */
function textNodesOf(root) {
  var out = [];
  var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: function (n) {
      if (!n.nodeValue) return NodeFilter.FILTER_REJECT;
      var p = n.parentNode;
      if (p && p.closest) {
        if (p.closest('script,style,noscript,textarea,input,select,button,.vditor-toolbar,.vditor-panel,.vditor-tip,.vditor-counter,.vditor-outline,.vditor-resize,.vditor-upload,.vditor-wysiwyg__pre,.rrd-anchor,code[data-type="html-inline"],[data-hg-cap],.rrd-warm,.hg-anchor-overlay,.hg-anchor-mark,[hidden],[aria-hidden="true"]')) {
          return NodeFilter.FILTER_REJECT;
        }
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  var n;
  while ((n = walker.nextNode())) {
    if (!isVisible(n.parentNode || root)) continue;
    out.push(n);
  }
  return out;
}

/* 把 root 的文本节点折叠成「空白折叠但保留单空格」的字符串，并记录每个字符落在哪个节点、偏移 */
function collapsedIndex(nodes) {
  var chars = [];
  var norm = "";
  var prevSpace = true;
  for (var k = 0; k < nodes.length; k++) {
    var node = nodes[k];
    var text = node.nodeValue || "";
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      var code = text.charCodeAt(i);
      var isWs = /\s/.test(ch) || code === 0x00a0 || code === 0x3000;
      if (isWs) {
        if (prevSpace) continue;
        norm += " ";
        chars.push({ node: node, offset: i });
        prevSpace = true;
      } else {
        norm += ch;
        chars.push({ node: node, offset: i });
        prevSpace = false;
      }
    }
  }
  /* 去掉尾部空白占位，和 collapse 的 trim 对齐 */
  while (chars.length && norm.charAt(norm.length - 1) === " ") {
    norm = norm.slice(0, -1);
    chars.pop();
  }
  return { norm: norm, chars: chars };
}

function rangeOfText(root, quoteRaw) {
  var target = collapse(quoteRaw);
  if (!target) return null;
  var nodes = textNodesOf(root);
  if (!nodes.length) return null;
  var idx = collapsedIndex(nodes);
  var at = idx.norm.indexOf(target);
  if (at < 0) {
    /* 去空白的兜底：选区跨段落或原文只多了空格时仍能命中 */
    var tightTarget = target.replace(/\s+/g, "");
    if (!tightTarget) return null;
    var tight = "";
    var map = [];
    for (var i = 0; i < idx.norm.length; i++) {
      var c = idx.norm.charAt(i);
      if (c === " ") continue;
      tight += c;
      map.push(i);
    }
    var tAt = tight.indexOf(tightTarget);
    if (tAt < 0) return null;
    at = map[tAt];
    target = idx.norm.slice(at, map[tAt + tightTarget.length - 1] + 1);
  }
  var start = idx.chars[at];
  var end = idx.chars[at + target.length - 1];
  if (!start || !end) return null;
  if (start.node !== end.node && start.node.compareDocumentPosition(end.node) & Node.DOCUMENT_POSITION_PRECEDING) return null;
  var range = document.createRange();
  try {
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset + 1);
  } catch (e) { return null; }
  return range;
}

function locateText(type, anchor, opts) {
  return new Promise(function (resolve) {
    var mySeq = locateSeq;
    var started = Date.now();
    function tryFind() {
      if (mySeq !== locateSeq) return resolve(false);
      var roots = [];
      var given = opts && opts.root;
      if (given) {
        if (typeof given === "string") {
          var list = document.querySelectorAll(given);
          for (var i = 0; i < list.length; i++) roots.push(list[i]);
        } else {
          roots.push(given);
        }
      } else if (type === "demand") {
        var d1 = document.querySelector("#demandDescView");
        var d2 = document.querySelector("#demandAcceptView");
        if (d1) roots.push(d1);
        if (d2) roots.push(d2);
      } else {
        var r = rootOf(type, opts);
        if (r) roots.push(r);
      }
      for (var k = 0; k < roots.length; k++) {
        var root = roots[k];
        if (!isVisible(root)) continue;
        var range = rangeOfText(root, anchor.quote);
        if (!range) continue;
        var startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
        if (startEl) {
          var block = startEl.closest("p,li,h1,h2,h3,h4,h5,h6,td,th,blockquote,pre,div") || startEl;
          try { block.scrollIntoView({ block: "center", inline: "nearest" }); } catch (e) {
            try { block.scrollIntoView(); } catch (e2) { /* noop */ }
          }
        }
        if (drawOverlayForRange(range)) return resolve(true);
      }
      if (Date.now() - started >= (opts && opts.timeout || POLL_TIMEOUT)) {
        scrollTopFor(type, opts);
        toast("原文已修改，未找到引用位置", "warn");
        return resolve(false);
      }
      setTimeout(tryFind, POLL_STEP);
    }
    tryFind();
  });
}

function parseCellRef(ref) {
  var m = /^([1-9]|1[0-9]|20)!([A-Z]{1,3})([1-9][0-9]{0,4})$/.exec(String(ref || "").trim());
  if (!m) return null;
  var col = 0;
  for (var i = 0; i < m[2].length; i++) col = col * 26 + (m[2].charCodeAt(i) - 64);
  return { table: Number(m[1]), row: Number(m[3]), col: col };
}

function locateCell(type, anchor, opts) {
  return new Promise(function (resolve) {
    var mySeq = locateSeq;
    var started = Date.now();
    var spec = parseCellRef(anchor.ref || anchor.quote);
    if (!spec) {
      scrollTopFor(type, opts);
      toast("表格位置不合法，已停在对象顶部", "warn");
      return resolve(false);
    }
    function tryFind() {
      if (mySeq !== locateSeq) return resolve(false);
      var root = (opts && opts.root) ? (typeof opts.root === "string" ? document.querySelector(opts.root) : opts.root)
        : document.querySelector("#reqDocReaderBody");
      if (root && isVisible(root)) {
        var tables = root.querySelectorAll("table");
        var table = tables[spec.table - 1];
        var row = table && table.rows ? table.rows[spec.row - 1] : null;
        var cell = row && row.cells ? row.cells[spec.col - 1] : null;
        if (cell) {
          flashElement(cell, { scrollCell: true });
          return resolve(true);
        }
      }
      if (Date.now() - started >= (opts && opts.timeout || POLL_TIMEOUT)) {
        scrollTopFor(type, opts);
        toast("表格已变化，未找到引用单元格", "warn");
        return resolve(false);
      }
      setTimeout(tryFind, POLL_STEP);
    }
    tryFind();
  });
}

function locateComment(type, anchor, opts) {
  return new Promise(function (resolve) {
    var mySeq = locateSeq;
    var started = Date.now();
    var ref = anchor.ref || "";
    function tryFind() {
      if (mySeq !== locateSeq) return resolve(false);
      var scope = opts && opts.scopeEl;
      var el = scope ? matchCommentEl(scope, type, ref) : commentEl(ref, type);
      if (el) {
        flashElement(el);
        return resolve(true);
      }
      if (Date.now() - started >= (opts && opts.timeout || POLL_TIMEOUT)) {
        scrollTopFor(type, opts);
        toast("原评论已删除", "warn");
        return resolve(false);
      }
      setTimeout(tryFind, POLL_STEP);
    }
    tryFind();
  });
}

/**
 * 定位到锚点。
 * @param {string} type 对象类型 task|demand|doc|version
 * @param {object} anchor { kind, ref, quote, stale }
 * @param {object} [opts] { root, scopeEl, timeout, topSelector }
 * @returns {Promise<boolean>}
 */
function locateAnchor(type, anchor, opts) {
  opts = opts || {};
  clearAnchorHighlight();
  if (!anchor || !anchor.kind) return Promise.resolve(false);
  var kind = String(anchor.kind);
  if (kind === "comment" && anchor.stale) {
    scrollTopFor(type, opts);
    toast("原评论已删除，打开对象查看", "warn");
    return Promise.resolve(false);
  }
  if (kind === "comment") return locateComment(type, anchor, opts);
  if (kind === "text") return locateText(type, anchor, opts);
  if (kind === "cell") return locateCell(type, anchor, opts);
  return Promise.resolve(false);
}

/* 通过提醒 ID 解析锚点（深链 r= 与站内通知 ref_sub_id 共用） */
function resolveAnchor(reminderId) {
  var id = String(reminderId || "").trim();
  if (!id) return Promise.resolve(null);
  return API.get("/api/reminders/" + encodeURIComponent(id) + "/anchor", { _: Date.now() })
    .then(function (view) { return view || null; })
    .catch(function (ex) {
      toast((ex && ex.message) || "提醒位置不存在或已失效", "warn");
      return null;
    });
}

export { resolveAnchor, locateAnchor, clearAnchorHighlight };
