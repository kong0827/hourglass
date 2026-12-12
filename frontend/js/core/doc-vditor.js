/* Vditor 4.0.1 适配层：只服务「新阅读」里的 Markdown。
   阅读态：wysiwyg 实例 + disabled()，正文就是最终排版；
   编辑态：同一个编辑器 enable()，工具栏只保留 Markdown 语义内的动作。
   评论高亮、查找 mark、标题锚点都是阅读层加的辅助节点，保存前从克隆 DOM 里剥掉，
   不写进 Markdown。 */
const VD_BASE = new URL("../../vendor/vditor", import.meta.url).href;
const VD_TOOLBAR = [
  "headings", "bold", "italic", "strike", "|",
  "list", "ordered-list", "check", "|",
  "quote", "line", "code", "inline-code", "|",
  "link", "table", "upload", "|",
  "undo", "redo"
];

let libPromise = null;
let cssReady = false;

function ensureStyle() {
  if (cssReady) return;
  cssReady = true;
  if (document.getElementById("vditorStyle")) return;
  const link = document.createElement("link");
  link.id = "vditorStyle";
  link.rel = "stylesheet";
  link.href = VD_BASE + "/index.css";
  document.head.appendChild(link);
}

function loadScript(src) {
  return new Promise(function(resolve, reject) {
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = function() { resolve(); };
    s.onerror = function() { reject(new Error("Vditor 加载失败")); };
    document.head.appendChild(s);
  });
}

export function loadVditorLib() {
  ensureStyle();
  if (window.Vditor) return Promise.resolve();
  if (libPromise) return libPromise;
  libPromise = loadScript(VD_BASE + "/index.min.js").then(function() {
    if (!window.Vditor) throw new Error("Vditor 初始化失败");
  }).catch(function(ex) {
    libPromise = null;
    throw ex;
  });
  return libPromise;
}

/* ---------- 文本节点与偏移：查找 / 评论定位 / 选区回填共用 ---------- */
function textNodes(root) {
  const out = [];
  if (!root) return out;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: function(n) {
      if (!n.nodeValue) return NodeFilter.FILTER_REJECT;
      /* 锚点按钮是阅读层辅助节点，不属于正文文字；高亮 mark 里的字仍算正文 */
      if (n.parentNode && n.parentNode.closest && n.parentNode.closest(".rrd-anchor")) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  let n, pos = 0;
  while ((n = walker.nextNode())) {
    out.push({ node: n, start: pos, text: n.nodeValue });
    pos += n.nodeValue.length;
  }
  return out;
}

function joinedText(nodes) {
  return nodes.map(function(n) { return n.text; }).join("");
}

function offsetAt(nodes, node, offset) {
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].node === node) {
      return nodes[i].start + Math.min(Math.max(offset, 0), nodes[i].text.length);
    }
  }
  return -1;
}

function pointAt(nodes, offset) {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const end = n.start + n.text.length;
    if (offset < end) return { node: n.node, offset: offset - n.start };
    /* 恰好落在节点末尾：取下一节点开头，否则「列表后的段落」会从上一行末尾起算，
       选区跨块，输入时把后一段并进列表项 */
    if (offset === end) {
      const next = nodes[i + 1];
      return next
        ? { node: next.node, offset: 0 }
        : { node: n.node, offset: n.text.length };
    }
  }
  const last = nodes[nodes.length - 1];
  return last ? { node: last.node, offset: last.text.length } : null;
}

function rangeAt(nodes, start, end) {
  const a = pointAt(nodes, start);
  const b = pointAt(nodes, end);
  if (!a || !b) return null;
  try {
    const range = document.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    return range;
  } catch (e) {
    return null;
  }
}

function findRange(nodes, text) {
  const q = String(text || "").trim();
  if (!q) return null;
  const joined = joinedText(nodes);
  let start = joined.indexOf(q);
  if (start >= 0) return { start: start, end: start + q.length, exact: true };
  const norm = [], map = [];
  for (let i = 0; i < joined.length; i++) {
    if (/\s/.test(joined.charAt(i))) continue;
    norm.push(joined.charAt(i));
    map.push(i);
  }
  const nq = q.replace(/\s+/g, "");
  const ni = nq ? norm.join("").indexOf(nq) : -1;
  if (ni < 0) return null;
  return { start: map[ni], end: map[ni + nq.length - 1] + 1, exact: false };
}

