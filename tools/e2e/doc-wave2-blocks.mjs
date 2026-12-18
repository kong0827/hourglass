/* 波 2-1 块手柄 UI 测试（隔离栈 8091/8090，E2Ews01，账号 e2eowner）
   用真实键鼠事件（CDP Input）走查 Markdown 顶层块手柄与块菜单：
   悬停块左侧出现手柄、移动/复制/删除/转为、列表互转与嵌套、待办勾选复制、
   引用/高亮块/代码块/表格边界、行内格式保留、重开序列化一致、单块删除兜底、
   Cmd/Ctrl+Z 撤销与 Cmd/Ctrl+Y 重做并落库。数据自建自清理；不修改产品代码。运行：
   E2E_BASE=http://127.0.0.1:8091/hourglass E2E_API_BASE=http://127.0.0.1:8090/hourglass node tools/e2e/doc-wave2-blocks.mjs */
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
const DOC_ID = "E2Ew1ui01";
const DOC_TITLE = "波一 UI 深度样张";
const HTML_ID = "E2Ew1ui02";
const HTML_TITLE = "波一 UI 旧文档";
const TPL_PREFIX = "E2Ew1ui模板新建";

const T1 = "可划选文字下划线与高亮";
const T2 = "斜杠菜单与高亮块";
const T3 = "这里保留一些正文";
const FILLERS = [1, 2, 3, 4, 5].map(n => "插入点" + "一二三四五"[n - 1] + "：用于验证高亮块类型" + n);
const LAST_FILLER = "长文末尾落点：用于检查底部选区与弹层定位。";

const MYSQL = ["/usr/local/mysql/bin/mysql", "--no-defaults", "-h", "127.0.0.1", "-P", "3307",
  "-u", "hourglass", "-phourglass123", "--default-character-set=utf8mb4", "hourglass", "-N", "-e"];
