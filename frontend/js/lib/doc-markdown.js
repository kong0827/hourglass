/* lib/doc-markdown · 文档 HTML → Markdown（阅读页与编辑页导出共用） */

import { API } from "../core/api.js";

var turndownPromise = null;

function loadTurndown(){
  if(window.TurndownService && window.turndownPluginGfm) return Promise.resolve();
  if(turndownPromise) return turndownPromise;
  var loadScript = function(src){
    return new Promise(function(resolve, reject){
      var s = document.createElement("script");
      s.src = src;
      s.onload = function(){ resolve(); };
      s.onerror = function(){ reject(new Error("Markdown 导出组件加载失败")); };
      document.head.appendChild(s);
    });
  };
  turndownPromise = loadScript("vendor/markdown/turndown.js")
    .then(function(){ return loadScript("vendor/markdown/turndown-plugin-gfm.js"); })
    .catch(function(ex){ turndownPromise = null; throw ex; });
  return turndownPromise;
}

/* 站内相对地址补成绝对地址：正文里的图片 / 附件存的是 /api/attachments/...，
   部署前缀（/hourglass）不进数据，只补 origin 会让导出的文件离开系统后 404。 */
function absolutizeUrls(box){
  var origin = location.origin || "";
  var base = (API && API.base) || "";
  var absolutize = function(el, attr){
    var v = el.getAttribute(attr) || "";
    if(!/^\/(?!\/)/.test(v)) return;
    /* 已经带上下文前缀的只补 origin，避免重复拼 */
    el.setAttribute(attr, origin + (base && v.indexOf(base + "/") === 0 ? v : base + v));
  };
  box.querySelectorAll("img[src]").forEach(function(el){ absolutize(el, "src"); });
  box.querySelectorAll("a[href]").forEach(function(el){ absolutize(el, "href"); });
}

/** Univer 导出的标题是 p[role=heading]（不是 h1-h6），按 aria-level 还原成语义标题。
    单元格 / 列表项里的标题不能变 hN（Markdown 表格单元格放不下标题），交给调用方拍平。 */
function restoreHeadings(box){
  box.querySelectorAll('p[role="heading"]').forEach(function(p){
    if(p.closest("td, th, li")) return;
    var level = parseInt(p.getAttribute("aria-level") || p.getAttribute("data-heading-level") || "", 10);
    if(!(level >= 1 && level <= 6)) return;
    var h = document.createElement("h" + level);
    if(p.getAttribute("style")) h.setAttribute("style", p.getAttribute("style"));
    while(p.firstChild) h.appendChild(p.firstChild);
    p.parentNode.replaceChild(h, p);
  });
}

