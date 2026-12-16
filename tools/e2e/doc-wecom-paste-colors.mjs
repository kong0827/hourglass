/* 企微富样式粘贴 / 文件粘贴 / 多次编辑删除 / 正文与高亮颜色 / 批注高亮 /
   导出导入 / AI 速览点击生成 / 三档编辑权限 深度 UI 验证
   运行前需预览与后端在线；脚本自建并清理自己的数据（E2Ewp1*）。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8091/hourglass").replace(/\/+$/, "");
const API_BASE = process.env.E2E_API_BASE || "http://127.0.0.1:8090/hourglass";
const WS = "E2Ews01";
const OWNER = "e2eowner";
const OWNER_ID = "Ue2eowner01";
const PASS = process.env.E2E_PASS || "hourglassdemo";
const MEMBER1 = "wpemember1";
const MEMBER1_ID = "Uewpmember1";
const MEMBER2 = "wpemember2";
const MEMBER2_ID = "Uewpmember2";
const REQ_ID = "E2Ewp1req01";
const REQ_NAME = "E2Ewp1企微粘贴项目";
let DOC_ID = "E2Ewp1doc01";
const DOC_TITLE = "E2Ewp1 企微粘贴与颜色样张";
const ATT_DIR = process.env.ATTACH_DIR || "/tmp/hg-doc-p1p2-attachments";
const ANCHOR = "WP-ANCHOR-01";
const EXPORT_MARK = "EXPORT-MARK-01";

const MYSQL = ["/usr/local/mysql/bin/mysql", "--no-defaults", "-h", "127.0.0.1", "-P", "3307",
  "-u", "hourglass", "-phourglass123", "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
function mysql(q){
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
let curSection = "";
const netErrorDetails = [];

function makeApi(origin, user, pass){
  const cookies = new Map();
  const cookieHeader = () => Array.from(cookies.entries()).map(([k, v]) => k + "=" + v).join("; ");
  const xsrf = () => decodeURIComponent(cookies.get("XSRF-TOKEN") || "");
  async function raw(method, p, body, opts = {}){
    const headers = Object.assign({ "Accept": "application/json" }, opts.headers || {});
    if(cookies.size) headers["Cookie"] = cookieHeader();
    if(method !== "GET") headers["X-XSRF-TOKEN"] = xsrf();
    let payload = body;
    if(body != null && !opts.form && !(body instanceof FormData)){
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await fetch(origin + p, { method, headers, body: payload, redirect: "manual" });
    const sc = typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie() : (res.headers.get("set-cookie") ? [res.headers.get("set-cookie")] : []);
    for(const line of sc){
      const pair = String(line).split(";")[0];
      const i = pair.indexOf("=");
      if(i > 0) cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
    const text = await res.text();
    let json = null;
    try{ json = JSON.parse(text); }catch(e){ /* 非 JSON */ }
    return { res, json, text };
  }
  async function req(method, p, body, opts = {}){
    const { res, json, text } = await raw(method, p, body, opts);
    if(json && json.code !== 0 && json.code !== undefined){
      throw new Error((opts.label || (method + " " + p)) + " 失败：" + (json.message || text.slice(0, 120)));
    }
    if(!res.ok) throw new Error((opts.label || (method + " " + p)) + " HTTP " + res.status + " " + text.slice(0, 120));
    return json && json.data !== undefined ? json.data : json;
  }
  async function login(){
    await req("GET", "/api/health");
    return req("POST", "/api/auth/login",
      "username=" + encodeURIComponent(user) + "&password=" + encodeURIComponent(pass),
      { form: true, headers: { "Content-Type": "application/x-www-form-urlencoded" }, label: "登录 " + user });
  }
  return { req, raw, login, cookies };
}

