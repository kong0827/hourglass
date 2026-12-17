/* P1/P2 文档流程深度回归（隔离栈 8091/8090，E2Ews01，账号 e2eowner）
   A 相关附件：阅读页上传/缩略图/下载字节比对/删除
   B 评论链路：带附件评论、带附件回复、编辑、表情回应、解决/重新打开、转工作项（空间级文档选项目）
   C Markdown live 保存冲突（409）、本机草稿保留、加载最新内容恢复
   D 导入导出：Word/PDF/Markdown 导出；Markdown/Word/TXT 导入预览确认与取消；Markdown 拒绝 .xlsx
   E 存量表格 P2-7：xlsx 往返保真（公式/样式/合并/冻结/列宽行高/多表）、公式引擎计算、插件齐全、
     阅读渲染、导出 xlsx、编辑页原生查找、冲突保存、新建文档导入 xlsx
   F 响应式与暗色截图
   运行前需 8091 预览 + 8090 后端在线；脚本自建并清理自己的数据。 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.E2E_BASE || "http://127.0.0.1:8091/hourglass").replace(/\/+$/, "");
const API_BASE = process.env.E2E_API_BASE || "http://127.0.0.1:8090/hourglass";
const WS = "E2Ews01";
const OWNER = "e2eowner";
const OWNER_ID = "Ue2eowner01";
const PASS = process.env.E2E_PASS || "hourglassdemo";
const FLOW_ID = "E2Ep1flow01";
const FLOW_TITLE = "E2Ep1 流程样张";
const HTML_ID = "E2Ep1html01";
const HTML_TITLE = "E2Ep1 富文样张";
const LEGACY_UNIVER_ID = "Dmxlkzelyeb61fjpo";
const LEGACY_UNIVER_TITLE = "E2E所见即所得-粘贴图片";
const IMP_ID = "E2Ep1imp01";
const IMP_TITLE = "E2Ep1 导入样张";
const SHEET_ID = "E2Ep1sheet02";
const SHEET_TITLE = "E2Ep1 表格能力样张";
const REQ_ID = "E2Ep1req01";
const REQ_NAME = "E2Ep1流程项目";
const NEWDOC_TITLE = "E2Ep1Excel导入样张";
const FLOW_MARK = "FLOW-MARK-731";
const CONFLICT_MARK = "他人改动标记-CONFLICT-409";
const ATT_DIR = process.env.ATTACH_DIR || "/tmp/hg-doc-p1p2-attachments";

const MYSQL = ["/usr/local/mysql/bin/mysql", "--no-defaults", "-h", "127.0.0.1", "-P", "3307",
  "-u", "hourglass", "-phourglass123", "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
function mysql(q){
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
}
const sqlEsc = s => String(s).replace(/\\/g, "\\\\").replace(/'/g, "''");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const unzipList = f => spawnSync("unzip", ["-l", f], { encoding: "utf8" }).stdout || "";
const unzipEntry = (f, n) => spawnSync("unzip", ["-p", f, n], { encoding: "utf8" }).stdout || "";

function makeApi(origin, user, pass){
  const cookies = new Map();
  const cookieHeader = () => Array.from(cookies.entries()).map(([k, v]) => k + "=" + v).join("; ");
  const xsrf = () => decodeURIComponent(cookies.get("XSRF-TOKEN") || "");
  async function req(method, p, body, opts = {}){
    const headers = Object.assign({ "Accept": "application/json" }, opts.headers || {});
    if(cookies.size) headers["Cookie"] = cookieHeader();
    if(method !== "GET") headers["X-XSRF-TOKEN"] = xsrf();
    let payload;
    if(body != null){
      if(opts.form){ headers["Content-Type"] = "application/x-www-form-urlencoded"; payload = body; }
      else { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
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
    if(json && json.code !== 0 && json.code !== undefined){
      throw new Error((opts.label || (method + " " + p)) + " 失败：" + (json.message || text.slice(0, 120)));
    }
    return json && json.data !== undefined ? json.data : json;
  }
  async function login(){
    await req("GET", "/api/health");
    return req("POST", "/api/auth/login",
      "username=" + encodeURIComponent(user) + "&password=" + encodeURIComponent(pass),
      { form: true, label: "登录 " + user });
  }
  return { req, login };
}

const flowMd = [
  "# 流程样张标题",
  "",
  "第一段：用于验证评论、回复、附件与导入导出的文档正文。" + FLOW_MARK,
  "",
  "## 操作步骤",
  "",
  "1. 上传附件并下载核对",
  "2. 发表评论并附带图片",
  ""
].join("\n");

const impMd = "# 导入目标\n\n原始正文待替换。\n";
const legacyHtml = '<h1>富文标题</h1><p><span style="color:#c0362c">红色文字</span> 与 <strong>加粗</strong></p><table><tbody><tr><td>字段</td><td>说明</td></tr></tbody></table>';

const sheetSnap = {
  id: "wb-e2ep1sheet02", sheetOrder: ["s1", "s2"], name: "表格能力样张", appVersion: "1.3.0", locale: "zhCN",
  styles: {
    s1: { bl: 1, fs: 12, bg: { rgb: "#EAF3FF" }, ht: 2, bd: { b: { s: 1, cl: { rgb: "#333333" } } } },
    s2: { cl: { rgb: "#C0362C" } },
    s3: { n: { pattern: "0.00" } }
  },
  sheets: {
    s1: {
      id: "s1", name: "Sheet1", rowCount: 100, columnCount: 30, defaultRowHeight: 24, defaultColumnWidth: 88,
      cellData: {
        "0": { "0": { v: "项目", s: "s1" }, "1": { v: "数量", s: "s1" }, "2": { v: "小计", s: "s1" } },
        "1": { "0": { v: "苹果", s: "s2" }, "1": { v: 3 }, "2": { f: "=B2*2", v: 6, s: "s3" } },
        "2": { "0": { v: "香蕉" }, "1": { v: 4 }, "2": { f: "=B3*2", v: 8, s: "s3" } },
        "3": { "0": { v: "合计" }, "1": { f: "=SUM(B2:B3)", v: 7 }, "2": { f: "=SUM(C2:C3)", v: 14 } },
        "5": { "0": { v: "合并区域" } }
      },
      mergeData: [{ startRow: 5, startColumn: 0, endRow: 5, endColumn: 1 }],
      rowData: { "0": { h: 32 } },
      columnData: { "0": { w: 160 }, "1": { w: 100 }, "2": { w: 120 } },
      freeze: { xSplit: 1, ySplit: 1, startRow: 1, startColumn: 1 },
      tabColor: "", hidden: 0, zoomRatio: 1, scrollTop: 0, scrollLeft: 0,
      showGridlines: 1, rowHeader: { width: 46, hidden: 0 }, columnHeader: { height: 20, hidden: 0 }, rightToLeft: 0
    },
    s2: {
      id: "s2", name: "数据页", rowCount: 100, columnCount: 20, defaultRowHeight: 24, defaultColumnWidth: 88,
      cellData: { "0": { "0": { v: "第二页内容" }, "1": { v: 42 } } },
      mergeData: [], rowData: {}, columnData: {},
      freeze: { xSplit: 0, ySplit: 0, startRow: 0, startColumn: 0 },
      tabColor: "", hidden: 0, zoomRatio: 1, scrollTop: 0, scrollLeft: 0,
      showGridlines: 1, rowHeader: { width: 46, hidden: 0 }, columnHeader: { height: 20, hidden: 0 }, rightToLeft: 0
    }
  },
  resources: [],
  calculationSettings: { iterativeCalculation: false, maxIterations: 100, maxChange: 0.001 }
};

function docIdsForCleanup(){
  const extra = mysql(`SELECT id FROM requirement_doc WHERE workspace_id='${WS}' AND title LIKE 'E2Ep1%'`)
    .split("\n").map(s => s.trim()).filter(Boolean);
  return Array.from(new Set([FLOW_ID, IMP_ID, SHEET_ID, ...extra]));
}
function wipeFixtures(){
  const docs = docIdsForCleanup();
  const docIn = docs.map(id => `'${id}'`).join(",");
  const cmtIds = mysql(`SELECT id FROM req_doc_comment WHERE doc_id IN (${docIn})`).split("\n").map(s => s.trim()).filter(Boolean);
  const attRows = mysql(`SELECT id, stored_name FROM attachment WHERE (target_kind='doc' AND target_id IN (${docIn}))
    ${cmtIds.length ? `OR (target_kind='doc_comment' AND target_id IN (${cmtIds.map(id => `'${id}'`).join(",")}))` : ""}`)
    .split("\n").filter(Boolean);
  const stored = [];
  for(const row of attRows){
    const parts = row.split("\t");
    if(parts[1]) stored.push(parts[1]);
  }
  const attIds = attRows.map(r => r.split("\t")[0]).filter(Boolean);
  if(attIds.length) mysql(`DELETE FROM attachment WHERE id IN (${attIds.map(id => `'${id}'`).join(",")})`);
  for(const name of stored){
    try{ fs.rmSync(path.join(ATT_DIR, name), { force: true }); }catch(e){ /* 忽略 */ }
  }
  if(cmtIds.length){
    mysql(`DELETE FROM work_activity WHERE entity_id IN (${cmtIds.map(id => `'${id}'`).join(",")})`);
  }
  mysql(`DELETE FROM work_activity WHERE entity_id IN (${docIn})`);
  mysql(`DELETE FROM task WHERE req_doc_id IN (${docIn}) OR req_id='${REQ_ID}'`);
  mysql(`DELETE FROM req_doc_comment WHERE doc_id IN (${docIn})`);
  mysql(`DELETE FROM requirement_doc_history WHERE doc_id IN (${docIn})`);
  mysql(`DELETE FROM doc_visibility_member WHERE doc_id IN (${docIn})`);
  mysql(`DELETE FROM requirement_doc WHERE id IN (${docIn})`);
  mysql(`DELETE FROM requirement WHERE id='${REQ_ID}'`);
}
function seedFixtures(){
  mysql(`INSERT INTO requirement (id, workspace_id, name, description, status, release_check_policy, case_review_enabled, owner_user_id, sort_order)
    VALUES ('${REQ_ID}', '${WS}', '${REQ_NAME}', 'P1P2 回归临时项目', 'active', 'standard', 0, '${OWNER_ID}', 97)`);
  mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
      status, published_at, visibility, owner, owner_user_id)
      VALUES ('${FLOW_ID}', '${WS}', NULL, '${sqlEsc(FLOW_TITLE)}', 'other', '${sqlEsc(flowMd)}', 'markdown',
      'P1P2 流程样张', 'active', NOW(), 'team', '${OWNER}', '${OWNER_ID}')`);
  mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
      status, published_at, visibility, owner, owner_user_id)
      VALUES ('${IMP_ID}', '${WS}', NULL, '${sqlEsc(IMP_TITLE)}', 'other', '${sqlEsc(impMd)}', 'markdown',
      'P1P2 导入样张', 'active', NOW(), 'team', '${OWNER}', '${OWNER_ID}')`);
  mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
      status, published_at, visibility, owner, owner_user_id)
      VALUES ('${HTML_ID}', '${WS}', NULL, '${sqlEsc(HTML_TITLE)}', 'other', '${sqlEsc(legacyHtml)}', 'html',
      'P1P2 存量富文样张', 'active', NOW(), 'team', '${OWNER}', '${OWNER_ID}')`);
  mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, sheet_content, format, content_brief,
      status, published_at, visibility, owner, owner_user_id)
      VALUES ('${SHEET_ID}', '${WS}', NULL, '${sqlEsc(SHEET_TITLE)}', 'other', '${sqlEsc(JSON.stringify(sheetSnap))}', 'sheet',
      'P1P2 表格能力样张', 'active', NOW(), 'team', '${OWNER}', '${OWNER_ID}')`);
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
    this.port = Number(process.env.E2E_PORT || 9492) + (Browser.seq++);
    this.tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-p1p2-flow-" + name + "-"));
    this.proc = spawn(findChrome(), [
      "--headless=new", "--remote-debugging-port=" + this.port, "--user-data-dir=" + this.tmp,
      "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
    ], { stdio: "ignore" });
    this.errors = [];
    this.netErrors = [];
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
    const target = await this.send("Target.createTarget", { url: "about:blank" });
    const attached = await this.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
    this.sid = attached.sessionId;
    for(const d of ["Page", "Runtime", "Log", "Network", "DOM"]) await this.send(`${d}.enable`, {}, this.sid);
    try{ await this.send("Network.setBypassServiceWorker", { bypass: true }, this.sid); }catch(e){}
    return this;
  }
  onMessage(raw){
    let msg; try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(msg.id && this.pending.has(msg.id)){
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }else if(msg.method === "Network.responseReceived"){
      const r = msg.params.response || {};
      if(r.status >= 400 && String(r.url).indexOf("favicon") === -1 &&
        String(r.url).indexOf("/api/attachments/Amxlkzg9rdrb4xr2l/") === -1 &&
        !(r.status === 409 && /\/api\/req-docs\/(E2Ep1flow01|E2Ep1sheet02)(\?|$)/.test(String(r.url))))
        this.netErrors.push(r.status + " " + r.url);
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
      await sleep(150);
    }
    throw new Error("等待超时：" + label + "（最后：" + JSON.stringify(last) + "）");
  }
  async sleep(ms){ await new Promise(r => setTimeout(r, ms)); }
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
        : ext === ".xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : ext === ".docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        : ext === ".md" ? "text/markdown" : "text/plain";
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
  async waitToast(re, label, timeout = 15000){
    const src = re.toString();
    const text = await this.waitFor(`(() => {
      const rx = ${src};
      const el = Array.from(document.querySelectorAll(".toast")).find(n => rx.test(n.textContent || ""));
      return el ? el.textContent : "";
    })()`, label || ("toast " + re), timeout).catch(() => "");
    return text;
  }
  async installDownloadHook(){
    await this.evaluate(`(() => {
      if(window.__dlHook) return true;
      window.__dlHook = true;
      window.__dl = [];
      window.__blobs = new Map();
      const origCreate = URL.createObjectURL.bind(URL);
      const origRevoke = URL.revokeObjectURL.bind(URL);
      URL.createObjectURL = function(blob){
        const u = origCreate(blob);
        window.__blobs.set(u, blob);
        return u;
      };
      URL.revokeObjectURL = function(u){
        try{ origRevoke(u); }catch(e){}
      };
      const origClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function(){
        if(this.download && window.__blobs.has(this.href)){
          window.__dl.push({ name: this.download, key: this.href });
          return;
        }
        return origClick.apply(this, arguments);
      };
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
    await this.evaluate(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded ? true : import("./js/views/board.js").then(m => { m.loadReqs(); return true; }))`);
    await this.waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)} && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)} && rt.reqsLoaded; })`, "应用初始化", 25000);
    await this.sleep(900);
    await this.installDownloadHook();
  }
  async reloadApp(){
    await this.call("Page.navigate", { url: BASE + "/" });
    await this.waitFor(`import("./js/core/state.js").then(({rt}) => !!rt.currentUser && !!rt.currentWs)`, "应用重载", 25000);
    await this.evaluate(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded ? true : import("./js/views/board.js").then(m => { m.loadReqs(); return true; }))`);
    await this.waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentUser && !!rt.currentWs && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded; })`, "应用重载", 25000);
    await this.evaluate(`(() => {
      Object.keys(localStorage).filter(k => k.indexOf("hg.docInlineDraft:") === 0).forEach(k => localStorage.removeItem(k));
      return true;
    })()`);
    await this.sleep(700);
    await this.installDownloadHook();
  }
  async ensureDocsView(){
    const view = await this.evaluate(`document.body.dataset.view || ""`);
    if(view !== "requirements"){
      await this.evaluate(`import("./js/core/router.js").then(m => m.showView("requirements")); true`);
      await this.waitFor(`document.body.dataset.view === "requirements"`, "文档视图", 15000);
      await this.sleep(400);
    }
  }
  async openDoc(id, title){
    await this.evaluate(`import("./js/views/requirements.js").then(m => m.openReqDocSection(${JSON.stringify(id)}, -1)); true`);
    await this.waitFor(`(() => { const t = document.querySelector(".rrd-title-text");
      const i = document.getElementById("rrdLiveTitle");
      return (t && t.textContent === ${JSON.stringify(title)}) || (i && i.value === ${JSON.stringify(title)}); })()`, "打开文档 " + title, 30000);
    await this.waitFor(`!!document.getElementById("reqDocReaderBody")`, "正文容器");
    await this.sleep(700);
  }
  async openMore(){
    const hidden = await this.evaluate(`(() => { const m = document.getElementById("rrdMoreMenu"); return !m || m.hidden; })()`);
    if(hidden){
      await this.click("[data-rrd-more]");
      await this.waitFor(`(() => { const m = document.getElementById("rrdMoreMenu"); return !!m && !m.hidden; })()`, "更多菜单", 5000);
    }
  }
  async ensureCommentsOpen(){
    const hidden = await this.evaluate(`(() => { const el = document.getElementById("rrdComments"); return !el || el.hidden; })()`);
    if(hidden){
      await this.click("#rrdCommentsBtn");
      await this.waitFor(`(() => { const el = document.getElementById("rrdComments"); return !!el && !el.hidden; })()`, "评论侧栏", 8000);
    }
    await this.waitFor(`!!document.getElementById("rrdCommentList") && !!document.getElementById("rrdCommentInput")`, "评论表单");
    await this.sleep(400);
  }
  stop(){ try{ this.proc.kill("SIGTERM"); }catch(e){} }
}
Browser.seq = 0;

let failed = 0;
const assert = (cond, msg) => { if(!cond){ failed++; console.log("  FAIL " + msg); } else console.log("  PASS " + msg); };
const work = fs.mkdtempSync(path.join(os.tmpdir(), "hg-p1p2-flow-files-"));
const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const files = {
  png: path.join(work, "p1p2-flows.png"),
  pdf: path.join(work, "p1p2-flows.pdf"),
  replyTxt: path.join(work, "p1p2-reply.txt"),
  importMd: path.join(work, "p1p2-import.md"),
  importTxt: path.join(work, "p1p2-import.txt"),
  xlsx: path.join(work, "p1p2-import.xlsx"),
  exportDocx: path.join(work, "p1p2-export.docx"),
  exportPdf: path.join(work, "p1p2-export.pdf"),
  exportXlsx: path.join(work, "p1p2-export.xlsx")
};

let browser = null;
try{
  wipeFixtures();
  seedFixtures();
  fs.writeFileSync(files.png, Buffer.from(PNG_B64, "base64"));
  fs.writeFileSync(files.pdf, "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n");
  fs.writeFileSync(files.replyTxt, "回复附件内容 TEXT-REPLY-318\n");
  fs.writeFileSync(files.importMd, "# 导入的新标题\n\nIMPORT-MARK-9527 导入后的正文段落。\n\n- 列表项一\n- 列表项二\n");
  fs.writeFileSync(files.importTxt, "纯文本导入标记 TXT-MARK-4411\n第二行内容\n");

  console.log("P1/P2 文档流程深度回归\n  前端：" + BASE + "\n  接口：" + API_BASE);
  const apiOwner = makeApi(API_BASE, OWNER, PASS);
  await apiOwner.login();
  assert(true, "e2eowner 登录成功");

  browser = await new Browser("flows").start();
  await browser.login(OWNER, PASS);

  /* ==================== A 相关附件 ==================== */
  console.log("\n[A] 相关附件：上传 / 缩略图 / 下载字节 / 删除");
  await browser.openDoc(FLOW_ID, FLOW_TITLE);
  await browser.evaluate(`(() => { const el = document.getElementById("rrdRel"); if(el) el.scrollIntoView({ block: "center" }); return true; })()`);
  let relLoaded = await browser.waitFor(`(() => { const el = document.getElementById("rrdRel"); return !!el && el.dataset.docId === ${JSON.stringify(FLOW_ID)}; })()`, "关联区加载", 8000).catch(() => false);
  if(!relLoaded){
    await browser.evaluate(`(() => { const el = document.querySelector("#rrdRel [data-rrd-rel-retry]"); if(el) el.click(); return true; })()`);
    relLoaded = await browser.waitFor(`(() => { const el = document.getElementById("rrdRel"); return !!el && el.dataset.docId === ${JSON.stringify(FLOW_ID)}; })()`, "关联区重试加载", 8000).catch(() => false);
  }
  assert(relLoaded, "阅读页关联区（需求/工作项/附件/引用）按滚动加载");
  await browser.waitFor(`document.getElementById("rrdRelAtts").textContent.indexOf("暂无附件") >= 0`, "附件空态", 8000);
  assert(true, "无附件时展示「暂无附件」空态");
  await browser.setFile("#rrdRelAttFile", [files.png, files.pdf]);
  await browser.waitFor(`document.querySelectorAll("#rrdRelAtts .att-chip").length === 2`, "上传两个附件", 15000);
  const relToast = await browser.waitToast(/已上传 2 个附件|附件上传成功/, "附件上传提示");
  assert(relToast.length > 0, "上传附件有成功提示：" + relToast.trim());
  const echoA = await browser.evaluate(`Array.from(document.querySelectorAll(".toast .tmsg")).map(n => n.textContent).filter(t => t.indexOf("刚被") >= 0)`);
  assert(echoA.length === 0, "上传附件不会回落自己的「文档刚被修改」提示" + (echoA.length ? "：" + JSON.stringify(echoA) : ""));
  const attNames = await browser.evaluate(`Array.from(document.querySelectorAll("#rrdRelAtts .att-chip-name")).map(n => n.textContent)`);
  assert(attNames.includes("p1p2-flows.png") && attNames.includes("p1p2-flows.pdf"), "附件列表出现图片与 PDF：" + JSON.stringify(attNames));
  const attCount = Number(mysql(`SELECT COUNT(*) FROM attachment WHERE target_kind='doc' AND target_id='${FLOW_ID}'`));
  assert(attCount === 2, "附件落库 2 条");
  const thumbOk = await browser.waitFor(`(() => { const img = document.querySelector("#rrdRelAtts .att-chip.is-img img.att-chip-thumb"); return !!img && img.complete && img.naturalWidth > 0; })()`, "图片附件缩略图", 8000).catch(() => false);
  assert(thumbOk, "图片附件缩略图正常加载");
  const dlInfo = await browser.evaluate(`(async () => {
    const chips = Array.from(document.querySelectorAll("#rrdRelAtts .att-chip"));
    const out = {};
    for(const chip of chips){
      const name = chip.querySelector(".att-chip-name").textContent;
      const href = chip.querySelector(".att-chip-main").href;
      const res = await fetch(href, { credentials: "same-origin" });
      const buf = new Uint8Array(await res.arrayBuffer());
      let bin = ""; const chunk = 0x8000;
      for(let i = 0; i < buf.length; i += chunk) bin += String.fromCharCode.apply(null, buf.subarray(i, i + chunk));
      out[name] = { status: res.status, size: buf.length, b64: btoa(bin) };
    }
    return out;
  })()`);
  const pngOrig = Buffer.from(PNG_B64, "base64");
  assert(dlInfo["p1p2-flows.png"] && dlInfo["p1p2-flows.png"].status === 200 &&
    Buffer.from(dlInfo["p1p2-flows.png"].b64, "base64").equals(pngOrig), "图片附件下载字节与原文件一致");
  assert(dlInfo["p1p2-flows.pdf"] && dlInfo["p1p2-flows.pdf"].status === 200 &&
    Buffer.from(dlInfo["p1p2-flows.pdf"].b64, "base64").equals(fs.readFileSync(files.pdf)), "PDF 附件下载字节与原文件一致");
  /* 删除 PDF（确认弹窗） */
  await browser.evaluate(`(() => {
    const chip = Array.from(document.querySelectorAll("#rrdRelAtts .att-chip")).find(c => c.querySelector(".att-chip-name").textContent === "p1p2-flows.pdf");
    const btn = chip && chip.querySelector("[data-att-del]");
    if(btn) btn.click();
    return !!btn;
  })()`);
  await browser.waitFor(`document.getElementById("dlgConfirm") && document.getElementById("dlgConfirm").classList.contains("open")`, "删除确认弹窗", 5000);
  const confirmTitle = await browser.evaluate(`document.getElementById("dlgConfirmTitle").textContent`);
  assert(confirmTitle === "删除附件", "删除附件先弹确认（" + confirmTitle + "）");
  await browser.click("#dlgConfirmOk");
  await browser.waitFor(`document.querySelectorAll("#rrdRelAtts .att-chip").length === 1`, "删除后附件列表剩 1 个", 10000);
  const attCountAfter = Number(mysql(`SELECT COUNT(*) FROM attachment WHERE target_kind='doc' AND target_id='${FLOW_ID}'`));
  assert(attCountAfter === 1 && mysql(`SELECT filename FROM attachment WHERE target_kind='doc' AND target_id='${FLOW_ID}'`) === "p1p2-flows.png",
    "删除后仅保留 png 附件（库 1 条）");
  await browser.shot("rel-atts");

  /* ==================== A2 存量富文/在线文档就地编辑 ==================== */
  console.log("\n[A2] 存量富文与在线文档就地编辑入口/退出不受影响");
  for(const [id, title, mark] of [[HTML_ID, HTML_TITLE, "富文标题"], [LEGACY_UNIVER_ID, LEGACY_UNIVER_TITLE, ""]]){
    await browser.openDoc(id, title);
    const readState = await browser.evaluate(`(() => {
      const b = document.getElementById("reqDocReaderBody");
      const t = document.querySelector("#reqDocReader .rrd-title-text");
      return { title: t ? t.textContent : "", text: b ? (b.innerText || "") : "" };
    })()`);
    assert(readState.title === title && (!mark || readState.text.indexOf(mark) >= 0), "存量" + (mark ? "富文" : "Univer") + "阅读正常（" + title + "）");
    await browser.click("#reqDocReader [data-rrd-edit-inline]");
    await browser.waitFor(`(() => {
      const ti = document.querySelector("#reqDocReader .rrd-inline-title");
      const b = document.getElementById("reqDocReaderBody");
      return !!ti && ti.value === ${JSON.stringify(title)} && !!b && b.classList.contains("rrd-editcanvas")
        && (b.querySelector(".rrd-inline-mount.is-ready canvas") || b.querySelector(".rrd-inline-mount.is-ready .univer-render-canvas"));
    })()`, "存量文档进入就地编辑（" + title + "）", 40000);
    assert(true, "存量" + (mark ? "富文" : "Univer") + "文档可进入就地编辑器");
    await browser.click('[data-rrd-inline="done"]');
    await browser.waitFor(`!document.querySelector("#reqDocReader .rrd-inline-title")
      && !!document.getElementById("reqDocReaderBody") && !document.getElementById("reqDocReaderBody").classList.contains("rrd-editcanvas")`,
    "存量文档编辑完成回到阅读（" + title + "）", 20000);
    const backState = await browser.evaluate(`(() => { const b = document.getElementById("reqDocReaderBody"); return b ? (b.innerText || "") : ""; })()`);
    assert(backState.length > 0 && (!mark || backState.indexOf(mark) >= 0), "退出编辑后存量正文与阅读面正常");
  }

  /* ==================== B 评论链路 ==================== */
  console.log("\n[B] 评论 / 回复 / 附件 / 编辑 / 表情 / 解决 / 转工作项");
  await browser.openDoc(FLOW_ID, FLOW_TITLE);
  await browser.ensureCommentsOpen();
  const cmtTitle0 = await browser.evaluate(`document.getElementById("rrdCommentsTitle").textContent`);
  assert(/^评论（0）$/.test(cmtTitle0) || /^评论/.test(cmtTitle0), "评论侧栏已打开（" + cmtTitle0 + "）");
  await browser.setValue("#rrdCommentInput", "流程评论：检查图片与文档附件。");
  await browser.setFile("#rrdCommentFileInput", [files.png, files.pdf]);
  await browser.waitFor(`document.querySelectorAll("#rrdCommentFiles .comment-attach-chip").length === 2`, "评论待上传附件 2 个", 8000);
  assert(true, "评论输入区支持预先挂载 2 个附件");
  await browser.click("#rrdCommentSend");
  await browser.waitFor(`(() => { const list = document.getElementById("rrdCommentList"); return !!list && list.textContent.indexOf("流程评论：检查图片与文档附件。") >= 0; })()`, "评论出现在列表", 15000);
  const cmtToast = await browser.waitToast(/评论已发表/, "评论发表提示");
  assert(cmtToast.length > 0, "发表评论提示：" + cmtToast.trim());
  const echoB = await browser.evaluate(`Array.from(document.querySelectorAll(".toast .tmsg")).map(n => n.textContent).filter(t => t.indexOf("刚被") >= 0)`);
  assert(echoB.length === 0, "发表评论与评论附件不会回落自己的「文档刚被修改」提示" + (echoB.length ? "：" + JSON.stringify(echoB) : ""));
  const commentId = mysql(`SELECT id FROM req_doc_comment WHERE doc_id='${FLOW_ID}' AND content='流程评论：检查图片与文档附件。' AND parent_id IS NULL`);
  assert(!!commentId, "评论已落库（id=" + commentId + "）");
  await browser.waitFor(`!!document.querySelector('.reqdoc-comment-item[data-rrd-comment-id="${commentId}"]')`, "评论卡片", 10000);
  const cmtAtt = await browser.waitFor(`(() => {
    const card = document.querySelector('.reqdoc-comment-item[data-rrd-comment-id="${commentId}"]');
    if(!card) return false;
    return card.querySelectorAll(".dem-comment-img").length === 1 && card.querySelectorAll(".dem-comment-att").length === 1;
  })()`, "评论附件渲染", 10000).catch(() => false);
  assert(cmtAtt, "评论卡片展示 1 张图片 + 1 个文档附件");
  const cmtImgOk = await browser.waitFor(`(() => {
    const img = document.querySelector('.reqdoc-comment-item[data-rrd-comment-id="${commentId}"] .dem-comment-img img');
    return !!img && img.complete && img.naturalWidth > 0;
  })()`, "评论图片缩略图", 8000).catch(() => false);
  assert(cmtImgOk, "评论图片缩略图正常加载");
  const cmtAttCount = Number(mysql(`SELECT COUNT(*) FROM attachment WHERE target_kind='doc_comment' AND target_id='${commentId}'`));
  assert(cmtAttCount === 2, "评论附件落库 2 条");
  const inputCleared = await browser.evaluate(`(() => document.getElementById("rrdCommentInput").value === "" && document.getElementById("rrdCommentFiles").hidden)()`);
  assert(inputCleared, "发表后输入框与待上传附件清空");

  /* 回复 + 附件 */
  await browser.click(`[data-rrd-reply-comment="${commentId}"]`);
  await browser.waitFor(`!!document.getElementById("rrdcReplyInput")`, "回复输入框", 8000);
  await browser.setValue("#rrdcReplyInput", "流程回复：已确认附件可下载。");
  await browser.setFile("#rrdReplyFileInput", [files.replyTxt]);
  await browser.waitFor(`document.querySelectorAll("#rrdReplyFiles .comment-attach-chip").length === 1`, "回复待上传附件", 8000);
  await browser.click("[data-rrd-reply-send]");
  await browser.waitFor(`(() => { const list = document.getElementById("rrdCommentList"); return list && list.textContent.indexOf("流程回复：已确认附件可下载。") >= 0; })()`, "回复出现在列表", 15000);
  const replyId = mysql(`SELECT id FROM req_doc_comment WHERE doc_id='${FLOW_ID}' AND parent_id='${commentId}' AND content='流程回复：已确认附件可下载。'`);
  assert(!!replyId, "回复已落库并挂在主评论下（id=" + replyId + "）");
  const replyAtt = await browser.waitFor(`(() => {
    const card = document.querySelector('.reqdoc-comment-item.is-reply[data-rrd-comment-id="${replyId}"]');
    return !!card && card.querySelector(".dem-comment-att").textContent.indexOf("p1p2-reply.txt") >= 0;
  })()`, "回复附件渲染", 10000).catch(() => false);
  assert(replyAtt, "回复卡片展示文本附件 p1p2-reply.txt");
  const replyAttCount = Number(mysql(`SELECT COUNT(*) FROM attachment WHERE target_kind='doc_comment' AND target_id='${replyId}'`));
  assert(replyAttCount === 1, "回复附件落库 1 条");

  /* 编辑评论 */
  await browser.click(`[data-rrd-cmenu="${commentId}"]`);
  await browser.waitFor(`(() => { const m = document.getElementById("rrdcMenu-${commentId}"); return !!m && !m.hidden; })()`, "评论更多菜单", 5000);
  await browser.click(`[data-rrd-edit-comment="${commentId}"]`);
  await browser.waitFor(`!!document.getElementById("rrdcEditInput")`, "评论编辑框", 5000);
  const editVal0 = await browser.evaluate(`document.getElementById("rrdcEditInput").value`);
  assert(editVal0 === "流程评论：检查图片与文档附件。", "编辑框带入原评论内容");
  await browser.setValue("#rrdcEditInput", "流程评论（已编辑）：检查图片与文档附件。");
  await browser.click(`[data-rrd-edit-save="${commentId}"]`);
  await browser.waitFor(`(() => { const list = document.getElementById("rrdCommentList"); return !!list && list.textContent.indexOf("流程评论（已编辑）：检查图片与文档附件。") >= 0; })()`, "编辑后评论", 10000);
  const editedRow = mysql(`SELECT content, IF(edited_at IS NULL, 0, 1) FROM req_doc_comment WHERE id='${commentId}'`).split("\t");
  assert(editedRow[0] === "流程评论（已编辑）：检查图片与文档附件。" && editedRow[1] === "1", "评论编辑落库并记录 edited_at");
  const editedUi = await browser.waitFor(`(() => {
    const card = document.querySelector('.reqdoc-comment-item[data-rrd-comment-id="${commentId}"]');
    return !!card && card.textContent.indexOf("已编辑") >= 0;
  })()`, "已编辑标记", 5000).catch(() => false);
  assert(editedUi, "评论卡片显示「已编辑」");

  /* 表情回应：添加 → 取消 → 再添加 */
  await browser.click(`[data-rrd-react-add="${commentId}"]`);
  await browser.waitFor(`(() => { const s = document.getElementById("rrdcShelf-${commentId}"); return !!s && !s.hidden; })()`, "表情面板", 5000);
  await browser.click(`#rrdcShelf-${commentId} [data-rrd-react-emoji="👍"]`);
  const mineOk = await browser.waitFor(`(() => {
    const card = document.querySelector('.reqdoc-comment-item[data-rrd-comment-id="${commentId}"]');
    const chip = card && card.querySelector('.rrdc-react.is-mine[data-rrd-react-emoji="👍"]');
    return !!chip && chip.textContent.indexOf("1") >= 0;
  })()`, "👍 回应已选", 10000).catch(() => false);
  assert(mineOk, "添加表情回应 👍 后显示计数 1 且标记为我");
  const reactDb = mysql(`SELECT reactions FROM req_doc_comment WHERE id='${commentId}'`);
  assert(reactDb && reactDb.indexOf("👍") >= 0, "表情回应已落库");
  await browser.click('.reqdoc-comment-item[data-rrd-comment-id="' + commentId + '"] .rrdc-react.is-mine[data-rrd-react-emoji="👍"]');
  const offOk = await browser.waitFor(`(() => {
    const card = document.querySelector('.reqdoc-comment-item[data-rrd-comment-id="${commentId}"]');
    return !!card && !card.querySelector(".rrdc-react.is-mine");
  })()`, "取消 👍 回应", 10000).catch(() => false);
  assert(offOk, "再次点击取消表情回应");
  await browser.click(`[data-rrd-react-add="${commentId}"]`);
  await browser.waitFor(`(() => { const s = document.getElementById("rrdcShelf-${commentId}"); return !!s && !s.hidden; })()`, "表情面板再次展开", 5000);
  await browser.click(`#rrdcShelf-${commentId} [data-rrd-react-emoji="👍"]`);
  await browser.waitFor(`(() => {
    const card = document.querySelector('.reqdoc-comment-item[data-rrd-comment-id="${commentId}"]');
    return !!card && !!card.querySelector('.rrdc-react.is-mine');
  })()`, "👍 回应恢复", 10000);

  /* 解决 / 重新打开 */
  await browser.click(`[data-rrd-resolve-comment="${commentId}"][data-resolved="0"]`);
  const resolveToast = await browser.waitToast(/已标记为解决/, "解决提示");
  assert(resolveToast.indexOf("已标记为解决") >= 0, "点击解决后提示：" + resolveToast.trim());
  const resolvedVal = mysql(`SELECT IF(resolved_at IS NULL, 0, 1) FROM req_doc_comment WHERE id='${commentId}'`);
  assert(resolvedVal === "1", "解决状态已落库 resolved_at");
  await browser.click('[data-rrd-cfilter="all"]');
  const resolvedUi = await browser.waitFor(`(() => {
    const card = document.querySelector('.reqdoc-comment-item[data-rrd-comment-id="${commentId}"]');
    return !!card && card.classList.contains("is-resolved") && !!card.querySelector('.reqdoc-resolved-badge');
  })()`, "已解决态展示", 8000).catch(() => false);
  assert(resolvedUi, "「全部」筛选下卡片显示已解决徽标");
  await browser.click(`[data-rrd-resolve-comment="${commentId}"][data-resolved="1"]`);
  const reopenToast = await browser.waitToast(/已重新打开/, "重新打开提示");
  assert(reopenToast.indexOf("已重新打开") >= 0, "点击重新打开后提示：" + reopenToast.trim());
  assert(mysql(`SELECT IF(resolved_at IS NULL, 1, 0) FROM req_doc_comment WHERE id='${commentId}'`) === "1", "重新打开后 resolved_at 清空");
  await browser.click('[data-rrd-cfilter="unresolved"]');

  /* 转工作项（文档无归属项目 → 选择项目弹窗） */
  await browser.click(`[data-rrd-totask-comment="${commentId}"]`);
  await browser.waitFor(`!!document.getElementById("rrdTaskProject")`, "转工作项选项目弹窗", 8000);
  const projOptions = await browser.evaluate(`Array.from(document.querySelectorAll("#rrdTaskProject option")).map(o => o.value)`);
  assert(projOptions.includes(REQ_ID), "项目下拉包含可写项目 " + REQ_ID);
  await browser.evaluate(`(() => {
    const sel = document.getElementById("rrdTaskProject");
    sel.value = ${JSON.stringify(REQ_ID)};
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    const form = sel.closest("form");
    form.requestSubmit ? form.requestSubmit() : form.querySelector('button[type="submit"]').click();
    return true;
  })()`);
  const taskToast = await browser.waitToast(/已创建工作项/, "转工作项提示", 15000);
  assert(taskToast.indexOf("已创建工作项") >= 0, "转工作项成功提示：" + taskToast.trim());
  const taskId = mysql(`SELECT IFNULL(task_id, '') FROM req_doc_comment WHERE id='${commentId}'`);
  assert(!!taskId, "评论已关联新工作项 taskId=" + taskId);
  const taskRow = mysql(`SELECT title, req_id, req_doc_id, IF(description LIKE '%流程评论（已编辑）%', 1, 0), IF(description LIKE '%来源：文档%', 1, 0) FROM task WHERE id='${taskId}'`).split("\t");
  assert(taskRow[1] === REQ_ID && taskRow[2] === FLOW_ID && taskRow[3] === "1" && taskRow[4] === "1",
    "工作项归属所选项目与来源文档，描述含评论与来源：" + JSON.stringify(taskRow));
  const taskChipUi = await browser.waitFor(`(() => {
    const card = document.querySelector('.reqdoc-comment-item[data-rrd-comment-id="${commentId}"]');
    return !!card && !!card.querySelector(".reqdoc-comment-tasklink") && !card.querySelector('[data-rrd-totask-comment]');
  })()`, "已转工作项徽标", 10000).catch(() => false);
  assert(taskChipUi, "评论卡片显示「已转工作项」并隐藏转工作项按钮");
  await browser.shot("comments");

  /* ==================== C Markdown live 保存冲突 ==================== */
  console.log("\n[C] Markdown live 保存冲突（409）与本机草稿保护");
  await browser.reloadApp();
  await browser.openDoc(FLOW_ID, FLOW_TITLE);
  await browser.waitFor(`!!document.getElementById("rrdLiveTitle") && !!document.querySelector("#reqDocReaderBody .vditor-wysiwyg .vditor-reset")`, "live 编辑面就绪", 20000);
  await browser.setValue("#rrdLiveTitle", FLOW_TITLE + "-本机冲突改动");
  await browser.waitFor(`(() => { const s = document.getElementById("rrdInlineState"); return !!s && (s.classList.contains("is-dirty") || s.textContent.indexOf("待保存") >= 0); })()`, "标脏", 5000);
  mysql(`UPDATE requirement_doc SET updated_at = DATE_ADD(updated_at, INTERVAL 2 MINUTE),
    content = CONCAT(content, '\\n\\n${CONFLICT_MARK}\\n') WHERE id='${FLOW_ID}'`);
  await browser.waitFor(`(() => { const s = document.getElementById("rrdInlineState"); return !!s && s.classList.contains("is-bad") && s.textContent.indexOf("有他人修改") >= 0; })()`, "保存冲突状态", 12000);
  const conflictState = await browser.evaluate(`document.getElementById("rrdInlineState").textContent`);
  assert(conflictState.indexOf("有他人修改") >= 0, "自动保存返回 409 后状态条提示：" + conflictState.trim());
  const conflictToast = await browser.waitToast(/保存冲突：文档已被他人修改/, "冲突提示", 5000);
  assert(conflictToast.indexOf("保存冲突") >= 0, "冲突 toast 提示：" + conflictToast.trim());
  const localTitle = await browser.evaluate(`document.getElementById("rrdLiveTitle").value`);
  assert(localTitle === FLOW_TITLE + "-本机冲突改动", "冲突时不静默覆盖本机标题内容");
  const draftSaved = await browser.evaluate(`Object.keys(localStorage).some(k => k.indexOf("hg.docInlineDraft:") === 0)`);
  assert(draftSaved, "冲突时本机草稿写入 localStorage");
  await browser.click("[data-rrd-inline-latest]");
  await browser.waitFor(`document.getElementById("dlgConfirm") && document.getElementById("dlgConfirm").classList.contains("open")`, "加载最新确认弹窗", 5000);
  await browser.click("#dlgConfirmOk");
  await browser.waitFor(`(() => { const i = document.getElementById("rrdLiveTitle"); return !!i && i.value === ${JSON.stringify(FLOW_TITLE)}; })()`, "恢复服务端标题", 15000);
  await browser.waitFor(`(() => { const b = document.getElementById("reqDocReaderBody"); return !!b && b.innerText.indexOf(${JSON.stringify(CONFLICT_MARK)}) >= 0; })()`, "恢复服务端正文", 15000);
  const afterConflict = await browser.evaluate(`(() => {
    const s = document.getElementById("rrdInlineState");
    const draft = Object.keys(localStorage).some(k => k.indexOf("hg.docInlineDraft:") === 0);
    return { state: s ? s.textContent : "", bad: !!(s && s.classList.contains("is-bad")), draft };
  })()`);
  console.log("  after conflict=" + JSON.stringify(afterConflict));
  assert(!afterConflict.bad && !afterConflict.draft, "加载最新后冲突态清除且本机草稿删除");
  assert(mysql(`SELECT IF(content LIKE '%${CONFLICT_MARK}%', 1, 0) FROM requirement_doc WHERE id='${FLOW_ID}'`) === "1" &&
    mysql(`SELECT title FROM requirement_doc WHERE id='${FLOW_ID}'`) === FLOW_TITLE, "服务端内容未被本机旧版本覆盖");
  await browser.shot("conflict-recovered");

  /* ==================== D 导入导出 ==================== */
  console.log("\n[D] 阅读页导出 Word / PDF / Markdown 与导入预览");
  /* 导出 Word */
  await browser.openMore();
  await browser.click(`[data-rrd-export-word="${FLOW_ID}"]`);
  const dlDocx = await browser.waitDownload(/\.docx$/, "导出 Word .docx", 45000);
  const docxToast = await browser.waitToast(/已导出.*\.docx/, "Word 导出提示", 20000);
  assert(docxToast.indexOf(".docx") >= 0, "导出 Word 提示：" + docxToast.trim());
  const docxData = await browser.readDownload(dlDocx);
  fs.writeFileSync(files.exportDocx, docxData.buf);
  assert(docxData.buf.slice(0, 2).toString() === "PK" && docxData.buf.length > 1000, "Word 导出为有效 docx（" + docxData.buf.length + " 字节）");
  const docXml = unzipEntry(files.exportDocx, "word/document.xml");
  assert(docXml.indexOf(FLOW_MARK) >= 0 && docXml.indexOf("流程样张标题") >= 0, "docx 正文包含 Markdown 标题与标记文本");
  /* 导出 PDF */
  await browser.openMore();
  await browser.click(`[data-rrd-export-pdf="${FLOW_ID}"]`);
  const dlPdf = await browser.waitDownload(/\.pdf$/, "导出 PDF", 45000);
  const pdfToast = await browser.waitToast(/已导出.*\.pdf/, "PDF 导出提示", 20000);
  assert(pdfToast.indexOf(".pdf") >= 0, "导出 PDF 提示：" + pdfToast.trim());
  const pdfData = await browser.readDownload(dlPdf);
  fs.writeFileSync(files.exportPdf, pdfData.buf);
  assert(pdfData.buf.slice(0, 5).toString() === "%PDF-" && pdfData.buf.length > 800, "PDF 导出文件头 %PDF-（" + pdfData.buf.length + " 字节）");
  /* 导出 Markdown */
  await browser.openMore();
  await browser.click(`[data-rrd-export="${FLOW_ID}"]`);
  const dlMd = await browser.waitDownload(/\.md$/, "导出 Markdown", 15000);
  const mdData = await browser.readDownload(dlMd);
  const mdText = mdData.buf.toString("utf8");
  assert(mdText.indexOf(FLOW_MARK) >= 0 && mdText.indexOf("流程样张标题") >= 0 && mdText.indexOf(CONFLICT_MARK) >= 0,
    "Markdown 导出内容包含标题、正文与最新他人改动");
  const mdToast = await browser.waitToast(/已导出.*\.md/, "Markdown 导出提示", 8000);
  assert(mdToast.indexOf(".md") >= 0, "导出 Markdown 提示：" + mdToast.trim());

  /* 导入 Markdown（先取消再确认） */
  await browser.openDoc(IMP_ID, IMP_TITLE);
  await browser.waitFor(`!!document.getElementById("rrdLiveTitle") && document.getElementById("rrdLiveTitle").value === ${JSON.stringify(IMP_TITLE)}`, "导入样张 live 就绪", 20000);
  await browser.openMore();
  await browser.click('[data-rrd-act="import"]');
  await browser.setFile("#reqDocImportFile", [files.importMd]);
  await browser.waitFor(`document.getElementById("dlgDocImportPreview") && document.getElementById("dlgDocImportPreview").classList.contains("open")`, "导入预览弹窗", 10000);
  const metaMd = await browser.evaluate(`document.getElementById("docImportPreviewMeta").textContent`);
  assert(metaMd.indexOf("Markdown") >= 0 && metaMd.indexOf("p1p2-import.md") >= 0, "Markdown 导入预览元信息：" + metaMd);
  const previewHtml = await browser.evaluate(`document.getElementById("docImportPreviewFrame").getAttribute("srcdoc") || ""`);
  assert(previewHtml.indexOf("IMPORT-MARK-9527") >= 0 && previewHtml.indexOf("导入的新标题") >= 0, "预览 iframe 显示导入内容");
  await browser.shot("import-preview");
  await browser.click("#dlgDocImportPreviewCancel");
  await browser.waitFor(`!document.getElementById("dlgDocImportPreview").classList.contains("open")`, "预览取消关闭", 5000);
  await browser.sleep(400);
  const afterCancel = await browser.evaluate(`document.getElementById("reqDocReaderBody").innerText`);
  assert(afterCancel.indexOf("IMPORT-MARK-9527") === -1 && afterCancel.indexOf("原始正文待替换") >= 0, "取消导入不改变正文");
  assert(mysql(`SELECT IF(content LIKE '%IMPORT-MARK-9527%', 1, 0) FROM requirement_doc WHERE id='${IMP_ID}'`) === "0", "取消导入不落库");
  /* 再次打开并确认 */
  await browser.click('[data-rrd-act="import"]');
  await browser.setFile("#reqDocImportFile", [files.importMd]);
  await browser.waitFor(`document.getElementById("dlgDocImportPreview").classList.contains("open") && document.getElementById("docImportPreviewMeta").textContent.indexOf("Markdown") >= 0`, "Markdown 预览再次出现", 10000);
  await browser.click("#dlgDocImportPreviewOk");
  await browser.waitFor(`(() => { const b = document.getElementById("reqDocReaderBody"); return !!b && b.innerText.indexOf("IMPORT-MARK-9527") >= 0; })()`, "导入内容进入正文", 12000);
  const importToast = await browser.waitToast(/已导入.*正文已替换/, "导入提示", 8000);
  assert(importToast.indexOf("p1p2-import.md") >= 0, "导入成功提示：" + importToast.trim());
  await browser.waitFor(`(() => { const h = document.querySelector("#reqDocReaderBody h1"); return !!h && h.textContent.indexOf("导入的新标题") >= 0; })()`, "导入标题渲染", 5000);
  let impPersisted = false;
  for(let i = 0; i < 40 && !impPersisted; i++){
    await browser.sleep(300);
    impPersisted = mysql(`SELECT IF(content LIKE '%IMPORT-MARK-9527%', 1, 0) FROM requirement_doc WHERE id='${IMP_ID}'`) === "1";
  }
  assert(impPersisted, "Markdown 导入内容自动保存落库");

  /* 把导出的 docx 再导入（Word → 富文本 → Markdown 落库） */
  await browser.openMore();
  await browser.click('[data-rrd-act="import"]');
  await browser.setFile("#reqDocImportFile", [files.exportDocx]);
  await browser.waitFor(`document.getElementById("dlgDocImportPreview").classList.contains("open") && /Word/.test(document.getElementById("docImportPreviewMeta").textContent)`, "Word 导入预览", 20000);
  const metaWord = await browser.evaluate(`document.getElementById("docImportPreviewMeta").textContent`);
  assert(metaWord.indexOf("Word") >= 0 && metaWord.indexOf("p1p2-export.docx") >= 0, "Word 导入预览元信息：" + metaWord);
  await browser.click("#dlgDocImportPreviewOk");
  await browser.waitFor(`(() => { const b = document.getElementById("reqDocReaderBody"); return !!b && b.innerText.indexOf(${JSON.stringify(FLOW_MARK)}) >= 0; })()`, "Word 导入内容进入正文", 15000);
  let wordPersisted = false;
  for(let i = 0; i < 50 && !wordPersisted; i++){
    await browser.sleep(300);
    wordPersisted = mysql(`SELECT IF(content LIKE '%${FLOW_MARK}%' AND content NOT LIKE '%IMPORT-MARK-9527%', 1, 0) FROM requirement_doc WHERE id='${IMP_ID}'`) === "1";
  }
  assert(wordPersisted, "导出的 docx 回导后自动保存落库（整篇替换）");

  /* TXT 导入 */
  await browser.openMore();
  await browser.click('[data-rrd-act="import"]');
  await browser.setFile("#reqDocImportFile", [files.importTxt]);
  await browser.waitFor(`document.getElementById("dlgDocImportPreview").classList.contains("open") && document.getElementById("docImportPreviewMeta").textContent.indexOf("纯文本") >= 0`, "TXT 导入预览", 10000);
  await browser.click("#dlgDocImportPreviewOk");
  await browser.waitFor(`(() => { const b = document.getElementById("reqDocReaderBody"); return !!b && b.innerText.indexOf("TXT-MARK-4411") >= 0; })()`, "TXT 导入正文", 12000);
  let txtPersisted = false;
  for(let i = 0; i < 50 && !txtPersisted; i++){
    await browser.sleep(300);
    txtPersisted = mysql(`SELECT IF(content LIKE '%TXT-MARK-4411%', 1, 0) FROM requirement_doc WHERE id='${IMP_ID}'`) === "1";
  }
  assert(txtPersisted, "纯文本导入内容落库");

  /* ==================== E 表格 P2-7 ==================== */
  console.log("\n[E] 存量表格 P2-7：xlsx 保真 / 公式 / 插件 / 阅读 / 导出 / 查找 / 冲突 / 新建导入");
  const rt = await browser.evaluate(`(async () => {
    const X = await import("./js/core/xlsx-fidelity.js");
    const T = await import("./js/lib/snapshot-text.js");
    const snap = ${JSON.stringify(sheetSnap)};
    const out = await X.snapshotToExcel(snap);
    const bytes = out instanceof ArrayBuffer ? new Uint8Array(out) : new Uint8Array(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength));
    const back = await X.excelToSnapshot(bytes.buffer);
    const bs = back.snapshot;
    const s1 = bs.sheets[bs.sheetOrder[0]];
    const s2 = bs.sheets[bs.sheetOrder[1]];
    const getCell = (ss, r, c) => {
      const row = (ss.cellData || {})[r] !== undefined ? ss.cellData[r] : ((ss.cellData || {})[String(r)] || {});
      return row[c] !== undefined ? row[c] : row[String(c)];
    };
    const styleOf = (cell) => cell && cell.s ? (typeof cell.s === "object" ? cell.s : bs.styles[cell.s]) : null;
    let bin = ""; const chunk = 0x8000;
    for(let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return {
      b64: btoa(bin), size: bytes.length, truncated: !!back.truncated,
      sheetCount: bs.sheetOrder.length, sheetNames: bs.sheetOrder.map(id => bs.sheets[id].name),
      c2: getCell(s1, 1, 2), b4: getCell(s1, 3, 1), c4: getCell(s1, 3, 2),
      a1: getCell(s1, 0, 0), a1Style: styleOf(getCell(s1, 0, 0)),
      a2Style: styleOf(getCell(s1, 1, 0)), c2Style: styleOf(getCell(s1, 1, 2)),
      merges: s1.mergeData, freeze: s1.freeze, col0: s1.columnData[0] || s1.columnData["0"],
      row0: s1.rowData[0] || s1.rowData["0"], cell2: getCell(s2, 0, 1),
      html: T.sheetSnapshotToHtml(bs), text: T.sheetSnapshotText(bs)
    };
  })()`);
  fs.writeFileSync(files.xlsx, Buffer.from(rt.b64, "base64"));
  console.log("  roundtrip size=" + rt.size + " sheets=" + JSON.stringify(rt.sheetNames) + " c2=" + JSON.stringify(rt.c2) + " c4=" + JSON.stringify(rt.c4) + " freeze=" + JSON.stringify(rt.freeze));
  assert(rt.size > 1000 && !rt.truncated && rt.sheetCount === 2 && rt.sheetNames[0] === "Sheet1" && rt.sheetNames[1] === "数据页",
    "快照 → xlsx → 快照保留 2 个工作表及名称");
  assert(rt.c2 && rt.c2.f === "=B2*2" && Number(rt.c2.v) === 6, "公式 =B2*2 及结果 6 往返保留");
  assert(rt.b4 && rt.b4.f === "=SUM(B2:B3)" && Number(rt.b4.v) === 7 && rt.c4 && rt.c4.f === "=SUM(C2:C3)" && Number(rt.c4.v) === 14,
    "SUM 公式与计算结果往返保留");
  assert(rt.a1 && rt.a1.v === "项目" && rt.a1Style && rt.a1Style.bl === 1 && rt.a1Style.bg && /eaf3ff/i.test(rt.a1Style.bg.rgb || "") && rt.a1Style.ht === 2,
    "表头样式（加粗/底色/居中）往返保留");
  const a1Bd = rt.a1Style && rt.a1Style.bd && rt.a1Style.bd.b;
  assert(!!a1Bd && a1Bd.s === 1, "边框样式往返保留");
  assert(rt.a2Style && rt.a2Style.cl && /c0362c/i.test(rt.a2Style.cl.rgb || "") &&
    rt.c2Style && rt.c2Style.n && rt.c2Style.n.pattern === "0.00", "字体颜色与数字格式往返保留");
  assert(rt.merges && rt.merges.length === 1 && rt.merges[0].startRow === 5 && rt.merges[0].endRow === 5 &&
    rt.merges[0].startColumn === 0 && rt.merges[0].endColumn === 1, "合并区域 A6:B6 往返保留");
  assert(rt.freeze && rt.freeze.xSplit === 1 && rt.freeze.ySplit === 1, "冻结首行首列往返保留");
  assert(rt.col0 && Math.abs(Number(rt.col0.w) - 160) <= 2 && rt.row0 && Math.abs(Number(rt.row0.h) - 32) <= 1,
    "列宽 160 与行高 32 往返保留（col=" + JSON.stringify(rt.col0) + ", row=" + JSON.stringify(rt.row0) + "）");
  assert(rt.cell2 && Number(rt.cell2.v) === 42, "第二工作表单元格往返保留");
  assert(rt.html.indexOf('class="sheet-doc-table"') >= 0 && rt.html.indexOf("苹果") >= 0 && /colspan="2"/.test(rt.html) &&
    rt.text.indexOf("数据页") >= 0 && rt.text.indexOf("合并区域") >= 0, "表格文本/HTML 导出包含数据、表头与合并");

  /* 公式引擎 + 全套插件：用无结果值的公式快照挂载工作簿，强制重算 */
  const calc = await browser.evaluate(`(async () => {
    const S = await import("./js/core/sheet-editor.js");
    const base = ${JSON.stringify(sheetSnap)};
    const snap = JSON.parse(JSON.stringify(base));
    delete snap.sheets.s1.cellData["1"]["2"].v;
    delete snap.sheets.s1.cellData["2"]["2"].v;
    delete snap.sheets.s1.cellData["3"]["1"].v;
    delete snap.sheets.s1.cellData["3"]["2"].v;
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:0;top:0;width:900px;height:600px;opacity:0;pointer-events:none;z-index:-1";
    document.body.appendChild(host);
    let view = null, err = "";
    try{ view = await S.openSheetView({ container: host, snapshot: snap, readOnly: false }); }
    catch(e){ err = e && e.message ? e.message : String(e); }
    const getCell = (ss, r, c) => {
      const row = (ss.cellData || {})[r] !== undefined ? ss.cellData[r] : ((ss.cellData || {})[String(r)] || {});
      return row[c] !== undefined ? row[c] : row[String(c)];
    };
    let cells = {}, text = "";
    if(view){
      for(let i = 0; i < 24; i++){
        await new Promise(r => setTimeout(r, 250));
        try{
          const sv = view.getSnapshot();
          const ss = sv.sheets[sv.sheetOrder[0]];
          cells = { c2: getCell(ss, 1, 2), c3: getCell(ss, 2, 2), b4: getCell(ss, 3, 1), c4: getCell(ss, 3, 2) };
          text = view.getText ? view.getText() : "";
          if(cells.c2 && Number(cells.c2.v) === 6 && cells.c4 && Number(cells.c4.v) === 14) break;
        }catch(e){ err = err || (e && e.message); }
      }
      try{ view.dispose(); }catch(e){}
    }
    host.remove();
    const gl = {};
    ["UniverSheetsFormula","UniverSheetsFormulaUi","UniverSheetsFilter","UniverSheetsFilterUi","UniverSheetsSort","UniverSheetsSortUi",
      "UniverSheetsConditionalFormatting","UniverSheetsConditionalFormattingUi","UniverDataValidation","UniverSheetsDataValidation",
      "UniverSheetsDataValidationUi","UniverSheetsHyperLink","UniverFindReplace","UniverSheetsFindReplace","UniverSheetsDrawing",
      "UniverSheetsDrawingUi","UniverSheetsNumfmt"].forEach(k => { gl[k] = !!window[k]; });
    return { err, cells, text, gl };
  })()`);
  console.log("  calc cells=" + JSON.stringify(calc.cells) + " text=" + JSON.stringify(String(calc.text).slice(0, 120)) + " err=" + calc.err);
  assert(!calc.err && calc.cells.c2 && Number(calc.cells.c2.v) === 6 && calc.cells.c3 && Number(calc.cells.c3.v) === 8 &&
    calc.cells.b4 && Number(calc.cells.b4.v) === 7 && calc.cells.c4 && Number(calc.cells.c4.v) === 14,
    "Univer 公式引擎可用：四则/SUM 公式在无缓存值时重算正确（6/8/7/14）");
  const missingPlugins = Object.keys(calc.gl).filter(k => !calc.gl[k]);
  assert(missingPlugins.length === 0, "表格基础能力插件齐全（公式/格式/筛选/排序/条件格式/数据校验/链接/查找/单元格图）" + (missingPlugins.length ? " 缺：" + missingPlugins.join(",") : ""));

  /* 阅读页渲染 + 导出 xlsx */
  await browser.openDoc(SHEET_ID, SHEET_TITLE);
  const sheetMounted = await browser.waitFor(`(() => {
    const b = document.getElementById("reqDocReaderBody");
    return !!b && b.classList.contains("rrd-sheet") && !!b.querySelector("canvas") && !!b.querySelector(".univer-sheet-host.univer-sheet-readonly");
  })()`, "表格阅读渲染", 45000).catch(() => false);
  assert(sheetMounted, "存量表格阅读页只读工作簿挂载成功");
  await browser.sleep(700);
  await browser.shot("sheet-reader");
  await browser.openMore();
  await browser.click(`[data-rrd-export="${SHEET_ID}"]`);
  const dlXlsx = await browser.waitDownload(/\.xlsx$/, "导出 Excel xlsx", 30000);
  const xlsxToast = await browser.waitToast(/已导出.*\.xlsx/, "Excel 导出提示", 15000);
  assert(xlsxToast.indexOf(".xlsx") >= 0, "导出 Excel 提示：" + xlsxToast.trim());
  const xlsxData = await browser.readDownload(dlXlsx);
  fs.writeFileSync(files.exportXlsx, xlsxData.buf);
  const xlist = unzipList(files.exportXlsx);
  assert(xlsxData.buf.slice(0, 2).toString() === "PK" && /xl\/workbook\.xml/.test(xlist) && /xl\/worksheets\/sheet1\.xml/.test(xlist) && /xl\/styles\.xml/.test(xlist),
    "导出的 xlsx 结构完整（workbook/worksheets/styles）");
  const sheet1Xml = unzipEntry(files.exportXlsx, "xl/worksheets/sheet1.xml");
  const sharedXml = unzipEntry(files.exportXlsx, "xl/sharedStrings.xml");
  const wbXml = unzipEntry(files.exportXlsx, "xl/workbook.xml");
  assert(sheet1Xml.indexOf("<f>B2*2</f>") >= 0 && sheet1Xml.indexOf("<f>SUM(B2:B3)</f>") >= 0 && sheet1Xml.indexOf("<f>SUM(C2:C3)</f>") >= 0,
    "导出 xlsx 保留公式节点");
  assert(/mergeCell[^>]*ref="A6:B6"/.test(sheet1Xml), "导出 xlsx 保留合并区域 A6:B6");
  assert(/<pane[^>]*ySplit="1"/.test(sheet1Xml) && /<pane[^>]*xSplit="1"/.test(sheet1Xml), "导出 xlsx 保留冻结窗格");
  assert(/<cols>/.test(sheet1Xml) && /width=/.test(sheet1Xml) && /<row[^>]*ht="24"/.test(sheet1Xml), "导出 xlsx 保留列宽与行高");
  assert(sharedXml.indexOf("苹果") >= 0 && sharedXml.indexOf("项目") >= 0 && wbXml.indexOf("数据页") >= 0, "导出 xlsx 保留中文单元格与第二工作表");

  /* 编辑页：原生查找 + 冲突保存 */
  await browser.click(`[data-rrd-edit="${SHEET_ID}"]`);
  await browser.waitFor(`!document.getElementById("reqDocEditPage").hidden`, "进入表格编辑页", 15000);
  await browser.waitFor(`!!document.querySelector('#reqDocSheetBody [data-u-comp="workbench-layout"]')`, "表格编辑画布", 35000);
  await browser.sleep(800);
  const titleInEdit = await browser.evaluate(`document.getElementById("reqDocTitle").value`);
  assert(titleInEdit === SHEET_TITLE, "编辑页标题=" + titleInEdit);
  await browser.evaluate(`(() => {
    const box = document.getElementById("reqDocSheetBody");
    const t = box.querySelector("canvas") || box.querySelector('[data-u-comp="workbench-layout"]') || box;
    t.dispatchEvent(new KeyboardEvent("keydown", { key: "f", ctrlKey: true, bubbles: true, cancelable: true }));
    return true;
  })()`);
  const nativeFind = await browser.waitFor(`!!document.querySelector('[data-u-comp="find-replace-dialog"]')`, "表格原生查找面板", 8000).catch(() => false);
  const appFind = await browser.evaluate(`(() => { const b = document.getElementById("reqFindBar"); return !!b && !b.hidden; })()`);
  assert(nativeFind && !appFind, "表格编辑页 Ctrl+F 打开 Univer 原生查找面板且不出现应用内查找条");
  await browser.evaluate(`(() => {
    const btn = Array.from(document.querySelectorAll('[data-u-comp="find-replace-dialog"] button')).find(b => /关闭|cancel|Cancel/i.test(b.textContent || ""));
    if(btn) btn.click();
    return true;
  })()`);
  /* 冲突保存：服务端版本前进后手动保存应 409 且不覆盖 */
  mysql(`UPDATE requirement_doc SET updated_at = DATE_ADD(updated_at, INTERVAL 2 MINUTE), title='${sqlEsc(SHEET_TITLE)}-服务端' WHERE id='${SHEET_ID}'`);
  await browser.click("#reqDocSave");
  const sheetConflictToast = await browser.waitToast(/保存冲突：文档已被他人修改/, "表格保存冲突", 12000);
  assert(sheetConflictToast.indexOf("保存冲突") >= 0, "表格编辑页冲突保存提示：" + sheetConflictToast.trim());
  const serverTitle = mysql(`SELECT title FROM requirement_doc WHERE id='${SHEET_ID}'`);
  assert(serverTitle === SHEET_TITLE + "-服务端", "冲突时服务端标题未被旧版本覆盖");
  await browser.reloadApp();
  mysql(`UPDATE requirement_doc SET title='${sqlEsc(SHEET_TITLE)}' WHERE id='${SHEET_ID}'`);

  /* 新建文档导入 xlsx */
  await browser.ensureDocsView();
  await browser.click("#reqDocNew");
  await browser.waitFor(`document.getElementById("dlgNewReqDoc") && document.getElementById("dlgNewReqDoc").classList.contains("open")`, "新建文档弹窗", 8000);
  await browser.click('#newReqDocSource [data-docsrc="file"]');
  await browser.waitFor(`!document.getElementById("newReqDocFileBody").hidden`, "导入文件来源", 5000);
  await browser.setValue("#newReqDocTitle", NEWDOC_TITLE);
  await browser.setFile("#newReqDocFile", [files.xlsx]);
  await browser.waitFor(`(() => { const p = document.getElementById("newReqDocPreview"); const m = document.getElementById("newReqDocPreviewMeta");
    return !!p && !p.hidden && !!m && /Excel/.test(m.textContent) && /个工作表/.test(m.textContent); })()`, "Excel 解析预览", 20000);
  const newMeta = await browser.evaluate(`document.getElementById("newReqDocPreviewMeta").textContent`);
  assert(newMeta.indexOf("Excel") >= 0 && newMeta.indexOf("2 个工作表") >= 0, "新建导入预览元信息：" + newMeta);
  const newPrevHtml = await browser.evaluate(`document.getElementById("newReqDocPreviewFrame").getAttribute("srcdoc") || ""`);
  assert(newPrevHtml.indexOf("苹果") >= 0 && newPrevHtml.indexOf("合并区域") >= 0, "新建导入预览包含单元格与合并内容");
  await browser.shot("newdoc-xlsx-preview");
  await browser.click("#dlgNewReqDocCreateOnly");
  await browser.waitFor(`!document.getElementById("dlgNewReqDoc").classList.contains("open")`, "新建导入关闭弹窗", 8000);
  let newRow = "";
  for(let i = 0; i < 40 && !newRow; i++){
    await browser.sleep(250);
    newRow = mysql(`SELECT id, format, IF(sheet_content LIKE '%SUM(B2:B3)%', 1, 0), IF(sheet_content LIKE '%合并区域%', 1, 0) FROM requirement_doc WHERE workspace_id='${WS}' AND title='${sqlEsc(NEWDOC_TITLE)}' ORDER BY created_at DESC LIMIT 1`);
  }
  const nr = newRow.split("\t");
  assert(!!nr[0] && nr[1] === "sheet" && nr[2] === "1" && nr[3] === "1", "xlsx 新建导入落库为表格文档且保留公式/合并：" + nr.join(","));
  await browser.reloadApp();
  if(nr[0]){
    await browser.openDoc(nr[0], NEWDOC_TITLE);
    const newSheetOk = await browser.waitFor(`(() => {
      const b = document.getElementById("reqDocReaderBody");
      return !!b && b.classList.contains("rrd-sheet") && !!b.querySelector("canvas");
    })()`, "导入表格阅读渲染", 30000).catch(() => false);
    assert(newSheetOk, "新建导入的表格文档可在阅读页渲染");
  }

  /* ==================== F 响应式 / 暗色截图 ==================== */
  console.log("\n[F] 响应式与暗色界面截图");
  await browser.openDoc(FLOW_ID, FLOW_TITLE);
  await browser.ensureCommentsOpen();
  await browser.shot("flow-1440");
  await browser.evaluate(`document.documentElement.setAttribute("data-theme", "dark"); true`);
  await browser.sleep(400);
  await browser.shot("flow-dark");
  await browser.evaluate(`document.documentElement.removeAttribute("data-theme"); true`);
  await browser.call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await browser.sleep(700);
  await browser.shot("flow-390");
  const narrow = await browser.evaluate(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })`);
  console.log("  narrow=" + JSON.stringify(narrow));
  assert(narrow.sw <= narrow.iw + 2, "390 宽度下页面无横向溢出（" + narrow.sw + "/" + narrow.iw + "）");
  await browser.call("Emulation.clearDeviceMetricsOverride");

  console.log("\n异常：" + (browser.errors.length ? JSON.stringify(browser.errors.slice(0, 5)) : "无"));
  assert(browser.errors.length === 0, "页面无 JS 异常");
  assert(browser.netErrors.length === 0, "无 4xx/5xx 资源请求" + (browser.netErrors.length ? "：" + JSON.stringify(browser.netErrors.slice(0, 4)) : ""));
  console.log("\n结果：" + (failed ? failed + " 项失败" : "全部通过"));
}catch(e){
  failed++;
  console.log("\n中断：" + e.message);
  if(browser) console.log("  页面异常：" + JSON.stringify(browser.errors.slice(0, 5)) + " 网络：" + JSON.stringify(browser.netErrors.slice(0, 5)));
}finally{
  if(browser){ try{ await browser.shot("fail"); }catch(e){} browser.stop(); }
  try{ wipeFixtures(); }catch(e){ console.log("清理失败：" + e.message); }
  try{ fs.rmSync(work, { recursive: true, force: true }); }catch(e){}
  process.exit(failed ? 1 : 0);
}
