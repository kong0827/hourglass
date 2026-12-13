/* 表格排序 / 筛选的共用口径。
   Vditor（DOM 表格）与 Univer（画布表格）是两套模型，落地方式不同，
   但「怎么比大小、什么算命中、排序后谁在前」必须一致，所以判定放在这里。 */

/* 筛选条件：与飞书表格的等值 / 包含 / 空值三类对齐 */
export const TABLE_FILTER_OPS = [
  { k: "eq", t: "等于" },
  { k: "ne", t: "不等于" },
  { k: "contains", t: "包含" },
  { k: "notcontains", t: "不包含" },
  { k: "empty", t: "为空" },
  { k: "notempty", t: "不为空" }
];

/* 单元格内容 → 纯文本：去标签、实体还原、压空白 */
export function tablePlainText(html) {
  if (html == null) return "";
  const text = String(html)
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&amp;/gi, "&");
  return text.replace(/[\s\u00a0]+/g, " ").trim();
}

/* 比较两格文字：两边都是数字按数值比，否则按文本比（内嵌数字按大小排） */
export function tableCompareText(a, b) {
  const x = String(a == null ? "" : a).trim();
  const y = String(b == null ? "" : b).trim();
  const nx = Number(x);
  const ny = Number(y);
  const xNum = x !== "" && isFinite(nx);
  const yNum = y !== "" && isFinite(ny);
  if (xNum && yNum) return nx === ny ? 0 : (nx < ny ? -1 : 1);
  return x.localeCompare(y, "zh-Hans-CN", { numeric: true, sensitivity: "base" });
}

/* 排序后行序：texts 是每行的各列文字，返回新顺序（原行号）。
   空值恒排最后（升降序都一样），同值保持原有先后。 */
export function tableSortOrder(texts, col, dir) {
  const desc = dir === "desc";
  const order = texts.map((_, i) => i);
  order.sort((a, b) => {
    const ta = String((texts[a] && texts[a][col]) || "").trim();
    const tb = String((texts[b] && texts[b][col]) || "").trim();
    if (!ta && !tb) return a - b;
    if (!ta) return 1;
    if (!tb) return -1;
    const c = tableCompareText(ta, tb);
    return (desc ? -c : c) || (a - b);
  });
  return order;
}

/* 条件是否命中；空值类条件不看 value */
export function tableMatchText(text, op, value) {
  const t = String(text == null ? "" : text).replace(/[\s\u00a0]+/g, " ").trim();
  const v = String(value == null ? "" : value).replace(/[\s\u00a0]+/g, " ").trim();
  if (op === "eq") return t === v;
  if (op === "ne") return t !== v;
  if (op === "contains") return !!v && t.indexOf(v) >= 0;
  if (op === "notcontains") return !v || t.indexOf(v) < 0;
  if (op === "empty") return !t;
  if (op === "notempty") return !!t;
  return true;
}

/* 需要填写值的条件（等于 / 包含一类） */
export function tableFilterNeedsValue(op) {
  return op === "eq" || op === "ne" || op === "contains" || op === "notcontains";
}