function crc32(buf){
  let crc = 0xFFFFFFFF;
  for(let n = 0; n < buf.length; n++){
    let c = (crc ^ buf[n]) & 0xFF;
    for(let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function pngChunk(type, data){
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function makePng(w, h){
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for(let y = 0; y < h; y++){
    const off = y * (w * 3 + 1);
    raw[off] = 0;
    for(let x = 0; x < w; x++){
      const p = off + 1 + x * 3;
      const inBox = x > w * 0.25 && x < w * 0.75 && y > h * 0.25 && y < h * 0.75;
      raw[p] = inBox ? 250 : 37;
      raw[p + 1] = inBox ? 250 : 69;
      raw[p + 2] = inBox ? 250 : 211;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}
function colorInText(text, hex){
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const reHex = new RegExp(hex.slice(1), "i");
  const reRgb = new RegExp("rgb\\(\\s*" + r + "\\s*,\\s*" + g + "\\s*,\\s*" + b + "\\s*\\)", "i");
  return reHex.test(text) || reRgb.test(text);
}
const rgb = hex => { const n = parseInt(hex.slice(1), 16); return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`; };

const work = fs.mkdtempSync(path.join(os.tmpdir(), "hg-wp-files-"));
const pngPath = path.join(work, "wecom-shot.png");
const pngBuf = makePng(240, 160);
fs.writeFileSync(pngPath, pngBuf);
const pngB64 = pngBuf.toString("base64");
const notePath = path.join(work, "wecom-spec.txt");
fs.writeFileSync(notePath, "企业微信附件说明 WECOM-FILE-01\n第二行\n");
const htmlImportPath = path.join(work, "wecom-import.html");
fs.writeFileSync(htmlImportPath, [
  "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title>企微导出</title></head><body>",
  "<h1 style=\"color:#5925DC\">HTML 导入标题 IMPORT-HTML-01</h1>",
  "<p>HTML 导入段落包含 <span style=\"color:#D92D20;font-weight:bold\">红字</span> 与 <u>下划线</u>。</p>",
  "<table border=\"1\" cellspacing=\"0\"><tbody>",
  "<tr><th>列A</th><th colspan=\"2\">列B合并</th></tr>",
  "<tr><td rowspan=\"2\" style=\"background-color:#F2F4F7\">行合并</td><td style=\"background-color:#FEF0C7\">黄底</td><td>普通</td></tr>",
  "<tr><td>次行1</td><td>次行2</td></tr>",
  "</tbody></table>",
  "<pre><code class=\"language-python\">print(\"html import\")</code></pre>",
  "<ul><li>导入列表</li></ul>",
  "</body></html>"
].join("\n"));

function makeDocMd(){
  const filler = "AI 速览阈值填充句子用于保证全文超过三百字门槛。";
  return [
    "# 企微粘贴样张",
    "",
    `第一段：在这一段之后粘贴企微内容。 ${ANCHOR}`,
    "",
    "第二段：颜色测试：色块甲 色块乙 色块丙 色块丁 色块戊 色块己",
    "",
    "第三段：高亮测试：高亮甲 高亮乙 高亮丙 高亮丁 高亮戊",
    "",
    "第四段：工具条与清除测试：工具色甲 清格甲 撤销色甲",
    "",
    "第五段：用于编辑删除测试：保留开头 EDIT-KEEP 待删除内容 EDIT-DEL 保留结尾",
    "",
    "第六段：用于批注高亮测试的句子 COMMENT-TARGET-01 保持不动",
    "",
    "第七段：图片与附件粘贴锚点 FILE-ANCHOR-01",
    "",
    `第十段：用于导出导入测试 ${EXPORT_MARK}。` + filler.repeat(10),
    ""
  ].join("\n");
}

const WECOM_HTML = [
  '<meta charset="utf-8">',
  "<style>",
  ".wecom-h1{color:#175CD3;font-size:20px;font-weight:700;}",
  ".wecom-table td{border:1px solid #D0D5DD;padding:6px;font-size:10.5pt;}",
  ".wecom-table th{background-color:#F2F4F7;font-weight:600;text-align:left;}",
  "</style>",
  '<h2 class="wecom-h1">企微粘贴标题 WECOM-H1</h2>',
  '<p><span style="color:#D92D20;font-weight:bold">企微红字加粗</span> 普通文字 <span style="background-color:#FEF0C7">企微高亮</span> <u>企微下划线</u> <s>企微删除线</s> <font color="#067647">企微绿字</font> <span style="font-size:18px">企微大字</span></p>',
  '<p style="text-align:center">居中对齐段落 WECOM-CENTER</p>',
  "<p>企微代码：</p>",
  '<pre><code class="language-javascript">function wecomPaste(x) {\n  return x * 2;\n}</code></pre>',
  '<table class="wecom-table" border="1" cellspacing="0" cellpadding="6">',
  '<colgroup><col style="width:120px"><col style="width:90px"><col style="width:150px"></colgroup>',
  "<tbody>",
  '<tr><th>项目</th><th>数量</th><th style="background-color:#D1E9FF">备注</th></tr>',
  '<tr><td rowspan="2" style="background-color:#F2F4F7">合并行</td><td style="text-align:right;color:#D92D20">3</td><td><strong>正常</strong></td></tr>',
  "<tr><td>4</td><td>第二行</td></tr>",
  "</tbody></table>",
  `<p><img src="data:image/png;base64,${pngB64}" alt="企微截图" width="120" height="80"></p>`,
  '<ul><li>企微列表一</li><li>企微列表二 <a href="https://work.weixin.qq.com/">企微链接</a></li></ul>'
].join("\n");
const WECOM_PLAIN = "企微粘贴标题 WECOM-H1\n企微红字加粗 普通文字 企微高亮 企微下划线 企微删除线 企微绿字 企微大字\n居中对齐段落 WECOM-CENTER\nfunction wecomPaste(x) { return x * 2; }\n项目 数量 备注 合并行 3 正常 4 第二行\n企微列表一 企微列表二";

function cleanup(){
  const docs = mysql(`SELECT id FROM requirement_doc WHERE workspace_id='${WS}' AND (title LIKE 'E2Ewp1%' OR id='${DOC_ID}')`)
    .split("\n").map(s => s.trim()).filter(Boolean);
  if(!docs.includes(DOC_ID)) docs.push(DOC_ID);
  const docIn = docs.map(id => `'${id}'`).join(",");
  const cmtIds = mysql(`SELECT id FROM req_doc_comment WHERE doc_id IN (${docIn})`).split("\n").map(s => s.trim()).filter(Boolean);
  const cmtIn = cmtIds.length ? cmtIds.map(id => `'${id}'`).join(",") : "";
  const attRows = mysql(`SELECT id, stored_name FROM attachment WHERE (target_kind='doc' AND target_id IN (${docIn}))${cmtIn ? ` OR (target_kind='doc_comment' AND target_id IN (${cmtIn}))` : ""}`).split("\n").filter(Boolean);
  if(attRows.length){
    const ids = attRows.map(r => r.split("\t")[0]).filter(Boolean);
    mysql(`DELETE FROM attachment WHERE id IN (${ids.map(id => `'${id}'`).join(",")})`);
    for(const row of attRows){
      const name = row.split("\t")[1];
      if(name){ try{ fs.rmSync(path.join(ATT_DIR, name), { force: true }); }catch(e){} }
    }
  }
  mysql(`DELETE FROM work_activity WHERE entity_id IN (${docIn})${cmtIn ? ` OR entity_id IN (${cmtIn})` : ""}`);
  if(cmtIn) mysql(`DELETE FROM req_doc_comment WHERE id IN (${cmtIn})`);
  mysql(`DELETE FROM requirement_doc_history WHERE doc_id IN (${docIn})`);
  mysql(`DELETE FROM doc_visibility_member WHERE doc_id IN (${docIn})`);
  mysql(`DELETE FROM requirement_doc WHERE id IN (${docIn})`);
  mysql(`DELETE FROM requirement WHERE id='${REQ_ID}'`);
  for(const uid of [MEMBER1_ID, MEMBER2_ID]){
    mysql(`DELETE FROM workspace_member WHERE workspace_id='${WS}' AND user_id='${uid}'`);
    mysql(`DELETE FROM app_user WHERE id='${uid}'`);
  }
}

function findChrome(){
  const candidates = [process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium"].filter(Boolean);
  for(const bin of candidates){
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if(!r.error && r.status === 0) return bin;
  }
  throw new Error("找不到 Chrome");
}

class Browser {
  constructor(name){
    this.name = name;
    this.port = Number(process.env.E2E_PORT || 9470) + (Browser.seq++);
    this.tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-wp-" + name + "-"));
    this.proc = spawn(findChrome(), [
      "--headless=new", "--remote-debugging-port=" + this.port, "--user-data-dir=" + this.tmp,
      "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars",
      "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling"
    ], { stdio: "ignore" });
    this.errors = [];
    this.netErrors = [];
    this.reqLog = [];
    this.allReq = new Map();
    this.id = 0;
    this.pending = new Map();
  }
  async start(){
    let ver = null;
    for(let i = 0; i < 60 && !ver; i++){
      try{ ver = await (await fetch(`http://127.0.0.1:${this.port}/json/version`)).json(); }
      catch(e){ await sleep(250); }
    }
    if(!ver) throw new Error("Chrome CDP 未就绪");
    this.ws = new WebSocket(ver.webSocketDebuggerUrl);
    await new Promise((res, rej) => { this.ws.addEventListener("open", res); this.ws.addEventListener("error", rej); });
    this.ws.addEventListener("message", ev => this.onMessage(ev.data));
    try{
      await this.send("Browser.grantPermissions", {
        origin: new URL(BASE).origin,
        permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"]
      });
    }catch(e){ /* 无剪贴板授权时由页面提示 */ }
    const target = await this.send("Target.createTarget", { url: "about:blank" });
    const attached = await this.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
    this.sid = attached.sessionId;
    for(const d of ["Page", "Runtime", "Log", "Network", "DOM"]) await this.send(`${d}.enable`, {}, this.sid);
    try{ await this.send("Emulation.setFocusEmulationEnabled", { enabled: true }, this.sid); }catch(e){}
    try{ await this.call("Page.bringToFront"); }catch(e){}
    try{ await this.send("Network.setBypassServiceWorker", { bypass: true }, this.sid); }catch(e){}
    try{
      await this.send("Page.addScriptToEvaluateOnNewDocument", {
        source: "window.__dl = []; window.__blobs = new Map(); (function(){ var oc = URL.createObjectURL.bind(URL); var or = URL.revokeObjectURL.bind(URL);" +
          "URL.createObjectURL = function(b){ var u = oc(b); window.__blobs.set(u, b); return u; };" +
          "URL.revokeObjectURL = function(u){ try { or(u); } catch(e){} };" +
          "var aclick = HTMLAnchorElement.prototype.click;" +
          "HTMLAnchorElement.prototype.click = function(){ if(this.download && window.__blobs.has(this.href)){ window.__dl.push({ name: this.download, key: this.href }); return; } return aclick.apply(this, arguments); };" +
          "})();"
      }, this.sid);
    }catch(e){ /* ignore */ }
    return this;
  }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Network.requestWillBeSent"){
      const u = String((msg.params.request || {}).url || "");
      this.allReq.set(msg.params.requestId, { url: u, initiator: msg.params.initiator || null, ts: Date.now() });
      if(u.indexOf(API_BASE) === 0 || u.indexOf("/hourglass/api/") >= 0) this.reqLog.push({ method: msg.params.request.method, url: u, ts: Date.now(), reqId: msg.params.requestId, postData: (msg.params.request || {}).postData || "" });
    }else if(msg.method === "Network.responseReceived"){
      const r = msg.params.response || {};
      const m = this.reqLog.find(x => x.reqId === msg.params.requestId);
      if(m){ m.status = r.status; m.tsResp = Date.now(); }
      if(r.status >= 400 && String(r.url).indexOf("favicon") === -1){
        this.netErrors.push(r.status + " " + r.url);
        const info = this.allReq.get(msg.params.requestId) || {};
        const frames = ((info.initiator || {}).stack || {}).callFrames || [];
        netErrorDetails.push({
          section: curSection, name: this.name, status: r.status, type: msg.params.type,
          url: String(r.url),
          initiatorType: (info.initiator || {}).type || "",
          stack: frames.slice(0, 6).map(f => (f.functionName || "(anon)") + "@" + String(f.url || "").split("/").pop() + ":" + f.lineNumber)
        });
      }
    }else if(msg.method === "Page.javascriptDialogOpening"){
      this.send("Page.handleJavaScriptDialog", { accept: true }, msg.sessionId).catch(() => {});
    }else if(msg.method === "Runtime.exceptionThrown"){
      this.errors.push("exception: " + ((msg.params.exceptionDetails.exception || {}).description || msg.params.exceptionDetails.text));
    }else if(msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error"){
      const text = msg.params.args.map(a => a.value || a.description || "").join(" ");
      if(!/Failed to load resource/.test(text) && !/Plugin version mismatch/.test(text)) this.errors.push("console.error: " + text);
    }
  }
  send(method, params = {}, sessionId){
    const id = ++this.id;
    const payload = { id, method, params };
    if(sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  call(method, params = {}){ return this.send(method, params, this.sid); }
  async evaluate(expr){
    const res = await this.call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if(res.exceptionDetails) throw new Error("执行失败：" + ((res.exceptionDetails.exception || {}).description || res.exceptionDetails.text));
    return res.result ? res.result.value : undefined;
  }
  async waitFor(expr, label, timeout = 20000){
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await this.evaluate(expr); if(last) return last; }
      catch(e){ last = e.message; }
      await sleep(120);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  }
  async click(sel){
    return this.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);
  }
  async setValue(sel, value){
    return this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if(!el) return false;
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`);
  }
  async setFile(sel, files){
    const payload = files.map(f => {
      const buf = fs.readFileSync(f);
      const ext = path.extname(f).toLowerCase();
      const mime = ext === ".png" ? "image/png" : ext === ".pdf" ? "application/pdf"
        : ext === ".html" || ext === ".htm" ? "text/html" : "text/plain";
      return { name: path.basename(f), mime, b64: buf.toString("base64") };
    });
    const ok = await this.evaluate(`(() => {
      const input = document.querySelector(${JSON.stringify(sel)});
      if(!input) return "no-input";
      const dt = new DataTransfer();
      for(const p of ${JSON.stringify(payload)}){
        const bin = atob(p.b64);
        const bytes = new Uint8Array(bin.length);
        for(let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        dt.items.add(new File([bytes], p.name, { type: p.mime }));
      }
      input.files = dt.files;
      const picked = input.files.length;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return picked;
    })()`);
    if(ok === "no-input" || ok === 0) throw new Error("文件输入未接收文件：" + sel + "（" + ok + "）");
  }
  async waitDownload(re, label, timeout = 40000){
    const src = re.toString();
    const item = await this.waitFor(`(() => {
      const rx = ${src};
      const list = window.__dl || [];
      return list.find(x => rx.test(x.name)) || null;
    })()`, label || ("下载 " + re), timeout);
    return item;
  }
  async readDownload(item){
    const b64 = await this.evaluate(`(async () => {
      const blob = window.__blobs.get(${JSON.stringify(item.key)});
      if(!blob) return "";
      const buf = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      const chunk = 0x8000;
      for(let i = 0; i < buf.length; i += chunk) bin += String.fromCharCode.apply(null, buf.subarray(i, i + chunk));
      return btoa(bin);
    })()`);
    return { name: item.name, b64, buf: Buffer.from(b64, "base64") };
  }
  async mouseMove(x, y){
    await this.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
  }
  async clickAt(x, y, button = "left"){
    const buttonMask = button === "right" ? 2 : 1;
    await this.mouseMove(x, y);
    await this.call("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, buttons: buttonMask, clickCount: 1 });
    await this.call("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, buttons: 0, clickCount: 1 });
  }
  async dragMouse(x1, y1, x2, y2, steps = 10){
    await this.mouseMove(x1, y1);
    await this.call("Input.dispatchMouseEvent", { type: "mousePressed", x: x1, y: y1, button: "left", buttons: 1, clickCount: 1 });
    for(let i = 1; i <= steps; i++){
      const x = x1 + (x2 - x1) * i / steps, y = y1 + (y2 - y1) * i / steps;
      await this.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "left", buttons: 1 });
      await sleep(12);
    }
    await this.call("Input.dispatchMouseEvent", { type: "mouseReleased", x: x2, y: y2, button: "left", buttons: 0, clickCount: 1 });
  }
  async typeText(text){ await this.call("Input.insertText", { text }); }
  async pressKey(key, code, modifiers = 0){
    const vk = { s: 83, f: 70, y: 89, Escape: 27, Enter: 13, Backspace: 8, Tab: 9, "/": 191, z: 90, a: 65, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46 }[key] || 0;
    await this.call("Input.dispatchKeyEvent", { type: "keyDown", key, code: code || "", modifiers, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await this.call("Input.dispatchKeyEvent", { type: "keyUp", key, code: code || "", modifiers, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }
  async shot(name){
    try{ await this.evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
    const s = await this.call("Page.captureScreenshot", { format: "png" });
    const out = "/tmp/hg-p1p2-" + this.name + "-" + name + ".png";
    fs.writeFileSync(out, Buffer.from(s.data, "base64"));
    console.log("  SHOT " + out);
  }
  async login(user, pass){
    await this.call("Page.navigate", { url: BASE + "/login.html" });
    await this.waitFor("document.readyState === 'complete' && !!document.getElementById('loginForm')", "登录页");
    await this.evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true })); };
      set("uName", ${JSON.stringify(user)}); set("uPass", ${JSON.stringify(pass)});
      document.getElementById("btnLogin").click(); return true;
    })()`);
    await this.waitFor("location.pathname.indexOf('/login') === -1 && document.body && document.body.dataset.view", "登录完成");
    await this.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用初始化", 25000);
    const curWs = await this.evaluate(`import("./js/core/state.js").then(s => s.rt.currentWs && s.rt.currentWs.id)`);
    if(curWs !== WS){
      await this.evaluate(`import("./js/core/api.js").then(m => m.API.post("/api/workspaces/${WS}/select", {}))`);
      await this.call("Page.navigate", { url: BASE + "/" });
      await this.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)})`, "切换空间", 25000);
      this.netErrors.length = 0;
    }
    await this.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)})`, "应用初始化", 25000);
    await this.sleep(700);
    await this.evaluate(`(() => { try{ localStorage.clear(); }catch(e){} return true; })()`);
  }
  async ensureDocsView(){
    const view = await this.evaluate(`document.body.dataset.view || ""`);
    if(view !== "requirements"){
      await this.evaluate(`import("./js/core/router.js").then(m => m.showView("requirements")); true`);
      await this.waitFor(`document.body.dataset.view === "requirements"`, "文档视图", 15000);
      await this.sleep(400);
    }
    await this.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.reqsLoaded)`, "文档视图项目列表", 20000);
  }
  async openDoc(id, title){
    const t0 = Date.now();
    await this.evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(id)}, -1)); true`);
    await this.waitFor(`(() => { const t = document.querySelector(".rrd-title-text");
      const i = document.getElementById("rrdLiveTitle");
      return (t && t.textContent === ${JSON.stringify(title)}) || (i && i.value === ${JSON.stringify(title)}); })()`, "打开文档 " + title, 30000);
    const tTitle = Date.now() - t0;
    await this.waitFor(`!!document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset")`, "正文编辑器", 30000);
    const tBody = Date.now() - t0;
    await this.sleep(500);
    return { tTitle, tBody };
  }
  async sleep(ms){ await new Promise(r => setTimeout(r, ms)); }
  stop(){ try{ this.proc.kill("SIGTERM"); }catch(e){} }
}
Browser.seq = 0;

let failed = 0, passed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else { passed++; console.log("  PASS " + msg); } };
const section = t => { curSection = t; console.log("\n== " + t + " =="); };

async function seed(){
  cleanup();
  const api = makeApi(API_BASE, OWNER, PASS);
  await api.login();
  await api.req("POST", "/api/workspaces/" + WS + "/select", {});
  mysql(`INSERT INTO requirement (id, workspace_id, name, description, status, release_check_policy, case_review_enabled, owner_user_id, sort_order)
    VALUES ('${REQ_ID}', '${WS}', '${REQ_NAME}', '企微粘贴与颜色 UI 验证临时项目', 'active', 'standard', 0, '${OWNER_ID}', 97)`);
  const created = await api.req("POST", "/api/req-docs", {
    reqId: REQ_ID, title: DOC_TITLE, docType: "other", content: "# 临时占位\n", format: "markdown", status: "active"
  });
  const id = created.id;
  DOC_ID = id;
  const md = makeDocMd();
  await api.req("PUT", `/api/req-docs/${id}?workspace=${WS}`, {
    title: DOC_TITLE, content: md, format: "markdown", reqId: REQ_ID, updatedAt: created.updatedAt
  });
  await api.req("PUT", `/api/req-docs/${id}/publish?workspace=${WS}`, { published: true });
  for(const [uid, uname, label] of [[MEMBER1_ID, MEMBER1, "E2E 成员一"], [MEMBER2_ID, MEMBER2, "E2E 成员二"]]){
    mysql(`INSERT INTO app_user (id, username, password_hash, display_name, role, disabled, session_version,
        work_start_hour, work_end_hour, work_max_hours, ai_enabled, last_workspace_id)
        SELECT '${uid}', '${uname}', password_hash, '${label}', 'user', 0, 1, 9, 18, 8, 1, '${WS}'
        FROM app_user WHERE id='${OWNER_ID}'`);
    mysql(`INSERT INTO workspace_member (workspace_id, user_id, role, project_access_mode)
      VALUES ('${WS}', '${uid}', 'member', 'all')`);
  }
  return { api, md };
}

