/* Vditor 4.0.1 适配层：只服务「新阅读」里的 Markdown。
   阅读态：wysiwyg 实例 + disabled()，正文就是最终排版；
   编辑态：同一个编辑器 enable()，工具栏只保留 Markdown 语义内的动作。
   评论高亮、查找 mark、标题锚点都是阅读层加的辅助节点，保存前从克隆 DOM 里剥掉，
   不写进 Markdown。 */
const VD_BASE = new URL("../../vendor/vditor", import.meta.url).href;
const VD_CONTENT_THEME_PATH = VD_BASE + "/dist/css/content-theme";
/* Vditor 把内联 HTML 显示成「标签芯片」：芯片里装的是标签源码，不是正文文字 */
const VD_CHIP = 'code[data-type="html-inline"]';
const VD_ZW = "\u200b";
/* 站内主题是 documentElement[data-theme]，Vditor 需要自己的 current/contentTheme 两套值：
   chrome（工具条/面板）看 theme.current，正文排版看 preview.theme.current */
function vdThemeName() {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}
const themedVditors = new Set();
let vdThemeObserver = null;
function applyVditorTheme(view) {
  const vd = view && view.vd;
  if (!vd) return;
  const name = vdThemeName();
  try {
    /* 不传第三/四个参数：Vditor 4.0.1 默认按 cdn 拼 content-theme 路径，多传会落到 hljs 样式上 */
    if (typeof vd.setTheme === "function") vd.setTheme(name, name);
    else view.el.classList.toggle("vditor--dark", name === "dark");
  } catch (e) {
    /* 版本差异：至少让 chrome 的深色变量生效 */
    view.el.classList.toggle("vditor--dark", name === "dark");
  }
}
function trackVditorTheme(view) {
  themedVditors.add(view);
  /* 创建时 options.theme 只影响初次渲染的部分样式，深色 class 与正文主题在这里补一次 */
  applyVditorTheme(view);
  if (vdThemeObserver || !window.MutationObserver) return;
  vdThemeObserver = new MutationObserver(function() {
    themedVditors.forEach(applyVditorTheme);
  });
  vdThemeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
}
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
      /* 内联 HTML 芯片里装的是标签源码，不算正文文字（正文由芯片之间的内容组成） */
      if (n.parentNode && n.parentNode.closest && n.parentNode.closest(VD_CHIP)) {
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

/* ---------- 代码块：插入即纯文本块，光标直接进块内（飞书/企微口径）；
   语言之后在块的语言框里换，不先弹语言选择，也不沿用上次用过的语言 ---------- */
function codeBlockSet(el) {
  const all = el ? el.querySelectorAll(".vditor-wysiwyg__block[data-type='code-block']") : [];
  const set = new Set();
  Array.prototype.forEach.call(all, function(b) { set.add(b); });
  return set;
}
function enterCodeBlock(block, vd) {
  if (!block) return false;
  const code = block.querySelector("pre.vditor-wysiwyg__pre > code");
  if (code) code.className = "";
  try { if (vd && vd.vditor && vd.vditor.hint) vd.vditor.hint.recentLanguage = ""; } catch (e) { /* 版本差异忽略 */ }
  const source = block.querySelector("pre.vditor-wysiwyg__pre");
  if (source && getComputedStyle(source).display !== "none") return true;
  const preview = block.querySelector("pre.vditor-wysiwyg__preview");
  if (!preview || typeof preview.click !== "function") return false;
  try { preview.click(); } catch (e) { return false; }
  return true;
}
/* 新建的空块才把光标抢进去；包住选中文字的块不动选区，光标留在块后 */
function enterFreshCodeBlock(el, before, vd) {
  if (!el) return false;
  const blocks = el.querySelectorAll(".vditor-wysiwyg__block[data-type='code-block']");
  let block = null;
  for (let i = blocks.length - 1; i >= 0; i--) {
    if (!before.has(blocks[i])) { block = blocks[i]; break; }
  }
  if (!block) return false;
  const code = block.querySelector("pre.vditor-wysiwyg__pre > code");
  if (!code || String(code.textContent || "").trim()) return false;
  return enterCodeBlock(block, vd);
}

/* ---------- 导出：不打开编辑器的静态 Markdown→HTML ----------
   Word / PDF 以前用 marked 重渲染，callout 会退化成普通引用、任务清单勾选态会丢；
   这里走 Vditor 同一套 Lute，口径与阅读态一致。导出前只做两件服务端不认识的事：
   任务清单 checkbox 转成 ☑/☐ 文本，callout 补内联色。 */
const EXPORT_CALLOUT_TONES = {
  TIP: { border: "#0969da", bg: "#ddf4ff", fg: "#0969da" },
  NOTE: { border: "#8f959e", bg: "#f7f8fa", fg: "#57606a" },
  IMPORTANT: { border: "#8250df", bg: "#fbefff", fg: "#8250df" },
  WARNING: { border: "#d4a72c", bg: "#fff8c5", fg: "#9a6700" },
  CAUTION: { border: "#cf222e", bg: "#ffebe9", fg: "#cf222e" }
};
function exportTaskLists(root) {
  root.querySelectorAll("li.vditor-task").forEach(function(li) {
    const box = li.querySelector('input[type="checkbox"]');
    if (!box) return;
    const mark = document.createTextNode(box.hasAttribute("checked") ? "☑" : "☐");
    box.parentNode.replaceChild(mark, box);
  });
  /* 服务端 Word 转换会给每个 li 加项目符号；任务清单本身已有 ☑/☐，不再叠一层圆点 */
  root.querySelectorAll("ul").forEach(function(ul) {
    const items = Array.prototype.slice.call(ul.children);
    if (!items.length) return;
    const allTasks = items.every(function(li) {
      return li.tagName === "LI" && li.classList.contains("vditor-task");
    });
    if (!allTasks) return;
    const box = document.createElement("div");
    items.forEach(function(li) {
      const p = document.createElement("p");
      p.setAttribute("style", "margin:2px 0;");
      while (li.firstChild) p.appendChild(li.firstChild);
      box.appendChild(p);
    });
    ul.parentNode.replaceChild(box, ul);
  });
}
function exportCallouts(root) {
  root.querySelectorAll("div.callout").forEach(function(box) {
    const type = String(box.getAttribute("data-subtype") || "NOTE").toUpperCase();
    const tone = EXPORT_CALLOUT_TONES[type] || EXPORT_CALLOUT_TONES.NOTE;
    box.setAttribute("style", "border-left:4px solid " + tone.border + ";background-color:" + tone.bg
      + ";padding:8px 12px;margin:10px 0;border-radius:4px;");
    const info = box.querySelector(".callout-info");
    if (info) info.setAttribute("style", "color:" + tone.fg + ";font-weight:600;margin-bottom:4px;");
  });
}
function normalizeExportHtml(html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = String(html || "");
  const root = tpl.content;
  if (!root) return "";
  exportCallouts(root);
  exportTaskLists(root);
  const wrap = document.createElement("div");
  wrap.appendChild(root);
  return wrap.innerHTML;
}
export async function markdownToExportHtml(markdown) {
  const md = repairStrongEmMd(String(markdown == null ? "" : markdown));
  if (!md.trim()) return "";
  await loadVditorLib();
  let html = "";
  try {
    html = await window.Vditor.md2html(md, {
      cdn: VD_BASE,
      markdown: { callout: true, footnotes: true, sanitize: true }
    });
  } catch (e) {
    return "";
  }
  return normalizeExportHtml(html);
}

/* ================= 内联样式（字号 / 颜色） =================
   Markdown 语法表达不了字号与颜色，只能落成内联 HTML：<span style="…">文字</span>。
   Vditor 把内联 HTML 显示成「标签芯片」（code[data-type="html-inline"]）：
   芯片对（开标签 + 闭标签）能原样序列化回 Markdown；真正的 <span style> 反而会被
   Vditor 剥掉（每次输入都先清掉块内所有 style 属性再 spin）。
   于是分两层：
   - 芯片对是「事实」：样式写在哪、保存出什么样的 Markdown，都以芯片为准；
   - 芯片之间再插一段 <span data-hg-style>：只负责显示，序列化时被 lute 丢掉。 */
function vdChipText(chip) {
  return String((chip && chip.textContent) || "").split(VD_ZW).join("").trim();
}
function vdStyleText(props) {
  const parts = [];
  Object.keys(props || {}).forEach(function(k) {
    const v = props[k];
    if (v) parts.push(k + ":" + v);
  });
  return parts.join(";");
}
function vdParseProps(text) {
  const m = /^<span\s+style="([^"]*)"\s*>$/.exec(String(text || ""));
  if (!m) return null;
  const props = {};
  String(m[1]).split(";").forEach(function(part) {
    const i = part.indexOf(":");
    if (i < 0) return;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k && v) props[k] = v;
  });
  return props;
}
function vdMakeChip(html) {
  const c = document.createElement("code");
  c.setAttribute("data-type", "html-inline");
  c.textContent = VD_ZW + html;
  return c;
}
/* 芯片对：开标签芯片后面到闭标签芯片之间的内容，就是这段样式的正文 */
function vdCollectRuns(root) {
  const runs = [];
  let pending = null;
  root.querySelectorAll(VD_CHIP).forEach(function(chip) {
    const t = vdChipText(chip);
    if (t.charAt(0) === "<" && /^<span\b[^>]*>$/.test(t)) {
      pending = { open: chip, props: vdParseProps(t) || {} };
    } else if (t === "</span>" && pending) {
      pending.close = chip;
      runs.push(pending);
      pending = null;
    }
  });
  return runs;
}
function vdRunNodes(run) {
  const out = [];
  let n = run.open.nextSibling;
  while (n && n !== run.close) { out.push(n); n = n.nextSibling; }
  return out;
}
function vdBetween(a, b, n) {
  return !!(a.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)
    && !!(n.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}
/* 样式段在正文纯文本里的区间（芯片本身不算正文文字） */
function vdRunOffsets(run, nodes) {
  let start = -1, end = -1;
  nodes.forEach(function(n) {
    if (!vdBetween(run.open, run.close, n.node)) return;
    if (start < 0) start = n.start;
    end = n.start + n.text.length;
  });
  return { start: start, end: end };
}
/* 视觉层：芯片之间补一段带样式的 span（只管显示，序列化时被丢掉） */
function vdSyncStyleSpans(root) {
  let changed = 0;
  if (!root) return 0;
  vdCollectRuns(root).forEach(function(run) {
    const nodes = vdRunNodes(run);
    if (!nodes.length) return;
    const style = vdStyleText(run.props);
    let styled = null;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.nodeType === 1 && n.hasAttribute("data-hg-style")) { styled = n; break; }
    }
    if (styled) {
      if (styled.getAttribute("style") !== style) { styled.setAttribute("style", style); changed++; }
      return;
    }
    const span = document.createElement("span");
    span.setAttribute("data-hg-style", "1");
    span.setAttribute("style", style);
    run.open.parentNode.insertBefore(span, run.open.nextSibling);
    nodes.forEach(function(n) { span.appendChild(n); });
    changed++;
  });
  return changed;
}
/* 视觉层拆掉：只剩芯片对（事实层），改样式时先剥掉再重包 */
function vdUnwrapStyleSpans(root) {
  if (!root) return 0;
  const spans = root.querySelectorAll("span[data-hg-style]");
  let n = 0;
  Array.prototype.forEach.call(spans, function(s) {
    const parent = s.parentNode;
    if (!parent) return;
    while (s.firstChild) parent.insertBefore(s.firstChild, s);
    s.remove();
    n++;
  });
  return n;
}
/* 块（段落）在正文纯文本里的区间 */
function vdBlockRange(block, nodes) {
  let start = -1, end = -1;
  nodes.forEach(function(n) {
    if (!block.contains(n.node)) return;
    if (start < 0) start = n.start;
    end = n.start + n.text.length;
  });
  return { start: start, end: end };
}
function vdBlocksInRange(el, nodes, start, end) {
  const sel = "p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th";
  const all = Array.prototype.slice.call(el.querySelectorAll(sel));
  const hits = [];
  all.forEach(function(b) {
    const r = vdBlockRange(b, nodes);
    if (r.start < 0 || r.end <= start || r.start >= end) return;
    hits.push({ block: b, start: Math.max(start, r.start), end: Math.min(end, r.end) });
  });
  /* 列表项与段落是嵌套的：只留最内层的块，避免同一段文字套两层芯片 */
  return hits.filter(function(h) {
    return !hits.some(function(o) {
      return o !== h && h.block.contains(o.block);
    });
  });
}
/* ---------- 段落块：光标定位、样式改写都以块为单位 ---------- */
const VD_BLOCK_SEL = "p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th";
function vdBlockOf(node, root) {
  if (!node) return null;
  const el = node.nodeType === 1 ? node : node.parentElement;
  if (!el || !root) return null;
  const block = el.closest(VD_BLOCK_SEL);
  if (!block || !root.contains(block)) return null;
  return block;
}
function vdBlockTextNodes(block, nodes) {
  return nodes.filter(function(n) { return block.contains(n.node); });
}
function vdBlockIsEmpty(block, nodes) {
  return !vdBlockTextNodes(block, nodes).length;
}
/* 块在正文纯文本里的起点；空段落没有文字，就取它前面那段话的结尾 */
function vdBlockOffset(block, nodes) {
  let offset = 0;
  nodes.forEach(function(n) {
    if (block.contains(n.node)) return;
    if (n.node.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING) {
      offset = n.start + n.text.length;
    }
  });
  return offset;
}

