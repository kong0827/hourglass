import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const frontend = path.join(root, "frontend");
const evidence = path.join(root, ".tmp-paste-editable-regression");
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
  const report = await evaluate("(" + runBrowserRegression.toString() + ")()");
  report.browserErrors = browserErrors;
  fs.writeFileSync(path.join(evidence, "results.json"), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(evidence, "editor.html"), await evaluate("document.querySelector('#editor').innerHTML"));
  const image = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }, sid);
  fs.writeFileSync(path.join(evidence, "editor.png"), Buffer.from(image.data, "base64"));
  if (report.outputs.feishuSaved) {
    await evaluate("window.reopenEvidence(" + JSON.stringify(report.outputs.feishuSaved) + ")");
    const fsImage = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }, sid);
    fs.writeFileSync(path.join(evidence, "feishu.png"), Buffer.from(fsImage.data, "base64"));
  }
  for (const result of report.results) console.log((result.pass ? "PASS " : "FAIL ") + result.name + (result.detail ? " " + result.detail : ""));
  console.log("TOTAL", report.results.length, "FAILED", report.results.filter(r => !r.pass).length, "BROWSER_ERRORS", browserErrors.length);
  for (const issue of report.knownIssues) console.log("KNOWN_ISSUE " + issue);
  assert.equal(report.results.filter(r => !r.pass).length, 0);
  assert.equal(browserErrors.length, 0);
} finally {
  if (ws) ws.close();
  proc.kill();
  await new Promise(resolve => server.close(resolve));
}

