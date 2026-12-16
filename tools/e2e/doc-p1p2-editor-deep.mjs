/* P1/P2 新阅读编辑器深度 UI 验证（隔离栈 8091/8090，E2Ews01，账号 e2eowner）
   覆盖：渲染与性能基线、代码块外挂栏、表格右键与多格操作、图片浮层与缩放、
   多次编辑/自动保存/撤销/冲突、工具条单行与窄屏横滑、选区浮条与右键菜单重叠、
   只读账号阅读态、评论锚点随编辑稳定、导出回归。
   运行前需 8091 预览 + 8090 后端在线；脚本自建并清理自己的数据。 */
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
const VIEWER = "e2edpviewer";
const VIEWER_ID = "Ue2edpviewer1";
const REQ_ID = "E2Edp1req01";
const REQ_NAME = "E2Edp1深度项目";
let DOC_ID = "E2Edp1doc01";
const DOC_TITLE = "E2Edp1 深度样张";
const ATT_DIR = process.env.ATTACH_DIR || "/tmp/hg-doc-p1p2-attachments";
const MARK = "DEEP-MARK-101";
const QUOTE_TEXT = "这段被评论的文字会随编辑保持锚点";

const MYSQL = ["/usr/local/mysql/bin/mysql", "--no-defaults", "-h", "127.0.0.1", "-P", "3307",
  "-u", "hourglass", "-phourglass123", "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
function mysql(q){
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
}
const sqlEsc = s => String(s).replace(/\\/g, "\\\\").replace(/'/g, "''").replace(/\n/g, "\\n");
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
      raw[p + 1] = inBox ? 250 : 99;
      raw[p + 2] = inBox ? 250 : 235;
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

const work = fs.mkdtempSync(path.join(os.tmpdir(), "hg-deep-files-"));
const pngPath = path.join(work, "deep-shot.png");
fs.writeFileSync(pngPath, makePng(480, 270));
const notePath = path.join(work, "deep-note.txt");
fs.writeFileSync(notePath, "deep attachment note\n");

function makeDocMd(imgUrl){
  return [
    "# 深度样张标题",
    "",
    `第一段：用于验证选区工具条与右键菜单的交互，包含 **加粗** 与 *斜体* 以及 \`行内代码\`。${MARK}`,
    "",
    "第二段：" + QUOTE_TEXT + "，前面还有文字方便做编辑偏移。",
    "",
    "## 列表",
    "",
    "- 列表项一：用于拖拽选择",
    "- 列表项二：第二项",
    "",
    "1. 有序一",
    "2. 有序二",
    "",
    "## 代码示例",
    "",
    "```js",
    "function deepAdd(a, b) {",
    "  return a + b;",
    "}",
    "```",
    "",
    "```python",
    "def deep_mul(a, b):",
    "    return a * b",
    "```",
    "",
    "## 表格示例",
    "",
    "| 名称 | 数量 | 备注 |",
    "| --- | --- | --- |",
    "| 苹果 | 3 | 新鲜 |",
    "| 香蕉 | 4 | 熟 |",
    "| 樱桃 | 10 | 甜 |",
    "",
    "## 图片示例",
    "",
    "![深度图片](" + imgUrl + ")",
    "",
    "> 引用段落：用于验证右键的引用与评论。",
    ""
  ].join("\n");
}

function cleanup(){
  const docs = mysql(`SELECT id FROM requirement_doc WHERE workspace_id='${WS}' AND (title LIKE 'E2Edp1%' OR id='${DOC_ID}')`)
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
  const taskIds = mysql(`SELECT id FROM task WHERE req_doc_id IN (${docIn}) OR req_id='${REQ_ID}'${cmtIn ? ` OR id IN (SELECT task_id FROM req_doc_comment WHERE id IN (${cmtIn}) AND task_id IS NOT NULL)` : ""}`)
    .split("\n").map(s => s.trim()).filter(Boolean);
  if(taskIds.length){
    const tIn = taskIds.map(id => `'${id}'`).join(",");
    mysql(`DELETE FROM test_case_task WHERE task_id IN (${tIn})`);
    mysql(`DELETE FROM task_dependency WHERE from_task_id IN (${tIn}) OR to_task_id IN (${tIn})`);
    mysql(`DELETE FROM task_watch WHERE task_id IN (${tIn})`);
    mysql(`DELETE FROM task_comment WHERE task_id IN (${tIn})`);
    mysql(`DELETE FROM task_tag WHERE task_id IN (${tIn})`);
    mysql(`DELETE FROM subtask WHERE task_id IN (${tIn})`);
    mysql(`DELETE FROM task_baseline WHERE task_id IN (${tIn})`);
    mysql(`DELETE FROM task_completion_record WHERE task_id IN (${tIn})`);
    mysql(`DELETE FROM task_publication_judgement WHERE task_id IN (${tIn})`);
    mysql(`DELETE FROM project_milestone_task WHERE task_id IN (${tIn})`);
    mysql(`DELETE FROM task_log WHERE task_id IN (${tIn})`);
    mysql(`DELETE FROM app_notification WHERE ref_task_id IN (${tIn}) OR (ref_id IN (${tIn}) AND ref_kind='task')`);
    mysql(`DELETE FROM work_activity WHERE entity_id IN (${tIn})`);
    mysql(`DELETE FROM audit_log WHERE target_id IN (${tIn})`);
    mysql(`DELETE FROM task WHERE id IN (${tIn})`);
  }
  mysql(`DELETE FROM work_activity WHERE entity_id IN (${docIn})`);
  if(cmtIn) mysql(`DELETE FROM work_activity WHERE entity_id IN (${cmtIn})`);
  if(cmtIn) mysql(`DELETE FROM req_doc_comment WHERE id IN (${cmtIn})`);
  mysql(`DELETE FROM requirement_doc_history WHERE doc_id IN (${docIn})`);
  mysql(`DELETE FROM doc_visibility_member WHERE doc_id IN (${docIn})`);
  mysql(`DELETE FROM requirement_doc WHERE id IN (${docIn})`);
  mysql(`DELETE FROM requirement WHERE id='${REQ_ID}'`);
  mysql(`DELETE FROM workspace_member WHERE workspace_id='${WS}' AND user_id='${VIEWER_ID}'`);
  mysql(`DELETE FROM app_user WHERE id='${VIEWER_ID}'`);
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
    this.tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-p1p2-deep-" + name + "-"));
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
        source: "window.__hgLong = []; try { new PerformanceObserver(function(list){ for (var i = 0; i < list.getEntries().length; i++) { var e = list.getEntries()[i]; window.__hgLong.push({ start: Math.round(e.startTime), dur: Math.round(e.duration) }); } }).observe({ entryTypes: ['longtask'] }); } catch (e) {};" +
          "window.__dl = []; window.__blobs = new Map(); (function(){ var oc = URL.createObjectURL.bind(URL); var or = URL.revokeObjectURL.bind(URL);" +
          "URL.createObjectURL = function(b){ var u = oc(b); window.__blobs.set(u, b); return u; };" +
          "URL.revokeObjectURL = function(u){ try { or(u); } catch(e){} };" +
          "var aclick = HTMLAnchorElement.prototype.click;" +
          "HTMLAnchorElement.prototype.click = function(){ if(this.download && window.__blobs.has(this.href)){ window.__dl.push({ name: this.download, key: this.href }); return; } return aclick.apply(this, arguments); };" +
          "})();"
      }, this.sid);
    }catch(e){ /* 旧浏览器无 longtask */ }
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
      if(u.indexOf(API_BASE) === 0 || u.indexOf("/hourglass/api/") >= 0) this.reqLog.push({ method: msg.params.request.method, url: u, ts: Date.now(), reqId: msg.params.requestId });
    }else if(msg.method === "Network.responseReceived"){
      const r = msg.params.response || {};
      const m = this.reqLog.find(x => x.reqId === msg.params.requestId);
      if(m){ m.status = r.status; m.tsResp = Date.now(); }
      if(r.status >= 400 && String(r.url).indexOf("favicon") === -1){
        this.netErrors.push(r.status + " " + r.url);
        const info = this.allReq.get(msg.params.requestId) || {};
        const frames = ((info.initiator || {}).stack || {}).callFrames || [];
        netErrorDetails.push({
          section: curSection,
          name: this.name,
          status: r.status,
          type: msg.params.type,
          url: String(r.url),
          referer: (msg.params.response && msg.params.response.requestHeaders && msg.params.response.requestHeaders.Referer) || "",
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
  async sleep(ms){ await new Promise(r => setTimeout(r, ms)); }
  async click(sel){
    return this.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);
  }
  async realClick(sel){
    const pt = await this.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return null;
      el.scrollIntoView({ block: "center", inline: "center" }); const r = el.getBoundingClientRect();
      return r.width && r.height ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
    if(!pt) throw new Error("找不到可点击元素：" + sel);
    await this.clickAt(pt.x, pt.y);
    return pt;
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
      const mime = ext === ".png" ? "image/png" : ext === ".pdf" ? "application/pdf" : "text/plain";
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
  async rightClickAt(x, y){
    await this.mouseMove(x, y);
    await this.call("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "right", buttons: 2, clickCount: 1 });
    await this.call("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "right", buttons: 0, clickCount: 1 });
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
  async typeText(text){
    await this.call("Input.insertText", { text });
  }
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
  async viewport(width, height){
    await this.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 });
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
    /* 性能批次后项目列表改为离开「我的工作」按需拉取，进入文档视图后再等 reqsLoaded */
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
  stop(){ try{ this.proc.kill("SIGTERM"); }catch(e){} }
}
Browser.seq = 0;

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
const section = t => { curSection = t; console.log("\n== " + t + " =="); };

async function seed(){
  cleanup();
  const api = makeApi(API_BASE, OWNER, PASS);
  await api.login();
  await api.req("POST", "/api/workspaces/" + WS + "/select", {});
  mysql(`INSERT INTO requirement (id, workspace_id, name, description, status, release_check_policy, case_review_enabled, owner_user_id, sort_order)
    VALUES ('${REQ_ID}', '${WS}', '${REQ_NAME}', '深度 UI 回归临时项目', 'active', 'standard', 0, '${OWNER_ID}', 96)`);
  const created = await api.req("POST", "/api/req-docs", {
    reqId: REQ_ID, title: DOC_TITLE, docType: "other", content: "# 临时占位\n", format: "markdown", status: "active"
  });
  const id = created.id;
  DOC_ID = id;
  const fd = new FormData();
  fd.append("file", new Blob([fs.readFileSync(pngPath)], { type: "image/png" }), "deep-shot.png");
  const img = await api.req("POST", `/api/req-docs/${id}/content-images?workspace=${WS}`, fd);
  const md = makeDocMd(img.url);
  await api.req("PUT", `/api/req-docs/${id}?workspace=${WS}`, {
    title: DOC_TITLE, content: md, format: "markdown", reqId: REQ_ID, updatedAt: created.updatedAt
  });
  await api.req("PUT", `/api/req-docs/${id}/publish?workspace=${WS}`, { published: true });
  // 只读账号：克隆 e2eowner 的密码哈希，加入空间为 viewer
  mysql(`INSERT INTO app_user (id, username, password_hash, display_name, role, disabled, session_version,
      work_start_hour, work_end_hour, work_max_hours, ai_enabled, last_workspace_id)
      SELECT '${VIEWER_ID}', '${VIEWER}', password_hash, 'E2E 只读', 'user', 0, 1, 9, 18, 8, 1, '${WS}'
      FROM app_user WHERE id='${OWNER_ID}'`);
  mysql(`INSERT INTO workspace_member (workspace_id, user_id, role, project_access_mode)
    VALUES ('${WS}', '${VIEWER_ID}', 'viewer', 'all')`);
  return { api, md, imgUrl: img.url };
}

async function main(){
  const seeded = await seed();
  const api = seeded.api;
  const b = new Browser("deep");
  await b.start();

  const EDITOR = "#reqDocReaderBody .vditor-wysiwyg .vditor-reset";
  async function openFixture(){
    await b.login(OWNER, PASS);
    await b.ensureDocsView();
    const t = await b.openDoc(DOC_ID, DOC_TITLE);
    await b.waitFor(`!!document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset h1")`, "标题渲染");
    await b.sleep(600);
    return t;
  }
  async function reloadDoc(){
    /* Page.reload 不等导航提交，旧文档的 readyState/state 会骗过等待条件；先埋标记，等到新文档没有标记 */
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
  async function clickEl(sel){
    const pt = await b.evaluate(`(() => {
      const els = Array.from(document.querySelectorAll(${JSON.stringify(sel)})).filter(x => {
        const r = x.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && getComputedStyle(x).visibility !== "hidden" && !x.hidden;
      });
      const el = els[0];
      if(!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if(!pt) throw new Error("找不到可点击元素：" + sel);
    await b.clickAt(pt.x, pt.y);
    return pt;
  }
  function visibleFloatsExpr(){
    return `(() => {
      const ids = [
        ["selbar", "#rdeSelbar"],
        ["ctx", "#rrdCtxMenu"],
        ["rdSelBubble", "#rrdSelBubble"],
        ["tableCtx", ".hg-vd-table-ctx"],
        ["tableMenu", ".hg-table-menu"],
        ["rail", "#rdeRail"],
        ["toolPop", ".rde-toolpop"],
        ["aiMenu", ".rda-ai-menu"],
        ["codeLang", ".hg-vd-code-menu"],
        ["codeMore", ".hg-vd-cbar-more"],
        ["codeSub", ".hg-vd-cbar-sub"],
        ["more", "#rrdMoreMenu"],
        ["slash", ".rde-slash"],
        ["imgFrame", ".hg-img-frame"],
        ["imgTip", ".hg-img-tip"],
        ["attModal", ".att-modal"],
        ["widthPop", "#rrdWidthPop"],
        ["permPop", "#rrdPermPop"],
        ["quotePick", ".rrd-quote-pick"],
        ["commentMenu", ".rrdc-cmenu"],
        ["commentShelf", ".rrdc-react-shelf"],
        ["selPop", "#rdeSelbar [data-rde-pop]"]
      ];
      const out = {};
      for(const [name, sel] of ids){
        const els = Array.from(document.querySelectorAll(sel));
        const vis = els.filter(e => {
          if(e.hidden) return false;
          const cs = getComputedStyle(e);
          if(cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return false;
          const r = e.getBoundingClientRect();
          return r.width > 1 && r.height > 1;
        }).map(e => { const r = e.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; });
        if(vis.length) out[name] = vis;
      }
      return out;
    })()`;
  }
  async function floats(){ return b.evaluate(visibleFloatsExpr()); }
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
  async function getSaved(){
    const d = await api.req("GET", `/api/req-docs/${DOC_ID}?workspace=${WS}`);
    if(d && typeof d === "object" && typeof d.content === "string") return d;
    return { content: String(d && d.doc ? d.doc.content || "" : d || "") };
  }
  async function saveNow(label, expect){
    await b.pressKey("s", "KeyS", 4);
    const deadline = Date.now() + 10000;
    let last = "";
    let ok = false;
    while(Date.now() < deadline){
      const st = await b.evaluate(`(() => { const c = document.getElementById("rrdInlineState"); return c ? c.className + "|" + c.textContent.trim() : ""; })()`);
      last = st;
      if(st.indexOf("is-saved") >= 0){
        if(!expect){ ok = true; break; }
        const d = await getSaved();
        if(process.env.DEEP_DEBUG) console.log("  [save debug] " + label + " hasTableRow=" + (d.content.indexOf("苹果") >= 0) + " len=" + d.content.length + " head=" + JSON.stringify(d.content.slice(0, 120)) + " tail=" + JSON.stringify(d.content.slice(-160)));
        if(d.content.indexOf(expect) >= 0){ ok = true; break; }
        await sleep(200);
        continue;
      }
      if(st.indexOf("is-dirty") >= 0 && Date.now() > deadline - 6000){
        await b.click("#rrdInlineState");
      }
      await sleep(150);
    }
    if(!ok){
      let cur = "";
      try{ const d = await getSaved(); cur = String(d.content || "").slice(-160); }catch(e){ cur = "读回失败 " + e.message; }
      throw new Error("保存未完成：" + label + "（状态：" + last + "，期望包含 " + JSON.stringify(expect) + "，服务端尾部：" + JSON.stringify(cur) + "）");
    }
    await sleep(200);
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
  async function textRectNoScroll(text, occ = 0, rootSel = EDITOR){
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
    /* 旧选区还在时，在选区内部重新拖拽会被浏览器当成拖放/折叠，选不出文字；
       先真实点击段落右侧空白把光标落回去，再拖新选区 */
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
    if(process.env.DEEP_DEBUG){
      const at1 = await b.evaluate(`(() => { const el = document.elementFromPoint(${first.left + 1.5}, ${(first.top + first.bottom) / 2}); return el ? el.tagName + "." + (el.className || "") : "none"; })()`);
      const at2 = await b.evaluate(`(() => { const el = document.elementFromPoint(${last.right - 1.5}, ${(last.top + last.bottom) / 2}); return el ? el.tagName + "." + (el.className || "") : "none"; })()`);
      console.log("  [drag debug] start", JSON.stringify(first), at1, "end", JSON.stringify(last), at2, "prevSel=", JSON.stringify(await b.evaluate(`String(window.getSelection() || "")`)));
    }
    await b.dragMouse(first.left + 1.5, (first.top + first.bottom) / 2, last.right - 1.5, (last.top + last.bottom) / 2, 14);
    await b.sleep(250);
    if(process.env.DEEP_DEBUG) console.log("  [drag debug] after sel=", JSON.stringify(await b.evaluate(`String(window.getSelection() || "")`)));
    return { first, last };
  }
  async function scrollToCode(idx){
    await b.evaluate(`(() => {
      const blocks = document.querySelectorAll("#reqDocReaderBody .vditor-wysiwyg .vditor-reset .vditor-wysiwyg__block[data-type='code-block']");
      const el = blocks[${idx}];
      if(el && el.scrollIntoView) el.scrollIntoView({ block: "center", inline: "nearest" });
      return true;
    })()`);
    await b.sleep(400);
  }
  async function barClick(barIdx, sel){
    return b.evaluate(`(() => {
      const bars = document.querySelectorAll(".hg-vd-cbar");
      const bar = bars[${barIdx}];
      if(!bar) return "no-bar";
      const el = bar.querySelector(${JSON.stringify(sel)});
      if(!el) return "no-el";
      el.click();
      return "ok";
    })()`);
  }
  async function codeBarsInfo(){
    return b.evaluate(`(() => Array.from(document.querySelectorAll(".hg-vd-cbar")).map(bar => {
      const r = bar.getBoundingClientRect();
      const cs = getComputedStyle(bar);
      const lang = bar.querySelector(".hg-vd-cbar-lang-name");
      return {
        hidden: bar.hidden || cs.display === "none" || cs.visibility === "hidden",
        collapsed: bar.classList.contains("is-collapsed"),
        lang: lang ? lang.textContent.trim() : "",
        w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top),
        inView: r.bottom > 0 && r.top < innerHeight
      };
    }))()`);
  }
  async function tableInfo(){
    return b.evaluate(`(() => {
      const t = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset table");
      if(!t) return null;
      const rows = Array.from(t.querySelectorAll("tr"));
      const cellList = r => Array.from(r.children).filter(c => c.tagName === "TD" || c.tagName === "TH");
      return {
        rows: rows.length,
        cols: Math.max(...rows.map(r => cellList(r).filter(c => !c.hasAttribute("data-hg-covered")).reduce((s, c) => s + (c.colSpan || 1), 0))),
        row0: rows.slice(0, 9).map(r => cellList(r).filter(c => !c.hasAttribute("data-hg-covered")).map(c => c.textContent.trim() + (c.colSpan > 1 ? ":" + c.colSpan : "")).join("|")),
        merges: t.querySelectorAll("[data-hg-merge]").length,
        cols0: t.querySelectorAll("[colspan]").length
      };
    })()`);
  }
  async function cellPoint(cellText, edge = "center"){
    return b.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset");
      if(!root) return null;
      const cells = Array.from(root.querySelectorAll("td, th")).filter(c => !c.hasAttribute("data-hg-covered") && c.textContent.trim() === ${JSON.stringify(cellText)});
      if(!cells.length) return null;
      const c = cells[0];
      c.scrollIntoView({ block: "center", inline: "nearest" });
      const r = c.getBoundingClientRect();
      if(${JSON.stringify(edge)} === "end"){
        /* 折叠 Range 的 rect 可能是 0 宽全零，直接贴单元格右侧内边距点 */
        return { x: Math.round(r.right - 10), y: Math.round((r.top + r.bottom) / 2), cx: Math.round((r.left + r.right) / 2), cy: Math.round((r.top + r.bottom) / 2), left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
      }
      return { x: Math.round((r.left + r.right) / 2), y: Math.round((r.top + r.bottom) / 2), left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
    })()`);
  }
  async function rowCells(rowText){
    return b.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset");
      if(!root) return null;
      const t = root.querySelector("table");
      if(!t) return null;
      const rows = Array.from(t.querySelectorAll("tr"));
      const row = rows.find(r => Array.from(r.children).some(c => (c.tagName === "TD" || c.tagName === "TH") && !c.hasAttribute("data-hg-covered") && c.textContent.trim() === ${JSON.stringify(rowText)}));
      if(!row) return null;
      t.scrollIntoView({ block: "center", inline: "nearest" });
      return Array.from(row.children).filter(c => (c.tagName === "TD" || c.tagName === "TH") && !c.hasAttribute("data-hg-covered") && getComputedStyle(c).display !== "none").map(c => {
        const r = c.getBoundingClientRect();
        return { x: Math.round((r.left + r.right) / 2), y: Math.round((r.top + r.bottom) / 2), text: c.textContent.trim(), w: Math.round(r.width) };
      });
    })()`);
  }
  async function poll(fn, pred, label, timeout = 12000, step = 150){
    const deadline = Date.now() + timeout; let last;
    while(Date.now() < deadline){
      try{ last = await fn(); if(pred(last)) return last; }catch(e){ last = "err:" + e.message; }
      await sleep(step);
    }
    throw new Error("轮询超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  }
  async function inlineState(){
    return b.evaluate(`(() => { const c = document.getElementById("rrdInlineState"); if(!c) return null;
      return { cls: c.className, text: c.textContent.trim(), latest: c.getAttribute("data-rrd-inline-latest"), retry: c.getAttribute("data-rrd-inline-retry") }; })()`);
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
  async function highlightTexts(name){
    return b.evaluate(`(() => { const h = window.CSS && CSS.highlights ? CSS.highlights.get(${JSON.stringify(name)}) : null;
      if(!h) return []; return Array.from(h).map(r => r.toString()); })()`);
  }
  async function mustClick(sel, label){
    const ok = await b.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`);
    if(!ok) throw new Error("找不到可点击元素：" + (label || sel));
    return true;
  }
  async function openMore(sel){
    await mustClick("#rrdBar [data-rrd-more]", "更多菜单按钮");
    await b.waitFor(`(() => { const m = document.getElementById("rrdMoreMenu"); return !!(m && !m.hidden); })()`, "更多菜单展开", 4000);
    await sleep(120);
    await mustClick(sel, "菜单项 " + sel);
    await sleep(220);
  }
  async function waitConfirm(){
    await b.waitFor(`(() => { const d = document.getElementById("dlgConfirm"); return !!(d && d.classList.contains("open")); })()`, "确认框弹出", 6000);
    await sleep(160);
    return b.evaluate(`(() => ({ title: (document.getElementById("dlgConfirmTitle") || {}).textContent || "",
      msg: (document.getElementById("dlgConfirmMsg") || {}).textContent || "",
      ok: (document.getElementById("dlgConfirmOk") || {}).textContent || "",
      cancel: (document.getElementById("dlgConfirmCancel") || {}).textContent || "" }))()`);
  }
  async function clickConfirm(ok = true){
    await mustClick(ok ? "#dlgConfirmOk" : "#dlgConfirmCancel");
    await sleep(320);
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
  async function draftInfo(){
    return b.evaluate(`(() => { const out = [];
      for(let i = 0; i < localStorage.length; i++){
        const k = localStorage.key(i);
        if(k && k.indexOf("hg.docInlineDraft:") === 0 && k.endsWith(${JSON.stringify(":" + DOC_ID)})){
          let v = null; try{ v = JSON.parse(localStorage.getItem(k)); }catch(e){ v = null; }
          out.push({ key: k, content: (v && v.content) || "", ts: (v && v.ts) || 0 });
        }
      }
      return out; })()`);
  }
  function putCountForDoc(sinceTs){
    return b.reqLog.filter(x => x.method === "PUT" && x.url.indexOf("/api/req-docs/" + DOC_ID) >= 0 && x.ts >= sinceTs).length;
  }
  async function editorText(){
    return b.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(EDITOR)}); return r ? r.innerText : ""; })()`);
  }

  try{
    section("A 渲染、结构、性能基线");
    const t = await openFixture();
    console.log("  open timing:", JSON.stringify(t));
    const info = await b.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset");
      const tb = document.querySelector("#reqDocReaderBody .vditor-toolbar");
      const st = document.getElementById("rrdInlineState");
      return {
        h1: !!root.querySelector("h1"),
        codeBlocks: root.querySelectorAll(".vditor-wysiwyg__block[data-type='code-block']").length,
        tables: root.querySelectorAll("table").length,
        images: Array.from(root.querySelectorAll("img")).map(i => ({ src: i.getAttribute("src"), w: i.naturalWidth, h: i.naturalHeight, rectW: Math.round(i.getBoundingClientRect().width) })),
        codeBars: document.querySelectorAll(".hg-vd-cbar").length,
        customTools: Array.from(document.querySelectorAll("#reqDocReaderBody .vditor-toolbar [data-hg-tool]")).map(x => x.getAttribute("data-hg-tool")),
        toolbarH: tb ? Math.round(tb.getBoundingClientRect().height) : -1,
        toolbarScrollW: tb ? tb.scrollWidth : -1,
        toolbarClientW: tb ? tb.clientWidth : -1,
        toolbarCount: document.querySelectorAll(".vditor-toolbar").length,
        domNodes: root.querySelectorAll("*").length,
        editable: root.getAttribute("contenteditable") === "true",
        rootClass: (document.querySelector("#reqDocReaderBody .rrd-vditor") || {}).className || "",
        mark: root.textContent.indexOf(${JSON.stringify(MARK)}) >= 0,
        inlineState: st ? st.className + "|" + st.textContent.trim() : "",
        longTasks: window.__hgLong || []
      };
    })()`);
    console.log("  info:", JSON.stringify(info));
    assert(info.h1 && info.mark, "标题与正文渲染");
    assert(info.codeBlocks === 2 && info.codeBars === 2, "两个代码块都有外挂标题栏");
    assert(info.tables === 1, "表格渲染 1 张");
    assert(info.images.length === 1 && info.images[0].w === 480 && info.images[0].h === 270, "图片按 480×270 加载成功：" + JSON.stringify(info.images));
    assert(info.images[0].rectW >= 100, "图片正文展示宽度正常：" + info.images[0].rectW);
    assert(info.editable && info.rootClass.indexOf("is-editing") >= 0, "e2eowner 直接进入可编辑正文");
    assert(["hg-attach", "hg-clear", "hg-color", "hg-hl", "hg-size", "hg-underline"].join(",") === info.customTools.slice().sort().join(","),
      "自定义工具条按钮齐全：" + info.customTools.join(","));
    assert(info.toolbarH === 0, "live 单一编辑面不显示常驻工具条（DOM 保留）：" + info.toolbarH);
    assert(info.inlineState.indexOf("is-saved") >= 0 && info.inlineState.indexOf("已保存") >= 0, "初始保存状态：" + info.inlineState);
    assert(t.tBody < 12000, "正文就绪耗时合理：" + t.tBody + "ms");
    await b.shot("01-open");

    section("B 代码块外挂栏：语言/样式/折叠/复制/插入");
    await scrollToCode(0);
    let bars = await codeBarsInfo();
    console.log("  bars:", JSON.stringify(bars));
    assert(bars.length === 2, "两个代码块标题栏");
    assert(bars[0] && !bars[0].hidden && bars[0].w > 100 && bars[0].h > 20, "首个标题栏可见且尺寸合理：" + JSON.stringify(bars[0]));
    assert(bars[0] && bars[0].lang === "JavaScript" && bars[1] && bars[1].lang === "Python", "语言标签：JavaScript / Python");
    assert(bars[1] && !bars[1].hidden, "第二个标题栏随滚动进入视野");

    await barClick(0, ".hg-vd-cbar-lang");
    await b.waitFor(`!!document.querySelector(".hg-vd-code-menu")`, "语言菜单");
    const langMenu = await b.evaluate(`(() => {
      const m = document.querySelector(".hg-vd-code-menu");
      const r = m.getBoundingClientRect();
      return {
        items: m.querySelectorAll("[data-vd-lang]").length,
        hasInput: !!m.querySelector("input"),
        checked: Array.from(m.querySelectorAll('[data-vd-lang][aria-checked="true"]')).map(x => x.getAttribute("data-vd-lang")),
        inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1
      };
    })()`);
    console.log("  langMenu:", JSON.stringify(langMenu));
    assert(langMenu.items > 100 && langMenu.hasInput, "语言菜单全量且带搜索：" + langMenu.items);
    assert(langMenu.checked.join(",") === "js", "当前语言打勾 js");
    assert(langMenu.inView, "语言菜单完整落在视口内");
    await b.setValue(".hg-vd-code-menu input", "java");
    await b.sleep(180);
    const filtered = await b.evaluate(`(() => {
      const m = document.querySelector(".hg-vd-code-menu");
      return { n: m.querySelectorAll("[data-vd-lang]").length, hasJava: !!m.querySelector('[data-vd-lang="java"]'), hasPy: !!m.querySelector('[data-vd-lang="python"]') };
    })()`);
    console.log("  langFiltered:", JSON.stringify(filtered));
    assert(filtered.hasJava && !filtered.hasPy && filtered.n > 0 && filtered.n < langMenu.items, "搜索 java 过滤生效：" + JSON.stringify(filtered));
    await b.click('.hg-vd-code-menu [data-vd-lang="java"]');
    await b.sleep(350);
    const ts1 = await waitToast("代码块语言：Java");
    assert(ts1.some(x => x.indexOf("代码块语言：Java") >= 0), "切换语言提示 Java");
    const applied = await b.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset");
      const block = root.querySelectorAll(".vditor-wysiwyg__block[data-type='code-block']")[0];
      const code = block ? block.querySelector("pre.vditor-wysiwyg__pre > code") : null;
      const bars = document.querySelectorAll(".hg-vd-cbar");
      return { cls: code ? code.className : "", lang: bars[0] ? bars[0].querySelector(".hg-vd-cbar-lang-name").textContent.trim() : "", menuClosed: !document.querySelector(".hg-vd-code-menu") };
    })()`);
    console.log("  appliedLang:", JSON.stringify(applied));
    assert(applied.cls.indexOf("language-java") >= 0, "代码块 class 切换为 language-java");
    assert(applied.lang === "Java" && applied.menuClosed, "标题栏语言同步并关闭菜单");
    await saveNow("切换语言", "```java");

    const styleBefore = await b.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .rrd-vditor");
      const code = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset .vditor-wysiwyg__block[data-type='code-block'] pre.vditor-wysiwyg__pre > code");
      return { size: root.getAttribute("data-hg-code-size"), tab: root.getAttribute("data-hg-code-tab"), wrap: root.getAttribute("data-hg-code-wrap"), fs: code ? parseFloat(getComputedStyle(code).fontSize) : 0 };
    })()`);
    console.log("  styleBefore:", JSON.stringify(styleBefore));
    assert(styleBefore.size === "md" && styleBefore.tab === "4" && styleBefore.wrap === "1", "代码块默认样式 md/4/wrap");

    await barClick(0, '[data-cb-act="more"]');
    await b.waitFor(`!!document.querySelector(".hg-vd-cbar-more")`, "代码块更多菜单");
    const moreInfo = await b.evaluate(`(() => {
      const m = document.querySelector(".hg-vd-cbar-more");
      return { rows: Array.from(m.querySelectorAll("[data-cb-sub]")).map(x => x.getAttribute("data-cb-sub")), hasWrap: !!m.querySelector("[data-cb-toggle]"), hasReset: !!m.querySelector("[data-cb-reset]"), title: (m.querySelector(".menu-title") || {}).textContent || "" };
    })()`);
    console.log("  moreMenu:", JSON.stringify(moreInfo));
    assert(moreInfo.rows.join(",") === "size,tab" && moreInfo.hasWrap && moreInfo.hasReset, "更多菜单含字号/缩进/换行/恢复默认");
    await b.shot("04-code-more");
    await b.click('.hg-vd-cbar-more [data-cb-sub="size"]');
    await b.waitFor(`!!document.querySelector(".hg-vd-cbar-sub")`, "字号子菜单");
    await b.click('.hg-vd-cbar-sub [data-cb-val="lg"]');
    await b.sleep(300);
    const styleLg = await b.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .rrd-vditor");
      const code = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset .vditor-wysiwyg__block[data-type='code-block'] pre.vditor-wysiwyg__pre > code");
      let ls = "";
      try{ ls = localStorage.getItem("hg.docCodeStyle.v1." + ${JSON.stringify(DOC_ID)}) || ""; }catch(e){}
      return { size: root.getAttribute("data-hg-code-size"), fs: code ? parseFloat(getComputedStyle(code).fontSize) : 0, ls, moreClosed: !document.querySelector(".hg-vd-cbar-more") };
    })()`);
    console.log("  styleLg:", JSON.stringify(styleLg));
    assert(styleLg.size === "lg" && styleLg.fs > styleBefore.fs, "字号切大生效：" + styleBefore.fs + "→" + styleLg.fs);
    assert(styleLg.ls.indexOf('"size":"lg"') >= 0 && styleLg.moreClosed, "样式写入本机并关闭菜单");
    await barClick(0, '[data-cb-act="more"]');
    await b.waitFor(`!!document.querySelector(".hg-vd-cbar-more")`, "代码块更多菜单(2)");
    await b.click('.hg-vd-cbar-more [data-cb-sub="tab"]');
    await b.waitFor(`!!document.querySelector(".hg-vd-cbar-sub")`, "缩进子菜单");
    await b.click('.hg-vd-cbar-sub [data-cb-val="2"]');
    await b.sleep(250);
    await barClick(0, '[data-cb-act="more"]');
    await b.waitFor(`!!document.querySelector(".hg-vd-cbar-more")`, "代码块更多菜单(3)");
    await b.click('.hg-vd-cbar-more [data-cb-toggle="wrap"]');
    await b.sleep(250);
    const styleMid = await b.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .rrd-vditor");
      const pre = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset .vditor-wysiwyg__block[data-type='code-block'] pre.vditor-wysiwyg__pre");
      return { size: root.getAttribute("data-hg-code-size"), tab: root.getAttribute("data-hg-code-tab"), wrap: root.getAttribute("data-hg-code-wrap"), tabSize: pre ? getComputedStyle(pre).tabSize : "", moreOpen: !!document.querySelector(".hg-vd-cbar-more") };
    })()`);
    console.log("  styleMid:", JSON.stringify(styleMid));
    assert(styleMid.tab === "2" && styleMid.tabSize === "2", "缩进宽度切 2：" + styleMid.tabSize);
    assert(styleMid.wrap === "0" && styleMid.moreOpen, "自动换行开关生效且菜单保持打开");
    await b.click('.hg-vd-cbar-more [data-cb-reset="1"]');
    await b.sleep(300);
    const ts2 = await waitToast("代码块样式已恢复默认");
    assert(ts2.some(x => x.indexOf("代码块样式已恢复默认") >= 0), "恢复默认有提示");
    const styleReset = await b.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .rrd-vditor");
      return { size: root.getAttribute("data-hg-code-size"), tab: root.getAttribute("data-hg-code-tab"), wrap: root.getAttribute("data-hg-code-wrap"), moreClosed: !document.querySelector(".hg-vd-cbar-more") };
    })()`);
    assert(styleReset.size === "md" && styleReset.tab === "4" && styleReset.wrap === "1" && styleReset.moreClosed, "恢复默认 md/4/1：" + JSON.stringify(styleReset));

    await barClick(0, ".hg-vd-cbar-fold");
    await b.sleep(250);
    const folded = await b.evaluate(`(() => {
      const block = document.querySelectorAll("#reqDocReaderBody .vditor-wysiwyg .vditor-reset .vditor-wysiwyg__block[data-type='code-block']")[0];
      const bar = document.querySelectorAll(".hg-vd-cbar")[0];
      return { block: block ? block.classList.contains("hg-vd-code-collapsed") : false, bar: bar ? bar.classList.contains("is-collapsed") : false };
    })()`);
    console.log("  folded:", JSON.stringify(folded));
    assert(folded.block && folded.bar, "折叠代码块：块与标题栏同步折叠态");
    await b.shot("05-code-fold");
    await barClick(0, ".hg-vd-cbar-fold");
    await b.sleep(250);
    const unfolded = await b.evaluate(`(() => {
      const block = document.querySelectorAll("#reqDocReaderBody .vditor-wysiwyg .vditor-reset .vditor-wysiwyg__block[data-type='code-block']")[0];
      const bar = document.querySelectorAll(".hg-vd-cbar")[0];
      return { block: block ? block.classList.contains("hg-vd-code-collapsed") : true, bar: bar ? bar.classList.contains("is-collapsed") : true };
    })()`);
    assert(!unfolded.block && !unfolded.bar, "再次点击展开");

    await barClick(0, '[data-cb-act="copy"]');
    const ts3 = await waitToast("代码已复制");
    assert(ts3.some(x => x.indexOf("代码已复制") >= 0), "复制代码有提示");
    let clip = "";
    try{ clip = await b.evaluate(`navigator.clipboard ? navigator.clipboard.readText() : ""`); }catch(e){ clip = ""; }
    if(clip) assert(clip.indexOf("deepAdd") >= 0, "剪贴板拿到代码正文");

    const quote = await textRects("引用段落：用于验证右键的引用与评论。");
    if(!quote || !quote.rects || !quote.rects.length) throw new Error("找不到引用段落");
    const qr = quote.rects[0];
    await b.rightClickAt((qr.left + Math.min(qr.right, qr.left + 80)) / 2, (qr.top + qr.bottom) / 2);
    await b.sleep(300);
    let fl = await floats();
    console.log("  quote right-click floats:", JSON.stringify(fl));
    assert(!!fl.ctx && !fl.selbar, "右键引用段落：只出现右键菜单");
    const ctxItems = await b.evaluate(`Array.from(document.querySelectorAll("#rrdCtxMenu [data-rrd-cm]")).map(x => x.getAttribute("data-rrd-cm"))`);
    console.log("  block ctx items:", ctxItems.join(","));
    assert(ctxItems.indexOf("ins-code") >= 0 && ctxItems.indexOf("ins-table") >= 0 && ctxItems.indexOf("cut") < 0, "无选区右键是块菜单");
    await b.shot("06-block-ctx");
    await b.click('#rrdCtxMenu [data-rrd-cm="ins-code"]');
    await b.sleep(700);
    const blocksNow = await b.evaluate(`document.querySelectorAll("#reqDocReaderBody .vditor-wysiwyg .vditor-reset .vditor-wysiwyg__block[data-type='code-block']").length`);
    assert(blocksNow === 3, "右键插入代码块后共 3 块：" + blocksNow);
    await b.typeText("const deepInserted = 42;");
    await b.sleep(600);
    const typed = await b.evaluate(`(() => {
      const blocks = Array.from(document.querySelectorAll("#reqDocReaderBody .vditor-wysiwyg .vditor-reset .vditor-wysiwyg__block[data-type='code-block']"));
      return { texts: blocks.map(b => (b.querySelector("code") || {}).textContent || ""), activeInCode: !!(document.activeElement && document.activeElement.closest && document.activeElement.closest("[data-type='code-block']")) };
    })()`);
    console.log("  code typed:", JSON.stringify(typed.texts), "activeInCode:", typed.activeInCode);
    assert(typed.texts.some(x => x.indexOf("deepInserted") >= 0), "新代码块插入后可直接输入");
    await saveNow("插入代码块", "deepInserted");
    await scrollToCode(2);
    const barsAtEnd = await codeBarsInfo();
    const blockRects = await b.evaluate(`(() => Array.from(document.querySelectorAll("#reqDocReaderBody .vditor-wysiwyg .vditor-reset .vditor-wysiwyg__block[data-type='code-block']")).map(x => { const r = x.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), w: Math.round(r.width) }; }))()`);
    console.log("  barsAtEnd:", JSON.stringify(barsAtEnd), "blocks:", JSON.stringify(blockRects));
    const lastBar = barsAtEnd[barsAtEnd.length - 1], lastBlock = blockRects[blockRects.length - 1];
    assert(lastBar && !lastBar.hidden && lastBar.inView, "滚动到末块时标题栏可见");
    assert(Math.abs(lastBar.top - lastBlock.top) <= 2 && Math.abs(lastBar.w - lastBlock.w) <= 2, "标题栏与代码块对齐");
    const firstOut = blockRects[0].bottom < 0 || blockRects[0].top > (await b.evaluate("innerHeight"));
    if(firstOut) assert(barsAtEnd[0].hidden, "离屏代码块标题栏自动隐藏");

    section("C 表格：右键菜单、行列插入、多选、合并拆分、编辑");
    await b.evaluate(`document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset table").scrollIntoView({ block: "center" }); true`);
    await b.sleep(400);
    let ti = await tableInfo();
    console.log("  tableInitial:", JSON.stringify(ti));
    assert(ti.rows === 4 && ti.cols === 3, "初始表格 4×3");
    let cp = await cellPoint("苹果");
    await b.rightClickAt(cp.x, cp.y);
    await b.sleep(300);
    fl = await floats();
    console.log("  table right-click floats:", JSON.stringify(fl));
    assert(!!fl.tableCtx && fl.tableCtx.length === 1 && !fl.ctx && !fl.selbar, "表格右键只出现表格菜单");
    const ctxMeta = await b.evaluate(`(() => {
      const c = document.querySelector(".hg-vd-table-ctx");
      const r = c.getBoundingClientRect();
      return {
        acts: Array.from(c.querySelectorAll("[data-hg-tc]")).map(x => x.getAttribute("data-hg-tc")),
        head: (c.querySelector(".ctx-head") || {}).textContent || "",
        inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1
      };
    })()`);
    console.log("  tableCtx:", JSON.stringify(ctxMeta));
    const needActs = ["row-below", "col-right", "rows-more", "cols-more", "row-delete", "col-delete", "table-delete", "sort-asc", "filter", "clear"];
    assert(needActs.every(a => ctxMeta.acts.indexOf(a) >= 0), "表格右键菜单项齐全");
    assert(ctxMeta.head.indexOf("第 2 行") >= 0 && ctxMeta.head.indexOf("第 1 列") >= 0, "表头行列号正确：" + ctxMeta.head);
    assert(ctxMeta.inView, "表格右键菜单在视口内");
    await b.shot("07-table-ctx");

    await b.click('.hg-vd-table-ctx [data-hg-tc="row-below"]');
    await b.sleep(350);
    ti = await tableInfo();
    assert(ti.rows === 5 && ti.cols === 3, "下方插入行后 5×3：" + JSON.stringify({ rows: ti.rows, cols: ti.cols }));
    cp = await cellPoint("香蕉");
    await b.rightClickAt(cp.x, cp.y);
    await b.sleep(250);
    await b.click('.hg-vd-table-ctx [data-hg-tc="col-right"]');
    await b.sleep(350);
    ti = await tableInfo();
    assert(ti.rows === 5 && ti.cols === 4, "右侧插入列后 5×4：" + JSON.stringify({ rows: ti.rows, cols: ti.cols }));
    cp = await cellPoint("樱桃");
    await b.rightClickAt(cp.x, cp.y);
    await b.sleep(250);
    await b.click('.hg-vd-table-ctx [data-hg-tc="rows-more"]');
    await b.sleep(250);
    fl = await floats();
    assert(!!fl.tableCtx, "插入多行面板保持打开");
    const countPanel = await b.evaluate(`(() => {
      const c = document.querySelector(".hg-vd-table-ctx");
      const input = c.querySelector('[data-hg-tc-in="count"]');
      return {
        hasInput: !!input, val: input ? input.value : "",
        sides: Array.from(c.querySelectorAll("[data-hg-tc-side]")).map(x => x.getAttribute("data-hg-tc-side")),
        hasInsert: !!c.querySelector('[data-hg-tc="insert-count"]'),
        head: (c.querySelector(".ctx-head") || {}).textContent || ""
      };
    })()`);
    console.log("  rowsMore:", JSON.stringify(countPanel));
    assert(countPanel.hasInput && countPanel.sides.join(",") === "above,below" && countPanel.hasInsert, "插入多行面板结构完整");
    await b.shot("08-table-rows-more");
    await b.setValue('.hg-vd-table-ctx [data-hg-tc-in="count"]', "2");
    await b.click('.hg-vd-table-ctx [data-hg-tc-side="below"]');
    await b.click('.hg-vd-table-ctx [data-hg-tc="insert-count"]');
    await b.sleep(400);
    ti = await tableInfo();
    assert(ti.rows === 7 && ti.cols === 4, "插入 2 行后 7×4：" + JSON.stringify({ rows: ti.rows, cols: ti.cols }));
    cp = await cellPoint("苹果");
    await b.rightClickAt(cp.x, cp.y);
    await b.sleep(250);
    await b.click('.hg-vd-table-ctx [data-hg-tc="filter"]');
    await b.sleep(250);
    const filterPanel = await b.evaluate(`(() => {
      const c = document.querySelector(".hg-vd-table-ctx");
      return {
        ops: c.querySelectorAll("[data-hg-tc-op]").length,
        hasValue: !!c.querySelector('[data-hg-tc-in="value"]'),
        hasApply: !!c.querySelector('[data-hg-tc="apply-filter"]'),
        hasBack: !!c.querySelector('[data-hg-tc="back"]'),
        head: (c.querySelector(".ctx-head") || {}).textContent || ""
      };
    })()`);
    console.log("  filterPanel:", JSON.stringify(filterPanel));
    assert(filterPanel.ops >= 3 && filterPanel.hasValue && filterPanel.hasApply, "筛选面板结构完整");
    await b.click('.hg-vd-table-ctx [data-hg-tc="back"]');
    await b.sleep(220);
    const backActs = await b.evaluate(`Array.from(document.querySelectorAll(".hg-vd-table-ctx [data-hg-tc]")).map(x => x.getAttribute("data-hg-tc"))`);
    assert(backActs.indexOf("copy") >= 0 && backActs.indexOf("filter") >= 0, "筛选面板可返回主菜单");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(220);
    fl = await floats();
    assert(!fl.tableCtx, "Escape 关闭表格右键菜单");

    let rc = await rowCells("苹果");
    console.log("  appleRow:", JSON.stringify(rc));
    await b.dragMouse(rc[0].x, rc[0].y, rc[2].x, rc[2].y, 14);
    await b.sleep(400);
    fl = await floats();
    console.log("  after table multi drag floats:", JSON.stringify(fl));
    assert(!!fl.tableMenu && !fl.ctx && !fl.selbar, "拖选多格只出现表格操作条（不叠浮条/右键菜单）");
    const menuInfo = await b.evaluate(`(() => {
      const m = document.querySelector(".hg-table-menu");
      const btns = Array.from(m.querySelectorAll("[data-action]"));
      return {
        acts: btns.map(b => b.getAttribute("data-action")),
        mergeDisabled: btns.find(b => b.getAttribute("data-action") === "merge").disabled,
        splitDisabled: btns.find(b => b.getAttribute("data-action") === "split").disabled,
        selectedCount: document.querySelectorAll("#reqDocReaderBody .vditor-wysiwyg .vditor-reset [data-hg-selected]").length
      };
    })()`);
    console.log("  tableMenu:", JSON.stringify(menuInfo));
    assert(menuInfo.acts.length >= 7 && menuInfo.selectedCount === 3 && !menuInfo.mergeDisabled && menuInfo.splitDisabled, "多格选中操作条状态正确");
    await b.shot("09-table-multiselect");
    await b.click('.hg-table-menu [data-action="merge"]');
    await b.sleep(400);
    ti = await tableInfo();
    console.log("  merged:", JSON.stringify({ row0: ti.row0, merges: ti.merges, cols: ti.cols }));
    assert(ti.merges === 1 && ti.row0.some(r => r.indexOf("苹果:3") >= 0), "合并三格为跨三列单元格：" + JSON.stringify(ti.row0));
    await b.shot("10-table-merged");
    await b.realClick('#reqDocReaderBody .vditor-wysiwyg .vditor-reset [data-hg-merge]');
    await b.sleep(400);
    const splitState = await b.evaluate(`(() => {
      const m = document.querySelector(".hg-table-menu");
      if(!m || m.hidden) return { menu: false };
      const split = m.querySelector('[data-action="split"]');
      const merge = m.querySelector('[data-action="merge"]');
      return { menu: true, splitDisabled: split ? split.disabled : true, mergeDisabled: merge ? merge.disabled : true };
    })()`);
    console.log("  splitState:", JSON.stringify(splitState));
    assert(splitState.menu && !splitState.splitDisabled && splitState.mergeDisabled, "选中合并格可拆分");
    await b.click('.hg-table-menu [data-action="split"]');
    await b.sleep(400);
    ti = await tableInfo();
    assert(ti.merges === 0 && ti.cols0 === 0 && ti.row0.some(r => r === "苹果||3|新鲜"), "拆分后恢复 3 单元格：" + JSON.stringify(ti.row0));

    rc = await rowCells("苹果");
    await b.dragMouse(rc[0].x, rc[0].y, rc[2].x, rc[2].y, 14);
    await b.sleep(350);
    await b.rightClickAt(rc[2].x, rc[2].y);
    await b.sleep(350);
    fl = await floats();
    console.log("  multiselect right-click floats:", JSON.stringify(fl));
    assert(!!fl.tableCtx && fl.tableCtx.length === 1 && !fl.ctx && !fl.selbar, "多选后右键只出现表格菜单");
    const multiHead = await b.evaluate(`(() => {
      const c = document.querySelector(".hg-vd-table-ctx");
      return { head: (c.querySelector(".ctx-head") || {}).textContent || "", hasClear3: Array.from(c.querySelectorAll("[data-hg-tc]")).some(x => x.getAttribute("data-hg-tc") === "clear" && x.textContent.indexOf("清空所选 3 格") >= 0) };
    })()`);
    console.log("  multiHead:", JSON.stringify(multiHead));
    assert(multiHead.head.indexOf("已选 3 格") >= 0 && multiHead.hasClear3, "多选右键显示已选 3 格与清空所选");
    await b.shot("11-table-multi-ctx");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(250);

    cp = await cellPoint("苹果", "end");
    console.log("  apple end point:", JSON.stringify(cp));
    await b.clickAt(cp.x, cp.y);
    await b.sleep(300);
    const afterClick = await b.evaluate(`(() => { const a = document.activeElement; const sel = window.getSelection(); return { tag: a && a.tagName, cls: a && a.className, editable: a && a.getAttribute && a.getAttribute("contenteditable"), anchor: sel && sel.anchorNode ? (sel.anchorNode.nodeType === 3 ? sel.anchorNode.textContent.slice(0, 20) : sel.anchorNode.tagName) : "", tableSel: document.querySelectorAll(".vditor-reset [data-hg-selected]").length }; })()`);
    console.log("  after cell click:", JSON.stringify(afterClick));
    await b.typeText("派");
    await b.sleep(300);
    console.log("  table text after type:", await b.evaluate(`(() => { const t = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset table"); return t ? t.textContent.replace(/\\s+/g, " ").slice(0, 120) : "NO-TABLE"; })()`));
    await b.sleep(500);
    const edited = await b.evaluate(`(() => {
      const t = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset table");
      return t ? t.textContent.replace(/\\s+/g, " ") : "";
    })()`);
    assert(edited.indexOf("苹果派") >= 0, "表格单元格可直接输入：苹果派");
    await saveNow("单元格编辑", "苹果派");
    const savedAfterTable = await getSaved();
    assert(savedAfterTable.content.indexOf("苹果派") >= 0 && savedAfterTable.content.indexOf("名称") >= 0, "表格编辑已写入服务端");
    await b.shot("12-table-edited");

    section("D 图片：选中缩放、保存回读、右键预览");
    await b.evaluate(`(() => { const img = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset img"); if(img) img.scrollIntoView({ block: "center" }); return true; })()`);
    await b.sleep(500);
    let imgInfo = await b.evaluate(`(() => {
      const img = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset img");
      if(!img) return null;
      const r = img.getBoundingClientRect();
      return { cx: Math.round((r.left + r.right) / 2), cy: Math.round((r.top + r.bottom) / 2), w: Math.round(r.width), h: Math.round(r.height), naturalW: img.naturalWidth, attrW: img.getAttribute("width") || "" };
    })()`);
    console.log("  image:", JSON.stringify(imgInfo));
    await b.clickAt(imgInfo.cx, imgInfo.cy);
    await b.sleep(350);
    fl = await floats();
    console.log("  after image click floats:", JSON.stringify(fl));
    const handles = await b.evaluate(`(() => {
      const f = document.querySelector(".hg-img-frame");
      if(!f || f.hidden) return { frame: false };
      const hs = Array.from(f.querySelectorAll(".hg-img-handle")).map(h => { const r = h.getBoundingClientRect(); return { corner: h.getAttribute("data-hg-img"), x: Math.round((r.left + r.right) / 2), y: Math.round((r.top + r.bottom) / 2), w: Math.round(r.width) }; });
      return { frame: true, handles: hs };
    })()`);
    console.log("  handles:", JSON.stringify(handles));
    assert(handles.frame && handles.handles && handles.handles.length === 4 && handles.handles.every(h => h.w > 0), "点击图片出现边框与四角把手");
    await b.shot("13-image-selected");
    const beforeW = imgInfo.w;
    const se = handles.handles.find(h => h.corner === "se");
    await b.dragMouse(se.x, se.y, se.x + 90, se.y + 45, 12);
    await b.sleep(500);
    imgInfo = await b.evaluate(`(() => {
      const img = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset img");
      const r = img.getBoundingClientRect();
      const f = document.querySelector(".hg-img-frame");
      return { w: Math.round(r.width), h: Math.round(r.height), attrW: img.getAttribute("width") || "", frameW: f ? Math.round(f.getBoundingClientRect().width) : 0, frameVisible: !!(f && !f.hidden) };
    })()`);
    console.log("  after resize:", JSON.stringify(imgInfo), "beforeW:", beforeW);
    assert(imgInfo.w >= beforeW + 50, "拖右下把手放大图片：" + beforeW + "→" + imgInfo.w);
    assert(parseInt(imgInfo.attrW, 10) > 0 && Math.abs(parseInt(imgInfo.attrW, 10) - imgInfo.w) <= 3, "图片 width 属性同步：" + imgInfo.attrW);
    assert(imgInfo.frameVisible && Math.abs(imgInfo.frameW - imgInfo.w) <= 2, "缩放框跟随图片尺寸");
    await saveNow("图片缩放", 'width="' + imgInfo.attrW + '"');
    const savedW = parseInt(imgInfo.attrW, 10);
    await b.shot("14-image-resized");

    await reloadDoc();
    await b.sleep(500);
    const reImg = await b.evaluate(`(() => {
      const img = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset img");
      if(!img) return null;
      const r = img.getBoundingClientRect();
      return { w: Math.round(r.width), naturalW: img.naturalWidth, attrW: img.getAttribute("width") || "", loaded: img.complete && img.naturalWidth > 0 };
    })()`);
    console.log("  reloaded image:", JSON.stringify(reImg), "savedW:", savedW);
    assert(!!reImg && reImg.loaded && Math.abs(reImg.w - savedW) <= 4, "刷新后图片宽度保持：" + JSON.stringify(reImg));

    await b.evaluate(`(() => { const img = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset img"); if(img) img.scrollIntoView({ block: "center" }); return true; })()`);
    await b.sleep(450);
    imgInfo = await b.evaluate(`(() => { const img = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset img"); const r = img.getBoundingClientRect(); return { cx: Math.round((r.left + r.right) / 2), cy: Math.round((r.top + r.bottom) / 2) }; })()`);
    await b.rightClickAt(imgInfo.cx, imgInfo.cy);
    await b.sleep(350);
    fl = await floats();
    console.log("  image right-click floats:", JSON.stringify(fl));
    assert(!!fl.ctx && fl.ctx.length === 1 && !fl.selbar && !fl.tableCtx, "图片右键只出现图片菜单");
    const imgMenu = await b.evaluate(`Array.from(document.querySelectorAll("#rrdCtxMenu [data-rrd-cm]")).map(x => x.getAttribute("data-rrd-cm"))`);
    console.log("  image ctx items:", imgMenu.join(","));
    assert(imgMenu.join(",") === "imgview,imgcopy,imgdownload,imgurl", "图片右键菜单项：" + imgMenu.join(","));
    await b.shot("15-image-ctx");
    await b.click('#rrdCtxMenu [data-rrd-cm="imgview"]');
    await b.waitFor(`!!document.querySelector(".att-modal:not([hidden]) .att-img-stage:not([hidden]) img")`, "图片预览弹框", 5000);
    await b.sleep(400);
    const prev = await b.evaluate(`(() => {
      const m = document.querySelector(".att-modal");
      const img = m.querySelector(".att-img-stage img");
      const r = img.getBoundingClientRect();
      return { modalVisible: !m.hidden && getComputedStyle(m).display !== "none", w: Math.round(r.width), h: Math.round(r.height), naturalW: img.naturalWidth, name: (m.querySelector(".ap-name") || {}).textContent || "" };
    })()`);
    console.log("  preview:", JSON.stringify(prev));
    assert(prev.modalVisible && prev.naturalW === 480 && prev.w > 100 && prev.h > 50, "图片预览弹框展示原图");
    await b.shot("16-image-preview");
    await b.click(".att-modal .ap-close");
    await b.sleep(350);
    fl = await floats();
    console.log("  after close preview floats:", JSON.stringify(fl));
    assert(!fl.attModal, "关闭预览后弹框隐藏");


    section("E 选区浮条与右键菜单：单选/加粗/字号/颜色/清除、选中后再右击是否叠浮层");
    await dragSelectText("用于验证选区工具条", 0);
    await b.sleep(450);
    fl = await floats();
    console.log("  after drag select floats:", JSON.stringify(fl));
    assert(!!fl.selbar && fl.selbar.length === 1 && !fl.ctx && !fl.rdSelBubble && !fl.rail, "划选正文只出现选区浮条（不叠其他浮层）");
    const selbarInfo = await b.evaluate(`(() => {
      const b = document.getElementById("rdeSelbar");
      if(!b || b.hidden) return null;
      const br = b.getBoundingClientRect();
      const btns = Array.from(b.querySelectorAll("button")).filter(x => {
        const r = x.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(x).visibility !== "hidden";
      }).map(x => { const r = x.getBoundingClientRect(); return { act: x.getAttribute("data-rde-act") || (x.getAttribute("data-rde-size") ? "size-opt" : "pop-btn"), top: Math.round((r.top + r.bottom) / 2), h: Math.round(r.height), w: Math.round(r.width), text: x.textContent.trim() }; });
      const visibleBtns = btns.filter(x => x.act !== "size-opt" && x.act !== "pop-btn");
      const tops = visibleBtns.map(x => x.top);
      return { left: Math.round(br.left), top: Math.round(br.top), right: Math.round(br.right), bottom: Math.round(br.bottom), w: Math.round(br.width), h: Math.round(br.height),
        acts: visibleBtns.map(x => x.act), topSpread: tops.length ? Math.max(...tops) - Math.min(...tops) : 0,
        scrollW: b.scrollWidth, clientW: b.clientWidth, vw: innerWidth, vh: innerHeight };
    })()`);
    console.log("  selbar:", JSON.stringify(selbarInfo));
    assert(!!selbarInfo && selbarInfo.h <= 46 && selbarInfo.topSpread <= 2, "选区浮条单行不折行：h=" + (selbarInfo && selbarInfo.h) + " spread=" + (selbarInfo && selbarInfo.topSpread));
    assert(!!selbarInfo && selbarInfo.left >= 8 && selbarInfo.right <= selbarInfo.vw - 8 && selbarInfo.top >= 8 && selbarInfo.bottom <= selbarInfo.vh - 8, "选区浮条完整落在视口内");
    assert(!!selbarInfo && selbarInfo.topSpread <= 2, "选区浮条按钮垂直居中对齐");
    const needMdActs = ["size", "color", "bold", "italic", "strike", "code", "clear", "addlink", "comment", "copy", "link", "quote"];
    const missingActs = needMdActs.filter(a => !selbarInfo.acts.includes(a));
    assert(missingActs.length === 0, "Markdown 浮条按钮齐全（缺：" + missingActs.join(",") + "）");
    await b.shot("17-selbar");

    const selRect = await textRects("用于验证选区工具条", 0);
    const sr = selRect.rects && selRect.rects[0];
    await b.rightClickAt(sr.left + 6, (sr.top + sr.bottom) / 2);
    await b.sleep(600);
    fl = await floats();
    console.log("  select then right-click floats:", JSON.stringify(fl));
    assert(!!fl.ctx && fl.ctx.length === 1 && !fl.selbar && !fl.rdSelBubble && !fl.rail, "选中后右击只出现右键菜单（浮条已收起，不出现双工具条）");
    const selCtxItems = await b.evaluate(`Array.from(document.querySelectorAll("#rrdCtxMenu [data-rrd-cm]")).map(x => x.getAttribute("data-rrd-cm"))`);
    console.log("  sel ctx items:", selCtxItems.join(","));
    assert(["copy", "cut", "paste", "fmt-bold", "fmt-underline", "fmt-clear", "link", "quote"].every(a => selCtxItems.includes(a)), "选中右键菜单具备复制/剪切/粘贴/格式/链接/引用");
    await b.shot("18-select-right-click");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(250);
    fl = await floats();
    assert(!fl.ctx, "Escape 关闭右键菜单");

    await dragSelectText("用于验证选区工具条", 0);
    await b.sleep(450);
    console.log("  before size click floats:", JSON.stringify(await floats()), "sel=", JSON.stringify(await b.evaluate(`String(window.getSelection() || "")`)), "active=", await b.evaluate(`document.activeElement && document.activeElement.tagName + "." + document.activeElement.className`));
    await clickEl('#rdeSelbar [data-rde-act="size"]');
    await b.sleep(250);
    const sizePop = await b.evaluate(`(() => {
      const p = document.querySelector("#rdeSelbar .rde-sizepop");
      if(!p || p.hidden) return null;
      const r = p.getBoundingClientRect();
      const opts = Array.from(p.querySelectorAll("[data-rde-size]")).map(x => ({ v: x.getAttribute("data-rde-size"), checked: x.getAttribute("aria-checked") }));
      return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height), n: opts.length, has16: opts.some(o => o.v === "16"), hasDefaultChecked: opts.some(o => o.v === "" && o.checked === "true"), inView: r.width > 50 && r.height > 50 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, up: p.classList.contains("is-up") };
    })()`);
    console.log("  size pop:", JSON.stringify(sizePop));
    assert(!!sizePop && sizePop.n >= 12 && sizePop.has16 && sizePop.hasDefaultChecked, "字号二级菜单：默认项选中且含 16 等档位");
    assert(!!sizePop && sizePop.inView, "字号面板完整落在视口内");
    await b.shot("19-selbar-size-pop");
    await clickEl('#rdeSelbar .rde-sizepop:not([hidden]) [data-rde-size="16"]');
    await b.sleep(500);
    const styledSize = await b.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset");
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n;
      while((n = walker.nextNode())){
        const i = n.nodeValue.indexOf("用于验证选区工具条");
        if(i < 0) continue;
        const host = n.nodeType === 3 ? n.parentElement : n;
        const span = host && host.closest("span[style]");
        const cs = span ? getComputedStyle(span) : null;
        return { found: true, tag: host && host.tagName, style: span ? span.getAttribute("style") : "", fs: cs ? cs.fontSize : "", spanText: span ? span.textContent : "" };
      }
      return { found: false };
    })()`);
    console.log("  styledSize:", JSON.stringify(styledSize));
    assert(styledSize.found && /font-size/.test(styledSize.style || ""), "字号 16 已落到内联 span style：" + styledSize.style);

    fl = await floats();
    const selAfterSize = await b.evaluate(`(() => { const s = window.getSelection(); return s ? String(s.toString() || "") : ""; })()`);
    console.log("  after size sel text:", JSON.stringify(selAfterSize), "floats keys:", Object.keys(fl).join(","));
    assert(!!fl.selbar && selAfterSize.indexOf("用于验证选区工具条") >= 0, "改字号后选区保留且浮条仍在");
    await clickEl('#rdeSelbar [data-rde-act="color"]');
    await b.sleep(250);
    const colorPop = await b.evaluate(`(() => {
      const p = document.querySelector("#rdeSelbar .rde-palette[data-rde-pop='color']");
      if(!p || p.hidden) return null;
      const r = p.getBoundingClientRect();
      return { swatches: p.querySelectorAll("[data-rde-color]").length, inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, left: Math.round(r.left), top: Math.round(r.top) };
    })()`);
    console.log("  color pop:", JSON.stringify(colorPop));
    assert(!!colorPop && colorPop.swatches === 7 && colorPop.inView, "文字颜色面板 7 个色块且在视口内");
    await clickEl('#rdeSelbar .rde-palette:not([hidden]) [data-rde-color="#D92D20"]');
    await b.sleep(500);
    const styledColor = await b.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset");
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n;
      while((n = walker.nextNode())){
        if(n.nodeValue.indexOf("用于验证选区工具条") < 0) continue;
        const span = n.parentElement && n.parentElement.closest("span[style]");
        return { style: span ? span.getAttribute("style") : "", color: span ? getComputedStyle(span).color : "" };
      }
      return {};
    })()`);
    console.log("  styledColor:", JSON.stringify(styledColor));
    assert(/color/i.test(styledColor.style || "") && styledColor.color !== "", "红色已落到内联 span style：" + styledColor.style);

    fl = await floats();
    if(fl.selbar){
      await clickEl('#rdeSelbar [data-rde-act="clear"]');
      await b.sleep(500);
    }
    const cleared = await b.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset");
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n;
      while((n = walker.nextNode())){
        if(n.nodeValue.indexOf("用于验证选区工具条") < 0) continue;
        const span = n.parentElement && n.parentElement.closest("span[style]");
        return { style: span ? span.getAttribute("style") : "", inStrong: !!(n.parentElement && n.parentElement.closest("strong")) };
      }
      return { missing: true };
    })()`);
    console.log("  cleared:", JSON.stringify(cleared));
    assert(!cleared.missing && !cleared.style, "清除格式去掉字号与颜色内联样式");
    await saveNow("清除格式后保存", "用于验证选区工具条");
    const savedAfterFmt = await getSaved();
    assert(savedAfterFmt.content.indexOf("16pt") < 0 && savedAfterFmt.content.indexOf("D92D20") < 0, "清除格式后服务端正文不再含字号/颜色样式");

    section("F 窄屏 390：选区浮条单行横滑与视口夹取");
    await b.viewport(390, 780);
    await b.sleep(600);
    await dragSelectText("用于验证选区工具条", 0);
    await b.sleep(500);
    const narrow = await b.evaluate(`(() => {
      const b = document.getElementById("rdeSelbar");
      if(!b || b.hidden) return null;
      const r = b.getBoundingClientRect();
      const btns = Array.from(b.querySelectorAll("button")).filter(x => { const q = x.getBoundingClientRect(); return q.width > 1 && q.height > 1 && !x.closest("[data-rde-pop]"); });
      const tops = btns.map(x => { const q = x.getBoundingClientRect(); return Math.round((q.top + q.bottom) / 2); });
      return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height),
        scrollW: b.scrollWidth, clientW: b.clientWidth, overflow: getComputedStyle(b).overflowX, topSpread: Math.max(...tops) - Math.min(...tops), vw: innerWidth, vh: innerHeight, n: btns.length };
    })()`);
    console.log("  narrow selbar:", JSON.stringify(narrow));
    assert(!!narrow && narrow.left >= 8 && narrow.right <= narrow.vw - 8, "390 下浮条不溢出视口：" + JSON.stringify(narrow && { l: narrow.left, r: narrow.right, vw: narrow.vw }));
    assert(!!narrow && narrow.topSpread <= 2 && narrow.h <= 46, "390 下浮条保持单行：" + JSON.stringify(narrow && { h: narrow.h, spread: narrow.topSpread }));
    assert(!!narrow && narrow.scrollW > narrow.clientW && narrow.overflow === "auto", "390 下浮条内部横向滚动，不挤压换行");
    await b.shot("20-narrow-selbar");
    await b.pressKey("Escape", "Escape", 0);
    await b.viewport(1440, 900);
    await b.sleep(600);

    section("G 只读账号：正文不可编辑、选区与右键不叠浮层");
    await b.login(VIEWER, PASS);
    await b.ensureDocsView();
    let gOpenErr = null;
    try { await b.openDoc(DOC_ID, DOC_TITLE); } catch(e){ gOpenErr = e; }
    if(gOpenErr){
      const diag = await b.evaluate(`(async () => {
        let api = null;
        try{ const r = await fetch("/hourglass/api/req-docs/" + ${JSON.stringify(DOC_ID)} + "?workspace=" + ${JSON.stringify(WS)}, { credentials: "same-origin" }); api = r.status + ":" + (await r.text()).slice(0, 200); }catch(e){ api = "err " + e.message; }
        const rb = document.getElementById("reqDocReader");
        return JSON.stringify({
          view: document.body.dataset.view, hash: location.hash,
          reader: rb ? (rb.className + "|" + rb.innerText.slice(0, 200)) : "none",
          titleText: (document.querySelector(".rrd-title-text") || {}).textContent || null,
          liveTitle: (document.getElementById("rrdLiveTitle") || {}).value || null,
          docs: Array.from(document.querySelectorAll("[data-doc-id]")).map(x => x.getAttribute("data-doc-id")).slice(0, 30),
          toasts: Array.from(document.querySelectorAll("#toastWrap .toast")).map(e => e.textContent),
          api: api
        });
      })()`);
      console.log("  G open diag:", diag);
      console.log("  G errors:", JSON.stringify(b.errors), "net:", JSON.stringify(b.netErrors));
      await b.shot("21-g-open-fail");
      throw gOpenErr;
    }
    await b.waitFor(`!!document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset")`, "只读正文");
    await b.sleep(800);
    const roInfo = await b.evaluate(`(() => {
      const root = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset");
      const wrap = document.querySelector("#reqDocReaderBody .rrd-vditor");
      const tb = document.querySelector("#reqDocReaderBody .vditor-toolbar");
      return { editable: root ? root.getAttribute("contenteditable") : "no-root", wrapClass: wrap ? wrap.className : "", toolbarH: tb ? Math.round(tb.getBoundingClientRect().height) : -1, state: (document.getElementById("rrdInlineState") || {}).textContent || "" };
    })()`);
    console.log("  readonly info:", JSON.stringify(roInfo));
    assert(roInfo.editable === "false" && roInfo.wrapClass.indexOf("is-readonly") >= 0, "只读账号进入只读正文（contenteditable=false）");
    await dragSelectText("用于验证选区工具条", 0);
    await b.sleep(500);
    fl = await floats();
    console.log("  readonly after select floats:", JSON.stringify(fl));
    assert(!fl.selbar && !fl.ctx, "只读划选不出现编辑浮条与右键菜单");
    const roRect = await textRects("用于验证选区工具条", 0);
    const rr = roRect.rects && roRect.rects[0];
    await b.rightClickAt(rr.left + 6, (rr.top + rr.bottom) / 2);
    await b.sleep(500);
    fl = await floats();
    console.log("  readonly select+rightclick floats:", JSON.stringify(fl));
    assert(!!fl.ctx && fl.ctx.length === 1 && !fl.selbar && !fl.rdSelBubble, "只读选中后右击只出现一份右键菜单（不叠浮条/气泡）");
    const roCtx = await b.evaluate(`Array.from(document.querySelectorAll("#rrdCtxMenu [data-rrd-cm]")).map(x => x.getAttribute("data-rrd-cm"))`);
    console.log("  readonly ctx items:", roCtx.join(","));
    assert(roCtx.includes("copy") && !roCtx.includes("cut") && !roCtx.includes("fmt-bold") && !roCtx.includes("paste"), "只读右键菜单只给复制类，不给剪切/粘贴/格式");
    await b.shot("21-readonly-ctx");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(250);
    await b.login(OWNER, PASS);
    await b.ensureDocsView();
    await b.openDoc(DOC_ID, DOC_TITLE);
    await b.waitFor(`!!document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset h1")`, "回到可编辑正文");
    await b.sleep(700);

    section("H1 评论：选区引用、附件、锚点随编辑、回复、解决、表态、编辑、转工作项");
    const cmtPanel0 = await b.evaluate(`(() => { const p = document.getElementById("rrdComments"); return p ? { hidden: p.hidden, disp: getComputedStyle(p).display } : null; })()`);
    console.log("  comments panel before:", JSON.stringify(cmtPanel0));
    if(cmtPanel0 && !cmtPanel0.hidden){ await b.click("#rrdCommentsX"); await b.sleep(250); }
    await dragSelectText(QUOTE_TEXT, 0);
    await b.sleep(450);
    const flH = await floats();
    const selText = await b.evaluate(`String(window.getSelection() || "")`);
    console.log("  quote selection:", JSON.stringify(selText), "floats:", JSON.stringify(flH));
    assert(!!flH.selbar && flH.selbar.length === 1, "选中正文出现选区浮条");
    assert(selText.indexOf(QUOTE_TEXT.slice(0, 8)) >= 0, "选区文本落在目标句子上");
    await clickEl('#rdeSelbar [data-rde-act="comment"]');
    await b.waitFor(`(() => { const p = document.getElementById("rrdComments"); const chip = document.getElementById("rrdQuoteChip"); return !!(p && !p.hidden && chip && !chip.hidden); })()`, "评论侧栏与引用条展开", 6000);
    const quoteChip = await b.evaluate(`(() => ({ text: (document.getElementById("rrdQuoteText") || {}).textContent || "", focus: document.activeElement && document.activeElement.id }))()`);
    console.log("  quote chip:", JSON.stringify(quoteChip));
    assert(quoteChip.text === selText.trim(), "引用条展示选中的原句");
    assert(quoteChip.focus === "rrdCommentInput", "点评论后焦点落到评论输入框");
    await b.setFile("#rrdCommentFileInput", [pngPath]);
    await sleep(300);
    const pend1 = await b.evaluate(`(() => ({ chips: document.querySelectorAll("#rrdCommentFiles .comment-attach-chip").length, name: (document.querySelector("#rrdCommentFiles .ca-name") || {}).textContent || "", thumb: document.querySelectorAll("#rrdCommentFiles .ca-thumb").length, tip: (document.getElementById("rrdAttachTip") || {}).textContent || "" }))()`);
    console.log("  pending after add:", JSON.stringify(pend1));
    assert(pend1.chips === 1 && pend1.name === "deep-shot.png" && pend1.thumb === 1, "评论附件待上传区显示图片缩略图与文件名");
    assert(pend1.tip.indexOf("待上传 1 个") >= 0, "待上传提示显示 1 个");
    await mustClick('#rrdCommentFiles [data-doc-pending-rm="0"][data-doc-pending-scope="reader"]', "移除待上传附件");
    await sleep(250);
    const pend0 = await b.evaluate(`({ chips: document.querySelectorAll("#rrdCommentFiles .comment-attach-chip").length, tip: (document.getElementById("rrdAttachTip") || {}).textContent || "" })`);
    assert(pend0.chips === 0 && pend0.tip === "", "点 × 可移除待上传附件");
    await b.setFile("#rrdCommentFileInput", [pngPath]);
    await sleep(250);
    await b.setValue("#rrdCommentInput", "深度评论 COMMENT-H1 核实引用锚点与附件");
    await mustClick("#rrdCommentSend", "发表评论");
    const toastList1 = await waitToast("评论已发表", 8000);
    console.log("  comment toasts:", JSON.stringify(toastList1));
    assert(toastList1.some(x => x.indexOf("评论已发表，附件已上传") >= 0), "带附件评论发表后提示附件已上传");
    const cmtRow = await poll(() => {
      const line = mysql(`SELECT id, quote_text, IFNULL(quote_start,'NULL'), IFNULL(quote_end,'NULL'), IFNULL(resolved_at,''), IFNULL(task_id,''), IFNULL(edited_at,''), content FROM req_doc_comment WHERE doc_id='${DOC_ID}' AND content LIKE '%COMMENT-H1%' AND parent_id IS NULL LIMIT 1`);
      if(!line) return null;
      const p = line.split("\t");
      return { id: p[0], quoteText: p[1], start: p[2] === "NULL" ? null : Number(p[2]), end: p[3] === "NULL" ? null : Number(p[3]), resolvedAt: p[4], taskId: p[5], editedAt: p[6], content: p[7] };
    }, v => v && v.start != null && v.end != null, "评论入库并回填锚点", 12000);
    console.log("  comment row:", JSON.stringify(cmtRow));
    assert(cmtRow.quoteText === selText.trim(), "评论入库引用文本与选区一致");
    assert(cmtRow.end - cmtRow.start === cmtRow.quoteText.length, "评论锚点区间长度与引用字符数一致");
    const attN = await poll(() => Number(mysql(`SELECT COUNT(*) FROM attachment WHERE target_kind='doc_comment' AND target_id='${cmtRow.id}' AND filename='deep-shot.png'`)), n => n >= 1, "评论附件入库", 8000);
    assert(attN >= 1, "评论图片附件落库");
    const domCmt = await poll(() => b.evaluate(`(() => {
      const item = document.querySelector('.reqdoc-comment-item:not(.is-reply)[data-rrd-comment-id="${cmtRow.id}"]');
      if(!item) return null;
      return {
        body: (item.querySelector(".reqdoc-comment-body") || {}).textContent || "",
        quote: (item.querySelector(".reqdoc-comment-quote") || {}).textContent || "",
        imgs: item.querySelectorAll(".dem-comment-imgs .dem-comment-img").length
      };
    })()`), v => v && v.imgs >= 1, "评论卡片与图片附件渲染", 10000);
    console.log("  comment card:", JSON.stringify({ body: domCmt.body, quote: domCmt.quote, imgs: domCmt.imgs }));
    assert(domCmt.body.indexOf("COMMENT-H1") >= 0 && domCmt.quote.indexOf(cmtRow.quoteText) >= 0, "评论卡片显示正文与引用");
    assert(domCmt.imgs === 1, "评论卡片显示图片缩略图附件");
    await b.shot("22-comments");

    const oldStart = cmtRow.start, oldEnd = cmtRow.end;
    await placeCaretAfter("深度样张标题");
    await b.typeText("补充");
    await poll(editorText, v => String(v || "").indexOf("深度样张标题补充") >= 0, "标题后插入文字", 5000);
    await waitAutosaved("深度样张标题补充");
    const shifted = await poll(() => {
      const line = mysql(`SELECT IFNULL(quote_start,'NULL'), IFNULL(quote_end,'NULL') FROM req_doc_comment WHERE id='${cmtRow.id}'`);
      const p = (line || "").split("\t");
      return { start: p[0] === "NULL" ? null : Number(p[0]), end: p[1] === "NULL" ? null : Number(p[1]) };
    }, v => v.start != null && v.start > oldStart && v.end - v.start === (oldEnd - oldStart), "锚点随标题编辑后移并写回", 10000);
    console.log("  anchor shift:", JSON.stringify({ oldStart, oldEnd, newStart: shifted.start, newEnd: shifted.end }));
    assert(shifted.start === oldStart + 2 && shifted.end === oldEnd + 2, "插入 2 个字符后引用区间精确 +2");
    const hlTexts = await poll(() => highlightTexts("rrd-inline-comment"), arr => arr && arr.some(t => t === cmtRow.quoteText.trim()), "评论高亮跟随新位置", 8000);
    console.log("  comment highlight:", JSON.stringify(hlTexts));

    await mustClick(`[data-rrd-reply-comment="${cmtRow.id}"]`, "回复按钮");
    await b.waitFor(`!!document.getElementById("rrdcReplyBox") && !!document.getElementById("rrdcReplyInput")`, "回复框展开", 5000);
    await b.setFile("#rrdReplyFileInput", [pngPath]);
    await poll(() => b.evaluate(`document.querySelectorAll("#rrdReplyFiles .comment-attach-chip").length`), n => n === 1, "回复待上传附件出现", 4000);
    const replyTip = await b.evaluate(`(document.getElementById("rrdReplyAttachTip") || {}).textContent || ""`);
    assert(replyTip.indexOf("待上传 1 个") >= 0, "回复框附件提示显示 1 个");
    await b.setValue("#rrdcReplyInput", "回复 COMMENT-H1-REPLY 收到");
    await mustClick("[data-rrd-reply-send]", "发送回复");
    const toastReply = await waitToast("回复已发表", 8000);
    console.log("  reply toasts:", JSON.stringify(toastReply));
    assert(toastReply.some(x => x.indexOf("回复已发表，附件已上传") >= 0), "带附件回复发表后提示附件已上传");
    const replyRow = await poll(() => {
      const line = mysql(`SELECT id, parent_id, content FROM req_doc_comment WHERE doc_id='${DOC_ID}' AND parent_id='${cmtRow.id}' AND content LIKE '%COMMENT-H1-REPLY%' LIMIT 1`);
      if(!line) return null;
      const p = line.split("\t");
      return { id: p[0], parentId: p[1], content: p[2] };
    }, v => !!v, "回复入库", 8000);
    const domReply = await poll(() => b.evaluate(`(() => {
      const item = document.querySelector('.reqdoc-comment-item.is-reply[data-rrd-comment-id="${replyRow.id}"]');
      if(!item) return null;
      return { body: (item.querySelector(".reqdoc-comment-body") || {}).textContent || "", imgs: item.querySelectorAll(".dem-comment-imgs .dem-comment-img").length };
    })()`), v => v && v.body.indexOf("COMMENT-H1-REPLY") >= 0 && v.imgs >= 1, "回复卡片渲染", 8000);
    assert(domReply.imgs === 1, "回复卡片显示图片附件");
    const replyAttN = await poll(() => Number(mysql(`SELECT COUNT(*) FROM attachment WHERE target_kind='doc_comment' AND target_id='${replyRow.id}' AND filename='deep-shot.png'`)), n => n >= 1, "回复附件入库", 8000);
    assert(replyAttN >= 1, "回复图片附件落库");

    await mustClick(`[data-rrd-resolve-comment="${cmtRow.id}"]`, "解决按钮");
    const toastRes = await waitToast("已标记为解决", 6000);
    assert(toastRes.some(x => x.indexOf("已标记为解决") >= 0), "解决评论后出现提示");
    const resolvedAt = await poll(() => mysql(`SELECT IFNULL(resolved_at,'') FROM req_doc_comment WHERE id='${cmtRow.id}'`), v => v !== "", "解决状态入库", 6000);
    assert(resolvedAt !== "", "解决状态已写入");
    await poll(() => b.evaluate(`!!document.querySelector('.reqdoc-comment-item[data-rrd-comment-id="${cmtRow.id}"]')`), v => v === false, "默认未解决筛选隐藏已解决评论", 6000);
    assert(true, "默认「未解决」筛选隐藏已解决评论");
    await mustClick('#rrdcFilter [data-rrd-cfilter="all"]', "全部筛选");
    await b.waitFor(`!!document.querySelector("#rrdCommentList .rrdc-resolved")`, "已解决分组出现", 5000);
    const resolvedBodyHidden = await b.evaluate(`(() => { const body = document.querySelector("#rrdCommentList .rrdc-resolved-body"); return body ? body.hidden : null; })()`);
    assert(resolvedBodyHidden === true, "已解决分组默认折叠");
    await mustClick("#rrdCommentList .rrdc-resolved-head[data-rrd-resolved-toggle]", "展开已解决分组");
    const resItem = await poll(() => b.evaluate(`(() => {
      const item = document.querySelector('.reqdoc-comment-item.is-resolved[data-rrd-comment-id="${cmtRow.id}"]');
      if(!item) return null;
      return { badge: (item.querySelector(".reqdoc-resolved-badge") || {}).textContent || "", resolveBtn: (item.querySelector('[data-rrd-resolve-comment]') || {}).textContent || "" };
    })()`), v => v && v.badge === "已解决", "已解决卡片展开显示", 5000);
    assert(resItem.resolveBtn.trim() === "重新打开", "已解决评论按钮变为重新打开");
    await b.shot("23-comment-resolved");
    await mustClick(`[data-rrd-resolve-comment="${cmtRow.id}"][data-resolved="1"]`, "重新打开");
    const toastReopen = await waitToast("已重新打开", 6000);
    assert(toastReopen.some(x => x.indexOf("已重新打开") >= 0), "重新打开评论后出现提示");
    await poll(() => mysql(`SELECT IFNULL(resolved_at,'') FROM req_doc_comment WHERE id='${cmtRow.id}'`), v => v === "", "重新打开状态入库", 6000);
    await poll(() => b.evaluate(`(() => { const el = document.querySelector('.reqdoc-comment-item[data-rrd-comment-id="${cmtRow.id}"]'); return el ? el.classList.contains("is-resolved") : null; })()`), v => v === false, "重新打开后卡片恢复未解决样式", 6000);
    assert(true, "重新打开后评论恢复未解决样式");
    await mustClick('#rrdcFilter [data-rrd-cfilter="unresolved"]', "未解决筛选");
    await b.waitFor(`!!document.querySelector('.reqdoc-comment-item:not(.is-reply)[data-rrd-comment-id="${cmtRow.id}"]')`, "未解决列表重新出现评论", 5000);
    assert(true, "切回「未解决」筛选后评论可见");

    await mustClick(`[data-rrd-react-add="${cmtRow.id}"]`, "打开表情面板");
    await b.waitFor(`(() => { const s = document.getElementById("rrdcShelf-${cmtRow.id}"); return !!(s && !s.hidden); })()`, "表情面板展开", 4000);
    await mustClick(`#rrdcShelf-${cmtRow.id} [data-rrd-react-emoji="👍"]`, "选择 👍");
    const reactOn = await poll(() => b.evaluate(`(() => {
      const item = document.querySelector('.reqdoc-comment-item:not(.is-reply)[data-rrd-comment-id="${cmtRow.id}"]');
      if(!item) return null;
      const chip = Array.from(item.querySelectorAll(".rrdc-reacts .rrdc-react")).find(x => x.getAttribute("data-rrd-react-emoji") === "👍");
      return chip ? { mine: chip.classList.contains("is-mine"), text: chip.textContent.trim() } : null;
    })()`), v => v && v.mine, "👍 回应显示为我的回应", 8000);
    console.log("  reaction on:", JSON.stringify(reactOn));
    const reactDb1 = await poll(() => mysql(`SELECT IFNULL(reactions,'') FROM req_doc_comment WHERE id='${cmtRow.id}'`), v => v.indexOf("👍") >= 0, "回应入库", 8000);
    assert(reactDb1.indexOf("👍") >= 0, "表情回应已入库");
    await mustClick(`.reqdoc-comment-item:not(.is-reply)[data-rrd-comment-id="${cmtRow.id}"] .rrdc-reacts [data-rrd-react-comment="${cmtRow.id}"][data-rrd-react-emoji="👍"]`, "再次点击取消回应");
    await poll(() => b.evaluate(`(() => {
      const item = document.querySelector('.reqdoc-comment-item:not(.is-reply)[data-rrd-comment-id="${cmtRow.id}"]');
      if(!item) return null;
      return Array.from(item.querySelectorAll(".rrdc-reacts .rrdc-react")).filter(x => x.getAttribute("data-rrd-react-emoji") === "👍").length;
    })()`), v => v === 0, "取消回应后胶囊消失", 8000);
    const reactDb2 = await poll(() => mysql(`SELECT IFNULL(reactions,'') FROM req_doc_comment WHERE id='${cmtRow.id}'`), v => v.indexOf("👍") < 0, "取消回应入库", 8000);
    assert(reactDb2.indexOf("👍") < 0, "再次点击取消回应已入库");

    await mustClick(`[data-rrd-cmenu="${cmtRow.id}"]`, "评论更多菜单");
    await b.waitFor(`(() => { const m = document.getElementById("rrdcMenu-${cmtRow.id}"); return !!(m && !m.hidden); })()`, "评论菜单展开", 4000);
    await mustClick(`[data-rrd-edit-comment="${cmtRow.id}"]`, "编辑评论");
    await b.waitFor(`!!document.getElementById("rrdcEditInput")`, "评论编辑框出现", 4000);
    await b.setValue("#rrdcEditInput", "深度评论编辑后 COMMENT-H1-EDIT 已验证");
    await mustClick(`[data-rrd-edit-save="${cmtRow.id}"]`, "保存评论编辑");
    const toastEdit = await waitToast("评论已更新", 6000);
    assert(toastEdit.some(x => x.indexOf("评论已更新") >= 0), "评论编辑保存后出现提示");
    await poll(() => {
      const line = mysql(`SELECT content, IFNULL(edited_at,'') FROM req_doc_comment WHERE id='${cmtRow.id}'`);
      const p = (line || "").split("\t");
      return { content: p[0] || "", editedAt: p[1] || "" };
    }, v => v.content.indexOf("COMMENT-H1-EDIT") >= 0 && v.editedAt !== "", "编辑内容与 edited_at 入库", 8000);
    const domEdited = await poll(() => b.evaluate(`(() => {
      const item = document.querySelector('.reqdoc-comment-item:not(.is-reply)[data-rrd-comment-id="${cmtRow.id}"]');
      if(!item) return null;
      return { body: (item.querySelector(".reqdoc-comment-body") || {}).textContent || "", time: (item.querySelector(".reqdoc-comment-time") || {}).textContent || "" };
    })()`), v => v && v.body.indexOf("COMMENT-H1-EDIT") >= 0 && v.time.indexOf("已编辑") >= 0, "评论卡片显示已编辑", 8000);
    assert(domEdited.body.indexOf("COMMENT-H1-EDIT") >= 0 && domEdited.time.indexOf("已编辑") >= 0, "编辑后的评论正文与「已编辑」时间标记渲染");

    await mustClick(`[data-rrd-totask-comment="${cmtRow.id}"]`, "转工作项");
    const cfTask = await waitConfirm();
    console.log("  totask confirm:", JSON.stringify(cfTask));
    assert(cfTask.title.trim() === "转为工作项" && cfTask.ok.trim() === "转为工作项", "转工作项确认框标题与确认按钮正确");
    assert(cfTask.msg.indexOf("将这条评论转为待办工作项") >= 0, "转工作项确认文案说明来源评论");
    await clickConfirm(true);
    const toastTask = await waitToast("已创建工作项", 8000);
    console.log("  totask toast:", JSON.stringify(toastTask));
    assert(toastTask.some(x => x.indexOf("已创建工作项") >= 0), "转工作项成功提示带工作项标题");
    const taskRow = await poll(() => {
      const line = mysql(`SELECT id, IFNULL(req_id,''), IFNULL(item_type,''), IFNULL(board_column,''), IFNULL(req_doc_id,''), title FROM task WHERE req_doc_id='${DOC_ID}' LIMIT 1`);
      if(!line) return null;
      const p = line.split("\t");
      return { id: p[0], reqId: p[1], itemType: p[2], column: p[3], reqDocId: p[4], title: p[5] };
    }, v => !!v, "评论转工作项入库", 8000);
    console.log("  totask row:", JSON.stringify(taskRow));
    assert(taskRow.reqId === REQ_ID && taskRow.itemType === "task" && taskRow.column === "backlog" && taskRow.reqDocId === DOC_ID, "工作项归属项目、类型 task、进入待办列并回链文档");
    const cmtTaskId = await poll(() => mysql(`SELECT IFNULL(task_id,'') FROM req_doc_comment WHERE id='${cmtRow.id}'`), v => v !== "", "评论回写 task_id", 6000);
    assert(cmtTaskId === taskRow.id, "评论记录关联到新建工作项");
    const domTask = await poll(() => b.evaluate(`(() => {
      const item = document.querySelector('.reqdoc-comment-item:not(.is-reply)[data-rrd-comment-id="${cmtRow.id}"]');
      if(!item) return null;
      return { link: (item.querySelector(".reqdoc-comment-tasklink") || {}).textContent || "", hasBtn: !!item.querySelector("[data-rrd-totask-comment]") };
    })()`), v => v && v.link === "已转工作项", "评论卡片显示已转工作项", 8000);
    assert(domTask.hasBtn === false, "已转工作项的评论不再显示转工作项按钮");
    await b.shot("24-comment-totask");
    await mustClick("#rrdCommentsX", "关闭评论侧栏");
    await b.waitFor(`(() => { const p = document.getElementById("rrdComments"); const btn = document.getElementById("rrdCommentsBtn"); return !!(p && p.hidden) && !!(btn && btn.getAttribute("aria-pressed") === "false"); })()`, "评论侧栏收起", 4000);
    assert(true, "关闭按钮收起评论侧栏并复位切换按钮状态");

    section("H2 查找替换：替换单处、全部替换、计数与高亮清理");
    await openMore('[data-rrd-act="find"]');
    await b.waitFor(`(() => { const bar = document.getElementById("rrdFindBar"); const inp = document.getElementById("rrdFindInput"); return !!(bar && !bar.hidden && inp && document.activeElement === inp); })()`, "查找条展开并聚焦输入", 5000);
    const findCount = () => b.evaluate(`(document.getElementById("rrdFindCount") || {}).textContent || ""`);
    await b.setValue("#rrdFindInput", "引用段落");
    await b.waitFor(`(() => { const bar = document.getElementById("rrdFindBar"); const repl = document.getElementById("rrdFindRepl"); const rb = document.querySelector('#rrdFindBar [data-rrd-find="repl"]'); const rab = document.querySelector('#rrdFindBar [data-rrd-find="replall"]'); if(!(bar && !bar.hidden && repl && !repl.hidden && rb && !rb.hidden && rab && !rab.hidden)) return false; return true; })()`, "查找后展开替换控件", 6000).catch(async e => {
      const diag = await b.evaluate(`(() => ({ bar: !!(document.getElementById("rrdFindBar") && !document.getElementById("rrdFindBar").hidden), replHidden: !!(document.getElementById("rrdFindRepl") || {}).hidden, rbHidden: !!(document.querySelector('#rrdFindBar [data-rrd-find="repl"]') || {}).hidden, count: (document.getElementById("rrdFindCount") || {}).textContent || "", live: !!(window.rrdInline && window.rrdInline.live), hasDocDetail: !!window.rrdDocDetail, view: !!(window.rrdInline && window.rrdInline.view), fmt: (window.rrdDocDetail || {}).format, canRepl: typeof window.rrdFindCanReplace === "function" ? window.rrdFindCanReplace() : "n/a" }))()`);
      console.log("  DIAG find:", JSON.stringify(diag));
      throw e;
    });
    await poll(findCount, v => /^1 \/ \d+$/.test(String(v || "")), "查找 引用段落 命中 1 处", 6000);
    const hlFind1 = await highlightTexts("rrd-find");
    console.log("  find hl:", JSON.stringify(hlFind1), "count:", await findCount());
    assert(hlFind1.some(t => t === "引用段落"), "查找高亮覆盖命中文本");
    await b.shot("25-find");
    await b.setValue("#rrdFindRepl", "参考资料段落");
    await mustClick('#rrdFindBar [data-rrd-find="repl"]', "替换");
    const toastRepl1 = await waitToast("已替换 1 处并保存", 8000);
    console.log("  replace one toast:", JSON.stringify(toastRepl1));
    assert(toastRepl1.some(x => x.indexOf("已替换 1 处并保存") >= 0), "替换单处后提示已保存可恢复");
    await poll(findCount, v => String(v || "") === "无匹配", "替换后原词无匹配", 8000);
    const dbRepl1 = await poll(getSaved, d => d && typeof d.content === "string" && d.content.indexOf("参考资料段落") >= 0 && d.content.indexOf("> 引用段落") < 0, "单处替换写回服务端", 5000);
    console.log("  repl1 snippet:", JSON.stringify(dbRepl1.content.match(/.{0,12}参考.{0,24}/)), "oldStill:", dbRepl1.content.indexOf("> 引用段落") >= 0);
    const repl1Line = dbRepl1.content.split("\n").find(l => l.indexOf("参考资料段落") >= 0) || "";
    assert(repl1Line.trim() === "> 参考资料段落：用于验证右键的引用与评论。", "单处替换已写回服务端正文且引用块保持单行完整：" + JSON.stringify(repl1Line));
    await b.setValue("#rrdFindInput", "用于验证");
    const cnt2 = await poll(findCount, v => /^1 \/ (\d+)$/.test(String(v || "")), "查找 用于验证 命中多处", 6000);
    const nMatch2 = Number(String(cnt2).match(/^1 \/ (\d+)$/)[1]);
    console.log("  find 用于验证 count:", cnt2, "N=", nMatch2);
    assert(nMatch2 >= 2, "用于验证 在正文命中至少 2 处（第一段与引用段）");
    const hlFind2 = await highlightTexts("rrd-find");
    assert(hlFind2.length === nMatch2 && hlFind2.every(t => t === "用于验证"), "全部命中均有高亮范围");
    await b.setValue("#rrdFindRepl", "用来验证");
    await mustClick('#rrdFindBar [data-rrd-find="replall"]', "全部替换");
    const cfAll = await waitConfirm();
    console.log("  replall confirm:", JSON.stringify(cfAll));
    assert(cfAll.title.trim() === "全部替换" && cfAll.ok.trim() === "全部替换", "全部替换确认框标题与按钮正确");
    assert(cfAll.msg.indexOf("确定把 " + nMatch2 + " 处「用于验证」全部替换为「用来验证」") >= 0, "全部替换确认文案带准确处数与词");
    await clickConfirm(true);
    const toastReplAll = await waitToast("已替换 " + nMatch2 + " 处并保存", 10000);
    console.log("  replace all toast:", JSON.stringify(toastReplAll));
    assert(toastReplAll.some(x => x.indexOf("已替换 " + nMatch2 + " 处并保存") >= 0), "全部替换后提示处数并已保存");
    await poll(findCount, v => String(v || "") === "无匹配", "全部替换后原词无匹配", 8000);
    const dbReplAll = await getSaved();
    assert(dbReplAll.content.indexOf("用来验证") >= 0 && dbReplAll.content.indexOf("用于验证") < 0, "全部替换已写回服务端正文");
    assert(dbReplAll.content.indexOf("> 参考资料段落：用来验证右键的引用与评论。") >= 0, "全部替换后引用块仍在同一行");
    await b.setValue("#rrdFindInput", "示例");
    const cnt3 = await poll(findCount, v => /^1 \/ (\d+)$/.test(String(v || "")), "查找 示例 命中", 6000);
    console.log("  find 示例 count:", cnt3);
    assert(String(cnt3) === "1 / 3", "示例 命中 3 个标题");
    await mustClick('#rrdFindBar [data-rrd-find="next"]', "下一处");
    await poll(findCount, v => String(v || "") === "2 / 3", "下一处切到 2 / 3", 4000);
    assert(true, "下一处切到 2 / 3");
    await mustClick('#rrdFindBar [data-rrd-find="prev"]', "上一处");
    await poll(findCount, v => String(v || "") === "1 / 3", "上一处回到 1 / 3", 4000);
    assert(true, "上一处回到 1 / 3");
    await mustClick('#rrdFindBar [data-rrd-find="close"]', "关闭查找");
    await b.waitFor(`(() => { const bar = document.getElementById("rrdFindBar"); return !!(bar && bar.hidden); })()`, "查找条收起", 4000);
    const hlAfterClose = { find: await highlightTexts("rrd-find"), cur: await highlightTexts("rrd-find-current") };
    console.log("  find highlights after close:", JSON.stringify(hlAfterClose));
    assert(hlAfterClose.find.length === 0 && hlAfterClose.cur.length === 0, "关闭查找后清理全部查找高亮");

    section("H3 斜杠菜单：分组折叠、搜索、键盘执行与引用插入");
    await placeCaretAfter("前面还有文字方便做编辑偏移。");
    await b.pressKey("/", "Slash", 0);
    await b.waitFor(`(() => { const m = document.getElementById("rdeSlashMenu"); if(!m || m.hidden) return false; const cs = getComputedStyle(m); return cs.display !== "none" && cs.visibility !== "hidden"; })()`, "斜杠菜单展开", 5000);
    await poll(() => b.evaluate(`!!(document.activeElement && document.activeElement.matches && document.activeElement.matches(".rds-search input"))`), v => v === true, "斜杠菜单焦点进入搜索框", 2000);
    const slashOpen = await b.evaluate(`(() => {
      const m = document.getElementById("rdeSlashMenu");
      const heads = Array.from(m.querySelectorAll(".rds-head")).map(h => ({ name: h.getAttribute("data-rds-fold"), expanded: h.getAttribute("aria-expanded"), n: (h.querySelector(".rds-fold-n") || {}).textContent || "" }));
      return { active: !!(document.activeElement && document.activeElement.matches && document.activeElement.matches(".rds-search input")), heads, items: m.querySelectorAll("[data-rds-i]").length };
    })()`);
    console.log("  slash open:", JSON.stringify(slashOpen));
    assert(slashOpen.active === true, "斜杠菜单打开后焦点在搜索框");
    assert(slashOpen.heads.length === 3 && slashOpen.heads[0].name === "AI 写作" && slashOpen.heads[0].expanded === "false" && slashOpen.heads[0].n === "5", "AI 写作默认折叠且计数为 5");
    const fmtHead = slashOpen.heads.find(h => h.name === "格式");
    const insHead = slashOpen.heads.find(h => h.name === "插入");
    assert(fmtHead && fmtHead.expanded === "true" && fmtHead.n === "8" && insHead && insHead.expanded === "true" && insHead.n === "6", "格式与插入分组默认展开且计数正确");
    assert(slashOpen.items === 14, "默认展示 格式 8 + 插入 6 共 14 个可用块");
    await b.shot("26-slash");
    await b.setValue(".rds-search input", "glk");
    const glk = await poll(() => b.evaluate(`Array.from(document.querySelectorAll("#rdeSlashMenu [data-rds-i] .rds-text b")).map(x => x.textContent.trim())`), arr => arr && arr.length === 1, "拼音 glk 命中高亮块", 4000);
    console.log("  slash search glk:", JSON.stringify(glk));
    assert(glk[0] === "高亮块", "拼音 glk 命中高亮块");
    await b.setValue(".rds-search input", "zzzz-nomatch");
    const emptyTxt = await poll(() => b.evaluate(`(() => { const m = document.getElementById("rdeSlashMenu"); return { items: m.querySelectorAll("[data-rds-i]").length, empty: (m.querySelector(".rds-empty") || {}).textContent || "" }; })()`), v => v && v.empty !== "", "无匹配空态", 4000);
    console.log("  slash empty:", JSON.stringify(emptyTxt));
    assert(emptyTxt.items === 0 && emptyTxt.empty === "没有匹配的块，换个关键词试试", "无匹配时给出空态提示");
    await b.setValue(".rds-search input", "引用块");
    const yyk = await poll(() => b.evaluate(`Array.from(document.querySelectorAll("#rdeSlashMenu [data-rds-i] .rds-text b")).map(x => x.textContent.trim())`), arr => arr && arr.length === 1, "搜索引用块", 4000);
    assert(yyk[0] === "引用块", "搜索 引用块 命中唯一项");
    await b.pressKey("Escape", "Escape", 0);
    await b.waitFor(`(() => { const m = document.getElementById("rdeSlashMenu"); if(!m) return true; const cs = getComputedStyle(m); return m.hidden || cs.display === "none" || cs.visibility === "hidden"; })()`, "Esc 关闭斜杠菜单", 4000);
    const focusBack = await b.evaluate(`(() => { const a = document.activeElement; const root = document.querySelector("#reqDocReaderBody"); return !!(a && root && root.contains(a)); })()`);
    assert(focusBack === true, "Esc 关闭后焦点回到正文");
    await placeCaretAfter("前面还有文字方便做编辑偏移。");
    await b.pressKey("/", "Slash", 0);
    await b.waitFor(`(() => { const m = document.getElementById("rdeSlashMenu"); return !!(m && !m.hidden); })()`, "再次打开斜杠菜单", 5000);
    await b.setValue(".rds-search input", "引用块");
    await poll(() => b.evaluate(`Array.from(document.querySelectorAll("#rdeSlashMenu [data-rds-i] .rds-text b")).map(x => x.textContent.trim())`), arr => arr && arr.length === 1 && arr[0] === "引用块", "搜索引用块（二次）", 4000);
    await b.pressKey("Enter", "Enter", 0);
    await b.waitFor(`(() => { const m = document.getElementById("rdeSlashMenu"); if(!m) return true; const cs = getComputedStyle(m); return m.hidden || cs.display === "none" || cs.visibility === "hidden"; })()`, "Enter 执行后菜单关闭", 4000);
    await poll(editorText, v => String(v || "").indexOf("引用内容") >= 0, "正文出现引用块内容", 5000);
    const slashQuoteDom = await b.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); return Array.from(root.querySelectorAll("blockquote")).map(x => x.textContent.trim()); })()`);
    console.log("  slash inserted blockquotes:", JSON.stringify(slashQuoteDom));
    assert(slashQuoteDom.some(t => t.indexOf("引用内容") >= 0), "斜杠插入生成引用块");
    await saveNow("斜杠插入引用", "引用内容");
    const dbSlash = await getSaved();
    assert(/>\s*引用内容/.test(dbSlash.content), "引用块 Markdown 写回服务端");

    section("I1 性能与多次连续编辑：自动保存合并、结构稳定");
    const reloadT = await reloadDoc();
    const perf = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const long = window.__hgLong || [];
      return {
        nodes: root ? root.querySelectorAll("*").length : -1,
        longCount: long.length,
        longMax: long.reduce((m, x) => Math.max(m, x.dur), 0),
        longTop: long.slice().sort((a, b) => b.dur - a.dur).slice(0, 3),
        tables: root ? root.querySelectorAll("table").length : -1,
        codeBlocks: root ? root.querySelectorAll(".vditor-wysiwyg__block[data-type='code-block']").length : -1,
        images: root ? root.querySelectorAll("img").length : -1,
        editable: root ? root.getAttribute("contenteditable") === "true" : false
      };
    })()`);
    console.log("  reload timing:", JSON.stringify(reloadT), "perf:", JSON.stringify(perf));
    assert(reloadT.tBody < 15000, "重新打开文档耗时合理：" + reloadT.tBody + "ms");
    assert(perf.nodes > 50 && perf.nodes < 15000, "正文 DOM 节点数量合理：" + perf.nodes);
    assert(perf.longMax < 1500, "长任务最大耗时在可接受范围：" + perf.longMax + "ms；top=" + JSON.stringify(perf.longTop));
    assert(perf.tables === 1 && perf.codeBlocks >= 2 && perf.images === 1 && perf.editable, "重开后表格/代码块/图片与可编辑状态保持");

    const tAutoStart = Date.now();
    await placeCaretAfter(MARK);
    await b.typeText(" AUTO1");
    await poll(editorText, v => String(v || "").indexOf(MARK + " AUTO1") >= 0, "输入 AUTO1 进入正文", 4000);
    const auto1 = await waitAutosaved(" AUTO1", 14000);
    await placeCaretAfter(MARK + " AUTO1");
    await b.typeText(" AUTO2");
    const auto2 = await waitAutosaved(" AUTO1 AUTO2", 14000);
    await placeCaretAfter(MARK + " AUTO1 AUTO2");
    await b.typeText(" AUTO3");
    const auto3 = await waitAutosaved(" AUTO1 AUTO2 AUTO3", 14000);
    const seqPuts = putCountForDoc(tAutoStart);
    console.log("  sequential autosave ms:", JSON.stringify({ auto1: auto1.ms, auto2: auto2.ms, auto3: auto3.ms, puts: seqPuts }));
    const dbSeq = await getSaved();
    assert(dbSeq.content.indexOf(" AUTO1") >= 0 && dbSeq.content.indexOf(" AUTO2") >= 0 && dbSeq.content.indexOf(" AUTO3") >= 0, "三次连续编辑均自动保存到服务端");
    assert(seqPuts >= 3, "三次分开的自动保存分别发送 PUT：" + seqPuts);

    const burstStart = Date.now();
    await placeCaretAfter(MARK + " AUTO1 AUTO2 AUTO3");
    await b.typeText(" BURST-A");
    await sleep(300);
    await b.typeText(" BURST-B");
    await sleep(300);
    await b.typeText(" BURST-C");
    await poll(editorText, v => String(v || "").indexOf(" BURST-A BURST-B BURST-C") >= 0, "突发输入进入正文", 4000);
    const burstSaved = await waitAutosaved(" BURST-A BURST-B BURST-C", 15000);
    const burstPuts = putCountForDoc(burstStart);
    const afterBurstDom = await b.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); return { tables: root.querySelectorAll("table").length, codeBlocks: root.querySelectorAll(".vditor-wysiwyg__block[data-type='code-block']").length, images: root.querySelectorAll("img").length, headings: Array.from(root.querySelectorAll("h1,h2")).map(x => x.textContent.trim()) }; })()`);
    console.log("  burst saved ms:", burstSaved.ms, "puts:", burstPuts, "dom:", JSON.stringify(afterBurstDom));
    assert(burstSaved.content.indexOf(" BURST-A BURST-B BURST-C") >= 0, "突发连续输入后自动保存落库");
    assert(burstPuts >= 1 && burstPuts <= 2, "突发连续输入期间自动保存已合并（PUT ≤2 次）：" + burstPuts);
    assert(afterBurstDom.tables === 1 && afterBurstDom.codeBlocks === perf.codeBlocks && afterBurstDom.images === 1 && afterBurstDom.headings.indexOf("深度样张标题补充") >= 0, "多次编辑后标题/表格/代码块/图片结构保持");
    await b.shot("27-autosave");

    section("I2 撤销与重做：正文回退与重做后保存");
    await placeCaretAfter("BURST-A BURST-B BURST-C");
    await b.typeText(" UNDO-TOKEN-1");
    await poll(editorText, v => String(v || "").indexOf("UNDO-TOKEN-1") >= 0, "输入待撤销标记", 4000);
    /* Vditor undoDelay=400ms 后才记录这一笔；少于该间隔撤销会连上一笔一起回退 */
    await sleep(700);
    await b.pressKey("z", "KeyZ", 4);
    let undoOk = true;
    try{
      await poll(editorText, v => String(v || "").indexOf("UNDO-TOKEN-1") < 0, "撤销移除标记", 2500);
    }catch(e){
      undoOk = false;
    }
    if(!undoOk){
      await b.pressKey("z", "KeyZ", 2);
      await poll(editorText, v => String(v || "").indexOf("UNDO-TOKEN-1") < 0, "Ctrl+Z 撤销移除标记", 3000);
    }
    const undoText = await editorText();
    assert(undoText.indexOf("UNDO-TOKEN-1") < 0 && undoText.indexOf("BURST-C") >= 0, "撤销后标记消失且前文保留");
    await poll(inlineState, st => st && st.cls.indexOf("is-dirty") >= 0, "撤销后标记待保存", 3000);
    await saveNow("撤销后保存");
    const dbUndo = await getSaved();
    assert(dbUndo.content.indexOf("UNDO-TOKEN-1") < 0 && dbUndo.content.indexOf("BURST-C") >= 0, "撤销结果写回服务端");
    /* Vditor 自带重做热键是 ⌘Y；macOS 浏览器习惯键是 ⌘⇧Z，两种都验证能恢复 */
    await b.pressKey("y", "KeyY", 4);
    let redoOk = true;
    try{
      await poll(editorText, v => String(v || "").indexOf("UNDO-TOKEN-1") >= 0, "重做恢复标记", 2500);
    }catch(e){
      redoOk = false;
    }
    if(!redoOk){
      await b.pressKey("Z", "KeyZ", 12);
      await poll(editorText, v => String(v || "").indexOf("UNDO-TOKEN-1") >= 0, "Cmd+Shift+Z 重做恢复标记", 3000);
    }
    assert((await editorText()).indexOf("UNDO-TOKEN-1") >= 0, "重做恢复被撤销的输入");
    await poll(inlineState, st => st && st.cls.indexOf("is-dirty") >= 0, "重做后标记待保存", 3000);
    await saveNow("重做后保存", "UNDO-TOKEN-1");
    const dbRedo = await getSaved();
    assert(dbRedo.content.indexOf("UNDO-TOKEN-1") >= 0, "重做结果写回服务端");
    await b.shot("28-undo-redo");

    section("I3 外部更新与 409 保存冲突：草稿保留、取消/加载最新");
    /* 把已有历史快照挪出 10 分钟合并窗口：新会话首次保存会留下「修改前正文」快照，供 I4 恢复 */
    mysql(`UPDATE requirement_doc_history SET created_at = DATE_SUB(NOW(), INTERVAL 1 HOUR) WHERE doc_id='${DOC_ID}'`);
    await reloadDoc();
    await placeCaretAfter("UNDO-TOKEN-1");
    await b.typeText(" HIST-MARK-1");
    await poll(editorText, v => String(v || "").indexOf("HIST-MARK-1") >= 0, "输入历史快照标记", 4000);
    await waitAutosaved(" HIST-MARK-1", 14000);
    const beforeExt = await getSaved();
    /* updated_at 是秒精度：隔一秒再外部更新，冲突才能被乐观锁识别 */
    await sleep(1300);
    const extDoc = await api.req("PUT", `/api/req-docs/${DOC_ID}?workspace=${WS}`, {
      reqId: beforeExt.reqId || REQ_ID,
      title: beforeExt.title || DOC_TITLE,
      content: String(beforeExt.content || "") + "\n\n外部更新-EXTERNAL-1\n",
      status: beforeExt.status || "active",
      format: beforeExt.format || "markdown",
      docType: beforeExt.docType || "other",
      parentId: beforeExt.parentId || null,
      categoryId: beforeExt.categoryId || "",
      updatedAt: beforeExt.updatedAt
    });
    assert(String(extDoc.content || "").indexOf("EXTERNAL-1") >= 0, "外部更新写入服务端新版本");
    await placeCaretAfter("UNDO-TOKEN-1");
    await b.typeText(" LOCAL-CONFLICT-1");
    await poll(editorText, v => String(v || "").indexOf("LOCAL-CONFLICT-1") >= 0, "本机输入冲突标记", 4000);
    await b.pressKey("s", "KeyS", 4);
    const conflictToasts = await waitToast("保存冲突", 9000);
    console.log("  conflict toasts:", JSON.stringify(conflictToasts));
    assert(conflictToasts.some(t => t.indexOf("保存冲突") >= 0), "保存冲突后给出明确提示");
    const cst = await poll(inlineState, st => st && st.cls.indexOf("is-bad") >= 0 && st.latest === "1", "冲突状态条", 6000);
    console.log("  conflict state:", JSON.stringify(cst));
    assert(cst.text.indexOf("有他人修改") >= 0 && cst.text.indexOf("加载最新内容") >= 0, "冲突状态条提示有他人修改并可点击加载最新");
    const dbConflict = await getSaved();
    assert(dbConflict.content.indexOf("EXTERNAL-1") >= 0 && dbConflict.content.indexOf("LOCAL-CONFLICT-1") < 0, "冲突期间未覆盖服务端他人版本");
    const badPuts = b.reqLog.filter(x => x.method === "PUT" && x.url.indexOf("/api/req-docs/" + DOC_ID) >= 0 && x.status === 409);
    console.log("  conflict PUT 409:", JSON.stringify(badPuts.map(x => ({ status: x.status, ts: x.ts }))));
    assert(badPuts.length >= 1, "前端保存收到 409 冲突响应");
    const drafts = await poll(draftInfo, arr => Array.isArray(arr) && arr.some(d => String(d.content || "").indexOf("LOCAL-CONFLICT-1") >= 0), "冲突后保留本机草稿", 7000);
    console.log("  conflict drafts:", JSON.stringify(drafts.map(d => ({ key: d.key, ts: d.ts, len: d.content.length }))));
    assert(drafts.some(d => d.content.indexOf("LOCAL-CONFLICT-1") >= 0), "冲突后本机草稿保留未提交修改");
    await b.shot("29-conflict");
    await mustClick("#rrdInlineState", "冲突状态条按钮");
    const cfC1 = await waitConfirm();
    console.log("  conflict confirm 1:", JSON.stringify(cfC1));
    assert(cfC1.title.trim() === "文档已更新" && cfC1.ok.trim() === "加载最新内容" && cfC1.cancel.trim() === "暂不加载", "冲突确认框标题与加载最新/暂不加载按钮正确");
    assert(cfC1.msg.indexOf("放弃") >= 0 && cfC1.msg.indexOf("草稿") >= 0, "冲突确认文案说明会放弃本机修改与草稿");
    await clickConfirm(false);
    const afterCancelEdit = await editorText();
    const afterCancelState = await inlineState();
    const afterCancelDraft = await draftInfo();
    const afterCancelDb = await getSaved();
    assert(afterCancelEdit.indexOf("LOCAL-CONFLICT-1") >= 0 && afterCancelState.cls.indexOf("is-bad") >= 0, "暂不加载后保留本机正文与冲突状态");
    assert(afterCancelDraft.some(d => d.content.indexOf("LOCAL-CONFLICT-1") >= 0), "暂不加载后草稿仍在");
    assert(afterCancelDb.content.indexOf("EXTERNAL-1") >= 0 && afterCancelDb.content.indexOf("LOCAL-CONFLICT-1") < 0, "暂不加载后服务端正文不变");
    await mustClick("#rrdInlineState", "冲突状态条按钮（再次）");
    const cfC2 = await waitConfirm();
    await clickConfirm(true);
    const mergedText = await poll(editorText, v => { const s = String(v || ""); return s.indexOf("EXTERNAL-1") >= 0 && s.indexOf("LOCAL-CONFLICT-1") < 0; }, "加载最新内容后正文替换", 25000);
    assert(mergedText.indexOf("EXTERNAL-1") >= 0 && mergedText.indexOf("LOCAL-CONFLICT-1") < 0, "加载最新内容后显示他人版本并丢弃本机冲突修改");
    await poll(inlineState, st => st && st.cls.indexOf("is-saved") >= 0, "加载最新后回到已保存状态", 10000);
    const clearedDraft = await poll(draftInfo, arr => Array.isArray(arr) && arr.length === 0, "加载最新后清理草稿", 5000);
    assert(clearedDraft.length === 0, "加载最新内容后清理本机草稿");
    const dbMerged = await getSaved();
    assert(dbMerged.content.indexOf("EXTERNAL-1") >= 0 && dbMerged.content.indexOf("LOCAL-CONFLICT-1") < 0, "加载最新内容后服务端保持他人版本");
    b.netErrors = b.netErrors.filter(x => !(String(x).indexOf("409 ") === 0 && String(x).indexOf("/api/req-docs/" + DOC_ID) >= 0));

    section("I4 历史版本列表与恢复：回到替换后的版本");
    const histPage = await api.req("GET", `/api/req-docs/${DOC_ID}/history?workspace=${WS}&offset=0&limit=100`);
    console.log("  history page:", JSON.stringify({ total: histPage && histPage.total, items: histPage && histPage.items && histPage.items.length, first: histPage && histPage.items && histPage.items[0] }));
    assert(histPage && Array.isArray(histPage.items) && histPage.items.length > 0, "历史版本接口返回分页列表");
    assert(histPage.total >= histPage.items.length, "历史版本 total 与列表数量一致");
    let chosen = null;
    for(const it of histPage.items){
      const d = await api.req("GET", `/api/req-docs/${DOC_ID}/history/${it.id}?workspace=${WS}`);
      if(d && d.format === "markdown" && typeof d.content === "string" && d.content.trim().length > 20 && d.content.indexOf("EXTERNAL-1") < 0 && d.content.indexOf(MARK) >= 0){
        const item = { id: d.id || it.id, versionNo: d.versionNo != null ? d.versionNo : it.versionNo, title: d.title || DOC_TITLE, content: d.content };
        if(!chosen || Number(item.versionNo) > Number(chosen.versionNo)) chosen = item;
      }
    }
    console.log("  chosen history:", chosen ? JSON.stringify({ id: chosen.id, versionNo: chosen.versionNo, len: chosen.content.length }) : null);
    assert(!!chosen, "找到不含外部更新且含标记的历史版本");
    await openMore(`[data-rrd-history="${DOC_ID}"]`);
    await b.waitFor(`document.body.dataset.view === "dochistory"`, "进入历史与对比视图", 10000);
    await poll(() => b.evaluate(`document.querySelectorAll(".rh-vrow").length`), n => n > 0, "历史版本行渲染", 12000);
    const hinfo = await b.evaluate(`(() => {
      const title = document.getElementById("pageTitleText");
      const sub = document.getElementById("pageSub");
      const count = document.getElementById("reqDocHistoryCount");
      const rows = Array.from(document.querySelectorAll(".rh-vrow"));
      const first = rows[0];
      return {
        title: title ? title.textContent : "",
        sub: sub ? sub.textContent : "",
        count: count ? count.textContent : "",
        rowCount: rows.length,
        firstChip: first && first.querySelector(".rh-vchip") ? first.querySelector(".rh-vchip").textContent.trim() : "",
        vnos: rows.map(r => (r.querySelector(".rh-vno") || {}).textContent || "").slice(0, 8),
        activeId: (document.querySelector(".rh-vrow.active") || {}).getAttribute ? document.querySelector(".rh-vrow.active").getAttribute("data-history-id") : ""
      };
    })()`);
    console.log("  history ui:", JSON.stringify(hinfo));
    assert(hinfo.title === "历史与对比", "历史页标题为历史与对比");
    assert(hinfo.sub.indexOf(DOC_TITLE) >= 0 && hinfo.sub.indexOf("共 ") >= 0 && hinfo.sub.indexOf("个版本") >= 0, "历史页副标题含文档名与版本数：" + hinfo.sub);
    assert(/\d+\s*版/.test(hinfo.count), "历史计数显示版本数：" + hinfo.count);
    assert(hinfo.firstChip === "最近快照", "列表首行标记最近快照");
    assert(hinfo.vnos.some(t => t.indexOf("第 " + chosen.versionNo + " 版") >= 0), "列表包含目标历史版本：第 " + chosen.versionNo + " 版");
    const rowSel = `.rh-vrow[data-history-id="${chosen.id}"]`;
    const rowActive = await b.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(rowSel)}); return !!(r && r.classList.contains("active")); })()`);
    if(!rowActive){
      await mustClick(rowSel, "选择历史版本行");
      await poll(() => b.evaluate(`!!document.querySelector(${JSON.stringify(rowSel + ".active")})`), v => v === true, "目标历史版本行选中", 6000);
    }
    const restoreBtnTxt = await poll(() => b.evaluate(`(() => { const r = document.querySelector("#pageActions [data-rdp-restore]"); return r ? r.textContent.trim() : ""; })()`), t => t === "恢复第 " + chosen.versionNo + " 版", "页头恢复按钮展示目标版本", 8000);
    assert(restoreBtnTxt === "恢复第 " + chosen.versionNo + " 版", "页头恢复按钮指向目标版本");
    await b.shot("30-history");
    await mustClick("#pageActions [data-rdp-restore]", "恢复历史版本");
    const cfRestore = await waitConfirm();
    console.log("  restore confirm:", JSON.stringify(cfRestore));
    assert(cfRestore.title.trim() === "恢复历史版本" && cfRestore.ok.trim() === "恢复", "恢复历史版本确认框标题与按钮正确");
    assert(cfRestore.msg.indexOf("当前正文会先留一版快照") >= 0 && cfRestore.msg.indexOf("第 " + chosen.versionNo + " 版") >= 0, "恢复确认文案说明先留快照与目标版本");
    await clickConfirm(true);
    const restoreToasts = await waitToast("已恢复到第 " + chosen.versionNo + " 版", 10000);
    console.log("  restore toasts:", JSON.stringify(restoreToasts));
    assert(restoreToasts.some(t => t.indexOf("已恢复到第 " + chosen.versionNo + " 版") >= 0), "恢复成功后提示目标版本");
    await b.waitFor(`document.body.dataset.view === "requirements"`, "恢复后返回文档视图", 15000);
    await poll(editorText, v => { const s = String(v || ""); return s.indexOf(MARK) >= 0 && s.indexOf("EXTERNAL-1") < 0; }, "恢复后正文回到目标版本", 25000);
    const afterRestore = await poll(getSaved, d => d && typeof d.content === "string" && d.content.indexOf("EXTERNAL-1") < 0 && d.content.indexOf(MARK) >= 0, "恢复后服务端正文", 15000);
    console.log("  restored content match:", afterRestore.content.trim() === chosen.content.trim(), "len:", afterRestore.content.length, chosen.content.length);
    assert(afterRestore.content.trim() === chosen.content.trim(), "服务端正文与选中历史版本一致");
    await poll(inlineState, st => st && st.cls.indexOf("is-saved") >= 0, "恢复后保存状态", 10000);
    await b.shot("31-history-restored");

    section("I5 导出回归：Markdown / Word / PDF");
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
    assert(mdText.trim() === afterRestore.content.trim(), "Markdown 导出内容与服务端正文一致");
    const mdToast = await waitToast("已导出 " + DOC_TITLE + ".md", 6000);
    assert(mdToast.some(t => t.indexOf("已导出 " + DOC_TITLE + ".md") >= 0), "Markdown 导出后给出成功提示");

    await clearDl();
    const wordStart = Date.now();
    await openMore(`[data-rrd-export-word="${DOC_ID}"]`);
    const wordDl = await b.waitDownload(/\.docx$/, "导出 Word", 90000);
    const wordFile = await b.readDownload(wordDl);
    const wordMs = Date.now() - wordStart;
    const docxPath = path.join(work, "export-roundtrip.docx");
    fs.writeFileSync(docxPath, wordFile.buf);
    const unzipList = spawnSync("unzip", ["-l", docxPath], { encoding: "utf8" });
    const docXml = spawnSync("unzip", ["-p", docxPath, "word/document.xml"], { encoding: "utf8" });
    const xmlText = String(docXml.stdout || "");
    console.log("  docx export:", JSON.stringify({ name: wordFile.name, size: wordFile.buf.length, ms: wordMs, hasDocXml: String(unzipList.stdout || "").indexOf("word/document.xml") >= 0, xmlLen: xmlText.length }));
    assert(wordFile.name === DOC_TITLE + ".docx", "Word 导出文件名正确：" + wordFile.name);
    assert(wordFile.buf.slice(0, 2).toString() === "PK" && wordFile.buf.length > 1500, "Word 导出为合法 docx 且体积合理");
    assert(String(unzipList.stdout || "").indexOf("word/document.xml") >= 0, "docx 内含 word/document.xml");
    assert(String(unzipList.stdout || "").indexOf("word/media/image") >= 0, "docx 内嵌正文图片文件");
    assert(xmlText.indexOf("深度") >= 0 && xmlText.indexOf("DEEP-MARK-101") >= 0, "docx 正文 XML 含文档内容");
    assert(/<w:drawing/.test(xmlText) && /r:embed=/.test(xmlText), "docx 正文 XML 含图片引用");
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
    assert(pdfFile.buf.length > 1000, "PDF 导出体积合理");
    assert(pdfHasImage, "PDF 导出内嵌正文图片");
    const pdfToast = await waitToast("已导出 " + DOC_TITLE + ".pdf", 8000);
    assert(pdfToast.some(t => t.indexOf("已导出 " + DOC_TITLE + ".pdf") >= 0), "PDF 导出后给出成功提示");

    section("I6 导入预览：Markdown 取消/确认/撤销与 Word 回环预览");
    const impPath = path.join(work, "import-deep.md");
    fs.writeFileSync(impPath, [
      "# 导入样张 IMPORT",
      "",
      "IMPORT-DEEP-1 导入正文段落",
      "",
      "- 导入列表项",
      "",
      "| 列A | 列B |",
      "| --- | --- |",
      "| 甲 | 乙 |",
      "",
      "> 导入引用",
      ""
    ].join("\n"));
    const preImport = await getSaved();
    await openMore('[data-rrd-act="import"]');
    await b.setFile("#reqDocImportFile", [impPath]);
    await b.waitFor(`(() => { const m = document.getElementById("dlgDocImportPreview"); return !!(m && m.classList.contains("open")); })()`, "导入预览弹窗打开", 8000);
    const preview1 = await poll(() => b.evaluate(`(() => {
      const meta = (document.getElementById("docImportPreviewMeta") || {}).textContent || "";
      const fr = document.getElementById("docImportPreviewFrame");
      const sd = fr ? (fr.getAttribute("srcdoc") || "") : "";
      return { meta, sdLen: sd.length, hasImport: sd.indexOf("IMPORT-DEEP-1") >= 0, hasTable: sd.indexOf("<table") >= 0, hasQuote: sd.indexOf("<blockquote") >= 0 };
    })()`), v => v && v.meta.indexOf("import-deep.md") >= 0 && v.meta.indexOf("Markdown") >= 0 && v.sdLen > 0, "导入预览元信息与内容渲染", 8000);
    console.log("  import preview:", JSON.stringify(preview1));
    assert(preview1.meta.indexOf("import-deep.md") >= 0 && preview1.meta.indexOf("Markdown") >= 0 && preview1.meta.indexOf("无内嵌图片") >= 0, "预览元信息含文件名/类型/图片统计");
    assert(preview1.hasImport && preview1.hasTable && preview1.hasQuote, "预览 iframe 渲染标题/段落/表格/引用");
    await b.shot("32-import-preview");
    await mustClick("#dlgDocImportPreviewCancel", "取消导入");
    await b.waitFor(`(() => { const m = document.getElementById("dlgDocImportPreview"); const fr = document.getElementById("docImportPreviewFrame"); return !!(m && !m.classList.contains("open")) && !!(fr && !fr.getAttribute("srcdoc")); })()`, "取消后关闭预览并清空 srcdoc", 5000);
    const afterCancelEditor = await editorText();
    const afterCancelDb2 = await getSaved();
    assert(afterCancelEditor.indexOf("IMPORT-DEEP-1") < 0, "取消导入后正文未变化");
    assert(afterCancelDb2.content.trim() === preImport.content.trim(), "取消导入后服务端正文未变化");

    await openMore('[data-rrd-act="import"]');
    await b.setFile("#reqDocImportFile", [impPath]);
    await b.waitFor(`(() => { const m = document.getElementById("dlgDocImportPreview"); return !!(m && m.classList.contains("open")); })()`, "导入预览再次打开", 8000);
    await mustClick("#dlgDocImportPreviewOk", "确认导入");
    await b.waitFor(`(() => { const m = document.getElementById("dlgDocImportPreview"); return !!(m && !m.classList.contains("open")); })()`, "确认后关闭预览", 5000);
    await poll(editorText, v => String(v || "").indexOf("IMPORT-DEEP-1") >= 0, "导入后正文出现导入内容", 8000);
    const importDom = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      return {
        h1: Array.from(root.querySelectorAll("h1")).map(x => x.textContent.trim()),
        li: Array.from(root.querySelectorAll("li")).map(x => x.textContent.trim()),
        table: !!root.querySelector("table"),
        bq: Array.from(root.querySelectorAll("blockquote")).map(x => x.textContent.trim())
      };
    })()`);
    console.log("  import dom:", JSON.stringify(importDom).slice(0, 600));
    assert(importDom.h1.some(t => t.indexOf("导入样张 IMPORT") >= 0), "导入后渲染 H1 标题");
    assert(importDom.li.some(t => t.indexOf("导入列表项") >= 0) && importDom.table, "导入后渲染列表与表格");
    assert(importDom.bq.some(t => t.indexOf("导入引用") >= 0), "导入后渲染引用块");
    const importToast = await waitToast("已导入", 5000);
    console.log("  import toast:", JSON.stringify(importToast));
    assert(importToast.some(t => t.indexOf("已导入「import-deep.md」") >= 0 && t.indexOf("撤销") >= 0), "导入后提示可撤销");
    await b.shot("33-imported");
    await saveNow("导入确认后保存", "IMPORT-DEEP-1");
    const dbImp = await getSaved();
    console.log("  imported db head:", JSON.stringify(dbImp.content.slice(0, 140)));
    assert(dbImp.content.indexOf("# 导入样张 IMPORT") >= 0 && dbImp.content.indexOf("- 导入列表项") >= 0, "导入后 Markdown 标题与列表写回服务端");
    assert(/\|\s*列A\s*\|\s*列B\s*\|/.test(dbImp.content), "导入后 Markdown 表格写回服务端");
    assert(/>\s*导入引用/.test(dbImp.content), "导入后 Markdown 引用写回服务端");
    const clickedUndo = await b.evaluate(`(() => {
      const list = Array.from(document.querySelectorAll("#toastWrap .toast"));
      const t = list.find(x => x.textContent.indexOf("已导入「import-deep.md」") >= 0 && x.querySelector(".tact"));
      if(!t) return false;
      t.querySelector(".tact").click();
      return true;
    })()`);
    assert(clickedUndo === true, "找到并点击撤销导入提示");
    await poll(editorText, v => { const s = String(v || ""); return s.indexOf("IMPORT-DEEP-1") < 0 && s.indexOf(MARK) >= 0; }, "撤销导入后恢复原正文", 8000);
    await saveNow("撤销导入后保存", MARK);
    const dbUndoImp = await getSaved();
    console.log("  undone import head:", JSON.stringify(dbUndoImp.content.slice(0, 140)));
    assert(dbUndoImp.content.indexOf("IMPORT-DEEP-1") < 0 && dbUndoImp.content.indexOf(MARK) >= 0, "撤销导入后服务端正文恢复原样");
    await b.shot("34-import-undone");

    await openMore('[data-rrd-act="import"]');
    await b.setFile("#reqDocImportFile", [docxPath]);
    const parseToast = await waitToast("正在解析 Word", 5000);
    console.log("  word import toast:", JSON.stringify(parseToast));
    assert(parseToast.some(t => t.indexOf("正在解析 Word") >= 0), "Word 导入时提示正在解析");
    await b.waitFor(`(() => { const m = document.getElementById("dlgDocImportPreview"); return !!(m && m.classList.contains("open")); })()`, "Word 预览弹窗打开", 30000);
    const wordPrev = await poll(() => b.evaluate(`(() => {
      const meta = (document.getElementById("docImportPreviewMeta") || {}).textContent || "";
      const fr = document.getElementById("docImportPreviewFrame");
      const sd = fr ? (fr.getAttribute("srcdoc") || "") : "";
      return { meta, sdLen: sd.length, hasMark: sd.indexOf("DEEP-MARK-101") >= 0, hasTitle: sd.indexOf("深度") >= 0, hasTable: sd.indexOf("<table") >= 0 };
    })()`), v => v && v.meta.indexOf("export-roundtrip.docx") >= 0 && v.sdLen > 0, "Word 预览元信息与内容", 8000);
    console.log("  word preview:", JSON.stringify(wordPrev));
    assert(wordPrev.meta.indexOf("export-roundtrip.docx") >= 0 && wordPrev.meta.indexOf("Word") >= 0, "Word 预览元信息显示文件名与 Word 类型");
    assert(wordPrev.hasTitle && wordPrev.hasMark, "Word 回环预览恢复文档正文内容");
    assert(wordPrev.hasTable, "Word 回环预览恢复表格");
    await b.shot("35-word-preview");
    await mustClick("#dlgDocImportPreviewX", "关闭 Word 预览");
    await b.waitFor(`(() => { const m = document.getElementById("dlgDocImportPreview"); const fr = document.getElementById("docImportPreviewFrame"); return !!(m && !m.classList.contains("open")) && !!(fr && !fr.getAttribute("srcdoc")); })()`, "X 关闭 Word 预览", 5000);
    assert((await editorText()).indexOf("IMPORT-DEEP-1") < 0, "Word 预览关闭后不修改正文");
    const endSaved = await getSaved();
    assert(endSaved.content.indexOf("IMPORT-DEEP-1") < 0 && endSaved.content.indexOf(MARK) >= 0, "Word 预览取消后服务端正文不变");

    section("J1 浮动工具框互斥：选区浮条 / 更多菜单 / 右键菜单 / 表格菜单不叠加");
    await reloadDoc();
    await dragSelectText("用来验证选区工具条", 0);
    await b.sleep(450);
    fl = await floats();
    console.log("  J1 sel floats:", JSON.stringify(fl));
    assert(!!fl.selbar && fl.selbar.length === 1 && !fl.more && !fl.ctx && !fl.tableCtx && !fl.codeLang && !fl.codeMore && !fl.rdSelBubble, "划选只出现选区浮条");
    await clickEl("#rrdBar [data-rrd-more]");
    await b.waitFor(`(() => { const m = document.getElementById("rrdMoreMenu"); return !!(m && !m.hidden); })()`, "选中态打开更多菜单", 4000);
    await b.sleep(250);
    fl = await floats();
    console.log("  J1 sel -> more floats:", JSON.stringify(fl));
    assert(!!fl.more && fl.more.length === 1 && !fl.selbar && !fl.ctx && !fl.tableCtx && !fl.rdSelBubble, "打开更多菜单后选区浮条已收起（不出现双工具条）");
    const moreRect = fl.more[0];
    assert(moreRect.left >= 0 && moreRect.top >= 0 && moreRect.right <= await b.evaluate(`innerWidth`) && moreRect.bottom <= await b.evaluate(`innerHeight`), "更多菜单完整落在视口内");
    const sr2 = await textRects("用来验证选区工具条", 0);
    const jr = sr2.rects && sr2.rects[0];
    await b.rightClickAt(jr.left + 6, (jr.top + jr.bottom) / 2);
    await b.sleep(500);
    fl = await floats();
    console.log("  J1 more -> right-click floats:", JSON.stringify(fl));
    assert(!!fl.ctx && fl.ctx.length === 1 && !fl.more && !fl.selbar && !fl.tableCtx && !fl.rdSelBubble, "更多菜单打开时右击正文：只保留右键菜单");
    await b.shot("36-ctx-after-more");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(250);
    fl = await floats();
    assert(!fl.ctx && !fl.more && !fl.selbar, "Escape 后浮层全部收起");

    section("J2 表格右键菜单与更多菜单互斥");
    const jCell = await cellPoint("苹果派");
    assert(!!jCell, "表格含 苹果派 单元格");
    await b.rightClickAt(jCell.x, jCell.y);
    await b.sleep(450);
    fl = await floats();
    console.log("  J2 table ctx floats:", JSON.stringify(fl));
    assert(!!fl.tableCtx && fl.tableCtx.length === 1 && !fl.tableMenu && !fl.rail && !fl.more && !fl.ctx && !fl.selbar, "表格右键只出现表格菜单（表格操作条与段落条已收起）");
    await clickEl("#rrdBar [data-rrd-more]");
    await b.waitFor(`(() => { const m = document.getElementById("rrdMoreMenu"); return !!(m && !m.hidden); })()`, "表格选中态打开更多菜单", 4000);
    await b.sleep(250);
    fl = await floats();
    console.log("  J2 table -> more floats:", JSON.stringify(fl));
    assert(!!fl.more && fl.more.length === 1 && !fl.tableCtx && !fl.tableMenu && !fl.rail && !fl.ctx && !fl.selbar, "打开更多菜单后表格右键菜单与表格操作条/段落条已收起（不叠加）");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(300);
    fl = await floats();
    assert(!fl.more && !fl.tableCtx && !fl.ctx && !fl.selbar, "Escape 后表格菜单与更多菜单都收起");
    await b.evaluate(`(() => { const t = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset table"); if(t) t.scrollIntoView({ block: "center" }); return true; })()`);
    await b.sleep(300);
    /* 点正文左侧留白取消表格选中；不能写死 x=10，那是侧栏菜单区，菜单项增减会点到导航 */
    const blankPt = await b.evaluate(`(() => {
      const el = document.getElementById("reqDocReader");
      if(!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + 6), y: Math.round(innerHeight / 2) };
    })()`);
    if(blankPt) await b.clickAt(blankPt.x, blankPt.y);
    await b.sleep(250);

    section("J3 代码块语言菜单 / 更多菜单 / 右键菜单互斥");
    await scrollToCode(0);
    await barClick(0, ".hg-vd-cbar-lang");
    await b.waitFor(`!!document.querySelector(".hg-vd-code-menu")`, "代码语言菜单打开", 5000);
    await b.sleep(250);
    fl = await floats();
    console.log("  J3 lang floats:", JSON.stringify(fl));
    assert(!!fl.codeLang && fl.codeLang.length === 1 && !fl.codeMore && !fl.codeSub && !fl.more && !fl.ctx && !fl.selbar && !fl.tableCtx, "代码语言菜单单开");
    await barClick(0, '[data-cb-act="more"]');
    await b.waitFor(`!!document.querySelector(".hg-vd-cbar-more")`, "代码更多菜单打开", 5000);
    await b.sleep(250);
    fl = await floats();
    console.log("  J3 lang -> more floats:", JSON.stringify(fl));
    assert(!!fl.codeMore && fl.codeMore.length === 1 && !fl.codeLang && !fl.codeSub && !fl.more && !fl.ctx && !fl.selbar, "代码更多菜单打开时语言菜单已收起（不叠两个菜单）");
    await b.click('.hg-vd-cbar-more [data-cb-sub="tab"]');
    await b.waitFor(`!!document.querySelector(".hg-vd-cbar-sub")`, "缩进子菜单打开", 4000);
    await b.sleep(200);
    fl = await floats();
    console.log("  J3 sub floats:", JSON.stringify(fl));
    assert(!!fl.codeSub && fl.codeSub.length === 1 && !fl.codeLang && !fl.more && !fl.ctx && !fl.selbar, "缩进子菜单只与更多菜单成对，不叠语言菜单/右键菜单");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(280);
    fl = await floats();
    assert(!fl.codeLang && !fl.codeMore && !fl.codeSub, "Escape 关闭代码块菜单");
    await barClick(0, '[data-cb-act="more"]');
    await b.waitFor(`!!document.querySelector(".hg-vd-cbar-more")`, "代码更多菜单再次打开", 4000);
    const jq = await textRects("用来验证选区工具条", 0);
    const jqr = jq.rects && jq.rects[0];
    await b.rightClickAt(jqr.left + 6, (jqr.top + jqr.bottom) / 2);
    await b.sleep(500);
    fl = await floats();
    console.log("  J3 code more -> right-click floats:", JSON.stringify(fl));
    assert(!!fl.ctx && fl.ctx.length === 1 && !fl.codeMore && !fl.codeSub && !fl.codeLang && !fl.selbar && !fl.more, "代码块菜单打开时右击正文：只保留右键菜单");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(250);

    section("J4 连续逐字输入流畅度：单字输入→帧延迟/长任务/落库");
    await reloadDoc();
    await b.evaluate(`(() => {
      window.__hgLong = [];
      window.__flow = [];
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      if(root && !root.__flowHooked){
        root.__flowHooked = true;
        root.addEventListener("input", function(){
          const t0 = performance.now();
          requestAnimationFrame(function(){ window.__flow.push(Math.round((performance.now() - t0) * 10) / 10); });
        }, true);
      }
      return true;
    })()`);
    await placeCaretAfter(MARK);
    const flowStr = " SMOOTH-1";
    const charMs = [];
    for(const ch of flowStr){
      const t0 = Date.now();
      await b.typeText(ch);
      charMs.push(Date.now() - t0);
      await b.sleep(28);
    }
    await b.sleep(700);
    const flowText = await editorText();
    console.log("  J4 typed text tail:", JSON.stringify(flowText.slice(flowText.indexOf(MARK), flowText.indexOf(MARK) + 40)), "charMs:", JSON.stringify(charMs));
    assert(flowText.indexOf(MARK + flowStr) >= 0, "逐字连续输入无丢字：" + JSON.stringify(MARK + flowStr));
    const flowMetrics = await b.evaluate(`(() => {
      const arr = window.__flow || [];
      const long = window.__hgLong || [];
      const sorted = arr.slice().sort((a, b) => a - b);
      return {
        frames: arr.length,
        median: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null,
        max: arr.length ? Math.max.apply(null, arr) : null,
        longCount: long.length,
        longMax: long.reduce((m, x) => Math.max(m, x.dur), 0)
      };
    })()`);
    const charSorted = charMs.slice().sort((a, b) => a - b);
    const charMedian = charSorted[Math.floor(charSorted.length / 2)];
    const charMax = Math.max(...charMs);
    console.log("  J4 flow metrics:", JSON.stringify({ ...flowMetrics, charMedian, charMax }), "totalMs:", charMs.reduce((a, b) => a + b, 0));
    assert(charMedian <= 120 && charMax <= 400, "逐字输入单字往返耗时平稳：中位 " + charMedian + "ms / 最大 " + charMax + "ms");
    assert(flowMetrics.longMax < 800, "连续逐字输入无长阻塞任务：" + flowMetrics.longMax + "ms");
    if(flowMetrics.frames >= flowStr.length){
      assert(flowMetrics.median <= 80 && flowMetrics.max <= 500, "输入到下一帧绘制延迟正常：中位 " + flowMetrics.median + "ms / 最大 " + flowMetrics.max + "ms");
    } else {
      console.log("  J4 rAF samples:", JSON.stringify(flowMetrics));
    }
    await saveNow("逐字输入后保存", " SMOOTH-1");
    const flowDb = await getSaved();
    assert(flowDb.content.indexOf(MARK + " SMOOTH-1") >= 0, "逐字输入内容已写回服务端");
    await b.shot("37-typed-smooth");

    section("J5 新增选区加粗与多次保存/重开后样式保持");
    const styleSnapExpr = `(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      if(!root) return null;
      const t = root.querySelector("table");
      const tRows = t ? Array.from(t.querySelectorAll("tr")) : [];
      const cellList = r => Array.from(r.children).filter(c => c.tagName === "TD" || c.tagName === "TH");
      const img = root.querySelector("img");
      const bq = root.querySelector("blockquote");
      const pre = root.querySelector(".vditor-wysiwyg__block[data-type='code-block'] pre.vditor-wysiwyg__pre");
      const td = t ? t.querySelector("td, th") : null;
      const cs = el => el ? getComputedStyle(el) : null;
      return {
        h1: Array.from(root.querySelectorAll("h1")).map(x => x.textContent.trim()),
        strongs: Array.from(root.querySelectorAll("strong")).map(x => x.textContent.trim()),
        ems: Array.from(root.querySelectorAll("em")).map(x => x.textContent.trim()),
        bq: Array.from(root.querySelectorAll("blockquote")).map(x => x.textContent.trim().slice(0, 60)),
        bqBorder: bq ? cs(bq).borderLeftWidth + "|" + cs(bq).borderLeftColor : "",
        table: {
          rows: tRows.length,
          cols: tRows.length ? Math.max(...tRows.map(r => cellList(r).filter(c => !c.hasAttribute("data-hg-covered")).reduce((s, c) => s + (c.colSpan || 1), 0))) : 0,
          merges: t ? t.querySelectorAll("[data-hg-merge]").length : 0,
          row0: tRows.slice(0, 3).map(r => cellList(r).map(c => c.textContent.trim()).join("|")),
          colWidths: tRows.length ? cellList(tRows[0]).map(c => Math.round(c.getBoundingClientRect().width)) : [],
          tdBorder: td ? cs(td).borderTopWidth + "|" + cs(td).borderTopColor : ""
        },
        codes: Array.from(root.querySelectorAll(".vditor-wysiwyg__block[data-type='code-block'] code")).map(c => c.className),
        codeBg: pre ? cs(pre).backgroundColor : "",
        codeColor: pre ? cs(pre).color : "",
        img: img ? { widthAttr: img.getAttribute("width") || "", renderedW: Math.round(img.getBoundingClientRect().width), srcTail: (img.getAttribute("src") || "").slice(-30) } : null,
        headingCount: root.querySelectorAll("h1,h2,h3").length,
        listCount: root.querySelectorAll("li").length,
        editable: root.getAttribute("contenteditable") === "true"
      };
    })()`;
    const beforeStyle = await b.evaluate(styleSnapExpr);
    console.log("  J5 style before:", JSON.stringify(beforeStyle));
    assert(!!beforeStyle && beforeStyle.table.rows >= 3 && beforeStyle.table.cols >= 3 && beforeStyle.codes.length >= 3 && !!beforeStyle.img, "编辑后结构基线完整（表格/代码块/图片/引用）");
    assert(beforeStyle.table.colWidths.length >= 3 && beforeStyle.table.colWidths.every(w => w > 20), "表格列宽非零：" + JSON.stringify(beforeStyle.table.colWidths));
    await dragSelectText("用来验证选区工具条", 0);
    await b.sleep(420);
    fl = await floats();
    assert(!!fl.selbar && fl.selbar.length === 1, "再次划选出现选区浮条");
    await clickEl('#rdeSelbar [data-rde-act="bold"]');
    const boldDom = await poll(() => b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const strongs = Array.from(root.querySelectorAll("strong, b")).map(x => x.textContent.trim());
      const text = root.textContent || "";
      let around = "";
      const idx = text.indexOf("用来验证选区工具条");
      if(idx >= 0) around = text.slice(Math.max(0, idx - 8), idx + 22);
      return {
        hit: strongs.some(t => t.indexOf("用来验证选区工具条") >= 0),
        strongs,
        around,
        selbarOpen: !!(() => { const s = document.getElementById("rdeSelbar"); return s && !s.hidden; })()
      };
    })()`), v => v && v.hit === true, "选区浮条加粗在正文渲染生效", 6000).catch(async e => {
      const diag = await b.evaluate(`(() => {
        const root = document.querySelector(${JSON.stringify(EDITOR)});
        const text = root ? (root.textContent || "") : "";
        const idx = text.indexOf("用来验证选区工具条");
        return { textAround: idx >= 0 ? text.slice(Math.max(0, idx - 12), idx + 30) : "", html: root && idx >= 0 ? (root.innerHTML.slice(Math.max(0, root.innerHTML.indexOf("用来验证选区工具条") - 120), root.innerHTML.indexOf("用来验证选区工具条") + 120)) : "" };
      })()`);
      console.log("  J5 bold diag:", JSON.stringify(diag));
      throw e;
    });
    console.log("  J5 bold dom:", JSON.stringify(boldDom));
    assert(boldDom.strongs.some(t => t.indexOf("用来验证选区工具条") >= 0), "选区浮条加粗在正文生效");
    await saveNow("加粗保存", "**用来验证选区工具条**");
    const boldDb = await getSaved();
    assert(boldDb.content.indexOf("**用来验证选区工具条**") >= 0, "加粗 Markdown 写回服务端");
    await reloadDoc();
    const afterStyle = await b.evaluate(styleSnapExpr);
    console.log("  J5 style after reload:", JSON.stringify(afterStyle));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    assert(!!afterStyle && afterStyle.strongs.some(t => t.indexOf("用来验证选区工具条") >= 0), "重开后加粗样式保持");
    assert(same(afterStyle.h1, beforeStyle.h1) && same(afterStyle.ems, beforeStyle.ems), "重开后标题与斜体保持");
    assert(same(afterStyle.bq, beforeStyle.bq) && afterStyle.bqBorder === beforeStyle.bqBorder, "重开后引用块内容与边框样式保持");
    assert(same(afterStyle.table, beforeStyle.table), "重开后表格行列/合并/列宽/边框样式保持");
    assert(same(afterStyle.codes, beforeStyle.codes) && afterStyle.codeBg === beforeStyle.codeBg && afterStyle.codeColor === beforeStyle.codeColor, "重开后代码块语言与配色保持");
    assert(!!afterStyle.img && afterStyle.img.widthAttr === beforeStyle.img.widthAttr && Math.abs(afterStyle.img.renderedW - beforeStyle.img.renderedW) <= 4 && afterStyle.img.srcTail === beforeStyle.img.srcTail, "重开后图片宽度与地址保持");
    assert(afterStyle.headingCount === beforeStyle.headingCount && afterStyle.listCount === beforeStyle.listCount && afterStyle.editable, "重开后标题/列表数量与可编辑态保持");
    const styleInline = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const bad = Array.from(root.querySelectorAll("[style]")).filter(el => {
        const s = el.getAttribute("style") || "";
        return /background\\s*:\\s*(white|#fff)/i.test(s) && el.tagName === "SPAN";
      }).length;
      const bar = document.getElementById("rrdBar");
      return { badInline: bad, barH: bar ? Math.round(bar.getBoundingClientRect().height) : -1, overflowX: document.documentElement.scrollWidth > innerWidth + 2 };
    })()`);
    console.log("  J5 layout check:", JSON.stringify(styleInline));
    assert(styleInline.badInline === 0 && !styleInline.overflowX, "重开后无异常内联底色与页面横向溢出");
    await b.shot("38-style-after-reload");

    section("K1 版心宽度浮层与右键/更多互斥");
    await clickEl("[data-doc-width-btn]");
    await b.waitFor(`(() => { const p = document.getElementById("rrdWidthPop"); return !!(p && !p.hidden); })()`, "版心宽度浮层展开", 4000);
    await b.sleep(220);
    fl = await floats();
    console.log("  K1 width open floats:", JSON.stringify(fl));
    assert(!!fl.widthPop && fl.widthPop.length === 1 && !fl.ctx && !fl.more && !fl.selbar && !fl.imgFrame, "打开版心宽度只出现宽度设置浮层");
    assert((await b.evaluate(`document.querySelector("[data-doc-width-btn]").getAttribute("aria-expanded")`)) === "true", "宽度按钮 aria-expanded 同步为 true");
    await clickEl("[data-doc-width-btn]");
    await b.sleep(220);
    fl = await floats();
    assert(!fl.widthPop && (await b.evaluate(`document.querySelector("[data-doc-width-btn]").getAttribute("aria-expanded")`)) === "false", "再次点宽度按钮可收起浮层");
    await clickEl("[data-doc-width-btn]");
    await b.waitFor(`(() => { const p = document.getElementById("rrdWidthPop"); return !!(p && !p.hidden); })()`, "版心宽度浮层重新展开", 4000);
    const kp1 = await textRectNoScroll("DEEP-MARK-101", 0);
    const kr1 = kp1.rects && kp1.rects[0];
    assert(!!kr1, "定位宽度浮层之外的段落文本");
    await b.rightClickAt(kr1.left + 6, (kr1.top + kr1.bottom) / 2);
    await b.sleep(360);
    fl = await floats();
    console.log("  K1 width + rightclick floats:", JSON.stringify(fl));
    assert(!!fl.ctx && fl.ctx.length === 1 && !fl.widthPop && !fl.more && !fl.selbar && !fl.imgFrame, "版心宽度浮层打开时右键只留右键菜单");
    await b.shot("39-width-rightclick");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(220);
    fl = await floats();
    assert(!fl.ctx && !fl.widthPop, "Esc 关闭右键菜单后无残留宽度浮层");
    await clickEl("[data-doc-width-btn]");
    await b.waitFor(`(() => { const p = document.getElementById("rrdWidthPop"); return !!(p && !p.hidden); })()`, "版心宽度浮层再次展开", 4000);
    await clickEl("#rrdBar [data-rrd-more]");
    await b.waitFor(`(() => { const m = document.getElementById("rrdMoreMenu"); return !!(m && !m.hidden); })()`, "宽度浮层打开时展开更多", 4000);
    await b.sleep(220);
    fl = await floats();
    console.log("  K1 width + more floats:", JSON.stringify(fl));
    assert(!!fl.more && fl.more.length === 1 && !fl.widthPop && !fl.ctx, "版心宽度浮层打开时点更多只留更多菜单");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(220);

    section("K2 图片选中框与右键/更多互斥");
    await b.evaluate(`(() => { const img = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset img"); if(img && img.scrollIntoView) img.scrollIntoView({ block: "center" }); return true; })()`);
    await b.sleep(480);
    const kimg = await b.evaluate(`(() => { const img = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset img"); if(!img) return null; const r = img.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    assert(!!kimg, "定位正文图片");
    await b.clickAt(kimg.x, kimg.y);
    await b.sleep(400);
    fl = await floats();
    console.log("  K2 img click floats:", JSON.stringify(fl));
    assert(!!fl.imgFrame && fl.imgFrame.length === 1 && !fl.ctx && !fl.more, "点击图片只出现选中框");
    await b.rightClickAt(kimg.x, kimg.y);
    await b.sleep(380);
    fl = await floats();
    console.log("  K2 img rightclick floats:", JSON.stringify(fl));
    assert(!!fl.ctx && fl.ctx.length === 1 && !fl.imgFrame && !fl.imgTip && !fl.more && !fl.selbar, "图片上右键只留图片右键菜单（选中框与尺寸提示收起）");
    await b.shot("40-img-rightclick");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(220);
    await b.clickAt(kimg.x, kimg.y);
    await b.sleep(360);
    fl = await floats();
    assert(!!fl.imgFrame && fl.imgFrame.length === 1, "右键关闭后再次点击图片仍能选中");
    await clickEl("#rrdBar [data-rrd-more]");
    await b.waitFor(`(() => { const m = document.getElementById("rrdMoreMenu"); return !!(m && !m.hidden); })()`, "图片选中时展开更多", 4000);
    await b.sleep(240);
    fl = await floats();
    console.log("  K2 img + more floats:", JSON.stringify(fl));
    assert(!!fl.more && fl.more.length === 1 && !fl.imgFrame && !fl.imgTip, "图片选中框打开更多菜单时收起");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(220);

    section("K3 选区浮条二级菜单与右键/更多互斥");
    await dragSelectText("用来验证选区工具条", 0);
    await b.sleep(450);
    fl = await floats();
    assert(!!fl.selbar && fl.selbar.length === 1 && !fl.selPop, "划选出现选区浮条且二级菜单默认收起");
    await clickEl('#rdeSelbar [data-rde-act="size"]');
    await b.sleep(260);
    fl = await floats();
    stdpop: {
      const popKind1 = await b.evaluate(`Array.from(document.querySelectorAll("#rdeSelbar [data-rde-pop]")).filter(x => !x.hidden).map(x => x.getAttribute("data-rde-pop")).join(",")`);
      console.log("  K3 size pop floats:", JSON.stringify(fl), "kind:", popKind1);
      assert(!!fl.selPop && fl.selPop.length === 1 && !!fl.selbar && popKind1 === "size", "点字号只展开一个字号二级菜单");
      await clickEl('#rdeSelbar [data-rde-act="color"]');
      await b.sleep(260);
      fl = await floats();
      const popKind2 = await b.evaluate(`Array.from(document.querySelectorAll("#rdeSelbar [data-rde-pop]")).filter(x => !x.hidden).map(x => x.getAttribute("data-rde-pop")).join(",")`);
      console.log("  K3 color pop floats:", JSON.stringify(fl), "kind:", popKind2);
      assert(fl.selPop && fl.selPop.length === 1 && popKind2 === "color", "切换到颜色二级菜单只保留一个");
    }
    const kp3 = await textRectNoScroll("DEEP-MARK-101", 0);
    const kr3 = kp3.rects && kp3.rects[0];
    assert(!!kr3, "定位二级菜单之外的段落文本");
    await b.rightClickAt(kr3.left + 6, (kr3.top + kr3.bottom) / 2);
    await b.sleep(360);
    fl = await floats();
    console.log("  K3 selpop + rightclick floats:", JSON.stringify(fl));
    assert(!!fl.ctx && fl.ctx.length === 1 && !fl.selbar && !fl.selPop && !fl.more, "二级菜单打开时右键只留右键菜单");
    await b.shot("41-selpop-rightclick");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(220);
    await dragSelectText("用来验证选区工具条", 0);
    await b.sleep(450);
    await clickEl('#rdeSelbar [data-rde-act="color"]');
    await b.sleep(220);
    await clickEl("#rrdBar [data-rrd-more]");
    await b.waitFor(`(() => { const m = document.getElementById("rrdMoreMenu"); return !!(m && !m.hidden); })()`, "二级菜单打开时展开更多", 4000);
    await b.sleep(240);
    fl = await floats();
    console.log("  K3 selpop + more floats:", JSON.stringify(fl));
    assert(!!fl.more && fl.more.length === 1 && !fl.selbar && !fl.selPop && !fl.ctx, "二级菜单打开时点更多只留更多菜单");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(220);

    section("K4 可见范围浮层与右键/更多互斥");
    await clickEl("[data-rrd-perm]");
    await b.waitFor(`(() => { const p = document.getElementById("rrdPermPop"); return !!(p && !p.hidden); })()`, "权限浮层展开", 4000);
    await b.sleep(240);
    fl = await floats();
    console.log("  K4 perm open floats:", JSON.stringify(fl));
    assert(!!fl.permPop && fl.permPop.length === 1 && !fl.ctx && !fl.more && !fl.widthPop && !fl.selbar, "打开可见范围只出现权限浮层");
    const kp4 = await textRects("用来验证选区工具条", 0);
    const kr4 = kp4.rects && kp4.rects[0];
    await b.rightClickAt(kr4.left + 2, (kr4.top + kr4.bottom) / 2);
    await b.sleep(360);
    fl = await floats();
    console.log("  K4 perm + rightclick floats:", JSON.stringify(fl));
    assert(!!fl.ctx && fl.ctx.length === 1 && !fl.permPop && !fl.more && !fl.widthPop, "权限浮层打开时右键只留右键菜单");
    await b.shot("42-perm-rightclick");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(220);
    await clickEl("[data-rrd-perm]");
    await b.waitFor(`(() => { const p = document.getElementById("rrdPermPop"); return !!(p && !p.hidden); })()`, "权限浮层再次展开", 4000);
    await clickEl("#rrdBar [data-rrd-more]");
    await b.waitFor(`(() => { const m = document.getElementById("rrdMoreMenu"); return !!(m && !m.hidden); })()`, "权限浮层打开时展开更多", 4000);
    await b.sleep(220);
    fl = await floats();
    console.log("  K4 perm + more floats:", JSON.stringify(fl));
    assert(!!fl.more && fl.more.length === 1 && !fl.permPop && !fl.ctx, "权限浮层打开时点更多只留更多菜单");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(220);

    section("K5 评论卡片菜单与右键/更多互斥");
    const kcmtId = mysql(`SELECT id FROM req_doc_comment WHERE doc_id='${DOC_ID}' AND parent_id IS NULL LIMIT 1`).trim();
    assert(!!kcmtId, "存在 H1 评论用于菜单验证");
    await mustClick("#rrdCommentsBtn", "打开评论侧栏");
    await b.waitFor(`(() => { const p = document.getElementById("rrdComments"); return !!(p && !p.hidden); })()`, "评论侧栏展开", 5000);
    await poll(() => b.evaluate(`!!document.querySelector('.reqdoc-comment-item:not(.is-reply)[data-rrd-comment-id="${kcmtId}"]')`), v => v === true, "评论卡片渲染", 6000);
    /* 打开侧栏会触发一次评论刷新重绘，等列表稳定后再点卡片菜单 */
    await b.sleep(900);
    await poll(() => b.evaluate(`!!document.querySelector('.reqdoc-comment-item:not(.is-reply)[data-rrd-comment-id="${kcmtId}"]')`), v => v === true, "刷新后评论卡片仍在", 6000);
    await mustClick(`[data-rrd-cmenu="${kcmtId}"]`, "评论更多菜单");
    await b.waitFor(`(() => { const m = document.getElementById("rrdcMenu-${kcmtId}"); return !!(m && !m.hidden); })()`, "评论菜单展开", 4000);
    await b.sleep(220);
    fl = await floats();
    console.log("  K5 comment menu floats:", JSON.stringify(fl));
    assert(!!fl.commentMenu && fl.commentMenu.length === 1 && !fl.ctx && !fl.more && !fl.selbar, "评论卡片菜单打开只出现一层菜单");
    const kp5 = await textRects("用来验证选区工具条", 0);
    const kr5 = kp5.rects && kp5.rects[0];
    await b.rightClickAt(kr5.left + 6, (kr5.top + kr5.bottom) / 2);
    await b.sleep(360);
    fl = await floats();
    console.log("  K5 comment menu + rightclick floats:", JSON.stringify(fl));
    assert(!!fl.ctx && fl.ctx.length === 1 && !fl.commentMenu && !fl.more && !fl.selbar, "评论菜单打开时右键只留右键菜单");
    await b.shot("43-commentmenu-rightclick");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(220);
    await mustClick(`[data-rrd-cmenu="${kcmtId}"]`, "评论更多菜单再次展开");
    await b.waitFor(`(() => { const m = document.getElementById("rrdcMenu-${kcmtId}"); return !!(m && !m.hidden); })()`, "评论菜单再次展开", 4000);
    await clickEl("#rrdBar [data-rrd-more]");
    await b.waitFor(`(() => { const m = document.getElementById("rrdMoreMenu"); return !!(m && !m.hidden); })()`, "评论菜单打开时展开更多", 4000);
    await b.sleep(240);
    fl = await floats();
    console.log("  K5 comment menu + more floats:", JSON.stringify(fl));
    assert(!!fl.more && fl.more.length === 1 && !fl.commentMenu && !fl.ctx, "评论菜单打开时点更多只留更多菜单");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(220);
    await mustClick("#rrdCommentsX", "关闭评论侧栏");
    await b.waitFor(`(() => { const p = document.getElementById("rrdComments"); return !!(p && p.hidden); })()`, "评论侧栏收起", 4000);
    await b.sleep(220);

    section("K6 斜杠快捷菜单与右键/Esc 及内容无损");
    const preSlashText = await editorText();
    await placeCaretAfter("DEEP-MARK-101");
    await b.sleep(260);
    await b.pressKey("/", "Slash", 0);
    await b.sleep(450);
    fl = await floats();
    console.log("  K6 slash floats:", JSON.stringify(fl));
    assert(!!fl.slash && fl.slash.length === 1 && !fl.ctx && !fl.more && !fl.rail && !fl.selbar && !fl.widthPop, "斜杠菜单打开只出现一层且段落条收起");
    await b.shot("44-slash-open");
    const slRect = (await textRects("用来验证选区工具条", 0)).rects[0];
    await b.rightClickAt(slRect.left + 6, (slRect.top + slRect.bottom) / 2);
    await b.sleep(360);
    fl = await floats();
    console.log("  K6 slash + rightclick floats:", JSON.stringify(fl));
    assert(!!fl.ctx && fl.ctx.length === 1 && !fl.slash && !fl.more && !fl.selbar && !fl.widthPop, "斜杠菜单打开时右键只留右键菜单");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(220);
    const afterSlashText = await editorText();
    assert(afterSlashText === preSlashText, "斜杠菜单打开与关闭不向正文插入字面 / 字符");
    await placeCaretAfter("DEEP-MARK-101");
    await b.sleep(260);
    await b.pressKey("/", "Slash", 0);
    await b.sleep(450);
    fl = await floats();
    assert(!!fl.slash, "斜杠菜单可再次打开");
    await b.pressKey("Escape", "Escape", 0);
    await b.sleep(260);
    fl = await floats();
    assert(!fl.slash && !fl.ctx && !fl.selbar && !fl.selPop && !fl.more && !fl.widthPop && !fl.permPop, "Esc 关闭斜杠菜单后不残留斜杠或菜单浮层（段落条可恢复）");
    const focusOk = await b.evaluate(`(() => { const a = document.activeElement; const root = document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset"); return !!(a && root && (a === root || root.contains(a))); })()`);
    assert(focusOk, "Esc 关闭斜杠菜单后焦点回到正文");
    assert((await editorText()) === preSlashText, "斜杠菜单 Esc 关闭后正文仍无字面 / 字符");
    const finalFl = await floats();
    console.log("  K6 final floats:", JSON.stringify(finalFl));
    const leftover = Object.keys(finalFl).filter(k => !["rail"].includes(k));
    assert(leftover.length === 0, "K 段结束无浮层残留：" + JSON.stringify(leftover));

  } finally {
    if(b) b.stop();
  }
  console.log("\n  console/exception:", JSON.stringify(b.errors), " net:", JSON.stringify(b.netErrors));
  if(netErrorDetails.length) console.log("  netErrorDetails:", JSON.stringify(netErrorDetails, null, 2));
  if(b.errors.length || b.netErrors.length) failed++;
  cleanup();
  console.log("\n===== " + (failed ? failed + " FAILED" : "ALL PASS") + " =====");
  process.exit(failed ? 1 : 0);
}
main().catch(e => {
  console.error("HARNESS ERROR:", e.stack || e.message);
  if(netErrorDetails.length) console.log("  netErrorDetails:", JSON.stringify(netErrorDetails, null, 2));
  try{ cleanup(); }catch(e2){}
  process.exit(2);
});
