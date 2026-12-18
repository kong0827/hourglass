import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

/* 粘贴 HTML 可编辑性深度回归：
   - 文本：justify / 白底透明底 / 首行缩进 / 整段高亮 / 列表 / 标题都应直接可编辑
   - 图片：居中 / 右对齐图片、懒加载 data-src、data:image、表格内图片都可编辑并保留元数据
   - 图标：内联 SVG、data:image/svg+xml 栅格化成 PNG 走附件上传，表情与 iconfont 文本保留
   - 组合：企微 / 公众号整篇正文、带图表格：无多余 HTML 块，输入能落库
   - 有意保留的 HTML 块边界：居中/右对齐文字、带底色内边距的提示块、flex 分栏、彩色提示块内表格 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const frontend = path.join(root, "frontend");
const evidence = path.join(root, ".tmp-paste-editability-deep");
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
  const image = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }, sid);
  fs.writeFileSync(path.join(evidence, "editor.png"), Buffer.from(image.data, "base64"));
  for (const t of report.details) console.log((t.ok ? "PASS " : "FAIL ") + t.name + (t.ok ? "" : " :: " + t.detail));
  console.log("TOTAL", report.details.length, "FAILED", report.details.filter(t => !t.ok).length, "BROWSER_ERRORS", browserErrors.length);
  assert.equal(browserErrors.length, 0);
  assert.equal(report.details.filter(t => !t.ok).length, 0, "all editability checks passed");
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
  const wecomTd = "border:1px solid #E5E6EB;padding:8px 12px;";
  const grid = '<table style="border-collapse:collapse;width:600px"><colgroup><col style="width:120px"><col style="width:180px"><col style="width:300px"></colgroup><tbody>'
    + '<tr><td style="' + wecomTd + ';background-color:#F2F3F5"><p style="margin:0;font-weight:bold">区域</p></td><td style="' + wecomTd + '">控件</td><td style="' + wecomTd + '">说明</td></tr>'
    + '<tr><td style="' + wecomTd + '"><p style="margin:0;color:#cf1322">客户信息</p></td><td style="' + wecomTd + '"><strong>文本框</strong></td><td style="' + wecomTd + '">第一行 | 值</td></tr>'
    + '</tbody></table>';
  const img = "https://example.com/pic.png";
  const png1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const svgInline = '<p>状态：<svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="#00B96B"/></svg> 已完成</p>';
  const svgOnly = '<p><svg width="18" height="18"><rect width="18" height="18" fill="#3370FF"/></svg></p>';
  const svgDataUrl = "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="8" fill="#D92D20"/></svg>');
  const wecomArticle = '<style>.doc{font-size:14px;color:#10141A}.wrap{background:#fff;min-height:700px;padding-top:680px;margin-top:120px}</style><div class="doc"><div style="background-color:rgb(255, 255, 255);text-align:justify;padding:8px 0">'
    + '<h3>2.5.3 客户信息</h3><p>说明段落，含<span style="color:#3370FF">蓝色文字</span>与<strong>加粗</strong>。</p>'
    + '<p style="text-align:center"><img src="' + img + '" width="360" height="200"></p>'
    + '<p>状态：<img src="https://example.com/emoji-check.png" width="18" height="18"> 已完成</p>'
    + '<ul><li>清单条目一</li><li>清单条目二</li></ul>'
    + '<div class="wrap">' + grid + '</div>'
    + '<p>表格后的说明文字</p></div></div>';
  const wechatArticle = '<div id="js_content"><section style="text-align:justify"><h2 style="text-align:center">公众号标题</h2>'
    + '<p style="text-align:center"><img data-src="' + img + '" width="400"></p>'
    + '<section style="text-align:center"><img src="' + img + '" width="360"></section>'
    + '<p><span style="color:rgb(0,122,255)">蓝色正文</span>普通文字<img src="https://example.com/emoji-check.png" width="18"></p>'
    + '<p>结尾段落</p></section></div>';
  const tableImageCell = '<div style="text-align:justify"><table style="border-collapse:collapse;width:500px"><colgroup><col style="width:200px"><col style="width:300px"></colgroup>'
    + '<tr><td style="border:1px solid #ddd;padding:8px">图示</td><td style="border:1px solid #ddd;padding:8px"><img src="' + img + '" width="120" height="80"></td></tr>'
    + '<tr><td style="border:1px solid #ddd;padding:8px">说明</td><td style="border:1px solid #ddd;padding:8px">单元格文字与<span style="color:#cf1322">红字</span></td></tr></table>'
    + '<p>表格后的正文</p></div>';

  const details = [];
  const check = (name, ok, detail) => details.push({ name, ok: !!ok, detail: detail == null ? "" : String(detail).slice(0, 300) });
  const uploads = [];
  let uploadSeq = 0;
  async function mockUpload(file) {
    uploadSeq += 1;
    uploads.push({ name: file.name, type: file.type, size: file.size });
    return { url: "https://example.com/uploads/uploaded-" + uploadSeq + "." + ((file.name || "x.png").split(".").pop() || "png"), name: file.name };
  }
  let view;
  let dirty = 0;
  async function reset(markdown = "开头锚点\n\n粘贴锚点\n") {
    if (view) view.dispose();
    view = await window.openView({ container: document.querySelector("#editor"), markdown, onDirty: () => dirty++, onUpload: mockUpload });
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
      if (p && p.closest && p.closest('.vditor-wysiwyg__pre, [data-type="html-block"]')) continue;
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
    const blockInfo = blocks.map(b => {
      const pv = b.querySelector(".vditor-wysiwyg__preview");
      return { text: pv ? pv.innerText.slice(0, 40) : "", html: pv ? pv.innerHTML.slice(0, 300) : "" };
    });
    const tables = Array.from(root.querySelectorAll("table"));
    const editableTables = tables.filter(t => !t.closest('[data-type="html-block"]'));
    const imgs = Array.from(root.querySelectorAll("img")).filter(i => !i.closest(".vditor-wysiwyg__pre") || i.closest(".vditor-wysiwyg__preview"));
    let meta = [];
    try { meta = view.getImageMeta ? view.getImageMeta() : []; } catch (e) { meta = []; }
    return {
      blocks: blocks.length, blockInfo,
      tables: tables.length, editableTables: editableTables.length,
      imgs: imgs.length, imgSrcs: imgs.map(i => i.getAttribute("src") || ""),
      meta, saved: String(view.getMarkdown() || ""),
      text: String(root.innerText || "").replace(/\u200b/g, "").replace(/\s+/g, " ").trim()
    };
  }
  const hasMeta = (snap, pred) => (snap.meta || []).some(m => pred(m));
  const previewStyle = (root, token) => {
    const prev = Array.from(root.querySelectorAll(".vditor-wysiwyg__preview")).find(p => (p.innerText || "").indexOf(token) >= 0);
    const el = prev ? (prev.firstElementChild || prev) : null;
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { align: cs.textAlign, bg: cs.backgroundColor, paddingLeft: cs.paddingLeft, display: cs.display, html: prev.innerHTML.slice(0, 200) };
  };
  const blockAlignOf = (root, token) => {
    if (!token) return "";
    const els = Array.from(root.querySelectorAll("h1,h2,h3,h4,h5,h6,p,li,blockquote,td,th"))
      .filter(x => (x.innerText || "").indexOf(token) >= 0);
    if (!els.length) return "";
    const deepest = els.filter(x => !els.some(y => y !== x && x.contains(y)));
    const el = deepest[0] || els[els.length - 1];
    return el ? getComputedStyle(el).textAlign : "";
  };

  /* ---------- 1. 文本可编辑 ---------- */
  await reset();
  await paste('<p style="text-align:justify">两端对齐正文，包含中文标点和 English words。</p>');
  let s = snapshot();
  check("justify paragraph has no HTML block", s.blocks === 0, JSON.stringify(s.blockInfo));
  check("justify paragraph text is editable and saved", await typeAfter("English words", " JUSTIFY-EDIT") && snapshot().saved.includes("JUSTIFY-EDIT"), snapshot().saved.slice(0, 200));

  await reset();
  await paste('<div style="text-align:justify"><h3>标题</h3><p>第一段<span style="color:#cf1322">红字</span></p><ul><li>条目一</li><li>条目二</li></ul><blockquote>引用一句</blockquote></div>');
  s = snapshot();
  check("justify wrapper stays editable", s.blocks === 0, JSON.stringify(s.blockInfo));
  check("justify wrapper keeps heading/list/quote/color", s.saved.includes("### 标题") && s.saved.includes("color:#cf1322") && s.saved.includes("- 条目一") && s.saved.includes("> 引用一句"), s.saved);
  check("justify wrapper paragraph accepts input", await typeAfter("第一段", " WRAP-EDIT") && snapshot().saved.includes("WRAP-EDIT"), snapshot().saved);

  await reset();
  await paste('<div style="background-color:#ffffff"><h3>白底容器标题</h3><p style="background-color:white">白底段落</p><p style="background-color:transparent">透明底段落</p></div>');
  s = snapshot();
  check("neutral background wrapper is editable", s.blocks === 0, JSON.stringify(s.blockInfo));
  check("neutral background is stripped from markdown", !/background-color\s*:\s*(?:white|#fff(?:fff)?|transparent|rgba\(255,\s*255,\s*255,\s*1\))/i.test(s.saved), s.saved);
  check("neutral background paragraph accepts input", await typeAfter("白底段落", " WHITE-EDIT") && snapshot().saved.includes("WHITE-EDIT"), snapshot().saved);

  await reset();
  await paste('<p style="text-indent:2em">首行缩进两字正文</p>');
  s = snapshot();
  check("text-indent paragraph is editable", s.blocks === 0 && s.saved.includes("首行缩进两字正文"), JSON.stringify(s.blockInfo));
  check("text-indent paragraph accepts input", await typeAfter("首行缩进两字正文", " INDENT-EDIT") && snapshot().saved.includes("INDENT-EDIT"), snapshot().saved);

  await reset();
  await paste('<p style="background-color:#FEF0C7">整段黄底</p>');
  s = snapshot();
  check("highlight paragraph is editable with highlight span", s.blocks === 0 && /background-color:#FEF0C7/i.test(s.saved), s.saved);
  check("highlight paragraph input keeps highlight", await typeAfter("整段黄底", " HL-EDIT") && /background-color:#FEF0C7/i.test(snapshot().saved) && snapshot().saved.includes("HL-EDIT"), snapshot().saved);

  await reset();
  await paste('<ul style="text-align:justify"><li style="text-align:justify">清单条目一</li></ul><h3 style="text-align:justify">被 justify 的标题</h3>');
  s = snapshot();
  check("justify list and heading are editable", s.blocks === 0 && s.saved.includes("- 清单条目一") && s.saved.includes("### 被 justify 的标题"), s.saved + " | " + JSON.stringify(s.blockInfo));
  check("justify heading accepts input", await typeAfter("被 justify 的标题", " HEAD-EDIT") && snapshot().saved.includes("HEAD-EDIT"), snapshot().saved);

  /* 有意保留的只读 HTML 块边界 */
  await reset();
  await paste('<h2 style="text-align:center">居中标题</h2><p align="center">居中小字说明</p>');
  s = snapshot();
  check("centered text stays HTML block with centered layout", s.blocks === 2 && blockAlignOf(editor(), "居中标题") === "center" && blockAlignOf(editor(), "居中小字说明") === "center", JSON.stringify(s.blockInfo));
  check("centered text preview keeps content", s.saved.includes("居中标题") && s.saved.includes("text-align:center"), s.saved);

  await reset();
  await paste('<div style="background-color:#F0F4FF;border-left:4px solid #3370FF;padding:10px 14px">提示块内容</div>');
  s = snapshot();
  const calloutStyle = previewStyle(editor(), "提示块内容");
  check("colored callout remains layout HTML block", s.blocks === 1 && !!calloutStyle && calloutStyle.bg !== "rgba(0, 0, 0, 0)" && calloutStyle.paddingLeft === "14px", JSON.stringify(calloutStyle));
  check("colored callout keeps styles in saved markdown", /background-color:#F0F4FF/i.test(s.saved) && /padding:10px 14px/i.test(s.saved), s.saved);

  await reset();
  await paste('<div style="display:flex"><div>左栏</div><div>右栏</div></div>');
  s = snapshot();
  const flexStyle = previewStyle(editor(), "左栏");
  check("flex columns remain layout HTML block", s.blocks === 1 && !!flexStyle && flexStyle.display === "flex", JSON.stringify(flexStyle));
  check("flex columns layout survives save", /display\s*:\s*flex/i.test(s.saved), s.saved);

  await reset();
  await paste('<div style="background-color:#F0F4FF;padding:12px 14px"><p>提示块内段落</p>' + grid + '</div>');
  s = snapshot();
  check("callout with table remains HTML block", s.blocks === 1 && s.editableTables === 0 && s.saved.includes("提示块内段落"), JSON.stringify(s.blockInfo));

  /* ---------- 2. 图片 ---------- */
  await reset();
  await paste('<p style="text-align:center"><img src="' + img + '" width="360"></p>');
  s = snapshot();
  check("centered image paragraph is editable", s.blocks === 0 && s.imgs === 1, JSON.stringify(s.blockInfo));
  check("centered image keeps width and center metadata", hasMeta(s, m => m.width === 360 && m.align === "center" && String(m.key).includes("pic.png")), JSON.stringify(s.meta));
  const persistedCentered = '<img src="' + img + '" alt="" width="360" align="center">\n';
  await reset(persistedCentered);
  s = snapshot();
  check("saved centered image reopens editable and centered", s.blocks === 0 && s.imgs === 1 && hasMeta(s, m => m.width === 360 && m.align === "center"), JSON.stringify({ meta: s.meta, img: s.imgSrcs }));
  {
    const root = editor();
    const im = root.querySelector("img");
    const holder = im ? (im.closest("p,div") || im.parentElement) : null;
    check("saved centered image renders with center alignment", !!holder && getComputedStyle(holder).textAlign === "center" && String(im.getAttribute("width") || "") === "360", holder ? getComputedStyle(holder).textAlign + " w=" + im.getAttribute("width") : "no img");
  }

  await reset();
  await paste('<div style="text-align:center"><img src="' + img + '"></div>');
  s = snapshot();
  check("centered image div is editable with center metadata", s.blocks === 0 && s.imgs === 1 && hasMeta(s, m => m.align === "center"), JSON.stringify({ blocks: s.blockInfo, meta: s.meta }));

  await reset();
  await paste('<div style="text-align:center;background-color:#fff"><img src="' + img + '" width="360" height="200"></div>');
  s = snapshot();
  check("centered image on white background is editable", s.blocks === 0 && s.imgs === 1 && hasMeta(s, m => m.align === "center" && m.width === 360), JSON.stringify({ blocks: s.blockInfo, meta: s.meta }));

  await reset();
  await paste('<img data-src="' + img + '" alt="懒加载图">');
  s = snapshot();
  check("lazy data-src image becomes editable markdown image", s.blocks === 0 && s.imgs === 1 && s.imgSrcs[0] === img && s.saved.includes("![懒加载图](" + img + ")"), JSON.stringify({ srcs: s.imgSrcs, saved: s.saved }));

  await reset();
  const uploadsBefore = uploadSeq;
  await paste('<p><img src="' + png1 + '" width="80" height="80"></p>');
  s = snapshot();
  check("data:image uploads to attachment and stays editable", uploadSeq === uploadsBefore + 1 && s.blocks === 0 && s.imgs === 1 && /^https:\/\/example\.com\/uploads\//.test(s.imgSrcs[0]) && !s.saved.includes("data:image"), JSON.stringify({ srcs: s.imgSrcs, saved: s.saved, uploads }));
  check("uploaded data:image keeps width metadata", hasMeta(s, m => m.width === 80 && /uploads\//.test(String(m.key))), JSON.stringify(s.meta));

  await reset();
  await paste('<p>图示：<img src="' + img + '" width="24" height="24"> 图标后文字</p>');
  s = snapshot();
  check("inline image with text stays editable", s.blocks === 0 && s.imgs === 1 && s.saved.includes("图示：") && s.saved.includes("图标后文字"), JSON.stringify({ blocks: s.blockInfo, saved: s.saved }));
  check("inline image paragraph accepts input", await typeAfter("图标后文字", " INLINE-EDIT") && snapshot().saved.includes("INLINE-EDIT"), snapshot().saved);

  await reset();
  await paste(tableImageCell);
  s = snapshot();
  check("table with image cell becomes editable pipe table", s.blocks === 0 && s.editableTables === 1 && s.tables === 1 && s.imgs === 1, JSON.stringify({ tables: s.tables, editable: s.editableTables, blocks: s.blockInfo }));
  check("table image cell keeps cols metadata and red span", s.saved.includes('"cols":[200,300]') && s.saved.includes("color:#cf1322") && s.saved.includes("表格后的正文"), s.saved);
  check("table cell image keeps width metadata", hasMeta(s, m => m.width === 120), JSON.stringify(s.meta));

  /* ---------- 3. 图标 ---------- */
  const svgMd = await window.convert(svgInline, { editableTables: true });
  check("inline SVG converts to rasterized PNG data URL", /data:image\/png;base64/i.test(svgMd), svgMd.slice(0, 200));
  await reset();
  const uploadsBeforeSvg = uploadSeq;
  await paste(svgInline);
  s = snapshot();
  check("inline SVG icon uploads and stays editable", uploadSeq === uploadsBeforeSvg + 1 && s.blocks === 0 && s.imgs === 1 && /^https:\/\/example\.com\/uploads\//.test(s.imgSrcs[0]) && !s.saved.includes("data:image") && !s.saved.includes("<svg"), JSON.stringify({ srcs: s.imgSrcs, saved: s.saved }));
  check("inline SVG upload is a PNG file", uploads.length > 0 && uploads[uploads.length - 1].type === "image/png" && uploads[uploads.length - 1].size > 0, JSON.stringify(uploads[uploads.length - 1]));
  check("text around inline SVG icon is editable", s.text.includes("状态：") && s.text.includes("已完成") && await typeAfter("已完成", " SVG-EDIT") && snapshot().saved.includes("SVG-EDIT"), snapshot().saved);

  await reset();
  await paste(svgOnly);
  s = snapshot();
  check("standalone SVG icon is an editable image with width metadata", s.blocks === 0 && s.imgs === 1 && /^https:\/\/example\.com\/uploads\//.test(s.imgSrcs[0]) && hasMeta(s, m => m.width === 18), JSON.stringify({ srcs: s.imgSrcs, meta: s.meta }));

  await reset();
  await paste('<p><img src="' + svgDataUrl + '" alt="svg图标"></p>');
  s = snapshot();
  check("data:image/svg+xml image rasterizes and uploads", s.blocks === 0 && s.imgs === 1 && /^https:\/\/example\.com\/uploads\//.test(s.imgSrcs[0]) && !s.saved.includes("svg+xml"), JSON.stringify({ srcs: s.imgSrcs, saved: s.saved }));

  await reset();
  await paste('<p>结论：✅ 通过 ❌ 失败 ⚠️ 注意 <i class="iconfont icon-check" style="color:#00B96B"></i> 可用 <span style="font-family:iconfont;color:#3370FF">&#xe600;</span> 图标</p>');
  s = snapshot();
  check("unicode emoji and iconfont text stay editable", s.blocks === 0 && s.saved.includes("✅") && s.saved.includes("❌") && s.saved.includes("⚠️") && s.saved.includes("可用") && /color:#3370FF/i.test(s.saved), JSON.stringify({ saved: s.saved, blocks: s.blockInfo }));
  check("emoji/iconfont paragraph accepts input", await typeAfter("通过", " ICON-EDIT") && snapshot().saved.includes("ICON-EDIT"), snapshot().saved);

  /* ---------- 4. 组合 ---------- */
  await reset();
  const uploadsBeforeWecom = uploadSeq;
  await paste(wecomArticle);
  s = snapshot();
  check("WeCom article has no HTML blocks", s.blocks === 0, JSON.stringify(s.blockInfo));
  check("WeCom article keeps editable table with cols", s.editableTables === 1 && s.saved.includes('"cols":[120,180,300]') && s.saved.includes("客户信息"), s.saved.slice(0, 400));
  check("WeCom article keeps colors and centered image metadata", s.saved.includes("#3370FF") && s.saved.includes("color:#cf1322") && hasMeta(s, m => m.align === "center" && m.width === 360), JSON.stringify(s.meta));
  check("WeCom article body accepts input", await typeAfter("表格后的说明文字", " WECOM-EDIT") && snapshot().saved.includes("WECOM-EDIT"), snapshot().saved);
  check("WeCom article loaded 2 images and no uploads", s.imgs === 2 && uploadSeq === uploadsBeforeWecom, JSON.stringify({ imgs: s.imgSrcs, uploads }));

  await reset();
  await paste(wechatArticle);
  s = snapshot();
  check("WeChat article only locks centered heading", s.blocks === 1 && s.blockInfo[0].text.includes("公众号标题") && blockAlignOf(editor(), "公众号标题") === "center", JSON.stringify(s.blockInfo));
  check("WeChat article lazy image and body are editable", s.imgs === 3 && s.imgSrcs.filter(x => x === img).length === 2 && s.saved.includes("蓝色正文") && s.saved.includes("结尾段落") && !s.saved.includes("data-src"), s.saved);
  check("WeChat article keeps centered image metadata", hasMeta(s, m => m.align === "center" && m.width === 400) && hasMeta(s, m => m.align === "center" && m.width === 360), JSON.stringify(s.meta));
  check("WeChat article ending paragraph accepts input", await typeAfter("结尾段落", " WECHAT-EDIT") && snapshot().saved.includes("WECHAT-EDIT"), snapshot().saved);

  await reset();
  await paste(tableImageCell);
  s = snapshot();
  const typed = await typeAfter("表格后的正文", " COMBO-EDIT");
  s = snapshot();
  check("table+image combo accepts trailing paragraph input", typed && s.saved.includes("COMBO-EDIT") && s.saved.includes('"cols":[200,300]'), s.saved);

  return { details };
}
