/* lib/snapshot-text · 快照纯文本与静态 HTML 工具（无重依赖，阅读/历史/文本对比共用） */

function escHtml(s){
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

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

export function snapshotToText(snapshot){
  var stream = snapshot && snapshot.body ? snapshot.body.dataStream : "";
  if(typeof stream !== "string") return "";
  return stream
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n+$/, "");
}

function cellTextOf(cell){
  if(!cell) return "";
  if(cell.p && cell.p.body && typeof cell.p.body.dataStream === "string") return cell.p.body.dataStream;
  if(cell.v === undefined || cell.v === null) return "";
  if(typeof cell.v === "boolean") return cell.v ? "TRUE" : "FALSE";
  return String(cell.v);
}

export function sheetSnapshotText(snapshot){
  if(!snapshot) return "";
  var out = [];
  (snapshot.sheetOrder || []).forEach(function(sheetId){
    var ss = (snapshot.sheets || {})[sheetId];
    if(!ss) return;
    out.push(ss.name || "");
    var cellData = ss.cellData || {};
    Object.keys(cellData).forEach(function(rKey){
      var row = cellData[rKey] || {};
      var line = [];
      Object.keys(row).sort(function(a, b){ return a - b; }).forEach(function(cKey){
        var text = cellTextOf(row[cKey]);
        if(text !== "") line.push(text);
      });
      if(line.length) out.push(line.join("\t"));
    });
  });
  return out.join("\n");
}

function styleOfCell(snapshot, cell){
  if(!cell || !cell.s) return null;
  if(typeof cell.s === "object") return cell.s;
  return (snapshot.styles || {})[cell.s] || null;
}

export function sheetSnapshotToHtml(snapshot){
  if(!snapshot) return "";
  var parts = [];
  (snapshot.sheetOrder || []).forEach(function(sheetId){
    var ss = (snapshot.sheets || {})[sheetId];
    if(!ss) return;
    if(ss.hidden === 2) return;
    var cellData = ss.cellData || {};
    var covered = {}, spans = {};
    (ss.mergeData || []).forEach(function(range){
      if(!range) return;
      var sr = range.startRow, sc = range.startColumn, er = range.endRow, ec = range.endColumn;
      for(var r = sr; r <= er; r++){
        for(var c = sc; c <= ec; c++){
          if(r === sr && c === sc) continue;
          covered[r + "," + c] = true;
        }
      }
      spans[sr + "," + sc] = { rows: er - sr + 1, cols: ec - sc + 1 };
    });
    var rowKeys = Object.keys(cellData).map(Number);
    var maxRow = rowKeys.length ? Math.max.apply(null, rowKeys) : -1;
    var maxCol = -1;
    rowKeys.forEach(function(r){
      Object.keys(cellData[r] || {}).forEach(function(c){ maxCol = Math.max(maxCol, +c); });
    });
    var html = ['<table class="sheet-doc-table"><caption>' + escHtml(ss.name || "") + '</caption>'];
    for(var r = 0; r <= maxRow; r++){
      html.push("<tr>");
      for(var c = 0; c <= maxCol; c++){
        if(covered[r + "," + c]) continue;
        var cell = (cellData[r] || {})[c];
        var style = styleOfCell(snapshot, cell);
        var attrs = "";
        var span = spans[r + "," + c];
        if(span){
          if(span.rows > 1) attrs += ' rowspan="' + span.rows + '"';
          if(span.cols > 1) attrs += ' colspan="' + span.cols + '"';
        }
        var css = [];
        if(style){
          if(style.bg && style.bg.rgb) css.push("background:" + style.bg.rgb);
          if(style.cl && style.cl.rgb) css.push("color:" + style.cl.rgb);
          if(style.bl) css.push("font-weight:700");
          if(style.it) css.push("font-style:italic");
          if(style.fs) css.push("font-size:" + style.fs + "px");
          if(style.ht === 2) css.push("text-align:center");
          else if(style.ht === 3) css.push("text-align:right");
          else if(style.ht === 1) css.push("text-align:left");
        }
        if(css.length) attrs += ' style="' + css.join(";") + '"';
        html.push("<td" + attrs + ">" + escHtml(cellTextOf(cell)) + "</td>");
      }
      html.push("</tr>");
    }
    html.push("</table>");
    parts.push(html.join(""));
  });
  return parts.join("");
}

export function blankSnapshot(opts){
  opts = opts || {};
  var id = "sh1";
  return {
    id: "wb-" + Date.now().toString(36),
    name: opts.filename || "表格",
    appVersion: "1.3.0",
    locale: opts.locale || "zhCN",
    styles: {},
    sheetOrder: [id],
    sheets: (function(){
      var sheets = {};
      sheets[id] = {
        id: id,
        name: "Sheet1",
        tabColor: "",
        hidden: 0,
        freeze: { xSplit: 0, ySplit: 0, startRow: 0, startColumn: 0 },
        rowCount: 100,
        columnCount: 30,
        zoomRatio: 1,
        scrollTop: 0,
        scrollLeft: 0,
        defaultColumnWidth: 88,
        defaultRowHeight: 24,
        mergeData: [],
        cellData: {},
        rowData: {},
        columnData: {},
        rowHeader: { width: 46 },
        columnHeader: { height: 24 },
        showGridlines: 1,
        rightToLeft: 0
      };
      return sheets;
    })()
  };
}