function escHtmlText(s){
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* 独立 HTML 文件的最小样式：vendor 产出的 class（UniverHeading / UniverTable 等）不带任何样式，
   不给样式的话脱离系统打开就是一堆无边框表格与同号文字。 */
var STANDALONE_CSS = [
  "body{margin:0;padding:32px 24px;max-width:860px;margin-inline:auto;",
  "font:15px/1.75 -apple-system,BlinkMacSystemFont,\"Segoe UI\",\"Microsoft YaHei\",sans-serif;",
  "color:#1f2329;background:#fff;word-break:break-word;}",
  "h1,h2,h3,h4,h5,h6{margin:22px 0 10px;line-height:1.4;}",
  "h1{font-size:26px;}h2{font-size:22px;}h3{font-size:18px;}h4,h5,h6{font-size:16px;}",
  "p{margin:10px 0;}",
  "a{color:#2563EB;}",
  "img{max-width:100%;height:auto;}",
  "table{border-collapse:collapse;width:100%;margin:12px 0;}",
  "td,th{border:1px solid #dcdfe6;padding:6px 10px;font-size:14px;vertical-align:top;}",
  "th{background:#f5f7fa;text-align:left;}",
  "pre{background:#f6f8fa;padding:12px 14px;border-radius:6px;overflow:auto;white-space:pre-wrap;}",
  "code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;}",
  "blockquote{margin:10px 0;padding:2px 0 2px 12px;border-left:4px solid #d0d7de;color:#57606a;}",
  "hr{border:0;border-top:1px solid #dcdfe6;margin:16px 0;}",
  "ul,ol{margin:10px 0;padding-left:24px;}"
].join("");

/** 导出成能独立打开的 .html：地址补全 + 标题还原成 h1-h6 + 补完整文档骨架与最小样式。
    只用于「导出 HTML」下载件；Word / PDF 走各自链路，不经过这里。 */
export function toStandaloneHtml(html, title){
  var box = document.createElement("div");
  box.innerHTML = String(html || "");
  restoreHeadings(box);
  absolutizeUrls(box);
  return '<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
    + '<title>' + escHtmlText(title || "文档") + '</title>\n'
    + '<style>' + STANDALONE_CSS + '</style>\n</head>\n<body>\n'
    + box.innerHTML + '\n</body>\n</html>\n';
}

/* 转换前的 DOM 归一化：
   1) 站内相对地址补成绝对地址（含应用上下文前缀），导出的 .md 离开系统后图片 / 附件链接仍可定位（需登录）；
   2) Univer 导出的标题是 p[role=heading]，Turndown 只认 h1-h6，按 aria-level 还原成 hN；
   3) 单元格 / 列表项里的 <p> 会被 Turndown 当成独立段落，表格结构崩坏、列表多出空行，拍平成行内内容；
   4) GFM 表格规则只认 THEAD / TH 或首行全为 TH 的表头，Univer 与 Word 的表格通常没有，
      把首行单元格复制成 TH 并包进 THEAD，否则整张表会原样留下 HTML；
   5) 代码语言挂在 <pre> 上，Turndown 读的是 <code>，把 class 补到 <code> 才能输出 ```js。 */
export function normalizeExportHtml(html){
  var box = document.createElement("div");
  box.innerHTML = String(html || "");
  restoreHeadings(box);
  box.querySelectorAll("td, th, li").forEach(function(host){
    var ps = Array.prototype.filter.call(host.children, function(c){ return c.tagName === "P"; });
    if(!ps.length) return;
    /* 多个段落之间用 <br> 连接，保持单元格 / 列表项是单行内容 */
    ps.forEach(function(p, idx){
      var frag = document.createDocumentFragment();
      if(idx > 0) frag.appendChild(document.createElement("br"));
      while(p.firstChild) frag.appendChild(p.firstChild);
      host.replaceChild(frag, p);
    });
  });
  absolutizeUrls(box);
  box.querySelectorAll("table").forEach(function(table){
    var first = table.querySelector("tr");
    if(!first || first.querySelector("th")) return;
    var tr = document.createElement("tr");
    Array.prototype.forEach.call(first.children, function(cell){
      var th = document.createElement("th");
      th.innerHTML = cell.innerHTML;
      var align = cell.getAttribute("align");
      if(align) th.setAttribute("align", align);
      tr.appendChild(th);
    });
    var thead = document.createElement("thead");
    thead.appendChild(tr);
    if(first.parentNode) first.parentNode.removeChild(first);
    table.insertBefore(thead, table.firstChild);
  });
  box.querySelectorAll("pre > code").forEach(function(code){
    var pre = code.parentNode;
    if(!/\blanguage-/.test(code.className) && /\blanguage-/.test(pre.className)){
      code.className = pre.className;
    }
  });
  return box.innerHTML;
}

/* 富文本样式（颜色、字号、高亮、合并单元格）无法用 Markdown 表达，按内容降级 */
export function htmlToMarkdown(html){
  return loadTurndown().then(function(){
    var td = new window.TurndownService({
      headingStyle: "atx",
      hr: "---",
      bulletListMarker: "-",
      codeBlockStyle: "fenced",
      fence: "```",
      emDelimiter: "*",
      strongDelimiter: "**",
      linkStyle: "inlined"
    });
    window.turndownPluginGfm.gfm(td);
    /* gfm 插件自带单波浪线删除线，多数渲染器按 GFM 规范需要 ~~ */
    td.addRule("strikethrough", {
      filter: ["del", "s", "strike"],
      replacement: function(content){ return "~~" + content + "~~"; }
    });
    td.addRule("underline", {
      filter: "u",
      replacement: function(content){ return "<u>" + content + "</u>"; }
    });
    var md = td.turndown(normalizeExportHtml(html));
    return md.replace(/\n{3,}/g, "\n\n").trim() + "\n";
  });
}

/* ---------- 富样式转换：粘贴 / 导入外部正文（企业微信、网页）用 ----------
   Vditor 自带的粘贴转换会先剥掉所有内联 style，再把带 rowspan 的表格转成
   kramdown IAL 字面量（正文里留下 not found render function 字样）。
   这里不追求「纯 Markdown」：颜色 / 字号 / 底色保留成 <span style>，合并单元格的
   表格整块保留为 HTML 表格；其余照常转成标准 Markdown。 */
var RICH_INLINE_PROPS = ["color", "background-color", "font-size", "font-family", "font-weight",
  "font-style", "line-height", "letter-spacing", "text-decoration", "text-decoration-line",
  "text-transform", "vertical-align", "white-space"];
function isNeutralBackground(value){
  var v = String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
  if(!v) return true;
  if(/^(?:transparent|none|inherit|initial|unset|white)$/.test(v)) return true;
  var hex = /^#([0-9a-f]+)$/.exec(v);
  if(hex){
    var h = hex[1];
    if(h === 'fff' || h === 'ffff') return true;
    if(h.length === 4 && h.charAt(3) === '0') return true;
    if(h === 'ffffff' || h === 'ffffffff') return true;
    if(h.length === 8 && h.slice(6) === '00') return true;
  }
  var m = /^(?:rgba?|hsla?)\(([^()]*)\)$/.exec(v);
  if(m){
    var parts = m[1].split(/\s*[,/]\s*|\s+/).filter(function(part){ return part !== ""; });
    if(parts.length >= 4){
      var alpha = parts[3];
      var n = parseFloat(alpha);
      if(alpha === "0" || alpha === "0%" || n === 0) return true;
    }
    if(parts.length >= 3 && parts[0] === "255" && parts[1] === "255" && parts[2] === "255"){
      var a4 = parts[3];
      if(a4 === undefined) return true;
      var an = parseFloat(a4);
      if(a4 === "1" || a4 === "100%" || an === 1) return true;
    }
  }
  return false;
}
function pickRichStyle(el, skipNeutralBg){
  var out = [];
  parseTableStyleDecls(el.getAttribute("style") || "").forEach(function(d){
    if(RICH_INLINE_PROPS.indexOf(d[0]) < 0) return;
    if(skipNeutralBg && d[0] === "background-color" && isNeutralBackground(d[1])) return;
    var pair = d[0] + ":" + d[1];
    if(out.indexOf(pair) < 0) out.push(pair);
  });
  if(!out.length && el.nodeName === "FONT" && el.getAttribute("color")){
    var color = String(el.getAttribute("color") || "").trim();
    if(color && tableStyleSafe(color)) out.push("color:" + color);
  }
  return out.join(";");
}
function tableHasMergedCells(table){
  var cells = table.querySelectorAll("td,th");
  for(var i = 0; i < cells.length; i += 1){
    var rs = cells[i].rowSpan, cs = cells[i].colSpan;
    if((rs && rs !== 1) || (cs && cs !== 1)) return true;
  }
  return false;
}
function richAttr(value){
  return String(value == null ? "" : value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
/* 企微正文常把颜色 / 字号写在 <p style>、<li style> 上，Turndown 只保留行内标签的样式：
   先把叶子块的子节点包进带样式的 <span>，块级样式才不会随块标签一起丢掉。
   含块级后代的容器不包，避免嵌套列表 / 表格被整段拉成一行。
   表格内不包：带样式 / 布局信息的表格会整表保留 HTML，单元格里的标签样式原样带过去；
   纯内容管道表格本来就承载不了行内样式。 */
var RICH_BLOCK_TAGS = "p,div,li,h1,h2,h3,h4,h5,h6,dt,dd,figcaption,blockquote";
var RICH_BLOCK_DESCENDANTS = "p,div,li,h1,h2,h3,h4,h5,h6,td,th,table,ul,ol,blockquote,pre,figure,section,article";
/* 背景色 / flex·grid 布局是块级盒样式，行内 span 承载不了：整块保留 HTML 才不丢 */
function blockNeedsBox(el){
  var decls = parseTableStyleDecls(el.getAttribute("style") || "");
  for(var i = 0; i < decls.length; i += 1){
    var prop = decls[i][0];
    var value = String(decls[i][1]).trim().toLowerCase();
    if(prop === "background-color" && !isNeutralBackground(value)) return true;
    /* 默认保真模式（非可编辑表格）下，表格外层的中性底色容器仍按布局盒保留，
       避免表格定位 / 留白在导入时被拆散；可编辑模式会先清掉这层中性包装 */
    if(prop === "background-color" && el.querySelector && el.querySelector("table")) return true;
    if(prop === "display" && /^(?:inline-)?(?:flex|grid)$/.test(value)) return true;
  }
  return false;
}
/* 对齐 / 首行缩进无法靠行内 <span> 表达（span 上的 text-align 不生效），
   这类块要整块保留 HTML；纯行内样式（颜色、字号、行高）仍走 span 包裹保持 Markdown 语义。
   两端对齐（justify）是企微 / 公众号正文的默认排版噪声，不承载视觉差异，不拦可编辑转换；
   首行缩进同理（编辑器无法表达缩进，丢掉缩进换可编辑比锁成只读 HTML 更有用） */
function blockNeedsHtml(el){
  if(blockNeedsBox(el)) return true;
  var decls = parseTableStyleDecls(el.getAttribute("style") || "");
  for(var i = 0; i < decls.length; i += 1){
    var prop = decls[i][0];
    var value = String(decls[i][1]).trim().toLowerCase();
    if(prop === "text-align" && /^(center|right|end)$/.test(value)) return true;
  }
  var align = String(el.getAttribute("align") || "").trim().toLowerCase();
  return /^(center|right)$/.test(align);
}
/* 整块只有非中性底色的段落 / 标题（如整段黄色高亮）：底色能落到行内 span，
   按可编辑文本转换，不锁成只读 HTML 块；带 padding / border / 对齐等盒样式仍保留 HTML */
function blockHighlightOnly(el){
  if(!el || !/^(P|DIV|H[1-6]|BLOCKQUOTE)$/.test(el.nodeName)) return false;
  if(el.querySelector && el.querySelector(RICH_BLOCK_DESCENDANTS)) return false;
  var decls = parseTableStyleDecls(el.getAttribute("style") || "");
  var hadBg = false;
  for(var i = 0; i < decls.length; i += 1){
    var prop = decls[i][0];
    var value = String(decls[i][1]).trim().toLowerCase();
    if(prop === "background-color"){
      if(!isNeutralBackground(value)) hadBg = true;
      continue;
    }
    if(/^(?:padding|border|margin|width|height|min-width|max-width|min-height|max-height|display|float|position|text-align|text-indent)(?:-.+)?$/.test(prop)) return false;
  }
  if(!hadBg) return false;
  if(el.hasAttribute("align") && /^(center|right)$/i.test(String(el.getAttribute("align") || "").trim())) return false;
  return true;
}
/* 只含一张图的块：对齐（左/中/右）转成图片自身的 align 属性，图片仍是可编辑、可拖拽、
   可改对齐的图片块，不再因为 <p style="text-align:center"> 锁成只读 HTML */
function imageOnlyBlockImage(el){
  if(!el || !/^(P|DIV|SECTION|ARTICLE|H[1-6]|BLOCKQUOTE)$/.test(el.nodeName)) return null;
  var img = null;
  for(var n = el.firstChild; n; n = n.nextSibling){
    if(n.nodeType === 3){
      if(String(n.nodeValue || "").replace(/[\s\u00a0\u200b]+/g, "")) return null;
      continue;
    }
    if(n.nodeType === 1){
      if(n.nodeName === "IMG" && !img) img = n;
      else if(n.nodeName === "BR") continue;
      else return null;
    }
  }
  return img;
}
function imageBlockAlign(el, img){
  if(!el || !img) return null;
  if(imageOnlyBlockImage(el) !== img) return null;
  var decls = parseTableStyleDecls(el.getAttribute("style") || "");
  var styleAlign = "";
  for(var i = 0; i < decls.length; i += 1){
    var prop = decls[i][0];
    var value = String(decls[i][1]).trim().toLowerCase();
    if(prop === "text-align"){
      if(/^(center|right|end)$/.test(value)){
        styleAlign = value === "end" ? "right" : value;
        continue;
      }
      if(/^(left|start|justify)$/.test(value)) continue;
      return null;
    }
    if(prop === "background-color"){
      if(isNeutralBackground(value)) continue;
      return null;
    }
    if(prop === "display" && /^(?:inline-)?(?:flex|grid)$/.test(value)) return null;
  }
  var alignAttr = String(el.getAttribute("align") || "").trim().toLowerCase();
  if(alignAttr && !/^(left|center|right|justify)$/.test(alignAttr)) return null;
  var align = styleAlign || (alignAttr === "center" || alignAttr === "right" ? alignAttr : "");
  return { img: img, align: align };
}
function listNeedsHtml(list){
  if(blockNeedsHtml(list) && !blockHighlightOnly(list)) return true;
  var items = list.querySelectorAll("li, p, div, h1, h2, h3, h4, h5, h6");
  for(var i = 0; i < items.length; i += 1){
    var el = items[i];
    if(el.closest && el.closest("table")) continue;
    if(blockNeedsHtml(el) && !blockHighlightOnly(el)) return true;
  }
  return false;
}
var RICH_INLINE_BLOCK_TAGS = {
  "p": 1, "div": 1, "ul": 1, "ol": 1, "li": 1, "h1": 1, "h2": 1, "h3": 1, "h4": 1, "h5": 1, "h6": 1,
  "table": 1, "blockquote": 1, "pre": 1, "figure": 1, "section": 1, "article": 1, "dl": 1,
  "dt": 1, "dd": 1, "header": 1, "footer": 1, "main": 1, "aside": 1, "nav": 1, "address": 1, "hr": 1
};
function isRichBlockChild(node){
  return node.nodeType === 1 && !!RICH_INLINE_BLOCK_TAGS[node.nodeName.toLowerCase()];
}
/* 待办清单的勾选框必须是 li 的首个元素（GFM 任务清单据此识别），不能被包进样式 span */
function taskBoxOf(el){
  if(el.nodeName !== "LI") return null;
  var cur = el.firstChild;
  while(cur && cur.nodeType === 3 && !cur.nodeValue.trim()) cur = cur.nextSibling;
  if(cur && cur.nodeType === 1 && cur.nodeName === "INPUT" &&
     String(cur.getAttribute("type") || "").toLowerCase() === "checkbox") return cur;
  return null;
}
/* 含块级后代（如带嵌套列表的 li）不能整段包 span，但直属的行内片段仍要保留块上的样式 */
function wrapInlineRuns(el, st, skipNode){
  var child = el.firstChild;
  while(child){
    if(child === skipNode || isRichBlockChild(child)){
      child = child.nextSibling;
      continue;
    }
    var run = [], hasContent = false, cur = child;
    while(cur && cur !== skipNode && !isRichBlockChild(cur)){
      if(cur.nodeType === 1) hasContent = true;
      else if(cur.nodeType === 3 && cur.nodeValue && cur.nodeValue.trim()) hasContent = true;
      run.push(cur);
      cur = cur.nextSibling;
    }
    if(hasContent){
      var span = document.createElement("span");
      span.setAttribute("style", st);
      el.insertBefore(span, run[0]);
      for(var j = 0; j < run.length; j += 1) span.appendChild(run[j]);
    }
    child = cur;
  }
}
function wrapBlockStyles(box){
  var blocks = box.querySelectorAll(RICH_BLOCK_TAGS);
  for(var i = 0; i < blocks.length; i += 1){
    var el = blocks[i];
    if(el.closest && el.closest("table")) continue;
    if(blockNeedsHtml(el) && !blockHighlightOnly(el)) continue;
    var list = el.closest && el.closest("ul, ol");
    if(list && listNeedsHtml(list)) continue;
    var st = pickRichStyle(el, true);
    if(!st) continue;
    var taskBox = taskBoxOf(el);
    if(el.querySelector(RICH_BLOCK_DESCENDANTS)){
      wrapInlineRuns(el, st, taskBox);
      continue;
    }
    var span = document.createElement("span");
    span.setAttribute("style", st);
    while(el.firstChild){
      if(el.firstChild === taskBox){ el.removeChild(taskBox); continue; }
      span.appendChild(el.firstChild);
    }
    if(taskBox){ el.appendChild(taskBox); el.appendChild(span); }
    else el.appendChild(span);
  }
}

/* ---------- 带样式表格：内联 CSS / 表现属性后整表保留 HTML ----------
   文档里的 GFM 管道表只能表达文字内容。企微 / 网页表格的背景色、文字颜色、边框、
   对齐、列宽、class 样式表全在样式里，转成管道表会全部丢失，因此只要表格带
   视觉或布局信息就整表保留为 HTML 块（与合并单元格表格同一条路径）。
   保留前把 <style> 规则按选择器权重内联到表格后代，把 bgcolor / align / width /
   cellpadding 等老旧表现属性转成行内样式，并按白名单清洗，避免带入脚本类样式。 */
var TABLE_STYLE_ALLOW = {
  "color": 1, "background-color": 1, "text-align": 1, "vertical-align": 1,
  "font": 1, "font-size": 1, "font-weight": 1, "font-style": 1, "font-family": 1, "line-height": 1,
  "text-decoration": 1, "text-decoration-line": 1, "text-indent": 1, "text-transform": 1,
  "white-space": 1, "word-break": 1, "overflow-wrap": 1, "letter-spacing": 1,
  "padding": 1, "padding-top": 1, "padding-right": 1, "padding-bottom": 1, "padding-left": 1,
  "margin": 1, "margin-top": 1, "margin-right": 1, "margin-bottom": 1, "margin-left": 1,
  "border": 1, "border-top": 1, "border-right": 1, "border-bottom": 1, "border-left": 1,
  "border-width": 1, "border-style": 1, "border-color": 1,
  "border-top-width": 1, "border-top-style": 1, "border-top-color": 1,
  "border-right-width": 1, "border-right-style": 1, "border-right-color": 1,
  "border-bottom-width": 1, "border-bottom-style": 1, "border-bottom-color": 1,
  "border-left-width": 1, "border-left-style": 1, "border-left-color": 1,
  "border-collapse": 1, "border-spacing": 1, "border-radius": 1,
  "width": 1, "height": 1, "min-width": 1, "max-width": 1, "min-height": 1, "max-height": 1,
  "table-layout": 1, "box-sizing": 1,
  /* 分栏 / 网格布局：整块保留 HTML 时才能左右并排 */
  "display": 1, "flex": 1, "flex-direction": 1, "flex-wrap": 1, "flex-flow": 1,
  "flex-grow": 1, "flex-shrink": 1, "flex-basis": 1, "order": 1,
  "align-items": 1, "align-self": 1, "align-content": 1, "justify-content": 1,
  "gap": 1, "row-gap": 1, "column-gap": 1,
  "grid-template-columns": 1, "grid-template-rows": 1, "grid-auto-flow": 1
};
var TABLE_STYLE_BLOCK = ["url(", "expression", "javascript:", "@import", "behavior", "binding", "attr(", "\\"];
var TABLE_DROP_TAGS = "script,style,link,meta,title,iframe,frame,frameset,object,embed,applet,form,input,button,select,textarea,svg,math,video,audio,source,track,canvas";
var TABLE_DROP_LIST = TABLE_DROP_TAGS.split(",");
var TABLE_FONT_SIZE = { "1": "x-small", "2": "small", "3": "medium", "4": "large", "5": "x-large", "6": "xx-large", "7": "xxx-large" };

function tableStyleSafe(value){
  if(!value) return false;
  var s = String(value).trim();
  if(!s || s.length > 200) return false;
  var lower = s.toLowerCase();
  for(var i = 0; i < TABLE_STYLE_BLOCK.length; i += 1){
    if(lower.indexOf(TABLE_STYLE_BLOCK[i]) !== -1) return false;
  }
  for(var j = 0; j < s.length; j += 1){
    var c = s.charCodeAt(j);
    if(c < 32 || c === 127 || s.charAt(j) === "<" || s.charAt(j) === ">" || s.charAt(j) === "{" || s.charAt(j) === "}") return false;
  }
  return true;
}

/* 按顶层分隔符切分声明 / 选择器列表，括号与引号里的分隔符不算 */
function splitCssParts(text, sep){
  var out = [], cur = "", quote = "", depth = 0;
  var str = String(text || "");
  for(var i = 0; i < str.length; i += 1){
    var c = str.charAt(i);
    if(quote){
      cur += c;
      if(c === quote && str.charAt(i - 1) !== "\\") quote = "";
      continue;
    }
    if(c === '"' || c === "'"){ quote = c; cur += c; continue; }
    if(c === "(" || c === "[") depth += 1;
    else if(c === ")" || c === "]") depth = Math.max(0, depth - 1);
    if(c === sep && depth === 0){ out.push(cur); cur = ""; continue; }
    cur += c;
  }
  if(cur.trim()) out.push(cur);
  return out.map(function(v){ return v.trim(); }).filter(function(v){ return !!v; });
}

function parseCssVarDecls(styleText, map){
  splitCssParts(styleText, ";").forEach(function(part){
    var idx = part.indexOf(":");
    if(idx <= 0) return;
    var prop = part.slice(0, idx).trim();
    if(prop.indexOf("--") !== 0) return;
    var value = part.slice(idx + 1).trim();
    if(!value) return;
    map[prop] = value;
  });
}

function resolveCssVars(value, varMap, depth){
  var out = String(value || "");
  if(out.indexOf("var(") < 0) return out;
  if((depth || 0) > 4) return "";
  for(var guard = 0; guard < 32 && out.indexOf("var(") >= 0; guard += 1){
    var start = out.indexOf("var(");
    var i = start + 4, level = 1, end = -1;
    for(; i < out.length; i += 1){
      var c = out.charAt(i);
      if(c === "(") level += 1;
      else if(c === ")"){
        level -= 1;
        if(level === 0){ end = i; break; }
      }
    }
    if(end < 0) return "";
    var inner = out.slice(start + 4, end);
    var comma = -1, pd = 0;
    for(var k = 0; k < inner.length; k += 1){
      var ch = inner.charAt(k);
      if(ch === "(") pd += 1;
      else if(ch === ")") pd = Math.max(0, pd - 1);
      else if(ch === "," && pd === 0){ comma = k; break; }
    }
    var name = (comma >= 0 ? inner.slice(0, comma) : inner).trim();
    var fallback = comma >= 0 ? inner.slice(comma + 1).trim() : "";
    var raw = varMap && Object.prototype.hasOwnProperty.call(varMap, name) ? varMap[name] : "";
    if(!raw) raw = fallback;
    if(!raw) return "";
    var resolved = resolveCssVars(raw, varMap, (depth || 0) + 1);
    if(!resolved) return "";
    out = out.slice(0, start) + resolved + out.slice(end + 1);
  }
  return out.indexOf("var(") >= 0 ? "" : out;
}

function parseTableStyleDecls(styleText, varMap, allow){
  var allowMap = allow || TABLE_STYLE_ALLOW;
  var out = [];
  splitCssParts(styleText, ";").forEach(function(part){
    var idx = part.indexOf(":");
    if(idx <= 0) return;
    var prop = part.slice(0, idx).trim().toLowerCase();
    var value = part.slice(idx + 1).trim();
    if(!prop || !value) return;
    if(value.indexOf("var(") >= 0){
      value = resolveCssVars(value, varMap, 0);
      if(!value) return;
    }
    if(prop === "background"){
      /* 只认纯色背景，渐变 / 背景图不保留，避免把 url() 之类带进正文 */
      if(!/^(?:#[0-9a-f]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\)|[a-z]+)$/i.test(value)) return;
      prop = "background-color";
    }
    if(prop === "display" && !/^(?:block|inline|inline-block|flex|inline-flex|grid|inline-grid|table|table-row|table-cell|table-row-group|table-header-group|table-footer-group)$/i.test(value)) return;
    if(!allowMap[prop]) return;
    if(!tableStyleSafe(value)) return;
    /* 样式值里的双引号会把 style="…" 属性提前闭合（font-family:"PingFang SC"），
       落库后整段 HTML 解析错位；统一写成 CSS 同样合法的单引号 */
    value = value.replace(/"/g, "'");
    out.push([prop, value]);
  });
  return out;
}

function declsToText(decls){
  return decls.map(function(d){ return d[0] + ":" + d[1]; }).join(";");
}

/* 选择器权重只用来决定 <style> 规则之间的覆盖顺序，按 id/类/标签粗略计分即可 */
function cssSelectorSpecificity(sel){
  var s = String(sel || "");
  var ids = (s.match(/#[A-Za-z0-9_-]+/g) || []).length;
  var attrs = (s.match(/\[[^\]]*\]/g) || []).length;
  var classes = (s.match(/\.[A-Za-z0-9_-]+/g) || []).length;
  var pseudos = (s.match(/:[A-Za-z0-9_-]+/g) || []).length;
  var tags = (s
    .replace(/\[[^\]]*\]/g, "")
    .replace(/#[A-Za-z0-9_-]+/g, "")
    .replace(/\.[A-Za-z0-9_-]+/g, "")
    .match(/(?:^|[\s>+~,(])([a-zA-Z][A-Za-z0-9-]*)/g) || []).length;
  return ids * 10000 + (classes + attrs + pseudos) * 100 + tags;
}

function collectCssRawRules(rules, out){
  if(!rules) return;
  for(var i = 0; i < rules.length; i += 1){
    var rule = rules[i];
    if(rule.selectorText && rule.style){
      var styleText = rule.style.cssText || "";
      if(!styleText.trim()) continue;
      splitCssParts(rule.selectorText, ",").forEach(function(sel){
        if(sel.indexOf("::") !== -1) return;
        out.push({ selector: sel, styleText: styleText });
      });
    }else if(rule.cssRules){
      /* @media / @container 取决于浏览端环境，粘贴时固化下来会写死一套断点 / 配色 */
      if(rule.media) continue;
      if(rule.conditionText){
        var ok = false;
        try { ok = !!(window.CSS && typeof CSS.supports === "function" && CSS.supports(rule.conditionText)); } catch(e){ ok = false; }
        if(!ok) continue;
      }
      collectCssRawRules(rule.cssRules, out);
    }
  }
}

function readTableCssRules(styleTexts){
  var raw = [], cleanup = [];
  styleTexts.forEach(function(text){
    var css = String(text || "").replace(/@import[^;]*;?/gi, "");
    if(!css.trim()) return;
    var rules = null;
    try {
      if(window.CSSStyleSheet && CSSStyleSheet.prototype && CSSStyleSheet.prototype.replaceSync){
        var sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        rules = sheet.cssRules;
      }
    } catch(e){ rules = null; }
    if(!rules){
      try {
        var styleEl = document.createElement("style");
        styleEl.textContent = css;
        document.head.appendChild(styleEl);
        rules = styleEl.sheet ? styleEl.sheet.cssRules : null;
        cleanup.push(styleEl);
      } catch(e2){ rules = null; }
    }
    if(rules) collectCssRawRules(rules, raw);
  });
  cleanup.forEach(function(el){ if(el.parentNode) el.parentNode.removeChild(el); });
  var varMap = {};
  raw.forEach(function(entry){ parseCssVarDecls(entry.styleText, varMap); });
  var out = [];
  raw.forEach(function(entry){
    var decls = parseTableStyleDecls(entry.styleText, varMap);
    if(!decls.length) return;
    out.push({ selector: entry.selector, specificity: cssSelectorSpecificity(entry.selector), order: out.length, decls: decls });
  });
  return out;
}

/* 粘贴片段是脱离文档的：body p / html body .x 这类以文档根为起点的选择器匹配不到，
   片段本身相当于 body 的子内容，把根前缀剥掉再匹配；单独的 body / html / :root 规则
   落到片段根容器上，靠继承传给后代 */
function stripDocScopeSelector(sel){
  var s = String(sel || "").trim();
  var rootRe = /^(?::root|html|body)(?:[.#][A-Za-z0-9_-]+|\[[^\]]*\]|:[A-Za-z0-9_-]+(?:\([^)]*\))?)*/i;
  while(s){
    var m = rootRe.exec(s);
    if(!m) break;
    var rest = s.slice(m[0].length);
    if(!rest.trim()) return "";
    var sep = /^\s*>\s*/.exec(rest);
    if(sep){ s = rest.slice(sep[0].length); continue; }
    sep = /^\s+/.exec(rest);
    if(sep){ s = rest.slice(sep[0].length); continue; }
    break;
  }
  return s;
}
function cssSelectorMatches(el, sel){
  if(!sel) return false;
  try { return el.matches(sel); } catch(e){ return false; }
}

/* 把 <style> 规则按选择器权重内联到粘贴片段的所有元素：表格与正文段落一视同仁，
   否则 class / 标签选择器上的颜色、字号、对齐只在浏览器里有效，转 Markdown 时丢失 */
function inlinePastedCss(box, styleTexts){
  var rules = readTableCssRules(styleTexts);
  if(!rules.length) return;
  var rootMatched = [];
  rules.forEach(function(rule){
    var stripped = stripDocScopeSelector(rule.selector);
    if(!stripped){
      rule.rootOnly = true;
      rootMatched.push(rule);
    }else if(stripped !== rule.selector){
      rule.extraSelector = stripped;
    }
  });
  if(rootMatched.length){
    rootMatched.sort(function(a, b){ return a.specificity - b.specificity || a.order - b.order; });
    var rootPrefix = [];
    rootMatched.forEach(function(rule){
      rule.decls.forEach(function(d){ rootPrefix.push(d); });
    });
    var rootExisting = String(box.getAttribute("style") || "");
    if(rootPrefix.length) box.setAttribute("style", declsToText(rootPrefix) + (rootExisting.trim() ? ";" + rootExisting : ""));
  }
  var els = box.querySelectorAll("*");
  for(var i = 0; i < els.length; i += 1){
    var el = els[i];
    if(el.nodeType !== 1) continue;
    var matched = [];
    for(var j = 0; j < rules.length; j += 1){
      var rule = rules[j];
      if(rule.rootOnly) continue;
      var ok = cssSelectorMatches(el, rule.selector);
      if(!ok && rule.extraSelector) ok = cssSelectorMatches(el, rule.extraSelector);
      if(ok) matched.push(rule);
    }
    if(!matched.length) continue;
    matched.sort(function(a, b){
      return a.specificity - b.specificity || a.order - b.order;
    });
    var prefix = [];
    matched.forEach(function(rule){
      rule.decls.forEach(function(d){ prefix.push(d); });
    });
    var existing = String(el.getAttribute("style") || "");
    var merged = declsToText(prefix) + (existing.trim() ? ";" + existing : "");
    if(merged) el.setAttribute("style", merged);
  }
}

/* 外层容器上的可继承样式（颜色、字号、字体、对齐等）在真实渲染里会作用到后代，
   但 Markdown / 保留的 HTML 片段只认元素自身 style：先把祖先可继承值补到后代元素上，
   自身已声明的属性不覆盖（原有 style 排在后面） */
var PASTE_INHERIT_PROPS = {
  "color": 1, "font-family": 1, "font-size": 1, "font-weight": 1, "font-style": 1,
  "line-height": 1, "letter-spacing": 1, "text-align": 1, "text-indent": 1,
  "white-space": 1, "word-break": 1, "overflow-wrap": 1, "text-transform": 1
};
var PASTE_INHERIT_TARGETS = {
  "p": 1, "div": 1, "li": 1, "dt": 1, "dd": 1, "figcaption": 1, "blockquote": 1, "pre": 1,
  "h1": 1, "h2": 1, "h3": 1, "h4": 1, "h5": 1, "h6": 1,
  "table": 1, "thead": 1, "tbody": 1, "tfoot": 1, "tr": 1, "td": 1, "th": 1, "caption": 1,
  "ul": 1, "ol": 1, "section": 1, "article": 1, "header": 1, "footer": 1, "main": 1,
  "aside": 1, "nav": 1, "address": 1
};
function inheritPastedStyles(box){
  var visit = function(el, inherited){
    var own = {};
    parseTableStyleDecls(el.getAttribute("style") || "").forEach(function(d){ own[d[0]] = d[1]; });
    var cur = {};
    Object.keys(inherited).forEach(function(k){ cur[k] = inherited[k]; });
    Object.keys(own).forEach(function(k){ if(PASTE_INHERIT_PROPS[k]) cur[k] = own[k]; });
    var tag = el.tagName ? el.tagName.toLowerCase() : "";
    if(PASTE_INHERIT_TARGETS[tag]){
      var prefix = [];
      Object.keys(cur).forEach(function(k){
        if(own[k] != null) return;
        if((k === "font-size" || k === "font-weight" || k === "font-style" || k === "font-family" || k === "line-height") && own.font != null) return;
        prefix.push([k, cur[k]]);
      });
      if(prefix.length){
        var existing = String(el.getAttribute("style") || "");
        el.setAttribute("style", declsToText(prefix) + (existing.trim() ? ";" + existing : ""));
      }
    }
    for(var i = 0; i < el.children.length; i += 1){
      var child = el.children[i];
      if(!child.tagName) continue;
      if(TABLE_DROP_LIST.indexOf(child.tagName.toLowerCase()) !== -1) continue;
      visit(child, cur);
    }
  };
  var seed = {};
  parseTableStyleDecls(box.getAttribute("style") || "").forEach(function(d){
    if(PASTE_INHERIT_PROPS[d[0]]) seed[d[0]] = d[1];
  });
  for(var i = 0; i < box.children.length; i += 1){
    var child = box.children[i];
    if(!child.tagName) continue;
    if(TABLE_DROP_LIST.indexOf(child.tagName.toLowerCase()) !== -1) continue;
    visit(child, seed);
  }
}

var TABLE_VISUAL_ATTRS = ["style", "bgcolor", "align", "valign", "width", "height", "border", "cellpadding", "cellspacing", "nowrap"];
function tableElementHasVisual(el){
  for(var i = 0; i < TABLE_VISUAL_ATTRS.length; i += 1){
    var name = TABLE_VISUAL_ATTRS[i];
    if(!el.hasAttribute(name)) continue;
    if(name === "style" && !String(el.getAttribute(name) || "").trim()) continue;
    return true;
  }
  var tag = el.tagName.toLowerCase();
  if(tag === "font" && (el.hasAttribute("color") || el.hasAttribute("face") || el.hasAttribute("size"))) return true;
  return false;
}
function tableNeedsHtml(table){
  if(tableHasMergedCells(table)) return true;
  if(table.querySelector("caption, colgroup, col, tfoot")) return true;
  var all = [table].concat(Array.prototype.slice.call(table.querySelectorAll("*")));
  for(var i = 0; i < all.length; i += 1){
    var el = all[i];
    if(el.nodeType !== 1) continue;
    if(tableElementHasVisual(el)) return true;
  }
  return false;
}

function cssDimValue(value){
  var s = String(value || "").trim();
  if(!s) return "";
  if(/^\d+(?:\.\d+)?$/.test(s)) return s + "px";
  if(/^\d+(?:\.\d+)?(?:px|%|em|rem|pt)$/i.test(s)) return s;
  return "";
}

/* HTML 表现属性（bgcolor / align / width / cellspacing / nowrap 等）按老渲染语义转成样式 */
function tableAttrDecls(el, tag){
  var decls = [];
  function add(prop, value){
    parseTableStyleDecls(prop + ":" + value).forEach(function(d){ decls.push(d); });
  }
  var bg = el.getAttribute("bgcolor");
  if(bg) add("background-color", bg);
  var w = cssDimValue(el.getAttribute("width"));
  var h = cssDimValue(el.getAttribute("height"));
  if(w && (tag === "table" || tag === "td" || tag === "th" || tag === "tr" || tag === "col" || tag === "colgroup")) add("width", w);
  if(h && (tag === "table" || tag === "td" || tag === "th" || tag === "tr")) add("height", h);
  var align = String(el.getAttribute("align") || "").trim().toLowerCase();
  if(tag === "table" && align === "center"){
    decls.push(["margin-left", "auto"]);
    decls.push(["margin-right", "auto"]);
  }else if(/^(left|right|center|justify)$/.test(align) && (tag === "td" || tag === "th" || tag === "tr" || tag === "thead" || tag === "tbody" || tag === "tfoot" || tag === "caption" || tag === "p" || tag === "div" || tag === "li" || /^h[1-6]$/.test(tag))){
    add("text-align", align);
  }
  var valign = String(el.getAttribute("valign") || "").trim().toLowerCase();
  if(/^(top|middle|bottom|baseline)$/.test(valign) && (tag === "td" || tag === "th" || tag === "tr" || tag === "thead" || tag === "tbody" || tag === "tfoot")){
    add("vertical-align", valign);
  }
  if(el.hasAttribute("nowrap") && (tag === "table" || tag === "td" || tag === "th" || tag === "tr")) add("white-space", "nowrap");
  if(tag === "table" && /^\d{1,3}$/.test(String(el.getAttribute("cellspacing") || "").trim())){
    add("border-spacing", String(el.getAttribute("cellspacing")).trim() + "px");
  }
  if(tag === "table" && parseInt(el.getAttribute("border") || "", 10) > 0) add("border-collapse", "collapse");
  return decls;
}

function removePastedComments(root){
  var walker = document.createTreeWalker(root, 128, null, false);
  var list = [], node;
  while((node = walker.nextNode())) list.push(node);
  list.forEach(function(n){ if(n.parentNode) n.parentNode.removeChild(n); });
}

function convertTableFonts(root){
  var fonts = Array.prototype.slice.call(root.querySelectorAll("font"));
  fonts.forEach(function(font){
    if(!font.parentNode) return;
    var decls = [];
    function add(prop, value){
      parseTableStyleDecls(prop + ":" + value).forEach(function(d){ decls.push(d); });
    }
    var color = font.getAttribute("color");
    if(color) add("color", color);
    var face = font.getAttribute("face");
    if(face) add("font-family", face);
    var size = font.getAttribute("size");
    if(size && TABLE_FONT_SIZE[String(size).trim()]) add("font-size", TABLE_FONT_SIZE[String(size).trim()]);
    decls = decls.concat(parseTableStyleDecls(font.getAttribute("style") || ""));
    var span = font.ownerDocument.createElement("span");
    if(decls.length) span.setAttribute("style", declsToText(decls));
    while(font.firstChild) span.appendChild(font.firstChild);
    font.parentNode.replaceChild(span, font);
  });
}

function cleanPastedAttrs(el, tag){
  var out = {};
  var style = el.getAttribute("style");
  if(style && String(style).trim()) out.style = style;
  if(tag === "td" || tag === "th"){
    ["colspan", "rowspan"].forEach(function(name){
      if(!el.hasAttribute(name)) return;
      var n = parseInt(el.getAttribute(name), 10);
      if(n >= 1 && n <= 1000) out[name] = String(n);
    });
  }else if(tag === "col" || tag === "colgroup"){
    if(el.hasAttribute("span")){
      var span = parseInt(el.getAttribute("span"), 10);
      if(span >= 1 && span <= 1000) out.span = String(span);
    }
  }else if(tag === "a"){
    var href = String(el.getAttribute("href") || "").trim();
    if(href && !/^\s*(?:javascript|vbscript|data):/i.test(href)){
      out.href = href;
      out.target = "_blank";
      out.rel = "noopener noreferrer";
    }
    var title = el.getAttribute("title");
    if(title) out.title = title;
  }else if(tag === "img"){
    var src = richSafeImageSrc(el.getAttribute("src") || "");
    if(src) out.src = src;
    ["alt", "title", "width", "height"].forEach(function(name){
      if(el.hasAttribute(name)) out[name] = el.getAttribute(name);
    });
  }else if(tag === "ol"){
    var start = String(el.getAttribute("start") || "").trim();
    if(/^\d{1,6}$/.test(start)) out.start = start;
  }else if(tag === "details"){
    if(el.hasAttribute("open")) out.open = "";
  }
  while(el.attributes.length) el.removeAttribute(el.attributes[0].name);
  Object.keys(out).forEach(function(name){ el.setAttribute(name, out[name]); });
}

function serializePastedNode(node, extraDecls){
  var clone = node.cloneNode(true);
  removePastedComments(clone);
  convertTableFonts(clone);
  var all = [clone].concat(Array.prototype.slice.call(clone.querySelectorAll("*")));
  for(var i = 0; i < all.length; i += 1){
    var el = all[i];
    if(el.nodeType !== 1) continue;
    if(el !== clone && !el.parentNode) continue;
    var tag = el.tagName.toLowerCase();
    /* 整块保留时 Turndown 不再处理内部 input：勾选框先转成可见符号，别跟着清理规则一起丢 */
    if(tag === "input"){
      var type = String(el.getAttribute("type") || "").toLowerCase();
      if(type === "checkbox" && el.parentNode){
        var boxMark = el.hasAttribute("checked") ? "☑ " : "☐ ";
        el.parentNode.replaceChild(clone.ownerDocument.createTextNode(boxMark), el);
        continue;
      }
    }
    if(TABLE_DROP_LIST.indexOf(tag) !== -1){
      if(el.parentNode) el.parentNode.removeChild(el);
      continue;
    }
    var decls = [];
    if(extraDecls) decls = decls.concat(extraDecls(el, tag));
    decls = decls.concat(tableAttrDecls(el, tag));
    decls = decls.concat(parseTableStyleDecls(el.getAttribute("style") || ""));
    if(decls.length) el.setAttribute("style", declsToText(decls));
    else el.removeAttribute("style");
    cleanPastedAttrs(el, tag);
  }
  return clone.outerHTML;
}

function serializePastedTable(node){
  var cellPadding = "";
  var cp = String(node.getAttribute("cellpadding") || "").trim();
  if(/^\d{1,3}$/.test(cp) && parseInt(cp, 10) > 0) cellPadding = parseInt(cp, 10) + "px";
  var tableBorder = parseInt(node.getAttribute("border") || "", 10);
  if(!(tableBorder > 0)) tableBorder = 0;
  return serializePastedNode(node, function(el, tag){
    var extras = [];
    if(tag === "td" || tag === "th"){
      if(cellPadding) extras.push(["padding", cellPadding]);
      if(tableBorder > 0) extras.push(["border", tableBorder + "px solid #d0d7de"]);
    }
    return extras;
  });
}

function serializePastedBlock(node){
  return serializePastedNode(node, null);
}
/* 企微 / 网页图片常靠 width / style.width 排版，纯 Markdown 图片放不下尺寸：
   有宽度时保留成 <img> HTML，和编辑器里拖拽过的图片走同一套宽度回写 */
function imageSize(node){
  var px = function(value){
    var m = /^\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*$/i.exec(String(value || ""));
    return m ? Math.round(parseFloat(m[1])) : 0;
  };
  var w = 0, h = 0;
  /* HTML 导入规范化把显示尺寸收进 data-size="Wpx,Hpx"，原 width/style 已剥掉 */
  var ds = /^\s*(\d+)\s*px\s*,\s*(\d+)\s*px\s*$/i.exec(String(node.getAttribute("data-size") || ""));
  if(ds){
    w = parseInt(ds[1], 10);
    h = parseInt(ds[2], 10);
  }
  if(!(w > 0)) w = px(node.getAttribute("width"));
  if(!(h > 0)) h = px(node.getAttribute("height"));
  var style = String(node.getAttribute("style") || "");
  if(!(w > 0)){
    var mw = /(?:^|;)\s*width\s*:\s*(\d+(?:\.\d+)?)px/i.exec(style);
    if(mw) w = Math.round(parseFloat(mw[1]));
  }
  if(!(h > 0)){
    var mh = /(?:^|;)\s*height\s*:\s*(\d+(?:\.\d+)?)px/i.exec(style);
    if(mh) h = Math.round(parseFloat(mh[1]));
  }
  return { width: w > 0 ? w : 0, height: h > 0 ? h : 0 };
}
function richSafeImageSrc(src){
  var v = String(src == null ? "" : src).trim();
  if(!v) return "";
  var compact = v.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  if(/^(?:javascript|vbscript|file|cid):/.test(compact)) return "";
  if(/^data:/.test(compact)) return /^data:image\/(?:png|jpe?g|gif|webp)(?:;|,)/.test(compact) ? v : "";
  if(/^blob:/.test(compact)) return v;
  if(/^[a-z][a-z0-9+.-]*:/.test(compact) && !/^https?:/.test(compact)) return "";
  return v;
}
function richSafeHref(href){
  var v = String(href == null ? "" : href).trim();
  if(!v) return "";
  var compact = v.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  if(/^(?:javascript|vbscript|data|file):/.test(compact)) return "";
  if(/^[a-z][a-z0-9+.-]*:/.test(compact) && !/^(?:https?|mailto|tel):/.test(compact)) return "";
  return v;
}
/* 粘贴 HTML 必须先在惰性文档里清洗：直接 innerHTML 进当前页面会让 <img onerror> 等在解析阶段就执行 */
function sanitizeRichDom(box){
  /* 公众号 / 懒加载页面的图片地址常放在 data-src 上，src 只是占位图；先把它扶正成 src */
  Array.prototype.slice.call(box.querySelectorAll("img")).forEach(function(img){
    var lazyNames = ["data-src", "data-original", "data-lazy-src", "data-actualsrc"];
    for(var k = 0; k < lazyNames.length; k += 1){
      if(!img.hasAttribute(lazyNames[k])) continue;
      var lazySrc = richSafeImageSrc(img.getAttribute(lazyNames[k]) || "");
      if(lazySrc){ img.setAttribute("src", lazySrc); break; }
    }
  });
  var drop = "script,style,link,meta,title,iframe,frame,frameset,object,embed,applet,base,svg,math,form,noscript,template";
  Array.prototype.slice.call(box.querySelectorAll(drop)).forEach(function(el){
    if(el.parentNode) el.parentNode.removeChild(el);
  });
  var all = [box].concat(Array.prototype.slice.call(box.querySelectorAll("*")));
  for(var i = 0; i < all.length; i += 1){
    var el = all[i];
    if(el.nodeType !== 1 || (!el.parentNode && el !== box)) continue;
    var tag = el.tagName.toLowerCase();
    var removeEl = false;
    Array.prototype.slice.call(el.attributes).forEach(function(attr){
      var name = attr.name.toLowerCase();
      var lower = name;
      if(lower.indexOf("on") === 0 || lower === "srcdoc" || lower === "formaction" || lower === "action"){
        el.removeAttribute(attr.name);
        return;
      }
      if(lower === "href" || lower === "xlink:href"){
        if(tag === "a"){
          var hv = richSafeHref(attr.value);
          if(!hv) el.removeAttribute(attr.name);
          else if(hv !== attr.value) el.setAttribute(attr.name, hv);
        }else{
          el.removeAttribute(attr.name);
        }
        return;
      }
      if(lower === "src"){
        if(tag === "img"){
          var sv = richSafeImageSrc(attr.value);
          if(!sv) removeEl = true;
          else if(sv !== attr.value) el.setAttribute(attr.name, sv);
        }else{
          var compact = String(attr.value || "").replace(/[\u0000-\u0020]+/g, "").toLowerCase();
          if(/^(?:javascript|vbscript|file):/.test(compact)) el.removeAttribute(attr.name);
          else if(/^data:/.test(compact) && !/^data:image\//.test(compact)) el.removeAttribute(attr.name);
        }
        return;
      }
      if(lower === "srcset" || lower === "poster" || lower === "background") el.removeAttribute(attr.name);
    });
    if(removeEl && el.parentNode) el.parentNode.removeChild(el);
  }
  return box;
}
function parseHtmlInert(html){
  try{
    var doc = new DOMParser().parseFromString(String(html == null ? "" : html), "text/html");
    var body = doc.body || doc.documentElement;
    /* DOMParser 会把开头的 <style>/<meta> 放进 head，企微类样式就藏在 style 里 */
    if(doc.head && body && doc.head !== body){
      while(doc.head.firstChild) body.insertBefore(doc.head.firstChild, body.firstChild);
    }
    return body;
  }catch(e){
    var box = document.createElement("div");
    box.innerHTML = String(html == null ? "" : html);
    return box;
  }
}
/* 单元格里的块容器：只有真正的布局盒（多列 flex/grid 或带间距/边框的非中性底色块）
   才需要整表保留 HTML；企微等来源常在单元格里套一层白底/透明底或单列对齐 <div>，这类中性样式
   不该把普通表格挡在可编辑之外 */
function cellFlexIsNoise(el){
  var blocks = 0;
  for(var i = 0; i < el.children.length; i += 1){
    if(!isRichBlockChild(el.children[i])) continue;
    blocks += 1;
    if(blocks > 1) return false;
  }
  return true;
}
function pastedTableCellNeedsBox(el){
  var decls = parseTableStyleDecls(el.getAttribute("style") || "");
  for(var i = 0; i < decls.length; i += 1){
    var prop = decls[i][0];
    var value = String(decls[i][1]).trim().toLowerCase();
    if(prop === "display" && /^(?:inline-)?(?:flex|grid)$/.test(value) && !cellFlexIsNoise(el)) return true;
    if(prop === "background-color" && !isNeutralBackground(value)){
      for(var j = 0; j < decls.length; j += 1){
        if(/^(?:padding|border|margin|width|height|min-width|max-width|min-height|max-height)(?:-.+)?$/.test(decls[j][0])) return true;
      }
    }
  }
  return false;
}
function pastedTableIsEditable(table){
  if(tableHasMergedCells(table) || table.querySelector("table,caption,tfoot,pre,ul,ol,details")) return false;
  if(Array.prototype.some.call(table.querySelectorAll("div,section,article"), pastedTableCellNeedsBox)) return false;
  // Lute 保存管道表时会吞掉行内代码中竖线前的反斜线。
  if(Array.prototype.some.call(table.querySelectorAll("code"), function(code){ return /\\\|/.test(code.textContent || ""); })) return false;
  var rows = Array.prototype.slice.call(table.rows || []);
  if(!rows.length || !rows[0].cells.length) return false;
  var count = rows[0].cells.length;
  return rows.every(function(row){ return row.cells.length === count; });
}

function prepareEditablePaste(box){
  box.querySelectorAll("div,section,article").forEach(function(el){
    if(!el.querySelector("table") || el.closest("table")) return;
    for(var parent = el.parentElement; parent && parent !== box; parent = parent.parentElement){
      if(blockNeedsBox(parent)) return;
    }
    var decls = parseTableStyleDecls(el.getAttribute("style") || "");
    var neutral = decls.every(function(d){
      if(d[0] === "display" && /flex|grid/i.test(d[1])) return false;
      if(d[0] !== "background-color") return true;
      return isNeutralBackground(d[1]);
    });
    if(!neutral) return;
    var kept = decls.filter(function(d){
      return !/^(?:height|min-height|max-height|width|min-width|max-width|margin(?:-.+)?|padding(?:-.+)?|background-color|text-align|text-indent)$/.test(d[0]);
    });
    if(kept.length) el.setAttribute("style", declsToText(kept));
    else el.removeAttribute("style");
    if(el.hasAttribute("align")) el.removeAttribute("align");
  });
}

function editablePastedTable(table, td){
  var rows = Array.prototype.slice.call(table.rows);
  var lines = [];
  rows.forEach(function(row, r){
    var values = Array.prototype.map.call(row.cells, function(cell){
      var box = cell.ownerDocument.createElement("div");
      box.innerHTML = cell.innerHTML;
      box.querySelectorAll(RICH_BLOCK_TAGS).forEach(function(el){
        var style = pickRichStyle(el, true);
        if(style) el.setAttribute("style", style);
        else el.removeAttribute("style");
        el.removeAttribute("align");
        el.style.removeProperty("background-color");
        var bg = pickRichStyle(el, true);
        if(style !== bg && style) wrapInlineRuns(el, style, null);
      });
      var st = pickRichStyle(cell, true);
      if(st) wrapInlineRuns(box, st, null);
      wrapBlockStyles(box);
      return td.turndown(box.innerHTML).trim().replace(/\r\n?/g, "\n")
        .replace(/\\[\s\S]|\|/g, function(s){ return s === "|" ? "\\|" : s; })
        .replace(/\n{2,}/g, "\n").replace(/\n/g, "<br>");
    });
    lines.push("| " + values.join(" | ") + " |");
    if(r === 0){
      lines.push("| " + Array.prototype.map.call(row.cells, function(cell){
        var align = cell.style.textAlign || cell.getAttribute("align") || "";
        return align === "center" ? ":---:" : align === "right" ? "---:" : "---";
      }).join(" | ") + " |");
    }
  });
  var cols = Array.prototype.slice.call(table.querySelectorAll("col"));
  var widths = rows[0].cells;
  var useCols = cols.length === widths.length && cols.every(function(col){ return col.span === 1; });
  var relative = [];
  var sizes = Array.prototype.map.call(widths, function(cell, i){
    var source = useCols ? cols[i] : cell;
    var value = source.style.width || source.getAttribute("width") || "";
    var match = /^(\d+(?:\.\d+)?)(px|pt|%)?$/i.exec(value);
    relative.push(!!match && match[2] === "%");
    return match ? Number(match[1]) * (/pt$/i.test(value) ? 4 / 3 : 1) : 0;
  });
  if(sizes.every(function(v){ return v > 0; }) && relative.every(function(v){ return v === relative[0]; })){
    lines.unshift("<!-- hg-table:" + JSON.stringify({ cols: sizes, rows: [], merges: [] }) + " -->");
  }
  return "\n\n" + lines.join("\n") + "\n\n";
}

export function htmlToMarkdownRich(html, options){
  var editableTables = !!(options && options.editableTables);
  return loadTurndown().then(function(){
    var box = parseHtmlInert(html);
    var styleTexts = [];
    box.querySelectorAll("style").forEach(function(el){ styleTexts.push(el.textContent || ""); });
    /* 内联 SVG 图标先栅格化成 PNG data URL，后续走图片附件上传，不清洗掉就永远只剩空白；按需动态加载 */
    var svgReady = /<svg[\s>]|data:image\/svg\+xml/i.test(String(html || ""))
      ? import("./doc-paste-svg.js").then(function(m){ return m.rasterizePastedSvgs(box, imageSize); })
      : Promise.resolve();
    return svgReady.then(function(){
    sanitizeRichDom(box);
    box.querySelectorAll("script,style,link,meta,title").forEach(function(el){ el.remove(); });
    inlinePastedCss(box, styleTexts);
    convertTableFonts(box);
    inheritPastedStyles(box);
    if(editableTables) prepareEditablePaste(box);
    wrapBlockStyles(box);
    var td = new window.TurndownService({
      headingStyle: "atx",
      hr: "---",
      bulletListMarker: "-",
      codeBlockStyle: "fenced",
      fence: "```",
      emDelimiter: "*",
      strongDelimiter: "**",
      linkStyle: "inlined"
    });
    window.turndownPluginGfm.gfm(td);
    td.addRule("strikethrough", {
      filter: ["del", "s", "strike"],
      replacement: function(content){ return "~~" + content + "~~"; }
    });
    /* 带样式 / 布局信息或合并单元格的表格无法用 pipe table 表达：
       整张表清洗后原样落成 HTML 块，背景、颜色、边框、列宽、行列合并都保住 */
    td.addRule("hgStyledTable", {
      filter: function(node){
        return node.nodeName === "TABLE" && (tableNeedsHtml(node) || (editableTables && !pastedTableIsEditable(node)));
      },
      replacement: function(content, node){
        return "\n\n" + serializePastedTable(node) + "\n\n";
      }
    });
    if(editableTables){
      td.addRule("hgEditableTable", {
        filter: function(node){ return node.nodeName === "TABLE" && pastedTableIsEditable(node); },
        replacement: function(content, node){ return editablePastedTable(node, td); }
      });
    }
    /* 带对齐 / 首行缩进的段落、标题、引用无法用 Markdown 表达，整块保留 HTML */
    td.addRule("hgStyledBlock", {
      filter: function(node){
        if(!/^(P|DIV|H[1-6]|BLOCKQUOTE)$/.test(node.nodeName)) return false;
        if(node.closest && node.closest("table")) return false;
        if(node.nodeName === "DIV" && node.querySelector(RICH_BLOCK_DESCENDANTS) && !blockNeedsBox(node)) return false;
        /* 只改成可编辑的行内样式 span / 图片对齐属性，不再整块锁成 HTML */
        if(blockHighlightOnly(node)) return false;
        if(imageOnlyBlockImage(node) && imageBlockAlign(node, imageOnlyBlockImage(node))) return false;
        return blockNeedsHtml(node);
      },
      replacement: function(content, node){
        return "\n\n" + serializePastedBlock(node) + "\n\n";
      }
    });
    td.addRule("hgStyledList", {
      filter: function(node){
        if(node.nodeName !== "UL" && node.nodeName !== "OL") return false;
        if(node.closest && node.closest("table")) return false;
        return listNeedsHtml(node);
      },
      replacement: function(content, node){
        return "\n\n" + serializePastedBlock(node) + "\n\n";
      }
    });
    /* 高亮默认给文档编辑器的黄色底纹，和工具条里的「黄」一致 */
    td.addRule("hgMark", {
      filter: "mark",
      replacement: function(content, node){
        var st = pickRichStyle(node, true);
        if(st.indexOf("background") < 0) st = "background-color:#FEF0C7" + (st ? ";" + st : "");
        return '<span style="' + richAttr(st) + '">' + content + "</span>";
      }
    });
    td.addRule("hgUnderline", {
      filter: "u",
      replacement: function(content){ return '<span style="text-decoration:underline">' + content + "</span>"; }
    });
    /* 上下标：字号与基线位置都是行内样式，转成样式 span 才不丢 */
    td.addRule("hgSubSup", {
      filter: ["sub", "sup"],
      replacement: function(content, node){
        if(!content) return "";
        return '<span style="vertical-align:' + (node.nodeName === "SUB" ? "sub" : "super") + '">' + content + "</span>";
      }
    });
    /* 详情折叠块是整块 HTML（summary + 多段正文），Markdown 无对应语法 */
    td.addRule("hgDetails", {
      filter: "details",
      replacement: function(content, node){
        return "\n\n" + serializePastedBlock(node) + "\n\n";
      }
    });
    /* 带样式的行内代码：保留反引号代码语义，样式由外层 span 承载 */
    td.addRule("hgStyledCode", {
      filter: function(node){
        if(node.nodeName !== "CODE") return false;
        if(node.parentNode && node.parentNode.nodeName === "PRE") return false;
        return !!pickRichStyle(node, true);
      },
      replacement: function(content, node){
        var st = pickRichStyle(node, true);
        if(!st) return "`" + content + "`";
        var text = String(node.textContent || "");
        if(!text) return "";
        var ticks = "`";
        while(text.indexOf(ticks) >= 0) ticks += "`";
        var pad = /^`|`$/.test(text) || /^\s|\s$/.test(text) ? " " : "";
        return '<span style="' + richAttr(st) + '">' + ticks + pad + text + pad + ticks + "</span>";
      }
    });
    /* 带颜色的链接：链接仍走 Markdown 语法，颜色由外层样式 span 承载 */
    td.addRule("hgStyledLink", {
      filter: function(node){
        return node.nodeName === "A" && !!node.getAttribute("href") && !!pickRichStyle(node, true);
      },
      replacement: function(content, node){
        var href = String(node.getAttribute("href") || "").trim();
        if(!href || /^\s*(?:javascript|vbscript|data):/i.test(href)) return content;
        var st = pickRichStyle(node, true);
        var title = String(node.getAttribute("title") || "").replace(/"/g, "'");
        var link = "[" + content + "](" + href + (title ? ' "' + title + '"' : "") + ")";
        return st ? '<span style="' + richAttr(st) + '">' + link + "</span>" : link;
      }
    });
    td.addRule("hgStyledInline", {
      filter: function(node){
        if(node.nodeName !== "SPAN" && node.nodeName !== "FONT") return false;
        return !!pickRichStyle(node, true);
      },
      replacement: function(content, node){
        var st = pickRichStyle(node, true);
        if(!content) return "";
        return '<span style="' + richAttr(st) + '">' + content + "</span>";
      }
    });
    td.addRule("hgTaskCheckbox", {
      filter: function(node){
        return node.nodeName === "INPUT" && String(node.getAttribute("type") || "").toLowerCase() === "checkbox";
      },
      replacement: function(content, node){
        return node.hasAttribute("checked") ? "[x] " : "[ ] ";
      }
    });
    /* 行内上下文（链接内、段落里还有别的图或文字）里的图片不能退成裸 HTML 芯片，
       否则编辑器和导出都只剩一串标签文本；只有独立成块才保留带尺寸的 <img> */
    function imgInInlineContext(node){
      if(node.closest && node.closest("a")) return true;
      var block = node.closest ? node.closest("p,li,td,th,h1,h2,h3,h4,h5,h6,blockquote,pre") : null;
      if(!block) return false;
      if(block.querySelectorAll("img").length > 1) return true;
      var clone = block.cloneNode(true);
      Array.prototype.slice.call(clone.querySelectorAll("img")).forEach(function(x){
        if(x.parentNode) x.parentNode.removeChild(x);
      });
      return String(clone.textContent || "").replace(/[\s\u00a0\u200b]+/g, "") !== "";
    }
    td.addRule("hgImage", {
      filter: "img",
      replacement: function(content, node){
        var src = richSafeImageSrc(node.getAttribute("src") || "");
        if(!src) return "";
        var alt = String(node.getAttribute("alt") || "").replace(/[\[\]]/g, " ");
        var size = imageSize(node);
        var inline = imgInInlineContext(node);
        var blockAlign = inline ? null : imageBlockAlign(node.parentNode, node);
        var align = blockAlign ? blockAlign.align : "";
        if(inline || (!size.width && !size.height && !align)) return "![" + alt + "](" + src + ")";
        return '<img src="' + richAttr(src) + '" alt="' + richAttr(alt) + '"'
          + (size.width ? ' width="' + size.width + '"' : "")
          + (size.height ? ' height="' + size.height + '"' : "")
          + (align ? ' align="' + align + '"' : "") + '>';
      }
    });
    var md = td.turndown(box.innerHTML);
    return md.replace(/\n{3,}/g, "\n\n").trim() + "\n";
    });
  });
}

/* ---------- 富文本编辑器（SunEditor）通道归一 ----------
   SunEditor 的 html.set / 粘贴都会走自身 clean：只允许少量标签与行内样式，
   会把 p 的颜色 / 字号 / 背景、span 的 font-weight、mark / font、td 的 padding 等洗掉。
   这里复用富粘贴的样式内联管线，把样式归一到编辑器可直接存的 HTML：
   表现属性转行内样式、<style> 规则与继承样式内联、补全表格边框/内边距，
   再把标签结构收敛到编辑器认得的集合；编辑器组件 class 与 data-* 元数据保留。 */
function editorStyleAllowMap(){
  var allow = {};
  Object.keys(TABLE_STYLE_ALLOW).forEach(function(k){ allow[k] = 1; });
  ["list-style-type", "list-style", "float", "caption-side"].forEach(function(k){ allow[k] = 1; });
  return allow;
}
var EDITOR_STYLE_ALLOW = editorStyleAllowMap();
var EDITOR_DROP_TAGS = "script,style,link,meta,title,noscript,template,iframe,frame,frameset,object,embed,applet,form,input,button,select,textarea,canvas,track";
var EDITOR_KEEP_TAGS = {
  p: 1, div: 1, br: 1, hr: 1, h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1,
  blockquote: 1, pre: 1, code: 1, ul: 1, ol: 1, li: 1,
  table: 1, thead: 1, tbody: 1, tr: 1, th: 1, td: 1, caption: 1, colgroup: 1, col: 1,
  figure: 1, figcaption: 1, img: 1, a: 1,
  b: 1, strong: 1, i: 1, em: 1, u: 1, s: 1, strike: 1, del: 1, ins: 1, sub: 1, sup: 1, span: 1, var: 1,
  details: 1, summary: 1, svg: 1, math: 1, video: 1, audio: 1, source: 1
};
var EDITOR_BLOCK_ALIAS = {
  section: "div", article: "div", header: "div", footer: "div", main: "div",
  aside: "div", nav: "div", address: "div", hgroup: "div", center: "div",
  dl: "div", dt: "div", dd: "div", tfoot: "tbody"
};
var EDITOR_INLINE_ALIAS = {
  small: "span", big: "span", abbr: "span", acronym: "span", time: "span",
  cite: "span", q: "span", label: "span", nobr: "span", tt: "span",
  kbd: "span", samp: "span", dfn: "span", bdi: "span", bdo: "span",
  ruby: "span", rt: "span", rp: "span", wbr: "span"
};
var EDITOR_TAG_ATTRS = {
  td: "colspan|rowspan|scope",
  th: "colspan|rowspan|scope",
  col: "span",
  colgroup: "span",
  ol: "start",
  a: "href|target|rel|download",
  img: "src|alt|width|height|loading",
  video: "src|poster|width|height|controls|autoplay|loop|muted|playsinline|preload|crossorigin|controlslist|disableremoteplayback",
  audio: "src|controls|autoplay|loop|muted|preload|crossorigin|controlslist|disableremoteplayback",
  source: "src|type|crossorigin",
  details: "open"
};
function editorStyleHas(el, prop){
  var re = new RegExp("(?:^|;)\\s*" + prop + "\\s*:", "i");
  return re.test(String(el.getAttribute("style") || ""));
}
function prependEditorStyle(el, prop, value){
  if(editorStyleHas(el, prop)) return;
  var existing = String(el.getAttribute("style") || "").trim();
  el.setAttribute("style", prop + ":" + value + (existing ? ";" + existing : ""));
}
function convertEditorMarks(root){
  Array.prototype.slice.call(root.querySelectorAll("mark")).forEach(function(mark){
    var span = root.ownerDocument.createElement("span");
    Array.prototype.slice.call(mark.attributes).forEach(function(attr){
      span.setAttribute(attr.name, attr.value);
    });
    prependEditorStyle(span, "background-color", "#FEF0C7");
    while(mark.firstChild) span.appendChild(mark.firstChild);
    mark.parentNode.replaceChild(span, mark);
  });
}
function normalizeEditorStructure(root){
  var doc = root.ownerDocument;
  var walk = function(parent){
    Array.prototype.slice.call(parent.childNodes).forEach(function(node){
      if(node.nodeType !== 1) return;
      var tag = node.tagName.toLowerCase();
      if(tag === "svg" || tag === "math") return;
      walk(node);
      tag = node.tagName.toLowerCase();
      var target = EDITOR_BLOCK_ALIAS[tag] || EDITOR_INLINE_ALIAS[tag];
      if(target){
        var el = doc.createElement(target);
        Array.prototype.slice.call(node.attributes).forEach(function(attr){
          el.setAttribute(attr.name, attr.value);
        });
        if(tag === "center") prependEditorStyle(el, "text-align", "center");
        if(tag === "nobr") prependEditorStyle(el, "white-space", "nowrap");
        if(tag === "tt" || tag === "kbd" || tag === "samp") prependEditorStyle(el, "font-family", "monospace");
        while(node.firstChild) el.appendChild(node.firstChild);
        node.parentNode.replaceChild(el, node);
      }else if(!EDITOR_KEEP_TAGS[tag]){
        var host = node.parentNode;
        while(node.firstChild) host.insertBefore(node.firstChild, node);
        host.removeChild(node);
      }
    });
  };
  walk(root);
}
function collectEditorTableExtras(root){
  var extras = new Map();
  Array.prototype.slice.call(root.querySelectorAll("table")).forEach(function(table){
    var cellPadding = "";
    var cp = String(table.getAttribute("cellpadding") || "").trim();
    if(/^\d{1,3}$/.test(cp) && parseInt(cp, 10) > 0) cellPadding = parseInt(cp, 10) + "px";
    var border = parseInt(table.getAttribute("border") || "", 10);
    if(!(border > 0)) border = 0;
    if(!cellPadding && !border) return;
    Array.prototype.slice.call(table.querySelectorAll("td,th")).forEach(function(cell){
      if(cell.closest("table") !== table) return;
      var decls = [];
      if(cellPadding) decls.push(["padding", cellPadding]);
      if(border > 0) decls.push(["border", border + "px solid #d0d7de"]);
      extras.set(cell, decls);
    });
  });
  return extras;
}
function filterEditorClass(value){
  return String(value || "").split(/\s+/).filter(function(name){
    return !!name && /^(?:se-|__se__|language-[A-Za-z0-9+#.-]+$|katex|MathJax)/.test(name);
  }).join(" ");
}
function editorAttrValue(tag, name, value){
  var raw = value == null ? "" : String(value);
  var v = raw.trim();
  if(name === "colspan" || name === "rowspan" || name === "span"){
    var n = parseInt(v, 10);
    if(!(n >= 1 && n <= 1000)) return null;
    return String(n);
  }
  if(name === "start") return /^\d{1,6}$/.test(v) ? v : null;
  if(name === "width" || name === "height") return /^\d+(?:\.\d+)?(?:px|%)?$/i.test(v) ? v : null;
  if(name === "id") return /^[^\s"'<>]+$/.test(v) ? raw : null;
  if(name === "dir") return /^(?:ltr|rtl|auto)$/i.test(v) ? v : null;
  if(name === "lang") return /^[A-Za-z0-9-]{1,20}$/.test(v) ? v : null;
  if(name === "href"){
    var ch = v.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
    if(/^(?:javascript|vbscript|data):/.test(ch)) return null;
    return raw;
  }
  if(name === "src" || name === "poster"){
    var compact = v.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
    if(editorUriDanger(compact)) return null;
    if(/^data:/.test(compact) && !/^data:image\//.test(compact)) return null;
    return raw;
  }
  if(name === "target") return /^_(?:blank|self|parent|top)$/i.test(v) ? v : null;
  if(name === "scope") return /^(?:row|col|rowgroup|colgroup)$/i.test(v) ? v : null;
  if(name === "loading") return /^(?:lazy|eager)$/i.test(v) ? v : null;
  if(name === "preload") return /^(?:none|metadata|auto)$/i.test(v) ? v : null;
  if(name === "type") return /^[a-z0-9.+\-/]+$/i.test(v) ? v : null;
  if(name === "controls" || name === "autoplay" || name === "loop" || name === "muted" || name === "playsinline" || name === "open") return "";
  return raw;
}
function editorUriDanger(compact){
  return /^(?:javascript|vbscript):/.test(compact);
}
function cleanEditorTree(root, extraMap){
  var all = Array.prototype.slice.call(root.querySelectorAll("*"));
  for(var i = 0; i < all.length; i += 1){
    var el = all[i];
    if(el.nodeType !== 1 || !el.parentNode) continue;
    if(el.closest && el.closest("svg,math")){
      Array.prototype.slice.call(el.attributes).forEach(function(attr){
        var lower = attr.name.toLowerCase();
        if(lower.indexOf("on") === 0){ el.removeAttribute(attr.name); return; }
        if(lower === "href" || lower === "xlink:href" || lower === "src"){
          var compact = String(attr.value || "").replace(/[\u0000-\u0020]+/g, "").toLowerCase();
          if(editorUriDanger(compact)) el.removeAttribute(attr.name);
        }
      });
      continue;
    }
    var tag = el.tagName.toLowerCase();
    var decls = [];
    if(extraMap && extraMap.has(el)) decls = decls.concat(extraMap.get(el));
    decls = decls.concat(tableAttrDecls(el, tag));
    decls = decls.concat(parseTableStyleDecls(el.getAttribute("style") || "", null, EDITOR_STYLE_ALLOW));
    var styleText = decls.length ? declsToText(decls) : "";
    var keep = {};
    var tagAllow = "|" + (EDITOR_TAG_ATTRS[tag] || "") + "|";
    Array.prototype.slice.call(el.attributes).forEach(function(attr){
      var name = attr.name;
      var lower = name.toLowerCase();
      if(lower === "style") return;
      if(lower.indexOf("on") === 0) return;
      if(lower.indexOf("data-") === 0){ keep[name] = attr.value; return; }
      if(lower === "class"){
        var cls = filterEditorClass(attr.value);
        if(cls) keep[name] = cls;
        return;
      }
      if(lower === "title" || lower === "id" || lower === "dir" || lower === "lang"){
        if(lower === "title"){ keep[name] = attr.value; return; }
        var gv = editorAttrValue(tag, lower, attr.value);
        if(gv != null) keep[lower] = gv;
        return;
      }
      if(tagAllow.indexOf("|" + lower + "|") === -1) return;
      var val = editorAttrValue(tag, lower, attr.value);
      if(val != null) keep[lower] = val;
    });
    while(el.attributes.length) el.removeAttribute(el.attributes[0].name);
    if(styleText) el.setAttribute("style", styleText);
    Object.keys(keep).forEach(function(name){ el.setAttribute(name, keep[name]); });
  }
}
export function normalizeRichHtmlForEditor(html){
  var box = parseHtmlInert(html);
  var styleTexts = [];
  box.querySelectorAll("style").forEach(function(el){ styleTexts.push(el.textContent || ""); });
  box.querySelectorAll(EDITOR_DROP_TAGS).forEach(function(el){
    if(el.parentNode) el.parentNode.removeChild(el);
  });
  removePastedComments(box);
  inlinePastedCss(box, styleTexts);
  convertTableFonts(box);
  convertEditorMarks(box);
  if(styleTexts.length || String(box.getAttribute("style") || "").trim()){
    inheritPastedStyles(box);
  }
  var extraMap = collectEditorTableExtras(box);
  normalizeEditorStructure(box);
  cleanEditorTree(box, extraMap);
  return box.innerHTML;
}
