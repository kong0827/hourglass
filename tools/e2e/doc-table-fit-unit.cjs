/* fitSnapshotTables 纯函数单测：验证「默认表铺满 / 超宽收窄 / 窄而有差异保留」规则。
   函数未导出，直接从 doc-editor.js 抽取源码在 Node 里执行，避免把编辑器整体载入。 */
const fs = require("fs");
const path = require("path");

const sourcePath = path.join(__dirname, "../../frontend/js/core/doc-editor.js");
const source = fs.readFileSync(sourcePath, "utf8");
const start = source.indexOf("var DOC_TEXT_MARGIN");
const end = source.indexOf("/* 飞书式连续纸面");
if(start < 0 || end <= start) throw new Error("未找到 fitSnapshotTables 源码区间");
const code = source.slice(start, end);
const fit = new Function("DOC_PAGE_WIDTH", code + "\nreturn fitSnapshotTables;")(960);
const TARGET = 827; /* 960 − 2×(200/3) 四舍五入 */

let pass = 0, fail = 0;
const eq = (actual, expected, msg) => {
  if(JSON.stringify(actual) === JSON.stringify(expected)){ pass++; console.log("  PASS " + msg); }
  else { fail++; console.log("  FAIL " + msg + " → " + JSON.stringify(actual) + " ≠ " + JSON.stringify(expected)); }
};
const run = widths => {
  const table = {
    tableColumns: widths.map(w => ({ size: { type: 1, width: { v: w } } })),
    tableRows: [{ tableCells: widths.map(w => ({ size: { type: 1, width: { v: w } } })) }]
  };
  const snapshot = { documentStyle: { pageSize: { width: 960 } }, tableSource: { t1: table } };
  fit(snapshot);
  const cols = snapshot.tableSource.t1.tableColumns.map(c => c.size.width.v);
  const cells = snapshot.tableSource.t1.tableRows[0].tableCells.map(c => c.size.width.v);
  if(JSON.stringify(cols) !== JSON.stringify(cells)) throw new Error("列宽与单元格宽不同步");
  if(cols.some(w => !(w > 0))) throw new Error("出现非正列宽：" + JSON.stringify(cols));
  return cols;
};

console.log("fitSnapshotTables 规则单测（版心 " + TARGET + "）");
eq(run([200, 100]), [200, 100], "窄且有差异：保留原宽（Word 导入 / 手工设宽）");
eq(run([200, 200]), [413, 414], "窄且等宽：按比例铺满版心");
eq(run([100, 100]), [413, 414], "更窄的默认表同样铺满");
eq(run([600, 500]), [451, 376], "超宽有差异：收窄到版心并保留 6:5");
eq(run([500, 326]), [500, 326], "正好版心：原样保留");
eq(run([0, 0]), [413, 414], "没有列宽信息：等分铺满");
eq(run([0, 100]), [24, 803], "部分缺宽度：补齐到版心且不为负");
const cols34 = run(new Array(34).fill(10));
eq([cols34.length, cols34.reduce((a, b) => a + b, 0), Math.min(...cols34)], [34, TARGET, 24], "34 列：合计版心，最小 24");
const cols35 = run(new Array(35).fill(10));
eq([cols35.length, cols35.reduce((a, b) => a + b, 0), Math.min(...cols35)], [35, TARGET, 23], "35 列：合计版心，最小 23（不再出现负宽）");
const many = new Array(900).fill(10);
eq(run(many), many, "列数超过版心像素：保持原样，避免负宽");

console.log("\n结果：PASS " + pass + " / FAIL " + fail);
if(fail) process.exitCode = 1;
