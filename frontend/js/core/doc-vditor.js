/* Vditor 4.0.1 适配层：只服务「新阅读」里的 Markdown。
   阅读态：wysiwyg 实例 + disabled()，正文就是最终排版；
   编辑态：同一个编辑器 enable()，工具栏只保留 Markdown 语义内的动作。
   评论高亮、查找 mark、标题锚点都是阅读层加的辅助节点，保存前从克隆 DOM 里剥掉，
   不写进 Markdown。 */
import { icon } from "./icons.js";
import { UI, esc } from "./ui.js";
import { openImageElementPreview } from "./att-preview.js";
import { htmlToMarkdownRich } from "../lib/doc-markdown.js";
import { CODE_LANGS, normalizeCodeLang, codeLangName } from "./code-view.js";
import { TABLE_FILTER_OPS, tablePlainText, tableSortOrder, tableMatchText, tableFilterNeedsValue } from "./doc-table-ops.js";
import { avatarHTML } from "../lib/format.js";
import { companyColor, companyNameOf } from "../lib/company.js";
import { memberOrg } from "../lib/member-labels.js";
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
  "list", "ordered-list", "check", "outdent", "indent", "|",
  "quote", "line", "code", "inline-code", "|",
  "link", "table", "upload", "|",
  "undo", "redo"
];
/* Vditor 自带的图标是 ant 那套细灰线条，和全站图标不同源；
   工具条是 Vditor 生成的，只能按 data-type 换掉里面的 svg，换成 icons.js 的图标 */
const VD_TOOLBAR_ICONS = {
  headings: "heading", bold: "bold", italic: "italic", strike: "strike",
  list: "listUl", "ordered-list": "listOl", check: "todo",
  outdent: "outdent", indent: "indent",
  quote: "quote", line: "hr", code: "codeBlock", "inline-code": "codeInline",
  link: "link", table: "table", upload: "image",
  undo: "undo", redo: "redo"
};
function vdApplyToolbarIcons(root) {
  const tb = root && root.querySelector(".vditor-toolbar");
  if (!tb) return;
  Object.keys(VD_TOOLBAR_ICONS).forEach(function(type) {
    /* 「上传图片」在 Vditor 里是 div 不是 button，其余都是 button */
    const btn = tb.querySelector('[data-type="' + type + '"]');
    if (!btn) return;
    const old = btn.querySelector("svg");
    if (!old) return;
    const name = VD_TOOLBAR_ICONS[type];
    if (old.getAttribute("data-hg-icon") === name) return;
    const holder = document.createElement("span");
    holder.innerHTML = icon(name, 16);
    const svg = holder.firstElementChild;
    if (!svg) return;
    svg.setAttribute("data-hg-icon", name);
    /* 只换 svg，按钮里的其余节点（标题下拉箭头等）留着 */
    old.parentNode.replaceChild(svg, old);
  });
}
/* 工具条按钮的悬浮说明改走全站的 data-tip 提示条：
   Vditor 自带的 tooltip 贴在按钮正上方，工具条要横向滚动（overflow 会裁掉提示），
   裁剩的一小截就变成一条横线加一个三角，压在按钮头上 */
function vdWireToolbarTips(root) {
  const tb = root && root.querySelector(".vditor-toolbar");
  if (!tb) return;
  tb.querySelectorAll(".vditor-toolbar__item button, .vditor-toolbar__item [data-type]").forEach(function(btn) {
    if (btn.getAttribute("data-hg-tip")) return;
    const label = btn.getAttribute("aria-label") || btn.getAttribute("title") || "";
    /* Vditor 的 aria-label 形如「粗体 <⌘B>」，提示条里把尖括号去掉 */
    const tip = label.replace(/\s*<([^>]*)>\s*$/, " $1").trim();
    if (!tip) return;
    btn.setAttribute("data-tip", tip);
    btn.setAttribute("data-hg-tip", "1");
  });
  UI.wireTooltips(tb);
}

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
      /* 图片题注是显示层辅助文字（真实题注在图片 title 属性里），不计入正文偏移 */
      if (n.parentNode && n.parentNode.closest && n.parentNode.closest("[data-hg-cap]")) {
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
  /* 原生加粗等命令会在选区边缘留下空文本节点；它不占正文长度，按相邻文字定位 */
  if (node && node.nodeType === 3 && !node.nodeValue) {
    let at = -1;
    for (let i = 0; i < nodes.length; i++) {
      const relation = node.compareDocumentPosition(nodes[i].node);
      if (relation & Node.DOCUMENT_POSITION_FOLLOWING) return nodes[i].start;
      if (relation & Node.DOCUMENT_POSITION_PRECEDING) at = nodes[i].start + nodes[i].text.length;
    }
    return at;
  }
  return -1;
}
/* 三击整段等原生选区会把端点落在元素容器（块/根）的子节点边界上，不是文本节点 */
function offsetAtElementBoundary(nodes, container, offset, side) {
  if (!container || container.nodeType !== 1) return -1;
  const off = Math.min(Math.max(offset || 0, 0), container.childNodes.length);
  const child = container.childNodes[off] || null;
  const isBefore = function(textNode) {
    if (container.contains(textNode)) {
      if (!child) return true;
      let cur = textNode;
      while (cur && cur.parentNode !== container) cur = cur.parentNode;
      if (!cur) return false;
      return Array.prototype.indexOf.call(container.childNodes, cur) < off;
    }
    const rel = textNode.compareDocumentPosition(container);
    return !!(rel & Node.DOCUMENT_POSITION_FOLLOWING);
  };
  let pos = 0;
  for (let i = 0; i < nodes.length; i++) {
    const before = isBefore(nodes[i].node);
    if (side === "start") {
      if (!before) return nodes[i].start;
      pos = nodes[i].start + nodes[i].text.length;
    } else if (before) {
      pos = nodes[i].start + nodes[i].text.length;
    }
  }
  return pos;
}

function pointAt(nodes, offset, preferPrevious) {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const end = n.start + n.text.length;
    if (offset < end) return { node: n.node, offset: offset - n.start };
    /* 恰好落在节点末尾：取下一节点开头，否则「列表后的段落」会从上一行末尾起算，
       选区跨块，输入时把后一段并进列表项 */
    if (offset === end) {
      const next = nodes[i + 1];
      return next && !preferPrevious
        ? { node: next.node, offset: 0 }
        : { node: n.node, offset: n.text.length };
    }
  }
  const last = nodes[nodes.length - 1];
  return last ? { node: last.node, offset: last.text.length } : null;
}

