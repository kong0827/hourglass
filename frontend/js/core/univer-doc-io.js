/* core/univer-doc-io · Univer 文档快照与 HTML / 纯文本互转（调用前需 core/doc-editor.js 的 ensureVendor 已就绪） */

function docsUi(){
  return window.UniverDocsUi;
}

/**
 * Univer 剪贴板解析的两处已知缺陷：
 * 1) `<em>` 被映射成粗体（vendor 把 em 和 strong/b 归在同一分支），改成等价的 `<i>`；
 * 2) 导出生成的 `p.UniverHeading[aria-level]` 不被识别为标题，还原成 `<hN>`。
 */
function normalizeHtmlForUniver(html){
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
    return root.innerHTML;
  }catch(e){
    return html;
  }
}

var HG_BLOCK_SELECTOR = "p,h1,h2,h3,h4,h5,h6,li";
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
    for(var j = cursor; j < slots.length; j++){
      var slot = slots[j];
      if(slot.used || slot.inTable || slot.text !== text) continue;
      slot.used = true;
      cursor = j + 1;
      var style = slot.p.paragraphStyle || (slot.p.paragraphStyle = {});
      if(align) style.horizontalAlign = align;
      if(headingLevel === 6 && style.namedStyleType == null) style.namedStyleType = 9;
      break;
    }
  }
}

/** HTML → Univer 文档数据（导入路径；unitId 必须与随后创建文档的 id 一致，图片 drawings 依赖它） */
export function htmlToSnapshot(html, unitId){
  var normalized = normalizeHtmlForUniver(html || "");
  var snapshot = docsUi().convertClipboardHtmlToDocumentData(normalized, unitId);
  applyBlockAlignment(snapshot, normalized);
  return snapshot;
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
 * 官方 convertBodyToHtml 的两处丢字需要导出前修补（spike 实测结论）：
 * 1) 表格后紧跟的段落被并入表格节点，段落文字被丢弃 → 补一个空段落占位；
 * 2) 没有任何 textRun 相交的段落整段丢字 → 用空样式 run 补齐覆盖区间。
 */
export function prepareForExport(snapshot){
  var doc = structuredClone(snapshot);
  var body = doc.body;
  if(!body || typeof body.dataStream !== "string") return doc;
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

/** 快照 → HTML（已做导出预处理，可直接回导） */
export function snapshotToHtml(snapshot){
  if(!snapshot) return "";
  /* 附件图保持快照里的绝对 URL：阅读页/分享页直接渲染这段 HTML，
     相对路径在生产（应用挂在 /hourglass 下）会 404；Word 导出由后端按附件 id 识别绝对地址 */
  var html = docsUi().convertBodyToHtml(prepareForExport(snapshot));
  return promoteHeading6(applyDrawingSizes(html, snapshot), snapshot);
}

/** 快照 → 纯文本（dataStream 中去掉段落/块标记） */
export function snapshotToText(snapshot){
  var stream = snapshot && snapshot.body ? snapshot.body.dataStream : "";
  if(typeof stream !== "string") return "";
  return stream
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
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