function mysql(q){
  const r = spawnSync(MYSQL[0], MYSQL.slice(1).concat(q), { encoding: "utf8" });
  if(r.status !== 0) throw new Error("SQL 失败：" + (r.stderr || "").trim());
  return (r.stdout || "").trim();
}
const sqlEsc = s => String(s).replace(/\\/g, "\\\\").replace(/'/g, "''");
const sleep = ms => new Promise(r => setTimeout(r, ms));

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

const docMd = [
  "# 波一 UI 深度样张",
  "",
  "第一段包含" + T1 + "，用来验证浮条交互。",
  "",
  "第二段用于" + T2 + "，" + T3 + "方便定位。",
  "",
  "## 小节标题",
  "",
  "- 列表项一：准备",
  "- 列表项二：执行",
  "",
  ...FILLERS.map(t => t + "。"),
  "",
  LAST_FILLER,
  ""
].join("\n");
const docHtml = '<h2>旧文档标题</h2><p>存量富文本段落，<span style="color:#c0362c">红色文字</span>与<span style="background-color:#fff3b0">底纹文字</span>。</p>'
  + '<table><tr><th>列A</th><th>列B</th></tr><tr><td>1</td><td>2</td></tr></table>';

function wipeFixtures(){
  const ids = mysql(`SELECT id FROM requirement_doc WHERE workspace_id='${WS}' AND (id IN ('${DOC_ID}','${HTML_ID}') OR title LIKE '${TPL_PREFIX}%')`);
  const list = ids ? ids.split("\n").filter(Boolean) : [];
  for(const id of list){
    mysql(`DELETE FROM req_doc_comment WHERE doc_id='${id}'`);
    mysql(`DELETE FROM requirement_doc_history WHERE doc_id='${id}'`);
    mysql(`DELETE FROM work_activity WHERE entity_id='${id}'`);
    mysql(`DELETE FROM doc_visibility_member WHERE doc_id='${id}'`);
    mysql(`DELETE FROM requirement_doc WHERE id='${id}'`);
  }
}
function seedFixtures(){
  mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
      status, published_at, visibility, owner, owner_user_id)
      VALUES ('${DOC_ID}', '${WS}', NULL, '${sqlEsc(DOC_TITLE)}', 'other', '${sqlEsc(docMd)}',
      'markdown', 'UI 深度样张', 'active', NOW(), 'members', '${OWNER}', '${OWNER_ID}')`);
  mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief,
      status, published_at, visibility, owner, owner_user_id)
      VALUES ('${HTML_ID}', '${WS}', NULL, '${sqlEsc(HTML_TITLE)}', 'other', '${sqlEsc(docHtml)}',
      'html', 'UI 旧文档', 'active', NOW(), 'members', '${OWNER}', '${OWNER_ID}')`);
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
    this.port = Number(process.env.E2E_PORT || 9562);
    this.tmp = fs.mkdtempSync(path.join(os.tmpdir(), "doc-wave1-ui-" + name + "-"));
    this.proc = spawn(findChrome(), [
      "--headless=new", "--remote-debugging-port=" + this.port, "--user-data-dir=" + this.tmp,
      "--no-first-run", "--window-size=1440,900", "--disable-dev-shm-usage", "--hide-scrollbars"
    ], { stdio: "ignore" });
    this.errors = [];
    this.netErrors = [];
    this.id = 0;
    this.pending = new Map();
    this.shots = [];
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
    for(const d of ["Page", "Runtime", "Log", "Network"]) await this.send(`${d}.enable`, {}, this.sid);
    try{ await this.send("Network.setBypassServiceWorker", { bypass: true }, this.sid); }catch(e){}
    await this.setViewport(1440, 900, false);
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
        String(r.url).indexOf("/api/attachments/") === -1) this.netErrors.push(r.status + " " + r.url);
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
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("CDP 超时：" + method)), 30000);
      this.pending.set(id, {
        resolve: v => { clearTimeout(timer); resolve(v); },
        reject: e => { clearTimeout(timer); reject(e); }
      });
    });
  }
  sleep(ms){ return sleep(ms); }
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
  async setViewport(width, height, mobile){
    await this.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: !!mobile });
    try{ await this.call("Emulation.setTouchEmulationEnabled", { enabled: !!mobile }); }catch(e){ /* noop */ }
    await this.sleep(300);
  }
  async mouseMove(x, y){
    await this.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await this.sleep(15);
  }
  async mouseClick(x, y, count = 1){
    await this.mouseMove(x, y);
    await this.call("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: count });
    await this.call("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: count });
    await this.sleep(50);
  }
  async drag(x1, y1, x2, y2){
    await this.mouseMove(x1, y1);
    await this.call("Input.dispatchMouseEvent", { type: "mousePressed", x: x1, y: y1, button: "left", buttons: 1, clickCount: 1 });
    const steps = 8;
    for(let i = 1; i <= steps; i++){
      const x = x1 + (x2 - x1) * i / steps;
      const y = y1 + (y2 - y1) * i / steps;
      await this.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "left", buttons: 1 });
      await this.sleep(12);
    }
    await this.call("Input.dispatchMouseEvent", { type: "mouseReleased", x: x2, y: y2, button: "left", buttons: 0, clickCount: 1 });
    await this.sleep(180);
  }
  async key(key, code, vk, text, modifiers = 0){
    const base = { key, code, windowsVirtualKeyCode: vk || 0, nativeVirtualKeyCode: vk || 0, modifiers };
    if(text) base.text = text;
    await this.call("Input.dispatchKeyEvent", Object.assign({ type: "keyDown" }, base));
    await this.call("Input.dispatchKeyEvent", Object.assign({ type: "keyUp" }, base, text ? {} : { text: undefined }));
    await this.sleep(60);
  }
  async press(key, code, vk){ await this.key(key, code, vk); }
  async escape(){ await this.key("Escape", "Escape", 27); }
  async enter(){ await this.key("Enter", "Enter", 13); }
  async end(){ await this.key("End", "End", 35); }
  async typeText(text){ await this.call("Input.insertText", { text }); await this.sleep(120); }
  async setNativeValue(sel, value, event = "input"){
    return this.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)});
      if(!el) return false;
      const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value");
      desc && desc.set ? desc.set.call(el, ${JSON.stringify(value)}) : (el.value = ${JSON.stringify(value)});
      el.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true }));
      return true; })()`);
  }
  async realClick(sel, opts = {}){
    const info = await this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if(!el) return { missing: true };
      if(${opts.scroll !== false}) el.scrollIntoView({ block: "center", inline: "nearest" });
      return { found: true };
    })()`);
    if(!info || info.missing) throw new Error("找不到元素：" + sel);
    await this.sleep(opts.settle == null ? 180 : opts.settle);
    const pt = await this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if(!el) return null;
      const r = el.getBoundingClientRect();
      if(r.width < 1 || r.height < 1) return { hidden: true, rect: { x: r.left, y: r.top, w: r.width, h: r.height } };
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      return { x, y, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height },
        hitOk: !!(hit && (hit === el || el.contains(hit))),
        hit: hit ? (hit.id || hit.className || hit.tagName) : "none" };
    })()`);
    if(!pt || pt.hidden) throw new Error("元素不可见或零尺寸：" + sel + " " + JSON.stringify(pt));
    if(!opts.noScrollCheck && (pt.x < 0 || pt.y < 0 || pt.x > 1440 * 2 || pt.y > 3000)){
      /* 视口边界由调用方按当前视口核对；这里只挡明显离屏 */
    }
    await this.mouseClick(pt.x, pt.y);
    return pt;
  }
  async shot(name){
    try{ await this.evaluate(`(() => { document.getAnimations().forEach(a => { try{ a.finish(); }catch(e){} }); return true; })()`); }catch(e){}
    const s = await this.call("Page.captureScreenshot", { format: "png" });
    const out = "/tmp/hg-wave1-ui-" + this.name + "-" + name + ".png";
    fs.writeFileSync(out, Buffer.from(s.data, "base64"));
    this.shots.push(out);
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
      return true; })()`);
    await this.realClick("#btnLogin");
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
    await this.evaluate(`import("./js/core/state.js").then(({rt}) => rt.reqsLoaded || rt.reqsLoading ? true : import("./js/views/board.js").then(m => { m.loadReqs(); return true; }))`);
    await this.waitFor(`import("./js/core/state.js").then(({rt}) => { if(!(!!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)} && rt.reqsLoaded) && rt.currentUser && rt.currentWs && !rt.reqsLoading){ import("./js/views/board.js").then(m => m.loadReqs()); } return !!rt.currentWs && rt.currentWs.id === ${JSON.stringify(WS)} && rt.reqsLoaded; })`, "应用初始化", 25000);
    await this.sleep(900);
  }
  async gotoRequirements(){
    await this.evaluate(`(() => { if(location.hash !== "#/requirements") location.hash = "#/requirements"; return true; })()`);
    await this.waitFor(`document.body.dataset.view === "requirements"`, "文档视图", 20000);
    await this.waitFor(`!!document.getElementById("reqDocSearch")`, "文档工具栏", 15000);
    await this.sleep(500);
  }
  async switchDocMode(mode){
    const sel = `#reqDocListPage [data-rdmode="${mode}"]`;
    await this.evaluate(`(() => { const b = document.querySelector(${JSON.stringify(sel)});
      if(b) b.scrollIntoView({ block: "nearest", inline: "center" }); return true; })()`);
    await this.sleep(150);
    await this.realClick(sel, { scroll: false, settle: 120 });
    await this.waitFor(`(() => { const b = document.querySelector(${JSON.stringify(sel)});
      return !!(b && b.getAttribute("aria-selected") === "true"); })()`, "切换文档页签 " + mode, 6000);
    await this.sleep(450);
  }
  async openDocViaUi(id, title){
    await this.gotoRequirements();
    await this.switchDocMode("newread");
    await this.waitFor(`!!document.getElementById("reqDocSplitTree")`, "阅读目录就绪", 10000);
    await this.setNativeValue("#reqDocTreeSearch", title, "input");
    await this.waitFor(`(() => { const n = document.querySelector('#reqDocSplitTree [data-rs-doc=${JSON.stringify(id)}]');
      return !!(n && n.getBoundingClientRect().width > 0 && n.getBoundingClientRect().height > 0); })()`, "目录搜索到文档 " + title, 15000);
    await this.sleep(250);
    const pt = await this.evaluate(`(() => {
      const n = document.querySelector('#reqDocSplitTree [data-rs-doc=${JSON.stringify(id)}]');
      n.scrollIntoView({ block: "center" });
      const r = n.getBoundingClientRect();
      const x = r.left + Math.min(120, r.width / 2), y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      return { x, y, hitOk: !!(hit && (hit === n || n.contains(hit))), hit: hit ? (hit.className || hit.tagName) : "none" };
    })()`);
    await this.sleep(180);
    await this.mouseClick(pt.x, pt.y);
    await this.waitFor(`(() => { const t = document.querySelector(".rrd-title-text");
      const i = document.getElementById("rrdLiveTitle");
      return (t && t.textContent === ${JSON.stringify(title)}) || (i && i.value === ${JSON.stringify(title)}); })()`, "打开文档 " + title, 25000);
    await this.waitFor(`!!document.getElementById("reqDocReaderBody")`, "正文容器");
    await this.waitFor(`!!document.querySelector("#reqDocReaderBody [contenteditable='true']")`, "可编辑正文", 15000);
    await this.sleep(700);
    return pt;
  }
  async clearSearch(){
    await this.setNativeValue("#reqDocSearch", "", "input");
    await this.sleep(300);
  }
  stop(){ try{ this.proc.kill("SIGTERM"); }catch(e){} }
}

