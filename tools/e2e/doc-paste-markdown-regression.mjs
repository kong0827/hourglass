import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

/* Markdown 导入 / 复制 / 粘贴回归：
   - 纯文本 Markdown 粘贴（标题/加粗/列表/表格/代码块/引用/链接/图片）结构保留且可编辑
   - 剪贴板里夹带行内 HTML 标签的 Markdown 归一为样式 span，不落成不可编辑 HTML 块
   - 普通纯文本不误判为 Markdown
   - 简单富文本 HTML 粘贴仍可编辑、不产生 HTML 块
   - 编辑器内选区复制（text/plain + text/html）再粘贴回另一个文档保持结构与可编辑
   - HTML → Markdown（导入文件所用默认模式，不带 editableTables）仍输出可编辑 Markdown
   - 带历史 Markdown 内容的文档打开可编辑（模拟导入 .md 替换正文后的状态） */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const frontend = path.join(root, "frontend");
const evidence = path.join(root, ".tmp-paste-md-regression");
fs.mkdirSync(evidence, { recursive: true });
const profile = fs.mkdtempSync(path.join(evidence, "chrome-"));
const chrome = process.env.CHROME_BIN || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const page = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="/css/tokens.css"><link rel="stylesheet" href="/css/base.css">
<link rel="stylesheet" href="/css/views-req-docs.css">
<script src="/vendor/markdown/turndown.js"></script><script src="/vendor/markdown/turndown-plugin-gfm.js"></script>
<style>body{padding:24px;background:white}#editor{width:900px;margin:auto}</style>
</head><body><div id="editor"></div><script type="module">
import '/js/lib/gantt-shared.js';
import '/js/core/state.js';
import {htmlToMarkdownRich} from '/js/lib/doc-markdown.js';
import {openVditorDocView} from '/js/core/doc-vditor.js';
window.convert=htmlToMarkdownRich;window.openView=openVditorDocView;window.ready=true;
</script></body></html>`;
const mime = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm" };
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, "http://localhost").pathname;
  if (pathname === "/") { res.setHeader("Content-Type", "text/html; charset=utf-8"); res.end(page); return; }
  if (pathname.includes("/api/")) { res.setHeader("Content-Type", "application/json"); res.end('{"code":0,"data":[]}'); return; }
  const file = path.resolve(frontend, "." + decodeURIComponent(pathname));
  if (!file.startsWith(frontend + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
  res.setHeader("Content-Type", (mime[path.extname(file)] || "application/octet-stream") + "; charset=utf-8");
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
const proc = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile,
  "--no-first-run", "--no-default-browser-check", "--window-size=1440,1100", "--disable-background-timer-throttling",
  "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--remote-allow-origins=*"], { stdio: "ignore" });
let ws;
try {
  const activePort = path.join(profile, "DevToolsActivePort");
  for (let i = 0; i < 100 && !fs.existsSync(activePort); i++) await delay(50);
  assert.ok(fs.existsSync(activePort), "Chrome CDP ready");
  const port = fs.readFileSync(activePort, "utf8").split(/\r?\n/)[0];
  const version = await (await fetch("http://127.0.0.1:" + port + "/json/version")).json();
  ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener("open", resolve); ws.addEventListener("error", reject); });
  let seq = 0;
  const pending = new Map();
  const browserErrors = [];
  ws.addEventListener("message", event => {
    const msg = JSON.parse(event.data);
    if (msg.id) {
      const job = pending.get(msg.id);
      if (!job) return;
      pending.delete(msg.id);
      if (msg.error) job.reject(new Error(msg.error.message)); else job.resolve(msg.result);
    } else if (msg.method === "Runtime.exceptionThrown") browserErrors.push(msg.params.exceptionDetails);
  });
  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  const target = await send("Target.createTarget", { url: "about:blank" });
  const attached = await send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const sid = attached.sessionId;
  await send("Page.enable", {}, sid);
  await send("Runtime.enable", {}, sid);
  await send("Browser.grantPermissions", { origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false }, sid);
  await send("Page.navigate", { url: origin }, sid);
  await send("Page.bringToFront", {}, sid);
  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sid);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  for (let i = 0; i < 100 && !await evaluate("!!window.ready"); i++) await delay(50);
  assert.ok(await evaluate("!!window.ready"), "modules ready");
  const report = await evaluate("(" + runSuite.toString() + ")()");
  report.browserErrors = browserErrors;
  fs.writeFileSync(path.join(evidence, "result.json"), JSON.stringify(report, null, 2));
  for (const t of report.details) console.log((t.ok ? "PASS " : "FAIL ") + t.name + (t.ok ? "" : " :: " + t.detail));
  console.log("TOTAL", report.details.length, "FAILED", report.details.filter(t => !t.ok).length, "BROWSER_ERRORS", browserErrors.length);
  assert.equal(browserErrors.length, 0);
  assert.equal(report.details.filter(t => !t.ok).length, 0, "all markdown regression checks passed");
} finally {
  if (ws) ws.close();
  proc.kill();
  await new Promise(resolve => server.close(resolve));
}

async function runSuite() {
  const tick = () => new Promise(resolve => setTimeout(resolve, 30));
  async function until(predicate) {
    for (let i = 0; i < 180; i++) { if (predicate()) return true; await tick(); }
    return false;
  }
  const details = [];
  const check = (name, ok, detail) => details.push({ name, ok: !!ok, detail: detail == null ? "" : String(detail).slice(0, 300) });
  let view;
  let dirty = 0;
  async function reset(markdown = "开头锚点\n\n粘贴锚点\n") {
    if (view) view.dispose();
    view = await window.openView({ container: document.querySelector("#editor"), markdown, onDirty: () => dirty++ });
    await until(() => !!view.el.querySelector(".vditor-wysiwyg .vditor-reset"));
    await tick();
  }
  const editor = () => view.el.querySelector(".vditor-wysiwyg .vditor-reset");
  async function paste(html, plain = "") {
    const el = editor();
    const anchor = el.querySelector("p:last-child") || el.lastElementChild;
    el.focus();
    const range = document.createRange(); range.selectNodeContents(anchor); range.collapse(false);
    const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
    const dt = new DataTransfer(); if (html) dt.setData("text/html", html); dt.setData("text/plain", plain);
    const before = dirty;
    anchor.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
    await until(() => dirty > before);
    await tick(); await tick();
  }
  function findTextNode(root, needle) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n = walker.currentNode;
      if (String(n.nodeValue || "").indexOf(needle) < 0) continue;
      const p = n.parentElement;
      if (p && p.closest && p.closest(".vditor-wysiwyg__pre, [data-type=\"html-block\"]")) continue;
      return n;
    }
    return null;
  }
  async function typeAfter(needle, token) {
    const root = editor();
    const n = findTextNode(root, needle);
    if (!n) return false;
    const idx = n.nodeValue.indexOf(needle) + needle.length;
    root.focus();
    const r = document.createRange(); r.setStart(n, idx); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    document.execCommand("insertText", false, token);
    return until(() => String(view.getMarkdown() || "").indexOf(token) >= 0);
  }
  function snapshot() {
    const root = editor();
    const blocks = Array.from(root.querySelectorAll('[data-type="html-block"]'));
    const tables = Array.from(root.querySelectorAll("table"));
    const editableTables = tables.filter(t => !t.closest('[data-type="html-block"]'));
    const imgs = Array.from(root.querySelectorAll("img")).filter(i => !i.closest(".vditor-wysiwyg__pre") || i.closest(".vditor-wysiwyg__preview"));
    return {
      blocks: blocks.length,
      blockInfo: blocks.map(b => { const pv = b.querySelector(".vditor-wysiwyg__preview"); return pv ? pv.innerHTML.slice(0, 120) : ""; }),
      tables: tables.length, editableTables: editableTables.length,
      headings: root.querySelectorAll("h1,h2,h3,h4,h5,h6").length,
      lis: root.querySelectorAll("li").length,
      strongs: root.querySelectorAll("strong").length,
      quotes: root.querySelectorAll("blockquote").length,
      pres: root.querySelectorAll("pre").length,
      links: Array.from(root.querySelectorAll("a[href]")).map(a => a.getAttribute("href")),
      imgs: imgs.length, imgSrcs: imgs.map(i => i.getAttribute("src") || ""),
      saved: String(view.getMarkdown() || ""),
      text: String(root.innerText || "").replace(/\u200b/g, "").replace(/\s+/g, " ").trim()
    };
  }
  async function copyRange(first, last) {
    const root = editor();
    root.focus();
    const n1 = findTextNode(root, first);
    const n2 = findTextNode(root, last);
    if (!n1 || !n2) return { ok: false, data: { error: "text not found" } };
    const range = document.createRange();
    range.setStart(n1, 0);
    range.setEnd(n2, n2.nodeValue.length);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    await tick();
    const data = {};
    try {
      const items = await navigator.clipboard.read();
      for (const it of items) for (const t of it.types) { const blob = await it.getType(t); data[t] = await blob.text(); }
    } catch (e) { data.error = String(e && e.message || e); }
    return { ok, data };
  }

  /* A. 纯文本 Markdown 粘贴：标题/加粗/列表/表格/代码块/引用/行内代码/链接/图片 */
  const mdDoc = [
    "# 月报标题",
    "",
    "普通段落含 **加粗** 与 *斜体*、`行内代码`、[站内链接](hgdoc://demo) 与 ![示意图](https://example.com/md-pic.png)。",
    "",
    "- 无序一",
    "- 无序二",
    "",
    "1. 有序一",
    "2. 有序二",
    "",
    "> 引用一句",
    "",
    "## 二、数据表",
    "",
    "| 列A | 列B |",
    "| --- | --- |",
    "| 1 | 2 |",
    "| 3 | 4 |",
    "",
    "```js",
    "const sum = (a, b) => a + b;",
    "```"
  ].join("\n");
  await reset();
  await paste("", mdDoc);
  let s = snapshot();
  check("md plain paste has no HTML block", s.blocks === 0, JSON.stringify(s.blockInfo));
  check("md plain paste keeps headings/bold/list/quote/code", /# 月报标题/.test(s.saved) && /## 二、数据表/.test(s.saved) && /\*\*加粗\*\*/.test(s.saved) && /- 无序一/.test(s.saved) && /> 引用一句/.test(s.saved) && /```js[\s\S]*const sum/.test(s.saved), s.saved);
  check("md plain paste table is editable", s.editableTables === 1 && s.tables === 1, "tables=" + s.tables + " editable=" + s.editableTables);
  check("md plain paste renders structure", s.headings >= 2 && s.strongs >= 1 && s.lis >= 4 && s.quotes >= 1 && s.pres >= 1, `h=${s.headings} strong=${s.strongs} li=${s.lis} quote=${s.quotes} pre=${s.pres}`);
  check("md plain paste keeps link and image", s.links.includes("hgdoc://demo") && s.imgs === 1 && s.imgSrcs[0].includes("md-pic.png"), JSON.stringify({ links: s.links, imgs: s.imgSrcs }));
  check("md plain paste accepts input and persists", await typeAfter("普通段落含", " MD-EDIT") && snapshot().saved.includes("MD-EDIT"), snapshot().saved.slice(0, 240));

  /* B. 普通纯文本不误判为 Markdown */
  await reset();
  await paste("", "这是一段普通文本，没有 Markdown 结构。\n第二行 a * b 仍然只是普通文字。");
  s = snapshot();
  check("plain text not misread as markdown", s.blocks === 0 && s.headings === 0 && s.lis === 0 && s.tables === 0 && s.text.includes("a * b"), JSON.stringify({ h: s.headings, li: s.lis, t: s.tables, text: s.text }));

  /* C. 剪贴板纯 Markdown 夹带行内 HTML 标签：归一为样式 span，不成为 HTML 块 */
  await reset();
  await paste("", "# 行内标签\n\n正文含 <u>下划线</u>、<mark>高亮</mark>、<font color=\"#cf1322\">红字</font>、H<sub>2</sub>O 与 <del>删除</del>。\n");
  s = snapshot();
  check("md plain inline html stays editable", s.blocks === 0 && s.text.includes("下划线") && s.text.includes("红字") && s.text.includes("删除"), JSON.stringify({ blocks: s.blockInfo, text: s.text }));
  check("md plain inline html keeps style semantics", /color\s*:\s*#cf1322/i.test(s.saved) && /background(?:-color)?\s*:/i.test(s.saved) && (/text-decoration\s*:\s*line-through/i.test(s.saved) || /~~删除~~/.test(s.saved)) && /vertical-align\s*:\s*sub/i.test(s.saved), s.saved);
  check("md plain inline html accepts input", await typeAfter("正文含", " INLINE-EDIT") && snapshot().saved.includes("INLINE-EDIT"), snapshot().saved);

  /* D. 简单富文本 HTML 粘贴（复制渲染后内容的典型形态）仍可编辑 */
  await reset();
  await paste('<h2>富文本标题</h2><p>正文 <strong>重点</strong> 与 <em>强调</em> 见 <a href="https://example.com/doc">链接</a></p><ul><li>项一</li><li>项二</li></ul><blockquote>引用</blockquote>'
    + '<table><tbody><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></tbody></table>');
  s = snapshot();
  check("simple rich html paste has no HTML block", s.blocks === 0, JSON.stringify(s.blockInfo));
  check("simple rich html paste keeps structure", s.headings >= 1 && s.strongs >= 1 && s.lis >= 2 && s.quotes >= 1 && s.editableTables === 1 && s.links.includes("https://example.com/doc"), s.saved);
  check("simple rich html paste accepts input", await typeAfter("正文", " RICH-EDIT") && snapshot().saved.includes("RICH-EDIT"), snapshot().saved);

  /* E. HTML 里只是出现 data-src / svg 字面文本（代码）不应被误当图片/SVG 富粘贴处理 */
  await reset();
  await paste('<p>示例配置 <code>data-src="a.png"</code> 与 <code>&lt;svg&gt;</code> 仅是文本。</p>');
  s = snapshot();
  check("literal data-src text stays editable", s.blocks === 0 && s.text.includes('data-src="a.png"') && s.text.includes("<svg>") && s.text.includes("仅是文本"), JSON.stringify({ blocks: s.blockInfo, text: s.text }));

  /* F. 编辑器内复制（text/plain + text/html）再粘贴到新文档 */
  await reset();
  await paste("", "# 复制标题\n\n复制正文第一句，含 **复制加粗** 与 [复制链接](https://example.com/c)。\n\n- 复制条目一\n- 复制条目二\n");
  await typeAfter("复制正文第一句", "（已改）");
  const copied = await copyRange("复制标题", "复制条目二");
  check("copy selection returns markdown clipboard text", copied.ok && /# 复制标题/.test(copied.data["text/plain"] || "") && /\*\*复制加粗\*\*/.test(copied.data["text/plain"] || "") && /- 复制条目二/.test(copied.data["text/plain"] || ""), JSON.stringify({ ok: copied.ok, types: Object.keys(copied.data), err: copied.data.error, plain: (copied.data["text/plain"] || "").slice(0, 160) }));
  await reset("回贴锚点\n");
  await paste(copied.data["text/html"] || "", copied.data["text/plain"] || "");
  s = snapshot();
  check("copied selection pasted back stays editable", s.blocks === 0 && s.text.includes("复制标题") && s.text.includes("复制正文第一句") && s.text.includes("复制条目二") && s.links.includes("https://example.com/c"), JSON.stringify({ blocks: s.blockInfo, text: s.text, links: s.links }));
  check("copied selection keeps markdown structure", s.headings >= 1 && s.lis >= 2 && s.strongs >= 1, s.saved);
  check("copied selection accepts input", await typeAfter("复制正文第一句", " REPASTE-EDIT") && snapshot().saved.includes("REPASTE-EDIT"), snapshot().saved);

  /* G. HTML 导入 → Markdown（导入文件用的默认模式，不带 editableTables） */
  const importHtml = '<h1>导入标题</h1><p style="color:#1F2329;font-size:15px;line-height:1.7">导入正文<span style="color:#3370FF">蓝色强调</span>与<strong>加粗</strong>。</p>'
    + '<table style="border-collapse:collapse;width:520px"><colgroup><col style="width:200px"><col style="width:320px"></colgroup>'
    + '<tr><td style="border:1px solid #ddd;padding:6px">名称</td><td style="border:1px solid #ddd;padding:6px">说明</td></tr>'
    + '<tr><td style="border:1px solid #ddd;padding:6px">甲</td><td style="border:1px solid #ddd;padding:6px">第一项</td></tr></table>'
    + '<p><img src="https://example.com/import-pic.png" width="300" height="180"></p><ul><li>导入列表</li></ul>';
  const importMd = await window.convert(importHtml);
  await reset("导入前锚点\n");
  await paste(importMd);
  s = snapshot();
  check("html import md is editable without HTML block", s.blocks === 0 && s.text.includes("导入标题") && s.text.includes("导入正文") && s.text.includes("导入列表") && s.imgs === 1, JSON.stringify({ blocks: s.blockInfo, text: s.text, imgs: s.imgSrcs }));
  check("html import md keeps table/color/image", s.editableTables === 1 && /color\s*:\s*#3370FF/i.test(s.saved) && /甲/.test(s.saved) && /https:\/\/example\.com\/import-pic\.png/.test(s.saved), s.saved + " || importedMd=" + String(importMd).slice(0, 500));
  check("html import md accepts input", await typeAfter("导入正文", " IMPORT-EDIT") && snapshot().saved.includes("IMPORT-EDIT"), snapshot().saved);

  /* G2. 导入 .md 文件：走真实导入入口 view.importMarkdown 整篇替换 */
  const importedFileMd = [
    "# 导入文件标题",
    "",
    "导入正文含 **导入加粗** 与 [导入链接](https://example.com/import-link)。",
    "",
    "| 列名 | 值 |",
    "| --- | --- |",
    "| A | B |",
    "",
    '<img src="https://example.com/import-pic.png" width="300" height="180">',
    "",
    "```python",
    "print(1)",
    "```",
    "",
    "- 导入列表条目"
  ].join("\n");
  await reset("旧正文将被替换\n");
  let importOk = false;
  try { importOk = !!(await view.importMarkdown(importedFileMd)); } catch (e) { importOk = false; }
  await tick(); await tick();
  s = snapshot();
  check("view.importMarkdown replaces content and stays editable", importOk && s.blocks === 0 && s.text.includes("导入文件标题") && s.text.includes("导入正文") && !s.text.includes("旧正文将被替换"), JSON.stringify({ importOk, blocks: s.blockInfo, text: s.text }));
  /* 裸 HTML <img width> 经 Vditor Markdown 解析会归一成图片语法（HEAD 同样行为，非本次回归），这里只断言图片地址与结构保留 */
  check("view.importMarkdown keeps table/list/code/link/image", s.editableTables === 1 && s.lis >= 1 && s.pres >= 1 && s.links.includes("https://example.com/import-link") && /import-pic\.png/.test(s.saved), s.saved);
  check("view.importMarkdown content accepts input", await typeAfter("导入正文", " FILE-IMPORT-EDIT") && snapshot().saved.includes("FILE-IMPORT-EDIT"), snapshot().saved);

  /* H. 历史 Markdown 文档打开（模拟导入 .md 替换正文后的内容）保持可编辑 */
  const existingMd = "# 既有文档标题\n\n既有正文含 **既有加粗**。\n\n| 列1 | 列2 |\n| --- | --- |\n| 甲 | 乙 |\n\n```py\nprint('hi')\n```\n\n- 既有条目\n";
  await reset(existingMd);
  s = snapshot();
  check("existing markdown document opens editable", s.blocks === 0 && s.headings >= 1 && s.editableTables === 1 && s.pres >= 1 && s.lis >= 1 && s.text.includes("既有正文"), JSON.stringify({ blocks: s.blockInfo, text: s.text, saved: s.saved }));
  check("existing markdown document accepts input", await typeAfter("既有正文", " EXIST-EDIT") && snapshot().saved.includes("EXIST-EDIT"), snapshot().saved);

  return { details };
}