function headingSection(nodes, offset) {
  if (!nodes.length) return "";
  const firstEl = nodes[0].node.parentElement;
  const root = firstEl ? firstEl.closest(".vditor-wysiwyg") || firstEl.closest(".vditor-reset") : null;
  if (!root) return "";
  const startOfNode = new Map();
  nodes.forEach(function(n) { startOfNode.set(n.node, n.start); });
  const heads = [];
  root.querySelectorAll("h1,h2,h3,h4,h5,h6").forEach(function(h) {
    const content = (h.textContent || "").replace(/\s+/g, " ").trim();
    if (!content) return;
    const w = document.createTreeWalker(h, NodeFilter.SHOW_TEXT, null);
    let t = w.nextNode();
    while (t && !startOfNode.has(t)) t = w.nextNode();
    if (t) heads.push({ start: startOfNode.get(t), text: content });
  });
  let section = "";
  heads.forEach(function(h) {
    if (h.start <= offset) section = h.text;
  });
  return section;
}

/* ---------- 保存前清洗：辅助节点不进入 Markdown / HTML ---------- */
function cleanClone(root) {
  const clone = root.cloneNode(true);
  clone.querySelectorAll(".rrd-anchor").forEach(function(el) { el.remove(); });
  clone.querySelectorAll("mark.rrd-hl,mark.rrd-find,mark.rrd-sel-flash,.vditor-comment").forEach(function(el) {
    const parent = el.parentNode;
    if (!parent) return;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    parent.removeChild(el);
  });
  clone.querySelectorAll("[contenteditable]").forEach(function(el) { el.removeAttribute("contenteditable"); });
  return clone;
}

function serialize(vd, kind) {
  const root = vd && vd.vditor && vd.vditor.wysiwyg && vd.vditor.wysiwyg.element;
  if (!root || !vd.vditor.lute) return "";
  const clone = cleanClone(root);
  let out = "";
  try {
    out = kind === "html"
      ? vd.vditor.lute.VditorDOM2HTML(clone.innerHTML)
      : vd.vditor.lute.VditorDOM2Md(clone.innerHTML);
  } catch (e) {
    out = "";
  }
  return String(out || "").replace(/\u00a0/g, " ");
}

/* Lute 4.0.1 对“***加粗斜体***”内容以标点/空白收尾时不识别，落成字面星号；
   把边界字符挪到定界符外，视觉不变，存回与再次打开都稳定 */