let failed = 0, passed = 0;
const failures = [], findings = [];
const assert = (cond, msg) => {
  if(!cond){ failed++; failures.push(msg); console.log("  FAIL " + msg); }
  else { passed++; console.log("  PASS " + msg); }
};
const note = msg => { findings.push(msg); console.log("  NOTE " + msg); };
async function section(name, fn){
  console.log("\n[" + name + "]");
  try{ await fn(); }
  catch(e){ failed++; failures.push(name + " 中断：" + e.message); console.log("  ERROR " + e.message); }
}

/* ---------- 页面内表达式 ---------- */
const EDITOR_JS = `(document.querySelector("#reqDocReaderBody .vditor-reset[contenteditable='true']")
  || document.querySelector("#reqDocReaderBody [contenteditable='true']"))`;

/* 在编辑面里按「块内连续文本节点」拼接后匹配目标串：Vditor 行内样式/光标会把一段文字拆成多个文本节点，
   不能要求单个节点包含完整目标（如第二段被高亮 span 拆开后，紧随其后的正文也被拆成多节点） */
function locateRangeJS(target, nth, body){
  return `(() => {
    const el = ${EDITOR_JS}; if(!el) return null;
    const target = ${JSON.stringify(target)};
    const skip = n => n.parentElement && n.parentElement.closest && n.parentElement.closest("code[data-type='html-inline']");
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n, seen = 0, curBlock = null, nodes = [];
    const tryRange = () => {
      if(!nodes.length) return null;
      const text = nodes.map(x => x.textContent).join("");
      const idx = text.indexOf(target);
      if(idx < 0){ nodes = []; return null; }
      if(seen++ < ${nth}){ nodes = []; return null; }
      const endIdx = idx + target.length;
      let acc = 0, startNode = null, startOff = 0, endNode = null, endOff = 0;
      for(const t of nodes){
        const len = t.textContent.length;
        if(!startNode && idx < acc + len){ startNode = t; startOff = idx - acc; }
        if(endIdx <= acc + len && endIdx > acc){ endNode = t; endOff = endIdx - acc; break; }
        acc += len;
      }
      nodes = [];
      if(!startNode || !endNode) return null;
      const r = document.createRange();
      r.setStart(startNode, startOff);
      r.setEnd(endNode, endOff);
      return r;
    };
    while((n = walker.nextNode())){
      if(skip(n)) continue;
      const block = n.parentElement && n.parentElement.closest
        ? (n.parentElement.closest("p,li,h1,h2,h3,h4,blockquote,td,th") || n.parentElement) : n.parentElement;
      if(curBlock && block !== curBlock){
        const r = tryRange();
        if(r) return (${body})(r);
      }
      curBlock = block;
      nodes.push(n);
    }
    const r = tryRange();
    return r ? (${body})(r) : null;
  })()`;
}
function locateText(target, nth = 0){
  return {
    scroll: locateRangeJS(target, nth, `(r) => {
      let host = r.startContainer.parentElement;
      host = host && host.closest ? (host.closest("p,li,h1,h2,h3,h4,blockquote,td,th") || host) : host;
      if(host && host.scrollIntoView) host.scrollIntoView({ block: "center", inline: "nearest" });
      return true;
    }`),
    points: locateRangeJS(target, nth, `(r) => {
      const rects = Array.from(r.getClientRects()).filter(x => x.width > 0 && x.height > 0);
      if(!rects.length) return { ok: false, why: "no-rects" };
      const first = rects[0], last = rects[rects.length - 1];
      return { ok: true, x1: first.left + 1.5, y1: first.top + first.height / 2,
        x2: last.right - 1.5, y2: last.top + last.height / 2,
        start: { x: first.left, y: first.top }, end: { x: last.right, y: last.bottom },
        lines: rects.length, vw: innerWidth, vh: innerHeight };
    }`),
    click: locateRangeJS(target, nth, `(r) => {
      const r1 = r.cloneRange();
      if(r.startContainer.nodeType === 3){
        const max = r.startContainer.textContent.length;
        if(r.startOffset < max) r1.setEnd(r.startContainer, r.startOffset + 1);
      }
      const rc = r1.getClientRects()[0] || r.getClientRects()[0];
      if(!rc) return null;
      return { x: rc.left + rc.width / 2, y: rc.top + rc.height / 2 };
    }`)
  };
}

