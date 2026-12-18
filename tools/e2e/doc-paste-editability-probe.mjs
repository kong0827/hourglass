import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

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
  if (!await evaluate("!!window.ready")) console.log("BOOT_ERRORS", JSON.stringify(browserErrors));
  assert.ok(await evaluate("!!window.ready"), "modules ready");
  const report = await evaluate("(" + runProbe.toString() + ")()");
  report.browserErrors = browserErrors;
  fs.writeFileSync(path.join(evidence, "probe.json"), JSON.stringify(report, null, 2));
  const image = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }, sid);
  fs.writeFileSync(path.join(evidence, "editor.png"), Buffer.from(image.data, "base64"));
  for (const row of report.rows) {
    console.log((row.htmlBlocks ? "HTML_BLOCK " : "editable   ") + row.name + "  ::  " + row.summary);
  }
  console.log("TOTAL", report.rows.length, "BROWSER_ERRORS", browserErrors.length);
  assert.equal(browserErrors.length, 0);
} finally {
  if (ws) ws.close();
  proc.kill();
  await new Promise(resolve => server.close(resolve));
}

async function runProbe() {
  const tick = () => new Promise(resolve => setTimeout(resolve, 30));
  async function until(predicate) {
    for (let i = 0; i < 150; i++) { if (predicate()) return true; await tick(); }
    return false;
  }
  const wecomTd = "border:1px solid #E5E6EB;padding:8px 12px;";
  const grid = '<table style="border-collapse:collapse;width:600px"><colgroup><col style="width:120px"><col style="width:180px"><col style="width:300px"></colgroup><tbody>'
    + '<tr><td style="' + wecomTd + ';background-color:#F2F3F5"><p style="margin:0;font-weight:bold">区域</p></td><td style="' + wecomTd + '">控件</td><td style="' + wecomTd + '">说明</td></tr>'
    + '<tr><td style="' + wecomTd + '"><p style="margin:0;color:#cf1322">客户信息</p></td><td style="' + wecomTd + '"><strong>文本框</strong></td><td style="' + wecomTd + '">第一行 | 值</td></tr>'
    + '</tbody></table>';
  const img = 'https://example.com/pic.png';
  const png1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const cases = [
    { name: "text_plain", html: "<p>普通文本段落</p>" },
    { name: "text_justify", html: '<p style="text-align:justify">两端对齐正文，包含中文标点和 English words。</p>' },
    { name: "text_justify_wrapper", html: '<div style="text-align:justify"><h3>标题</h3><p>第一段<span style="color:#cf1322">红字</span></p><ul><li>条目一</li><li>条目二</li></ul><blockquote>引用一句</blockquote></div>' },
    { name: "text_white_bg_wrapper", html: '<div style="background-color:#ffffff"><h3>白底容器标题</h3><p style="background-color:white">白底段落</p><p style="background-color:transparent">透明底段落</p></div>' },
    { name: "text_indent", html: '<p style="text-indent:2em">首行缩进两字正文</p>' },
    { name: "text_center", html: '<h2 style="text-align:center">居中标题</h2><p align="center">居中小字说明</p>' },
    { name: "text_color_para", html: '<p style="color:#1F2329;font-size:15px;line-height:1.7;letter-spacing:0.5px">带颜色字号行高的正文<strong>加粗</strong><em>斜体</em></p>' },
    { name: "text_underline_mark_font", html: '<p><u>下划线</u><mark>高亮</mark><font color="#ff0000" face="宋体" size="4">旧字体标签</font></p>' },
    { name: "text_section_wrapper", html: '<section style="font-size:15px;color:#333"><p>section 包裹段落一</p><p>段落二</p></section>' },
    { name: "text_flex_card", html: '<div style="display:flex"><div>左栏</div><div>右栏</div></div>' },
    { name: "text_callout", html: '<div style="background-color:#F0F4FF;border-left:4px solid #3370FF;padding:10px 14px">提示块内容</div>' },
    { name: "text_highlight_para", html: '<p style="background-color:#FEF0C7">整段黄底</p>' },
    { name: "text_justify_list", html: '<ul style="text-align:justify"><li style="text-align:justify">清单条目一</li></ul>' },
    { name: "text_heading_justify", html: '<h3 style="text-align:justify">被 justify 的标题</h3>' },
    { name: "image_standalone", html: '<p><img src="' + img + '" width="320" height="180"></p>' },
    { name: "image_standalone_style", html: '<p><img src="' + img + '" style="width:240px;height:auto"></p>' },
    { name: "image_inline_text", html: '<p>图示：<img src="' + img + '" width="24" height="24"> 图标后文字</p>' },
    { name: "image_center_p", html: '<p style="text-align:center"><img src="' + img + '" width="360"></p>' },
    { name: "image_center_div", html: '<div style="text-align:center"><img src="' + img + '"></div>' },
    { name: "image_center_div_sized", html: '<div style="text-align:center;background-color:#fff"><img src="' + img + '" width="360" height="200"></div>' },
    { name: "image_link", html: '<p><a href="https://example.com/page"><img src="' + img + '" width="280"></a></p>' },
    { name: "image_pair", html: '<p><img src="' + img + '"><img src="https://example.com/pic2.png"></p>' },
    { name: "image_data", html: '<p><img src="' + png1 + '" width="80" height="80"></p>' },
    { name: "image_data_src", html: '<img data-src="' + img + '" alt="懒加载图">' },
    { name: "image_figure", html: '<figure><img src="' + img + '" width="300"><figcaption>图 1 说明</figcaption></figure>' },
    { name: "image_percent", html: '<p><img src="' + img + '" style="width:50%"></p>' },
    { name: "icon_svg_inline", html: '<p>状态：<svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="#00B96B"/></svg> 已完成</p>' },
    { name: "icon_svg_only", html: '<p><svg width="18" height="18"><rect width="18" height="18" fill="#3370FF"/></svg></p>' },
    { name: "icon_emoji_unicode", html: '<p>结论：✅ 通过 ❌ 失败 ⚠️ 注意</p>' },
    { name: "icon_emoji_img", html: '<p><img alt="✅" src="https://example.com/emoji-check.png" width="18" height="18" class="emoji"> 已完成</p>' },
    { name: "icon_iconfont", html: '<p><i class="iconfont icon-check" style="color:#00B96B"></i> 可用 <span style="font-family:iconfont;color:#3370FF">&#xe600;</span> 图标</p>' },
    { name: "icon_img_sized", html: '<p><img src="https://example.com/icon.png" width="16" height="16"> 标签文字</p>' },
    { name: "combo_wecom_article", html: '<style>.doc{font-size:14px;color:#10141A}.wrap{background:#fff;min-height:700px;padding-top:680px;margin-top:120px}</style><div class="doc"><div style="background-color:rgb(255, 255, 255);text-align:justify;padding:8px 0">'
      + '<h3>2.5.3 客户信息</h3><p>说明段落，含<span style="color:#3370FF">蓝色文字</span>与<strong>加粗</strong>。</p>'
      + '<p style="text-align:center"><img src="' + img + '" width="360" height="200"></p>'
      + '<p>状态：<img src="https://example.com/emoji-check.png" width="18" height="18"> 已完成</p>'
      + '<ul><li>清单条目一</li><li>清单条目二</li></ul>'
      + '<div class="wrap">' + grid + '</div>'
      + '<p>表格后的说明文字</p></div></div>' },
    { name: "combo_wechat_article", html: '<div id="js_content"><section style="text-align:justify"><h2 style="text-align:center">公众号标题</h2>'
      + '<p style="text-align:center"><img data-src="' + img + '" width="400"></p>'
      + '<section style="text-align:center"><img src="' + img + '" width="360"></section>'
      + '<p><span style="color:rgb(0,122,255)">蓝色正文</span>普通文字<img src="https://example.com/emoji-check.png" width="18"></p>'
      + '<p>结尾段落</p></section></div>' },
    { name: "combo_table_image_cell", html: '<div style="text-align:justify"><table style="border-collapse:collapse;width:500px"><colgroup><col style="width:200px"><col style="width:300px"></colgroup>'
      + '<tr><td style="border:1px solid #ddd;padding:8px">图示</td><td style="border:1px solid #ddd;padding:8px"><img src="' + img + '" width="120" height="80"></td></tr>'
      + '<tr><td style="border:1px solid #ddd;padding:8px">说明</td><td style="border:1px solid #ddd;padding:8px">单元格文字与<span style="color:#cf1322">红字</span></td></tr></table>'
      + '<p>表格后的正文</p></div>' },
    { name: "combo_callout_table", html: '<div style="background-color:#F0F4FF;padding:12px 14px"><p>提示块内段落</p>' + grid + '</div>' },
  ];
  let view;
  let dirty = 0;
  async function reset(markdown = '开头锚点\n\n粘贴锚点\n') {
    if (view) view.dispose();
    view = await window.openView({ container: document.querySelector('#editor'), markdown, onDirty: () => dirty++ });
    await until(() => !!view.el.querySelector('.vditor-wysiwyg .vditor-reset'));
    await tick();
  }
  const editor = () => view.el.querySelector('.vditor-wysiwyg .vditor-reset');
  async function paste(html, plain = '') {
    const el = editor();
    const anchor = el.querySelector('p:last-child');
    el.focus();
    const range = document.createRange(); range.selectNodeContents(anchor); range.collapse(false);
    const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
    const dt = new DataTransfer(); if (html) dt.setData('text/html', html); dt.setData('text/plain', plain);
    const before = dirty;
    anchor.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
    await until(() => dirty > before);
    await tick();
  }
  const rows = [];
  for (const item of cases) {
    const md = await window.convert(item.html, { editableTables: true });
    let err = "";
    try { await reset(); await paste(item.html, ""); } catch (e) { err = String(e && e.message || e); }
    const root = editor();
    const blocks = Array.from(root.querySelectorAll('[data-type="html-block"]'));
    const blockDesc = blocks.map(b => {
      const prev = b.querySelector(".vditor-wysiwyg__preview");
      const inner = prev ? prev.innerHTML : "";
      const tag = (inner.match(/^<([a-z0-9]+)/i) || [])[1] || "";
      return tag.toUpperCase() + ":" + (prev ? prev.innerText.slice(0, 26).replace(/\s+/g, " ") : "");
    }).join(" | ");
    const tables = Array.from(root.querySelectorAll("table"));
    const editableTables = tables.filter(t => !t.closest('[data-type="html-block"]'));
    const imgs = Array.from(root.querySelectorAll("img"));
    const text = root.innerText.replace(/\u200b/g, "").replace(/\s+/g, " ").trim();
    rows.push({
      name: item.name,
      markdown: md,
      saved: view ? view.getMarkdown() : "",
      htmlBlocks: blocks.length,
      blockDesc,
      editableTables: editableTables.length,
      allTables: tables.length,
      images: imgs.length,
      imageSrcs: imgs.map(i => (i.getAttribute("src") || "").slice(0, 40) + " " + (i.getAttribute("width") || "") + "x" + (i.getAttribute("height") || "")),
      text: text.slice(0, 140),
      err,
      summary: "blocks=" + blocks.length + (blockDesc ? " [" + blockDesc + "]" : "") + " tables=" + editableTables.length + "/" + tables.length + " imgs=" + imgs.length + (err ? " ERR=" + err : "") + " text=" + JSON.stringify(text.slice(0, 70))
    });
  }
  /* 图片对齐元数据在编辑器里的往返：<img … align="center"> 打开后应可编辑并保留对齐 */
  await reset('<img src="' + img + '" width="360" height="200" align="center">\n');
  {
    const root = editor();
    const im = root.querySelector("img");
    const block = im ? (im.closest("p,div") || im.parentElement) : null;
    rows.push({
      name: "raw_img_align_center",
      markdown: "",
      saved: view ? view.getMarkdown() : "",
      htmlBlocks: root.querySelectorAll('[data-type="html-block"]').length,
      blockDesc: "",
      editableTables: 0,
      allTables: 0,
      images: root.querySelectorAll("img").length,
      imageSrcs: im ? [im.getAttribute("src") + " " + im.getAttribute("width") + " align=" + im.getAttribute("align") + " data-align=" + im.getAttribute("data-hg-align")] : [],
      text: (root.innerText || "").replace(/\u200b/g, "").trim().slice(0, 80),
      err: "",
      imageMeta: view && view.getImageMeta ? JSON.stringify(view.getImageMeta()) : "",
      blockAlign: block ? getComputedStyle(block).textAlign : "",
      summary: "blocks=" + root.querySelectorAll('[data-type="html-block"]').length + " imgs=" + root.querySelectorAll("img").length + " align=" + (block ? getComputedStyle(block).textAlign : "") + " meta=" + (view && view.getImageMeta ? JSON.stringify(view.getImageMeta()) : "")
    });
  }
  return { rows };
}