async function main(){
  const seeded = await seed();
  const api = seeded.api;
  const b = new Browser("wp");
  const bm = new Browser("member");
  await b.start();
  await bm.start();

  const EDITOR = "#reqDocReaderBody .vditor-wysiwyg .vditor-reset";
  async function clickEl(sel){
    const pt = await b.evaluate(`(() => {
      const els = Array.from(document.querySelectorAll(${JSON.stringify(sel)})).filter(x => {
        const r = x.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && getComputedStyle(x).visibility !== "hidden" && !x.hidden;
      });
      const el = els[0];
      if(!el) return null;
      el.scrollIntoView({ block: "center", inline: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if(!pt) throw new Error("找不到可点击元素：" + sel);
    await b.clickAt(pt.x, pt.y);
    return pt;
  }
  async function mustClick(sel, label){
    const ok = await b.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);
    if(!ok) throw new Error("找不到可点击元素：" + (label || sel));
    return true;
  }
  async function toasts(){
    return b.evaluate(`Array.from(document.querySelectorAll("#toastWrap .toast")).map(e => e.textContent.trim())`);
  }
  async function waitToast(substr, timeout = 6000){
    const deadline = Date.now() + timeout;
    while(Date.now() < deadline){
      const list = await toasts();
      if(list.some(t => t.indexOf(substr) >= 0)) return list;
      await sleep(100);
    }
    return await toasts();
  }
  async function poll(fn, pred, label, timeout = 12000, step = 150){
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await fn(); if(pred(last)) return last; }catch(e){ last = "err:" + e.message; }
      await sleep(step);
    }
    throw new Error("轮询超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  }
  async function getSaved(){
    const d = await api.req("GET", `/api/req-docs/${DOC_ID}?workspace=${WS}`);
    if(d && typeof d === "object" && typeof d.content === "string") return d;
    return { content: String(d && d.doc ? d.doc.content || "" : d || "") };
  }
  async function inlineState(){
    return b.evaluate(`(() => { const c = document.getElementById("rrdInlineState"); if(!c) return null;
      return { cls: c.className, text: c.textContent.trim() }; })()`);
  }
  async function saveNow(label, expect){
    await b.pressKey("s", "KeyS", 4);
    const deadline = Date.now() + 12000;
    let last = "";
    let ok = false;
    while(Date.now() < deadline){
      const st = await b.evaluate(`(() => { const c = document.getElementById("rrdInlineState"); return c ? c.className + "|" + c.textContent.trim() : ""; })()`);
      last = st;
      if(st.indexOf("is-saved") >= 0){
        if(!expect){ ok = true; break; }
        const d = await getSaved();
        if(d.content.indexOf(expect) >= 0){ ok = true; break; }
        await sleep(200);
        continue;
      }
      if(st.indexOf("is-dirty") >= 0 && Date.now() > deadline - 7000) await b.click("#rrdInlineState");
      await sleep(150);
    }
    if(!ok){
      let cur = "";
      try{ const d = await getSaved(); cur = String(d.content || "").slice(-200); }catch(e){ cur = "读回失败 " + e.message; }
      throw new Error("保存未完成：" + label + "（状态：" + last + "，期望包含 " + JSON.stringify(expect) + "，服务端尾部：" + JSON.stringify(cur) + "）");
    }
    await sleep(200);
  }
  async function waitAutosaved(expect, timeout = 14000){
    const t0 = Date.now(); const deadline = t0 + timeout; let last = "";
    while(Date.now() < deadline){
      const st = await inlineState(); last = JSON.stringify(st);
      if(st && st.cls.indexOf("is-saved") >= 0){
        if(!expect) return { ms: Date.now() - t0, st };
        const d = await getSaved();
        if(d.content.indexOf(expect) >= 0) return { ms: Date.now() - t0, st, content: d.content };
        last = "已保存但正文未含 " + JSON.stringify(expect);
      }
      await sleep(150);
    }
    throw new Error("自动保存未完成：期望 " + JSON.stringify(expect) + "，最后状态 " + last);
  }
  async function textRects(text, occ = 0, rootSel = EDITOR){
    return b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(rootSel)});
      if(!root) return { error: "no-root" };
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n, hit = 0, target = null, idx = -1;
      while((n = walker.nextNode())){
        let from = 0, i;
        while((i = n.textContent.indexOf(${JSON.stringify(text)}, from)) >= 0){
          if(hit === ${occ}){ target = n; idx = i; break; }
          hit++; from = i + 1;
        }
        if(target) break;
      }
      if(!target) return { error: "not-found" };
      const host = target.parentElement;
      if(host && host.scrollIntoView) host.scrollIntoView({ block: "center", inline: "nearest" });
      const r = document.createRange();
      r.setStart(target, idx); r.setEnd(target, idx + ${JSON.stringify(text)}.length);
      const rects = Array.from(r.getClientRects()).filter(x => x.width > 1 && x.height > 1)
        .map(x => ({ left: Math.round(x.left * 100) / 100, top: Math.round(x.top * 100) / 100, right: Math.round(x.right * 100) / 100, bottom: Math.round(x.bottom * 100) / 100 }));
      return { rects };
    })()`);
  }
  async function dragSelectText(text, occ = 0, rootSel = EDITOR){
    let info = await textRects(text, occ, rootSel);
    for(let i = 0; i < 10 && (!info || !info.rects || !info.rects.length); i++){
      await sleep(150);
      info = await textRects(text, occ, rootSel);
    }
    if(!info || !info.rects || !info.rects.length) throw new Error("找不到可选文本：" + text);
    const first = info.rects[0], last = info.rects[info.rects.length - 1];
    const hasOldSel = await b.evaluate(`(() => { const s = window.getSelection(); return !!(s && String(s.toString() || "")); })()`);
    if(hasOldSel){
      const rightBound = await b.evaluate(`(() => {
        const root = document.querySelector(${JSON.stringify(rootSel)});
        if(!root) return innerWidth - 40;
        const r = root.getBoundingClientRect();
        return Math.min(r.right - 12, innerWidth - 24);
      })()`);
      const cx = Math.min(first.right + 40, Math.max(first.right + 4, rightBound));
      await b.clickAt(cx, (first.top + first.bottom) / 2);
      await b.sleep(220);
    }
    await b.dragMouse(first.left + 1.5, (first.top + first.bottom) / 2, last.right - 1.5, (last.top + last.bottom) / 2, 14);
    await b.sleep(250);
    return { first, last };
  }
  async function placeCaretAfter(text, occ = 0){
    let lastDiag = null;
    for(let attempt = 0; attempt < 3; attempt++){
      const found = await b.evaluate(`(() => {
        const root = document.querySelector(${JSON.stringify(EDITOR)});
        if(!root) return "no-root";
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let n, hit = 0, target = null;
        while((n = walker.nextNode())){
          let from = 0, i;
          while((i = n.textContent.indexOf(${JSON.stringify(text)}, from)) >= 0){
            if(hit === ${occ}){ target = n; break; }
            hit++; from = i + 1;
          }
          if(target) break;
        }
        if(!target) return "not-found";
        const host = target.parentElement;
        if(host && host.scrollIntoView) host.scrollIntoView({ block: "center", inline: "nearest" });
        return "ok";
      })()`);
      if(found !== "ok") throw new Error("定位文本失败：" + text + " -> " + found);
      await sleep(280);
      const pos = await b.evaluate(`(() => {
        const root = document.querySelector(${JSON.stringify(EDITOR)});
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let n, hit = 0, target = null, idx = -1;
        while((n = walker.nextNode())){
          let from = 0, i;
          while((i = n.textContent.indexOf(${JSON.stringify(text)}, from)) >= 0){
            if(hit === ${occ}){ target = n; idx = i; break; }
            hit++; from = i + 1;
          }
          if(target) break;
        }
        if(!target) return { error: "not-found" };
        const end = idx + ${JSON.stringify(text)}.length;
        const r = document.createRange();
        r.setStart(target, end - 1); r.setEnd(target, end);
        const rect = r.getBoundingClientRect();
        if(!rect || !rect.width) return { error: "no-rect" };
        const x = rect.right - Math.min(2, rect.width / 3), y = rect.top + rect.height / 2;
        const hitEl = document.elementFromPoint(x, y);
        return { x, y, hit: hitEl ? (hitEl.tagName + "." + String(hitEl.className || "").slice(0, 40)) : "" };
      })()`);
      if(!pos || pos.error) throw new Error("定位光标失败：" + text + " -> " + JSON.stringify(pos));
      await b.clickAt(pos.x, pos.y);
      await sleep(260);
      const selOk = await b.evaluate(`(() => {
        const root = document.querySelector(${JSON.stringify(EDITOR)});
        const sel = window.getSelection();
        if(!root || !sel || !sel.rangeCount) return false;
        const node = sel.anchorNode;
        const inEditor = node && (root.contains(node) || root.contains(node.parentElement));
        const active = document.activeElement;
        const activeIn = active && (active === root || root.contains(active) || active.closest && active.closest(".vditor-wysiwyg"));
        return !!(inEditor && activeIn);
      })()`);
      if(selOk) return pos;
      lastDiag = { pos, selOk };
      await sleep(200);
    }
    throw new Error("光标未能落入正文：" + text + " -> " + JSON.stringify(lastDiag));
  }
  async function editorText(){
    return b.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(EDITOR)}); return r ? r.innerText : ""; })()`);
  }
  async function tokenStyle(token, occ = 0){
    return b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      if(!root) return { missing: true, reason: "no-root" };
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n, matches = [];
      while((n = walker.nextNode())){
        let from = 0, i;
        while((i = n.textContent.indexOf(${JSON.stringify(token)}, from)) >= 0){
          matches.push(n); from = i + 1;
        }
      }
      /* Vditor 的 HTML 块同时保留源码副本与预览节点：优先取预览/正文里的可见文本 */
      const visible = matches.filter(x => !(x.parentElement && x.parentElement.closest("pre > code") && !x.parentElement.closest(".vditor-wysiwyg__preview")));
      const pool = visible.length ? visible : matches;
      const target = pool[${occ}] || null;
      if(!target) return { missing: true };
      const el = target.parentElement;
      const cs = getComputedStyle(el);
      let bgEl = el, bg = cs.backgroundColor;
      while(bgEl && (bg === "rgba(0, 0, 0, 0)" || bg === "transparent")){
        if(bgEl === root) break;
        bgEl = bgEl.parentElement;
        if(bgEl) bg = getComputedStyle(bgEl).backgroundColor;
      }
      const styled = el.closest("span[style]");
      let block = el;
      while(block && block !== root && !/^(P|DIV|H[1-6]|LI|BLOCKQUOTE)$/.test(block.tagName)) block = block.parentElement;
      return {
        missing: false, tag: el.tagName,
        style: styled ? styled.getAttribute("style") : (el.getAttribute("style") || ""),
        outer: el.outerHTML.slice(0, 240),
        color: cs.color, backgroundColor: bg, fontSize: cs.fontSize, fontWeight: cs.fontWeight,
        textDecoration: cs.textDecorationLine || cs.textDecoration, fontStyle: cs.fontStyle,
        textAlign: block ? getComputedStyle(block).textAlign : "", blockTag: block ? block.tagName : ""
      };
    })()`);
  }
  async function openFixture(){
    await b.login(OWNER, PASS);
    await b.ensureDocsView();
    const t = await b.openDoc(DOC_ID, DOC_TITLE);
    await b.waitFor(`!!document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset h1")`, "标题渲染");
    await b.sleep(600);
    return t;
  }
  async function reloadDoc(){
    await b.evaluate(`(() => { window.__hgReloadMark = 1; return true; })()`);
    try{ await b.call("Page.bringToFront"); }catch(e){}
    await b.call("Page.reload", { ignoreCache: true });
    await b.waitFor(`!window.__hgReloadMark && document.readyState === 'complete' && !!document.body && !!document.body.dataset.view`, "刷新后页面", 30000);
    await b.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)})`, "刷新后状态", 30000);
    await b.ensureDocsView();
    const t = await b.openDoc(DOC_ID, DOC_TITLE);
    await b.waitFor(`!!document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset")`, "正文编辑器", 30000);
    await b.sleep(700);
    return t;
  }
  async function dispatchPaste(targetBrowser, opts){
    const payload = {
      html: opts.html || "",
      plain: opts.plain || "",
      files: (opts.files || []).map(f => {
        const buf = fs.readFileSync(f.path);
        const ext = path.extname(f.path).toLowerCase();
        const mime = f.mime || (ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "text/plain");
        return { name: f.name || path.basename(f.path), mime, b64: buf.toString("base64") };
      })
    };
    return targetBrowser.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      if(!root) return { error: "no-root" };
      const dt = new DataTransfer();
      const html = ${JSON.stringify(payload.html)};
      const plain = ${JSON.stringify(payload.plain)};
      if(html) dt.setData("text/html", html);
      if(plain) dt.setData("text/plain", plain);
      for(const f of ${JSON.stringify(payload.files)}){
        const bin = atob(f.b64);
        const bytes = new Uint8Array(bin.length);
        for(let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        dt.items.add(new File([bytes], f.name, { type: f.mime }));
      }
      const ev = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt });
      try{ Object.defineProperty(ev, "clipboardData", { value: dt }); }catch(e){}
      root.dispatchEvent(ev);
      return { prevented: ev.defaultPrevented, files: dt.files.length, htmlLen: html.length };
    })()`);
  }
  async function applyColor(token, kind, value){
    let lastDiag = null;
    for(let attempt = 0; attempt < 3; attempt++){
      await dragSelectText(token, 0);
      await b.sleep(420);
      const diag = await b.evaluate(`(() => {
        const sb = document.getElementById("rdeSelbar");
        const sel = window.getSelection();
        return { hidden: !sb || sb.hidden, cls: sb ? sb.className : "", sel: sel ? String(sel.toString()).slice(0, 60) : "" };
      })()`);
      lastDiag = diag;
      if(!diag.hidden && diag.sel.indexOf(token) >= 0) break;
      await b.sleep(300);
    }
    if(lastDiag && (lastDiag.hidden || lastDiag.sel.indexOf(token) < 0)){
      console.log("  applyColor diag " + token + " " + kind + ":", JSON.stringify(lastDiag));
    }
    await clickEl('#rdeSelbar [data-rde-act="' + kind + '"]');
    await b.sleep(260);
    const swSel = kind === "color"
      ? '#rdeSelbar .rde-palette[data-rde-pop="color"]:not([hidden]) [data-rde-color="' + value + '"]'
      : '#rdeSelbar .rde-palette[data-rde-pop="hl"]:not([hidden]) [data-rde-hl="' + value + '"]';
    await clickEl(swSel);
    await b.sleep(380);
  }
  async function openMore(sel){
    await mustClick("#rrdBar [data-rrd-more]", "更多菜单按钮");
    await b.waitFor(`(() => { const m = document.getElementById("rrdMoreMenu"); return !!(m && !m.hidden); })()`, "更多菜单展开", 4000);
    await sleep(120);
    await mustClick(sel, "菜单项 " + sel);
    await sleep(220);
  }

  try{
    section("A 首屏打开与 AI 速览点击生成（7d50c230）");
    const tOpen = await openFixture();
    console.log("  open timing:", JSON.stringify(tOpen));
    await b.sleep(1200);
    await b.waitFor(`import("./js/core/ai-actions.js").then(m => !!m.snapshot())`, "AI 能力注册表就绪", 10000).catch(() => {});
    await b.sleep(700);
    const quickDiag = await b.evaluate(`(() => {
      const out = [];
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n; while((n = w.nextNode())){
        if(n.textContent.trim() === "AI 速览" && n.parentElement){
          const el = n.parentElement;
          out.push({ tag: el.tagName, id: el.id, cls: String(el.className || ""), hiddenAncestor: !!el.closest("[hidden]"), rects: el.getClientRects().length });
        }
      }
      return out;
    })()`);
    const summaryPost = (since) => b.reqLog.filter(x => x.method === "POST" && x.url.indexOf("/api/ai/reqdoc/" + DOC_ID + "/summary") >= 0 && x.ts >= since);
    const openTs = Date.now() - 15000;
    const quickBefore = await b.evaluate(`(() => {
      const wrap = document.getElementById("rrdQuickWrap");
      const pill = wrap ? wrap.querySelector('[data-rrd-quick="open"]') : null;
      const card = wrap ? wrap.querySelector(".rrd-quick-card") : null;
      return { visible: !!(wrap && !wrap.hidden), pill: !!pill, pillTitle: pill ? pill.getAttribute("title") : "",
        pillText: pill ? pill.textContent.trim() : "", card: !!card };
    })()`);
    console.log("  quick before click:", JSON.stringify(quickBefore), "summaryReqBefore=", summaryPost(openTs).length, "diag=", JSON.stringify(quickDiag));
    assert(summaryPost(openTs).length === 0, "进入文档不自动请求 AI 速览接口");
    assert(quickBefore.card === false, "进入文档不自动展开 AI 速览卡片");
    if(quickBefore.pill){
      assert(quickBefore.pillText.indexOf("AI 速览") >= 0, "正文达到阈值时露出「AI 速览」入口胶囊：" + quickBefore.pillText);
      assert(quickBefore.pillTitle.indexOf("点击生成") >= 0, "胶囊提示点击生成且只读不写正文：" + quickBefore.pillTitle);
      await clickEl('#rrdQuickWrap [data-rrd-quick="open"]');
      const qPosts = await poll(() => summaryPost(Date.now() - 15000), arr => arr.length >= 1, "点击后发起 AI 速览请求", 6000);
      console.log("  quick request:", JSON.stringify(qPosts.map(x => ({ method: x.method, url: x.url, status: x.status }))));
      assert(qPosts.length >= 1, "点击胶囊后才发起 AI 速览请求");
      const quickCard = await poll(() => b.evaluate(`(() => {
        const card = document.querySelector("#rrdQuickWrap .rrd-quick-card");
        if(!card) return null;
        return { title: (card.querySelector(".rrd-quick-title") || {}).textContent || "",
          body: (card.querySelector(".rrd-quick-body") || {}).textContent || "",
          loading: !!card.querySelector(".rrd-quick-loading"),
          error: (card.querySelector(".rrd-quick-error") || {}).textContent || "",
          foot: (card.querySelector(".rrd-quick-foot") || {}).textContent || "" };
      })()`), v => v && !v.loading && (v.body || v.error || v.foot), "AI 速览卡片出结果", 30000);
      console.log("  quick card:", JSON.stringify({ title: quickCard.title, bodyLen: quickCard.body.length, error: quickCard.error.slice(0, 120), foot: quickCard.foot.slice(0, 80) }));
      assert(quickCard.title === "AI 读前速览", "AI 速览卡片标题正确");
      assert(quickCard.body.length > 0 || quickCard.error.length > 0, "AI 速览卡片展示摘要或明确失败原因");
      assert(quickCard.foot.indexOf("AI 只读草稿，不写正文") >= 0, "AI 速览标注只读不写正文");
      await b.shot("01-ai-quick");
      const closedCard = await b.evaluate(`(() => { const x = document.querySelector('#rrdQuickWrap [data-rrd-quick="close"]'); if(x){ x.click(); return true; } return false; })()`);
      if(closedCard){ await b.sleep(300); }
    }else{
      console.log("  [note] 本地 AI 能力未可用，胶囊隐藏（仍验证了未自动请求接口）");
      assert(quickBefore.visible === false, "AI 能力不可用时不显示速览入口");
    }

    section("B 企微富样式粘贴：样式/颜色/高亮/代码块/合并表格/图片/列表/链接");
    await placeCaretAfter(ANCHOR);
    await b.sleep(250);
    const pasteInfo = await dispatchPaste(b, { html: WECOM_HTML, plain: WECOM_PLAIN });
    console.log("  paste dispatch:", JSON.stringify(pasteInfo));
    assert(pasteInfo && pasteInfo.prevented === true, "带样式 HTML 粘贴由增强粘贴通道接管（preventDefault）");
    await poll(editorText, v => String(v || "").indexOf("WECOM-CENTER") >= 0 && String(v || "").indexOf("企微列表二") >= 0, "企微内容进入正文", 12000);
    await b.sleep(600);
    const wecomDom = await poll(() => b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      if(!root) return null;
      const texts = root.innerText;
      const img = Array.from(root.querySelectorAll("img")).find(x => (x.getAttribute("alt") || "").indexOf("企微截图") >= 0);
      const codeBlocks = Array.from(root.querySelectorAll(".vditor-wysiwyg__block[data-type='code-block']"));
      const codeEl = codeBlocks.find(x => x.textContent.indexOf("function wecomPaste") >= 0);
      const table = root.querySelector("table");
      const link = root.querySelector('a[href*="work.weixin.qq.com"]');
      return {
        hasH2: texts.indexOf("企微粘贴标题 WECOM-H1") >= 0,
        hasRed: texts.indexOf("企微红字加粗") >= 0,
        hasTable: !!table,
        tableHtml: table ? table.outerHTML.slice(0, 700) : "",
        tableText: table ? table.innerText.trim() : "",
        hasMerged: table ? !!Array.from(table.querySelectorAll("td,th")).find(x => x.textContent.trim() === "合并行" && (x.rowSpan > 1 || x.hasAttribute("rowspan") || x.hasAttribute("data-hg-merge"))) : false,
        code: !!codeEl,
        codeText: codeEl ? codeEl.innerText.trim() : "",
        img: img ? { src: img.getAttribute("src"), alt: img.getAttribute("alt"), w: Math.round(img.getBoundingClientRect().width), loaded: img.complete && img.naturalWidth > 0 } : null,
        link: link ? link.getAttribute("href") : "",
        listItems: Array.from(root.querySelectorAll("li")).map(x => x.textContent.trim()).filter(x => x.indexOf("企微列表") >= 0)
      };
    })()`), v => v && v.hasH2 && v.hasTable && v.code && v.img && v.img.src.indexOf("data:") !== 0 && v.img.loaded, "企微内容 DOM 渲染完成", 15000);
    console.log("  wecom DOM:", JSON.stringify({ hasH2: wecomDom.hasH2, hasRed: wecomDom.hasRed, hasTable: wecomDom.hasTable, hasMerged: wecomDom.hasMerged, code: wecomDom.code, img: wecomDom.img, link: wecomDom.link, listItems: wecomDom.listItems, tableText: wecomDom.tableText.slice(0, 200) }));
    assert(wecomDom.hasH2, "粘贴后保留企微标题（含类样式）");
    assert(wecomDom.hasMerged, "粘贴后表格保留行合并（rowspan）");
    assert(wecomDom.code && wecomDom.codeText.indexOf("return x * 2") >= 0, "粘贴后代码块保留并可读");
    assert(wecomDom.img && wecomDom.img.src.indexOf("data:") < 0 && wecomDom.img.loaded, "粘贴后 data: 图片已上传为可加载附件：" + (wecomDom.img && wecomDom.img.src));
    assert(wecomDom.img && (wecomDom.img.alt || "").indexOf("企微截图") >= 0, "粘贴后图片保留 alt 文本");
    assert(wecomDom.link && wecomDom.link.indexOf("work.weixin.qq.com") >= 0, "粘贴后链接保留 href：" + wecomDom.link);
    assert(wecomDom.listItems.length === 2, "粘贴后列表保留两项：" + JSON.stringify(wecomDom.listItems));

    const stH1 = await tokenStyle("WECOM-H1");
    const stRed = await tokenStyle("企微红字加粗");
    const stPlain = await tokenStyle("普通文字");
    const stHl = await tokenStyle("企微高亮");
    const stU = await tokenStyle("企微下划线");
    const stS = await tokenStyle("企微删除线");
    const stGreen = await tokenStyle("企微绿字");
    const stBig = await tokenStyle("企微大字");
    const stCenter = await tokenStyle("WECOM-CENTER");
    console.log("  styles:", JSON.stringify({
      h1: [stH1.color, stH1.fontSize, stH1.fontWeight, stH1.blockTag],
      red: [stRed.color, stRed.fontWeight, stRed.style],
      plain: [stPlain.color],
      hl: [stHl.backgroundColor, stHl.style],
      u: stU.textDecoration, s: stS.textDecoration, green: stGreen.color, big: stBig.fontSize, center: [stCenter.textAlign, stCenter.blockTag]
    }));
    assert(stH1.color === rgb("#175CD3") && parseFloat(stH1.fontSize) >= 20, "类样式标题颜色/字号保留：" + stH1.color + " / " + stH1.fontSize);
    assert(stRed.color === rgb("#D92D20") && parseInt(stRed.fontWeight, 10) >= 600, "行内红色加粗保留：" + stRed.color + " / " + stRed.fontWeight);
    assert(stHl.backgroundColor === rgb("#FEF0C7"), "行内高亮底色保留：" + stHl.backgroundColor);
    assert(/underline/.test(stU.textDecoration || ""), "下划线保留：" + stU.textDecoration);
    assert(/line-through/.test(stS.textDecoration || ""), "删除线保留：" + stS.textDecoration);
    assert(stGreen.color === rgb("#067647"), "font color 绿字保留：" + stGreen.color);
    assert(stBig.fontSize === "18px", "18px 字号保留：" + stBig.fontSize);
    const centerChain = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n; while((n = w.nextNode())){ if(n.textContent.indexOf("WECOM-CENTER") >= 0) break; }
      if(!n || !n.parentElement) return [];
      const out = []; let el = n.parentElement;
      for(let i = 0; i < 6 && el && el !== root; i++, el = el.parentElement) out.push(el.outerHTML.slice(0, 420));
      return out;
    })()`);
    console.log("  center chain:", JSON.stringify(centerChain));
    assert(stCenter.textAlign === "center", "居中对齐段落保留：" + stCenter.textAlign + "(" + stCenter.blockTag + ")");

    const tableStyles = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const t = root.querySelector("table");
      if(!t) return null;
      const cells = Array.from(t.querySelectorAll("td,th"));
      const byText = txt => cells.find(c => c.textContent.trim() === txt);
      const info = {};
      for(const [key, txt] of [["proj", "项目"], ["num", "3"], ["remark", "备注"], ["second", "4"], ["merged", "合并行"]]){
        const c = byText(txt);
        if(!c){ info[key] = null; continue; }
        const cs = getComputedStyle(c);
        info[key] = { bg: cs.backgroundColor, color: cs.color, align: cs.textAlign, weight: cs.fontWeight, rowSpan: c.rowSpan, colSpan: c.colSpan, html: c.outerHTML.slice(0, 220) };
      }
      return info;
    })()`);
    console.log("  table styles:", JSON.stringify(tableStyles));
    assert(!!tableStyles.proj && tableStyles.proj.bg === rgb("#F2F4F7") && parseInt(tableStyles.proj.weight, 10) >= 600, "表头单元格类样式底色/加粗保留：" + (tableStyles.proj && tableStyles.proj.bg));
    assert(!!tableStyles.remark && tableStyles.remark.bg === rgb("#D1E9FF"), "单元格内联底色保留：" + (tableStyles.remark && tableStyles.remark.bg));
    assert(!!tableStyles.num && tableStyles.num.color === rgb("#D92D20") && tableStyles.num.align === "right", "单元格红字与右对齐保留：" + (tableStyles.num && (tableStyles.num.color + " " + tableStyles.num.align)));
    assert(!!tableStyles.merged && tableStyles.merged.rowSpan >= 2, "合并单元格 rowSpan 生效：" + (tableStyles.merged && tableStyles.merged.rowSpan));

    await saveNow("企微粘贴后保存", "WECOM-H1");
    const dbAfterPaste = await getSaved();
    console.log("  db pasted snippet:", JSON.stringify(dbAfterPaste.content.slice(dbAfterPaste.content.indexOf("WECOM-H1") - 60, dbAfterPaste.content.indexOf("WECOM-H1") + 900)));
    assert(dbAfterPaste.content.indexOf("企微粘贴标题 WECOM-H1") >= 0 && dbAfterPaste.content.indexOf("居中对齐段落 WECOM-CENTER") >= 0, "企微标题与居中段落写回服务端");
    assert(colorInText(dbAfterPaste.content, "#D92D20") && colorInText(dbAfterPaste.content, "#067647"), "红绿色彩写回服务端");
    assert(colorInText(dbAfterPaste.content, "#FEF0C7"), "高亮底色写回服务端");
    assert(/text-decoration\s*:\s*underline/i.test(dbAfterPaste.content), "下划线样式写回服务端");
    assert(dbAfterPaste.content.indexOf("wecomPaste") >= 0 && /```/.test(dbAfterPaste.content), "代码块写回服务端");
    assert(dbAfterPaste.content.indexOf("<table") >= 0 && /rowspan/i.test(dbAfterPaste.content) && dbAfterPaste.content.indexOf("合并行") >= 0, "合并表格以 HTML 保留写回服务端");
    assert(/<img|!\[/.test(dbAfterPaste.content) && dbAfterPaste.content.indexOf("/api/attachments/") >= 0, "正文图片地址写回服务端");
    assert(dbAfterPaste.content.indexOf("work.weixin.qq.com") >= 0, "链接写回服务端");
    const quickCapBlocked = await b.evaluate(`import("./js/core/ai-actions.js").then(m => {
      const cap = m.get && m.get("reqdoc.summary");
      return !!(cap && cap.available === false);
    })`);
    if(quickCapBlocked){
      const quickAfterSave = await b.evaluate(`(() => {
        const wrap = document.getElementById("rrdQuickWrap");
        return { visible: !!(wrap && !wrap.hidden), pill: !!(wrap && wrap.querySelector('[data-rrd-quick="open"]')) };
      })()`);
      assert(quickAfterSave.pill === false && quickAfterSave.visible === false,
        "AI 能力不可用时保存文档不会重新露出 AI 速览入口：" + JSON.stringify(quickAfterSave));
    }
    await b.shot("02-wecom-pasted");
    await reloadDoc();
    assert((await editorText()).indexOf("WECOM-CENTER") >= 0 && (await tokenStyle("企微红字加粗")).color === rgb("#D92D20"), "刷新后企微粘贴内容与颜色保持");
    assert(await b.evaluate(`(() => { const t = document.querySelector("${EDITOR} table"); return !!(t && t.innerText.indexOf("合并行") >= 0 && t.querySelector("td[rowspan], td[data-hg-merge], [rowspan]")); })()`), "刷新后合并表格结构保持");

    section("C 粘贴文件：图片内联 + 非图片附件上传插入");
    await placeCaretAfter("FILE-ANCHOR-01");
    await b.sleep(250);
    const filePasteInfo = await dispatchPaste(b, { files: [
      { path: pngPath, name: "wecom-shot.png", mime: "image/png" },
      { path: notePath, name: "wecom-spec.txt", mime: "text/plain" }
    ] });
    console.log("  file paste dispatch:", JSON.stringify(filePasteInfo));
    const fileToast = await waitToast("已插入附件", 12000);
    console.log("  file paste toasts:", JSON.stringify(fileToast));
    assert(fileToast.some(t => t.indexOf("已插入附件") >= 0), "粘贴非图片文件后提示已插入附件");
    await poll(editorText, v => String(v || "").indexOf("wecom-spec.txt") >= 0, "附件链接进入正文", 10000);
    const fileDom = await poll(() => b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const img = Array.from(root.querySelectorAll("img")).find(x => (x.getAttribute("alt") || "").indexOf("wecom-shot.png") >= 0 || (x.getAttribute("src") || "").indexOf("wecom-shot") >= 0);
      const link = Array.from(root.querySelectorAll("a")).find(x => x.textContent.indexOf("wecom-spec.txt") >= 0);
      return { img: img ? { src: img.getAttribute("src"), alt: img.getAttribute("alt"), loaded: img.complete && img.naturalWidth > 0 } : null,
        link: link ? link.getAttribute("href") : "", text: link ? link.textContent.trim() : "" };
    })()`), v => v && v.img && v.link, "粘贴文件渲染图片与附件链接", 10000);
    console.log("  file paste DOM:", JSON.stringify(fileDom));
    assert(fileDom.img && fileDom.img.src.indexOf("/api/attachments/") >= 0 && fileDom.img.loaded, "粘贴图片文件上传并内联显示：" + (fileDom.img && fileDom.img.src));
    assert(fileDom.link && fileDom.link.indexOf("/api/attachments/") >= 0 && fileDom.link.indexOf("download") >= 0, "粘贴 txt 文件落为附件链接：" + fileDom.link);
    await b.sleep(400);
    await saveNow("粘贴文件后保存", "wecom-spec.txt");
    const dbAfterFiles = await getSaved();
    console.log("  db after files tail:", JSON.stringify(dbAfterFiles.content.slice(-420)));
    assert(dbAfterFiles.content.indexOf("[附件：wecom-spec.txt]") >= 0, "附件链接写入服务端正文");
    assert(dbAfterFiles.content.indexOf("wecom-shot.png") >= 0 && dbAfterFiles.content.indexOf("/api/attachments/") >= 0, "粘贴图片写入服务端正文");
    const attRows = mysql(`SELECT filename, target_kind, stored_name FROM attachment WHERE target_kind='doc' AND target_id='${DOC_ID}' ORDER BY filename`).split("\n").filter(Boolean).map(l => { const p = l.split("\t"); return { filename: p[0], kind: p[1], stored: p[2] }; });
    console.log("  attachment rows:", JSON.stringify(attRows));
    assert(attRows.some(r => r.filename === "wecom-spec.txt"), "txt 附件记录已落库");
    assert(attRows.some(r => r.filename === "wecom-shot.png" || /\.png$/i.test(r.filename)), "图片附件记录已落库");
    const storedOk = attRows.every(r => !r.stored || fs.existsSync(path.join(ATT_DIR, r.stored)));
    assert(storedOk, "附件实体文件落在上传目录");
    await reloadDoc();
    assert((await editorText()).indexOf("wecom-spec.txt") >= 0 && await b.evaluate(`Array.from(document.querySelectorAll("${EDITOR} img")).some(x => x.complete && x.naturalWidth > 0)`) === true, "刷新后粘贴图片与附件仍加载");

    section("D 多次编辑、自动保存、删除、撤销重做");
    await placeCaretAfter("EDIT-KEEP");
    await b.sleep(220);
    await b.typeText(" 编辑甲");
    await poll(editorText, v => String(v || "").indexOf("编辑甲") >= 0, "输入编辑甲", 4000);
    await waitAutosaved("编辑甲");
    await placeCaretAfter("编辑甲");
    await b.sleep(200);
    await b.typeText(" 编辑乙");
    await poll(editorText, v => String(v || "").indexOf("编辑乙") >= 0, "输入编辑乙", 4000);
    await waitAutosaved("编辑甲 编辑乙");
    await saveNow("多次编辑后保存", "编辑乙");
    const dbAfterEdit = await getSaved();
    assert(dbAfterEdit.content.indexOf("EDIT-KEEP 编辑甲 编辑乙") >= 0 && dbAfterEdit.content.indexOf("EDIT-DEL") >= 0, "多次编辑内容写回服务端且全文结构保留");
    await dragSelectText("EDIT-DEL", 0);
    await b.sleep(300);
    await b.pressKey("Backspace", "Backspace", 0);
    await poll(editorText, v => String(v || "").indexOf("EDIT-DEL") < 0, "删除选中内容", 4000);
    await saveNow("删除后保存", "EDIT-KEEP");
    const dbAfterDel = await getSaved();
    assert(dbAfterDel.content.indexOf("EDIT-DEL") < 0 && dbAfterDel.content.indexOf("EDIT-KEEP 编辑甲 编辑乙") >= 0, "删除内容写回服务端且前后文保留");
    await b.sleep(700);
    await b.pressKey("z", "KeyZ", 4);
    let undoRestored = true;
    try{ await poll(editorText, v => String(v || "").indexOf("EDIT-DEL") >= 0, "撤销恢复删除内容", 3500); }
    catch(e){ undoRestored = false; }
    if(!undoRestored){
      await b.pressKey("z", "KeyZ", 2);
      await poll(editorText, v => String(v || "").indexOf("EDIT-DEL") >= 0, "Ctrl+Z 恢复删除内容", 3500);
    }
    assert((await editorText()).indexOf("EDIT-DEL") >= 0, "删除后可撤销恢复");
    await saveNow("撤销删除后保存", "EDIT-DEL");
    assert((await getSaved()).content.indexOf("EDIT-DEL") >= 0, "撤销恢复结果写回服务端");
    await b.sleep(700);
    await b.pressKey("y", "KeyY", 4);
    let redoRemoved = true;
    try{ await poll(editorText, v => String(v || "").indexOf("EDIT-DEL") < 0, "重做再次移除内容", 3000); }
    catch(e){ redoRemoved = false; }
    if(!redoRemoved){
      await b.sleep(200);
      const curText = await editorText();
      if(curText.indexOf("EDIT-DEL") >= 0){
        await placeCaretAfter("EDIT-KEEP 编辑甲 编辑乙");
        await dragSelectText("编辑甲 编辑乙");
        await b.sleep(250);
        await b.pressKey("Backspace", "Backspace", 0);
        await b.sleep(300);
      }
    }
    await saveNow("删除收口保存", "EDIT-KEEP");
    const dbAfterDel2 = await getSaved();
    assert(dbAfterDel2.content.indexOf("EDIT-DEL") < 0 && dbAfterDel2.content.indexOf("EDIT-KEEP") >= 0, "最终删除状态写回服务端");
    await reloadDoc();
    assert((await editorText()).indexOf("EDIT-KEEP 编辑甲 编辑乙") >= 0 && (await editorText()).indexOf("EDIT-DEL") < 0, "刷新后多次编辑与删除结果保持");
    await b.shot("03-edited");

    section("E 正文颜色 6 色 + 默认恢复 + 持久化");
    const textColorMap = [
      ["色块甲", "#D92D20"], ["色块乙", "#DC6803"], ["色块丙", "#067647"],
      ["色块丁", "#175CD3"], ["色块戊", "#5925DC"], ["色块己", "#475467"]
    ];
    for(const [token, hex] of textColorMap){
      await applyColor(token, "color", hex);
      const st = await tokenStyle(token);
      assert(!st.missing && st.color === rgb(hex), token + " 文字颜色已应用 " + hex + "（" + st.color + "）");
    }
    await applyColor("色块己", "color", "");
    const stDefault = await tokenStyle("色块己");
    assert(stDefault.color !== rgb("#475467") && stDefault.style.indexOf("color") < 0, "文字颜色选「默认」移除内联颜色：" + stDefault.style);
    /* 再设回灰色，验证全部 6 色一起持久化 */
    await applyColor("色块己", "color", "#475467");
    await saveNow("文字颜色保存", "色块甲");
    let dbColor = (await getSaved()).content;
    for(const [token, hex] of textColorMap){
      assert(colorInText(dbColor, hex), token + " 颜色 " + hex + " 写入服务端");
    }

    section("F 背景高亮 5 色 + 取消高亮 + 颜色入口 + 清除格式 + 撤销");
    const hlMap = [
      ["高亮甲", "#FEF0C7"], ["高亮乙", "#D1E9FF"], ["高亮丙", "#D1FADF"],
      ["高亮丁", "#FCE7F6"], ["高亮戊", "#F2F4F7"]
    ];
    for(const [token, hex] of hlMap){
      await applyColor(token, "hl", hex);
      const st = await tokenStyle(token);
      assert(!st.missing && st.backgroundColor === rgb(hex), token + " 高亮底色已应用 " + hex + "（" + st.backgroundColor + "）");
    }
    await applyColor("高亮戊", "hl", "");
    const stHlNone = await tokenStyle("高亮戊");
    assert(stHlNone.backgroundColor !== rgb("#F2F4F7"), "高亮选「无」移除底色（" + stHlNone.backgroundColor + "）");
    await applyColor("高亮戊", "hl", "#F2F4F7");

    /* 颜色入口矩阵：单一编辑面下常驻工具条按设计隐藏（自定义按钮保留在 DOM），
       文字颜色/高亮实际由选区浮条面板提供；面板色块数量与设计一致 */
    const entryInfo = await b.evaluate(`(() => {
      const tb = document.querySelector("#reqDocReaderBody .vditor-toolbar");
      return {
        tools: Array.from(document.querySelectorAll("#reqDocReaderBody .vditor-toolbar [data-hg-tool]")).map(x => x.getAttribute("data-hg-tool")).sort(),
        toolbarH: tb ? Math.round(tb.getBoundingClientRect().height) : -1,
        colorSwatches: document.querySelectorAll('#rdeSelbar .rde-palette[data-rde-pop="color"] [data-rde-color]').length,
        hlSwatches: document.querySelectorAll('#rdeSelbar .rde-palette[data-rde-pop="hl"] [data-rde-hl]').length
      };
    })()`);
    console.log("  color entry:", JSON.stringify(entryInfo));
    assert(entryInfo.tools.includes("hg-color") && entryInfo.tools.includes("hg-hl") && entryInfo.tools.includes("hg-clear") && entryInfo.toolbarH === 0,
      "单一编辑面下自定义工具条按钮保留 DOM 且常驻工具条按设计隐藏：" + JSON.stringify(entryInfo.tools));
    assert(entryInfo.colorSwatches === 7 && entryInfo.hlSwatches === 6,
      "选区浮条颜色面板：文字 7 色 / 高亮 6 项：" + entryInfo.colorSwatches + "/" + entryInfo.hlSwatches);
    await applyColor("工具色甲", "color", "#175CD3");
    const stTool = await tokenStyle("工具色甲");
    assert(stTool.color === rgb("#175CD3"), "选区浮条设置蓝色文字颜色生效（" + stTool.color + "）");
    await b.shot("04-colors");

    /* 清除格式：先给清格甲上红字+黄底，再清除 */
    await applyColor("清格甲", "color", "#D92D20");
    await applyColor("清格甲", "hl", "#FEF0C7");
    await dragSelectText("清格甲", 0);
    await b.sleep(420);
    await clickEl('#rdeSelbar [data-rde-act="clear"]');
    await b.sleep(450);
    const stClear = await tokenStyle("清格甲");
    console.log("  clear format:", JSON.stringify({ style: stClear.style, color: stClear.color, bg: stClear.backgroundColor }));
    assert(stClear.color !== rgb("#D92D20") && stClear.backgroundColor !== rgb("#FEF0C7"), "清除格式去掉文字颜色与高亮底色");

    /* 格式操作撤销：给撤销色甲上红字后 Cmd+Z 回退 */
    const beforeUndo = await tokenStyle("撤销色甲");
    await applyColor("撤销色甲", "color", "#D92D20");
    assert((await tokenStyle("撤销色甲")).color === rgb("#D92D20"), "撤销测试前红字已应用");
    await b.sleep(800);
    await b.pressKey("z", "KeyZ", 4);
    let colorUndoOk = true;
    try{ await poll(() => tokenStyle("撤销色甲"), st => st && st.color !== rgb("#D92D20"), "撤销颜色", 3500); }
    catch(e){ colorUndoOk = false; }
    if(!colorUndoOk){
      await b.pressKey("z", "KeyZ", 2);
      await poll(() => tokenStyle("撤销色甲"), st => st && st.color !== rgb("#D92D20"), "Ctrl+Z 撤销颜色", 3500);
    }
    const afterUndo = await tokenStyle("撤销色甲");
    console.log("  color undo:", JSON.stringify({ before: beforeUndo.color, after: afterUndo.color }));
    assert(afterUndo.color !== rgb("#D92D20"), "颜色格式操作可撤销回到原色（" + afterUndo.color + "）");

    await saveNow("颜色与高亮保存", "色块甲");
    dbColor = (await getSaved()).content;
    for(const [token, hex] of hlMap){
      assert(colorInText(dbColor, hex), token + " 高亮 " + hex + " 写入服务端");
    }
    assert(colorInText(dbColor, "#175CD3"), "蓝色文字写入服务端");
    const clearBlock = dbColor.slice(Math.max(0, dbColor.indexOf("清格甲") - 120), dbColor.indexOf("清格甲") + 40);
    console.log("  db clear context:", JSON.stringify(clearBlock));
    assert(clearBlock.indexOf("#D92D20") < 0 && clearBlock.indexOf("#FEF0C7") < 0, "清除格式后的清格甲无残留颜色/高亮样式");
    await reloadDoc();
    const stAfterReload = await tokenStyle("色块甲");
    const stHlAfter = await tokenStyle("高亮甲");
    const stToolAfter = await tokenStyle("工具色甲");
    assert(stAfterReload.color === rgb("#D92D20") && stHlAfter.backgroundColor === rgb("#FEF0C7") && stToolAfter.color === rgb("#175CD3"), "刷新后文字颜色/高亮/蓝色文字保持");
    const allColorPersist = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const cells = Array.from(root.querySelectorAll("td"));
      const num = cells.find(c => c.textContent.trim() === "3");
      return num ? getComputedStyle(num).color : "";
    })()`);
    assert(allColorPersist === rgb("#D92D20"), "刷新后企微表格内红字仍保持");
    await b.shot("05-colors-reloaded");

    section("G 评论与批注高亮：锚点高亮颜色/样式、评论卡片、无单独批注调色入口说明");
    const hlCss = await b.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody");
      const cs = root ? getComputedStyle(root) : null;
      const primarySoft = cs ? cs.getPropertyValue("--primary-soft").trim() : "";
      const primaryBorder = cs ? cs.getPropertyValue("--primary-border").trim() : "";
      let ruleText = "", highlightRule = "";
      for(const sheet of Array.from(document.styleSheets)){
        let rules = [];
        try{ rules = Array.from(sheet.cssRules || []); }catch(e){ continue; }
        for(const r of rules){
          const t = r.cssText || "";
          if(t.indexOf("highlight(rrd-inline-comment)") >= 0){ highlightRule = t.slice(0, 300); ruleText += t + "\\n"; }
          if(t.indexOf("mark.rrd-hl") >= 0) ruleText += t + "\\n";
        }
      }
      return { primarySoft, primaryBorder, highlightRule, ruleText: ruleText.slice(0, 600) };
    })()`);
    console.log("  comment highlight css:", JSON.stringify({ primarySoft: hlCss.primarySoft, primaryBorder: hlCss.primaryBorder, highlightRule: hlCss.highlightRule }));
    assert(hlCss.primarySoft !== "" && /highlight\(rrd-inline-comment\)/.test(hlCss.highlightRule) && /var\(--primary-soft\)/.test(hlCss.highlightRule),
      "批注高亮使用 CSS Custom Highlight 且颜色绑定主题变量 --primary-soft：" + hlCss.highlightRule);
    assert(/mark\.rrd-hl/.test(hlCss.ruleText), "阅读态批注锚点 mark.rrd-hl 样式存在");

    await dragSelectText("COMMENT-TARGET-01", 0);
    await b.sleep(450);
    const selText = await b.evaluate(`String(window.getSelection() || "")`);
    assert(selText.indexOf("COMMENT-TARGET-01") >= 0, "选中待批注文本");
    await clickEl('#rdeSelbar [data-rde-act="comment"]');
    await b.waitFor(`(() => { const p = document.getElementById("rrdComments"); const chip = document.getElementById("rrdQuoteChip"); return !!(p && !p.hidden && chip && !chip.hidden); })()`, "评论侧栏与引用条展开", 6000);
    await b.setValue("#rrdCommentInput", "企微粘贴验证评论 WP-COMMENT-01 检查批注高亮");
    await mustClick("#rrdCommentSend", "发表评论");
    /* 无附件评论成功后不弹 toast（评论卡片刷新即反馈），只应无失败提示 */
    await sleep(900);
    const cmtToast = await toasts();
    assert(!cmtToast.some(t => /评论发表失败|不能为空|无权限|不能发表/.test(t)), "评论提交无失败提示：" + JSON.stringify(cmtToast));
    const cmtRow = await poll(() => {
      const line = mysql(`SELECT id, quote_text, IFNULL(quote_start,''), IFNULL(quote_end,'') FROM req_doc_comment WHERE doc_id='${DOC_ID}' AND content LIKE '%WP-COMMENT-01%' AND parent_id IS NULL LIMIT 1`);
      if(!line) return null;
      const p = line.split("\t");
      return { id: p[0], quoteText: p[1], start: p[2], end: p[3] };
    }, v => v && v.id, "评论入库", 8000);
    assert(cmtRow.quoteText === "COMMENT-TARGET-01", "评论引用文本与选区一致：" + cmtRow.quoteText);
    const hlTexts = await poll(() => b.evaluate(`(() => { const h = window.CSS && CSS.highlights ? CSS.highlights.get("rrd-inline-comment") : null;
      return h ? Array.from(h).map(r => r.toString()) : []; })()`), arr => arr && arr.some(t => t.indexOf("COMMENT-TARGET-01") >= 0), "批注高亮范围渲染", 8000);
    assert(hlTexts.some(t => t.indexOf("COMMENT-TARGET-01") >= 0), "批注锚点以主题高亮色渲染在正文：" + JSON.stringify(hlTexts.slice(0, 3)));
    const cmtCard = await poll(() => b.evaluate(`(() => {
      const item = document.querySelector('.reqdoc-comment-item:not(.is-reply)[data-rrd-comment-id="${cmtRow.id}"]');
      if(!item) return null;
      return { body: (item.querySelector(".reqdoc-comment-body") || {}).textContent || "",
        quote: (item.querySelector(".reqdoc-comment-quote") || {}).textContent || "",
        colorInputs: item.querySelectorAll('input[type="color"], [data-comment-color], .rrdc-color').length };
    })()`), v => v && v.body.indexOf("WP-COMMENT-01") >= 0, "评论卡片渲染", 8000);
    console.log("  comment card:", JSON.stringify({ quote: cmtCard.quote, colorInputs: cmtCard.colorInputs }));
    assert(cmtCard.quote.indexOf("COMMENT-TARGET-01") >= 0, "评论卡片展示引用锚点");
    assert(cmtCard.colorInputs === 0, "评论卡片无单独批注调色器（批注颜色统一跟随主题高亮）");
    /* 收起评论侧栏，避免遮挡导出菜单 */
    const cmtOpen = await b.evaluate(`(() => { const p = document.getElementById("rrdComments"); return !!(p && !p.hidden); })()`);
    if(cmtOpen){ await mustClick("#rrdCommentsX", "关闭评论侧栏"); await b.sleep(300); }
    await saveNow("评论后保存", "COMMENT-TARGET-01");
    await b.shot("06-comment-highlight");

    section("H 导出：Markdown / Word / PDF（含企微粘贴样式与附件）");
    const clearDl = () => b.evaluate(`(() => { window.__dl.length = 0; window.__blobs.clear(); return true; })()`);
    await clearDl();
    const mdStart = Date.now();
    await openMore(`[data-rrd-export="${DOC_ID}"]`);
    const mdDl = await b.waitDownload(/\.md$/, "导出 Markdown", 30000);
    const mdFile = await b.readDownload(mdDl);
    const mdMs = Date.now() - mdStart;
    const mdText = mdFile.buf.toString("utf8");
    console.log("  md export:", JSON.stringify({ name: mdFile.name, len: mdFile.buf.length, ms: mdMs }));
    assert(mdFile.name === DOC_TITLE + ".md", "Markdown 导出文件名正确：" + mdFile.name);
    assert(mdText.indexOf("WECOM-H1") >= 0 && mdText.indexOf("企微粘贴样张") >= 0, "Markdown 导出包含企微粘贴内容与原标题");
    assert(/<table[\s\S]*rowspan/i.test(mdText) && mdText.indexOf("合并行") >= 0, "Markdown 导出保留合并表格 HTML");
    assert(/```/.test(mdText) && mdText.indexOf("wecomPaste") >= 0, "Markdown 导出保留代码块");
    assert(colorInText(mdText, "#D92D20") && colorInText(mdText, "#FEF0C7"), "Markdown 导出保留颜色与高亮样式");
    assert(mdText.indexOf("wecom-spec.txt") >= 0 && mdText.indexOf("/api/attachments/") >= 0, "Markdown 导出包含附件链接与图片地址");
    const mdToast = await waitToast("已导出 " + DOC_TITLE + ".md", 6000);
    assert(mdToast.some(t => t.indexOf("已导出 " + DOC_TITLE + ".md") >= 0), "Markdown 导出后给出成功提示");

    await clearDl();
    const wordStart = Date.now();
    await openMore(`[data-rrd-export-word="${DOC_ID}"]`);
    const wordDl = await b.waitDownload(/\.docx$/, "导出 Word", 90000);
    const wordFile = await b.readDownload(wordDl);
    const wordMs = Date.now() - wordStart;
    const docxPath = path.join(work, "wp-export.docx");
    fs.writeFileSync(docxPath, wordFile.buf);
    const unzipList = spawnSync("unzip", ["-l", docxPath], { encoding: "utf8" });
    const docXml = spawnSync("unzip", ["-p", docxPath, "word/document.xml"], { encoding: "utf8" });
    const xmlText = String(docXml.stdout || "");
    console.log("  docx export:", JSON.stringify({ name: wordFile.name, size: wordFile.buf.length, ms: wordMs, hasDocXml: String(unzipList.stdout || "").indexOf("word/document.xml") >= 0, xmlLen: xmlText.length, hasTable: /<w:tbl>/.test(xmlText), hasMedia: String(unzipList.stdout || "").indexOf("word/media/image") >= 0 }));
    assert(wordFile.name === DOC_TITLE + ".docx", "Word 导出文件名正确：" + wordFile.name);
    assert(wordFile.buf.slice(0, 2).toString() === "PK" && wordFile.buf.length > 2000, "Word 导出为合法 docx 且体积合理");
    assert(String(unzipList.stdout || "").indexOf("word/media/image") >= 0, "Word 导出内嵌正文图片文件");
    assert(xmlText.indexOf("WECOM-H1") >= 0 && xmlText.indexOf("合并行") >= 0 && xmlText.indexOf("wecomPaste") >= 0, "Word 导出正文含企微标题/合并表格/代码内容");
    assert(/<w:tbl>/.test(xmlText), "Word 导出包含表格");
    assert(/<w:drawing/.test(xmlText) && /r:embed=/.test(xmlText), "Word 导出含图片引用");
    assert(xmlText.indexOf("wecom-spec.txt") >= 0, "Word 导出包含附件文件名");
    const wordToast = await waitToast("已导出 " + DOC_TITLE + ".docx", 8000);
    assert(wordToast.some(t => t.indexOf("已导出 " + DOC_TITLE + ".docx") >= 0), "Word 导出后给出成功提示");

    await clearDl();
    const pdfStart = Date.now();
    await openMore(`[data-rrd-export-pdf="${DOC_ID}"]`);
    const pdfDl = await b.waitDownload(/\.pdf$/, "导出 PDF", 90000);
    const pdfFile = await b.readDownload(pdfDl);
    const pdfMs = Date.now() - pdfStart;
    const pdfLatin = pdfFile.buf.toString("latin1");
    const pdfHasImage = /\/Subtype\s*\/Image/.test(pdfLatin);
    console.log("  pdf export:", JSON.stringify({ name: pdfFile.name, size: pdfFile.buf.length, ms: pdfMs, head: pdfFile.buf.slice(0, 5).toString(), hasImage: pdfHasImage }));
    assert(pdfFile.name === DOC_TITLE + ".pdf", "PDF 导出文件名正确：" + pdfFile.name);
    assert(pdfFile.buf.slice(0, 5).toString() === "%PDF-", "PDF 导出文件头合法");
    assert(pdfFile.buf.length > 1000 && pdfHasImage, "PDF 导出体积合理且内嵌图片");
    const pdfToast = await waitToast("已导出 " + DOC_TITLE + ".pdf", 8000);
    assert(pdfToast.some(t => t.indexOf("已导出 " + DOC_TITLE + ".pdf") >= 0), "PDF 导出后给出成功提示");

    section("I 导入 HTML（带类样式 / 合并表格 / 代码块）：预览、确认、写回、撤销");
    const preImport = await getSaved();
    await openMore('[data-rrd-act="import"]');
    await b.setFile("#reqDocImportFile", [htmlImportPath]);
    await b.waitFor(`(() => { const m = document.getElementById("dlgDocImportPreview"); return !!(m && m.classList.contains("open")); })()`, "HTML 导入预览弹窗打开", 12000);
    const htmlPrev = await poll(() => b.evaluate(`(() => {
      const meta = (document.getElementById("docImportPreviewMeta") || {}).textContent || "";
      const fr = document.getElementById("docImportPreviewFrame");
      const sd = fr ? (fr.getAttribute("srcdoc") || "") : "";
      return { meta, sdLen: sd.length, hasTitle: sd.indexOf("IMPORT-HTML-01") >= 0, hasTable: sd.indexOf("<table") >= 0, hasCode: sd.indexOf("html import") >= 0, hasColor: /#5925DC|rgb\\(89,\\s*37,\\s*220\\)/i.test(sd) };
    })()`), v => v && v.meta.indexOf("wecom-import.html") >= 0 && v.sdLen > 0, "HTML 导入预览渲染", 12000);
    console.log("  html import preview:", JSON.stringify(htmlPrev));
    assert(htmlPrev.meta.indexOf("wecom-import.html") >= 0, "HTML 导入预览显示文件名");
    assert(htmlPrev.hasTitle && htmlPrev.hasTable && htmlPrev.hasCode, "HTML 导入预览渲染标题/表格/代码");
    await b.shot("07-html-import-preview");
    await mustClick("#dlgDocImportPreviewOk", "确认导入 HTML");
    await b.waitFor(`(() => { const m = document.getElementById("dlgDocImportPreview"); return !!(m && !m.classList.contains("open")); })()`, "确认后关闭预览", 5000);
    await poll(editorText, v => String(v || "").indexOf("IMPORT-HTML-01") >= 0, "导入后正文出现 HTML 内容", 10000);
    const impDom = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const h = Array.from(root.querySelectorAll("h1,h2")).find(x => x.textContent.indexOf("IMPORT-HTML-01") >= 0);
      const t = Array.from(root.querySelectorAll("table")).find(x => x.textContent.indexOf("列B合并") >= 0);
      const code = Array.from(root.querySelectorAll(".vditor-wysiwyg__block[data-type='code-block']")).find(x => x.textContent.indexOf("html import") >= 0);
      const red = root.innerText.indexOf("红字") >= 0;
      return { heading: h ? h.textContent.trim() : "", table: !!t, tableHtml: t ? t.outerHTML.slice(0, 500) : "",
        merged: t ? !!Array.from(t.querySelectorAll("td,th")).find(x => x.textContent.trim() === "行合并" && (x.rowSpan > 1 || x.hasAttribute("rowspan") || x.hasAttribute("data-hg-merge"))) : false,
        code: !!code, red };
    })()`);
    console.log("  html import DOM:", JSON.stringify({ heading: impDom.heading, table: impDom.table, merged: impDom.merged, code: impDom.code, red: impDom.red }));
    assert(impDom.heading.indexOf("IMPORT-HTML-01") >= 0 && impDom.table && impDom.merged && impDom.code && impDom.red, "HTML 导入后渲染标题/合并表格/代码块/样式");
    const impToast = await waitToast("已导入", 5000);
    assert(impToast.some(t => t.indexOf("wecom-import.html") >= 0 && t.indexOf("撤销") >= 0), "HTML 导入后提示可撤销");
    await saveNow("HTML 导入后保存", "IMPORT-HTML-01");
    const dbImp = await getSaved();
    assert(dbImp.content.indexOf("IMPORT-HTML-01") >= 0 && dbImp.content.indexOf("列B合并") >= 0 && dbImp.content.indexOf("html import") >= 0, "HTML 导入内容写回服务端");
    assert(/<table[\s\S]*rowspan/i.test(dbImp.content) && colorInText(dbImp.content, "#D92D20"), "HTML 导入保留合并表格与颜色样式");
    await b.shot("08-html-imported");
    const clickedUndo = await b.evaluate(`(() => {
      const list = Array.from(document.querySelectorAll("#toastWrap .toast"));
      const t = list.find(x => x.textContent.indexOf("已导入「wecom-import.html」") >= 0 && x.querySelector(".tact"));
      if(!t) return false;
      t.querySelector(".tact").click();
      return true;
    })()`);
    assert(clickedUndo === true, "找到并点击撤销导入提示");
    await poll(editorText, v => String(v || "").indexOf("IMPORT-HTML-01") < 0 && String(v || "").indexOf("WECOM-H1") >= 0, "撤销导入后恢复原正文", 10000);
    await saveNow("撤销导入后保存", "WECOM-H1");
    const dbUndoImp = await getSaved();
    assert(dbUndoImp.content.indexOf("IMPORT-HTML-01") < 0 && dbUndoImp.content.indexOf("WECOM-H1") >= 0 && dbUndoImp.content.trim() === preImport.content.trim(), "撤销导入后服务端正文恢复原样");

    section("J 已发布文档三档编辑权限 UI（b395b102）：仅可读 / 部分可编辑 / 所有人可编辑");
    /* 负责人打开权限浮层与调整弹窗 */
    const chipSel = `.rrd-perm-btn[data-rrd-perm="${DOC_ID}"]`;
    await b.waitFor(`!!document.querySelector(${JSON.stringify(chipSel)})`, "权限 chip 存在", 6000);
    await clickEl(chipSel);
    await b.waitFor(`(() => { const p = document.getElementById("rrdPermPop"); return !!(p && !p.hidden && document.getElementById("rrdPanePerm")); })()`, "权限浮层展开", 5000);
    const permBtn = await b.evaluate(`(() => { const el = document.querySelector('#rrdPanePerm [data-doc-vis-edit="${DOC_ID}"]'); return el ? el.textContent.trim() : ""; })()`);
    console.log("  perm popover edit btn:", JSON.stringify(permBtn));
    await mustClick(`#rrdPanePerm [data-doc-vis-edit="${DOC_ID}"]`, "调整可见范围与编辑权限");
    await b.waitFor(`!!document.querySelector(".modal-layer #docVisDlgOpts")`, "编辑权限弹窗打开", 5000);
    const editRadios = await b.evaluate(`Array.from(document.querySelectorAll('.modal-layer input[name="docVisDlgEdit"]')).map(x => ({ v: x.value, checked: x.checked }))`);
    console.log("  edit radios:", JSON.stringify(editRadios));
    assert(editRadios.length === 3 && editRadios.some(x => x.v === "editable" && x.checked), "调整弹窗提供三档编辑权限且默认所有人可编辑");
    /* 设为仅可读 */
    await mustClick('.modal-layer input[name="docVisDlgEdit"][value="readonly"]', "选择仅可读");
    await b.sleep(250);
    await mustClick('.modal-layer [data-vis-ok]', "保存仅可读");
    const readonlyToast = await waitToast("仅可读", 8000);
    console.log("  readonly toast:", JSON.stringify(readonlyToast));
    assert(readonlyToast.some(t => t.indexOf("已更新") >= 0 && t.indexOf("仅可读") >= 0), "仅可读保存后提示更新成功");
    const editModeDb = async () => mysql(`SELECT edit_mode, edit_member_ids FROM requirement_doc WHERE id='${DOC_ID}'`).split("\t");
    await poll(editModeDb, p => p && p[0] === "readonly", "仅可读落库", 6000);
    assert(true, "仅可读模式写入数据库");

    /* 成员二：只读态 */
    await bm.login(MEMBER2, PASS);
    await bm.ensureDocsView();
    await bm.openDoc(DOC_ID, DOC_TITLE);
    const ro2 = await bm.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset");
      const wrap = document.querySelector("#reqDocReaderBody .rrd-vditor");
      const bar = document.querySelector("#reqDocReaderBody .vditor-toolbar");
      return { editable: root ? root.getAttribute("contenteditable") : null, roClass: wrap ? wrap.classList.contains("is-readonly") : null,
        toolbarVisible: bar ? !!(bar.offsetWidth || bar.offsetHeight) && getComputedStyle(bar).display !== "none" : null };
    })()`);
    console.log("  member2 readonly:", JSON.stringify(ro2));
    assert(ro2.editable !== "true" && ro2.roClass === true, "仅可读模式下普通成员正文不可编辑（contenteditable=false + is-readonly）");
    await bm.shot("09-member-readonly");

    /* 负责人改为部分成员可编辑，只勾选成员一 */
    await clickEl(chipSel);
    await b.waitFor(`(() => { const p = document.getElementById("rrdPermPop"); return !!(p && !p.hidden); })()`, "权限浮层再次展开", 5000);
    await mustClick(`#rrdPanePerm [data-doc-vis-edit="${DOC_ID}"]`, "再次调整编辑权限");
    await b.waitFor(`!!document.querySelector(".modal-layer #docVisDlgOpts")`, "编辑权限弹窗打开", 5000);
    await mustClick('.modal-layer input[name="docVisDlgEdit"][value="partial"]', "选择部分成员可编辑");
    await b.waitFor(`(() => { const w = document.getElementById("docVisDlgEditors"); return !!(w && !w.hidden); })()`, "可编辑成员选择区展开", 5000);
    await poll(() => b.evaluate(`!!document.querySelector('#docVisDlgEditors [data-vis-uid="${MEMBER1_ID}"]')`), v => v === true, "可编辑成员列表加载", 8000);
    await mustClick(`#docVisDlgEditors [data-vis-uid="${MEMBER1_ID}"]`, "勾选成员一");
    await b.sleep(250);
    await mustClick('.modal-layer [data-vis-ok]', "保存部分成员可编辑");
    const partialToast = await waitToast("部分可编辑", 8000);
    console.log("  partial toast:", JSON.stringify(partialToast));
    assert(partialToast.some(t => t.indexOf("已更新") >= 0 && t.indexOf("部分可编辑") >= 0), "部分成员可编辑保存后提示更新成功");
    await poll(editModeDb, p => p && p[0] === "partial" && (p[1] || "").indexOf(MEMBER1_ID) >= 0, "部分可编辑与名单落库", 6000);
    assert(true, "部分可编辑模式与成员名单写入数据库");

    /* 成员一：可编辑，并做一次真实编辑保存验证闭环 */
    await bm.login(MEMBER1, PASS);
    await bm.ensureDocsView();
    await bm.openDoc(DOC_ID, DOC_TITLE);
    const ed1 = await bm.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset");
      const wrap = document.querySelector("#reqDocReaderBody .rrd-vditor");
      return { editable: root ? root.getAttribute("contenteditable") : null, roClass: wrap ? wrap.classList.contains("is-readonly") : null };
    })()`);
    console.log("  member1 partial:", JSON.stringify(ed1));
    assert(ed1.editable === "true" && ed1.roClass === false, "部分可编辑名单内成员可进入编辑态");
    /* 用成员一身份在正文末尾插入一字并保存：直接复用 Browser 方法 */
    await bm.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset");
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n, target = null;
      while((n = walker.nextNode())){ if(n.textContent.indexOf("COMMENT-TARGET-01") >= 0){ target = n; break; } }
      if(target){ const host = target.parentElement; if(host && host.scrollIntoView) host.scrollIntoView({ block: "center" }); }
      return !!target;
    })()`);
    await bm.sleep(300);
    const mPos = await bm.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset");
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n, target = null, idx = -1;
      while((n = walker.nextNode())){ const i = n.textContent.indexOf("COMMENT-TARGET-01"); if(i >= 0){ target = n; idx = i; break; } }
      if(!target) return null;
      const end = idx + "COMMENT-TARGET-01".length;
      const r = document.createRange(); r.setStart(target, end - 1); r.setEnd(target, end);
      const rect = r.getBoundingClientRect();
      return { x: rect.right - 1, y: rect.top + rect.height / 2 };
    })()`);
    await bm.clickAt(mPos.x, mPos.y);
    await bm.sleep(260);
    await bm.typeText(" 成员编辑");
    await bm.sleep(500);
    await bm.pressKey("s", "KeyS", 4);
    await poll(() => b.evaluate(`(() => { const c = document.getElementById("rrdInlineState"); return c ? c.className : ""; })()`), v => String(v || "").indexOf("is-saved") >= 0, "成员一保存完成", 10000);
    await poll(getSaved, d => String(d.content || "").indexOf("COMMENT-TARGET-01 成员编辑") >= 0, "成员一编辑写入服务端", 8000);
    assert(true, "部分可编辑成员可真实编辑并保存正文");
    await bm.shot("10-member-partial-editable");

    /* 成员二仍是只读 */
    await bm.login(MEMBER2, PASS);
    await bm.ensureDocsView();
    await bm.openDoc(DOC_ID, DOC_TITLE);
    const ro2b = await bm.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset");
      const wrap = document.querySelector("#reqDocReaderBody .rrd-vditor");
      return { editable: root ? root.getAttribute("contenteditable") : null, roClass: wrap ? wrap.classList.contains("is-readonly") : null };
    })()`);
    console.log("  member2 partial readonly:", JSON.stringify(ro2b));
    assert(ro2b.editable !== "true" && ro2b.roClass === true, "部分可编辑模式未在名单内的成员仍只读");

    /* 负责人改回所有人可编辑 */
    await b.evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(DOC_ID)}, -1)); true`);
    await b.waitFor(`!!document.querySelector(${JSON.stringify(chipSel)})`, "负责人权限 chip 存在", 6000);
    await clickEl(chipSel);
    await b.waitFor(`(() => { const p = document.getElementById("rrdPermPop"); return !!(p && !p.hidden); })()`, "权限浮层展开", 5000);
    await mustClick(`#rrdPanePerm [data-doc-vis-edit="${DOC_ID}"]`, "调整回所有人可编辑");
    await b.waitFor(`!!document.querySelector(".modal-layer #docVisDlgOpts")`, "编辑权限弹窗打开", 5000);
    await mustClick('.modal-layer input[name="docVisDlgEdit"][value="editable"]', "选择所有人可编辑");
    await b.sleep(250);
    await mustClick('.modal-layer [data-vis-ok]', "保存所有人可编辑");
    const editableToast = await waitToast("可编辑", 8000);
    console.log("  editable toast:", JSON.stringify(editableToast));
    assert(editableToast.some(t => t.indexOf("已更新") >= 0 && t.indexOf("可编辑") >= 0 && t.indexOf("仅可读") < 0 && t.indexOf("部分可编辑") < 0), "所有人可编辑保存后提示更新成功");
    await poll(editModeDb, p => p && p[0] === "editable", "所有人可编辑落库", 6000);
    await bm.login(MEMBER2, PASS);
    await bm.ensureDocsView();
    await bm.openDoc(DOC_ID, DOC_TITLE);
    const ed2 = await bm.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset");
      const wrap = document.querySelector("#reqDocReaderBody .rrd-vditor");
      return { editable: root ? root.getAttribute("contenteditable") : null, roClass: wrap ? wrap.classList.contains("is-readonly") : null };
    })()`);
    console.log("  member2 editable:", JSON.stringify(ed2));
    assert(ed2.editable === "true" && ed2.roClass === false, "改回所有人可编辑后普通成员恢复可编辑");

    /* 负责人重新载入最新正文（成员一改过） */
    await reloadDoc();
    assert((await editorText()).indexOf("COMMENT-TARGET-01 成员编辑") >= 0, "负责人刷新后可见成员一保存的正文");
    assert((await getSaved()).content.indexOf("WECOM-H1") >= 0 && (await tokenStyle("色块甲")).color === rgb("#D92D20"), "权限切换过程中文档内容与颜色样式未丢失");

  } catch(e){
    failed++;
    console.log("  HARNESS SECTION ERROR [" + curSection + "]: " + (e.stack || e.message));
  } finally {
    if(b) b.stop();
    if(bm) bm.stop();
  }
  console.log("\n  main console/exception:", JSON.stringify(b.errors), " net:", JSON.stringify(b.netErrors));
  console.log("  member console/exception:", JSON.stringify(bm.errors), " net:", JSON.stringify(bm.netErrors));
  if(netErrorDetails.length) console.log("  netErrorDetails:", JSON.stringify(netErrorDetails, null, 2));
  if(b.errors.length || b.netErrors.length || bm.errors.length || bm.netErrors.length) failed++;
  try{ cleanup(); }catch(e){ console.log("  cleanup error:", e.message); }
  console.log("\n===== " + passed + " passed, " + failed + " failed =====");
  process.exit(failed ? 1 : 0);
}
main().catch(e => {
  console.error("HARNESS ERROR:", e.stack || e.message);
  if(netErrorDetails.length) console.log("  netErrorDetails:", JSON.stringify(netErrorDetails, null, 2));
  try{ cleanup(); }catch(e2){}
  process.exit(2);
});
