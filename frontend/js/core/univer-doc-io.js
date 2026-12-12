/* core/univer-doc-io · Univer 文档快照与 HTML / 纯文本互转（调用前需 core/doc-editor.js 的 ensureVendor 已就绪） */

import { normalizeCodeLang } from "./code-view.js";

function docsUi(){
  return window.UniverDocsUi;
}

/**
 * Univer 剪贴板解析的已知缺陷，转换前先修一遍：
 * 1) `<em>` 被映射成粗体（vendor 把 em 和 strong/b 归在同一分支），改成等价的 `<i>`；
 * 2) 导出生成的 `p.UniverHeading[aria-level]` 不被识别为标题，还原成 `<hN>`；
 * 3) `<del>/<strike>` 不识别，`<mark>`、行内 `<code>` 的视觉样式不识别，统一换成带内联样式的等价标签；
 * 4) `<br>` 是段落内换行，Univer 段落内不能换行，按段落拆开；
 * 5) 任务清单的 checkbox、空段落 spacer 会被丢弃，换成可见字符占位。
 */
export function normalizeHtmlForUniver(html){
  try{
    var doc = new DOMParser().parseFromString("<div id=\"hg-import-root\">" + html + "</div>", "text/html");
    var root = doc.getElementById("hg-import-root");
    if(!root) return html;
    root.querySelectorAll("em").forEach(function(em){
      var i = doc.createElement("i");
      if(em.getAttribute("style")) i.setAttribute("style", em.getAttribute("style"));
      while(em.firstChild) i.appendChild(em.firstChild);
      em.parentNode.replaceChild(i, em);
    });
    root.querySelectorAll("p.UniverHeading").forEach(function(p){
      var level = parseInt(p.getAttribute("aria-level") || p.getAttribute("data-heading-level") || "", 10);
      if(!(level >= 1 && level <= 6)) return;
      var h = doc.createElement("h" + level);
      if(p.getAttribute("style")) h.setAttribute("style", p.getAttribute("style"));
      while(p.firstChild) h.appendChild(p.firstChild);
      p.parentNode.replaceChild(h, p);
    });
    root.querySelectorAll("del,strike").forEach(function(el){
      var s = doc.createElement("s");
      if(el.getAttribute("style")) s.setAttribute("style", el.getAttribute("style"));
      while(el.firstChild) s.appendChild(el.firstChild);
      el.parentNode.replaceChild(s, el);
    });
    var wrapInline = function(el, style){
      var span = doc.createElement("span");
      var own = el.getAttribute("style");
      span.setAttribute("style", own ? style + ";" + own : style);
      while(el.firstChild) span.appendChild(el.firstChild);
      el.parentNode.replaceChild(span, el);
    };
    root.querySelectorAll("mark").forEach(function(el){
      wrapInline(el, "background-color:#ffff00");
    });
    root.querySelectorAll("code").forEach(function(el){
      if(el.closest("pre")) return;
      wrapInline(el, "font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;background-color:#f3f4f6");
    });
    /* 任务清单：checkbox 是原生控件，转成符号文字，阅读态/编辑态都能看到勾选状态 */
    root.querySelectorAll('input[type="checkbox"]').forEach(function(el){
      var checked = el.hasAttribute("checked") || el.checked === true;
      el.parentNode.replaceChild(doc.createTextNode(checked ? "☑ " : "☐ "), el);
    });
    /* 表头默认加粗是浏览器样式，转换器既不读 th 上的样式，也识别不到默认加粗：
       用一层带内联样式的 span 包住单元格内容，粗体才能落到文字上 */
    root.querySelectorAll("th").forEach(function(th){
      if(/font-weight\s*:/i.test(th.getAttribute("style") || "")) return;
      var wrapBold = function(el){
        if(/font-weight\s*:/i.test(el.getAttribute("style") || "")) return;
        var span = doc.createElement("span");
        span.setAttribute("style", "font-weight:bold");
        while(el.firstChild) span.appendChild(el.firstChild);
        el.appendChild(span);
      };
      var blocks = th.querySelectorAll("p,div");
      if(blocks.length){ blocks.forEach(wrapBold); return; }
      wrapBold(th);
    });
    /* `<pre>` 里用 <br> 表换行的地方（部分富文本导出会这样）先还原成换行符，否则整段会并成一行 */
    root.querySelectorAll("pre br").forEach(function(br){
      br.parentNode.replaceChild(doc.createTextNode("\n"), br);
    });
    /* 列表项里直接跟嵌套列表时，条目文字会和第一个子项并进同一段：
       把条目自身的行内内容包成 <p>，让子列表从新段落开始 */
    root.querySelectorAll("li").forEach(function(li){
      if(!li.querySelector("ul,ol")) return;
      var nodes = Array.prototype.slice.call(li.childNodes);
      var groups = [], cur = null;
      nodes.forEach(function(n){
        if(n.nodeType === 1 && /^(UL|OL)$/.test(n.tagName)){
          groups.push({ list: n });
          cur = null;
          return;
        }
        if(n.nodeType === 1 && /^(P|DIV|TABLE|PRE|BLOCKQUOTE|H[1-6])$/.test(n.tagName)){
          groups.push({ block: n });
          cur = null;
          return;
        }
        if(n.nodeType === 3 && !String(n.nodeValue || "").trim()) return;
        if(!cur){ cur = { inline: doc.createElement("p") }; groups.push(cur); }
        cur.inline.appendChild(n);
      });
      if(!groups.some(function(g){ return g.inline; })) return;
      while(li.firstChild) li.removeChild(li.firstChild);
      groups.forEach(function(g){ li.appendChild(g.inline || g.list || g.block); });
    });
    /* 引用/提示块里只有裸文字（没有 <p>）时，块结束不会产生段落，会和后面的段落并成一段 */
    root.querySelectorAll("blockquote,aside").forEach(function(el){
      if(el.querySelector("p,div,h1,h2,h3,h4,h5,h6,ul,ol,table,pre,blockquote")) return;
      var p = doc.createElement("p");
      while(el.firstChild) p.appendChild(el.firstChild);
      el.appendChild(p);
    });
    /* figure 的图注不是段落：图注文字会和图片、下一段并在一起；拆成「图片段 + 图注段」 */
    root.querySelectorAll("figure").forEach(function(fig){
      var groups = [], cur = null;
      Array.prototype.slice.call(fig.childNodes).forEach(function(n){
        if(n.nodeType === 1 && n.tagName === "FIGCAPTION"){
          var p = doc.createElement("p");
          while(n.firstChild) p.appendChild(n.firstChild);
          groups.push(p);
          cur = null;
          return;
        }
        if(n.nodeType === 3 && !String(n.nodeValue || "").trim()) return;
        if(!cur){ cur = doc.createElement("p"); groups.push(cur); }
        cur.appendChild(n);
      });
      while(fig.firstChild) fig.removeChild(fig.firstChild);
      groups.forEach(function(p){
        if(p.querySelector("img") || String(p.textContent || "").replace(/[\s\u00a0\u200b]/g, "")) fig.appendChild(p);
      });
    });
    /* `<br>`：段落/标题/div 内按段落拆开，列表项与表格单元格内只做空格（拆开会复制项目符号/打乱单元格） */
    Array.prototype.slice.call(root.querySelectorAll("br")).forEach(function(br){
      if(br.closest("pre")) return;
      var parent = br.parentNode;
      if(!parent || !parent.tagName) return;
      var tag = parent.tagName.toUpperCase();
      if(tag !== "P" && tag !== "DIV" && !/^H[1-6]$/.test(tag)){
        br.parentNode.replaceChild(doc.createTextNode(" "), br);
        return;
      }
      var hasAfter = false;
      for(var n = br.nextSibling; n; n = n.nextSibling){
        if(n.nodeType === 3 ? String(n.nodeValue || "").replace(/[\s\u00a0\u200b]/g, "") !== "" : true){
          hasAfter = true;
          break;
        }
      }
      if(!hasAfter){ parent.removeChild(br); return; }
      var tail = parent.cloneNode(false);
      while(br.nextSibling) tail.appendChild(br.nextSibling);
      parent.parentNode.insertBefore(tail, parent.nextSibling);
      parent.removeChild(br);
    });
    /* 空段落常被作者当空行用（SunEditor 存成 <p><br></p>），转换器会整段丢掉；
       塞一个零宽字符保住这一行的行高，纯文本导出会再过滤掉 */
    root.querySelectorAll("p,div").forEach(function(el){
      if(el.closest("pre")) return;
      if(el.querySelector("p,div,li,h1,h2,h3,h4,h5,h6,table,pre,img,hr,ul,ol")) return;
      if(String(el.textContent || "").replace(/[\s\u00a0\u200b\ufeff]/g, "") !== "") return;
      el.textContent = "\u200b";
    });
    return root.innerHTML;
  }catch(e){
    return html;
  }
}