/* ---------- 段落内容按芯片对切组：组内是普通文字或一段样式 ---------- */
function vdGroups(block) {
  const groups = [];
  let cur = null;
  Array.prototype.slice.call(block.childNodes).forEach(function(k) {
    const isChip = k.nodeType === 1 && k.matches && k.matches(VD_CHIP);
    if (isChip) {
      const t = vdChipText(k);
      if (/^<span\b[^>]*>$/.test(t)) {
        cur = { props: vdParseProps(t) || {}, open: k, close: null, nodes: [] };
        groups.push(cur);
        return;
      }
      if (t === "</span>" && cur && cur.open && !cur.close) {
        cur.close = k;
        cur = null;
        return;
      }
      /* 不认识的芯片：按普通节点处理 */
    }
    if (!cur) { cur = { props: null, open: null, close: null, nodes: [] }; groups.push(cur); }
    cur.nodes.push(k);
  });
  /* 芯片没闭合：退回普通组，别把标签留在正文里 */
  groups.forEach(function(g) {
    if (g.open && !g.close) {
      g.props = null;
      g.nodes.unshift(g.open);
      g.open = null;
    }
  });
  return groups;
}
function vdGroupHas(g, node) {
  return g.nodes.some(function(x) {
    return x === node || (x.nodeType === 1 && x.contains(node));
  });
}
function vdGroupRange(g, nodes) {
  let start = -1, end = -1;
  nodes.forEach(function(n) {
    if (!vdGroupHas(g, n.node)) return;
    if (start < 0) start = n.start;
    end = n.start + n.text.length;
  });
  return { start: start, end: end };
}
/* 边界正好落在行内元素的文字边缘：把边界推到元素边缘，
   整段摘取才能带走 strong/em 之类，而不是只摘出裸文字 */
