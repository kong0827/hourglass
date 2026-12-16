/* 文档边界与组合场景验证：
   A 企微真实变体/XSS/协议边界粘贴  B 粘贴位置组合与异步粘贴立即保存  C 附件文件名安全与边界
   D 颜色组合（跨段/重叠/覆盖/组合/清除/整段/倒选/块级/撤销）  E 深色主题与 390 窄屏
   F 权限绕过与校验矩阵/只读粘贴/降级中编辑  G 批注锚点重叠/改色/删除
   H 离线、导出未保存语义、导出 Markdown 回环导入、Word/PDF 渲染检查
   运行前需预览与后端在线；脚本自建并清理自己的数据（E2Ebc1*）。 */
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
const MEMBER1 = "bcmember1";
const MEMBER1_ID = "Ubcmem0001";
const MEMBER2 = "bcmember2";
const MEMBER2_ID = "Ubcmem0002";
const REQ_ID = "E2Ebc1req01";
const REQ_NAME = "E2Ebc1边界组合项目";
let DOC_ID = "E2Ebc1doc01";
const DOC_TITLE = "E2Ebc1 边界组合样张";
let PERM_DOC_ID = "E2Ebc1perm01";
const PERM_TITLE = "E2Ebc1 权限矩阵副本";
const ATT_DIR = process.env.ATTACH_DIR || "/tmp/hg-doc-p1p2-attachments";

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
      throw new Error((opts.label || (method + " " + p)) + " 失败：" + (json.message || text.slice(0, 160)));
    }
    if(!res.ok) throw new Error((opts.label || (method + " " + p)) + " HTTP " + res.status + " " + text.slice(0, 160));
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
function parseRgb(str){
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(String(str || ""));
  return m ? [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])] : null;
}
function contrastRatio(fg, bg){
  const lum = c => {
    const a = c.map(v => { v = v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  };
  const l1 = lum(fg), l2 = lum(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), "hg-bc-files-"));
const pngPath = path.join(work, "边界截图.png");
const pngBuf = makePng(240, 160);
fs.writeFileSync(pngPath, pngBuf);
const pngB64 = pngBuf.toString("base64");
const notePath = path.join(work, "边界附件.txt");
const NOTE_TEXT = "边界组合附件内容 BC-FILE-01\n第二行\n";
fs.writeFileSync(notePath, NOTE_TEXT);
const exePath = path.join(work, "病毒.exe");
fs.writeFileSync(exePath, "MZ fake exe");
const svgB64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="red"/></svg>').toString("base64");

function makeDocMd(){
  const filler = "边界组合样张填充句子用于保证全文超过速览阈值且不干扰各段定位。";
  return [
    "# 边界组合样张",
    "",
    "第一段：企微变体粘贴锚点 BC-ANCHOR-01",
    "",
    "第二段：替换段 PASTE-REPLACE-01 保留尾",
    "",
    "第三段：跨段颜色甲 中段",
    "",
    "第四段：跨段颜色乙 尾段",
    "",
    "第五段：重叠色 左块 重叠甲 重叠乙",
    "",
    "第六段：组合样式目标 替换色目标 撤销目标",
    "",
    "第七段：点击 [文档链接](https://example.com/doc) 清除后保留",
    "",
    "第八段：整段色目标 位于段首 整段不变",
    "",
    "第九段：倒选段 倒选左 倒选右 结束",
    "",
    "第十段：列表与块级目标",
    "",
    "- 列表颜色甲",
    "- 列表颜色乙",
    "",
    "> 引用块颜色目标",
    "",
    "## 标题颜色目标",
    "",
    "| 表头甲 | 表头乙 |",
    "| --- | --- |",
    "| 单元格甲 | 单元格乙 |",
    "",
    "第十一段：批注句 ALPHA-TARGET-01 位于句中，后面还有文字。",
    "",
    "第十二段：批注句二 BETA-TARGET-02 用于重叠与删除测试。",
    "",
    "第十三段：XSS 与协议粘贴锚点 BC-ANCHOR-02",
    "",
    "第十四段：异步粘贴锚点 BC-ANCHOR-03",
    "",
    "第十五段：离线与并发 BASE-TOKEN-01 保持不动",
    "",
    "第十六段：导出回环 ROUNDTRIP-01 结束。" + filler.repeat(12),
    ""
  ].join("\n");
}

function cleanup(){
  const docs = mysql(`SELECT id FROM requirement_doc WHERE workspace_id='${WS}' AND (title LIKE 'E2Ebc1%' OR id IN ('${DOC_ID}','${PERM_DOC_ID}'))`)
    .split("\n").map(s => s.trim()).filter(Boolean);
  for(const id of [DOC_ID, PERM_DOC_ID]) if(!docs.includes(id)) docs.push(id);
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
    this.tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-bc-" + name + "-"));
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
      const ed = msg.params.exceptionDetails || {};
      const frames = ((ed.stackTrace || {}).callFrames || []).slice(0, 5).map(f => (f.functionName || "(anon)") + "@" + String(f.url || "").split("/").pop() + ":" + (f.lineNumber + 1));
      this.errors.push("exception: " + ((ed.exception || {}).description || ed.text) + (frames.length ? " [" + frames.join(" < ") + "]" : ""));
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
  async tripleClickAt(x, y){
    await this.mouseMove(x, y);
    for(let c = 1; c <= 3; c++){
      await this.call("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: c });
      await this.call("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: c });
      await sleep(40);
    }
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
    const out = "/tmp/hg-boundary-" + this.name + "-" + name + ".png";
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
    VALUES ('${REQ_ID}', '${WS}', '${REQ_NAME}', '边界组合 UI 验证临时项目', 'active', 'standard', 0, '${OWNER_ID}', 96)`);
  const created = await api.req("POST", "/api/req-docs", {
    reqId: REQ_ID, title: DOC_TITLE, docType: "other", content: "# 临时占位\n", format: "markdown", status: "active"
  });
  DOC_ID = created.id;
  const md = makeDocMd();
  await api.req("PUT", `/api/req-docs/${DOC_ID}?workspace=${WS}`, {
    title: DOC_TITLE, content: md, format: "markdown", reqId: REQ_ID, updatedAt: created.updatedAt
  });
  await api.req("PUT", `/api/req-docs/${DOC_ID}/publish?workspace=${WS}`, { published: true });
  const perm = await api.req("POST", "/api/req-docs", {
    reqId: REQ_ID, title: PERM_TITLE, docType: "other",
    content: "# 权限矩阵副本\n\n第一段：PERM-COPY-01 只读副本正文。\n\n第二段：权限校验保留句。\n",
    format: "markdown", status: "active"
  });
  PERM_DOC_ID = perm.id;
  await api.req("PUT", `/api/req-docs/${PERM_DOC_ID}/publish?workspace=${WS}`, { published: true });
  await api.req("PUT", `/api/req-docs/${PERM_DOC_ID}/visibility?workspace=${WS}`, { visibility: "team", editMode: "readonly" });
  for(const [uid, uname, label] of [[MEMBER1_ID, MEMBER1, "E2E 边界成员一"], [MEMBER2_ID, MEMBER2, "E2E 边界成员二"]]){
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
  const b = new Browser("bc");
  const bm = new Browser("bcm");
  await b.start();
  await bm.start();

  const EDITOR = "#reqDocReaderBody .vditor-wysiwyg .vditor-reset";
  async function clickEl(sel){
    let pt = null;
    const deadline = Date.now() + 3000;
    while(Date.now() < deadline && !pt){
      pt = await b.evaluate(`(() => {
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
      if(!pt) await sleep(120);
    }
    if(!pt){
      const diag = await b.evaluate(`(() => {
        const sb = document.getElementById("rdeSelbar");
        const sel = String(window.getSelection() || "");
        return { selbar: sb ? { hidden: sb.hidden, html: sb.innerHTML.slice(0, 400), rect: sb.getBoundingClientRect().toJSON() } : null, sel: sel.slice(0, 120) };
      })()`);
      throw new Error("找不到可点击元素：" + sel + " 诊断：" + JSON.stringify(diag));
    }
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
  async function getSavedDoc(id){
    const d = await api.req("GET", `/api/req-docs/${id}?workspace=${WS}`);
    if(d && typeof d === "object" && typeof d.content === "string") return d;
    return { content: String(d && d.doc ? d.doc.content || "" : d || "") };
  }
  const getSaved = () => getSavedDoc(DOC_ID);
  async function inlineState(){
    return b.evaluate(`(() => { const c = document.getElementById("rrdInlineState"); if(!c) return null;
      return { cls: c.className, text: c.textContent.trim(), latest: c.getAttribute("data-rrd-inline-latest") || "" }; })()`);
  }
  async function saveNow(label, expect, expectDocId){
    const id = expectDocId || DOC_ID;
    await b.pressKey("s", "KeyS", 4);
    const deadline = Date.now() + 14000;
    let last = "";
    let ok = false;
    while(Date.now() < deadline){
      const st = await b.evaluate(`(() => { const c = document.getElementById("rrdInlineState"); return c ? c.className + "|" + c.textContent.trim() : ""; })()`);
      last = st;
      if(st.indexOf("is-saved") >= 0){
        if(!expect){ ok = true; break; }
        const d = await getSavedDoc(id);
        if(d.content.indexOf(expect) >= 0){ ok = true; break; }
        await sleep(200);
        continue;
      }
      if(st.indexOf("is-dirty") >= 0 && Date.now() > deadline - 8000) await b.click("#rrdInlineState");
      await sleep(150);
    }
    if(!ok){
      let cur = "";
      try{ const d = await getSavedDoc(id); cur = String(d.content || "").slice(-220); }catch(e){ cur = "读回失败 " + e.message; }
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
  async function waitTextRects(text, occ = 0, rootSel = EDITOR){
    let info = await textRects(text, occ, rootSel);
    for(let i = 0; i < 10 && (!info || !info.rects || !info.rects.length); i++){
      await sleep(150);
      info = await textRects(text, occ, rootSel);
    }
    if(!info || !info.rects || !info.rects.length) throw new Error("找不到可选文本：" + text);
    return info;
  }
  async function dragSelectText(text, occ = 0, rootSel = EDITOR){
    const info = await waitTextRects(text, occ, rootSel);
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
  async function editorHtml(sel){
    return b.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel || EDITOR)}); return r ? r.innerHTML : ""; })()`);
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
      while(block && block !== root && !/^(P|DIV|H[1-6]|LI|BLOCKQUOTE|TD|TH)$/.test(block.tagName)) block = block.parentElement;
      const decos = [];
      let dcur = el;
      while(dcur && dcur !== root){
        const dcs = getComputedStyle(dcur);
        const dl = dcs.textDecorationLine || dcs.textDecoration || "";
        dl.split(/\s+/).forEach(x => { if(x && x !== "none" && decos.indexOf(x) < 0) decos.push(x); });
        dcur = dcur.parentElement;
      }
      return {
        missing: false, tag: el.tagName,
        style: styled ? styled.getAttribute("style") : (el.getAttribute("style") || ""),
        outer: el.outerHTML.slice(0, 240),
        color: cs.color, backgroundColor: bg, fontSize: cs.fontSize, fontWeight: cs.fontWeight,
        textDecoration: decos.join(" "), fontStyle: cs.fontStyle,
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
  async function reloadDoc(titleOverride){
    await b.evaluate(`(() => { window.__hgReloadMark = 1; return true; })()`);
    try{ await b.call("Page.bringToFront"); }catch(e){}
    await b.call("Page.reload", { ignoreCache: true });
    await b.waitFor(`!window.__hgReloadMark && document.readyState === 'complete' && !!document.body && !!document.body.dataset.view`, "刷新后页面", 30000);
    await b.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)})`, "刷新后状态", 30000);
    await b.ensureDocsView();
    const t = await b.openDoc(DOC_ID, titleOverride || DOC_TITLE);
    await b.waitFor(`!!document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset")`, "正文编辑器", 30000);
    await b.sleep(700);
    return t;
  }
  async function dispatchPaste(targetBrowser, opts){
    const payload = {
      html: opts.html || "",
      plain: opts.plain || "",
      blobB64: opts.blobB64 || "",
      files: (opts.files || []).map(f => {
        if(f.b64){
          return { name: f.name, mime: f.mime || "text/plain", b64: f.b64 };
        }
        const buf = fs.readFileSync(f.path);
        const ext = path.extname(f.path).toLowerCase();
        const mime = f.mime || (ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "text/plain");
        return { name: f.name || path.basename(f.path), mime, b64: buf.toString("base64") };
      })
    };
    return targetBrowser.evaluate(`(async () => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      if(!root) return { error: "no-root" };
      const dt = new DataTransfer();
      let html = ${JSON.stringify(payload.html)};
      const blobB64 = ${JSON.stringify(payload.blobB64)};
      if(html.indexOf("__BLOB_URL__") >= 0 && blobB64){
        const bin0 = atob(blobB64);
        const bytes0 = new Uint8Array(bin0.length);
        for(let i = 0; i < bin0.length; i++) bytes0[i] = bin0.charCodeAt(i);
        const blobUrl = URL.createObjectURL(new Blob([bytes0], { type: "image/png" }));
        html = html.split("__BLOB_URL__").join(blobUrl);
      }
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
      await dragSelectText(token, 0, EDITOR);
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
  async function dragBetween(startText, endText, backward){
    await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      if(!root) return false;
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n; while((n = w.nextNode())){ if(n.textContent.indexOf(${JSON.stringify(startText)}) >= 0 && n.parentElement && n.parentElement.scrollIntoView){ n.parentElement.scrollIntoView({ block: "center" }); break; } }
      return true;
    })()`);
    await b.sleep(300);
    let pts = null;
    for(let i = 0; i < 4; i++){
      pts = await b.evaluate(`(() => {
        const root = document.querySelector(${JSON.stringify(EDITOR)});
        const find = (txt) => {
          const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          let n; while((n = w.nextNode())){
            const i = n.textContent.indexOf(txt);
            if(i >= 0){
              const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + txt.length);
              const rects = Array.from(r.getClientRects()).filter(x => x.width > 1 && x.height > 1);
              if(rects.length){ const f = rects[0], l = rects[rects.length - 1]; return { left: f.left, right: l.right, top: f.top, bottom: l.bottom }; }
            }
          }
          return null;
        };
        const a = find(${JSON.stringify(startText)}), z = find(${JSON.stringify(endText)});
        return (a && z) ? { a, z } : null;
      })()`);
      if(pts) break;
      await b.sleep(200);
    }
    if(!pts) throw new Error("找不到跨段选区文本：" + startText + " → " + endText);
    const a = pts.a, z = pts.z;
    if(backward){
      await b.dragMouse(z.right - 1.5, (z.top + z.bottom) / 2, a.left + 1.5, (a.top + a.bottom) / 2, 18);
    }else{
      await b.dragMouse(a.left + 1.5, (a.top + a.bottom) / 2, z.right - 1.5, (z.top + z.bottom) / 2, 18);
    }
    await b.sleep(350);
    return await b.evaluate(`String(window.getSelection() || "")`);
  }
  async function hlRanges(){
    return b.evaluate(`(() => {
      const h = window.CSS && CSS.highlights ? CSS.highlights.get("rrd-inline-comment") : null;
      return h ? Array.from(h).map(r => r.toString()) : [];
    })()`);
  }
  async function openCommentsPanel(){
    const open = await b.evaluate(`(() => { const p = document.getElementById("rrdComments"); return !!(p && !p.hidden); })()`);
    if(!open){
      const btn = await b.evaluate(`(() => { const b = document.querySelector('#rrdBar [data-rrd-act="comments"], #rrdBar [data-rrd-comments], [data-rrd-toggle-comments]'); if(!b) return false; b.click(); return true; })()`);
      if(!btn){
        const clicked = await b.evaluate(`(() => { const c = document.getElementById("rrdCommentToggle"); if(c){ c.click(); return true; } return false; })()`);
        if(clicked) await b.waitFor(`(() => { const p = document.getElementById("rrdComments"); return !!(p && !p.hidden); })()`, "评论侧栏展开", 5000);
      }
    }
    await b.sleep(350);
  }
  async function closeCommentsPanel(){
    const open = await b.evaluate(`(() => { const p = document.getElementById("rrdComments"); return !!(p && !p.hidden); })()`);
    if(open){ await mustClick("#rrdCommentsX", "关闭评论侧栏"); await b.sleep(300); }
  }
  async function addCommentOn(text, content){
    await dragSelectText(text, 0);
    await b.sleep(450);
    const selText = await b.evaluate(`String(window.getSelection() || "")`);
    if(selText.indexOf(text) < 0) throw new Error("选中批注文本失败：" + text + " 实际=" + selText.slice(0, 60));
    await clickEl('#rdeSelbar [data-rde-act="comment"]');
    await b.waitFor(`(() => { const p = document.getElementById("rrdComments"); const chip = document.getElementById("rrdQuoteChip"); return !!(p && !p.hidden && chip && !chip.hidden); })()`, "评论侧栏与引用条展开", 6000);
    await b.setValue("#rrdCommentInput", content);
    await mustClick("#rrdCommentSend", "发表评论");
    const row = await poll(() => {
      const line = mysql(`SELECT id, quote_text, IFNULL(quote_start,''), IFNULL(quote_end,'') FROM req_doc_comment WHERE doc_id='${DOC_ID}' AND content LIKE '%${content.replace(/'/g, "''")}%' AND parent_id IS NULL LIMIT 1`);
      if(!line) return null;
      const p = line.split("\t");
      return { id: p[0], quoteText: p[1], start: Number(p[2]), end: Number(p[3]) };
    }, v => v && v.id, "评论入库 " + content, 9000);
    await b.sleep(600);
    return row;
  }

  try{
    const tOpen = await openFixture();
    console.log("  open timing:", JSON.stringify(tOpen));

    section("A 企微真实变体、XSS 与协议边界粘贴");
    /* A1 企微真实变体：meta/style/mso 类名/提及/表情/链接/引用/代码块/合并表格/blob 图片 + 文本附件混合 */
    await placeCaretAfter("BC-ANCHOR-01");
    await b.sleep(250);
    const wecomVarHtml = [
      '<meta charset="utf-8">',
      '<style>.bcwe-h{color:#1570EF;font-size:22px;font-weight:700;}.bcwe-t td{border:1px solid #D0D5DD;padding:5px;font-size:10.5pt;}.bcwe-t th{background-color:#F2F4F7;}</style>',
      '<h2 class="bcwe-h">企微变体标题 BC-WECOM-H2</h2>',
      '<p class="MsoNormal" style="margin:0"><span lang="ZH-CN" style="font-family:\'PingFang SC\';font-size:11pt;color:#067647">我们 @张三 请看 <a href="https://work.weixin.qq.com/wework_admin/frame">工作台链接</a> 😀 进度已更新</span></p>',
      "<blockquote>企微引用内容 BC-QUOTE</blockquote>",
      '<p>代码变体：</p>',
      '<pre><code class="language-js">if (x &lt; y &amp;&amp; z &gt; 0) { return "ok"; }</code></pre>',
      '<table class="bcwe-t" border="1" cellspacing="0" cellpadding="5"><tbody>',
      '<tr><th>维度</th><th colspan="2">说明</th></tr>',
      '<tr><td rowspan="2" style="background-color:#F2F4F7">合并格</td><td><font color="#B42318">红字</font></td><td><strong>加粗</strong></td></tr>',
      "<tr><td>次行甲</td><td>次行乙</td></tr>",
      "</tbody></table>",
      '<p><img src="__BLOB_URL__" alt="会话截图" width="110" height="70"></p>'
    ].join("\n");
    const vpaste = await dispatchPaste(b, {
      html: wecomVarHtml,
      plain: "企微变体标题 BC-WECOM-H2\n我们 @张三 请看 工作台链接 😀 进度已更新\n企微引用内容 BC-QUOTE\nif (x < y && z > 0) { return \"ok\"; }\n维度 说明 合并格 红字 加粗 次行甲 次行乙",
      blobB64: pngB64,
      files: [{ path: notePath, name: "企微变体附件.txt", mime: "text/plain" }]
    });
    console.log("  wecom variant paste:", JSON.stringify(vpaste));
    assert(vpaste && vpaste.prevented === true, "企微变体富文本+附件粘贴由增强通道接管");
    await poll(editorText, v => String(v || "").indexOf("BC-WECOM-H2") >= 0 && String(v || "").indexOf("企微变体附件.txt") >= 0, "企微变体内容与附件进入正文", 18000);
    const varToast = await waitToast("已插入附件", 10000);
    assert(varToast.some(t => t.indexOf("已插入附件") >= 0), "企微变体粘贴文本附件提示已插入");
    const varDom = await poll(() => b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const texts = root.innerText;
      const img = Array.from(root.querySelectorAll("img")).find(x => (x.getAttribute("alt") || "").indexOf("会话截图") >= 0);
      const link = root.querySelector('a[href*="work.weixin.qq.com"]');
      const table = root.querySelector("table");
      const merged = table ? Array.from(table.querySelectorAll("td,th")).find(x => x.textContent.trim() === "合并格" && (x.rowSpan > 1 || x.hasAttribute("rowspan") || x.hasAttribute("data-hg-merge"))) : null;
      const codeBlock = Array.from(root.querySelectorAll(".vditor-wysiwyg__block[data-type='code-block']")).find(x => x.textContent.indexOf('return "ok"') >= 0);
      const att = Array.from(root.querySelectorAll("a")).find(x => x.textContent.indexOf("企微变体附件.txt") >= 0);
      return { hasTitle: texts.indexOf("BC-WECOM-H2") >= 0, hasMention: texts.indexOf("@张三") >= 0, hasEmoji: texts.indexOf("😀") >= 0,
        hasQuote: texts.indexOf("BC-QUOTE") >= 0, hasCode: !!codeBlock, codeText: codeBlock ? codeBlock.innerText : "",
        img: img ? { src: img.getAttribute("src"), loaded: img.complete && img.naturalWidth > 0 } : null,
        link: link ? link.getAttribute("href") : "", merged: !!merged, att: att ? att.getAttribute("href") : "" };
    })()`), v => v && v.hasTitle && v.hasMention && v.hasQuote && v.hasCode && v.img && v.img.src.indexOf("/api/attachments/") >= 0 && v.img.loaded && v.att, "企微变体 DOM 渲染完成", 15000);
    console.log("  wecom variant DOM:", JSON.stringify(varDom));
    assert(varDom.hasTitle && varDom.hasMention && varDom.hasEmoji, "企微变体保留标题、@提及与表情");
    assert(varDom.hasQuote && varDom.hasCode && varDom.codeText.indexOf('return "ok"') >= 0, "企微变体保留引用与转义代码内容");
    assert(varDom.link && varDom.link.indexOf("work.weixin.qq.com") >= 0, "企微变体保留企微链接：" + varDom.link);
    assert(varDom.merged, "企微变体合并表格结构保留");
    assert(varDom.img && varDom.img.src.indexOf("/api/attachments/") >= 0 && varDom.img.loaded && varDom.img.src.indexOf("blob:") < 0, "企微变体 blob 图片上传为可加载附件：" + (varDom.img && varDom.img.src));
    assert(varDom.att && varDom.att.indexOf("/api/attachments/") >= 0, "企微变体文本附件落为附件链接");
    const varH = await tokenStyle("BC-WECOM-H2");
    const varGreen = await tokenStyle("@张三");
    assert(varH.color === rgb("#1570EF") && parseFloat(varH.fontSize) >= 20, "企微变体类样式标题颜色/字号保留：" + varH.color + " / " + varH.fontSize);
    assert(varGreen.color === rgb("#067647"), "企微变体 mso 行内 span 颜色保留：" + varGreen.color);
    await saveNow("企微变体保存", "企微变体附件.txt");
    const dbVar = (await getSaved()).content;
    assert(dbVar.indexOf("blob:") < 0 && dbVar.indexOf("[附件：企微变体附件.txt]") >= 0 && dbVar.indexOf("BC-WECOM-H2") >= 0, "企微变体保存后无 blob 死链且含标题与附件");
    const varAtt = await b.evaluate(`(async () => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const a = Array.from(root.querySelectorAll("a")).find(x => x.textContent.indexOf("企微变体附件.txt") >= 0);
      if(!a) return { error: "no-link" };
      const res = await fetch(a.getAttribute("href"), { credentials: "same-origin" });
      return { status: res.status, text: await res.text() };
    })()`);
    assert(varAtt.status === 200 && varAtt.text.indexOf("BC-FILE-01") >= 0, "企微变体文本附件下载内容正确");

    /* A2 XSS / 协议边界：脚本、事件属性、javascript: 链接、SVG data 图、cid 图、http(s) 外链图 */
    await placeCaretAfter("BC-ANCHOR-02");
    await b.sleep(250);
    const xssHtml = [
      '<style>body{background:url(javascript:window.__bcXss=9)}</style>',
      '<p style="color:#D92D20" onclick="window.__bcXss=1">XSS段落 <a href="javascript:window.__bcXss=2">坏链接</a> <img src="about:blank" onerror="window.__bcXss=3" alt="坏图"> <span style="background:url(javascript:window.__bcXss=4)">坏样式</span></p>',
      '<script>window.__bcXss=5</script>',
      '<iframe src="javascript:window.__bcXss=6"></iframe>',
      '<p>协议边界：</p>',
      '<p>SVG图前 <img src="data:image/svg+xml;base64,' + svgB64 + '" alt="SVG图" width="80" height="40"> SVG图后</p>',
      '<p>邮件图 <img src="cid:image001.png@01D" alt="邮件内嵌图" width="60" height="30"> 邮件图后</p>',
      '<p>外链图 <img src="' + BASE + '/favicon.ico" alt="外链图" width="40" height="40"> 外链图后</p>'
    ].join("\n");
    await b.evaluate(`(() => { window.__bcXss = undefined; return true; })()`);
    const xssPaste = await dispatchPaste(b, { html: xssHtml, plain: "XSS段落 坏链接 坏图 坏样式\nSVG图前 SVG图后\n邮件图 邮件图后\n外链图 外链图后" });
    console.log("  xss paste:", JSON.stringify(xssPaste));
    await poll(editorText, v => String(v || "").indexOf("XSS段落") >= 0 && String(v || "").indexOf("外链图后") >= 0, "XSS/协议粘贴进入正文", 14000);
    await b.sleep(900);
    const xssRuntime = await b.evaluate(`(() => ({
      xss: typeof window.__bcXss === "undefined" ? "undefined" : String(window.__bcXss),
      scripts: document.querySelectorAll("${EDITOR} script").length,
      iframes: document.querySelectorAll("${EDITOR} iframe").length,
      jsLinks: Array.from(document.querySelectorAll("${EDITOR} a")).filter(a => /javascript:/i.test(a.getAttribute("href") || "")).length,
      onAttrs: Array.from(document.querySelectorAll("${EDITOR} *")).filter(el => Array.from(el.attributes).some(a => /^on/i.test(a.name))).length
    }))()`);
    console.log("  xss runtime:", JSON.stringify(xssRuntime));
    assert(xssRuntime.xss === "undefined", "XSS 载荷未执行（window.__bcXss 未赋值）");
    assert(xssRuntime.scripts === 0 && xssRuntime.iframes === 0 && xssRuntime.jsLinks === 0 && xssRuntime.onAttrs === 0, "XSS 粘贴后无 script/iframe/javascript:链接/事件属性");
    const protoContent = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const imgs = Array.from(root.querySelectorAll("img")).map(x => ({ src: String(x.getAttribute("src") || "").slice(0, 80), alt: x.getAttribute("alt") || "" }));
      return { text: root.innerText, imgs };
    })()`);
    const extDom = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n; while((n = w.nextNode())){ if(n.textContent.indexOf("外链图") >= 0){
        let p = n.parentElement; while(p && p.parentElement && p.parentElement !== root) p = p.parentElement;
        return p ? p.outerHTML.slice(0, 600) : "";
      } }
      return "";
    })()`);
    console.log("  protocol DOM imgs:", JSON.stringify(protoContent.imgs), "\n  ext DOM block:", extDom);
    assert(protoContent.text.indexOf("SVG图前") >= 0 && protoContent.text.indexOf("SVG图后") >= 0, "SVG data 图前后正文保留");
    assert(!protoContent.imgs.some(x => /^data:image\/svg/i.test(x.src)), "SVG data 图未以原始 data URI 留在正文");
    assert(!protoContent.imgs.some(x => /^cid:/i.test(x.src)) && protoContent.text.indexOf("cid:") < 0, "cid 邮件内嵌图未留在正文");
    const convDiag = await b.evaluate(`import("./js/lib/doc-markdown.js").then(m => m.htmlToMarkdownRich(${JSON.stringify('<p>外链图 <img src="' + BASE + '/favicon.ico" alt="外链图" width="40" height="40"> 外链图后</p>')})).then(s => s)`);
    console.log("  external img markdown:", JSON.stringify(convDiag));
    assert(protoContent.imgs.some(x => x.src.indexOf(BASE) >= 0 || x.src.indexOf("favicon.ico") >= 0), "http(s) 外链图地址保留");
    await saveNow("XSS 与协议粘贴保存", "外链图后");
    const dbXss = (await getSaved()).content;
    const extIdx = dbXss.indexOf("外链图");
    console.log("  db ext slice:", JSON.stringify(extIdx < 0 ? dbXss.slice(-240) : dbXss.slice(Math.max(0, extIdx - 80), extIdx + 180)));
    for(const bad of ["javascript:", "onerror", "onclick", "data:image/svg", "cid:image001", "<script", "<iframe"]){
      assert(dbXss.toLowerCase().indexOf(bad.toLowerCase()) < 0, "服务端正文不含危险片段 " + bad);
    }
    const dbXssNoXss = await b.evaluate(`(() => typeof window.__bcXss === "undefined" ? "undefined" : String(window.__bcXss))()`);
    assert(dbXssNoXss === "undefined", "保存后页面仍未执行任何粘贴脚本");

    /* A3 富文本 + 剪贴板图片文件 + 文本附件混合粘贴 */
    await placeCaretAfter("BC-WECOM-H2");
    await b.sleep(200);
    const mixedPaste = await dispatchPaste(b, {
      html: '<p><span style="color:#B42318;font-weight:bold">混合粘贴文本 BC-MIXED-01</span></p><p><img src="__BLOB_URL__" alt="被文件替换的blob" width="90" height="60"></p>',
      plain: "混合粘贴文本 BC-MIXED-01",
      blobB64: pngB64,
      files: [
        { path: pngPath, name: "剪贴板图片.png", mime: "image/png" },
        { path: notePath, name: "混合附件.txt", mime: "text/plain" }
      ]
    });
    console.log("  mixed paste:", JSON.stringify(mixedPaste));
    await poll(editorText, v => String(v || "").indexOf("BC-MIXED-01") >= 0 && String(v || "").indexOf("混合附件.txt") >= 0, "混合粘贴内容进入正文", 18000);
    const mixedDom = await poll(() => b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const imgs = Array.from(root.querySelectorAll("img")).map(x => ({ src: x.getAttribute("src") || "", alt: x.getAttribute("alt") || "", loaded: x.complete && x.naturalWidth > 0 }));
      const att = Array.from(root.querySelectorAll("a")).find(x => x.textContent.indexOf("混合附件.txt") >= 0);
      return { imgs, att: att ? att.getAttribute("href") : "" };
    })()`), v => v && v.imgs.some(x => x.alt.indexOf("剪贴板图片.png") >= 0 && x.src.indexOf("/api/attachments/") >= 0 && x.loaded) && v.att, "混合粘贴图片与附件渲染", 15000);
    console.log("  mixed DOM:", JSON.stringify({ imgs: mixedDom.imgs.map(x => ({ alt: x.alt, loaded: x.loaded, att: x.src.indexOf("/api/attachments/") >= 0 })), att: mixedDom.att }));
    assert(mixedDom.imgs.filter(x => x.src.indexOf("/api/attachments/") >= 0 && x.loaded).length >= 1, "剪贴板图片文件上传并内联加载");
    assert(!mixedDom.imgs.some(x => /^blob:/i.test(x.src)), "混合粘贴不残留 blob 地址图片");
    const stMixed = await tokenStyle("BC-MIXED-01");
    assert(stMixed.color === rgb("#B42318") && parseInt(stMixed.fontWeight, 10) >= 600, "混合粘贴富文本样式保留：" + stMixed.color);
    await saveNow("混合粘贴保存", "混合附件.txt");
    const dbMixed = (await getSaved()).content;
    assert(dbMixed.indexOf("剪贴板图片.png") >= 0 && dbMixed.indexOf("[附件：混合附件.txt]") >= 0 && dbMixed.indexOf("blob:") < 0 && dbMixed.indexOf("data:image") < 0, "混合粘贴保存后图片/附件地址为附件接口且无 blob/data URI");
    const mixAttRows = mysql(`SELECT filename FROM attachment WHERE target_kind='doc' AND target_id='${DOC_ID}'`).split("\n").filter(Boolean);
    assert(mixAttRows.some(x => x.indexOf("剪贴板图片.png") >= 0) && mixAttRows.some(x => x.indexOf("混合附件.txt") >= 0), "混合粘贴图片与附件记录落库");

    section("B 粘贴位置组合与异步粘贴立即保存");
    /* B1 选中文本后富文本粘贴替换选区 */
    await dragSelectText("PASTE-REPLACE-01", 0);
    await b.sleep(300);
    const repPaste = await dispatchPaste(b, { html: '<span style="color:#B42318;font-weight:bold">替换后的红字 BC-REPLACE</span>', plain: "替换后的红字 BC-REPLACE" });
    console.log("  replace paste:", JSON.stringify(repPaste));
    await poll(editorText, v => String(v || "").indexOf("BC-REPLACE") >= 0 && String(v || "").indexOf("PASTE-REPLACE-01") < 0, "选区替换粘贴完成", 12000);
    const afterRep = await editorText();
    assert(afterRep.indexOf("BC-REPLACE") >= 0 && afterRep.indexOf("PASTE-REPLACE-01") < 0 && afterRep.indexOf("保留尾") >= 0, "富文本粘贴替换选区且保留前后文");
    const stRep = await tokenStyle("BC-REPLACE");
    assert(stRep.color === rgb("#B42318") && parseInt(stRep.fontWeight, 10) >= 600, "选区替换后的文本保留红色加粗：" + stRep.color);

    /* B2 表格单元格内粘贴 */
    await placeCaretAfter("单元格甲");
    await b.sleep(200);
    await dispatchPaste(b, { html: '<span style="color:#175CD3">格内蓝字 BC-CELL</span>', plain: "格内蓝字 BC-CELL" });
    await poll(editorText, v => String(v || "").indexOf("BC-CELL") >= 0, "表格单元格内粘贴进入正文", 12000);
    const cellInfo = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const tables = Array.from(root.querySelectorAll("table"));
      const t = tables.find(tb => tb.textContent.indexOf("BC-CELL") >= 0 || tb.textContent.indexOf("单元格甲") >= 0) || tables[0];
      if(!t) return null;
      const cells = Array.from(t.querySelectorAll("td,th"));
      const cell = cells.find(c => c.textContent.indexOf("BC-CELL") >= 0);
      return { tableCount: tables.length, rows: t.rows.length, cols: t.rows[0] ? t.rows[0].cells.length : 0,
        cellText: cell ? cell.textContent.trim() : "", inCell: !!cell };
    })()`);
    console.log("  cell paste:", JSON.stringify(cellInfo));
    assert(cellInfo && cellInfo.inCell && cellInfo.cellText.indexOf("单元格甲") >= 0, "表格单元格内粘贴留在原单元格：" + (cellInfo && cellInfo.cellText));
    assert(cellInfo && cellInfo.rows === 2 && cellInfo.cols === 2, "单元格内粘贴未破坏表格行列结构");
    assert((await tokenStyle("BC-CELL")).color === rgb("#175CD3"), "表格单元格内粘贴保留蓝色样式");

    /* B3 列表项内粘贴 */
    await placeCaretAfter("列表颜色甲");
    await b.sleep(200);
    await dispatchPaste(b, { html: '<span style="background-color:#FEF0C7">列表内高亮 BC-LI</span>', plain: "列表内高亮 BC-LI" });
    await poll(editorText, v => String(v || "").indexOf("BC-LI") >= 0, "列表项内粘贴进入正文", 12000);
    const liInfo = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const li = Array.from(root.querySelectorAll("li")).find(x => x.textContent.indexOf("BC-LI") >= 0);
      return { count: Array.from(root.querySelectorAll("li")).filter(x => x.textContent.indexOf("列表颜色") >= 0).length, inLi: !!li, text: li ? li.textContent.trim() : "" };
    })()`);
    console.log("  list paste:", JSON.stringify(liInfo));
    assert(liInfo.inLi && liInfo.text.indexOf("列表颜色甲") >= 0, "列表项内粘贴留在同一列表项：" + liInfo.text);
    assert((await tokenStyle("BC-LI")).backgroundColor === rgb("#FEF0C7"), "列表项内粘贴保留高亮底色");

    /* B4 文末粘贴（代码块+表格+样式） */
    await placeCaretAfter("外链图后");
    await b.sleep(220);
    await dispatchPaste(b, {
      html: '<p style="text-align:right"><span style="color:#5925DC;font-weight:bold">文末右对齐 BC-END-01</span></p><pre><code class="language-bash">echo bc-end</code></pre>',
      plain: "文末右对齐 BC-END-01\necho bc-end"
    });
    await poll(editorText, v => String(v || "").indexOf("BC-END-01") >= 0 && String(v || "").indexOf("echo bc-end") >= 0, "文末粘贴内容进入正文", 12000);
    const endInfo = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const el = Array.from(root.querySelectorAll("p,div")).find(x => x.textContent.trim().indexOf("BC-END-01") >= 0 && x.children.length <= 3);
      const block = el && (el.closest("p,div") || el);
      const chain = [];
      let cur = block;
      while(cur && cur !== root && chain.length < 5){ chain.push({ tag: cur.tagName, align: getComputedStyle(cur).textAlign, style: (cur.getAttribute("style") || "").slice(0, 80) }); cur = cur.parentElement; }
      const code = Array.from(root.querySelectorAll(".vditor-wysiwyg__block[data-type='code-block']")).some(x => x.textContent.indexOf("echo bc-end") >= 0);
      const htmlBlock = Array.from(root.querySelectorAll(".vditor-wysiwyg__block[data-type='html-block']")).find(x => x.textContent.indexOf("BC-END-01") >= 0);
      const innerP = htmlBlock ? Array.from(htmlBlock.querySelectorAll("p")).find(x => x.textContent.indexOf("BC-END-01") >= 0) : null;
      return { align: innerP ? getComputedStyle(innerP).textAlign : (block ? getComputedStyle(block).textAlign : ""), code, chain, outer: block ? block.outerHTML.slice(0, 220) : "",
        htmlBlockHTML: htmlBlock ? htmlBlock.innerHTML.slice(0, 500) : "", innerPAlign: innerP ? getComputedStyle(innerP).textAlign : "" };
    })()`);
    console.log("  end paste:", JSON.stringify(endInfo));
    assert(endInfo.align === "right", "文末粘贴保留段落右对齐：" + endInfo.align);
    assert(endInfo.code, "文末粘贴保留代码块");
    assert((await tokenStyle("BC-END-01")).color === rgb("#5925DC"), "文末粘贴保留紫色文字");

    /* B5 异步富粘贴（data:图上传）后立即 Cmd+S */
    await placeCaretAfter("BC-ANCHOR-03");
    await b.sleep(250);
    const asyncHtml = '<p><span style="color:#067647;font-weight:bold">异步粘贴 BC-ASYNC-01</span></p><p><img src="data:image/png;base64,' + pngB64 + '" alt="异步图" width="100" height="60"></p>';
    await dispatchPaste(b, { html: asyncHtml, plain: "异步粘贴 BC-ASYNC-01" });
    await b.pressKey("s", "KeyS", 4);
    await poll(editorText, v => String(v || "").indexOf("BC-ASYNC-01") >= 0, "异步粘贴内容进入正文", 15000);
    await b.sleep(500);
    /* 立即保存可能发生在粘贴完成前，再按一次 Cmd+S 收口 */
    await b.pressKey("s", "KeyS", 4);
    const dbAsync = await poll(getSaved, d => String(d.content || "").indexOf("BC-ASYNC-01") >= 0 && /异步图|\/api\/attachments\//.test(String(d.content || "")) && String(d.content || "").indexOf("data:image/png;base64") < 0, "异步粘贴立即保存落库", 20000);
    const asyncSt = await tokenStyle("BC-ASYNC-01");
    console.log("  async saved tail:", JSON.stringify(String(dbAsync.content).slice(-360)));
    assert(asyncSt.color === rgb("#067647"), "异步粘贴文本样式保留：" + asyncSt.color);
    assert(String(dbAsync.content).indexOf("BC-ASYNC-01") >= 0 && String(dbAsync.content).indexOf("data:image/png;base64") < 0, "异步粘贴立即保存后服务端含内容且 data URI 已转附件");
    assert(/!\[[^\]]*异步图[^\]]*\]\(\/api\/attachments\/[^)]+\)|<img[^>]+异步图/.test(String(dbAsync.content)), "异步粘贴图片在服务端为附件地址");

    section("C 附件文件名安全与边界");
    await closeCommentsPanel();
    /* C1 特殊字符、引号、空格、括号文件名 */
    const specialName = "报 告(最终版)#1's.txt";
    const c1 = await dispatchPaste(b, { files: [{ path: notePath, name: specialName, mime: "text/plain" }] });
    console.log("  special attach paste:", JSON.stringify(c1));
    const c1Toast = await waitToast("已插入附件", 12000);
    await poll(editorText, v => String(v || "").indexOf("报 告(最终版)#1's.txt") >= 0, "特殊文件名附件进入正文", 10000);
    const specialDom = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const a = Array.from(root.querySelectorAll("a")).find(x => x.textContent.indexOf("报 告(最终版)#1's.txt") >= 0);
      return a ? { href: a.getAttribute("href"), text: a.textContent.trim() } : null;
    })()`);
    console.log("  special attach DOM:", JSON.stringify(specialDom));
    assert(specialDom && specialDom.href.indexOf("/api/attachments/") >= 0, "含空格/括号/引号/井号文件名附件链接正常");
    const specialDl = await b.evaluate(`(async () => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const a = Array.from(root.querySelectorAll("a")).find(x => x.textContent.indexOf("报 告(最终版)#1's.txt") >= 0);
      if(!a) return { error: "no-link" };
      const res = await fetch(a.getAttribute("href"), { credentials: "same-origin" });
      return { status: res.status, text: await res.text() };
    })()`);
    assert(specialDl.status === 200 && specialDl.text.indexOf("BC-FILE-01") >= 0, "特殊文件名附件下载内容正确");

    /* C2 超长文件名与重复同名附件 */
    const longName = "很长的附件文件名_" + "长".repeat(140) + ".txt";
    const dupBuf = Buffer.from("重复附件内容 DUP-A\n");
    const dupBuf2 = Buffer.from("重复附件内容 DUP-B\n");
    await dispatchPaste(b, { files: [
      { path: notePath, name: longName, mime: "text/plain" },
      { name: "重复附件.txt", mime: "text/plain", b64: dupBuf.toString("base64") },
      { name: "重复附件.txt", mime: "text/plain", b64: dupBuf2.toString("base64") }
    ] });
    await poll(editorText, v => String(v || "").indexOf("重复附件.txt") >= 0, "重复同名与超长附件进入正文", 15000);
    await b.sleep(800);
    const longDupInfo = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const links = Array.from(root.querySelectorAll("a")).filter(x => x.textContent.indexOf("重复附件.txt") >= 0);
      const longLink = Array.from(root.querySelectorAll("a")).find(x => x.textContent.indexOf("很长的附件文件名_") >= 0);
      return { dupHrefs: links.map(x => x.getAttribute("href")), longLabel: longLink ? longLink.textContent.replace(/^附件：/, "").trim() : "" };
    })()`);
    const longDb = mysql(`SELECT filename FROM attachment WHERE target_kind='doc' AND target_id='${DOC_ID}' AND filename LIKE '很长%'`);
    const allAttLabels = await b.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); return Array.from(root.querySelectorAll("a")).map(x => x.textContent.trim()).filter(x => x.indexOf("附件：") === 0); })()`);
    const c2Toast = await toasts();
    const c2Reqs = b.reqLog.filter(r => r.url.indexOf("/attachments") >= 0).slice(-6).map(r => ({ status: r.status, url: r.url.split("/").slice(-2).join("/") }));
    console.log("  long/dup:", JSON.stringify({ dups: longDupInfo.dupHrefs.length, uniq: Array.from(new Set(longDupInfo.dupHrefs)).length, longLen: longDupInfo.longLabel.length, longDb, allAttLabels, c2Toast, c2Reqs }));
    assert(longDupInfo.dupHrefs.length === 2 && new Set(longDupInfo.dupHrefs).size === 2, "重复同名附件生成两个独立链接");
    assert(longDupInfo.longLabel.length > 0 && longDupInfo.longLabel.length <= 130, "超长附件名被截断到合理长度：" + longDupInfo.longLabel.length);
    const dupRowCount = Number(mysql(`SELECT COUNT(*) FROM attachment WHERE target_kind='doc' AND target_id='${DOC_ID}' AND filename='重复附件.txt'`));
    assert(dupRowCount === 2, "重复同名附件两条记录落库：" + dupRowCount);
    await saveNow("附件边界保存", "重复附件.txt");
    const dbAtt = (await getSaved()).content;

    /* C3 不支持类型拒绝 */
    const beforeAttCount = Number(mysql(`SELECT COUNT(*) FROM attachment WHERE target_kind='doc' AND target_id='${DOC_ID}'`));
    const exePaste = await dispatchPaste(b, { files: [{ path: exePath, name: "病毒.exe", mime: "application/octet-stream" }] });
    console.log("  exe paste:", JSON.stringify(exePaste));
    const exeToast = await waitToast("不支持的类型", 8000);
    console.log("  exe toast:", JSON.stringify(exeToast));
    await b.sleep(700);
    const exeText = await editorText();
    assert(exeToast.some(t => t.indexOf("不支持的类型 .exe") >= 0), "粘贴不支持类型附件给出明确拒绝提示");
    assert(exeText.indexOf("病毒.exe") < 0, "不支持类型附件未插入正文");
    const afterAttCount = Number(mysql(`SELECT COUNT(*) FROM attachment WHERE target_kind='doc' AND target_id='${DOC_ID}'`));
    assert(afterAttCount === beforeAttCount, "不支持类型附件未落库");
    /* C4 含 HTML 标签的文件名不得注入脚本/事件属性 */
    await b.evaluate(`(() => { window.__bcAttXss = undefined; return true; })()`);
    const xssFileName = '<img src=x onerror="window.__bcAttXss=1">附件.txt';
    await dispatchPaste(b, { files: [{ path: notePath, name: xssFileName, mime: "text/plain" }] });
    await poll(editorText, v => String(v || "").indexOf("附件.txt") >= 0, "恶意文件名附件进入正文", 12000);
    await b.sleep(1000);
    const attXss = await b.evaluate(`(() => ({
      xss: typeof window.__bcAttXss === "undefined" ? "undefined" : String(window.__bcAttXss),
      imgCount: Array.from(document.querySelectorAll("${EDITOR} a img")).length,
      onerror: Array.from(document.querySelectorAll("${EDITOR} *")).some(el => el.hasAttribute("onerror"))
    }))()`);
    console.log("  attachment filename xss:", JSON.stringify(attXss));
    assert(attXss.xss === "undefined", "含 onerror 的附件文件名未执行脚本");
    assert(attXss.imgCount === 0 && attXss.onerror === false, "附件文件名未在正文注入 img/onerror 元素");
    await saveNow("恶意文件名附件保存", "附件.txt");
    const dbAttXss = (await getSaved()).content;
    const badIdx = dbAttXss.indexOf("__bcAttXss");
    console.log("  db att xss slice:", JSON.stringify(badIdx < 0 ? dbAttXss.slice(-240) : dbAttXss.slice(Math.max(0, badIdx - 120), badIdx + 120)));
    assert(!/<img[^>]*onerror/i.test(dbAttXss) && !/<script\b/i.test(dbAttXss), "恶意文件名未把原始标签写入服务端正文");
    await b.shot("01-paste-boundaries");

    section("D 颜色组合：跨段/局部重叠/覆盖/组合样式/清除保留链接/整段/倒选/块级/撤销重做");
    /* D1 跨段选择上色 */
    const crossSel = await dragBetween("跨段颜色甲", "跨段颜色乙", false);
    console.log("  cross selection:", JSON.stringify(crossSel.slice(0, 80)));
    assert(crossSel.indexOf("跨段颜色甲") >= 0 && crossSel.indexOf("跨段颜色乙") >= 0, "跨段拖选同时覆盖两段");
    await b.sleep(420);
    const sbCross = await b.evaluate(`(() => { const sb = document.getElementById("rdeSelbar"); return { hidden: sb ? sb.hidden : true, sel: String(window.getSelection() || "").slice(0, 80) }; })()`);
    assert(sbCross.hidden === false, "跨段选区浮条展开");
    await clickEl('#rdeSelbar [data-rde-act="color"]');
    await b.sleep(260);
    await clickEl('#rdeSelbar .rde-palette[data-rde-pop="color"]:not([hidden]) [data-rde-color="#D92D20"]');
    await b.sleep(420);
    const stCrossA = await tokenStyle("跨段颜色甲"), stCrossB = await tokenStyle("跨段颜色乙");
    console.log("  cross color:", JSON.stringify({ a: stCrossA.color, b: stCrossB.color }));
    assert(stCrossA.color === rgb("#D92D20") && stCrossB.color === rgb("#D92D20"), "跨段选区颜色同时应用到两段");

    /* D2 局部重叠上色：先给「左块 重叠甲」上蓝，再只给「重叠甲」上红，前半保持蓝 */
    await applyColor("左块 重叠甲", "color", "#175CD3");
    const stOverlap1 = await tokenStyle("左块");
    assert(stOverlap1.color === rgb("#175CD3"), "局部重叠前段先上蓝：" + stOverlap1.color);
    await applyColor("重叠甲", "color", "#D92D20");
    const stOverlap2 = await tokenStyle("左块"), stOverlap3 = await tokenStyle("重叠甲");
    console.log("  overlap split:", JSON.stringify({ left: stOverlap2.color, split: stOverlap3.color, leftStyle: stOverlap2.style, splitStyle: stOverlap3.style }));
    assert(stOverlap3.color === rgb("#D92D20"), "局部重叠选区覆盖为红色：" + stOverlap3.color);
    assert(stOverlap2.color === rgb("#175CD3"), "局部重叠选区外的前半段保持蓝色：" + stOverlap2.color);

    /* D3 覆盖替换颜色：同一文本先蓝后红，最终为红且不残留蓝色属性 */
    await applyColor("替换色目标", "color", "#175CD3");
    assert((await tokenStyle("替换色目标")).color === rgb("#175CD3"), "替换色首次设置蓝色");
    await applyColor("替换色目标", "color", "#D92D20");
    const stReplace = await tokenStyle("替换色目标");
    console.log("  replace color:", JSON.stringify({ color: stReplace.color, style: stReplace.style }));
    assert(stReplace.color === rgb("#D92D20") && stReplace.style.indexOf("#175CD3") < 0, "再次上色覆盖原颜色而不叠加：" + stReplace.style);

    /* D4 组合样式：颜色+高亮+加粗+斜体+下划线+删除线 */
    await applyColor("组合样式目标", "color", "#D92D20");
    await applyColor("组合样式目标", "hl", "#FEF0C7");
    for(const act of ["bold", "italic", "underline", "strike"]){
      await dragSelectText("组合样式目标", 0);
      await b.sleep(380);
      await clickEl('#rdeSelbar [data-rde-act="' + act + '"]');
      await b.sleep(300);
    }
    const stCombo = await tokenStyle("组合样式目标");
    const comboBlock = await b.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; while((n = w.nextNode())){ if(n.textContent.indexOf("组合样式目标") >= 0){ let p = n.parentElement; while(p && p.parentElement && p.parentElement !== root) p = p.parentElement; return p ? p.outerHTML.slice(0, 400) : ""; } } return ""; })()`);
    console.log("  combo style:", JSON.stringify({ color: stCombo.color, bg: stCombo.backgroundColor, weight: stCombo.fontWeight, style: stCombo.fontStyle, deco: stCombo.textDecoration, outer: stCombo.outer, block: comboBlock }));
    assert(stCombo.color === rgb("#D92D20") && stCombo.backgroundColor === rgb("#FEF0C7"), "组合样式保留文字颜色与高亮底色");
    assert(parseInt(stCombo.fontWeight, 10) >= 600 && stCombo.fontStyle === "italic", "组合样式保留加粗与斜体");
    assert(/underline/.test(stCombo.textDecoration || "") && /line-through/.test(stCombo.textDecoration || ""), "组合样式同时保留下划线与删除线");

    /* D5 清除格式保留链接 */
    const linkBefore = await b.evaluate(`(() => { const a = document.querySelector('${EDITOR} a[href*="example.com/doc"]'); return a ? a.getAttribute("href") : ""; })()`);
    assert(linkBefore.indexOf("example.com/doc") >= 0, "目标链接在正文中存在");
    await applyColor("文档链接", "color", "#175CD3");
    assert((await tokenStyle("文档链接")).color === rgb("#175CD3"), "链接文字先上蓝色");
    await dragSelectText("文档链接", 0);
    await b.sleep(400);
    await clickEl('#rdeSelbar [data-rde-act="clear"]');
    await b.sleep(450);
    const linkAfter = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const a = root.querySelector('a[href*="example.com/doc"]');
      if(!a) return null;
      const span = Array.from(a.querySelectorAll("span")).find(x => x.textContent.indexOf("文档链接") >= 0);
      return { href: a.getAttribute("href"), text: a.textContent.trim(), color: getComputedStyle(span || a).color, spanStyle: span ? span.getAttribute("style") : "" };
    })()`);
    console.log("  clear link:", JSON.stringify(linkAfter));
    assert(linkAfter && linkAfter.href.indexOf("example.com/doc") >= 0, "清除格式后超链接仍保留");
    assert(linkAfter && linkAfter.color !== rgb("#175CD3") && linkAfter.spanStyle.indexOf("#175CD3") < 0, "清除格式去掉链接文字颜色");

    /* D6 三击整段选择上高亮 */
    const paraPts = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n; while((n = w.nextNode())){ if(n.textContent.indexOf("位于段首") >= 0){
        const host = n.parentElement; if(host && host.scrollIntoView) host.scrollIntoView({ block: "center" });
        const i = n.textContent.indexOf("位于段首");
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 2);
        const rc = r.getBoundingClientRect();
        return { x: rc.left + rc.width / 2, y: rc.top + rc.height / 2 };
      } }
      return null;
    })()`);
    await b.sleep(300);
    const paraPts2 = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n; while((n = w.nextNode())){ if(n.textContent.indexOf("位于段首") >= 0){
        const i = n.textContent.indexOf("位于段首");
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 2);
        const rc = r.getBoundingClientRect();
        return { x: rc.left + rc.width / 2, y: rc.top + rc.height / 2 };
      } }
      return null;
    })()`);
    await b.evaluate(`(() => {
      window.__bcSelLog = [];
      const sb = document.getElementById("rdeSelbar");
      if(sb) new MutationObserver(() => window.__bcSelLog.push({ ev: "hidden=" + sb.hidden })).observe(sb, { attributes: true, attributeFilter: ["hidden"] });
      const body = document.getElementById("reqDocReaderBody");
      if(body) body.addEventListener("scroll", () => window.__bcSelLog.push({ ev: "bodyScroll" + body.scrollTop }), true);
      window.addEventListener("scroll", () => window.__bcSelLog.push({ ev: "winScroll" + window.scrollY }), true);
      document.addEventListener("selectionchange", () => window.__bcSelLog.push({ ev: "selchange" }));
      return true;
    })()`);
    await b.tripleClickAt(paraPts2.x, paraPts2.y);
    await b.sleep(450);
    const tripleSel = await b.evaluate(`String(window.getSelection() || "")`);
    const selLog = await b.evaluate(`window.__bcSelLog || []`);
    console.log("  triple selection:", JSON.stringify(tripleSel.slice(0, 60)), "selLog:", JSON.stringify(selLog.slice(0, 20)));
    assert(tripleSel.indexOf("整段色目标") >= 0 && tripleSel.indexOf("整段不变") >= 0, "三击选中整段文字");
    await clickEl('#rdeSelbar [data-rde-act="hl"]');
    await b.sleep(260);
    await clickEl('#rdeSelbar .rde-palette[data-rde-pop="hl"]:not([hidden]) [data-rde-hl="#D1FADF"]');
    await b.sleep(420);
    const stWholeA = await tokenStyle("整段色目标"), stWholeB = await tokenStyle("整段不变");
    assert(stWholeA.backgroundColor === rgb("#D1FADF") && stWholeB.backgroundColor === rgb("#D1FADF"), "三击整段应用高亮到整段所有文字");

    /* D7 反向拖选上色 */
    const backSel = await dragBetween("倒选左", "倒选右", true);
    console.log("  backward selection:", JSON.stringify(backSel.slice(0, 60)));
    assert(backSel.indexOf("倒选左") >= 0 && backSel.indexOf("倒选右") >= 0, "反向拖选覆盖目标文字");
    await b.sleep(420);
    await clickEl('#rdeSelbar [data-rde-act="color"]');
    await b.sleep(260);
    await clickEl('#rdeSelbar .rde-palette[data-rde-pop="color"]:not([hidden]) [data-rde-color="#067647"]');
    await b.sleep(420);
    assert((await tokenStyle("倒选左")).color === rgb("#067647") && (await tokenStyle("倒选右")).color === rgb("#067647"), "反向拖选上色生效");

    /* D8 列表/引用/标题/表格单元格块级上色 */
    const blockColors = [["列表颜色甲", "#DC6803"], ["引用块颜色目标", "#5925DC"], ["标题颜色目标", "#175CD3"], ["单元格甲", "#067647"]];
    for(const [token, hex] of blockColors){
      await applyColor(token, "color", hex);
      const st = await tokenStyle(token);
      assert(st.color === rgb(hex), token + " 块级内上色生效 " + hex + "（" + st.color + "）");
      if(token === "引号块颜色目标") console.log(st);
    }

    /* D9 格式撤销与重做 */
    await applyColor("撤销目标", "color", "#D92D20");
    assert((await tokenStyle("撤销目标")).color === rgb("#D92D20"), "撤销测试前已上红");
    await b.sleep(800);
    await b.pressKey("z", "KeyZ", 4);
    let undoOk = true;
    try{ await poll(() => tokenStyle("撤销目标"), st => st && st.color !== rgb("#D92D20"), "撤销颜色", 3500); }
    catch(e){ undoOk = false; }
    if(!undoOk){
      await b.pressKey("z", "KeyZ", 2);
      await poll(() => tokenStyle("撤销目标"), st => st.color !== rgb("#D92D20"), "Ctrl+Z 撤销颜色", 3500);
    }
    assert((await tokenStyle("撤销目标")).color !== rgb("#D92D20"), "组合场景下格式操作可撤销");
    await b.sleep(500);
    await b.pressKey("y", "KeyY", 4);
    let redoOk = true;
    try{ await poll(() => tokenStyle("撤销目标"), st => st && st.color === rgb("#D92D20"), "重做颜色", 3500); }
    catch(e){ redoOk = false; }
    if(!redoOk){
      await b.pressKey("z", "KeyZ", 4 | 8);
      try{ await poll(() => tokenStyle("撤销目标"), st => st && st.color === rgb("#D92D20"), "Shift+Cmd+Z 重做颜色", 3000); }catch(e){}
    }
    console.log("  redo color:", JSON.stringify(await tokenStyle("撤销目标")));
    assert((await tokenStyle("撤销目标")).color === rgb("#D92D20"), "撤销后可重做恢复颜色");
    await saveNow("颜色组合保存", "组合样式目标");
    const dbD = (await getSaved()).content;
    assert(colorInText(dbD, "#D92D20") && colorInText(dbD, "#FEF0C7") && colorInText(dbD, "#D1FADF") && colorInText(dbD, "#067647"), "颜色组合与整段高亮写入服务端");
    await reloadDoc();
    const rh = await tokenStyle("组合样式目标"), ro = await tokenStyle("重叠甲"), rl = await tokenStyle("左块"), rw = await tokenStyle("整段不变"), rb = await tokenStyle("倒选右");
    const rlink = await b.evaluate(`(() => { const a = document.querySelector('${EDITOR} a[href*="example.com/doc"]'); return a ? a.getAttribute("href") : ""; })()`);
    console.log("  reload combo:", JSON.stringify({ h: rh.color, ob: ro.color, ol: rl.color, whole: rw.backgroundColor, back: rb.color, link: rlink }));
    assert(rh.color === rgb("#D92D20") && rh.backgroundColor === rgb("#FEF0C7") && parseInt(rh.fontWeight, 10) >= 600 && /underline/.test(rh.textDecoration || "") && /line-through/.test(rh.textDecoration || ""), "刷新后组合样式完整保持");
    assert(ro.color === rgb("#D92D20") && rl.color === rgb("#175CD3"), "刷新后局部重叠上色两段颜色保持");
    assert(rw.backgroundColor === rgb("#D1FADF"), "刷新后整段高亮保持");
    assert(rb.color === rgb("#067647"), "刷新后反向拖选颜色保持");
    assert(rlink.indexOf("example.com/doc") >= 0, "刷新后超链接仍保留");
    await b.shot("02-color-combos");

    section("E 深色主题与 390 窄屏");
    await b.evaluate(`import("./js/core/theme.js").then(m => m.applyTheme(true))`);
    await b.sleep(700);
    const darkInfo = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const cs = getComputedStyle(root);
      let el = root, bg = "rgba(0, 0, 0, 0)";
      while(el){
        const c = getComputedStyle(el).backgroundColor;
        if(c && c !== "rgba(0, 0, 0, 0)" && c !== "transparent"){ bg = c; break; }
        el = el.parentElement;
      }
      const vd = document.querySelector(".vditor");
      const h1 = root.querySelector("h1");
      return { theme: document.documentElement.getAttribute("data-theme") || "", text: cs.color, bg,
        vdClass: vd ? vd.className : "", vdThemeAttr: vd ? vd.getAttribute("data-theme") || "" : "",
        h1Color: h1 ? getComputedStyle(h1).color : "",
        bodyBg: getComputedStyle(document.body).backgroundColor };
    })()`);
    console.log("  dark theme:", JSON.stringify(darkInfo));
    assert(darkInfo.theme === "dark", "切换为深色主题");
    const darkContrast = (parseRgb(darkInfo.text) && parseRgb(darkInfo.bg)) ? contrastRatio(parseRgb(darkInfo.text), parseRgb(darkInfo.bg)) : 0;
    console.log("  dark contrast:", darkContrast.toFixed(2), darkInfo.text, "on", darkInfo.bg);
    assert(darkContrast >= 4.5, "深色主题正文对比度达到 4.5 以上：" + darkContrast.toFixed(2));
    assert(/dark/i.test(darkInfo.vdClass) || darkInfo.vdThemeAttr === "dark", "Vditor 跟随切换到深色主题：" + darkInfo.vdClass + " " + darkInfo.vdThemeAttr);
    const darkCombo = await tokenStyle("组合样式目标");
    assert(darkCombo.color === rgb("#D92D20"), "深色主题下正文自定义颜色仍保留");
    await b.shot("03-dark-theme");
    await b.evaluate(`import("./js/core/theme.js").then(m => m.applyTheme(false))`);
    await b.sleep(500);

    /* 390 窄屏：宽表格横向滚动、浮条与菜单不溢出视口 */
    await b.viewport(390, 844);
    await b.sleep(900);
    const narrowInfo = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const vw = window.innerWidth;
      const docScroll = document.scrollingElement ? document.scrollingElement.scrollWidth : 0;
      const tables = Array.from(root.querySelectorAll("table")).map(t => {
        const r = t.getBoundingClientRect();
        const wrap = t.parentElement;
        return { left: Math.round(r.left), right: Math.round(r.right), wrapCls: wrap ? String(wrap.className || "").slice(0, 50) : "",
          wrapRight: wrap ? Math.round(wrap.getBoundingClientRect().right) : 0, scrollW: wrap ? wrap.scrollWidth : 0, clientW: wrap ? wrap.clientWidth : 0 };
      });
      const bar = document.getElementById("rdeSelbar");
      return { vw, docScroll, tables, bar: bar ? { hidden: bar.hidden, rect: (() => { const r = bar.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right) }; })() } : null };
    })()`);
    console.log("  narrow 390:", JSON.stringify(narrowInfo));
    assert(narrowInfo.vw === 390, "视口已切换为 390 宽");
    assert(narrowInfo.docScroll <= 392, "390 下页面整体不出现横向溢出（scrollWidth=" + narrowInfo.docScroll + "）");
    assert(narrowInfo.tables.length >= 1 && narrowInfo.tables.some(t => t.wrapRight <= 392 && t.scrollW >= t.clientW), "390 下表格容器限制在视口内并支持内部滚动");
    /* 选区浮条夹取在视口内 */
    await dragSelectText("跨段颜色甲", 0);
    await b.sleep(550);
    const barNarrow = await b.evaluate(`(() => {
      const bar = document.getElementById("rdeSelbar");
      if(!bar || bar.hidden) return null;
      const r = bar.getBoundingClientRect();
      return { left: Math.round(r.left), right: Math.round(r.right), vw: window.innerWidth, scrollW: bar.scrollWidth, clientW: bar.clientWidth, overflow: getComputedStyle(bar).overflowX };
    })()`);
    console.log("  narrow selbar:", JSON.stringify(barNarrow));
    assert(!!barNarrow && barNarrow.left >= 4 && barNarrow.right <= barNarrow.vw - 4, "390 下选区浮条不溢出视口");
    await b.shot("04-narrow-390");
    await b.call("Emulation.clearDeviceMetricsOverride");
    await b.sleep(700);
    await b.evaluate(`(() => { const s = window.getSelection(); if(s) s.removeAllRanges(); return true; })()`);
    await b.evaluate(`import("./js/core/theme.js").then(m => m.applyTheme(false))`);

    section("F 权限矩阵、绕过校验、只读粘贴与降级中编辑");
    const apiM1 = makeApi(API_BASE, MEMBER1, PASS);
    await apiM1.login();
    await apiM1.req("POST", `/api/workspaces/${WS}/select`, {});
    const apiM2 = makeApi(API_BASE, MEMBER2, PASS);
    await apiM2.login();
    await apiM2.req("POST", `/api/workspaces/${WS}/select`, {});
    async function expectDeny(client, method, p, body, status, msgPart, label){
      const r = await client.raw(method, p, body);
      const code = (r.json && r.json.code !== undefined) ? r.json.code : r.res.status;
      const msg = (r.json && r.json.message) || r.text || "";
      console.log("  deny " + label + ":", r.res.status, code, JSON.stringify(String(msg).slice(0, 80)));
      assert((r.res.status === status || code === status) && String(msg).indexOf(msgPart) >= 0,
        label + " → " + status + " 含「" + msgPart + "」（实际 HTTP " + r.res.status + " / " + JSON.stringify(String(msg).slice(0, 120)) + "）");
    }
    const permW = `?workspace=${WS}`;
    const docBasePath = `/api/req-docs/${PERM_DOC_ID}`;
    let permDoc = await api.req("GET", docBasePath + permW);
    const permPutBody = { title: permDoc.title, content: "# 权限矩阵副本\n\n第一段：PERM-COPY-01 只读副本正文。\n\n第二段：权限校验保留句。\n\n越权改动 PERM-HACK-01\n", format: "markdown", reqId: REQ_ID, updatedAt: permDoc.updatedAt };
    await expectDeny(apiM2, "PUT", docBasePath + permW, permPutBody, 403, "本文档已设为仅可读，不能编辑正文", "只读成员改正文");
    await expectDeny(apiM2, "PUT", docBasePath + "/title" + permW, { title: PERM_TITLE + "越权" }, 403, "本文档已设为仅可读，不能编辑正文", "只读成员改标题");
    await expectDeny(apiM2, "PUT", docBasePath + "/status" + permW, { status: "done" }, 403, "本文档已设为仅可读，不能编辑正文", "只读成员改状态");
    await expectDeny(apiM2, "POST", docBasePath + "/restore" + permW, { historyId: "x" }, 403, "本文档已设为仅可读，不能编辑正文", "只读成员恢复历史");
    await expectDeny(apiM2, "POST", docBasePath + "/optimize-images" + permW, null, 403, "本文档已设为仅可读，不能编辑正文", "只读成员优化图片");
    await expectDeny(apiM2, "PUT", docBasePath + "/publish" + permW, { published: false }, 403, "仅文档负责人或空间管理员", "只读成员发布撤回");
    await expectDeny(apiM2, "PUT", docBasePath + "/visibility" + permW, { visibility: "team", editMode: "editable" }, 403, "仅文档负责人或空间管理员", "只读成员改可见范围");
    await expectDeny(apiM2, "DELETE", docBasePath + permW, null, 403, "仅文档负责人或空间管理员", "只读成员删文档");
    await expectDeny(apiM1, "PUT", docBasePath + permW, permPutBody, 403, "本文档已设为仅可读，不能编辑正文", "非负责人成员改只读正文");
    const permCmt = await apiM2.req("POST", `/api/req-docs/${PERM_DOC_ID}/comments${permW}`, { content: "只读仍可评论 PERM-CMT-01", quoteText: "PERM-COPY-01" });
    assert(!!(permCmt && permCmt.id), "只读成员仍可发表评论");
    await apiM2.req("DELETE", `/api/req-docs/${PERM_DOC_ID}/comments/${permCmt.id}${permW}`);
    /* 负责人不受仅可读限制 */
    const ownerExempt = await api.req("PUT", docBasePath + permW, Object.assign({}, permPutBody, { content: "# 权限矩阵副本\n\n第一段：PERM-COPY-01 只读副本正文。\n\n第二段：权限校验保留句。\n\nOWNER-EXEMPT-01 负责人可改\n" }));
    const ownerExemptRow = await apiM2.req("GET", docBasePath + permW);
    assert(String(ownerExempt.content || ownerExemptRow.content || "").indexOf("OWNER-EXEMPT-01") >= 0, "只读设置下文档负责人仍可编辑正文");
    permDoc = await api.req("GET", docBasePath + permW);
    await api.req("PUT", docBasePath + permW, { title: permDoc.title, content: "# 权限矩阵副本\n\n第一段：PERM-COPY-01 只读副本正文。\n\n第二段：权限校验保留句。\n", format: "markdown", reqId: REQ_ID, updatedAt: permDoc.updatedAt });
    /* 部分可编辑：名单内可编辑正文/标题，仍不能删除/发布/改范围 */
    await api.req("PUT", docBasePath + "/visibility" + permW, { visibility: "team", editMode: "partial", editMemberIds: [MEMBER1_ID] });
    permDoc = await api.req("GET", docBasePath + permW);
    const m1Put = await apiM1.req("PUT", docBasePath + permW, { title: permDoc.title, content: "# 权限矩阵副本\n\n第一段：PERM-COPY-01 只读副本正文。\n\n第二段：权限校验保留句。\n\nMEM1-EDIT-01 可编辑成员写入\n", format: "markdown", reqId: REQ_ID, updatedAt: permDoc.updatedAt });
    const afterM1 = await api.req("GET", docBasePath + permW);
    assert(String(afterM1.content || "").indexOf("MEM1-EDIT-01") >= 0, "部分可编辑名单内成员可改正文");
    const m1Rename = await apiM1.req("PUT", docBasePath + "/title" + permW, { title: PERM_TITLE + "·成员改名" });
    assert(m1Rename && String(m1Rename.title || "").indexOf("成员改名") >= 0, "部分可编辑成员可改标题");
    await api.req("PUT", docBasePath + "/title" + permW, { title: PERM_TITLE });
    await expectDeny(apiM2, "PUT", docBasePath + permW, { title: PERM_TITLE, content: "越权 PERM-HACK-02\n", format: "markdown", reqId: REQ_ID, updatedAt: afterM1.updatedAt }, 403, "本文档仅指定成员可编辑，你当前只能查看或评论", "非名单成员改部分可编辑正文");
    await expectDeny(apiM2, "PUT", docBasePath + "/title" + permW, { title: PERM_TITLE + "非名单" }, 403, "本文档仅指定成员可编辑，你当前只能查看或评论", "非名单成员改部分可编辑标题");
    await expectDeny(apiM1, "DELETE", docBasePath + permW, null, 403, "仅文档负责人或空间管理员", "可编辑成员删文档");
    await expectDeny(apiM1, "PUT", docBasePath + "/publish" + permW, { published: false }, 403, "仅文档负责人或空间管理员", "可编辑成员发布撤回");
    await expectDeny(apiM1, "PUT", docBasePath + "/visibility" + permW, { visibility: "team", editMode: "readonly" }, 403, "仅文档负责人或空间管理员", "可编辑成员改可见范围");
    /* 可见范围/编辑权限入参校验 */
    await expectDeny(api, "PUT", docBasePath + "/visibility" + permW, { visibility: "team", editMode: "partial", editMemberIds: [] }, 400, "「部分成员可编辑」至少要选一位可编辑成员", "部分可编辑空名单");
    const manyIds = Array.from({ length: 51 }, (_, i) => "Ubcfake" + String(i).padStart(4, "0"));
    await expectDeny(api, "PUT", docBasePath + "/visibility" + permW, { visibility: "team", editMode: "partial", editMemberIds: manyIds }, 400, "可编辑成员最多 50 位", "部分可编辑超 50 人");
    await expectDeny(api, "PUT", docBasePath + "/visibility" + permW, { visibility: "team", editMode: "partial", editMemberIds: ["Unotexist01"] }, 400, "所选可编辑成员里有人看不到本项目", "部分可编辑含不可见成员");
    await expectDeny(api, "PUT", docBasePath + "/visibility" + permW, { visibility: "members", memberIds: [MEMBER2_ID], editMode: "partial", editMemberIds: [MEMBER1_ID] }, 400, "可编辑成员必须同时在「指定成员」可见名单内", "可编辑成员不在指定成员可见名单");
    await expectDeny(api, "PUT", docBasePath + "/visibility" + permW, { visibility: "team", editMode: "super" }, 400, "文档编辑权限不合法", "非法编辑权限枚举");
    await expectDeny(api, "PUT", docBasePath + "/visibility" + permW, { visibility: "world", editMode: "editable" }, 400, "文档可见范围不合法", "非法可见范围枚举");
    const afterValidate = await api.req("GET", docBasePath + permW);
    console.log("  after invalid visibility:", JSON.stringify({ visibility: afterValidate.visibility, editMode: afterValidate.editMode, editMemberIds: afterValidate.editMemberIds }));
    assert(afterValidate.editMode === "partial" && (afterValidate.editMemberIds || []).indexOf(MEMBER1_ID) >= 0, "非法可见范围/编辑权限调整被拒且原配置不变");
    /* 降级：可编辑成员改回仅可读后立即失效 */
    await api.req("PUT", docBasePath + "/visibility" + permW, { visibility: "team", editMode: "readonly" });
    permDoc = await api.req("GET", docBasePath + permW);
    await expectDeny(apiM1, "PUT", docBasePath + permW, { title: permDoc.title, content: "降级后越权 PERM-HACK-03\n", format: "markdown", reqId: REQ_ID, updatedAt: permDoc.updatedAt }, 403, "本文档已设为仅可读，不能编辑正文", "原可编辑成员降级只读后改正文");
    /* 草稿边界：即使设为团队只读，草稿仍仅负责人/管理员可见，成员不可读写 */
    const draftDoc = await api.req("POST", "/api/req-docs", { reqId: REQ_ID, title: "E2Ebc1 草稿豁免", docType: "other", content: "# 草稿\n\nDRAFT-EXEMPT-01\n", format: "markdown", status: "draft" });
    await api.req("PUT", `/api/req-docs/${draftDoc.id}/visibility${permW}`, { visibility: "team", editMode: "readonly" });
    await expectDeny(apiM2, "GET", `/api/req-docs/${draftDoc.id}${permW}`, null, 404, "文档不存在", "草稿对普通成员保持不可见");
    await expectDeny(apiM2, "PUT", `/api/req-docs/${draftDoc.id}${permW}`, { title: draftDoc.title, content: "DRAFT-HACK-01\n", format: "markdown", reqId: REQ_ID, updatedAt: draftDoc.updatedAt }, 404, "文档不存在", "草稿禁止普通成员写入");
    const draftOwnerPut = await apiM1.req("GET", `/api/req-docs/${DOC_ID}${permW}`);
    assert(draftOwnerPut && draftOwnerPut.id === DOC_ID, "主文档对项目成员可见");
    /* 弹窗校验与取消：部分可编辑未选成员时前端拦截，取消不落库 */
    await mustClick(`.rrd-perm-btn[data-rrd-perm="${DOC_ID}"]`, "权限按钮");
    await b.waitFor(`!!document.querySelector("#rrdPermPop [data-doc-vis-edit]")`, "权限浮层展开", 6000);
    await mustClick("#rrdPermPop [data-doc-vis-edit]", "打开调整可见范围弹窗");
    await b.waitFor(`!!document.querySelector(".modal-layer #docVisDlgOpts")`, "可见范围弹窗", 6000);
    const dlgInitial = await b.evaluate(`(() => ({ edit: (document.querySelector('.modal-layer input[name="docVisDlgEdit"]:checked') || {}).value || "" }))()`);
    assert(dlgInitial.edit === "editable", "可见范围弹窗初始编辑权限为默认可编辑：" + dlgInitial.edit);
    const toggled = await b.evaluate(`(() => { const r = document.querySelector('.modal-layer input[name="docVisDlgEdit"][value="partial"]'); if(!r) return false; r.checked = true; r.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
    assert(toggled === true, "切换为部分成员可编辑");
    await b.waitFor(`(() => { const el = document.getElementById("docVisDlgEditors"); return !!(el && !el.hidden); })()`, "可编辑成员选择器展开", 6000);
    const editorOpts = await poll(() => b.evaluate(`(() => { const box = document.getElementById("docVisDlgEditors"); return { text: box ? box.innerText : "", hasMember: box ? box.innerText.indexOf("E2E 边界成员一") >= 0 : false }; })()`), v => v && v.hasMember, "可编辑成员名单加载", 10000);
    console.log("  editor picker:", JSON.stringify({ hasMember: editorOpts.hasMember }));
    await mustClick(".modal-layer [data-vis-ok]", "保存可见范围");
    const dlgToast = await waitToast("至少要选一位可编辑成员", 5000);
    console.log("  vis dialog toast:", JSON.stringify(dlgToast.slice(-3)));
    assert(dlgToast.some(t => t.indexOf("「部分成员可编辑」至少要选一位可编辑成员") >= 0), "部分可编辑未选成员时前端拦截并提示");
    const stillOpen = await b.evaluate(`!!document.querySelector(".modal-layer #docVisDlgOpts")`);
    assert(stillOpen, "校验失败后弹窗保持打开");
    await mustClick(".modal-layer [data-vis-x]", "取消可见范围弹窗");
    await b.waitFor(`!document.querySelector(".modal-layer #docVisDlgOpts")`, "取消后弹窗关闭", 6000);
    const docAfterCancel = await api.req("GET", `/api/req-docs/${DOC_ID}${permW}`);
    const docAfterCancelEdit = docAfterCancel.editMode || "editable";
    assert(docAfterCancelEdit === "editable", "取消后编辑权限未被改动：" + docAfterCancelEdit);
    await b.sleep(400);
    /* UI 降级中编辑：部分可编辑成员正在输入时负责人改为仅可读 */
    await api.req("PUT", docBasePath + "/visibility" + permW, { visibility: "team", editMode: "partial", editMemberIds: [MEMBER1_ID] });
    let permForUi = await api.req("GET", docBasePath + permW);
    await api.req("PUT", docBasePath + permW, { title: PERM_TITLE, content: "# 权限矩阵副本\n\n第一段：PERM-COPY-01 只读副本正文。\n\n第二段：权限校验保留句。\n", format: "markdown", reqId: REQ_ID, updatedAt: permForUi.updatedAt });
    async function bmEditorText(){
      return bm.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(EDITOR)}); return r ? r.innerText : ""; })()`);
    }
    async function bmPlaceCaretAfter(text){
      let ok = false;
      for(let attempt = 0; attempt < 3 && !ok; attempt++){
        const found = await bm.evaluate(`(() => {
          const root = document.querySelector(${JSON.stringify(EDITOR)});
          if(!root) return "no-root";
          const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          let n, target = null;
          while((n = w.nextNode())){ if(n.textContent.indexOf(${JSON.stringify(text)}) >= 0){ target = n; break; } }
          if(!target) return "not-found";
          const host = target.parentElement; if(host && host.scrollIntoView) host.scrollIntoView({ block: "center" });
          return "ok";
        })()`);
        if(found !== "ok") throw new Error("成员光标定位失败：" + text + " -> " + found);
        await bm.sleep(220);
        const pos = await bm.evaluate(`(() => {
          const root = document.querySelector(${JSON.stringify(EDITOR)});
          const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          let n, target = null, idx = -1;
          while((n = w.nextNode())){
            const i = n.textContent.indexOf(${JSON.stringify(text)});
            if(i >= 0){ target = n; idx = i; break; }
          }
          if(!target) return { error: "not-found" };
          const end = idx + ${JSON.stringify(text)}.length;
          const r = document.createRange();
          r.setStart(target, end - 1); r.setEnd(target, end);
          const rect = r.getBoundingClientRect();
          if(!rect || !rect.width) return { error: "no-rect" };
          return { x: rect.right - Math.min(2, rect.width / 3), y: rect.top + rect.height / 2 };
        })()`);
        if(!pos || pos.error) throw new Error("成员光标定位失败：" + text + " -> " + JSON.stringify(pos));
        await bm.clickAt(pos.x, pos.y);
        await bm.sleep(320);
        ok = await bm.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); const sel = window.getSelection(); if(!root || !sel || !sel.rangeCount || !sel.anchorNode) return false; const el = sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode; return !!(el && root.contains(el)); })()`);
      }
      if(!ok) throw new Error("成员光标未能落入正文：" + text);
    }
    await bm.login(MEMBER1, PASS);
    await bm.ensureDocsView();
    await bm.openDoc(PERM_DOC_ID, PERM_TITLE);
    await bm.waitFor(`!!document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset")`, "成员正文编辑器", 30000);
    await bm.sleep(700);
    const memEditInfo = await bm.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); const wrap = document.querySelector("#reqDocReaderBody .rrd-vditor"); return { editable: root ? root.getAttribute("contenteditable") : null, cls: wrap ? String(wrap.className) : "" }; })()`);
    console.log("  member partial editable:", JSON.stringify(memEditInfo));
    assert((memEditInfo.editable === "true" || /is-editing/.test(memEditInfo.cls)) && !/is-readonly/.test(memEditInfo.cls), "部分可编辑成员进入可编辑正文");
    await bmPlaceCaretAfter("PERM-COPY-01");
    await bm.typeText(" 成员即时编辑");
    await poll(bmEditorText, v => String(v || "").indexOf("成员即时编辑") >= 0, "成员输入进入正文", 5000);
    await api.req("PUT", docBasePath + "/visibility" + permW, { visibility: "team", editMode: "readonly" });
    const memStateBad = await poll(() => bm.evaluate(`(() => { const c = document.getElementById("rrdInlineState"); return c ? { cls: c.className, text: c.textContent.trim() } : null; })()`), v => v && /is-bad/.test(v.cls) && v.text.indexOf("自动保存失败") >= 0, "降级后自动保存失败状态", 9000);
    console.log("  member downgraded state:", JSON.stringify(memStateBad));
    assert(/自动保存失败/.test(memStateBad.text), "编辑中被降级后自动保存失败并给出重试态：" + memStateBad.text);
    const permAfterDowngrade = await api.req("GET", docBasePath + permW);
    assert(String(permAfterDowngrade.content || "").indexOf("成员即时编辑") < 0, "降级后成员改动未写入服务端");
    const draftRaw = await poll(() => bm.evaluate(`(() => { try{ return localStorage.getItem(${JSON.stringify("hg.docInlineDraft:" + MEMBER1_ID + ":" + PERM_DOC_ID)}) || localStorage.getItem(${JSON.stringify("hg.docInlineDraft:" + PERM_DOC_ID)}) || ""; }catch(e){ return ""; } })()`), v => String(v || "").indexOf("成员即时编辑") >= 0, "成员本机草稿保留", 6000);
    assert(String(draftRaw).indexOf("成员即时编辑") >= 0, "保存失败后本机草稿仍保留改动");
    await bm.pressKey("s", "KeyS", 4);
    await bm.sleep(900);
    const permAfterCmdS = await api.req("GET", docBasePath + permW);
    assert(String(permAfterCmdS.content || "").indexOf("成员即时编辑") < 0, "降级后 Cmd+S 也无法覆盖服务端正文");
    const stateAfterCmdS = await bm.evaluate(`(() => { const c = document.getElementById("rrdInlineState"); return c ? c.className + "|" + c.textContent.trim() : ""; })()`);
    console.log("  member state after cmd+s:", stateAfterCmdS);
    assert(stateAfterCmdS.indexOf("is-saved") < 0, "降级后显式保存仍处于失败态而非已保存");
    await bm.call("Page.reload", { ignoreCache: true });
    await bm.waitFor(`document.readyState === 'complete' && !!document.body && !!document.body.dataset.view`, "成员页刷新", 30000);
    await bm.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)})`, "成员刷新状态", 30000);
    await bm.ensureDocsView();
    await bm.openDoc(PERM_DOC_ID, PERM_TITLE);
    await bm.waitFor(`!!document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset")`, "刷新后成员正文", 30000);
    await bm.sleep(700);
    const roInfo = await bm.evaluate(`(() => { const root = document.querySelector(${JSON.stringify(EDITOR)}); const wrap = document.querySelector("#reqDocReaderBody .rrd-vditor"); return { editable: root ? root.getAttribute("contenteditable") : null, cls: wrap ? String(wrap.className) : "" }; })()`);
    console.log("  member readonly after downgrade:", JSON.stringify(roInfo));
    assert(/is-readonly/.test(roInfo.cls) && roInfo.editable !== "true", "降级刷新后成员以只读态打开文档");
    assert((await bmEditorText()).indexOf("成员即时编辑") < 0, "降级刷新后不加载被拒的成员改动");
    const roPaste = await dispatchPaste(bm, { html: '<p><span style="color:#D92D20;font-weight:bold">只读粘贴 BC-RO-PASTE</span></p>', plain: "只读粘贴 BC-RO-PASTE" });
    console.log("  readonly paste:", JSON.stringify(roPaste));
    await bm.sleep(1600);
    assert((await bmEditorText()).indexOf("BC-RO-PASTE") < 0, "只读态粘贴不进入正文");
    const permAfterRoPaste = await api.req("GET", docBasePath + permW);
    assert(String(permAfterRoPaste.content || "").indexOf("BC-RO-PASTE") < 0, "只读态粘贴不写入服务端");
    bm.netErrors = bm.netErrors.filter(e => !/^403 .*\/api\/req-docs\//.test(e));
    for(let i = netErrorDetails.length - 1; i >= 0; i--){ if(netErrorDetails[i].name === "bcm" && /\/api\/req-docs\//.test(netErrorDetails[i].url)) netErrorDetails.splice(i, 1); }

    section("G 批注锚点重叠、改色保持与删除");
    await reloadDoc();
    await closeCommentsPanel();
    const cA = await addCommentOn("ALPHA-TARGET-01", "边界批注A-ALPHA");
    console.log("  comment A:", JSON.stringify(cA));
    const cB = await addCommentOn("ALPHA-TARGET-01 位于", "边界批注B-重叠");
    console.log("  comment B:", JSON.stringify(cB));
    assert(cB.quoteText.indexOf("位于") >= 0 && cB.start < cA.end && cB.end > cA.start, "第二条批注锚点与第一条部分重叠");
    const cardStates = await poll(() => b.evaluate(`(() => {
      const out = {};
      document.querySelectorAll(".reqdoc-comment-item:not(.is-reply)").forEach(it => {
        const id = it.getAttribute("data-rrd-comment-id");
        const q = it.querySelector(".reqdoc-comment-quote");
        if(q) out[id] = { cls: q.className, stale: q.classList.contains("is-stale"), text: q.textContent.trim() };
      });
      return out;
    })()`), v => v && v[String(cA.id)] && v[String(cB.id)], "两条批注卡片渲染", 9000);
    console.log("  comment cards:", JSON.stringify(cardStates));
    assert(!cardStates[String(cA.id)].stale && !cardStates[String(cB.id)].stale, "重叠的两条批注锚点都有效（无引用已失效）");
    let hlG = [];
    try{ hlG = await poll(hlRanges, arr => arr && arr.some(t => t.indexOf("ALPHA-TARGET-01") >= 0) && arr.some(t => t.indexOf("位于") >= 0), "重叠批注高亮", 8000); }
    catch(e){ hlG = await hlRanges(); }
    console.log("  overlap highlights:", JSON.stringify(hlG));
    assert(hlG.some(t => t.indexOf("ALPHA-TARGET-01") >= 0) && hlG.some(t => t.indexOf("位于") >= 0), "重叠的两条批注都渲染主题高亮");
    await closeCommentsPanel();
    await applyColor("位于", "color", "#175CD3");
    assert((await tokenStyle("位于")).color === rgb("#175CD3"), "批注引用文字改色生效");
    await b.sleep(1400);
    const hlAfterColor = await hlRanges();
    console.log("  highlights after recolor:", JSON.stringify(hlAfterColor));
    assert(hlAfterColor.some(t => t.indexOf("ALPHA-TARGET-01") >= 0) && hlAfterColor.some(t => t.indexOf("位于") >= 0), "引用文字改色后批注高亮仍覆盖原区间");
    await saveNow("批注改色后保存", "位于");
    await reloadDoc();
    let hlReload = [];
    try{ hlReload = await poll(hlRanges, arr => arr && arr.some(t => t.indexOf("ALPHA-TARGET-01") >= 0) && arr.some(t => t.indexOf("位于") >= 0), "刷新后重叠批注高亮", 9000); }
    catch(e){ hlReload = await hlRanges(); }
    console.log("  highlights after reload:", JSON.stringify(hlReload));
    assert(hlReload.some(t => t.indexOf("ALPHA-TARGET-01") >= 0) && hlReload.some(t => t.indexOf("位于") >= 0), "刷新后重叠批注高亮与锚点保持");
    assert((await tokenStyle("位于")).color === rgb("#175CD3"), "刷新后批注引用文字颜色保持");
    await api.req("DELETE", `/api/req-docs/${DOC_ID}/comments/${cB.id}?workspace=${WS}`);
    assert(mysql(`SELECT COUNT(*) FROM req_doc_comment WHERE id='${cB.id}'`) === "0", "删除批注后数据库记录移除");
    await reloadDoc();
    let hlDel = [];
    try{ hlDel = await poll(hlRanges, arr => arr && arr.some(t => t.indexOf("ALPHA-TARGET-01") >= 0) && !arr.some(t => t.indexOf("位于") >= 0), "删除后批注高亮更新", 9000); }
    catch(e){ hlDel = await hlRanges(); }
    console.log("  highlights after delete:", JSON.stringify(hlDel));
    assert(hlDel.some(t => t.indexOf("ALPHA-TARGET-01") >= 0), "删除第二条后第一条批注高亮保留");
    assert(!hlDel.some(t => t.indexOf("位于") >= 0), "删除第二条批注后其扩展高亮移除");
    assert(mysql(`SELECT COUNT(*) FROM req_doc_comment WHERE id='${cA.id}'`) === "1", "第一条批注记录仍在");
    await closeCommentsPanel();

    section("H 离线、导出未保存语义、导出回环导入与 Word/PDF/特殊标题");
    await reloadDoc();
    try{
      await b.call("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      await b.sleep(300);
      const offLine = await b.evaluate(`navigator.onLine`);
      console.log("  offline navigator.onLine:", offLine);
      assert(offLine === false, "网络已切换为离线");
      await placeCaretAfter("BASE-TOKEN-01");
      await b.typeText(" 离线编辑");
      await poll(editorText, v => String(v || "").indexOf("离线编辑") >= 0, "离线输入进入正文", 5000);
      await mustClick("#rrdInlineState", "保存状态条");
      const offToast = await waitToast("网络断开", 4000);
      console.log("  offline toast:", JSON.stringify(offToast.slice(-3)));
      assert(offToast.some(t => t.indexOf("恢复连接后再点保存") >= 0), "离线点击保存提示网络断开");
      const offState = await inlineState();
      console.log("  offline state:", JSON.stringify(offState));
      assert(offState && offState.text.indexOf("网络断开") >= 0, "离线时状态条显示网络断开待恢复：" + (offState && offState.text));
      const offDraft = await poll(() => b.evaluate(`(() => { try{ return localStorage.getItem("hg.docInlineDraft:Ue2eowner01:${DOC_ID}") || localStorage.getItem("hg.docInlineDraft:${DOC_ID}") || ""; }catch(e){ return ""; } })()`), v => String(v || "").indexOf("离线编辑") >= 0, "离线草稿本机保留", 7000);
      assert(String(offDraft).indexOf("离线编辑") >= 0, "离线未保存内容写入本机草稿");
      const dbOffline = await getSaved();
      assert(String(dbOffline.content || "").indexOf("离线编辑") < 0, "离线期间服务端内容未被修改");
      await b.call("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      await b.sleep(400);
      const backOnline = await b.evaluate(`navigator.onLine`);
      assert(backOnline === true, "网络已恢复在线");
      await mustClick("#rrdInlineState", "恢复后点击保存");
      await poll(async () => (await getSaved()).content, v => String(v || "").indexOf("离线编辑") >= 0, "恢复后保存到服务端", 12000);
      await poll(inlineState, st => st && /is-saved/.test(st.cls), "恢复后保存状态", 6000);
      assert((await editorText()).indexOf("离线编辑") >= 0, "恢复保存后正文保留离线编辑内容");
    } finally {
      try{ await b.call("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); }catch(e){}
    }
    /* H2 未保存修改立即导出：导出应包含编辑器尚未自动保存的内容 */
    await placeCaretAfter("BASE-TOKEN-01");
    await b.sleep(180);
    await b.typeText(" 未保存导出");
    await poll(editorText, v => String(v || "").indexOf("未保存导出") >= 0, "未保存输入进入正文", 4000);
    const preExportState = await inlineState();
    console.log("  pre-export state:", JSON.stringify(preExportState));
    assert(preExportState && preExportState.text.indexOf("待保存") >= 0, "导出前处于待保存态");
    await b.evaluate(`(() => { window.__dl.length = 0; window.__blobs.clear(); return true; })()`);
    const fastExport = await b.evaluate(`(() => {
      const more = document.querySelector("#rrdBar [data-rrd-more]");
      if(!more) return "no-more";
      more.click();
      const item = document.querySelector('[data-rrd-export-md="${DOC_ID}"]');
      if(!item) return "no-item";
      item.click();
      return "ok";
    })()`);
    console.log("  fast export click:", fastExport);
    const unsavedDl = await b.waitDownload(/\.md$/, "未保存修改导出 Markdown", 30000);
    const unsavedFile = await b.readDownload(unsavedDl);
    const unsavedMd = unsavedFile.buf.toString("utf8");
    console.log("  unsaved export md:", JSON.stringify({ name: unsavedFile.name, hasUnsaved: unsavedMd.indexOf("未保存导出") >= 0, near: unsavedMd.slice(Math.max(0, unsavedMd.indexOf("BASE-TOKEN-01") - 12), unsavedMd.indexOf("BASE-TOKEN-01") + 62) }));
    assert(unsavedMd.indexOf("BASE-TOKEN-01 未保存导出 离线编辑") >= 0, "导出 Markdown 包含尚未自动保存的正文修改");
    await poll(async () => (await getSaved()).content, v => String(v || "").indexOf("未保存导出") >= 0, "导出前刷盘保存到服务端", 12000);
    await saveNow("回环导出前保存", "未保存导出");
    /* H3 Markdown 导出 → 回环导入整篇替换 */
    await b.evaluate(`(() => { window.__dl.length = 0; window.__blobs.clear(); return true; })()`);
    await openMore(`[data-rrd-export-md="${DOC_ID}"]`);
    const mdDl2 = await b.waitDownload(/\.md$/, "导出 Markdown 回环", 30000);
    const mdFile2 = await b.readDownload(mdDl2);
    const mdText2 = mdFile2.buf.toString("utf8");
    console.log("  roundtrip md:", JSON.stringify({ name: mdFile2.name, len: mdFile2.buf.length, hasTable: mdText2.indexOf("|") >= 0, hasColor: colorInText(mdText2, "#D92D20"), hasAtt: mdText2.indexOf("企微变体附件.txt") >= 0 }));
    const rtPath = path.join(work, "roundtrip-boundary.md");
    fs.writeFileSync(rtPath, mdText2);
    await openMore('[data-rrd-act="import"]');
    await b.setFile("#reqDocImportFile", [rtPath]);
    await b.waitFor(`(() => { const m = document.getElementById("dlgDocImportPreview"); return !!(m && m.classList.contains("open")); })()`, "回环导入预览弹窗", 8000);
    const rtPreview = await poll(() => b.evaluate(`(() => { const meta = (document.getElementById("docImportPreviewMeta") || {}).textContent || ""; const fr = document.getElementById("docImportPreviewFrame"); const sd = fr ? (fr.getAttribute("srcdoc") || "") : ""; return { meta, len: sd.length }; })()`), v => v && v.meta.indexOf("roundtrip-boundary.md") >= 0 && v.len > 0, "回环导入预览渲染", 8000);
    console.log("  roundtrip preview:", JSON.stringify(rtPreview));
    await mustClick("#dlgDocImportPreviewOk", "确认回环导入");
    await b.waitFor(`(() => { const m = document.getElementById("dlgDocImportPreview"); return !(m && m.classList.contains("open")); })()`, "回环导入预览关闭", 5000);
    const rtToast = await waitToast("已导入", 6000);
    console.log("  roundtrip import toast:", JSON.stringify(rtToast.slice(-3)));
    assert(rtToast.some(t => t.indexOf("roundtrip-boundary.md") >= 0), "回环导入提示已导入并替换正文");
    await poll(editorText, v => { const s = String(v || ""); return s.indexOf("ROUNDTRIP-01") >= 0 && s.indexOf("组合样式目标") >= 0 && s.indexOf("BASE-TOKEN-01 未保存导出 离线编辑") >= 0; }, "回环导入正文完整", 12000);
    const rtDom = await b.evaluate(`(() => {
      const root = document.querySelector(${JSON.stringify(EDITOR)});
      const table = root.querySelector("table");
      const att = Array.from(root.querySelectorAll("a")).find(x => x.textContent.indexOf("企微变体附件.txt") >= 0);
      return { table: !!table, rows: table ? table.querySelectorAll("tr").length : 0, att: att ? att.getAttribute("href") : "" };
    })()`);
    const rtCombo = await tokenStyle("组合样式目标");
    const rtHl = await tokenStyle("整段不变");
    console.log("  roundtrip dom:", JSON.stringify({ table: rtDom.table, rows: rtDom.rows, att: rtDom.att, comboColor: rtCombo.color, comboBg: rtCombo.backgroundColor, hl: rtHl.backgroundColor }));
    assert(rtDom.table && rtDom.rows >= 3, "回环导入保留表格");
    assert(rtCombo.color === rgb("#D92D20") && rtCombo.backgroundColor === rgb("#FEF0C7"), "回环导入保留文字颜色与高亮");
    assert(rtHl.backgroundColor === rgb("#D1FADF"), "回环导入保留整段高亮");
    assert(rtDom.att && rtDom.att.indexOf("/api/attachments/") >= 0, "回环导入保留附件链接");
    await saveNow("回环导入保存", "ROUNDTRIP-01");
    const dbRt = (await getSaved()).content;
    assert(dbRt.indexOf("ROUNDTRIP-01") >= 0 && dbRt.indexOf("组合样式目标") >= 0 && colorInText(dbRt, "#D92D20"), "回环导入内容与样式写入服务端");
    /* H4 Word / PDF 导出结构与内容 */
    await b.evaluate(`(() => { window.__dl.length = 0; window.__blobs.clear(); return true; })()`);
    await openMore(`[data-rrd-export-word="${DOC_ID}"]`);
    const wDl = await b.waitDownload(/\.docx$/, "导出 Word 回环后", 90000);
    const wFile = await b.readDownload(wDl);
    const wDocPath = path.join(work, "boundary-export.docx");
    fs.writeFileSync(wDocPath, wFile.buf);
    const unzipList = spawnSync("unzip", ["-l", wDocPath], { encoding: "utf8" });
    const docXml = spawnSync("unzip", ["-p", wDocPath, "word/document.xml"], { encoding: "utf8" });
    const xmlText = String(docXml.stdout || "");
    console.log("  word export:", JSON.stringify({ name: wFile.name, size: wFile.buf.length, xmlLen: xmlText.length, hasTable: /<w:tbl>/.test(xmlText), hasColor: /D92D20/i.test(xmlText), hasText: xmlText.indexOf("ROUNDTRIP-01") >= 0, media: String(unzipList.stdout || "").indexOf("word/media/image") >= 0 }));
    assert(wFile.name === DOC_TITLE + ".docx", "Word 导出文件名正确：" + wFile.name);
    assert(wFile.buf.slice(0, 2).toString() === "PK" && wFile.buf.length > 2000, "Word 导出为合法 docx");
    assert(xmlText.indexOf("ROUNDTRIP-01") >= 0 && xmlText.indexOf("组合样式目标") >= 0, "Word 导出正文包含回环最新内容");
    assert(/<w:tbl>/.test(xmlText) && /D92D20/i.test(xmlText), "Word 导出保留表格与文字颜色");
    assert(String(unzipList.stdout || "").indexOf("word/media/image") >= 0, "Word 导出内嵌正文图片");
    await b.evaluate(`(() => { window.__dl.length = 0; window.__blobs.clear(); return true; })()`);
    await openMore(`[data-rrd-export-pdf="${DOC_ID}"]`);
    const pDl = await b.waitDownload(/\.pdf$/, "导出 PDF 回环后", 90000);
    const pFile = await b.readDownload(pDl);
    const pdfLatin = pFile.buf.toString("latin1");
    const pageCount = (pdfLatin.match(/\/Type\s*\/Page[^s]/g) || []).length;
    console.log("  pdf export:", JSON.stringify({ name: pFile.name, size: pFile.buf.length, head: pFile.buf.slice(0, 5).toString(), pages: pageCount }));
    assert(pFile.name === DOC_TITLE + ".pdf" && pFile.buf.slice(0, 5).toString() === "%PDF-" && pageCount >= 1, "PDF 导出合法且至少一页");
    /* H5 特殊字符标题导出文件名安全替换 */
    const specialTitle = 'E2Ebc1 特殊/标题:导出?"<>|*测试';
    await api.req("PUT", `/api/req-docs/${DOC_ID}/title?workspace=${WS}`, { title: specialTitle });
    await reloadDoc(specialTitle);
    await b.evaluate(`(() => { window.__dl.length = 0; window.__blobs.clear(); return true; })()`);
    await openMore(`[data-rrd-export-md="${DOC_ID}"]`);
    const spDl = await b.waitDownload(/\.md$/, "特殊标题导出", 30000);
    const expectName = specialTitle.replace(/[\\/:*?"<>|]/g, "_") + ".md";
    console.log("  special title export:", JSON.stringify({ name: spDl.name, expect: expectName }));
    assert(spDl.name === expectName && spDl.name.indexOf("/") < 0 && spDl.name.indexOf(":") < 0, "特殊字符标题导出文件名被安全替换：" + spDl.name);
    await api.req("PUT", `/api/req-docs/${DOC_ID}/title?workspace=${WS}`, { title: DOC_TITLE });
    await reloadDoc();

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