function rangeAt(nodes, start, end, preferPrevious) {
  const prev = start === end ? !!preferPrevious : false;
  const a = pointAt(nodes, start, prev);
  const b = start === end ? pointAt(nodes, end, prev) : pointAt(nodes, end, true);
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
    const content = joinedText(textNodes(h)).replace(/\s+/g, " ").trim();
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
  /* 图片题注是显示层（data-hg-cap），不参与正文序列化 */
  clone.querySelectorAll("[data-hg-cap]").forEach(function(el) { el.remove(); });
  clone.querySelectorAll("mark.rrd-hl,mark.rrd-find,mark.rrd-sel-flash,.vditor-comment").forEach(function(el) {
    const parent = el.parentNode;
    if (!parent) return;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    parent.removeChild(el);
  });
  clone.querySelectorAll("[contenteditable]").forEach(function(el) { el.removeAttribute("contenteditable"); });
  vdTableCleanClone(clone);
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

/* 只读态 Vditor 不禁用任务勾选：置 disabled，避免“点了有变化却存不上”的假状态 */
function vdSetTaskInputsDisabled(scope, disabled) {
  if (!scope || !scope.querySelectorAll) return;
  scope.querySelectorAll('li.vditor-task input[type="checkbox"]').forEach(function(box) {
    box.disabled = !!disabled;
    if (disabled) box.setAttribute("aria-disabled", "true");
    else box.removeAttribute("aria-disabled");
    const li = box.closest ? box.closest("li.vditor-task") : null;
    if (!li) return;
    if (disabled) li.setAttribute("title", "进入编辑后可勾选");
    else if (li.getAttribute("title") === "进入编辑后可勾选") li.removeAttribute("title");
  });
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

/* ---------- 代码块标题栏（语雀口径）----------
   代码块自带一条标题栏：折叠 + 「代码块」 + 语言下拉 + 复制 + 更多。
   标题栏是外挂浮层：Vditor 会把正文元素序列化回 Markdown，往正文里塞节点会污染存储，
   所以标题栏挂在 body 上，块顶用 CSS 预留一条标题栏的高度。
   语言落在 <code class="language-xx"> 上：和 Vditor 自带的语言输入写的是同一处，
   Markdown 往返、导出与阅读态拿到的都是同一个值。 */
const VD_CODE_BAR_H = 34;
const VD_CODE_STYLE_KEY = "hg.docCodeStyle.v1.";
const VD_CODE_SIZES = [{ v: "sm", label: "小" }, { v: "md", label: "中" }, { v: "lg", label: "大" }];
const VD_CODE_TABS = [{ v: "2", label: "2 空格" }, { v: "4", label: "4 空格" }, { v: "8", label: "8 空格" }];

function vdCodeBlockOf(node, el) {
  let n = node;
  while (n && n !== el) {
    if (n.nodeType === 1 && n.classList && n.classList.contains("vditor-wysiwyg__block")
      && n.getAttribute("data-type") === "code-block") return n;
    n = n.parentNode;
  }
  return null;
}
function vdCodeLangOf(block) {
  if (!block) return "";
  const code = block.querySelector("pre.vditor-wysiwyg__pre > code");
  const m = String(code ? code.className : "").match(/(?:^|\s)language-([A-Za-z0-9_+#.-]+)/);
  return m ? m[1].toLowerCase() : "";
}
/* 预览里存的是高亮后的旧副本：源码换了语言要跟着同步，否则切出代码块还是旧配色 */
function vdCodePreviewSync(block) {
  const src = block.querySelector("pre.vditor-wysiwyg__pre");
  const preview = block.querySelector("pre.vditor-wysiwyg__preview");
  if (!src || !preview) return;
  preview.innerHTML = src.innerHTML;
  const code = preview.querySelector("code");
  if (code && window.hljs && typeof window.hljs.highlightElement === "function") {
    try { window.hljs.highlightElement(code); } catch (e) { /* 高亮失败不影响语言本身 */ }
  }
}
function vdCodeTextOf(block) {
  const code = block ? block.querySelector("pre.vditor-wysiwyg__pre > code") : null;
  return code ? String(code.textContent || "") : "";
}
/* 正文缩放：标题栏挂在 body 上，不跟着正文一起缩，按缩放系数自己放大。
   祖先上的 CSS zoom 不会体现在元素自己的 computed zoom 里，只能按包围盒与布局宽度的比值反推 */
function vdCodeZoomOf(el) {
  try {
    const rw = el.getBoundingClientRect ? el.getBoundingClientRect().width : 0;
    const ow = el.offsetWidth;
    if (rw > 0 && ow > 0) {
      const ratio = rw / ow;
      if (ratio > 0.1 && ratio < 5) return Math.abs(ratio - 1) < 0.005 ? 1 : Math.round(ratio * 1000) / 1000;
    }
    let z = 1;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const zz = parseFloat(getComputedStyle(n).zoom);
      if (zz > 0) z *= zz;
    }
    return z > 0 ? Math.round(z * 1000) / 1000 : 1;
  } catch (e) { return 1; }
}
/* 标题栏只跟着「真正露出来」的正文走：预热副本 / 换装前不可见的画布不画；
   代码块顶被吸顶工具栏盖住时也收掉，别浮在工具栏上 */
function vdCodeBarBlockVisible(block) {
  const mount = block.closest ? block.closest(".rrd-inline-mount") : null;
  if (mount && (!mount.classList.contains("is-ready") || mount.classList.contains("rrd-warm"))) return false;
  const sticky = document.getElementById("rrdBar");
  if (sticky && !sticky.hidden) {
    try {
      const cs = getComputedStyle(sticky);
      if (cs.display !== "none" && cs.visibility !== "hidden") {
        const sr = sticky.getBoundingClientRect();
        if (sr.height > 0 && sr.bottom > 0) {
          const br = block.getBoundingClientRect();
          if (br.top < sr.bottom - 0.5) return false;
        }
      }
    } catch (e) { /* 量不到就不按遮挡处理 */ }
  }
  return true;
}
/* 代码块样式：字号 / 缩进宽度 / 自动换行。Markdown 存不下块级样式，
   做成文档级并落在本机（按文档 id），重开还在。 */
function vdCodeStyleLoad(docId) {
  const def = { size: "md", tab: "4", wrap: true };
  if (!docId) return def;
  try {
    const raw = localStorage.getItem(VD_CODE_STYLE_KEY + docId);
    if (!raw) return def;
    const o = JSON.parse(raw) || {};
    return {
      size: VD_CODE_SIZES.some(function(s) { return s.v === o.size; }) ? o.size : def.size,
      tab: VD_CODE_TABS.some(function(t) { return t.v === o.tab; }) ? o.tab : def.tab,
      wrap: o.wrap !== false
    };
  } catch (e) { return def; }
}
function vdCodeStyleSave(docId, style) {
  if (!docId) return;
  try { localStorage.setItem(VD_CODE_STYLE_KEY + docId, JSON.stringify(style)); } catch (e) { /* 隐私模式忽略 */ }
}

/* 代码块标题栏：每个代码块一条，浮在块顶；语言下拉 / 复制 / 更多都在这条栏上 */
function vdBindCodeBar(root, getEl, canEdit, onChange, opt) {
  opt = opt || {};
  const style = vdCodeStyleLoad(opt.docId);
  const bars = new Map();
  const collapsed = new WeakSet();
  let langMenu = null, moreMenu = null, subMenu = null;
  let rafId = 0, observer = null, bodyObserver = null, attrObserver = null, resizeObserver = null;

  function applyStyle() {
    root.setAttribute("data-hg-code-size", style.size);
    root.setAttribute("data-hg-code-tab", style.tab);
    root.setAttribute("data-hg-code-wrap", style.wrap ? "1" : "0");
  }
  function saveStyle() { vdCodeStyleSave(opt.docId, style); }
  applyStyle();

  function closeLangMenu() {
    if (langMenu && langMenu.parentNode) langMenu.parentNode.removeChild(langMenu);
    langMenu = null;
  }
  function closeMore() {
    if (subMenu && subMenu.parentNode) subMenu.parentNode.removeChild(subMenu);
    subMenu = null;
    if (moreMenu && moreMenu.parentNode) moreMenu.parentNode.removeChild(moreMenu);
    moreMenu = null;
  }

  function applyLang(block, value) {
    const code = block.querySelector("pre.vditor-wysiwyg__pre > code");
    if (!code) return;
    const v = normalizeCodeLang(value);
    code.className = v ? "language-" + v : "";
    vdCodePreviewSync(block);
    if (onChange) onChange();
    sync();
    UI.toast(v ? ("代码块语言：" + codeLangName(v)) : "代码块已改为纯文本", "fs");
  }

  /* 语言表：沿用沙漏已有的一套（112 项全量、顶部搜索、当前语言打勾） */
  function openLangMenu(anchor, block) {
    closeLangMenu();
    closeMore();
    const cur = vdCodeLangOf(block);
    const menu = document.createElement("div");
    menu.className = "menu req-code-lang-menu hg-vd-code-menu";
    menu.setAttribute("role", "menu");
    menu.innerHTML = '<div class="menu-title">代码块语言</div>'
      + '<label class="req-code-search"><span class="req-code-search-ic">' + icon("search", 13) + '</span>'
      + '<input type="text" placeholder="搜索语言" aria-label="搜索语言" autocomplete="off"></label>'
      + '<div class="req-code-list" role="presentation"></div>';
    const listEl = menu.querySelector(".req-code-list");
    const inputEl = menu.querySelector("input");
    function render(filter) {
      const f = String(filter || "").trim().toLowerCase();
      const rows = CODE_LANGS.filter(function(l) {
        return !f || l.name.toLowerCase().indexOf(f) >= 0 || l.v.indexOf(f) >= 0;
      });
      listEl.innerHTML = rows.length ? rows.map(function(l) {
        const on = l.v === cur;
        return '<button type="button" class="menu-item' + (on ? " on" : "") + '" role="menuitemradio"'
          + ' aria-checked="' + (on ? "true" : "false") + '" data-vd-lang="' + l.v + '">'
          + '<span>' + l.name + '</span>' + (on ? icon("check", 12) : "") + '</button>';
      }).join("") : '<div class="req-code-empty">没有匹配的语言</div>';
    }
    render("");
    document.body.appendChild(menu);
    langMenu = menu;
    menu.style.position = "fixed";
    const w = menu.offsetWidth || 228, h = menu.offsetHeight || 320;
    menu.style.left = Math.max(8, Math.min(anchor.left, window.innerWidth - w - 8)) + "px";
    menu.style.top = Math.max(8, Math.min(anchor.bottom + 4, window.innerHeight - h - 8)) + "px";
    menu.style.zIndex = "150";
    const onEl = listEl.querySelector(".menu-item.on");
    if (onEl) {
      const lr = listEl.getBoundingClientRect(), rr = onEl.getBoundingClientRect();
      if (rr.top < lr.top || rr.bottom > lr.bottom) listEl.scrollTop += Math.round(rr.top - lr.top - 8);
    }
    inputEl.addEventListener("input", function() { render(inputEl.value); });
    inputEl.addEventListener("keydown", function(e) {
      if (e.key === "Escape") { e.preventDefault(); closeLangMenu(); }
      else if (e.key === "Enter") {
        e.preventDefault();
        const first = listEl.querySelector(".menu-item");
        if (first) first.click();
      }
    });
    menu.addEventListener("mousedown", function(e) { e.preventDefault(); });
    menu.addEventListener("click", function(e) {
      const b = e.target.closest("[data-vd-lang]");
      if (!b) return;
      applyLang(block, b.getAttribute("data-vd-lang"));
      closeLangMenu();
    });
    setTimeout(function() { try { inputEl.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ } }, 0);
  }

  function sizeLabel() {
    const s = VD_CODE_SIZES.filter(function(x) { return x.v === style.size; })[0];
    return s ? s.label : "中";
  }
  function tabLabel() {
    const t = VD_CODE_TABS.filter(function(x) { return x.v === style.tab; })[0];
    return t ? t.label : "4 空格";
  }
  function moreRows() {
    return '<button type="button" class="menu-item hg-vd-cbar-row" data-cb-sub="size"><span>字号</span>'
      + '<span class="hg-vd-cbar-val">' + sizeLabel() + icon("caretDown", 12) + '</span></button>'
      + '<button type="button" class="menu-item hg-vd-cbar-row" data-cb-sub="tab"><span>缩进宽度</span>'
      + '<span class="hg-vd-cbar-val">' + tabLabel() + icon("caretDown", 12) + '</span></button>'
      + '<div class="menu-sep"></div>'
      + '<button type="button" class="menu-item hg-vd-cbar-row" data-cb-toggle="wrap"><span>自动换行</span>'
      + '<span class="hg-vd-cbar-sw' + (style.wrap ? " on" : "") + '"></span></button>'
      + '<div class="menu-sep"></div>'
      + '<button type="button" class="menu-item hg-vd-cbar-row" data-cb-reset="1"><span>恢复默认</span></button>'
      + '<div class="menu-note">作用于本文所有代码块</div>';
  }
  function openMoreMenu(anchor) {
    closeMore();
    closeLangMenu();
    const menu = document.createElement("div");
    menu.className = "menu hg-vd-cbar-more";
    menu.setAttribute("role", "menu");
    menu.innerHTML = '<div class="menu-title">代码块样式</div>' + moreRows();
    document.body.appendChild(menu);
    moreMenu = menu;
    menu.style.position = "fixed";
    const w = menu.offsetWidth || 210, h = menu.offsetHeight || 220;
    menu.style.left = Math.max(8, Math.min(anchor.right - w, window.innerWidth - w - 8)) + "px";
    menu.style.top = Math.max(8, Math.min(anchor.bottom + 4, window.innerHeight - h - 8)) + "px";
    menu.style.zIndex = "150";
    menu.addEventListener("mousedown", function(e) { e.preventDefault(); });
    menu.addEventListener("click", onMoreClick);
  }
  function onMoreClick(e) {
    const sub = e.target.closest("[data-cb-sub]");
    if (sub) { openSub(sub.getAttribute("data-cb-sub"), sub.getBoundingClientRect()); return; }
    if (e.target.closest("[data-cb-toggle]")) {
      style.wrap = !style.wrap;
      applyStyle();
      saveStyle();
      refreshMore();
      return;
    }
    if (e.target.closest("[data-cb-reset]")) {
      style.size = "md"; style.tab = "4"; style.wrap = true;
      applyStyle();
      saveStyle();
      refreshMore();
      UI.toast("代码块样式已恢复默认", "fs");
      closeMore();
    }
  }
  function refreshMore() {
    if (!moreMenu) return;
    moreMenu.innerHTML = '<div class="menu-title">代码块样式</div>' + moreRows();
  }
  function openSub(kind, rowRect) {
    if (subMenu && subMenu.parentNode) subMenu.parentNode.removeChild(subMenu);
    subMenu = null;
    const items = kind === "size" ? VD_CODE_SIZES : VD_CODE_TABS;
    const cur = kind === "size" ? style.size : style.tab;
    const sub = document.createElement("div");
    sub.className = "menu hg-vd-cbar-sub";
    sub.setAttribute("role", "menu");
    sub.innerHTML = items.map(function(it) {
      const on = it.v === cur;
      return '<button type="button" class="menu-item' + (on ? " on" : "") + '" role="menuitemradio"'
        + ' aria-checked="' + (on ? "true" : "false") + '" data-cb-val="' + it.v + '">'
        + '<span>' + it.label + '</span>' + (on ? icon("check", 12) : "") + '</button>';
    }).join("");
    document.body.appendChild(sub);
    subMenu = sub;
    sub.style.position = "fixed";
    const w = sub.offsetWidth || 150, h = sub.offsetHeight || 120;
    let left = rowRect.left - w - 4;
    if (left < 8) left = Math.min(rowRect.right + 4, window.innerWidth - w - 8);
    sub.style.left = Math.max(8, left) + "px";
    sub.style.top = Math.max(8, Math.min(rowRect.top - 4, window.innerHeight - h - 8)) + "px";
    sub.style.zIndex = "151";
    sub.addEventListener("mousedown", function(e) { e.preventDefault(); });
    sub.addEventListener("click", function(e) {
      const b = e.target.closest("[data-cb-val]");
      if (!b) return;
      const v = b.getAttribute("data-cb-val");
      if (kind === "size") style.size = v; else style.tab = v;
      applyStyle();
      saveStyle();
      closeMore();
      UI.toast("代码块样式已更新", "fs");
    });
  }

  /* 折叠：只影响当前显示，不落库 */
  function caretOut(block) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (!block.contains(range.startContainer) && !block.contains(range.endContainer)) return;
    const host = block.previousElementSibling || block.parentNode;
    if (!host) return;
    try {
      const r = document.createRange();
      r.selectNodeContents(host);
      r.collapse(false);
      sel.removeAllRanges();
      sel.addRange(r);
    } catch (e) { /* 光标挪不动就算了，不影响折叠 */ }
  }
  function toggleCollapse(block) {
    if (collapsed.has(block)) {
      collapsed.delete(block);
      block.classList.remove("hg-vd-code-collapsed");
    } else {
      collapsed.add(block);
      block.classList.add("hg-vd-code-collapsed");
      caretOut(block);
    }
    sync();
  }
  function copyCode(block) {
    const text = vdCodeTextOf(block);
    if (!text.trim()) { UI.toast("代码块是空的，没有可复制的内容", "warn"); return; }
    UI.copyText(text, "代码已复制");
  }

  function barOf(block) {
    let rec = bars.get(block);
    if (rec) return rec;
    const el = document.createElement("div");
    el.className = "hg-vd-cbar";
    el.innerHTML =
      '<button type="button" class="hg-vd-cbar-fold" aria-label="折叠代码块" title="折叠代码块">' + icon("down", 12) + '</button>'
      + '<span class="hg-vd-cbar-name">代码块</span>'
      + '<button type="button" class="hg-vd-cbar-lang" aria-haspopup="menu" aria-expanded="false">'
      + '<span class="hg-vd-cbar-lang-name"></span>' + icon("caretDown", 12) + '</button>'
      + '<span class="hg-vd-cbar-tools"><span class="hg-vd-cbar-sep"></span>'
      + '<button type="button" class="hg-vd-cbar-btn" data-cb-act="copy" aria-label="复制代码" title="复制代码">' + icon("copy", 14) + '</button>'
      + '<button type="button" class="hg-vd-cbar-btn" data-cb-act="more" aria-label="更多" title="更多">' + icon("more", 14) + '</button>'
      + '</span>';
    document.body.appendChild(el);
    /* 悬停块手柄认领用：标题栏挂在 body 上，不在正文 DOM 里 */
    el.__hgBlock = block;
    rec = {
      el: el,
      langBtn: el.querySelector(".hg-vd-cbar-lang"),
      langName: el.querySelector(".hg-vd-cbar-lang-name"),
      moreBtn: el.querySelector('[data-cb-act="more"]')
    };
    bars.set(block, rec);
    /* 按下不让编辑器失焦：光标留在块里，关掉语言表还能接着写 */
    el.addEventListener("mousedown", function(e) { e.preventDefault(); });
    el.addEventListener("click", function(e) {
      if (e.target.closest(".hg-vd-cbar-fold")) { toggleCollapse(block); return; }
      const langBtn = e.target.closest(".hg-vd-cbar-lang");
      if (langBtn) {
        if (!canEdit()) return;
        const r = langBtn.getBoundingClientRect();
        openLangMenu({ left: r.left, bottom: r.bottom }, block);
        return;
      }
      const act = e.target.closest("[data-cb-act]");
      if (!act) return;
      if (act.getAttribute("data-cb-act") === "copy") { copyCode(block); return; }
      if (!canEdit()) return;
      const r = act.getBoundingClientRect();
      openMoreMenu({ right: r.right, bottom: r.bottom });
    });
    return rec;
  }

  function sync() {
    const el = getEl();
    if (!el) {
      bars.forEach(function(rec) { if (rec.el.parentNode) rec.el.parentNode.removeChild(rec.el); });
      bars.clear();
      return;
    }
    const zoom = vdCodeZoomOf(el);
    const blocks = Array.prototype.slice.call(el.querySelectorAll('.vditor-wysiwyg__block[data-type="code-block"]'));
    const seen = new Set();
    blocks.forEach(function(block) {
      seen.add(block);
      const rec = barOf(block);
      const rect = block.getBoundingClientRect();
      const on = rect.width > 0 && rect.bottom > 0 && rect.top < window.innerHeight
        && vdCodeBarBlockVisible(block);
      rec.el.hidden = !on;
      if (!on) return;
      rec.el.style.left = Math.round(rect.left) + "px";
      rec.el.style.top = Math.round(rect.top) + "px";
      rec.el.style.width = Math.round(rect.width / zoom) + "px";
      rec.el.style.transform = zoom === 1 ? "" : "scale(" + zoom + ")";
      const name = codeLangName(vdCodeLangOf(block));
      if (rec.langName.textContent !== name) rec.langName.textContent = name;
      const editable = canEdit();
      rec.langBtn.disabled = !editable;
      rec.langBtn.classList.toggle("is-static", !editable);
      rec.moreBtn.hidden = !editable;
      rec.el.classList.toggle("is-collapsed", collapsed.has(block));
    });
    /* Vditor 重绘后旧块已经不在正文里：把它的标题栏收掉 */
    bars.forEach(function(rec, block) {
      if (seen.has(block)) return;
      if (rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
      bars.delete(block);
    });
  }
  function scheduleSync() {
    if (rafId) return;
    rafId = requestAnimationFrame(function() { rafId = 0; sync(); });
  }
  function onKey(e) {
    if (e.key !== "Escape") return;
    if (langMenu) closeLangMenu();
    else if (moreMenu) closeMore();
  }
  function onDown(e) {
    /* 点别处收起浮层：语言表与「更多」各管各的，标题栏上的按钮只关另一个 */
    if (!langMenu || !langMenu.contains(e.target)) closeLangMenu();
    if ((!moreMenu || !moreMenu.contains(e.target)) && (!subMenu || !subMenu.contains(e.target))) closeMore();
  }

  document.addEventListener("keydown", onKey);
  document.addEventListener("mousedown", onDown, true);
  document.addEventListener("selectionchange", scheduleSync);
  window.addEventListener("resize", scheduleSync);
  window.addEventListener("scroll", scheduleSync, true);
  if (window.MutationObserver) {
    const cel = getEl();
    if (cel) {
      observer = new MutationObserver(scheduleSync);
      observer.observe(cel, { childList: true, subtree: true });
    }
    /* 正文外的东西（标题、目录、AI 提示条）晚一步插进来会把代码块整体挪位，
       自身尺寸未必变：盯住整页新增/移除，以及外层容器与换装容器的 class/style */
    bodyObserver = new MutationObserver(scheduleSync);
    bodyObserver.observe(document.body, { childList: true, subtree: true });
    if (cel) {
      attrObserver = new MutationObserver(scheduleSync);
      let n = cel;
      while (n && n.nodeType === 1) {
        attrObserver.observe(n, { attributes: true, attributeFilter: ["class", "style", "hidden"] });
        n = n.parentElement;
      }
    }
  }
  if (window.ResizeObserver) {
    resizeObserver = new ResizeObserver(scheduleSync);
    const cel = getEl();
    let node = cel;
    while (node && node.nodeType === 1) {
      resizeObserver.observe(node);
      node = node.parentElement;
    }
    if (document.documentElement) resizeObserver.observe(document.documentElement);
  }

  return {
    sync: sync,
    dispose: function() {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("selectionchange", scheduleSync);
      window.removeEventListener("resize", scheduleSync);
      window.removeEventListener("scroll", scheduleSync, true);
      if (observer) { observer.disconnect(); observer = null; }
      if (bodyObserver) { bodyObserver.disconnect(); bodyObserver = null; }
      if (attrObserver) { attrObserver.disconnect(); attrObserver = null; }
      if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null; }
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      closeLangMenu();
      closeMore();
      bars.forEach(function(rec) { if (rec.el.parentNode) rec.el.parentNode.removeChild(rec.el); });
      bars.clear();
    }
  };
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
/* 导出前把图片对齐 / 题注 / 宽度整理成后端能识别的 HTML：
   题注（title）落成图片段落后的一段小字；对齐由 p 的 text-align 承载（Word / PDF 都按段落对齐画）；
   裸 <img> 包成独立段落，避免对齐样式丢掉 */
function exportImages(root) {
  if (!root) return;
  const imgs = Array.prototype.slice.call(root.querySelectorAll("img"));
  imgs.forEach(function(img) {
    const caption = String(img.getAttribute("title") || img.getAttribute("data-hg-caption") || "")
      .replace(/\s+/g, " ").trim();
    const align = vdImgAlignNorm(img.getAttribute("data-hg-align") || img.getAttribute("align"));
    img.removeAttribute("align");
    img.removeAttribute("data-hg-align");
    img.removeAttribute("data-hg-caption");
    img.removeAttribute("title");
    if (img.hasAttribute("data-size")) img.removeAttribute("data-size");
    let p = null;
    try { p = img.closest("p"); } catch (e) { p = null; }
    const parent = img.parentNode;
    if (!p && (parent === root || (img.parentElement && img.parentElement.tagName === "DIV" && img.parentElement.parentNode === root))) {
      p = document.createElement("p");
      if (parent === root) {
        parent.insertBefore(p, img);
        p.appendChild(img);
      } else {
        parent.parentNode.insertBefore(p, parent.nextSibling);
        p.appendChild(img);
      }
    }
    if (p && align) p.style.textAlign = align;
    if (caption && p && p.parentNode) {
      const cp = document.createElement("p");
      cp.setAttribute("style", "text-align:" + (align || "left")
        + ";font-size:13px;color:#6b7280;margin-top:4px;line-height:1.5;");
      cp.textContent = caption;
      p.parentNode.insertBefore(cp, p.nextSibling);
    }
  });
}
function normalizeExportHtml(html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = String(html || "");
  const root = tpl.content;
  if (!root) return "";
  exportCallouts(root);
  exportTaskLists(root);
  exportImages(root);
  /* 直接序列化 template 内容：挪进游离 div 会让带相对 /api 地址的 img 发起请求 */
  return tpl.innerHTML;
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
    /* 样式值里不能出现双引号：芯片与显示层的属性都按双引号包着 style */
    if (v) parts.push(k + ":" + String(v).replace(/"/g, "'"));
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
      if (run.props && run.props.color) styled.setAttribute("data-hg-color", "1");
      else styled.removeAttribute("data-hg-color");
      return;
    }
    const span = document.createElement("span");
    span.setAttribute("data-hg-style", "1");
    if (run.props && run.props.color) span.setAttribute("data-hg-color", "1");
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
function vdChipSafeImgSrc(v) {
  const s = String(v == null ? "" : v).trim();
  if (!s) return "";
  const compact = s.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  if (/^(?:javascript|vbscript|file):/.test(compact)) return "";
  if (/^data:/.test(compact)) return /^data:image\/(?:png|jpe?g|gif|webp)[;,]/.test(compact) ? s : "";
  if (/^[a-z][a-z0-9+.-]*:/.test(compact) && !/^https?:/.test(compact) && !/^blob:/.test(compact)) return "";
  return s;
}
/* Lute 把握有宽高的 <img> 与 <br> 当行内 HTML 芯片（事实层）藏起来：芯片只用来保存源码，
   显示层看不到图片和换行。这里把这类芯片还原成真实元素，后续样式层 / 图片元数据照常接管 */
function vdRestoreHtmlInlineChips(root) {
  if (!root) return 0;
  let n = 0;
  Array.prototype.forEach.call(root.querySelectorAll(VD_CHIP), function(chip) {
    /* 编辑正文本身是 pre.vditor-reset；只跳过代码块 / 预览块里的 pre */
    if (!chip.parentNode || (chip.closest && chip.closest(".vditor-wysiwyg__block, pre:not(.vditor-reset)"))) return;
    const t = vdChipText(chip);
    if (!t || t.charAt(0) !== "<") return;
    if (/^<br\s*\/?>$/i.test(t)) {
      chip.parentNode.replaceChild(document.createElement("br"), chip);
      n++;
      return;
    }
    if (!/^<img\b/i.test(t)) return;
    let img = null;
    try {
      const parsed = new DOMParser().parseFromString(t, "text/html");
      const body = parsed.body;
      if (body && body.children.length === 1 && body.firstElementChild.tagName === "IMG") {
        img = body.firstElementChild;
      }
    } catch (e) { img = null; }
    if (!img) return;
    const src = vdChipSafeImgSrc(img.getAttribute("src") || "");
    if (!src) return;
    const out = document.createElement("img");
    out.setAttribute("src", src);
    if (img.hasAttribute("alt")) out.setAttribute("alt", img.getAttribute("alt"));
    const title = img.getAttribute("title");
    if (title) out.setAttribute("title", title);
    ["width", "height"].forEach(function(name) {
      const raw = String(img.getAttribute(name) || "").trim();
      const m = /^(\d{1,5})(?:px)?$/i.exec(raw);
      if (m && parseInt(m[1], 10) > 0) out.setAttribute(name, m[1]);
    });
    chip.parentNode.replaceChild(out, chip);
    n++;
  });
  return n;
}
/* 粘贴走 insertMD：Lute 在行内上下文里不会把 <span style> 转成芯片，
   而序列化只认芯片，保存后样式会丢。粘贴完把裸样式 span 补成芯片对，
   与 setValue / 正常输入落到同一套事实层。 */
function vdAdoptRawStyleSpans(root) {
  if (!root) return 0;
  const spans = Array.prototype.slice.call(root.querySelectorAll("span[style]:not([data-hg-style])"));
  let n = 0;
  spans.forEach(function(span) {
    /* 编辑器正文根节点本身就是 <pre class="vditor-reset">，不能按 closest("pre") 判代码块 */
    if (span.closest('.vditor-wysiwyg__block[data-type="code-block"], pre.vditor-wysiwyg__pre, pre.vditor-wysiwyg__preview')) return;
    const props = vdParseProps('<span style="' + String(span.getAttribute("style") || "") + '">');
    const style = vdStyleText(props || {});
    if (!style) return;
    const parent = span.parentNode;
    if (!parent) return;
    const open = vdMakeChip('<span style="' + style + '">');
    const close = vdMakeChip("</span>");
    parent.insertBefore(open, span);
    while (span.firstChild) parent.insertBefore(span.firstChild, span);
    parent.insertBefore(close, span);
    parent.removeChild(span);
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
  if (!block || block === root || !root.contains(block)) return null;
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

/* ---------- 顶层块：块手柄 / 块菜单的块识别、转换与光标恢复 ---------- */
function vdTopBlocks(el) {
  if (!el) return [];
  return Array.prototype.slice.call(el.children).filter(function(n) {
    if (!n || n.nodeType !== 1) return false;
    /* 图片题注是显示层节点，不参与块手柄 / 块操作 */
    if (n.hasAttribute("data-hg-cap")) return false;
    if (n.hasAttribute("data-block")) return true;
    return /^(P|H[1-6]|UL|OL|BLOCKQUOTE|PRE|TABLE|HR|DIV)$/.test(n.tagName);
  });
}
function vdTopBlockOf(el, node) {
  if (!el || !node) return null;
  let cur = node.nodeType === 1 ? node : node.parentElement;
  if (!cur || cur === el || !el.contains(cur)) return null;
  while (cur.parentNode && cur.parentNode !== el) cur = cur.parentNode;
  if (cur.parentNode !== el) return null;
  return cur;
}
function vdDirectLis(list) {
  return Array.prototype.slice.call(list ? list.children : []).filter(function(n) {
    return n.tagName === "LI";
  });
}
/* 表格 / 代码块 / 高亮块只认外壳，不参与「转为」；嵌套列表归到最外层列表块 */
function vdBlockKind(block) {
  if (!block || block.nodeType !== 1) return "";
  const tag = block.tagName;
  if (/^H[1-6]$/.test(tag)) return tag.toLowerCase();
  if (tag === "P") return "p";
  if (tag === "BLOCKQUOTE") return block.getAttribute("data-type") === "callout" ? "callout" : "quote";
  if (tag === "UL" || tag === "OL") {
    const lis = vdDirectLis(block);
    const allTask = lis.length && lis.every(function(li) { return li.classList.contains("vditor-task"); });
    if (allTask) return "todo";
    return tag === "UL" ? "ul" : "ol";
  }
  if (tag === "DIV") return block.getAttribute("data-type") || "block";
  if (tag === "TABLE") return "table";
  if (tag === "HR") return "hr";
  if (tag === "PRE") return "code";
  return tag.toLowerCase();
}
function vdBlockConvertTargets(kind) {
  if (kind === "p" || /^h[1-6]$/.test(kind) || kind === "quote") return ["p", "h1", "h2", "h3"];
  if (kind === "ul" || kind === "ol" || kind === "todo") return ["p", "ul", "ol", "todo"];
  return [];
}
function vdMakeEmptyBlock(tag) {
  const nb = document.createElement(tag || "p");
  nb.setAttribute("data-block", "0");
  if (tag && /^h[1-6]$/.test(tag)) nb.setAttribute("data-marker", "#");
  if (tag !== "hr") nb.innerHTML = "<br>";
  return nb;
}
/* 转为：正文 ↔ 标题 / 引用，列表 ↔ 正文 / 无序 / 有序 / 待办。
   只接受顶层块；表格 / 代码块 / 高亮块没有可转目标，返回 null */
function vdConvertBlock(block, target) {
  if (!block || !block.parentNode) return null;
  const parent = block.parentNode;
  const srcKind = vdBlockKind(block);
  const targets = vdBlockConvertTargets(srcKind);
  if (targets.indexOf(target) < 0) return null;
  if (target === srcKind) return block;
  /* 段落 / 标题 / 引用 -> 段落或标题 */
  if (srcKind === "p" || /^h[1-6]$/.test(srcKind) || srcKind === "quote") {
    let groups;
    if (srcKind === "quote") {
      const ps = Array.prototype.slice.call(block.children).filter(function(n) { return n.tagName === "P"; });
      groups = ps.length ? ps.map(function(p) { return Array.prototype.slice.call(p.childNodes); })
        : [Array.prototype.slice.call(block.childNodes)];
    } else {
      groups = [Array.prototype.slice.call(block.childNodes)];
    }
    const make = function(nodes) {
      const nb = document.createElement(target === "p" ? "p" : target);
      nb.setAttribute("data-block", "0");
      if (target !== "p") nb.setAttribute("data-marker", "#");
      nodes.forEach(function(n) { nb.appendChild(n); });
      if (!nb.childNodes.length) nb.innerHTML = "<br>";
      return nb;
    };
    if (srcKind === "quote") {
      /* 引用里按段落展开；列表等其他子块原样移到外面，避免转换丢内容 */
      let first = null;
      Array.prototype.slice.call(block.childNodes).forEach(function(n) {
        if (n.nodeType === 1 && n.tagName === "P") {
          const nb = make(Array.prototype.slice.call(n.childNodes));
          parent.insertBefore(nb, block);
          if (!first) first = nb;
        } else if (n.nodeType === 1) {
          parent.insertBefore(n, block);
          if (!first) first = n;
        } else if (n.nodeType === 3 && n.nodeValue.trim()) {
          const nb = make([n]);
          parent.insertBefore(nb, block);
          if (!first) first = nb;
        }
      });
      if (!first) {
        first = make([]);
        parent.insertBefore(first, block);
      }
      parent.removeChild(block);
      return first;
    }
    const nb = make(groups[0] || []);
    parent.replaceChild(nb, block);
    return nb;
  }
  /* 列表 -> 正文：每条顶层项拆成独立段落，嵌套子列表按原顺序跟在所属段落后面 */
  if ((srcKind === "ul" || srcKind === "ol" || srcKind === "todo") && target === "p") {
    const lis = vdDirectLis(block);
    if (!lis.length) {
      const nb = vdMakeEmptyBlock("p");
      parent.replaceChild(nb, block);
      return nb;
    }
    const after = block.nextSibling;
    let first = null;
    lis.forEach(function(li) {
      const p = document.createElement("p");
      p.setAttribute("data-block", "0");
      const nested = [];
      Array.prototype.slice.call(li.childNodes).forEach(function(n) {
        if (n.nodeType === 1 && (n.tagName === "UL" || n.tagName === "OL")) { nested.push(n); return; }
        if (n.nodeType === 1 && n.tagName === "INPUT" && String(n.getAttribute("type") || "").toLowerCase() === "checkbox") return;
        p.appendChild(n);
      });
      if (p.firstChild && p.firstChild.nodeType === 3 && /^ /.test(p.firstChild.nodeValue)) {
        p.firstChild.nodeValue = p.firstChild.nodeValue.replace(/^ /, "");
      }
      if (!p.childNodes.length) p.innerHTML = "<br>";
      parent.insertBefore(p, after);
      if (!first) first = p;
      nested.forEach(function(nl) { parent.insertBefore(nl, after); });
    });
    parent.removeChild(block);
    return first;
  }
  /* 列表之间互转：换外壳、直接子项打标记 / 增删待办勾选框，嵌套子列表保持不动 */
  if (srcKind === "ul" || srcKind === "ol" || srcKind === "todo") {
    const tag = target === "ol" ? "OL" : "UL";
    let list = block;
    if (list.tagName !== tag) {
      const nb = document.createElement(tag);
      Array.prototype.slice.call(list.attributes).forEach(function(a) { nb.setAttribute(a.name, a.value); });
      nb.setAttribute("data-marker", target === "ol" ? "1." : "-");
      while (list.firstChild) nb.appendChild(list.firstChild);
      parent.replaceChild(nb, list);
      list = nb;
    }
    vdDirectLis(list).forEach(function(li, idx) {
      const hadInput = Array.prototype.slice.call(li.children).some(function(c) {
        return c.tagName === "INPUT" && String(c.getAttribute("type") || "").toLowerCase() === "checkbox";
      });
      if (target !== "todo" && hadInput) {
        Array.prototype.slice.call(li.children).forEach(function(c) {
          if (!(c.tagName === "INPUT" && String(c.getAttribute("type") || "").toLowerCase() === "checkbox")) return;
          const next = c.nextSibling;
          li.removeChild(c);
          if (next && next.nodeType === 3 && /^ /.test(next.nodeValue)) next.nodeValue = next.nodeValue.replace(/^ /, "");
        });
      }
      li.setAttribute("data-marker", target === "ol" ? (idx + 1) + "." : "-");
      li.classList.toggle("vditor-task", target === "todo");
      if (target === "todo" && !hadInput) {
        const cb = document.createElement("input");
        cb.type = "checkbox";
        li.insertBefore(cb, li.firstChild);
        li.insertBefore(document.createTextNode(" "), cb.nextSibling);
      }
    });
    return list;
  }
  return null;
}
/* 选区快照：记下起止顶层块与块内相对偏移；块移动 / 转换 / 删除后按块元素重新落回去 */
function vdSelSnapshot(el) {
  if (!el) return null;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.commonAncestorContainer)) return null;
  const nodes = textNodes(el);
  const s = offsetAt(nodes, range.startContainer, range.startOffset);
  const e = offsetAt(nodes, range.endContainer, range.endOffset);
  if (s < 0 || e < 0) return null;
  let st = s, en = e;
  let sb = vdTopBlockOf(el, range.startContainer);
  let eb = vdTopBlockOf(el, range.endContainer);
  if (st > en) {
    const t = st; st = en; en = t;
    const b = sb; sb = eb; eb = b;
  }
  const sr = sb ? vdBlockRange(sb, nodes) : null;
  const er = eb ? vdBlockRange(eb, nodes) : null;
  return {
    startBlock: sb,
    endBlock: eb,
    startRel: sr && sr.start >= 0 ? st - sr.start : null,
    endRel: er && er.start >= 0 ? en - er.start : null,
    collapsed: range.collapsed
  };
}
function vdFocusCaretIn(el, block, rel, side) {
  if (!el || !block || !el.contains(block)) return false;
  try { if (el.focus) el.focus({ preventScroll: true }); } catch (e) { /* 焦点失败仍按选区恢复 */ }
  const nodes = textNodes(el);
  const r = vdBlockRange(block, nodes);
  if (r.start >= 0 && r.end >= r.start) {
    let at;
    if (typeof rel === "number") at = r.start + Math.max(0, Math.min(rel, r.end - r.start));
    else at = side === "start" ? r.start : r.end;
    const pt = pointAt(nodes, at);
    if (pt) {
      try {
        const range = document.createRange();
        range.setStart(pt.node, pt.offset);
        range.collapse(true);
        const s = window.getSelection();
        if (s) { s.removeAllRanges(); s.addRange(range); }
        return true;
      } catch (e) { /* 落到块内兜底 */ }
    }
  }
  try {
    const range = document.createRange();
    range.selectNodeContents(block);
    range.collapse(side !== "end");
    const s = window.getSelection();
    if (s) { s.removeAllRanges(); s.addRange(range); }
    return true;
  } catch (e) {
    return false;
  }
}
function vdRestoreSel(el, snap, fallbackBlock) {
  if (!el) return false;
  if (!snap) return fallbackBlock ? vdFocusCaretIn(el, fallbackBlock, null, "end") : false;
  const sb = snap.startBlock && el.contains(snap.startBlock) ? snap.startBlock : null;
  const eb = snap.endBlock && el.contains(snap.endBlock) ? snap.endBlock : null;
  if (!sb) return fallbackBlock ? vdFocusCaretIn(el, fallbackBlock, null, "end") : false;
  const nodes = textNodes(el);
  const sr = vdBlockRange(sb, nodes);
  if (sr.start < 0) return vdFocusCaretIn(el, sb, null, "start");
  const start = sr.start + Math.min(snap.startRel == null ? 0 : snap.startRel, Math.max(0, sr.end - sr.start));
  let end = start;
  if (!snap.collapsed && eb) {
    const er = vdBlockRange(eb, nodes);
    if (er.start >= 0) end = er.start + Math.min(snap.endRel == null ? 0 : snap.endRel, Math.max(0, er.end - er.start));
  }
  const range = rangeAt(nodes, Math.min(start, end), Math.max(start, end));
  if (!range) return false;
  try {
    const s = window.getSelection();
    if (s) { s.removeAllRanges(); s.addRange(range); }
    return true;
  } catch (e) {
    return false;
  }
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
  let cur = node;
  if (side === "start" && local === 0) {
    while (cur.parentNode && cur.parentNode !== block && block.contains(cur.parentNode) && cur.parentNode.firstChild === cur) {
      cur = cur.parentNode;
    }
    if (cur !== node && cur.parentNode === block) {
      return { node: block, offset: Array.prototype.indexOf.call(block.childNodes, cur) };
    }
    return { node: node, offset: local };
  }
  if (side === "end" && local === node.nodeValue.length) {
    while (cur.parentNode && cur.parentNode !== block && block.contains(cur.parentNode) && cur.parentNode.lastChild === cur) {
      cur = cur.parentNode;
    }
    if (cur !== node && cur.parentNode === block) {
      return { node: block, offset: Array.prototype.indexOf.call(block.childNodes, cur) + 1 };
    }
    return { node: node, offset: local };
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
  if (props && props.color) span.setAttribute("data-hg-color", "1");
  span.setAttribute("style", style);
  while (frag.firstChild) span.appendChild(frag.firstChild);
  out.appendChild(span);
  out.appendChild(vdMakeChip("</span>"));
}
function vdFragUseful(frag) {
  if (!frag || !frag.childNodes.length) return false;
  if (String(frag.textContent || "").replace(/\u200b/g, "")) return true;
  return !!frag.querySelector("img");
}
/* 只有 ZWSP 之类不可见占位节点时原样放回，别包成空样式芯片写进 Markdown */
function vdPlaceInto(out, frag, props) {
  if (!frag || !frag.childNodes.length) return;
  if (vdFragUseful(frag)) { vdWrapInto(out, frag, props); return; }
  while (frag.firstChild) out.appendChild(frag.firstChild);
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
  /* 从后往前逐组改；每组在摘取前先记下组尾之后的插入锚点。
     不能用注释占位：选区边界落在块级下标时 extractContents 会把占位节点一起摘走，
     插入点跟着跑进碎片里，重包时抛 HierarchyRequestError，已摘出的文字直接丢掉 */
  for (let i = plan.length - 1; i >= 0; i--) {
    const p = plan[i];
    const g = p.g;
    const tail = g.close || g.nodes[g.nodes.length - 1] || g.open || null;
    const anchor = tail && tail.parentNode === block ? tail.nextSibling : null;
    const base = g.props;
    const merged = Object.assign({}, base || {});
    if (prop === "*") {
      Object.keys(merged).forEach(function(k) { delete merged[k]; });
    } else if (value) {
      merged[prop] = value;
    } else {
      delete merged[prop];
    }
    /* Range 是活的，DOM 变了边界会自动跟着挪；组内先摘后段再摘前段 */
    p.after = vdExtractRange(p.afterR);
    p.sel = vdExtractRange(p.selR);
    p.before = vdExtractRange(p.beforeR);
    const out = document.createDocumentFragment();
    vdPlaceInto(out, p.before, base);
    vdPlaceInto(out, p.sel, merged);
    vdPlaceInto(out, p.after, base);
    if (g.open && g.open.parentNode) g.open.remove();
    if (g.close && g.close.parentNode) g.close.remove();
    if (!out.childNodes.length) continue;
    try {
      if (anchor && anchor.parentNode === block) block.insertBefore(out, anchor);
      else block.appendChild(out);
    } catch (e) {
      block.appendChild(out);
    }
  }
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
/* ---------- HTML 块（样式表格 / 分栏 / 折叠等）：只读预览，不让 Vditor 展开源码 ----------
   Vditor 把 html-block 当源码块：点击预览、方向键、段首退格都会把源码 pre 设成
   display:block 并把选区塞进源码，看起来就是表格变成一坨 HTML。这里统一把源码锁回隐藏，
   并把落进块里的光标移到块外相邻文字块；只读态只锁源码、不移动光标 */
const VD_HTML_BLOCK_SEL = '.vditor-wysiwyg__block[data-type="html-block"]';
const VD_HTML_BLOCK_CTRL_SEL = "a,input,select,textarea,button,label,summary,video,audio,iframe,embed,object";
function vdHtmlBlockSourcePre(block) {
  if (!block) return null;
  const kids = block.children;
  for (let i = 0; i < kids.length; i++) {
    const k = kids[i];
    if (k.tagName === "PRE" && !k.classList.contains("vditor-wysiwyg__preview")) return k;
  }
  return null;
}
function vdHtmlBlockPreview(block) {
  if (!block) return null;
  const kids = block.children;
  for (let i = 0; i < kids.length; i++) {
    const k = kids[i];
    if (k.tagName === "PRE" && k.classList.contains("vditor-wysiwyg__preview")) return k;
  }
  return null;
}
function vdHtmlBlockOf(node, root) {
  if (!node || !root) return null;
  const e = node.nodeType === 1 ? node : (node.parentElement || null);
  if (!e || e === root || !root.contains(e)) return null;
  const block = e.closest(VD_HTML_BLOCK_SEL);
  if (!block || block === root || !root.contains(block)) return null;
  return block;
}
function vdLockHtmlBlocks(root) {
  if (!root || !root.querySelectorAll) return;
  Array.prototype.forEach.call(root.querySelectorAll(VD_HTML_BLOCK_SEL), function(block) {
    const src = vdHtmlBlockSourcePre(block);
    if (src) {
      if (src.style.display !== "none") src.style.display = "none";
      if (src.getAttribute("contenteditable") !== "false") src.setAttribute("contenteditable", "false");
    }
    const preview = vdHtmlBlockPreview(block);
    if (preview && preview.getAttribute("contenteditable") !== "false") preview.setAttribute("contenteditable", "false");
  });
}
function vdHtmlBlockSelection(root) {
  if (!root) return null;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!r || !root.contains(r.commonAncestorContainer)) return null;
  const sb = vdHtmlBlockOf(r.startContainer, root);
  const eb = vdHtmlBlockOf(r.endContainer, root);
  if (!sb && !eb) return null;
  return { block: sb || eb, collapsed: !!r.collapsed };
}
/* 光标落到 html-block 外最近的可编辑块；上下没有可落点就补一个空段落 */
/* 放到相邻块首/块尾：块尾必须留在该块最后一个文本节点末尾，
   不能用 pointAt 的默认行为跳到下一节点（下一节点可能是 HTML 块里隐藏的源码 pre） */
function vdFocusCaretInBlockEdge(el, nb, edge) {
  if (!el || !nb || !el.contains(nb)) return false;
  try { if (el.focus) el.focus({ preventScroll: true }); } catch (e) { /* 焦点失败仍按选区落点 */ }
  const nodes = textNodes(el);
  const br = vdBlockRange(nb, nodes);
  if (br.start >= 0 && br.end >= br.start) {
    const end = edge === "end";
    const pt = pointAt(nodes, end ? br.end : br.start, end);
    if (pt) {
      try {
        const range = document.createRange();
        range.setStart(pt.node, pt.offset);
        range.collapse(true);
        const s = window.getSelection();
        if (s) { s.removeAllRanges(); s.addRange(range); }
        return true;
      } catch (e) { /* 落到块内兜底 */ }
    }
  }
  return vdFocusCaretIn(el, nb, null, edge);
}
function vdHtmlBlockCaretOutside(el, block, side) {
  if (!el || !block || !el.contains(block)) return false;
  const before = side !== "after";
  const parent = block.parentNode;
  if (!parent) return false;
  const top = parent === el ? block : (vdTopBlockOf(el, block) || block);
  const host = top.parentNode;
  if (!host) return false;
  let nb = before ? top.previousElementSibling : top.nextElementSibling;
  while (nb) {
    if (nb.nodeType === 1 && nb.tagName !== "HR"
      && !(nb.classList && nb.classList.contains("vditor-wysiwyg__block"))
      && !nb.hasAttribute("data-hg-cap")) {
      if (vdFocusCaretInBlockEdge(el, nb, before ? "end" : "start")) return true;
    }
    nb = before ? nb.previousElementSibling : nb.nextElementSibling;
  }
  const p = vdMakeEmptyBlock("p");
  host.insertBefore(p, before ? top : top.nextSibling);
  try { if (el.focus) el.focus({ preventScroll: true }); } catch (e) { /* 焦点失败仍按选区落点 */ }
  return vdFocusCaretIn(el, p, null, "start");
}
function vdSettleHtmlBlocks(root) {
  if (!root) return false;
  vdLockHtmlBlocks(root);
  const info = vdHtmlBlockSelection(root);
  if (!info || !info.collapsed || !info.block || !info.block.isConnected) return false;
  return vdHtmlBlockCaretOutside(root, info.block, "after");
}
/* DOM 上的图片宽度（每次 spin 都会被 lute 丢掉，靠内存表补回来） */
function vdApplyImageWidths(root, widths) {
  if (!root || !widths || !widths.size) return;
  vdImageKeys(root).forEach(function(it) {
    const w = widths.get(it.key);
    if (!w) return;
    it.img.setAttribute("width", String(w));
    it.img.style.width = w + "px";
    it.img.style.maxWidth = "100%";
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

/* ================= 图片元数据（宽度 / 对齐 / 题注） =================
   Markdown 图片语法没有宽度与对齐，统一落成 <img … width align title>；
   编辑器里拖拽 / 对齐 / 题注先记在内存表（图片地址 + 同址第几张），
   保存时由上层把源码改写成这个形态。题注在正文里用显示层 div 呈现，
   不进 Markdown 也不进正文纯文本偏移。 */
function vdImgAlignNorm(v) {
  const s = String(v || "").toLowerCase();
  return s === "left" || s === "center" || s === "right" ? s : "";
}
function vdImgMetaSet(meta, key, patch) {
  if (!meta || !key) return {};
  const cur = Object.assign({}, meta.get(key) || {});
  if (patch) {
    if ("width" in patch) {
      const w = Math.round(Number(patch.width));
      if (w > 0) cur.width = w;
      else delete cur.width;
    }
    if ("align" in patch) {
      const a = vdImgAlignNorm(patch.align);
      if (a) cur.align = a;
      else delete cur.align;
    }
    if ("caption" in patch) {
      const c = String(patch.caption == null ? "" : patch.caption).replace(/\s+/g, " ").trim();
      if (c) cur.caption = c;
      else delete cur.caption;
    }
  }
  if (cur.width || cur.align || cur.caption) meta.set(key, cur);
  else meta.delete(key);
  return cur;
}
/* 从 DOM 读回图片元数据：Vditor 每次输入都会丢掉 width 与自定义属性，
   题注靠 title 属性跨过序列化（Markdown 图片 title 就是题注） */
function vdReadImageMeta(root) {
  const out = [];
  vdImageKeys(root).forEach(function(it) {
    const img = it.img;
    const w = parseInt(img.getAttribute("width") || "", 10);
    const align = vdImgAlignNorm(img.getAttribute("data-hg-align") || img.getAttribute("align"));
    const caption = String(img.getAttribute("title") || "").replace(/\s+/g, " ").trim();
    if (w > 0 || align || caption) {
      out.push({ key: it.key, width: w > 0 ? w : null, align: align, caption: caption });
    }
  });
  return out;
}
function vdImgBlockOf(img, root) {
  let cur = img;
  while (cur && cur.parentNode && cur.parentNode !== root) cur = cur.parentNode;
  return cur && cur.parentNode === root ? cur : null;
}
/* 把内存里的图片元数据重放到 DOM：
   - 宽度写回 width 属性与内联样式（拖拽把手按实际渲染尺寸定位）
   - 对齐写进图片所在块的 text-align；img 的 align 属性会被浏览器当成浮动，读入后移除
   - 题注插在图片段落之后，用 display 层 div 呈现；contenteditable=false，不参与正文 */
function vdApplyImageMeta(root, meta) {
  if (!root) return;
  const list = vdImageKeys(root);
  const capPool = [];
  root.querySelectorAll("[data-hg-cap]").forEach(function(n) { capPool.push(n); });
  function takeCap(block) {
    let n = block.nextSibling;
    while (n && n.nodeType === 3 && !String(n.nodeValue || "").trim()) n = n.nextSibling;
    if (n && n.nodeType === 1 && n.hasAttribute("data-hg-cap")) {
      const at = capPool.indexOf(n);
      if (at >= 0) {
        capPool.splice(at, 1);
        return n;
      }
    }
    if (!capPool.length) return null;
    const pick = capPool.shift();
    block.parentNode.insertBefore(pick, block.nextSibling);
    return pick;
  }
  const usedBlocks = new Set();
  list.forEach(function(it) {
    const img = it.img;
    const m = (meta && meta.get(it.key)) || null;
    if (m && m.width) {
      img.setAttribute("width", String(m.width));
      img.style.width = m.width + "px";
      img.style.maxWidth = "100%";
    }
    const align = m && m.align ? m.align : "";
    if (align) img.setAttribute("data-hg-align", align);
    else img.removeAttribute("data-hg-align");
    img.removeAttribute("align");
    if (m && m.caption) {
      if (img.getAttribute("title") !== m.caption) img.setAttribute("title", m.caption);
    } else if (img.hasAttribute("title")) {
      img.removeAttribute("title");
    }
    const block = vdImgBlockOf(img, root);
    if (!block) return;
    if (align) {
      block.style.textAlign = align;
      block.setAttribute("data-hg-img-align", align);
    } else if (block.hasAttribute("data-hg-img-align")) {
      if (block.style && block.style.textAlign) block.style.textAlign = "";
      block.removeAttribute("data-hg-img-align");
    }
    if (m && m.caption && block.tagName === "P" && block.parentNode === root && !usedBlocks.has(block)) {
      usedBlocks.add(block);
      let cap = takeCap(block);
      if (!cap) {
        cap = document.createElement("div");
        cap.className = "hg-img-cap";
        cap.setAttribute("data-hg-cap", "1");
        cap.setAttribute("contenteditable", "false");
        cap.setAttribute("role", "note");
        cap.setAttribute("aria-label", "图片题注");
        block.parentNode.insertBefore(cap, block.nextSibling);
      }
      cap.className = "hg-img-cap";
      cap.setAttribute("data-hg-cap", "1");
      cap.setAttribute("contenteditable", "false");
      if (cap.textContent !== m.caption) cap.textContent = m.caption;
      if (align) cap.style.textAlign = align;
      else if (cap.style && cap.style.textAlign) cap.style.textAlign = "";
    }
  });
  capPool.forEach(function(n) { if (n.parentNode) n.parentNode.removeChild(n); });
}
/* Vditor 每次输入都会把正文 DOM 整体过一遍 Lute 再写回：题注显示层若留在正文里会被当成
   普通段落序列化并复制出一段文字。输入/粘贴/输入法开始前先摘掉，处理完再由 vdSyncLayers 补回 */
function vdDetachCaps(root) {
  if (!root) return;
  root.querySelectorAll("[data-hg-cap]").forEach(function(n) { if (n.parentNode) n.parentNode.removeChild(n); });
}

/* ================= 表格：标准 pipe table + 布局元数据 ================= */
/* 元数据来自正文，可能是外部文档自带的手写注释：只认本工具的字段形状，
   越界值留给后面的 vdTableMerges 按实际行列再裁一次 */
function vdTableNormMeta(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const widths = function(list) {
    return Array.isArray(list) ? list.slice(0, 200).map(function(v) {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
    }) : [];
  };
  const merges = Array.isArray(raw.merges) ? raw.merges.slice(0, 500).map(function(m) {
    if (!m || typeof m !== "object") return null;
    const r = Math.round(Number(m.r)), c = Math.round(Number(m.c));
    const rs = Math.round(Number(m.rs)), cs = Math.round(Number(m.cs));
    if (!(r >= 0) || !(c >= 0) || !(rs > 0) || !(cs > 0)) return null;
    return { r: r, c: c, rs: rs, cs: cs };
  }).filter(Boolean) : [];
  return { cols: widths(raw.cols), rows: widths(raw.rows), merges: merges };
}
/* 返回的 metas 与正文里的表格一一对应（位置对齐、无元数据的表格占 null）：
   只带注释的表格单独成项会让 seed 把合并 / 列宽错套到别的表上 */
function vdTableStripMeta(markdown) {
  const metas = [];
  const lines = String(markdown || "").split("\n");
  const kept = [];
  let fence = "";
  let pending = null;
  lines.forEach(function(line, i) {
    const mark = /^\s*(```+|~~~+)/.exec(line);
    if (mark) {
      if (!fence) fence = mark[1].charAt(0);
      else if (mark[1].charAt(0) === fence) fence = "";
      kept.push(line);
      return;
    }
    const hit = !fence && /^\s*<!--\s*hg-table:(.*?)\s*-->\s*$/.exec(line);
    if (hit) {
      try { pending = vdTableNormMeta(JSON.parse(hit[1])); } catch (e) { pending = null; }
      return;
    }
    if (!fence && line.indexOf("|") >= 0 && vdTableSeparator(lines[i + 1] || "")) {
      metas.push(pending);
      pending = null;
    }
    kept.push(line);
  });
  return { markdown: kept.join("\n"), metas: metas };
}
function vdTableSeparator(line) {
  const text = String(line || "").trim();
  if (text.indexOf("|") < 0) return false;
  const cells = text.replace(/^\|/, "").replace(/\|$/, "").split("|");
  return cells.length > 0 && cells.every(function(cell) { return /^:?-+:?$/.test(cell.trim()); });
}
function vdTableHasCustom(meta) {
  return !!(meta && ((meta.cols || []).some(function(v) { return v > 0; })
    || (meta.rows || []).some(function(v) { return v > 0; }) || (meta.merges || []).length));
}
function vdTableInjectMeta(markdown, metas) {
  const base = vdTableStripMeta(markdown).markdown;
  const lines = base.split("\n");
  const out = [];
  let fence = "";
  let index = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const mark = /^\s*(```+|~~~+)/.exec(line);
    if (mark) {
      if (!fence) fence = mark[1].charAt(0);
      else if (mark[1].charAt(0) === fence) fence = "";
      out.push(line);
      continue;
    }
    if (!fence && i + 1 < lines.length && line.indexOf("|") >= 0 && vdTableSeparator(lines[i + 1])) {
      const meta = metas && metas[index];
      if (vdTableHasCustom(meta)) out.push("<!-- hg-table:" + JSON.stringify(meta) + " -->");
      index++;
    }
    out.push(line);
  }
  return out.join("\n");
}
function vdTableRows(table) {
  return Array.prototype.filter.call(table ? table.querySelectorAll("tr") : [], function(row) {
    return row.closest("table") === table;
  });
}
function vdTableCells(row) {
  return Array.prototype.filter.call(row ? row.children : [], function(cell) {
    return cell.tagName === "TD" || cell.tagName === "TH";
  });
}
/* 列数按网格列算：合并单元格那一行的单元格个数不等于列数 */
function vdTableColumnCount(table) {
  return vdTableRows(table).reduce(function(n, row) {
    let c = 0;
    vdTableCells(row).forEach(function(cell) {
      if (cell.hasAttribute("data-hg-covered")) return;
      c += Math.max(1, parseInt(cell.getAttribute("colspan") || "1", 10) || 1);
    });
    return Math.max(n, c);
  }, 0);
}
function vdTableWidths(meta, count) {
  const cols = meta && Array.isArray(meta.cols) ? meta.cols : [];
  const valid = cols.length === count && cols.every(function(v) { return Number.isFinite(Number(v)) && Number(v) > 0; });
  const sum = valid ? cols.reduce(function(a, b) { return a + Number(b); }, 0) : 0;
  if (valid && sum > 0) return cols.map(function(v) { return Number(v) * 100 / sum; });
  return Array.from({ length: count }, function() { return 100 / Math.max(1, count); });
}
function vdTableMerges(meta, rowCount, colCount) {
  const used = new Set();
  const out = [];
  (meta && Array.isArray(meta.merges) ? meta.merges : []).forEach(function(raw) {
    const m = { r: Math.floor(Number(raw && raw.r)), c: Math.floor(Number(raw && raw.c)),
      rs: Math.floor(Number(raw && raw.rs)), cs: Math.floor(Number(raw && raw.cs)) };
    if (!(m.r >= 0 && m.c >= 0 && m.rs >= 1 && m.cs >= 1 && m.rs * m.cs > 1
      && m.r + m.rs <= rowCount && m.c + m.cs <= colCount)) return;
    for (let r = m.r; r < m.r + m.rs; r++) {
      for (let c = m.c; c < m.c + m.cs; c++) {
        const key = r + ":" + c;
        if (used.has(key)) return;
      }
    }
    for (let r = m.r; r < m.r + m.rs; r++) {
      for (let c = m.c; c < m.c + m.cs; c++) used.add(r + ":" + c);
    }
    out.push(m);
  });
  return out;
}
function vdTableApply(table, meta) {
  const rows = vdTableRows(table);
  const count = vdTableColumnCount(table);
  if (!rows.length || !count) return;
  meta.merges = vdTableMerges(meta, rows.length, count);
  table.setAttribute("data-hg-table-meta", JSON.stringify(meta));
  /* 不能用 <colgroup> 表达列宽：Vditor 每次输入都会对当前块调 SpinVditorDOM，
     Lute 遇到 colgroup 直接吐空串，整张表会被删掉 */
  table.querySelectorAll("colgroup[data-hg-table-layout]").forEach(function(el) { el.remove(); });
  rows.forEach(function(row, r) {
    const height = Number(meta.rows && meta.rows[r]);
    if (height >= 28) row.style.height = Math.round(height) + "px";
    else row.style.removeProperty("height");
    vdTableCells(row).forEach(function(cell) {
      const covered = cell.hasAttribute("data-hg-covered");
      cell.removeAttribute("rowspan");
      cell.removeAttribute("colspan");
      cell.removeAttribute("data-hg-merge");
      cell.removeAttribute("data-hg-covered");
      cell.style.removeProperty("width");
      if (covered) {
        cell.removeAttribute("aria-hidden");
        cell.style.removeProperty("display");
      }
    });
  });
  meta.merges.forEach(function(m) {
    const cells = vdTableCells(rows[m.r]);
    const anchor = cells[m.c];
    if (!anchor) return;
    if (m.rs > 1) anchor.setAttribute("rowspan", String(m.rs));
    if (m.cs > 1) anchor.setAttribute("colspan", String(m.cs));
    anchor.setAttribute("data-hg-merge", m.r + ":" + m.c);
    for (let r = m.r; r < m.r + m.rs; r++) {
      const line = vdTableCells(rows[r]);
      for (let c = m.c; c < m.c + m.cs; c++) {
        if (r === m.r && c === m.c) continue;
        const cell = line[c];
        if (!cell) continue;
        cell.setAttribute("data-hg-covered", "1");
        cell.setAttribute("aria-hidden", "true");
        cell.style.display = "none";
      }
    }
  });
  /* 表格 CSS 已是 table-layout:fixed，列宽落在首行单元格上（跨列的单元格取所跨列宽之和） */
  const widths = vdTableWidths(meta, count);
  let col = 0;
  vdTableCells(rows[0]).forEach(function(cell) {
    if (cell.hasAttribute("data-hg-covered")) return;
    const span = Math.max(1, parseInt(cell.getAttribute("colspan") || "1", 10) || 1);
    let sum = 0;
    for (let k = col; k < col + span && k < count; k++) sum += widths[k] || 0;
    cell.style.width = (Math.round(sum * 100) / 100) + "%";
    col += span;
  });
}
function vdTableCleanClone(root) {
  root.querySelectorAll("table[data-hg-table-meta]").forEach(function(el) { el.removeAttribute("data-hg-table-meta"); });
  root.querySelectorAll("colgroup[data-hg-table-layout]").forEach(function(el) { el.remove(); });
  root.querySelectorAll("table tr").forEach(function(row) { row.style.removeProperty("height"); });
  root.querySelectorAll("table td,table th").forEach(function(cell) {
    const covered = cell.hasAttribute("data-hg-covered");
    cell.removeAttribute("rowspan");
    cell.removeAttribute("colspan");
    cell.removeAttribute("data-hg-merge");
    cell.removeAttribute("data-hg-selected");
    cell.removeAttribute("data-hg-covered");
    cell.style.removeProperty("width");
    if (covered) {
      cell.removeAttribute("aria-hidden");
      cell.style.removeProperty("display");
    }
  });
}
function vdTableState(raw) {
  return {
    cols: Array.isArray(raw && raw.cols) ? raw.cols.map(Number).filter(function(v) { return Number.isFinite(v) && v > 0; }) : [],
    rows: Array.isArray(raw && raw.rows) ? raw.rows.map(function(v) {
      const n = Number(v);
      return Number.isFinite(n) && n >= 28 ? Math.min(1000, n) : 0;
    }) : [],
    merges: Array.isArray(raw && raw.merges) ? raw.merges.map(function(m) {
      return { r: m && m.r, c: m && m.c, rs: m && m.rs, cs: m && m.cs };
    }) : []
  };
}
function vdTableSignature(table) {
  return vdTableRows(table).length + ":" + vdTableColumnCount(table) + ":"
    + joinedText(textNodes(table)).replace(/\s+/g, " ").trim();
}

/* 阅读正文可带 CSS zoom（阅读页「正文缩放」）：rect 给的是缩放后的屏幕像素，
   浮层却挂在缩放容器里、left/width 还会再被缩放一次；按祖先 zoom 换算回局部像素 */
function vdZoomOf(el) {
  let n = el;
  while (n && n.nodeType === 1) {
    const z = parseFloat(window.getComputedStyle(n).zoom || "1");
    if (Number.isFinite(z) && z > 0 && Math.abs(z - 1) > 0.001) return z;
    n = n.parentElement;
  }
  return 1;
}

/* ================= 表格剪贴板：带样式与布局的富复制 =================
   表格复制到剪贴板时不只写制表符文本（给 Excel / WPS），同时挂一份带标记的
   HTML：单元格里的颜色 / 字号保持内联 span，合并、列宽、行高写进 data-hg-meta。
   应用内粘贴读这份 HTML 就能原样还原样式与布局；外部程序仍拿到纯文本表格。 */
const VD_CLIP_TABLE_ATTR = "data-hg-table-copy";
const VD_CLIP_DROP_TAGS = "script,style,link,meta,title,iframe,frame,frameset,object,embed,applet,base,svg,math,form,noscript,template";
const VD_CLIP_STYLE_PROPS = [
  "color", "background", "background-color", "font", "font-size", "font-family", "font-weight",
  "font-style", "line-height", "letter-spacing", "text-decoration", "text-decoration-line",
  "text-transform", "vertical-align", "white-space", "text-align", "text-indent",
  "margin-left", "margin-right", "padding", "padding-left", "padding-right", "padding-top", "padding-bottom",
  "border", "border-top", "border-right", "border-bottom", "border-left", "border-radius",
  "width", "height", "max-width", "min-width"
];
function vdClipSafeImageSrc(src) {
  const v = String(src == null ? "" : src).trim();
  if (!v) return "";
  const compact = v.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  if (/^(?:javascript|vbscript|file|cid):/.test(compact)) return "";
  if (/^data:/.test(compact)) return /^data:image\/(?:png|jpe?g|gif|webp)(?:;|,)/.test(compact) ? v : "";
  if (/^blob:/.test(compact)) return v;
  if (/^[a-z][a-z0-9+.-]*:/.test(compact) && !/^https?:/.test(compact)) return "";
  return v;
}
function vdClipSafeHref(href) {
  const v = String(href == null ? "" : href).trim();
  if (!v) return "";
  const compact = v.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  if (/^(?:javascript|vbscript|data|file):/.test(compact)) return "";
  if (/^[a-z][a-z0-9+.-]*:/.test(compact) && !/^(?:https?|mailto|tel):/.test(compact)) return "";
  return v;
}
function vdClipSafeStyle(raw) {
  const out = [];
  String(raw || "").split(";").forEach(function(part) {
    const i = part.indexOf(":");
    if (i < 0) return;
    const prop = part.slice(0, i).trim().toLowerCase();
    const value = part.slice(i + 1).trim();
    if (!prop || !value) return;
    if (VD_CLIP_STYLE_PROPS.indexOf(prop) < 0) return;
    if (/url\s*\(|expression\s*\(|javascript:|@import|behavior\s*:/i.test(value)) return;
    out.push(prop + ":" + value);
  });
  return out.join(";");
}
/* 剪贴板 HTML 是外部输入：落进正文 / 单元格前统一清洗标签、事件属性与危险地址 */
function vdClipSanitizeContent(root) {
  if (!root) return root;
  Array.prototype.slice.call(root.querySelectorAll(VD_CLIP_DROP_TAGS)).forEach(function(el) {
    if (el.parentNode) el.parentNode.removeChild(el);
  });
  const all = [root].concat(Array.prototype.slice.call(root.querySelectorAll("*")));
  all.forEach(function(el) {
    if (!el || el.nodeType !== 1 || (!el.parentNode && el !== root)) return;
    const tag = el.tagName.toLowerCase();
    let removeEl = false;
    Array.prototype.slice.call(el.attributes).forEach(function(attr) {
      const name = attr.name.toLowerCase();
      if (name.indexOf("on") === 0 || name === "srcdoc" || name === "formaction" || name === "action") {
        el.removeAttribute(attr.name);
        return;
      }
      if (name === "href" || name === "xlink:href") {
        if (tag === "a") {
          const hv = vdClipSafeHref(attr.value);
          if (!hv) el.removeAttribute(attr.name);
          else {
            if (hv !== attr.value) el.setAttribute(attr.name, hv);
            el.setAttribute("target", "_blank");
            el.setAttribute("rel", "noopener noreferrer");
          }
        } else el.removeAttribute(attr.name);
        return;
      }
      if (name === "src") {
        if (tag === "img") {
          const sv = vdClipSafeImageSrc(attr.value);
          if (!sv) removeEl = true;
          else if (sv !== attr.value) el.setAttribute(attr.name, sv);
        } else {
          const compact = String(attr.value || "").replace(/[\u0000-\u0020]+/g, "").toLowerCase();
          if (/^(?:javascript|vbscript|file):/.test(compact)) el.removeAttribute(attr.name);
          else if (/^data:/.test(compact) && !/^data:image\//.test(compact)) el.removeAttribute(attr.name);
        }
        return;
      }
      if (name === "srcset" || name === "poster" || name === "background") { el.removeAttribute(attr.name); return; }
      if (name.indexOf("data-") === 0 || name === "class" || name === "id" || name === "contenteditable"
        || name === "draggable" || name === "spellcheck" || name.indexOf("aria-") === 0) {
        el.removeAttribute(attr.name);
        return;
      }
      if (name === "style") {
        const safe = vdClipSafeStyle(attr.value);
        if (safe) el.setAttribute("style", safe);
        else el.removeAttribute("style");
        return;
      }
      if (name === "rowspan" || name === "colspan") {
        if (tag !== "td" && tag !== "th") { el.removeAttribute(attr.name); return; }
        const n = parseInt(attr.value, 10);
        if (!(n >= 1 && n <= 1000)) { el.removeAttribute(attr.name); return; }
        if (n === 1) el.removeAttribute(attr.name);
      }
    });
    if (removeEl && el.parentNode) el.parentNode.removeChild(el);
  });
  return root;
}
/* 单元格内容导出成可粘贴的 HTML：芯片事实层换成真正的 span[style]，
   辅助节点剥掉，再做一遍清洗 */
function vdClipCleanCell(cell) {
  const clone = cell.cloneNode(true);
  clone.querySelectorAll(".rrd-anchor, [data-hg-cap]").forEach(function(el) { el.remove(); });
  clone.querySelectorAll("mark.rrd-hl,mark.rrd-find,mark.rrd-sel-flash,.vditor-comment").forEach(function(el) {
    const parent = el.parentNode;
    if (!parent) return;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    parent.removeChild(el);
  });
  vdSyncStyleSpans(clone);
  clone.querySelectorAll(VD_CHIP).forEach(function(el) { el.remove(); });
  clone.querySelectorAll("span[data-hg-style]").forEach(function(span) {
    span.removeAttribute("data-hg-style");
    span.removeAttribute("data-hg-color");
    if (!String(span.getAttribute("style") || "").trim()) {
      const parent = span.parentNode;
      if (parent) {
        while (span.firstChild) parent.insertBefore(span.firstChild, span);
        parent.removeChild(span);
      }
    }
  });
  vdClipSanitizeContent(clone);
  return clone.innerHTML.replace(/\u200b/g, "");
}
function vdClipCopyFallback(text, html) {
  return new Promise(function(resolve) {
    const active = document.activeElement;
    const sel = window.getSelection();
    const ranges = [];
    if (sel) for (let i = 0; i < sel.rangeCount; i++) {
      try { ranges.push(sel.getRangeAt(i).cloneRange()); } catch (e) { /* 忽略无效选区 */ }
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.setAttribute("aria-hidden", "true");
    ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none;";
    document.body.appendChild(ta);
    const onCopy = function(e) {
      if (!e.clipboardData) return;
      e.clipboardData.setData("text/plain", text);
      if (html) e.clipboardData.setData("text/html", html);
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
    };
    document.addEventListener("copy", onCopy, true);
    let ok = false;
    try {
      ta.focus({ preventScroll: true });
      ta.select();
      ta.setSelectionRange(0, text.length);
      ok = document.execCommand("copy");
    } catch (e) { ok = false; }
    document.removeEventListener("copy", onCopy, true);
    ta.remove();
    try {
      if (active && typeof active.focus === "function" && active !== document.body) active.focus({ preventScroll: true });
      if (sel) { sel.removeAllRanges(); ranges.forEach(function(r) { sel.addRange(r); }); }
    } catch (e) { /* 恢复焦点失败不影响剪贴板内容 */ }
    resolve(ok);
  });
}
function vdClipCopyRich(text, html) {
  return new Promise(function(resolve) {
    let done = false;
    const finish = function(ok) { if (done) return; done = true; resolve(ok); };
    const clip = navigator && navigator.clipboard;
    if (clip && typeof clip.write === "function" && typeof window.ClipboardItem === "function"
      && window.isSecureContext !== false) {
      try {
        const items = { "text/plain": new Blob([text], { type: "text/plain" }) };
        if (html) items["text/html"] = new Blob([html], { type: "text/html" });
        const written = clip.write([new window.ClipboardItem(items)]);
        if (written && typeof written.then === "function") {
          written.then(function() { finish(true); }, function() {
            vdClipCopyFallback(text, html).then(finish);
          });
          return;
        }
      } catch (e) { /* 降级到 execCommand */ }
    }
    vdClipCopyFallback(text, html).then(finish);
  });
}
function vdClipParseIndex(value, fallback) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(500, n);
}
/* 解析表格剪贴板 HTML（带 data-hg-table-copy 标记）。
   返回 { rows, cols, cells[r][c] 单元格 HTML, meta:{cols,rows,merges} }，识别失败返回 null */
function vdClipParseTable(html) {
  const raw = String(html || "");
  if (!/data-hg-table-copy/i.test(raw)) return null;
  let box = null;
  try {
    const doc = new DOMParser().parseFromString(raw, "text/html");
    box = doc.body || doc.documentElement;
  } catch (e) { return null; }
  if (!box) return null;
  const table = box.querySelector("table[" + VD_CLIP_TABLE_ATTR + "]");
  if (!table) return null;
  let rowsHint = 0, colsHint = 0;
  const size = /^(\d{1,4})\s*,\s*(\d{1,4})$/.exec(String(table.getAttribute("data-hg-size") || "").trim());
  if (size) {
    rowsHint = Math.min(500, parseInt(size[1], 10) || 0);
    colsHint = Math.min(500, parseInt(size[2], 10) || 0);
  }
  let metaRaw = null;
  try { metaRaw = JSON.parse(table.getAttribute("data-hg-meta") || "null"); } catch (e) { metaRaw = null; }
  const trs = Array.prototype.filter.call(table.querySelectorAll("tr"), function(tr) {
    return tr.closest("table") === table;
  });
  if (!trs.length) return null;
  const cells = [];
  const occupied = {};
  const derivedMerges = [];
  const ensureRow = function(r) {
    while (cells.length <= r) cells.push([]);
  };
  const ensureCell = function(r, c) {
    ensureRow(r);
    while (cells[r].length <= c) cells[r].push("");
  };
  trs.forEach(function(tr, trIndex) {
    const r = tr.hasAttribute("data-hg-r") ? vdClipParseIndex(tr.getAttribute("data-hg-r"), trIndex) : Math.min(500, trIndex);
    let cursor = 0;
    vdTableCells(tr).forEach(function(td) {
      let c;
      if (td.hasAttribute("data-hg-c")) c = vdClipParseIndex(td.getAttribute("data-hg-c"), cursor);
      else {
        c = cursor;
        while (occupied[r + ":" + c]) c++;
        c = Math.min(500, c);
      }
      cursor = c + 1;
      const rs = Math.max(1, Math.min(500, parseInt(td.getAttribute("rowspan") || "1", 10) || 1));
      const cs = Math.max(1, Math.min(500, parseInt(td.getAttribute("colspan") || "1", 10) || 1));
      if (r + rs > 501 || c + cs > 501) return;
      if (rs > 1 || cs > 1) derivedMerges.push({ r: r, c: c, rs: rs, cs: cs });
      ensureRow(r + rs - 1);
      for (let rr = r; rr < r + rs; rr++) {
        for (let cc = c; cc < c + cs; cc++) {
          ensureCell(rr, cc);
          occupied[rr + ":" + cc] = true;
          if (!(rr === r && cc === c)) cells[rr][cc] = "";
        }
      }
      const clone = td.cloneNode(true);
      vdClipSanitizeContent(clone);
      cells[r][c] = clone.innerHTML.replace(/\u200b/g, "");
    });
  });
  let maxCol = 0;
  cells.forEach(function(line) { if (line.length > maxCol) maxCol = line.length; });
  const rowCount = Math.max(1, Math.min(500, Math.max(rowsHint, cells.length)));
  const colCount = Math.max(1, Math.min(500, Math.max(colsHint, maxCol)));
  const grid = [];
  for (let r = 0; r < rowCount; r++) {
    const line = [];
    for (let c = 0; c < colCount; c++) line.push((cells[r] && cells[r][c]) || "");
    grid.push(line);
  }
  const meta = vdTableState(metaRaw);
  if (!(meta.cols.length === colCount && meta.cols.every(function(v) { return v > 0; }))) meta.cols = [];
  if (meta.rows.length !== rowCount) meta.rows = [];
  let merges = vdTableMerges(meta, rowCount, colCount);
  if (!merges.length && derivedMerges.length) merges = vdTableMerges({ merges: derivedMerges }, rowCount, colCount);
  meta.merges = merges;
  return { rows: rowCount, cols: colCount, cells: grid, meta: meta };
}
/* 单元格 Markdown 落进 pipe table：换行转 <br>，裸竖线转义成 \| */
function vdClipMdCell(md) {
  const s0 = String(md == null ? "" : md).replace(/\r\n?/g, "\n").trim().replace(/\n{2,}/g, "\n");
  let out = "";
  for (let i = 0; i < s0.length; i++) {
    const ch = s0.charAt(i);
    if (ch === "\\") {
      out += ch;
      if (i + 1 < s0.length) { out += s0.charAt(i + 1); i++; }
      continue;
    }
    if (ch === "|") { out += "\\|"; continue; }
    out += ch;
  }
  return out.replace(/\n/g, "<br>");
}
function vdClipCellsToMd(cells) {
  const jobs = cells.map(function(html) {
    if (!html) return Promise.resolve("");
    return htmlToMarkdownRich("<div>" + html + "</div>").then(function(md) {
      return vdClipMdCell(md);
    }, function() { return ""; });
  });
  return Promise.all(jobs);
}
/* 整表转成插入正文用的 Markdown：单个单元格只还原成行内内容，多格输出 GFM 表格 */
function vdClipPayloadToMarkdown(payload) {
  if (!payload || !payload.rows || !payload.cols) return Promise.resolve("");
  if (payload.rows === 1 && payload.cols === 1) {
    const html = (payload.cells[0] && payload.cells[0][0]) || "";
    if (!html) return Promise.resolve("");
    return htmlToMarkdownRich("<div>" + html + "</div>").then(function(md) {
      return String(md || "").trim();
    }, function() { return ""; });
  }
  const flat = [];
  for (let r = 0; r < payload.rows; r++) {
    for (let c = 0; c < payload.cols; c++) {
      flat.push((payload.cells[r] && payload.cells[r][c]) || "");
    }
  }
  return vdClipCellsToMd(flat).then(function(list) {
    const lines = [];
    for (let r = 0; r < payload.rows; r++) {
      const line = [];
      for (let c = 0; c < payload.cols; c++) line.push(list[r * payload.cols + c] || "");
      lines.push("| " + line.join(" | ") + " |");
      if (r === 0) lines.push("| " + line.map(function() { return "---"; }).join(" | ") + " |");
    }
    return lines.join("\n");
  });
}

function vdBindTableTools(root, getEl, seeds, canEdit, onChange) {
  const states = new WeakMap();
  let records = [];
  let seeded = false;
  let enabled = false;
  let selected = null;
  let down = null;
  let selecting = false;
  let suppressClick = false;
  let drag = null;
  let hover = null;
  /* 最近一次由表格复制写进剪贴板的文字与富 HTML：单格目标粘贴时据此判断是不是表格内复制出来的；
     右键「粘贴」在非 HTTPS 环境读不到 text/html 时，用这里留存的那份还原样式 */
  let lastCopiedText = null;
  let lastCopiedHtml = null;
  const guide = document.createElement("div");
  guide.className = "hg-table-guide";
  guide.hidden = true;
  const tip = document.createElement("div");
  tip.className = "hg-table-tip";
  tip.hidden = true;
  const menu = document.createElement("div");
  menu.className = "hg-table-menu";
  menu.hidden = true;
  menu.setAttribute("role", "toolbar");
  menu.setAttribute("aria-label", "表格操作");
  root.appendChild(guide);
  root.appendChild(tip);
  root.appendChild(menu);
  const buttons = {};
  [["merge", "合并单元格"], ["split", "拆分单元格"], ["equal", "均分列宽"],
    ["row-above", "上方插入行"], ["row-below", "下方插入行"],
    ["col-left", "左侧插入列"], ["col-right", "右侧插入列"],
    ["row-delete", "删除行"], ["col-delete", "删除列"]].forEach(function(item) {
    if (item[0] === "row-above" || item[0] === "row-delete") {
      const sep = document.createElement("span");
      sep.className = "hg-table-sep";
      sep.setAttribute("aria-hidden", "true");
      menu.appendChild(sep);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.action = item[0];
    button.textContent = item[1];
    button.addEventListener("mousedown", function(e) { e.preventDefault(); e.stopPropagation(); });
    menu.appendChild(button);
    buttons[item[0]] = button;
  });

  /* ---- 表格右键菜单：单格、多格都能操作，插入多行多列可填数量 ---- */
  const ctx = document.createElement("div");
  ctx.className = "hg-vd-table-ctx tc-ctx";
  ctx.hidden = true;
  ctx.setAttribute("role", "menu");
  ctx.setAttribute("aria-label", "表格操作菜单");
  document.body.appendChild(ctx);
  let ctxMode = "";
  let ctxSide = "";
  let ctxCount = 3;
  let ctxOp = "eq";
  let ctxValue = "";
  function ctxBtn(act, ico, label, disabled, danger) {
    return '<button type="button" role="menuitem" data-hg-tc="' + act + '"'
      + (disabled ? " disabled" : "") + (danger ? ' class="danger"' : "") + ">"
      + '<span class="ic">' + icon(ico, 14) + "</span>" + label + "</button>";
  }
  function ctxSep() { return '<div class="sep"></div>'; }
  function ctxHead(text) { return '<div class="ctx-head">' + text + "</div>"; }
  function ctxHTML() {
    const rowCount = vdTableRows(selected.table).length;
    const colCount = vdTableColumnCount(selected.table);
    const rSpan = selected.r1 - selected.r0 + 1;
    const cSpan = selected.c1 - selected.c0 + 1;
    const area = rSpan * cSpan;
    const merged = !!exactMerge();
    return ctxHead("第 " + (selected.r0 + 1) + " 行 · 第 " + (selected.c0 + 1) + " 列"
        + (area > 1 ? " · 已选 " + area + " 格" : ""))
      + ctxBtn("copy", "copy", "复制单元格", false)
      + ctxBtn("cut", "edit", "剪切单元格", false)
      + ctxBtn("paste", "clip", "粘贴到所选格", false)
      + ctxBtn("select-all", "selectAll", "全选表格", area === rowCount * colCount)
      + ctxSep()
      + ctxBtn("clear", "eraser", area > 1 ? "清空所选 " + area + " 格" : "清空内容", false)
      + ctxSep()
      + ctxBtn("sort-asc", "up", "按此列升序", false)
      + ctxBtn("sort-desc", "down", "按此列降序", false)
      + ctxBtn("filter", "filter", "按此列筛选…", false)
      + ctxSep()
      + ctxBtn("row-above", "plus", "上方插入行", false)
      + ctxBtn("row-below", "plus", "下方插入行", false)
      + ctxBtn("rows-more", "plus", "插入多行…", false)
      + ctxBtn("col-left", "plus", "左侧插入列", false)
      + ctxBtn("col-right", "plus", "右侧插入列", false)
      + ctxBtn("cols-more", "plus", "插入多列…", false)
      + ctxSep()
      + ctxBtn("row-delete", "trash", rSpan > 1 ? "删除所选 " + rSpan + " 行" : "删除本行",
        rowCount - rSpan < 2, true)
      + ctxBtn("col-delete", "trash", cSpan > 1 ? "删除所选 " + cSpan + " 列" : "删除本列",
        colCount - cSpan < 1, true)
      + ctxBtn("table-delete", "table", "删除表格", false, true)
      + ctxSep()
      + ctxBtn("merge", "mergeCell", "合并单元格", area <= 1 || merged)
      + ctxBtn("split", "splitCell", "拆分单元格", !merged)
      + ctxBtn("equal", "colEven", "均分列宽", false);
  }
  function ctxCountHTML(kind) {
    const isRow = kind === "rows";
    return ctxHead(isRow ? "插入多行" : "插入多列")
      + '<div class="hg-tc-form">'
      + '<label class="hg-tc-field">' + (isRow ? "行数" : "列数")
      + '<input type="number" min="1" max="50" step="1" value="' + ctxCount + '" data-hg-tc-in="count"'
      + ' aria-label="' + (isRow ? "行数" : "列数") + '"></label>'
      + '<div class="hg-tc-seg">'
      + (isRow
        ? '<button type="button" data-hg-tc-side="above" class="' + (ctxSide === "above" ? "is-on" : "") + '">上方</button>'
          + '<button type="button" data-hg-tc-side="below" class="' + (ctxSide === "below" ? "is-on" : "") + '">下方</button>'
        : '<button type="button" data-hg-tc-side="left" class="' + (ctxSide === "left" ? "is-on" : "") + '">左侧</button>'
          + '<button type="button" data-hg-tc-side="right" class="' + (ctxSide === "right" ? "is-on" : "") + '">右侧</button>')
      + "</div>"
      + '<div class="hg-tc-foot"><button type="button" data-hg-tc="back">返回</button>'
      + '<button type="button" data-hg-tc="insert-count" class="primary">插入</button></div>'
      + "</div>";
  }
  function ctxFilterHTML() {
    const col = selected ? selected.c0 + 1 : 1;
    let chips = "";
    TABLE_FILTER_OPS.forEach(function(op) {
      chips += '<button type="button" data-hg-tc-op="' + op.k + '"'
        + (ctxOp === op.k ? ' class="is-on"' : "") + ">" + op.t + "</button>";
    });
    return ctxHead("按第 " + col + " 列筛选")
      + '<div class="hg-tc-form">'
      + '<div class="hg-tc-seg wrap">' + chips + "</div>"
      + '<label class="hg-tc-field">筛选值'
      + '<input type="text" data-hg-tc-in="value" value="' + escAttr(ctxValue) + '"'
      + (tableFilterNeedsValue(ctxOp) ? "" : " disabled") + ' aria-label="筛选值"></label>'
      + '<div class="hg-tc-foot"><button type="button" data-hg-tc="back">返回</button>'
      + '<button type="button" data-hg-tc="apply-filter" class="primary">筛选</button></div>'
      + "</div>";
  }
  function renderCtx() {
    if(!selected) { closeCtx(); return; }
    ctx.innerHTML = ctxMode === "rows" ? ctxCountHTML("rows")
      : ctxMode === "cols" ? ctxCountHTML("cols")
      : ctxMode === "filter" ? ctxFilterHTML() : ctxHTML();
    ctx.hidden = false;
    ctx.classList.add("open");
    placeCtx(ctxX, ctxY);
  }
  function placeCtx(x, y) {
    const vw = window.innerWidth || 1200;
    const vh = window.innerHeight || 800;
    const w = ctx.offsetWidth || 220;
    const h = ctx.offsetHeight || 240;
    ctx.style.left = Math.round(Math.max(8, Math.min(x, vw - w - 8))) + "px";
    ctx.style.top = Math.round(Math.max(8, Math.min(y, vh - h - 8))) + "px";
  }
  function closeCtx() {
    ctx.hidden = true;
    ctx.classList.remove("open");
    document.documentElement.classList.remove("hg-vd-ctx-open");
    ctxMode = "";
    ctxSide = "";
    if(selected && selected.table && selected.table.isConnected) placeMenu();
  }
  let ctxX = 0;
  let ctxY = 0;
  function openCtxMenu(x, y) {
    ctxX = x;
    ctxY = y;
    /* 重新右键 = 重新开菜单，之前的子面板（插入/筛选）不再延续 */
    ctxMode = "";
    renderCtx();
    /* 右键时只留这一层菜单，表格操作条先收起，避免两个工具框叠在一起 */
    document.documentElement.classList.add("hg-vd-ctx-open");
    menu.hidden = true;
  }
  /* 选区里的文字：按行分列、制表符分隔，粘到 Excel / 表格文档能直接对上 */
  function selectedText() {
    if(!selected) return "";
    const rows = vdTableRows(selected.table);
    const lines = [];
    for(let r = selected.r0; r <= selected.r1; r++) {
      const cells = vdTableCells(rows[r]);
      const line = [];
      for(let c = selected.c0; c <= selected.c1; c++) {
        const cell = cells[c];
        line.push(cell ? joinedText(textNodes(cell)).replace(/\s*\n\s*/g, " ").trim() : "");
      }
      lines.push(line.join("\t"));
    }
    return lines.join("\n");
  }
  function clearCells() {
    if(!selected) return;
    const rows = vdTableRows(selected.table);
    for(let r = selected.r0; r <= selected.r1; r++) {
      const cells = vdTableCells(rows[r]);
      for(let c = selected.c0; c <= selected.c1; c++) {
        const cell = cells[c];
        if(!cell || cell.hasAttribute("data-hg-covered")) continue;
        cell.innerHTML = "";
      }
    }
    if(onChange) onChange();
  }
  function buildCopyPayload() {
    if(!selected) return null;
    const table = selected.table;
    const rows = vdTableRows(table);
    const rowCount = rows.length;
    const colCount = vdTableColumnCount(table);
    if(!rowCount || !colCount) return null;
    const r0 = Math.max(0, selected.r0), c0 = Math.max(0, selected.c0);
    const r1 = Math.min(rowCount - 1, selected.r1), c1 = Math.min(colCount - 1, selected.c1);
    if(r1 < r0 || c1 < c0) return null;
    const selRows = r1 - r0 + 1;
    const selCols = c1 - c0 + 1;
    const meta = vdTableState(states.get(table));
    const merges = [];
    (meta.merges || []).forEach(function(m) {
      if(m.r < r0 || m.c < c0 || m.r + m.rs - 1 > r1 || m.c + m.cs - 1 > c1) return;
      if(m.rs * m.cs <= 1) return;
      merges.push({ r: m.r - r0, c: m.c - c0, rs: m.rs, cs: m.cs });
    });
    const cells = [];
    for(let r = r0; r <= r1; r++) {
      const rowCells = vdTableCells(rows[r]);
      const line = [];
      for(let c = c0; c <= c1; c++) {
        const cell = rowCells[c];
        if(!cell || cell.hasAttribute("data-hg-covered")) { line.push(""); continue; }
        line.push(vdClipCleanCell(cell));
      }
      cells.push(line);
    }
    /* 列宽只在源表明确设过（长度吻合且全大于 0）时带上，按所选区间重新归一到 100 */
    let cols = [];
    if(meta.cols.length === colCount && meta.cols.every(function(v) { return v > 0; })) {
      const full = vdTableWidths(meta, colCount).slice(c0, c1 + 1);
      const sum = full.reduce(function(a, b) { return a + b; }, 0);
      if(sum > 0) cols = roundWidths(full.map(function(v) { return v * 100 / sum; }));
    }
    let rowsOut = [];
    for(let r = r0; r <= r1; r++) {
      const h = Number(meta.rows && meta.rows[r]) || 0;
      rowsOut.push(h >= 28 ? Math.min(1000, Math.round(h)) : 0);
    }
    if(!rowsOut.some(function(h) { return h > 0; })) rowsOut = [];
    return {
      rows: selRows,
      cols: selCols,
      cells: cells,
      meta: { cols: cols, rows: rowsOut, merges: merges }
    };
  }
  function buildCopyHtml(payload) {
    if(!payload) return "";
    const meta = payload.meta;
    const layout = meta.cols.length || meta.rows.length || meta.merges.length;
    const anchors = {};
    const covered = {};
    meta.merges.forEach(function(m) {
      anchors[m.r + ":" + m.c] = m;
      for(let r = m.r; r < m.r + m.rs; r++) {
        for(let c = m.c; c < m.c + m.cs; c++) {
          if(r === m.r && c === m.c) continue;
          covered[r + ":" + c] = true;
        }
      }
    });
    let html = '<table ' + VD_CLIP_TABLE_ATTR + '="1" data-hg-size="' + payload.rows + "," + payload.cols + '"';
    if(layout) html += ' data-hg-meta="' + escAttr(JSON.stringify(meta)) + '"';
    html += ' style="border-collapse:collapse;width:100%;table-layout:fixed">';
    if(meta.cols.length === payload.cols) {
      html += "<colgroup>";
      meta.cols.forEach(function(w) { html += '<col style="width:' + w + '%">'; });
      html += "</colgroup>";
    }
    html += "<tbody>";
    for(let r = 0; r < payload.rows; r++) {
      const h = meta.rows[r] || 0;
      html += '<tr data-hg-r="' + r + '"' + (h ? ' style="height:' + h + 'px"' : "") + ">";
      for(let c = 0; c < payload.cols; c++) {
        const key = r + ":" + c;
        if(covered[key]) continue;
        const m = anchors[key];
        const tag = r === 0 ? "th" : "td";
        html += "<" + tag + ' data-hg-r="' + r + '" data-hg-c="' + c + '"';
        if(m) {
          if(m.rs > 1) html += ' rowspan="' + m.rs + '"';
          if(m.cs > 1) html += ' colspan="' + m.cs + '"';
        }
        html += ">" + ((payload.cells[r] && payload.cells[r][c]) || "") + "</" + tag + ">";
      }
      html += "</tr>";
    }
    html += "</tbody></table>";
    return html;
  }
  function copyCells(cut) {
    const text = selectedText();
    if(!text) { UI.toast("所选格子里没有内容", "warn"); return; }
    lastCopiedText = text;
    const payload = buildCopyPayload();
    const html = buildCopyHtml(payload);
    lastCopiedHtml = html;
    const rows = selected.r1 - selected.r0 + 1;
    const cols = selected.c1 - selected.c0 + 1;
    const okMsg = (cut ? "已剪切 " : "已复制 ") + rows + "×" + cols + " 个单元格";
    const failMsg = "复制失败，请检查剪贴板权限";
    vdClipCopyRich(text, html).then(function(ok) {
      if(ok) {
        UI.toast(okMsg, "fs");
        if(cut) clearCells();
      } else {
        UI.toast(failMsg, "bad");
      }
    });
  }
  function normalizeClipText(text) {
    return String(text == null ? "" : text).replace(/\r\n?/g, "\n");
  }
  /* 表格选区里没有原生文字光标：把折叠光标放进选区左上角格，
     浏览器才会把 Ctrl/⌘+V 当作正文粘贴派发原生 paste 事件（非 HTTPS 环境没有 Clipboard API） */
  function focusSelectionCaret() {
    if(!selected || !selected.table || !selected.table.isConnected) return false;
    const rows = vdTableRows(selected.table);
    let cell = null;
    for(let r = selected.r0; r <= selected.r1 && !cell; r++) {
      if(!rows[r]) continue;
      const cells = vdTableCells(rows[r]);
      for(let c = selected.c0; c <= selected.c1; c++) {
        const cur = cells[c];
        if(cur && !cur.hasAttribute("data-hg-covered")) { cell = cur; break; }
      }
    }
    if(!cell) return false;
    const host = getEl();
    try { if(host && typeof host.focus === "function") host.focus({ preventScroll: true }); }
    catch (e) { /* 焦点失败仍尽量放光标 */ }
    try {
      const range = document.createRange();
      range.selectNodeContents(cell);
      range.collapse(true);
      const sel = window.getSelection();
      if(sel) {
        sel.removeAllRanges();
        sel.addRange(range);
      }
      return true;
    } catch (e) { return false; }
  }
  function selectionArea() {
    return selected ? (selected.r1 - selected.r0 + 1) * (selected.c1 - selected.c0 + 1) : 0;
  }
  /* 单元格里拖出的原生文字选区优先走浏览器原生的复制 / 剪切 / 粘贴 */
  function nativeTextSelected() {
    const sel = window.getSelection();
    if(!sel || !sel.rangeCount || sel.isCollapsed) return false;
    /* 空串选区（如浏览器把一次粘贴/点选扩成元素级范围）不算真正的文字选区 */
    if(!sel.toString()) return false;
    const host = getEl();
    const range = sel.getRangeAt(0);
    return !!(host && range.commonAncestorContainer && host.contains(range.commonAncestorContainer));
  }
  function applyPastedText(text) {
    if(!selected) return false;
    let clean = normalizeClipText(text);
    /* Excel / WPS / 飞书复制单元格时最后一行也带换行符：去掉这个行结束符，
       否则会多铺一行空单元格，甚至触发多插一行 */
    if(clean.charAt(clean.length - 1) === "\n") clean = clean.slice(0, -1);
    const grid = clean.split("\n")
      .map(function(line) { return line.split("\t"); });
    const needCols = grid.reduce(function(n, line) { return Math.max(n, line.length); }, 0);
    if(!needCols) return false;
    const table = selected.table;
    const r0 = selected.r0;
    const c0 = selected.c0;
    const rowCount = vdTableRows(table).length;
    const colCount = vdTableColumnCount(table);
    if(r0 + grid.length > rowCount) insertRows(table, rowCount, r0 + grid.length - rowCount);
    if(c0 + needCols > colCount) insertCols(table, colCount, c0 + needCols - colCount);
    const rows = vdTableRows(table);
    for(let r = 0; r < grid.length; r++) {
      const cells = vdTableCells(rows[r0 + r]);
      for(let c = 0; c < grid[r].length; c++) {
        const cell = cells[c0 + c];
        if(!cell || cell.hasAttribute("data-hg-covered")) continue;
        cell.innerHTML = escHtml(grid[r][c]);
      }
    }
    choose(table, { r: r0, c: c0 }, { r: r0 + grid.length - 1, c: c0 + needCols - 1 });
    if(onChange) onChange();
    return true;
  }
  /* 富表格粘贴：单元格 HTML 原样写回（样式、链接、图片都在），
     整表覆盖时连列宽 / 行高 / 合并一起还原；局部粘贴保留目标表原有布局 */
  function applyPastedPayload(payload) {
    if(!selected || !payload) return false;
    const table = selected.table;
    const r0 = selected.r0;
    const c0 = selected.c0;
    const prevRows = vdTableRows(table).length;
    const prevCols = vdTableColumnCount(table);
    const wasFull = r0 === 0 && c0 === 0 && selected.r1 === prevRows - 1 && selected.c1 === prevCols - 1;
    if(r0 + payload.rows > prevRows) insertRows(table, prevRows, r0 + payload.rows - prevRows);
    if(c0 + payload.cols > prevCols) insertCols(table, prevCols, c0 + payload.cols - prevCols);
    const rows = vdTableRows(table);
    const rowCountAfter = rows.length;
    const colCountAfter = vdTableColumnCount(table);
    const fullMatch = wasFull && payload.rows === rowCountAfter && payload.cols === colCountAfter;
    for(let r = 0; r < payload.rows; r++) {
      const cells = vdTableCells(rows[r0 + r]);
      for(let c = 0; c < payload.cols; c++) {
        const cell = cells[c0 + c];
        if(!cell) continue;
        /* 局部粘贴跳过目标表已有的合并覆盖格；整表覆盖时全部重写，旧覆盖格残留内容一并清掉 */
        if(!fullMatch && cell.hasAttribute("data-hg-covered")) continue;
        cell.innerHTML = (payload.cells[r] && payload.cells[r][c]) || "";
      }
    }
    let nextMeta;
    if(fullMatch) {
      nextMeta = vdTableState(payload.meta);
      if(nextMeta.cols.length !== colCountAfter) nextMeta.cols = [];
      if(nextMeta.rows.length !== rowCountAfter) nextMeta.rows = [];
      nextMeta.merges = vdTableMerges(nextMeta, rowCountAfter, colCountAfter);
    } else {
      nextMeta = vdTableState(states.get(table));
      if(nextMeta.cols.length && nextMeta.cols.length !== colCountAfter) nextMeta.cols = [];
      if(nextMeta.rows.length && nextMeta.rows.length !== rowCountAfter) nextMeta.rows = [];
    }
    states.set(table, nextMeta);
    vdTableApply(table, nextMeta);
    vdAdoptRawStyleSpans(table);
    vdSyncStyleSpans(table);
    choose(table, { r: r0, c: c0 }, { r: r0 + payload.rows - 1, c: c0 + payload.cols - 1 });
    if(onChange) onChange();
    return true;
  }
  /* 右键「粘贴」优先读 text/html：本应用复制的表格带样式与布局元数据；
     浏览器不支持 clipboard.read 或被拒绝时退回 readText（制表符纯文本） */
  async function readClipboardForTable() {
    const clip = navigator.clipboard;
    if(clip && typeof clip.read === "function" && typeof window.ClipboardItem === "function") {
      try {
        const items = await clip.read();
        let html = "", text = "";
        for(let i = 0; i < items.length; i++) {
          const types = items[i] && items[i].types ? items[i].types : [];
          if(!html && types.indexOf("text/html") >= 0) {
            try { html = await (await items[i].getType("text/html")).text(); } catch (e) { /* 继续找 text/plain */ }
          }
          if(!text && types.indexOf("text/plain") >= 0) {
            try { text = await (await items[i].getType("text/plain")).text(); } catch (e) { /* 忽略 */ }
          }
        }
        if(html || text) return { html: html, text: text };
      } catch (e) { /* 权限拒绝时退回 readText */ }
    }
    if(clip && typeof clip.readText === "function") {
      try { return { html: "", text: await clip.readText() }; } catch (e) { return null; }
    }
    return null;
  }
  async function pasteCells() {
    if(!selected) return;
    const clip = navigator.clipboard;
    if(!clip || (typeof clip.readText !== "function" && typeof clip.read !== "function")) {
      focusSelectionCaret();
      UI.toast("当前浏览器不支持读取剪贴板，请直接按 Ctrl/⌘+V 粘贴到所选格", "warn");
      return;
    }
    const got = await readClipboardForTable();
    if(!got) {
      focusSelectionCaret();
      UI.toast("浏览器未允许读取剪贴板，请直接按 Ctrl/⌘+V 粘贴到所选格", "warn");
      return;
    }
    const text = got.text || "";
    let payload = got.html ? vdClipParseTable(got.html) : null;
    if(!payload && lastCopiedHtml && lastCopiedText !== null
      && normalizeClipText(text) === normalizeClipText(lastCopiedText)) {
      payload = vdClipParseTable(lastCopiedHtml);
    }
    if(payload) { applyPastedPayload(payload); return; }
    if(!text) { UI.toast("剪贴板里没有可粘贴的文字", "warn"); return; }
    applyPastedText(text);
  }
  /* 剪贴板里的文字要不要按单元格网格铺开：
     - 目标是多格选区（拖选出的多格 / 按住 Shift 多选）：按选区左上角铺开；
     - 目标是单格：剪贴板内容刚由表格复制而来，或文本本身带制表符 / 换行才铺格，
       普通单行文本仍按单元格内光标处原生粘贴 */
  function wantCellPaste(text) {
    if(!selected || !selected.table || !selected.table.isConnected) return false;
    if(selectionArea() > 1) return true;
    const clean = normalizeClipText(text);
    if(lastCopiedText !== null && clean === lastCopiedText) return true;
    return /[\t\n]/.test(clean);
  }
  /* 拖选多格后原生选区被清空，浏览器既不会复制也不会派发粘贴：
     表格选区存续期间的 Ctrl/⌘+C / X / V 由这里接管，与右键菜单同一套复制 / 剪切 / 粘贴 */
  function onTableShortcutKey(e) {
    if(!enabled || !selected || !selected.table || !selected.table.isConnected) return;
    if(e.target && e.target.closest && e.target.closest("input,textarea,select")) return;
    const host = getEl();
    const focusLost = e.target === document.body || e.target === document.documentElement;
    if(!host || !e.target || !(focusLost || e.target === host || host.contains(e.target))) return;
    const key = String(e.key || "").toLowerCase();
    /* 多格选区按 Backspace / Delete 清空所选格，与右键菜单「清空所选 N 格」一致；
       单格选区保留光标处退格 / 删除 */
    if((key === "delete" || key === "backspace") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if(selectionArea() <= 1 || nativeTextSelected()) return;
      e.preventDefault();
      e.stopPropagation();
      if(typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
      if(ctx && !ctx.hidden) closeCtx();
      clearCells();
      return;
    }
    if(e.altKey || !(e.ctrlKey || e.metaKey)) return;
    const code = String(e.code || "");
    const isCopy = key === "c" || code === "KeyC";
    const isCut = key === "x" || code === "KeyX";
    const isPaste = key === "v" || code === "KeyV";
    if(isCopy || isCut) {
      if(e.shiftKey || nativeTextSelected()) return;
      e.preventDefault();
      e.stopPropagation();
      if(typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
      if(ctx && !ctx.hidden) closeCtx();
      copyCells(isCut);
      return;
    }
    if(!isPaste) return;
    if(nativeTextSelected()) return;
    const sel = window.getSelection();
    const hasCaret = !!(sel && sel.rangeCount && sel.getRangeAt(0).commonAncestorContainer
      && host.contains(sel.getRangeAt(0).commonAncestorContainer));
    /* 有光标时浏览器会照常派发 paste 事件，交给 onTablePaste 从事件里同步读剪贴板判断；
       拖选多格 / 全选表格后没有原生光标，把光标收进选区左上角格并放行浏览器默认粘贴，
       让原生 paste 事件带着 clipboardData 进来（不走 navigator.clipboard：
       非 HTTPS 环境不可用，也读不到 Excel / WPS 同时挂上的表格截图） */
    if(hasCaret) return;
    focusSelectionCaret();
  }
  function onTablePaste(e) {
    if(!enabled || !selected || !selected.table || !selected.table.isConnected) return;
    const host = getEl();
    if(!host || !e.target || !(e.target === host || host.contains(e.target))) return;
    const dt = e.clipboardData;
    if(!dt) return;
    if(nativeTextSelected()) return;
    const html = dt.getData("text/html") || "";
    const payload = vdClipParseTable(html);
    if(payload) {
      e.preventDefault();
      e.stopPropagation();
      if(typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
      if(ctx && !ctx.hidden) closeCtx();
      applyPastedPayload(payload);
      return;
    }
    const text = dt.getData("text/plain");
    /* 纯文本优先按单元格铺开：Excel / WPS / 飞书复制单元格时剪贴板里常同时挂一张预览截图，
       先看 files 会把整张截图插进正文；纯图片 / 附件（没有可用文字）仍走原有通道 */
    if(!text || !wantCellPaste(text)) return;
    e.preventDefault();
    e.stopPropagation();
    if(typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
    if(ctx && !ctx.hidden) closeCtx();
    applyPastedText(text);
  }
  function escHtml(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function escAttr(text) {
    return escHtml(text).replace(/"/g, "&quot;");
  }
  /* 行高按行号取：缺省行高补 0，重排后跟着行一起走 */
  function rowHeights(meta, count) {
    const list = Array.isArray(meta && meta.rows) ? meta.rows : [];
    const out = [];
    for(let i = 0; i < count; i++) out.push(Number(list[i]) || 0);
    return out;
  }
  function columnTexts(data) {
    return data.map(function(cells) {
      return cells.map(function(cell) {
        return cell ? tablePlainText(cell.html) : "";
      });
    });
  }
  /* 排序：按右键所在列重排数据行，首行是表头不参与排序 */
  function sortTableRows(dir) {
    if(!selected) return;
    const table = selected.table;
    const meta = vdTableState(states.get(table));
    if(meta.merges.length) { UI.toast("含合并单元格的表格暂不支持排序", "warn"); return; }
    const data = tableData(table);
    if(data.length < 2) { UI.toast("表格没有可排序的数据行", "warn"); return; }
    const col = selected.c0;
    const heights = rowHeights(meta, data.length);
    const body = data.slice(1);
    const order = tableSortOrder(columnTexts(body), col, dir);
    const next = [data[0]].concat(order.map(function(i) { return body[i]; }));
    meta.rows = [heights[0]].concat(order.map(function(i) { return heights[i + 1] || 0; }));
    states.set(table, meta);
    rebuildTable(table, next);
    vdTableApply(table, meta);
    if(onChange) onChange();
  }
  /* 筛选：按右键所在列只保留命中的数据行（表头保留），未命中的行从表里去掉 */
  function filterTableRows(op, value) {
    if(!selected) return;
    const table = selected.table;
    const meta = vdTableState(states.get(table));
    if(meta.merges.length) { UI.toast("含合并单元格的表格暂不支持筛选", "warn"); return; }
    const data = tableData(table);
    if(data.length < 2) { UI.toast("表格没有可筛选的数据行", "warn"); return; }
    if(tableFilterNeedsValue(op) && !String(value || "").trim()) {
      UI.toast("请填写筛选值", "warn");
      return;
    }
    const col = selected.c0;
    const heights = rowHeights(meta, data.length);
    const body = data.slice(1);
    const keep = [];
    body.forEach(function(cells, i) {
      const cell = cells[col];
      const text = cell ? tablePlainText(cell.html) : "";
      if(tableMatchText(text, op, value)) keep.push({ cells: cells, h: heights[i + 1] || 0 });
    });
    if(!keep.length) { UI.toast("没有符合条件的数据行", "warn"); return; }
    meta.rows = [heights[0]].concat(keep.map(function(k) { return k.h; }));
    states.set(table, meta);
    rebuildTable(table, [data[0]].concat(keep.map(function(k) { return k.cells; })));
    vdTableApply(table, meta);
    if(onChange) onChange();
  }
  function deleteWholeTable() {
    if(!selected) return;
    const table = selected.table;
    states.delete(table);
    clearSelection();
    if(table.parentNode) table.parentNode.removeChild(table);
    if(onChange) onChange();
  }
  /* 右键「全选表格」：选区铺满整张表，随后复制 / 粘贴都从左上角整表生效；
     光标收进左上角格，既不落回旧段落，Ctrl+V 也能照常派发原生 paste 事件 */
  function selectWholeTable() {
    if(!selected || !selected.table || !selected.table.isConnected) return;
    const table = selected.table;
    const rowCount = vdTableRows(table).length;
    const colCount = vdTableColumnCount(table);
    if(!rowCount || colCount < 1) return;
    choose(table, { r: 0, c: 0 }, { r: rowCount - 1, c: colCount - 1 });
    focusSelectionCaret();
  }
  function ctxRun(act) {
    if(act === "back") { ctxMode = ""; renderCtx(); return; }
    if(act === "select-all") { selectWholeTable(); renderCtx(); return; }
    if(act === "rows-more") { ctxMode = "rows"; if(!ctxSide) ctxSide = "above"; renderCtx(); return; }
    if(act === "cols-more") { ctxMode = "cols"; if(!ctxSide) ctxSide = "left"; renderCtx(); return; }
    if(act === "filter") { ctxMode = "filter"; renderCtx(); return; }
    if(act === "apply-filter") {
      const input = ctx.querySelector('[data-hg-tc-in="value"]');
      const value = input ? input.value : "";
      const op = ctxOp;
      closeCtx();
      filterTableRows(op, value);
      return;
    }
    if(act === "sort-asc") { sortTableRows("asc"); closeCtx(); return; }
    if(act === "sort-desc") { sortTableRows("desc"); closeCtx(); return; }
    if(act === "insert-count") {
      const input = ctx.querySelector('[data-hg-tc-in="count"]');
      const n = Math.max(1, Math.min(50, Math.round(Number(input && input.value) || 0)));
      if(ctxMode === "rows") changeStructure(ctxSide === "below" ? "row-below" : "row-above", n);
      else changeStructure(ctxSide === "right" ? "col-right" : "col-left", n);
      closeCtx();
      return;
    }
    if(act === "copy") { copyCells(false); closeCtx(); return; }
    if(act === "cut") { copyCells(true); closeCtx(); return; }
    if(act === "paste") { pasteCells(); closeCtx(); return; }
    if(act === "clear") { clearCells(); closeCtx(); return; }
    if(act === "merge") { doMerge(); closeCtx(); return; }
    if(act === "split") { doSplit(); closeCtx(); return; }
    if(act === "equal") { doEqual(); closeCtx(); return; }
    if(act === "table-delete") { deleteWholeTable(); closeCtx(); return; }
    changeStructure(act, 1);
    closeCtx();
  }
  ctx.addEventListener("mousedown", function(e) {
    /* 数量输入框要能拿到焦点，其余区域按下时不抢正文选区 */
    if(e.target && e.target.closest && e.target.closest("input")) return;
    e.preventDefault();
  });
  ctx.addEventListener("input", function(e) {
    /* 数量输入框的值留到下一次开面板时用，别被重画冲掉 */
    const input = e.target && e.target.closest ? e.target.closest('[data-hg-tc-in="count"]') : null;
    if(input) {
      const n = Math.round(Number(input.value) || 0);
      if(n >= 1 && n <= 50) ctxCount = n;
      return;
    }
    const value = e.target && e.target.closest ? e.target.closest('[data-hg-tc-in="value"]') : null;
    if(value) ctxValue = value.value;
  });
  ctx.addEventListener("click", function(e) {
    const opBtn = e.target && e.target.closest ? e.target.closest("[data-hg-tc-op]") : null;
    if(opBtn) {
      const input = ctx.querySelector('[data-hg-tc-in="value"]');
      if(input) ctxValue = input.value;
      ctxOp = opBtn.getAttribute("data-hg-tc-op");
      renderCtx();
      return;
    }
    const side = e.target && e.target.closest ? e.target.closest("[data-hg-tc-side]") : null;
    if(side) {
      ctxSide = side.getAttribute("data-hg-tc-side");
      ctx.querySelectorAll("[data-hg-tc-side]").forEach(function(b) {
        b.classList.toggle("is-on", b === side);
      });
      return;
    }
    const btn = e.target && e.target.closest ? e.target.closest("[data-hg-tc]") : null;
    if(!btn || btn.disabled) return;
    ctxRun(btn.getAttribute("data-hg-tc"));
  });
  function onCtxOutside(e) {
    if(ctx.hidden) return;
    if(ctx.contains(e.target)) return;
    closeCtx();
  }
  function onCtxKey(e) {
    if(e.key === "Escape" && !ctx.hidden) closeCtx();
  }
  document.addEventListener("mousedown", onCtxOutside, true);
  document.addEventListener("keydown", onCtxKey, true);

  function tables(el) {
    return Array.prototype.filter.call(el ? el.querySelectorAll("table") : [], function(table) {
      return !table.closest(".vditor-wysiwyg__preview") && !table.closest('[data-type="html-block"]');
    });
  }
  /* 版面一变（评论栏开合、字号调整、内容重排）列边界就跟着挪，
     竖线和菜单要跟着重画，否则停在旧坐标上 */
  let sizeObserver = null;
  function observeSizes() {
    if (typeof ResizeObserver === "undefined") return;
    if (!sizeObserver) {
      sizeObserver = new ResizeObserver(function() {
        if (drag) placeGuide(drag);
        else if (hover) placeGuide(hover);
        placeMenu();
      });
    }
    const el = getEl();
    if (el) sizeObserver.observe(el);
    tables(el).forEach(function(table) { sizeObserver.observe(table); });
  }
  function sync() {
    const el = getEl();
    if (!el) return;
    const list = tables(el);
    const previous = records;
    const used = new Set();
    const next = [];
    list.forEach(function(table, i) {
      let meta = null;
      const snapshot = table.getAttribute("data-hg-table-meta");
      if (snapshot) {
        try { meta = vdTableState(JSON.parse(snapshot)); } catch (e) { /* 非法编辑层快照按无自定义布局处理 */ }
      }
      if (!meta) meta = states.get(table);
      if (!meta && !seeded && seeds && seeds[i]) meta = vdTableState(seeds[i]);
      if (!meta) {
        const signature = vdTableSignature(table);
        for (let p = 0; p < previous.length; p++) {
          if (!used.has(p) && previous[p].signature === signature) {
            meta = previous[p].meta;
            used.add(p);
            break;
          }
        }
      }
      if (!meta && previous.length === list.length && previous[i] && !used.has(i)) {
        meta = previous[i].meta;
        used.add(i);
      }
      if (!meta) meta = vdTableState(null);
      states.set(table, meta);
      next.push({ table: table, meta: meta, signature: vdTableSignature(table) });
      vdTableApply(table, meta);
    });
    seeded = true;
    records = next;
    observeSizes();
    if (selected && list.indexOf(selected.table) < 0) clearSelection();
    else if (selected) { paintSelection(); placeMenu(); }
    /* 表格被重绘（Vditor 重新 spin）后位置会变，竖线要跟着重画 */
    if (drag) placeGuide(drag);
    else if (hover) placeGuide(hover);
  }
  function coord(table, cell) {
    const rows = vdTableRows(table);
    const row = cell && cell.closest("tr");
    const r = rows.indexOf(row);
    const c = cellColumn(row, cell);
    return r >= 0 && c >= 0 ? { r: r, c: c } : null;
  }
  /* 单元格所在的网格列：前面被合并盖住的格子不占列 */
  function cellColumn(row, cell) {
    if (!row || !cell) return -1;
    let col = 0;
    const cells = vdTableCells(row);
    for (let i = 0; i < cells.length; i++) {
      const item = cells[i];
      if (item === cell) return col;
      if (item.hasAttribute("data-hg-covered")) continue;
      col += Math.max(1, parseInt(item.getAttribute("colspan") || "1", 10) || 1);
    }
    return -1;
  }
  /* 列边界的真实屏幕坐标：模型里的百分比只是意图，
     合并单元格、最小内容宽、边框盒都可能让浏览器落到别处，
     竖线必须按真实边界画，拖拽也按真实边界换算 */
  function columnEdges(table) {
    const starts = [];
    const ends = [];
    vdTableRows(table).forEach(function(row) {
      let col = 0;
      vdTableCells(row).forEach(function(cell) {
        if (cell.hasAttribute("data-hg-covered")) return;
        const span = Math.max(1, parseInt(cell.getAttribute("colspan") || "1", 10) || 1);
        const rect = cell.getBoundingClientRect();
        if (starts[col] === undefined || rect.left < starts[col]) starts[col] = rect.left;
        if (ends[col + span] === undefined || rect.right > ends[col + span]) ends[col + span] = rect.right;
        col += span;
      });
    });
    let last = 0;
    Object.keys(starts).forEach(function(k) { last = Math.max(last, Number(k)); });
    Object.keys(ends).forEach(function(k) { last = Math.max(last, Number(k)); });
    const edges = [];
    for (let k = 0; k <= last; k++) {
      if (k === last) edges[k] = ends[last] !== undefined ? ends[last] : edges[k - 1];
      else if (starts[k] !== undefined) edges[k] = starts[k];
      else edges[k] = ends[k - 1] !== undefined ? ends[k - 1] : undefined;
    }
    return edges;
  }
  function mergeAt(meta, r, c) {
    return (meta.merges || []).find(function(m) {
      return r >= m.r && r < m.r + m.rs && c >= m.c && c < m.c + m.cs;
    }) || null;
  }
  function expandRect(table, rect) {
    const meta = states.get(table);
    const out = { r0: rect.r0, r1: rect.r1, c0: rect.c0, c1: rect.c1 };
    if (!meta) return out;
    let changed = true;
    while (changed) {
      changed = false;
      meta.merges.forEach(function(m) {
        if (m.r > out.r1 || m.r + m.rs - 1 < out.r0 || m.c > out.c1 || m.c + m.cs - 1 < out.c0) return;
        const next = { r0: Math.min(out.r0, m.r), r1: Math.max(out.r1, m.r + m.rs - 1),
          c0: Math.min(out.c0, m.c), c1: Math.max(out.c1, m.c + m.cs - 1) };
        if (next.r0 !== out.r0 || next.r1 !== out.r1 || next.c0 !== out.c0 || next.c1 !== out.c1) {
          Object.assign(out, next);
          changed = true;
        }
      });
    }
    return out;
  }
  function paintSelection() {
    if (!selected) return;
    selected.table.querySelectorAll("[data-hg-selected]").forEach(function(cell) { cell.removeAttribute("data-hg-selected"); });
    const rows = vdTableRows(selected.table);
    for (let r = selected.r0; r <= selected.r1; r++) {
      const cells = vdTableCells(rows[r]);
      for (let c = selected.c0; c <= selected.c1; c++) {
        if (cells[c]) cells[c].setAttribute("data-hg-selected", "1");
      }
    }
  }
  function exactMerge() {
    if (!selected) return null;
    const meta = states.get(selected.table);
    return (meta && meta.merges || []).find(function(m) {
      return m.r === selected.r0 && m.c === selected.c0 && m.rs === selected.r1 - selected.r0 + 1
        && m.cs === selected.c1 - selected.c0 + 1;
    }) || null;
  }
  function updateMenu() {
    if (!selected) return;
    const area = (selected.r1 - selected.r0 + 1) * (selected.c1 - selected.c0 + 1);
    buttons.merge.disabled = area <= 1 || !!exactMerge();
    buttons.split.disabled = !exactMerge();
    /* 多选时删的是整段行/列：剩不足两行（表头 + 一行）或一列时不给删 */
    const rSpan = selected.r1 - selected.r0 + 1;
    const cSpan = selected.c1 - selected.c0 + 1;
    buttons["row-delete"].disabled = vdTableRows(selected.table).length - rSpan < 2;
    buttons["col-delete"].disabled = vdTableColumnCount(selected.table) - cSpan < 1;
  }
  function placeMenu() {
    if (!enabled || !selected || !selected.table.isConnected || (ctx && !ctx.hidden)) { menu.hidden = true; return; }
    const rr = root.getBoundingClientRect();
    const rows = vdTableRows(selected.table);
    let box = null;
    for (let r = selected.r0; r <= selected.r1; r++) {
      const cells = vdTableCells(rows[r]);
      for (let c = selected.c0; c <= selected.c1; c++) {
        const cell = cells[c];
        if (!cell || cell.hasAttribute("data-hg-covered")) continue;
        const b = cell.getBoundingClientRect();
        if (!box) box = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
        else {
          box.left = Math.min(box.left, b.left); box.top = Math.min(box.top, b.top);
          box.right = Math.max(box.right, b.right); box.bottom = Math.max(box.bottom, b.bottom);
        }
      }
    }
    if (!box) { menu.hidden = true; return; }
    menu.hidden = false;
    updateMenu();
    const z = vdZoomOf(root);
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const left = Math.max(4, Math.min(root.clientWidth - width - 4, (box.left - rr.left) / z));
    let top = (box.top - rr.top) / z - height - 8;
    if (top < 0) top = (box.bottom - rr.top) / z + 8;
    menu.style.left = Math.round(left) + "px";
    menu.style.top = Math.round(top) + "px";
  }
  function clearSelection() {
    if (selected) selected.table.querySelectorAll("[data-hg-selected]").forEach(function(cell) {
      cell.removeAttribute("data-hg-selected");
    });
    selected = null;
    menu.hidden = true;
  }
  function choose(table, a, b) {
    selected = expandRect(table, { r0: Math.min(a.r, b.r), r1: Math.max(a.r, b.r),
      c0: Math.min(a.c, b.c), c1: Math.max(a.c, b.c) });
    selected.table = table;
    paintSelection();
    placeMenu();
  }
  function openAtCaret() {
    if (!enabled) return false;
    const el = getEl();
    const sel = window.getSelection();
    let node = sel && sel.rangeCount ? sel.getRangeAt(0).commonAncestorContainer : null;
    if (node && node.nodeType !== 1) node = node.parentElement;
    let cell = node && node.closest ? node.closest("td,th") : null;
    let table = cell && cell.closest("table");
    if ((!cell || !table || !el.contains(table) || tables(el).indexOf(table) < 0) && selected) {
      table = selected.table;
      cell = vdTableCells(vdTableRows(table)[selected.r0])[selected.c0];
    }
    if (!cell || !table || cell.hasAttribute("data-hg-covered")) return false;
    const at = coord(table, cell);
    if (!at) return false;
    choose(table, at, at);
    return true;
  }
  function hideGuide(force) {
    if (drag && !force) return;
    hover = null;
    guide.hidden = true;
    tip.hidden = true;
    const el = getEl();
    if (el) el.style.cursor = "";
  }
  function placeGuide(hit, label) {
    if (!hit || !hit.table.isConnected) { hideGuide(true); return; }
    const rr = root.getBoundingClientRect();
    const tr = hit.table.getBoundingClientRect();
    const z = vdZoomOf(root);
    guide.style.width = "0";
    guide.style.height = "0";
    if (hit.type === "col") {
      const edges = columnEdges(hit.table);
      const real = edges[hit.index + 1];
      let x = null;
      if (real !== undefined) x = (real - rr.left) / z;
      else {
        const widths = vdTableWidths(states.get(hit.table), vdTableColumnCount(hit.table));
        let sum = 0;
        for (let i = 0; i <= hit.index; i++) sum += widths[i] || 0;
        x = ((tr.left - rr.left) + tr.width * sum / 100) / z;
      }
      guide.style.left = (x - 1) + "px";
      guide.style.top = ((tr.top - rr.top) / z) + "px";
      guide.style.width = "2px";
      guide.style.height = (tr.height / z) + "px";
      tip.style.left = (x + 7) + "px";
      tip.style.top = ((tr.top - rr.top) / z + 5) + "px";
    } else {
      const row = vdTableRows(hit.table)[hit.index];
      if (!row) return;
      const br = row.getBoundingClientRect();
      guide.style.left = ((tr.left - rr.left) / z) + "px";
      guide.style.top = ((br.bottom - rr.top) / z - 1) + "px";
      guide.style.width = (tr.width / z) + "px";
      guide.style.height = "2px";
      tip.style.left = ((tr.left - rr.left) / z + 7) + "px";
      tip.style.top = ((br.bottom - rr.top) / z + 5) + "px";
    }
    tip.textContent = label || (hit.type === "col" ? "拖动调整列宽" : "拖动调整行高");
    guide.hidden = false;
    tip.hidden = false;
  }
  function hitTest(e) {
    if (!enabled || !e.target || !e.target.closest) return null;
    if (e.target.closest("button,input,textarea,select")) return null;
    const cell = e.target.closest("td,th");
    const table = cell && cell.closest("table");
    const el = getEl();
    if (!cell || !table || !el || !el.contains(table) || tables(el).indexOf(table) < 0 || cell.hasAttribute("data-hg-covered")) return null;
    const at = coord(table, cell);
    if (!at) return null;
    const rect = cell.getBoundingClientRect();
    const colCount = vdTableColumnCount(table);
    const rowCount = vdTableRows(table).length;
    const colEnd = at.c + (parseInt(cell.getAttribute("colspan") || "1", 10) - 1);
    const rowEnd = at.r + (parseInt(cell.getAttribute("rowspan") || "1", 10) - 1);
    let vertical = null;
    let horizontal = null;
    const dl = Math.abs(e.clientX - rect.left), dr = Math.abs(rect.right - e.clientX);
    const dt = Math.abs(e.clientY - rect.top), db = Math.abs(rect.bottom - e.clientY);
    if (at.c > 0 && dl <= 7) vertical = { type: "col", index: at.c - 1, distance: dl };
    if (colEnd < colCount - 1 && dr <= 7 && (!vertical || dr < vertical.distance)) {
      vertical = { type: "col", index: colEnd, distance: dr };
    }
    if (at.r > 0 && dt <= 7) horizontal = { type: "row", index: at.r - 1, distance: dt };
    if (rowEnd < rowCount && db <= 7 && (!horizontal || db < horizontal.distance)) {
      horizontal = { type: "row", index: rowEnd, distance: db };
    }
    const hit = vertical && (!horizontal || vertical.distance <= horizontal.distance) ? vertical : horizontal;
    if (!hit) return null;
    hit.table = table;
    hit.cell = cell;
    return hit;
  }
  function roundWidths(cols) {
    const out = cols.map(function(v) { return Math.round(v * 100) / 100; });
    let sum = 0;
    for (let i = 0; i < out.length - 1; i++) sum += out[i];
    out[out.length - 1] = Math.round((100 - sum) * 100) / 100;
    return out;
  }
  function tableData(table) {
    return vdTableRows(table).map(function(row) {
      return vdTableCells(row).map(function(cell) {
        const clone = cell.cloneNode(true);
        clone.removeAttribute("rowspan");
        clone.removeAttribute("colspan");
        clone.removeAttribute("data-hg-merge");
        clone.removeAttribute("data-hg-covered");
        clone.removeAttribute("data-hg-selected");
        clone.removeAttribute("aria-hidden");
        clone.style.removeProperty("display");
        return { html: clone.innerHTML };
      });
    });
  }
  function rebuildTable(table, data) {
    table.querySelectorAll("thead,tbody,tfoot").forEach(function(part) { part.remove(); });
    Array.from(table.children).filter(function(part) { return part.tagName === "TR"; }).forEach(function(part) { part.remove(); });
    const head = document.createElement("thead");
    const body = document.createElement("tbody");
    data.forEach(function(cells, r) {
      const row = document.createElement("tr");
      cells.forEach(function(item) {
        const cell = document.createElement(r === 0 ? "th" : "td");
        cell.innerHTML = item.html;
        row.appendChild(cell);
      });
      (r === 0 ? head : body).appendChild(row);
    });
    if (data.length) table.appendChild(head);
    if (data.length > 1) table.appendChild(body);
  }
  /* 插入 count 行/列：合并块整体后移，跨过插入点的合并块把跨度撑大 */
  function mergeInsert(meta, axis, at, count) {
    const n = Math.max(1, count || 1);
    meta.merges.forEach(function(m) {
      if (axis === "row") {
        if (m.r >= at) m.r += n;
        else if (m.r + m.rs > at) m.rs += n;
      } else {
        if (m.c >= at) m.c += n;
        else if (m.c + m.cs > at) m.cs += n;
      }
    });
  }
  /* 删除 [from, to] 区间：整块在区间后的前移，跨区间被截短，整块在区间内的丢弃 */
  function mergeDeleteRange(meta, axis, from, to) {
    const n = to - from + 1;
    meta.merges = meta.merges.map(function(m) {
      const s = axis === "row" ? m.r : m.c;
      const len = axis === "row" ? m.rs : m.cs;
      const e = s + len - 1;
      const copy = { r: m.r, c: m.c, rs: m.rs, cs: m.cs };
      if (e < from) return copy;
      if (s > to) {
        if (axis === "row") copy.r = s - n; else copy.c = s - n;
        return copy;
      }
      const keep = (from - s) + (e - to);
      if (axis === "row") copy.rs = keep; else copy.cs = keep;
      return copy;
    }).filter(function(m) { return m.rs >= 1 && m.cs >= 1 && m.rs * m.cs > 1; });
  }
  /* 在 at 处插入 count 行：表体、行高、合并跨度一起动 */
  function insertRows(table, at, count) {
    const n = Math.max(1, count || 1);
    const meta = vdTableState(states.get(table));
    const data = tableData(table);
    const colCount = vdTableColumnCount(table);
    const heights = Array.from({ length: data.length }, function(_, i) { return Number(meta.rows && meta.rows[i]) || 0; });
    const blank = [];
    for (let i = 0; i < n; i++) {
      blank.push(Array.from({ length: colCount }, function() { return { html: "" }; }));
    }
    data.splice.apply(data, [at, 0].concat(blank));
    for (let i = 0; i < n; i++) heights.splice(at, 0, 0);
    meta.rows = heights;
    mergeInsert(meta, "row", at, n);
    states.set(table, meta);
    rebuildTable(table, data);
    vdTableApply(table, meta);
  }
  /* 在 at 处插入 count 列：总宽不变，新列各分一份，原列按比例收窄 */
  function insertCols(table, at, count) {
    const n = Math.max(1, count || 1);
    const meta = vdTableState(states.get(table));
    const data = tableData(table);
    const colCount = vdTableColumnCount(table);
    const each = 100 / (colCount + n);
    const widths = vdTableWidths(meta, colCount).map(function(v) { return v * (100 - each * n) / 100; });
    for (let i = 0; i < n; i++) widths.splice(at, 0, each);
    meta.cols = roundWidths(widths);
    data.forEach(function(cells) {
      for (let i = 0; i < n; i++) cells.splice(at, 0, { html: "" });
    });
    mergeInsert(meta, "col", at, n);
    states.set(table, meta);
    rebuildTable(table, data);
    vdTableApply(table, meta);
  }
  function changeStructure(action, count) {
    if (!selected || !enabled) return;
    const table = selected.table;
    const meta = vdTableState(states.get(table));
    const data = tableData(table);
    const rowCount = data.length;
    const colCount = vdTableColumnCount(table);
    const n = Math.max(1, Math.min(50, Number(count) || 1));
    let r = selected.r0;
    let c = selected.c0;
    if (action === "row-above" || action === "row-below") {
      const at = action === "row-above" ? selected.r0 : selected.r1 + 1;
      const heights = Array.from({ length: rowCount }, function(_, i) { return Number(meta.rows && meta.rows[i]) || 0; });
      const blank = [];
      for (let i = 0; i < n; i++) {
        blank.push(Array.from({ length: colCount }, function() { return { html: "" }; }));
      }
      data.splice.apply(data, [at, 0].concat(blank));
      for (let i = 0; i < n; i++) heights.splice(at, 0, 0);
      meta.rows = heights;
      mergeInsert(meta, "row", at, n);
      r = at;
    } else if (action === "col-left" || action === "col-right") {
      const at = action === "col-left" ? selected.c0 : selected.c1 + 1;
      const each = 100 / (colCount + n);
      const widths = vdTableWidths(meta, colCount).map(function(v) { return v * (100 - each * n) / 100; });
      for (let i = 0; i < n; i++) widths.splice(at, 0, each);
      meta.cols = roundWidths(widths);
      data.forEach(function(cells) {
        for (let i = 0; i < n; i++) cells.splice(at, 0, { html: "" });
      });
      mergeInsert(meta, "col", at, n);
      c = at;
    } else if (action === "row-delete") {
      /* 多选时删掉选区覆盖的整段行，剩不足两行（表头 + 一行）时不动 */
      const from = selected.r0;
      const to = selected.r1;
      if (rowCount - (to - from + 1) < 2) return;
      data.splice(from, to - from + 1);
      const heights = Array.from({ length: rowCount }, function(_, i) { return Number(meta.rows && meta.rows[i]) || 0; });
      heights.splice(from, to - from + 1);
      meta.rows = heights;
      mergeDeleteRange(meta, "row", from, to);
      r = Math.min(from, data.length - 1);
    } else if (action === "col-delete") {
      const from = selected.c0;
      const to = selected.c1;
      if (colCount - (to - from + 1) < 1) return;
      data.forEach(function(cells) { cells.splice(from, to - from + 1); });
      const widths = vdTableWidths(meta, colCount);
      widths.splice(from, to - from + 1);
      meta.cols = roundWidths(vdTableWidths({ cols: widths }, widths.length));
      mergeDeleteRange(meta, "col", from, to);
      c = Math.min(from, colCount - 2);
    } else return;
    states.set(table, meta);
    rebuildTable(table, data);
    vdTableApply(table, meta);
    r = Math.max(0, Math.min(r, data.length - 1));
    c = Math.max(0, Math.min(c, vdTableColumnCount(table) - 1));
    choose(table, { r: r, c: c }, { r: r, c: c });
    const cell = vdTableCells(vdTableRows(table)[r])[c];
    const el = getEl();
    if (cell && el) {
      const range = document.createRange();
      range.selectNodeContents(cell);
      range.collapse(true);
      const sel = window.getSelection();
      if (sel) { sel.removeAllRanges(); sel.addRange(range); }
      try { el.focus({ preventScroll: true }); } catch (e) {}
    }
    if (onChange) onChange();
  }
  function stopDrag(changed) {
    if (!drag) return;
    const current = drag;
    drag = null;
    document.removeEventListener("mousemove", dragMove);
    document.removeEventListener("mouseup", dragUp);
    root.classList.remove("is-table-resizing");
    if (changed) {
      const meta = states.get(current.table);
      if (current.type === "col") meta.cols = roundWidths(vdTableWidths(meta, vdTableColumnCount(current.table)));
      if (current.type === "row" && meta.rows) meta.rows = meta.rows.map(function(v) { return Math.round(v); });
      vdTableApply(current.table, meta);
      if (onChange) onChange();
    } else if (current.before) {
      states.set(current.table, current.before);
      vdTableApply(current.table, current.before);
    }
    hideGuide(true);
  }
  function dragMove(e) {
    if (!drag || !enabled) return;
    e.preventDefault();
    const meta = states.get(drag.table);
    if (!meta) return;
    if (drag.type === "col") {
      const rect = drag.table.getBoundingClientRect();
      const width = rect.width;
      if (!(width > 0)) return;
      const edges = columnEdges(drag.table);
      const i = drag.index;
      const left = edges[i];
      const right = edges[i + 2] !== undefined ? edges[i + 2] : edges[edges.length - 1];
      const total = right - left;
      if (!(total > 0)) return;
      const minPct = Math.min(18, Math.max(3, 44 * 100 / width), total / 2 / (width / 100));
      const min = minPct / 100 * width;
      const target = e.clientX - drag.grabOffset;
      const moved = Math.max(min, Math.min(total - min, target - left));
      const cols = drag.start.slice();
      cols[i] = moved / width * 100;
      cols[i + 1] = (total - moved) / width * 100;
      meta.cols = cols;
      vdTableApply(drag.table, meta);
      placeGuide(drag, Math.round(cols[i]) + "% / " + Math.round(cols[i + 1]) + "%");
    } else {
      const z = drag.zoom || 1;
      const height = Math.max(28, Math.min(1000, drag.startHeight + (e.clientY - drag.startY) / z));
      const rows = Array.isArray(meta.rows) ? meta.rows.slice() : [];
      while (rows.length <= drag.index) rows.push(0);
      rows[drag.index] = height;
      meta.rows = rows;
      vdTableApply(drag.table, meta);
      placeGuide(drag, Math.round(height) + " px");
    }
  }
  function dragUp() { stopDrag(true); }
  function startDrag(e, hit) {
    e.preventDefault();
    e.stopPropagation();
    clearSelection();
    hideGuide(true);
    const meta = states.get(hit.table);
    const before = vdTableState(meta);
    const count = vdTableColumnCount(hit.table);
    /* 以真实渲染出来的列宽为基准，模型百分比只当参考 */
    const rect = hit.table.getBoundingClientRect();
    const edges = columnEdges(hit.table);
    const start = [];
    for (let k = 0; k < count; k++) {
      const w = rect.width > 0 && edges[k] !== undefined && edges[k + 1] !== undefined
        ? (edges[k + 1] - edges[k]) / rect.width * 100 : 100 / Math.max(1, count);
      start.push(w > 0 ? w : 100 / Math.max(1, count));
    }
    const boundary = edges[hit.index + 1] !== undefined ? edges[hit.index + 1] : e.clientX;
    const z = vdZoomOf(hit.table);
    drag = { type: hit.type, table: hit.table, index: hit.index, startX: e.clientX, startY: e.clientY,
      start: start, before: before, grabOffset: e.clientX - boundary, zoom: z,
      startHeight: vdTableRows(hit.table)[hit.index].getBoundingClientRect().height / z };
    hover = hit;
    root.classList.add("is-table-resizing");
    document.addEventListener("mousemove", dragMove);
    document.addEventListener("mouseup", dragUp);
    placeGuide(drag);
  }
  function removeSelectionListeners() {
    document.removeEventListener("mousemove", selectMove);
    document.removeEventListener("mouseup", selectUp);
  }
  function selectMove(e) {
    if (!down || !enabled) return;
    const cell = e.target && e.target.closest ? e.target.closest("td,th") : null;
    const table = cell && cell.closest("table");
    if (!cell || table !== down.table || cell.hasAttribute("data-hg-covered")) return;
    const at = coord(table, cell);
    if (!at) return;
    if (!selecting) {
      if (Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) < 5) return;
      if (at.r === down.at.r && at.c === down.at.c) return;
      selecting = true;
      root.classList.add("is-table-selecting");
      const sel = window.getSelection();
      if (sel) sel.removeAllRanges();
    }
    e.preventDefault();
    down.last = at;
    choose(table, down.at, at);
    if(selecting && down.last && !down.caretSet) {
      down.caretSet = true;
      focusSelectionCaret();
    }
  }
  function selectUp() {
    if (!down) return;
    const current = down;
    const wasSelecting = selecting;
    down = null;
    removeSelectionListeners();
    root.classList.remove("is-table-selecting");
    if (!enabled) return;
    if (selecting) {
      selecting = false;
      suppressClick = true;
      choose(current.table, current.at, current.last || current.at);
      if (wasSelecting && !current.caretSet) focusSelectionCaret();
    } else {
      choose(current.table, current.at, current.at);
    }
  }
  function outsideDown(e) {
    /* 右键菜单挂在正文外：按它不算点外面，选区要留着 */
    if(ctx.contains(e.target)) return;
    if (!root.contains(e.target)) { clearSelection(); hideGuide(true); }
  }
  /* 表格内右键：接管成站内菜单。落在既有选区外时先把选区收到该格，
     落在选区内则保持原选区（Word / 飞书口径：多选后右键删的是整段） */
  function onContextMenu(e) {
    if(!enabled) return;
    const cell = e.target && e.target.closest ? e.target.closest("td,th") : null;
    const table = cell && cell.closest("table");
    const el = getEl();
    if(!cell || !table || !el || !el.contains(table) || tables(el).indexOf(table) < 0
      || cell.hasAttribute("data-hg-covered")) return;
    const at = coord(table, cell);
    if(!at) return;
    e.preventDefault();
    e.stopPropagation();
    const inSelection = selected && selected.table === table
      && at.r >= selected.r0 && at.r <= selected.r1
      && at.c >= selected.c0 && at.c <= selected.c1;
    if(!inSelection) choose(table, at, at);
    openCtxMenu(e.clientX, e.clientY);
  }
  function onMove(e) {
    if (!enabled || down || drag) return;
    const hit = hitTest(e);
    hover = hit;
    const el = getEl();
    if (el) el.style.cursor = hit ? (hit.type === "col" ? "ew-resize" : "ns-resize") : "";
    if (hit) placeGuide(hit);
    else hideGuide();
  }
  function onDown(e) {
    if (!enabled || e.button !== 0) return;
    const hit = hitTest(e);
    if (hit) { startDrag(e, hit); return; }
    const cell = e.target && e.target.closest ? e.target.closest("td,th") : null;
    const table = cell && cell.closest("table");
    const el = getEl();
    if (!cell || !table || !el.contains(table) || tables(el).indexOf(table) < 0 || cell.hasAttribute("data-hg-covered")) {
      clearSelection();
      return;
    }
    const at = coord(table, cell);
    if (!at) return;
    down = { table: table, cell: cell, at: at, x: e.clientX, y: e.clientY };
    selecting = false;
    document.addEventListener("mousemove", selectMove);
    document.addEventListener("mouseup", selectUp);
  }
  function onLeave() { if (!drag && !down) hideGuide(); }
  function onClick(e) {
    if (!suppressClick) return;
    suppressClick = false;
    e.preventDefault();
    e.stopPropagation();
  }
  function onKey(e) {
    if (e.key === "Escape") { clearSelection(); hideGuide(true); }
  }
  function onScroll() {
    if (drag) placeGuide(drag);
    else if (hover) placeGuide(hover);
    placeMenu();
  }
  function setEditable(on) {
    enabled = !!on;
    if (enabled) document.addEventListener("mousedown", outsideDown);
    else {
      document.removeEventListener("mousedown", outsideDown);
      down = null;
      selecting = false;
      removeSelectionListeners();
      stopDrag(false);
      root.classList.remove("is-table-selecting");
      clearSelection();
      hideGuide(true);
    }
  }
  function doMerge() {
    if (!selected) return;
    const meta = states.get(selected.table);
    const rect = { r: selected.r0, c: selected.c0, rs: selected.r1 - selected.r0 + 1, cs: selected.c1 - selected.c0 + 1 };
    meta.merges = meta.merges.filter(function(m) {
      return m.r + m.rs <= rect.r || rect.r + rect.rs <= m.r || m.c + m.cs <= rect.c || rect.c + rect.cs <= m.c;
    });
    meta.merges.push(rect);
    vdTableApply(selected.table, meta);
    paintSelection();
    updateMenu();
    if (onChange) onChange();
  }
  function doSplit() {
    const merge = exactMerge();
    if (!selected || !merge) return;
    const meta = states.get(selected.table);
    meta.merges = meta.merges.filter(function(m) { return m !== merge; });
    vdTableApply(selected.table, meta);
    paintSelection();
    updateMenu();
    if (onChange) onChange();
  }
  function doEqual() {
    if (!selected) return;
    const meta = states.get(selected.table);
    meta.cols = [];
    vdTableApply(selected.table, meta);
    placeMenu();
    if (onChange) onChange();
  }
  buttons.merge.addEventListener("click", function() {
    if (!selected || buttons.merge.disabled) return;
    doMerge();
  });
  buttons.split.addEventListener("click", function() {
    if (!selected || buttons.split.disabled) return;
    doSplit();
  });
  buttons.equal.addEventListener("click", function() {
    doEqual();
  });
  ["row-above", "row-below", "col-left", "col-right", "row-delete", "col-delete"].forEach(function(action) {
    buttons[action].addEventListener("click", function() { changeStructure(action); });
  });
  const el = getEl();
  if (el) {
    el.addEventListener("mousemove", onMove);
    el.addEventListener("mousedown", onDown);
    el.addEventListener("mouseleave", onLeave);
    el.addEventListener("click", onClick, true);
    el.addEventListener("keydown", onKey);
    el.addEventListener("contextmenu", onContextMenu);
  }
  document.addEventListener("keydown", onTableShortcutKey, true);
  root.addEventListener("paste", onTablePaste, true);
  document.addEventListener("scroll", onScroll, true);
  window.addEventListener("resize", onScroll);
  setEditable(canEdit());
  observeSizes();
  return {
    sync: sync,
    setEditable: setEditable,
    openAtCaret: openAtCaret,
    /* 整篇正文被替换（导入）后重新喂一次表格布局：换完正文还没有 editing 快照，
       直接按新正文里的 <!-- hg-table --> 元数据重放合并与列宽 */
    seed: function(metas) {
      seeds = Array.isArray(metas) ? metas.slice() : [];
      seeded = false;
      sync();
    },
    getMetaList: function() {
      return tables(getEl()).map(function(table) { return states.get(table) || vdTableState(null); });
    },
    /* 正文粘贴生成的表格：把剪贴板里带的列宽 / 行高 / 合并挂到这张新表上 */
    adoptTable: function(table, meta) {
      if(!enabled || !table || !table.isConnected) return false;
      if(tables(getEl()).indexOf(table) < 0) return false;
      const rows = vdTableRows(table).length;
      const cols = vdTableColumnCount(table);
      if(!rows || !cols) return false;
      const next = vdTableState(meta);
      if(next.cols.length !== cols) next.cols = [];
      if(next.rows.length !== rows) next.rows = [];
      next.merges = vdTableMerges(next, rows, cols);
      states.set(table, next);
      vdTableApply(table, next);
      const signature = vdTableSignature(table);
      let hit = false;
      records.forEach(function(rec) {
        if(rec.table === table) {
          rec.meta = next;
          rec.signature = signature;
          hit = true;
        }
      });
      if(!hit) records.push({ table: table, meta: next, signature: signature });
      return true;
    },
    dispose: function() {
      setEditable(false);
      document.documentElement.classList.remove("hg-vd-ctx-open");
      if (el) {
        el.removeEventListener("mousemove", onMove);
        el.removeEventListener("mousedown", onDown);
        el.removeEventListener("mouseleave", onLeave);
        el.removeEventListener("click", onClick, true);
        el.removeEventListener("keydown", onKey);
        el.removeEventListener("contextmenu", onContextMenu);
      }
      document.removeEventListener("keydown", onTableShortcutKey, true);
      root.removeEventListener("paste", onTablePaste, true);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
      document.removeEventListener("mousedown", onCtxOutside, true);
      document.removeEventListener("keydown", onCtxKey, true);
      if (sizeObserver) { sizeObserver.disconnect(); sizeObserver = null; }
      guide.remove(); tip.remove(); menu.remove(); ctx.remove();
      records = [];
    }
  };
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
  let s = offsetAt(nodes, range.startContainer, range.startOffset);
  let e = offsetAt(nodes, range.endContainer, range.endOffset);
  if (s < 0 && range.startContainer && range.startContainer.nodeType === 1) {
    s = offsetAtElementBoundary(nodes, range.startContainer, range.startOffset, "start");
  }
  if (e < 0 && range.endContainer && range.endContainer.nodeType === 1) {
    e = offsetAtElementBoundary(nodes, range.endContainer, range.endOffset, "end");
  }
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
  /* 只有焦点还在编辑器组件里（工具条按钮）才用旧范围兜底。点大纲、标题、评论栏等
     组件外的地方时选区会被清掉，这时再还原旧范围会把光标和焦点拽回正文（移动端弹键盘）。
     选区气泡与字号/颜色浮层的 mousedown 已 preventDefault，不会走到这里。 */
  const widget = vd.vditor.element;
  const ae = document.activeElement;
  if (!widget || !ae || !widget.contains(ae)) return null;
  /* 正文外挂在组件里的输入框（图片题注等）：焦点在可输入控件上时不能用旧范围兜底，
     否则恢复选区会把焦点从输入框拽回正文 */
  if (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT" || ae.isContentEditable) return null;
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
/* 图片选中后出现边框和四角把手，拖动只改正文排版宽度，高度等比跟随；
   选中态同时在图片下方浮出对齐（左/中/右）与题注输入条 */
function vdBindImageResize(root, getEl, meta, onChange) {
  const frame = document.createElement("div");
  frame.className = "hg-img-frame";
  frame.hidden = true;
  frame.innerHTML = ["nw", "ne", "sw", "se"].map(function(corner) {
    return '<button type="button" class="hg-img-handle" data-hg-img="' + corner
      + '" aria-label="拖动调整图片大小" title="拖动调整大小" tabindex="-1"></button>';
  }).join("");
  const handles = Array.from(frame.querySelectorAll(".hg-img-handle"));
  const tip = document.createElement("div");
  tip.className = "hg-img-tip";
  tip.hidden = true;
  const bar = document.createElement("div");
  bar.className = "hg-img-bar";
  bar.hidden = true;
  bar.innerHTML =
    '<div class="hg-img-align" role="group" aria-label="图片对齐">'
      + '<button type="button" data-hg-align="left" aria-label="左对齐" title="左对齐">' + icon("alignLeft", 16) + '</button>'
      + '<button type="button" data-hg-align="center" aria-label="居中对齐" title="居中对齐">' + icon("alignCenter", 16) + '</button>'
      + '<button type="button" data-hg-align="right" aria-label="右对齐" title="右对齐">' + icon("alignRight", 16) + '</button>'
    + '</div>'
    + '<span class="hg-img-bar-sep" aria-hidden="true"></span>'
    + '<input type="text" class="hg-img-cap-input" maxlength="120" placeholder="添加题注" aria-label="图片题注" autocomplete="off">'
    + '<button type="button" class="hg-img-del" data-hg-img-del aria-label="删除图片" title="删除图片">' + icon("trash", 16) + '</button>';
  const alignBtns = Array.from(bar.querySelectorAll("[data-hg-align]"));
  const capInput = bar.querySelector(".hg-img-cap-input");
  const delBtn = bar.querySelector("[data-hg-img-del]");
  root.appendChild(frame);
  root.appendChild(tip);
  root.appendChild(bar);
  let active = null;
  let activeKey = null;
  let dragging = false;
  let pinned = false;
  let corner = "";
  let startX = 0;
  let startY = 0;
  let startWidth = 0;
  let startHeight = 0;
  let dead = false;
  let dragMove = null;
  let dragUp = null;
  let sizeObserver = null;
  const watchedImages = new WeakSet();
  /* 版面变了（评论栏开合、字号、上一段变长）图片会挪位，
     框和把手要跟着重画，否则停在旧坐标 */
  function observeSizes() {
    if (typeof ResizeObserver === "undefined") return;
    if (!sizeObserver) {
      sizeObserver = new ResizeObserver(function() { place(); });
    }
    const el = getEl();
    if (el) sizeObserver.observe(el);
    if (active) sizeObserver.observe(active);
  }
  function watchImage(img) {
    if (!img || watchedImages.has(img)) return;
    watchedImages.add(img);
    img.addEventListener("load", place);
    if (sizeObserver) sizeObserver.observe(img);
  }
  /* 正文被重新渲染时图片元素会换新的，旧节点上的框就停在旧坐标；
     按图片键重新找到新节点，框跟着走 */
  function reattach(el) {
    if (!activeKey || !el) return false;
    const list = vdImageKeys(el);
    for (let i = 0; i < list.length; i++) {
      if (list[i].key === activeKey) {
        if (list[i].img !== active) { active = list[i].img; watchImage(active); }
        return true;
      }
    }
    return false;
  }

  function syncBar() {
    if (!active || !pinned) { bar.hidden = true; return; }
    const el = getEl();
    const key = el ? vdImageKeyOf(el, active) : null;
    if (!key) { bar.hidden = true; return; }
    const m = meta.get(key) || {};
    alignBtns.forEach(function(b) {
      const on = (m.align || "") === b.getAttribute("data-hg-align");
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.classList.toggle("is-on", on);
    });
    if (document.activeElement !== capInput) capInput.value = m.caption || "";
    bar.hidden = false;
  }
  function placeBar() {
    if (!active || !pinned) { bar.hidden = true; return; }
    syncBar();
    if (bar.hidden) return;
    const el = getEl();
    const rr = root.getBoundingClientRect();
    const z = vdZoomOf(root);
    const ir = active.getBoundingClientRect();
    const bw = bar.offsetWidth || 260;
    const bh = bar.offsetHeight || 36;
    const rootW = root.clientWidth || (rr.width / z);
    let left = (ir.left - rr.left) / z + (ir.width / z - bw) / 2;
    if (left < 0) left = 0;
    if (left + bw > rootW) left = Math.max(0, rootW - bw);
    /* 已有题注时浮条默认在图片下方居中；若窄屏下与题注文字重叠，先尝试与图片左缘对齐，
       仍重叠则排到题注下方，避免盖住正在编辑的题注 */
    const blk = el ? vdImgBlockOf(active, el) : null;
    const capSib = blk && blk.nextElementSibling;
    let top = (ir.bottom - rr.top) / z + 10;
    if (capSib && capSib.hasAttribute && capSib.hasAttribute("data-hg-cap")) {
      let cr = null;
      try {
        const rng = document.createRange();
        rng.selectNodeContents(capSib);
        cr = rng.getBoundingClientRect();
      } catch (e) { cr = capSib.getBoundingClientRect(); }
      const barTopS = rr.top + top * z;
      const barBotS = barTopS + bh * z;
      if (cr && cr.height > 0 && barTopS < cr.bottom && barBotS > cr.top
        && rr.left + left * z < cr.right && rr.left + (left + bw) * z > cr.left) {
        const tryLeft = Math.max(0, (ir.left - rr.left) / z);
        const tLeftS = rr.left + tryLeft * z;
        if (tryLeft + bw <= rootW && tLeftS < cr.right && tLeftS + bw * z > cr.left) {
          top = (cr.bottom - rr.top) / z + 10;
        } else if (tryLeft + bw <= rootW && tLeftS + bw * z <= cr.left) {
          left = tryLeft;
        } else {
          top = (cr.bottom - rr.top) / z + 10;
        }
      }
    }
    const elRect = el ? el.getBoundingClientRect() : null;
    if (elRect && rr.top + (top + bh + 10) * z > elRect.bottom && ir.height / z > bh + 24) {
      top = (ir.top - rr.top) / z - bh - 10;
    }
    bar.style.left = Math.round(left) + "px";
    bar.style.top = Math.round(top) + "px";
  }

  function place() {
    if (dead) return;
    const el = getEl();
    if (!active || !el || !el.contains(active)) {
      if (!reattach(el)) {
        frame.hidden = true;
        bar.hidden = true;
        active = null;
        pinned = false;
        return;
      }
    }
    const rr = root.getBoundingClientRect();
    const ir = active.getBoundingClientRect();
    const z = vdZoomOf(root);
    if (!ir.width || !ir.height) { frame.hidden = true; bar.hidden = true; return; }
    /* 不取整：根容器位置带小数，取整会让框和图片差半个到一像素 */
    frame.style.left = ((ir.left - rr.left) / z) + "px";
    frame.style.top = ((ir.top - rr.top) / z) + "px";
    frame.style.width = (ir.width / z) + "px";
    frame.style.height = (ir.height / z) + "px";
    frame.hidden = false;
    watchImage(active);
    placeBar();
  }
  function hide() {
    if (dragging) return;
    frame.hidden = true;
    tip.hidden = true;
    bar.hidden = true;
    active = null;
    activeKey = null;
    pinned = false;
  }
  /* 删除选中的图片：用选区 + 原生删除命令让 Vditor 感知并触发自动保存；
     命令不可用时退回直接摘除节点并补 input 事件。选中框态下按 Delete/Backspace
     与浮条/右键的「删除图片」都走这里，避免原生删除落到别处文字上 */
  function deleteImage(target) {
    if (dead) return false;
    const img = target || active;
    const el = getEl();
    if (!img || !el || !el.contains(img)) return false;
    const key = vdImageKeyOf(el, img);
    let removed = false;
    try {
      try { el.focus({ preventScroll: true }); } catch (e0) { /* 焦点失败仍尝试删除 */ }
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNode(img);
      sel.removeAllRanges();
      sel.addRange(range);
      removed = document.execCommand("delete");
    } catch (e) { removed = false; }
    if (!removed) {
      if (img.parentNode) img.parentNode.removeChild(img);
      try { el.dispatchEvent(new Event("input", { bubbles: true })); } catch (e2) { /* 仍继续清理 */ }
    }
    if (key) meta.delete(key);
    active = null;
    activeKey = null;
    pinned = false;
    frame.hidden = true;
    tip.hidden = true;
    bar.hidden = true;
    if (onChange) onChange();
    return true;
  }
  function applyWidth(w) {
    const el = getEl();
    if (!el || !active) return;
    const z = vdZoomOf(root);
    const contentWidth = Math.floor(el.getBoundingClientRect().width / z);
    const maxWidth = contentWidth > 0 ? contentWidth : 4000;
    const width = Math.max(40, Math.min(maxWidth, 4000, Math.round(w)));
    const key = vdImageKeyOf(el, active);
    if (key) vdImgMetaSet(meta, key, { width: width });
    active.setAttribute("width", String(width));
    active.style.width = width + "px";
    active.style.height = "auto";
    active.style.maxWidth = "100%";
    place();
    tip.textContent = width + " px";
    const rr = root.getBoundingClientRect();
    const ir = active.getBoundingClientRect();
    tip.style.left = Math.round((ir.right - rr.left) / z + 10) + "px";
    tip.style.top = Math.round((ir.bottom - rr.top) / z + 10) + "px";
    tip.hidden = false;
  }

  handles.forEach(function(handle) {
    handle.addEventListener("mousedown", function(e) {
      if (e.button !== 0 || dead) return;
      e.preventDefault();
      e.stopPropagation();
      const el = getEl();
      if (!active || !el) return;
      dragging = true;
      pinned = true;
      corner = handle.getAttribute("data-hg-img");
      startX = e.clientX;
      startY = e.clientY;
      const z = vdZoomOf(root);
      startWidth = active.getBoundingClientRect().width / z;
      startHeight = active.getBoundingClientRect().height / z;
      dragMove = function(ev) {
        if (!dragging || dead) return;
        const dx = (corner.charAt(1) === "e" ? ev.clientX - startX : startX - ev.clientX) / z;
        const dy = (corner.charAt(0) === "s" ? ev.clientY - startY : startY - ev.clientY) / z;
        const ratio = startHeight > 0 ? startHeight / startWidth : 1;
        const dyWidth = dy / ratio;
        applyWidth(startWidth + (Math.abs(dx) >= Math.abs(dyWidth) ? dx : dyWidth));
      };
      dragUp = function() {
        document.removeEventListener("mousemove", dragMove);
        document.removeEventListener("mouseup", dragUp);
        dragMove = null;
        dragUp = null;
        if (!dragging) return;
        dragging = false;
        tip.hidden = true;
        place();
        if (onChange) onChange();
      };
      document.addEventListener("mousemove", dragMove);
      document.addEventListener("mouseup", dragUp);
    });
  });

  /* 题注显示层不是正文，点它等于选中上面的图片并聚焦题注输入 */
  function captionImg(target) {
    const cap = target && target.closest ? target.closest("[data-hg-cap]") : null;
    if (!cap || !root.contains(cap)) return null;
    let prev = cap.previousElementSibling;
    const el = getEl();
    while (prev) {
      if (prev.tagName === "IMG" && el && el.contains(prev)) return prev;
      if (prev.querySelector) {
        const im = prev.querySelector("img");
        if (im && el && el.contains(im)) return im;
      }
      prev = prev.previousElementSibling;
    }
    return null;
  }

  /* 对齐按钮：写入内存表并立即重放显示层（块对齐 + 题注对齐） */
  alignBtns.forEach(function(btn) {
    btn.addEventListener("click", function(e) {
      e.preventDefault();
      e.stopPropagation();
      if (dead) return;
      const el = getEl();
      if (!active || !el) return;
      const key = vdImageKeyOf(el, active);
      if (!key) return;
      vdImgMetaSet(meta, key, { align: btn.getAttribute("data-hg-align") });
      vdApplyImageMeta(el, meta);
      place();
      if (onChange) onChange();
    });
  });
  /* 题注输入：边输边更新显示层与内存表；Enter 提交并失焦、Esc 还原 */
  function commitCaption() {
    const el = getEl();
    if (!el || !active) return;
    const key = vdImageKeyOf(el, active);
    if (!key) return;
    const val = String(capInput.value || "").replace(/\s+/g, " ").trim();
    const cur = meta.get(key) || {};
    if ((cur.caption || "") === val) return;
    vdImgMetaSet(meta, key, { caption: val });
    vdApplyImageMeta(el, meta);
    place();
    if (onChange) onChange();
  }
  let capStart = "";
  capInput.addEventListener("focus", function() {
    const el = getEl();
    const key = el && active ? vdImageKeyOf(el, active) : null;
    const m = key ? meta.get(key) : null;
    capStart = (m && m.caption) || capInput.value || "";
  });
  capInput.addEventListener("input", function(e) {
    e.stopPropagation();
    commitCaption();
  });
  capInput.addEventListener("keydown", function(e) {
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault();
      commitCaption();
      capInput.blur();
    } else if (e.key === "Escape") {
      e.preventDefault();
      const el = getEl();
      const key = el && active ? vdImageKeyOf(el, active) : null;
      if (key) {
        vdImgMetaSet(meta, key, { caption: capStart });
        vdApplyImageMeta(el, meta);
        place();
        if (onChange) onChange();
      }
      capInput.value = capStart;
      capInput.blur();
    }
  });
  capInput.addEventListener("blur", function() {
    const el = getEl();
    const key = el && active ? vdImageKeyOf(el, active) : null;
    if (key) {
      const cur = meta.get(key) || {};
      const val = String(cur.caption || "");
      if (capInput.value !== val) capInput.value = val;
    }
  });
  if (delBtn) {
    delBtn.addEventListener("click", function(e) {
      e.preventDefault();
      e.stopPropagation();
      deleteImage(active);
    });
  }
  bar.addEventListener("mousedown", function(e) {
    e.stopPropagation();
    /* 输入框要正常聚焦与选区；其余按钮按下不抢走正文焦点 */
    if (e.target === capInput || capInput.contains(e.target)) return;
    e.preventDefault();
  });
  bar.addEventListener("click", function(e) { e.stopPropagation(); });
  /* 图片选中态（点击图片出现选中框）下 Delete/Backspace 删图而不是删掉旧光标处的文字；
     焦点在输入框（题注等）时不拦 */
  const onKeyDown = function(e) {
    if (dead || dragging || !pinned || !active) return;
    if (e.isComposing || (e.key !== "Delete" && e.key !== "Backspace")) return;
    const t = e.target;
    if (t && t.closest && t.closest("input,textarea,select")) return;
    if (capInput.contains(document.activeElement)) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    deleteImage(active);
  };
  document.addEventListener("keydown", onKeyDown, true);

  const el0 = getEl();
  const onMove = function(e) {
    if (dragging || dead) return;
    let img = e.target && e.target.closest ? e.target.closest("img") : null;
    if (!img || !el0.contains(img)) img = captionImg(e.target);
    if (img && el0.contains(img)) {
      if (!pinned || active !== img) {
        active = img;
        activeKey = vdImageKeyOf(el0, img);
        pinned = false;
        place();
      }
      return;
    }
    if (!pinned) hide();
  };
  const onLeave = function(e) {
    if (dead || pinned) return;
    if (e.relatedTarget && (frame.contains(e.relatedTarget) || bar.contains(e.relatedTarget))) return;
    hide();
  };
  const onDown = function(e) {
    if (dead || frame.contains(e.target) || bar.contains(e.target)) return;
    if (e.button != null && e.button !== 0) { hide(); return; }
    let img = e.target && e.target.closest ? e.target.closest("img") : null;
    if (!img || !el0.contains(img)) {
      const ci = captionImg(e.target);
      if (ci) {
        e.preventDefault();
        active = ci;
        activeKey = vdImageKeyOf(el0, ci);
        pinned = true;
        place();
        setTimeout(function() { if (!dead && active === ci) { try { capInput.focus({ preventScroll: true }); } catch (err) { /* 聚焦失败仍可选图 */ } } }, 0);
        return;
      }
    }
    if (img && el0.contains(img)) {
      active = img;
      activeKey = vdImageKeyOf(el0, img);
      pinned = true;
      place();
    } else hide();
  };
  const onDocumentDown = function(e) {
    if (!dead && !dragging && !root.contains(e.target)) hide();
  };
  const onClick = function(e) {
    if (dead) return;
    if (bar.contains(e.target)) return;
    let img = e.target && e.target.closest ? e.target.closest("img") : null;
    if (!img || !el0.contains(img)) img = captionImg(e.target);
    if (!img || !el0.contains(img)) return;
    e.preventDefault();
    e.stopPropagation();
    active = img;
    activeKey = vdImageKeyOf(el0, img);
    pinned = true;
    place();
  };
  if (el0) {
    el0.addEventListener("mousemove", onMove);
    el0.addEventListener("mouseleave", onLeave);
  }
  root.addEventListener("mousedown", onDown);
  root.addEventListener("click", onClick, true);
  document.addEventListener("mousedown", onDocumentDown);
  window.addEventListener("scroll", place, true);
  window.addEventListener("resize", place);
  observeSizes();
  return { hide: hide, deleteImage: deleteImage, dispose: function() {
    if (dead) return;
    dead = true;
    dragging = false;
    active = null;
    document.removeEventListener("keydown", onKeyDown, true);
    if (dragMove) document.removeEventListener("mousemove", dragMove);
    if (dragUp) document.removeEventListener("mouseup", dragUp);
    dragMove = null;
    dragUp = null;
    if (el0) {
      el0.removeEventListener("mousemove", onMove);
      el0.removeEventListener("mouseleave", onLeave);
    }
    root.removeEventListener("mousedown", onDown);
    root.removeEventListener("click", onClick, true);
    document.removeEventListener("mousedown", onDocumentDown);
    window.removeEventListener("scroll", place, true);
    window.removeEventListener("resize", place);
    if (sizeObserver) { sizeObserver.disconnect(); sizeObserver = null; }
    frame.remove();
    tip.remove();
    bar.remove();
  } };
}

/* 只有会丢样式 / 转坏表格的粘贴才走自研转换：
   颜色、底色、字号写在 style 里，或表格带 rowspan / colspan，或用了 mark / u。
   普通富文本（标题、加粗、列表、代码块、无合并表格）仍交给 Vditor 原生粘贴。 */
function vdNeedsRichPaste(html) {
  if (!html) return false;
  if (!/rowspan|colspan|<mark[\s>]|<u[\s>]|<font[\s>]|<table[\s>]|<style[\s>]|style\s*=|width\s*=|height\s*=|bgcolor\s*=|align\s*=|valign\s*=|cellspacing\s*=|cellpadding\s*=|colgroup|<svg[\s>]|data:image\/svg\+xml|data-src\s*=|data-original\s*=|data-lazy-src\s*=|data-actualsrc\s*=/i.test(html)) return false;
  let box;
  try {
    const doc = new DOMParser().parseFromString(html, "text/html");
    box = doc.body || doc.documentElement;
  } catch (e) {
    box = document.createElement("div");
    box.innerHTML = html;
  }
  if (box.querySelector("table [rowspan], table [colspan]")) return true;
  if (box.querySelector("mark, u, font[color]")) return true;
  /* 图片自带宽高（企微 / 网页排版）：原生粘贴会把尺寸一起丢掉 */
  if (box.querySelector("img[width], img[height], img[style]")) return true;
  /* 公众号 / 懒加载网页图片：真实地址在 data-src，直接粘贴只剩空图 */
  if (box.querySelector("img[data-src], img[data-original], img[data-lazy-src], img[data-actualsrc]")) return true;
  /* 内联 SVG 图标在原生粘贴里会整块丢失，走富粘贴栅格化成图片附件 */
  if (box.querySelector("svg")) return true;
  if (Array.prototype.some.call(box.querySelectorAll("img"), function(img) {
    return /^\s*data:image\/svg\+xml/i.test(img.getAttribute("src") || "");
  })) return true;
  /* <style> 规则可能作用在正文段落 / 列表上，不只表格 */
  if (box.querySelector("style")) return true;
  if (box.querySelector("p[align], div[align], h1[align], h2[align], h3[align], h4[align], h5[align], h6[align], li[align]")) return true;
  const tables = box.querySelectorAll("table");
  for (let i = 0; i < tables.length; i += 1) {
    const table = tables[i];
    const ownStyle = String(table.getAttribute("style") || "").trim();
    if (ownStyle) return true;
    for (const name of ["width", "height", "border", "bgcolor", "align", "cellpadding", "cellspacing"]) {
      if (table.hasAttribute(name)) return true;
    }
    if (table.querySelector("caption, colgroup, col, tfoot, font")) return true;
    if (table.querySelector("[bgcolor], [align], [valign], [width], [height], [nowrap], [border]")) return true;
    if (Array.prototype.some.call(table.querySelectorAll("[style]"), function(el) {
      return !!String(el.getAttribute("style") || "").trim();
    })) return true;
  }
  return Array.prototype.some.call(box.querySelectorAll("[style]"), function(el) {
    return /(^|;)\s*(color|background(-color)?|font-size|font-family|font-weight|font-style|text-decoration(-line)?|text-align|text-indent|line-height|letter-spacing|text-transform|white-space|vertical-align|display)\s*:/i.test(el.getAttribute("style") || "");
  });
}
/* 行内反引号包住的文字原样保留，别把代码示例里的 <mark> 也当标记处理 */
function vdMapOutsideCode(line, fn) {
  return String(line || "").split(/(`+[^`]*`+)/).map(function(part) {
    return /^`+/.test(part) ? part : fn(part);
  }).join("");
}
/* Markdown 源里的 <mark> / <u> / <font> 是外部导入的常见写法：
   编辑器只认 span 样式层，先归一成等价 span，阅读态才有高亮 / 下划线 / 颜色 */
function vdNormalizeInlineFormatting(md) {
  const lines = String(md == null ? "" : md).split("\n");
  let fence = "";
  return lines.map(function(line) {
    const mark = /^\s*(```+|~~~+)/.exec(line);
    if (mark) {
      if (!fence) fence = mark[1].charAt(0);
      else if (mark[1].charAt(0) === fence) fence = "";
      return line;
    }
    if (fence) return line;
    return vdMapOutsideCode(line, function(part) {
      return part
        .replace(/<mark(?:\s[^>]*)?>([\s\S]*?)<\/mark>/gi, function(all, inner) {
          return '<span style="background-color:#FEF0C7">' + inner + "</span>";
        })
        .replace(/<u(?:\s[^>]*)?>([\s\S]*?)<\/u>/gi, function(all, inner) {
          return '<span style="text-decoration:underline">' + inner + "</span>";
        })
        .replace(/<font\b([^>]*)>([\s\S]*?)<\/font>/gi, function(all, attrs, inner) {
          const m = /color\s*=\s*["']?([^"'\s>]+)/i.exec(attrs || "");
          return m ? '<span style="color:' + m[1] + '">' + inner + "</span>" : inner;
        })
        .replace(/<sub(?:\s[^>]*)?>([\s\S]*?)<\/sub>/gi, function(all, inner) {
          return '<span style="vertical-align:sub">' + inner + "</span>";
        })
        .replace(/<sup(?:\s[^>]*)?>([\s\S]*?)<\/sup>/gi, function(all, inner) {
          return '<span style="vertical-align:super">' + inner + "</span>";
        })
        .replace(/<(s|strike|del)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, function(all, tag, inner) {
          return "~~" + inner + "~~";
        });
    });
  }).join("\n");
}
/* 剪贴板里的 blob: / data: 图片只是当前页面的临时地址，直接落进正文，
   保存后就是死链（data: 还会把整张图塞进数据库）。能转成文件就走附件上传。 */
function vdDataUrlFile(src) {
  try {
    const m = /^data:([^;,]+)?((?:;[^,]*)*),([\s\S]*)$/i.exec(String(src || ""));
    if (!m || !/^image\/(?:png|jpe?g|gif|webp)$/i.test(m[1] || "")) return null;
    const mime = m[1];
    const raw = /;base64/i.test(m[2] || "") ? atob(m[3]) : decodeURIComponent(m[3]);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const ext = (mime.split("/")[1] || "png").replace(/[^a-z0-9]/gi, "").slice(0, 8) || "png";
    return new File([bytes], "粘贴图片." + ext, { type: mime });
  } catch (e) { return null; }
}
async function vdBlobFile(src) {
  try {
    const res = await fetch(src);
    const blob = await res.blob();
    if (!blob || !blob.size) return null;
    const type = blob.type || "image/png";
    const ext = (type.split("/")[1] || "png").replace(/[^a-z0-9]/gi, "").slice(0, 8) || "png";
    return new File([blob], "粘贴图片." + ext, { type: type });
  } catch (e) { return null; }
}
function vdStripBlobImages(md) {
  return String(md || "")
    .replace(/!\[[^\]]*\]\(\s*blob:[^)\s]*\s*\)/gi, "")
    .replace(/<img\b[^>]*\bsrc\s*=\s*["']blob:[\s\S]*?["'][^>]*>/gi, "");
}
function vdRemoveImageSrc(text, src) {
  const s = String(src || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!s) return String(text || "");
  return String(text || "")
    .replace(new RegExp("!\\[[^\\]]*\\]\\(\\s*" + s + "\\s*\\)", "g"), "")
    .replace(new RegExp("<img\\b[^>]*?\\bsrc\\s*=\\s*[\"']" + s + "[\"'][^>]*>", "g"), "");
}

/* ---------- 正文 @ 提及候选（Vditor wysiwyg） ----------
   复用评论 / 表格候选浮层的 .mention-pop 样式与 /mention-candidates 接口。
   只认当前段落内、光标前的 @ 或全角 ＠；代码块 / 行内代码 / HTML 块里不弹。
   选中后插入纯文本「@显示名 」（带尾随空格：后端按词边界解析，名字后必须是非名字字符）。 */
const VD_MENTION_SKIP = [
  ".vditor-wysiwyg__block[data-type='code-block']",
  ".vditor-wysiwyg__block[data-type='html-block']",
  ".vditor-wysiwyg__block[data-type='math-block']",
  ".vditor-wysiwyg__block[data-type='mermaid']",
  ".vditor-wysiwyg__block[data-type='echarts']",
  ".vditor-wysiwyg__pre",
  "code:not([data-type='html-inline'])",
  "pre:not(.vditor-reset)"
].join(",");
const VD_MENTION_MAX_ITEMS = 50;
const VD_MENTION_MAX_HEIGHT = 280;
const VD_MENTION_RETRY_MS = 30000;
const VD_MENTION_GAP = 6;
const VD_MENTION_MIN_W = 260;
const VD_MENTION_MAX_W = 420;
/* 同一时刻只开一个候选框，避免多个编辑实例的下拉叠在一起 */
let activeVdMention = null;
function vdMentionNodeAt(nodes, offset) {
  for (let i = 0; i < nodes.length; i++) {
    if (offset < nodes[i].start + nodes[i].text.length) return nodes[i];
  }
  return null;
}
function vdMentionContext(el) {
  if (!el) return null;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  if (!range.collapsed || !el.contains(range.startContainer)) return null;
  const active = document.activeElement;
  if (active && active !== document.body && active !== el && !el.contains(active)) return null;
  const sc = range.startContainer;
  const se = sc.nodeType === 1 ? sc : sc.parentElement;
  if (!se || !el.contains(se)) return null;
  if (se.closest && se.closest(VD_MENTION_SKIP)) return null;
  /* 提及标记必须与光标在同一段落块：块里没有 @ / ＠ 时直接返回，避免每次按键扫描整篇正文 */
  const block = vdBlockOf(sc, el);
  if (!block) return null;
  const blockText = block.textContent || "";
  if (blockText.indexOf("@") < 0 && blockText.indexOf("＠") < 0) return null;
  const nodes = textNodes(el);
  const at = offsetAt(nodes, sc, range.startOffset);
  if (at < 0) return null;
  const before = joinedText(nodes).slice(0, at);
  let mark = before.lastIndexOf("@");
  const markFull = before.lastIndexOf("＠");
  if (markFull > mark) mark = markFull;
  if (mark < 0) return null;
  /* 邮箱 / 账号名里的 @ 不算提及入口；中文没有词边界，只把 ASCII 字母数字下划线视为名字延续 */
  if (/[A-Za-z0-9_]/.test(before.charAt(mark - 1))) return null;
  const query = before.slice(mark + 1);
  if (/[\s\u3000]/.test(query) || query.length > 20) return null;
  const markNode = vdMentionNodeAt(nodes, mark);
  if (!markNode || vdBlockOf(markNode.node, el) !== block) return null;
  return { mark: mark, at: at, query: query, block: block };
}

function createVdBodyMention(host) {
  let layer = null;
  let opened = false;
  let items = [];
  let index = 0;
  let start = 0;
  let end = 0;
  let notice = "";
  let members = [];
  let loadState = "idle"; /* idle / loading / ready / error */
  let loading = false;
  let failedAt = 0;
  let seq = 0;
  let suppressedMark = -1;
  let composing = false;
  let timer = 0;
  let frame = 0;

  function cfg() {
    return (host.getMention && host.getMention()) || null;
  }
  function selfId() {
    const c = cfg();
    const v = c && c.excludeUserId;
    return typeof v === "function" ? (v() || "") : (v || "");
  }

  function loadMembers(force) {
    const c = cfg();
    if (!c || typeof c.loadMembers !== "function" || loading) return;
    if (!force && loadState === "ready") return;
    /* 候选拉取失败后短暂退避，避免断网时每次输入都重试 */
    if (!force && failedAt && Date.now() - failedAt < VD_MENTION_RETRY_MS) return;
    loading = true;
    loadState = "loading";
    const my = ++seq;
    if (opened) { notice = "正在加载成员…"; render(); }
    let p;
    try {
      p = c.loadMembers(force);
    } catch (e) {
      p = Promise.reject(e);
    }
    Promise.resolve(p).then(function(list) {
      if (my !== seq) return;
      loading = false;
      failedAt = 0;
      loadState = "ready";
      members = list || [];
      if (opened || (host.canOpen && host.canOpen())) schedule();
    }, function() {
      if (my !== seq) return;
      loading = false;
      failedAt = Date.now();
      loadState = "error";
      if (opened) render();
      else schedule();
    });
  }

  function ensureLayer() {
    if (layer) return layer;
    layer = document.createElement("div");
    layer.className = "mention-pop";
    layer.setAttribute("role", "listbox");
    layer.hidden = true;
    /* 按下时不抢焦点，否则正文选区丢失、Vditor 会收起候选 */
    layer.addEventListener("mousedown", function(e) { e.preventDefault(); });
    layer.addEventListener("click", function(e) {
      if (e.target.closest("[data-mp-retry]")) {
        loadState = "idle";
        failedAt = 0;
        loadMembers(true);
        return;
      }
      const b = e.target.closest("[data-mp-idx]");
      if (b) pick(Number(b.dataset.mpIdx));
    });
    document.body.appendChild(layer);
    return layer;
  }

  function caretRect() {
    const el = host.getEl();
    if (!el) return null;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.startContainer)) return null;
    let r = null;
    try { r = range.getBoundingClientRect(); } catch (e) { r = null; }
    if (!r || (!r.left && !r.top && !r.width && !r.height)) {
      try {
        const rects = range.getClientRects ? range.getClientRects() : null;
        if (rects && rects.length) r = rects[rects.length - 1];
      } catch (e) { /* 忽略 */ }
    }
    if (!r || (!r.left && !r.top && !r.width && !r.height)) {
      const block = vdBlockOf(range.startContainer, el);
      if (block) r = block.getBoundingClientRect();
    }
    return r && (r.left || r.top || r.width || r.height) ? r : null;
  }

  function place() {
    if (!opened || !layer) return;
    const r = caretRect();
    if (!r) { close(); return; }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.round(Math.min(Math.max(r.width, VD_MENTION_MIN_W), VD_MENTION_MAX_W, vw - 16));
    const above = r.top - VD_MENTION_GAP - 8;
    const below = vh - r.bottom - VD_MENTION_GAP - 8;
    const openAbove = above >= 160 || above >= below;
    const space = Math.max(openAbove ? above : below, 96);
    /* 视口边缘兜底：下方空间极小时不要把浮层顶出屏幕 */
    const visible = Math.max(openAbove ? r.top - VD_MENTION_GAP : vh - r.bottom - VD_MENTION_GAP, 0);
    layer.style.width = width + "px";
    layer.style.left = Math.round(Math.max(8, Math.min(r.left, vw - width - 8))) + "px";
    layer.style.maxHeight = Math.round(Math.min(VD_MENTION_MAX_HEIGHT, space, visible)) + "px";
    if (openAbove) {
      layer.style.top = "auto";
      layer.style.bottom = Math.round(vh - r.top + VD_MENTION_GAP) + "px";
    } else {
      layer.style.bottom = "auto";
      layer.style.top = Math.round(r.bottom + VD_MENTION_GAP) + "px";
    }
  }

  function onViewportChange() {
    if (frame) return;
    frame = requestAnimationFrame(function() {
      frame = 0;
      place();
    });
  }

  function close() {
    opened = false;
    items = [];
    index = 0;
    notice = "";
    if (layer) layer.hidden = true;
    if (activeVdMention === api) activeVdMention = null;
    window.removeEventListener("scroll", onViewportChange, true);
    window.removeEventListener("resize", onViewportChange);
  }

  function render() {
    ensureLayer();
    layer.hidden = !opened;
    if (!opened) return;
    if (!items.length) {
      layer.innerHTML = '<div class="cm-empty"' +
        (loadState === "error" ? ' data-mp-retry="1" role="button" tabindex="0"' : '') +
        '>' + esc(notice || "") + '</div>';
      place();
      return;
    }
    layer.innerHTML = items.map(function(m, i) {
      const org = memberOrg(m);
      return '<button type="button" class="cm-item' + (i === index ? " on" : "") + '" data-mp-idx="' + i
        + '" role="option" aria-selected="' + (i === index) + '">' +
        avatarHTML(m.displayName, "sm") +
        '<span class="cm-main">' +
          '<span class="cm-name ellipsis">' + esc(m.displayName) + '</span>' +
          '<span class="cm-sub ellipsis"><i' + (org.hasCompany ? ' style="background:' + companyColor(companyNameOf(m)) + '"' : '') + '></i>'
            + esc(org.text) + '</span>' +
        '</span>' +
        (m.username ? '<span class="cm-user">@' + esc(m.username) + '</span>' : '') +
      '</button>';
    }).join("");
    place();
    const on = layer.querySelector(".cm-item.on");
    if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest" });
  }

  function openList(nextItems, mark, at, nt) {
    if (activeVdMention && activeVdMention !== api) activeVdMention.close();
    activeVdMention = api;
    const same = opened && start === mark && items.length === nextItems.length
      && items.every(function(it, i) { return it.userId === nextItems[i].userId; });
    opened = true;
    items = nextItems || [];
    if (!same) index = 0;
    else if (index >= items.length) index = 0;
    start = mark;
    end = at;
    notice = nt || "";
    render();
    window.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);
  }

  function detect() {
    timer = 0;
    if (!host.canOpen || !host.canOpen()) { close(); return; }
    const c = cfg();
    if (!c || typeof c.loadMembers !== "function") { close(); return; }
    const ctx = vdMentionContext(host.getEl());
    if (!ctx) { suppressedMark = -1; close(); return; }
    if (suppressedMark === ctx.mark) { close(); return; }
    suppressedMark = -1;
    loadMembers();
    const self = selfId();
    const q = ctx.query.toLowerCase();
    const list = members.filter(function(m) {
      if (!m || !m.userId || !m.displayName) return false;
      if (self && m.userId === self) return false;
      return (m.displayName || "").toLowerCase().indexOf(q) >= 0
        || (m.username || "").toLowerCase().indexOf(q) >= 0
        || memberOrg(m).text.toLowerCase().indexOf(q) >= 0;
    }).slice(0, VD_MENTION_MAX_ITEMS);
    let nt = "";
    if (loadState !== "ready") {
      nt = loadState === "error" ? "成员加载失败，点击重试" : "正在加载成员…";
    } else if (!list.length && !q) {
      nt = "暂无可提及的成员";
    }
    if (!list.length && !nt) { close(); return; }
    openList(list, ctx.mark, ctx.at, nt);
  }

  function schedule() {
    if (timer) return;
    timer = setTimeout(detect, 0);
  }

  function insertMention(el, from, to, insert) {
    const nodes = textNodes(el);
    const full = joinedText(nodes);
    const a = Math.max(0, Math.min(full.length, from));
    const b = Math.max(a, Math.min(full.length, to));
    const range = rangeAt(nodes, a, b);
    if (!range) return false;
    const tn = document.createTextNode(insert);
    range.deleteContents();
    range.insertNode(tn);
    const after = document.createRange();
    after.setStartAfter(tn);
    after.collapse(true);
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(after);
    }
    try {
      const vd = host.getVd && host.getVd();
      if (vd && vd.vditor && vd.vditor.wysiwyg) vd.vditor.wysiwyg.range = after;
    } catch (e) { /* 选区回填失败不影响已插入文字 */ }
    if (host.afterInsert) host.afterInsert();
    return true;
  }

  function pick(i) {
    const m = items[i];
    if (!m) return;
    const el = host.getEl();
    const ctx = vdMentionContext(el);
    if (!ctx || ctx.mark !== start) { close(); return; }
    const insert = "@" + m.displayName + " ";
    const to = ctx.at;
    close();
    insertMention(el, start, to, insert);
  }

  function move(step) {
    const n = items.length;
    if (!n) return;
    index = (index + step + n) % n;
    render();
  }

  function onKeydown(e) {
    if (e.isComposing || e.keyCode === 229) { composing = true; return; }
    if (!opened) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const el = host.getEl();
    if (!el || !e.target || !(e.target === el || el.contains(e.target))) return;
    if (e.key === "ArrowDown") {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      move(1);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      move(-1);
      return;
    }
    /* 只有真正有候选时才把 Enter / Tab 交给选择，加载与失败提示态下回车仍按普通换行处理 */
    if ((e.key === "Enter" || e.key === "Tab") && items.length) {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      pick(index);
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      suppressedMark = start;
      close();
    }
  }

  function onInput(e) {
    if (e && e.isComposing) return;
    if (composing) return;
    schedule();
  }
  function onKeyup(e) {
    if (e.isComposing || e.keyCode === 229 || composing) return;
    /* 候选打开时方向键 / 回车 / Esc 由 keydown 消费，keyup 不再重算，避免把选中项重置回首项 */
    if (opened && (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "Enter"
      || e.key === "Tab" || e.key === "Escape")) return;
    schedule();
  }
  function onMouseup(e) {
    const el = host.getEl();
    if (!el || !e.target || !(e.target === el || el.contains(e.target))) return;
    schedule();
  }
  function onCompositionStart() {
    composing = true;
  }
  function onCompositionEnd() {
    composing = false;
    schedule();
  }
  function onFocusout() {
    setTimeout(function() {
      if (!opened) return;
      const el = host.getEl();
      const a = document.activeElement;
      if (!el || !a || !(a === el || el.contains(a))) close();
    }, 0);
  }
  function onDocMousedown(e) {
    if (!opened) return;
    if (layer && layer.contains(e.target)) return;
    const el = host.getEl();
    if (el && el.contains(e.target)) return;
    close();
  }

  host.root.addEventListener("keydown", onKeydown, true);
  host.root.addEventListener("input", onInput, true);
  host.root.addEventListener("keyup", onKeyup, true);
  host.root.addEventListener("mouseup", onMouseup, true);
  host.root.addEventListener("compositionstart", onCompositionStart, true);
  host.root.addEventListener("compositionend", onCompositionEnd, true);
  host.root.addEventListener("focusout", onFocusout, true);
  document.addEventListener("mousedown", onDocMousedown, true);

  const api = {
    close: close,
    dispose: function() {
      close();
      if (timer) { clearTimeout(timer); timer = 0; }
      host.root.removeEventListener("keydown", onKeydown, true);
      host.root.removeEventListener("input", onInput, true);
      host.root.removeEventListener("keyup", onKeyup, true);
      host.root.removeEventListener("mouseup", onMouseup, true);
      host.root.removeEventListener("compositionstart", onCompositionStart, true);
      host.root.removeEventListener("compositionend", onCompositionEnd, true);
      host.root.removeEventListener("focusout", onFocusout, true);
      document.removeEventListener("mousedown", onDocMousedown, true);
      if (layer && layer.parentNode) layer.parentNode.removeChild(layer);
      layer = null;
      seq++;
    }
  };
  return api;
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
  /* 编辑期间的图片元数据（宽度 / 对齐 / 题注）：DOM 上的 width 与自定义属性每次 spin 都会丢，
     按图片键（地址 + 同址第几张）记着，保存时由上层写回 Markdown 源码 */
  const imgMeta = new Map();
  /* 自定义工具条按钮 + 工具条重建观察 + 图片拖拽把手 */
  let toolbarItems = [];
  let toolbarObserver = null;
  let toolbarListener = null;
  let imgResize = null;
  let tableTools = null;
  let codeLang = null;
  /* 正文 @ 提及候选：只有宿主传了 mention 配置才挂（旧入口不传即无感） */
  let mentionApi = null;
  const tableSeed = vdTableStripMeta(vdNormalizeInlineFormatting(repairStrongEmMd(String(opts.markdown == null ? "" : opts.markdown))));
  let readyResolve = null;
  const ready = new Promise(function(resolve) { readyResolve = resolve; });
  try {
    vd = new window.Vditor(root, {
      after: function() {
        vdApplyToolbarIcons(root);
        vdWireToolbarTips(root);
        if (readyResolve) readyResolve();
      },
      cdn: VD_BASE,
      lang: "zh_CN",
      icon: "ant",
      mode: "wysiwyg",
      value: tableSeed.markdown,
      height: "auto",
      minHeight: opts.minHeight || 420,
      placeholder: String(opts.placeholder || ""),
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
      /* Vditor 自带的图片预览是整屏浮层，和「正文内弹框」的口径冲突：
         关掉它，双击改由下面的 openImageElementPreview 弹正文内的小框 */
      image: { isPreview: false },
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
  tableTools = vdBindTableTools(root, contentEl, tableSeed.metas, function() { return !readOnly; }, function() {
    if (readOnly) return;
    if (tableTools) tableTools.sync();
    try { vd.vditor.undo.addToUndoStack(vd.vditor); } catch (e) { /* 旧版无撤销接口时仍保留表格编辑 */ }
    if (opts.onDirty) opts.onDirty();
  });
  if (opts.readOnly) {
    try { vd.disabled(); } catch (e) { /* 版本差异忽略 */ }
    vdSetTaskInputsDisabled(root, true);
  } else {
    try { vd.enable(); } catch (e) { /* 版本差异忽略 */ }
    vdSetTaskInputsDisabled(root, false);
    imgResize = vdBindImageResize(root, contentEl, imgMeta, function() {
      if (opts.onDirty) opts.onDirty();
    });
  }

  function contentEl() {
    return vd && vd.vditor && vd.vditor.wysiwyg ? vd.vditor.wysiwyg.element : null;
  }
  /* 直接改 DOM 的格式操作 Vditor 不会自己记撤销栈：改完显式打一个点，Ctrl+Z 才能退回 */
  function vdRecordUndo() {
    try {
      if (vd && vd.vditor && vd.vditor.undo && typeof vd.vditor.undo.addToUndoStack === "function") {
        vd.vditor.undo.addToUndoStack(vd.vditor);
      }
    } catch (e) { /* 旧版无撤销接口时忽略 */ }
  }
  /* 题注显示层（[data-hg-cap]）只是渲染层：Vditor 每次 spin 都会把正文整体过一遍 Lute 再写回，
     留在正文里会被当普通段落复制出一段文字。在按键 / 工具条 / 粘贴等会触发 Vditor 重排的命令前摘掉，
     处理完再由 vdSyncLayers 按内存元数据补回。
     注意不要在 beforeinput / input 里摘：输入过程中改 DOM 会让 Blink 的插入点错乱，
     options.input 也收不到回调（选区会被挪到正文外）。普通键入只会 spin 光标所在块，题注层不受影响 */
  root.addEventListener("compositionend", function(e) {
    const el = contentEl();
    if (!el || !e.target || !el.contains(e.target)) return;
    setTimeout(function() { if (root.isConnected) vdSyncLayers(); }, 0);
  }, true);
  root.addEventListener("drop", function(e) {
    const el = contentEl();
    if (!el || !e.target || !el.contains(e.target)) return;
    vdDetachCaps(el);
    setTimeout(function() { if (root.isConnected) vdSyncLayers(true); }, 0);
  }, true);
  /* 快捷键 / 方向键 / 工具条按钮 / 点选都会让 Vditor 在 keydown/keyup/mousedown 里
     自己改写或重新解析正文（例如 End 键后的修复），同样先摘掉题注层 */
  function vdDetachCapsFor(rootEvent) {
    const el = contentEl();
    if (!el) return;
    /* 点题注本身是「选中图片 + 聚焦题注输入」，别把题注层摘掉（否则找不到对应图片） */
    if (rootEvent.type === "mousedown" && rootEvent.target && rootEvent.target.closest
      && rootEvent.target.closest("[data-hg-cap]")) return;
    const inContent = rootEvent.target && el.contains(rootEvent.target);
    const btn = rootEvent.target && rootEvent.target.closest
      ? rootEvent.target.closest(".vditor-toolbar button[data-type]") : null;
    if (!inContent && !(btn && root.contains(btn))) return;
    vdDetachCaps(el);
    /* 正文里左键按下后的补层不回填旧选区：按下与抬起之间定时器就会触发，
       若把按下前的选区写回去，浏览器随后的点空白折叠选区会失效 */
    const clickedInContent = rootEvent.type === "mousedown" && inContent && rootEvent.button === 0;
    setTimeout(function() {
      if (root.isConnected) vdSyncLayers(false, clickedInContent);
    }, 0);
  }
  root.addEventListener("keydown", vdDetachCapsFor, true);
  root.addEventListener("keyup", vdDetachCapsFor, true);
  root.addEventListener("mousedown", vdDetachCapsFor, true);
  /* HTML 块（样式表格 / 分栏 / 折叠等）只显示预览：Vditor 的点击 / 方向键 / 段首退格会
     调用内部逻辑把源码 pre 设成 display:block 并选中源码，看起来就是表格变成一坨 HTML。
     在根节点捕获阶段拦下这些路径：源码锁回隐藏，光标落到块外相邻文字块；只读态不移动光标 */
  const VD_HTML_BLOCK_GUARD_KEYS = { ArrowDown: 1, ArrowRight: 1, ArrowLeft: 1, ArrowUp: 1, Backspace: 1 };
  function vdHtmlBlockKeyDir(key) {
    return key === "ArrowUp" || key === "ArrowLeft" || key === "Backspace" ? "before" : "after";
  }
  function vdHtmlBlockPointerHit(rootEvent) {
    const el = contentEl();
    if (!el || !rootEvent || !rootEvent.target || !el.contains(rootEvent.target)) return null;
    const block = vdHtmlBlockOf(rootEvent.target, el);
    return block ? { el: el, block: block } : null;
  }
  function vdHtmlBlockPointerGuard(rootEvent, isMouseDown) {
    const hit = vdHtmlBlockPointerHit(rootEvent);
    if (!hit) return;
    vdLockHtmlBlocks(hit.el);
    const ctrl = rootEvent.target.closest ? rootEvent.target.closest(VD_HTML_BLOCK_CTRL_SEL) : null;
    if (ctrl) return;
    rootEvent.stopPropagation();
    if (readOnly) return;
    rootEvent.preventDefault();
    /* 按下时落光标；键盘 / 触摸触发 click 没有 mousedown 也补一次 */
    if (!isMouseDown) {
      const info = vdHtmlBlockSelection(hit.el);
      if (info && info.collapsed) return;
    }
    const r = hit.block.getBoundingClientRect();
    vdHtmlBlockCaretOutside(hit.el, hit.block, rootEvent.clientY < r.top + r.height / 2 ? "before" : "after");
  }
  function vdCaretAtTopBlockStart(el, top, r) {
    const nodes = textNodes(el);
    const br = vdBlockRange(top, nodes);
    if (br.start < 0) {
      if (r.startContainer === top) return r.startOffset === 0;
      const st = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
      if (!st || !top.contains(st)) return false;
      return offsetAtElementBoundary(nodes, r.startContainer, r.startOffset, "start") < 0;
    }
    let s = offsetAt(nodes, r.startContainer, r.startOffset);
    if (s < 0 && r.startContainer.nodeType === 1) {
      s = offsetAtElementBoundary(nodes, r.startContainer, r.startOffset, "start");
    }
    return s >= 0 && s === br.start;
  }
  function vdGuardHtmlBlockKeydown(e) {
    const el = contentEl();
    if (!el || !e.target || (e.target !== el && !el.contains(e.target))) return;
    if (readOnly) return;
    vdLockHtmlBlocks(el);
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const r = sel.getRangeAt(0);
    if (!r || !el.contains(r.commonAncestorContainer)) return;
    const info = vdHtmlBlockSelection(el);
    if (info && info.collapsed) {
      vdHtmlBlockCaretOutside(el, info.block, vdHtmlBlockKeyDir(e.key));
      if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (info && (e.key === "Backspace" || e.key === "Delete")) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    /* 段首退格紧挨着 HTML 块：Vditor 会把源码展开并删字，直接吞掉这次退格 */
    if (e.key === "Backspace" && !e.ctrlKey && !e.metaKey && !e.altKey && r.collapsed) {
      const st = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
      const top = st ? vdTopBlockOf(el, st) : null;
      const prev = top ? top.previousElementSibling : null;
      if (top && prev && prev.matches && prev.matches(VD_HTML_BLOCK_SEL) && vdCaretAtTopBlockStart(el, top, r)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    }
    if (info && VD_HTML_BLOCK_GUARD_KEYS[e.key]) e.stopPropagation();
  }
  function vdGuardHtmlBlockKeyup(e) {
    if (!VD_HTML_BLOCK_GUARD_KEYS[e.key]) return;
    const el = contentEl();
    if (!el || !e.target || (e.target !== el && !el.contains(e.target))) return;
    if (readOnly) return;
    vdLockHtmlBlocks(el);
    const info = vdHtmlBlockSelection(el);
    if (!info) return;
    /* 方向键把光标带进预览 / 粘贴后选区停在块边界：先移出块，再挡住 Vditor 的 keyup 展开源码 */
    if (info.collapsed) vdHtmlBlockCaretOutside(el, info.block, vdHtmlBlockKeyDir(e.key));
    e.stopPropagation();
  }
  root.addEventListener("mousedown", function(e) {
    if (e.button !== 0) return;
    vdHtmlBlockPointerGuard(e, true);
  }, true);
  root.addEventListener("click", function(e) {
    vdHtmlBlockPointerGuard(e, false);
  }, true);
  root.addEventListener("keydown", vdGuardHtmlBlockKeydown, true);
  root.addEventListener("keyup", vdGuardHtmlBlockKeyup, true);
  /* 代码块标题栏：折叠 + 语言下拉 + 复制 + 更多（语雀口径） */
  codeLang = vdBindCodeBar(root, contentEl, function() { return !readOnly; }, function() {
    if (opts.onDirty) opts.onDirty();
  }, { docId: opts.docId });
  function vdUploadOne(file) {
    if (!opts.onUpload || !file) return Promise.resolve(null);
    return Promise.resolve(opts.onUpload(file)).then(function(img) {
      return img && img.url ? img : null;
    }).catch(function() { return null; });
  }
  /* 正文里的 blob: / data: 图片转成附件：上传成功换成附件地址，
     blob: 读不出文件（另一个应用给的临时地址）时直接删掉，别留死链 */
  async function vdResolveClipboardImages(md) {
    let text = String(md || "");
    const swap = async function(src, factory) {
      const file = await factory();
      const img = file ? await vdUploadOne(file) : null;
      if (!img) return false;
      text = text.split(src).join(img.url);
      return true;
    };
    const collect = function(re) {
      const out = [];
      let m;
      while ((m = re.exec(text))) if (m[2] && out.indexOf(m[2]) < 0) out.push(m[2]);
      return out;
    };
    const dataSources = collect(/!\[([^\]]*)\]\(\s*(data:image\/[^)\s]+)\s*\)/gi)
      .concat(collect(/(<img\b[^>]*?\bsrc\s*=\s*["'])(data:image\/[\s\S]*?)(["'])/gi));
    for (let i = 0; i < dataSources.length; i++) {
      const src = dataSources[i];
      const done = await swap(src, function() { return vdDataUrlFile(src); });
      if (!done) text = vdRemoveImageSrc(text, src);
    }
    const blobSources = collect(/!\[([^\]]*)\]\(\s*(blob:[^)\s]+)\s*\)/gi)
      .concat(collect(/(<img\b[^>]*?\bsrc\s*=\s*["'])(blob:[\s\S]*?)(["'])/gi));
    for (let i = 0; i < blobSources.length; i++) {
      const src = blobSources[i];
      const done = await swap(src, function() { return vdBlobFile(src); });
      if (!done) text = vdRemoveImageSrc(text, src);
    }
    const cidSources = collect(/!\[([^\]]*)\]\(\s*(cid:[^)\s]+)\s*\)/gi)
      .concat(collect(/(<img\b[^>]*?\bsrc\s*=\s*["'])(cid:[\s\S]*?)(["'])/gi));
    for (let i = 0; i < cidSources.length; i++) text = vdRemoveImageSrc(text, cidSources[i]);
    return text;
  }
  /* 剪贴板文件（截图 / 图片）在正文之后按顺序补进附件地址 */
  async function vdInsertPastedFiles(files) {
    if (!files || !files.length || !opts.onUpload) return;
    for (let i = 0; i < files.length; i++) {
      const img = await vdUploadOne(files[i]);
      if (!img) continue;
      const alt = String(img.name || "图片").replace(/[\[\]]/g, "");
      try { vd.insertValue("![" + alt + "](" + img.url + ")"); } catch (e) { /* 插入失败由用户重试 */ }
    }
  }
  /* 剪贴板里的文件是图片还是普通附件：类型缺失时按扩展名兜底 */
  function vdIsImageFile(file) {
    const type = String((file && file.type) || "").toLowerCase();
    if (type.indexOf("image/") === 0) return true;
    const ext = /\.([a-z0-9]+)$/i.exec(String((file && file.name) || ""));
    return !!ext && /^(jpe?g|png|gif|webp)$/i.test(ext[1]);
  }
  function vdRestorePasteRange(saved) {
    const body = contentEl();
    if (!saved || !body) return;
    try {
      const s = window.getSelection();
      s.removeAllRanges();
      s.addRange(saved);
      try { body.focus({ preventScroll: true }); } catch (err) { /* 焦点失败仍按当前选区插入 */ }
    } catch (err) { /* 选区丢了就按当前光标插入 */ }
  }

  /* 每次输入后把「显示层」补回去：
     - 样式芯片的显示 span（Vditor 每次 spin 都会把块里的 style 属性清掉）
     - 图片宽度 / 对齐 / 题注（spin 与序列化会丢 width 与自定义属性）
     - 带 width 的 <img> HTML 块换回普通图片段落
     补层会动 DOM，光标按文字偏移补回去 */
  function vdSyncLayers(collect, skipRestore) {
    const el = contentEl();
    if (!el) return;
    const htmlSel = vdHtmlBlockSelection(el);
    const htmlCaret = htmlSel && htmlSel.collapsed ? htmlSel.block : null;
    vdLockHtmlBlocks(el);
    const nodes = textNodes(el);
    const sel = window.getSelection();
    let keep = null;
    if (!skipRestore && !htmlCaret && sel && sel.rangeCount && el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      const r = sel.getRangeAt(0);
      const s = offsetAt(nodes, r.startContainer, r.startOffset);
      const e = offsetAt(nodes, r.endContainer, r.endOffset);
      if (s >= 0 && e >= 0) {
        keep = { start: s, end: e };
        /* 光标停在文本节点末尾时，回填必须留在该节点末尾：跨块或跨表格单元格时，
           落到下一文本节点开头会跳到别的单元格 / 下一段，接着输入就写错位置 */
        if (s === e && r.startContainer.nodeType === 3
          && r.startContainer.nodeValue.length > 0
          && r.startOffset === r.startContainer.nodeValue.length) {
          keep.preferPrevious = true;
        }
      }
    }
    vdRestoreHtmlInlineChips(el);
    vdNormalizeImageBlocks(el);
    if (collect) {
      vdReadImageMeta(el).forEach(function(m) {
        const patch = {};
        if (m.width) patch.width = m.width;
        if (m.align) patch.align = m.align;
        if (m.caption) patch.caption = m.caption;
        if (Object.keys(patch).length) vdImgMetaSet(imgMeta, m.key, patch);
      });
    }
    vdSyncStyleSpans(el);
    vdApplyImageMeta(el, imgMeta);
    if (tableTools) tableTools.sync();
    /* 粘贴 / 重建 DOM 后选区落在 html-block 内：移到块外，别停在那里等 Vditor 展开源码 */
    if (htmlCaret) {
      if (htmlCaret.isConnected) vdHtmlBlockCaretOutside(el, htmlCaret, "after");
      return;
    }
    if (!keep) return;
    const range = rangeAt(textNodes(el), keep.start, keep.end, keep.preferPrevious);
    if (!range) return;
    const s2 = window.getSelection();
    if (!s2) return;
    try { s2.removeAllRanges(); s2.addRange(range); } catch (e) { /* 光标补不回不影响内容 */ }
  }
  /* 原生粗体 / 列表等命令只认识芯片事实层。显示用 span 若留在选区里，
     Vditor spin 会把开标签芯片当成字面文本；命令前按文字偏移拆层并恢复选区。 */
  const VD_NATIVE_STYLE_COMMANDS = new Set([
    "bold", "italic", "strike", "list", "ordered-list", "check", "outdent", "indent",
    "quote", "inline-code", "link"
  ]);
  function vdPrepareStyleRangeForNative() {
    const el = contentEl();
    if (!el || !el.querySelector("span[data-hg-style]")) return false;
    const range = vdCurrentRange(el, vd);
    if (!range) return false;
    const nodes = textNodes(el);
    const offsets = vdOffsetsOf(el, nodes, range);
    if (!offsets) return false;
    vdUnwrapStyleSpans(el);
    const restored = rangeAt(textNodes(el), offsets.start, offsets.end);
    if (!restored) return false;
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(restored);
    }
    if (vd.vditor && vd.vditor.wysiwyg) vd.vditor.wysiwyg.range = restored;
    return true;
  }
  function prepareNativeStyleCommand(e) {
    if (readOnly || !e.target || !e.target.closest) return;
    const btn = e.target.closest(".vditor-toolbar button[data-type]");
    if (!btn || !root.contains(btn) || !VD_NATIVE_STYLE_COMMANDS.has(btn.getAttribute("data-type"))) return;
    if (!vdPrepareStyleRangeForNative()) return;
    setTimeout(function() { if (root.isConnected) vdSyncLayers(); }, 0);
  }
  root.addEventListener("mousedown", prepareNativeStyleCommand, true);
  /* 输入事件立即标脏：Vditor 的 options.input 受 undoDelay 延迟，
     离线点击保存 / 立即导出这类紧跟输入的操作用户已经看到正文变了 */
  root.addEventListener("input", function(e) {
    if (readOnly || !opts.onDirty) return;
    const el = contentEl();
    if (!el || !e.target || !el.contains(e.target)) return;
    opts.onDirty();
  }, true);
  /* 正文 @ 提及：候选浮层贴光标弹出，选中后把「@查询」替换成「@显示名 」。
     只支持 Markdown 正文（Vditor 可编辑区）；旧版富文本 / Univer 正文不支持 */
  if (opts.mention && typeof opts.mention.loadMembers === "function") {
    mentionApi = createVdBodyMention({
      root: root,
      getEl: contentEl,
      getVd: function() { return vd; },
      getMention: function() { return opts.mention || null; },
      canOpen: function() {
        if (readOnly) return false;
        if (typeof opts.mention.canOpen === "function" && !opts.mention.canOpen()) return false;
        return true;
      },
      afterInsert: function() {
        vdRecordUndo();
        if (opts.onDirty) opts.onDirty();
        setTimeout(function() { if (root.isConnected) vdSyncLayers(); }, 0);
      }
    });
  }
  /* 外部正文粘贴（企业微信 / 网页）：Vditor 会先剥掉所有内联 style，还会把带
     rowspan 的表格转成 kramdown IAL 字面量写进正文。带样式或合并表格的粘贴
     改走 htmlToMarkdownRich：颜色 / 底色保留成内联 HTML，合并表格原样保留。 */
  root.addEventListener("paste", function(e) {
    if (readOnly) return;
    const el = contentEl();
    const dt = e.clipboardData;
    if (!el || !dt || !el.contains(e.target)) return;
    vdDetachCaps(el);
    const files = dt.files ? Array.prototype.slice.call(dt.files) : [];
    const imageFiles = files.filter(vdIsImageFile);
    const attachFiles = files.filter(function(f) { return !vdIsImageFile(f); });
    const html = dt.getData("text/html");
    const plain = dt.getData("text/plain") || "";
    const copied = vdClipParseTable(html);
    const rich = vdNeedsRichPaste(html) || !!copied;
    const attach = attachFiles.length > 0 && typeof opts.onPasteAttachments === "function";
    /* 纯 Markdown 剪贴板里夹带的 HTML 行内格式（<u>/<mark>/<font>/<sub>/<sup>/<s>/<br>）：
       先归一成样式 span 再插入，否则 Vditor 原生粘贴会原样落库或只留芯片 */
    const plainInline = !rich && !attach && !html && /<\/?(?:u|mark|font|sub|sup|s|strike|del|br)\b[^>]*>/i.test(plain);
    /* 普通富文本与纯图片粘贴仍交给 Vditor 原生；
       带普通附件时接管：图片照旧内联上传，其余文件交给宿主按附件插入 */
    if (!rich && !attach && !plainInline) {
      setTimeout(function() { if (root.isConnected) vdSyncLayers(); }, 0);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (!rich && !attach) {
      let saved = null;
      const sel = window.getSelection();
      if (sel && sel.rangeCount && el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        try { saved = sel.getRangeAt(0).cloneRange(); } catch (err) { saved = null; }
      }
      vdRestorePasteRange(saved);
      try {
        vd.insertMD(vdNormalizeInlineFormatting(plain));
      } catch (err) {
        try { vd.insertMD(plain); } catch (err2) { /* 插入失败由用户重试 */ }
      }
      vdSettleHtmlBlocks(el);
      vdAdoptRawStyleSpans(el);
      vdSyncLayers(true);
      if (opts.onDirty) opts.onDirty();
      return;
    }
    if (!rich) {
      /* 纯文件粘贴：没有正文要转换，图片补图后直接把附件交给宿主 */
      Promise.resolve().then(function() {
        return vdInsertPastedFiles(imageFiles);
      }).then(function() {
        return attach ? opts.onPasteAttachments(attachFiles) : null;
      }).catch(function() { /* 单个文件失败由上传方提示 */ }).then(function() {
        if (!root.isConnected) return;
        vdSyncLayers(true);
        if (opts.onDirty) opts.onDirty();
      });
      return;
    }
    /* 等转换组件加载期间选区可能被挪动：先记下来，插入前恢复 */
    let saved = null;
    const sel = window.getSelection();
    if (sel && sel.rangeCount && el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      try { saved = sel.getRangeAt(0).cloneRange(); } catch (err) { saved = null; }
    }
    const convert = copied ? vdClipPayloadToMarkdown(copied) : htmlToMarkdownRich(html, { editableTables: true });
    convert.then(async function(md) {
      if (!root.isConnected) return;
      vdRestorePasteRange(saved);
      let text = String(md || "");
      /* 同时带了图片文件时，HTML 里的 blob: 就是这些文件的临时地址：
         先摘掉，正文写完后再把文件传上去按顺序补图 */
      if (imageFiles.length) text = vdStripBlobImages(text);
      text = await vdResolveClipboardImages(text);
      const pastedTables = copied ? null : vdTableStripMeta(text);
      if (pastedTables) text = pastedTables.markdown;
      if (String(text || "").trim()) {
        const beforeTables = (copied && (copied.rows > 1 || copied.cols > 1))
          || (pastedTables && pastedTables.metas.some(Boolean))
          ? new Set(Array.prototype.slice.call(el.querySelectorAll("table"))) : null;
        try {
          vd.insertMD(text);
        } catch (err) {
          try { vd.insertValue(text); } catch (err2) { /* 插入失败由用户重试 */ }
        }
        vdSettleHtmlBlocks(el);
        vdAdoptRawStyleSpans(el);
        if (beforeTables) {
          const added = Array.prototype.filter.call(el.querySelectorAll("table"), function(t) {
            return !beforeTables.has(t) && !t.closest(".vditor-wysiwyg__preview") && !t.closest('[data-type="html-block"]');
          });
          if (tableTools && typeof tableTools.adoptTable === "function") {
            if (copied && added.length) tableTools.adoptTable(added[added.length - 1], copied.meta);
            else if (pastedTables) added.forEach(function(table, i) {
              const meta = pastedTables.metas[i];
              if (meta) tableTools.adoptTable(table, meta);
            });
          }
        }
      }
      await vdInsertPastedFiles(imageFiles);
      if (attach) await opts.onPasteAttachments(attachFiles);
      /* collect：把粘贴进来的图片宽度记进内存表，保存时才会写回源码 */
      vdSyncLayers(true);
      if (opts.onDirty) opts.onDirty();
    }).catch(function() {
      if (!plain || !root.isConnected) return;
      const el = contentEl();
      try { vd.insertMD(plain); } catch (err) { /* 插入失败由用户重试 */ }
      if (el) vdSettleHtmlBlocks(el);
      vdInsertPastedFiles(imageFiles).then(function() {
        return attach ? opts.onPasteAttachments(attachFiles) : null;
      }).then(function() {
        vdSyncLayers(true);
        if (opts.onDirty) opts.onDirty();
      });
    });
  }, true);
  vdSyncLayers(true);
  /* Vditor 用 value 构造正文时不会把初始内容写进撤销栈：先打一个基线点，
     首次输入后栈里才有两条记录，Ctrl+Z 才能退回打开时的内容 */
  vdRecordUndo();

  /* 整篇替换（导入文件）：先把 hg-table 元数据摘出来，Vditor 只吃 pipe table，
     换完正文再按元数据把合并 / 列宽重放回去 */
  function applyMarkdown(md) {
    const stripped = vdTableStripMeta(vdNormalizeInlineFormatting(repairStrongEmMd(String(md == null ? "" : md))));
    try {
      vd.setValue(stripped.markdown);
    } catch (e) {
      return false;
    }
    if (tableTools) tableTools.seed(stripped.metas);
    vdSyncLayers(true);
    if (opts.onDirty) opts.onDirty();
    return true;
  }
  /* 单块导出成剪贴板内容：纯文本给 Markdown，富文本给 HTML；不改正文 */
  function blockClipboardPayload(block) {
    const lute = vd.vditor && vd.vditor.lute;
    if (!lute || typeof lute.VditorDOM2Md !== "function") return null;
    const clone = cleanClone(block);
    const holder = document.createElement("div");
    holder.appendChild(clone);
    let md = "";
    let html = "";
    try { md = lute.VditorDOM2Md(holder.innerHTML); } catch (e) { md = ""; }
    try {
      html = typeof lute.VditorDOM2HTML === "function" ? lute.VditorDOM2HTML(holder.innerHTML) : "";
    } catch (e) { html = ""; }
    md = String(md || "").replace(/\u00a0/g, " ").trim();
    html = String(html || "").replace(/\u00a0/g, " ").trim();
    if (block.tagName === "TABLE" && tableTools && typeof tableTools.getMetaList === "function") {
      const host = contentEl();
      const all = host ? Array.prototype.slice.call(host.querySelectorAll("table")).filter(function(t) {
        return !t.closest(".vditor-wysiwyg__preview") && !t.closest('[data-type="html-block"]');
      }) : [];
      const idx = all.indexOf(block);
      const metas = tableTools.getMetaList();
      if (idx >= 0 && metas[idx]) md = vdTableInjectMeta(md, [metas[idx]]);
    }
    if (!md && !html) return null;
    if (!html) html = clone.outerHTML;
    return { md: md, html: html };
  }
  const view = {
    kind: "vditor",
    el: root,
    vd: vd,
    getMarkdown: function() {
      const md = repairStrongEmMd(serialize(vd, "md"));
      return vdTableInjectMeta(md, tableTools ? tableTools.getMetaList() : []);
    },
    getHTML: function() { return serialize(vd, "html"); },
    setMarkdown: applyMarkdown,
    /* 导入正文：临时图片先转附件再整篇替换（导入的 HTML / Word 里常有 data: 图片） */
    importMarkdown: function(md) {
      return vdResolveClipboardImages(String(md == null ? "" : md)).then(function(clean) {
        return applyMarkdown(clean);
      });
    },
    openTableMenu: function() { return tableTools ? tableTools.openAtCaret() : false; },
    /* 顶层块信息：悬停手柄 / 段首 ⋮ 共用；表格、代码块、高亮块只给移动/复制/删除 */
    getBlockInfo: function(block) {
      if (readOnly) return null;
      const el = contentEl();
      if (!el) return null;
      const top = vdTopBlockOf(el, block);
      if (!top) return null;
      const blocks = vdTopBlocks(el);
      const idx = blocks.indexOf(top);
      if (idx < 0) return null;
      const kind = vdBlockKind(top);
      return {
        block: top,
        kind: kind,
        index: idx,
        count: blocks.length,
        canUp: idx > 0,
        canDown: idx < blocks.length - 1,
        converts: vdBlockConvertTargets(kind)
      };
    },
    /* 块操作：上移 / 下移 / 复制 / 删除 / 转为。改完同步显示层、记撤销栈并把光标落回去 */
    runBlockAction: function(block, action, value) {
      if (readOnly) return false;
      const el = contentEl();
      if (!el) return false;
      const top = vdTopBlockOf(el, block);
      if (!top) return false;
      const blocks = vdTopBlocks(el);
      const idx = blocks.indexOf(top);
      if (idx < 0) return false;
      const snap = vdSelSnapshot(el);
      const inside = function() {
        return !!(snap && snap.startBlock && (snap.startBlock === top || top.contains(snap.startBlock)));
      };
      if (action === "up" || action === "down") {
        const other = action === "up" ? blocks[idx - 1] : blocks[idx + 1];
        if (!other) return false;
        if (action === "up") top.parentNode.insertBefore(top, other);
        else top.parentNode.insertBefore(top, other.nextSibling);
        try { el.focus({ preventScroll: true }); } catch (e) { /* 焦点失败仍恢复选区 */ }
        if (!vdRestoreSel(el, snap, top)) vdFocusCaretIn(el, top, null, "start");
      } else if (action === "copy") {
        const payload = blockClipboardPayload(top);
        if (!payload) return false;
        vdClipCopyRich(payload.md, payload.html).then(function(ok) {
          if (ok) UI.toast("已复制本块", "fs");
          else UI.toast("复制失败，请检查剪贴板权限", "bad");
        });
        return true;
      } else if (action === "dup") {
        const copy = top.cloneNode(true);
        copy.removeAttribute("id");
        Array.prototype.slice.call(copy.querySelectorAll("[id]")).forEach(function(n) { n.removeAttribute("id"); });
        /* 待办勾选态是 DOM 属性，cloneNode 不一定带上，逐项按原勾选态写回 */
        const srcChecks = top.querySelectorAll('input[type="checkbox"]');
        const copyChecks = copy.querySelectorAll('input[type="checkbox"]');
        Array.prototype.slice.call(srcChecks).forEach(function(inp, i) {
          const ci = copyChecks[i];
          if (!ci) return;
          if (inp.checked) ci.setAttribute("checked", "");
          else ci.removeAttribute("checked");
        });
        top.parentNode.insertBefore(copy, top.nextSibling);
        try { el.focus({ preventScroll: true }); } catch (e) { /* 焦点失败仍恢复选区 */ }
        if (!vdRestoreSel(el, snap, top)) vdFocusCaretIn(el, top, null, "end");
      } else if (action === "del") {
        const next = blocks[idx + 1] || null;
        const prev = blocks[idx - 1] || null;
        const selInside = inside();
        top.parentNode.removeChild(top);
        let rest = vdTopBlocks(el);
        if (!rest.length) {
          const blank = vdMakeEmptyBlock("p");
          el.appendChild(blank);
          rest = [blank];
        }
        try { el.focus({ preventScroll: true }); } catch (e) { /* 焦点失败仍恢复选区 */ }
        if (!selInside && snap && vdRestoreSel(el, snap, null)) {
          /* 光标不在被删块里：留在原处 */
        } else {
          const hasNext = !!(next && next.isConnected);
          const target = hasNext ? next : (prev && prev.isConnected ? prev : rest[0]);
          vdFocusCaretIn(el, target, null, hasNext ? "start" : "end");
        }
      } else if (action === "convert") {
        const selInside = inside();
        const newBlock = vdConvertBlock(top, String(value || ""));
        if (!newBlock) return false;
        try { el.focus({ preventScroll: true }); } catch (e) { /* 焦点失败仍恢复选区 */ }
        if (selInside) vdFocusCaretIn(el, newBlock, snap ? snap.startRel : null, "end");
        else if (!vdRestoreSel(el, snap, newBlock)) vdFocusCaretIn(el, newBlock, null, "end");
      } else {
        return false;
      }
      try { vdSyncLayers(true); } catch (e) { /* 显示层同步失败不丢已完成的块操作 */ }
      try {
        if (vd.vditor && vd.vditor.undo && typeof vd.vditor.undo.addToUndoStack === "function") {
          vd.vditor.undo.addToUndoStack(vd.vditor);
        }
      } catch (e) { /* 旧版无撤销接口时仍保留块操作 */ }
      if (opts.onDirty) opts.onDirty();
      return true;
    },
    hideImageFrame: function() { if (imgResize && imgResize.hide) imgResize.hide(); },
    deleteImage: function(img) {
      return !!(imgResize && imgResize.deleteImage && imgResize.deleteImage(img));
    },
    setReadOnly: function(on) {
      readOnly = !!on;
      if (on && mentionApi) mentionApi.close();
      if (tableTools) tableTools.setEditable(!on);
      root.classList.toggle("is-readonly", !!on);
      root.classList.toggle("is-editing", !on);
      if (on) {
        vd.disabled();
        vdSetTaskInputsDisabled(root, true);
        /* 锁回只读（预热实例、退出编辑）要连把手一起收：否则阅读态鼠标划过图片
           还会冒出拖拽把手，拖了还会标脏 */
        if (imgResize) { imgResize.dispose(); imgResize = null; }
      } else {
        vd.enable();
        vdSetTaskInputsDisabled(root, false);
        /* 预热实例是只读建的，升为可写后才补上图片拖拽把手 */
        if (!imgResize) {
          imgResize = vdBindImageResize(root, contentEl, imgMeta, function() {
            if (opts.onDirty) opts.onDirty();
          });
        }
        vdSyncLayers();
      }
      /* 只读 / 可写切换后，标题栏上的语言下拉与「更多」也要跟着收放 */
      if (codeLang) codeLang.sync();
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
      /* block 随光标带出去：段尾偏移与下一段段首相同，只靠偏移插入会落错段 */
      return { start: Math.min(start, end), end: Math.max(start, end), collapsed: start === end, block: block };
    },
    /* 右击落点：浏览器不一定把光标挪到右键处，按鼠标位置反查正文偏移 */
    caretAtPoint: function(x, y) {
      const el = contentEl();
      if (!el) return null;
      let range = null;
      try {
        if (typeof document.caretRangeFromPoint === "function") {
          range = document.caretRangeFromPoint(x, y);
        } else if (typeof document.caretPositionFromPoint === "function") {
          const pos = document.caretPositionFromPoint(x, y);
          if (pos) { range = document.createRange(); range.setStart(pos.offsetNode, pos.offset); range.collapse(true); }
        }
      } catch (e) { range = null; }
      if (!range || !el.contains(range.startContainer)) return null;
      const nodes = textNodes(el);
      let start = offsetAt(nodes, range.startContainer, range.startOffset);
      if (start < 0) {
        /* 落在没有文字的块里：按这个块的位置算 */
        const block = vdBlockOf(range.startContainer, el);
        if (!block) return null;
        start = vdBlockOffset(block, nodes);
        if (start < 0) return null;
      }
      return { start: start, end: start, collapsed: true };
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
      if (VD_NATIVE_STYLE_COMMANDS.has(name)) vdPrepareStyleRangeForNative();
      try { btn.click(); } catch (e) { return false; }
      setTimeout(function() { if (root.isConnected) vdSyncLayers(); }, 0);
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
      const inlineCleared = this.applyInlineStyle("*", "", true);
      let nativeCleared = false;
      try { nativeCleared = document.execCommand("removeFormat"); } catch (e) { /* 内联样式仍已清除 */ }
      if (inlineCleared || nativeCleared) vdRecordUndo();
      return inlineCleared || nativeCleared;
    },
    /* 字号 / 颜色：Markdown 存成 <span style="…">，事实层是芯片对 */
    applyInlineStyle: function(prop, value, skipUndo) {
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
      if (!skipUndo) vdRecordUndo();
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
    /* 图片元数据（宽度 / 对齐 / 题注）：编辑期间记在内存表，保存时由上层写回 Markdown 源码 */
    getImageMeta: function() {
      const el = contentEl();
      const out = [];
      if (!el) return out;
      vdImageKeys(el).forEach(function(it) {
        const m = imgMeta.get(it.key);
        if (!m || !(m.width || m.align || m.caption)) return;
        out.push({
          key: it.key,
          width: m.width || null,
          align: m.align || "",
          caption: m.caption || ""
        });
      });
      return out;
    },
    getImageWidths: function() {
      return this.getImageMeta().filter(function(m) { return m.width > 0; })
        .map(function(m) { return { key: m.key, width: m.width }; });
    },
    setImageWidth: function(img, width) {
      const el = contentEl();
      if (!el || !img || !(width > 0)) return false;
      const key = vdImageKeyOf(el, img);
      if (!key) return false;
      const w = Math.round(width);
      vdImgMetaSet(imgMeta, key, { width: w });
      img.setAttribute("width", String(w));
      img.style.width = w + "px";
      img.style.maxWidth = "100%";
      if (opts.onDirty) opts.onDirty();
      return true;
    },
    setImageAlign: function(img, align) {
      const el = contentEl();
      if (!el || !img) return false;
      const key = vdImageKeyOf(el, img);
      if (!key) return false;
      vdImgMetaSet(imgMeta, key, { align: align });
      vdApplyImageMeta(el, imgMeta);
      if (opts.onDirty) opts.onDirty();
      return true;
    },
    setImageCaption: function(img, caption) {
      const el = contentEl();
      if (!el || !img) return false;
      const key = vdImageKeyOf(el, img);
      if (!key) return false;
      vdImgMetaSet(imgMeta, key, { caption: caption });
      vdApplyImageMeta(el, imgMeta);
      if (opts.onDirty) opts.onDirty();
      return true;
    },
    /* 往 Vditor 工具条里补自定义按钮（字号 / 颜色）：工具条会被重建，按钮要能补回来 */
    addToolbarItems: function(items) {
      toolbarItems = toolbarItems.concat(items || []);
      vdEnsureToolbarItems(root, toolbarItems);
      vdWireToolbarTips(root);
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
    /* 在光标所在段落之后新起一段再插入：附件链接是行内语法，
       直接 insertMD 会和后一段文字粘在同一段里。
       afterBlock：调用方在打开文件选择框前记下的段落（段尾偏移和下一段段首相同，
       只靠纯文本偏移会落到下一段开头） */
    insertBlockMarkdown: function(md, at, afterBlock) {
      const text = String(md == null ? "" : md);
      if (!text) return false;
      const el = contentEl();
      if (!el) return false;
      let block = afterBlock && afterBlock.isConnected && el.contains(afterBlock) ? afterBlock : null;
      if (!block) {
        if (typeof at === "number" && !this.setCaretAt(at)) return false;
        const sel = window.getSelection();
        const range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
        block = range ? vdBlockOf(range.startContainer, el) : null;
      }
      if (!block) {
        const lastTop = vdTopBlocks(el).pop() || null;
        if (!lastTop) {
          try {
            try { el.focus({ preventScroll: true }); } catch (e0) { /* 焦点失败仍尝试插入 */ }
            vd.insertMD(text);
          } catch (e) { return false; }
          if (opts.onDirty) opts.onDirty();
          return true;
        }
        /* 粘贴 / 异步上传后新旧 DOM 交替，window 选区可能落在已脱离正文的节点：
           没有有效块时按文末最后一块定位，避免插入时 Vditor 取不到选区而抛错 */
        block = lastTop;
      }
      /* 新段落要挂在正文容器下：光标在列表里时上浮到最外层块 */
      while (block.parentNode && block.parentNode !== el) block = block.parentNode;
      const p = document.createElement("p");
      p.setAttribute("data-block", "0");
      block.parentNode.insertBefore(p, block.nextSibling);
      try { el.focus({ preventScroll: true }); } catch (e) { /* 焦点失败仍按新段落插入 */ }
      const r = document.createRange();
      r.selectNodeContents(p);
      r.collapse(true);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      try { vd.insertMD(text); } catch (e) {
        if (p.parentNode) p.parentNode.removeChild(p);
        return false;
      }
      /* 多段插入时 Vditor 会重建块节点：p 断开属正常，内容已经进正文；
         只有“新段落还在、却被插成空段”才需要清掉占位，不能重插一次，
         否则正文会出现两份附件链接 */
      if (p.isConnected && !joinedText(textNodes(p)).trim() && !p.querySelector("img,input")) {
        if (p.parentNode) p.parentNode.removeChild(p);
      }
      if (opts.onDirty) opts.onDirty();
      return true;
    },
    /* AI 总结写入正文：不依赖当前光标，接在最后一个顶层块之后 */
    appendMarkdown: function(md) {
      if (readOnly) return false;
      const el = contentEl();
      if (!el) return false;
      const last = el.lastElementChild;
      if (!last) return this.insertMarkdown(md);
      return this.insertBlockMarkdown(md, null, last);
    },
    /* 插入代码块：落纯文本空块并把光标放进代码里，省掉「先选语言 / 再点进块」两步 */
    insertCodeBlock: function(at) {
      const el = contentEl();
      if (!el) return false;
      if (typeof at === "number" && !this.setCaretAt(at)) return false;
      const before = codeBlockSet(el);
      try { vd.insertMD("```\n\n```"); } catch (e) { return false; }
      enterFreshCodeBlock(el, before, vd);
      if (codeLang) codeLang.sync();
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
      const hit = this.locateStart(text, approxStart);
      if (!hit) return false;
      const el = contentEl();
      const nodes = textNodes(el);
      const range = rangeAt(nodes, hit.start, hit.end);
      if (!range) return false;
      const sel = window.getSelection();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(range);
      }
      return { start: hit.start, end: hit.end };
    },
    /* 只查位置、不落选区：设置选区会让可编辑区接管焦点（移动端弹键盘），
       大纲跳转只用它滚动 */
    locateStart: function(text, approxStart) {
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
    replaceRange: function(start, end, expected, text, plain) {
      const el = contentEl();
      if (!el) return false;
      const nodes = textNodes(el);
      const full = joinedText(nodes);
      const from = Math.max(0, Math.min(full.length, start));
      const to = Math.max(from, Math.min(full.length, end));
      if (expected && full.slice(from, to) !== expected) return false;
      const range = rangeAt(nodes, from, to);
      if (!range) return false;
      const raw = String(text == null ? "" : text);
      let frag;
      if (plain) {
        frag = document.createDocumentFragment();
        if (raw) frag.appendChild(document.createTextNode(raw));
      } else {
        let html = "";
        try { html = vd.vditor.lute.Md2HTML(raw); } catch (e) { html = ""; }
        const tpl = document.createElement("template");
        tpl.innerHTML = html || raw;
        frag = tpl.content;
        /* Md2HTML 把行内文本包成单个 <p>，直接塞进段落里会破坏嵌套并让 Markdown 多出换行 */
        const kids = Array.from(frag.childNodes);
        const elems = kids.filter(n => n.nodeType === 1);
        const strayText = kids.some(n => n.nodeType === 3 && n.textContent.trim());
        if (elems.length === 1 && elems[0].tagName === "P" && !strayText) {
          const inline = document.createDocumentFragment();
          while (elems[0].firstChild) inline.appendChild(elems[0].firstChild);
          frag = inline;
        }
      }
      const last = frag.lastChild;
      range.deleteContents();
      if (frag.childNodes.length) range.insertNode(frag);
      const sel = window.getSelection();
      if (sel && last && last.parentNode) {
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
      if (mentionApi) { mentionApi.dispose(); mentionApi = null; }
      if (toolbarObserver) { toolbarObserver.disconnect(); toolbarObserver = null; }
      if (imgResize) { imgResize.dispose(); imgResize = null; }
      if (tableTools) { tableTools.dispose(); tableTools = null; }
      if (codeLang) { codeLang.dispose(); codeLang = null; }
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
      /* 工具条重建时 Vditor 会把图标换回自带的 ant 图标，这里再刷一遍 */
      vdApplyToolbarIcons(root);
      if (toolbarItems.length) {
        vdEnsureToolbarItems(root, toolbarItems);
        if (toolbarListener) { try { toolbarListener(); } catch (e) { /* 同步失败不影响工具条 */ } }
      }
      vdWireToolbarTips(root);
    });
    const tb = root.querySelector(".vditor-toolbar");
    if (tb) toolbarObserver.observe(tb, { childList: true });
  }
  /* 图片拖拽改大小：编辑态才有把手（创建时已绑过的不再重复绑） */
  if (!readOnly && !imgResize) {
    imgResize = vdBindImageResize(root, contentEl, imgMeta, function() {
      if (opts.onDirty) opts.onDirty();
    });
  }
  /* 正文图片双击：在正文列内弹框看大图，不整屏铺满。
     捕获阶段拦下事件，避免 Vditor 自己的整屏预览抢在前面 */
  root.addEventListener("dblclick", function(ev) {
    const img = ev.target && ev.target.closest ? ev.target.closest("img") : null;
    const el = contentEl();
    if (!img || !el || !el.contains(img) || img.closest("a")) return;
    ev.preventDefault();
    ev.stopPropagation();
    openImageElementPreview(img, opts.container);
  }, true);
  /* 正文拖入文件：图片仍走内联上传；非图片附件交给宿主上传并插入下载链接。
     捕获阶段拦下来，避免 Vditor 原生 drop 把 zip / pdf 也当成图片上传 */
  function vdDropHasFiles(dt) {
    if (!dt) return false;
    if (dt.files && dt.files.length) return true;
    const types = dt.types ? Array.prototype.slice.call(dt.types) : [];
    if (types.indexOf("Files") >= 0) return true;
    const items = dt.items ? Array.prototype.slice.call(dt.items) : [];
    return items.some(function(it) { return it.kind === "file"; });
  }
  function vdDropPoint(el, x, y) {
    let range = null;
    try {
      if (typeof document.caretRangeFromPoint === "function") {
        range = document.caretRangeFromPoint(x, y);
      } else if (typeof document.caretPositionFromPoint === "function") {
        const pos = document.caretPositionFromPoint(x, y);
        if (pos) {
          range = document.createRange();
          range.setStart(pos.offsetNode, pos.offset);
          range.collapse(true);
        }
      }
    } catch (err) { range = null; }
    if (!range || !el.contains(range.startContainer)) return null;
    const nodes = textNodes(el);
    let at = offsetAt(nodes, range.startContainer, range.startOffset);
    const block = vdBlockOf(range.startContainer, el);
    if (at < 0 && block) at = vdBlockOffset(block, nodes);
    return { at: at < 0 ? null : at, block: block && el.contains(block) ? block : null };
  }
  root.addEventListener("dragover", function(e) {
    if (readOnly) return;
    const el = contentEl();
    const dt = e.dataTransfer;
    if (!el || !dt || !el.contains(e.target)) return;
    if (!vdDropHasFiles(dt)) return;
    if (typeof opts.onUpload !== "function"
      && typeof opts.onPasteAttachments !== "function"
      && typeof opts.onDropAttachments !== "function") return;
    e.preventDefault();
    e.stopPropagation();
    try { dt.dropEffect = "copy"; } catch (err) { /* 忽略 */ }
  }, true);
  root.addEventListener("drop", function(e) {
    if (readOnly) return;
    const el = contentEl();
    const dt = e.dataTransfer;
    if (!el || !dt || !el.contains(e.target)) return;
    const files = dt.files ? Array.prototype.slice.call(dt.files) : [];
    if (!files.length) return;
    const imageFiles = files.filter(vdIsImageFile);
    const attachFiles = files.filter(function(f) { return !vdIsImageFile(f); });
    if (imageFiles.length && typeof opts.onUpload !== "function") return;
    if (attachFiles.length
      && typeof opts.onDropAttachments !== "function"
      && typeof opts.onPasteAttachments !== "function") return;
    e.preventDefault();
    e.stopPropagation();
    const pt = vdDropPoint(el, e.clientX, e.clientY);
    if (pt && pt.at != null && typeof view.setCaretAt === "function") view.setCaretAt(pt.at);
    Promise.resolve().then(function() {
      return imageFiles.length ? vdInsertPastedFiles(imageFiles) : null;
    }).then(function() {
      if (!attachFiles.length) return null;
      return typeof opts.onDropAttachments === "function"
        ? opts.onDropAttachments(attachFiles, pt ? pt.at : null, pt ? pt.block : null)
        : opts.onPasteAttachments(attachFiles);
    }).catch(function() { /* 单个文件失败由上传方提示 */ }).then(function() {
      if (!root.isConnected) return;
      vdSyncLayers(true);
      if (opts.onDirty) opts.onDirty();
    });
  }, true);
  return view;
}