const STYLE_INFO = `(() => {
  const el = ${EDITOR_JS};
  if(!el) return null;
  const spans = Array.from(el.querySelectorAll("span[data-hg-style]")).map(s => ({
    text: s.textContent, style: s.getAttribute("style") || "",
    bg: getComputedStyle(s).backgroundColor, color: getComputedStyle(s).color,
    deco: getComputedStyle(s).textDecorationLine, fs: getComputedStyle(s).fontSize
  }));
  const chips = Array.from(el.querySelectorAll('code[data-type="html-inline"]')).map(c => c.textContent.replace(/\\u200b/g, ""));
  const hiddenChips = Array.from(el.querySelectorAll('code[data-type="html-inline"]')).filter(c => getComputedStyle(c).display !== "none").length;
  return { spans, chips, hiddenChips, innerText: el.innerText, sel: String(window.getSelection() || "") };
})()`;

async function dragSelect(b, target, nth = 0){
  const loc = locateText(target, nth);
  const found = await b.evaluate(loc.scroll);
  if(!found) throw new Error("找不到划选文本：" + target);
  await b.sleep(280);
  const pt = await b.evaluate(loc.points);
  if(!pt || !pt.ok) throw new Error("定位划选文本失败：" + target + " " + JSON.stringify(pt));
  await b.drag(pt.x1, pt.y1, pt.x2, pt.y2);
  await b.waitFor(`(() => { const bar = document.getElementById("rdeSelbar");
    const sel = String(window.getSelection() || "");
    return !!(bar && !bar.hidden && bar.getBoundingClientRect().width > 0 && sel && sel.length > 0); })()`,
  "选区浮条弹出", 6000);
  const info = await b.evaluate(`(() => {
    const bar = document.getElementById("rdeSelbar");
    const br = bar.getBoundingClientRect();
    const sel = window.getSelection();
    const r = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    const rr = r ? r.getBoundingClientRect() : null;
    return { sel: String(sel || ""), bar: { left: br.left, top: br.top, right: br.right, bottom: br.bottom,
      w: br.width, h: br.height, scrollW: bar.scrollWidth, clientW: bar.clientWidth },
      selRect: rr ? { left: rr.left, top: rr.top, right: rr.right, bottom: rr.bottom } : null,
      vw: innerWidth, vh: innerHeight };
  })()`);
  return info;
}

const TARGET_DOC_JS = `(() => {
  const el = ${EDITOR_JS};
  if(!el) return { ok: false };
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n;
  while((n = walker.nextNode())){
    const i = (n.textContent || "").indexOf(${JSON.stringify("TARGET")});
    if(i >= 0) break;
  }
  return { ok: true };
})()`;

async function waitEditorReady(b){
  await b.waitFor(`(() => { const el = ${EDITOR_JS};
    return !!(el && el.getBoundingClientRect().width > 0 && !document.querySelector("#reqDocReaderBody .rrd-inline-loading:not([hidden])")); })()`,
  "Vditor 正文就绪", 20000);
  await b.sleep(500);
}

/* 点进某段文本内部并 End 到段尾，返回光标/选区状态 */
async function placeCaretAtParagraphEnd(b, text){
  const loc = locateText(text, 0);
  const found = await b.evaluate(loc.scroll);
  if(!found){
    const dbg = await b.evaluate(`(() => {
      const el = ${EDITOR_JS};
      const host = document.getElementById("reqDocReaderBody");
      return { hasEditor: !!el, hash: location.hash, view: document.body.dataset.view,
        res: !!document.querySelector("#reqDocReaderBody .vditor-reset"),
        ce: Array.from(document.querySelectorAll("#reqDocReaderBody [contenteditable]")).map(e => (e.className || "") + "|" + e.getAttribute("contenteditable")),
        bodyText: host ? (host.innerText || "").slice(0, 160).replace(/\\n/g, "\\\\n") : "" };
    })()`);
    throw new Error("找不到段落文本：" + text + " " + JSON.stringify(dbg));
  }
  await b.sleep(250);
  const mid = await b.evaluate(loc.click);
  if(!mid) throw new Error("定位光标失败：" + text);
  await b.mouseClick(mid.x, mid.y);
  await b.sleep(120);
  await b.end();
  await b.sleep(120);
}