function vdSnapPoint(block, node, local, side) {
  if (!node || node.nodeType !== 3) return null;
  const p = node.parentNode;
  if (!p || p.nodeType !== 1 || p === block) return { node: node, offset: local };
  if (!block.contains(p)) return { node: node, offset: local };
  /* 外扩只能停在块内：跨出段落就会把别处的内容一起摘走 */
  const up = p.parentNode;
  if (!up || (up !== block && !block.contains(up))) return { node: node, offset: local };
  if (side === "start" && local === 0 && p.firstChild === node) {
    return { node: up, offset: Array.prototype.indexOf.call(up.childNodes, p) };
  }
  if (side === "end" && local === node.nodeValue.length && p.lastChild === node) {
    return { node: up, offset: Array.prototype.indexOf.call(up.childNodes, p) + 1 };
  }
  return { node: node, offset: local };
}
/* 组内纯文本偏移 → DOM 点；越界贴本组首尾，不跨到相邻组 */
function vdGroupPoint(block, gnodes, offset, side) {
  if (!gnodes.length) return null;
  let hit = null;
  for (let i = 0; i < gnodes.length; i++) {
    const n = gnodes[i];
    const stop = n.start + n.text.length;
    if (offset < stop) { hit = { node: n.node, offset: offset - n.start }; break; }
    if (offset === stop) { hit = { node: n.node, offset: n.text.length }; break; }
  }
  if (!hit) {
    const last = gnodes[gnodes.length - 1];
    hit = { node: last.node, offset: last.text.length };
  }
  return vdSnapPoint(block, hit.node, hit.offset, side);
}
function vdRangeBetween(a, b) {
  if (!a || !b) return null;
  try {
    const r = document.createRange();
    r.setStart(a.node, a.offset);
    r.setEnd(b.node, b.offset);
    return r;
  } catch (e) {
    return null;
  }
}
function vdExtractRange(range) {
  if (!range) return null;
  try { return range.extractContents(); } catch (e) { return null; }
}
/* 内容包成「芯片对 + 显示层」；没有样式就原样放回 */
function vdWrapInto(out, frag, props) {
  if (!frag) return;
  const style = vdStyleText(props);
  if (!style) {
    while (frag.firstChild) out.appendChild(frag.firstChild);
    return;
  }
  out.appendChild(vdMakeChip('<span style="' + style + '">'));
  const span = document.createElement("span");
  span.setAttribute("data-hg-style", "1");
  span.setAttribute("style", style);
  while (frag.firstChild) span.appendChild(frag.firstChild);
  out.appendChild(span);
  out.appendChild(vdMakeChip("</span>"));
}
function vdFragUseful(frag) {
  if (!frag || !frag.childNodes.length) return false;
  if (frag.textContent) return true;
  return !!frag.querySelector("img");
}
/* 给一个块里的选区加/改内联样式：拆成 前/中/后 三段，各段按自己的样式重包 */
function vdStyleBlock(block, nodes, from, to, prop, value) {
  vdUnwrapStyleSpans(block);
  const groups = vdGroups(block);
  const plan = [];
  groups.forEach(function(g) {
    const gnodes = nodes.filter(function(n) { return vdGroupHas(g, n.node); });
    if (!gnodes.length) return;
    const r = vdGroupRange(g, nodes);
    if (r.start < 0 || r.end <= r.start) return;
    const a = Math.max(r.start, from), b = Math.min(r.end, to);
    if (b <= a) return;
    /* 边界先落成 DOM 点再摘：摘内容会改文本长度，事后按偏移再算就错位了 */
    const p0 = vdGroupPoint(block, gnodes, r.start, "start");
    const p1 = vdGroupPoint(block, gnodes, a, "start");
    const p1e = vdGroupPoint(block, gnodes, a, "end");
    const p2 = vdGroupPoint(block, gnodes, b, "start");
    const p2e = vdGroupPoint(block, gnodes, b, "end");
    const p3 = vdGroupPoint(block, gnodes, r.end, "end");
    const beforeR = vdRangeBetween(p0, p1e);
    const selR = vdRangeBetween(p1, p2e);
    const afterR = vdRangeBetween(p2, p3);
    if (!beforeR || !selR || !afterR) return;
    plan.push({ g: g, r: r, a: a, b: b, beforeR: beforeR, selR: selR, afterR: afterR });
  });
  if (!plan.length) return false;
  /* 占位：摘完内容才知道往哪插 */
  plan.forEach(function(p) {
    const first = p.g.nodes[0];
    if (!first || !first.parentNode) return;
    p.marker = document.createComment("hg");
    first.parentNode.insertBefore(p.marker, first);
  });
  /* 从后往前摘；Range 是活的，DOM 变了边界会自动跟着挪 */
  for (let i = plan.length - 1; i >= 0; i--) {
    const p = plan[i];
    p.after = vdExtractRange(p.afterR);
    p.sel = vdExtractRange(p.selR);
    p.before = vdExtractRange(p.beforeR);
  }
  plan.forEach(function(p) {
    const base = p.g.props;
    const merged = Object.assign({}, base || {});
    if (prop === "*") {
      Object.keys(merged).forEach(function(k) { delete merged[k]; });
    } else if (value) {
      merged[prop] = value;
    } else {
      delete merged[prop];
    }
    const out = document.createDocumentFragment();
    if (vdFragUseful(p.before)) vdWrapInto(out, p.before, base);
    if (vdFragUseful(p.sel)) vdWrapInto(out, p.sel, merged);
    if (vdFragUseful(p.after)) vdWrapInto(out, p.after, base);
    const host = p.marker && p.marker.parentNode ? p.marker.parentNode : null;
    if (host) {
      if (out.childNodes.length) host.insertBefore(out, p.marker);
      p.marker.remove();
    } else {
      while (out.firstChild) block.appendChild(out.firstChild);
    }
    if (p.g.open && p.g.open.parentNode) p.g.open.remove();
    if (p.g.close && p.g.close.parentNode) p.g.close.remove();
  });
  vdCleanEmptyInline(block);
  return true;
}
/* 摘完内容会留下空壳（<strong></strong> 之类），清掉免得序列化出空标记 */
function vdCleanEmptyInline(block) {
  if (!block) return 0;
  const sel = "strong,b,em,i,u,s,mark,sub,sup,a,span,code";
  let n = 0;
  Array.prototype.slice.call(block.querySelectorAll(sel)).forEach(function(el) {
    if (el.matches(VD_CHIP)) return;
    if (el.getAttribute("data-hg-style")) return;
    if (el.textContent.trim()) return;
    if (el.querySelector("img,br")) return;
    if (!el.parentNode) return;
    el.remove();
    n++;
  });
  return n;
}
/* 给选区加/改内联样式：跨段落时逐块处理 */
function vdApplyInlineStyle(el, nodes, start, end, prop, value) {
  const blocks = vdBlocksInRange(el, nodes, start, end);
  let applied = 0;
  blocks.forEach(function(hit) {
    const from = Math.max(start, hit.start);
    const to = Math.min(end, hit.end);
    if (to <= from) return;
    if (vdStyleBlock(hit.block, nodes, from, to, prop, value)) applied++;
  });
  return applied;
}
/* 选区起点所在的那段样式（读当前字号/颜色用） */
function vdStyleAt(el, nodes, offset) {
  const runs = vdCollectRuns(el);
  for (let i = 0; i < runs.length; i++) {
    const r = vdRunOffsets(runs[i], nodes);
    if (r.start < 0) continue;
    if (offset >= r.start && offset < r.end) return runs[i].props;
  }
  return null;
}