var HG_BLOCK_SELECTOR = "p,h1,h2,h3,h4,h5,h6,li,td,th";
var HG_ALIGN_VALUES = { left: 1, start: 1, center: 2, right: 3, end: 3, justify: 4, both: 5, distributed: 6 };

function hgNormText(text){
  return String(text || "")
    .replace(/\u00a0/g, " ")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** 段落对齐在 Univer 通用解析里不读 style，转换后按原文顺序补回；顺带补 H6 标题（vendor 只认 H1-H5） */
function applyBlockAlignment(snapshot, html){
  var body = snapshot && snapshot.body;
  if(!body || typeof body.dataStream !== "string" || !body.paragraphs || !body.paragraphs.length) return;
  var source;
  try{
    source = new DOMParser().parseFromString("<div id=\"hg-align-root\">" + html + "</div>", "text/html")
      .getElementById("hg-align-root");
  }catch(e){
    return;
  }
  if(!source) return;
  var norm = hgNormText;
  var alignOf = function(el){
    var v = "";
    try{ v = el.style && el.style.textAlign ? el.style.textAlign : ""; }catch(e){ /* 老浏览器 */ }
    if(!v) v = el.getAttribute("align") || "";
    return HG_ALIGN_VALUES[String(v).trim().toLowerCase()] || 0;
  };
  var effectiveAlign = function(el){
    for(var n = el; n && n !== source; n = n.parentElement){
      var a = alignOf(n);
      if(a) return a;
    }
    return 0;
  };
  var tables = body.tables || [];
  var inTable = function(idx){
    for(var i = 0; i < tables.length; i++){
      if(typeof tables[i].startIndex === "number" && idx >= tables[i].startIndex
          && idx <= tables[i].endIndex) return true;
    }
    return false;
  };
  var paragraphs = body.paragraphs.slice().sort(function(a, b){ return a.startIndex - b.startIndex; });
  var slots = [];
  var prev = -1;
  paragraphs.forEach(function(p){
    slots.push({
      p: p,
      text: norm(body.dataStream.slice(prev + 1, p.startIndex).replace(/[\u0000-\u001f]/g, " ")),
      inTable: inTable(p.startIndex),
      used: false
    });
    prev = p.startIndex;
  });
  var cursor = 0;
  var blocks = source.querySelectorAll(HG_BLOCK_SELECTOR);
  for(var i = 0; i < blocks.length; i++){
    var el = blocks[i];
    /* 只处理叶子块：<li><p>…</p></li> 这类包裹层交给内层段落，避免重复匹配 */
    if(el.querySelectorAll(HG_BLOCK_SELECTOR).length) continue;
    var tag = el.tagName.toLowerCase();
    var headingLevel = /^h[1-6]$/.test(tag) ? Number(tag.charAt(1)) : 0;
    var align = effectiveAlign(el);
    if(!align && headingLevel !== 6) continue;
    var text = norm(el.textContent);
    if(!text) continue;
    /* 表格单元格里的段落与正文段落允许同文：按是否在单元格内分开匹配，避免对齐落到错对象上 */
    var inCell = !!(el.closest && el.closest("td,th"));
    for(var j = cursor; j < slots.length; j++){
      var slot = slots[j];
      if(slot.used || slot.inTable !== inCell || slot.text !== text) continue;
      slot.used = true;
      cursor = j + 1;
      var style = slot.p.paragraphStyle || (slot.p.paragraphStyle = {});
      if(align) style.horizontalAlign = align;
      if(headingLevel === 6 && style.namedStyleType == null) style.namedStyleType = 9;
      break;
    }
  }
}

/**
 * Univer 画布不支持段落内的 LF（`\n`）：`<pre>` 多行代码经 HTML 转换后是同段文本，
 * 画布只画最后一行，前面留成大片空白（编辑态与只读态都受影响）。这里把正文里的 LF 拆成
 * 独立的 `\r` 段落，行内容与代码块范围保持不变；末尾哨兵、分节符与表格结构里的 `\n` 不动。
 */
export function normalizeSnapshotNewlines(snapshot){
  var body = snapshot && snapshot.body;
  if(!body || typeof body.dataStream !== "string") return snapshot;
  /* 调用方可能传入与外部共享的快照对象：只替换本视图用的 body，避免改到调用方数据 */
  body = Object.assign({}, body);
  snapshot.body = body;
  var ds = body.dataStream, last = ds.length - 1;
  /* dataStream 里的 `\n` 不只来自代码块：分节符和表格单元格结束标记同样是 `\n`，
     拆错会打散表格/分节，必须只处理正文文本里的换行 */
  var keep = {};
  (body.sectionBreaks || []).forEach(function(s){
    if(s && typeof s.startIndex === "number") keep[s.startIndex] = 1;
  });
  (body.tables || []).forEach(function(t){
    if(!t) return;
    for(var k = t.startIndex; k < t.endIndex; k++) keep[k] = 1;
  });
  var splits = [];
  for(var i = 0; i < last; i++){
    if(ds.charCodeAt(i) !== 10 || keep[i]) continue;
    /* 表格结构标记紧随其后的 `\n`（单元格/行/表结束）即便 tables 区间缺失也不能拆 */
    var next = ds.charCodeAt(i + 1);
    if(next === 29 || next === 14 || next === 15) continue;
    splits.push(i);
  }
  if(!splits.length) return snapshot;
  var out = ds.split("");
  splits.forEach(function(idx){ out[idx] = "\r"; });
  body.dataStream = out.join("");

  var paras = (body.paragraphs || []).slice().sort(function(a, b){ return a.startIndex - b.startIndex; });
  var stamp = Date.now().toString(36);
  var added = splits.map(function(idx, n){
    /* 段落 startIndex 指向本段的结束符 `\r`：第一个结束符在换行之后的段落才是这一行的宿主 */
    var owner = null;
    for(var j = 0; j < paras.length; j++){
      if(paras[j].startIndex > idx){ owner = paras[j]; break; }
    }
    var p = { startIndex: idx, paragraphId: "para_nl_" + stamp + "_" + idx + "_" + n };
    if(owner && owner.paragraphStyle) p.paragraphStyle = Object.assign({}, owner.paragraphStyle);
    return p;
  });
  body.paragraphs = paras.concat(added).sort(function(a, b){ return a.startIndex - b.startIndex; });

  if(Array.isArray(body.textRuns) && body.textRuns.length){
    var marks = {};
    splits.forEach(function(idx){ marks[idx] = 1; });
    var runs = [];
    body.textRuns.forEach(function(run){
      var start = run.st;
      for(var i = run.st; i < run.ed; i++){
        if(!marks[i]) continue;
        if(i > start) runs.push(Object.assign({}, run, { st: start, ed: i }));
        start = i + 1;
      }
      if(run.ed > start) runs.push(Object.assign({}, run, { st: start, ed: run.ed }));
    });
    body.textRuns = runs;
  }
  return snapshot;
}

/**
 * 代码块在只读导出/阅读页是等宽字体，画布默认按正文字体渲染，两边观感不一致；
 * 给代码块范围内的正文补等宽字体（段落结束符不动，沿用 vendor 导出也是这套字体）。
 * 1.3.0 画布不给代码块画底框，这里同时给代码块段落补整宽浅灰底纹，观感接近飞书/企微代码块；
 * 该底纹只属于编辑态快照，保存前会被 strip 掉，不影响阅读/导出。
 */
export var CODE_BLOCK_FONT = "Consolas, 'Courier New', monospace";
export var CODE_BLOCK_BG_HEX = "#F6F8FA";

export function normalizeSnapshotCodeFont(snapshot){
  var body = snapshot && snapshot.body;
  if(!body || typeof body.dataStream !== "string") return snapshot;
  var ranges = (body.blockRanges || []).filter(function(r){ return r && r.blockType === "code"; });
  if(!ranges.length) return snapshot;
  var inCodeBlock = function(index){
    /* 块区间两端是 \u0010/\u0011 标记位，段落标记只落在两者之间 */
    return ranges.some(function(r){ return index > r.startIndex && index < r.endIndex; });
  };
  /* 段落级底纹：画布按行整宽铺一条浅灰底，才像飞书/企微的代码块（行内底色只染到文字） */
  (body.paragraphs || []).forEach(function(p){
    if(!p || typeof p.startIndex !== "number" || !inCodeBlock(p.startIndex)) return;
    p.paragraphStyle = Object.assign({}, p.paragraphStyle, {
      shading: { backgroundColor: { rgb: CODE_BLOCK_BG_HEX } }
    });
  });
  var paras = (body.paragraphs || []).slice().sort(function(a, b){ return a.startIndex - b.startIndex; });
  var spans = [];
  ranges.forEach(function(range){
    var prev = range.startIndex;
    paras.forEach(function(p){
      if(p.startIndex <= range.startIndex || p.startIndex >= range.endIndex) return;
      if(p.startIndex > prev) spans.push([prev + 1, p.startIndex]);
      prev = p.startIndex;
    });
  });
  if(!spans.length) return snapshot;
  var inCode = function(index){
    return spans.some(function(span){ return index >= span[0] && index < span[1]; });
  };
  var runs = (body.textRuns || []).slice().sort(function(a, b){ return a.st - b.st; });
  var seen = {};
  var bounds = [0, body.dataStream.length];
  spans.forEach(function(span){ bounds.push(span[0], span[1]); });
  runs.forEach(function(run){ bounds.push(run.st, run.ed); });
  bounds = bounds.filter(function(v){
    if(v < 0 || v > body.dataStream.length || seen[v]) return false;
    seen[v] = 1;
    return true;
  }).sort(function(a, b){ return a - b; });
  var out = [], runIdx = 0;
  for(var i = 0; i < bounds.length - 1; i++){
    var st = bounds[i], ed = bounds[i + 1];
    while(runIdx < runs.length && runs[runIdx].ed <= st) runIdx++;
    var host = runIdx < runs.length && runs[runIdx].st < ed ? runs[runIdx] : null;
    var ts = host ? Object.assign({}, host.ts || {}) : {};
    if(inCode(st)) ts.ff = CODE_BLOCK_FONT;
    if(!Object.keys(ts).length) continue;
    var last = out[out.length - 1];
    if(last && last.ed === st && JSON.stringify(last.ts) === JSON.stringify(ts)){ last.ed = ed; continue; }
    out.push({ st: st, ed: ed, ts: ts });
  }
  body.textRuns = out;
  return snapshot;
}

/** HTML → Univer 文档数据（导入路径；unitId 必须与随后创建文档的 id 一致，图片 drawings 依赖它） */
export function htmlToSnapshot(html, unitId){
  var normalized = normalizeHtmlForUniver(html || "");
  var snapshot = docsUi().convertClipboardHtmlToDocumentData(normalized, unitId);
  applyBlockAlignment(snapshot, normalized);
  normalizeSnapshotCodeFont(snapshot);
  return normalizeSnapshotNewlines(snapshot);
}

/** 在 index 处插入一个空段落，并把其后所有索引右移一位 */
function insertSpacerParagraph(body, atIndex){
  body.dataStream = body.dataStream.slice(0, atIndex) + "\r" + body.dataStream.slice(atIndex);
  var shift = function(value){ return value >= atIndex ? value + 1 : value; };
  (body.textRuns || []).forEach(function(run){
    run.st = shift(run.st);
    if(run.ed > atIndex) run.ed += 1;
  });
  (body.paragraphs || []).forEach(function(p){ p.startIndex = shift(p.startIndex); });
  (body.sectionBreaks || []).forEach(function(s){ s.startIndex = shift(s.startIndex); });
  (body.customRanges || []).forEach(function(r){ r.startIndex = shift(r.startIndex); r.endIndex = shift(r.endIndex); });
  (body.blockRanges || []).forEach(function(b){ b.startIndex = shift(b.startIndex); b.endIndex = shift(b.endIndex); });
  (body.customBlocks || []).forEach(function(b){ b.startIndex = shift(b.startIndex); });
  (body.tables || []).forEach(function(t){ t.startIndex = shift(t.startIndex); t.endIndex = shift(t.endIndex); });
  body.paragraphs = body.paragraphs || [];
  body.paragraphs.push({
    startIndex: atIndex,
    paragraphId: "spacer-" + atIndex + "-" + Math.random().toString(36).slice(2, 8),
    paragraphStyle: {}
  });
  body.paragraphs.sort(function(left, right){ return left.startIndex - right.startIndex; });
}

/**
 * 悬空 covered 单元格兜底：`columnSpan:0 / rowSpan:0` 表示「被同一合并区域里的 anchor 格覆盖」，
 * vendor 渲染时既不输出内容也不占位。但「合并 → 拆分 → 再合并」这类操作会在快照里留下
 * 没有 anchor 的 covered 格（实测 `UI测试-表格渲染复现-1211` 第 3 张表 P3ATag 第 3 行第 2 格），
 * 结果是这一格的文字在阅读态与 4 种导出里整格丢失。
 * 这里按网格算出每个 anchor 实际覆盖的格子，落在覆盖区外的 covered 格改回普通单元格，
 * 只改导出用的克隆快照，不动正文档（数据侧的产生路径仍需另修）。
 */
function repairDanglingCoveredCells(doc){
  var tables = doc && doc.tableSource;
  if(!tables) return 0;
  var fixed = 0;
  Object.keys(tables).forEach(function(tableId){
    var table = tables[tableId];
    var rows = table && table.tableRows;
    if(!Array.isArray(rows)) return;
    /* 先按 anchor 画出覆盖区：anchor 自身占 [行, 行+rowSpan) × [列, 列+columnSpan) */
    var covered = {};
    rows.forEach(function(row, ri){
      var cells = (row && row.tableCells) || [];
      var base = (row && row.gridBefore) || 0;
      for(var i = 0; i < cells.length; i++){
        var cell = cells[i];
        if(!cell || cell.columnSpan === 0 || cell.rowSpan === 0) continue;
        var cs = Math.max(1, cell.columnSpan || 1);
        var rs = Math.max(1, cell.rowSpan || 1);
        for(var r = ri; r < ri + rs; r++){
          for(var c = base + i; c < base + i + cs; c++) covered[r + ":" + c] = true;
        }
      }
    });
    rows.forEach(function(row, ri){
      var cells = (row && row.tableCells) || [];
      var base = (row && row.gridBefore) || 0;
      for(var i = 0; i < cells.length; i++){
        var cell = cells[i];
        if(!cell || (cell.columnSpan !== 0 && cell.rowSpan !== 0)) continue;
        if(covered[ri + ":" + (base + i)]) continue;
        /* 没有任何 anchor 盖住这一格：按普通单元格渲染，否则文字整格丢失 */
        delete cell.columnSpan;
        delete cell.rowSpan;
        fixed++;
      }
    });
  });
  return fixed;
}

/**
 * 导出前把列宽回填到单元格 size：vendor 导出 <td> 宽度只认 cell.size，
 * 而列宽调整/插列只改 tableColumns，不补这一步 Word 导出会退回等宽。
 * 只改导出用的克隆快照，不动正文档。
 */
function syncTableCellWidths(doc){
  var tables = doc && doc.tableSource;
  if(!tables) return;
  Object.keys(tables).forEach(function(tableId){
    var table = tables[tableId];
    if(!table || !Array.isArray(table.tableColumns) || !Array.isArray(table.tableRows)) return;
    var widths = table.tableColumns.map(function(col){
      var w = col && col.size && col.size.width && isFinite(col.size.width.v) ? col.size.width.v : 0;
      return w > 0 ? w : 0;
    });
    var total = widths.reduce(function(sum, w){ return sum + w; }, 0);
    if(total <= 0) return;
    table.tableRows.forEach(function(row){
      var cells = row && row.tableCells;
      if(!Array.isArray(cells)) return;
      var base = row.gridBefore || 0;
      for(var i = 0; i < cells.length; i++){
        var cell = cells[i];
        if(!cell || cell.rowSpan === 0 || cell.columnSpan === 0) continue;
        var col = base + i;
        var span = Math.max(1, cell.columnSpan || 1);
        var sum = 0;
        for(var c = col; c < Math.min(widths.length, col + span); c++) sum += widths[c];
        if(sum > 0) cell.size = { type: 1, width: { v: sum } };
      }
    });
  });
}

/**
 * vendor 拼 style 时把 font-family 原样塞进 `style="..."`（docs-ui.js 的 Ei / zi），
 * 字体族里带双引号（`KaiTi, "Kaiti SC", serif`、`Consolas, "Liberation Mono", monospace`）
 * 会把属性在第一个双引号处截断，其后的 color / font-size / background 全部丢失。
 * CSS 里单双引号等价，导出前统一换成单引号；顺带去掉会提前结束声明的 `;` 和会破坏标签的尖括号。
 */
function sanitizeFontFamily(ff){
  if(typeof ff !== "string") return ff;
  return ff.replace(/"/g, "'").replace(/[;<>]/g, "");
}

function sanitizeFontFamilies(doc){
  var body = doc && doc.body;
  if(!body) return;
  (body.textRuns || []).forEach(function(run){
    if(run && run.ts && typeof run.ts.ff === "string") run.ts.ff = sanitizeFontFamily(run.ts.ff);
  });
  (body.paragraphs || []).forEach(function(p){
    var ts = p && p.paragraphStyle && p.paragraphStyle.textStyle;
    if(ts && typeof ts.ff === "string") ts.ff = sanitizeFontFamily(ts.ff);
  });
}

/**
 * 官方 convertBodyToHtml 的两处丢字需要导出前修补（spike 实测结论）：
 * 1) 表格后紧跟的段落被并入表格节点，段落文字被丢弃 → 补一个空段落占位；
 * 2) 没有任何 textRun 相交的段落整段丢字 → 用空样式 run 补齐覆盖区间。
 * 另：3) font-family 未转义会把 style 属性截断 → 统一换成单引号。
 */
export function prepareForExport(snapshot){
  var doc = structuredClone(snapshot);
  var body = doc.body;
  if(!body || typeof body.dataStream !== "string") return doc;
  sanitizeFontFamilies(doc);
  repairDanglingCoveredCells(doc);
  syncTableCellWidths(doc);
  (body.tables || []).slice().sort(function(a, b){ return b.endIndex - a.endIndex; }).forEach(function(table){
    /* tables[].endIndex 是表格结束符之后的位置（不含） */
    var atIndex = table.endIndex;
    var next = (body.paragraphs || []).filter(function(p){ return p.startIndex >= atIndex; })[0];
    if(next && next.startIndex === atIndex) return;
    insertSpacerParagraph(body, atIndex);
  });
  var stream = body.dataStream;
  var sorted = (body.textRuns || []).slice().sort(function(a, b){ return a.st - b.st; });
  var filled = [];
  var cursor = 0;
  sorted.forEach(function(run){
    if(run.st > cursor) filled.push({ st: cursor, ed: run.st, ts: {} });
    filled.push(run);
    cursor = Math.max(cursor, run.ed);
  });
  if(cursor < stream.length) filled.push({ st: cursor, ed: stream.length, ts: {} });
  body.textRuns = filled;
  return doc;
}

/** vendor 的标题导出只认 H1-H5，H6 会掉成普通段落；这里按快照里的 namedStyleType=9 补回去 */
function promoteHeading6(html, snapshot){
  try{
    var body = snapshot && snapshot.body;
    if(!body || typeof body.dataStream !== "string" || !body.paragraphs) return html;
    var slots = [];
    var prev = -1;
    body.paragraphs.slice().sort(function(a, b){ return a.startIndex - b.startIndex; }).forEach(function(p){
      var text = hgNormText(body.dataStream.slice(prev + 1, p.startIndex).replace(/[\u0000-\u001f]/g, " "));
      prev = p.startIndex;
      if(text) slots.push({ text: text, named: (p.paragraphStyle || {}).namedStyleType });
    });
    var hasH6 = slots.some(function(s){ return s.named === 9; });
    if(!hasH6) return html;
    var doc = new DOMParser().parseFromString("<div id=\"hg-h6-root\">" + html + "</div>", "text/html");
    var root = doc.getElementById("hg-h6-root");
    if(!root) return html;
    var cursor = 0;
    var ps = root.querySelectorAll("p");
    for(var i = 0; i < ps.length; i++){
      var text = hgNormText(ps[i].textContent);
      if(!text) continue;
      for(var j = cursor; j < slots.length; j++){
        if(slots[j].text !== text) continue;
        if(slots[j].named === 9){
          ps[i].className = "UniverHeading";
          ps[i].setAttribute("role", "heading");
          ps[i].setAttribute("aria-level", "6");
          ps[i].setAttribute("data-heading-level", "6");
        }
        cursor = j + 1;
        break;
      }
    }
    return root.innerHTML;
  }catch(e){
    return html;
  }
}

/**
 * 阅读/分享/导出的 HTML 补上图片显示尺寸：vendor 只导出 data-width / data-doc-transform-*，
 * 阅读页 CSS 不读这些属性，图片按原图像素渲染，同一张图两边大小不一致。
 * data-width 是声明尺寸（transform），编辑器里拖拽缩放后实际显示走 docTransform.size，
 * 所以优先取 data-doc-transform-*，缺失或仍是导入默认 100×100 时再回退 data-width。
 * 转成 width/height 属性（阅读 CSS 的 height:auto 会按原比例自适应）；两者都无效则跳过，
 * 避免把存量文档的图缩小。
 */
function applyDrawingSizes(html, snapshot){
  try{
    var body = snapshot && snapshot.body;
    var drawings = snapshot && (snapshot.drawings || (body && body.drawings));
    if(!drawings || !html || html.indexOf("<img") < 0) return html;
    var doc = new DOMParser().parseFromString('<div id="hg-imgsize-out">' + html + "</div>", "text/html");
    var root = doc.getElementById("hg-imgsize-out");
    if(!root) return html;
    var imgs = root.querySelectorAll("img");
    var changed = false;
    var isDefault = function(w, h){ return Math.round(w) === 100 && Math.round(h) === 100; };
    for(var i = 0; i < imgs.length; i += 1){
      var img = imgs[i];
      var dw = parseFloat(img.getAttribute("data-doc-transform-width") || "") || 0;
      var dh = parseFloat(img.getAttribute("data-doc-transform-height") || "") || 0;
      var w = dw, h = dh;
      if(!(w > 0) || !(h > 0) || isDefault(w, h)){
        var aw = parseFloat(img.getAttribute("data-width") || "") || 0;
        var ah = parseFloat(img.getAttribute("data-height") || "") || 0;
        if(aw > 0 && ah > 0 && !isDefault(aw, ah)){ w = aw; h = ah; }
      }
      if(!(w > 0) || !(h > 0)) continue;
      if(isDefault(w, h)) continue;
      img.setAttribute("width", String(Math.round(w)));
      img.setAttribute("height", String(Math.round(h)));
      changed = true;
    }
    return changed ? root.innerHTML : html;
  }catch(e){
    return html;
  }
}

/**
 * 代码块语言存在 blockRanges[].codeLang 上，vendor 导出的 HTML 默认不带语言，
 * 阅读页/分享页就无从显示语言标签和做轻量高亮。这里按块把 class 补回 `<pre>`。
 * 一个代码块按段落会导出多个紧邻的 `<pre>`（后面会合并），所以按「紧邻 run」对齐代码块，
 * 不依赖段落数量，空代码块也不会让后续块整体错位。
 * 必须放在 mergeAdjacentCodeBlocks 之前：合并逻辑按 `<pre data-doc-type="code-block"` 前缀匹配，
 * class 只能加在开标签末尾，不能插到 data-doc-type 前面。
 */
function applyCodeBlockLangs(html, snapshot){
  var body = snapshot && snapshot.body;
  if(!body || !Array.isArray(body.blockRanges)) return html;
  var ranges = body.blockRanges.filter(function(r){ return r && r.blockType === "code"; })
    .sort(function(a, b){ return a.startIndex - b.startIndex; });
  if(!ranges.length) return html;
  var src = String(html || "");
  var out = "", last = 0, idx = -1;
  var re = /<pre data-doc-type="code-block"([^>]*)>/g;
  var m;
  while((m = re.exec(src))){
    /* 上一个 pre 的闭合标签紧贴当前开标签 => 同一代码块的多段导出 */
    if(!/<\/code><\/pre>$/.test(src.slice(last, m.index))) idx++;
    var range = ranges[idx];
    var lang = normalizeCodeLang(range && range.codeLang);
    out += src.slice(last, m.index)
      + '<pre data-doc-type="code-block"' + m[1] + (lang ? ' class="language-' + lang + '"' : "") + ">";
    last = m.index + m[0].length;
  }
  return out + src.slice(last);
}

/**
 * 多行代码块在快照里是「同一 code 块范围下的多个段落」，逐段导出会变成多个相邻 `<pre>`，
 * 分享页/导出会出现一段段分隔的代码块。这里把它们并回一个 `<pre>`，行间用换行连接。
 */
function mergeAdjacentCodeBlocks(html){
  return String(html || "").replace(/(?:<pre data-doc-type="code-block"[^>]*><code>[\s\S]*?<\/code><\/pre>){2,}/g, function(run){
    var attrs = "", parts = [];
    var re = /<pre data-doc-type="code-block"([^>]*)><code>([\s\S]*?)<\/code><\/pre>/g;
    var m;
    while((m = re.exec(run))){
      if(!attrs) attrs = m[1];
      parts.push(m[2]);
    }
    return '<pre data-doc-type="code-block"' + attrs + "><code>" + parts.join("\n") + "</code></pre>";
  });
}

/** 快照 → HTML（已做导出预处理，可直接回导） */
export function snapshotToHtml(snapshot){
  if(!snapshot) return "";
  /* 附件图保持快照里的绝对 URL：阅读页/分享页直接渲染这段 HTML，
     相对路径在生产（应用挂在 /hourglass 下）会 404；Word 导出由后端按附件 id 识别绝对地址 */
  var html = mergeAdjacentCodeBlocks(applyCodeBlockLangs(
    docsUi().convertBodyToHtml(prepareForExport(snapshot)), snapshot));
  return promoteHeading6(applyDrawingSizes(html, snapshot), snapshot);
}

/** 快照 → 纯文本（dataStream 中去掉段落/块标记） */
export function snapshotToText(snapshot){
  var stream = snapshot && snapshot.body ? snapshot.body.dataStream : "";
  if(typeof stream !== "string") return "";
  return stream
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n+$/, "");
}

/**
 * 快照标题段落：[{ startIndex, level, text }]，level 1-6。
 * paragraphs[].startIndex 指向段落结束符（\r）本身，段落文字在「上一段结束符之后 ~ 本段结束符之前」。
 */
export function snapshotHeadings(snapshot){
  var body = snapshot && snapshot.body;
  if(!body || typeof body.dataStream !== "string") return [];
  var stream = body.dataStream;
  /* 表格单元格文字与段落同处 dataStream，取文字前把表格区间抹成空格（保留索引） */
  (body.tables || []).forEach(function(t){
    if(typeof t.startIndex !== "number" || typeof t.endIndex !== "number") return;
    stream = stream.slice(0, t.startIndex) + " ".repeat(Math.max(0, t.endIndex - t.startIndex)) + stream.slice(t.endIndex);
  });
  var paragraphs = (body.paragraphs || []).slice().sort(function(a, b){ return a.startIndex - b.startIndex; });
  var out = [];
  var prev = -1;
  paragraphs.forEach(function(p){
    var start = prev + 1;
    prev = p.startIndex;
    var named = p.paragraphStyle && p.paragraphStyle.namedStyleType;
    if(typeof named !== "number" || named < 4 || named > 9) return;
    var text = stream.slice(start, p.startIndex)
      .replace(/[\u0000-\u001f]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if(!text) return;
    out.push({ startIndex: p.startIndex, level: named - 3, text: text });
  });
  return out;
}

/** content 是否是 Univer 快照 JSON（对象或字符串均可） */
export function parseSnapshot(content){
  if(!content) return null;
  if(typeof content === "object") return content;
  try{
    var parsed = JSON.parse(content);
    return parsed && parsed.body && typeof parsed.body.dataStream === "string" ? parsed : null;
  }catch(e){
    return null;
  }
}