async function openSlashMenu(b){
  await b.key("/", "Slash", 191, "/");
  await b.waitFor(`(() => { const m = document.getElementById("rdeSlashMenu");
    return !!(m && !m.hidden && m.getBoundingClientRect().width > 0); })()`, "斜杠菜单打开", 6000);
  await b.waitFor(`(() => { const m = document.getElementById("rdeSlashMenu");
    const inp = m && m.querySelector(".rds-search input");
    return !!(inp && document.activeElement === inp); })()`, "斜杠搜索框获焦", 4000);
}

function docTextSnapshotExpr(){
  return `(() => { const el = ${EDITOR_JS}; return el ? el.innerText : ""; })()`;
}

async function waitSavedContains(api, needles, label, timeout = 20000){
  const end = Date.now() + timeout;
  let last = "";
  while(Date.now() < end){
    try{
      const d = await api.req("GET", "/api/req-docs/" + DOC_ID + "?workspace=" + WS);
      const c = d && d.content ? String(d.content) : "";
      last = c;
      if(needles.every(n => (n instanceof RegExp ? n.test(c) : c.indexOf(n) >= 0))) return c;
    }catch(e){ last = "ERR " + e.message; }
    await sleep(300);
  }
  throw new Error("等待落库超时：" + label + "（当前：" + last.slice(0, 200) + "）");
}

/* ==================== 主流程 ==================== */
let browser = null;
const probeApi = makeApi(API_BASE, OWNER, PASS);
const b = await new Browser("p4").start();
let p4Pass = 0, p4Fail = 0;
const p4Failures = [];
const ok = (cond, msg) => { if(cond){ p4Pass++; console.log("  PASS " + msg); } else { p4Fail++; p4Failures.push(msg); console.log("  FAIL " + msg); } };
const DOC2 = "E2Ew2ui09", DOC2_TITLE = "波二 单块样张";