const SE_EDGE = "[\\s\\u3000，。：；！？、,.;:!?）】”』…]";
const SE_LEAD_RE = new RegExp("^" + SE_EDGE + "+");
const SE_TRAIL_RE = new RegExp(SE_EDGE + "+$");
function repairStrongEmInline(text) {
  /* 反引号内是代码原文，不参与改写 */
  return String(text).split("`").map(function(seg, i) {
    if (i % 2) return seg;
    return seg.replace(/\*\*\*([^*\n]+?)\*\*\*/g, function(all, inner) {
      const lead = (inner.match(SE_LEAD_RE) || [""])[0];
      const trail = (inner.match(SE_TRAIL_RE) || [""])[0];
      const core = inner.slice(lead.length, inner.length - trail.length);
      if ((!lead && !trail) || !core) return all;
      return lead + "***" + core + "***" + trail;
    });
  }).join("`");
}
export function repairStrongEmMd(md) {
  let fence = "";
  return String(md || "").split("\n").map(function(line) {
    const mark = /^\s*(```+|~~~+)/.exec(line);
    if (mark) {
      if (!fence) fence = mark[1].charAt(0);
      else if (mark[1].charAt(0) === fence) fence = "";
      return line;
    }
    return fence ? line : repairStrongEmInline(line);
  }).join("\n");
}

/* Vditor 的 after 只在 Lute/图标语言就绪后回调；超时给明确错误，不让加载层一直转 */
function waitReady(promise) {
  let timer = 0;
  const timeout = new Promise(function(resolve, reject) {
    timer = setTimeout(function() { reject(new Error("编辑器初始化超时")); }, 20000);
  });
  return Promise.race([promise, timeout]).then(function() {
    clearTimeout(timer);
  }, function(ex) {
    clearTimeout(timer);
    throw ex;
  });
}

export async function openVditorDocView(opts) {
  opts = opts || {};
  await loadVditorLib();
  ensureStyle();
  const container = opts.container;
  if (!container) throw new Error("缺少文档容器");
  const root = document.createElement("div");
  root.className = "rrd-vditor" + (opts.readOnly ? " is-readonly" : " is-editing");
  container.appendChild(root);
  /* 阅读页预热出来的实例先按只读创建、进编辑时再 setReadOnly(false) 升权：
     输入/上传回调不能按创建时的 readOnly 一次锁死，否则升权后改正文不算脏、图片传不上去 */
  let readOnly = !!opts.readOnly;
  let vd = null;
  let readyResolve = null;
  const ready = new Promise(function(resolve) { readyResolve = resolve; });
  try {
    vd = new window.Vditor(root, {
      after: function() { if (readyResolve) readyResolve(); },
      cdn: VD_BASE,
      lang: "zh_CN",
      icon: "ant",
      mode: "wysiwyg",
      value: repairStrongEmMd(String(opts.markdown == null ? "" : opts.markdown)),
      height: "auto",
      minHeight: opts.minHeight || 420,
      cache: { enable: false },
      counter: { enable: false },
      outline: { enable: false },
      resize: { enable: false },
      typewriterMode: false,
      undoDelay: 400,
      toolbar: VD_TOOLBAR,
      toolbarConfig: { hide: false, pin: false },
      comment: { enable: false },
      preview: { markdown: { sanitize: true } },
      markdown: { callout: true },
      upload: {
        handler: function(files) {
          const list = Array.prototype.slice.call(files || []);
          if (!list.length || !opts.onUpload) return null;
          Promise.all(list.map(function(file) {
            return opts.onUpload(file).catch(function() { return null; });
          })).then(function(items) {
            items.forEach(function(img) {
              if (!img || !img.url) return;
              const alt = String(img.name || "图片").replace(/[\[\]]/g, "");
              try { vd.insertValue("![" + alt + "](" + img.url + ")"); } catch (e) { /* 插入失败由用户重试 */ }
            });
            if (opts.onDirty) opts.onDirty();
          });
          return null;
        }
      },
      input: function() {
        if (!readOnly && opts.onDirty) opts.onDirty();
      }
    });
    await waitReady(ready);
  } catch (ex) {
    try { if (vd && vd.destroy) vd.destroy(); } catch (e) { /* 已销毁 */ }
    if (root.parentNode) root.parentNode.removeChild(root);
    throw ex;
  }
  if (opts.readOnly) {
    try { vd.disabled(); } catch (e) { /* 版本差异忽略 */ }
  } else {
    try { vd.enable(); } catch (e) { /* 版本差异忽略 */ }
  }

  function contentEl() {
    return vd && vd.vditor && vd.vditor.wysiwyg ? vd.vditor.wysiwyg.element : null;
  }

  const view = {
    kind: "vditor",
    el: root,
    vd: vd,
    getMarkdown: function() { return repairStrongEmMd(serialize(vd, "md")); },
    getHTML: function() { return serialize(vd, "html"); },
    setReadOnly: function(on) {
      readOnly = !!on;
      root.classList.toggle("is-readonly", !!on);
      root.classList.toggle("is-editing", !on);
      if (on) vd.disabled();
      else vd.enable();
    },
    focus: function() {
      const el = contentEl();
      if (el && el.focus) {
        try { el.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
      }
    },
    getCaretRect: function() {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return null;
      const r = sel.getRangeAt(0).getBoundingClientRect();
      if (!r || (!r.width && !r.height)) return null;
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    },
    /* 光标（正文纯文本偏移）：段落条的「+」与「/」菜单按这里定位 */
    getCaret: function() {
      const el = contentEl();
      const sel = window.getSelection();
      if (!el || !sel || !sel.rangeCount) return null;
      const range = sel.getRangeAt(0);
      if (!el.contains(range.commonAncestorContainer)) return null;
      const nodes = textNodes(el);
      const start = offsetAt(nodes, range.startContainer, range.startOffset);
      const end = offsetAt(nodes, range.endContainer, range.endOffset);
      if (start < 0 || end < 0) return null;
      return { start: Math.min(start, end), end: Math.max(start, end), collapsed: start === end };
    },
    setCaretAt: function(start) {
      const el = contentEl();
      if (!el) return false;
      const nodes = textNodes(el);
      const p = pointAt(nodes, Math.max(0, Number(start) || 0));
      if (!p) return false;
      try {
        const range = document.createRange();
        range.setStart(p.node, p.offset);
        range.collapse(true);
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
        try { el.focus({ preventScroll: true }); } catch (e) { /* 焦点失败仍可用已有选区 */ }
        return true;
      } catch (e) {
        return false;
      }
    },
    /* 斜杠 AI 的素材段：光标所在段（光标在段首时取上一段） */
    getParagraphBefore: function(start) {
      const el = contentEl();
      if (!el) return null;
      const nodes = textNodes(el);
      const at = Math.max(0, Math.min(joinedText(nodes).length, Number(start) || 0));
      const p = pointAt(nodes, at);
      if (!p) return null;
      const startMap = new Map();
      nodes.forEach(function(n) { startMap.set(n.node, n.start); });
      const blockOf = function(node) {
        const host = node && node.parentElement;
        const block = host ? host.closest("p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th") : null;
        return block && el.contains(block) ? block : null;
      };
      const textOf = function(block) {
        const list = textNodes(block);
        const first = list[0];
        const last = list[list.length - 1];
        if (!first || !last) return null;
        const s = startMap.get(first.node);
        const e = startMap.get(last.node);
        if (typeof s !== "number" || typeof e !== "number") return null;
        const text = joinedText(nodes).slice(s, e + last.text.length);
        return text.trim() ? { text: text, start: s, end: e + last.text.length } : null;
      };
      const block = blockOf(p.node);
      let pick = null;
      if (block) {
        const first = textNodes(block)[0];
        const blockStart = first ? startMap.get(first.node) : -1;
        const cur = textOf(block);
        if (cur && typeof blockStart === "number" && blockStart < at) pick = cur;
      }
      if (!pick) {
        let prev = block ? block.previousElementSibling : el.lastElementChild;
        while (prev) {
          const hit = textOf(prev);
          if (hit) { pick = hit; break; }
          prev = prev.previousElementSibling;
        }
      }
      return pick;
    },
    /* 斜杠菜单 / 选区浮条：点 Vditor 自己的工具条按钮，格式与保存口径保持一致 */
    command: function(name, value) {
      const tb = root.querySelector(".vditor-toolbar");
      if (!tb) return false;
      let btn = null;
      if (name === "heading") {
        const head = tb.querySelector('[data-type="headings"]');
        const wrap = head && head.parentElement;
        btn = wrap && wrap.querySelector('[data-tag="' + value + '"]');
      } else {
        btn = tb.querySelector('[data-type="' + name + '"]');
      }
      if (!btn) return false;
      try { btn.click(); } catch (e) { return false; }
      return true;
    },
    /* 选区浮条「清除格式」：只去 Markdown 能表达的粗体/斜体/删除线/行内代码，链接保留 */
    clearSelectionFormat: function() {
      const el = contentEl();
      if (!el) return false;
      try { el.focus({ preventScroll: true }); } catch (e) { /* 焦点不影响选区 */ }
      const sel = window.getSelection();
      let range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
      if (!range || range.collapsed || !el.contains(range.commonAncestorContainer)) {
        const cached = vd.vditor && vd.vditor.wysiwyg && vd.vditor.wysiwyg.range;
        if (!cached || cached.collapsed) return false;
        try { sel.removeAllRanges(); sel.addRange(cached); range = cached; } catch (e) { return false; }
      }
      if (!el.contains(range.commonAncestorContainer)) return false;
      try { return document.execCommand("removeFormat"); } catch (e) { return false; }
    },
    insertMarkdown: function(md, at) {
      const text = String(md == null ? "" : md);
      if (!text) return false;
      if (typeof at === "number") {
        if (!this.setCaretAt(at)) return false;
      } else {
        try {
          const el = contentEl();
          if (el && el.focus) el.focus({ preventScroll: true });
        } catch (e) { /* 焦点不影响插入 */ }
      }
      try { vd.insertMD(text); } catch (e) { return false; }
      if (opts.onDirty) opts.onDirty();
      return true;
    },
    /* 当前选区（正文纯文本偏移）：就地编辑的选区浮条与 AI 建议共用 */
    getSelection: function() {
      const el = contentEl();
      const sel = window.getSelection();
      if (!el || !sel || sel.isCollapsed || !sel.rangeCount) return null;
      const range = sel.getRangeAt(0);
      if (!el.contains(range.commonAncestorContainer)) return null;
      const nodes = textNodes(el);
      let start = offsetAt(nodes, range.startContainer, range.startOffset);
      let end = offsetAt(nodes, range.endContainer, range.endOffset);
      if (start < 0 || end < 0) return null;
      if (end < start) { const t = start; start = end; end = t; }
      const text = joinedText(nodes).slice(start, end);
      if (!text.trim()) return null;
      return { text: text, start: start, end: end };
    },
    /* AI 建议「插入」：插到偏移之后；block 用空行隔成独立段落 */
    insertTextAfter: function(at, text, block) {
      const body = String(text == null ? "" : text);
      const md = block ? "\n\n" + body : body;
      return this.replaceRange(Math.max(0, Number(at) || 0), Math.max(0, Number(at) || 0), "", md);
    },
    scrollToStart: function() {
      const el = contentEl();
      if (el && el.scrollIntoView) el.scrollIntoView({ block: "start" });
      return true;
    },
    /* 进编辑的落点：折叠光标到目标文字开头再滚到位，不能把整段选中，
       否则用户一按键就把点击的那段文字替换掉 */
    landAt: function(start) {
      const el = contentEl();
      if (!el) return false;
      const nodes = textNodes(el);
      const p = pointAt(nodes, Math.max(0, Number(start) || 0));
      if (!p) return false;
      try {
        const range = document.createRange();
        range.setStart(p.node, p.offset);
        range.collapse(true);
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
      } catch (e) {
        return false;
      }
      const block = p.node.parentElement
        ? p.node.parentElement.closest("p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th") || p.node.parentElement
        : null;
      if (block && block.scrollIntoView) block.scrollIntoView({ block: "center" });
      return true;
    },
    scrollToIndex: function(start) { return this.scrollToIndexAt(start); },
    scrollToIndexAt: function(start) {
      const el = contentEl();
      if (!el) return false;
      const nodes = textNodes(el);
      const p = pointAt(nodes, Math.max(0, Number(start) || 0));
      const block = p && p.node.parentElement
        ? p.node.parentElement.closest("p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th") || p.node.parentElement
        : null;
      if (block && block.scrollIntoView) {
        block.scrollIntoView({ block: "center" });
        return true;
      }
      return false;
    },
    locateText: function(text, approxStart) {
      const el = contentEl();
      if (!el) return false;
      const nodes = textNodes(el);
      const hit = findRange(nodes, text);
      if (!hit) return false;
      /* 多处同文时优先靠近阅读态锚点的一处 */
      if (typeof approxStart === "number" && isNaN(approxStart) === false) {
        const joined = joinedText(nodes);
        const q = String(text || "").trim();
        if (q) {
          let from = 0, idx = -1, best = hit;
          while ((idx = joined.indexOf(q, from)) >= 0) {
            if (Math.abs(idx - approxStart) < Math.abs(best.start - approxStart)) {
              best = { start: idx, end: idx + q.length };
            }
            from = idx + q.length;
          }
          hit.start = best.start;
          hit.end = best.end;
        }
      }
      const range = rangeAt(nodes, hit.start, hit.end);
      if (!range) return false;
      const sel = window.getSelection();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(range);
      }
      return { start: hit.start, end: hit.end };
    },
    getSelectionContext: function(snap) {
      const el = contentEl();
      if (!el || !snap || typeof snap.start !== "number" || typeof snap.end !== "number") return null;
      const nodes = textNodes(el);
      const full = joinedText(nodes);
      const start = Math.max(0, Math.min(full.length, snap.start));
      const end = Math.max(start, Math.min(full.length, snap.end));
      const text = full.slice(start, end);
      if (!text.trim()) return null;
      return {
        text: text,
        start: start,
        end: end,
        before: full.slice(Math.max(0, start - 600), start),
        after: full.slice(end, Math.min(full.length, end + 600)),
        section: headingSection(nodes, start)
      };
    },
    replaceRange: function(start, end, expected, text) {
      const el = contentEl();
      if (!el) return false;
      const nodes = textNodes(el);
      const full = joinedText(nodes);
      const from = Math.max(0, Math.min(full.length, start));
      const to = Math.max(from, Math.min(full.length, end));
      if (expected && full.slice(from, to) !== expected) return false;
      const range = rangeAt(nodes, from, to);
      if (!range) return false;
      let html = "";
      try { html = vd.vditor.lute.Md2HTML(String(text == null ? "" : text)); } catch (e) { html = ""; }
      const tpl = document.createElement("template");
      tpl.innerHTML = html || String(text == null ? "" : text);
      const frag = tpl.content;
      const last = frag.lastChild;
      range.deleteContents();
      range.insertNode(frag);
      const sel = window.getSelection();
      if (sel && last) {
        try {
          const after = document.createRange();
          after.setStartAfter(last);
          after.collapse(true);
          sel.removeAllRanges();
          sel.addRange(after);
        } catch (e) { /* 光标定位失败不影响内容 */ }
      }
      if (opts.onDirty) opts.onDirty();
      return true;
    },
    refit: function() { /* 流式排版自适应，无需重算宽度 */ },
    dispose: function() {
      try { if (vd && vd.destroy) vd.destroy(); } catch (e) { /* 已销毁 */ }
      if (root.parentNode) root.parentNode.removeChild(root);
    }
  };
  return view;
}