/* ================= 图片宽度（拖拽调整大小） =================
   Markdown 图片语法没有宽度，宽度只能落成 <img … width="N">。
   编辑器里拖出来的宽度先记在内存表（图片地址 + 同址第几张），
   保存时由上层把 Markdown 源码改写成带 width 的 img 标签。 */
function vdImgSrc(src) {
  /* 键用图片原始地址：DOM 里的 src 与 Markdown 里的地址是同一个字符串 */
  return String(src || "");
}
function vdImgKey(src, occ) {
  return vdImgSrc(src) + "#" + occ;
}
/* DOM 里图片的键：按出现顺序给同地址图片编号 */
function vdImageKeys(root) {
  const seen = {};
  const list = [];
  const imgs = root.querySelectorAll("img");
  for (let i = 0; i < imgs.length; i++) {
    const src = vdImgSrc(imgs[i].getAttribute("src") || "");
    const occ = seen[src] || 0;
    seen[src] = occ + 1;
    list.push({ img: imgs[i], key: vdImgKey(src, occ) });
  }
  return list;
}
/* 带 width 的 <img> 在 Markdown 里是 HTML 块，Vditor 会渲染成代码块；
   这里换回普通图片段落，图片才能像正文图片一样被选中、拖拽 */
function vdNormalizeImageBlocks(root) {
  if (!root) return 0;
  const blocks = root.querySelectorAll('div.vditor-wysiwyg__block[data-type="html-block"]');
  let n = 0;
  Array.prototype.forEach.call(blocks, function(b) {
    const preview = b.querySelector("pre.vditor-wysiwyg__preview");
    if (!preview) return;
    const imgs = preview.querySelectorAll("img");
    if (imgs.length !== 1) return;
    /* 源码必须也只有这一个 img，别把真正的 HTML 块改掉 */
    const source = b.querySelector("pre:not(.vditor-wysiwyg__preview)");
    const text = source ? String(source.textContent || "").trim() : "";
    if (!/^<img\b[^>]*>$/i.test(text)) return;
    const p = document.createElement("p");
    p.setAttribute("data-block", "0");
    p.appendChild(imgs[0]);
    if (b.parentNode) b.parentNode.replaceChild(p, b);
    n++;
  });
  return n;
}
/* DOM 上的图片宽度（每次 spin 都会被 lute 丢掉，靠内存表补回来） */
function vdApplyImageWidths(root, widths) {
  if (!root || !widths || !widths.size) return;
  vdImageKeys(root).forEach(function(it) {
    const w = widths.get(it.key);
    if (!w) return;
    it.img.setAttribute("width", String(w));
    it.img.style.width = w + "px";
    it.img.style.maxWidth = "none";
  });
}
function vdReadImageWidths(root) {
  const out = [];
  vdImageKeys(root).forEach(function(it) {
    const w = parseInt(it.img.getAttribute("width") || "", 10);
    if (w > 0) out.push({ key: it.key, width: w });
  });
  return out;
}