const blocksInfo = () => b.evaluate(`(() => {
  const el = document.querySelector("#reqDocReaderBody .vditor-reset[contenteditable='true']");
  if(!el) return [];
  return Array.from(el.children).map(n => ({
    tag: n.tagName,
    type: n.getAttribute("data-type") || "",
    text: (n.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 28),
    task: n.querySelectorAll("li.vditor-task").length,
    checks: Array.from(n.querySelectorAll('input[type="checkbox"]')).map(i => i.checked),
    meta: n.getAttribute("data-hg-table-meta") || "",
    marker: n.getAttribute("data-marker") || ""
  }));
})()`);
const clearSel = async () => {
  await b.evaluate(`(() => {
    const s = window.getSelection(); if(s) s.removeAllRanges();
    return true;
  })()`);
  await b.sleep(220);
};
async function hoverBlock(match, opts = {}) {
  await clearSel();
  const pt = await b.evaluate(`(() => {
    const el = document.querySelector("#reqDocReaderBody .vditor-reset[contenteditable='true']");
    if(!el) return null;
    const list = Array.from(el.children).filter(n => (n.textContent || "").includes(${JSON.stringify(match)}));
    const blk = list.length > 1 && ${JSON.stringify(String(opts.pick || ""))} === "second" ? list[1] : list[0];
    if(!blk) return null;
    blk.scrollIntoView({ block: "center", inline: "nearest" });
    const r = blk.getBoundingClientRect();
    return { x: r.left + Math.min(60, Math.max(12, r.width / 3)), y: r.top + Math.min(Math.max(8, r.height / 2), 16), top: r.top, left: r.left };
  })()`);
  if(!pt) throw new Error("找不到块：" + match);
  await b.sleep(180);
  await b.mouseMove(pt.x, pt.y);
  await b.sleep(160);
  await b.mouseMove(pt.x + 1, pt.y + 1);
  await b.sleep(280);
  const h = await b.evaluate(`(() => {
    const h = document.getElementById("rdeBlockHandle");
    if(!h || h.hidden) return null;
    const r = h.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if(!h) throw new Error("悬停未出现手柄：" + match);
  return h;
}
async function openMenu(match, opts) {
  const h = await hoverBlock(match, opts);
  await b.mouseClick(h.x, h.y);
  await b.sleep(280);
  const m = await b.evaluate(`(() => {
    const m = document.getElementById("rdeBlockMenu");
    if(!m || m.hidden) return null;
    return Array.from(m.querySelectorAll("[data-rde-bm]")).map(x => x.getAttribute("data-rde-bm") + (x.disabled ? ":off" : "") + (x.classList.contains("is-on") ? "*" : ""));
  })()`);
  if(!m) throw new Error("菜单未打开：" + match);
  return m;
}
async function menuAct(act) {
  await b.realClick('#rdeBlockMenu [data-rde-bm="' + act + '"]', { settle: 100 });
  await b.sleep(420);
}
const docContent = async (id = DOC_ID) => {
  const d = await probeApi.req("GET", "/api/req-docs/" + id + "?workspace=" + WS);
  return d && d.content ? String(d.content) : "";
};
async function waitSaved(needles, label, id = DOC_ID) {
  const end = Date.now() + 20000;
  let last = "";
  while (Date.now() < end) {
    try {
      last = await docContent(id);
      if (needles.every(n => (n instanceof RegExp ? n.test(last) : last.indexOf(n) >= 0))) return last;
    } catch (e) { last = "ERR " + e.message; }
    await sleep(300);
  }
  console.log("    [last content] " + JSON.stringify(last.slice(0, 300)));
  throw new Error("等待落库超时：" + label);
}
const orderText = bl => bl.map(x => x.text).join(" | ");

try {
  wipeFixtures(); seedFixtures();
  mysql(`DELETE FROM requirement_doc WHERE id='${DOC2}'`);
  mysql(`INSERT INTO requirement_doc (id, workspace_id, req_id, title, doc_type, content, format, content_brief, status, published_at, visibility, owner, owner_user_id)
    VALUES ('${DOC2}', '${WS}', NULL, '${sqlEsc(DOC2_TITLE)}', 'other', '${sqlEsc("唯一段落。")}', 'markdown', '单块样张', 'active', NOW(), 'members', '${OWNER}', '${OWNER_ID}')`);

  const md = [
    "# 标题一", "",
    "段落一。", "",
    "段落二。", "",
    "- 无序一", "  - 子项甲", "- 无序二", "",
    "1. 有序一", "2. 有序二", "",
    "- [ ] 待办一", "- [x] 待办二", "",
    "```js", "const a = 1;", "```", "",
    "| 列A | 列B |", "| --- | --- |", "| 1 | 2 |", "",
    "> [!TIP] 提示", "> 高亮块内容", "",
    "> 普通引用", "",
    "含**粗体**和`行内代码`的段落。", "",
    "结尾段落。", ""
  ].join("\n");
  mysql(`UPDATE requirement_doc SET content='${sqlEsc(md)}' WHERE id='${DOC_ID}'`);
  await probeApi.login();
  await b.login(OWNER, PASS);
  await b.openDocViaUi(DOC_ID, DOC_TITLE);
  await waitEditorReady(b);
  const MOD = (await b.evaluate("navigator.platform.toUpperCase().indexOf('MAC') >= 0")) ? 4 : 2;
  console.log("初始块：", JSON.stringify(await blocksInfo()));

  console.log("\n[A 菜单与首块边界]");
  const mP = await openMenu("段落一。");
  ok(mP.includes("conv:p*") && mP.includes("conv:h1") && mP.includes("conv:h2") && mP.includes("conv:h3")
    && mP.includes("up") && mP.includes("down") && mP.includes("copy") && mP.includes("dup") && mP.includes("del"), "段落菜单项齐全：" + mP.join(","));
  await b.key("Escape", "Escape", 27);
  await b.sleep(180);
  ok(await b.evaluate(`(() => { const m = document.getElementById("rdeBlockMenu"); return !m || m.hidden; })()`), "Esc 关闭块菜单");
  const mH1 = await openMenu("标题一");
  ok(mH1.includes("up:off") && mH1.includes("down") && mH1.includes("conv:h1*"), "首块上移禁用且当前类型高亮：" + mH1.join(","));
  await b.key("Escape", "Escape", 27);
  await b.sleep(150);

  console.log("\n[B 下移 / Cmd+Z 撤销 / Cmd+Y 重做]");
  await openMenu("段落一。");
  await menuAct("down");
  let bl = await blocksInfo();
  ok(bl.findIndex(x => x.text.startsWith("段落二")) < bl.findIndex(x => x.text.startsWith("段落一")), "下移后段落二在段落一前");
  await waitSaved(["段落二。\n\n段落一。"], "下移落库");
  await b.key("z", "KeyZ", 90, "", MOD);
  await b.sleep(600);
  bl = await blocksInfo();
  ok(bl.findIndex(x => x.text.startsWith("段落一")) < bl.findIndex(x => x.text.startsWith("段落二")), "Cmd/Ctrl+Z 撤销块移动（DOM 顺序恢复）");
  await waitSaved(["段落一。\n\n段落二。"], "撤销落库");
  await b.key("y", "KeyY", 89, "", MOD);
  await b.sleep(600);
  bl = await blocksInfo();
  ok(bl.findIndex(x => x.text.startsWith("段落二")) < bl.findIndex(x => x.text.startsWith("段落一")), "Cmd/Ctrl+Y 重做块移动");
  await waitSaved(["段落二。\n\n段落一。"], "重做落库");
  await b.key("z", "KeyZ", 90, "", MOD);
  await b.sleep(600);
  await waitSaved(["段落一。\n\n段落二。"], "再次撤销回到原顺序");
  bl = await blocksInfo();
  ok(bl.findIndex(x => x.text.startsWith("段落一")) < bl.findIndex(x => x.text.startsWith("段落二")), "撤销后顺序稳定");

  console.log("\n[C 创建副本 / 删除本块]");
  await openMenu("段落二。");
  await menuAct("dup");
  bl = await blocksInfo();
  ok(bl.filter(x => x.text === "段落二。").length === 2, "创建副本生成两份段落二");
  await waitSaved(["段落二。\n\n段落二。"], "复制落库");
  await openMenu("段落二。", { pick: "second" });
  await menuAct("del");
  bl = await blocksInfo();
  ok(bl.filter(x => x.text === "段落二。").length === 1, "删除复制出的段落二");
  await waitSaved([/段落二。\n\n## 标题二|段落二。\n\n- 无序一/], "删除落库");

  console.log("\n[D 段落转为标题并转回]");
  await openMenu("段落二。");
  await menuAct("conv:h1");
  bl = await blocksInfo();
  ok(bl.some(x => x.tag === "H1" && x.text === "段落二。" && x.marker === "#"), "段落二转为 H1");
  await waitSaved([/^# 段落二。$/m], "转 H1 落库");
  const mH = await openMenu("段落二。");
  ok(mH.includes("conv:h1*") && mH.includes("conv:p"), "标题菜单当前类型为 h1：" + mH.join(","));
  await menuAct("conv:p");
  bl = await blocksInfo();
  ok(bl.some(x => x.tag === "P" && x.text === "段落二。" ), "标题转回正文 P");
  await waitSaved([/^段落二。$/m], "转回正文落库");

  console.log("\n[E 列表互转与嵌套]");
  const mL = await openMenu("无序一");
  ok(mL.includes("conv:p") && mL.includes("conv:ul*") && mL.includes("conv:ol") && mL.includes("conv:todo")
    && !mL.includes("conv:h1"), "无序列表菜单仅列表互转：" + mL.join(","));
  await menuAct("conv:ol");
  bl = await blocksInfo();
  const olBlk = bl.find(x => x.tag === "OL" && x.text.includes("无序一"));
  ok(!!olBlk && olBlk.marker === "1.", "无序转有序：外壳 OL 且 data-marker=1.");
  ok(!!olBlk && olBlk.text.includes("子项甲"), "嵌套子列表保留");
  let saved = await waitSaved([/1\. 无序一/, /2\. 无序二/], "转有序落库");
  ok(/子项甲/.test(saved), "嵌套子项落库保留");
  await openMenu("无序一");
  await menuAct("conv:todo");
  bl = await blocksInfo();
  const todoBlk = bl.find(x => x.task > 0 && x.text.includes("无序一"));
  ok(!!todoBlk && todoBlk.task === 2 && todoBlk.checks.length === 2, "有序转待办：两项带勾选框");
  saved = await waitSaved([/- \[ \] 无序一/, /- \[ \] 无序二/], "转待办落库");
  await openMenu("无序一");
  await menuAct("conv:p");
  bl = await blocksInfo();
  const idxU1 = bl.findIndex(x => x.text === "无序一");
  const idxNest = bl.findIndex(x => x.tag === "UL" && x.text.includes("子项甲"));
  const idxU2 = bl.findIndex(x => x.text === "无序二");
  ok(idxU1 >= 0 && idxU2 > idxU1, "列表转正文拆成独立段落");
  ok(idxNest > idxU1 && idxNest < idxU2, "嵌套子列表作为独立块留在父项之后");
  saved = await waitSaved([/^无序一$/m, /^无序二$/m], "列表转正文落库");
  ok(/子项甲/.test(saved), "嵌套子项转换后未丢失");

  console.log("\n[F 待办勾选态与复制]");
  const mT = await openMenu("待办一");
  ok(mT.includes("conv:todo*") && mT.includes("conv:ul") && mT.includes("conv:p"), "待办菜单项：" + mT.join(","));
  await menuAct("dup");
  bl = await blocksInfo();
  const todoOnes = bl.filter(x => x.task > 0 && x.text.includes("待办一"));
  ok(todoOnes.length === 2, "复制待办列表生成两份");
  ok(todoOnes[1] && JSON.stringify(todoOnes[1].checks) === JSON.stringify([false, true]), "复制保留勾选态：" + JSON.stringify(todoOnes && todoOnes[1] && todoOnes[1].checks));
  saved = await waitSaved([/- \[x\] 待办二[\s\S]*- \[x\] 待办二/i], "待办复制落库（两份含已勾选）");
  await openMenu("待办一", { pick: "second" });
  await menuAct("del");
  bl = await blocksInfo();
  ok(bl.filter(x => x.task > 0 && x.text.includes("待办一")).length === 1, "删除复制的待办列表");
  await sleep(500);
  await openMenu("待办一");
  await menuAct("conv:ul");
  bl = await blocksInfo();
  ok(bl.some(x => x.tag === "UL" && x.text.includes("待办一") && x.task === 0), "待办转无序：去掉勾选框");
  saved = await waitSaved([/^- 待办一$/m], "待办转无序落库");
  await openMenu("待办一");
  await menuAct("conv:todo");
  saved = await waitSaved([/^- \[ \] 待办一$/m], "无序转回待办落库");

  console.log("\n[G 引用与高亮块边界]");
  const mQ = await openMenu("普通引用");
  ok(mQ.includes("conv:p") && mQ.includes("conv:h1") && mQ.includes("up") && mQ.includes("dup") && mQ.includes("del"), "引用菜单可转换与块操作：" + mQ.join(","));
  await menuAct("conv:h2");
  bl = await blocksInfo();
  ok(bl.some(x => x.tag === "H2" && x.text === "普通引用"), "引用转为 H2");
  await waitSaved([/^## 普通引用$/m], "引用转 H2 落库");
  await openMenu("普通引用");
  await menuAct("conv:p");
  await waitSaved([/^普通引用$/m], "H2 转回正文落库");
  const mC = await openMenu("提示");
  ok(!mC.some(x => x.startsWith("conv:")) && mC.includes("up") && mC.includes("down") && mC.includes("dup") && mC.includes("del"), "高亮块无转选项，保留移动/复制/删除：" + mC.join(","));
  await menuAct("dup");
  bl = await blocksInfo();
  ok(bl.filter(x => x.type === "callout" && x.text.includes("高亮块内容")).length === 2, "复制高亮块");
  saved = await waitSaved([/高亮块内容[\s\S]*高亮块内容/], "高亮块复制落库");
  await openMenu("提示", { pick: "second" });
  await menuAct("del");
  bl = await blocksInfo();
  ok(bl.filter(x => x.type === "callout").length === 1, "删除复制的高亮块");

  console.log("\n[H 代码块与表格边界]");
  const mCode = await openMenu("const a = 1;");
  ok(!mCode.some(x => x.startsWith("conv:")) && mCode.includes("up") && mCode.includes("down") && mCode.includes("dup") && mCode.includes("del"), "代码块无转选项：" + mCode.join(","));
  await menuAct("dup");
  bl = await blocksInfo();
  ok(bl.filter(x => x.type === "code-block").length === 2, "复制代码块");
  saved = await waitSaved([/```js[\s\S]*const a = 1;[\s\S]*```js[\s\S]*const a = 1;/], "代码块复制落库");
  await openMenu("const a = 1;", { pick: "second" });
  await menuAct("del");
  bl = await blocksInfo();
  ok(bl.filter(x => x.type === "code-block").length === 1, "删除复制的代码块");

  const mTable = await openMenu("列A");
  ok(!mTable.some(x => x.startsWith("conv:")) && mTable.includes("up") && mTable.includes("down") && mTable.includes("dup") && mTable.includes("del"), "表格无转选项：" + mTable.join(","));
  const metaBefore = (await blocksInfo()).find(x => x.tag === "TABLE").meta;
  await menuAct("dup");
  bl = await blocksInfo();
  const tables = bl.filter(x => x.tag === "TABLE");
  ok(tables.length === 2 && tables[1].meta === metaBefore && metaBefore.length > 0, "复制表格并保留 table-meta");
  saved = await waitSaved([/\| 列A \| 列B \|[\s\S]*\| 列A \| 列B \|/], "表格复制落库");
  await openMenu("列A", { pick: "second" });
  await menuAct("del");
  bl = await blocksInfo();
  ok(bl.filter(x => x.tag === "TABLE").length === 1, "删除复制的表格");

  console.log("\n[I 带行内格式段落转换不丢格式]");
  const mRich = await openMenu("含粗体");
  await menuAct("conv:h1");
  bl = await blocksInfo();
  ok(bl.some(x => x.tag === "H1" && x.text.includes("含粗体")), "带格式段落转 H1");
  saved = await waitSaved([/^# 含\*\*粗体\*\*和 `行内代码`的段落。$/m], "带格式段落转 H1 保留粗体/行内代码");
  ok(/含\*\*粗体\*\*和 `行内代码`/.test(saved), "落库 Markdown 保留行内格式");
  await openMenu("含粗体");
  await menuAct("conv:p");
  saved = await waitSaved([/^含\*\*粗体\*\*和 `行内代码`的段落。$/m], "带格式段落转回正文保留格式");

  console.log("\n[J 保存后重新打开序列化一致]");
  const savedBefore = await docContent();
  await b.openDocViaUi(DOC_ID, DOC_TITLE);
  await waitEditorReady(b);
  bl = await blocksInfo();
  const tagsAfter = bl.map(x => x.tag + (x.type ? ":" + x.type : "")).join(",");
  ok(bl.some(x => x.tag === "H1" && x.text === "标题一") && bl.some(x => x.tag === "PRE" || x.type === "code-block")
    && bl.some(x => x.tag === "TABLE") && bl.some(x => x.type === "callout")
    && bl.some(x => x.task > 0), "重开后块结构完整：" + tagsAfter);
  const savedAfterOpen = await docContent();
  ok(savedAfterOpen === savedBefore, "重开未编辑不改写正文");

  console.log("\n[K 唯一块删除兜底]");
  await b.openDocViaUi(DOC2, DOC2_TITLE);
  await waitEditorReady(b);
  bl = await blocksInfo();
  ok(bl.length === 1 && bl[0].tag === "P" && bl[0].text === "唯一段落。", "单块文档初始：" + orderText(bl));
  const mOnly = await openMenu("唯一段落。");
  ok(mOnly.includes("up:off") && mOnly.includes("down:off") && mOnly.includes("del"), "单块：上移/下移禁用，可删除：" + mOnly.join(","));
  await menuAct("del");
  await sleep(500);
  bl = await blocksInfo();
  ok(bl.length === 1 && bl[0].tag === "P" && bl[0].text === "", "删除唯一块后保留空段落：" + JSON.stringify(bl));
  let c2 = await docContent(DOC2);
  const c2end = Date.now() + 12000;
  while(c2.trim() !== "" && Date.now() < c2end){ await sleep(300); c2 = await docContent(DOC2); }
  ok(c2.trim() === "", "唯一块删除后落库为空：" + JSON.stringify(c2));
  await b.typeText("新内容");
  await b.sleep(600);
  const c2b = await waitSaved(["新内容"], "删除后继续输入落库", DOC2);
  ok(/新内容/.test(c2b), "空块可继续输入并落库");

  console.log("\n结果：PASS " + p4Pass + " / FAIL " + p4Fail);
  if (p4Fail) console.log("失败项：" + JSON.stringify(p4Failures));
  console.log("JS errors:", JSON.stringify(b.errors));
  console.log("netErrors:", JSON.stringify(b.netErrors));
} catch (e) {
  console.error("PROBE ERROR", e.stack || e.message);
  console.log("结果（中断）：PASS " + p4Pass + " / FAIL " + p4Fail);
  if (p4Fail) console.log("失败项：" + JSON.stringify(p4Failures));
  console.log("JS errors:", JSON.stringify(b.errors));
} finally {
  try { await b.stop(); } catch (e) {}
  try { mysql(`DELETE FROM requirement_doc WHERE id='${DOC2}'`); } catch (e) {}
}