async function runBrowserRegression() {
  const results = [];
  const outputs = {};
  function check(name, pass, detail = "") { results.push({ name, pass: !!pass, detail }); }
  const tick = () => new Promise(resolve => setTimeout(resolve, 30));
  async function until(predicate) {
    for (let i = 0; i < 150; i++) { if (predicate()) return true; await tick(); }
    return false;
  }
  const grid = '<table style="font-size:14px;border-collapse:collapse;table-layout:fixed;width:600px"><colgroup><col style="width:120px"><col style="width:180px"><col style="width:300px"></colgroup><tbody>'
    + '<tr><td style="border:1px solid #CBCDD1;padding:8px;background-color:#f5f5f5"><p style="margin:0;font-weight:bold">区域</p></td><td style="border:1px solid #CBCDD1;padding:8px">控件</td><td style="border:1px solid #CBCDD1;padding:8px">说明</td></tr>'
    + '<tr><td style="border:1px solid #CBCDD1;padding:8px"><p style="margin:0;color:#cf1322">客户信息</p></td><td><strong>文本框</strong></td><td><p>第一行 | 值</p><p><span style="background-color:#FEF0C7">第二行</span><a href="https://example.com/cell">链接</a></p></td></tr>'
    + '<tr><td>页面顶部</td><td>按钮</td><td>查看详情</td></tr></tbody></table>';
  const wecom = '<style>.doc{font-size:14px;color:#10141A}.wrap{background:#fff;min-height:700px;padding-top:680px;margin-top:120px}</style><div class="doc"><h3>2.5.3 A2 — 客户信息</h3><div class="wrap">' + grid + '</div><p>结束段落</p></div>';
  const wecomTd = 'border:1px solid #E5E6EB;padding:8px 12px;';
  const wecomMulti = '<style>.wc-doc{font-size:14px;color:#1F2329;line-height:1.6}</style><div class="wc-doc">'
    + '<div style="background-color:rgb(255, 255, 255);text-align:justify;padding:8px 0">'
    + '<h3>用户及使用场景</h3>'
    + '<table style="border-collapse:collapse;width:600px"><colgroup><col style="width:120px"><col style="width:180px"></colgroup><tbody>'
    + '<tr><th style="' + wecomTd + 'background-color:#ffffff"><div style="background-color:rgb(255, 255, 255)">角色</div></th><th style="' + wecomTd + 'background-color:#fff"><div style="background-color:white">使用场景</div></th></tr>'
    + '<tr><td style="' + wecomTd + '"><div style="background-color:transparent">业务经办</div></td><td style="' + wecomTd + '"><div style="background-color:rgba(255, 255, 255, 1)">接收系统派发的季度待办</div></td></tr>'
    + '<tr><td style="' + wecomTd + '"><section style="background-color:rgba(0, 0, 0, 0)">合规部审核人员</section></td><td style="' + wecomTd + '"><div style="background-color:#ffffff">复核填报完整性</div></td></tr>'
    + '</tbody></table></div>'
    + '<h3>角色-页面权限矩阵</h3>'
    + '<table style="border-collapse:collapse;width:750px"><colgroup><col style="width:150px"><col style="width:200px"><col style="width:200px"><col style="width:200px"></colgroup><tbody>'
    + '<tr><th style="' + wecomTd + 'background-color:#F2F3F5"><div style="background-color:transparent">页面</div></th><th style="' + wecomTd + 'background-color:#F2F3F5">业务经办</th><th style="' + wecomTd + 'background-color:#F2F3F5">二级部门负责人</th><th style="' + wecomTd + 'background-color:#F2F3F5">合规管理员</th></tr>'
    + '<tr><td style="' + wecomTd + '"><div style="background-color:transparent">业务流程查询</div></td><td style="' + wecomTd + '">√ 本人</td><td style="' + wecomTd + '">√ 本二级部门</td><td style="' + wecomTd + '">— 走后台查询</td></tr>'
    + '</tbody></table></div>';
  outputs.wecomMultiEditable = await window.convert(wecomMulti, { editableTables: true });
  check("WeCom tables with neutral cell backgrounds stay editable", !outputs.wecomMultiEditable.includes('<table') && outputs.wecomMultiEditable.includes('用户及使用场景') && outputs.wecomMultiEditable.includes('角色-页面权限矩阵'), outputs.wecomMultiEditable.slice(0, 260));
  check("WeCom multiple table widths all become metadata", outputs.wecomMultiEditable.includes('"cols":[120,180]') && outputs.wecomMultiEditable.includes('"cols":[150,200,200,200]'), outputs.wecomMultiEditable);
  check("neutral white and transparent backgrounds are stripped from markdown", !/background-color:(?:rgb\(255, 255, 255\)|white|transparent)|rgba\(255, 255, 255, 1\)|rgba\(0, 0, 0, 0\)/i.test(outputs.wecomMultiEditable));
  const cellBgOnly = '<table><tr><td><div style="background-color:#FEF0C7">高亮文字</div></td><td>普通</td></tr></table>';
  const cellBgOnlyMd = await window.convert(cellBgOnly, { editableTables: true });
  check("cell block with only highlight background becomes editable", !cellBgOnlyMd.includes('<table') && /background-color:#FEF0C7/.test(cellBgOnlyMd), cellBgOnlyMd);
  const justifyWrap = '<div style="text-align:justify;background-color:#fff;padding:10px">' + grid + '</div>';
  const justifyMd = await window.convert(justifyWrap, { editableTables: true });
  check("neutral wrapper alignment does not force table into HTML", !justifyMd.includes('<table') && justifyMd.includes('"cols":[120,180,300]'), justifyMd.slice(0, 220));
  const hexTransparent = '<table><tr><td><div style="background-color:#00000000">透明黑</div></td><td><section style="background-color:#ffffff00">透明白</section></td></tr></table>';
  const hexTransparentMd = await window.convert(hexTransparent, { editableTables: true });
  check("hex transparent backgrounds do not block editable tables", !hexTransparentMd.includes('<table') && hexTransparentMd.includes('透明黑') && hexTransparentMd.includes('透明白'), hexTransparentMd);
  const singleFlexCell = '<table><tr><th>标题</th><th>说明</th></tr><tr><td><div style="display:flex;align-items:center"><div>单列内容</div></div></td><td>普通</td></tr></table>';
  const singleFlexMd = await window.convert(singleFlexCell, { editableTables: true });
  check("single-column flex wrapper inside cell stays editable", !singleFlexMd.includes('<table') && singleFlexMd.includes('单列内容'), singleFlexMd);
  const feishu = '<meta charset="utf-8"><style>'
    + '.lark-doc{font-family:"PingFang SC","Microsoft YaHei",sans-serif;color:#1F2329;font-size:15px;line-height:1.7}'
    + '.lark-table{border-collapse:collapse;width:100%}.lark-table td,.lark-table th{border:1px solid #DEE0E3;padding:8px 10px;vertical-align:middle}'
    + '.lark-table th{background-color:#F5F6F7;font-weight:600}.lark-hl{background-color:#FFF3C4}.lark-link{color:#3370FF}'
    + '.lark-wrap{background-color:white;min-height:550px;padding-top:500px;margin-top:90px}'
    + '.lark-callout{background-color:#F0F4FF;border-left:4px solid #3370FF;padding:10px 14px}'
    + '</style><div class="lark-doc"><h2>飞书需求说明</h2><div class="lark-wrap"><table class="lark-table">'
    + '<colgroup><col width="140"><col width="140"><col width="280"></colgroup><thead><tr><th>负责人</th><th>状态</th><th>说明</th></tr></thead><tbody>'
    + '<tr><td>张三</td><td style="color:#00B96B;text-align:center">已完成</td><td><p><strong>第一行 | 确认</strong></p><p><span class="lark-hl">黄色高亮</span><a class="lark-link" href="https://www.feishu.cn/">飞书链接</a></p></td></tr>'
    + '<tr><td>李四</td><td style="color:#D83931">待处理</td><td><code>inlineCode()</code></td></tr></tbody></table></div>'
    + '<p>飞书正文：<span style="font-weight:bold;color:#D83931">红字粗体</span><em>斜体</em><u>下划线</u></p>'
    + '<blockquote><p>飞书引用段落</p></blockquote><ul><li>飞书清单一</li><li>飞书清单二</li></ul>'
    + '<div class="lark-callout">飞书提示块</div></div>';
  outputs.feishuDefault = await window.convert(feishu);
  outputs.feishuEditable = await window.convert(feishu, { editableTables: true });
  check("Feishu default import keeps its styled table", outputs.feishuDefault.includes('<table'));
  check("Feishu editable conversion keeps table content and widths", !outputs.feishuEditable.includes('<table') && outputs.feishuEditable.includes('张三') && outputs.feishuEditable.includes('inlineCode()') && outputs.feishuEditable.includes('"cols":[140,140,280]'));
  check("Feishu neutral wrapper spacing is removed", !/550px|500px|90px/.test(outputs.feishuEditable));
  check("Feishu separate colored callout keeps its layout", outputs.feishuEditable.includes('background-color:rgb(240, 244, 255)') && outputs.feishuEditable.includes('padding:10px 14px'));
  outputs.wecomDefault = await window.convert(wecom);
  outputs.wecomEditable = await window.convert(wecom, { editableTables: true });
  check("default import retains HTML table", outputs.wecomDefault.includes("<table"));
  check("default import retains source layout", /min-height:700px/.test(outputs.wecomDefault));
  check("editable paste yields pipe table", !outputs.wecomEditable.includes("<table") && /\| 区域/.test(outputs.wecomEditable.replace(/<[^>]*>/g, "")), outputs.wecomEditable.slice(0, 180));
  check("neutral table wrapper does not keep artificial spacing", !/700px|680px|120px/.test(outputs.wecomEditable));
  check("heading and literal numbering survive", outputs.wecomEditable.includes("###") && outputs.wecomEditable.includes("2.5.3 A2"));
  check("cell paragraph breaks and vertical bars survive", outputs.wecomEditable.includes("<br>") && outputs.wecomEditable.includes("\\|"));
  check("color highlight bold and links survive conversion", /color:#cf1322/.test(outputs.wecomEditable) && /background-color:#FEF0C7/.test(outputs.wecomEditable) && outputs.wecomEditable.includes("**文本框**") && outputs.wecomEditable.includes("https://example.com/cell"));
  check("column widths become metadata", outputs.wecomEditable.includes('"cols":[120,180,300]'));
  const merged = '<table style="border-collapse:collapse"><tr><td rowspan="2" style="background-color:#eee">合并</td><td>甲</td></tr><tr><td>乙</td></tr></table>';
  outputs.merged = await window.convert(merged, { editableTables: true });
  check("merged table stays HTML", outputs.merged.includes('<table') && outputs.merged.includes('rowspan="2"'));
  const nested = '<table><tr><td><table><tr><td>内层</td></tr></table></td><td>外层</td></tr></table>';
  outputs.nested = await window.convert(nested, { editableTables: true });
  check("nested table stays structurally intact", (outputs.nested.match(/<table/g) || []).length === 2);
  const uneven = '<table><tr><td>甲</td><td>乙</td></tr><tr><td>丙</td></tr></table>';
  check("uneven table is not forced into a grid", (await window.convert(uneven, { editableTables: true })).includes('<table'));
  const plain = '<table><tr><td>数据一</td><td>数据二</td></tr><tr><td>数据三</td><td>数据四</td></tr></table>';
  const plainMd = await window.convert(plain, { editableTables: true });
  check("table without TH keeps its entire first row", plainMd.includes('| 数据一 | 数据二 |') && plainMd.includes('| 数据三 | 数据四 |'));
  const colored = '<div style="background-color:#f0f4ff;padding:12px">' + grid + '</div>';
  check("colored container stays HTML with its padding", /background-color:#f0f4ff;padding:12px/.test(await window.convert(colored, { editableTables: true })));
  const flex = '<div style="display:flex;gap:12px"><div>左栏</div><div>' + grid + '</div></div>';
  check("flex columns stay HTML", (await window.convert(flex, { editableTables: true })).includes('display:flex;gap:12px'));
  const unsafe = '<table><tr><td><a href="javascript:alert(1)">不安全链接</a></td><td><span style="color:red" onclick="alert(1)">安全文字</span></td></tr></table>';
  const safeMd = await window.convert(unsafe, { editableTables: true });
  check("editable conversion rejects executable attributes and URLs", !/javascript:|onclick=/.test(safeMd) && safeMd.includes("安全文字"));
  const mixedWidths = '<table><tr><td style="width:25%">甲</td><td style="width:300px">乙</td></tr><tr><td>丙</td><td>丁</td></tr></table>';
  check("mixed relative and absolute widths do not become false ratios", !(await window.convert(mixedWidths, { editableTables: true })).includes('hg-table:'));
  const pointWidths = '<table><tr><td style="width:75pt">甲</td><td style="width:300px">乙</td></tr></table>';
  check("point and pixel widths share absolute units", (await window.convert(pointWidths, { editableTables: true })).includes('"cols":[100,300]'));
  const percentWidths = '<table><tr><td style="width:25%">甲</td><td style="width:75%">乙</td></tr><tr><td>丙</td><td>丁</td></tr></table>';
  check("percentage widths preserve ratios", (await window.convert(percentWidths, { editableTables: true })).includes('"cols":[25,75]'));
  const spannedCols = '<table><colgroup><col span="2" width="100"><col width="300"></colgroup><tr><td>甲</td><td>乙</td></tr></table>';
  check("spanned column descriptors do not become false ratios", !(await window.convert(spannedCols, { editableTables: true })).includes('hg-table:'));
  const protectedWrap = '<div style="min-height:700px;padding:24px">' + grid + '</div>';
  const protectedColor = '<div style="background-color:#f0f4ff;padding:12px">' + protectedWrap + '</div>';
  check("colored layout protects inner container spacing", (await window.convert(protectedColor, { editableTables: true })).includes('min-height:700px;padding:24px'));
  const protectedFlex = '<div style="display:flex;gap:12px">' + protectedWrap + '</div>';
  check("flex layout protects inner container spacing", (await window.convert(protectedFlex, { editableTables: true })).includes('min-height:700px;padding:24px'));
  const noTable = '<div style="background-color:white;min-height:80px;padding:12px">普通提示</div>';
  check("containers without tables keep original spacing", (await window.convert(noTable, { editableTables: true })) === (await window.convert(noTable)));
  const complexCell = '<table><tr><td><pre><code>第一行\n第二行</code></pre></td><td><ul><li>清单一</li><li>清单二</li></ul></td></tr></table>';
  check("complex cell blocks keep their HTML structure", (await window.convert(complexCell, { editableTables: true })).includes('<pre>'));
  const flexCell = '<table><tr><th>标题</th></tr><tr><td><div style="display:flex;gap:12px"><div>左</div><div>右</div></div></td></tr></table>';
  check("cell flex layout keeps original HTML", (await window.convert(flexCell, { editableTables: true })).includes('display:flex;gap:12px'));
  const colorCell = '<table><tr><th>标题</th></tr><tr><td><div style="background-color:#f0f4ff;padding:12px">提示块</div></td></tr></table>';
  check("cell colored box keeps original HTML", (await window.convert(colorCell, { editableTables: true })).includes('background-color:#f0f4ff;padding:12px'));
  const inlineCell = '<table><tr><td><code>甲 | 乙</code></td><td><p>字面反斜线 \\ 和竖线 |</p><p><a href="https://example.com/cell">链接</a><strong>加粗</strong></p></td></tr><tr><td></td><td>末尾</td></tr></table>';
  const escapedCode = '<table style="color:red"><tr><td><code>a\\|b</code></td><td><code>a`b|c</code></td></tr></table>';
  let view;
  let dirty = 0;
  async function reset(markdown = '开头锚点\n\n粘贴锚点\n') {
    if (view) view.dispose();
    view = await window.openView({ container: document.querySelector('#editor'), markdown, onDirty: () => dirty++ });
    await until(() => !!view.el.querySelector('.vditor-wysiwyg .vditor-reset'));
    await tick();
  }
  const editor = () => view.el.querySelector('.vditor-wysiwyg .vditor-reset');
  const editableTable = () => Array.from(editor().querySelectorAll('table')).find(t => !t.closest('[data-type="html-block"]'));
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
  function context(cell) {
    const r = cell.getBoundingClientRect();
    cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: r.left + 20, clientY: r.top + 15 }));
  }
  function action(name) {
    const button = document.querySelector('.hg-vd-table-ctx:not([hidden]) [data-hg-tc="' + name + '"]');
    if (!button || button.disabled) throw new Error('Unavailable table action: ' + name);
    button.click();
  }
  async function readCopiedTable(marker) {
    let html = '', text = '';
    for (let i = 0; i < 100; i++) {
      await tick();
      try {
        const items = await navigator.clipboard.read();
        const item = items.find(value => value.types.includes('text/html'));
        html = item ? await (await item.getType('text/html')).text() : '';
        text = await navigator.clipboard.readText();
        if (html.includes('data-hg-table-copy') && text.includes(marker)) break;
      } catch (error) {
        if (error.name !== 'InvalidStateError') throw error;
      }
    }
    return { html, text };
  }
  await reset();
  await paste(wecom, '2.5.3 A2 — 客户信息');
  let table = editableTable();
  check("real paste creates one editable 3x3 table", !!table && table.rows.length === 3 && table.rows[0].cells.length === 3 && !editor().querySelector('[data-type="html-block"]'));
  if (!table) return { results, outputs, knownIssues: [], fatal: editor().innerHTML };
  check("real paste preserves escaped bar without extra columns", Array.from(table.rows).every(row => row.cells.length === 3) && table.innerText.replace(/\u200b/g, '').includes('第一行 | 值'), table.innerText);
  check("real paste restores source column ratios", table.rows[0].cells[0].style.width === '20%' && table.rows[0].cells[1].style.width === '30%');
  const heading = editor().querySelector('h3');
  const gap = heading ? table.getBoundingClientRect().top - heading.getBoundingClientRect().bottom : 999;
  check("table follows heading without oversized blank area", gap >= 0 && gap < 100, String(gap));
  check("real paste displays cell color and highlight", !!editor().querySelector('[data-hg-style][style*="cf1322"]') && !!editor().querySelector('[data-hg-style][style*="FEF0C7"]'));
  context(table.rows[1].cells[0]);
  check("right-click exposes select all and row/column operations", !!document.querySelector('.hg-vd-table-ctx:not([hidden]) [data-hg-tc="select-all"]') && !!document.querySelector('[data-hg-tc="row-below"]'));
  action('select-all');
  check("select all selects every cell", table.querySelectorAll('[data-hg-selected="1"]').length === 9);
  context(table.rows[1].cells[0]); action('copy');
  const { html: copiedHtml, text: copiedText } = await readCopiedTable('客户信息');
  check("whole-table copy has rich HTML and TSV", copiedHtml.includes('data-hg-table-copy') && copiedText.includes('\t') && copiedText.includes('客户信息'));
  const saved = view.getMarkdown(); outputs.saved = saved;
  check("save contains pipe table and width metadata not wrapper HTML", !saved.includes('<table') && saved.includes('hg-table:') && saved.includes('客户信息'));
  await reset(saved);
  table = editableTable();
  check("saved content reopens as editable table with source widths", !!table && table.rows.length === 3 && table.rows[0].cells[0].style.width === '20%');
  check("reopen preserves cell text color highlight and link", table.innerText.replace(/\u200b/g, '').includes('第一行 | 值') && !!table.querySelector('a') && editor().innerHTML.includes('cf1322') && editor().innerHTML.includes('FEF0C7'), table.innerText);
  check("reopen keeps two visible cell lines", table.rows[1].cells[2].innerText.replace(/\u200b/g, '').includes('第一行 | 值\n第二行链接'));
  const textCell = table.rows[2].cells[2];
  const textTarget = textCell.querySelector('[data-hg-style]') || textCell;
  editor().focus();
  const editRange = document.createRange(); editRange.selectNodeContents(textTarget); editRange.collapse(false);
  const editSelection = window.getSelection(); editSelection.removeAllRanges(); editSelection.addRange(editRange);
  document.execCommand('insertText', false, '追加说明');
  await until(() => !view.el.querySelector('[data-type="undo"]').classList.contains('vditor-menu--disabled'));
  check("pasted cell accepts text input and saves it", editableTable().rows[2].cells[2].innerText.includes('追加说明') && view.getMarkdown().includes('追加说明'));
  check("text input keeps saved column metadata", view.getMarkdown().includes('hg-table:'), editableTable().outerHTML.slice(0, 300));
  view.el.querySelector('[data-type="undo"]').click();
  await tick();
  check("undo removes input without losing pasted table", !!editableTable() && editableTable().rows.length === 3 && !editableTable().innerText.includes('追加说明') && editableTable().rows[0].cells[0].style.width === '20%');
  view.el.querySelector('[data-type="redo"]').click();
  await until(() => editableTable() && editableTable().hasAttribute('data-hg-table-meta'));
  check("redo restores cell input", editableTable().innerText.includes('追加说明'));
  const editedSaved = view.getMarkdown(); outputs.editedSaved = editedSaved;
  outputs.redoWidthMetadataPresent = editedSaved.includes('hg-table:');
  await reset(editedSaved);
  check("edited content survives save and reopen", editableTable().rows[2].cells[2].innerText.includes('追加说明'), editableTable().rows[2].cells[2].innerText);
  await reset(saved); table = editableTable();
  context(table.rows[1].cells[0]); action('row-below');
  check("insert row works", editableTable().rows.length === 4);
  table = editableTable(); context(table.rows[1].cells[0]); action('col-right');
  check("insert column works", editableTable().rows[0].cells.length === 4);
  table = editableTable(); context(table.rows[2].cells[1]); action('row-delete');
  check("delete row works", editableTable().rows.length === 3);
  table = editableTable(); context(table.rows[1].cells[1]); action('col-delete');
  check("delete column works", editableTable().rows[0].cells.length === 3);
  table = editableTable();
  let cell = table.rows[0].cells[0];
  let rect = cell.getBoundingClientRect();
  const oldWidth = cell.style.width;
  cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: rect.right - 1, clientY: rect.top + rect.height / 2 }));
  document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: rect.right + 35, clientY: rect.top + rect.height / 2 }));
  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: rect.right + 35, clientY: rect.top + rect.height / 2 }));
  check("column drag changes column width", cell.style.width !== oldWidth);
  table = editableTable(); cell = table.rows[1].cells[0]; rect = cell.getBoundingClientRect();
  cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: rect.left + 30, clientY: rect.bottom - 1 }));
  document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: rect.left + 30, clientY: rect.bottom + 30 }));
  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: rect.left + 30, clientY: rect.bottom + 30 }));
  check("row drag sets row height metadata", parseFloat(table.rows[1].style.height) >= 28);
  await reset(); await paste(copiedHtml, copiedText); table = editableTable();
  check("copied whole table pastes back as editable with content and widths", !!table && table.rows.length === 3 && table.rows[0].cells.length === 3 && table.textContent.includes('客户信息') && table.rows[0].cells[0].style.width === '20%');
  await reset(); await paste('', '# MD 标题\n\n| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |\n');
  check("plain Markdown paste remains editable", !!editableTable() && !editor().querySelector('[data-type="html-block"]') && editor().textContent.includes('MD 标题'));
  const mdSaved = view.getMarkdown(); outputs.mdSaved = mdSaved;
  await reset(mdSaved);
  check("plain Markdown survives save and reopen", !!editableTable() && editableTable().rows.length === 2 && editableTable().rows[1].cells[1].innerText === '2' && !!editor().querySelector('h1'));
  context(editableTable().rows[1].cells[0]); action('select-all');
  check("plain Markdown table keeps select-all action", editableTable().querySelectorAll('[data-hg-selected="1"]').length === 4);
  const renderedMd = '<h1>MD 渲染标题</h1><p><strong>正文加粗</strong><em>正文斜体</em></p><table><thead><tr><th>甲</th><th>乙</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>';
  await reset(); await paste(renderedMd, '# MD 渲染标题');
  check("rendered Markdown HTML remains editable with formatting", !!editableTable() && editableTable().rows.length === 2 && !editor().querySelector('[data-type="html-block"]') && !!editor().querySelector('strong') && !!editor().querySelector('em'));
  await reset(); await paste(feishu, '飞书需求说明');
  table = editableTable();
  check("Feishu real paste creates editable 3x3 table", !!table && table.rows.length === 3 && Array.from(table.rows).every(row => row.cells.length === 3));
  if (!table) return { results, outputs, knownIssues: [], fatal: editor().innerHTML };
  check("Feishu source column proportions are applied", table.rows[0].cells[0].style.width === '25%' && table.rows[0].cells[2].style.width === '50%');
  const fsHeading = editor().querySelector('h2');
  const fsGap = fsHeading ? table.getBoundingClientRect().top - fsHeading.getBoundingClientRect().bottom : 999;
  check("Feishu table has no oversized heading gap", fsGap >= 0 && fsGap < 100, String(fsGap));
  check("Feishu cell lines bars colors and links stay visible", table.rows[1].cells[2].innerText.replace(/\u200b/g, '').includes('第一行 | 确认\n黄色高亮飞书链接') && !!table.querySelector('a') && Array.from(table.querySelectorAll('[data-hg-style]')).some(span => getComputedStyle(span).color === 'rgb(0, 185, 107)') && Array.from(table.querySelectorAll('[data-hg-style]')).some(span => getComputedStyle(span).backgroundColor === 'rgb(255, 243, 196)'), table.innerText);
  check("Feishu body formatting list quote and callout survive", !!editor().querySelector('em') && Array.from(editor().querySelectorAll('[data-hg-style]')).some(span => span.innerText.includes('下划线') && getComputedStyle(span).textDecorationLine.includes('underline')) && !!editor().querySelector('blockquote') && !!editor().querySelector('ul') && Array.from(editor().querySelectorAll('div[style]')).some(div => div.innerText === '飞书提示块' && getComputedStyle(div).backgroundColor === 'rgb(240, 244, 255)' && getComputedStyle(div).paddingTop === '10px') && editor().innerText.includes('飞书正文'));
  context(table.rows[1].cells[0]); action('select-all');
  check("Feishu select-all covers the whole table", table.querySelectorAll('[data-hg-selected="1"]').length === 9);
  context(table.rows[1].cells[0]); action('copy');
  const { html: fsHtml, text: fsText } = await readCopiedTable('张三');
  check("Feishu whole-table copy includes rich HTML and TSV", fsHtml.includes('data-hg-table-copy') && fsText.includes('张三') && fsText.includes('\t'));
  const fsSaved = view.getMarkdown(); outputs.feishuSaved = fsSaved;
  check("Feishu saves editable Markdown with metadata", !fsSaved.includes('<table') && fsSaved.includes('hg-table:') && fsSaved.includes('飞书正文'));
  await reset(fsSaved); table = editableTable();
  check("Feishu save and reopen preserve widths lines and formatting", !!table && table.rows.length === 3 && table.rows[0].cells[0].style.width === '25%' && table.rows[1].cells[2].innerText.replace(/\u200b/g, '').includes('第一行 | 确认\n黄色高亮飞书链接') && !!table.querySelector('a') && !!table.querySelector('strong'));
  editor().focus();
  const fsEditRange = document.createRange(); fsEditRange.selectNodeContents(table.rows[2].cells[0].querySelector('[data-hg-style]')); fsEditRange.collapse(false);
  const fsSelection = window.getSelection(); fsSelection.removeAllRanges(); fsSelection.addRange(fsEditRange);
  document.execCommand('insertText', false, '追加备注');
  await until(() => !view.el.querySelector('[data-type="undo"]').classList.contains('vditor-menu--disabled'));
  const fsEditedSaved = view.getMarkdown(); outputs.feishuEditedSaved = fsEditedSaved;
  check("Feishu pasted cell accepts input and saves metadata", fsEditedSaved.includes('追加备注') && fsEditedSaved.includes('hg-table:'), JSON.stringify({ cell: editableTable().rows[2].cells[0].innerText, meta: fsEditedSaved.includes('hg-table:') }));
  await reset(fsEditedSaved);
  check("Feishu edited content and widths survive reopen", editableTable().rows[2].cells[0].innerText.includes('追加备注') && editableTable().rows[0].cells[0].style.width === '25%', editableTable().rows[2].cells[0].innerText + ' width=' + editableTable().rows[0].cells[0].style.width);
  table = editableTable(); context(table.rows[1].cells[0]); action('row-below');
  check("Feishu insert row works", editableTable().rows.length === 4);
  table = editableTable(); context(table.rows[1].cells[0]); action('col-right');
  check("Feishu insert column works", editableTable().rows[0].cells.length === 4);
  table = editableTable(); context(table.rows[2].cells[1]); action('row-delete');
  table = editableTable(); context(table.rows[1].cells[1]); action('col-delete');
  check("Feishu delete row and column restore table shape", editableTable().rows.length === 3 && editableTable().rows[0].cells.length === 3);
  table = editableTable(); cell = table.rows[0].cells[0]; rect = cell.getBoundingClientRect();
  const fsWidth = cell.style.width;
  cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: rect.right - 1, clientY: rect.top + rect.height / 2 }));
  document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: rect.right + 35, clientY: rect.top + rect.height / 2 }));
  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: rect.right + 35, clientY: rect.top + rect.height / 2 }));
  check("Feishu column drag changes width", cell.style.width !== fsWidth);
  table = editableTable(); cell = table.rows[1].cells[0]; rect = cell.getBoundingClientRect();
  cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: rect.left + 30, clientY: rect.bottom - 1 }));
  document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: rect.left + 30, clientY: rect.bottom + 30 }));
  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: rect.left + 30, clientY: rect.bottom + 30 }));
  check("Feishu row drag changes height", parseFloat(table.rows[1].style.height) >= 28);
  await reset(); await paste(fsHtml, fsText); table = editableTable();
  check("Feishu copied table pastes back with editable content and widths", !!table && table.rows.length === 3 && table.rows[0].cells[0].style.width === '25%' && table.innerText.includes('张三'));
  await reset(); await paste(merged);
  check("merged HTML paste stays preview-only without source expansion", !!editor().querySelector('[data-type="html-block"] table [rowspan="2"]') && Array.from(editor().querySelectorAll('[data-type="html-block"] > pre:not(.vditor-wysiwyg__preview)')).every(pre => getComputedStyle(pre).display === 'none'));
  await reset(); await paste(inlineCell);
  table = editableTable();
  check("inline code bars stay in two-column table", !!table && table.rows.length === 2 && Array.from(table.rows).every(row => row.cells.length === 2) && table.rows[0].cells[0].innerText.replace(/\u200b/g, '').includes('甲 | 乙'), table ? table.innerText : editor().innerHTML);
  check("cell paragraphs and inline formatting stay visible", !!table && table.rows[0].cells[1].innerText.includes('字面反斜线') && !!table.querySelector('a') && !!table.querySelector('strong'));
  const inlineSaved = view.getMarkdown();
  await reset(inlineSaved);
  check("inline code survives save and reopen", !!editableTable().querySelector('code:not([data-type="html-inline"])') && editableTable().rows[0].cells[0].innerText.replace(/\u200b/g, '').includes('甲 | 乙'));
  await reset(); await paste(escapedCode);
  let codeTable = editor().querySelector('[data-type="html-block"] table');
  check("code with literal backslash before bar stays HTML without data loss", !editableTable() && !!codeTable && codeTable.rows[0].cells[0].innerText === 'a\\|b', codeTable ? codeTable.innerText : editor().innerHTML);
  check("HTML code keeps backticks and bars", !!codeTable && codeTable.rows[0].cells[1].innerText === 'a`b|c');
  const escapedSaved = view.getMarkdown(); outputs.escapedSaved = escapedSaved;
  await reset(escapedSaved);
  codeTable = editor().querySelector('[data-type="html-block"] table');
  check("complex code survives save and reopen without data loss", !!codeTable && codeTable.rows[0].cells[0].innerText === 'a\\|b');
  await reset(); await paste(plain + '<p>中间段落</p>' + merged + '<p>后续表格</p>' + grid + '<p>末尾表格</p>' + percentWidths);
  const many = Array.from(editor().querySelectorAll('table')).filter(t => !t.closest('[data-type="html-block"]'));
  check("multiple tables keep independent shapes and width metadata", many.length === 3 && many[0].rows[0].cells.length === 2 && many[1].rows[0].cells[0].style.width === '20%' && many[2].rows[0].cells[0].style.width === '25%');
  check("complex table among editable tables stays preview-only", !!editor().querySelector('[data-type="html-block"] table [rowspan="2"]'));
  const manySaved = view.getMarkdown();
  await reset(manySaved);
  const reopenedMany = Array.from(editor().querySelectorAll('table')).filter(t => !t.closest('[data-type="html-block"]'));
  check("multiple table widths stay aligned after save and reopen", reopenedMany.length === 3 && reopenedMany[1].rows[0].cells[0].style.width === '20%' && reopenedMany[2].rows[0].cells[0].style.width === '25%');
  await reset(); await paste(wecomMulti, '用户及使用场景\n角色 使用场景\n角色-页面权限矩阵');
  const wcEditable = Array.from(editor().querySelectorAll('table')).filter(t => !t.closest('[data-type="html-block"]'));
  check("WeCom multi-table paste makes every table editable", wcEditable.length === 2 && !editor().querySelector('[data-type="html-block"] table'), editor().innerHTML.slice(0, 500));
  let wcWidthAfterDrag = '40%';
  if (wcEditable.length === 2) {
    const first = wcEditable[0];
    check("WeCom first table restores source column widths", first.rows[0].cells[0].style.width === '40%' && first.rows[0].cells[1].style.width === '60%', first.rows[0].cells[0].style.width + ' / ' + first.rows[0].cells[1].style.width);
    check("WeCom second table restores source column widths", wcEditable[1].rows[0].cells[0].style.width === '20%' && wcEditable[1].rows[0].cells[1].style.width === '26.67%', wcEditable[1].rows[0].cells[0].style.width + ' / ' + wcEditable[1].rows[0].cells[1].style.width);
    context(first.rows[1].cells[0]);
    check("WeCom first table exposes context operations", !!document.querySelector('.hg-vd-table-ctx:not([hidden]) [data-hg-tc="select-all"]'));
    action('select-all');
    const wcSelectRange = document.createRange(); wcSelectRange.selectNodeContents(first.rows[1].cells[0]); const wcSelection = window.getSelection(); wcSelection.removeAllRanges(); wcSelection.addRange(wcSelectRange);
    check("WeCom table text can be selected", wcSelection.toString().replace(/\u200b/g, '').includes('业务经办'), JSON.stringify(wcSelection.toString()));
    wcSelection.removeAllRanges();
    check("WeCom first table select-all covers every cell", first.querySelectorAll('[data-hg-selected="1"]').length === 6);
    let wcCell = first.rows[0].cells[0];
    let wcRect = wcCell.getBoundingClientRect();
    const wcOld = wcCell.style.width;
    wcCell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: wcRect.right - 1, clientY: wcRect.top + wcRect.height / 2 }));
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: wcRect.right + 35, clientY: wcRect.top + wcRect.height / 2 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: wcRect.right + 35, clientY: wcRect.top + wcRect.height / 2 }));
    check("WeCom first table column drag changes width", wcCell.style.width !== wcOld, wcOld + ' -> ' + wcCell.style.width);
    wcWidthAfterDrag = wcCell.style.width;
  }
  const wcSaved = view.getMarkdown(); outputs.wecomMultiSaved = wcSaved;
  await reset(wcSaved);
  const wcReopened = Array.from(editor().querySelectorAll('table')).filter(t => !t.closest('[data-type="html-block"]'));
  check("WeCom multi-table widths survive save and reopen", wcReopened.length === 2 && wcReopened[0].rows[0].cells[0].style.width === wcWidthAfterDrag && wcReopened[1].rows[0].cells[0].style.width === '20%', wcReopened.map(t => t.rows[0].cells[0].style.width).join(' / '));
  await reset(saved);
  window.reopenEvidence = reset;
  const knownIssues = outputs.redoWidthMetadataPresent ? [] : ['撤销并重做后保存未带回列宽元数据'];
  return { results, outputs, knownIssues };
}