/* ================= 工具条自定义项 =================
   Vditor 4.0.1 没有自定义工具条项的接口，只能往 .vditor-toolbar 里插按钮。
   工具条会被 Vditor 重建，所以每次都按 data-hg-tool 查重后补插。 */
function vdEnsureToolbarItems(root, items) {
  if (!items || !items.length) return;
  const tb = root.querySelector(".vditor-toolbar");
  if (!tb) return;
  items.forEach(function(item) {
    if (tb.querySelector('[data-hg-tool="' + item.id + '"]')) return;
    /* Vditor 的按钮包在 div.vditor-toolbar__item 里，自定义项照同样结构插进去，
       工具条的间距与图标样式才一致 */
    const wrap = document.createElement("div");
    wrap.className = "vditor-toolbar__item hg-toolbar-item";
    wrap.setAttribute("data-hg-tool", item.id);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "vditor-tooltipped vditor-tooltipped__n hg-toolbar-btn";
    btn.setAttribute("aria-label", item.label || "");
    btn.setAttribute("title", item.label || "");
    btn.innerHTML = item.html || "";
    /* 按下不抢正文选区：按钮动作要作用在用户刚选中的文字上 */
    btn.addEventListener("mousedown", function(e) { e.preventDefault(); });
    if (item.onClick) {
      btn.addEventListener("click", function(e) {
        e.preventDefault();
        item.onClick(btn, e);
      });
    }
    wrap.appendChild(btn);
    const hit = item.after
      ? tb.querySelector('[data-hg-tool="' + item.after + '"], [data-type="' + item.after + '"]')
      : null;
    /* 锚点可能藏在按钮的内层节点里：往上找到工具条的直接子节点再插 */
    let anchor = hit;
    while (anchor && anchor.parentNode && anchor.parentNode !== tb) anchor = anchor.parentNode;
    if (anchor && anchor.parentNode === tb) tb.insertBefore(wrap, anchor.nextSibling);
    else tb.appendChild(wrap);
  });
}

/* 选区落在元素上（整段选中）时，offsetAt 算不出偏移：退回按块里的文字算 */
function vdOffsetsOf(el, nodes, range) {
  const s = offsetAt(nodes, range.startContainer, range.startOffset);
  const e = offsetAt(nodes, range.endContainer, range.endOffset);
  if (s >= 0 && e >= 0) return { start: s, end: e };
  const block = vdBlockOf(range.startContainer, el);
  if (!block) return null;
  if (range.startContainer === block && range.endContainer === block) {
    const r = vdBlockRange(block, nodes);
    if (r.start < 0 || r.end <= r.start) return null;
    return { start: r.start, end: r.end };
  }
  return null;
}

/* 当前选区：焦点跑到工具条上时用 Vditor 记着的范围兜底 */
function vdCurrentRange(el, vd) {
  const sel = window.getSelection();
  let range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
  if (range && el.contains(range.commonAncestorContainer)) return range;
  const cached = vd && vd.vditor && vd.vditor.wysiwyg ? vd.vditor.wysiwyg.range : null;
  if (!cached || !el.contains(cached.commonAncestorContainer)) return null;
  try {
    if (sel) { sel.removeAllRanges(); sel.addRange(cached); }
  } catch (e) { /* 用缓存范围即可 */ }
  return cached;
}

