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
var RICH_INLINE_PROPS = ["color", "background-color", "font-size", "font-family", "font-weight", "text-decoration"];
function pickRichStyle(el){
  var style = el.getAttribute("style") || "";
  var out = [];
  style.split(";").forEach(function(part){
    var i = part.indexOf(":");
    if(i < 0) return;
    var k = part.slice(0, i).trim().toLowerCase();
    var v = part.slice(i + 1).trim();
    if(!k || !v) return;
    if(k === "background") k = "background-color";
    if(RICH_INLINE_PROPS.indexOf(k) < 0) return;
    var pair = k + ":" + v;
    if(out.indexOf(pair) < 0) out.push(pair);
  });
  if(!out.length && el.nodeName === "FONT" && el.getAttribute("color")){
    out.push("color:" + el.getAttribute("color"));
  }
  return out.join(";");
}
function tableHasMergedCells(table){
  return !!table.querySelector('[rowspan]:not([rowspan="1"]), [colspan]:not([colspan="1"])');
}
function richAttr(value){
  return String(value == null ? "" : value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
/* 企微正文常把颜色 / 字号写在 <p style>、<li style> 上，Turndown 只保留行内标签的样式：
   先把叶子块的子节点包进带样式的 <span>，块级样式才不会随块标签一起丢掉。
   含块级后代的容器不包，避免嵌套列表 / 表格被整段拉成一行。
   表格单元格不包：无表头的表格会整表保留 HTML，td 样式本来就在；
   有表头的管道表格也无法承载单元格样式。 */
var RICH_BLOCK_TAGS = "p,div,li,h1,h2,h3,h4,h5,h6,dt,dd,figcaption,blockquote";
var RICH_BLOCK_DESCENDANTS = "p,div,li,h1,h2,h3,h4,h5,h6,td,th,table,ul,ol,blockquote,pre,figure,section,article";
function wrapBlockStyles(box){
  var blocks = box.querySelectorAll(RICH_BLOCK_TAGS);
  for(var i = 0; i < blocks.length; i += 1){
    var el = blocks[i];
    var st = pickRichStyle(el);
    if(!st) continue;
    if(el.querySelector(RICH_BLOCK_DESCENDANTS)) continue;
    var span = document.createElement("span");
    span.setAttribute("style", st);
    while(el.firstChild) span.appendChild(el.firstChild);
    el.appendChild(span);
  }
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
export function htmlToMarkdownRich(html){
  return loadTurndown().then(function(){
    var box = document.createElement("div");
    box.innerHTML = String(html || "");
    box.querySelectorAll("script,style,link,meta,title").forEach(function(el){ el.remove(); });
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
    /* 合并单元格无法用 pipe table 表达：整张表原样落成 HTML 块，行列合并都保住 */
    td.addRule("hgMergedTable", {
      filter: function(node){ return node.nodeName === "TABLE" && tableHasMergedCells(node); },
      replacement: function(content, node){
        var clone = node.cloneNode(true);
        clone.removeAttribute("class");
        return "\n\n" + clone.outerHTML + "\n\n";
      }
    });
    /* 高亮默认给文档编辑器的黄色底纹，和工具条里的「黄」一致 */
    td.addRule("hgMark", {
      filter: "mark",
      replacement: function(content, node){
        var st = pickRichStyle(node);
        if(st.indexOf("background") < 0) st = "background-color:#FEF0C7" + (st ? ";" + st : "");
        return '<span style="' + st + '">' + content + "</span>";
      }
    });
    td.addRule("hgUnderline", {
      filter: "u",
      replacement: function(content){ return '<span style="text-decoration:underline">' + content + "</span>"; }
    });
    td.addRule("hgStyledInline", {
      filter: function(node){
        if(node.nodeName !== "SPAN" && node.nodeName !== "FONT") return false;
        return !!pickRichStyle(node);
      },
      replacement: function(content, node){
        var st = pickRichStyle(node);
        if(!content) return "";
        return '<span style="' + st + '">' + content + "</span>";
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
    td.addRule("hgImage", {
      filter: "img",
      replacement: function(content, node){
        var src = node.getAttribute("src") || "";
        if(!src) return "";
        var alt = String(node.getAttribute("alt") || "").replace(/[\[\]]/g, " ");
        var size = imageSize(node);
        if(!size.width && !size.height) return "![" + alt + "](" + src + ")";
        return '<img src="' + richAttr(src) + '" alt="' + richAttr(alt) + '"'
          + (size.width ? ' width="' + size.width + '"' : "")
          + (size.height ? ' height="' + size.height + '"' : "") + '>';
      }
    });
    var md = td.turndown(box.innerHTML);
    return md.replace(/\n{3,}/g, "\n\n").trim() + "\n";
  });
}