/* ================= 图片拖拽调整大小 =================
   Markdown 图片没有宽度，宽度只能落成 <img … width="N">；
   编辑时拖出来的宽度先记在内存表，保存时由上层写回源码。 */
function vdImageKeyOf(root, img) {
  const list = vdImageKeys(root);
  for (let i = 0; i < list.length; i++) if (list[i].img === img) return list[i].key;
  return null;
}
/* 右侧把手：鼠标移到图片上出现，拖动改宽度，拖动时显示像素值 */
function vdBindImageResize(root, getEl, widths, onChange) {
  const handle = document.createElement("div");
  handle.className = "hg-img-handle";
  handle.hidden = true;
  handle.setAttribute("role", "separator");
  handle.setAttribute("aria-label", "拖动调整图片大小");
  handle.setAttribute("title", "拖动调整大小");
  const tip = document.createElement("div");
  tip.className = "hg-img-tip";
  tip.hidden = true;
  root.appendChild(handle);
  root.appendChild(tip);
  let active = null;
  let dragging = false;
  let startX = 0;
  let startWidth = 0;
  /* 把手会随只读切换反复创建/销毁：销毁后监听器一律早退，拖动中的全局监听也要摘掉 */
  let dead = false;
  let dragMove = null;
  let dragUp = null;

  function place() {
    if (dead) return;
    const el = getEl();
    if (!active || !el || !el.contains(active)) {
      handle.hidden = true;
      active = null;
      return;
    }
    const rr = root.getBoundingClientRect();
    const ir = active.getBoundingClientRect();
    if (!ir.width) { handle.hidden = true; return; }
    handle.style.left = Math.round(ir.right - rr.left - 5) + "px";
    handle.style.top = Math.round(ir.top - rr.top + ir.height / 2 - 11) + "px";
    handle.hidden = false;
  }
  function hide() {
    if (dragging) return;
    handle.hidden = true;
    tip.hidden = true;
    active = null;
  }
  function applyWidth(w) {
    const width = Math.max(40, Math.min(4000, Math.round(w)));
    const el = getEl();
    if (!el || !active) return;
    const key = vdImageKeyOf(el, active);
    if (key) widths.set(key, width);
    active.setAttribute("width", String(width));
    active.style.width = width + "px";
    active.style.maxWidth = "none";
    tip.textContent = width + " px";
    const rr = root.getBoundingClientRect();
    const ir = active.getBoundingClientRect();
    tip.style.left = Math.round(ir.right - rr.left - 30) + "px";
    tip.style.top = Math.round(ir.top - rr.top + ir.height / 2 - 34) + "px";
    tip.hidden = false;
  }

  handle.addEventListener("mousedown", function(e) {
    e.preventDefault();
    e.stopPropagation();
    if (dead) return;
    const el = getEl();
    if (!active || !el) return;
    dragging = true;
    startX = e.clientX;
    startWidth = active.getBoundingClientRect().width;
    dragMove = function(ev) {
      if (!dragging || dead) return;
      applyWidth(startWidth + (ev.clientX - startX));
    };
    dragUp = function() {
      document.removeEventListener("mousemove", dragMove);
      document.removeEventListener("mouseup", dragUp);
      dragMove = null;
      dragUp = null;
      if (!dragging) return;
      dragging = false;
      tip.hidden = true;
      if (onChange) onChange();
    };
    document.addEventListener("mousemove", dragMove);
    document.addEventListener("mouseup", dragUp);
  });

  const el0 = getEl();
  const onMove = function(e) {
    if (dragging || dead) return;
    const img = e.target && e.target.closest ? e.target.closest("img") : null;
    if (!img || !el0.contains(img)) { hide(); return; }
    active = img;
    place();
  };
  const onLeave = function(e) {
    if (dead) return;
    /* 鼠标正挪向把手时别收：否则把手会先消失，拖不动 */
    if (e.relatedTarget && handle.contains(e.relatedTarget)) return;
    hide();
  };
  const onDown = function(e) {
    if (dead) return;
    const img = e.target && e.target.closest ? e.target.closest("img") : null;
    if (!img) return;
    active = img;
    place();
  };
  if (el0) {
    el0.addEventListener("mousemove", onMove);
    el0.addEventListener("mouseleave", onLeave);
    /* 点图片：把手留在那儿，可以直接拖 */
    el0.addEventListener("mousedown", onDown);
  }
  window.addEventListener("scroll", place, true);
  window.addEventListener("resize", place);
  return { dispose: function() {
    if (dead) return;
    dead = true;
    dragging = false;
    active = null;
    if (dragMove) document.removeEventListener("mousemove", dragMove);
    if (dragUp) document.removeEventListener("mouseup", dragUp);
    dragMove = null;
    dragUp = null;
    if (el0) {
      el0.removeEventListener("mousemove", onMove);
      el0.removeEventListener("mouseleave", onLeave);
      el0.removeEventListener("mousedown", onDown);
    }
    window.removeEventListener("scroll", place, true);
    window.removeEventListener("resize", place);
    if (handle.parentNode) handle.parentNode.removeChild(handle);
    if (tip.parentNode) tip.parentNode.removeChild(tip);
  } };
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
  /* 光标所在段落（空段落时靠它区分「这一段的开头」和「下一段的开头」） */
  let caretBlock = null;
  /* 编辑期间拖出来的图片宽度：DOM 上的 width 每次 spin 都会丢，按图片键记着 */
  const imgWidths = new Map();
  /* 自定义工具条按钮 + 工具条重建观察 + 图片拖拽把手 */
  let toolbarItems = [];
  let toolbarObserver = null;
  let toolbarListener = null;
  let imgResize = null;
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
      theme: { current: vdThemeName() },
      preview: {
        markdown: { sanitize: true },
        theme: { current: vdThemeName(), path: VD_CONTENT_THEME_PATH }
      },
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
        vdSyncLayers();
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
    imgResize = vdBindImageResize(root, contentEl, imgWidths, function() {
      if (opts.onDirty) opts.onDirty();
    });
  }

  function contentEl() {
    return vd && vd.vditor && vd.vditor.wysiwyg ? vd.vditor.wysiwyg.element : null;
  }

  /* 每次输入后把「显示层」补回去：
     - 样式芯片的显示 span（Vditor 每次 spin 都会把块里的 style 属性清掉）
     - 图片宽度（spin 与序列化都会丢 width）
     - 带 width 的 <img> HTML 块换回普通图片段落
     补层会动 DOM，光标按文字偏移补回去 */
  function vdSyncLayers(collect) {
    const el = contentEl();
    if (!el) return;
    const nodes = textNodes(el);
    const sel = window.getSelection();
    let keep = null;
    if (sel && sel.rangeCount && el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      const r = sel.getRangeAt(0);
      const s = offsetAt(nodes, r.startContainer, r.startOffset);
      const e = offsetAt(nodes, r.endContainer, r.endOffset);
      if (s >= 0 && e >= 0) keep = { start: s, end: e };
    }
    vdNormalizeImageBlocks(el);
    if (collect) {
      vdReadImageWidths(el).forEach(function(w) { imgWidths.set(w.key, w.width); });
    }
    vdSyncStyleSpans(el);
    vdApplyImageWidths(el, imgWidths);
    if (!keep) return;
    const range = rangeAt(textNodes(el), keep.start, keep.end);
    if (!range) return;
    const s2 = window.getSelection();
    if (!s2) return;
    try { s2.removeAllRanges(); s2.addRange(range); } catch (e) { /* 光标补不回不影响内容 */ }
  }
  vdSyncLayers(true);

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
      if (on) {
        vd.disabled();
        /* 锁回只读（预热实例、退出编辑）要连把手一起收：否则阅读态鼠标划过图片
           还会冒出拖拽把手，拖了还会标脏 */
        if (imgResize) { imgResize.dispose(); imgResize = null; }
      } else {
        vd.enable();
        /* 预热实例是只读建的，升为可写后才补上图片拖拽把手 */
        if (!imgResize) {
          imgResize = vdBindImageResize(root, contentEl, imgWidths, function() {
            if (opts.onDirty) opts.onDirty();
          });
        }
        vdSyncLayers();
      }
    },
    focus: function() {
      const el = contentEl();
      if (el && el.focus) {
        try { el.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
      }
    },
    getCaretRect: function() {
      const el = contentEl();
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return null;
      const range = sel.getRangeAt(0);
      const r = range.getBoundingClientRect();
      if (r && (r.width || r.height)) {
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      }
      /* 空段落没有文字框：用段落自身的位置顶替，段落条才落得到那一行 */
      const block = el ? vdBlockOf(range.commonAncestorContainer, el) : null;
      if (!block) return null;
      const br = block.getBoundingClientRect();
      if (!br || (!br.width && !br.height)) return null;
      return { left: br.left, top: br.top, right: br.left, bottom: br.bottom };
    },
    /* 光标（正文纯文本偏移）：段落条的「+」与「/」菜单按这里定位 */
    getCaret: function() {
      const el = contentEl();
      const sel = window.getSelection();
      if (!el || !sel || !sel.rangeCount) return null;
      const range = sel.getRangeAt(0);
      if (!el.contains(range.commonAncestorContainer)) return null;
      const nodes = textNodes(el);
      let start = offsetAt(nodes, range.startContainer, range.startOffset);
      let end = offsetAt(nodes, range.endContainer, range.endOffset);
      const block = vdBlockOf(range.startContainer, el);
      if (start < 0 || end < 0) {
        /* 空段落：range 落在一个没有文字的块里，光标按这个块的位置算 */
        if (!block) return null;
        const list = vdBlockTextNodes(block, nodes);
        const atEnd = range.startContainer === block && range.startOffset >= block.childNodes.length;
        let at = vdBlockOffset(block, nodes);
        if (atEnd && list.length) {
          const last = list[list.length - 1];
          at = last.start + last.text.length;
        }
        start = at;
        end = at;
      }
      if (start < 0 || end < 0) return null;
      caretBlock = block;
      return { start: Math.min(start, end), end: Math.max(start, end), collapsed: start === end };
    },
    setCaretAt: function(start) {
      const el = contentEl();
      if (!el) return false;
      const nodes = textNodes(el);
      const at = Math.max(0, Number(start) || 0);
      /* 光标所在段落是空的：这个偏移和下一段开头一样，只能靠块元素区分，
         直接把光标放回那个空段落里，插入内容才不会跑到下一段 */
      const blk = caretBlock;
      if (blk && el.contains(blk) && vdBlockIsEmpty(blk, nodes) && vdBlockOffset(blk, nodes) === at) {
        try {
          const range = document.createRange();
          range.setStart(blk, 0);
          range.collapse(true);
          const sel = window.getSelection();
          if (sel) {
            sel.removeAllRanges();
            sel.addRange(range);
          }
          try { el.focus({ preventScroll: true }); } catch (e) { /* 焦点失败仍可用已有选区 */ }
          return true;
        } catch (e) { /* 落到常规路径 */ }
      }
      const p = pointAt(nodes, at);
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
      /* 内联字号 / 颜色也是格式：一起清掉，芯片对才不留在 Markdown 里 */
      this.applyInlineStyle("*", "");
      try { return document.execCommand("removeFormat"); } catch (e) { return false; }
    },
    /* 字号 / 颜色：Markdown 存成 <span style="…">，事实层是芯片对 */
    applyInlineStyle: function(prop, value) {
      const el = contentEl();
      if (!el) return false;
      const range = vdCurrentRange(el, vd);
      if (!range) return false;
      const nodes = textNodes(el);
      const offs = vdOffsetsOf(el, nodes, range);
      if (!offs) return false;
      let start = offs.start, end = offs.end;
      if (end < start) { const t = start; start = end; end = t; }
      if (start === end) {
        /* 没选中文字：按光标所在段落整段处理（与飞书一致） */
        const block = vdBlockOf(range.startContainer, el);
        if (!block) return false;
        const r = vdBlockRange(block, nodes);
        if (r.start < 0 || r.end <= r.start) return false;
        start = r.start;
        end = r.end;
      }
      if (!vdApplyInlineStyle(el, nodes, start, end, prop, value)) return false;
      /* 选区留着：改完还能接着调字号 / 颜色 */
      const again = rangeAt(textNodes(el), start, end);
      if (again) {
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(again);
        }
      }
      if (opts.onDirty) opts.onDirty();
      return true;
    },
    /* 当前选区（或光标所在段）的字号 / 颜色 */
    getInlineStyle: function() {
      const el = contentEl();
      if (!el) return null;
      const range = vdCurrentRange(el, vd);
      if (!range) return null;
      const nodes = textNodes(el);
      const offs = vdOffsetsOf(el, nodes, range);
      if (!offs) return null;
      let start = offs.start, end = offs.end;
      if (end < start) { const t = start; start = end; end = t; }
      if (start === end) {
        const block = vdBlockOf(range.startContainer, el);
        const r = block ? vdBlockRange(block, nodes) : null;
        if (!r || r.start < 0) return {};
        start = r.start;
        end = r.end;
      }
      return vdStyleAt(el, nodes, start) || {};
    },
    /* 图片宽度：编辑期间记在内存表，保存时由上层写回 Markdown 源码 */
    getImageWidths: function() {
      const el = contentEl();
      const order = el ? vdImageKeys(el).map(function(it) { return it.key; }) : [];
      const out = [];
      imgWidths.forEach(function(width, key) { out.push({ key: key, width: width }); });
      out.sort(function(a, b) {
        const ia = order.indexOf(a.key), ib = order.indexOf(b.key);
        return (ia < 0 ? 9999 : ia) - (ib < 0 ? 9999 : ib);
      });
      return out;
    },
    setImageWidth: function(img, width) {
      const el = contentEl();
      if (!el || !img || !(width > 0)) return false;
      const key = vdImageKeyOf(el, img);
      if (!key) return false;
      const w = Math.round(width);
      imgWidths.set(key, w);
      img.setAttribute("width", String(w));
      img.style.width = w + "px";
      img.style.maxWidth = "none";
      if (opts.onDirty) opts.onDirty();
      return true;
    },
    /* 往 Vditor 工具条里补自定义按钮（字号 / 颜色）：工具条会被重建，按钮要能补回来 */
    addToolbarItems: function(items) {
      toolbarItems = toolbarItems.concat(items || []);
      vdEnsureToolbarItems(root, toolbarItems);
    },
    /* 工具条被重建后回调：自定义按钮要按当前选区重画一次（字号数字 / 颜色下划线） */
    setToolbarListener: function(fn) {
      toolbarListener = typeof fn === "function" ? fn : null;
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
    /* 插入代码块：落纯文本空块并把光标放进代码里，省掉「先选语言 / 再点进块」两步 */
    insertCodeBlock: function(at) {
      const el = contentEl();
      if (!el) return false;
      if (typeof at === "number" && !this.setCaretAt(at)) return false;
      const before = codeBlockSet(el);
      try { vd.insertMD("```\n\n```"); } catch (e) { return false; }
      enterFreshCodeBlock(el, before, vd);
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
      const offs = vdOffsetsOf(el, nodes, range);
      if (!offs) return null;
      let start = offs.start, end = offs.end;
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
      themedVditors.delete(view);
      if (toolbarObserver) { toolbarObserver.disconnect(); toolbarObserver = null; }
      if (imgResize) { imgResize.dispose(); imgResize = null; }
      try { if (vd && vd.destroy) vd.destroy(); } catch (e) { /* 已销毁 */ }
      if (root.parentNode) root.parentNode.removeChild(root);
    }
  };
  /* 工具栏「代码块」：Vditor 插完只留一个渲染态空块，光标还在正文里，用户得再点一次才进得去；
     这里插完直接把光标放进代码，语言默认纯文本 */
  trackVditorTheme(view);
  root.addEventListener("click", function(ev) {
    if (readOnly) return;
    const btn = ev.target && ev.target.closest ? ev.target.closest(".vditor-toolbar button[data-type='code']") : null;
    if (!btn) return;
    const el = contentEl();
    if (!el) return;
    const before = codeBlockSet(el);
    setTimeout(function() { enterFreshCodeBlock(el, before, vd); }, 0);
  }, true);
  /* 自定义工具条按钮（字号 / 颜色）：Vditor 会重建工具条，按钮丢了要补回来 */
  if (window.MutationObserver) {
    toolbarObserver = new MutationObserver(function() {
      if (!toolbarItems.length) return;
      vdEnsureToolbarItems(root, toolbarItems);
      if (toolbarListener) { try { toolbarListener(); } catch (e) { /* 同步失败不影响工具条 */ } }
    });
    const tb = root.querySelector(".vditor-toolbar");
    if (tb) toolbarObserver.observe(tb, { childList: true });
  }
  /* 图片拖拽改大小：编辑态才有把手（创建时已绑过的不再重复绑） */
  if (!readOnly && !imgResize) {
    imgResize = vdBindImageResize(root, contentEl, imgWidths, function() {
      if (opts.onDirty) opts.onDirty();
    });
  }
  return view;
}
